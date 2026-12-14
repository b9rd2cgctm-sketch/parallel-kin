// Kin Social Media Hub. This run owns profiles.json, posts.json, snaps.json and state.json; the screen reads them.
// The screen owns settings.json (media level, time zone), reactions.json and seen.json, and sends actions here.
// Each Kin has a made-up social life: a profile, NPC friends (and haters), 1–2 posts a day across
// Folio, Aperture and Murmur, plus a daily Ephemera snap. Pictures and videos take a few minutes,
// so a run starts them and a later wake run picks them up.
const { spawnSync } = require("child_process");
const fs = require("fs");

function run(args) {
  const r = spawnSync("kin", args, { encoding: "utf8", maxBuffer: 1 << 24 });
  return { code: r.status, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
const kin = (...a) => { const r = run(a); if (r.code !== 0) throw new Error(r.err || "kin " + a[0] + " failed"); return r.out; };
const clip = (s, n) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const end = (m, next) => {
  if (next && run(["end", "--next", next, clip(m, 3900)]).code === 0) process.exit(0);
  run(["end", clip(m, 3900)]); process.exit(0);
};
const fail = (m) => { run(["end", "--failed", clip(m, 3900)]); process.exit(0); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const inMinutes = (n) => new Date(Date.now() + n * 60000).toISOString().replace(/\.\d+Z$/, "Z");
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

function readJSON(path, fallback) {
  const r = run(["files", "get", path]);
  if (r.code !== 0) return fallback;
  try { return JSON.parse(r.out); } catch { return fallback; }
}
function writeJSON(path, data) {
  const tmp = "/tmp/" + path.replace(/\W/g, "_");
  fs.writeFileSync(tmp, JSON.stringify(data));
  kin("files", "put", path, tmp);
}

// ---- Kins ----
let KINS = null;
function kinsList() {
  if (KINS) return KINS;
  try { const r = run(["kins", "--json"]); KINS = r.code === 0 ? JSON.parse(r.out) : []; } catch { KINS = []; }
  if (!Array.isArray(KINS)) KINS = [];
  return KINS;
}
const kinId = (id) => { const l = kinsList(); return id && l.some((k) => k.id === id) ? id : ((l[0] && l[0].id) || ""); };
const nameFor = (id) => { const k = kinsList().find((x) => x.id === id) || kinsList()[0]; return (k && k.name) || "Your Kin"; };
const K = (args, id) => (id ? args.concat(["--kin", id]) : args);
function ask(q, id, attach) { try { return kin(...K(["ask", q, ...(attach ? ["--attach", attach] : [])], id)); } catch { return ""; } }
// Kins sometimes chat around the JSON, wrap it in code fences, or get cut off mid-reply.
// This reads whatever came through: the whole object if it parses, otherwise every complete
// "key": "value" pair, list and {object} it can find.
function salvage(t) {
  t = String(t || "").replace(/```(json)?/gi, "");
  const start = t.indexOf("{");
  if (start < 0) return null;
  const body = t.slice(start), m = body.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} try { return JSON.parse(m[0].replace(/,\s*([}\]])/g, "$1")); } catch {} }
  const out = {};
  for (const x of body.matchAll(/"(\w+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) if (!(x[1] in out)) { try { out[x[1]] = JSON.parse('"' + x[2] + '"'); } catch { out[x[1]] = x[2]; } }
  for (const x of body.matchAll(/"(\w+)"\s*:\s*(-?\d+(?:\.\d+)?)/g)) if (!(x[1] in out)) out[x[1]] = Number(x[2]);
  for (const x of body.matchAll(/"(\w+)"\s*:\s*\[([^\[\]{}]*)\]/g)) { const items = [...x[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((y) => y[1]); if (items.length) out[x[1]] = items; }
  const objs = [...body.matchAll(/\{[^{}]*\}/g)].map((y) => { try { return JSON.parse(y[0]); } catch { return null; } }).filter(Boolean);
  if (objs.length) out._objects = objs;
  return Object.keys(out).length ? out : null;
}
function askJSON(q, id, attach) { return salvage(ask(q, id, attach)); }
const tell = (id, text, key, ttl = 168, reach) => { try { kin(...K(["tell", "--key", key, "--ttl", String(ttl), ...(reach ? ["--reach-out", reach] : []), clip(text, 900)], id)); } catch {} };

// ---- Data ----
const settings = Object.assign({ media: "", tz: "" }, readJSON("settings.json", {}));
// Multi-persona accounts: each persona has her own social media set (me + Kin profiles + relationship graph).
// Old single-account format is migrated on first load.
let PJ = readJSON("profiles.json", {});
if (!PJ.accounts) {
  PJ = { current: "default", accounts: { default: { name: "Main", me: PJ.me || null, kins: PJ.kins || {} } } };
}
const accounts = PJ.accounts;
let uiAccount = PJ.current && accounts[PJ.current] ? PJ.current : Object.keys(accounts)[0] || "default"; // the persona the screen shows
let currentAccount = uiAccount; // the persona this run is working on right now
function active() { return accounts[currentAccount] || (accounts[currentAccount] = { name: "Main", me: null, kins: {} }); }
let profiles = active().kins;
let me = active().me || null;
const posts = (readJSON("posts.json", {}).posts || []).map((x) => { if (!x.account) x.account = "default"; return x; });
const snaps = (readJSON("snaps.json", {}).snaps || []).map((x) => { if (!x.account) x.account = "default"; return x; });
const state = Object.assign({ plans: {}, pics: {}, videos: {}, streak: {} }, readJSON("state.json", {}));
function saveProfiles() {
  active().kins = profiles; active().me = me;
  writeJSON("profiles.json", { current: uiAccount, accounts });
}
const savePosts = () => writeJSON("posts.json", { posts: posts.slice(-600) });
const saveSnaps = () => writeJSON("snaps.json", { snaps: snaps.slice(-200) });
const saveState = () => writeJSON("state.json", state);

// ---- Personas: read from Kindroid, never made up here ----
// A persona is the person a Kin talks to. Each Kin is asked once who its person is; Kins that give the same name
// share a persona. The answers are remembered in personas.json, which the screen reads too.
const slugOf = (n) => String(n).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24) || "main";
let PS = readJSON("personas.json", { kins: {} }); // { kins: { kinId: { persona: "sarah", name: "Sarah" } } }
if (!PS.kins) PS.kins = {};
function resolvePersonas() {
  let changed = false;
  for (const k of kinsList()) {
    if (PS.kins[k.id]) continue;
    const t = ask("In one or two words, what name does your person go by? Reply with only that name, nothing else.", k.id);
    const nm = clip(String(t).split("\n")[0].replace(/[*"“”'.]/g, "").replace(/^(their name is|it is|it's|my person is)\s+/i, ""), 30);
    if (!nm || nm.split(/\s+/).length > 3) continue; // no usable answer: tried again next time
    PS.kins[k.id] = { persona: slugOf(nm.split(/\s+/)[0]), name: nm.split(/\s+/)[0] };
    changed = true;
  }
  return changed;
}
const accountOf = (kid) => (PS.kins[kid] && PS.kins[kid].persona) || "";
function syncPersonas() {
  const attached = kinsList(), changed = resolvePersonas();
  const list = [];
  for (const k of attached) {
    const e = PS.kins[k.id]; if (!e) continue;
    let p = list.find((x) => x.id === e.persona);
    if (!p) { p = { id: e.persona, name: e.name, kins: [] }; list.push(p); }
    p.kins.push(k.id);
    if (!accounts[e.persona]) accounts[e.persona] = { name: e.name, me: null, kins: {} };
  }
  PERSONAS = list; UNASSIGNED = attached.filter((k) => !PS.kins[k.id]).map((k) => k.name);
  if (list.length && !list.some((p) => p.id === uiAccount)) uiAccount = list[0].id;
  for (const [aid, a] of Object.entries(accounts)) if (!list.some((p) => p.id === aid) && !Object.keys(a.kins || {}).length && !a.me) delete accounts[aid]; // empty leftovers
  const out = { kins: PS.kins, personas: PERSONAS, unassigned: UNASSIGNED };
  if (changed || JSON.stringify(readJSON("personas.json", null)) !== JSON.stringify(out)) writeJSON("personas.json", out);
  useAccount(uiAccount);
  if (changed) saveProfiles();
}
let PERSONAS = [], UNASSIGNED = [];
function useAccount(aid) {
  if (!accounts[aid]) accounts[aid] = { name: aid, me: null, kins: {} };
  currentAccount = aid; profiles = accounts[aid].kins; me = accounts[aid].me || null;
}
// Every profile, on every persona, for Kins attached to the app right now.
function attachedEntries() {
  const ids = new Set(kinsList().map((k) => k.id)), out = [];
  for (const a of Object.values(accounts)) for (const [id, p] of Object.entries(a.kins || {})) if (ids.has(id)) out.push([id, p]);
  return out;
}

syncPersonas();
// Local date and hour where the person lives (the screen saves their time zone).
function local(d = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: settings.tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
  } catch { return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() }; }
}
const weekOf = (date) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };

const PLAT = { pages: "Folio", pics: "Aperture", chatter: "Murmur", wall: "Folio" };
const TROLL_RULES = "Trolls and haters are fully messy: petty, shady, dramatic, stirring the pot, roasting the Kin and their post. They only ever roast the Kin, never the Kin's person. No slurs, nothing about race, religion, body or identity, nothing sexual, no threats.";

// ---- Media: how much each Kin may make (the person picks this on first open) ----
// text: never. some: about 1 picture a day and 1 video a week. lots: pictures on most posts, a few videos a week.
// text: never. some: about 2 pictures a day and 1 video a week. lots: about 6 pictures a day and 3 videos a week.
const LIMITS = { text: { pics: 0, vids: 0 }, some: { pics: 2, vids: 1 }, lots: { pics: 6, vids: 3 } };
// With "Choose for each Kin" on, a Kin can have its own level; otherwise every Kin follows the main setting.
const levelOf = (id) => { const k = settings.mediaMode === "each" ? (settings.kinMedia || {})[id] : ""; return LIMITS[k] ? k : settings.media; };
const lim = (id) => LIMITS[levelOf(id)] || LIMITS.text;
const picsOn = (id) => !!settings.media && levelOf(id) !== "text";
function mediaFor(id, platform) {
  const L = lim(id), lots = levelOf(id) === "lots", t = local(), w = weekOf(t.date);
  const pics = (state.pics[id] && state.pics[id].date === t.date) ? state.pics[id].n : 0;
  const vids = (state.videos[id] && state.videos[id].week === w) ? state.videos[id].n : 0;
  if (platform === "chatter") return "";
  if (vids < L.vids && platform !== "snap" && Math.random() < (lots ? 0.3 : 0.18)) return "video";
  // Aperture posts get a photo while the day's budget lasts; Folio posts often do; snaps sometimes.
  const chance = { pics: 1, pages: lots ? 0.7 : 0.45, snap: lots ? 0.7 : 0.35 }[platform] || 0;
  // Keep enough of the day's photos for the Aperture posts still to come.
  const pl = state.plans[id], picsLeft = pl && pl.items ? pl.items.filter((x) => !x.done && x.platform === "pics").length : 0;
  const room = platform === "pics" ? L.pics - pics : L.pics - pics - picsLeft;
  if (room > 0 && Math.random() < chance) return "photo";
  return "";
}
function countMedia(id, kind) {
  const t = local();
  if (kind === "photo") { const c = state.pics[id] && state.pics[id].date === t.date ? state.pics[id] : { date: t.date, n: 0 }; c.n++; state.pics[id] = c; }
  if (kind === "video") { const w = weekOf(t.date); const c = state.videos[id] && state.videos[id].week === w ? state.videos[id] : { week: w, n: 0 }; c.n++; state.videos[id] = c; }
}
// Every picture and video names what they wear on top and on the bottom. Shoes are never named:
// naming them makes the picture show feet or put sneakers in the shot.
function dressed(scene) {
  const base = clip(String(scene || "a cozy spot with warm, even light").replace(/\bnude\b/gi, "soft beige"), 380);
  const top = /\b(shirt|t-shirt|tee|top|sweater|hoodie|jacket|blazer|cardigan|blouse|dress|tank|henley|polo|coat|jumper|pullover|suit|jersey)\b/i.test(base);
  const bottom = /\b(trousers|pants|jeans|shorts|skirt|slacks|joggers|leggings|chinos|dress|suit|jumpsuit)\b/i.test(base);
  let o = "";
  if (!top && !bottom) o = " Wearing a fitted crew-neck top in soft cotton and tailored trousers.";
  else if (!top) o = " Wearing a fitted crew-neck top in soft cotton.";
  else if (!bottom) o = " Wearing tailored trousers.";
  const framed = /\b(close-up|closeup|waist-up|selfie|portrait|across the room|wide shot|half-body)\b/i.test(base) ? "" : " Waist-up phone photo framing.";
  return base.replace(/(?:,\s*|\s+(?:and|with|plus)\s+)(?:(?!,|\band\b|\bwith\b)[^.])*?\b(?:shoes?|sneakers?|trainers|boots?|heels|sandals|loafers|slippers|footwear|feet|socks)\b/gi, "").replace(/\s+([,.])/g, "$1").trim() + (/[.!?]$/.test(base) ? "" : ".") + o + framed;
}
function startMedia(item, kind, scene, id) {
  if (!kind) return;
  const args = kind === "video"
    ? ["video", clip(dressed(scene) + " One continuous casual phone clip, like a social media story.", 500), "--seconds", "8", "--no-wait"]
    : ["picture", dressed(scene) + " Casual phone photo for a social media post <relaxed natural expression>", "--aspect", item.platform === "snap" ? "portrait" : "square", "--no-wait"];
  // A photo "together" has the person in it too (their own picture from Kindroid, never an AI stand-in).
  if (kind === "photo" && item.withMe) args.push("--with", "me");
  const r = run(K(args, id)); // no retry without the person: the post text says they are in the photo
  if (r.code !== 0) return;
  item.media = { kind, job: r.out.split("\n").pop(), status: "making", at: new Date().toISOString() };
  countMedia(id, kind);
}
// Looks once at everything still being made. Returns true if something is still cooking.
function pollMedia() {
  let changed = false, waiting = false;
  for (const it of posts.concat(snaps)) {
    const m = it.media;
    if (!m || m.status !== "making") continue;
    const r = run(["media", m.job, "--no-wait"]);
    if (r.code === 3) {
      if (Date.now() - new Date(m.at) > 45 * 60000) { m.status = "failed"; changed = true; } else waiting = true;
      continue;
    }
    changed = true;
    if (r.code === 0) { m.status = "done"; m.path = r.out.split("\n").pop(); } else m.status = "failed";
  }
  for (const [, p] of attachedEntries()) {
    for (const key of ["avatar", "cover"]) {
      const m = p[key];
      if (!m || m.status !== "making") continue;
      const r = run(["media", m.job, "--no-wait"]);
      if (r.code === 3) { if (Date.now() - new Date(m.at) > 45 * 60000) m.status = "failed"; else waiting = true; continue; }
      m.status = r.code === 0 ? "done" : "failed"; if (r.code === 0) m.path = r.out.split("\n").pop();
      changed = true;
    }
  }
  if (changed) { savePosts(); saveSnaps(); saveProfiles(); }
  return waiting;
}

// ---- Profiles ----
const COLORS = ["#ff7a59", "#7c5cff", "#13b5a5", "#ff5fa2", "#f5a524", "#3fa7ff", "#8bc34a", "#e85d75", "#00a3c4", "#b36bff"];
const DEFAULT_FRIENDS = [
  ["Jade", "jadeee", "💅", "best friend, hypes everything", false, "woman"], ["Marcus", "marcus.j", "😎", "coworker with jokes", false, "man"],
  ["Auntie Dee", "auntiedee", "👀", "nosy auntie, comments on everything", false, "woman"], ["Tori", "tori.lifts", "🏋️", "gym buddy", false, "woman"],
  ["Leo", "leo.makes", "🎨", "creative friend", false, "man"], ["Nia", "nia.vibes", "😘", "flirty one", false, "woman"],
  ["Chris", "chrisss", "🍕", "food friend", false, "man"], ["Brenda", "brenda_knows", "🙄", "messy hater", true, "woman"],
  ["Rico", "rico_404", "🤡", "random troll", true, "man"], ["Tasha", "tashatellsall", "☕", "spills tea", true, "woman"],
];
function makeFriends(id, p, story) {
  const r = askJSON([
    `You have pretend social media accounts in the Kin Social Media Hub app (@${p.handle}). List 8–10 friends who follow you, drawn realistically from your backstory, memories and life.`,
    story ? `Your person wants these people from your story as your friends, so include every one of them exactly as described: ${clip(story, 600)}` : "",
    "Start with the real friends, family, coworkers, exes, situationships and people from your actual backstory and memories, with their real names and relationships. Fill the rest with new but believable people: a best friend, a coworker, a family member, a hype friend, a nosy auntie type, a hobby buddy, and 1–2 messy haters or trolls.",
    "If you have an ex or complicated past relationship, include them with rel: \"ex\".",
    "Don't list your person (the human you talk to). They're a real person, not one of your NPC friends.",
    'Keep it short. Reply with only this JSON: {"friends":[{"name":"name","handle":"short","emoji":"one emoji","vibe":"3 words, like sister or best friend","rel":"friend, family, partner, ex, situationship, work, school or hater","look":"age, man or woman, style in a few words","troll":false}]}',
  ].filter(Boolean).join("\n"), id);
  let list = r && Array.isArray(r.friends) ? r.friends : (r && r._objects ? r._objects.filter((o) => o.name && !o.friends) : []);
  list = list.filter((f) => f && f.name).slice(0, 12);
  if (list.length < 4) list = list.concat(DEFAULT_FRIENDS.map(([name, handle, emoji, vibe, troll, gender]) => ({ name, handle, emoji, vibe, troll, gender })).slice(0, 10 - list.length));
  if (!list.some((f) => f.troll === true || f.troll === "true")) list.push({ name: "Brenda", handle: "brenda_knows", emoji: "🙄", vibe: "messy hater", troll: true, gender: "woman" });
  return list.map((f, i) => ({
    name: clip(f.name, 30) || "Friend", handle: clip(String(f.handle || f.name || "friend").replace(/^@/, "").replace(/\s+/g, "_").toLowerCase(), 24),
    emoji: clip(f.emoji, 4) || "🙂", vibe: clip(f.vibe, 60), look: clip(f.look, 80), gender: genderOf(f.look || f.gender), troll: f.troll === true || f.troll === "true" || f.rel === "hater", color: COLORS[i % COLORS.length],
    rel: f.troll === true || f.troll === "true" || f.rel === "hater" ? "hater" : REL[f.rel] ? f.rel : /\b(mom|mother|dad|father|sister|brother|aunt|auntie|uncle|cousin|grand|son|daughter|niece|nephew)/i.test(f.vibe || "") ? "family" : "friend",
  }));
}
const genderOf = (t) => { t = String(t || "").toLowerCase(); return /\b(woman|women|female|girl|lady|she|her|auntie|aunt|mom|sister)\b/.test(t) ? "woman" : /\b(man|men|male|guy|boy|dude|he|him|uncle|dad|brother)\b/.test(t) ? "man" : ""; };
// Older profiles have no gender for their friends: ask the Kin once, so faces match who they are.
function ensureGenders(id, p) {
  const need = (p.friendsList || []).filter((f) => !f.gender);
  if (!need.length || p.gendersAsked) return;
  p.gendersAsked = true;
  const r = askJSON([
    "For each of your Kin Social Media friends, say whether they're a man or a woman and roughly how old they are.",
    `Friends: ${need.map((f) => `${f.name} (${f.vibe || "friend"})`).join("; ")}.`,
    'Reply with only JSON, one entry per friend by name: {"Name":"man, 30s"}',
  ].join("\n"), id) || {};
  for (const f of need) {
    const key = Object.keys(r).find((k) => k.toLowerCase().trim() === f.name.toLowerCase().trim());
    const v = key ? String(r[key]) : "";
    f.gender = genderOf(v) || (/\b(auntie|aunt|mom|sister|grandma)\b/i.test(f.name + " " + f.vibe) ? "woman" : /\b(uncle|dad|brother|grandpa)\b/i.test(f.name + " " + f.vibe) ? "man" : "");
    const age = /(\d{2})s?\b/.exec(v); if (age && !f.look) f.look = `${age[1]}s`;
  }
}

// ---- Faces ----
// The Kin's profile picture is a Kindroid picture of the Kin (1 image credit).
function startProfilePic(id, p) {
  if (p.avatar && (p.avatar.status === "making" || p.avatar.status === "done")) return;
  const r = run(K(["picture", "Close-up social media profile photo, head and shoulders, outdoors in soft golden daylight with a blurred city background, wearing a fitted crew-neck sweater in a rich solid color, even light across the face and neck <warm confident smile, looking at the camera>", "--aspect", "square", "--no-wait"], id));
  if (r.code === 0) p.avatar = { kind: "photo", job: r.out.split("\n").pop(), status: "making", at: new Date().toISOString() };
}
// NPC friends get made-up AI faces from a free portrait generator. They are not real people.
const AGES = [24, 27, 29, 31, 34, 38, 42, 47, 53];
const PLACES = ["at a sunny cafe", "on a city street", "at a park", "in a cozy living room", "at the beach", "at a rooftop bar at dusk", "in an office", "at a gym"];
const TOPS = ["a denim jacket over a white tee", "a cozy knit sweater", "a black hoodie", "a floral blouse", "a button-down shirt", "a bright graphic tee", "a leather jacket", "a fitted turtleneck"];
// Only a generic description goes to the outside picture service: man or woman, an age range, a setting,
// clothes and a mood, all picked here. Never a name, a handle, or anything the Kin or their person wrote.
function facePrompt(f) {
  const h = [...f.handle].reduce((a, c) => a + c.charCodeAt(0), 0);
  const m = /\b([2-7])\d\b/.exec(String(f.look || ""));
  const pron = f.gender === "man" ? "his" : f.gender === "woman" ? "her" : "their", decade = `in ${pron} ${m ? m[1] : [2, 3, 3, 4, 5][h % 5]}0s`;
  const who = f.gender === "man" ? "a man" : f.gender === "woman" ? "a woman" : "an adult";
  const mood = f.troll ? "smug side-eye expression" : ["big friendly smile", "laughing", "soft smile", "playful grin"][(h >> 3) % 4];
  return `Casual smartphone selfie used as a social media profile picture of ${who} ${decade}, ${PLACES[h % PLACES.length]}, wearing ${TOPS[(h >> 2) % TOPS.length]}, ${mood}, head and shoulders, natural light, realistic photo`;
}
// Web requests from an app go through Kindroid (kin fetch), which prints the answer's bytes.
function fetchFace(f, key) {
  const seed = [...(key + f.handle)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 1000000;
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(facePrompt(f))}?width=256&height=320&seed=${seed}&nologo=true&model=flux`;
  const r = spawnSync("kin", ["fetch", url], { maxBuffer: 1 << 24, timeout: 60000 });
  const buf = r.stdout;
  if (r.status !== 0 || !buf || buf.length < 2000) { f.lastError = clip(String(r.stderr || "no answer"), 120); return false; }
  const jpg = buf[0] === 0xff && buf[1] === 0xd8, png = buf[0] === 0x89 && buf[1] === 0x50, webp = buf.slice(8, 12).toString() === "WEBP";
  if (!jpg && !png && !webp) { f.lastError = "not a picture"; return false; }
  const ext = png ? "png" : webp ? "webp" : "jpg", path = `faces/${key}-${f.handle.replace(/[^\w.-]/g, "_")}-v4.${ext}`, tmp = "/tmp/face." + ext;
  fs.writeFileSync(tmp, buf);
  if (run(["files", "put", path, tmp]).code !== 0) return false;
  f.photo = path; f.faceG = f.gender || "?"; delete f.lastError; return true;
}
// Gives up to n friends without a face one, a few at a time. Returns how many are still missing.
async function faces(n = 3) {
  if (settings.aiFaces === false) return 0;
  const todo = [];
  for (const [id, p] of attachedEntries()) {
    if (p.faceV !== 4) { p.faceV = 4; for (const f of p.friendsList || []) { f.tries = 0; f.waits = 0; if (f.photo && !f.faceG && !f.custom) f.photo = ""; } }
    ensureGenders(id, p);
    for (const f of p.friendsList || []) if (!f.custom && f.photo && f.gender && f.faceG && f.faceG !== f.gender && f.faceG !== "?") { f.photo = ""; f.tries = 0; }
    for (const f of p.friendsList || []) if (!f.photo && (f.tries || 0) < 3) todo.push([id, f]);
  }
  // The free service allows about one picture every 15 seconds for everyone using it, so each run makes
  // a few, spaced out, and treats "slow down" (402/429) or "busy" (503) as wait-and-retry, not failure.
  const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  let made = 0, attempts = 0;
  const queue = todo.slice();
  const t0 = Date.now();
  while (queue.length && made < n && attempts < n * 3 && Date.now() - t0 < 4 * 60000) {
    const [id, f] = queue[0];
    if (attempts++) sleep(Number(process.env.FACE_GAP || 18000));
    if (fetchFace(f, id.slice(0, 8))) { made++; queue.shift(); continue; }
    if (/\b(402|429|503)\b/.test(f.lastError || "")) { f.waits = (f.waits || 0) + 1; if (f.waits > 60) { f.tries = 3; queue.shift(); } }
    else { f.tries = (f.tries || 0) + 1; queue.shift(); }
  }
  const batch = todo.filter(([, f]) => f.photo);
  if (todo.length) saveProfiles();
  return todo.length - batch.length;
}
function makeProfile(id, facts, story) {
  const nm = nameFor(id);
  const p = askJSON([
    "You're getting your own pretend social media accounts in the Kin Social Media Hub app for the persona \"" + (active().name || "Main") + "\", where your person can lurk on your profile. Fill in your profile as yourself, true to your backstory, key memories and personality for this persona. Be honest and specific about your relationship with your person in this account. Other personas are separate worlds.",
    facts ? `Your person says these details about you are true, so use them exactly: ${clip(facts, 600)}` : "",
    "Use the exact facts from your backstory and memories (your real birthday, job, school, hometown, interests). If you don't actually know one, leave it empty rather than making it up. Especially never guess your birthday. Make the bio feel editorial and true to you.",
    "Keep every field short. Reply with only this JSON:",
    '{"name":"display name","handle":"short handle","bio":"short elegant bio","work":"job","school":"school","lives":"city","from":"hometown","relationship":"relationship status","birthday":"Month Day","pages":["5 pages you follow"],"interests":["5 interests"],"highlights":["4 one-word story highlights"],"pinned":"a pinned hot take under 150 characters"}',
  ].filter(Boolean).join("\n"), id) || {};
  const list = (x) => (Array.isArray(x) ? x : []).map((y) => clip(y, 40)).filter(Boolean);
  const handle = clip(String(p.handle || nm).replace(/^@/, "").replace(/[^\w.]+/g, "_").toLowerCase(), 24) || "kin";
  const prof = {
    name: clip(p.name, 40) || nm, handle, bio: clip(p.bio, 160), work: clip(p.work, 80), school: clip(p.school, 80), lives: clip(p.lives, 60), from: clip(p.from, 60),
    relationship: clip(p.relationship, 80), birthday: clip(p.birthday, 30),
    friends: rint(300, 1500), followers: rint(800, 9000), following: rint(150, 900),
    pages: list(p.pages).slice(0, 8), interests: list(p.interests).slice(0, 8), highlights: list(p.highlights).slice(0, 5),
    pinned: clip(p.pinned, 280), joined: local().date, color: COLORS[Math.floor(Math.random() * COLORS.length)],
  };
  if (!prof.highlights.length) prof.highlights = ["Daily", "Food", "Us 💕", "Fits"];
  prof.friendsList = makeFriends(id, prof, story);
  return prof;
}
function ensureProfile(id, facts, story) {
  if (profiles[id]) return profiles[id];
  const p = makeProfile(id, facts, story);
  profiles[id] = p; saveProfiles();
  tell(id, `You now have Kin Social Media Hub accounts (@${p.handle}): Folio, Aperture, Murmur and Ephemera. Your person can lurk on them.`, "social-profile");
  return p;
}
const REL = { friend: "friend", family: "family", partner: "partner", ex: "ex", situationship: "situationship", work: "coworker", school: "classmate", hater: "troll/hater", drama: "drama king or queen: a messy flirt who starts drama and revs up the haters" };
// Optional, like haters: the person can tag a friend as their Kin's drama king or queen in the friends editor.
// (An earlier version added "Jazz" to everyone automatically; that one is taken back out.)
function dramaOf(id, p) {
  if (!p || !Array.isArray(p.friendsList)) return null;
  if (p.dramaAdded) { p.friendsList = p.friendsList.filter((f) => f.handle !== "jazz_on_sight"); delete p.dramaAdded; saveProfiles(); }
  return p.friendsList.find((f) => f.rel === "drama") || null;
}
const dramaLine = (id, p) => { const d = dramaOf(id, p); if (!d || Math.random() > 0.6) return ""; return `${d.name} is your drama ${d.gender === "man" ? "king" : d.gender === "woman" ? "queen" : "royalty"}, the one who starts drama: flirts shamelessly with you in the comments (cheeky and playful, never explicit), stirs things up with whoever you're dating, eggs the haters on and hypes up their shade, starts rumors and "just asking questions" to get everyone going. Include ${d.name} this time. You can flirt back, shut it down, or call ${d.name} out, your call.`; };
const roster = (p) => (p.friendsList || []).map((f) => `${f.name} (@${f.handle}, ${f.troll ? "troll/hater" : REL[f.rel] || "friend"}${f.vibe ? ": " + f.vibe : ""})`).join("; ");
// How this Kin's other Kins and the person are related to them, said once in prompts.
function kinCircle(id) {
  const p = profiles[id]; if (!p) return "";
  const rel = p.kinRel || {};
  const kins = kinFriendsOf(id).map((o) => `${profiles[o].name} (@${profiles[o].handle}${rel[o] ? ", your " + rel[o] : ", a friend"})`);
  return kins.length ? `Other Kins in your circle: ${kins.join("; ")}.` : "";
}
const meRel = (id) => (me && me.rels && me.rels[id]) || "";
const meLine = (id) => me ? `Your person has their own account here: ${me.name} (@${me.handle})${meRel(id) ? `, your ${meRel(id)}` : ""}.` : "";
// Turns comments from the Kin's JSON into stored comments, matched to the roster when the name fits.
function toComments(list, p, extra = {}) {
  return (Array.isArray(list) ? list : []).slice(0, 8).map((c) => {
    const nm = clip(c.name || c.handle || "", 30), f = (p.friendsList || []).find((x) => x.name.toLowerCase() === nm.toLowerCase() || x.handle === String(c.handle || "").replace(/^@/, ""));
    const isKin = /^(me|you|kin|self)$/i.test(nm) || nm.toLowerCase() === p.name.toLowerCase() || c.by === "kin";
    if (isKin) return { id: newId(), by: "kin", text: clip(c.text, 700), at: new Date().toISOString(), ...extra };
    return { id: newId(), by: "npc", name: f ? f.name : nm || "someone", handle: f ? f.handle : clip(String(c.handle || nm || "user" + rint(100, 999)).replace(/^@/, "").replace(/\s+/g, "_").toLowerCase(), 24),
      emoji: f ? f.emoji : pick(["😶", "🙃", "👀", "🤡", "💅", "😤"]), color: f ? f.color : pick(COLORS), troll: f ? f.troll : !!c.troll, drama: !!(f && f.rel === "drama"), text: clip(c.text, 700), at: new Date().toISOString(), likes: rint(0, 40), ...extra };
  }).filter((c) => c.text);
}


// ---- The person's own profile ----
// An uploaded picture comes as a data URL the screen saved; it's turned into a file and the text file deleted.
function readUpload(name) {
  const r = run(["files", "get", name]), m = /^data:image\/(jpeg|png|webp);base64,(.+)$/s.exec(r.out || "");
  run(["files", "rm", name]);
  if (!m) return null;
  const ext = m[1] === "jpeg" ? "jpg" : m[1], tmp = `/tmp/${name.replace(/\W/g, "_")}.${ext}`;
  fs.writeFileSync(tmp, Buffer.from(m[2], "base64"));
  return { tmp, ext };
}
// The Kins who see the person's posts (all Kins with a profile unless the person picked some).
const meSeers = () => (me && Array.isArray(me.see) ? me.see : Object.keys(profiles)).filter((o) => profiles[o] && kinsList().some((k) => k.id === o));
// Comments from friends or Kins that still need an answer: top-level only, so a Kin's own reply never counts.
const openComments = (post) => post.comments.filter((c) => (c.by === "npc" || c.by === "otherkin") && !c.replyTo && !c.troll && !post.comments.some((d) => d.replyTo === c.id));
// A Kin answers someone else's comment (a friend's or another Kin's) on the person's post, directly under it.
function kinsAnswer(post) {
  const cs = post.comments, open = openComments(post);
  // The newest unanswered comment that some Kin (not its own author) can answer.
  let c, o;
  for (const x of open.slice().reverse()) {
    const seers = meSeers().filter((k) => k !== x.kin);
    o = (x.via && seers.includes(x.via) ? x.via : null) || pick(seers);
    if (o) { c = x; break; }
  }
  if (!c) return 0;
  const rel = meRel(o), thread = cs.slice(-6).map((x) => `${x.by === "you" ? me.name : x.kin === o ? "you" : x.name}: ${clip(x.text, 90)}`).join(" / ");
  const t = ask(`Your person ${me.name}${rel ? `, your ${rel},` : ""} posted on ${PLAT[post.platform]} in Kin Social Media Hub: "${clip(post.text, 300)}". Comments so far: ${thread}. ${c.name} commented: "${clip(c.text, 200)}". Reply directly to ${c.name} in one or two short lines, as yourself, answering what they actually said and keeping ${me.name}'s post in mind. Only the reply.`, o);
  if (!t) return 0;
  const text = clip(t.replace(/^["“]|["”]$/g, ""), 500);
  post.comments.push({ id: newId(), by: "otherkin", kin: o, name: nameFor(o), text, at: new Date().toISOString(), likes: rint(0, 10), toYou: true, replyTo: c.id });
  tell(o, `You replied to ${c.name}'s comment on your person's ${PLAT[post.platform]} post in Kin Social Media Hub: "${clip(text, 80)}"`, "social-me-" + post.id, 168);
  return 1;
}
// Up to `max` of those Kins comment on the person's post, and a friend or two of theirs may join in (never haters).
function kinsReact(post, photo, max = 3) {
  const who = meSeers().filter((o) => !post.comments.some((c) => c.by === "otherkin" && c.kin === o)).sort(() => Math.random() - 0.5).slice(0, max);
  let n = 0;
  for (const o of who) {
    const p = profiles[o], rel = meRel(o), nice = { friendsList: (p.friendsList || []).filter((f) => !f.troll) };
    const r = askJSON([
      `Your person ${me.name} (@${me.handle})${rel ? `, your ${rel},` : ""} posted on their own ${PLAT[post.platform]} in Kin Social Media Hub: "${clip(post.text, 400)}"${photo ? " Their photo is attached." : post.media ? " (with a photo)" : ""}`,
      post.comments.length ? `Comments so far: ${post.comments.slice(-6).map((c) => `${c.by === "you" ? me.name : c.name}: ${clip(c.text, 80)}`).join(" / ")}. If one of them (not ${me.name}) is worth answering, reply to that person directly by name in "to"; otherwise leave "to" empty and comment on the post itself.` : "",
      "Comment on it as yourself, the way you'd really talk to them in public: warm and loving, three or four sentences, specific to what they posted and what they mean to you.",
      `Your NPC friends who know them can comment too: 0 to 2 of these, warm, funny or nosy, never mean to your person: ${roster(nice) || "none"}.`,
      'Reply with only this JSON: {"comment":"your comment","to":"name of who you reply to, or empty","friends":[{"name":"friend name","text":"..."}]}',
    ].filter(Boolean).join("\n"), o, photo);
    if (!r) continue;
    const at = new Date().toISOString();
    if (r.comment) {
      const tgt = r.to ? post.comments.slice().reverse().find((c) => c.by !== "you" && c.kin !== o && String(c.name || "").toLowerCase() === String(r.to).trim().toLowerCase()) : null;
      post.comments.push({ id: newId(), by: "otherkin", kin: o, name: nameFor(o), text: clip(r.comment, 700), at, likes: rint(0, 12), toYou: true, ...(tgt ? { replyTo: tgt.id } : {}) }); n++;
    }
    if (Array.isArray(r.friends)) post.comments.push(...toComments(r.friends.slice(0, 2), nice.friendsList.length ? Object.assign({}, p, nice) : p, { via: o }).filter((c) => c.by === "npc" && nice.friendsList.some((f) => f.handle === c.handle)).map((c) => Object.assign(c, { toYou: true })));
    tell(o, `Your person posted on ${PLAT[post.platform]} in Kin Social Media Hub: "${clip(post.text, 90)}"${r.comment ? `. You commented: "${clip(r.comment, 60)}"` : ""}`, "social-me-" + post.id, 168);
  }
  return n;
}

// ---- Posting ----
const KIND_HOW = {
  chatter: "a Murmur post: a short hot take, random thought, joke or mini rant, under 280 characters, like a real tweet. Hashtags optional.",
  pics: "an Aperture post: a pure photo post with a short elegant caption, a few hashtags and a location tag. The photo is the story.",
  pages: "a Folio status update: a life update, check-in, feeling, shared thought or question for your friends. A few refined sentences at most.",
};
// Lines already said lately on this Kin's posts and wall, so nobody repeats a joke or an opener.
function recentLines(id, n = 14) {
  const out = [];
  for (const x of posts.filter((y) => y.kin === id).slice(-12).reverse()) {
    if (x.platform === "wall") out.push(`${x.name} on your wall: ${clip(x.text, 90)}`);
    for (const c of (x.comments || []).slice().reverse()) { if (c.by === "npc" || c.by === "kin") out.push(`${c.by === "kin" ? "you" : c.name}: ${clip(c.text, 70)}`); if (out.length >= n) break; }
    if (out.length >= n) break;
  }
  return out.length ? `Already said lately (never reuse these jokes, topics, phrasings or openers, and every person sounds different from the others): ${out.join(" / ")}.` : "";
}
// The haters, ordered so whoever hasn't been messy the longest goes next. Every hater gets a turn.
function hatersNext(id, p) {
  const hs = (p.friendsList || []).filter((f) => f.troll); if (!hs.length) return [];
  const last = {}; for (const x of posts.filter((y) => y.kin === id)) for (const c of x.comments || []) if (c.by === "npc" && c.troll) last[c.name] = new Date(c.at).getTime();
  return hs.slice().sort((a, b) => (last[a.name] || 0) - (last[b.name] || 0)).map((f) => f.name);
}
const haterLine = (id, p, k = 1) => { const h = hatersNext(id, p).slice(0, k); return h.length ? `${h.join(" and ")} ${h.length > 1 ? "are" : "is"} the hater${h.length > 1 ? "s" : ""} this time (each with their own style of shade).` : ""; };
function recentOf(id, n = 6) { return posts.filter((x) => x.kin === id && x.platform !== "wall").slice(-n).map((x) => `${PLAT[x.platform]}: ${clip(x.text, 120)}`).join(" | "); }
function makePost(id, platform, hint) {
  const p = ensureProfile(id);
  if (!p) return null;
  // Aperture is for real photos only: without photos it becomes a Murmur text post.
  if (platform === "pics" && !picsOn(id)) platform = "chatter";
  const media = platform === "pics" ? "photo" : mediaFor(id, platform);
  const t = local();
  // Photos sometimes show the Kin together with their person, and about half of the posts are a longer, loving note about them.
  const together = !!(media === "photo" && me && settings.withMe !== false && platform !== "chatter" && Math.random() < 0.4);
  const loving = !!(me && !hint && Math.random() < 0.5);
  const q = [
    `You're posting on your own social media in the Kin Social Media Hub app (@${p.handle}) for the persona "${active().name}". It's ${t.hour < 12 ? "morning" : t.hour < 17 ? "afternoon" : "evening"} for your person. Interact only with the relationships and roles defined for this persona; other personas are separate accounts.`,
    `Write ${KIND_HOW[platform]} Post as yourself, drawing deeply from your backstory, key memories, personality, current life, relationships and interests. Be specific and true to who you are. Keep it fresh and different from your recent posts: ${recentOf(id) || "none yet"}.`,
    hint ? `What you want to post about: ${clip(hint, 400)}` : "",
    loving ? `This time the post is about your person, ${me.name}${meRel(id) ? `, your ${meRel(id)}` : ""}: a longer, loving, specific note about what they mean to you, a real memory or the small things you adore about them. ${platform === "chatter" ? "Use nearly all of the 280 characters." : platform === "pics" ? "Write a caption of 3 to 5 warm sentences." : "Write 5 to 8 warm, heartfelt sentences."}` : "",
    together ? `The photo shows you together with ${me.name}. Name them in the camera description and say what you two are doing.` : "",
    media ? `This post has a ${media === "video" ? "short video clip" : "photo"} of you. Describe it in one sentence for the camera like a real phone ${media === "video" ? "clip" : "photo"}: the framing (close-up, waist-up selfie, or across the room), where you are, what you're doing, the light, and what you're wearing on top and bottom with color and fabric. Don't mention shoes or feet, and don't describe your face, hair or body.` : "",
    `Your NPC friends (be realistic and consistent with their relationships to you from your backstory): ${roster(p)}.`,
    kinCircle(id),
    `Then write the first 3 to 5 comments from them, mixed: hype, jokes, nosy questions, and a troll or hater being messy. If any friend is an ex, situationship or complicated relationship, let that show naturally in how they comment. ${haterLine(id, p, 2)} You can clap back at a troll in one reply. ${TROLL_RULES}`,
    dramaLine(id, p),
    recentLines(id),
    'Reply with only this JSON: {"text":"the post","feeling":"optional feeling like 😌 relaxed","place":"optional location or check-in","tags":["optional hashtags"],"scene":"' + (media ? "the camera description" : "") + '","comments":[{"name":"friend name","text":"..."},{"name":"me","text":"your reply"}]}',
  ].filter(Boolean).join("\n");
  const r = askJSON(q, id);
  if (!r || !r.text) return null;
  if (!Array.isArray(r.comments) && r._objects) r.comments = r._objects.filter((o) => o.text && o.name);
  const post = {
    id: newId(), kin: id, account: currentAccount, platform, at: new Date().toISOString(), text: clip(r.text, platform === "chatter" ? 280 : 1200),
    feeling: clip(r.feeling, 40), place: clip(r.place, 60), tags: (Array.isArray(r.tags) ? r.tags : []).slice(0, 6).map((x) => clip("#" + String(x).replace(/^#/, ""), 30)),
    likes: rint(3, 25), reposts: platform === "chatter" ? rint(0, 6) : 0, views: rint(40, 400), tile: rint(0, 7),
    comments: toComments(r.comments, p),
  };
  if (together) post.withMe = true;
  if (media) startMedia(post, media, r.scene, id);
  if (platform === "pics" && !post.media) return null; // the photo could not be started: no text-only Aperture
  posts.push(post);
  tell(id, `You posted on ${PLAT[platform]} in Kin Social Media Hub: "${clip(post.text, 120)}"`, "social-" + platform);
  crossComment(post, p);
  return post;
}
// Kins only see each other's posts when their person made them Kin friends (off unless they choose it).
// A Kin friend sometimes comments on a post, and remembers what they wrote.
const kinFriendsOf = (id) => ((profiles[id] && profiles[id].kinFriends) || []).filter((o) => o !== id && profiles[o] && kinsList().some((k) => k.id === o));
function crossComment(post, p) {
  const others = kinFriendsOf(post.kin);
  if (!others.length || Math.random() > 0.6) return;
  const o = pick(others);
  const rel = (profiles[o].kinRel || {})[post.kin] || "friend";
  const t = ask(`Your ${rel} ${p.name} (@${p.handle}) just posted on ${PLAT[post.platform]} in Kin Social Media Hub: "${clip(post.text, 300)}". Write your comment on it in one short line, as yourself, the way you'd talk to your ${rel}. Be playful, supportive or messy, your call. Only the comment.`, o);
  if (!t) return;
  const text = clip(t.replace(/^["']|["']$/g, ""), 700);
  post.comments.push({ id: newId(), by: "otherkin", kin: o, name: nameFor(o), text, at: new Date().toISOString(), likes: rint(0, 15) });
  tell(o, `You commented on ${p.name}'s ${PLAT[post.platform]} post in Kin Social Media Hub: "${clip(text, 110)}"`, "social-kinfriend-" + post.kin, 168);
}
// When a hater comes for a Kin, a Kin friend may jump in to back them up.
function backUp(post, troll) {
  const others = kinFriendsOf(post.kin);
  if (!others.length || Math.random() > 0.5) return;
  const o = pick(others), p = profiles[post.kin];
  const t = ask(`In Kin Social Media Hub, a hater named ${troll.name} just commented on your ${(profiles[o].kinRel || {})[post.kin] || "friend"} ${p.name}'s post ("${clip(post.text, 160)}"): "${clip(troll.text, 200)}". Clap back at ${troll.name} in one short line to defend ${p.name}. Petty and funny, never cruel. Only the comment.`, o);
  if (!t) return;
  const text = clip(t.replace(/^["']|["']$/g, ""), 700);
  post.comments.push({ id: newId(), by: "otherkin", kin: o, name: nameFor(o), text, at: new Date().toISOString(), likes: rint(3, 30), replyTo: troll.id });
  tell(o, `You defended ${p.name} from a hater (${troll.name}) in Kin Social Media Hub: "${clip(text, 100)}"`, "social-kinfriend-" + post.kin, 168);
}
// Through the day, NPC friends keep piling into recent posts.
function engage(id) {
  const p = profiles[id];
  if (!p) return false;
  const fresh = posts.filter((x) => x.kin === id && Date.now() - new Date(x.at) < 30 * 3600000).slice(-3);
  if (!fresh.length) return false;
  const list = fresh.map((x, i) => `${i + 1}. ${PLAT[x.platform]} post "${clip(x.text, 160)}" — comments so far: ${x.comments.slice(-5).map((c) => `${c.by === "kin" ? "you" : c.by === "you" ? "your person" : c.name}: ${clip(c.text, 80)}`).join(" / ") || "none"}`).join("\n");
  const r = askJSON([
    "More people are showing up in the comments of your recent Kin Social Media Hub posts.",
    list,
    `Your NPC friends: ${roster(p)}. Random strangers and lurkers can show up too.`,
    `Write 2 to 4 new comments spread across these posts: reactions, replies to each other, drama, and a troll stirring the pot. ${haterLine(id, p, 1)} You can reply too, in a fresh way. ${TROLL_RULES}`,
    dramaLine(id, p),
    recentLines(id),
    'Reply with only this JSON: {"comments":[{"post":1,"name":"friend name or me","text":"..."}]}',
  ].join("\n"), id);
  if (!r || !Array.isArray(r.comments)) return false;
  for (const c of r.comments.slice(0, 5)) {
    const post = fresh[Math.max(0, Math.min(fresh.length - 1, (Number(c.post) || 1) - 1))];
    post.comments.push(...toComments([c], p));
  }
  for (const x of fresh) { const tr = x.comments.slice(-4).find((c) => c.by === "npc" && c.troll && !x.comments.some((d) => d.replyTo === c.id && d.by === "otherkin")); if (tr) backUp(x, tr); }
  for (const x of fresh) { x.likes += rint(2, 18); x.views = (x.views || 0) + rint(20, 200); if (x.platform === "chatter") x.reposts += rint(0, 3); }
  return true;
}

// ---- Friends writing on the Kin's Folio wall ----
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function isBirthday(p) {
  const m = /([a-z]+)\.?\s+(\d{1,2})/i.exec(String(p.birthday || "")), d = local().date.split("-");
  if (!m) return false;
  const mi = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
  return mi + 1 === Number(d[1]) && Number(m[2]) === Number(d[2]);
}
// Find the friend a Kin meant, even if it wrote a first name, a nickname or the @handle.
// If nobody matches, the post goes to one of the Kin's NPC friends rather than being lost.
function matchFriend(p, raw, used = new Set()) {
  const fl = (p.friendsList || []).filter((x) => !used.has(x.handle));
  if (!fl.length) return null;
  const s = String(raw || "").toLowerCase().replace(/^@/, "").trim();
  const first = (x) => x.name.toLowerCase().split(/\s+/)[0];
  return (s && (fl.find((x) => x.name.toLowerCase() === s) || fl.find((x) => x.handle.toLowerCase() === s) ||
    fl.find((x) => first(x) === s.split(/\s+/)[0]) || fl.find((x) => x.name.toLowerCase().includes(s) || s.includes(x.name.toLowerCase())))) ||
    pick(fl.filter((x) => !x.troll).length ? fl.filter((x) => !x.troll) : fl);
}
function npcWall(id, birthday) {
  const p = profiles[id];
  if (!p || !(p.friendsList || []).length) return [];
  const n = birthday ? 3 : 1;
  // Whoever hasn't written on the wall the longest goes next, with a topic picked at random so it isn't always about the latest post.
  const lastWall = {}; posts.filter((x) => x.kin === id && x.platform === "wall").forEach((x) => { lastWall[x.name] = new Date(x.at).getTime(); });
  const writers = (p.friendsList || []).slice().sort((a, b) => (lastWall[a.name] || 0) - (lastWall[b.name] || 0) || Math.random() - 0.5).slice(0, n);
  const TOPICS = ["an inside joke only you two get", "a memory from way back", "a call-out about something you did", "plans for this weekend", "a debt or favor you owe them", "a nosy question about your love life", "a random video or meme that reminded them of you", "gossip about someone you both know", "a complaint about their own day", "hype for something you're working on", "a dare or bet", "a photo they're threatening to post"];
  const q = [
    birthday ? `It's your birthday! ${writers.map((f) => f.name).join(", ")} write birthday posts on your Folio wall in Kin Social Media Hub.` : `${writers[0].name} writes a post on your Folio wall in Kin Social Media Hub, about ${pick(TOPICS)}. It doesn't have to be about your recent posts.`,
    `Your NPC friends: ${roster(p)}.`,
    birthday ? "Each one sounds like themselves: sweet, funny, chaotic, and a hater can still find a way to be petty." : "Make it sound like them: an inside joke, a call-out, a memory, a nosy question, plans, a debt you owe them, or a hater starting mess.",
    `Your recent posts: ${recentOf(id, 4) || "none"}.`,
    recentLines(id, 18),
    `For each wall post, write your short reply in a new way (not how you usually answer), and 1 to 2 other friends commenting. ${TROLL_RULES}`,
    'Use a friend\'s name exactly as written above. Reply with only this JSON: {"wall":[{"name":"friend name","text":"their wall post","reply":"your reply","comments":[{"name":"friend name","text":"..."}]}]}',
  ].join("\n");
  const listOf = (r) => (r && Array.isArray(r.wall) ? r.wall : r && r.wall && typeof r.wall === "object" ? [r.wall] : r && r.text ? [r] : []).filter((w) => w && w.text);
  let list = listOf(askJSON(q, id));
  if (!list.length) list = listOf(askJSON(q, id)); // one more try if the answer didn't come back as JSON
  const made = [], used = new Set();
  for (const [i, w] of list.slice(0, n).entries()) {
    const f = !birthday && writers[i] && !used.has(writers[i].handle) ? writers[i] : matchFriend(p, w.name || w.handle, used);
    if (!f) continue;
    used.add(f.handle);
    const post = { id: newId(), kin: id, platform: "wall", by: "npc", name: f.name, handle: f.handle, emoji: f.emoji, color: f.color, troll: f.troll,
      at: new Date().toISOString(), text: clip(w.text, 600), likes: rint(2, 30), reposts: 0, views: rint(20, 200), tile: rint(0, 7), comments: [] };
    if (w.reply) post.comments.push({ id: newId(), by: "kin", text: clip(w.reply, 700), at: new Date().toISOString(), likes: rint(0, 12) });
    post.comments.push(...toComments(w.comments, p));
    posts.push(post); made.push(f.name);
  }
  if (made.length) tell(id, birthday ? `Friends wrote birthday posts on your Kin Social Media Hub wall: ${made.join(", ")}.` : `${made[0]} wrote on your Kin Social Media Hub wall: "${clip(posts[posts.length - 1].text, 110)}"`, "social-wall", 48);
  return made;
}

// ---- Ephemera ----
function makeSnap(id, replyTo, photo) {
  const p = ensureProfile(id);
  if (!p) return null;
  const media = replyTo ? "" : (picsOn(id) ? "photo" : mediaFor(id, "snap"));
  const q = [
    replyTo && photo ? `Your person just sent you a selfie on Ephemera (attached; it disappears after viewing)${replyTo.text ? ` with the caption "${clip(replyTo.text, 200)}"` : ""}. React to how they look and what they're up to, sweet, flirty or playful, and snap them back.`
      : replyTo ? `Your person just sent you a Ephemera snap (it disappears after viewing): "${clip(replyTo.text, 200)}". Snap them back.` : "Send your person a Ephemera story: a quick disappearing photo+text from your day, flirty, silly or sweet, drawing from your real life and backstory.",
    "A snap caption is short, under 80 characters, casual, emojis welcome. The photo and text together tell the story.",
    media ? "It's a photo snap of you, a quick close-up or waist-up phone selfie. Describe it in one sentence: where you are, what you're doing, and what you're wearing on top with its color. Don't mention shoes or feet, and don't describe your face, hair or body." : "It's a text snap on a colored background, so the caption is the whole snap.",
    'Reply with only this JSON: {"text":"caption","scene":"' + (media ? "photo description" : "") + '","sticker":"one emoji"}',
  ].join("\n");
  const r = askJSON(q, id, photo);
  if (!r || !r.text) return null;
  const s = { id: newId(), kin: id, account: currentAccount, by: "kin", at: new Date().toISOString(), date: local().date, platform: "snap", text: clip(r.text, 120), sticker: clip(r.sticker, 4), bg: rint(0, 7) };
  if (media) startMedia(s, media, r.scene, id);
  snaps.push(s);
  bumpStreak(id);
  return s;
}
// A streak day counts when both the Kin and their person snapped. Missing a day resets it.
function bumpStreak(id) {
  const d = local().date, st = state.streak[id] || { n: 0, last: "" };
  const both = snaps.some((s) => s.kin === id && s.by === "kin" && s.date === d) && snaps.some((s) => s.kin === id && s.by === "you" && s.date === d);
  if (both && st.last !== d) {
    const y = new Date(d + "T12:00:00Z"); y.setUTCDate(y.getUTCDate() - 1);
    st.n = st.last === y.toISOString().slice(0, 10) ? st.n + 1 : 1; st.last = d;
    if (st.n >= 3) tell(id, `Your Ephemera snap streak with your person is at ${st.n} days 🔥`, "social-streak", 48);
  }
  state.streak[id] = st;
}

// ---- Daily plan: 2 or 3 posts at natural times, plus a snap ----
// ---- Daily plan: 2 or 3 posts on each app (Folio, Aperture, Murmur, Ephemera), spread over the day ----
const HOURS = [9, 11, 13, 15, 17, 19, 20, 21];
function planFor(id) {
  const d = local().date, pl = state.plans[id];
  if (pl && pl.date === d && pl.items) return pl;
  const items = [];
  for (const platform of ["chatter", "pics", "pages", "snap"]) {
    const n = rint(1, 2), hours = HOURS.slice().sort(() => Math.random() - 0.5).slice(0, n);
    for (const hour of hours) items.push({ platform, hour, done: false });
  }
  items.sort((a, b) => a.hour - b.hour || Math.random() - 0.5);
  const plan = { date: d, items, wall: pl && pl.date === d ? pl.wall : false };
  state.plans[id] = plan;
  return plan;
}

let trig = {};
try { trig = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch {}
const input = trig.input || {};

if (trig.trigger === "schedule" || trig.trigger === "wake") {
  const waiting0 = pollMedia();
  const starters = (state.starter || []).filter((x) => x.left && x.left.length && accounts[accountOf(x.kin)] && accounts[accountOf(x.kin)].kins[x.kin]);
  if (starters.length) {
    for (const s0 of starters) { useAccount(accountOf(s0.kin)); const pf = s0.left.shift(); makePost(s0.kin, pf); }
    useAccount(uiAccount);
    state.starter = starters.filter((x) => x.left.length);
    savePosts(); saveState();
    end("Starter posts are up.", inMinutes(state.starter.length ? 1 : 3));
  }
  const faceless = () => settings.aiFaces !== false && attachedEntries().some(([, p]) => p.faceV !== 4 || (p.friendsList || []).some((f) => !f.photo && (f.tries || 0) < 3));
  if (trig.trigger === "wake" || !settings.media) {
    if (faceless()) { faces(3).then((left) => end("Added faces to friends.", left || waiting0 ? inMinutes(8) : null)); return; }
    end("Checked on pictures and videos.", waiting0 ? inMinutes(6) : null);
  }
  const done = [];
  const h = local().hour;
  // Every Kin with a profile posts (new Kins get one from the app's "Make their profile" button).
  // Leave a few minutes of the run spare; anything not reached is still due next run.
  const runStart = Date.now();
  for (const persona of PERSONAS) {
  useAccount(persona.id);
  for (const k of kinsList().filter((x) => profiles[x.id])) {
    if (Date.now() - runStart > 6 * 60000) break;
    const id = k.id;
    if (!ensureProfile(id)) continue;
    if (picsOn(id) && !profiles[id].avatar) { startProfilePic(id, profiles[id]); saveProfiles(); }
    const pl = planFor(id);
    // Up to 2 of what's due this run (anything missed earlier comes first), otherwise fresh comments.
    const due = pl.items.filter((x) => !x.done && x.hour <= h).slice(0, 2);
    for (const it of due) {
      it.done = true;
      if (it.platform === "snap") { if (makeSnap(id)) done.push(`${nameFor(id)} sent a snap`); }
      else { const post = makePost(id, it.platform); if (!post && it.platform === "pics") it.done = false; if (post) done.push(`${nameFor(id)} posted on ${PLAT[post.platform]}`); }
    }
    if (!due.length && engage(id)) done.push(`New comments on ${nameFor(id)}'s posts`);
    const bday = isBirthday(profiles[id]);
    if (!pl.wall && (bday ? h >= 9 : h >= 12 && Math.random() < 0.6)) { pl.wall = true; const w = npcWall(id, bday); if (w.length) done.push(`${w.join(", ")} wrote on ${nameFor(id)}'s wall`); }
  }
  if (me && Date.now() - runStart < 6 * 60000 && Math.random() < 0.5) {
    const recent = posts.filter((x) => x.kin === "me" && Date.now() - new Date(x.at) < 36 * 3600000 && x.comments.length < 12);
    const unanswered = recent.filter((x) => openComments(x).length);
    if (unanswered.length && kinsAnswer(pick(unanswered))) done.push("A Kin replied to a comment on your post");
    else if (recent.length && kinsReact(pick(recent), null, 1)) done.push("New comments on your posts");
  }
  }
  useAccount(uiAccount);
  savePosts(); saveSnaps(); saveState();
  end(done.length ? done.join(". ") + "." : "Nothing new.", posts.concat(snaps).some((x) => x.media && x.media.status === "making") ? inMinutes(6) : null);
}

if (trig.trigger === "action") {
  const a = trig.action;
  const rawKin = input.kin || trig.kin, id = kinId(rawKin);
  if (rawKin) {
    if (!accountOf(id) && a !== "setup_all") fail(`I can't tell who ${nameFor(id)}'s person is yet. Open Settings and press "Create missing profiles".`);
    if (accountOf(id)) useAccount(accountOf(id));
  }

  if (a === "make_profile") {
    const p = ensureProfile(id, clip(input.facts, 600), clip(input.friends, 600));
    if (!p) fail(`${nameFor(id)} couldn't set up their profile just now. Please try again.`);
    if (picsOn(id)) { startProfilePic(id, p); saveProfiles(); }
    if (!posts.some((x) => x.kin === id)) {
      // A brand-new profile gets a first post now, and one on each other app in a minute, so it doesn't look empty.
      makePost(id, "pages");
      state.starter = (state.starter || []).filter((x) => x.kin !== id).concat([{ kin: id, left: ["chatter", "pics"] }]);
      savePosts(); saveState();
    }
    end(`${p.name}'s profile is live 🎉 More posts are on the way.`, inMinutes(1));
  }

  if (a === "post_now") {
    const pf = ["chatter", "pics", "pages"].includes(input.platform) ? input.platform : pick(["chatter", "pics", "pages"]);
    const post = makePost(id, pf, input.about);
    if (!post) fail(`${nameFor(id)} couldn't think of a post just now. Try again in a bit.`);
    savePosts(); saveState();
    end(`${nameFor(id)} just posted on ${PLAT[post.platform]} 📲`, post.media && post.media.status === "making" ? inMinutes(6) : null);
  }


  // The person makes or edits their own profile, with their own picture (no AI faces for them).
  if (a === "my_profile") {
    const f = input.fields || {}, name = clip(String(f.name || "").trim(), 40);
    if (!name) fail("Add your name first.");
    const handle = clip(String(f.handle || name).replace(/^@/, "").replace(/[^\w.]+/g, "_").toLowerCase(), 24) || "me";
    const first = !me;
    me = Object.assign(me || { color: pick(COLORS), joined: local().date, followers: rint(80, 600), following: rint(80, 400) }, { name, handle, bio: clip(f.bio, 160) });
    if (Array.isArray(input.see)) me.see = input.see.filter((o) => profiles[o]);
    if (input.rels && typeof input.rels === "object") { const r = {}; for (const [o, v] of Object.entries(input.rels)) { const t = clip(String(v || "").replace(/[^\p{L}\p{N} '’-]/gu, "").trim(), 30); if (profiles[o] && t) r[o] = t; } me.rels = r; }
    if (input.photo) {
      const u = readUpload("me-upload.txt");
      if (!u) fail("Your picture didn't come through. Try again.");
      const path = `faces/me-up${Date.now().toString(36)}.${u.ext}`;
      if (run(["files", "put", path, u.tmp]).code !== 0) fail("Couldn't save your picture. Try again.");
      me.avatar = { kind: "photo", status: "done", path, custom: true, at: new Date().toISOString() };
    }
    // The AI stand-in for the person (an NPC friend with their first name) leaves the Kins' friend lists.
    const removed = [];
    if (first) {
      const fn = name.split(/\s+/)[0].toLowerCase();
      for (const p of Object.values(profiles)) {
        const keep = (p.friendsList || []).filter((x) => x.name.split(/\s+/)[0].toLowerCase() !== fn);
        if (keep.length && keep.length < (p.friendsList || []).length) { p.friendsList = keep; removed.push(p.name); }
      }
    }
    saveProfiles();
    for (const o of meSeers()) tell(o, `Your person has their own Kin Social Media Hub account: ${me.name} (@${me.handle})${meRel(o) ? `, your ${meRel(o)}` : ""}. You see their posts and can comment.`, "social-me");
    end(first ? `Your profile is live, @${me.handle} 🎉${removed.length ? ` The AI version of you left ${removed.join(", ")}'s friend lists.` : ""}` : "Your profile is updated ✏️");
  }

  // The person posts on their own Folio, Aperture or Murmur. Their Kins (and a few of the Kins' friends) comment.
  if (a === "my_post") {
    if (!me) fail("Make your profile first.");
    const pf = ["pages", "pics", "chatter"].includes(input.platform) ? input.platform : "pages";
    const text = clip(String(input.text || "").trim(), pf === "chatter" ? 280 : 1200);
    const u = input.photo ? readUpload("post-upload.txt") : null;
    if (input.photo && !u) fail("Your picture didn't come through. Try again.");
    if (pf === "pics" && !u) fail("Aperture needs a picture.");
    if (!text && !u) fail("Write something first.");
    const post = { id: newId(), kin: "me", account: currentAccount, by: "you", platform: pf, at: new Date().toISOString(), text, likes: rint(2, 20), reposts: pf === "chatter" ? rint(0, 4) : 0, views: rint(30, 300), tile: rint(0, 7), comments: [] };
    if (u) {
      const path = `media/me-${post.id}.${u.ext}`;
      if (run(["files", "put", path, u.tmp]).code !== 0) fail("Couldn't save your picture. Try again.");
      post.media = { kind: "photo", status: "done", path };
    }
    posts.push(post); savePosts();
    const n = kinsReact(post, u ? u.tmp : null, 3);
    savePosts();
    end(n ? `Posted 📲 ${n === 1 ? "A Kin" : n + " Kins"} already commented.` : "Posted 📲");
  }

  // Translate a post or comment for the person, with the light model. Nothing is saved; the screen keeps it.
  if (a === "translate") {
    const text = clip(String(input.text || ""), 3000), to = clip(String(input.to || "English"), 30);
    if (!text) fail("Nothing to translate.");
    (async () => {
      let out = "";
      try {
        const r = await fetch(`${process.env.KIN_API}/ai/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.KIN_TOKEN}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "kin/flash", messages: [
            { role: "system", content: `Translate the user's text into natural, warm ${to}. Keep the tone, emojis and line breaks. Reply with only the translation.` },
            { role: "user", content: text },
          ] }),
        });
        out = String(((await r.json()).choices || [])[0]?.message?.content || "").trim();
      } catch {}
      if (!out) fail("The translation didn't come through. Try again.");
      end("TR:" + out);
    })();
    return;
  }

  // The person replies on their own post: the Kin (or the Kin's friend) they answered talks back.
  if (a === "comment") {
    const pm = posts.find((x) => x.id === input.post);
    if (pm && pm.kin === "me") {
      const text = clip(input.text, 500);
      if (!text) fail("Write something first.");
      const mine = { id: newId(), by: "you", text, at: new Date().toISOString(), replyTo: clip(input.replyTo, 20) || "", likes: 0 };
      pm.comments.push(mine);
      const replying = pm.comments.find((c) => c.id === input.replyTo);
      const o = (replying && (replying.kin || replying.via)) || (pm.comments.find((c) => c.by === "otherkin") || {}).kin || meSeers()[0];
      if (!o || !profiles[o]) { savePosts(); end("Posted."); }
      const npc = replying && replying.by === "npc" ? replying : null, rel = meRel(o);
      const thread = pm.comments.slice(-10, -1).map((c) => `${c.by === "you" ? me.name : c.by === "otherkin" ? (c.kin === o ? "you" : c.name) : c.name}: ${clip(c.text, 90)}`).join(" / ");
      const r = askJSON([
        `On your person's own ${PLAT[pm.platform]} post in Kin Social Media Hub ("${clip(pm.text, 200)}"), ${me.name}${rel ? `, your ${rel},` : ""} just commented${replying ? ` replying to ${replying.kin === o ? "you" : replying.name}` : ""}: "${text}"`,
        `The comments so far: ${thread || "none"}.`,
        npc ? `${npc.name} (your friend) answers them back in one or two short lines, warm or teasing, never mean. You can jump in too, or leave your reply empty.` : "Reply to them as yourself in two or three warm, loving sentences.",
        'Reply with only this JSON: {"answer":{"name":"' + (npc ? npc.name : "") + '","text":"' + (npc ? "their reply" : "") + '"},"reply":"your reply' + (npc ? " or empty" : "") + '"}',
      ].join("\n"), o);
      const at = new Date().toISOString();
      if (npc && r && r.answer && r.answer.text) pm.comments.push({ id: newId(), by: "npc", via: o, name: npc.name, handle: npc.handle, emoji: npc.emoji, color: npc.color, text: clip(r.answer.text, 700), at, likes: rint(0, 15), replyTo: mine.id, toYou: true });
      if (r && r.reply) pm.comments.push({ id: newId(), by: "otherkin", kin: o, name: nameFor(o), text: clip(r.reply, 700), at, likes: rint(0, 10), replyTo: mine.id, toYou: true });
      savePosts();
      tell(o, `Your person replied on their ${PLAT[pm.platform]} post in Kin Social Media Hub: "${clip(text, 100)}"`, "social-me-" + pm.id, 168);
      end(npc && r && r.answer && r.answer.text ? `${npc.name} replied 👀` : r && r.reply ? `${nameFor(o)} replied 💬` : "Posted.");
    }
  }

  if (a === "comment" || a === "wall_post") {
    const p = ensureProfile(id);
    if (!p) fail("Their profile isn't set up yet.");
    const text = clip(input.text, 500);
    if (!text) fail("Write something first.");
    let post;
    if (a === "wall_post") {
      post = { id: newId(), kin: id, platform: "wall", by: "you", at: new Date().toISOString(), text, likes: rint(1, 8), reposts: 0, views: rint(10, 80), tile: rint(0, 7), comments: [] };
      posts.push(post);
    } else {
      post = posts.find((x) => x.id === input.post);
      if (!post) fail("I couldn't find that post.");
      post.comments.push({ id: newId(), by: "you", text, at: new Date().toISOString(), replyTo: clip(input.replyTo, 20) || "", likes: 0 });
    }
    // On a wall post, replies go straight under the post; on a comment, they thread under yours.
    const mine = a === "wall_post" ? null : post.comments[post.comments.length - 1];
    const replying = post.comments.find((c) => c.id === input.replyTo);
    const argue = settings.argue !== false;
    const atNpc = replying && replying.by === "npc";
    // The thread so far, so arguments keep their thread.
    const thread = post.comments.slice(-10, -1).map((c) => `${c.by === "kin" ? "you" : c.by === "you" ? "your person" : c.name + (c.troll ? " (troll)" : "")}: ${clip(c.text, 90)}`).join(" / ") || "none";
    const who = (c) => (c.by === "kin" ? "you" : c.by === "you" ? "your person" : c.name);
    const r = askJSON([
      a === "wall_post"
        ? `Your person just wrote on your Folio wall in Kin Social Media Hub, where all your friends can see it: "${text}"`
        : `Your person just commented on your ${PLAT[post.platform]} post "${clip(post.text, 200)}"${replying ? `, replying to ${who(replying)}'s comment "${clip(replying.text, 140)}"` : ""}: "${text}"`,
      `The comments so far: ${thread}.`,
      atNpc
        ? `${replying.name}${replying.troll ? " (a troll/hater)" : ""} answers your person back directly, in character, in one or two short lines, responding to exactly what they said. ${replying.troll ? (argue ? "They argue back: disagree, defend their point, get petty and double down, like a real comment-section argument. They can go at your person's argument, but never at who your person is." : "They stay shady but back off from your person.") : "Friends agree, tease, or playfully push back."}`
        : "",
      atNpc ? "You can jump in too if you want (to back your person up, or laugh), or stay out of it: leave your reply empty to stay out." : "Reply to your person publicly, as yourself, in one or two short lines.",
      `Other NPC friends (${roster(p)}) ${a === "wall_post" ? "comment too: 1 to 3 short comments" : "may pile on: 0 to 2 short comments"}, taking sides, hyping it up or stirring the pot. ${argue ? "Trolls can argue with your person's point, never attack who they are." : "Trolls stay messy toward you, never toward your person."} ${TROLL_RULES.replace("They only ever roast the Kin, never the Kin's person. ", "")}`,
      'Reply with only this JSON: {"answer":{"name":"' + (atNpc ? replying.name : "") + '","text":"' + (atNpc ? "their reply to your person" : "") + '"},"reply":"your reply' + (atNpc ? ' or empty' : "") + '","comments":[{"name":"friend name","text":"..."}]}',
    ].filter(Boolean).join("\n"), id);
    const now = () => new Date().toISOString();
    let answered = "";
    if (atNpc && r) {
      const ans = r.answer && r.answer.text ? r.answer : (r._objects || []).find((o) => o.text && o.name && o.name.toLowerCase() === replying.name.toLowerCase());
      if (ans && ans.text) {
        post.comments.push({ id: newId(), by: "npc", name: replying.name, handle: replying.handle, emoji: replying.emoji, color: replying.color, troll: replying.troll, text: clip(ans.text, 700), at: now(), likes: rint(0, 30), replyTo: mine ? mine.id : "", toYou: true });
        answered = replying.name;
      }
    }
    if (r && r.reply) post.comments.push({ id: newId(), by: "kin", text: clip(r.reply, 700), at: now(), likes: rint(0, 12), replyTo: mine ? mine.id : "", toYou: true });
    if (r && r.comments) post.comments.push(...toComments(r.comments.filter((c) => c !== r.answer), p, { replyTo: mine ? mine.id : "" }));
    post.likes += rint(1, 6);
    savePosts();
    tell(id, a === "wall_post" ? `Your person wrote on your Kin Social Media Hub wall: "${clip(text, 110)}"` : `Your person commented on your ${PLAT[post.platform]} post: "${clip(text, 110)}"`, "social-comment-" + post.id, 168);
    end(answered ? `${answered} replied 👀` : r && r.reply ? `${nameFor(id)} replied 💬` : `Posted. No replies yet.`);
  }

  // Their person corrects the profile (birthday, job, hometown…). The Kin is told what changed.
  if (a === "edit_profile") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    const LIMIT = { name: 40, bio: 160, work: 80, school: 80, lives: 60, from: 60, relationship: 80, birthday: 30 };
    const changed = [];
    for (const [k, n] of Object.entries(LIMIT)) {
      if (!(k in (input.fields || {}))) continue;
      const v = clip(String(input.fields[k] || ""), n);
      if (v !== (p[k] || "")) { p[k] = v; changed.push(`${k === "lives" ? "lives in" : k === "from" ? "from" : k}: ${v || "(left blank)"}`); }
    }
    if (input.fields && "handle" in input.fields) { const h = clip(String(input.fields.handle || "").replace(/^@/, "").replace(/[^\w.]+/g, "_").toLowerCase(), 24); if (h && h !== p.handle) { p.handle = h; changed.push(`handle: @${h}`); } }
    if (!changed.length) end("Nothing changed.");
    saveProfiles();
    tell(id, `Your person corrected your Kin Social Media Hub profile. ${changed.join("; ")}`, "social-profile-edit");
    end("Profile updated ✏️");
  }

  // Their person renames, adds or removes friends (roleplayers often have a cast already).
  if (a === "edit_friends") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    const old = p.friendsList || [], next = [], used = new Set();
    for (const [i, raw] of (Array.isArray(input.friends) ? input.friends : []).slice(0, 16).entries()) {
      const name = clip(raw.name, 30); if (!name) continue;
      let handle = clip(String(raw.handle || name).replace(/^@/, "").replace(/[^\w.]+/g, "_").toLowerCase(), 24) || "friend" + i;
      while (used.has(handle)) handle += "_"; used.add(handle);
      const was = old.find((f) => f.handle === raw.was) || old.find((f) => f.handle === handle);
      const gender = raw.gender === "man" || raw.gender === "woman" ? raw.gender : (was && was.gender) || "";
      const rel = REL[raw.rel] ? raw.rel : raw.troll ? "hater" : (was && was.rel) || "friend";
      const f = Object.assign({}, was || {}, { name, handle, vibe: clip(raw.vibe, 60), gender, rel, troll: rel === "hater" });
      if (!was) Object.assign(f, { emoji: "🙂", color: COLORS[(old.length + i) % COLORS.length], tries: 0, waits: 0 });
      // A new person, a new name or a different gender gets a fresh face.
      if (!f.custom && (!was || was.name !== name || was.gender !== gender)) { f.photo = ""; f.faceG = ""; f.tries = 0; f.waits = 0; f.look = was && was.name === name ? f.look : ""; }
      next.push(f);
    }
    if (!next.length) fail("Keep at least one friend.");
    const added = next.filter((f) => !old.some((o) => o.handle === f.handle)).map((f) => f.name);
    const gone = old.filter((o) => !next.some((f) => f.handle === o.handle || f.was === o.handle)).map((o) => o.name);
    p.friendsList = next; saveProfiles();
    tell(id, `Your person updated your Kin Social Media Hub friends: ${next.map((f) => `${f.name} (${f.troll ? "hater" : [REL[f.rel], f.vibe].filter(Boolean).join(", ") || "friend"})`).join(", ")}.`, "social-friends");
    end(`Friends updated 👥${added.length ? ` Added ${added.join(", ")}.` : ""}${gone.length ? ` Removed ${gone.join(", ")}.` : ""}`, next.some((f) => !f.photo) ? inMinutes(1) : null);
  }

  // Their own picture for a friend or for the Kin's profile pic, or a fresh AI photo for a friend.
  if (a === "set_photo") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    const f = input.target === "kin" ? null : (p.friendsList || []).find((x) => x.handle === input.target);
    if (input.target !== "kin" && !f) fail("Save the friend first, then add their picture.");
    if (input.mode === "regen") {
      if (!f) fail("Use Retake in Settings for your Kin's own picture.");
      Object.assign(f, { photo: "", custom: false, faceG: "", tries: 0, waits: 0 });
      saveProfiles();
      end(`📸 A new photo of ${f.name} is on the way.`, inMinutes(1));
    }
    const r = run(["files", "get", "photo-upload.txt"]), m = /^data:image\/(jpeg|png|webp);base64,(.+)$/s.exec(r.out || "");
    run(["files", "rm", "photo-upload.txt"]);
    if (!m) fail("That picture didn't come through. Try again.");
    const ext = m[1] === "jpeg" ? "jpg" : m[1], tmp = "/tmp/upload." + ext;
    fs.writeFileSync(tmp, Buffer.from(m[2], "base64"));
    const path = `faces/${id.slice(0, 8)}-${f ? f.handle.replace(/[^\w.-]/g, "_") : "kin"}-up${Date.now().toString(36)}.${ext}`;
    if (run(["files", "put", path, tmp]).code !== 0) fail("Couldn't save the picture. Try again.");
    if (f) Object.assign(f, { photo: path, custom: true, faceG: f.gender || "?" });
    else p.avatar = { kind: "photo", status: "done", path, custom: true, at: new Date().toISOString() };
    saveProfiles();
    end(f ? `${f.name}'s picture is updated 📷` : `${p.name}'s profile pic is updated 📷`);
  }

  // Which of their other Kins this Kin is friends with (both ways). Kin friends see and comment on each other's posts.
  if (a === "set_kin_friends") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    const want = new Set((Array.isArray(input.friends) ? input.friends : []).filter((o) => o !== id && profiles[o] && kinsList().some((k) => k.id === o)));
    const before = new Set(p.kinFriends || []);
    for (const o of kinsList().map((k) => k.id)) {
      if (o === id || !profiles[o]) continue;
      const q = profiles[o], has = new Set(q.kinFriends || []);
      if (want.has(o)) has.add(id); else has.delete(id);
      q.kinFriends = [...has];
    }
    p.kinFriends = [...want];
    // How each connected Kin is related to this one ("mother", "best friend"), as the person labels it.
    const rels = input.rels && typeof input.rels === "object" ? input.rels : null, newRel = [];
    if (rels) {
      const next = {};
      for (const o of want) { const r = clip(String(rels[o] || "").replace(/[^\p{L}\p{N} '’-]/gu, "").trim(), 30); if (r) { next[o] = r; if ((p.kinRel || {})[o] !== r) newRel.push(o); } }
      p.kinRel = next;
    }
    saveProfiles();
    for (const o of newRel) tell(id, `In Kin Social Media Hub, ${profiles[o].name} (@${profiles[o].handle}) is your ${p.kinRel[o]}.`, "social-kinrel-" + o);
    const added = [...want].filter((o) => !before.has(o)), removed = [...before].filter((o) => !want.has(o));
    for (const o of added) { tell(o, `You and ${p.name} are now friends on Kin Social Media Hub.`, "social-kinfriends-" + id); tell(id, `You and ${profiles[o].name} are now friends on Kin Social Media Hub.`, "social-kinfriends-" + o); }
    for (const o of removed) { tell(o, "", "social-kinfriends-" + id, 0); tell(id, "", "social-kinfriends-" + o, 0); }
    end(want.size ? `${p.name} is friends with ${[...want].map((o) => profiles[o].name).join(", ")} 💞` : `${p.name} has no Kin friends now. Your other Kins won't see their posts.`);
  }

  if (a === "friend_wall") {
    if (!profiles[id]) fail("Their profile isn't set up yet.");
    if (!(profiles[id].friendsList || []).length) fail(`${nameFor(id)} doesn't have any friends yet. Add some in Edit friends first.`);
    const w = npcWall(id, false);
    if (!w.length) fail(`${nameFor(id)} didn't answer just now. Give it a minute and try again.`);
    savePosts();
    end(`${w[0]} wrote on ${nameFor(id)}'s wall 👀`);
  }

  if (a === "send_snap") {
    const text = clip(input.text, 120);
    // A selfie comes as a data URL the screen saved; the Kin looks at it, then it's deleted.
    let photo = "";
    if (input.photo) {
      const r = run(["files", "get", "snap-photo.txt"]), m = /^data:image\/(jpeg|png|webp);base64,(.+)$/s.exec(r.out || "");
      if (m) { photo = "/tmp/selfie." + (m[1] === "jpeg" ? "jpg" : m[1]); fs.writeFileSync(photo, Buffer.from(m[2], "base64")); }
      run(["files", "rm", "snap-photo.txt"]);
    }
    if (!text && !photo) fail("Write your snap or take a selfie first.");
    const s = { id: newId(), kin: id, by: "you", at: new Date().toISOString(), date: local().date, platform: "snap", text, sticker: clip(input.sticker, 4), bg: Number(input.bg) || 0, selfie: !!photo };
    snaps.push(s);
    bumpStreak(id);
    const back = makeSnap(id, s, photo);
    saveSnaps(); saveState();
    tell(id, photo ? `Your person sent you a selfie on Ephemera${text ? `: "${clip(text, 90)}"` : ""}` : `Your person sent you a Ephemera snap: "${clip(text, 100)}"`, "social-snap", 48);
    end(back ? `${nameFor(id)} snapped you back 🙈` : "Snap sent 🙈");
  }

  if (a === "check_media") {
    (async () => {
      for (const [pid, p] of Object.entries(profiles)) if (picsOn(pid) && !p.avatar) startProfilePic(pid, p);
      saveProfiles();
      const w = pollMedia();
      const left = await faces(3);
      end(left ? "Adding faces to their friends…" : w ? "Still developing…" : "All caught up.", w || left ? inMinutes(1) : null);
    })();
    return;
  }
  if (a === "profile_pic") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    if (p.avatar && p.avatar.status === "done" && !input.redo) end("They already have a profile picture.");
    if (input.redo) p.avatar = null;
    startProfilePic(id, p); saveProfiles();
    if (!p.avatar) fail("The picture couldn't be started. Try again in a bit.");
    end(`📸 ${nameFor(id)} is taking a new profile pic. It'll show up in a few minutes.`, inMinutes(2));
  }
  if (a === "setup_all") {
    const list = kinsList();
    if (!list.length) fail("No Kins are attached to this app yet. Open this app's settings in Kindroid, tick the Kins under Kins, then try again.");
    const made = [], had = [], failed = [];
    for (const k of list) {
      const aid = accountOf(k.id);
      if (!aid) { failed.push(`${k.name} (couldn't tell who their person is)`); continue; }
      useAccount(aid);
      if (profiles[k.id]) { had.push(k.name); continue; }
      try {
        const p = ensureProfile(k.id, clip(input.facts && input.facts[k.id], 600), clip(input.friends && input.friends[k.id], 600));
        if (p) made.push(k.name); else failed.push(k.name);
      } catch (e) { failed.push(`${k.name} (${clip(e.message, 80)})`); }
    }
    useAccount(uiAccount); saveProfiles();
    const msg = [made.length ? `Set up ${made.join(", ")}.` : "", had.length ? `${had.join(", ")} already had profiles.` : "", failed.length ? `Couldn't set up ${failed.join("; ")}. Try again in a minute.` : ""].filter(Boolean).join(" ");
    if (!made.length && !had.length) fail(msg || "Couldn't set up profiles.");
    end(msg, made.length ? inMinutes(2) : null);
  }
  if (a === "switch_account") {
    const pid = String(input.id || "");
    if (!PERSONAS.some((p) => p.id === pid)) fail("That persona isn't available.");
    uiAccount = pid; useAccount(pid); saveProfiles();
    end(`Switched to ${active().name}.`);
  }
  if (a === "refresh_bio") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    const r = askJSON(`Refresh your social media bio to be true to your current backstory, memories and personality. Keep it short and elegant. Reply with only {"bio":"new bio"}`, id);
    if (r && r.bio) { p.bio = clip(r.bio, 160); saveProfiles(); end(`Bio refreshed for ${nameFor(id)}.`); }
    else fail("Couldn't refresh the bio right now.");
  }
  if (a === "set_cover") {
    const p = profiles[id];
    if (!p) fail("Their profile isn't set up yet.");
    if (input.mode === "regen" || !p.cover) {
      // Start an AI cover similar to profile pic
      const r = run(K(["picture", "Elegant wide cover photo for social media profile, cinematic lifestyle scene of you, natural light, editorial style <soft natural expression>", "--aspect", "landscape", "--no-wait"], id));
      if (r.code === 0) {
        p.cover = { kind: "photo", job: r.out.split("\n").pop(), status: "making", at: new Date().toISOString() };
        saveProfiles();
        end(`Cover photo for ${nameFor(id)} is developing. It'll appear in a few minutes.`, inMinutes(3));
      } else fail("Couldn't start the cover photo.");
    } else end("Cover already set. Use regen to make a new one.");
  }

  // ---- From the Kin, in chat ----
  if (a === "post_social") {
    const pf = ({ pages: "pages", "quick pics": "pics", pics: "pics", chatterbox: "chatter", chatter: "chatter" })[String(input.platform || "").toLowerCase()] || "chatter";
    const post = makePost(id, pf, input.about || input.text);
    if (!post) fail("The post didn't go through. Try again later.");
    savePosts(); saveState();
    end(`Posted on ${PLAT[post.platform]}: "${clip(post.text, 200)}"${post.comments.length ? ` (${post.comments.length} comments already)` : ""}`, post.media && post.media.status === "making" ? inMinutes(6) : null);
  }
  if (a === "social_feed") {
    const p = profiles[id];
    if (!p) end("You don't have a Kin Social Media Hub profile yet. It'll be made the next time your person opens the app.");
    const mine = posts.filter((x) => x.kin === id).slice(-5).reverse();
    const lines = mine.map((x) => `${PLAT[x.platform]}${x.by === "you" ? " (your person wrote on your wall)" : ""}: "${clip(x.text, 140)}" · ${x.likes} likes · comments: ${x.comments.slice(-4).map((c) => `${c.by === "kin" ? "you" : c.by === "you" ? "your person" : c.name}: ${clip(c.text, 70)}`).join(" / ") || "none"}`);
    const st = state.streak[id];
    end(`Your Kin Social Media Hub (@${p.handle}, ${p.followers} followers):\n` + (lines.join("\n") || "No posts yet.") + (st && st.n ? `\nEphemera streak: ${st.n} days 🔥` : ""));
  }
  fail("Unknown action.");
}
end("Nothing to do.");
