"""Collabrix: shows a team who finished what, from their GitHub project.

Start it with:  python collabrix.py
It opens http://127.0.0.1:5077 on this computer only. It needs Python 3.10 or newer and Git, nothing else.
"""
import base64
import hashlib
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import ai as ai_tools
import changes
from engine import BRANCH, HIDE, Analysis, Problem, Repo, Tests, author_of, check_address, report

HERE = Path(__file__).resolve().parent
HOME = Path(os.getenv("COLLABRIX_HOME") or Path.home() / ".collabrix")
PORT = int(os.getenv("COLLABRIX_PORT", "5077"))
TOKEN = secrets.token_hex(16)
# The meeting room asks this free public service to introduce the browsers to each other. Voice, screens and chat then go straight between them.
PEER = os.environ.get("COLLABRIX_PEER", "")  # host:port of your own PeerJS server, if you run one
MEET = f"http://{PEER} ws://{PEER}" if PEER else "https://0.peerjs.com wss://0.peerjs.com"
KINDS = {".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml"}


def make_code(url, member):
    """An invite: the project's address and the person's place in it. It is not a password. GitHub still decides who gets in."""
    short = re.sub(r"\.git$", "", url[19:]) if url.startswith("https://github.com/") else url
    text = f"{short}|{member}"
    return "CBX-" + base64.urlsafe_b64encode(hashlib.sha256(text.encode()).digest()[:3] + text.encode()).decode().rstrip("=")


def read_code(code):
    try:
        raw = base64.urlsafe_b64decode(code[4:] + "=" * (-len(code[4:]) % 4))
        text = raw[3:].decode()
        if hashlib.sha256(raw[3:]).digest()[:3] != raw[:3]: raise ValueError
        short, member = text.rsplit("|", 1)
    except ValueError:
        raise Problem("This join code is not complete. Copy the whole code again.")
    return (short if re.match(r"https://|git@|/|[A-Za-z]:", short) else "https://github.com/" + short), member


class App:
    def __init__(self):
        HOME.mkdir(parents=True, exist_ok=True)
        self.file = HOME / "settings.json"
        try:
            self.set = json.loads(self.file.read_text("utf-8"))
        except (OSError, ValueError):
            self.set = {}
        self.set.setdefault("projects", {})
        self.set.setdefault("keys", [])
        self.ai = ai_tools.AI(self.set["keys"])
        self.lock = threading.RLock()
        self.queue_lock = threading.RLock()
        self.version, self.busy, self.error, self.state, self.reviews = 1, "", "", None, {}
        self.repo = self.tests = self.road = None
        self.log, self.parent, self.seen = [], None, None
        self.heads, self.looked, self.access, self.inside, self.wrong = None, 0, None, None, [0, 0]
        self.open(self.set.get("current"))

    def keep(self):
        tmp = self.file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.set, indent=1), "utf-8")
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
        tmp.replace(self.file)

    @property
    def mine(self):
        return self.set["projects"].get(self.set.get("current"), {})

    def open(self, name):
        if not name or name not in self.set["projects"] or not (HOME / name / "code").exists():
            return
        with self.lock:
            self.set["current"], self.inside = name, None
            self.repo = Repo(HOME / name / "code")
            venv = HOME / name / "tools" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
            self.tests = Tests(self.repo, HOME / name / "tests.json", venv if venv.exists() else sys.executable)
            self.tests.on = bool(self.mine.get("tests"))
            self.state, self.seen, self.road, self.heads, self.access = None, None, None, None, None
            try:
                self.reviews = json.loads((HOME / name / "reviews.json").read_text("utf-8"))
            except (OSError, ValueError):
                self.reviews = {}
            self.keep()

    def connect(self, url):
        member = None
        found = re.search(r"CBX-[\w-]+", url)
        if found:  # people often paste the whole WhatsApp message
            url, member = read_code(found[0])
        url = check_address(url)
        base = re.sub(r"\.git$", "", url.rstrip("/\\")).replace("\\", "/")
        name = re.sub(r"[^\w-]+", "-", "-".join(re.split(r"[/:]", base)[-2:])).strip("-").lower()
        if not (HOME / name / "code").exists():
            self.say("Copying the project from GitHub")
            Repo.clone(url, HOME / name / "code")
        self.set["projects"].setdefault(name, {"url": url, "title": base.split("/")[-1], "me": None, "tests": False})
        self.open(name)
        self.scan()
        if member and not self.signed_in() and self.road and member in [m["id"] for m in self.road["members"]]:
            self.mine["me"] = member
            self.keep()

    def say(self, text):
        self.busy = text
        self.version += 1

    def scan(self, fetch=True, force=False):
        """Look at GitHub again. Runs in the background and never twice at once."""
        if not self.repo:
            return
        with self.lock:
            try:
                if fetch:
                    self.repo.fetch()
                self.parent, self.road, self.log = self.repo.tracker()
                now = (tuple(sorted(self.repo.refs().items())), self.tests.on, time.strftime("%Y-%m-%d"))
                if self.road and (force or now != self.seen or not self.state):
                    self.say("Checking the work" if self.tests.on else "Reading the commits")
                    self.state = Analysis(self.repo, self.tests, self.road, self.log).result()
                    self.seen = now
                    if self.mine.get("me") not in [m["id"] for m in self.road["members"]]:
                        self.mine["me"] = self.guess_me()
                        self.keep()
                self.error = ""
            except Problem as e:
                self.error = str(e)
            except Exception as e:  # keep the window alive and say what happened
                self.error = f"Something went wrong: {type(e).__name__}: {e}"
            finally:
                self.busy = ""
                self.version += 1
        if self.set.get("auto_review") and self.state and self.ai.keys:
            me = self.mine.get("me")
            old = self.reviews.get(me, {})
            m = next((m for m in self.state["members"] if m["id"] == me), None)
            if m and m["built"] and old.get("key") != m["key"]:
                try:
                    self.ask_review(me)
                except Problem:
                    pass

    def look(self):
        """Every few seconds: is there anything new on GitHub? Only then do the full check."""
        if not self.repo:
            return
        if self.repo.dir and (self.heads is None or self.seen is None or self.seen[2] != time.strftime("%Y-%m-%d")):
            self.scan()
        if self.access is None:
            self.access = self.repo.can_save()
            self.version += 1
        try:
            heads = self.repo.news()
            self.looked = time.time()
            if self.error:
                self.error, self.version = "", self.version + 1
            if heads != self.heads:
                if self.heads is not None:
                    self.scan()
                self.heads = heads
        except Problem as e:
            if self.error != str(e):
                self.error, self.version = str(e), self.version + 1

    def guess_me(self):
        email = self.repo.git("config", "user.email", ok=True).strip().lower()
        name = self.repo.git("config", "user.name", ok=True).strip()
        m = author_of(self.road, dict(email=email, name=name))
        return m["id"] if m else None

    # ---- first time set up -------------------------------------------
    def suggestion(self):
        """A first roadmap: a ready one if we have it, or the people in the commit history."""
        title = self.mine.get("title", "Project")
        ready = HERE / "templates" / (re.sub(r"\W+", "_", title).lower() + ".json")
        if ready.exists():
            return json.loads(ready.read_text("utf-8"))
        people, today = {}, time.strftime("%Y-%m-%d")
        for c in self.repo.commits():
            if not c["merge"] and "noreply@anthropic" not in c["email"] and "[bot]" not in c["name"]:
                p = people.setdefault(c["email"], dict(name=c["name"], files={}))
                for f in c["files"]:
                    p["files"][f[0]] = p["files"].get(f[0], 0) + 1
        best = {}
        for e, p in people.items():
            for f, n in p["files"].items():
                if n > best.get(f, (0, ""))[0]:
                    best[f] = (n, e)
        main, branches = self.repo.main(), self.repo.refs()
        members = []
        for i, (e, p) in enumerate(people.items(), 1):
            branch = next((b for b in branches if b not in (main, BRANCH) and p["name"].split()[0].lower() in b.lower()), "")
            members.append(dict(id=f"m{i}", name=p["name"], part="", about="", branch=branch, emails=[e], aliases=[], tasks=[],
                                files=sorted(f for f, (n, who) in best.items() if who == e)[:60]))
        return dict(version=1, project=title.replace("_", " ").replace("-", " "), goal="", start=today, end=None, admins=["m1"], members=members or
                    [dict(id="m1", name="Me", part="", about="", branch="", emails=[], aliases=[], tasks=[], files=[])])

    def begin(self, given):
        """Create the team-tracker branch with the first roadmap."""
        base = self.suggestion()
        have = {m["id"]: m for m in base["members"]}
        members = []
        for i, g in enumerate(given.get("members", [])[:30], 1):
            name = " ".join(str(g.get("name", "")).split())[:60]
            if not name:
                continue
            m = have.get(g.get("id")) or dict(emails=[], aliases=[], tasks=[], files=[], about="")
            n = max([int(x["id"][1:]) for x in members] + [int(h[1:]) for h in have], default=0) + 1
            members.append({**m, "id": m.get("id") or f"m{n}", "name": name, "part": str(g.get("part", ""))[:60], "branch": str(g.get("branch", ""))[:100]})
        if not members:
            raise Problem("Add at least one member.")
        ids = [m["id"] for m in members]
        admin = given.get("admin") if given.get("admin") in ids else ids[0]
        road = {**base, "project": str(given.get("project") or base["project"])[:80], "members": members, "admins": [admin]}
        for k in ("start", "end"):
            if given.get(k):
                road[k] = changes.good_date(given[k])
        if road.get("end") and road["start"] > road["end"]:
            raise Problem("The end date is before the start date.")
        me = given.get("me") if given.get("me") in ids else admin
        lock = changes.make_lock(str(given.get("password") or ""))
        next(m for m in members if m["id"] == me)["lock"] = lock
        self.say("Creating the tracker on GitHub")
        with self.lock:
            self.repo.fetch()
            if self.repo.tracker()[1]:
                raise Problem("Someone in your team already started the tracker. Refresh to join it.")
            log = [dict(at=changes.entry(me, [""], [], "", 0)["at"], by=me, text="Started the roadmap", said="", about=[])]
            state = Analysis(self.repo, self.tests, road, log, run_tests=False).result()
            if not self.repo.save(None, self.files(road, log, state), "Start the roadmap", {"name": road["project"]}):
                raise Problem("Someone else started it at the same moment. Refresh to join.")
            self.let_in(me, lock, bool(given.get("keep")))
        self.scan(fetch=False)

    @staticmethod
    def files(road, log, state):
        return {"roadmap.json": json.dumps(road, indent=1, ensure_ascii=False) + "\n",
                "log.jsonl": "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in log), "PROGRESS.md": report(state)}

    # ---- changing the roadmap -----------------------------------------
    def understand(self, text, use_ai=False):
        text = " ".join(str(text).split())[:600]
        if not text:
            raise Problem("Say or type a change first.")
        me = self.need_me()
        clean = ""
        try:
            if use_ai:
                raise Problem("")
            fixed = changes.repair(self.road, text)
            clean = fixed if fixed != text else ""
            ops, how = changes.understand(self.road, fixed, me), "rules"
            changes.apply(self.road, ops, me)
        except Problem as first:
            if not self.ai.keys:
                raise
            try:
                answer = self.ai.ask(changes.prompt(self.road, me, changes.date.today()), text, 900)
                ops, how, clean = changes.from_ai(answer), "AI", " ".join(str(answer.get("clean") or "").split())[:300]
            except Problem as second:
                if any(w in str(second) for w in ("The key", "AI service", "Ollama")):
                    raise Problem(f"{first} The AI cannot help right now, but simple sentences still work.".strip())
                raise
        _, said, _ = changes.apply(self.road, ops, me)
        return dict(ops=ops, said=said, how=how, text=text, clean=clean)

    def read_plan(self, text, use_ai=False):
        """A pasted roadmap becomes a list of new tasks. The person checks it before it is saved."""
        me, text = self.need_me(), str(text)[:20_000]
        ops, notes, how = [], [], "rules"
        if not use_ai:
            ops, notes = changes.read_roadmap(self.road, text, me, changes.date.today())
        if not ops and self.ai.keys and not notes:
            answer = self.ai.ask(changes.prompt(self.road, me, changes.date.today()) + "\n" + changes.PLAN, text[:9000], 4000)
            ops, how = changes.from_ai(answer)[:120], "AI"
        if not ops:
            raise Problem(notes[0] if notes else "I found no tasks. Write one task on each line, under the name of the person.")
        ops = ops[:120]
        return dict(ops=ops, said=changes.apply(self.road, ops, me)[1], notes=notes, how="AI" if how == "AI" else "", text="Pasted a roadmap")

    def organise(self):
        """The AI suggests a tidier roadmap. Finished tasks stay as they are, and a person confirms every change."""
        me, s = self.need_me(), self.state
        if not s: raise Problem("Wait until the first check is finished.")
        if me not in self.road.get("admins", []): raise Problem("Only the admin can organise the whole roadmap.")
        done = {t["id"] for m in s["members"] for t in m["tasks"] if t["state"] in ("done", "review")}
        facts = "\n".join(f"{m['name']}: " + "; ".join(f"{t['id']} {t['state']} {t['hours']:g}h {t.get('due') or 'no day'}" for t in m["tasks"]) for m in s["members"])
        answer = self.ai.ask(changes.prompt(self.road, me, changes.date.today()) + "\n" + changes.TIDY, f"Last day: {s['end']}\n{facts}", 4000, deep=True)
        ops = [o for o in changes.from_ai(answer) if o["op"] in ("edit", "add") and o.get("task") not in done and not (s["end"] and str(o.get("due", "")) > s["end"])]
        adds = [o for o in ops if o["op"] == "add"][:5]
        ops = [o for o in ops if o["op"] == "edit"][:80] + adds
        if not ops: raise Problem("The AI found nothing to improve. The roadmap is already in order.")
        return dict(ops=ops, said=changes.apply(self.road, ops, me)[1], how="AI", text="Organised with AI", clean=" ".join(str(answer.get("clean") or "").split())[:300])

    def plan(self, who, a_day):
        me = self.need_me()
        if not self.state: raise Problem("Wait until the first check is finished.")
        if who != me and me not in self.road.get("admins", []): raise Problem("Only the admin can plan for the whole team.")
        ops, notes = changes.schedule(self.state, who, a_day, changes.date.today())
        said = changes.apply(self.road, ops, me)[1] if ops else []
        return dict(ops=ops, said=said, notes=notes, how="", text="Fix the schedule")

    # ---- registering and signing in ---------------------------------------
    def lock_of(self, member):
        return next((m.get("lock") for m in (self.road or {}).get("members", []) if m["id"] == member), None)

    def signed_in(self):
        """True only for the person who gave the right password for the chosen name."""
        me = self.mine.get("me")
        lock = self.lock_of(me)
        if not lock: return False
        return self.inside == (me, lock["hash"]) or self.mine.get("keep") == [me, lock["salt"]]

    def register(self, member, password, keep=False):
        """The first time: a member chooses their own name and password."""
        changes.find_member(self.road or {"members": []}, member)
        if self.lock_of(member): raise Problem("This name is already registered. Sign in with its password, or ask the admin to reset it.")
        lock = changes.make_lock(str(password))
        self.change([dict(op="lock", lock=lock)], as_member=member)
        self.let_in(member, lock, keep)

    def sign_in(self, member, password, keep=False):
        if self.wrong[1] > time.time(): raise Problem(f"Too many wrong passwords. Wait {int(self.wrong[1] - time.time()) + 1} seconds.")
        lock = self.lock_of(member)
        if not lock: raise Problem("This name is not registered yet. Choose a password for it.")
        if not changes.opens(password, lock):
            self.wrong[0] += 1
            if self.wrong[0] % 5 == 0: self.wrong[1] = time.time() + 30 * self.wrong[0] / 5
            raise Problem("This password is not right.")
        self.let_in(member, lock, keep)

    def let_in(self, member, lock, keep):
        self.wrong, self.inside, self.mine["me"] = [0, 0], (member, lock["hash"]), member
        self.mine["keep"] = [member, lock["salt"]] if keep else None
        self.keep()

    def sign_out(self):
        self.inside, self.mine["keep"] = None, None
        self.keep()

    def look_at(self, picture, text=""):
        """A screenshot becomes a list of changes. The person still checks and confirms them."""
        me = self.need_me()
        if not re.fullmatch(r"data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+", str(picture)):
            raise Problem("Choose a picture: PNG, JPG or WebP.")
        answer = self.ai.ask(changes.prompt(self.road, me, changes.date.today()) + "\n" + changes.PICTURE,
                             " ".join(str(text).split())[:400] or "Read this screenshot.", 2500, picture=picture)
        ops = changes.from_ai(answer)[:10]
        _, said, _ = changes.apply(self.road, ops, me)
        clean = " ".join(str(answer.get("clean") or "").split())[:300]
        return dict(ops=ops, said=said, how="AI", text="a screenshot", clean=clean)

    def need_me(self):
        me = self.mine.get("me")
        if not self.road or me not in [m["id"] for m in self.road["members"]]:
            raise Problem("Choose your name first.")
        if not self.signed_in(): raise Problem("Sign in first.")
        return me

    def change(self, ops, text="", as_member=None):
        me = as_member or self.need_me()
        with self.lock:
            for _ in range(5):
                self.repo.fetch()
                parent, road, log = self.repo.tracker()
                new, said, about = changes.apply(road, ops, me)
                state = Analysis(self.repo, self.tests, new, log, run_tests=False).result()
                log = [*log, changes.entry(me, said, about, text, state["overall"])]
                who = changes.find_member(new, me)
                if self.repo.save(parent, self.files(new, log, state), said[0][:72], who):
                    break
            else:
                raise Problem("Many people are saving at once. Try again in a moment.")
        self.scan(fetch=False)
        return said

    def publish(self):
        """Refresh PROGRESS.md on GitHub without changing the roadmap."""
        me = self.need_me()
        with self.lock:
            self.repo.fetch()
            parent, road, log = self.repo.tracker()
            state = Analysis(self.repo, self.tests, road, log).result()
            log = [*log, changes.entry(me, [f"Shared the progress report: {state['overall']}% done"], [], "", state["overall"])]
            if not self.repo.save(parent, self.files(road, log, state), f"Progress: {state['overall']}%", changes.find_member(road, me)):
                raise Problem("Someone saved at the same moment. Try again.")
        self.scan(fetch=False)

    # ---- reviews that wait for the AI limit ---
    def ask_review(self, who):
        """Review now, or put it on the waiting list when every key is used up."""
        try:
            done = self.review(who)
            self.wait_for(who, False)
            return done or {}
        except ai_tools.Limit:
            self.wait_for(who, True)
            return dict(said="The AI limit is over for now. This review is on the waiting list and finishes by itself.")

    def wait_for(self, who, on):
        with self.queue_lock:
            line = [w for w in self.mine.get("waiting", []) if w != who] + ([who] if on else [])
            if self.set.get("current") and line != self.mine.get("waiting", []):
                self.mine["waiting"] = line  # kept on disk, so closing the laptop does not lose it
                self.keep()
                self.version += 1

    def go_on(self):
        """Finish one waiting review when a key is free again."""
        line = self.mine.get("waiting", [])
        if not line or not self.state or self.ai.free_in() != 0:
            return
        who = line[0]
        try:
            self.ask_review(who)
        except Problem as e:  # not a limit, so waiting would not help
            self.wait_for(who, False)
            self.error, self.version = f"A waiting review stopped: {e}", self.version + 1

    # ---- AI review --------------------------------------------------------
    def review(self, who):
        s = self.state
        if not s:
            raise Problem("Wait until the first check is finished.")
        if who == "team":
            key = f"{s['overall']}:{len(s['activity'])}"
            facts = dict(project=s["project"], goal=s["goal"], done=s["overall"], plan=s["expected"], today=s["today"], end=s["end"],
                         members=[dict(id=m["id"], name=m["name"], part=m["part"], done=m["percent"], waiting=m["waiting"], hours_left=m["hours_left"], on_github=m["started"],
                                       next=[t["title"] for t in m["tasks"] if t["id"] in m["next"]]) for m in s["members"]],
                         problems=[r["title"] for r in s["risks"]], work_outside_the_plan=[f"{x['who']}: {x['title']} ({x['why'][0]})" for x in s["extras"] if not x["decision"]][:8], recent=[f"{a['who']}: {a['text']}" for a in s["activity"][:12]])
            system, text = ai_tools.TEAM, json.dumps(facts, ensure_ascii=False)
        else:
            m = next((m for m in s["members"] if m["id"] == who), None)
            if not m:
                raise Problem("That member is not in the team.")
            old, files = self.reviews.get(who, {}), [b["file"] for b in m["built"] if b["functions"]]
            key, code, room = m["key"], [], 14000  # the free Groq plan allows about 8,000 tokens a minute
            for b in m["built"]:
                if b["functions"] and room > 0:
                    text = self.repo.show(m["key"], b["file"])[:room]
                    room -= len(text)
                    code.append(f"--- {b['file']}\n{text}")
            facts = dict(member=m["name"], part=m["part"], about=m["about"], done=m["percent"],
                         tasks=[dict(title=t["title"], state=t["state"], why=t["why"], problem=t["problem"]) for t in m["tasks"]])
            code, label = "\n".join(code), "Code"
            if files and re.fullmatch("[0-9a-f]{40,64}", old.get("key", "")) and old["key"] != key:
                diff = self.repo.git("diff", "-U4", old["key"], key, "--", *files, ok=True)
                if diff and len(diff) < len(code) * .6:  # send only what changed, so the free limit lasts longer
                    outline = "\n".join(f"{b['file']}: " + ", ".join(f["name"] for f in b["functions"]) for b in m["built"] if b["functions"])
                    before = json.dumps(dict(now=old["now"], improve=[i["title"] for i in old["improve"]]), ensure_ascii=False)
                    code, label = f"{outline}\nYour last review: {before}\n{diff}", "Changes since your last review"
            system, text = ai_tools.REVIEW, json.dumps(facts, ensure_ascii=False) + f"\n\n{label}:\n{code}"
        same = hashlib.sha256(text.encode()).hexdigest()
        if self.reviews.get(who, {}).get("same", "never") in (same, "after " + key):
            return dict(said="Nothing has changed since the last review, so no AI call was used.")
        answer = self.ai.ask(system, text, deep=True)
        if who != "team" and label != "Code":  # the next time, this full view is what "nothing changed" means
            same = "after " + key
        self.reviews[who] = {**ai_tools.clean_review(answer), "key": key, "same": same, "at": time.strftime("%Y-%m-%d %H:%M")}
        (HOME / self.set["current"] / "reviews.json").write_text(json.dumps(self.reviews, ensure_ascii=False), "utf-8")
        self.version += 1

    # ---- settings ------------------------------------------------------------
    def prepare(self):
        """Turn test checks on, with the packages from the project's requirements.txt in a separate place."""
        self.need_me()
        name = self.set["current"]

        def work():
            try:
                self.say("Preparing the tests. The first time can take a few minutes")
                tools = HOME / name / "tools"
                python = tools / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
                if not python.exists():
                    subprocess.run([sys.executable, "-m", "venv", str(tools)], check=True, capture_output=True, **HIDE)
                need = HOME / name / "requirements.txt"
                need.write_text(self.repo.show(self.repo.refs()[self.repo.main()], "requirements.txt"), "utf-8")
                r = subprocess.run([str(python), "-m", "pip", "install", "-q", "--disable-pip-version-check", "pytest", "-r", str(need)],
                                   capture_output=True, timeout=1800, **HIDE)
                if r.returncode:
                    raise Problem("The test tools could not be installed: " + r.stderr.decode("utf-8", "replace").strip().splitlines()[-1][:200])
                self.set["projects"][name]["tests"] = True
                self.keep()
                if self.set["current"] == name:
                    self.tests.python, self.tests.on = python, True
                    self.scan(force=True)
            except (Problem, OSError, subprocess.SubprocessError) as e:
                self.busy, self.error = "", str(e)
                self.version += 1
        threading.Thread(target=work, daemon=True).start()

    def add_key(self, key):
        key = str(key).strip()
        ai_tools.service(key)
        if key in self.set["keys"]:
            raise Problem("This key is already added.")
        if len(self.set["keys"]) >= 5:
            raise Problem("Five keys is the limit. Remove one first.")
        self.set["keys"].append(key)
        self.keep()
        self.ai.set(self.set["keys"])

    def about(self):
        me = self.mine.get("me")
        admin = bool(self.road and me in self.road.get("admins", []))
        stage = "connect" if not self.repo else "setup" if not self.road else "ready" if self.signed_in() else "signin"
        admin = admin and stage == "ready"
        out = dict(waiting=self.mine.get("waiting", []), free_in=self.ai.free_in(), codes={m["id"]: make_code(self.mine.get("url", ""), m["id"]) for m in self.road["members"]} if admin else {}, version=self.version, looked=self.looked, stage=stage, busy=self.busy, error=self.error, me=me, admin=admin, keys=self.ai.about(),
                   tests=bool(self.tests and self.tests.on), auto_review=bool(self.set.get("auto_review")), git_email=self.repo.git("config", "user.email", ok=True).strip().lower() if self.repo else "", url=self.mine.get("url", ""), access=self.access, phone=Phone.link, peer=PEER,
                   projects=[dict(id=k, title=v["title"], on=k == self.set.get("current")) for k, v in self.set["projects"].items()],
                   reviews=self.reviews if admin else {k: v for k, v in self.reviews.items() if k == me}, state=self.state)
        if stage == "signin":  # nothing about the work is shown before the password
            out.update(state=None, reviews={}, waiting=[], phone="", people=[dict(id=m["id"], name=m["name"], admin=m["id"] in self.road.get("admins", []), registered=bool(m.get("lock"))) for m in self.road["members"]])
            out["title"] = self.road["project"]
        if admin: out["registered"] = [m["id"] for m in self.road["members"] if m.get("lock")]
        if stage == "setup" and not self.busy:
            s = self.suggestion()
            out["suggest"] = {**s, "members": [{k: m.get(k) for k in ("id", "name", "part", "branch")} | {"tasks": len(m["tasks"])} for m in s["members"]]}
        return out

    OPEN = ("connect", "open", "begin", "register", "sign_in", "sign_out", "refresh", "access")

    def do(self, name, b):
        if name not in self.OPEN: self.need_me()
        if name == "change" and any(isinstance(o, dict) and o.get("op") == "lock" for o in b.get("ops") or []): raise Problem("Change the password in Settings.")
        if name == "connect": self.connect(str(b.get("url", "")))
        elif name == "open": self.open(b.get("id")); self.scan()
        elif name == "begin":
            try: self.begin(b)
            finally: self.busy = ""
        elif name == "register": self.register(b.get("member"), b.get("password", ""), bool(b.get("keep")))
        elif name == "sign_in": self.sign_in(b.get("member"), b.get("password", ""), bool(b.get("keep")))
        elif name == "sign_out": self.sign_out()
        elif name == "password":
            me = self.need_me()
            if not changes.opens(b.get("old", ""), self.lock_of(me)): raise Problem("The old password is not right.")
            lock = changes.make_lock(str(b.get("password", "")))
            keep = bool(self.mine.get("keep"))
            self.change([dict(op="lock", lock=lock)]); self.let_in(me, lock, keep)
        elif name == "understand": return self.understand(b.get("text", ""), bool(b.get("ai")))
        elif name == "organise": return self.organise()
        elif name == "read_plan": return self.read_plan(b.get("text", ""), bool(b.get("ai")))
        elif name == "plan": return self.plan(b.get("who"), b.get("hours"))
        elif name == "diff": return self.repo.change(str(b.get("sha", "")))
        elif name == "picture": return self.look_at(b.get("picture", ""), b.get("text", ""))
        elif name == "change": return dict(said=self.change(b.get("ops"), str(b.get("text", ""))))
        elif name == "refresh": self.scan()
        elif name == "sync":
            self.scan(force=True)
            if self.error: raise Problem(self.error)
            return dict(said="Synced. You now see the latest work on GitHub.")
        elif name == "phone": Phone.start() if b.get("on") else Phone.stop()
        elif name == "access": self.access = self.repo.can_save() if self.repo else None
        elif name == "publish": self.publish()
        elif name == "review":
            if b.get("who") != self.need_me() and not self.about()["admin"]: raise Problem("Only the admin can review other parts.")
            return self.ask_review(b.get("who"))
        elif name == "stop_waiting": self.wait_for(b.get("who"), False)
        elif name == "prepare": self.prepare()
        elif name == "tests_off":
            self.mine["tests"] = self.tests.on = False; self.keep(); self.scan(fetch=False)
        elif name == "key_add": self.add_key(b.get("key", ""))
        elif name == "key_remove":
            self.set["keys"] = [k for i, k in enumerate(self.set["keys"]) if i != b.get("index")]; self.keep(); self.ai.set(self.set["keys"])
        elif name == "key_first":
            i = b.get("index")
            if isinstance(i, int) and 0 < i < len(self.set["keys"]): self.set["keys"].insert(0, self.set["keys"].pop(i))
            self.keep(); self.ai.set(self.set["keys"])
        elif name == "auto_review": self.set["auto_review"] = bool(b.get("on")); self.keep()
        else: raise Problem("Unknown action.")
        self.version += 1
        return {}


class Phone:
    """A second address for phones on the same Wi-Fi. It can only show the progress, never change anything."""
    server, key, link = None, "", ""

    @classmethod
    def start(cls):
        if cls.server: return
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.connect(("10.255.255.255", 1))  # sends nothing: it only finds this laptop's Wi-Fi address
                here = s.getsockname()[0]
            except OSError:
                raise Problem("This laptop is not on a Wi-Fi network.")
        cls.key = secrets.token_urlsafe(9)
        try: cls.server = ThreadingHTTPServer((here, PORT + 100), PhonePage)
        except OSError: raise Problem("The phone link could not start. Close other copies of Collabrix and try again.")
        cls.link = f"http://{here}:{PORT + 100}/?k={cls.key}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def stop(cls):
        if cls.server:
            cls.server.shutdown(); cls.server.server_close()
        cls.server, cls.key, cls.link = None, "", ""


class Page(BaseHTTPRequestHandler):
    app = None

    def log_message(self, *a): pass

    def answer(self, code, body, kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        for k, v in {"Content-Type": kind + "; charset=utf-8", "Content-Length": len(body), "Cache-Control": "no-store", "X-Frame-Options": "DENY",
                     "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
                     "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; media-src 'self' blob:; connect-src 'self' " + MEET}.items():
            self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        """Another website must not be able to talk to this app through the browser."""
        return self.headers.get("Host", "") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def do_GET(self):
        if not self.local(): return self.answer(403, {"error": "This app answers only on this computer."})
        path = self.path.split("?")[0]
        if path == "/api/about":
            if self.headers.get("X-Collabrix") != TOKEN: return self.answer(403, {"error": "Open the page again."})
            if f"v={self.app.version}&" in self.path + "&": return self.answer(200, {"same": True, "looked": self.app.looked, "busy": self.app.busy})
            return self.answer(200, self.app.about())
        file = HERE / "web" / {"/": "index.html", "/app.js": "app.js", "/style.css": "style.css", "/logo.svg": "logo.svg", "/guide.svg": "guide.svg", "/lines.svg": "lines.svg", "/room.js": "room.js", "/world.js": "world.js", "/lib3d.js": "lib3d.js"}.get(path, "none")
        if not file.is_file(): return self.answer(404, {"error": "Not found"})
        body = file.read_bytes()
        self.answer(200, body.replace(b"%TOKEN%", TOKEN.encode()) if path == "/" else body, KINDS[file.suffix])

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        if not self.local() or self.headers.get("X-Collabrix") != TOKEN: return self.answer(403, {"error": "Open the page again."})
        if size > (4_000_000 if self.path == "/api/picture" else 300_000): return self.answer(413, {"error": "That is too long."})
        try:
            body = json.loads(self.rfile.read(size) or b"{}")
            self.answer(200, self.app.do(self.path.removeprefix("/api/"), body) or {})
        except Problem as e:
            self.answer(400, {"error": str(e)})
        except Exception as e:
            self.answer(500, {"error": f"Something went wrong: {type(e).__name__}: {e}"})
        finally:
            if self.path == "/api/connect": self.app.busy = ""


class PhonePage(Page):
    def local(self): return True

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/":
            if not secrets.compare_digest(query.encode(), f"k={Phone.key}".encode()): return self.answer(403, b"Open the link from Collabrix again.", "text/plain")
            return self.answer(200, (HERE / "web/index.html").read_bytes().replace(b"%TOKEN%", Phone.key.encode()), "text/html")
        if path == "/api/about":
            if not secrets.compare_digest(self.headers.get("X-Collabrix", "").encode(), Phone.key.encode()): return self.answer(403, {"error": "Open the link again."})
            a = self.app
            if f"v={a.version}&" in query + "&": return self.answer(200, {"same": True, "looked": a.looked, "busy": a.busy})
            show = a.about()
            if show["state"]:  # the meeting link is only for the team, not for everyone who has the phone link
                show["state"] = {**show["state"], "meetings": [{**g, "link": ""} for g in show["state"]["meetings"]]}
            return self.answer(200, {**{k: show[k] for k in ("version", "looked", "stage", "busy", "error", "me", "admin", "state", "reviews")},
                                     "keys": [], "projects": [], "url": "", "readonly": True})
        super().do_GET()

    def do_POST(self): self.answer(403, {"error": "The phone view can only show the progress."})


def main():
    app = Page.app = App()

    def watch():
        while True:
            try:
                app.look()
            except Exception as e:
                app.error = f"Something went wrong: {type(e).__name__}: {e}"
            time.sleep(12)
    def finish():
        while True:
            time.sleep(3)
            try:
                app.go_on()
            except Exception as e:
                app.error = f"Something went wrong: {type(e).__name__}: {e}"
    threading.Thread(target=finish, daemon=True).start()
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Page)
    except OSError:
        print("Collabrix is already open. Go to", f"http://127.0.0.1:{PORT}")
        return webbrowser.open(f"http://127.0.0.1:{PORT}")
    threading.Thread(target=watch, daemon=True).start()
    print(f"Collabrix is running at http://127.0.0.1:{PORT}\nKeep this window open. Press Ctrl+C to stop.")
    if "--quiet" not in sys.argv: webbrowser.open(f"http://127.0.0.1:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
