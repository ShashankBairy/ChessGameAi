// Cloudflare Worker: serves the static game and proxies move requests to Gemini.
// The Gemini key lives only here, as a secret (GEMINI_API_KEY). It never reaches the browser.

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

const LEVELS = {
  easy: "Play like a friendly club beginner (~800 Elo). Prefer natural developing moves, and occasionally miss tactics or leave a piece loose.",
  medium: "Play like a solid club player (~1400 Elo). Avoid blunders, but do not calculate very deeply.",
  hard: "Play like a strong tournament player (~1900 Elo). Calculate tactics carefully and play sound positional chess.",
  master: "Play as strongly as you possibly can, like a grandmaster. Calculate concrete lines deeply and pick the objectively best move.",
};

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && url.searchParams.has("test")) {
      // Temporary diagnostic: one tiny Gemini call, reports status only (never the key).
      if (!env.GEMINI_API_KEY) return json({ gemini: false });
      const model = (url.searchParams.get("model") || env.GEMINI_MODEL || "gemini-flash-latest").replace(/[^a-zA-Z0-9._-]/g, "");
      const t0 = Date.now();
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with the word ok" }] }] }),
          signal: AbortSignal.timeout(20000),
        });
        return json({ model, ms: Date.now() - t0, status: r.status, body: (await r.text()).slice(0, 400) });
      } catch (e) {
        return json({ model, fetch_error: String(e).slice(0, 200) });
      }
    }

    if (url.pathname === "/api/health") {
      return json({ ok: true, gemini: Boolean(env.GEMINI_API_KEY), model: env.GEMINI_MODEL || "gemini-flash-latest" });
    }

    if (url.pathname === "/api/move") {
      if (request.method !== "POST") return json({ error: "POST only" }, 405);
      return handleMove(request, env, url);
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleMove(request, env, url) {
  // Only allow calls from this site (stops other websites from using your key).
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== url.host) return json({ error: "forbidden" }, 403);

  if (!env.GEMINI_API_KEY) return json({ error: "no_key" }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }

  const { fen, legal, history, color, level } = body || {};
  if (typeof fen !== "string" || fen.length > 120) return json({ error: "bad_fen" }, 400);
  if (!Array.isArray(legal) || legal.length < 1 || legal.length > 256 || !legal.every((m) => typeof m === "string" && UCI.test(m)))
    return json({ error: "bad_moves" }, 400);
  const hist = Array.isArray(history) ? history.slice(-300).filter((m) => typeof m === "string" && m.length < 10) : [];
  const side = color === "b" ? "Black" : "White";
  const lvl = LEVELS[level] ? level : "medium";

  const system =
    `You are a chess opponent playing ${side}. ${LEVELS[lvl]} ` +
    `You must choose exactly one move from the provided list of legal moves (UCI format). ` +
    `Also give a very short, playful in-character comment (max 12 words) about the position or your move.`;

  const prompt =
    `Position (FEN): ${fen}\n` +
    `Moves so far (SAN): ${hist.join(" ") || "(none)"}\n` +
    `You are ${side}. Legal moves (UCI): ${legal.join(", ")}\n` +
    `Pick your move.`;

  const model = env.GEMINI_MODEL || "gemini-flash-latest";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const schemaMove = { type: "STRING" };
  if (legal.length <= 150) schemaMove.enum = legal;

  let res;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: { move: schemaMove, comment: { type: "STRING" } },
            required: ["move"],
          },
        },
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    return json({ error: "gemini_unreachable" }, 502);
  }

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    return json({ error: "gemini_error", status: res.status, detail }, 502);
  }

  let move, comment;
  try {
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const parsed = JSON.parse(text.replace(/^```json|```$/g, "").trim());
    move = String(parsed.move || "").trim().toLowerCase();
    comment = typeof parsed.comment === "string" ? parsed.comment.slice(0, 140) : "";
  } catch {
    return json({ error: "bad_gemini_response" }, 502);
  }

  if (!legal.includes(move)) return json({ error: "illegal_move_from_gemini", move }, 502);
  return json({ move, comment, model });
}
