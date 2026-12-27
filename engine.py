"""Reads a team's GitHub repository and works out who finished what.

Nothing here changes the team's code. The only thing it ever writes to GitHub is its own
branch, team-tracker, which holds the roadmap, the change log and PROGRESS.md.
"""
import ast
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import threading
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

BRANCH = "team-tracker"
REMOTE = "refs/remotes/origin/"
NOT_CODE = (".csv", ".json", ".lock", ".svg", ".png", ".jpg", ".pdf", ".txt", ".ipynb")
HIDE = {"creationflags": 0x08000000} if os.name == "nt" else {}


def when(text):
    """A time from Git. Older Python versions do not know the letter Z."""
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


class Problem(Exception):
    """A message the user can read."""


def safe_path(path):
    """A file inside the repository. The roadmap comes from GitHub, so it is not trusted."""
    path = str(path).replace("\\", "/")
    if not path or path[0] in "-/" or ":" in path or ".." in path.split("/"):
        raise Problem(f"This is not a file inside the project: {path}")
    return path


def check_address(url):
    url = url.strip()
    if re.fullmatch(r"https://[\w.-]+/[\w./-]+|git@[\w.-]+:[\w./-]+", url) or os.path.isdir(url):
        return url
    raise Problem("Paste a link such as https://github.com/owner/project")


class Repo:
    def __init__(self, folder):
        self.dir = Path(folder)
        self.lock = threading.RLock()

    def git(self, *args, data=None, ok=False, raw=False, env=None, timeout=180):
        try:
            r = subprocess.run(["git", "-c", "core.quotepath=off", *args], cwd=self.dir, input=data, capture_output=True,
                               timeout=timeout, env={**os.environ, "GIT_TERMINAL_PROMPT": "0", **(env or {})}, **HIDE)
        except FileNotFoundError:
            raise Problem("Git is not installed on this computer. Install it from git-scm.com, then open Collabrix again.")
        except subprocess.TimeoutExpired:
            raise Problem("GitHub took too long to answer. Check the internet and try again.")
        if r.returncode and not ok:
            raise Problem(self.explain(r.stderr.decode("utf-8", "replace")))
        return r.stdout if raw else r.stdout.decode("utf-8", "replace")

    @staticmethod
    def explain(err):
        low = err.lower()
        if "could not resolve" in low or "unable to access" in low and "403" not in low:
            return "GitHub cannot be reached. Check the internet."
        if any(w in low for w in ("authentication", "terminal prompts disabled", "could not read username", "permission", "403", "not found")):
            return "GitHub did not allow this. Check the link, and check that your GitHub account is a collaborator on the project."
        return err.strip().splitlines()[-1] if err.strip() else "Git stopped with an error."

    @classmethod
    def clone(cls, url, folder):
        folder = Path(folder)
        folder.parent.mkdir(parents=True, exist_ok=True)
        cls(folder.parent).git("clone", "-q", "--no-checkout", "--", url, folder.name, timeout=900)
        return cls(folder)

    def fetch(self):
        with self.lock:
            self.git("fetch", "-q", "--prune", "--tags", "--force", "origin")

    def news(self):
        """Ask GitHub only for the newest commit of each branch. Small and quick, so it can run every few seconds."""
        out = self.git("ls-remote", "--heads", "--tags", "origin", timeout=40)
        return hash(out)

    def can_save(self):
        """Ask GitHub if this account may push, without pushing anything."""
        try:
            self.git("push", "--dry-run", "-q", "origin", f"{self.refs()[self.main()]}:refs/heads/collabrix-access-check", timeout=60)
            return True
        except Problem:
            return False

    def refs(self):
        out = self.git("for-each-ref", "--format=%(refname) %(objectname)", REMOTE)
        found = dict(line.split() for line in out.splitlines())
        return {k[len(REMOTE):]: v for k, v in found.items() if not k.endswith("/HEAD")}

    def main(self):
        name = self.git("symbolic-ref", "-q", REMOTE + "HEAD", ok=True).strip()
        refs = self.refs()
        if name and name[len(REMOTE):] in refs:
            return name[len(REMOTE):]
        for name in ("main", "master"):
            if name in refs:
                return name
        rest = [r for r in refs if r != BRANCH]
        if not rest:
            raise Problem("This project has no code on GitHub yet. Push the first commit, then try again.")
        return rest[0]

    def show(self, sha, path):
        r = self.git("show", f"{sha}:{safe_path(path)}", ok=True, raw=True)
        return r.decode("utf-8", "replace")

    def files(self, sha):
        """Files of one commit. A commit never changes, so the answer is kept."""
        self.lists = getattr(self, "lists", {})
        if sha not in self.lists:
            self.lists[sha] = self.git("ls-tree", "-r", "--name-only", sha).splitlines()
        return self.lists[sha]

    def text(self, sha, path):
        """One file as text. The whole commit is read in one go, because starting Git hundreds of times is slow on Windows."""
        self.texts = getattr(self, "texts", {})
        if sha not in self.texts:
            if len(self.texts) > 12:
                self.texts.clear()
            box = {}
            size = sum(int(l.split()[3]) for l in self.git("ls-tree", "-r", "-l", sha).splitlines() if l.split()[3].isdigit())
            if size < 60_000_000:
                with tarfile.open(fileobj=io.BytesIO(self.git("archive", sha, raw=True))) as tar:
                    for f in tar:
                        if f.isfile() and f.size < 2_000_000:
                            box[f.name] = tar.extractfile(f).read().decode("utf-8", "replace")
            self.texts[sha] = box
        found = self.texts[sha].get(safe_path(path))
        return self.show(sha, path) if found is None and path in self.files(sha) else found or ""

    def inside(self, sha):
        """Every commit that is part of this one."""
        self.trees = getattr(self, "trees", {})
        if sha not in self.trees:
            self.trees[sha] = set(self.git("rev-list", sha).split())
        return self.trees[sha]

    def writers(self, sha, path):
        """Who wrote each line that is in this file now: {(name, email): lines}."""
        self.blamed = getattr(self, "blamed", {})
        if (sha, path) not in self.blamed:
            out, count, who = self.git("blame", "--line-porcelain", "-w", sha, "--", safe_path(path), ok=True), Counter(), ""
            for line in out.splitlines():
                if line.startswith("author "): who = line[7:]
                elif line.startswith("author-mail "): count[who, line[12:].strip("<>").lower()] += 1
            if len(self.blamed) > 3000: self.blamed.clear()
            self.blamed[sha, path] = count
        return self.blamed[sha, path]

    def change(self, sha):
        """The exact lines of one commit, cut if it is very long."""
        if not re.fullmatch("[0-9a-f]{7,40}", sha):
            raise Problem("This change was not found.")
        text = self.git("show", "--format=", "--no-color", "-U2", "-m", "--first-parent", sha)
        return dict(text=text[:120_000], cut=len(text) > 120_000)

    def commits(self):
        """Every commit on every branch except our own, newest first."""
        out = self.git("log", f"--exclude={REMOTE}{BRANCH}", f"--glob={REMOTE}*", "--no-renames", "--numstat",
                       "--format=%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s", ok=True)
        found = []
        for block in out.split("\x1e")[1:]:
            head, _, rest = block.partition("\n")
            sha, parents, name, email, when, subject = (head.split("\x1f") + [""] * 6)[:6]
            changed = []
            for line in rest.splitlines():
                bits = line.split("\t")
                if len(bits) == 3:
                    changed.append((bits[2], int(bits[0]) if bits[0].isdigit() else 0, int(bits[1]) if bits[1].isdigit() else 0))
            found.append(dict(sha=sha, merge=len(parents.split()) > 1, first=not parents, name=name, email=email.lower(),
                              at=when, subject=subject, files=changed))
        return found

    # ---- our own branch -------------------------------------------------
    def tracker(self):
        """(sha, roadmap, log) or (None, None, [])."""
        sha = self.refs().get(BRANCH)
        if not sha:
            return None, None, []
        try:
            road = json.loads(self.show(sha, "roadmap.json"))
        except ValueError:
            raise Problem("roadmap.json on the team-tracker branch is damaged. Open the branch on GitHub and restore the last version.")
        log = []
        for line in self.show(sha, "log.jsonl").splitlines():
            try:
                log.append(json.loads(line))
            except ValueError:
                pass
        return sha, road, log

    def save(self, parent, files, message, who):
        """Write files to team-tracker without touching anybody's working folder. False if somebody else saved first."""
        rows = ""
        for name, text in files.items():
            blob = self.git("hash-object", "-w", "--stdin", data=text.encode()).strip()
            rows += f"100644 blob {blob}\t{name}\n"
        tree = self.git("mktree", data=rows.encode()).strip()
        name = self.git("config", "user.name", ok=True).strip() or who["name"]
        email = self.git("config", "user.email", ok=True).strip() or "collabrix@localhost"
        env = {f"GIT_{r}_{k}": v for r in ("AUTHOR", "COMMITTER") for k, v in (("NAME", name), ("EMAIL", email))}
        commit = self.git("commit-tree", tree, *(["-p", parent] if parent else []), "-m", message, env=env).strip()
        lease = f"--force-with-lease=refs/heads/{BRANCH}:{parent or ''}"
        r = subprocess.run(["git", "push", "-q", lease, "origin", f"{commit}:refs/heads/{BRANCH}"], cwd=self.dir, capture_output=True,
                           timeout=180, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, **HIDE)
        if r.returncode:
            err = r.stderr.decode("utf-8", "replace")
            if any(w in err for w in ("stale info", "rejected", "fetch first", "failed to lock", "cannot lock")):
                return False
            raise Problem(self.explain(err))
        self.git("update-ref", f"{REMOTE}{BRANCH}", commit)
        return True


# ---- running the team's tests ------------------------------------------
class Tests:
    """Runs a test file from one commit in a temporary copy, and remembers the answer."""

    def __init__(self, repo, cache, python=sys.executable):
        self.repo, self.path, self.python = repo, Path(cache), python
        self.on = False
        try:
            self.known = json.loads(self.path.read_text("utf-8"))
        except (OSError, ValueError):
            self.known = {}

    def get(self, sha, file, allow_run=True):
        """{"tests": {name: "" or the error}} or {"cannot": reason}."""
        file = safe_path(file)
        key = f"{sha}:{file}"
        if key in self.known:
            return self.known[key]
        if not self.on or not allow_run:
            return {"cannot": "Test checks are off. Turn them on in Settings." if not self.on else "Not checked yet"}
        answer = self.run(sha, file)
        if "tests" in answer:  # a missing package can be installed later, so do not remember that
            self.known[key] = answer
            self.path.write_text(json.dumps(self.known), "utf-8")
        return answer

    def run(self, sha, file):
        if file not in self.repo.files(sha):
            return {"cannot": f"{file} is not in the project"}
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            code, out = Path(tmp, "code"), Path(tmp, "result.xml")
            code.mkdir()
            with tarfile.open(fileobj=io.BytesIO(self.repo.git("archive", sha, raw=True))) as tar:
                tar.extractall(code, filter="data")
            env = {k: v for k, v in os.environ.items() if not re.search("KEY|TOKEN|SECRET|PASSWORD", k.upper())}
            env.update(PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
            try:
                r = subprocess.run([str(self.python), "-m", "pytest", "-q", "-p", "no:cacheprovider", f"--junitxml={out}", file],
                                   cwd=code, env=env, capture_output=True, timeout=180, stdin=subprocess.DEVNULL, **HIDE)
            except subprocess.TimeoutExpired:
                return {"cannot": "The test took more than 3 minutes"}
            text = (r.stdout + r.stderr).decode("utf-8", "replace")
            missing = re.search(r"No module named '?([\w.]+)", text)
            if missing:
                return {"cannot": f"The test tools are not ready: {missing[1]} is missing. Press Prepare tests in Settings."}
            if not out.exists():
                return {"cannot": "The tests could not start"}
            found = {}
            for case in ET.parse(out).iter("testcase"):
                bad = case.find("failure") if case.find("failure") is not None else case.find("error")
                if case.find("skipped") is None:
                    found[case.get("name")] = "" if bad is None else (bad.get("message") or "failed").splitlines()[0][:200]
            return {"tests": found} if found else {"cannot": "No tests were found in this file"}


# ---- the analysis --------------------------------------------------------
def functions(source):
    """Functions and classes in a Python file: name, what it says it does, lines, and whether it is still a TODO."""
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return [], f"line {e.lineno}: {e.msg}"
    found, lines = [], source.splitlines()
    for n in tree.body:
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            body = "\n".join(lines[n.lineno - 1:n.end_lineno])
            doc = (ast.get_docstring(n) or "").strip()
            found.append(dict(name=n.name, doc=doc.split("\n\n")[0].replace("\n", " ")[:180], line=n.lineno,
                              lines=n.end_lineno - n.lineno + 1, todo=bool(re.search(r"\bTODO\b", body)),
                              private=n.name.startswith("_")))
    return found, ""


def first_due(task):
    return task.get("planned") or task.get("due")


def owns(member, path):
    return any(path == f or f.endswith("/") and path.startswith(f) for f in member.get("files", []))


def author_of(road, commit):
    for m in road["members"]:
        if commit["email"] in [e.lower() for e in m.get("emails", [])]:
            return m
    names = {commit["name"].lower()}
    for m in road["members"]:
        if names & {n.lower() for n in [m["name"], *m.get("aliases", [])]}:
            return m
    return None


class Analysis:
    def __init__(self, repo, tests, road, log, today=None, run_tests=True):
        self.repo, self.tests, self.road, self.log, self.run_tests = repo, tests, road, log, run_tests
        self.today = today or date.today()
        self.refs = repo.refs()
        self.main_name = repo.main()
        self.main = self.refs[self.main_name]
        self.commits = repo.commits()
        self.tags = repo.git("tag").split()
        self.text = {}

    def read(self, sha, path):
        if (sha, path) not in self.text:
            self.text[sha, path] = self.repo.text(sha, path)
        return self.text[sha, path]

    def places(self, m):
        """Where a member's work can be: their branch if it exists, then main."""
        branch = self.refs.get(m.get("branch", ""))
        return [(m["branch"], branch), (self.main_name, self.main)] if branch and branch != self.main else [(self.main_name, self.main)]

    def ahead(self, m):
        sha = self.refs.get(m.get("branch", ""))
        if not sha:
            return 0
        new = self.repo.inside(sha) - self.repo.inside(self.main)
        return sum(c["sha"] in new and not c["merge"] for c in self.commits)

    def changed_on(self, sha, path):
        """Commits after the first one that touched this file."""
        if not hasattr(self, "by_file"):
            self.by_file = defaultdict(list)
            for c in self.commits:
                if not c["merge"] and not c["first"]:
                    for f in c["files"]:
                        self.by_file[f[0]].append(c["sha"])
        return [c for c in self.by_file.get(safe_path(path), []) if c in self.repo.inside(sha)]

    def check(self, m, task):
        """(part done from 0 to 1, evidence, problem)"""
        c = task.get("check") or {"type": "manual"}
        kind = c.get("type", "manual")
        if kind == "manual":
            s = task.get("status", "todo")
            say = {"done": f"Approved by {task.get('by', 'the admin')}", "review": f"{task.get('by', m['name'])} says this is finished",
                   "doing": "Started", "todo": "Ticked by hand when finished"}[s]
            return (1 if s == "done" else 0), say, ""
        if kind == "file":  # a file shows that something is there, not that it is good, so the admin still looks at it
            if task.get("status") == "done":
                return 1, f"Approved by {task.get('by', 'the admin')}", ""
            for where, sha in self.places(m):
                row = self.repo.git("ls-tree", "-l", sha, "--", safe_path(c["file"])).split()
                if len(row) >= 5 and row[3].isdigit():
                    if int(row[3]) < c.get("min", 200):
                        return 0, f"{c['file']} is on {where}, but it is almost empty", ""
                    if row[2] == task.get("seen"):
                        return 0, f"The admin sent it back. Change {c['file']} and push it again", ""
                    task["found"] = row[2]
                    return 0, f"{c['file']} is on {where}. The admin can check it now", ""
            return 0, f"Push {c['file']} and it goes to the admin by itself", ""
        best = (0, "", "")
        places = [(self.main_name, self.main)] if c.get("on") == "main" else self.places(m)
        for where, sha in places:
            got = self.check_at(m, c, kind, where, sha)
            if not best[1] or got[0] > best[0]:
                best = got
        return best

    def check_at(self, m, c, kind, where, sha):
        at = f"on {where}"
        if kind == "test":
            good, total, first, stuck = 0, 0, "", ""
            files = c.get("files") or [c.get("file")]
            for f in files:
                got = self.tests.get(sha, f, self.run_tests)
                if "cannot" in got:
                    stuck, total = got["cannot"], total + 1
                    continue
                chosen = {n: e for n, e in got["tests"].items() if not c.get("name") or n.split("[")[0] == c["name"]}
                if not chosen:
                    stuck, total = f"{c.get('name')} is not in {f}", total + 1
                good += sum(not e for e in chosen.values())
                total += len(chosen)
                first = first or next((f"{n}: {e}" for n, e in chosen.items() if e), "")
            return good / total if total else 0, f"{good} of {total} tests pass {at}" + (f". {stuck}" if stuck else ""), first
        if kind == "code":
            names = c.get("names", [])
            found, bad = functions(self.read(sha, c["file"]))
            if bad:
                return 0, f"{c['file']} has a Python error {at}", bad
            ready = [n for n in names if any(f["name"] == n and not f["todo"] for f in found)]
            left = [n for n in names if n not in ready]
            return len(ready) / max(len(names), 1), (f"{', '.join(n + '()' for n in ready)} written {at}" if ready else "") + (
                ("; " if ready else "") + f"{', '.join(n + '()' for n in left)} still to write" if left else ""), ""
        if kind == "rows":
            import csv
            col = c.get("column")
            n = sum(1 for r in csv.DictReader(io.StringIO(self.read(sha, c["file"]))) if (r.get(col) if col else any(r.values())))
            return min(1, n / c["min"]), f"{n} of {c['min']} rows in {c['file']}", ""
        if kind == "text":
            ok = c["find"] in self.read(sha, c["file"])
            return int(ok), f"{c['find']} {'is' if ok else 'is not'} in {c['file']} {at}", ""
        if kind == "exists":
            ok = c["file"] in self.repo.files(sha)
            return int(ok), f"{c['file']} {'is' if ok else 'is not'} on GitHub", ""
        if kind == "changed":
            n = len(self.changed_on(sha, c["file"]))
            return int(n > 0), f"{c['file']} was changed {n} time{'s' * (n != 1)} {at}" if n else f"{c['file']} is still the starter version", ""
        if kind == "merged":
            n, on_main = self.ahead(m), self.changed_on(self.main, c["file"])
            if n:
                return 0, f"{n} commit{'s' * (n != 1)} on {m['branch']} still to join {self.main_name}", ""
            return int(bool(on_main)), f"The work is in {self.main_name}" if on_main else f"{c['file']} is not in {self.main_name} yet", ""
        if kind == "tag":
            ok = c["name"] in self.tags
            return int(ok), f"The tag {c['name']} {'exists' if ok else 'is not made yet'}", ""
        return 0, f"Unknown check: {kind}", ""

    def built_once(self, m):
        self.made = getattr(self, "made", {})
        if m["id"] not in self.made:
            self.made[m["id"]] = self.built(m)
        return self.made[m["id"]]

    def warm(self):
        """Ask who wrote each line for several files at the same time."""
        jobs = [(self.places(m)[0][1], f) for m in self.road["members"] for f in self.repo.files(self.places(m)[0][1]) if owns(m, f) and not f.endswith(NOT_CODE)]
        with ThreadPoolExecutor(6) as pool:
            list(pool.map(lambda j: self.repo.writers(*j), jobs))

    def member(self, m):
        tasks, total = [], sum(t.get("hours", 1) for t in m["tasks"]) or 1
        for t in m["tasks"]:
            t = {k: v for k, v in t.items() if k != "found"}  # a copy, so nothing worked out here is ever saved
            try:
                part, why, bad = self.check(m, t)
            except (Problem, KeyError, ValueError, TypeError) as e:
                part, why, bad = 0, f"This check could not run: {e}", ""
            auto = (t.get("check") or {}).get("type", "manual") not in ("manual", "file")
            state = "done" if part >= 1 else "review" if not auto and (t.get("status") == "review" or t.get("found")) else "doing" if part or t.get("status") == "doing" else "todo"
            late = state in ("todo", "doing") and bool(t.get("due")) and t["due"] < self.today.isoformat()
            tasks.append({**t, "part": round(part, 3), "state": state, "why": why, "problem": bad, "auto": auto, "late": late,
                          "days": (date.fromisoformat(t["due"]) - self.today).days if t.get("due") else None,
                          "share": round(100 * t.get("hours", 1) / total, 1)})
        done = sum(t["part"] * t.get("hours", 1) for t in tasks)
        waiting = sum(t.get("hours", 1) for t in tasks if t["state"] == "review")
        due = sum(t.get("hours", 1) for t in tasks if first_due(t) and first_due(t) < self.today.isoformat())
        mine = [c for c in self.log_items if c["member"] == m["id"] and c["kind"] == "commit"]
        in_part = [c for c in self.log_items if m["id"] in c["parts"] and c["kind"] == "commit" and not c["first"]]
        built, broken = self.built_once(m)
        order = {"doing": 0, "todo": 1}
        left = sorted((t for t in tasks if t["state"] in order), key=lambda t: (not t.get("focus"), t.get("due") or "9", order[t["state"]]))
        return {**{k: m.get(k) for k in ("id", "name", "part", "about", "branch", "files", "emails", "avatar")},
                "percent": round(100 * done / total), "waiting": round(100 * waiting / total), "expected": round(100 * due / total),
                "tasks": tasks, "next": [t["id"] for t in left[:3]], "left": len(left), "built": built,
                "hours_left": round(sum((1 - t["part"]) * t.get("hours", 1) for t in tasks if t["state"] in order), 1),
                "hours": total, "wrote": sum(n for b in built for w, n in b["writers"] if w == m["name"]), "admin": m["id"] in self.road.get("admins", []), "started": bool(mine) or any(t["part"] and t["auto"] for t in tasks),
                "commits": len(mine), "added": sum(c["added"] for c in mine), "removed": sum(c["removed"] for c in mine),
                "last": mine[0]["at"] if mine else None, "part_commits": len(in_part),
                "helpers": sorted({c["who"] for c in in_part if c["member"] != m["id"]}),
                "now": self.now(m, tasks, in_part), "has_branch": m.get("branch") in self.refs, "ahead": self.ahead(m), "key": self.places(m)[0][1],
                "improve": self.improve(m, tasks, broken, mine), "path": self.path(m, tasks)}

    def now(self, m, tasks, in_part):
        """What this person is doing at present, only from what we really know."""
        doing = next((t for t in tasks if t["state"] == "doing" and not t["auto"]), None)
        if doing:
            return dict(say=f"Working on “{doing['title']}”", at=None)
        own = next((c for c in self.log_items if c["member"] == m["id"] and c["kind"] != "roadmap"), None)
        if own:
            return dict(say=("Last merged" if own["kind"] == "merge" else "Last pushed") + f" “{own['text']}”", at=own["at"])
        if in_part and any(t["part"] and t["auto"] for t in tasks):
            return dict(say=f"Files pushed by {in_part[0]['who']}", at=in_part[0]["at"])
        return dict(say="Nothing on GitHub yet", at=None)

    def built(self, m):
        """What is in this member's files now, on their branch or on main."""
        where, sha = self.places(m)[0]
        out, broken = [], []
        for f in self.repo.files(sha):
            if not owns(m, f):
                continue
            text = self.read(sha, f) if not f.endswith((".png", ".jpg", ".pdf", ".ico")) else ""
            item = dict(file=f, lines=len(text.splitlines()), where=where, changes=len(self.changed_on(sha, f)), functions=[])
            if f.endswith(".py"):
                item["functions"], bad = functions(text)
                if bad:
                    broken.append((f, bad))
            item["writers"] = []
            if not f.endswith(NOT_CODE) and text:
                lines = Counter()
                for (name, email), n in self.repo.writers(sha, f).items():
                    who = author_of(self.road, dict(name=name, email=email))
                    lines[who["name"] if who else name] += n
                item["writers"] = lines.most_common(6)
            item["todos"] = [dict(line=i, text=line.strip(" #/*<!->\"'")[:160]) for i, line in enumerate(text.splitlines(), 1)
                             if re.search(r"\b(TODO|FIXME)\b", line)][:20] if not f.endswith(NOT_CODE) else []
            out.append(item)
        return sorted(out, key=lambda i: (not i["functions"], -i["changes"])), broken

    def improve(self, m, tasks, broken, mine):
        out = []
        add = lambda level, text, where="": out.append(dict(level=level, text=text, where=where))
        for f, bad in broken:
            add("high", f"Python cannot read this file: {bad}", f)
        if m.get("branch") and m["branch"] not in self.refs and not any(t["auto"] and t["part"] for t in tasks):
            add("high", f"The branch {m['branch']} is not on GitHub yet. Push even unfinished work, so the team can see it.")
        failed = {}
        for t in tasks:
            if t["problem"]:
                failed.setdefault(t["problem"], t)
        for bad, t in failed.items():
            add("high", f"A test fails for “{t['title']}”. {bad}", t["check"].get("file") or "tests")
        late = [t for t in tasks if t["late"]]
        if late:
            add("high", f"{len(late)} task{'s are' if len(late) > 1 else ' is'} past the planned day. Oldest: “{late[0]['title']}”.")
        if self.ahead(m):
            add("medium", f"{self.ahead(m)} commits wait on {m['branch']}. Open a pull request, so they can join {self.main_name}.")
        for item in self.built_once(m)[0]:
            for t in item["todos"]:
                add("medium", t["text"], f"{item['file']} line {t['line']}")
            for f in item["functions"]:
                if f["lines"] > 60:
                    add("low", f"{f['name']}() is {f['lines']} lines long. Splitting it makes it easier to explain.", f"{item['file']} line {f['line']}")
                if not f["doc"] and not f["private"] and f["lines"] > 8 and not f["todo"]:
                    add("low", f"Add one line to {f['name']}() that says what it does. Judges may ask.", f"{item['file']} line {f['line']}")
        if mine and (self.today - when(mine[0]["at"]).date()).days >= 2 and any(t["state"] != "done" for t in tasks):
            add("medium", f"No push for {(self.today - when(mine[0]['at']).date()).days} days.")
        seen, unique = set(), []
        for i in out:
            if (i["text"], i["where"]) not in seen:
                seen.add((i["text"], i["where"]))
                unique.append(i)
        return sorted(unique, key=lambda i: ["high", "medium", "low"].index(i["level"]))

    def activity(self):
        out = []
        for c in self.commits:
            given = self.road.get("extra", {}).get(c["sha"][:12], {}).get("member")
            who = next((m for m in self.road["members"] if m["id"] == given), None) or author_of(self.road, c)
            code = [f for f in c["files"] if not f[0].endswith(NOT_CODE)]
            out.append(dict(kind="merge" if c["merge"] else "commit", at=c["at"], who=who["name"] if who else c["name"],
                            member=who["id"] if who else None, text=c["subject"], sha=c["sha"][:7], first=c["first"],
                            files=[f[0] for f in c["files"]][:40], added=sum(f[1] for f in code), removed=sum(f[2] for f in code),
                            parts=[m["id"] for m in self.road["members"] if any(owns(m, f[0]) for f in c["files"])]))
        for e in self.log:
            m = next((m for m in self.road["members"] if m["id"] == e.get("by")), None)
            out.append(dict(kind="roadmap", at=e["at"], who=m["name"] if m else e.get("name", "Someone"), member=e.get("by"),
                            text=e["text"], said=e.get("said", ""), parts=e.get("about", []), files=[], added=0, removed=0, sha="", first=False))
        return sorted(out, key=lambda i: when(i["at"]).timestamp(), reverse=True)

    def neutral(self, path):
        """Files that belong to everybody: tests, notes and project settings."""
        shared = self.road.get("shared", [])
        return (path.startswith(("tests/", "test/", "docs/", ".github/")) or path.split("/")[-1].lower() in ("readme.md", ".gitignore", "requirements.txt", "license", "package.json", "package-lock.json")
                or path in shared or any((t.get("check") or {}).get("file") == path for m in self.road["members"] for t in m["tasks"]))

    def extras(self):
        """Pushed work that the roadmap does not explain. The admin decides what it means."""
        decided, out = self.road.get("extra", {}), []
        for c in self.commits:
            if c["merge"] or c["first"]:
                continue
            files = [f[0] for f in c["files"] if not self.neutral(f[0])]
            who = author_of(self.road, c)
            nobody = [f for f in files if not any(owns(m, f) for m in self.road["members"])]
            others = sorted({m["name"] for f in files for m in self.road["members"] if who and m is not who and owns(m, f) and not owns(who, f)})
            why = []
            if not who and files: why.append(f"{c['name']} is not a team member")
            if nobody: why.append(f"{len(nobody)} file{'s' * (len(nobody) != 1)} that nobody planned: {', '.join(nobody[:3])}")
            if others: why.append(f"Changes in the part of {', '.join(others)}")
            if not why:
                continue
            parts = Counter(m["id"] for f in files for m in self.road["members"] if owns(m, f))
            fits = who["id"] if who else parts.most_common(1)[0][0] if parts else None
            advice = ("Choose who did this, so it counts for the right person." if not who else
                      "This looks new. Add it if the project needs it, and keep it as extra if it is only nice to have." if nobody else
                      f"Ask {others[0]} if this change is fine. It is probably help, not a new task.")
            key = c["sha"][:12]
            out.append(dict(sha=key, at=c["at"], who=who["name"] if who else c["name"], member=who["id"] if who else None, fits=fits, title=c["subject"], why=why,
                            advice=advice, decision=decided.get(key, {}).get("decision"), given=decided.get(key, {}).get("member"),
                            added=sum(f[1] for f in c["files"] if not f[0].endswith(NOT_CODE))))
        return out

    def path(self, m, tasks):
        """Is this member working in the right place, and is the part connected to the project?"""
        out = []
        add = lambda ok, good, bad: out.append(dict(ok=ok, text=good if ok else bad))
        branch = self.refs.get(m.get("branch", ""))
        own = [c for c in self.commits if not c["merge"] and not c["first"] and author_of(self.road, c) is m]
        if m.get("branch"):
            add(bool(branch) or bool(own), f"Uses the branch {m['branch']}", f"The branch {m['branch']} is not on GitHub yet")
        if branch and own:
            there = self.repo.inside(branch) | self.repo.inside(self.main)
            lost = [c for c in own if c["sha"] not in there]
            add(not lost, "All pushes are on the right branch", f"{len(lost)} push{'es' * (len(lost) != 1)} went to another branch")
        if own:
            away = sorted({f[0] for c in own for f in c["files"] if not self.neutral(f[0]) and not owns(m, f[0])})
            add(not away, "Changes stay in their own files", f"Also changed files outside this part: {', '.join(away[:3])}" + (f" and {len(away) - 3} more" if len(away) > 3 else ""))
        ahead = self.ahead(m)
        if own or branch:
            add(not ahead, f"All pushed work is in {self.main_name}", f"{ahead} commit{'s' * (ahead != 1)} still to join {self.main_name}")
        code = [f for f in m.get("files", []) if f.endswith(".py")]
        rest = [f for f in self.repo.files(self.main) if f.endswith(".py") and not f.startswith("tests/") and not f.split("/")[-1].startswith("test_")]
        for f in code[:4]:
            name = f.split("/")[-1][:-3]
            if f in rest and "__main__" not in self.read(self.main, f):
                used = any(re.search(rf"^\s*(from|import)\b.*\b{re.escape(name)}\b", self.read(self.main, o), re.M) for o in rest if o != f)
                add(used, f"{f} is connected to the app", f"{f} is not used by any other file yet")
        broken = [t for t in tasks if t["problem"]]
        if any((t.get("check") or {}).get("type") == "test" for t in tasks):
            add(not broken, "No test fails for this part", f"{len(broken)} task{'s' * (len(broken) != 1)} with a failing test")
        return out

    def risks(self, members):
        """The usual group project problems, found from facts."""
        out = []
        add = lambda level, title, text, who=None: out.append(dict(level=level, title=title, text=text, member=who))
        for m in members:
            if not m["started"]:
                add("high", f"{m['name']} has nothing on GitHub yet", "They may have work on their laptop. Ask them to push it, even if it is not finished.", m["id"])
            elif m["expected"] - m["percent"] - m["waiting"] >= 15:
                add("medium", f"{m['name']} is behind the plan", f"{m['percent']}% done, and the plan says {m['expected']}% by now.", m["id"])
        bad = []
        for f in self.repo.files(self.main):
            if f.endswith(".py"):
                e = functions(self.read(self.main, f))[1]
                if e:
                    bad.append(f"{f} {e}")
        if bad:
            add("high", f"{self.main_name} has broken code", "; ".join(bad[:3]))
        open_branches = {b: s for b, s in self.refs.items() if b not in (self.main_name, BRANCH)}
        touched = defaultdict(set)
        for b, s in open_branches.items():
            for f in self.repo.git("diff", "--name-only", f"{self.main}...{s}", ok=True).splitlines():
                touched[f].add(b)
        clash = [f for f, bs in touched.items() if len(bs) > 1]
        if clash:
            add("medium", "Two branches change the same file", f"{', '.join(clash[:3])}. Talk before you merge, or one person's work can be lost.")
        n = Counter(c["who"] for c in self.log_items if c["kind"] == "commit" and not c["first"])
        total = sum(n.values())
        if total >= 8 and len(members) > 2 and n.most_common(1)[0][1] / total > .6:
            add("low", f"{n.most_common(1)[0][0]} made {round(100 * n.most_common(1)[0][1] / total)}% of the commits", "Check that everyone can explain the project, not only one person.")
        end = self.road.get("end")
        left = sum(m["hours_left"] for m in members)
        if end:
            days = (date.fromisoformat(end) - self.today).days + 1
            if days > 0:
                worst = max(members, key=lambda m: m["hours_left"], default=None)
                if worst and worst["hours_left"] / days > 3:
                    add("high", f"{worst['name']} needs {worst['hours_left'] / days:.1f} hours a day", f"{worst['hours_left']:g} hours are left and {days} day{'s' * (days != 1)} remain. Move a task to someone with less work.", worst["id"])
            elif left:
                add("high", "The end date has passed", f"{left:g} hours of work are still open.")
        return sorted(out, key=lambda r: ["high", "medium", "low"].index(r["level"]))

    def days(self, members):
        """One row for each day: what was planned, and what each person pushed."""
        start = date.fromisoformat(self.road["start"]) if self.road.get("start") else self.today
        dates = [when(c["at"]).date() for c in self.log_items]
        start = min([start, *dates]) if dates else start
        end = max(self.today, date.fromisoformat(self.road["end"]) if self.road.get("end") else self.today)
        start = max(start, end - timedelta(days=60))
        total = sum(t.get("hours", 1) for m in members for t in m["tasks"]) or 1
        out, plan = [], 0
        for i in range((end - start).days + 1):
            d = (start + timedelta(days=i)).isoformat()
            due = [t for m in members for t in m["tasks"] if t.get("due") == d]
            plan = sum(t.get("hours", 1) for m in members for t in m["tasks"] if first_due(t) and first_due(t) <= d)
            row = dict(date=d, plan=round(100 * plan / total), members={})
            for m in members:
                pushed = [c for c in self.log_items if c["member"] == m["id"] and c["kind"] == "commit" and c["at"][:10] == d]
                row["members"][m["id"]] = dict(commits=len(pushed), added=sum(c["added"] for c in pushed),
                                               texts=[c["text"] for c in pushed], due=[t["id"] for t in due if t in m["tasks"]])
            out.append(row)
        seen = {}
        for e in self.log:
            if "percent" in e:
                seen[e["at"][:10]] = e["percent"]
        for row in out:
            row["real"] = seen.get(row["date"])
        return out

    def result(self):
        self.log_items = self.activity()
        self.warm()
        members = [self.member(m) for m in self.road["members"]]
        hours = sum(m["hours"] for m in members) or 1
        overall = round(sum(sum(t["part"] * t.get("hours", 1) for t in m["tasks"]) for m in members) / hours * 100)
        days = self.days(members)
        today = next((d for d in days if d["date"] == self.today.isoformat()), None)
        if today:
            today["real"] = overall
        return dict(project=self.road["project"], goal=self.road.get("goal", ""), start=self.road.get("start"), end=self.road.get("end"),
                    today=self.today.isoformat(), main=self.main_name, overall=overall, members=members, days=days,
                    expected=next((d["plan"] for d in reversed(days) if d["date"] < self.today.isoformat()), 0),
                    hours_left=round(sum(m["hours_left"] for m in members), 1), activity=self.log_items[:400],
                    approvals=[dict(member=m["id"], name=m["name"], task=t["id"], title=t["title"], note=t.get("note", ""), by=t.get("by", ""))
                               for m in members for t in m["tasks"] if t["state"] == "review"],
                    merges=[dict(member=m["id"], name=m["name"], branch=m["branch"], ahead=m["ahead"]) for m in members if m["ahead"]],
                    risks=self.risks(members), extras=self.extras(), meetings=self.road.get("meetings", []), admins=self.road.get("admins", []),
                    checked=datetime.now(timezone.utc).isoformat())


def report(s):
    """PROGRESS.md, so anyone can read the progress on GitHub from a phone."""
    bar = lambda p: "█" * round(p / 10) + "░" * (10 - round(p / 10))
    clean = lambda t: str(t).replace("|", "/").replace("\n", " ")
    mark = {"done": "x", "review": " ", "doing": " ", "todo": " "}
    out = [f"# {s['project']}: {s['overall']}% done", "", f"Checked on {s['today']}. The plan says {s['expected']}% by now.", "",
           "| Member | Part | Done | Waiting for approval | Next task |", "|---|---|---|---|---|"]
    for m in s["members"]:
        nxt = next((t["title"] for t in m["tasks"] if m["next"] and t["id"] == m["next"][0]), "Nothing left")
        out.append(f"| {clean(m['name'])} | {clean(m['part'])} | {bar(m['percent'])} {m['percent']}% | {m['waiting']}% | {clean(nxt)} |")
    last = next((g for g in reversed(s["meetings"]) if g["status"] == "ended"), None)
    if last:
        names = {m["id"]: m["name"] for m in s["members"]}
        out += ["", f"## Last meeting: {clean(last['title'])}", ""] + [f"- **{clean(names[i])}:** {clean(t['title'])}, by {t['due']}" for i, t in last["tasks"].items() if i in names]
    if s["risks"]:
        out += ["", "## Needs attention", ""] + [f"- **{r['title']}.** {r['text']}" for r in s["risks"]]
    for m in s["members"]:
        out += ["", f"## {m['name']}: {m['percent']}%", ""]
        for t in m["tasks"]:
            extra = {"review": " (waiting for approval)", "doing": f" ({round(t['part'] * 100)}%)" if t["part"] else " (started)"}.get(t["state"], "")
            out.append(f"- [{mark[t['state']]}] {t['title']}{extra}. {t['why']}")
    return "\n".join(out) + "\n"
