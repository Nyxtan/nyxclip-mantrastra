# NyxClip Agent

Agentic short-form video clip director built with **Next.js (App Router)**, **Vercel AI SDK**, **Google Gemini**, **Zod**, and **Tailwind CSS**.

## Architecture
- **Frontend (`app/page.tsx`):** Studio UI to paste video transcripts, select target platform (`shorts`, `reels`, `tiktok`), view scored clip cards, copy captions/hashtags, and inspect the collapsible **Technical Agent Trace**.
- **Agent Backend (`app/api/agent/route.ts`):** Multi-step tool-calling loop (`stepCountIs(5)`) with automatic Gemini model fallback (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` -> `gemini-flash-lite-latest`).
- **Tools (`lib/agent-tools.ts`):** Zod-validated tools:
  - `analyzeEnergyPeaks` — extracts high-retention hook moments.
  - `snapClipBoundaries` — snaps clip windows to 15–60 seconds.
  - `scoreAndStyleClip` — scores virality (0–100), sets caption style & hashtags.
- **Utility APIs:**
  - `GET /api/health` — runtime & Gemini config check.
  - `POST /api/peaks` — fast deterministic peak-keyword scorer.
  - `POST /api/clips/validate` — validates & snaps clip boundaries.

## Local Setup
```bash
npm install
# Create .env.local with:
# GEMINI_API_KEY=your_gemini_api_key_here
npm run dev
```

## Deploy on Vercel
1. Import `Nyxtan/nyxclip-mantrastra` in Vercel.
2. Add `GEMINI_API_KEY` in **Project Settings → Environment Variables**.
3. Deploy.
