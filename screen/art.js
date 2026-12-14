// Kin Social Media Hub art: the logo, profile covers and caption tiles. All original, no real brand's look.
const LOGO = `<svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true">
  <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c3aed"/><stop offset=".55" stop-color="#ff4fa3"/><stop offset="1" stop-color="#ffb020"/></linearGradient></defs>
  <path d="M14 6h36a10 10 0 0 1 10 10v24a10 10 0 0 1-10 10H30l-11 9v-9h-5A10 10 0 0 1 4 40V16A10 10 0 0 1 14 6z" fill="url(#lg)"/>
  <ellipse cx="24" cy="28" rx="7" ry="8" fill="#fff"/><ellipse cx="41" cy="28" rx="7" ry="8" fill="#fff"/>
  <circle cx="26.5" cy="30" r="3.4" fill="#1d1235"/><circle cx="43.5" cy="30" r="3.4" fill="#1d1235"/>
  <circle cx="27.6" cy="28.8" r="1" fill="#fff"/><circle cx="44.6" cy="28.8" r="1" fill="#fff"/>
</svg>`;
function hashOf(s) { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
// A cover photo: soft hills, a sun and confetti in the profile's color, different for every handle.
function coverSVG(color, seed) {
  const h = hashOf(seed), r = (n) => ((h >>> n) & 255) / 255;
  const dots = Array.from({ length: 14 }, (_, i) => { const x = (h * (i + 3) * 37) % 600, y = (h * (i + 7) * 11) % 140; return `<circle cx="${x}" cy="${y}" r="${2 + (i % 3)}" fill="#fff" opacity=".45"/>`; }).join("");
  return `<svg viewBox="0 0 600 200" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden="true">
    <defs><linearGradient id="cv${h}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#1d1235"/></linearGradient></defs>
    <rect width="600" height="200" fill="url(#cv${h})"/>
    <circle cx="${380 + r(3) * 160}" cy="${50 + r(5) * 40}" r="34" fill="#ffd76a" opacity=".85"/>
    ${dots}
    <path d="M0 150 Q 120 ${100 + r(2) * 30} 240 140 T 600 ${120 + r(6) * 20} V200 H0z" fill="#fff" opacity=".18"/>
    <path d="M0 175 Q 160 ${135 + r(4) * 30} 320 170 T 600 165 V200 H0z" fill="#fff" opacity=".28"/>
  </svg>`;
}
// Backgrounds for caption tiles and text snaps.
const TILES = [
  "linear-gradient(135deg,#7c3aed,#ff4fa3)", "linear-gradient(135deg,#14b8a6,#a3e635)", "linear-gradient(135deg,#ff6b6b,#ffb020)",
  "linear-gradient(135deg,#0ea5e9,#7c3aed)", "linear-gradient(135deg,#1d1235,#7c3aed)", "linear-gradient(135deg,#ff4fa3,#ffd76a)",
  "linear-gradient(135deg,#10b981,#0ea5e9)", "linear-gradient(135deg,#f97316,#e11d48)",
];

// Illustrated avatars for NPC friends: drawn here, so they always show, and match the friend's gender.
// A real-looking AI photo replaces one when it's ready.
const SKINS = ["#f6d3b3", "#eab98f", "#d39b6a", "#b97a4a", "#8d5a35", "#5e3a22", "#f1c7a1", "#c68857"];
const HAIRS = ["#1d1412", "#3b2416", "#5a3a22", "#8a5a2b", "#b8865b", "#2b2b2b", "#6b3d2e", "#141414"];
const SHIRTS = ["#7c3aed", "#14b8a6", "#ff4fa3", "#f59e0b", "#3b82f6", "#ef4444", "#10b981", "#64748b"];
function faceSVG(f) {
  const h = hashOf((f.handle || f.name || "x") + "x"), pickc = (a, n) => a[(h >>> n) % a.length];
  const skin = pickc(SKINS, 1), hair = pickc(HAIRS, 4), shirt = pickc(SHIRTS, 7), bg = f.color || "#7c3aed";
  const woman = f.gender === "woman", style = (h >>> 10) % 3, older = /\b(4\d|5\d|6\d|auntie|aunt|uncle)\b/i.test((f.look || "") + " " + f.name + " " + (f.vibe || ""));
  const hairc = older && (h >>> 12) % 2 ? "#9ca3af" : hair;
  let back = "", front = "";
  if (woman) {
    if (style === 0) { back = `<path d="M22 46 Q20 18 50 16 Q80 18 78 46 L80 78 Q66 70 64 58 L36 58 Q34 70 20 78z" fill="${hairc}"/>`; front = `<path d="M30 40 Q34 22 50 22 Q68 22 71 42 Q60 30 44 32 Q36 34 30 40z" fill="${hairc}"/>`; }
    else if (style === 1) { back = `<circle cx="50" cy="16" r="10" fill="${hairc}"/><path d="M27 44 Q26 20 50 19 Q74 20 73 44z" fill="${hairc}"/>`; front = `<path d="M29 40 Q36 24 52 25 Q66 26 71 40 Q58 31 42 33z" fill="${hairc}"/>`; }
    else { back = `<path d="M24 50 Q18 22 50 17 Q82 22 76 50 Q80 64 72 70 L28 70 Q20 64 24 50z" fill="${hairc}"/>`; front = `<path d="M29 41 Q32 22 50 21 Q70 22 72 42 Q64 34 50 30 Q38 33 29 41z" fill="${hairc}"/>`; }
  } else {
    if (style === 0) front = `<path d="M29 38 Q30 20 50 19 Q70 20 71 38 Q66 28 50 28 Q36 28 29 38z" fill="${hairc}"/>`;
    else if (style === 1) front = `<path d="M30 36 Q32 18 52 18 Q72 20 70 36 L66 30 L60 33 L54 28 L46 32 L38 28z" fill="${hairc}"/>`;
    else front = `<path d="M31 36 Q32 22 50 21 Q68 22 69 36 Q60 31 50 31 Q40 31 31 36z" fill="${hairc}" opacity=".85"/>`;
    if ((h >>> 14) % 3 === 0) front += `<path d="M36 52 Q50 66 64 52 Q63 62 50 64 Q37 62 36 52z" fill="${hairc}" opacity=".9"/>`;
  }
  const mouth = f.troll ? `<path d="M43 54 Q50 52 58 51" stroke="#5b2a1e" stroke-width="2.2" fill="none" stroke-linecap="round"/>` : `<path d="M42 52 Q50 59 58 52" stroke="#5b2a1e" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  const brows = f.troll ? `<path d="M37 37 L45 39 M55 39 L63 36" stroke="${hairc}" stroke-width="2.4" stroke-linecap="round"/>` : `<path d="M37 37 Q41 35 45 37 M55 37 Q59 35 63 37" stroke="${hairc}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  const eyes = f.troll ? `<path d="M38 43 h7 M55 43 h7" stroke="#1d1235" stroke-width="3" stroke-linecap="round"/>` : `<circle cx="41" cy="43" r="2.8" fill="#1d1235"/><circle cx="59" cy="43" r="2.8" fill="#1d1235"/>`;
  const lips = woman ? `<path d="M44 53 Q50 57 56 53" stroke="#c2415d" stroke-width="2.2" fill="none" stroke-linecap="round"/>` : "";
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
    <rect width="100" height="100" fill="${bg}"/>
    ${back}
    <path d="M18 100 Q20 74 50 72 Q80 74 82 100z" fill="${shirt}"/>
    <rect x="44" y="58" width="12" height="16" rx="5" fill="${skin}"/>
    <ellipse cx="50" cy="44" rx="20" ry="23" fill="${skin}"/>
    <ellipse cx="30" cy="46" rx="3.5" ry="5" fill="${skin}"/><ellipse cx="70" cy="46" rx="3.5" ry="5" fill="${skin}"/>
    ${front}${brows}${eyes}${f.troll ? mouth : (woman ? lips || mouth : mouth)}
    <circle cx="36" cy="51" r="3.5" fill="#ff7a8a" opacity=".25"/><circle cx="64" cy="51" r="3.5" fill="#ff7a8a" opacity=".25"/>
  </svg>`;
}
