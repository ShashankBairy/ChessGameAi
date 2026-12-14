import { Chess } from "./chess.js";

const FILES = "abcdefgh";
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const VS = "︎"; // force text (not emoji) rendering
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const $ = (s) => document.querySelector(s);

const boardEl = $("#board"), sqLayer = $("#squares"), pcLayer = $("#pieces");
const game = new Chess();
const S = { human: "w", flipped: false, busy: false, over: false, selected: null, level: "medium", sound: true, token: 0, last: null };
const pieceEls = new Map(); // square -> element
const sqEls = new Map();    // square -> element
let drag = null;

/* ---------- geometry ---------- */
const xy = (sq) => {
  const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
  return { x: S.flipped ? 7 - f : f, y: S.flipped ? r : 7 - r };
};
const sqAt = (x, y) => {
  const f = S.flipped ? 7 - x : x, r = S.flipped ? y : 7 - y;
  return FILES[f] + (r + 1);
};
function sqFromPoint(cx, cy) {
  const b = boardEl.getBoundingClientRect(), s = b.width / 8;
  const x = Math.floor((cx - b.left) / s), y = Math.floor((cy - b.top) / s);
  return x < 0 || y < 0 || x > 7 || y > 7 ? null : sqAt(x, y);
}

/* ---------- build board ---------- */
function buildSquares() {
  sqLayer.innerHTML = ""; sqEls.clear();
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const sq = sqAt(x, y), f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
    const d = document.createElement("div");
    d.className = "sq " + ((f + r) % 2 === 0 ? "dark" : "light");
    d.dataset.sq = sq;
    if (x === 0) d.insertAdjacentHTML("beforeend", `<span class="co r">${sq[1]}</span>`);
    if (y === 7) d.insertAdjacentHTML("beforeend", `<span class="co f">${sq[0]}</span>`);
    sqLayer.appendChild(d); sqEls.set(sq, d);
  }
}
function place(el, sq) {
  const { x, y } = xy(sq);
  el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  el.dataset.sq = sq;
}
function makePiece(type, color, sq) {
  const el = document.createElement("div");
  el.className = `piece ${color}`;
  el.textContent = GLYPH[type] + VS;
  el.dataset.type = type;
  el.style.transition = "none"; place(el, sq);
  pcLayer.appendChild(el); void el.offsetWidth; el.style.transition = "";
  pieceEls.set(sq, el);
  return el;
}
function renderAll() {
  pcLayer.innerHTML = ""; pieceEls.clear();
  game.board().forEach((row, i) => row.forEach((p, j) => { if (p) makePiece(p.type, p.color, FILES[j] + (8 - i)); }));
}

/* ---------- move visuals ---------- */
function applyVisual(m) {
  const el = pieceEls.get(m.from);
  if (!el) { renderAll(); return; }
  pieceEls.delete(m.from);
  const capSq = m.flags.includes("e") ? m.to[0] + m.from[1] : m.to;
  const cap = pieceEls.get(capSq);
  if (cap) { pieceEls.delete(capSq); cap.classList.add("gone"); setTimeout(() => cap.remove(), 260); }
  if (m.flags.includes("k") || m.flags.includes("q")) {
    const rank = m.from[1], kingside = m.flags.includes("k");
    const rf = (kingside ? "h" : "a") + rank, rt = (kingside ? "f" : "d") + rank;
    const rook = pieceEls.get(rf);
    if (rook) { pieceEls.delete(rf); place(rook, rt); pieceEls.set(rt, rook); }
  }
  el.style.transition = ""; el.classList.remove("drag");
  el.classList.add("moving"); place(el, m.to); pieceEls.set(m.to, el);
  setTimeout(() => { el.classList.remove("moving"); el.classList.add("land"); setTimeout(() => el.classList.remove("land"), 350); }, 270);
  if (m.promotion) setTimeout(() => {
    el.textContent = GLYPH[m.promotion] + VS; el.dataset.type = m.promotion;
    el.classList.add("promote"); setTimeout(() => el.classList.remove("promote"), 520);
  }, 240);
}

/* ---------- highlights / UI ---------- */
function refresh() {
  sqEls.forEach((e) => e.classList.remove("last", "sel", "check", "hint", "cap", "drop"));
  if (S.last) { sqEls.get(S.last.from).classList.add("last"); sqEls.get(S.last.to).classList.add("last"); }
  if (S.selected) {
    sqEls.get(S.selected).classList.add("sel");
    game.moves({ square: S.selected, verbose: true }).forEach((m) => {
      const e = sqEls.get(m.to); e.classList.add("hint"); if (m.captured) e.classList.add("cap");
    });
  }
  if (game.inCheck()) {
    for (const row of game.board()) for (const p of row) if (p && p.type === "k" && p.color === game.turn()) sqEls.get(p.square).classList.add("check");
  }
}
function renderMoves() {
  const h = game.history(); const ol = $("#moves"); ol.innerHTML = "";
  for (let i = 0; i < h.length; i += 2) {
    ol.insertAdjacentHTML("beforeend", `<li style="display:contents"><span class="n">${i / 2 + 1}.</span><span class="m${i === h.length - 1 ? " cur" : ""}">${h[i]}</span><span class="m${i + 1 === h.length - 1 ? " cur" : ""}">${h[i + 1] || ""}</span></li>`);
  }
  ol.scrollTop = ol.scrollHeight;
}
function renderCaptured() {
  const taken = { w: [], b: [] }; // pieces captured BY color
  for (const m of game.history({ verbose: true })) if (m.captured) taken[m.color].push(m.captured);
  const order = "qrbnp";
  const fmt = (arr) => arr.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((t) => GLYPH[t] + VS).join("");
  const sum = (a) => a.reduce((s, t) => s + VALUE[t], 0);
  const me = S.human, ai = me === "w" ? "b" : "w";
  const diff = sum(taken[me]) - sum(taken[ai]);
  $("#capBottom").innerHTML = fmt(taken[me]) + (diff > 0 ? `<span class="adv">+${diff}</span>` : "");
  $("#capTop").innerHTML = fmt(taken[ai]) + (diff < 0 ? `<span class="adv">+${-diff}</span>` : "");
}
function setStatus(t, hot = false) { const s = $("#status"); s.textContent = t; s.classList.toggle("hot", hot); }
function say(text) {
  const b = $("#bubble"); b.classList.remove("show");
  if (!text) return;
  setTimeout(() => { b.textContent = text; b.classList.add("show"); }, 120);
}
function updateUI() {
  refresh(); renderMoves(); renderCaptured();
  if (S.over) return;
  if (game.turn() === S.human) setStatus(game.inCheck() ? "Check! Your move" : "Your move", game.inCheck());
}

/* ---------- sound ---------- */
let actx;
function tone(f, d = 0.07, type = "triangle", v = 0.07, delay = 0) {
  if (!S.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d);
  } catch {}
}
const sfx = {
  move: () => { tone(330, 0.07); tone(220, 0.09, "sine", 0.06, 0.05); },
  capture: () => { tone(160, 0.12, "square", 0.06); tone(90, 0.15, "sawtooth", 0.05, 0.03); },
  check: () => { tone(660, 0.1, "square", 0.05); tone(880, 0.14, "square", 0.05, 0.1); },
  end: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, "triangle", 0.07, i * 0.12)),
};

/* ---------- moving ---------- */
function commit(from, to, promotion) {
  const m = game.move({ from, to, promotion });
  S.selected = null; S.last = m;
  applyVisual(m);
  if (game.isCheckmate() || game.isGameOver()) sfx.end(); else if (game.inCheck()) sfx.check(); else if (m.captured) sfx.capture(); else sfx.move();
  updateUI();
  if (checkEnd()) return;
  if (game.turn() !== S.human) aiTurn();
}
function checkEnd() {
  if (!game.isGameOver()) return false;
  S.over = true; S.busy = false;
  let title, sub = "";
  if (game.isCheckmate()) {
    const humanWon = game.turn() !== S.human;
    title = humanWon ? "You win! 🎉" : "Gemini wins"; sub = "Checkmate";
    const winner = humanWon ? S.human : (S.human === "w" ? "b" : "w");
    pieceEls.forEach((el) => { if (el.classList.contains(winner)) el.classList.add("winner"); });
  } else {
    title = "Draw";
    sub = game.isStalemate() ? "Stalemate" : game.isThreefoldRepetition() ? "Threefold repetition" : game.isInsufficientMaterial() ? "Insufficient material" : "50-move rule";
  }
  setStatus(title);
  setTimeout(() => { $("#ovTitle").textContent = title; $("#ovSub").textContent = sub; $("#overlay").hidden = false; }, 1100);
  return true;
}
function askPromotion(color) {
  return new Promise((res) => {
    const box = $("#promo"); box.innerHTML = ""; box.hidden = false;
    ["q", "r", "b", "n"].forEach((t) => {
      const b = document.createElement("button"); b.textContent = GLYPH[t] + VS;
      b.onclick = () => { box.hidden = true; res(t); }; box.appendChild(b);
    });
  });
}
async function tryMove(from, to) {
  const cands = game.moves({ square: from, verbose: true }).filter((m) => m.to === to);
  if (!cands.length) return false;
  let promo;
  if (cands[0].promotion) promo = await askPromotion(game.turn());
  commit(from, to, promo);
  return true;
}
const canMove = () => !S.over && !S.busy && game.turn() === S.human;

/* ---------- input (click + drag) ---------- */
boardEl.addEventListener("pointerdown", async (e) => {
  if (!canMove() || e.target.closest("#promo")) return;
  const sq = sqFromPoint(e.clientX, e.clientY); if (!sq) return;
  if (S.selected && S.selected !== sq) {
    const legal = game.moves({ square: S.selected, verbose: true }).some((m) => m.to === sq);
    if (legal) { await tryMove(S.selected, sq); return; }
  }
  const p = game.get(sq);
  if (p && p.color === S.human) {
    S.selected = sq; refresh();
    const el = pieceEls.get(sq);
    drag = { el, from: sq, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
    boardEl.setPointerCapture(e.pointerId);
  } else { S.selected = null; refresh(); }
});
boardEl.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
  drag.moved = true; drag.el.classList.add("drag");
  const b = boardEl.getBoundingClientRect(), s = b.width / 8;
  drag.el.style.transform = `translate(${e.clientX - b.left - s / 2}px, ${e.clientY - b.top - s / 2}px)`;
  sqEls.forEach((el) => el.classList.remove("drop"));
  const t = sqFromPoint(e.clientX, e.clientY);
  if (t && game.moves({ square: drag.from, verbose: true }).some((m) => m.to === t)) sqEls.get(t).classList.add("drop");
});
boardEl.addEventListener("pointerup", async (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null; sqEls.forEach((el) => el.classList.remove("drop"));
  d.el.classList.remove("drag");
  if (!d.moved) return;
  const t = sqFromPoint(e.clientX, e.clientY);
  const ok = t && t !== d.from && (await tryMove(d.from, t));
  if (!ok) place(d.el, d.from);
});
boardEl.addEventListener("pointercancel", () => { if (drag) { place(drag.el, drag.from); drag.el.classList.remove("drag"); drag = null; } });

/* ---------- AI: Gemini via Worker, with built-in fallback ---------- */
const uci = (m) => m.from + m.to + (m.promotion || "");
async function askGemini() {
  const legal = game.moves({ verbose: true }).map(uci);
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const r = await fetch("/api/move", {
      method: "POST", headers: { "content-type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({ fen: game.fen(), legal, history: game.history(), color: game.turn(), level: S.level }),
    });
    if (!r.ok) throw new Error("api " + r.status);
    const j = await r.json();
    if (!legal.includes(j.move)) throw new Error("illegal");
    return { move: j.move, comment: j.comment };
  } finally { clearTimeout(t); }
}

// Small alpha-beta engine, used only if Gemini is unreachable or has no key.
const PV = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
function evalSide(g) {
  let s = 0;
  g.board().forEach((row, y) => row.forEach((p, x) => {
    if (!p) return;
    const c = 7 - Math.abs(x - 3.5) - Math.abs(y - 3.5) - 1; // centrality 0..6
    let v = PV[p.type] + (p.type === "n" || p.type === "b" ? c * 5 : p.type === "p" ? c * 2 + (p.color === "w" ? 7 - y : y) * 4 : 0);
    s += p.color === "w" ? v : -v;
  }));
  return g.turn() === "w" ? s : -s;
}
function negamax(g, d, a, b) {
  const ms = g.moves({ verbose: true });
  if (!ms.length) return g.isCheckmate() ? -99999 - d : 0;
  if (d === 0) return evalSide(g);
  ms.sort((m, n) => (n.captured ? PV[n.captured] : 0) - (m.captured ? PV[m.captured] : 0));
  let best = -Infinity;
  for (const m of ms) {
    g.move({ from: m.from, to: m.to, promotion: m.promotion });
    const v = -negamax(g, d - 1, -b, -a); g.undo();
    if (v > best) best = v; if (v > a) a = v; if (a >= b) break;
  }
  return best;
}
function localMove() {
  const depth = { easy: 1, medium: 2, hard: 3, master: 3 }[S.level] || 2;
  const g = new Chess(game.fen()); const ms = g.moves({ verbose: true });
  const noise = S.level === "easy" ? 80 : 8;
  let best = null, bv = -Infinity;
  for (const m of ms) {
    g.move({ from: m.from, to: m.to, promotion: m.promotion });
    const v = -negamax(g, depth - 1, -Infinity, Infinity) + Math.random() * noise; g.undo();
    if (v > bv) { bv = v; best = m; }
  }
  return uci(best);
}

async function aiTurn() {
  S.busy = true; const token = ++S.token;
  setStatus("Gemini is thinking…"); $(".avatar.ai").classList.add("thinking"); say("");
  const t0 = Date.now(); let res, fallback = false;
  try { res = await askGemini(); }
  catch (err) { console.warn("Gemini unavailable, using built-in engine:", err.message); fallback = true; await new Promise((r) => setTimeout(r, 30)); res = { move: localMove(), comment: "" }; }
  const wait = 800 - (Date.now() - t0); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (token !== S.token) return; // game was reset/undone meanwhile
  $(".avatar.ai").classList.remove("thinking");
  const badge = $("#engineBadge"); badge.textContent = fallback ? "offline engine" : "Gemini"; badge.classList.toggle("fallback", fallback);
  S.busy = false;
  const u = res.move;
  commit(u.slice(0, 2), u.slice(2, 4), u[4]);
  say(res.comment || (fallback ? "Gemini is unreachable, so I'm using my backup brain." : ""));
}

/* ---------- controls ---------- */
function newGame() {
  S.token++; game.reset(); S.over = false; S.busy = false; S.selected = null; S.last = null; drag = null;
  const sel = $("#side").value; S.human = sel === "r" ? (Math.random() < 0.5 ? "w" : "b") : sel;
  S.level = $("#level").value; S.flipped = S.human === "b";
  $("#overlay").hidden = true; $("#promo").hidden = true; say(""); $(".avatar.ai").classList.remove("thinking");
  buildSquares(); renderAll(); updateUI();
  if (game.turn() !== S.human) aiTurn();
}
$("#newBtn").onclick = newGame; $("#ovNew").onclick = newGame;
$("#level").onchange = () => { S.level = $("#level").value; };
$("#undoBtn").onclick = () => {
  if (S.busy && game.turn() === S.human) return;
  S.token++; S.busy = false; $(".avatar.ai").classList.remove("thinking"); $("#overlay").hidden = true;
  const n = game.turn() === S.human ? 2 : 1; // undo my last move (and the reply)
  for (let i = 0; i < n; i++) game.undo();
  S.over = false; S.selected = null; const h = game.history({ verbose: true }); S.last = h.length ? h[h.length - 1] : null;
  renderAll(); updateUI(); say("");
  if (game.turn() !== S.human) aiTurn();
};
$("#flipBtn").onclick = () => { S.flipped = !S.flipped; buildSquares(); pieceEls.forEach((el, sq) => place(el, sq)); refresh(); };
$("#soundBtn").onclick = (e) => { S.sound = !S.sound; e.target.textContent = S.sound ? "🔊" : "🔇"; };

// Tell the player up front whether Gemini is configured.
fetch("/api/health").then((r) => r.json()).then((h) => { if (!h.gemini) { const b = $("#engineBadge"); b.textContent = "no API key"; b.classList.add("fallback"); } }).catch(() => {});

newGame();
