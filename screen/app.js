// Kin Social Media Hub screen. Reads profiles.json, posts.json, snaps.json and state.json (the run writes them).
// Owns settings.json (media level, theme, time zone), reactions.json (your emoji on posts and comments)
// and seen.json (Ephemera snaps you've opened, which then disappear).
const $ = (id) => document.getElementById(id);
const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const btn = (c, x, fn) => { const b = mk("button", c, x); b.type = "button"; b.onclick = (e) => { e.stopPropagation(); fn(e); }; return b; };
const post = (m) => parent.postMessage(m, "*");
const parse = (b, fb) => { if (b == null) return fb; try { return typeof b === "string" ? JSON.parse(b) : b; } catch { return fb; } };
const say = (m, err) => { const s = $("status"); s.textContent = m || ""; s.className = "status" + (m ? " on" : "") + (err ? " err" : ""); clearTimeout(say.t); if (m) say.t = setTimeout(() => say(""), 4200); };
const num = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(n || 0));
// Times are 12-hour with a.m./p.m.
const clock = (d) => { let h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0"); const ap = h < 12 ? "a.m." : "p.m."; h = h % 12 || 12; return `${h}:${m} ${ap}`; };
function ago(iso) {
 const d = new Date(iso), s = (Date.now() - d) / 1000;
 if (s < 60) return "now"; if (s < 3600) return Math.floor(s / 60) + "m"; if (s < 86400) return Math.floor(s / 3600) + "h";
 if (s < 7 * 86400) return Math.floor(s / 86400) + "d";
 return d.toLocaleDateString([], { month: "short", day: "numeric" });
}
function when(iso) {
 const d = new Date(iso), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
 if (d.toDateString() === t.toDateString()) return "Today at " + clock(d);
 if (d.toDateString() === y.toDateString()) return "Yesterday at " + clock(d);
 return d.toLocaleDateString([], { month: "long", day: "numeric" }) + " at " + clock(d);
}

let KINS = [], cur = "", tab = "feed";
let profiles = {}, posts = [], snaps = [], state = {}, me = null;
let accounts = {}, currentAccount = "default";
let settings = { media: "", theme: "light", tz: "" }, reactions = {}, seen = {};
let loaded = {}, open = {}, replyTo = {}, drafts = {}, busy = {}, mediaURL = {}, asked = {};
const REACTS = ["", "", "", "", "", "", "", ""];
const prof = () => (cur === "me" ? meP() : profiles[cur]);
// The person's own profile, shaped like a Kin profile so posts and comments draw the same way.
const meP = () => (me ? Object.assign({ followers: 120, following: 90, friends: 0, highlights: [], pinned: "" }, me) : null);
const nameOf = (id) => (KINS.find((k) => k.id === id) || {}).name || "Your Kin";

// ---------- Translate ----------
// Posts and comments in another language get a "See translation" link, like on real social media.
const FOREIGN = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Bengali}\p{Script=Tamil}]/u;
let trCache = {}; try { trCache = JSON.parse(localStorage.getItem("ksm_tr") || "{}"); } catch (e) {}
const trOpen = {}, trBusy = {};
const trKey = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return "t" + h + "_" + t.length; };
// Asks for a translation once; opens it if the person tapped while it was on its way.
function trFetch(text, redraw, quiet) {
 const k = trKey(text);
 if (trBusy[k] || trCache[k]) { redraw && redraw(); return; }
 trBusy[k] = true; redraw && redraw();
 act("translate", { text }).then((d) => {
 trBusy[k] = false;
 const out = d && d.ok !== false && /^TR:/.test(d.summary || "") ? d.summary.slice(3).trim() : "";
 if (out) { trCache[k] = out; const keys = Object.keys(trCache); if (keys.length > 300) delete trCache[keys[0]]; try { localStorage.setItem("ksm_tr", JSON.stringify(trCache)); } catch (e) {} }
 else { trOpen[k] = false; if (!quiet) say("The translation didn't come through. Try again.", true); }
 redraw && redraw();
 });
}
// Returns the text element followed by a translate link (and the translation when open).
function withTr(el, text, redraw, onTap) {
 if (!text || !FOREIGN.test(text)) return [el];
 const render = redraw || window.render;
 const k = trKey(text), wrap = mk("div", "trwrap");
 const showing = trOpen[k] && trCache[k];
 const b = btn("trbtn", trBusy[k] ? " Translating…" : showing ? " Hide translation" : " See translation", () => {
 if (onTap) onTap();
 if (trBusy[k]) { trOpen[k] = true; render(); return; }
 if (trCache[k]) { trOpen[k] = !trOpen[k]; render(); return; }
 trOpen[k] = true; trFetch(text, render);
 });
 wrap.append(b);
 if (showing) { const t = mk("div", "trtext"); t.append(mk("small", "", "Translated from the original"), document.createTextNode(trCache[k])); wrap.append(t); }
 return [el, wrap];
}

// ---------- Talking to Kindroid ----------
const actQ = []; let actBusy = false;
function act(name, input, label) {
 if (label) say(label);
 return new Promise((res) => { actQ.push({ name, input, res }); pump(); });
}
function pump() {
 if (actBusy || !actQ.length) return;
 actBusy = true; sendAct(actQ[0]);
}
function sendAct(a) {
 post({ kin: "action", name: a.name, input: a.input });
 a.timer = setTimeout(() => { if (actQ[0] === a) { actQ.shift(); actBusy = false; a.res(null); pump(); } }, 600000);
}
function load() {
 ["profiles.json", "posts.json", "snaps.json", "state.json", "settings.json", "reactions.json", "seen.json"].forEach((path) => post({ kin: "files.read", path }));
 post({ kin: "kins" });
}
const reload = () => ["profiles.json", "posts.json", "snaps.json", "state.json"].forEach((path) => post({ kin: "files.read", path }));
const saveSettings = () => post({ kin: "files.write", path: "settings.json", body: JSON.stringify(settings) });
const saveReactions = () => post({ kin: "files.write", path: "reactions.json", body: JSON.stringify(reactions) });
const saveSeen = () => post({ kin: "files.write", path: "seen.json", body: JSON.stringify(seen) });
function media(path) {
 if (!path) return null;
 if (mediaURL[path]) return mediaURL[path];
 // A photo that isn't ready yet is asked for again after 20 seconds, not on every redraw.
 const a = asked[path];
 if (!a || (typeof a === "number" && Date.now() > a)) { asked[path] = true; post({ kin: "files.read", path, as: "blob" }); }
 return null;
}
window.addEventListener("message", (ev) => {
 const d = ev.data || {};
 if (d.kin === "files.read") {
 if (d.body instanceof Blob) { mediaURL[d.path] = URL.createObjectURL(d.body); render(); return; }
 loaded[d.path] = true;
 if (d.path === "profiles.json") {
 const pj = parse(d.body, {});
 if (pj.accounts) {
 accounts = pj.accounts;
 currentAccount = pj.current && accounts[pj.current] ? pj.current : Object.keys(accounts)[0] || "default";
 const a = accounts[currentAccount] || {};
 profiles = a.kins || {};
 me = a.me || null;
 } else {
 accounts = { default: { name: "Main", me: pj.me || null, kins: pj.kins || {} } };
 currentAccount = "default";
 profiles = pj.kins || {};
 me = pj.me || null;
 }
 }
 else if (d.path === "posts.json") {
 posts = (parse(d.body, {}).posts || []).filter((x) => (x.account || "default") === currentAccount);
 posts.forEach((x) => { if (x.platform === "pics" && x.by !== "you" && !(x.media && x.media.status !== "failed")) x.platform = "chatter"; });
 }
 else if (d.path === "snaps.json") snaps = (parse(d.body, {}).snaps || []).filter((x) => (x.account || "default") === currentAccount);
 else if (d.path === "state.json") state = parse(d.body, {}) || {};
 else if (d.path === "settings.json") { settings = Object.assign(settings, parse(d.body, {})); applyTheme(); }
 else if (d.path === "reactions.json") reactions = parse(d.body, {}) || {};
 else if (d.path === "seen.json") seen = parse(d.body, {}) || {};
 else if (d.path) { asked[d.path] = Date.now() + 20000; setTimeout(render, 20500); return; }
 freshen();
 jumpToReply();
 render();
 } else if (d.kin === "kins" && d.ok) {
 KINS = (d.kins || []).filter((x) => x && x.id);
 if (cur !== "me" && !KINS.some((k) => k.id === cur)) cur = (typeof d.current === "string" && KINS.some((k) => k.id === d.current) ? d.current : (KINS[0] || {}).id) || "";
 jumpToReply();
 render();
 } else if (d.kin === "files.write" && writes[d.path]) {
 const res = writes[d.path]; delete writes[d.path]; res(d.ok !== false);
 } else if (d.kin === "action") {
 const a = actQ[0];
 // A scheduled run (or the Kin) is using the app right now. Instead of making the person try again,
 // keep their request and send it again every 30 seconds for up to 10 minutes.
 if (a && a.name === d.name && d.ok === false && /already be running/i.test(d.summary || "")) {
 clearTimeout(a.timer);
 if (a.name === "check_media") { actQ.shift(); actBusy = false; a.res(d); pump(); return; } // a background check: it runs again next time
 a.tries = (a.tries || 0) + 1;
 if (a.tries <= 20) { if (a.tries === 1) say("Your Kin is busy posting right now. I'll send this as soon as they're done ⏳"); a.timer = setTimeout(() => { if (actQ[0] === a) sendAct(a); }, 30000); return; }
 actQ.shift(); actBusy = false; a.res(d); pump();
 say("It's still busy after 10 minutes. Try that again in a little while.", true); return;
 }
 if (a && a.name === d.name) { clearTimeout(a.timer); actQ.shift(); actBusy = false; a.res(d); pump(); }
 // Background checks stay quiet: if one can't start, it's because the photo maker is already busy.
 if (d.name === "check_media") { /* quiet */ }
 else if (d.ok === false) say(/already be running/i.test(d.summary || "") ? "Hang on, the app is busy finishing something. Try again in a minute." : (d.summary || d.error || "That didn't go through. Try again."), true);
 else if (d.name === "translate") { /* shown under the text */ }
 else if (d.summary) say(d.summary);
 if (d.name !== "translate") reload();
 }
});
// Opening the app after a reply (e.g. from a notification) lands on that reply, once per reply.
let jumped = false;
function jumpToReply() {
 if (jumped || !["profiles.json", "posts.json", "seen.json", "settings.json"].every((f) => loaded[f]) || !KINS.length) return;
 jumped = true;
 const last = seen.lastReply || "";
 let best = null;
 for (const x of posts) for (const c of x.comments || []) {
 if (c.toYou && c.by !== "you" && c.at > last && (!best || c.at > best.c.at)) best = { x, c };
 }
 if (!best) return;
 seen.lastReply = best.c.at; seen.readAt = new Date().toISOString(); saveSeen();
 goToPost(best.x);
}
function goToPost(x) {
 if (x.kin !== "me" && !profiles[x.kin]) return;
 $("sheet").hidden = true; sheetFor = null;
 if (x.platform === "pics") sheetFor = x.id; // Aperture threads live in the photo sheet
 cur = x.kin; tab = x.platform === "wall" ? "pages" : x.platform;
 shown[x.id] = true; open[x.id] = true; open["x" + x.id] = true;
 render();
 setTimeout(() => { const t = document.querySelector(`[data-post="${x.id}"]`); if (t) t.scrollIntoView({ block: "center" }); }, 150);
}
// The bell: replies and comments addressed to you, newest first. Tap one to go to it.
const repliesToMe = () => { const out = []; for (const x of posts) for (const c of x.comments || []) if (c.toYou && c.by !== "you" && (x.kin === "me" || profiles[x.kin])) out.push({ x, c }); return out.sort((a, b) => b.c.at.localeCompare(a.c.at)); };
function openBell() {
 const box = $("sheetbox"); box.replaceChildren();
 const h = mk("div", "phead"); h.append(mk("b", "", " Replies to you"), btn("x", "", closeSheet)); box.append(h);
 const list = repliesToMe().slice(0, 30), last = seen.readAt || "";
 if (!list.length) box.append(mk("p", "hint", "Nothing yet. When a Kin or a friend replies to you, it shows up here."));
 list.forEach(({ x, c }) => {
 const p = x.kin === "me" ? meP() : profiles[x.kin], w = who(c, p);
 const b = btn("notif" + (c.at > last ? " new" : ""), "", () => { seen.readAt = new Date().toISOString(); saveSeen(); goToPost(x); });
 const t = mk("div", "ntext"); t.append(mk("b", "", w.name + " replied"), mk("span", "", c.text), mk("small", "", `${ago(c.at)} · ${FEEDAPP[x.platform] || ""}`));
 b.append(w.el, t); box.append(b);
 });
 $("sheet").hidden = false;
 seen.readAt = new Date().toISOString(); saveSeen(); setTimeout(updateBell, 0);
}
function updateBell() {
 const n = repliesToMe().filter(({ c }) => c.at > (seen.readAt || "")).length;
 const d = $("belldot"); d.hidden = !n; d.textContent = n > 9 ? "9+" : n;
}
$("bell").onclick = openBell;
// While a picture or video is developing, look again every so often.
setInterval(() => { if (posts.concat(snaps).some((x) => x.media && x.media.status === "making")) reload(); }, 30000);
setInterval(reload, 120000);

// Once per open: if friends still need faces or the Kin needs a profile pic, ask the run to add them.
let freshened = false;
function freshen() {
 if (freshened || !loaded["profiles.json"] || !loaded["settings.json"] || !settings.media) return;
 const ps = Object.values(profiles);
 if (!ps.length) return;
 const need = settings.aiFaces !== false && ps.some((p) => p.faceV !== 4 || (p.friendsList || []).some((f) => !f.photo && (f.tries || 0) < 3) || (settings.media !== "text" && !p.avatar));
 freshened = true;
 if (need) act("check_media", {});
}

// ---------- Theme ----------
function applyTheme() { document.body.dataset.theme = settings.theme === "dark" ? "dark" : "light"; }
if (!settings.tz) { try { settings.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {} }

// ---------- Shared pieces ----------
function avatar(p, size = 40, ring) {
 const a = mk("div", "av" + (ring ? " ring" : ""));
 a.style.width = a.style.height = size + "px";
 const pic = p && p.avatar && p.avatar.status === "done" ? media(p.avatar.path) : null;
 if (pic) { const i = mk("img"); i.src = pic; i.alt = ""; a.append(i); }
 else { if (p && p.avatar && p.avatar.status === "making") a.classList.add("developing");
 a.style.background = (p && p.color) || "#7c3aed"; a.append(mk("span", "", ((p && p.name) || "?").trim()[0].toUpperCase())); a.style.fontSize = size * 0.42 + "px"; }
 return a;
}
function npcAv(c, size = 32) {
 const a = mk("div", "av npc"); a.style.width = a.style.height = size + "px"; a.style.background = c.color || "#999"; a.style.fontSize = size * 0.5 + "px";
 // Friends have made-up AI faces once they're ready; strangers keep their emoji.
 const f = c.photo ? c : ((prof() && prof().friendsList) || []).find((x) => x.handle === c.handle);
 const url = f && f.photo ? media(f.photo) : null;
 if (url) { const i = mk("img"); i.src = url; i.alt = ""; a.append(i); }
 else if (f) { a.classList.add("initial"); a.append(mk("span", "", (f.name || "?").replace(/^(auntie|uncle)\s+/i, "").trim()[0].toUpperCase())); a.style.fontSize = size * 0.42 + "px"; }
 else a.append(mk("span", "", c.emoji || ""));
 if (f && (c.troll || f.troll)) a.append(mk("b", "trollbadge", ""));
 return a;
}
function latestPic(id) {
 const p = posts.filter((x) => x.kin === id && x.media && x.media.kind === "photo" && x.media.status === "done").pop();
 return p ? media(p.media.path) : null;
}
function mediaEl(m, cls = "media") {
 if (!m) return null;
 if (m.status === "making") { const s = mk("div", cls + " developing"); s.append(mk("span", "", m.kind === "video" ? " Filming…" : " Developing…")); return s; }
 if (m.status !== "done") return null;
 const url = media(m.path);
 if (!url) { const s = mk("div", cls + " developing"); s.append(mk("span", "", "Loading…")); return s; }
 if (m.kind === "video") { const v = mk("video", cls); v.src = url; v.controls = true; v.playsInline = true; v.preload = "metadata"; return v; }
 const i = mk("img", cls); i.src = url; i.alt = ""; i.loading = "lazy"; return i;
}
// Your emoji on a post or comment, with a picker.
function reactBtn(key, base, label) {
 const mine = reactions[key];
 const wrap = mk("span", "rwrap");
 const b = btn("act" + (mine ? " on" : ""), mine ? `${mine} ${label}` : ` ${label}`, () => { wrap.classList.toggle("open"); });
 const pk = mk("span", "picker");
 REACTS.forEach((e) => pk.append(btn("pe", e, () => { if (reactions[key] === e) delete reactions[key]; else reactions[key] = e; saveReactions(); render(); })));
 wrap.append(b, pk);
 return wrap;
}
const likesOf = (x) => (x.likes || 0) + (reactions[x.id] ? 1 : 0);
function who(c, p) {
 if (c.by === "you") return { name: me ? me.name : "You", handle: me ? me.handle : "you", el: me && me.avatar ? avatar(me, 32) : (() => { const a = mk("div", "av you"); a.append(mk("span", "", "")); return a; })() };
 if (c.by === "kin") return { name: p.name, handle: p.handle, el: avatar(p, 32), kin: true };
 if (c.by === "otherkin" && profiles[c.kin]) { const op = profiles[c.kin]; return { name: op.name || c.name, handle: op.handle || "", el: avatar(op, 32), other: true }; } // a Kin friend: their own profile picture
 if (c.by === "otherkin") { const op = { name: c.name, color: "#14b8a6" }; const a = mk("div", "av"); a.style.width = a.style.height = "32px"; a.style.background = op.color || "#14b8a6"; a.append(mk("span", "", (op.name || c.name || "?")[0])); return { name: op.name || c.name, handle: op.handle || "", el: a, other: true }; }
 return { name: c.name, handle: c.handle, el: npcAv(c), troll: c.troll, drama: c.drama || ((p.friendsList || []).find((f) => f.name === c.name) || {}).rel === "drama" };
}
// Puts each reply right after the comment it answers (and its other replies), keeping time order otherwise.
function threaded(cs) {
 const byId = Object.fromEntries(cs.map((c) => [c.id, c])), kids = {}, roots = [];
 cs.forEach((c) => { const parent = c.replyTo && byId[c.replyTo]; if (parent) (kids[c.replyTo] = kids[c.replyTo] || []).push(c); else roots.push(c); });
 const out = [], walk = (c, depth) => { out.push(Object.assign(c, { _depth: depth })); (kids[c.id] || []).forEach((k) => walk(k, Math.min(depth + 1, 2))); };
 roots.forEach((c) => walk(c, 0));
 return out;
}
// A comment thread with replies and reactions, plus your comment box.
// Comments start folded away so the feed stays short (unless you chose "open" in ). Tap to open, tap to hide.
const shown = {};
const commentsOpen = (id) => shown[id] !== undefined ? shown[id] : settings.comments === "open";
function openComments(id, focus) {
 shown[id] = true; open[id] = true; render();
 if (focus) setTimeout(() => { const t = document.querySelector(`[data-input="${id}"]`); if (t) t.focus(); }, 30);
}
function thread(x, p, style) {
 const box = mk("div", "thread " + style); box.dataset.post = x.id;
 const list = threaded(x.comments || []);
 if (style !== "chatter") {
 if (!commentsOpen(x.id) && !replyTo[x.id] && !drafts[x.id] && !busy[x.id]) {
 box.append(btn("more fold", list.length ? ` View ${list.length} comment${list.length === 1 ? "" : "s"}` : " Write a comment", () => openComments(x.id, !list.length)));
 return box;
 }
 if (list.length) box.append(btn("more fold", "▲ Hide comments", () => { shown[x.id] = false; delete open[x.id]; render(); }));
 }
 // Collapsed: show the most recently active conversation in full (so an argument keeps its start), up to 8.
 let show = list;
 if (!open[x.id] && list.length > 4) {
 const rootOf = (c) => { let r = c; const seen = new Set(); while (r.replyTo && !seen.has(r.id)) { seen.add(r.id); const p2 = list.find((y) => y.id === r.replyTo); if (!p2) break; r = p2; } return r; };
 const last = (x.comments || [])[(x.comments || []).length - 1], root = rootOf(last), i = list.indexOf(root);
 let j = i + 1; while (j < list.length && list[j]._depth > 0) j++;
 show = list.slice(i, j).slice(-8);
 if (show.length < 3) show = list.slice(-4);
 }
 if (list.length > show.length) box.append(btn("more", `View all ${list.length} comments`, () => { open[x.id] = true; render(); }));
 for (const c of show) {
 const w = who(c, p), row = mk("div", "cmt" + (c.by === "you" ? " mine" : "") + (w.troll ? " troll" : "") + (c._depth ? " reply d" + c._depth : ""));
 const bub = mk("div", "bub");
 const nm = mk("b", "", w.name); bub.append(nm);
 if (w.kin) bub.append(mk("span", "tag kin", " " + (style === "chatter" ? "@" + w.handle : "Author")));
 if (w.other) bub.append(mk("span", "tag other", " Kin"));
 if (w.troll) bub.append(mk("span", "tag troll", " hater"));
 if (w.drama) bub.append(mk("span", "tag drama", dramaTitle(c, p)));
 const parent = c.replyTo && (x.comments || []).find((y) => y.id === c.replyTo);
 if (parent) bub.append(mk("div", "replyto", "↪ " + (parent.by === "you" ? "@you" : parent.by === "kin" ? "@" + p.handle : "@" + (parent.handle || parent.name))));
 bub.append(...withTr(mk("div", "", c.text), c.text));
 const meta = mk("div", "cmeta");
 meta.append(mk("span", "", ago(c.at)), reactBtn("c:" + c.id, c.likes, (c.likes || 0) + (reactions["c:" + c.id] ? 1 : 0) || ""));
 if (c.by !== "you") meta.append(btn("act", "Reply", () => { replyTo[x.id] = c.id; drafts[x.id] = (c.by === "npc" ? "@" + w.handle + " " : ""); render(); setTimeout(() => { const t = document.querySelector(`[data-input="${x.id}"]`); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 30); }));
 const col = mk("div", "ccol"); col.append(bub, meta);
 row.append(w.el, col); box.append(row);
 }
 if (busy[x.id]) { const t = mk("div", "typing"); t.append(mk("span", "", `${busy[x.id] === true ? p.name : busy[x.id]} is typing`), mk("i"), mk("i"), mk("i")); box.append(t); }
 box.append(composer(x.id, style === "chatter" ? "Post your reply" : "Write a comment…", (text) => {
 const r = replyTo[x.id]; delete replyTo[x.id];
 const rc = r && (x.comments || []).find((y) => y.id === r);
 busy[x.id] = rc && rc.by === "npc" ? rc.name : x.kin === "me" ? (rc && rc.by === "otherkin" ? (profiles[rc.kin] || {}).name || rc.name : "Your Kins") : true; render();
 act("comment", { kin: x.kin, post: x.id, text, replyTo: r || "" }).then(() => { busy[x.id] = false; render(); });
 x.comments.push({ id: "tmp" + Date.now(), by: "you", text, at: new Date().toISOString(), replyTo: r || "" });
 }, replyTo[x.id] ? (() => { const c = (x.comments || []).find((y) => y.id === replyTo[x.id]); const n = c ? (c.by === "kin" ? p.name : c.by === "otherkin" ? (profiles[c.kin] || {}).name || c.name : c.name) : "a comment"; return `Replying to ${n}${c && c.troll ? " " : ""} `; })() : ""));
 return box;
}
function composer(key, ph, send, note) {
 const f = mk("div", "composer");
 if (note) f.append(btn("replying", note, () => { delete replyTo[key]; drafts[key] = ""; render(); }));
 const t = mk("textarea"); t.rows = 1; t.placeholder = ph; t.value = drafts[key] || ""; t.dataset.input = key; t.maxLength = 500;
 t.oninput = () => { drafts[key] = t.value; t.style.height = "auto"; t.style.height = Math.min(120, t.scrollHeight) + "px"; };
 const go = () => { const v = t.value.trim(); if (!v) return; drafts[key] = ""; t.blur(); send(v); render(); };
 t.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } };
 f.append(t, btn("send", "Send", go));
 return f;
}
function postNow(platform, label) {
 return btn("pill", label, () => {
 if (busy.post) return;
 busy.post = true; render();
 act("post_now", { kin: cur, platform }, `${nameOf(cur)} is writing a post… `).then(() => { busy.post = false; render(); });
 });
}

// ---------- Folio ----------
function renderFolio(m, p) {
 const hero = mk("section", "hero card");
 const cov = mk("div", "cover");
 if (p.cover && p.cover.status === "done" && p.cover.path) {
 const img = mk("img", "cover"); img.src = p.cover.path; img.alt = "Cover"; cov.append(img);
 } else {
 cov.innerHTML = coverSVG(p.color || "#111111", p.handle);
 }
 const av = avatar(p, 96); av.classList.add("big");
 hero.append(cov, av);
 const id = mk("div", "pid");
 id.append(mk("h1", "", p.name), mk("div", "sub", `@${p.handle || "kin"} · ${num(p.friends)} friends`));
 if (p.bio) id.append(mk("p", "bio", p.bio));
 const row = mk("div", "btnrow");
 row.append(btn("pill main", "Write on their wall", () => { const t = document.querySelector('[data-input="wall"]'); if (t) t.focus(); }), postNow("pages", busy.post ? "Posting…" : "Ask for a post"));
 if (!p.avatar || p.avatar.status === "failed") row.append(btn("pill", busy.pic ? "Taking it…" : "Profile photo", () => {
 if (busy.pic) return; busy.pic = true; render();
 act("profile_pic", { kin: cur }, `${p.name} is taking a profile pic`).then(() => { busy.pic = false; render(); });
 }));
 row.append(btn("pill", "Cover photo", () => act("set_cover", { kin: cur, mode: "regen" }, "Generating cover…")));
 row.append(btn("pill", "Refresh bio", () => act("refresh_bio", { kin: cur }, "Refreshing bio…")));
 if (p.avatar && p.avatar.status === "making") id.append(mk("p", "hint", "Profile photo is developing…"));
 if (p.cover && p.cover.status === "making") id.append(mk("p", "hint", "Cover is developing…"));
 id.append(row); hero.append(id); m.append(hero);

 const about = mk("section", "card about");
 const ah = mk("div", "rowhead"); ah.append(mk("h3", "", "About"), btn("pill small", " Edit", () => editProfile(p))); about.append(ah);
 [["", p.work], ["", p.school], ["", p.lives], ["", p.from], ["", p.relationship], ["", p.birthday ? "Birthday " + p.birthday : ""], ["", "Joined " + new Date((p.joined || "2026-01-01") + "T12:00:00").toLocaleDateString([], { month: "long", year: "numeric" })]]
 .filter((x) => x[1]).forEach(([i, t]) => { const r = mk("div", "arow"); r.append(mk("span", "ai", i), mk("span", "", t)); about.append(r); });
 if (!p.birthday) about.append(btn("pill small addbday", " Add their birthday", () => editProfile(p, "birthday")));
 if ((p.interests || []).length) { const c = mk("div", "chips"); p.interests.forEach((x) => c.append(mk("span", "chip", x))); about.append(c); }
 m.append(about);

 const fr = mk("section", "card");
 const h = mk("div", "rowhead"), hb = mk("div", "rowbtns"); hb.append(btn("pill small", friendsHidden ? " Show" : " Hide", () => { friendsHidden = !friendsHidden; try { localStorage.setItem("ksm_hideFriends", friendsHidden ? "1" : ""); } catch (e) {} render(); }), btn("pill small", " Edit friends", () => editFriends(p))); h.append(mk("h3", "", "Friends"), hb); fr.append(h);
 fr.append(mk("div", "sub", `${num(p.friends)} friends`));
 const g = mk("div", "friends"); if (friendsHidden) g.hidden = true;
 (p.kinFriends || []).filter((o) => profiles[o]).forEach((o) => { const op = profiles[o], c = mk("div", "friend"); const a = avatar(op, 64); a.style.borderRadius = "16px"; c.append(a, mk("b", "", op.name), mk("small", "", " " + ((p.kinRel || {})[o] || "Kin friend"))); g.append(c); });
 const allFr = p.friendsList || [];
 (friendsOpen ? allFr : allFr.slice(0, 9)).forEach((f) => { const c = mk("div", "friend"); c.append(npcAv(f, 64), mk("b", "", f.name), mk("small", "", f.troll ? " hater" : (RELICON[f.rel] || "") + (f.vibe || ""))); g.append(c); });
 fr.append(g);
 if (allFr.length > 9 && !friendsHidden) fr.append(btn("pill small morefr", friendsOpen ? "▴ Show less" : `▾ Show all ${allFr.length} friends`, () => { friendsOpen = !friendsOpen; render(); }));
 m.append(fr);

 if ((p.pages || []).length) {
 const pg = mk("section", "card");
 pg.append(mk("h3", "", "Folio they follow"));
 const c = mk("div", "chips"); p.pages.forEach((x) => c.append(mk("span", "chip page", " " + x))); pg.append(c); m.append(pg);
 }

 const wall = mk("section", "card wallbox");
 const wh = mk("div", "wallhead"); wh.append(mk("div", "av you", ""), mk("b", "", `Write something to ${p.name}…`)); wall.append(wh);
 wall.append(composer("wall", `Post on ${p.name}'s wall`, (text) => {
 busy.wall = true; render();
 act("wall_post", { kin: cur, text }, "Posting on their wall…").then(() => { busy.wall = false; render(); });
 }));
 wall.append(btn("pill small friendwall", busy.fwall ? "A friend is typing…" : " Let a friend post on their wall", () => {
 if (busy.fwall) return; busy.fwall = true; render();
 act("friend_wall", { kin: cur }, "A friend is writing on their wall…").then(() => { busy.fwall = false; render(); });
 }));
 if (busy.wall) { const t = mk("div", "typing"); t.append(mk("span", "", "Posting"), mk("i"), mk("i"), mk("i")); wall.append(t); }
 m.append(wall);

 const feed = posts.filter((x) => x.kin === cur && (x.platform === "pages" || x.platform === "wall")).slice().reverse();
 if (!feed.length) m.append(empty("No posts on their wall yet. They post a few times a day, or ask them for one."));
 feed.forEach((x) => m.append(pagesPost(x, p)));
}
function pagesPost(x, p) {
 const c = mk("article", "card fbpost");
 const head = mk("div", "phead");
 const mine = x.by === "you" && x.kin !== "me", npc = x.by === "npc";
 head.append(mine ? (() => { const a = mk("div", "av you"); a.append(mk("span", "", "")); return a; })() : npc ? npcAv(x, 42) : avatar(p, 42));
 const t = mk("div", "pt");
 const line = mk("div", "pname");
 line.append(mk("b", "", mine ? "You" : npc ? x.name : p.name));
 if (npc && x.troll) line.append(mk("span", "tag troll", " hater"));
 if (mine || npc) line.append(document.createTextNode(` ▸ ${p.name}`));
 else if (x.feeling) line.append(document.createTextNode(` is feeling ${x.feeling}`));
 if (!mine && x.place) line.append(document.createTextNode(` at `), mk("b", "", x.place));
 t.append(line, mk("small", "", when(x.at) + " · "));
 head.append(t); c.append(head);
 c.append(...withTr(mk("p", "ptext", x.text), x.text));
 const md = mediaEl(x.media); if (md) c.append(md);
 const counts = mk("div", "counts");
 counts.append(mk("span", "", ` ${num(likesOf(x))}`), btn("cnt", `${(x.comments || []).length} comments`, () => { if (commentsOpen(x.id)) { shown[x.id] = false; render(); } else openComments(x.id); }));
 c.append(counts);
 const acts = mk("div", "acts");
 acts.append(reactBtn(x.id, x.likes, "Like"), btn("act", " Comment", () => openComments(x.id, true)));
 c.append(acts, thread(x, p, "pages"));
 return c;
}

// ---------- Aperture ----------
function renderPics(m, p) {
 const top = mk("section", "card ighead");
 const r1 = mk("div", "igrow");
 const fresh = posts.some((x) => x.kin === cur && x.platform === "pics" && Date.now() - new Date(x.at) < 86400000);
 r1.append(avatar(p, 84, fresh));
 const stats = mk("div", "stats");
 const n = posts.filter((x) => x.kin === cur && x.platform === "pics").length;
 [[n, "posts"], [p.followers, "followers"], [p.following, "following"]].forEach(([v, l]) => { const s = mk("div", "stat"); s.append(mk("b", "", num(v)), mk("small", "", l)); stats.append(s); });
 r1.append(stats); top.append(r1);
 top.append(mk("b", "igname", p.name), mk("div", "handle", "@" + p.handle));
 if (p.bio) top.append(mk("p", "bio", p.bio));
 const row = mk("div", "btnrow"); row.append(postNow("pics", busy.post ? "Posting…" : " Ask for a pic")); top.append(row);
 const hl = mk("div", "highlights");
 (p.highlights || []).forEach((h, i) => { const b = btn("hl", "", () => storyFor(i)); const ring = mk("span", "hlring"); ring.style.background = TILES[i % TILES.length]; ring.append(mk("span", "", ["", "", "", "", ""][i % 5])); b.append(ring, mk("small", "", h)); hl.append(b); });
 top.append(hl); m.append(top);

 const list = posts.filter((x) => x.kin === cur && x.platform === "pics").slice().reverse();
 if (!list.length) { m.append(empty("No Aperture yet. Ask them for one!")); return; }
 const grid = mk("section", "grid");
 list.forEach((x) => {
 const t = btn("tile", "", () => openPic(x));
 const md = x.media && (x.media.status === "done" || x.media.status === "making") ? mediaEl(x.media, "tileimg") : null;
 if (md && md.tagName !== "VIDEO") t.append(md);
 else if (md) { const v = mk("div", "tileimg vid"); v.style.background = TILES[x.tile % TILES.length]; v.append(mk("span", "", "▶")); t.append(v); }
 else { const s = mk("div", "tileimg text"); s.style.background = TILES[(x.tile || 0) % TILES.length]; s.append(mk("span", "", x.text.slice(0, 90))); t.append(s); }
 const ov = mk("span", "tov", ` ${num(likesOf(x))} ${(x.comments || []).length}`); t.append(ov);
 grid.append(t);
 });
 m.append(grid);
}
// Your own picture: shrink it, save it as photo-upload.txt, and the run puts it in place.
function pickPhoto(target, label) {
 const inp = mk("input"); inp.type = "file"; inp.accept = "image/*";
 inp.onchange = () => {
 const file = inp.files[0]; if (!file) return;
 const rd = new FileReader();
 rd.onload = () => { const img = new Image(); img.onload = async () => {
 const side = Math.min(img.width, img.height), sc = Math.min(1, 480 / side), cv = document.createElement("canvas");
 cv.width = cv.height = Math.round(side * sc);
 cv.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, cv.width, cv.height);
 if (!(await writeFile("photo-upload.txt", cv.toDataURL("image/jpeg", 0.85)))) return say("Couldn't send the picture. Try again.", true);
 act("set_photo", { kin: cur, target, mode: "upload" }, `Uploading ${label}'s picture… `);
 }; img.onerror = () => say("Couldn't read that picture. Try another one.", true); img.src = rd.result; };
 rd.readAsDataURL(file);
 };
 inp.click();
}
// Rename, add or remove friends (roleplayers often have a cast). Changed people get new faces.
let friendDraft = null;
const MAX_FRIENDS = 16; // the app keeps up to 16 friends per Kin
function editFriends(p) {
 if (!friendDraft || friendDraft.kin !== cur) friendDraft = { kin: cur, list: (p.friendsList || []).map((f) => ({ was: f.handle, name: f.name, handle: f.handle, vibe: f.vibe || "", gender: f.gender || "", troll: !!f.troll, rel: f.troll ? "hater" : f.rel || "friend" })) };
 const box = $("sheetbox"); box.replaceChildren();
 const h = mk("div", "phead"); h.append(mk("b", "", ` ${p.name}'s friends`), btn("x", "", () => { friendDraft = null; closeSheet(); })); box.append(h);
 box.append(mk("p", "hint", `Use the people from your story. New or renamed friends get a new AI photo, and ${p.name} is told who their friends are.`));
 box.append(mk("p", "hint", `Want some drama? Tag a friend Drama king/queen and they'll flirt with ${p.name} in the comments, rev up the haters and start drama. Totally optional, like haters.`));
 const others = KINS.filter((k) => k.id !== cur && profiles[k.id]);
 if (others.length) {
 const kf = mk("div", "kinfriends");
 kf.append(mk("b", "", " Kin friends"), mk("p", "hint", `Only Kins you connect here see ${p.name}'s posts. They comment, remember what they wrote, and back each other up against haters. Leave Kins who shouldn't know each other unconnected.`));
 if (!friendDraft.kins) friendDraft.kins = new Set(p.kinFriends || []);
 const row = mk("div", "ferow");
 others.forEach((k) => { const on = friendDraft.kins.has(k.id); row.append(btn("pill small" + (on ? " main" : ""), (on ? " " : "＋ ") + (profiles[k.id].name || k.name), () => { on ? friendDraft.kins.delete(k.id) : friendDraft.kins.add(k.id); editFriends(p); })); });
 kf.append(row);
 // How each connected Kin is related to this one, so they talk to each other like family, partners or friends.
 if (!friendDraft.rels) friendDraft.rels = Object.assign({}, p.kinRel || {});
 others.filter((k) => friendDraft.kins.has(k.id)).forEach((k) => {
 const r = mk("label", "kinrel"); r.append(mk("span", "", `${profiles[k.id].name} is ${p.name}'s`));
 const i = mk("input"); i.type = "text"; i.maxLength = 30; i.placeholder = "friend, mother, son, partner…"; i.value = friendDraft.rels[k.id] || ""; i.oninput = () => { friendDraft.rels[k.id] = i.value; };
 r.append(i); kf.append(r);
 });
 box.append(kf);
 }
 friendDraft.list.forEach((f, i) => {
 const c = mk("div", "fedit");
 const top = mk("div", "ferow");
 const nm = mk("input"); nm.type = "text"; nm.placeholder = "Name"; nm.value = f.name; nm.maxLength = 30; nm.oninput = () => { f.name = nm.value; };
 const hd = mk("input"); hd.type = "text"; hd.placeholder = "@handle"; hd.value = f.handle; hd.maxLength = 24; hd.oninput = () => { f.handle = hd.value; };
 const real = f.was && (p.friendsList || []).find((x) => x.handle === f.was);
 if (real) top.prepend(npcAv(real, 40));
 top.append(nm, hd, btn("x", "", () => { friendDraft.list.splice(i, 1); editFriends(p); }));
 const vb = mk("input"); vb.type = "text"; vb.placeholder = "Who they are to them (mother, best friend, rival…)"; vb.value = f.vibe; vb.maxLength = 60; vb.oninput = () => { f.vibe = vb.value; };
 const opts = mk("div", "ferow small");
 [["man", " Man"], ["woman", " Woman"]].forEach(([g, t]) => opts.append(btn("pill small" + (f.gender === g ? " main" : ""), t, () => { f.gender = g; editFriends(p); })));
 const cats = mk("div", "ferow small cats");
 RELS.forEach(([k, t]) => cats.append(btn("pill small" + ((f.rel || "friend") === k ? (k === "hater" ? " hater" : " main") : ""), t, () => { f.rel = k; f.troll = k === "hater"; editFriends(p); })));
 const ph = mk("div", "ferow small");
 if (real) {
 ph.append(btn("pill small", " Use my picture", () => pickPhoto(real.handle, real.name)));
 ph.append(btn("pill small", "↻ New AI photo", () => act("set_photo", { kin: cur, target: real.handle, mode: "regen" }, `Making ${real.name} a new photo…`)));
 if (real.custom) ph.append(mk("small", "hint", "Your picture "));
 } else ph.append(mk("small", "hint", "Save first, then you can add their picture."));
 c.append(top, vb, opts, cats, ph); box.append(c);
 });
 const fcount = friendDraft.list.length;
 box.append(mk("p", "hint", ` ${fcount} of ${MAX_FRIENDS} friends${fcount >= MAX_FRIENDS ? " (that's the most, so remove one to add someone new)" : ""}. New friends' photos show up a few at a time over the next few minutes.`));
 if (fcount < MAX_FRIENDS) box.append(btn("pill addf", "＋ Add a friend", () => { friendDraft.list.push({ name: "", handle: "", vibe: "", gender: "", troll: false, rel: "friend" }); editFriends(p); setTimeout(() => { const all = box.querySelectorAll(".fedit input"); const last = all[all.length - 3]; if (last) { last.scrollIntoView({ block: "center" }); last.focus(); } }, 60); }));
 box.append(btn("big", "Save friends", () => {
 const list = friendDraft.list.filter((f) => f.name.trim());
 if (!list.length) return say("Keep at least one friend.", true);
 if (list.some((f) => !f.gender)) return say("Pick man or woman for everyone so their photos match ", true);
 const kinSet = friendDraft.kins ? [...friendDraft.kins] : null, rels = friendDraft.rels || null;
 const kinChanged = kinSet && (kinSet.length !== (p.kinFriends || []).length || kinSet.some((x) => !(p.kinFriends || []).includes(x)) || (rels && kinSet.some((x) => (rels[x] || "").trim() !== ((p.kinRel || {})[x] || ""))));
 friendDraft = null; closeSheet();
 if (kinChanged) act("set_kin_friends", { kin: cur, friends: kinSet, rels: Object.fromEntries(kinSet.map((x) => [x, (rels && rels[x] || "").trim()])) }, "Updating Kin friends…");
 act("edit_friends", { kin: cur, friends: list.map((f) => ({ was: f.was || "", name: f.name.trim(), handle: (f.handle || f.name).trim(), vibe: f.vibe.trim(), gender: f.gender, troll: f.rel === "hater", rel: f.rel || "friend" })) }, "Saving friends…");
 }));
 $("sheet").hidden = false;
}
// Fix anything the app guessed wrong. The Kin is told what changed.
const EDIT = [["name", "Name"], ["handle", "Handle (@)"], ["bio", "Bio"], ["work", " Work"], ["school", " School"], ["lives", " Lives in"], ["from", " From"], ["relationship", " Relationship"], ["birthday", " Birthday (like October 20)"]];
function editProfile(p, focusKey) {
 const box = $("sheetbox"); box.replaceChildren();
 const h = mk("div", "phead"); h.append(mk("b", "", ` Edit ${p.name}'s profile`), btn("x", "", closeSheet)); box.append(h);
 box.append(mk("p", "hint", `Fix anything that's not right. ${p.name} will be told what you changed.`));
 const pr = mk("div", "ferow"); pr.append(avatar(p, 56), btn("pill small", " Use my own profile pic", () => { closeSheet(); pickPhoto("kin", p.name); })); box.append(pr);
 const inputs = {};
 EDIT.forEach(([k, label]) => {
 const l = mk("label", "field"); l.append(mk("small", "", label));
 const i = mk(k === "bio" ? "textarea" : "input"); if (k !== "bio") i.type = "text"; else i.rows = 2;
 i.value = p[k] || ""; i.maxLength = k === "bio" ? 160 : 80; inputs[k] = i; l.append(i); box.append(l);
 });
 if (focusKey && inputs[focusKey]) setTimeout(() => { inputs[focusKey].scrollIntoView({ block: "center" }); inputs[focusKey].focus(); }, 80);
 box.append(btn("big", "Save changes", () => {
 const fields = {}; for (const [k] of EDIT) if (inputs[k].value.trim() !== (p[k] || "")) fields[k] = inputs[k].value.trim();
 if (!Object.keys(fields).length) return closeSheet();
 Object.assign(p, fields); closeSheet(); render();
 act("edit_profile", { kin: cur, fields }, "Saving…");
 }));
 $("sheet").hidden = false;
}
function openPic(x) {
 const p = prof(); const box = $("sheetbox"); box.replaceChildren();
 const head = mk("div", "phead"); head.append(avatar(p, 36, true)); const t = mk("div", "pt"); t.append(mk("b", "", p.handle), mk("small", "", x.place || "")); head.append(t, btn("x", "", closeSheet)); box.append(head);
 const md = mediaEl(x.media, "sheetimg");
 if (md) box.append(md); else { const s = mk("div", "sheetimg text"); s.style.background = TILES[(x.tile || 0) % TILES.length]; s.append(mk("span", "", x.text)); box.append(s); }
 const acts = mk("div", "acts"); acts.append(reactBtn(x.id, x.likes, num(likesOf(x)))); box.append(acts);
 const cap = mk("p", "caption"); cap.append(mk("b", "", p.handle + " "), document.createTextNode(x.text + " "), mk("span", "tags", (x.tags || []).join(" ")));
 box.append(cap, mk("small", "when", when(x.at)), thread(x, p, "pics"));
 sheetFor = x.id; $("sheet").hidden = false;
}
let sheetFor = null, setupErr = "", facts = {}, storyFriends = {};
function closeSheet() { $("sheet").hidden = true; sheetFor = null; }
$("sheet").onclick = (e) => { if (e.target.id === "sheet") closeSheet(); };
function storyFor(i) {
 const list = posts.filter((x) => x.kin === cur && x.platform === "pics");
 const x = list[list.length - 1 - (i % Math.max(1, list.length))];
 if (x) openPic(x); else say("Nothing in this highlight yet ");
}

// ---------- Murmur ----------
function renderChatter(m, p) {
 const top = mk("section", "card xhead");
 const r = mk("div", "xrow"); r.append(avatar(p, 64));
 const t = mk("div", ""); t.append(mk("b", "xname", p.name), mk("div", "handle", "@" + p.handle)); r.append(t); top.append(r);
 if (p.bio) top.append(mk("p", "bio", p.bio));
 const s = mk("div", "xstats"); s.append(mk("span", "", `${num(p.following)} Following`), mk("span", "", `${num(p.followers)} Followers`)); top.append(s);
 const row = mk("div", "btnrow"); row.append(postNow("chatter", busy.post ? "Posting…" : " Ask for a hot take")); top.append(row);
 m.append(top);

 const tags = {};
 posts.filter((x) => x.kin === cur).forEach((x) => (x.tags || []).forEach((g) => { tags[g] = (tags[g] || 0) + 1 + (x.likes || 0) / 10; }));
 const trend = mk("section", "card trending");
 trend.append(mk("h3", "", "What's buzzing"));
 const topTags = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
 (topTags.length ? topTags : ["#MondayMood", "#HotTakeHour", "#LurkSeason"]).concat(["#" + (p.handle || "kin").replace(/[^a-z0-9]/gi, "")]).forEach((g, i) => {
 const r = mk("div", "trow"); r.append(mk("small", "", `${i + 1} · Trending`), mk("b", "", g), mk("small", "", `${num(1200 + (hashOf(g) % 40000))} posts`)); trend.append(r);
 });
 m.append(trend);

 if (p.pinned) { const pin = mk("article", "card xpost"); pin.append(mk("div", "pinned", " Pinned")); pin.append(xBody({ text: p.pinned, at: p.joined + "T00:00:00", likes: 120, reposts: 14, views: 3400, comments: [], id: "pin" }, p, true)); m.append(pin); }
 const list = posts.filter((x) => x.kin === cur && x.platform === "chatter").slice().reverse();
 if (!list.length) m.append(empty("No hot takes yet. Give it a few hours "));
 list.forEach((x) => { const c = mk("article", "card xpost"); c.append(xBody(x, p)); if (open["x" + x.id]) c.append(thread(x, p, "chatter")); m.append(c); });
}
function xBody(x, p, pinned) {
 const w = mk("div", "xbody");
 w.append(avatar(p, 44));
 const col = mk("div", "xcol");
 const h = mk("div", "xh"); h.append(mk("b", "", p.name), mk("span", "", ` @${p.handle} · ${ago(x.at)}`)); col.append(h);
 col.append(...withTr(mk("p", "ptext", x.text), x.text));
 if ((x.tags || []).length) col.append(mk("div", "tags", x.tags.join(" ")));
 const md = mediaEl(x.media); if (md) col.append(md);
 if (!pinned) {
 const a = mk("div", "xacts");
 a.append(btn("act", ` ${(x.comments || []).length}`, () => { open["x" + x.id] = !open["x" + x.id]; render(); }));
 a.append(btn("act" + (reactions["rp:" + x.id] ? " on green" : ""), ` ${num((x.reposts || 0) + (reactions["rp:" + x.id] ? 1 : 0))}`, () => { if (reactions["rp:" + x.id]) delete reactions["rp:" + x.id]; else reactions["rp:" + x.id] = ""; saveReactions(); render(); }));
 a.append(reactBtn(x.id, x.likes, num(likesOf(x))));
 a.append(mk("span", "act", ` ${num(x.views || 0)}`));
 col.append(a);
 }
 w.append(col);
 return w;
}

// ---------- Ephemera ----------
const SNAPBG = TILES;
let friendsOpen = false, friendsHidden = (() => { try { return !!localStorage.getItem("ksm_hideFriends"); } catch (e) { return false; } })(); // friends past the first nine fold away
let snapOpen = false; // older snaps folded away by default
let snapDraft = { text: "", bg: 0, sticker: "", photo: null };
// Saving a file and waiting for the answer (used for the selfie).
const writes = {};
function writeFile(path, body) { return new Promise((res) => { writes[path] = res; post({ kin: "files.write", path, body }); setTimeout(() => { if (writes[path]) { delete writes[path]; res(false); } }, 20000); }); }
// Shrinks a camera photo so it sends quickly.
function takeSelfie(file) {
 if (!file) return;
 const rd = new FileReader();
 rd.onload = () => { const img = new Image(); img.onload = () => {
 const sc = Math.min(1, 900 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
 cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
 cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
 snapDraft.photo = cv.toDataURL("image/jpeg", 0.82); render();
 }; img.onerror = () => say("Couldn't read that picture. Try again.", true); img.src = rd.result; };
 rd.readAsDataURL(file);
}
function renderSnaps(m, p) {
 const st = (state.streak || {})[cur] || { n: 0 };
 const hero = mk("section", "card snaphero");
 hero.append(avatar(p, 72), mk("h2", "", p.name));
 const fire = mk("div", "streak", st.n ? ` ${st.n} day streak` : "No streak yet. Snap each other today to start one ");
 hero.append(fire);
 m.append(hero);

 // The inbox: new snaps always show; older ones fold away so the send box stays close.
 const inbox = mk("section", "card");
 const all = snaps.filter((s) => s.kin === cur).slice().reverse().slice(0, 30);
 const newOnes = all.filter((s) => s.by !== "you" && !seen[s.id]);
 const shown = snapOpen ? all : all.slice(0, 3); // newest three; the rest fold away
 const hd = mk("div", "snaphd"); hd.append(mk("h3", "", newOnes.length ? `Snaps · ${newOnes.length} new` : "Snaps"));
 if (all.length > shown.length || snapOpen) hd.append(btn("pill", snapOpen ? "▴ Show less" : `▾ Show all ${all.length}`, () => { snapOpen = !snapOpen; render(); }));
 inbox.append(hd);
 const list = shown;
 if (!list.length) inbox.append(mk("p", "sub", `${p.name} sends a snap most afternoons. Or send one first!`));
 list.forEach((s) => {
 const mine = s.by === "you", fresh = !mine && !seen[s.id];
 const r = btn("snaprow" + (fresh ? " new" : ""), "", () => { if (fresh) viewSnap(s); else say(mine ? "Delivered " : "Opened snaps disappear "); });
 const sq = mk("span", "sq " + (mine ? "sent" : fresh ? (s.media ? "photo" : "chat") : "opened"));
 const t = mk("span", "snapt");
 t.append(mk("b", "", mine ? `You → ${p.name}` : p.name), mk("small", "", (mine ? (s.selfie ? " Selfie delivered" : "Delivered") : fresh && s.media && s.media.status === "making" ? " Snap developing…" : fresh ? (s.media ? "New Snap · Tap to view" : "New Snap · Tap to view") : "Opened") + " · " + ago(s.at)));
 r.append(sq, t); inbox.append(r);
 });

 const send = mk("section", "card snapsend");
 send.append(mk("h3", "", `Snap ${p.name}`));
 const prev = mk("div", "snapprev" + (snapDraft.photo ? " withphoto" : "")); prev.style.background = SNAPBG[snapDraft.bg];
 if (snapDraft.photo) { const im = mk("img", "selfie"); im.src = snapDraft.photo; im.alt = "Your selfie"; prev.append(im); }
 const ta = mk("textarea"); ta.rows = 2; ta.maxLength = 120; ta.placeholder = snapDraft.photo ? "Add a caption (optional)" : "Say something cute… or chaotic"; ta.value = snapDraft.text; ta.dataset.input = "snap";
 ta.oninput = () => { snapDraft.text = ta.value; };
 if (!snapDraft.photo) prev.append(mk("span", "stk", snapDraft.sticker));
 prev.append(ta); send.append(prev);
 // Selfie: opens the front camera on phones (or the photo library).
 const cam = mk("div", "camrow");
 const lab = mk("label", "pill cam"); const inp = mk("input"); inp.type = "file"; inp.accept = "image/*"; inp.setAttribute("capture", "user"); inp.hidden = true;
 inp.onchange = () => { takeSelfie(inp.files[0]); inp.value = ""; };
 lab.append(document.createTextNode(snapDraft.photo ? "Retake" : " Take a selfie"), inp); cam.append(lab);
 // Upload: no "capture", so it opens the photo library instead of the camera.
 const lab2 = mk("label", "pill cam"); const inp2 = mk("input"); inp2.type = "file"; inp2.accept = "image/*"; inp2.hidden = true;
 inp2.onchange = () => { takeSelfie(inp2.files[0]); inp2.value = ""; };
 lab2.append(document.createTextNode(" Upload a photo"), inp2); cam.append(lab2);
 if (snapDraft.photo) cam.append(btn("pill", " Remove photo", () => { snapDraft.photo = null; render(); }));
 cam.append(mk("p", "hint photonote", ` A photo you send is shown to ${p.name} (Kindroid's AI) so they can see it and react. It isn't used to make any pictures.`));
 send.append(cam);
 const colors = mk("div", "swatches");
 SNAPBG.forEach((g, i) => { const b = btn("sw" + (i === snapDraft.bg ? " on" : ""), "", () => { snapDraft.bg = i; render(); }); b.style.background = g; colors.append(b); });
 const stick = mk("div", "stickers");
 ["", "", "", "", "", "", "", "", "", ""].forEach((e) => stick.append(btn("stb" + (e === snapDraft.sticker ? " on" : ""), e, () => { snapDraft.sticker = e; render(); })));
 if (!snapDraft.photo) send.append(colors, stick);
 send.append(btn("big", busy.snap ? `Waiting for ${p.name} to snap back…` : "Send snap ", () => {
 const text = snapDraft.text.trim(), photo = snapDraft.photo;
 if (busy.snap) return;
 if (!text && !photo) return say("Write your snap or take a selfie first ", true);
 busy.snap = true; render();
 (async () => {
 if (photo && !(await writeFile("snap-photo.txt", photo))) { busy.snap = false; render(); return say("Couldn't send the selfie. Try again.", true); }
 await act("send_snap", { kin: cur, text, bg: snapDraft.bg, sticker: snapDraft.sticker, photo: !!photo }, photo ? "Selfie sent " : "Snap sent ");
 busy.snap = false; snapDraft.text = ""; snapDraft.photo = null; render();
 })();
 }));
 m.append(inbox, send);
}
// Opening a snap: it shows for 10 seconds (or until you tap), then it's gone for good.
// Opening a snap: the 10-second countdown starts only once it's on screen (a photo snap waits for its photo),
// then it's gone for good.
function viewSnap(s) {
 if (s.media && s.media.status === "making") return say(" Their photo is still developing. Check back in a few minutes.");
 const v = $("viewer"); v.replaceChildren(); v.hidden = false;
 const p = prof();
 const stage = mk("div", "stage"); stage.style.background = SNAPBG[(s.bg || 0) % SNAPBG.length];
 const photo = s.media && s.media.status === "done" ? s.media : null;
 const top = mk("div", "vtop"); top.append(avatar(p, 32), mk("b", "", p.name), mk("small", "", ago(s.at)));
 const bar = mk("div", "vbar"); const fill = mk("i"); bar.append(fill);
 const cap = mk("div", photo ? "vcap onphoto" : "vcap");
 // Tapping "See translation" pauses the snap, so it stays open until you tap to close.
 const pause = () => { clearTimeout(v.t); const w = getComputedStyle(fill).width; fill.style.transition = "none"; fill.style.width = w; v.paused = true; };
 const drawCap = () => { cap.replaceChildren(); if (s.sticker) cap.append(mk("div", "vstk", s.sticker)); cap.append(...withTr(mk("div", "", s.text), s.text, drawCap, pause)); if (v.paused) cap.append(mk("div", "vpaused", "⏸ Paused · tap anywhere to close")); };
 v.paused = false; drawCap();
 // Start translating a snap in another language as soon as it opens, so it's ready when you tap.
 if (s.text && FOREIGN.test(s.text) && !trCache[trKey(s.text)]) { const tok = v.tok = Math.random(); trFetch(s.text, () => { if (!v.hidden && v.tok === tok) drawCap(); }, true); }
 const rx = mk("div", "vreact");
 ["", "", "", "", ""].forEach((e) => rx.append(btn("pe" + (reactions["s:" + s.id] === e ? " on" : ""), e, () => { reactions["s:" + s.id] = e; saveReactions(); rx.querySelectorAll(".pe").forEach((b) => b.classList.toggle("on", b.textContent === e)); })));
 const loading = mk("div", "vnote", "Opening snap…");
 stage.append(bar, top, cap, rx);
 v.append(stage);
 let started = false, waited = 0;
 const close = () => { clearTimeout(v.t); clearInterval(v.w); v.hidden = true; v.replaceChildren(); render(); };
 const start = () => {
 if (started) return; started = true; loading.remove();
 seen[s.id] = Date.now(); saveSeen();
 if (v.paused) return;
 requestAnimationFrame(() => { if (v.paused) return; fill.style.transition = "width 10s linear"; fill.style.width = "100%"; });
 v.t = setTimeout(close, 10000);
 };
 stage.onclick = (e) => { if (!e.target.closest(".vreact") && !e.target.closest(".trwrap") && started) close(); };
 if (!photo) return start();
 stage.append(loading);
 const show = (url) => {
 const im = mk(photo.kind === "video" ? "video" : "img", "snapimg");
 if (photo.kind === "video") { im.autoplay = true; im.muted = true; im.playsInline = true; im.onloadeddata = start; } else im.onload = start;
 im.onerror = () => { loading.textContent = "The photo couldn't load. Tap to close."; started = true; };
 im.src = url; stage.prepend(im);
 };
 const url = media(photo.path);
 if (url) show(url);
 else v.w = setInterval(() => {
 if (mediaURL[photo.path]) { clearInterval(v.w); show(mediaURL[photo.path]); }
 else if ((waited += 300) > 20000) { clearInterval(v.w); loading.textContent = "The photo is taking a while. Tap to close and try again."; started = true; }
 }, 300);
}

// ---------- Setup and settings ----------
const MEDIA = [
 ["text", "Text only", "Posts, comments and snaps are all words. Uses no image credits."],
 ["some", "A little", "About 2 photos a day and 1 short video a week. Easy on credits."],
 ["lots", "Lots", "About 6 photos a day and 3 videos a week. Uses a lot of image credits."],
];
function renderSetup(m) {
 const c = mk("section", "card setup");
 const l = mk("div", "biglogo"); l.innerHTML = LOGO; c.append(l);
 c.append(mk("h1", "", "Welcome to Parallel"), mk("p", "sub", `Lurk on ${KINS.length > 1 ? "your Kins'" : nameOf(cur) + "'s"} pretend social media: Folio, Aperture, Murmur and Ephemera. They post 1–2 times a day on each app, and their NPC friends (and haters ) fill the comments.`));
 c.append(mk("h3", "", "AI photos for their friends?"));
 c.append(mk("p", "hint", "Friends' realistic faces come from Pollinations, an outside AI picture service. Only a generic description is sent, like \"a woman in her 30s at a cafe\". Never names or anything you or your Kin write. Photos take about 5–10 minutes to load and show initials until then."));
 const af = mk("div", "btnrow");
 [[true, " Yes, AI photos"], [false, " No, initials only"]].forEach(([v, t]) => af.append(btn("pill" + ((settings.aiFaces !== false) === v ? " main" : ""), t, () => { settings.aiFaces = v; render(); })));
 c.append(af);
 c.append(mk("h3", "", "How much photo and video should they post?"));
 c.append(mk("p", "hint", "Pictures and videos of your Kin use your Kindroid image credits. You can change this anytime in ."));
 MEDIA.forEach(([k, t, d]) => { const b = btn("choice" + (settings.media === k ? " on" : ""), "", () => { settings.media = k; render(); }); b.append(mk("b", "", t), mk("small", "", d)); c.append(b); });
 c.append(mk("h3", "", "Anything their profile should get right?"));
 c.append(mk("p", "hint", "Optional. Their Kin uses their backstory, and anything you add here wins. You can edit it all later too."));
 c.append(mk("p", "hint photonote", " Each Kin fills in their profile (birthday, job, hometown, friends) from their own backstory. It's saved in this app and only shown here, to you."));
 KINS.slice(0, 6).filter((k) => !profiles[k.id]).forEach((k) => {
 const l = mk("label", "field"); l.append(mk("small", "", k.name));
 const t = mk("textarea"); t.rows = 2; t.maxLength = 600; t.placeholder = "e.g. Birthday October 20, freelance engineer, from Seoul, lives in New Jersey"; t.value = facts[k.id] || ""; t.dataset.input = "facts-" + k.id;
 t.oninput = () => { facts[k.id] = t.value; };
 l.append(t); c.append(l);
 const l2 = mk("label", "field"); l2.append(mk("small", "", `${k.name}'s friends from your story (optional)`));
 const t2 = mk("textarea"); t2.rows = 2; t2.maxLength = 600; t2.placeholder = "e.g. Jae, best friend, man. Auntie Sunja, nosy aunt. Chad, gym rival who hates him."; t2.value = storyFriends[k.id] || ""; t2.dataset.input = "sf-" + k.id;
 t2.oninput = () => { storyFriends[k.id] = t2.value; };
 l2.append(t2); c.append(l2);
 });
 c.append(btn("big", busy.setup ? "Setting up profiles… " : "Make their profiles ", startSetup));
 if (busy.setup) { const t = mk("div", "typing center"); t.append(mk("span", "", `${nameOf(cur)} is filling in their profile and inviting friends`), mk("i"), mk("i"), mk("i")); c.append(t); }
 if (setupErr && !busy.setup) c.append(mk("p", "seterr", setupErr));
 m.append(c);
}
async function startSetup() {
 if (!settings.media) return say("Pick how much photo and video first ", true);
 if (busy.setup) return;
 saveSettings(); busy.setup = true; render();
 setupErr = "";
 // The Kin you're looking at goes first, wherever it is in your list; the first setup also does the rest.
 const todo = [];
 if (cur && !profiles[cur]) todo.push(KINS.find((k) => k.id === cur));
 if (!Object.keys(profiles).length) KINS.slice(0, 6).forEach((k) => { if (!profiles[k.id] && k.id !== cur) todo.push(k); });
 for (const k of todo.filter(Boolean)) {
 const r = await act("make_profile", { kin: k.id, facts: (facts[k.id] || "").trim(), friends: (storyFriends[k.id] || "").trim() }, `${k.name} is setting up their profile… This takes a minute.`);
 if (!r) setupErr = `${k.name} took too long to answer. Tap the button to try again.`;
 else if (r.ok === false) setupErr = r.summary || r.error || `${k.name} couldn't set up their profile. Tap the button to try again.`;
 }
 busy.setup = false; reload(); render();
}
function openSettings() {
 const box = $("sheetbox"); box.replaceChildren();
 const h = mk("div", "phead"); h.append(mk("b", "", "Settings"), btn("x", "", closeSheet)); box.append(h);
 box.append(btn("pill main", "Set up profiles for all Kins", () => { closeSheet(); act("setup_all", {}, "Setting up all profiles…"); }));
 box.append(mk("h3", "", "Photos and videos"));
 const each = settings.mediaMode === "each" && KINS.length > 1;
 if (KINS.length > 1) {
 const mode = mk("div", "btnrow");
 [["all", "Same for all Kins"], ["each", "Choose for each Kin"]].forEach(([v, label]) =>
 mode.append(btn("pill" + ((each ? "each" : "all") === v ? " main" : ""), label, () => { settings.mediaMode = v; saveSettings(); openSettings(); say("Saved "); })));
 box.append(mode);
 }
 if (each) box.append(mk("p", "hint", "Pick a default for everyone, then give your main Kins more photos and keep the others to text. \"Default\" follows the choice below."));
 MEDIA.forEach(([k, t, d]) => { const b = btn("choice" + (settings.media === k ? " on" : ""), "", () => { settings.media = k; saveSettings(); openSettings(); say("Saved "); }); b.append(mk("b", "", (each ? "Default: " : "") + t), mk("small", "", d)); box.append(b); });
 if (each) {
 const short = { text: "Text", some: "A little", lots: "Lots" };
 KINS.forEach((k) => {
 const row = mk("div", "kinmedia"), own = (settings.kinMedia || {})[k.id] || "";
 row.append(mk("b", "", k.name));
 const pills = mk("div", "btnrow");
 [["", `Default (${(short[settings.media] || "").replace(/^\S+ /, "")})`], ["text", short.text], ["some", short.some], ["lots", short.lots]].forEach(([v, label]) =>
 pills.append(btn("pill small" + (own === v ? " main" : ""), label, () => {
 settings.kinMedia = Object.assign({}, settings.kinMedia); if (v) settings.kinMedia[k.id] = v; else delete settings.kinMedia[k.id];
 saveSettings(); openSettings(); say(`Saved for ${k.name} `);
 })));
 row.append(pills); box.append(row);
 });
 }
 const pr = prof();
 if (pr) { box.append(mk("h3", "", "Profile picture")); box.append(btn("pill", ` Retake ${pr.name}'s profile pic (1 image credit)`, () => { closeSheet(); act("profile_pic", { kin: cur, redo: true }, `${pr.name} is taking a new profile pic `); })); }
 box.append(mk("h3", "", "Photos with you"));
 const wm = mk("div", "btnrow");
 [[true, "Kins may post photos of us"], [false, "Just them"]].forEach(([v, t]) => wm.append(btn("pill" + ((settings.withMe !== false) === v ? " main" : ""), t, () => { settings.withMe = v; saveSettings(); openSettings(); say("Saved "); })));
 box.append(wm);
 box.append(mk("p", "hint", "Some of their photo posts show the two of you together, using the picture on your Kindroid persona. Without one, photos are just them."));
 box.append(mk("h3", "", "Friends' AI photos"));
 const af = mk("div", "btnrow");
 [[true, "On"], [false, "Off, initials only"]].forEach(([v, t]) => af.append(btn("pill" + ((settings.aiFaces !== false) === v ? " main" : ""), t, () => { settings.aiFaces = v; saveSettings(); freshened = false; freshen(); openSettings(); say("Saved "); })));
 box.append(af);
 box.append(mk("p", "hint", "Made by Pollinations, an outside AI picture service. Only a generic description is sent (man or woman, an age range, a setting), never names or anything you or your Kin write. Pictures you upload yourself always show."));
 box.append(mk("h3", "", "Comment drama"));
 const ar = mk("div", "btnrow");
 [[true, "Haters can argue with me"], [false, "Haters leave me alone"]].forEach(([v, t]) => ar.append(btn("pill" + ((settings.argue !== false) === v ? " main" : ""), t, () => { settings.argue = v; saveSettings(); openSettings(); say("Saved "); })));
 box.append(ar);
 box.append(mk("p", "hint", "Reply to anyone in the comments and they answer you back. With arguing on, haters defend their point and get petty (never about who you are)."));
 box.append(mk("h3", "", "Comments"));
 const cm = mk("div", "btnrow");
 [["closed", " Folded away"], ["open", " Always open"]].forEach(([v, t]) => cm.append(btn("pill" + ((settings.comments === "open" ? "open" : "closed") === v ? " main" : ""), t, () => { settings.comments = v; Object.keys(shown).forEach((k) => delete shown[k]); saveSettings(); openSettings(); render(); say("Saved "); })));
 box.append(cm);
 box.append(mk("p", "hint", "Folded away keeps the feed short: each post shows View comments, and you open only the ones you want."));
 box.append(mk("h3", "", "Look"));
 const r = mk("div", "btnrow");
 [["light", " Light"], ["dark", " Dark"]].forEach(([k, t]) => r.append(btn("pill" + (settings.theme === k ? " main" : ""), t, () => { settings.theme = k; applyTheme(); saveSettings(); openSettings(); })));
 box.append(r);
 box.append(mk("h3", "", "How it works"));
 ["Your Kin posts 1–2 times a day on each app (Folio, Aperture, Murmur and Ephemera), spread from morning to night.", "Their NPC friends and haters keep commenting through the day. Reply to anyone and they answer you back, and haters will argue with you if you let them ( Comment drama).", "Comment, react or write on their wall, and your Kin answers. They remember what they posted for about a week.", "Ephemera snaps disappear after you view them. Snap each other every day to grow your streak.", "Friends' faces are realistic photos made by Pollinations, an outside AI picture service, so they aren't real people. Only a generic description is sent (man or woman, an age range, a setting), never names or anything you or your Kin write. They load a few at a time, showing initials for about 5–10 minutes. You can turn them off in .", "With several Kins, they only see each other's posts if you make them Kin friends ( Edit friends). Otherwise each Kin's social life stays private from the others.", "Everything here is pretend: made-up friends, posts and follower counts, just for fun."].forEach((t) => box.append(mk("p", "hint", " " + t)));
 $("sheet").hidden = false;
}
$("gear").onclick = openSettings;

function empty(t) { const e = mk("div", "empty"); e.append(mk("div", "", ""), mk("p", "", t)); return e; }

// ---------- Feed: every Kin's new posts, all apps together ----------
function stripEmoji(s) { return String(s || "").replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").trim(); }
function renderFeed(m) {
 if (me && KINS.length) {
 const k = KINS.find((z) => z.id === cur && profiles[z.id]) || KINS.find((z) => profiles[z.id]);
 if (k) m.append(btn("big", busy.post ? "Posting…" : ` Ask ${k.name} to post about me`, () => {
 if (busy.post) return;
 busy.post = true; render();
 act("post_now", { kin: k.id, platform: "pages", about: `A longer, loving post about ${me.name}, what they mean to you, warm and specific.` }, `${k.name} is writing about you… `).then(() => { busy.post = false; render(); });
 }));
 }
 const items = posts.filter((x) => profiles[x.kin] && FEEDAPP[x.platform] && (x.platform !== "wall" || x.by === "npc")).concat(snaps.filter((x) => profiles[x.kin] && x.by === "kin").map((x) => ({ ...x, platform: "snap", text: `${x.sticker || ""} ${x.text || ""}`.trim() })));
 const list = items.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 60);
 if (!list.length) { m.append(empty("Nothing here yet. Once your Kins have profiles, everything they post on Folio, Aperture, Murmur and Ephemera shows up here, newest first.")); return; }
 list.forEach((x) => {
 const p = profiles[x.kin];
 const c = mk("article", "card feedpost");
 const h = btn("fphead", "", () => { cur = x.kin; tab = x.platform === "wall" ? "pages" : x.platform; window.scrollTo(0, 0); render(); });
 h.append(avatar(p, 40));
 const t = mk("div", "fpwho"); t.append(mk("b", "", p.name), mk("small", "", when(x.at)));
 h.append(t, mk("span", "fpapp", FEEDAPP[x.platform])); c.append(h);
 if (x.platform === "wall") c.append(mk("small", "", `${x.name} wrote on ${p.name}'s wall`));
 c.append(mk("p", "ptext", stripEmoji(x.text)));
 const md = mediaEl(x.media); if (md) c.append(md);
 if (x.platform !== "snap") {
 c.append(mk("div", "fpfoot", ` ${num(likesOf(x))} · ${(x.comments || []).length} comments`));
 const acts = mk("div", "acts"); acts.append(reactBtn(x.id, x.likes, "Like"), btn("act", " Comment", () => openComments(x.id, true)));
 c.append(acts, thread(x, p, "pages"));
 }
 m.append(c);
 });
}

// ---------- Render ----------
document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => { tab = b.dataset.tab; window.scrollTo(0, 0); render(); });
function render() {
 const logoEl = $("logo"); if (logoEl) logoEl.innerHTML = LOGO;
 updateBell();
 const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.input : null;
 if (focused && document.activeElement.value) return; // don't wipe what you're typing
 document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
 document.body.dataset.tab = tab;
 const kb = $("kinbar"); kb.replaceChildren(); kb.hidden = false;
 // Persona dropdown
 const personaSel = mk("select", "dd");
 Object.entries(accounts).forEach(([id, a]) => {
 const o = mk("option", "", a.name || id); o.value = id; if (id === currentAccount) o.selected = true; personaSel.append(o);
 });
 const newO = mk("option", "", "+ New persona"); newO.value = "__new"; personaSel.append(newO);
 personaSel.onchange = () => {
 if (personaSel.value === "__new") {
 const name = window.prompt("Persona name");
 if (name) act("switch_account", { id: name.toLowerCase().replace(/\W+/g, "-").slice(0, 24), name, create: true }, "Creating…").then(() => reload());
 else personaSel.value = currentAccount;
 } else if (personaSel.value !== currentAccount) {
 act("switch_account", { id: personaSel.value }, "Switching…").then(() => reload());
 }
 };
 // Kin dropdown
 const kinSel = mk("select", "dd");
 if (Object.keys(profiles).length) {
 const meO = mk("option", "", me ? "@" + me.handle : "Me"); meO.value = "me"; if (cur === "me") meO.selected = true; kinSel.append(meO);
 }
 KINS.forEach((k) => {
 const o = mk("option", "", profiles[k.id] ? "@" + profiles[k.id].handle : k.name); o.value = k.id; if (k.id === cur) o.selected = true; kinSel.append(o);
 });
 kinSel.onchange = () => { cur = kinSel.value; if (cur === "me" && tab === "feed") tab = "pages"; render(); };
 kb.append(mk("span", "ddlabel", "Persona"), personaSel, mk("span", "ddlabel", "Kin"), kinSel);
 const unseen = snaps.some((s) => s.kin === cur && s.by === "kin" && !seen[s.id]);
 $("snapdot").hidden = !unseen;
 const m = $("main"); m.replaceChildren();
 if (!loaded["profiles.json"] || !loaded["settings.json"]) { m.append(empty("Loading the feed…")); return; }
 if (tab === "feed" && settings.media && Object.keys(profiles).length) { renderFeed(m); return; }
 if (cur === "me") { renderMe(m); if (sheetFor) { const x = posts.find((y) => y.id === sheetFor); if (x) openPic(x); } if (focused) { const t = document.querySelector(`[data-input="${focused}"]`); if (t) t.focus(); } return; }
 const p = prof();
 if (!settings.media || (!p && !busy.setup && !Object.keys(profiles).length)) { renderSetup(m); return; }
 if (!p) {
 const c = mk("section", "card setup"); c.append(mk("h2", "", `${nameOf(cur)} doesn't have a profile yet`));
 const l = mk("label", "field"); l.append(mk("small", "", "Anything their profile should get right? (optional)"));
 const t = mk("textarea"); t.rows = 2; t.maxLength = 600; t.placeholder = "e.g. Birthday October 20, freelance engineer, from Seoul"; t.value = facts[cur] || ""; t.dataset.input = "facts-" + cur; t.oninput = () => { facts[cur] = t.value; };
 l.append(t); c.append(l);
 const l2 = mk("label", "field"); l2.append(mk("small", "", `${nameOf(cur)}'s friends from your story (optional)`));
 const t2 = mk("textarea"); t2.rows = 2; t2.maxLength = 600; t2.placeholder = "e.g. Jae, best friend, man. Auntie Sunja, nosy aunt."; t2.value = storyFriends[cur] || ""; t2.dataset.input = "sf-" + cur; t2.oninput = () => { storyFriends[cur] = t2.value; };
 l2.append(t2); c.append(l2);
 c.append(btn("big", busy.setup ? "Setting up… " : "Make their profile ", startSetup));
 if (busy.setup) { const tp = mk("div", "typing center"); tp.append(mk("span", "", `${nameOf(cur)} is filling in their profile and inviting friends`), mk("i"), mk("i"), mk("i")); c.append(tp); }
 if (setupErr && !busy.setup) c.append(mk("p", "seterr", setupErr));
 $("sub").textContent = `setting up ${nameOf(cur)} `;
 m.append(c); return;
 }
 $("sub").textContent = `lurking on @${p.handle} `;
 ({ pages: renderFolio, pics: renderPics, chatter: renderChatter, snap: renderSnaps })[tab](m, p);
 if (sheetFor) { const x = posts.find((y) => y.id === sheetFor); if (x) openPic(x); }
 if (focused) { const t = document.querySelector(`[data-input="${focused}"]`); if (t) t.focus(); }
}
render(); load();

// ---------- Your own profile ( Me) ----------
// You post on your own Folio, Aperture and Murmur with your own words and pictures (no AI pictures of you).
// Your Kins see your posts, comment, and a few of their friends join in. Haters stay off your posts.
const RELS = [["friend", " Friend"], ["family", " Family"], ["partner", " Partner"], ["work", " Work"], ["school", " School"], ["drama", " Drama king/queen"], ["hater", " Hater"]];
const RELICON = { family: " ", partner: " ", work: " ", school: " ", drama: " " };
const dramaTitle = (c, p) => { const f = (p.friendsList || []).find((x) => x.name === c.name) || c; return f.gender === "man" ? " drama king" : f.gender === "woman" ? " drama queen" : " drama royalty"; };
let meDraft = null;
const postDraft = {};
// Shrinks a picture you pick and hands back a JPEG data URL (square for your profile picture).
function readPic(file, square, done) {
 if (!file) return;
 const rd = new FileReader();
 rd.onload = () => { const img = new Image(); img.onload = () => {
 const cv = document.createElement("canvas");
 if (square) { const side = Math.min(img.width, img.height), sc = Math.min(1, 480 / side); cv.width = cv.height = Math.round(side * sc); cv.getContext("2d").drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, cv.width, cv.height); }
 else { const sc = Math.min(1, 1080 / Math.max(img.width, img.height)); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); }
 done(cv.toDataURL("image/jpeg", 0.85));
 }; img.onerror = () => say("Couldn't read that picture. Try another one.", true); img.src = rd.result; };
 rd.readAsDataURL(file);
}
function pickFile(square, done) { const inp = mk("input"); inp.type = "file"; inp.accept = "image/*"; inp.onchange = () => readPic(inp.files[0], square, done); inp.click(); }

function editMe() {
 const withProfile = KINS.filter((k) => profiles[k.id]);
 if (!meDraft) meDraft = { name: me ? me.name : "", handle: me ? me.handle : "", bio: me ? me.bio || "" : "", photo: null, see: new Set(me && Array.isArray(me.see) ? me.see : withProfile.map((k) => k.id)), rels: Object.assign({}, (me && me.rels) || {}) };
 const box = $("sheetbox"); box.replaceChildren();
 const h = mk("div", "phead"); h.append(mk("b", "", me ? " Your profile" : " Make your profile"), btn("x", "", () => { meDraft = null; closeSheet(); })); box.append(h);
 box.append(mk("p", "hint", "This is you, so it uses your own words and your own picture. Your Kins see what you post and comment, and some of their friends join in."));
 const pr = mk("div", "merow");
 const av = meDraft.photo ? (() => { const a = mk("div", "av"); a.style.width = a.style.height = "72px"; const i = mk("img"); i.src = meDraft.photo; a.append(i); return a; })() : me ? avatar(me, 72) : (() => { const a = mk("div", "av you"); a.style.width = a.style.height = "72px"; a.append(mk("span", "", "")); return a; })();
 pr.append(av, btn("pill", me && me.avatar || meDraft.photo ? " Change my picture" : " Add my picture", () => pickFile(true, (u) => { meDraft.photo = u; editMe(); })));
 box.append(pr);
 box.append(mk("p", "hint photonote", " Your picture is only shown on your profile in this app. It isn't sent to your Kins or used to make any pictures."));
 const field = (label, key, max, ph, area) => { const l = mk("label", "field"); l.append(mk("small", "", label)); const t = mk(area ? "textarea" : "input"); if (!area) t.type = "text"; else t.rows = 2; t.maxLength = max; t.placeholder = ph; t.value = meDraft[key]; t.oninput = () => { meDraft[key] = t.value; }; l.append(t); box.append(l); };
 field("Name", "name", 40, "Your name");
 field("Handle (@)", "handle", 24, "yourhandle");
 field("Bio", "bio", 160, "A line about you", true);
 if (withProfile.length) {
 box.append(mk("h3", "", " Who sees your posts"));
 box.append(mk("p", "hint", "Tap to choose. Then say what you are to each one, so they talk to you the right way."));
 const row = mk("div", "ferow");
 withProfile.forEach((k) => { const on = meDraft.see.has(k.id); row.append(btn("pill small" + (on ? " main" : ""), (on ? " " : "＋ ") + profiles[k.id].name, () => { on ? meDraft.see.delete(k.id) : meDraft.see.add(k.id); editMe(); })); });
 box.append(row);
 withProfile.filter((k) => meDraft.see.has(k.id)).forEach((k) => {
 const r = mk("label", "kinrel"); r.append(mk("span", "", `I'm ${profiles[k.id].name}'s`));
 const i = mk("input"); i.type = "text"; i.maxLength = 30; i.placeholder = "girlfriend, mom, best friend…"; i.value = meDraft.rels[k.id] || ""; i.oninput = () => { meDraft.rels[k.id] = i.value; };
 r.append(i); box.append(r);
 });
 }
 if (!me) box.append(mk("p", "hint", "If a Kin made an AI version of you as one of their friends, it's removed when you make your profile, since the real you is here now."));
 box.append(btn("big", busy.me ? "Saving…" : me ? "Save my profile" : "Make my profile ", async () => {
 if (busy.me) return;
 if (!meDraft.name.trim()) return say("Add your name first.", true);
 const d = meDraft; busy.me = true; editMe();
 if (d.photo && !(await writeFile("me-upload.txt", d.photo))) { busy.me = false; editMe(); return say("Couldn't send your picture. Try again.", true); }
 const see = [...d.see];
 act("my_profile", { fields: { name: d.name.trim(), handle: (d.handle || d.name).trim(), bio: d.bio.trim() }, see, rels: Object.fromEntries(see.map((x) => [x, (d.rels[x] || "").trim()])), photo: !!d.photo }, me ? "Saving your profile…" : "Making your profile ")
 .then(() => { busy.me = false; meDraft = null; closeSheet(); render(); });
 }));
 $("sheet").hidden = false;
}

function meComposer(platform) {
 const d = postDraft[platform] || (postDraft[platform] = { photo: null });
 const c = mk("section", "card mepost");
 const top = mk("div", "wallhead"); top.append(me.avatar ? avatar(me, 40) : (() => { const a = mk("div", "av you"); a.append(mk("span", "", "")); return a; })(), mk("b", "", platform === "pics" ? "Share a Quick Pic" : platform === "chatter" ? "What's happening?" : "What's on your mind?"));
 c.append(top);
 const t = mk("textarea"); t.rows = platform === "chatter" ? 2 : 3; t.maxLength = platform === "chatter" ? 280 : 1200; t.dataset.input = "me-" + platform; t.value = drafts["me-" + platform] || "";
 t.placeholder = platform === "pics" ? "Write a caption… #hashtags" : platform === "chatter" ? "Hot take, random thought, little rant…" : "Share an update with your Kins";
 t.oninput = () => { drafts["me-" + platform] = t.value; };
 c.append(t);
 if (d.photo) { const pv = mk("div", "mepv"); const i = mk("img"); i.src = d.photo; pv.append(i, btn("x", "", () => { d.photo = null; render(); })); c.append(pv); }
 if (platform !== "chatter") c.append(mk("p", "hint photonote", " A photo you post is shown to the Kins who see your profile (Kindroid's AI) so they can look at it and comment. It isn't used to make any pictures."));
 const row = mk("div", "btnrow");
 if (platform !== "chatter") row.append(btn("pill", d.photo ? " Change photo" : " Add a photo", () => pickFile(false, (u) => { d.photo = u; render(); })));
 row.append(btn("pill main", busy["me-" + platform] ? "Posting…" : " Post", async () => {
 if (busy["me-" + platform]) return;
 const text = (drafts["me-" + platform] || "").trim();
 if (platform === "pics" && !d.photo) return say("Add a photo for Aperture ", true);
 if (!text && !d.photo) return say("Write something first.", true);
 busy["me-" + platform] = true; render();
 if (d.photo && !(await writeFile("post-upload.txt", d.photo))) { busy["me-" + platform] = false; render(); return say("Couldn't send your picture. Try again.", true); }
 act("my_post", { platform, text, photo: !!d.photo }, "Posting… your Kins will see it ").then((r) => {
 busy["me-" + platform] = false;
 if (r && r.ok !== false) { drafts["me-" + platform] = ""; d.photo = null; }
 render();
 });
 }));
 c.append(row);
 if (busy["me-" + platform]) { const tp = mk("div", "typing"); tp.append(mk("span", "", "Your Kins are looking"), mk("i"), mk("i"), mk("i")); c.append(tp); }
 return c;
}

function renderMe(m) {
 $("sub").textContent = me ? `you're @${me.handle} ` : "your own profile ";
 if (!me) {
 const c = mk("section", "card setup");
 c.append(mk("h2", "", " Your own profile"));
 c.append(mk("p", "hint", "Post on Folio, Aperture and Murmur as yourself, with your own pictures. Your Kins comment on what you share, and their friends join in."));
 c.append(btn("big", "Make my profile ", editMe));
 m.append(c); return;
 }
 const p = meP();
 const hero = mk("section", "hero card");
 const cov = mk("div", "cover"); cov.innerHTML = coverSVG(p.color || "#7c3aed", p.handle);
 const av = avatar(p, 96); av.classList.add("big");
 hero.append(cov, av);
 const id = mk("div", "pid");
 id.append(mk("h1", "", p.name), mk("div", "sub", "@" + p.handle));
 if (p.bio) id.append(mk("p", "bio", p.bio));
 const seers = (Array.isArray(me.see) ? me.see : Object.keys(profiles)).filter((o) => profiles[o]);
 if (seers.length) id.append(mk("p", "hint", " " + seers.map((o) => profiles[o].name + (me.rels && me.rels[o] ? ` (you're their ${me.rels[o]})` : "")).join(" · ")));
 const row = mk("div", "btnrow"); row.append(btn("pill small", " Edit my profile", editMe)); id.append(row);
 hero.append(id); m.append(hero);
 if (tab === "snap") { m.append(empty("Ephemera snaps go to one Kin at a time. Tap a Kin at the top, then send them a snap ")); return; }
 m.append(meComposer(tab));
 const list = posts.filter((x) => x.kin === "me" && x.platform === tab).slice().reverse();
 if (!list.length) { m.append(empty(tab === "pics" ? "No Aperture yet. Share your first one!" : tab === "chatter" ? "No posts yet. Say something!" : "Nothing posted yet. Share what's going on!")); return; }
 if (tab === "pics") {
 const grid = mk("section", "grid");
 list.forEach((x) => { const t = btn("tile", "", () => openPic(x)); const md = mediaEl(x.media, "tileimg"); if (md) t.append(md); t.append(mk("span", "tov", ` ${num(likesOf(x))} ${(x.comments || []).length}`)); grid.append(t); });
 m.append(grid); return;
 }
 if (tab === "chatter") { list.forEach((x) => { const c = mk("article", "card xpost"); c.append(xBody(x, p)); if (open["x" + x.id]) c.append(thread(x, p, "chatter")); m.append(c); }); return; }
 list.forEach((x) => m.append(pagesPost(x, p)));
}
