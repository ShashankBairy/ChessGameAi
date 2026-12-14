import { Chess } from "./chess.js";
import { analyzeGame } from "./analysis.js";

const FILES = "abcdefgh";
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const VS = "︎"; // force text (not emoji) rendering
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const $ = (s) => document.querySelector(s);

const boardEl = $("#board"), sqLayer = $("#squares"), pcLayer = $("#pieces");
const game = new Chess();
const S = { human: "w", flipped: false, busy: false, over: false, selected: null, level: "medium", sound: true, token: 0, last: null, review: null, analyzing: false, ann: null, runId: 0 };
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
const MARK = { best: "", good: "", inaccuracy: "?!", mistake: "?", blunder: "??" };
function moveSpan(i, h) {
  const a = S.ann && S.ann.plies[i];
  const mk = a ? (a.cls === "best" && a.gap != null && a.gap >= 150 ? "!" : MARK[a.cls]) : "";
  const cur = S.review !== null ? S.review === i : i === h.length - 1;
  return `<span class="m${cur ? " cur" : ""}${a ? " ann" : ""}" data-ply="${i}">${h[i]}${mk ? `<span class="q c-${a.cls === "best" ? "best" : a.cls}">${mk}</span>` : ""}</span>`;
}
function renderMoves() {
  const h = game.history(); const ol = $("#moves"); ol.innerHTML = "";
  for (let i = 0; i < h.length; i += 2) {
    ol.insertAdjacentHTML("beforeend", `<li style="display:contents"><span class="n">${i / 2 + 1}.</span>${moveSpan(i, h)}${i + 1 < h.length ? moveSpan(i + 1, h) : "<span></span>"}</li>`);
  }
  if (S.review === null) ol.scrollTop = ol.scrollHeight;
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
  S.selected = null; S.last = m; resetAnalysis();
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
const canMove = () => !S.over && !S.busy && !S.analyzing && S.review === null && game.turn() === S.human;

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
  S.token++; resetAnalysis(); showTab("moves"); game.reset(); S.over = false; S.busy = false; S.selected = null; S.last = null; drag = null;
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
  if (S.analyzing) return;
  S.token++; resetAnalysis(); S.busy = false; $(".avatar.ai").classList.remove("thinking"); $("#overlay").hidden = true;
  const n = game.turn() === S.human ? 2 : 1; // undo my last move (and the reply)
  for (let i = 0; i < n; i++) game.undo();
  S.over = false; S.selected = null; const h = game.history({ verbose: true }); S.last = h.length ? h[h.length - 1] : null;
  renderAll(); updateUI(); say("");
  if (game.turn() !== S.human) aiTurn();
};
$("#flipBtn").onclick = () => { S.flipped = !S.flipped; buildSquares(); pieceEls.forEach((el, sq) => place(el, sq)); if (S.review !== null) reviewPly(S.review); else refresh(); };
$("#soundBtn").onclick = (e) => { S.sound = !S.sound; e.target.textContent = S.sound ? "🔊" : "🔇"; };


/* ---------- post-game analysis (Stockfish in the browser) ---------- */
const CATS = [["best", "Best"], ["good", "Good"], ["inaccuracy", "Inaccuracies"], ["mistake", "Mistakes"], ["blunder", "Blunders"]];
const arrowsEl = $("#arrows");
function drawArrow(from, to, color) {
  const a = xy(from), b = xy(to), x1 = a.x + .5, y1 = a.y + .5, x2 = b.x + .5, y2 = b.y + .5;
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, head = .34;
  const ex = x2 - ux * head, ey = y2 - uy * head, px = -uy, py = ux;
  arrowsEl.insertAdjacentHTML("beforeend",
    `<line x1="${x1}" y1="${y1}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width=".16" stroke-linecap="round" opacity=".88"/>` +
    `<polygon points="${x2 - ux * .04},${y2 - uy * .04} ${ex + px * .22},${ey + py * .22} ${ex - px * .22},${ey - py * .22}" fill="${color}" opacity=".9"/>`);
}
const CLS_COLOR = { best: "#6bbf3a", good: "#a3c78d", inaccuracy: "#f7c631", mistake: "#e58f2a", blunder: "#ca3431" };
function renderFen(fen) {
  pcLayer.innerHTML = ""; pieceEls.clear();
  new Chess(fen).board().forEach((row, i) => row.forEach((p, j) => { if (p) makePiece(p.type, p.color, FILES[j] + (8 - i)); }));
}
function reviewPly(i) {
  const p = S.ann.plies[i]; S.review = i; S.selected = null;
  renderFen(p.fenBefore);
  sqEls.forEach((e) => e.classList.remove("last", "sel", "check", "hint", "cap", "drop"));
  sqEls.get(p.from).classList.add("last"); sqEls.get(p.to).classList.add("last");
  arrowsEl.innerHTML = "";
  if (p.best && !p.isBest) drawArrow(p.best.slice(0, 2), p.best.slice(2, 4), CLS_COLOR.best);
  drawArrow(p.from, p.to, p.isBest ? CLS_COLOR.best : CLS_COLOR[p.cls]);
  showTab("an"); renderAnalysis(); renderMoves(); setStatus("Reviewing move " + p.num);
}
function exitReview() {
  S.review = null; arrowsEl.innerHTML = "";
  renderAll(); updateUI(); renderAnalysis();
}
function resetAnalysis() {
  S.runId++; S.analyzing = false; S.ann = null; S.review = null; arrowsEl.innerHTML = "";
  renderAnalysis();
}
function showTab(t) {
  const an = t === "an";
  $("#moves").hidden = an; $("#analysis").hidden = !an;
  $("#tabMoves").classList.toggle("on", !an); $("#tabAn").classList.toggle("on", an);
}
const label = (p) => `${p.num}${p.color === "w" ? "." : "…"} ${p.san}`;
const pawns = (cp) => (cp / 100).toFixed(1);
function renderAnalysis(prog = 0) {
  const el = $("#analysis");
  if (S.analyzing) { el.innerHTML = `<h3>Analyzing…</h3><div class="prog"><i style="width:${Math.round(prog * 100)}%"></i></div><div class="empty">Stockfish is checking every move. This takes a few seconds.</div>`; return; }
  if (!S.ann) { el.innerHTML = `<div class="empty">Play some moves, then tap “Analyze game” to see your best moves, your worst moves, and better moves you could have played.</div>`; return; }
  const { plies, summary } = S.ann, me = S.human, ai = me === "w" ? "b" : "w";
  const mine = plies.filter((p) => p.color === me);
  const worst = mine.filter((p) => p.loss > 100).sort((a, b) => b.loss - a.loss).slice(0, 3);
  const best = mine.filter((p) => p.cls === "best" && p.gap != null && p.gap >= 100).sort((a, b) => b.gap - a.gap).slice(0, 3);
  const could = mine.filter((p) => (p.cls === "inaccuracy" || p.cls === "mistake") && !worst.includes(p));
  const item = (p, text) => `<button class="item${S.review === p.ply ? " on" : ""}" data-ply="${p.ply}"><b>${label(p)}</b><span class="tag c-${p.cls}">${MARK[p.cls] || "!"}</span><small>${text}</small></button>`;
  const better = (p) => p.bestSan ? `Better: <b class="good">${p.bestSan}</b> · you lost about ${pawns(p.loss)} pawns` : `You lost about ${pawns(p.loss)} pawns`;
  let h = "";
  if (S.review !== null) {
    const p = plies[S.review];
    h += `<div class="review"><b>${label(p)}</b> — ${p.isBest ? "this was the best move." : `${p.cls}. Green arrow: best move${p.bestSan ? " (" + p.bestSan + ")" : ""}. Colored arrow: the move played.`}<br><button id="exitReview" class="primary">Back to game</button></div>`;
  }
  h += `<h3>Summary</h3><div class="sum"><span></span><span class="hd">You</span><span class="hd">Gemini</span>
    <span>Accuracy</span><span class="acc">${summary[me].accuracy.toFixed(0)}%</span><span class="acc">${summary[ai].accuracy.toFixed(0)}%</span>` +
    CATS.map(([k, n]) => `<span><i class="dot c-${k}"></i>${n}</span><span class="hd">${summary[me].counts[k]}</span><span class="hd">${summary[ai].counts[k]}</span>`).join("") + `</div>`;
  h += `<h3>Evaluation (tap to review)</h3>${graphSvg(plies)}`;
  h += `<h3>Your best moves</h3>` + (best.length ? best.map((p) => item(p, `Only move that kept your advantage (next best was ${pawns(p.gap)} pawns worse)`)).join("") : `<div class="empty">No standout moves this game.</div>`);
  h += `<h3>Your worst moves</h3>` + (worst.length ? worst.map((p) => item(p, better(p))).join("") : `<div class="empty">No big mistakes. Nice!</div>`);
  h += `<h3>Could be better</h3>` + (could.length ? could.map((p) => item(p, better(p))).join("") : `<div class="empty">Nothing else to improve.</div>`);
  el.innerHTML = h;
}
function graphSvg(plies) {
  const n = plies.length, W = 300, H = 70, ys = (v) => H / 2 - (Math.max(-600, Math.min(600, v)) / 600) * (H / 2 - 3);
  const xs = (i) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
  const pts = plies.map((p, i) => `${xs(i).toFixed(1)},${ys(p.evalWhite).toFixed(1)}`);
  const area = `0,${H / 2} ${pts.join(" ")} ${xs(n - 1)},${H / 2}`;
  const cur = S.review !== null ? `<line x1="${xs(S.review)}" x2="${xs(S.review)}" y1="0" y2="${H}" stroke="#81b64c" stroke-width="1.5"/>` : "";
  return `<svg class="graph" id="graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><rect width="${W}" height="${H / 2}" fill="#3a3a38"/><polygon points="${area}" fill="#e8e8e0" opacity=".9"/><polyline points="${pts.join(" ")}" fill="none" stroke="#fff" stroke-width="1"/><line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#888" stroke-width=".6"/>${cur}</svg>`;
}
async function runAnalysis() {
  if (S.analyzing || S.busy) return;
  const hist = game.history({ verbose: true });
  if (hist.length < 2) { showTab("an"); $("#analysis").innerHTML = `<div class="empty">Play at least one full move each, then analyze.</div>`; return; }
  const id = ++S.runId; S.analyzing = true; S.ann = null; S.review = null; arrowsEl.innerHTML = "";
  $("#overlay").hidden = true; showTab("an"); renderAnalysis(0);
  let res = null, err = null;
  try { res = await analyzeGame(hist, { depth: 11, onProgress: (p) => { if (S.runId === id) renderAnalysis(p); }, shouldStop: () => S.runId !== id }); }
  catch (e) { err = e; console.error(e); }
  if (S.runId !== id) return;
  S.analyzing = false;
  if (err || !res) { $("#analysis").innerHTML = `<div class="empty">Couldn't start the analysis engine in this browser. Please try again, or use a recent Chrome, Safari or Firefox.</div>`; return; }
  S.ann = res; renderMoves(); renderAnalysis();
}
$("#analyzeBtn").onclick = runAnalysis; $("#ovAnalyze").onclick = runAnalysis;
$("#tabMoves").onclick = () => showTab("moves"); $("#tabAn").onclick = () => showTab("an");
$("#moves").addEventListener("click", (e) => { const m = e.target.closest(".m.ann"); if (m && S.ann) reviewPly(+m.dataset.ply); });
$("#analysis").addEventListener("click", (e) => {
  if (e.target.closest("#exitReview")) return exitReview();
  const it = e.target.closest(".item"); if (it) return reviewPly(+it.dataset.ply);
  const g = e.target.closest("#graph");
  if (g && S.ann) { const r = g.getBoundingClientRect(), n = S.ann.plies.length; reviewPly(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }
});

// Tell the player up front whether Gemini is configured.
fetch("/api/health").then((r) => r.json()).then((h) => { if (!h.gemini) { const b = $("#engineBadge"); b.textContent = "no API key"; b.classList.add("fallback"); } }).catch(() => {});

newGame();
