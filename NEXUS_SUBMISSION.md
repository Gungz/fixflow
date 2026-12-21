# Fireworks Ultra-Fast Buildathon — Copy-Paste Answers

## What did you build on? (under 1000 chars)

```text
Built from scratch in a fresh repo — not a fork, no starter template.

APIs/services:
- Convex: realtime sessions, queries/mutations/actions, HTTP webhook endpoint, dev deployment.
- Nebius Token Factory (OpenAI-compatible chat completions, zai-org/GLM-5.3-Flash) for streaming diagnosis boards.
- OpenUI (@openuidev/react-lang + @openuidev/lang-core) for the live one-tap component board.
- Firecrawl: scrapes pasted manual/support URLs to markdown.
- Luxor Sandbox (luxor-ai Python SDK) via our FastAPI worker; runs verification code and returns real sandbox_id receipts.
- Linq (@linqapp/sdk v3 API + standardwebhooks): inbound SMS/iMessage webhook and reply links.

Stack/tools: Next.js 16, React 19, TypeScript, Zod, Vitest + React Testing Library + convex-test, Playwright, Python/FastAPI/uv + pytest. Cloudflare quick tunnels expose the local app/worker for the live demo. Built with OpenCode.
```

## 180-character project overview

```text
FixFlow turns repair symptoms or manual URLs into live one-tap diagnostic boards with safety gates, timers, and sandbox-verified receipts.
```

## Notes before submitting

- Only claim Fireworks Nexus usage if you genuinely used it — the track requires 2 redacted Nexus screenshots (`Analytics → Usage` and `Savings`) with your Nexus Account ID visible. Do not fabricate Nexus usage.
- Demo video must use a human voice (no AI voiceover).
- Repo must be public; never commit `.env.local` or secrets.
