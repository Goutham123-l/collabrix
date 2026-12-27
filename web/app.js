"use strict";
{
const $ = id => document.getElementById(id), key = document.querySelector("meta[name=collabrix]").content;
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const many = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const nice = d => d ? new Date(d.length === 10 ? d + "T00:00" : d).toLocaleDateString("en-GB", {day: "numeric", month: "short"}) : "No date";
const clock = d => new Date(d).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
const localDay = d => { d = new Date(d); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ago = s => s < 60 ? `${Math.max(0, Math.round(s))} seconds ago` : s < 3600 ? many(Math.round(s / 60), "minute") + " ago" : s < 86400 ? many(Math.round(s / 3600), "hour") + " ago" : many(Math.round(s / 86400), "day") + " ago";
let chosen = "", A = {version: 0}, looked = 0, filter = "all", seen = null, working = false, setup = null, lost = 0, got = 0;

async function api(name, body) {
  const r = await fetch("/api/" + name, {method: body ? "POST" : "GET", headers: {"X-Collabrix": key}, body: body && JSON.stringify(body)});
  const j = await r.json();
  if (!r.ok) throw Error(j.error);
  return j;
}
let toast_ = t => show(t); const toast = t => toast_(t);
function show(t) { const p = document.createElement("p"); p.textContent = t; $("toast").append(p); setTimeout(() => p.remove(), 6500); }
async function act(name, body, good) {
  working = true; document.body.style.cursor = "progress";
  try { const r = await api(name, body || {}); if (typeof r.said === "string") toast(r.said); else if (good) toast(good); await load(true); return true; }
  catch (e) { toast(e.message); await load(true); return false; }
  finally { working = false; document.body.style.cursor = ""; }
}
async function load(force) {
  let j;
  try { j = await api(`about?v=${force ? 0 : A.version}`); }
  catch (e) { if (++lost > 1) { $("note").hidden = false; $("note").textContent = "Collabrix has stopped. Start it again, then refresh this page."; } return; }
  looked = j.looked; lost = 0;
  if (j.same) return tick(j.busy);
  try { A = j; got = Date.now(); news(); frame(); draw(force); room()?.update(); }
  catch (e) {  // never stay half drawn: say why, and try again at the next check
    console.error(e); A.version = 0; $("note").hidden = false;
    $("note").textContent = `This page could not be shown. Close the Collabrix window, start Collabrix again, then refresh this page. (${e.message})`;
  }
}
function news() {
  if (!A.state) { seen = null; return; }
  const now = A.state.activity.map(a => a.at + a.who + a.text), old = seen;
  seen = new Set(now);
  if (!old) return;
  const fresh = A.state.activity.filter((a, i) => !old.has(now[i]));
  fresh.slice(0, 4).forEach(a => toast(`${a.who}: ${a.text}`));
  const others = fresh.filter(a => a.member !== A.me);
  if (others.length && notify() === "on") new Notification(others.length > 1 ? `${others.length} updates in ${A.state.project}` : `${others[0].who} in ${A.state.project}`, {body: others.slice(0, 3).map(a => a.text).join("\n"), icon: "/logo.svg", tag: "collabrix"});
}
const notify = () => { let want = null; try { want = localStorage.getItem("notify"); } catch {} return !("Notification" in window) ? "none" : Notification.permission === "denied" ? "blocked" : Notification.permission === "granted" && want === "on" ? "on" : "off"; };
const access = () => `<ul class="items"><li><span class="lv" style="background:var(--ok);border-color:var(--ok)"></span><div><h3>Can read the project</h3></div></li><li><span class="lv ${A.access === false ? "high" : ""}" ${A.access ? 'style="background:var(--ok);border-color:var(--ok)"' : ""}></span><div><h3>${A.access ? "Can save the roadmap" : A.access === false ? "Cannot save the roadmap" : "Checking if it can save…"}</h3>${A.access === false ? "<p>The project owner must add your GitHub account: Settings, Collaborators, Add people. Accept the email, then check again.</p><div class='act'><button type='button' class='plain tiny' data-act='access'>Check again</button></div>" : ""}</div></li></ul>`;
const S = () => A.state, M = id => S().members.find(m => m.id === id), idx = id => S().members.findIndex(m => m.id === id);
const col = id => idx(id) < 0 ? "--c:var(--soft)" : `--c:var(--c${idx(id) % 8})`, first2 = n => { const w = n.replace(/[^\p{L}\p{N} ]/gu, "").trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?")[0]).toUpperCase(); }, dot = (id, s = "") => `<span class="dot ${s}" style="${col(id)}">${idx(id) < 0 ? "?" : first2(S().members[idx(id)].name)}</span>`;
const page = () => location.hash.slice(1) || (A.stage === "ready" && !A.admin && A.me ? "member-" + A.me : "team");

const draws = {team: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", work: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2", meetings: "M3 7h12v10H3zM15 11l6-4v10l-6-4", timeline: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", activity: "M3 12h4l3-8 4 16 3-8h4", approve: "M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4", setting: "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0", bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10", go: "M5 12h14M13 6l6 6-6 6"};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${draws[n]}"/></svg>`;
const tab = {}, still = matchMedia("(prefers-reduced-motion: reduce)");
function tabs(name, list) {
  list = list.filter(Boolean); const on = list.find(t => t[0] === tab[name]) || list[0];
  return `<div class="tabs" role="tablist">${list.map(t => `<button type="button" role="tab" aria-selected="${t === on}" data-tab="${name}:${t[0]}">${t[1]}${t[3] ? `<b>${t[3]}</b>` : ""}</button>`).join("")}</div><div class="pane" role="tabpanel">${on[2]()}</div>`;
}
function move(change) {  // a short slide when the page or the tab changes, never when new data arrives
  const v = $("view"); clearTimeout(move.t);
  if (still.matches || document.hidden) return change();
  const go = change; change = () => { go(); v.classList.remove("enter"); void v.offsetWidth; v.classList.add("enter"); move.t = setTimeout(() => v.classList.remove("enter"), 1100); };
  if (!document.startViewTransition) return change();
  const t = document.startViewTransition(change); for (const k of ["finished", "ready", "updateCallbackDone"]) t[k].catch(() => {});
}
function frame() {
  const ready = A.stage === "ready" && S(), p = page();
  $("note").hidden = !A.error; $("note").textContent = A.error;
  document.documentElement.classList.toggle("nomenu", !ready); document.body.classList.toggle("ro", !!A.readonly); $("say").hidden = !ready || !A.me || A.readonly; if (ready) $("words").placeholder = `Say or type a change: add task make slides to ${S().members[S().members.length - 1].name} by tomorrow`; $("sync").hidden = !ready || A.readonly; $("who").hidden = !ready || A.readonly; $("help").hidden = A.stage === "signin" || !!A.readonly;
  const wait = ready ? S().approvals.length + S().merges.length + S().extras.filter(x => !x.decision).length : 0;
  $("nav").hidden = !ready;
  const links = ready ? [["team", "Home"], ...(A.me ? [["member-" + A.me, "My work"]] : []), ["timeline", "Plan"], ["meetings", "Meetings" + (live() ? "<b>Live</b>" : "")], ["activity", "Updates"], ...(A.admin ? [["approve", "Approve" + (wait ? `<b>${wait}</b>` : "")]] : []), ...(A.readonly ? [] : [["setting", "Settings"]])] : A.stage === "setup" ? [["setting", "Settings"]] : [];
  $("nav").innerHTML = links.map(([h, t]) => `<a href="#${h}" ${p === h ? 'aria-current="page"' : ""}>${icon(h.startsWith("member") ? "work" : h)}<span>${t}</span></a>`).join("");
  const on = $("nav").querySelector("[aria-current]"); if (on) $("nav").scrollLeft = on.offsetLeft - $("nav").offsetLeft - 30;
  if (ready && M(A.me)) $("who").innerHTML = `${dot(A.me, "s")}<span>${esc(M(A.me).name)}${A.admin ? "<small>Admin</small>" : "<small>Member</small>"}</span>`;
}
function tick(busy = A.busy) {
  const left = A.free_in == null ? null : Math.max(0, Math.ceil(A.free_in - (Date.now() - got) / 1000)), long = left > 5400 ? `${Math.round(left / 3600)} hours` : left > 90 ? many(Math.round(left / 60), "minute") : many(left, "second");
  document.querySelectorAll(".wait-ai").forEach(e => e.textContent = left === null ? "Waiting for a key that works." : left ? `Waiting for the AI limit: about ${long} left.` : "A key is free. The AI is reading now.");
  const l = document.querySelector(".live"); if (!l) return;
  l.classList.toggle("work", !!busy);
  l.textContent = busy ? busy + "…" : looked ? `Live. GitHub checked ${ago(Date.now() / 1000 - looked)}` : "Connecting to GitHub…";
}
function draw(force) {
  const v = $("view"), f = document.activeElement;
  if (!force && v.contains(f) && /INPUT|SELECT|TEXTAREA/.test(f.tagName)) return;
  const open = new Set([...v.querySelectorAll("details[open]")].map(d => d.dataset.k)), first = !v.querySelector("details");
  const p = page();
  if (A.stage === "connect") v.innerHTML = connect();
  else if (A.stage === "signin") { if (part) { $("guide").hidden = true; part = ""; } v.innerHTML = signin(); }
  else if (p === "setting") v.innerHTML = settings();
  else if (A.stage === "setup") v.innerHTML = A.busy || !A.suggest ? `<p class="wait">${esc(A.busy || "Reading the project")}…</p>` : begin();
  else if (!S()) v.innerHTML = `<p class="wait">${esc(A.busy || "Reading the project")}…</p>`;
  else if (p.startsWith("member-") && M(p.slice(7))) v.innerHTML = A.admin || p.slice(7) === A.me ? member(M(p.slice(7))) : `<p class="wait">Only the admin and ${esc(M(p.slice(7)).name)} can open this page.</p>`;
  else v.innerHTML = ({timeline, activity, how, meetings, approve: A.admin ? approve : team}[p] || team)();
  if (S() && A.stage === "ready" && live() && p !== "meetings") v.insertAdjacentHTML("afterbegin", `<p class="nowmeet"><span><b>${esc(live().title)}</b> is going on now.</span><button class="go tiny" data-room="${esc(live().id)}">Enter the 3D room</button></p>`);
  if (!first) v.querySelectorAll("details").forEach(d => { if (open.has(d.dataset.k)) d.open = true; });
  tick(); plot(); if (part) light();
  if (!A.readonly && !A.busy && part !== A.stage && tour[A.stage] && !seenGuide(A.stage) && (A.stage !== "ready" || S())) guide(A.stage);
}

const track = m => `<div class="track" style="${col(m.id)}" role="img" aria-label="${m.tasks.filter(t => t.state === "done").length} of ${many(m.tasks.length, "task")} finished">${m.tasks.map(t => `<i class="${t.state === "done" ? "on" : ""}"></i><span class="st ${t.state} ${t.late ? "late" : ""}" title="${esc(t.title)}: ${stateWord(t)}"></span>`).join("")}</div>`;
const stateWord = t => t.state === "done" ? "finished" : t.state === "review" ? "waiting for approval" : t.state === "doing" ? (t.part ? `${Math.round(t.part * 100)}% done` : "started") : t.late ? "late" : "not finished";
const level = i => `<span class="lv ${i.level}" title="${i.level} importance"></span>`;
const daysLeft = s => s.end ? Math.round((new Date(s.end) - new Date(s.today)) / 864e5) : null;

function team() {
  const s = S(), d = daysLeft(s), diff = s.overall - s.expected, busy = s.members.some(m => m.tasks.length);
  const mood = !s.expected || Math.abs(diff) < 3 ? "On time" : diff > 0 ? `${diff} points ahead of the plan` : `${-diff} points behind the plan`;
  const join = () => `<section class="sec"><h2>Is everyone's work joined?</h2><p class="soft">Each part moves from left to right: built, pushed, in ${esc(s.main)}, then connected to the app.</p><div class="join">${s.members.map(m => { const c = m.path.filter(p => p.text.endsWith("connected to the app") || p.text.includes("not used by")), j = joined(m).includes("ok"), st = [[m.started, m.started ? "Built" : "Not built"], [m.has_branch || m.started, m.ahead ? `${m.ahead} waiting` : m.has_branch || m.started ? "Pushed" : "Not pushed"], [j, j ? `In ${esc(s.main)}` : "Not joined"], [j && c.every(p => p.ok), j && c.every(p => p.ok) ? "Connected" : "Not connected"]]; return `<div style="${col(m.id)}"><b>${dot(m.id, "s")}${esc(m.name)}</b><ol>${st.map(([ok, t]) => `<li class="${ok ? "ok" : ""}"><i></i>${t}</li>`).join("")}</ol></div>`; }).join("")}</div></section>`;
  const me = M(A.me), mineLeft = me ? me.tasks.filter(t => ["todo", "doing"].includes(t.state)).sort((a, b) => !!b.focus - !!a.focus || (a.due || "9").localeCompare(b.due || "9")) : [], wait = s.approvals.length + s.merges.length + s.extras.filter(x => !x.decision).length;
  const at = Math.max(0, s.days.findIndex(x => x.date === s.today)), week = s.days.slice(Math.max(0, Math.min(at - 2, s.days.length - 7)), Math.max(7, at + 5)).slice(0, 7), pick = week.some(x => x.date === chosen) ? chosen : s.today;
  const dueOn = s.members.flatMap(m => A.admin || m.id === A.me ? m.tasks.filter(t => t.due === pick && t.state !== "done").map(t => [m, t]) : []);
  const tile = (href, cls, name, small, art) => `<a class="tile ${cls}" href="#${href}"><b>${name}</b><small>${small}</small><span class="art">${art}</span></a>`;
  const over = () => `<div class="dash"><div>
${me ? `<section class="sec"><div class="hrow"><h2>My next tasks</h2><a href="#member-${esc(me.id)}">See all</a></div><ul class="rows">${mineLeft.slice(0, 3).map(t => row(me, t)).join("") || '<li class="soft">Nothing left. Well done.</li>'}</ul></section>` : ""}
<section class="sec map"><div class="hrow"><h2>Team</h2><a class="onphone" href="#activity">Updates</a><span class="key"><span><i class="st done"></i>Finished</span><span><i class="st"></i>Open</span><span><i class="st late"></i>Late</span></span></div>${s.members.map(m => { const a = A.admin || m.id === A.me; return `<${a ? `a href="#member-${esc(m.id)}"` : "div"} class="lane">${dot(m.id)}<span><b>${esc(m.name)}</b><small>${m.started ? esc(m.part) : "Nothing pushed yet"}</small></span>${track(m)}<span class="pc" style="color:${m.percent ? `var(--c${idx(m.id) % 8})` : "var(--soft)"}">${m.percent}%</span></${a ? "a" : "div"}>`; }).join("")}</section>
${s.risks.length ? `<section class="sec"><h2>Needs attention</h2><div class="folds">${s.risks.map((r, i) => `<details data-k="risk${i}"><summary>${level(r)}<b>${esc(r.title)}</b></summary><p>${esc(r.text)}</p></details>`).join("")}</div></section>` : ""}</div>
<aside><h2>Quick look</h2><div class="tiles">${me ? tile("member-" + esc(me.id), "t1", "Do now", many(mineLeft.length, "task") + " left", icon("bulb")) : ""}${tile("timeline", "t2", "Finished", "whole project", `<b class="num">${s.overall}%</b>`)}${A.admin ? tile("approve", "t3", "Approve", wait ? `${wait} waiting` : "all clear", `<b class="num">${wait}</b>`) : tile("activity", "t3", "Updates", "live from GitHub", icon("activity"))}</div>
<h2>${new Date(s.today + "T00:00").toLocaleDateString("en-GB", {month: "long", year: "numeric"})}</h2><div class="week">${week.map(x => `<button type="button" data-day="${x.date}" aria-pressed="${x.date === pick}" class="${x.date === s.today ? "today" : ""}"><small>${new Date(x.date + "T00:00").toLocaleDateString("en-GB", {weekday: "short"})}</small><b>${+x.date.slice(8)}</b></button>`).join("")}</div>
<h2>${pick === s.today ? "Due today" : `Due ${nice(pick)}`}</h2><ul class="rows due">${dueOn.slice(0, 5).map(([m, t]) => `<li><button class="line" data-see="${esc(t.id)}">${dot(m.id, "s")}<span><b>${esc(t.title)}</b><small>${esc(m.name)}</small></span><em>${t.hours} h</em></button></li>`).join("") || '<li class="soft">Nothing is due on this day.</li>'}</ul>${dueOn.length > 5 ? `<a href="#timeline">${dueOn.length - 5} more in the plan</a>` : ""}
<h2>Hours finished</h2><div class="pills">${s.members.map(m => { const d = Math.max(0, m.hours - m.hours_left - m.hours * m.waiting / 100); return `<div style="${col(m.id)}" title="${esc(m.name)}: ${+d.toFixed(1)} of ${+m.hours.toFixed(1)} hours"><span><i style="height:${100 * d / (m.hours || 1)}%"></i></span><b>${+d.toFixed(1)} h</b>${dot(m.id, "s")}</div>`; }).join("")}</div></aside></div>`;
  const charts = () => `<section class="sec"><h2>Plan and real progress</h2><svg class="plot" id="burn" role="img" aria-label="Planned progress and today's real progress of ${s.overall}%"></svg></section><div class="two"><section><h2>Hours finished and left</h2>${bars()}</section><section><h2>Pushes each day</h2>${pushes()}</section></div>`;
  const hour = new Date().getHours(), hi = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return `<section class="head"><div><h1>${hi}${me ? `, ${esc(me.name)}` : ""}</h1><p>${busy ? `${esc(s.project)} is ${s.overall}% finished. ${mood}, ${s.hours_left} hours of work left${d === null ? "" : d < 0 ? ", and the last day has passed" : d === 0 ? ", and today is the last day" : `, ${many(d, "day")} to go`}.` : `Add the first task to ${esc(s.project)} with the box above, or paste your roadmap.`}</p>${A.tests || A.readonly ? "" : `<p class="bad"><a href="#setting" data-go="setting:connect">Turn on test checks</a> to see all finished work.</p>`}<span class="live"></span></div><div class="act">${busy ? "" : `<button class="go" data-paste>Paste your roadmap</button>`}${A.admin && busy ? `<button class="plain" data-plan="team">Fix the schedule</button>` : ""}<button class="plain" data-share>Share on WhatsApp</button></div></section>
${tabs("home", [["team", "Team", over], ["charts", "Charts", charts], ["join", "Joining", join], A.admin && ["ai", "AI advice", () => review("team", "AI advice for the project")]])}`;
}
const joined = m => { const t = m.tasks.find(t => t.check?.type === "merged"); return t ? (t.state === "done" ? '<span class="ok">Joined</span>' : "Not yet") : m.ahead ? "Partly" : m.started ? '<span class="ok">Joined</span>' : "Not yet"; };
const lines = a => `<ul class="items">${a.map(x => `<li>${dot(x.member, "s")}<div><h3>${esc(x.text)}</h3><p>${esc(x.who)}, ${nice(localDay(x.at))} ${clock(x.at)}${x.kind === "commit" && x.added + x.removed ? `, ${x.added} lines added, ${x.removed} removed` : ""}${x.kind === "merge" ? ", joined into the project" : ""}</p></div></li>`).join("") || "<li>Nothing yet.</li>"}</ul>`;

function acts(m, t) {
  const mine = !A.readonly && (A.admin || m.id === A.me), b = (l, op, k = "plain") => `<button class="${k} tiny" data-op='${esc(JSON.stringify(op))}'>${l}</button>`; let out = "";
  if (!mine) return out;
  if (!t.auto && t.state === "review" && A.admin) out += b("Approve", {op: "status", task: t.id, status: "done"}, "go") + b("Send back", {op: "status", task: t.id, status: "todo", seen: t.found});
  if (!t.auto && ["todo", "doing"].includes(t.state)) out += b("I finished this", {op: "status", task: t.id, status: A.admin ? "done" : "review"}, "go") + (t.state === "todo" ? b("Start now", {op: "status", task: t.id, status: "doing"}) : "");
  if (!t.auto && t.state === "done") out += b("Not finished", {op: "status", task: t.id, status: "todo"});
  return out + `<button class="plain tiny" data-edit="${esc(t.id)}">Edit</button>`;
}
const row = (m, t) => `<li style="${col(m.id)}"><button class="line" data-see="${esc(t.id)}"><span class="st ${t.state} ${t.late ? "late" : ""}"></span><span><b>${esc(t.title)}</b><small>${t.state === "done" ? "Finished" : t.late ? `<span class="bad">Late, was due ${nice(t.due)}</span>` : t.state === "review" ? "Waiting for approval" : t.due ? `Due ${nice(t.due)}` : "No date"}</small></span><em>${t.state === "done" ? "" : "+"}${Math.round(t.share * (t.state === "done" ? 1 : 1 - t.part))}%</em></button></li>`;
function task(m, t) {
  return `<li class="task" style="${col(m.id)}"><span class="st ${t.state} ${t.late ? "late" : ""}"></span><div><h3>${esc(t.title)}</h3><p>${esc(t.why)}</p><div class="act">${acts(m, t)}</div></div></li>`;
}
function member(m) {
  const left = m.tasks.filter(t => ["todo", "doing"].includes(t.state)).sort((a, b) => !!b.focus - !!a.focus || (b.state === "doing" && !b.auto) - (a.state === "doing" && !a.auto) || (a.due || "9").localeCompare(b.due || "9")), wait = m.tasks.filter(t => t.state === "review"), done = m.tasks.filter(t => t.state === "done"), first = left[0];
  const log = S().activity.filter(a => a.member === m.id || a.parts.includes(m.id) && !a.first && a.kind !== "merge"), ex = S().extras.filter(x => (x.given || x.member) === m.id), bad = m.path.filter(p => !p.ok);
  const todo = () => `${first ? `<section class="first" style="${col(m.id)}"><small>${first.focus ? "Main task from the meeting" : "Do this now"}</small><h2>${esc(first.title)}</h2><p>${first.late ? `<span class="bad">Late, was due ${nice(first.due)}.</span> ` : first.due ? `Due ${nice(first.due)}. ` : ""}${first.hours} h, adds ${Math.round(first.share * (1 - first.part))}%. ${esc(first.why)}</p><div class="act">${acts(m, first)}</div></section>` : ""}<section class="sec"><h2>${first ? "After that" : "Nothing left to do"}</h2><ul class="rows">${left.slice(1).map(t => row(m, t)).join("") || `<li class="soft">${first ? "This is the last one." : m.tasks.length ? "Well done." : "No tasks yet. Open Plan and press Paste a roadmap."}</li>`}</ul>${left.length > 1 && !A.readonly ? `<p class="act"><button class="plain tiny" data-plan="${esc(m.id)}">Fix the schedule</button></p>` : ""}</section>`;
  const fin = () => `<section class="sec">${wait.length ? `<h2>Waiting for approval</h2><ul class="rows">${wait.map(t => row(m, t)).join("")}</ul>` : ""}<h2>Finished</h2><ul class="rows">${done.map(t => row(m, t)).join("") || '<li class="soft">Nothing finished yet.</li>'}</ul></section>`;
  const checks = () => `<div class="two"><section><h2>Path check</h2><ul class="items">${m.path.map(p => `<li><span class="lv" style="${p.ok ? "background:var(--ok);border-color:var(--ok)" : "border-color:var(--c3)"}"></span><div>${esc(p.text)}</div></li>`).join("") || "<li>Push some work first.</li>"}</ul></section><section><h2>What to improve</h2><ul class="items">${m.improve.map(i => `<li>${level(i)}<div>${esc(i.text)}${i.where ? `<p><code>${esc(i.where)}</code></p>` : ""}</div></li>`).join("") || "<li>No problems found.</li>"}</ul></section></div>${ex.length ? `<section class="sec"><h2>Extra work</h2><ul class="items">${ex.map(extra).join("")}</ul></section>` : ""}`;
  const made = () => `<section class="sec"><h2>Files built</h2><p class="soft">${m.wrote.toLocaleString()} lines by ${esc(m.name)}, ${many(m.commits, "push").replace("pushs", "pushes")}${m.helpers.length ? `. Also worked on by ${m.helpers.map(esc).join(", ")}` : ""}.</p><div>${m.built.map(b => `<details data-k="${esc(m.id + b.file)}"><summary><b>${esc(b.file)}</b> <small>${many(b.lines, "line")}</small></summary>${b.writers.length ? `<p class="soft">Written by ${b.writers.map(([w, n]) => `${esc(w)} (${n})`).join(", ")}</p>` : ""}<ul>${b.functions.map(f => `<li><code>${esc(f.name)}</code> ${f.todo ? '<span class="tag bad">Not written</span>' : esc(f.doc || "No description yet")}</li>`).join("") || `<li>${b.changes ? `Changed ${many(b.changes, "time")}` : "Starter version"}</li>`}</ul></details>`).join("") || "<p>No files are linked to this person yet. The admin can add them in Settings, Team.</p>"}</div></section><section class="sec"><h2>Pushes and changes</h2>${lines(log.slice(0, 8))}</section>`;
  const mail = m.id === A.me && !A.readonly && !m.emails.map(e => e.toLowerCase()).includes(A.git_email || "") && !/@anthropic\.com$/.test(A.git_email || "") ? `<section class="sec link"><div><h2>Link your pushes to your name</h2><p>${A.git_email ? `This laptop pushes as <b>${esc(A.git_email)}</b>. Is that you?` : "This laptop has no Git email yet. In Command Prompt, run: <code>git config --global user.email \"your GitHub email\"</code>"}</p></div>${A.git_email ? `<button class="go" data-op='${esc(JSON.stringify({op: "link", email: A.git_email}))}'>Yes, link it</button>` : ""}</section>` : "";
  return `<section class="mh" style="${col(m.id)}"><div class="row"><div>${A.admin && m.id !== A.me ? '<a class="back" href="#team">Back to the team</a>' : ""}<h1>${esc(m.name)}</h1><p><b>${esc(m.part)}</b>${m.about ? `. ${esc(m.about)}` : ""}</p></div><div class="big">${m.percent}%</div></div>${track(m)}<p>${left.length ? `${many(left.length, "task")} and about ${m.hours_left} hours to reach 100%` : "Everything is finished"}${wait.length ? `, ${m.waiting}% waiting for approval` : ""}</p></section>${mail}
${A.readonly ? "" : `<p class="act"><button class="plain tiny" data-addtask="${esc(m.id)}">Add a task</button></p>`}${tabs("member", [["todo", "To do", todo, left.length], ["done", "Done", fin, done.length], ["checks", "Improve", checks, bad.length + m.improve.length], ["built", "Built", made], ["ai", "AI advice", () => review(m.id, "AI advice for this part")]])}`;
}
function review(who, title) {
  const r = A.reviews[who], m = who === "team" ? null : M(who), stale = r && m && r.key !== m.key;
  return `<section class="sec"><h2>${title}</h2><div class="stack">${r ? `<p><b>${esc(r.now)}</b></p><p>${esc(r.next)}</p><div class="two" style="padding:14px 0"><div><h3>${m ? "Improve now" : "Do this first"}</h3>${tips(r.improve, m)}</div><div><h3>New ideas</h3>${tips(r.ideas || [], m)}</div></div>` : ""}
${(A.waiting || []).includes(who) ? `<div class="box"><p><b class="wait-ai"></b></p><p class="soft">It finishes by itself, also after you close and open Collabrix. To finish it sooner, <a href="#setting" data-go="setting:ai">add a key from another service</a>.</p><p><button class="plain tiny" data-unwait="${esc(who)}">Stop waiting</button></p></div>` : ""}<p><button class="${r ? "plain" : "go"}" data-review="${esc(who)}" ${A.keys.length && !(A.waiting || []).includes(who) ? "" : "disabled"}>${r ? "Review again" : "Ask the AI"}</button> <small>${!A.keys.length ? "Add a key in Settings to use this. Everything else works without AI." : r ? `Written by AI on ${esc(r.at)}${stale ? ". New work was pushed since then" : ""}. Check it before you use it.` : "This sends the code of this part to your AI service."}</small></p></div></section>`;
}
const extra = x => { const m = M(x.given || x.member || x.fits), done = {task: "Added to the roadmap", extra: "Kept as extra work", no: "Not needed"}[x.decision]; return `<li class="fold"><details data-k="x${esc(x.sha)}"><summary>${dot(x.given || x.member, "s")}<span><b>${esc(x.title)}</b><small>${esc(x.who)}, ${nice(localDay(x.at))}</small></span>${done ? `<span class="tag">${done}</span>` : ""}</summary><p>${x.why.map(esc).join(". ")}. ${x.added} lines added.</p>${done ? "" : `<p><b>${esc(x.advice)}</b></p>`}<div class="act"><button class="plain tiny" data-diff="${esc(x.sha)}" data-t="${esc(x.title)}">See the lines</button>${!A.admin ? "" : done ? (x.decision === "task" ? "" : `<button class="plain tiny" data-op='${esc(JSON.stringify({op: "extra", sha: x.sha, decision: "open", title: x.title}))}'>Decide again</button>`) : `<button class="go tiny" data-extra="${esc(x.sha)}">Decide</button>`}</div></details></li>`; };
const tips = (list, m) => `<ul class="items">${list.map(i => { const to = m || M(i.member); return `<li><div><h3>${esc(i.title)}</h3><p>${esc(i.why)}${i.file ? ` <code>${esc(i.file)}</code>` : ""}</p>${to ? `<div class="act"><button class="plain tiny" data-op='${esc(JSON.stringify({op: "add", member: to.id, title: i.title, hours: i.hours}))}'>${m ? "Add as task" : `Give to ${esc(to.name)}`}</button></div>` : ""}</div></li>`; }).join("") || "<li>None this time.</li>"}</ul>`;
function approve() {
  const s = S(), open = s.extras.filter(x => !x.decision), old = s.extras.filter(x => x.decision);
  return `<section class="head"><div><h1>Approve</h1><p>Work that needs your yes. Tasks with a test tick themselves.</p></div></section>
${tabs("approve", [["tasks", "Finished tasks", () => `<section class="sec"><ul class="items">${s.approvals.map(a => task(M(a.member), M(a.member).tasks.find(t => t.id === a.task)).replace("<h3>", `<p>${esc(a.name)}</p><h3>`)).join("") || '<li class="soft">Nothing is waiting. When someone presses “I finished this”, it comes here.</li>'}</ul></section>`, s.approvals.length],
["code", "Code to join", () => `<section class="sec"><ul class="items">${s.merges.map(a => `<li>${dot(a.member, "s")}<div><h3>${esc(a.name)}: ${many(a.ahead, "commit")}</h3><p>Check it on GitHub, then merge ${esc(a.branch)}.</p>${/^https:\/\/github\.com\//.test(A.url) ? `<div class="act"><a class="go tiny" target="_blank" rel="noopener" href="${esc(A.url.replace(/\.git$/, ""))}/compare/${encodeURIComponent(s.main)}...${encodeURIComponent(a.branch)}">Open on GitHub</a></div>` : ""}</div></li>`).join("") || '<li class="soft">All pushed work is already joined.</li>'}</ul></section>`, s.merges.length],
["extra", "Extra work", () => `<section class="sec"><p class="soft">Pushed work that the plan does not explain, such as new files or code from an AI. You decide if it belongs.</p><ul class="items">${open.map(extra).join("") || '<li class="soft">Nothing to decide.</li>'}</ul>${old.length ? `<details data-k="extra-done"><summary><b>Already decided</b> <small>${old.length}</small></summary><ul class="items" style="padding-left:0">${old.map(extra).join("")}</ul></details>` : ""}</section>`, open.length]])}`;
}
function how() {
  const s = S(), step = (t, p, i) => `<li style="--c:var(--c${i})"><h3>${t}</h3><p>${p}</p></li>`;
  return `<section class="head"><div><h1>How it works</h1><p>You keep working on GitHub as usual. Collabrix reads it and shows the team what is really finished.</p></div><span class="live"></span></section>
<ol class="how">${step("You push", "Push your work to your own branch, even when it is not finished.", 0)}${step("Collabrix sees it", "It asks GitHub for news about every 12 seconds, while it is open.", 1)}${step("It checks the work", "It runs your test, or looks for your function or file. A pass ticks the task.", 2)}${step("The admin approves", "Tasks without a test, such as slides, count after the admin approves them.", 3)}${step(`It joins ${esc(s.main)}`, "Your branch is merged, and everyone's parts work together.", 4)}</ol>
<div class="band"><div class="two"><section><h2>If you are a member</h2><ul class="items"><li><div><h3>Open My work</h3><p>The top task is the one to do first. The number on the right shows how much it adds to your percentage.</p></div></li><li><div><h3>Press Start when you begin a task</h3><p>The team then sees it under Happening now.</p></div></li><li><div><h3>Press “I finished this” for work without a test</h3><p>It shows as waiting until the admin approves it.</p></div></li></ul></section>
<section><h2>If you are the admin</h2><ul class="items"><li><div><h3>Read Needs attention first</h3><p>It shows late work, silent members, broken code and branches that change the same file.</p></div></li><li><div><h3>Open Approve once a day</h3><p>Check the finished tasks, and the code that waits to join ${esc(s.main)}.</p></div></li><li><div><h3>Say a change to the roadmap</h3><p>Press the microphone and say “move the pitch slides to 28 December”. You see the change before it is saved.</p></div></li></ul></section></div></div>
<section class="sec"><h2>How the percentage is made</h2><p style="max-width:70ch">Each task has planned hours. The percentage is the hours of finished tasks divided by all planned hours. The number of commits and lines never changes it, because many small commits do not mean more work. Work that is only on a laptop cannot be seen, so push it.</p></section>
<div class="band"><div class="two"><section><h2>What is stored on GitHub</h2><p>The whole team shares this, on the <b>team-tracker</b> branch of your project.</p><ul class="items"><li><div><h3>Roadmap</h3><p>Members, tasks, dates, hours and approvals, in <code>roadmap.json</code></p></div></li><li><div><h3>Change history</h3><p>Who changed what and when, in <code>log.jsonl</code></p></div></li><li><div><h3>Progress report</h3><p>A page to read on GitHub, in <code>PROGRESS.md</code></p></div></li></ul></section>
<section><h2>What stays on your laptop</h2><p>Only you have this, in the <b>.collabrix</b> folder in your home folder.</p><ul class="items"><li><div><h3>Settings and AI keys</h3><p>In <code>settings.json</code>. They are never sent to GitHub.</p></div></li><li><div><h3>A copy of the project</h3><p>It is used to read the work. You can delete it, and it is copied again when you connect.</p></div></li><li><div><h3>Test results and AI reviews</h3><p>Saved so that the same work is not done twice.</p></div></li></ul></section></div></div>`;
}
/* meetings */
const live = () => S()?.meetings.find(g => g.status === "live");
const when = d => `${new Date(d).toLocaleDateString("en-GB", {weekday: "short"})} ${nice(localDay(d))}, ${clock(d)}`;
const giving = (g, id) => g.tasks[id] && `${esc(g.tasks[id].title)}, by ${nice(g.tasks[id].due)}`;
const update = n => n ? `${n.done ? `<p>Done: ${esc(n.done)}</p>` : ""}${n.next ? `<p>Next: ${esc(n.next)}</p>` : ""}${n.blocked ? `<p class="bad">Blocked by: ${esc(n.blocked)}</p>` : ""}` : "";
const before = () => S().meetings.filter(g => g.status === "ended").pop();
const promise = m => { const old = before()?.tasks[m.id], t = old && m.tasks.find(t => t.id === old.task); return !old ? "" : `<p>Promised last time: ${esc(old.title)}. ${!t ? "It is not on their list any more." : t.state === "done" ? '<b class="ok">Finished</b>' : t.state === "review" ? "<b>Waiting for approval</b>" : `<b class="${t.late ? "bad" : ""}">${t.late ? "Late" : t.state === "doing" ? "Started" : "Not finished yet"}</b>`}</p>`; };
const pushed = id => { const from = before()?.ended || new Date(Date.now() - 864e5).toISOString(); return [...new Set(S().activity.filter(a => a.kind === "commit" && a.member === id && new Date(a.at) > new Date(from)).map(a => a.text))].slice(0, 5).join("; ").slice(0, 300); };
function meetings() {
  const s = S(), g = live(), rw = !A.readonly, planned = s.meetings.filter(x => x.status === "planned").sort((a, b) => a.at.localeCompare(b.at)), past = s.meetings.filter(x => x.status === "ended").reverse();
  const card = m => { const n = g.notes[m.id], t = giving(g, m.id); return `<section class="seat ${n && t ? "ready" : ""}" style="${col(m.id)}"><div class="hrow">${dot(m.id)}<span><b>${esc(m.name)}</b><small>${g.joined[m.id] ? `Joined ${clock(g.joined[m.id])}` : "Not here yet"}</small></span></div>${promise(m)}${update(n) || '<p class="soft">No update yet.</p>'}<p class="main">${t ? `<b>Main task:</b> ${t}` : "No main task yet"}</p>${rw ? `<div class="act">${m.id === A.me ? `<button class="${n ? "plain" : "go"} tiny" data-note="${esc(g.id)}">${n ? "Change my update" : "Write my update"}</button>` : ""}${A.admin ? `<button class="plain tiny" data-give="${esc(m.id)}">${t ? "Change task" : "Give main task"}</button>` : ""}</div>` : ""}</section>`; };
  const now = () => g ? `<div class="seats">${s.members.map(card).join("")}</div>` : `<section class="sec empty"><h2>No meeting is going on</h2><p class="soft">Everyone says what they finished and what is next. Each person leaves with one main task and one date.</p>${rw && A.admin ? `<div class="act"><button class="go" data-meet="now">Start a meeting now</button><button class="plain" data-meet="later">Plan a meeting</button></div>` : "<p>The admin starts the meeting. You get a message when it begins.</p>"}</section>`;
  const next = () => `<section class="sec"><ul class="items">${planned.map(x => `<li><div><h3>${esc(x.title)}</h3><p>${when(x.at)}${x.agenda ? `. ${esc(x.agenda)}` : ""}</p>${A.admin && rw ? `<div class="act"><button class="go tiny" data-op='${esc(JSON.stringify({op: "meeting_start", meeting: x.id}))}'>Start</button><button class="plain tiny" data-meet="${esc(x.id)}">Edit</button><button class="plain tiny" data-cancel="${esc(x.id)}">Cancel meeting</button></div>` : ""}</div></li>`).join("") || '<li class="soft">Nothing is planned.</li>'}</ul>${A.admin && rw && planned.length ? '<p><button class="plain tiny" data-meet="later">Plan another</button></p>' : ""}</section>`;
  const gone = () => `<section class="sec"><ul class="items">${past.map(x => `<li class="fold"><details data-k="${esc(x.id)}"><summary><span><b>${esc(x.title)}</b><small>${when(x.started)}, ${Object.keys(x.joined).filter(M).length} of ${s.members.length} joined</small></span></summary>${(x.votes || []).map(v => `<p><b>${esc(v.q)}</b> ${v.options.map(o => `${esc(o[0])}: ${o[1]}`).join(", ")}</p>`).join("")}${x.reason ? `<p>Ended without a task for everyone: ${esc(x.reason)}</p>` : ""}<div class="seats">${s.members.map(m => `<div class="seat" style="${col(m.id)}"><div class="hrow">${dot(m.id, "s")}<span><b>${esc(m.name)}</b>${x.joined[m.id] ? x.talk?.[m.id] ? `<small>Spoke for ${x.talk[m.id] < 60 ? many(x.talk[m.id], "second") : many(Math.round(x.talk[m.id] / 60), "minute")}</small>` : "" : "<small>Did not join</small>"}</span></div>${update(x.notes[m.id])}<p class="main">${giving(x, m.id) || "No main task"}</p></div>`).join("")}</div><div class="act"><button class="plain tiny" data-sum="${esc(x.id)}">Copy as WhatsApp message</button></div></details></li>`).join("") || '<li class="soft">No meetings yet.</li>'}</ul></section>`;
  const call = g && rw ? `<div class="act"><button class="go" data-room="${esc(g.id)}">Enter the 3D room</button>${g.link ? `<a class="plain btn" href="${esc(g.link)}" target="_blank" rel="noopener noreferrer" data-join="${esc(g.id)}">Open Google Meet</a>` : ""}${A.admin ? `<button class="plain" data-meet="${esc(g.id)}">Edit</button><button class="plain" data-end="${esc(g.id)}">End the meeting</button>` : ""}</div>` : "";
  return `<section class="head"><div><h1>${g ? esc(g.title) : "Meetings"}</h1>${g ? `<p>Started ${clock(g.started)}. ${Object.keys(g.joined).filter(M).length} of ${s.members.length} joined, ${Object.keys(g.tasks).filter(M).length} have a main task. ${esc(g.agenda)}</p>` : ""}<span class="live"></span></div>${call}</section>
${tabs("meetings", [["now", "Now", now, g ? "Live" : 0], ["next", "Planned", next, planned.length], ["past", "Past", gone]])}`;
}
function askLine(m) {
  const g = live(), old = before()?.tasks[m.id], t = old && m.tasks.find(t => t.id === old.task), n = g.notes[m.id];
  const last = !old ? "" : t?.state === "done" ? `Last time you promised: ${old.title}. It is finished. Well done. ` : `Last time you promised: ${old.title}. It is not finished yet. What happened? `;
  return n ? `${m.name}. ${last}You wrote that your next work is: ${n.next || "not said"}. ${n.blocked ? `You are stopped by: ${n.blocked}. Who can help?` : "Is anything stopping you?"}` : `${m.name}. ${last}What did you finish, what is next, and is anything stopping you?`;
}
function say_(t) { const was = $("gv").checked; $("gv").checked = true; speak(t); $("gv").checked = was; }
function writeNote(id) { const had = live().notes[A.me], auto = had ? "" : pushed(A.me), n = had || {done: auto, next: M(A.me).tasks.find(t => t.id === M(A.me).next[0])?.title}; ask("My update", `${auto ? `<p class="soft">Filled in from your pushes to GitHub. Correct it if needed.</p>` : ""}<label>What did you finish?<input name="done" maxlength="300" value="${esc(n.done || "")}"></label><label>What do you do next?<input name="next" maxlength="300" required value="${esc(n.next || "")}"></label><label>What is stopping you? (optional)<input name="blocked" maxlength="300" value="${esc(n.blocked || "")}"></label>`, "Share with the team", d => change({op: "meeting_note", meeting: id, ...d})); }
/* the 3D room is a separate file, so the app itself opens as fast as before */
const room = () => $("room")?.room;
async function enter(id) {
  if (room()) return; let r; try { r = await import("/room.js"); } catch { return toast("The 3D room could not open. Refresh the page and try again."); }
  const own = A.peer && A.peer.split(":");  // "" must mean the free public service
  r.lobby({me: () => A.me, S, M, esc, dot, col, ask, toast, copy, askLine, give, finish, edit, addTask, acts, note: writeNote, speak: say_, peer: () => own ? {host: own[0], port: +own[1], path: "/", secure: false} : {}, meeting: i => S()?.meetings.find(g => g.id === i),
    save: async ops => { await api("change", {ops, text: ""}); await load(true); }, refresh: () => api("refresh", {}).then(() => load(true)).catch(() => {}), left: () => {}, ended: () => { toast("The meeting has ended. Everyone's main task is in the roadmap."); tab.meetings = "past"; location.hash = "meetings"; draw(true); }}, id);
}
const change = op => api("change", {ops: [op], text: ""});
function meet(id) {
  const g = S().meetings.find(g => g.id === id), later = id === "later" || g?.status === "planned", old = g || S().meetings[S().meetings.length - 1] || {};
  const at = new Date(g ? g.at : Date.now() + 36e5), local = `${localDay(at)}T${String(at.getHours()).padStart(2, "0")}:${g ? String(at.getMinutes()).padStart(2, "0") : "00"}`;
  ask(g ? "Edit the meeting" : later ? "Plan a meeting" : "Start a meeting", `<label>Name<input name="title" required maxlength="80" value="${esc(g ? g.title : "Team meeting")}"></label>${later ? `<label>Day and time<input type="datetime-local" name="at" required value="${local}"></label>` : ""}<label>What to talk about (optional)<input name="agenda" maxlength="400" value="${esc(g?.agenda || "")}"></label><label>Google Meet link (optional)<input name="link" type="url" value="${esc(old.link || "")}" placeholder="https://meet.google.com/..."></label><small>The 3D room works without a link. Add one only if you also want faces on video. <a href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">Open a new Google Meet</a>, then copy its link here. You can use the same link every time.</small>`, g ? "Save" : later ? "Plan it" : "Start now", d => change({...d, op: g ? "meeting_edit" : "meeting_new", meeting: g?.id, at: d.at ? new Date(d.at).toISOString() : undefined}));
}
function give(id) {
  const m = M(id), g = live(), had = g.tasks[id], open = m.tasks.filter(t => t.state !== "done" && t.state !== "review");
  ask(`Main task for ${m.name}`, `<label>Task<select name="task">${open.map(t => `<option value="${esc(t.id)}" ${had?.task === t.id ? "selected" : ""}>${esc(t.title)}${t.due ? `, due ${nice(t.due)}` : ""}</option>`).join("")}<option value="" ${had && !had.task || !open.length ? "selected" : ""}>A new task</option></select></label><div id="newtask" class="pair"><label>Name of the new task<input name="title" maxlength="160" value="${esc(had && !had.task ? had.title : "")}"></label><label>Hours<input type="number" name="hours" min="0.25" max="200" step="0.25" value="${had?.hours || 1}"></label></div><label>Finish by<input type="date" name="due" required min="${esc(S().today)}" value="${esc(had?.due || S().today)}"></label><small>It is saved to the roadmap when you end the meeting.</small>`, "Give this task", d => change({op: "meeting_task", meeting: g.id, member: id, ...d, hours: +d.hours}));
  const pick = $("boxb").querySelector("select"), show = () => { $("newtask").hidden = !!pick.value; $("newtask").querySelector("input").required = !pick.value; }; pick.onchange = show; show();
}
function finish(id, data) {
  const g = S().meetings.find(g => g.id === id), none = S().members.filter(m => !g.tasks[m.id]);
  ask("End the meeting?", `<ul>${S().members.filter(m => g.tasks[m.id]).map(m => `<li>${esc(m.name)}: ${giving(g, m.id)}</li>`).join("")}</ul>${none.length ? `<p class="bad"><b>No main task yet: ${none.map(m => esc(m.name)).join(", ")}</b></p><label>Why can it end without one?<input name="reason" required maxlength="200"></label>` : "<p>Everyone has a main task. They are added to the roadmap now.</p>"}`, "End and save tasks", d => change({op: "meeting_end", meeting: id, ...data, reason: d.reason || ""}));
}
function summary(id) {
  const g = S().meetings.find(g => g.id === id);
  copy([`*${g.title}, ${when(g.started)}*`, "", ...S().members.map(m => { const t = g.tasks[m.id], n = g.notes[m.id]; return `*${m.name}*: ${t ? `${t.title} (by ${nice(t.due)})` : "no main task"}${n?.blocked ? `\nBlocked by: ${n.blocked}` : ""}`; }), ...(g.votes || []).map(v => `\n*${v.q}*\n${v.options.map(o => `${o[0]}: ${o[1]}`).join("\n")}`)].join("\n"), "Copied. Paste it in your WhatsApp group.");
}
const told = new Set();
function remind() {
  for (const g of S()?.meetings || []) {
    const left = (new Date(g.at) - Date.now()) / 6e4, k = g.id + g.at;
    if (g.status !== "planned" || left > 10 || left < 0 || told.has(k)) continue;
    told.add(k); const t = `${g.title} starts at ${clock(g.at)}`; toast(t);
    if (notify() === "on") new Notification(t, {body: g.agenda || "Open Collabrix to join.", icon: "/logo.svg", tag: k});
  }
}
function timeline() {
  const s = S(), open = t => ["todo", "doing"].includes(t.state), most = Math.max(4, ...s.members.flatMap(m => s.days.map(d => m.tasks.filter(t => t.due === d.date && open(t)).reduce((n, t) => n + t.hours * (1 - t.part), 0))));
  return `<section class="head"><div><h1>Plan</h1><p>${s.start ? `${nice(s.start)} to ${nice(s.end)}. ` : ""}Press any task to open it.</p>${A.readonly ? "" : `<p class="act"><button class="plain tiny" data-paste>Paste a roadmap</button>${A.admin ? ` <button class="plain tiny" data-plan="team">Fix the schedule</button> ${A.keys.length ? `<button class="go tiny" data-organise>Organise with AI</button>` : `<small><a href="#setting" data-go="setting:ai">Add an AI key</a> to organise it with AI.</small>`}` : ""}</p>`}</div><span class="live"></span></section>
<div class="plan" tabindex="0" style="--n:${s.days.length}"><div class="row top"><span></span>${s.days.map(d => `<b class="${d.date === s.today ? "now" : ""}"><small>${new Date(d.date + "T00:00").toLocaleDateString("en-GB", {weekday: "short"})}</small>${nice(d.date)}</b>`).join("")}</div>
${s.members.map(m => `<div class="row" style="${col(m.id)}"><span class="who">${dot(m.id)}<span><b>${esc(m.name)}</b><small>${m.percent}% done</small></span></span>${s.days.map(d => { const x = d.members[m.id], due = m.tasks.filter(t => t.due === d.date), h = due.filter(open).reduce((n, t) => n + t.hours * (1 - t.part), 0); return `<div class="day ${d.date === s.today ? "now" : ""}"><div class="load" title="${+h.toFixed(2)} hours left"><i style="width:${Math.min(100, 100 * h / most)}%"></i><small>${h ? +h.toFixed(1) + " h" : ""}</small></div>${due.map(t => `<button class="chip ${t.state} ${t.late ? "late" : ""}" data-see="${esc(t.id)}">${esc(t.title)}</button>`).join("")}${x.commits ? `<div class="sq" title="${esc(x.texts.join("\n"))}">${"<i></i>".repeat(Math.min(x.commits, 12))}<small>${many(x.commits, "push").replace("pushs", "pushes")}</small></div>` : ""}</div>`; }).join("")}</div>`).join("")}</div>
<section><div class="key" style="padding-bottom:30px"><span><i class="chip done">Finished</i></span><span><i class="chip doing">Started</i></span><span><i class="chip review">Waiting for approval</i></span><span><i class="chip todo">Planned</i></span><span><i class="chip late">Late</i></span></div></section>`;
}
function plot() {
  const g = $("burn"); if (!g || !S()) return;
  const s = S(), W = g.clientWidth, H = 300, L = 46, R = 62, T = 30, B = 30, n = s.days.length, x = i => L + (W - L - R) * (n > 1 ? i / (n - 1) : .5), y = v => T + (H - T - B) * (1 - v / 100);
  const real = s.days.map((d, i) => [i, d.real]).filter(d => d[1] !== null && d[1] !== undefined), step = Math.ceil(n / Math.max(2, Math.floor((W - 90) / 62)));
  const path = p => p.map(([i, v], k) => `${k ? "L" : "M"}${x(i)} ${y(v)}`).join(""), plan = s.days.map((d, i) => [i, d.plan]), t = s.days.findIndex(d => d.date === s.today), last = real[real.length - 1];
  g.setAttribute("viewBox", `0 0 ${W} ${H}`);
  g.innerHTML = [0, 25, 50, 75, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>${v % 50 ? "" : `<text x="${L - 10}" y="${y(v) + 5}" text-anchor="end">${v}%</text>`}`).join("")
    + `<path d="${path(plan)}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z" fill="var(--soft)" opacity=".1"/>`
    + s.days.map((d, i) => i % step ? "" : `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${nice(d.date)}</text>`).join("")
    + (t >= 0 ? `<line x1="${x(t)}" x2="${x(t)}" y1="${T - 8}" y2="${y(0)}" stroke="var(--ink)" stroke-width="1.5"/><text x="${x(t)}" y="${T - 14}" text-anchor="middle" style="fill:var(--ink);font-weight:700">Today</text>` : "")
    + `<path d="${path(plan)}" fill="none" stroke="var(--soft)" stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"/><text x="${W - R + 9}" y="${y(plan[n - 1][1]) + 5}">Plan</text>`
    + (real.length > 1 ? `<path d="${path(real)}L${x(last[0])} ${y(0)}L${x(real[0][0])} ${y(0)}Z" fill="var(--c0)" opacity=".18"/>` : "")
    + `<path d="${path(real)}" fill="none" stroke="var(--c0)" stroke-width="5" stroke-linejoin="round"/>` + real.map(([i, v]) => `<circle cx="${x(i)}" cy="${y(v)}" r="6" fill="var(--c0)" stroke="var(--bg)" stroke-width="2"/>`).join("")
    + (last ? `<text x="${x(last[0]) + 12}" y="${y(last[1]) + (last[1] < 12 ? -10 : 24)}" style="fill:var(--c0);font-weight:800;font-size:18px">${last[1]}% real</text>` : "");
}
const bars = () => { const s = S(), max = Math.max(1, ...s.members.map(m => m.hours)); return `<div class="bars">${s.members.map(m => { const w = m.hours * m.waiting / 100, d = Math.max(0, m.hours - m.hours_left - w), l = Math.max(0, m.hours - d - w), p = h => 100 * h / max; return `<div style="${col(m.id)}"><b>${esc(m.name)}</b><span role="img" aria-label="${+d.toFixed(1)} hours finished and ${+l.toFixed(1)} left"><i class="d" style="width:${p(d)}%"></i><i class="w" style="width:${p(w)}%"></i><i class="l" style="width:${p(l)}%"></i></span><small><b>${+l.toFixed(1)} h</b> left of ${+m.hours.toFixed(1)}</small></div>`; }).join("")}</div>`; };
const pushes = () => { const s = S(), all = s.days.filter(d => d.date <= s.today).slice(-14), n = d => s.members.reduce((k, m) => k + d.members[m.id].commits, 0), max = Math.max(4, ...all.map(n)); return `<div class="cols">${all.map(d => `<div><small>${n(d) || ""}</small><span style="height:${150 * n(d) / max}px">${s.members.map(m => d.members[m.id].commits ? `<i style="${col(m.id)};flex:${d.members[m.id].commits}" title="${esc(m.name)}: ${d.members[m.id].commits}"></i>` : "").join("")}</span><small>${nice(d.date)}</small></div>`).join("")}</div>`; };
function activity() {
  const s = S(), list = s.activity.filter(a => filter === "all" || (filter === "roadmap" ? a.kind === "roadmap" : a.member === filter || a.kind !== "roadmap" && a.parts.includes(filter) && !a.first));
  const days = {}; list.forEach(a => (days[localDay(a.at)] ||= []).push(a));
  const f = (v, t) => `<button class="plain tiny" data-filter="${esc(v)}" aria-pressed="${filter === v}">${esc(t)}</button>`;
  return `<section class="head"><div><h1>Updates</h1><p>What everyone is doing, straight from GitHub.</p></div><span class="live"></span></section>
<section class="now5">${s.members.map(m => `<div>${dot(m.id, "s")}<b>${esc(m.name)}</b><p>${esc(m.now.say)}${m.now.at ? `, ${ago((Date.now() - new Date(m.now.at)) / 1000)}` : ""}</p><small><b class="ok">${m.tasks.filter(t => t.state === "done").length} done</b>, ${m.left} to do</small></div>`).join("")}</section>
<section><div class="filt">${f("all", "Everything")}${s.members.map(m => f(m.id, m.name)).join("")}${f("roadmap", "Roadmap changes")}</div></section>
<section class="log" style="padding-bottom:30px">${Object.entries(days).map(([d, a]) => `<h3>${d === s.today ? "Today, " : ""}${nice(d)}</h3><ul class="items">${a.map(x => `<li class="fold"><details data-k="u${esc(x.at + x.sha)}"><summary><time>${clock(x.at)}</time>${dot(x.member, "s")}<span><b>${esc(x.text)}</b><small>${esc(x.who)}, ${{commit: "push", merge: "merge", roadmap: "roadmap change"}[x.kind]}</small></span></summary><p>${x.added + x.removed ? `${x.added} lines added, ${x.removed} removed. ` : ""}${x.said ? `They said: “${esc(x.said)}”. ` : ""}${x.files.slice(0, 8).map(esc).join(", ")}${x.files.length > 8 ? ` and ${x.files.length - 8} more` : ""}</p>${x.sha ? `<p><button class="plain tiny" data-diff="${esc(x.sha)}" data-t="${esc(x.text)}">See the lines</button></p>` : ""}</details></li>`).join("")}</ul>`).join("") || "<p>Nothing here yet.</p>"}</section>`;
}
function connect() {
  const f = (id, h, p, l, ph, b) => `<form class="card" data-form="connect"><h2>${h}</h2><p>${p}</p><label>${l}<input id="${id}" name="url" required placeholder="${ph}"></label><button class="go">${A.busy ? esc(A.busy) + "…" : b}</button></form>`;
  return `<section class="open"><h1 aria-label="Every task, every teammate, one clear line"><span>every ${shape.tick} task</span><span>${shape.faces} every teammate</span><span>one clear ${shape.track} line</span></h1><p>Collabrix reads your team's GitHub project and shows who really finished what.</p>${shape.stars}</section>
${steps(0)}<section class="cards">${f("url", "Start a project", "For the admin. You set up the team once.", "GitHub link", "https://github.com/owner/project", "Connect the project")}${f("code", "Join your team", "For a member. Your admin sends you this code.", "Join code", "CBX-...", "Join")}</section><p class="soft" style="padding-bottom:30px">For a private project, GitHub may ask you to sign in. Collabrix never sees your password.</p>`;
}
const shape = {
  tick: '<svg viewBox="0 0 190 100" class="sh" aria-hidden="true"><rect x="2" y="6" width="186" height="88" rx="44" fill="#dcd8ff"/><circle cx="144" cy="50" r="44" fill="#4b3fd6"/><path d="M125 51l13 13 25-27" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="46" cy="50" r="15" fill="none" stroke="#4b3fd6" stroke-width="6" stroke-dasharray="7 8"/></svg>',
  faces: '<svg viewBox="0 0 220 100" class="sh" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="#ffc94d"/><circle cx="110" cy="50" r="46" fill="#00797a"/><circle cx="170" cy="50" r="46" fill="#8a55c9"/><g fill="#14141a"><circle cx="37" cy="45" r="4.5"/><circle cx="61" cy="45" r="4.5"/></g><path d="M36 61q13 13 26 0" fill="none" stroke="#14141a" stroke-width="5" stroke-linecap="round"/><g fill="#fff"><circle cx="99" cy="45" r="4.5"/><circle cx="123" cy="45" r="4.5"/><circle cx="159" cy="45" r="4.5"/><circle cx="183" cy="45" r="4.5"/></g><path d="M98 61q13 13 26 0M160 63h22" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>',
  track: '<svg viewBox="0 0 230 100" class="sh wide" aria-hidden="true"><path d="M14 50h202" stroke="#d9d9e2" stroke-width="16" stroke-linecap="round"/><path d="M14 50h128" stroke="#c25700" stroke-width="16" stroke-linecap="round"/><circle cx="24" cy="50" r="20" fill="#c25700"/><circle cx="83" cy="50" r="20" fill="#c25700"/><circle class="run" cx="142" cy="50" r="24" fill="#fff" stroke="#c25700" stroke-width="12"/><circle cx="206" cy="50" r="17" fill="#fff" stroke="#d9d9e2" stroke-width="9"/></svg>',
  stars: `<svg class="solid a" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a9b6ff"/><stop offset=".45" stop-color="#4b3fd6"/><stop offset="1" stop-color="#1f1a8c"/></linearGradient><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff" stop-opacity=".95"/><stop offset="1" stop-color="#9ff0ff" stop-opacity="0"/></linearGradient></defs><path d="M100 8c10 0 14 52 29 63 11 15 63 19 63 29s-52 14-63 29c-15 11-19 63-29 63s-14-52-29-63c-11-15-63-19-63-29s52-14 63-29c15-11 19-63 29-63z" fill="url(#g1)"/><path d="M98 26c4 26 8 42 18 52-14 4-24 12-32 26-8-14-20-20-36-24 26-6 44-18 50-54z" fill="url(#g2)"/><path d="M176 102c-24 5-40 12-46 26 4-14 0-24-8-32 14-2 34 0 54 6z" fill="#ff9be8" opacity=".55"/></svg>
<svg class="solid b" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e2d6ff"/><stop offset=".5" stop-color="#9a7bf0"/><stop offset="1" stop-color="#5a35c9"/></linearGradient></defs><path d="M100 12l78 43v90l-78 43-78-43V55z" fill="#4b3fd6"/><path d="M100 12l78 43-78 44-78-44z" fill="url(#g3)"/><path d="M100 99l78-44v90l-78 43z" fill="#2b2399"/><path d="M178 55v34l-78 98v-40z" fill="#ff9be8" opacity=".5"/><path d="M178 95v24l-60 60-18 8z" fill="#7fe8ff" opacity=".55"/><path d="M34 57l66-36 30 17-66 37z" fill="#fff" opacity=".45"/></svg>
<svg class="solid c" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="g4" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c9b8ff"/><stop offset=".5" stop-color="#6a57ea"/><stop offset="1" stop-color="#2b2399"/></linearGradient></defs><g fill="none" stroke-linecap="round"><g stroke="url(#g4)" stroke-width="25"><path d="M30 150C22 60 72 26 70 92S46 178 74 150C62 60 112 26 110 92S86 178 114 150C102 60 152 26 150 92S136 168 172 132"/></g><g stroke="#fff" stroke-width="5" opacity=".7"><path d="M31 118c2-30 12-50 22-56M73 116c2-30 12-50 22-56M113 116c2-30 12-50 22-56"/></g></g></svg>`};
const steps = n => `<ol class="steps" aria-label="Setup steps">${["Connect GitHub", "Check your team", "See the progress"].map((t, i) => `<li class="${i < n ? "ok" : i === n ? "now" : ""}" ${i === n ? 'aria-current="step"' : ""}><i></i>${t}</li>`).join("")}</ol>`;
let person_ = "";
function signin() {
  const p = A.people.find(p => p.id === (person_ || A.me)) || null;
  return `<section class="gate"><img src="/guide.svg" alt="" width="150"><h1>${esc(A.title)}</h1>${p ? `<form class="card" data-form="${p.registered ? "signin" : "register"}"><h2>${p.registered ? `Welcome back, ${esc(p.name)}` : `Hello ${esc(p.name)}, choose your password`}</h2>${p.registered ? "" : "<p>You need it each time you open Collabrix. Make a new one. Do not use your Gmail or GitHub password.</p>"}<input type="hidden" name="member" value="${esc(p.id)}"><input class="hide" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" value="${esc(p.name)}"><label>Password<input id="pass" name="password" type="password" required minlength="${p.registered ? 1 : 10}" autocomplete="${p.registered ? "current" : "new"}-password"></label>${p.registered ? "" : '<label>Same password again<input name="again" type="password" required autocomplete="new-password"></label>'}<label class="tick"><input type="checkbox" name="keep">Keep me signed in on this laptop</label><button class="go">${p.registered ? "Sign in" : "Register"}</button><button type="button" class="plain" data-who="none">This is not me</button>${p.registered ? "<small>Forgot it? Ask the admin to reset your password.</small>" : ""}</form>` : `<p>Choose your name</p><div class="people">${A.people.map((p, i) => `<button type="button" data-who="${esc(p.id)}"><span class="dot" style="--c:var(--c${i % 8})">${esc(first2(p.name))}</span><b>${esc(p.name)}</b><small>${p.admin ? "Admin" : "Member"}${p.registered ? "" : ", new"}</small></button>`).join("")}</div>`}</section>`;
}
function begin() {
  const s = A.suggest; setup ||= s.members.map(m => ({...m}));
  return `<section class="hero low"><div><h1>Set up ${esc(s.project)}</h1><p>Check the names. This adds one new branch on GitHub, called team-tracker. Your code is not changed.</p></div></section>${steps(1)}
<div class="two wide"><section><form class="form" data-form="begin" style="max-width:none"><label>Project name<input name="project" value="${esc(s.project)}" required></label><div class="pair"><label>First day<input type="date" name="start" value="${esc(s.start)}" required></label><label>Last day<input type="date" name="end" value="${esc(s.end || "")}" required></label></div>
<h2>Members</h2>${setup.map((m, i) => `<div class="team"><span class="dot s" style="--c:var(--c${i % 8})">${esc(first2(m.name || "?"))}</span><input aria-label="Name" data-m="${i}" data-f="name" value="${esc(m.name)}" placeholder="Name"><input aria-label="Part" data-m="${i}" data-f="part" value="${esc(m.part)}" placeholder="Part, such as Login"><input aria-label="Branch" data-m="${i}" data-f="branch" value="${esc(m.branch)}" placeholder="Their branch"><button type="button" class="plain" data-drop="${i}" aria-label="Remove ${esc(m.name || "member")}">×</button></div>`).join("")}<p><button type="button" class="plain tiny" data-more>Add a member</button> <small>${many(s.members.reduce((n, m) => n + m.tasks, 0), "task")} ready to load.</small></p>
<label>Your roadmap (optional)<textarea id="firstroad" name="road" rows="5" placeholder="Paste your plan here: each person's name, then one task on each line"></textarea></label><div class="pair"><label>Admin<select name="admin">${setup.map(m => `<option value="${esc(m.id || "")}">${esc(m.name)}</option>`).join("")}</select></label><label>You are<select name="me">${setup.map(m => `<option value="${esc(m.id || "")}">${esc(m.name)}</option>`).join("")}</select></label></div><label>Your new password for Collabrix<input id="newpass" type="password" name="password" required minlength="10" autocomplete="new-password"></label><small>10 characters or more. Do not use your Gmail or GitHub password. Your members choose their own.</small><button class="go">Start tracking</button></form></section><section class="stack"><h2>GitHub access</h2>${access()}<h2>Your team</h2><div class="peek">${setup.map((m, i) => `<div style="--c:var(--c${i % 8})"><b data-peek="${i}">${esc(m.name) || "New member"}</b><span class="track">${"<i></i><span class='st'></span>".repeat(Math.max(2, Math.min(9, m.tasks || 0)))}</span><small>${many(m.tasks || 0, "task")}</small></div>`).join("")}</div></section></div>`;
}
function settings() {
  const s = S();
  return `<section class="head"><div><h1>Settings</h1><p>These stay on this laptop.</p></div></section>
${tabs("setting", [s && A.admin && ["team", "Team", () => `<section class="sec"><h2>Team</h2><p style="max-width:70ch">Press Copy invite and send it to that person. The code opens this project with their name already chosen. The code is not a password: the owner must also add their GitHub account to the project.</p><ul class="items">${s.members.map(m => `<li>${dot(m.id, "s")}<div><h3>${esc(m.name)}${m.admin ? " (admin)" : ""}</h3><p>${esc(m.part || "No part yet")}. Branch: ${esc(m.branch || "none")}. Emails: ${esc(m.emails.join(", ") || "none yet, so commits are matched by name")}</p><div class="act">${m.id === A.me ? "" : `<button class="go tiny" data-invite="${esc(m.id)}">Copy invite</button>`}<button class="plain tiny" data-person="${esc(m.id)}">Edit</button>${(A.registered || []).includes(m.id) && m.id !== A.me ? `<button class="plain tiny" data-reset="${esc(m.id)}">Reset password</button>` : ""}${m.tasks.length || m.admin ? "" : `<button class="plain tiny" data-op='${esc(JSON.stringify({op: "member_remove", member: m.id}))}'>Remove</button>`}</div></div></li>`).join("")}</ul><p class="act" style="margin-top:14px"><button class="plain" data-newperson>Add a member</button> <button class="plain" data-project>Change dates or admin</button></p></section>`],
["connect", "Checks and alerts", () => `<div class="two"><section class="stack"><h2>Test checks</h2><p>${A.tests ? "On. Collabrix runs the team's tests to prove that a task works." : "Off. Collabrix cannot prove the tasks that need tests, so they show as not finished."}</p><p>${A.tests ? '<button class="plain" data-act="prepare">Install the packages again</button> <button class="plain" data-act="tests_off">Turn off</button>' : `<button class="go" data-act="prepare" ${A.stage === "ready" && A.me ? "" : "disabled"}>Turn on test checks</button>`}</p><small>This runs your team's code on this laptop, in a temporary copy. Turn it on only for a team you trust.</small>
</section><section class="stack"><h2>Notifications</h2><p>${{on: "On. You get a desktop message when a teammate pushes, merges or changes the roadmap, while Collabrix is open in the browser.", off: "Off. Turn them on to get a desktop message when a teammate pushes, merges or changes the roadmap.", blocked: "Blocked by the browser. Press the icon beside the address and allow notifications.", none: "This browser cannot show notifications."}[notify()]}</p><p>${{on: '<button class="plain" data-bell="off">Turn off</button>', off: '<button class="go" data-bell="on">Turn on notifications</button>'}[notify()] || ""}</p></section></div><div class="two"><section class="stack">${A.stage === "connect" ? "" : `<h2>GitHub access</h2>${access()}`}</section><section class="stack"><h2>See it on your phone</h2>${A.phone ? `<p>Open this link on a phone that uses the same Wi-Fi. It can only show the progress.</p><p><code style="user-select:all;overflow-wrap:anywhere">${esc(A.phone)}</code></p><p><button class="plain" data-phone="">Turn off</button></p><small>Anyone on this Wi-Fi who has the link can read the progress. Turn it off on a public network.</small>` : `<p>Off. Turn it on to read the live progress on a phone that uses the same Wi-Fi as this laptop.</p><p><button class="plain" data-phone="1">Turn on the phone link</button></p>`}${s ? `<h2>Share the progress</h2><p>Writes PROGRESS.md on the team-tracker branch, so anyone in the team can read it on GitHub from a phone.</p><p><button class="plain" data-act="publish">Share it now</button></p>` : ""}
</section></div>`],
["ai", "AI keys", () => `<section class="sec stack"><h2>AI keys</h2><p>Collabrix uses the first key. If it is busy, used up or refused, it moves to the next one. When no key works, only the AI review and free speech stop. Everything else goes on.</p><ul class="items">${A.keys.map((k, i) => `<li><div><h3>${i ? `Backup ${i}` : "Main key"}: ${esc(k.name)}${k.name.startsWith("Ollama") ? "" : `, ends in ${esc(k.end)}`}</h3><p>${esc(k.say)}${k.wait ? ` for ${k.wait} seconds` : ""}. ${many(k.used, "answer")} since Collabrix started.</p></div>${i ? `<button class="plain tiny" data-act="key_first" data-i="${i}">Use first</button>` : ""}<button class="plain tiny" data-act="key_remove" data-i="${i}">Remove</button></li>`).join("") || "<li>No key yet.</li>"}</ul>
<form class="form" data-form="key"><label>Add a key<input id="newkey" name="key" type="password" autocomplete="off" required placeholder="gsk_, AIza, sk-or-, xai- or ollama"></label><button class="go">Add key</button><small>Free ones: Groq (console.groq.com), Gemini (aistudio.google.com) and OpenRouter (openrouter.ai, free models only). A key from a second service helps more than a second key from the same account. Type ollama for the offline AI on this laptop.</small></form>
<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="auto" style="width:22px;min-height:22px;flex:none" ${A.auto_review ? "checked" : ""}>Review my part automatically after each push</label></section>`],
["more", "Account and help", () => `<section class="sec stack">${s && M(A.me) ? `<h2>${esc(M(A.me).name)}, ${A.admin ? "admin" : "member"}</h2><p class="act"><button class="plain" data-password>Change password</button><button class="plain" data-signout>Sign out</button></p>` : ""}<h2>Projects</h2><ul class="items">${A.projects.map(p => `<li><div><h3>${esc(p.title)}</h3></div>${p.on ? '<span class="tag">Open now</span>' : `<button class="plain tiny" data-open="${esc(p.id)}">Open</button>`}</li>`).join("")}</ul><form class="form" data-form="connect"><label>Add another project<input id="url" name="url" required placeholder="GitHub link or join code"></label><button class="plain">Connect</button></form><h2>Help</h2><p><a href="#how">How Collabrix works, and where the data is stored</a></p></section>`]])}`;
}

let answer = null, lastSaid = "";
function ask(title, body, button, done) {
  if (!body.includes('class="diff"')) $("box").classList.remove("wide"); $("boxt").textContent = title; $("boxb").innerHTML = body; $("boxy").textContent = button; $("box").querySelector("menu .plain").hidden = button === "Close"; $("boxe").textContent = ""; $("boxy").disabled = false; answer = done; if (!$("box").open) $("box").showModal();
}
$("boxy").onclick = async e => {
  e.preventDefault(); if (!$("box").querySelector("form").reportValidity()) return;
  $("boxy").disabled = true;
  try { const r = await answer(Object.fromEntries(new FormData($("box").querySelector("form")))); $("box").close(); if (r?.said) toast(r.said.join(". ")); }
  catch (x) { $("boxe").textContent = x.message; }
  $("boxy").disabled = false; load(true);
};
const confirmOps = (r, title = "Is this right?") => ask(title, `${r.clean ? `${["a screenshot", "Organised with AI"].includes(r.text) ? "" : `<p class="soft">You said: ${esc(r.text)}</p>`}<p><b>Understood as:</b> ${esc(r.clean)}</p>` : ""}<ul>${r.said.map(t => `<li>${esc(t)}</li>`).join("")}</ul><small>${r.how === "AI" ? "Understood by AI, so read it carefully. " : ""}The team sees this after you save it.</small>${r.how === "rules" && A.keys.length ? `<p><button type="button" class="plain tiny" id="fix">Fix the wording with AI</button></p>` : ""}`, "Save to GitHub", () => api("change", {ops: r.ops, text: r.clean || r.text}));
$("boxb").addEventListener("click", async e => {
  if (e.target.id !== "fix") return; e.target.disabled = true; e.target.textContent = "The AI is reading…";
  try { const r = await api("understand", {text: lastSaid, ai: true}); $("box").close(); confirmOps(r); } catch (x) { $("boxe").textContent = x.message; e.target.textContent = "Fix the wording with AI"; e.target.disabled = false; }
});
$("say").onsubmit = async e => {
  e.preventDefault(); const t = $("words").value.trim(); if (!t) return;
  const b = e.target.querySelector(".go"); b.disabled = true;
  lastSaid = t; try { const r = await api("understand", {text: t}); confirmOps(r); $("words").value = ""; } catch (x) { toast(x.message); }
  b.disabled = false;
};
async function shot(file) {
  if (!file || !A.state || !A.me || A.readonly) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast("Choose a picture: PNG, JPG or WebP.");
  let small;
  try {
    const b = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = document.createElement("canvas");
    c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); small = c.toDataURL("image/jpeg", .85);
  } catch { return toast("This picture could not be opened."); }
  ask("Read this screenshot?", `<img src="${small}" alt="Your screenshot"><label>What should I look for? (optional)<input name="hint" maxlength="400" placeholder="Add the tasks from this chat"></label><small>The picture goes to Gemini. Cover passwords, keys, phone numbers and private messages first.</small>`, "Read it", async d => {
    const r = await api("picture", {picture: small, text: d.hint}); setTimeout(() => confirmOps(r, "Changes from your screenshot"), 0);
  });
}
$("shot").onclick = () => $("shotfile").click();
$("shotfile").onchange = e => { shot(e.target.files[0]); e.target.value = ""; };
addEventListener("paste", e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith("image/")); if (f && !$("box").open) { e.preventDefault(); shot(f); } });
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition; let ear = null;
$("mic").onclick = () => {
  if (ear) return ear.stop();
  if (!Speech) return toast("This browser cannot listen. Open Collabrix in Chrome or Edge, or type the change.");
  ear = new Speech(); ear.lang = "en-IN"; ear.interimResults = true; $("mic").classList.add("on"); let final = false;
  ear.onresult = e => { $("words").value = [...e.results].map(r => r[0].transcript).join(" "); final = e.results[e.results.length - 1].isFinal; };
  ear.onerror = e => toast({"not-allowed": "Allow the microphone in the browser, then try again.", network: "Voice needs the internet. You can type the change.", "no-speech": "I did not hear anything."}[e.error] || "I could not listen. You can type the change.");
  ear.onend = () => { ear = null; $("mic").classList.remove("on"); if (final) $("say").requestSubmit(); };
  ear.start();
};
$("who").onclick = () => { tab.setting = "more"; if (page() === "setting") move(() => draw(true)); else location.hash = "setting"; };
$("view").addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)), b = f.querySelector(".go,.plain:not([type=button])"); b.disabled = true;
  if (f.dataset.form === "connect") { b.textContent = "Connecting…"; setup = null; if (await act("connect", d)) { document.activeElement?.blur(); location.hash = ""; draw(true); } }
  if (f.dataset.form === "key") await act("key_add", d, "Key added");
  if (["signin", "register"].includes(f.dataset.form)) {
    if (d.again !== undefined && d.again !== d.password) toast("The two passwords are different.");
    else { b.textContent = "One moment…"; if (await act(f.dataset.form === "signin" ? "sign_in" : "register", {member: d.member, password: d.password, keep: !!d.keep})) { document.activeElement?.blur(); person_ = ""; location.hash = "team"; frame(); move(() => draw(true)); } }
  }
  if (f.dataset.form === "begin") {
    b.textContent = "Creating the tracker. This can take a minute…";
    const at = n => setup[f.elements[n].selectedIndex];
    setup.forEach((m, i) => { m.id ||= "m" + (90 + i); });
    let bad = ""; const was = toast_; toast_ = t => { bad = t; was(t); };
    const ok = await act("begin", {...d, members: setup, admin: at("admin").id, me: at("me").id}, "Tracking has started"); toast_ = was;
    if (ok) { if (d.road?.trim()) setTimeout(() => { guide(part, 99); pasteRoad(d.road); }, 500); setup = null; document.activeElement?.blur(); location.hash = "team"; frame(); draw(true); }
    else { const p = $("view").querySelector("[data-bad]") || document.createElement("p"); p.dataset.bad = ""; p.className = "bad"; p.setAttribute("role", "alert"); p.textContent = bad; $("view").querySelector("form[data-form=begin]")?.append(p); }
  }
  b.disabled = false;
});
$("view").addEventListener("input", e => { const x = e.target.dataset; if (x.m) { setup[x.m][x.f] = e.target.value; if (x.f === "name") { const p = $("view").querySelector(`[data-peek="${x.m}"]`); if (p) p.textContent = e.target.value || "New member"; } if (x.f === "name") for (const s of $("view").querySelectorAll("select")) s.options[x.m].textContent = e.target.value; } });
$("view").addEventListener("change", e => { if (e.target.id === "auto") act("auto_review", {on: e.target.checked}); });
document.addEventListener("click", async e => {
  const b = e.target.closest("#view button, #box button"); if (!b) return; const x = b.dataset;
  if (x.tab) { const [p, t] = x.tab.split(":"); tab[p] = t; return move(() => draw(true)); }
  if (x.op) { const op = JSON.parse(x.op); if (op.op === "add") return confirmOps({ops: [op], said: [`Add “${op.title}” to ${(M(op.member) || {}).name}, ${op.hours} h`], text: "", how: ""}, "Add this task?"); b.disabled = true; b.textContent = "Saving…"; await act("change", {ops: [op], text: ""}, "Saved to GitHub"); if ($("box").open) $("box").close(); }
  if (x.meet) meet(x.meet);
  if (x.give) give(x.give);
  if (x.end) finish(x.end);
  if (x.sum) summary(x.sum);
  if (x.room) enter(x.room);
  if (x.here) { b.disabled = true; await act("change", {ops: [{op: "meeting_join", meeting: x.here}]}, "You are marked as here"); }
  if (x.cancel) ask("Cancel this meeting?", `<p>${esc(S().meetings.find(g => g.id === x.cancel).title)} is removed for the whole team.</p>`, "Cancel the meeting", () => change({op: "meeting_cancel", meeting: x.cancel}));
  if (x.note) writeNote(x.note);
  if (x.unwait) act("stop_waiting", {who: x.unwait});
  if (x.bell) { if (x.bell === "on") await Notification.requestPermission(); try { localStorage.setItem("notify", x.bell); } catch {} if (notify() === "on") new Notification("Collabrix notifications are on", {body: "You will see your team's updates here.", icon: "/logo.svg"}); draw(true); }
  if ("phone" in x) act("phone", {on: !!x.phone});
  if ("share" in x) {
    const s = S(), t = [`*${s.project}: ${s.overall}% finished*`, "", ...s.members.map(m => { const n = m.tasks.find(t => t.id === m.next[0]); return `*${m.name}: ${m.percent}%*${m.waiting ? ` (+${m.waiting}% to approve)` : ""}\nNext: ${n ? n.title : "nothing left"}`; }), "", "Please push your work today, even if it is not finished."].join("\n");
    copy(t, "Copied. Paste it in your WhatsApp group.");
  }
  if (x.plan) plan(x.plan);
  if ("paste" in x) pasteRoad();
  if ("organise" in x) { b.disabled = true; b.textContent = "The AI is organising…"; try { confirmOps(await api("organise", {}), "Organise the roadmap?"); } catch (e) { toast(e.message); } b.disabled = false; b.textContent = "Organise with AI"; }
  if (x.day) { chosen = x.day; return move(() => draw(true)); }
  if (x.who) { person_ = x.who; if (x.who === "none") A.me = null; move(() => draw(true)); return $("pass")?.focus(); }
  if ("signout" in x) { person_ = ""; return act("sign_out", {}, "Signed out"); }
  if ("password" in x) return ask("Change your password", '<label>Old password<input name="old" type="password" required autocomplete="current-password"></label><label>New password<input name="password" type="password" required minlength="10" autocomplete="new-password"></label>', "Change it", d => api("password", d).then(() => toast("Password changed")));
  if (x.reset) { const m = M(x.reset); return ask(`Reset ${m.name}'s password?`, "<p>They choose a new password the next time they open Collabrix.</p>", "Reset it", () => api("change", {ops: [{op: "reset", member: m.id}]})); }
  if (x.see) { const m = S().members.find(m => m.tasks.some(t => t.id === x.see)), t = m.tasks.find(t => t.id === x.see); ask(t.title, `<p class="soft">${esc(m.name)}, ${nice(t.due)}, ${t.hours} h, ${stateWord(t)}</p><p>${esc(t.why)}</p>${t.problem ? `<p class="bad">${esc(t.problem)}</p>` : ""}${t.note ? `<p>Note: ${esc(t.note)}</p>` : ""}<div class="act">${acts(m, t)}</div>`, "Close", async () => {}); }
  if (x.extra) { const e = S().extras.find(e => e.sha === x.extra), who = e.member || e.fits; ask("What is this extra work?", `<label>Name<input name="title" value="${esc(e.title)}" required minlength="3"></label><label>Who did it<select name="member">${S().members.map(m => `<option value="${esc(m.id)}" ${m.id === who ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label><label>Decision<select name="decision"><option value="task">Add it to the roadmap as finished work</option><option value="extra" selected>Keep it as extra. The percentage does not change</option><option value="no">It is not needed</option></select></label><label>Hours, if you add it to the roadmap<input type="number" name="hours" min="0.25" max="40" step="0.25" value="1"></label>`, "Save to GitHub", d => api("change", {ops: [{op: "extra", sha: e.sha, ...d, hours: +d.hours}]})); }
  if (x.diff) { b.disabled = true; try { const r = await api("diff", {sha: x.diff}); lines_(x.t, r); } catch (e) { toast(e.message); } b.disabled = false; }
  if (x.edit) edit(x.edit);
  if (x.addtask) addTask(x.addtask);
  if (x.review) { b.disabled = true; b.textContent = "The AI is reading…"; await act("review", {who: x.review}); }
  if (x.filter) { filter = x.filter; draw(true); }
  if (x.act) { b.disabled = true; await act(x.act, {index: +x.i}, {publish: "PROGRESS.md is updated", prepare: "Preparing the tests. You can keep working"}[x.act]); }
  if (x.open) act("open", {id: x.open}).then(() => location.hash = "team");
  if ("more" in x) { setup.push({name: "", part: "", branch: ""}); draw(true); }
  if (x.drop) { setup.splice(+x.drop, 1); draw(true); }
  if (x.person) person(M(x.person));
  if (x.invite) { const m = M(x.invite), web = A.url.replace(/\.git$/, ""); copy(`*Join ${S().project} on Collabrix*\n\nHi ${m.name}, you are in our team${m.part ? ` for the ${m.part} part` : ""}.\n\n1. Accept the GitHub invitation in your email. If you did not get one, send me your GitHub username.\n2. Open this page, download "Install Collabrix.bat" and double-click it: https://github.com/Goutham123-l/collabrix\n3. Paste this code and press Connect:\n\n${A.codes[m.id]}\n\nProject: ${web}`, `Invite for ${m.name} is copied. Paste it in a private chat with them.`); }
  if ("newperson" in x) ask("Add a member", `<label>Name<input name="name" required maxlength="60"></label><label>Part<input name="part" placeholder="Login page"></label><label>Branch<input name="branch" placeholder="member6-login"></label><small>After you save, press Copy invite and send it to them.</small>`, "Add to the team", d => api("change", {ops: [{op: "member_add", ...d}]}));
  if ("project" in x) ask("Dates and admin", `<div class="pair"><label>First day<input type="date" name="start" value="${esc(S().start)}" required></label><label>Last day<input type="date" name="end" value="${esc(S().end || "")}" required></label></div><label>Admin<select name="admin">${S().members.map(m => `<option value="${esc(m.id)}" ${m.admin ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>`, "Save", d => api("change", {ops: [{op: "project", start: d.start, end: d.end, admins: [d.admin]}]}));
});
async function copy(t, good) {
  try { await navigator.clipboard.writeText(t); } catch { const a = document.createElement("textarea"); a.value = t; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  toast(good);
}
function lines_(title, r) {
  let on = false; const out = r.text.split("\n").map(l => {
    if (l.startsWith("diff --git")) { on = false; return `<div class="f">${esc(l.split(" b/").pop())}</div>`; }
    if (l.startsWith("@@")) { on = true; return `<div class="h">${esc(l)}</div>`; }
    return on ? `<div class="${l[0] === "+" ? "a" : l[0] === "-" ? "r" : ""}">${esc(l) || " "}</div>` : "";
  }).join("");
  $("box").classList.add("wide"); ask(title, `<div class="diff" tabindex="0">${out || "<div>No text lines in this change.</div>"}</div><small>Green lines were added and red lines were removed.${r.cut ? " This change is long, so only the first part is shown." : ""}</small>`, "Close", async () => {});
}
function pasteRoad(text = "") {
  ask("Paste your roadmap", `<label>Your roadmap<textarea name="text" id="road" rows="11" required placeholder="Goutham\n- Make the login page, 28 December, 3 hours\n- [x] Choose the colours\n\nSahithi\n- Write the report, 30 December">${esc(text)}</textarea></label><small>Write each person's name, then one task on each line. Day 1, dates, hours and [x] for finished work are understood. Tables from Excel or a doc work too.</small><label>Or choose a text file<input type="file" id="roadfile" accept=".txt,.md,.csv,text/plain"></label>`, "Read it", async d => {
    const r = await api("read_plan", {text: d.text}); setTimeout(() => { confirmOps(r, `I found ${many(r.ops.length, "task")}`); if (r.notes.length) $("boxb").insertAdjacentHTML("afterbegin", `<ul>${r.notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>`); }, 0);
  });
  $("roadfile").onchange = async e => { const f = e.target.files[0]; if (f) $("road").value = (await f.text()).slice(0, 20000).replace(/,(?=\S)/g, f.name.endsWith(".csv") ? "\t" : ","); };
}
function plan(who) {
  ask("Fix the schedule", `<p>Late tasks move to today or later, and full days are spread out up to ${nice(S().end)}. Tasks that already fit stay where they are.</p><label>Hours each person can work in a day<input type="number" name="hours" min="0.5" max="16" step="0.5" value="3" required></label>`, "Make a plan", async d => {
    const r = await api("plan", {who, hours: +d.hours}); setTimeout(() => {
      const note = `<ul>${r.notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul>`;
      if (!r.ops.length) return ask("The schedule already fits", note || "<p>No open tasks.</p>", "Close", async () => {});
      confirmOps(r, `${many(r.ops.length, "task")} will move`); $("boxb").insertAdjacentHTML("afterbegin", note);
    }, 0);
  });
}
/* Adya, the guide */
const tour = {
  connect: [["Hi, I'm Adya", "Welcome to Collabrix. It shows your team who finished what, straight from your GitHub project. Let me help you start. It takes about two minutes.", "", 1],
    ["What you need", "You need Git on this laptop, a GitHub account, and access to the project. If your friend owns the project, ask them to add you as a collaborator. Then start a project with its link, or join with a code from your admin.", "", 1]],
  setup: [["Check your team", "I found these people. Correct the names, parts and branches. Remove anyone who is not in the team.", ".team"],
    ["Choose the dates and the admin", "The admin approves work and can change everyone's tasks. Then press Start tracking. It adds one new branch, and your code stays the same.", "[name=admin]"]],
  ready: [["This is your team", "Each line is one person, and each stop is one task. A full stop is finished.", ".lane", 0, "team", "home:team"],
    ["Turn on test checks", "Then I run your team's tests and tick the finished work by myself.", "[data-act=prepare]", 0, "setting", "setting:connect"],
    ["Invite your team", "Admins press Copy invite for each member. They paste the code and join.", "[data-invite]", 0, "setting", "setting:team"],
    ["Do your work", "My work shows one task to do now. Press it when you finish.", "nav a:nth-child(2)", 0, "team", "home:team"],
    ["Meet with your team", "In Meetings, your team sits at a 3D round table. You can talk, share screens and present, and I can lead the meeting for you.", 'nav a[href="#meetings"]', 0, "team", "home:team"],
    ["Tell me a change", "Speak, type or add a screenshot here. You see the change before it is saved. Press my picture when you need me again.", "#say", 0, "team", "home:team"]]};
let step = 0, part = "", voice = null;
const seenGuide = (k, v) => { try { if (v) localStorage.setItem("guide-" + k, 1); return localStorage.getItem("guide-" + k); } catch { return v ? 1 : null; } };
function speak(t) {
  if (!window.speechSynthesis) return; speechSynthesis.cancel(); if (!$("gv").checked) return;
  const all = speechSynthesis.getVoices(), en = all.filter(v => v.lang.startsWith("en")), her = /female|heera|neerja|zira|aria|jenny|samantha|susan|hazel|google uk english female/i;
  const u = new SpeechSynthesisUtterance(t); u.voice = en.find(v => v.lang === "en-IN" && her.test(v.name)) || en.find(v => her.test(v.name)) || en[0] || null; u.lang = "en-IN"; speechSynthesis.speak(u);
}
function guide(name = A.stage, n = 0) {
  document.querySelectorAll(".lit").forEach(e => e.classList.remove("lit"));
  const list = tour[name], s = list?.[n];
  if (!s) { $("guide").hidden = true; seenGuide(part, 1); part = ""; window.speechSynthesis?.cancel(); return; }
  part = name; step = n;
  if (s[5]) { const [p, t] = s[5].split(":"); if ((tab[p] || "") !== t) { tab[p] = t; if (page() === s[4]) draw(true); } }
  if (s[4] && page() !== s[4]) location.hash = s[4];
  $("guide").classList.toggle("big", !!s[3]); $("guide").hidden = false; $("gt").textContent = s[0]; $("gp").textContent = s[1]; $("gs").textContent = `Step ${n + 1} of ${list.length}`;
  $("gb").hidden = !n; $("gn").textContent = n === list.length - 1 ? (name === "ready" ? "Finish" : "OK") : n || name !== "connect" ? "Next" : "Let's start"; $("gvl").hidden = !window.speechSynthesis;
  setTimeout(light, 60); speak(`${s[0]}. ${s[1]}`);
}
function light() { const q = part && tour[part][step]?.[2], e = q && document.querySelector(q); if (e && !e.classList.contains("lit")) { e.classList.add("lit"); $("guide").classList.toggle("up", q === ".cards"); if (q !== "#say" && !(q === ".cards" && innerWidth > 820)) e.scrollIntoView({block: "center"}); const r = e.getBoundingClientRect(); $("guide").classList.toggle("left", innerWidth > 820 && q !== ".cards" && r.left > innerWidth / 2 - 60); } else if (!q) $("guide").classList.remove("left", "up"); }
$("gn").onclick = () => guide(part, step + 1); $("gb").onclick = () => guide(part, step - 1); $("gx").onclick = () => guide(part, 99);
$("gv").onchange = () => { const s = tour[part]?.[step]; if (s) speak(`${s[0]}. ${s[1]}`); };
$("sync").onclick = async () => { const b = $("sync"); b.disabled = true; b.textContent = "Syncing…"; await act("sync"); b.disabled = false; b.textContent = "Sync"; };
$("help").onclick = () => $("guide").hidden ? guide() : guide(part, 99);
function addTask(id) {
  const m = M(id); ask(`New task for ${m.name}`, `<label>Task<input name="title" required minlength="3" maxlength="160" placeholder="Make the demo video"></label><div class="pair"><label>Day<input type="date" name="due" required value="${esc(S().today)}"></label><label>Hours<input type="number" step="0.25" min="0.25" max="200" name="hours" value="1"></label></div>`, "Add to the roadmap", d => api("change", {ops: [{op: "add", member: id, title: d.title, due: d.due, hours: +d.hours}], text: ""}));
}
function edit(id) {
  const m = S().members.find(m => m.tasks.some(t => t.id === id)), t = m.tasks.find(t => t.id === id);
  ask("Edit task", `<label>Task<input name="title" value="${esc(t.title)}" required minlength="3"></label><div class="pair"><label>Day<input type="date" name="due" value="${esc(t.due || "")}"></label><label>Hours<input type="number" step="0.25" min="0.25" max="200" name="hours" value="${t.hours}"></label></div>${A.admin ? `<label>Person<select name="member">${S().members.map(o => `<option value="${esc(o.id)}" ${o.id === m.id ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></label>` : ""}${t.auto ? "" : `<label>File that proves it (optional)<input name="file" value="${esc(t.check?.type === "file" ? t.check.file : "")}" placeholder="docs/pitch_slides.pptx"></label><small>When this file is on GitHub, the task goes to the admin by itself.</small>`}<label>Note<input name="note" value="${esc(t.note || "")}" maxlength="500"></label><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" name="gone" style="width:22px;min-height:22px;flex:none">Remove this task from the roadmap</label>`, "Save to GitHub", d => {
    if (d.gone) return api("change", {ops: [{op: "delete", task: id}]});
    const op = {op: "edit", task: id};
    for (const k of ["title", "due", "note"]) if (d[k] !== (t[k] || "")) op[k] = d[k];
    if (+d.hours !== t.hours) op.hours = +d.hours;
    if ("file" in d && d.file.trim() !== (t.check?.type === "file" ? t.check.file : "")) op.file = d.file.trim();
    if (d.member && d.member !== m.id) op.member = d.member;
    if (Object.keys(op).length === 2) throw Error("Nothing was changed.");
    return api("change", {ops: [op]});
  });
}
function person(m) {
  ask("Edit member", `<label>Name<input name="name" value="${esc(m.name)}" required></label><label>Part<input name="part" value="${esc(m.part || "")}"></label><label>Branch<input name="branch" value="${esc(m.branch || "")}"></label><label>Git emails, with commas<input name="emails" value="${esc(m.emails.join(", "))}"></label><label>Files or folders, with commas. End a folder with /<textarea name="files" rows="3">${esc(m.files.join(", "))}</textarea></label>`, "Save", d => api("change", {ops: [{op: "member", member: m.id, name: d.name, part: d.part, branch: d.branch, emails: d.emails.split(","), files: d.files.split(",")}]}));
}
document.addEventListener("click", e => { const g = e.target.closest("[data-go]")?.dataset.go; if (g) { const [p, t] = g.split(":"); tab[p] = t; } }, true);
addEventListener("hashchange", () => { move(() => { frame(); draw(true); scrollTo(0, 0); }); $("view").focus({preventScroll: true}); if (part) setTimeout(() => { document.querySelectorAll(".lit").forEach(e => e.classList.remove("lit")); light(); }, 80); });
new ResizeObserver(plot).observe($("view"));
setInterval(() => { if (!working && !$("box").open) load(); }, 2500); setInterval(() => { tick(); remind(); }, 1000);
$("view").addEventListener("click", e => { const a = e.target.closest("a[data-join]"); if (a && !live()?.joined[A.me]) act("change", {ops: [{op: "meeting_join", meeting: a.dataset.join}]}, "You are marked as here"); });
load(true);
}
