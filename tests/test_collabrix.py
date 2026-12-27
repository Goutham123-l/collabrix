"""Run: python -m pytest tests   (needs pytest and Git; uses a small made-up project, never the internet)"""
import json, os, subprocess, sys
from datetime import date
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ai, changes  # noqa: E401
from engine import Analysis, Problem, Repo, Tests, check_address, report, safe_path

TODAY = date(2026, 12, 26)
CODE = 'def add(a, b):\n    """Add two numbers."""\n    return a + b\n\n\ndef sub(a, b):\n    """TODO: subtract"""\n'


def git(folder, *a, who="Asha"):
    subprocess.run(["git", "-c", f"user.name={who}", "-c", f"user.email={who.lower()}@x.in", *a], cwd=folder, check=True, capture_output=True)


def road():
    manual = {"type": "manual"}
    return dict(version=1, project="Demo", start="2026-12-25", end="2026-12-30", admins=["m1"], members=[
        dict(id="m1", name="Asha", part="Maths", branch="asha", files=["maths.py"], emails=["asha@x.in"], tasks=[
            dict(id="a", title="Write add", hours=1, due="2026-12-25", check={"type": "code", "file": "maths.py", "names": ["add"]}),
            dict(id="b", title="Write sub", hours=1, due="2026-12-25", check={"type": "code", "file": "maths.py", "names": ["sub"]}),
            dict(id="c", title="Pass the tests", hours=2, due="2026-12-28", check={"type": "test", "file": "test_maths.py"})]),
        dict(id="m2", name="Ravi", part="Slides", branch="ravi", files=["slides/"], emails=[], tasks=[dict(id="d", title="Make the slides", hours=2, due="2026-12-29", check=manual)])])


@pytest.fixture
def repo(tmp_path):
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(tmp_path / "hub.git")], check=True)
    w = tmp_path / "w"
    w.mkdir()
    git(w, "init", "-q", "-b", "main")
    (w / "maths.py").write_text("")
    git(w, "add", "."); git(w, "commit", "-qm", "Start")
    (w / "maths.py").write_text(CODE)
    (w / "test_maths.py").write_text("from maths import add, sub\ndef test_add(): assert add(1, 2) == 3\ndef test_sub(): assert sub(3, 1) == 2\n")
    git(w, "add", "."); git(w, "commit", "-qm", "Add numbers")
    git(w, "remote", "add", "origin", str(tmp_path / "hub.git")); git(w, "push", "-q", "origin", "main")
    r = Repo.clone(str(tmp_path / "hub.git"), tmp_path / "copy")
    r.work = w
    return r


def look(repo, r=None, on=True):
    t = Tests(repo, repo.dir.parent / "cache.json"); t.on = on
    return Analysis(repo, t, r or road(), [], TODAY).result()


def test_percentage_comes_from_finished_work(repo):
    s = look(repo)
    m = s["members"][0]
    assert [t["part"] for t in m["tasks"]] == [1, 0, .5] and m["percent"] == 50 and s["overall"] == 33
    assert m["tasks"][1]["late"] and "test_sub" in m["tasks"][2]["problem"]
    assert any(i["text"].startswith("TODO") for i in m["improve"])
    assert any("Ravi has nothing" in r["title"] for r in s["risks"])
    assert "Demo: 33% done" in report(s)


def test_without_test_checks_nothing_is_guessed(repo):
    t = look(repo, on=False)["members"][0]["tasks"][2]
    assert t["part"] == 0 and "off" in t["why"]


def test_two_people_saving_together_never_lose_work(repo):
    assert repo.save(None, {"roadmap.json": json.dumps(road())}, "one", {"name": "A"})
    first = repo.tracker()[0]
    assert repo.save(first, {"roadmap.json": "{}"}, "two", {"name": "A"})
    repo.git("update-ref", "refs/remotes/origin/team-tracker", first)
    assert not repo.save(first, {"roadmap.json": "[]"}, "old", {"name": "B"})


def test_members_cannot_change_others_or_fake_a_check():
    with pytest.raises(Problem): changes.apply(road(), [dict(op="delete", task="a")], "m2")
    with pytest.raises(Problem): changes.apply(road(), [dict(op="status", task="a", status="done")], "m1")
    new, said, _ = changes.apply(road(), [dict(op="status", task="d", status="done")], "m2")
    assert new["members"][1]["tasks"][0]["status"] == "review"
    assert changes.apply(new, [dict(op="status", task="d", status="done")], "m1")[0]["members"][1]["tasks"][0]["status"] == "done"


@pytest.mark.parametrize("say,want", [
    ("add task record the demo to Ravi by 29 December, 2 hours", dict(op="add", member="m2", title="record the demo", due="2026-12-29", hours=2)),
    ("move make the slides to tomorrow", dict(op="edit", task="d", due="2026-12-27")),
    ("give the slides to Asha", dict(op="edit", task="d", member="m1")),
    ("mark slides started", dict(op="status", task="d", status="doing")),
    ("remove slides", dict(op="delete", task="d")),
    ("add fix the menu to member two", dict(op="add", member="m2", title="fix the menu"))])
def test_sentences(say, want):
    op = changes.understand(road(), say, "m1", TODAY)[0]
    if op["op"] == "add": op.pop("id")
    assert op == want


def test_similar_names_are_never_guessed():
    r = road(); r["members"][0]["name"], r["members"][1]["name"] = "Gotham", "Gowtham"
    with pytest.raises(Problem, match="Which member"): changes.member_from(r, "Gootham", "m1")


def test_bad_paths_and_links_are_refused():
    for p in ("../x", "/etc/passwd", "-x", "C:/x"):
        with pytest.raises(Problem): safe_path(p)
    for u in ("--upload-pack=x", "ext::sh -c x", "file:///etc"):
        with pytest.raises(Problem): check_address(u)


def http(code):
    import urllib.error
    return urllib.error.HTTPError("", code, "", {"retry-after": "20"}, None)


def reply(text): return {"choices": [{"message": {"content": text}}]}


def test_second_model_then_second_key(monkeypatch):
    a, seen = ai.AI(["gsk_first1111", "AIzaSecond2222"]), []
    def call(key, path, body=None):
        if path == "/models": return {"data": [{"id": "models/" + i} for i in ("gemini-3.8-flash", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.5-flash-lite-preview", "imagen-4")]}
        seen.append(body["model"])
        if key.startswith("gsk"): raise http(429)
        return reply('Here it is: ```json {"now": "ok"} ```')
    monkeypatch.setattr(a, "call", call)
    assert a.ask("s", "t") == {"now": "ok"}
    assert seen == ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "gemini-3.5-flash-lite"]
    a.ask("s", "t")
    assert len(seen) == 4 and a.about()[0]["wait"] > 0 and a.about()[1]["used"] == 2


def test_a_picture_goes_only_to_gemini(monkeypatch):
    a, seen = ai.AI(["gsk_text0000"]), []
    with pytest.raises(Problem, match="Gemini key"): a.ask("s", "t", picture="data:image/png;base64,AA")
    a.set(["gsk_text0000", "AIzaPicture111"])
    def call(key, path, body=None):
        if path == "/models": return {"data": [{"id": "models/gemini-3.5-flash-lite"}]}
        seen.append((key, body["messages"][1]["content"][1]["type"])); return reply('{"ops": []}')
    monkeypatch.setattr(a, "call", call)
    a.ask("s", "t", picture="data:image/png;base64,AA")
    assert seen == [("AIzaPicture111", "image_url")]


def test_openrouter_never_picks_a_paid_model():
    assert ai.choose("OpenRouter", ["openai/gpt-oss-120b", "x/big", "qwen/q:free", "openai/gpt-oss-20b:free"]) == ["openai/gpt-oss-20b:free", "qwen/q:free"]
    assert ai.choose("OpenRouter", ["x/big"]) == []


def test_refused_option_and_refused_key(monkeypatch):
    a = ai.AI(["gsk_dead0000", "gsk_good1111"])
    def call(key, path, body=None):
        if "dead" in key: raise http(401)
        if "response_format" in body: raise http(400)
        return reply('{"now": "ok"}')
    monkeypatch.setattr(a, "call", call)
    assert a.ask("s", "t") == {"now": "ok"} and a.about()[0]["say"] == "Key was refused"


def test_spelling_is_repaired_without_ai():
    assert changes.repair(road(), "ad tsk chek the grph on phne to Ravi by tomorow") == "add task check the graph on phone to Ravi by tomorrow"
    for fine in ("add task form validation to Ravi", "add task test text sizes to Asha", "add task parse dates to Ravi"):
        assert changes.repair(road(), fine) == fine


def test_a_file_goes_to_the_admin_and_can_be_sent_back(repo):
    r = road(); r["members"][1]["tasks"][0]["check"] = {"type": "file", "file": "slides/pitch.md"}
    task = lambda r: look(repo, r)["members"][1]["tasks"][0]
    assert task(r)["state"] == "todo"
    (repo.work / "slides").mkdir()
    def push(text):
        (repo.work / "slides/pitch.md").write_text(text)
        git(repo.work, "add", "."); git(repo.work, "commit", "-qm", "Slides", who="Ravi"); git(repo.work, "push", "-q", "origin", "main"); repo.fetch()
    push("tiny"); assert "almost empty" in task(r)["why"]
    push("slide " * 60); t = task(r); assert t["state"] == "review" and t["part"] == 0
    r = changes.apply(r, [dict(op="status", task="d", status="todo", seen=t["found"])], "m1")[0]
    assert task(r)["state"] == "todo"
    push("better " * 60); assert task(r)["state"] == "review"
    r = changes.apply(r, [dict(op="status", task="d", status="done")], "m1")[0]
    assert task(r)["state"] == "done"


def test_schedule_moves_late_work_and_keeps_what_fits(repo):
    r = road()
    ops, notes = changes.schedule(look(repo, r), "team", 3, TODAY)
    assert ops == [dict(op="edit", task="b", due="2026-12-26")] and len(notes) == 2
    r["members"][1]["tasks"][0]["hours"] = 40
    assert "more than 3 hours a day" in changes.schedule(look(repo, r), "m2", 3, TODAY)[1][0]
    with pytest.raises(Problem, match="passed"): changes.schedule(look(repo, r), "m2", 3, date(2027, 2, 1))


def test_every_line_has_its_writer(repo):
    b = next(b for b in look(repo)["members"][0]["built"] if b["file"] == "maths.py")
    assert b["writers"] == [("Asha", len(CODE.splitlines()))]
    sha = repo.git("rev-parse", "origin/main").strip()
    assert "+def add(a, b):" in repo.change(sha)["text"]
    with pytest.raises(Problem): repo.change("--output=x")


def test_join_code_opens_the_project_for_one_person():
    import collabrix
    for url in ("https://github.com/RAVADA-LAKSHITHA/Case_Mithra", "https://gitlab.com/a/b", "git@github.com:a/b"):
        code = collabrix.make_code(url, "m4")
        assert collabrix.read_code(code) == (url, "m4")
    for bad in (code[:-3], "CBX-", "CBX-abcd"):
        with pytest.raises(Problem): collabrix.read_code(bad)


def test_a_member_can_be_added_and_removed_later():
    r, said, about = changes.apply(road(), [dict(op="member_add", name="Teja", part="Video")], "m1")
    assert about == ["m3"] and r["members"][-1]["name"] == "Teja"
    assert len(changes.apply(r, [dict(op="member_remove", member="m3")], "m1")[0]["members"]) == 2
    for op, me in ((dict(op="member_add", name="X"), "m2"), (dict(op="member_add", name="ravi"), "m1"), (dict(op="member_remove", member="m2"), "m1")):
        with pytest.raises(Problem): changes.apply(road(), [op], me)


def test_moving_dates_does_not_improve_the_result(repo):
    before = look(repo)
    ops, _ = changes.schedule(before, "team", 3, TODAY)
    after = look(repo, changes.apply(road(), ops, "m1")[0])
    assert after["expected"] == before["expected"] and after["overall"] == before["overall"]
    assert not after["members"][0]["tasks"][1]["late"]


def test_limit_tells_when_it_can_go_on(monkeypatch):
    a = ai.AI(["gsk_only1111"])
    assert a.free_in() == 0
    def call(key, path, body=None):
        if key == "gsk_only1111": raise http(429)
        return reply('{"now": "ok"}')
    monkeypatch.setattr(a, "call", call)
    with pytest.raises(ai.Limit): a.ask("s", "t")
    assert 0 < a.free_in() <= 20
    a.set(["gsk_only1111", "gsk_more2222"])  # a second key makes the work go on at once
    assert a.free_in() == 0 and a.ask("s", "t") == {"now": "ok"}
    a.set(["gsk_bad"]); monkeypatch.setattr(a, "call", lambda *x: (_ for _ in ()).throw(http(401)))
    with pytest.raises(Problem) as e: a.ask("s", "t")
    assert not isinstance(e.value, ai.Limit) and a.free_in() is None


def test_extra_work_waits_for_the_admin(repo):
    (repo.work / "game.py").write_text("print('fun')\n")
    git(repo.work, "add", "."); git(repo.work, "commit", "-qm", "Add a game", who="Claude"); git(repo.work, "push", "-q", "origin", "main"); repo.fetch()
    s = look(repo); x = s["extras"][0]
    assert x["title"] == "Add a game" and x["member"] is None and not x["decision"] and len(x["why"]) == 2
    op = dict(op="extra", sha=x["sha"], title=x["title"], member="m2", hours=2)
    with pytest.raises(Problem): changes.apply(road(), [dict(op, decision="extra")], "m2")
    kept = look(repo, changes.apply(road(), [dict(op, decision="extra")], "m1")[0])
    assert kept["overall"] == s["overall"] and kept["extras"][0]["decision"] == "extra" and kept["members"][1]["commits"] == 1
    added = look(repo, changes.apply(road(), [dict(op, decision="task")], "m1")[0])
    assert added["members"][1]["percent"] == 50 and len(added["members"][1]["tasks"]) == 2


def test_path_check_sees_what_is_not_connected(repo):
    texts = {p["text"]: p["ok"] for p in look(repo)["members"][0]["path"]}
    assert texts["maths.py is not used by any other file yet"] is False and texts["Changes stay in their own files"] is True


def test_a_member_links_only_their_own_email():
    r = changes.apply(road(), [dict(op="link", email="Ravi@X.in")], "m2")[0]
    assert r["members"][1]["emails"] == ["ravi@x.in"] and r["members"][0]["emails"] == ["asha@x.in"]
    for email in ("asha@x.in", "", "no mail"):
        with pytest.raises(Problem): changes.apply(road(), [dict(op="link", email=email)], "m2")


@pytest.mark.parametrize("text", [
    "Asha\n- Make the login page, 28 December, 3 hours\n- [x] Choose the colours\n\nRavi\n- Record the video on 30 Dec",
    "| Member | Task | Due | Hours | Status |\n|---|---|---|---|---|\n| Asha | Make the login page | 28 Dec | 3 | pending |\n| Asha | Choose the colours | | | done |\n| Ravi | Record the video | 30 Dec | | |",
    "# Plan\n## Day 4\nAsha: Make the login page (3 hours)\n## Day 6\nMember 2 - Record the video\n## Member 1: Asha\n1. Choose the colours - done"])
def test_a_pasted_roadmap(text):
    ops, notes = changes.read_roadmap(road(), text, "m1", TODAY)
    got = {o["title"]: o for o in ops}
    assert set(got) == {"Make the login page", "Choose the colours", "Record the video"} and not notes
    assert got["Make the login page"]["member"] == "m1" and got["Make the login page"]["due"] == "2026-12-28" and got["Make the login page"]["hours"] == 3
    assert got["Record the video"]["member"] == "m2" and got["Record the video"]["due"] == "2026-12-30" and got["Choose the colours"]["done"]
    new = changes.apply(road(), ops, "m1")[0]
    assert changes.read_roadmap(new, text, "m1", TODAY)[0] == []
    assert all(o["member"] == "m2" for o in changes.read_roadmap(road(), text, "m2", TODAY)[0])


def test_every_file_works_on_older_python():
    import ast
    for f in Path(__file__).resolve().parents[1].glob("*.py"):
        ast.parse(f.read_text("utf-8"), feature_version=(3, 10))


def test_names_and_passwords(repo, tmp_path, monkeypatch):
    import collabrix
    monkeypatch.setattr(collabrix, "HOME", tmp_path / "home")
    a = collabrix.App()
    a.do("connect", {"url": str(tmp_path / "hub.git")})
    team = [dict(id="m1", name="Asha"), dict(id="m2", name="Ravi")]
    start = dict(project="Demo", start="2026-12-25", end="2026-12-30", admin="m1", me="m1", members=team)
    with pytest.raises(Problem, match="10 characters"): a.do("begin", {**start, "password": "short"})
    a.do("begin", {**start, "password": "asha-secret-1"})
    assert a.about()["stage"] == "ready" and a.about()["admin"]
    for f in ("roadmap.json", "log.jsonl", "PROGRESS.md"): assert "asha-secret" not in a.repo.show("origin/team-tracker", f)
    a.do("sign_out", {})
    hidden = a.about()
    assert hidden["stage"] == "signin" and hidden["state"] is None and "hash" not in json.dumps(hidden) and not hidden["codes"]
    for name in ("change", "review", "key_add", "plan", "diff", "phone"):
        with pytest.raises(Problem, match="Sign in"): a.do(name, {"ops": [dict(op="delete", task="a")]})
    with pytest.raises(Problem, match="not right"): a.do("sign_in", dict(member="m1", password="wrong-wrong"))
    with pytest.raises(Problem, match="already registered"): a.do("register", dict(member="m1", password="take-over-12"))
    a.do("register", dict(member="m2", password="ravi-secret-1"))
    assert not a.about()["admin"]
    with pytest.raises(Problem, match="Only the admin"): a.do("change", {"ops": [dict(op="reset", member="m1")]})
    with pytest.raises(Problem): a.do("change", {"ops": [dict(op="lock", lock={})]})
    a.do("sign_in", dict(member="m1", password="asha-secret-1", keep=True))
    assert collabrix.App().about()["stage"] in ("connect", "ready", "setup")
    a.do("change", {"ops": [dict(op="reset", member="m2")]})
    with pytest.raises(Problem, match="not registered"): a.do("sign_in", dict(member="m2", password="ravi-secret-1"))
    a.do("sign_out", {})
    for _ in range(5):
        with pytest.raises(Problem): a.do("sign_in", dict(member="m1", password="wrong-wrong"))
    with pytest.raises(Problem, match="Too many"): a.do("sign_in", dict(member="m1", password="asha-secret-1"))


def test_a_meeting_gives_everyone_one_task_and_ends_once():
    do = lambda r, me, **op: changes.apply(r, [op], me)[0]
    r = do(road(), "m1", op="meeting_new", title="Daily", link="https://meet.google.com/abc-defg-hij")
    g = r["meetings"][0]["id"]
    with pytest.raises(Problem): do(r, "m1", op="meeting_new", title="Second")
    r = do(r, "m2", op="meeting_note", meeting=g, member="m1", done="Outline", next="Slides", blocked="")
    assert list(r["meetings"][0]["notes"]) == ["m2"] and "m2" in r["meetings"][0]["joined"]
    for op in (dict(op="meeting_end"), dict(op="meeting_task", member="m2", title="Mine", due="2026-12-28"), dict(op="meeting_cancel")):
        with pytest.raises(Problem): do(r, "m2", meeting=g, **op)
    r = do(r, "m1", op="meeting_task", meeting=g, member="m2", task="d", due="2026-12-30")
    with pytest.raises(Problem): do(r, "m1", op="meeting_end", meeting=g)
    r = do(r, "m1", op="meeting_task", meeting=g, member="m1", title="record the demo", due="2026-12-28", hours=2)
    assert len(r["members"][0]["tasks"]) == 3  # nothing is on the roadmap before the end
    r = do(r, "m1", op="meeting_end", meeting=g)
    new, slides = r["members"][0]["tasks"][-1], r["members"][1]["tasks"][0]
    assert new["title"] == "Record the demo" and new["focus"] == g and slides["due"] == "2026-12-30" and slides["planned"] == "2026-12-29"
    with pytest.raises(Problem): do(r, "m1", op="meeting_end", meeting=g)
    assert len(r["members"][0]["tasks"]) == 4


def test_meeting_links_and_times_are_checked(repo):
    for bad in ("javascript:alert(1)", "http://meet.google.com/x", 'https://a.in/"onclick='):
        with pytest.raises(Problem): changes.apply(road(), [dict(op="meeting_new", link=bad)], "m1")
    with pytest.raises(Problem): changes.apply(road(), [dict(op="meeting_new", at="2026-12-27T10:00")], "m1")
    r = changes.apply(road(), [dict(op="meeting_new", at="2026-12-27T10:00:00.000Z")], "m1")[0]
    assert r["meetings"][0]["status"] == "planned"
    with pytest.raises(Problem): changes.apply(r, [dict(op="meeting_join", meeting=r["meetings"][0]["id"])], "m2")
    s = look(repo, r)
    assert s["meetings"] == r["meetings"] and "Demo" in report(s)
    assert look(repo)["meetings"] == []  # a roadmap from before meetings still opens


def test_seats_avatars_and_meeting_data_are_checked():
    seat = "0f8fad5b-d9cb-469f-a165-70867728950e"
    r = changes.apply(road(), [dict(op="meeting_new", place="moon")], "m1")[0]; g = r["meetings"][0]["id"]
    assert r["meetings"][0]["place"] == "office"
    with pytest.raises(Problem): changes.apply(r, [dict(op="meeting_join", meeting=g, peer="<script>")], "m2")
    r = changes.apply(r, [dict(op="meeting_join", meeting=g, peer=seat, member="m1"), dict(op="avatar", member="m1", look=dict(hair="bun", skin="url(x)", shirt="#12803f", other=1))], "m2")[0]
    assert r["meetings"][0]["seats"] == {"m2": seat}  # a seat and an avatar are always your own
    assert "avatar" not in r["members"][0] and r["members"][1]["avatar"] == dict(hair="bun", shirt="#12803f")
    r = changes.apply(r, [dict(op="meeting_end", meeting=g, reason="Test", talk=dict(m1=61.4, m9=3), votes=[dict(q="Blue?", options=[["Yes", 2], ["No", 0]])])], "m1")[0]
    x = r["meetings"][0]
    assert "seats" not in x and x["talk"] == dict(m1=61) and x["votes"][0]["options"][0] == ["Yes", 2]
