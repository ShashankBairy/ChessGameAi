# Chess vs Gemini (Cloudflare Workers)

1. `npm install`
2. Local test: copy `.dev.vars.example` to `.dev.vars`, put your key in it, run `npm run dev`
3. Deploy:
   - `npx wrangler login`
   - `npx wrangler secret put GEMINI_API_KEY`   (paste your key when asked)
   - `npm run deploy`

Change the model with `GEMINI_MODEL` in wrangler.jsonc.
If Gemini is unreachable or the key is missing, the game falls back to a small built-in engine.

## Game analysis
"Analyze game" runs Stockfish (WASM, in the browser) over every move and lists best moves, worst moves and better alternatives.
Stockfish is GPL-3.0 licensed (see `public/engine/COPYING-stockfish.txt`; source: https://github.com/nmrugg/stockfish.js).
