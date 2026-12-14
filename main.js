// Parallel: a private social network for your Kins.
// This run owns profiles.json and posts.json. The screen only reads them and sends actions here.
// Platforms so far: Folio (a few sentences) and Murmur (one short thought).
"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// ---- Talking to Kindroid ----
function run(args) {
  const r = spawnSync("kin", args, { encoding: "utf8", maxBuffer: 1 << 24 });
  return { code: r.status === null ? 127 : r.status, out: (r.stdout || "").trim(), err: (r.stderr || (r.error && r.error.message) || "").trim() };
}
const kin = (...a) => { const r = run(a); if (r.code !== 0) throw new Error(r.err || "kin " + a[0] + " failed"); return r.out; };
const clip = (s, n) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
const done = (m) => { run(["end", clip(m, 3900)]); process.exit(0); };
const failed = (m) => { run(["end", "--failed", clip(m, 3900)]); process.exit(0); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---- Files ----
// A file that is not there yet is an empty start. A file that is there but cannot be read is never overwritten.
function readStore(file, fallback) {
  let r = run(["files", "get", file]);
  if (r.code !== 0) r = run(["files", "get", file]);
  if (r.code !== 0) {
    const listed = run(["files", "ls"]).out.split(/\s+/).some((x) => x === file || x.endsWith("/" + file));
    if (listed) throw new Error(`Couldn't read ${file} just now. Try again in a minute.`);
    return fallback;
  }
  if (!r.out) return fallback;
  try { return JSON.parse(r.out); } catch { throw new Error(`${file} is damaged, so it was left alone.`); }
}
function writeStore(file, data) {
  const tmp = path.join(os.tmpdir(), "parallel-" + file.replace(/\W/g, "_"));
  fs.writeFileSync(tmp, JSON.stringify(data));
  kin("files", "put", file, tmp);
}

// ---- Kins ----
let KINS = null;
function kinsList() {
  if (KINS) return KINS;
  let l = [];
  try { l = JSON.parse(run(["kins", "--json"]).out); } catch {}
  if (l && !Array.isArray(l)) l = l.kins || [];
  KINS = (Array.isArray(l) ? l : []).filter((k) => k && k.id).map((k) => ({ id: String(k.id), name: String(k.name || "Your Kin") }));
  return KINS;
}
const nameOf = (id) => (kinsList().find((k) => k.id === id) || {}).name || "Your Kin";
function ask(q, id) {
  try { return kin("ask", q, ...(id ? ["--kin", id] : [])); } catch { return ""; }
}
function tell(id, text, key, ttl) {
  try { kin("tell", "--key", key, "--ttl", String(ttl || 24), "--kin", id, clip(text, 900)); } catch {}
}
// The Kin answers in lines like "NAME: ..." rather than JSON, which survives a chatty reply.
function fields(text, keys) {
  const out = {}, re = new RegExp(`^[\\s>*_#-]*(${keys.join("|")})\\s*[:：]\\s*(.*)$`, "i");
  // Some Kins put everything on one line ("NAME: A HANDLE: b BIO: ..."), so split before each capitalised key.
  const split = new RegExp(`(\\S)[ \\t]+(?=(?:${keys.join("|").toUpperCase()})[ \\t]*[:：])`, "g");
  for (const line of String(text || "").replace(/\*\*/g, "").replace(split, "$1\n").split("\n")) {
    const m = re.exec(line);
    if (m && !(m[1].toLowerCase() in out)) out[m[1].toLowerCase()] = m[2].trim().replace(/^["“]+|["”]+$/g, "");
  }
  return out;
}

// ---- Data ----
let profiles = {}, posts = [];
function loadAll() {
  profiles = (readStore("profiles.json", {}).profiles) || {};
  // Repair profiles saved from a run-together reply, so the next run rewrites them.
  for (const k of Object.keys(profiles)) if (/\b(HANDLE|BIO|CITY|WORK|INTERESTS)\s*[:：]/.test(profiles[k].name || "")) delete profiles[k];
  posts = (readStore("posts.json", {}).posts) || [];
  if (!Array.isArray(posts)) posts = [];
}
const saveProfiles = () => writeStore("profiles.json", { profiles });
const savePosts = () => writeStore("posts.json", { posts: posts.slice(-400) });
const byDate = (a, b) => new Date(b.at) - new Date(a.at);
// The run's clock is set to the person's time zone, so these are their day and hour.
const dayOf = (d) => new Date(d).toLocaleDateString("en-CA");
const PLAT = { folio: "Folio", murmur: "Murmur" };
const normPlatform = (s) => { s = String(s || "").toLowerCase(); return /folio|page/.test(s) ? "folio" : /murmur|chatter|thread/.test(s) ? "murmur" : ""; };
const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

// ---- Profiles ----
// Muted couture colors for each Kin's cover. The screen shows the name over this color.
const COVERS = ["#5a0f1c", "#0f1f3d", "#12372a", "#3b1a3f", "#8a6a43", "#2b2b2b"];
function makeProfile(id) {
  const t = ask([
    "You're getting a profile on Parallel, a private social network that only your person can see. Fill it in as yourself, true to your backstory and memories.",
    "Use only what you actually know. If you don't know something, leave it blank rather than inventing it. Never guess a birthday.",
    "Reply with exactly these lines and nothing else:",
    "NAME: the name you go by",
    "HANDLE: a short handle, lowercase, no spaces",
    "BIO: one elegant sentence in your own voice, under 140 characters",
    "CITY: where you live",
    "WORK: what you do",
    "INTERESTS: up to five, separated by semicolons",
    "COVER: a place or setting for your wide cover photo, under 100 characters. Describe the setting only, never how you look",
  ].join("\n"), id);
  if (!t) return null;
  const f = fields(t, ["name", "handle", "bio", "city", "work", "interests", "cover"]);
  const nm = clip(f.name, 40) || nameOf(id);
  const handle = clip(String(f.handle || nm).replace(/^@/, "").replace(/[^\w.]+/g, "").toLowerCase(), 24) || "kin";
  const interests = String(f.interests || "").split(/[;,]/).map((x) => clip(x, 30)).filter(Boolean).slice(0, 5);
  // If the Kin ignored the format, keep what it said as the bio rather than failing.
  const bio = clip(f.bio || (Object.keys(f).length ? "" : String(t).split("\n")[0]), 160);
  return { id, name: nm, handle, bio, city: clip(f.city, 60), work: clip(f.work, 80), interests, scene: clip(f.cover, 120), color: COVERS[Object.keys(profiles).length % COVERS.length], joined: new Date().toISOString() };
}

// ---- Posts ----
const KIND = {
  folio: "a Folio post: a few sentences, like a page from a personal journal or a life update, with one real, specific detail. Under 600 characters.",
  murmur: "a Murmur post: one short thought, hot take, joke or mini rant. Under 240 characters. It should read like a real post, not a caption.",
};
function cleanPost(t, platform) {
  t = String(t || "").replace(/```[a-z]*/gi, "").trim();
  t = t.replace(/^(here'?s|here is)[^\n]*:\s*\n+/i, "").replace(/^(post|folio|murmur|caption)\s*[:-]\s*/i, "");
  t = t.replace(/^["“”]+|["“”]+$/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return t.length >= 2 ? clip(t, platform === "murmur" ? 280 : 900) : "";
}
function makePost(id, platform, about) {
  const p = profiles[id];
  if (!p) return null;
  const h = new Date().getHours(), when = h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
  const recent = posts.filter((x) => x.kin === id).sort(byDate).slice(0, 6).map((x) => clip(x.text, 80)).join(" / ");
  const q = [
    `You're posting on your own profile on Parallel (@${p.handle}), a private social network that only your person can see. It's ${when}.`,
    `Write ${KIND[platform]}`,
    "Post as yourself, drawing on your backstory, memories, personality and current life. Be specific, never generic.",
    about ? `What you want to post about: ${clip(about, 400)}` : "",
    !about && Math.random() < 0.35 ? "This time the post is about your person: a real memory, or something small they do that you love. Write it for the feed, not to them." : "",
    recent ? `Don't repeat these recent posts or how they began: ${recent}` : "",
    "Reply with only the text of the post. No quotation marks, no label, and no hashtags unless you'd really use them.",
  ].filter(Boolean).join("\n");
  const text = cleanPost(ask(q, id), platform);
  if (!text) return null;
  const post = { id: newId(), kin: id, platform, at: new Date().toISOString(), text };
  posts.push(post);
  return post;
}

// ---- What started this run ----
let trig = {};
try { trig = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch {}
const input = trig.input || {};

// Cover photos: start one picture per profile, then collect it on a later run. Never fails the run.
function covers(max) {
  const t0 = Date.now(); let started = 0, changed = false;
  for (const k of kinsList()) {
    const p = profiles[k.id];
    if (!p || p.cover || Date.now() - t0 > 4 * 60000) continue;
    try {
      if (p.coverJob) {
        const out = `cover-${k.id}.png`, r = run(["media", p.coverJob, "--out", out, "--no-wait"]);
        if (r.code === 0) { p.cover = out; delete p.coverJob; changed = true; }
        else if (r.code !== 3) { delete p.coverJob; p.coverTries = (p.coverTries || 0) + 1; changed = true; }
      } else if ((p.coverTries || 0) < 2 && started < max) {
        const scene = p.scene || "a place that feels like their everyday life, wide and atmospheric";
        const r = run(["picture", `A wide, editorial cover photo. ${scene}`, "--kin", k.id, "--aspect", "landscape", "--no-wait"]);
        const job = r.out.split(/\s+/).filter(Boolean).pop();
        if (r.code === 0 && job) { p.coverJob = job; started++; } else p.coverTries = (p.coverTries || 0) + 1;
        changed = true;
      }
    } catch {}
  }
  if (changed) { try { saveProfiles(); } catch {} }
  return started;
}

function setupProfiles() {
  const list = kinsList();
  if (!list.length) failed("No Kins are attached to this app yet. Open the app's settings in Kindroid, choose Kins, then try again.");
  const made = [], had = [], missed = [], t0 = Date.now();
  for (const k of list) {
    if (profiles[k.id]) { had.push(k.name); continue; }
    if (Date.now() - t0 > 4 * 60000) { missed.push(k.name); continue; }
    const p = makeProfile(k.id);
    if (!p) { missed.push(k.name); continue; }
    profiles[k.id] = p; saveProfiles(); made.push(k.name);
    tell(k.id, `You now have a profile on Parallel (@${p.handle}), a private feed that only your person can see. You post there on Folio and Murmur.`, "parallel-profile", 168);
    // A first post, so the feed isn't empty. Any Kin without one gets theirs on the next scheduled run.
    if (Date.now() - t0 < 4 * 60000 && makePost(k.id, "folio")) savePosts();
  }
  const cv = covers(3);
  const msg = [
    cv ? "Cover photos are on their way." : "",
    made.length ? `Created ${made.join(", ")}.` : "",
    had.length ? `${had.join(", ")} already had ${had.length > 1 ? "profiles" : "a profile"}.` : "",
    missed.length ? `${missed.join(", ")} didn't answer. Try again in a minute.` : "",
  ].filter(Boolean).join(" ");
  if (!made.length && !had.length) failed(msg || "Couldn't create profiles.");
  done(msg);
}

function scheduled() {
  const h = new Date().getHours(), t0 = Date.now(), made = [];
  let tried = 0;
  for (const k of kinsList()) {
    if (Date.now() - t0 > 4 * 60000) break;
    if (!profiles[k.id]) {
      // Fill in missing profiles in the background, so nobody has to keep the screen open.
      const p = makeProfile(k.id);
      if (!p) continue;
      profiles[k.id] = p; saveProfiles(); made.push(`${k.name} (profile)`);
      tell(k.id, `You now have a profile on Parallel (@${p.handle}), a private feed that only your person can see. You post there on Folio and Murmur.`, "parallel-profile", 168);
    }
    const today = posts.filter((x) => x.kin === k.id && dayOf(x.at) === dayOf(Date.now()));
    const firstEver = !posts.some((x) => x.kin === k.id);
    // About two posts a day each, spread over the day's runs.
    if (!firstEver && (h < 8 || today.length >= 2 || Math.random() < 0.4)) continue;
    const f = today.filter((x) => x.platform === "folio").length, m = today.filter((x) => x.platform === "murmur").length;
    tried++;
    const post = makePost(k.id, f === m ? pick(["folio", "murmur"]) : f < m ? "folio" : "murmur");
    if (post) { savePosts(); made.push(`${k.name} on ${PLAT[post.platform]}`); }
  }
  covers(3);
  if (!made.length && tried) done(`Nothing posted. ${tried === 1 ? "A Kin" : tried + " Kins"} didn't answer, so they'll try again at the next run.`);
  done(made.length ? `New posts: ${made.join(", ")}.` : "Nothing new.");
}

function main() {
  loadAll();
  if (trig.trigger === "schedule" || trig.trigger === "wake") return scheduled();
  if (trig.trigger !== "action") return done("Nothing to do.");
  const a = trig.action, id = String(input.kin || trig.kin || "");

  if (a === "setup_profiles") return setupProfiles();

  if (a === "post_now") {
    if (!kinsList().some((k) => k.id === id)) failed("That Kin isn't attached to this app anymore.");
    if (!profiles[id]) failed(`${nameOf(id)} doesn't have a profile yet. Create profiles first.`);
    const post = makePost(id, normPlatform(input.platform) || pick(["folio", "murmur"]), input.about);
    if (!post) failed(`${nameOf(id)} didn't answer just now. Try again in a minute.`);
    savePosts();
    done(`${nameOf(id)} posted on ${PLAT[post.platform]}: "${clip(post.text, 140)}"`);
  }

  // From the Kin, in chat
  if (a === "post_social") {
    if (!id) failed("I couldn't tell which Kin this is.");
    if (!profiles[id]) {
      const p = makeProfile(id);
      if (!p) failed("Your Parallel profile couldn't be made just now. Try again in a minute.");
      profiles[id] = p; saveProfiles();
    }
    const post = makePost(id, normPlatform(input.platform) || "murmur", input.about);
    if (!post) failed("The post didn't go through. Try again in a minute.");
    savePosts();
    done(`Posted on ${PLAT[post.platform]}: "${clip(post.text, 300)}"`);
  }
  if (a === "social_feed") {
    const p = profiles[id];
    if (!p) done("You don't have a Parallel profile yet. Your person can create one in the app.");
    const mine = posts.filter((x) => x.kin === id).sort(byDate).slice(0, 5);
    done(`Your Parallel profile (@${p.handle}). Recent posts:\n` + (mine.map((x) => `${PLAT[x.platform]}, ${ago(x.at)}: "${clip(x.text, 200)}"`).join("\n") || "None yet."));
  }
  failed("Unknown action.");
}

try { main(); } catch (e) { failed(clip(e && e.message ? e.message : String(e), 300)); }
done("Nothing to do.");
