import { z } from "zod";

const validateSchema = z.object({
  clips: z
    .array(
      z.object({
        title: z.string().min(1),
        startSec: z.number().min(0),
        endSec: z.number().min(1),
      })
    )
    .min(1)
    .max(10),
  minDurationSec: z.number().min(5).max(30).default(15),
  maxDurationSec: z.number().min(30).max(180).default(60),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = validateSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid clip payload." },
        { status: 400 }
      );
    }

    const { clips, minDurationSec, maxDurationSec } = parsed.data;
    const results = clips.map((clip) => {
      const rawDuration = Math.max(1, clip.endSec - clip.startSec);
      const snappedEnd =
        rawDuration < minDurationSec
          ? clip.startSec + minDurationSec
          : rawDuration > maxDurationSec
            ? clip.startSec + maxDurationSec
            : clip.endSec;

      return {
        title: clip.title,
        original: { startSec: clip.startSec, endSec: clip.endSec, durationSec: rawDuration },
        snapped: {
          startSec: clip.startSec,
          endSec: snappedEnd,
          durationSec: snappedEnd - clip.startSec,
        },
        adjusted: snappedEnd !== clip.endSec,
        valid: true,
      };
    });

    return Response.json({ count: results.length, results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to validate clips.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
