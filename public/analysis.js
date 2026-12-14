// Post-game analysis with Stockfish (WASM, runs in the browser, no server needed).
import { Chess } from "./chess.js";

const CLAMP = 1000;
const clamp = (v) => Math.max(-CLAMP, Math.min(CLAMP, v));

class Engine {
  constructor() {
    this.w = new Worker("engine/stockfish-19-lite-single.js");
    this.listener = null;
    this.w.onmessage = (e) => this.listener && this.listener(typeof e.data === "string" ? e.data : String(e.data));
  }
  send(c) { this.w.postMessage(c); }
  waitFor(word) {
    return new Promise((res) => { this.listener = (l) => { if (l.startsWith(word)) { this.listener = null; res(l); } }; });
  }
  async init() {
    this.send("uci"); await this.waitFor("uciok");
    this.send("setoption name Hash value 16");
    this.send("setoption name MultiPV value 2");
    this.send("isready"); await this.waitFor("readyok");
  }
  search(fen, depth) {
    return new Promise((res) => {
      const lines = {};
      this.listener = (l) => {
        if (l.startsWith("info") && l.includes(" score ") && l.includes(" pv ")) {
          const mpv = +(/ multipv (\d+)/.exec(l)?.[1] || 1);
          const m = / score (cp|mate) (-?\d+)/.exec(l);
          const pv = / pv (\S+)/.exec(l)?.[1];
          if (m && pv) lines[mpv] = { cp: m[1] === "cp" ? +m[2] : (m[2] > 0 ? 1 : -1) * (10000 - Math.abs(+m[2]) * 10), pv };
        } else if (l.startsWith("bestmove")) { this.listener = null; res(lines); }
      };
      this.send("ucinewgame"); this.send("position fen " + fen); this.send("go depth " + depth);
    });
  }
  stop() { try { this.w.terminate(); } catch {} }
}

const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const moveAccuracy = (before, after) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, before - after)) - 3.1669));

export function classify(loss, playedIsBest) {
  if (playedIsBest || loss <= 10) return "best";
  if (loss <= 50) return "good";
  if (loss <= 100) return "inaccuracy";
  if (loss <= 250) return "mistake";
  return "blunder";
}

// moves: chess.js verbose history. Returns { plies, summary }.
export async function analyzeGame(moves, { depth = 11, onProgress, shouldStop } = {}) {
  const fens = [moves[0].before, ...moves.map((m) => m.after)];
  const eng = new Engine();
  try {
    await eng.init();
    const evals = []; // side-to-move perspective
    for (let i = 0; i < fens.length; i++) {
      if (shouldStop && shouldStop()) return null;
      const g = new Chess(fens[i]);
      if (g.isCheckmate()) evals.push({ cp: -10000, best: null, gap: null });
      else if (g.isGameOver()) evals.push({ cp: 0, best: null, gap: null });
      else {
        const lines = await eng.search(fens[i], depth);
        const l1 = lines[1], l2 = lines[2];
        evals.push({ cp: l1 ? l1.cp : 0, best: l1 ? l1.pv : null, gap: l1 && l2 ? l1.cp - l2.cp : null });
      }
      onProgress && onProgress((i + 1) / fens.length);
    }
    const plies = moves.map((m, i) => {
      const e0 = clamp(evals[i].cp), e1 = clamp(evals[i + 1].cp);
      const loss = Math.max(0, e0 + e1);
      const played = m.from + m.to + (m.promotion || "");
      const best = evals[i].best;
      const isBest = played === best;
      let bestSan = null;
      if (best) { try { bestSan = new Chess(fens[i]).move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }).san; } catch {} }
      const sign = m.color === "w" ? 1 : -1;
      return {
        ply: i, color: m.color, san: m.san, from: m.from, to: m.to, uci: played,
        best, bestSan, isBest, loss, cls: classify(loss, isBest),
        gap: isBest ? evals[i].gap : null,
        evalWhite: 0,
        acc: moveAccuracy(winPct(e0), winPct(-e1)),
        fenBefore: fens[i], fenAfter: fens[i + 1], num: Math.floor(i / 2) + 1,
      };
    });
    // evaluation after each ply from White's point of view
    plies.forEach((p, i) => { const stmAfter = i % 2 === 0 ? "b" : "w"; const v = clamp(evals[i + 1].cp); p.evalWhite = stmAfter === "w" ? v : -v; });
    const summary = {};
    for (const c of ["w", "b"]) {
      const mine = plies.filter((p) => p.color === c);
      const counts = { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
      mine.forEach((p) => counts[p.cls]++);
      summary[c] = { counts, accuracy: mine.length ? mine.reduce((s, p) => s + p.acc, 0) / mine.length : 0 };
    }
    return { plies, summary, startEval: clamp(evals[0].cp) };
  } finally { eng.stop(); }
}
