// Desktop scaling. Phones and small windows are left exactly as they are; on a big
// window everything is scaled up to a comfortable size, and a 🔍 button lets people
// pick their own size (remembered on this device).
(function () {
  const de = document.documentElement, KEY = "kinFitScale2";
  let user = null, z = 1, box = null, open = false;
  try { user = parseFloat(localStorage.getItem(KEY)) || null; } catch (_) {}
  const desktop = () => innerWidth >= 700 && innerHeight >= 480;
  // The widest "min-width" layout this window already uses, so a wide layout keeps its room.
  function needW() {
    let m = 0;
    try {
      for (const s of document.styleSheets) {
        let rules; try { rules = s.cssRules; } catch (_) { continue; }
        for (const r of rules || []) {
          const t = r.conditionText || (r.media && r.media.mediaText) || "", re = /min-width:\s*(\d+)px/g; let x;
          while ((x = re.exec(t))) { const v = +x[1]; if (innerWidth >= v && v > m) m = v; }
        }
      }
    } catch (_) {}
    return Math.max(380, m);
  }
  const maxZ = () => Math.max(1, (innerWidth - 24) / needW());
  // Fill most of the width (scrolling down is fine). Card games also keep their table on screen.
  // "game": card tables keep their shape and fit the height; "nowide": pages with a fixed shape
  // (a photo book, a paint canvas) just get bigger. Everything else stretches across the window
  // like a regular desktop page, with only a gentle size boost.
  const mode = (document.currentScript && document.currentScript.dataset.fit) || "wide";
  const autoZ = () => {
    if (mode === "game") return Math.max(1, Math.min((innerWidth - 24) / Math.max(760, needW()), Math.max(1.15, innerHeight / 520), 2));
    if (mode === "nowide") return Math.max(1, Math.min((innerWidth - 24) / Math.max(760, needW()), innerHeight / 560, 2));
    return Math.max(1, Math.min(innerWidth / 1400, 1.6));
  };
  // Page columns that were sized for a phone (max-width 440–820px) open up to fill the window.
  const WIDE_MAX = +((document.currentScript && document.currentScript.dataset.wide) || 1000);
  function inFixed(e) { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).position === "fixed") return true; return false; }
  function widen() {
    if (!document.body) return;
    const on = mode === "wide" && desktop();
    de.classList.toggle("kinwide", on);
    document.querySelectorAll("[data-kinwide]").forEach((e) => { if (!on || !e.isConnected) { e.style.maxWidth = e.dataset.kinwide; delete e.dataset.kinwide; } });
    if (!on) return;
    const avail = innerWidth / z, want = Math.min(WIDE_MAX, avail - 48);
    for (const e of document.body.querySelectorAll("*")) {
      if (e.id === "kinfit" || e instanceof SVGElement || /^(IMG|CANVAS|VIDEO|PICTURE)$/.test(e.tagName)) continue;
      if (e.dataset.kinwide != null) { e.style.maxWidth = want + "px"; continue; }
      const cs = getComputedStyle(e); if (!cs.maxWidth.endsWith("px")) continue;
      const mw = parseFloat(cs.maxWidth); if (!(mw >= 440 && mw <= 820) || mw >= want) continue;
      if (cs.position === "fixed" || cs.position === "absolute") continue;
      const par = e.parentElement; if (!par || par.getBoundingClientRect().width / z < avail * 0.85) continue;
      if (inFixed(e)) continue;
      e.dataset.kinwide = e.style.maxWidth || ""; e.style.maxWidth = want + "px";
    }
  }
  let wq = 0; const queueWiden = () => { if (wq) return; wq = requestAnimationFrame(() => { wq = 0; widen(); }); };
  function apply() {
    z = desktop() ? (user ? Math.max(0.8, Math.min(user, maxZ())) : autoZ()) : 1;
    z = Math.round(z * 100) / 100;
    if (z === 1) { de.style.zoom = ""; de.style.removeProperty("--vh"); de.style.removeProperty("--vw"); }
    else { de.style.zoom = z; de.style.setProperty("--vh", innerHeight / z / 100 + "px"); de.style.setProperty("--vw", innerWidth / z / 100 + "px"); }
    draw(); widen();
  }
  function set(v) { user = v; try { v ? localStorage.setItem(KEY, String(v)) : localStorage.removeItem(KEY); } catch (_) {} apply(); }
  function draw() {
    if (!document.body) return;
    if (!box) {
      box = document.createElement("div"); box.id = "kinfit";
      const st = document.createElement("style");
      st.textContent = "#kinfit{position:fixed;left:10px;bottom:10px;z-index:2147483000;display:flex;gap:4px;align-items:center;font:600 13px system-ui,sans-serif;background:rgba(20,16,32,.82);color:#fff;border-radius:99px;padding:4px;box-shadow:0 3px 12px rgba(0,0,0,.35);opacity:.6;transition:opacity .2s}#kinfit:hover,#kinfit.open{opacity:1}#kinfit button{all:unset;cursor:pointer;min-width:30px;height:30px;border-radius:99px;display:grid;place-items:center;padding:0 6px;font:inherit;color:inherit}#kinfit button:hover{background:rgba(255,255,255,.16)}#kinfit span{min-width:44px;text-align:center}";
      document.head.append(st); document.body.append(box);
    }
    box.hidden = !desktop(); box.style.zoom = z === 1 ? "" : 1 / z; box.className = open ? "open" : "";
    const b = (t, title, fn) => { const e = document.createElement("button"); e.type = "button"; e.textContent = t; e.title = title; e.setAttribute("aria-label", title); e.onclick = fn; return e; };
    const step = (d) => set(Math.round(Math.max(0.8, Math.min(maxZ(), z + d)) * 10) / 10);
    const kids = [b("🔍", open ? "Hide screen size" : "Screen size", () => { open = !open; draw(); })];
    if (open) {
      const pct = document.createElement("span"); pct.textContent = Math.round(z * 100) + "%";
      kids.push(b("−", "Smaller", () => step(-0.1)), pct, b("+", "Bigger", () => step(0.1)), b(user ? "Auto" : "✓ Auto", "Fit this window automatically", () => set(null)));
    }
    box.replaceChildren(...kids);
  }
  // With a mouse, the wheel also scrolls rows that slide sideways (chips, card hands, photo strips).
  addEventListener("wheel", (e) => {
    if (!desktop() || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    for (let el = e.target; el && el !== document.body && el.nodeType === 1; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(cs.overflowX) || el.scrollWidth <= el.clientWidth + 2) continue;
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2) return;
      const max = el.scrollWidth - el.clientWidth;
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return;
      el.scrollLeft += e.deltaY; e.preventDefault(); return;
    }
  }, { passive: false });
  window.kinZoom = () => z;
  addEventListener("resize", apply);
  apply();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply);
  addEventListener("load", apply);
  const startObs = () => { if (document.body) new MutationObserver(queueWiden).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) startObs(); else document.addEventListener("DOMContentLoaded", startObs);
})();
