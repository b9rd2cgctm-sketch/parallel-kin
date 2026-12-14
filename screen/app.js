// Parallel screen. It only reads profiles.json and posts.json and sends actions to the app.
// Everything from saved data goes on the page as text, never as HTML.
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const send = (m) => parent.postMessage(m, "*");
  function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const PLAT = { folio: "Folio", murmur: "Murmur" };
  const TABS = [["feed", "Feed"], ["folio", "Folio"], ["murmur", "Murmur"]];

  let KINS = [], profiles = {}, posts = [];
  const avatars = {}, covers = {}, asked = {};
  let view = { name: "feed" };
  let loaded = { kins: false, profiles: false, posts: false };
  let failedLoad = false, busyText = "", shown = 30, jumped = false, lastSig = "", lastLoad = 0;

  // ---- Helpers ----
  const parse = (body, fb) => { try { return body ? JSON.parse(body) : fb; } catch (e) { return fb; } };
  const initial = (name) => ([...String(name || "?").trim()][0] || "?").toUpperCase();
  const colorOf = (p) => (p && /^#[0-9a-f]{6}$/i.test(p.color || "") ? p.color : "#2b2b2b");
  const first = (name) => String(name || "").trim().split(/\s+/)[0];
  function ago(iso) {
    const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
    if (m < 1) return "now";
    if (m < 60) return m + "m";
    if (m < 1440) return Math.round(m / 60) + "h";
    if (m < 10080) return Math.round(m / 1440) + "d";
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  let toastTimer = 0;
  function say(text) {
    const t = $("toast");
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 4500);
  }

  // ---- Talking to the app ----
  function load() {
    lastLoad = Date.now();
    send({ kin: "files.read", path: "profiles.json" });
    send({ kin: "files.read", path: "posts.json" });
    send({ kin: "kins" });
  }
  // Photos: each Kin's own avatar, and the cover picture the app made for them.
  function loadPhotos() {
    KINS.forEach((k) => { if (!avatars[k.id] && Date.now() - (asked["a" + k.id] || 0) > 60000) { asked["a" + k.id] = Date.now(); send({ kin: "avatar", id: k.id }); } });
    Object.values(profiles).forEach((p) => {
      if (p.cover && !covers[p.id] && /^cover-[\w-]+\.png$/.test(p.cover) && Date.now() - (asked["c" + p.id] || 0) > 60000) {
        asked["c" + p.id] = Date.now(); send({ kin: "files.read", path: p.cover, as: "blob" });
      }
    });
  }
  // One action at a time: the app runs one thing at once.
  const queue = [];
  let inflight = null;
  function act(name, input, wait) {
    return new Promise((resolve) => { queue.push({ name, input, wait, resolve }); pump(); });
  }
  function pump() {
    if (inflight || !queue.length) return;
    inflight = queue.shift();
    busyText = inflight.wait || "Working";
    render();
    send({ kin: "action", name: inflight.name, input: inflight.input });
    inflight.timer = setTimeout(() => finish({ ok: false, summary: "No answer yet. Check back in a minute." }), 600000);
  }
  function finish(d) {
    if (!inflight) return;
    clearTimeout(inflight.timer);
    const a = inflight;
    inflight = null; busyText = "";
    if (d.summary) say(d.summary);
    a.resolve(d);
    load();
    render();
    pump();
  }

  window.addEventListener("message", (ev) => {
    const d = ev.data || {};
    if (d.kin === "avatar") {
      if (d.ok && d.body && !avatars[d.id]) { try { avatars[d.id] = URL.createObjectURL(d.body); } catch (e) {} render(); }
    } else if (d.kin === "files.read" && /^cover-/.test(String(d.path))) {
      const p = Object.values(profiles).find((x) => x.cover === d.path);
      if (p && d.ok !== false && d.body && !covers[p.id]) { try { covers[p.id] = URL.createObjectURL(d.body); } catch (e) {} render(); }
    } else if (d.kin === "files.read") {
      if (d.ok === false) { failedLoad = true; say("Couldn't load Parallel. Reopen it in a moment."); render(); return; }
      failedLoad = false;
      if (d.path === "profiles.json") { profiles = parse(d.body, {}).profiles || {}; loaded.profiles = true; }
      else if (d.path === "posts.json") {
        const l = parse(d.body, {}).posts;
        posts = (Array.isArray(l) ? l : []).filter((x) => x && x.id && PLAT[x.platform]).sort((a, b) => new Date(b.at) - new Date(a.at));
        loaded.posts = true;
      }
      loadPhotos();
      render();
    } else if (d.kin === "kins") {
      if (d.ok) {
        KINS = (d.kins || []).filter((k) => k && k.id).map((k) => ({ id: String(k.id), name: String(k.name || "Your Kin") }));
        loaded.kins = true;
        loadPhotos();
        // Opened from one Kin's chat: start on that Kin's profile.
        if (!jumped && typeof d.current === "string" && profiles[d.current]) { view = { name: "kin", id: d.current }; jumped = true; }
      }
      render();
    } else if (d.kin === "action") {
      if (inflight && inflight.name === d.name) finish(d);
    }
  });

  // ---- Pieces ----
  function tile(p, small, onclick) {
    const el = onclick ? h("button", "tile" + (small ? " sm" : ""), avatars[p.id] ? "" : initial(p.name)) : h("span", "tile" + (small ? " sm" : ""), avatars[p.id] ? "" : initial(p.name));
    el.style.background = colorOf(p);
    if (avatars[p.id]) { const im = h("img", ""); im.src = avatars[p.id]; im.alt = ""; el.append(im); }
    if (onclick) { el.setAttribute("aria-label", "Open " + p.name + "'s profile"); el.onclick = onclick; }
    return el;
  }
  const openKin = (id) => { view = { name: "kin", id }; shown = 30; render(); window.scrollTo(0, 0); };
  const go = (name) => { view = { name }; shown = 30; render(); window.scrollTo(0, 0); };

  function renderTabs() {
    const nav = $("tabs");
    nav.replaceChildren();
    TABS.forEach(([name, label]) => {
      const b = h("button", "", label);
      if (view.name === name) b.setAttribute("aria-current", "true");
      b.onclick = () => go(name);
      nav.append(b);
    });
  }

  function postEl(p) {
    const pr = profiles[p.kin];
    const a = h("article", "post " + p.platform);
    const by = h("div", "byline");
    const who = h("div", "who");
    const nm = h("button", "name", pr.name);
    nm.onclick = () => openKin(p.kin);
    who.append(nm, h("span", "where", "on " + PLAT[p.platform]));
    const t = h("time", "", ago(p.at));
    t.dateTime = p.at;
    by.append(tile(pr, true, () => openKin(p.kin)), who, t);
    a.append(by);
    if (p.platform === "murmur") a.append(h("p", "murmur-text", p.text));
    else String(p.text).split(/\n{2,}/).forEach((para) => a.append(h("p", "folio-text", para.trim())));
    return a;
  }

  function empty(m, title, text, btn) {
    const e = h("section", "empty");
    e.append(h("h2", "", title), h("p", "", text));
    if (btn) e.append(btn);
    m.append(e);
  }
  const busy = () => !!inflight;
  function createButton(label) {
    const b = h("button", "btn", busy() ? "Creating…" : label);
    b.disabled = busy();
    b.onclick = () => act("setup_profiles", {}, "Creating profiles. This can take a few minutes.");
    return b;
  }

  function feedView(m, platform) {
    if (!loaded.kins || !loaded.profiles || !loaded.posts) { m.append(h("p", "note", failedLoad ? "Couldn't load Parallel." : "Loading…")); return; }
    if (!KINS.length) { empty(m, "No Kins attached", "Open this app's settings in Kindroid and choose which Kins to attach."); return; }
    const cast = KINS.filter((k) => profiles[k.id]), missing = KINS.filter((k) => !profiles[k.id]);
    if (!cast.length) { empty(m, "Your Kins need profiles", "Parallel creates a profile for each Kin from its own backstory and memories, then they start posting.", createButton("Create profiles")); return; }

    const strip = h("div", "cast");
    cast.forEach((k) => {
      const b = h("button", "");
      b.setAttribute("aria-label", "Open " + profiles[k.id].name + "'s profile");
      b.append(tile(profiles[k.id], false), h("span", "", first(profiles[k.id].name)));
      b.onclick = () => openKin(k.id);
      strip.append(b);
    });
    m.append(strip);

    if (missing.length) {
      const pn = h("section", "panel");
      const names = missing.map((k) => first(k.name)).join(", ");
      pn.append(h("h2", "", missing.length > 1 ? names + " have no profiles yet" : names + " has no profile yet"), h("p", "", "Create profiles to bring them into the feed."), createButton("Create profiles"));
      m.append(pn);
    }

    const list = posts.filter((p) => profiles[p.kin] && (!platform || p.platform === platform));
    if (!list.length) { empty(m, "Nothing posted yet", "Kins post a few times a day. To hear from one now, open their profile and ask for a post."); return; }
    list.slice(0, shown).forEach((p) => m.append(postEl(p)));
    if (list.length > shown) {
      const b = h("button", "btn ghost more", "Show more");
      b.onclick = () => { shown += 30; render(); };
      m.append(b);
    }
  }

  function kinView(m) {
    const pr = profiles[view.id];
    if (!pr) { view = { name: "feed" }; return feedView(m); }
    const back = h("button", "textbtn back", "Back to the feed");
    back.onclick = () => go("feed");
    m.append(back);

    const cover = h("section", "cover");
    cover.style.background = colorOf(pr);
    if (covers[pr.id]) { const im = h("img", "cover-img"); im.src = covers[pr.id]; im.alt = ""; cover.append(im); }
    else cover.append(h("span", "ghost", initial(pr.name)));
    m.append(cover);
    const head = h("div", "head");
    const av = h("div", "avatar");
    av.style.background = colorOf(pr);
    if (avatars[pr.id]) { const im = h("img", ""); im.src = avatars[pr.id]; im.alt = pr.name; av.append(im); } else av.append(h("span", "", initial(pr.name)));
    head.append(av);
    const nm = h("div", "idblock");
    nm.append(h("h2", "cover-name", pr.name), h("p", "cover-handle", "@" + pr.handle));
    head.append(nm);
    m.append(head);
    if (pr.bio) m.append(h("p", "bio", pr.bio));

    const rows = [["Lives in", pr.city], ["Work", pr.work], ["Interests", (pr.interests || []).join(", ")]].filter((r) => r[1]);
    if (rows.length) {
      const dl = h("dl", "facts");
      rows.forEach(([k, v]) => { const d = h("div", ""); d.append(h("dt", "", k), h("dd", "", v)); dl.append(d); });
      m.append(dl);
    }

    const actions = h("div", "actions");
    ["folio", "murmur"].forEach((pf) => {
      const b = h("button", "btn" + (pf === "murmur" ? " ghost" : ""), busy() ? "Writing…" : "Post on " + PLAT[pf]);
      b.disabled = busy();
      b.onclick = () => act("post_now", { kin: view.id, platform: pf }, first(pr.name) + " is writing. This can take a minute.");
      actions.append(b);
    });
    m.append(actions, h("p", "hint", "Posts appear in the feed as soon as they're written."));

    const mine = posts.filter((p) => p.kin === view.id);
    mine.slice(0, shown).forEach((p) => m.append(postEl(p)));
    if (mine.length > shown) {
      const b = h("button", "btn ghost more", "Show more");
      b.onclick = () => { shown += 30; render(); };
      m.append(b);
    }
  }

  // Redraw only when something on the page would change, so a quiet refresh doesn't jump the scroll.
  function render() {
    const sig = JSON.stringify([view, busyText, KINS.map((k) => k.id), Object.keys(profiles), posts.length, posts[0] && posts[0].id, shown, loaded, failedLoad, Object.keys(avatars), Object.keys(covers)]);
    $("mast").classList.toggle("busy", !!busyText);
    $("busytext").textContent = busyText;
    if (sig === lastSig) return;
    lastSig = sig;
    renderTabs();
    const m = $("main");
    m.replaceChildren();
    if (view.name === "kin") kinView(m);
    else feedView(m, view.name === "feed" ? "" : view.name);
  }

  // ---- Start, and quietly refresh while the screen is open ----
  load();
  render();
  setInterval(() => { if (document.visibilityState === "visible" && !inflight) load(); }, 180000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastLoad > 30000) load(); });
})();
