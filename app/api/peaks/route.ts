import { z } from "zod";

const peaksRequestSchema = z.object({
  transcript: z.string().min(20),
  maxPeaks: z.number().int().min(1).max(10).default(5),
});

const HOOK_WORDS = [
  "secret",
  "trick",
  "mistake",
  "never",
  "always",
  "exact",
  "wins",
  "drops",
  "hack",
  "stop",
  "why",
  "how",
];

function parseTimestampToSec(line: string): number | null {
  const match = line.match(/\[(\d{1,2}):(\d{2})\]/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = peaksRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const lines = parsed.data.transcript
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const scored = lines.map((line, idx) => {
      const lower = line.toLowerCase();
      const keywordHits = HOOK_WORDS.filter((w) => lower.includes(w)).length;
      const exclaimBonus = line.includes("!") ? 1 : 0;
      const questionBonus = line.includes("?") ? 1 : 0;
      const score = Math.min(100, 40 + keywordHits * 15 + exclaimBonus * 10 + questionBonus * 10);
      const startSec = parseTimestampToSec(line) ?? idx * 15;
      return {
        index: idx,
        startSec,
        endSec: startSec + 30,
        score,
        text: line.replace(/^\[\d{1,2}:\d{2}\]\s*/, ""),
      };
    });

    const peaks = scored
      .sort((a, b) => b.score - a.score)
      .slice(0, parsed.data.maxPeaks)
      .sort((a, b) => a.startSec - b.startSec);

    return Response.json({ totalLines: lines.length, peaks });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to analyze peaks.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
