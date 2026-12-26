import { z } from "zod";
import { YoutubeTranscript } from "youtube-transcript";

const transcriptRequestSchema = z.object({
  url: z.string().url("Enter a valid YouTube URL."),
});

function fmtTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function extractVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace("/", "").split("/")[0];
      return id.length === 11 ? id : null;
    }
    const v = u.searchParams.get("v");
    if (v && v.length === 11) return v;
    const match = u.pathname.match(/\/(?:live|shorts|embed|v)\/([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = transcriptRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid URL." },
        { status: 400 }
      );
    }

    const videoId = extractVideoId(parsed.data.url);
    if (!videoId) {
      return Response.json(
        { error: "Could not extract 11-character YouTube video ID from URL." },
        { status: 400 }
      );
    }

    const items = await YoutubeTranscript.fetchTranscript(videoId);
    if (!items || items.length === 0) {
      return Response.json(
        { error: "No captions found for this video. Paste transcript manually." },
        { status: 404 }
      );
    }

    // Group into ~10s lines so Gemini sees clean timestamped chunks.
    const lines: string[] = [];
    let bucketStart = Math.floor(items[0].offset / 1000);
    let bucketText: string[] = [];

    for (const item of items) {
      const sec = Math.floor(item.offset / 1000);
      if (sec - bucketStart >= 10 && bucketText.length > 0) {
        lines.push(`[${fmtTime(bucketStart)}] ${bucketText.join(" ")}`);
        bucketStart = sec;
        bucketText = [];
      }
      bucketText.push(item.text.trim());
    }
    if (bucketText.length > 0) {
      lines.push(`[${fmtTime(bucketStart)}] ${bucketText.join(" ")}`);
    }

    const transcript = lines.join("\n").slice(0, 12000);
    return Response.json({
      count: lines.length,
      transcript,
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Could not fetch captions for this URL.";
    return Response.json(
      {
        error: `${msg} (Paste transcript manually if captions are disabled.)`,
      },
      { status: 502 }
    );
  }
}
