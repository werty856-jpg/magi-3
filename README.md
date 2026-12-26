# MAGI-3

EVA / NERV-inspired three-agent collaborative decision web app.

Input a decision topic, and three independent AI cores — **MELCHIOR-1** (science & logic)、**BALTHASAR-2** (reality & execution)、**CASPER-3** (humanity & ethics) — analyze it in three rounds: independent analysis → cross-examination → final vote, then a server-side rule decides the verdict.

![MAGI-3 main screen](docs/screenshots/main.png)

## Features

- **Three AI cores, three rounds** — independent analysis → cross-examination → final vote, with each core using its own endpoint, API key and model (any OpenAI-compatible Chat Completions provider).
- **Voting rules** — `多数决 2/3` (majority) or `全员一致` (unanimous; any opposing core triggers a one-vote veto).
- **EVA-style interface** — NERV HUD radar background, three diamond cores, scanlines, boot self-check overlay, synthesized boot / deliberation / verdict sound effects, and a red LCL tide background when all three cores reject.
- **Stance timeline** — each core's stance across the three rounds (`立場：A → B → C`), with a `立場変更` badge when a core changes position.
- **Decision history (HISTORY)** — every result is saved locally (`magi-history.json`, max 50). View, re-run, delete or clear records from the history panel.
- **Export** — save the report as a PNG card (Canvas 2D) or copy it as Markdown.
- **API configuration UI** — presets for DeepSeek / Moonshot / 通义千问 / OpenAI, per-core URL/key/model fields and a **Test connection** button (`LINK OK` / `FAILED` with reason).
- **Mock mode** — a built-in mock chat-completions endpoint for trying the app without any API key.
- **EVA easter eggs** — keyword-triggered banners (自爆 / 使徒 / 人类补完 / AT力场 / LCL / 初号机), a siren when all cores reject, and a 「使徒随机议题」 random-topic button.
- **Optional Windows launcher** — see [`windows-launcher/`](windows-launcher/README.md).

## Tech stack

- Next.js 15 (App Router), React 19, TypeScript
- Plain CSS (`app/globals.css`) — no UI library
- No extra runtime dependencies; calls OpenAI-compatible APIs with `fetch`

## Requirements

- Node.js 20.9+
- Three OpenAI-compatible chat completion endpoints (or use mock mode)

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Configure the API

**Option A — in the app**: click `⚙ CONFIG` in the top bar, pick a preset (e.g. DeepSeek) or fill each core's API URL / API Key / Model, click `🔌 测试连接` to verify, then `💾 保存配置`. This writes `magi-config.json` in the project root (git-ignored).

**Option B — environment variables**: copy `.env.example` to `.env.local` and fill in all three cores:

```env
MAGI_MELCHIOR_BASE_URL=https://api.deepseek.com/v1
MAGI_MELCHIOR_API_KEY=your_key
MAGI_MELCHIOR_MODEL=deepseek-chat

MAGI_BALTHASAR_BASE_URL=https://api.deepseek.com/v1
MAGI_BALTHASAR_API_KEY=your_key
MAGI_BALTHASAR_MODEL=deepseek-chat

MAGI_CASPER_BASE_URL=https://api.deepseek.com/v1
MAGI_CASPER_API_KEY=your_key
MAGI_CASPER_MODEL=deepseek-chat

# Optional request timeout in milliseconds (default 90000)
MAGI_TIMEOUT_MS=90000
```

`BASE_URL` is the API root, normally ending in `/v1`. Do **not** append `/chat/completions`; the server adds it.

## Mock mode (no API key needed)

Point all three cores at the built-in mock endpoint:

- API URL: `http://localhost:3000/api/mock`
- API Key: any non-empty string (e.g. `mock_key`)
- Model: any non-empty string (e.g. `mock-model`)

The mock simulates the three rounds (with a short delay each) and includes two demo scenarios:

- Topic containing 「**全员反对**」 → all three cores reject → LCL red-tide background
- Topic containing 「**自爆**」 → MELCHIOR / BALTHASAR approve, CASPER rejects (switch `RULE` to 全员一致 to see `MAGI 一票否決`)

## How the decision cycle works

1. Parallel independent analysis from the three cores.
2. Parallel cross-examination: each core receives the other two initial analyses.
3. Parallel final vote after reviewing all cross-examinations.
4. The server computes the verdict from the explicit final-vote labels using the selected rule (majority or unanimous).

Each core uses its own endpoint, API key, and model. The app calls the OpenAI-compatible `POST /chat/completions` interface directly with `fetch`.

## Result screen

![MAGI-3 verdict](docs/screenshots/result.png)

![Stance timeline per core](docs/screenshots/stance.png)

![LCL background when all cores reject](docs/screenshots/lcl.png)

![Deliberation in progress](docs/screenshots/analyzing.png)

## API routes

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/debate` | POST | Run the three-round debate (`{ topic, rule }`) |
| `/api/config` | GET / POST | Read (masked) / save per-core API configuration |
| `/api/config/test` | POST | Test connectivity of the three cores (`LINK OK` / `FAILED`) |
| `/api/history` | GET / POST / DELETE | List / save / delete (`?id=`) / clear (`?all=1`) decision history |
| `/api/mock/chat/completions` | POST | Built-in mock OpenAI-compatible endpoint |

## Project structure

```
app/
  page.tsx                    # main UI (client component)
  globals.css                 # EVA-style styles & animations
  layout.tsx
  api/
    debate/route.ts           # three-round debate orchestration
    config/route.ts           # read/save API config
    config/test/route.ts      # connection test
    history/route.ts          # decision history
    mock/chat/completions/route.ts  # mock provider
windows-launcher/             # optional C# launcher that packages the app as a single .exe
docs/screenshots/             # README screenshots
```

## Security notes

- API keys are only read server-side (env vars / `magi-config.json`) and are never returned by `GET /api/config` (it returns `apiKey: ""` plus `_hasKey`).
- Never prefix secrets with `NEXT_PUBLIC_`.
- Do not commit `.env.local`, `magi-config.json` or `magi-history.json` (all are in `.gitignore`).
- This is a single-user local tool. Before exposing it publicly, add authentication, rate limiting, request logging with secret redaction, and a persistent database.

## Known limitations

- The three rounds are returned as one completed request; token-by-token streaming is not implemented.
- The verdict reflects the models' explicit final-vote labels, not objective correctness.
- No auth, multi-user support, or remote history sync.
- Model/provider compatibility varies; providers must support the OpenAI-style Chat Completions request/response shape.

## Windows desktop app

See [`windows-launcher/README.md`](windows-launcher/README.md) for building the optional single-file `MAGI-3.exe` launcher.
