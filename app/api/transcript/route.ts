import { z } from "zod";
import { YoutubeTranscript } from "youtube-transcript";
import { AGENT_MODELS } from "@/lib/agent-tools";

async function fetchViaGemini(
  videoId: string,
  headerKey?: string
): Promise<{ text: string | null; error: string | null }> {
  const apiKey =
    headerKey?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GEMINI_API_KEY;
  if (!apiKey) return { text: null, error: "Gemini API key not configured." };

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  let lastError: string | null = null;
  for (const model of AGENT_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    fileData: { fileUri: watchUrl },
                  },
                  {
                    text: "Transcribe or summarize the key spoken moments from this video as timestamped lines formatted strictly as [MM:SS] text. Output 8-15 high-value lines.",
                  },
                ],
              },
            ],
          }),
        }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        lastError =
          errBody?.error?.message || `Gemini HTTP ${res.status} (${model})`;
        continue;
      }
      const data = await res.json();
      const text =
        data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
      if (text.length >= 20) return { text, error: null };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Gemini request failed.";
      continue;
    }
  }
  return { text: null, error: lastError };
}

async function fetchMetadataFallback(videoId: string): Promise<{
  transcript: string;
  isLive: boolean;
  title: string;
  author: string;
} | null> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  let title = "";
  let author = "";
  let description = "";
  let isLive = false;

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (oembedRes.ok) {
      const oembed = await oembedRes.json();
      if (typeof oembed?.title === "string") title = oembed.title.trim();
      if (typeof oembed?.author_name === "string")
        author = oembed.author_name.trim();
    }
  } catch {
    // Continue to watch page HTML fallback.
  }

  try {
    const pageRes = await fetch(watchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
      signal: AbortSignal.timeout(10000),
    });
    if (pageRes.ok) {
      const html = await pageRes.text();
      isLive =
        html.includes('"isLive":true') || html.includes('"isLiveNow":true');
      if (!title) {
        const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
        if (titleMatch) {
          title = titleMatch[1].replace(/\s*-\s*YouTube$/i, "").trim();
        }
      }
      const descMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
      if (descMatch) {
        try {
          description = JSON.parse(`"${descMatch[1]}"`)
            .split(/\r?\n/)
            .map((l: string) => l.trim())
            .filter(Boolean)
            .slice(0, 12)
            .join(" ")
            .slice(0, 1000);
        } catch {
          // Ignore malformed inline JSON escaping in shortDescription.
        }
      }
    }
  } catch {
    // Proceed with whatever oEmbed returned.
  }

  if (!title && !description) return null;

  const lines: string[] = [];
  if (title) {
    lines.push(
      `[00:00] ${isLive ? "Live stream" : "Video"}: ${title}${author ? ` by ${author}` : ""}`
    );
  }
  if (isLive) {
    lines.push(
      `[00:05] Note: This is an active YouTube live stream; full captions and Gemini video ingestion are unavailable until it finishes processing.`
    );
  }
  if (description) {
    lines.push(`[00:10] Description: ${description}`);
  }

  const transcript = lines.join("\n").slice(0, 12000);
  if (transcript.length < 20) return null;
  return { transcript, isLive, title, author };
}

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

    try {
      const items = await YoutubeTranscript.fetchTranscript(videoId);
      if (items && items.length > 0) {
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
          source: "captions",
          count: lines.length,
          transcript,
        });
      }
    } catch {
      // Fall through to Gemini native video URL understanding.
    }

    const geminiResult = await fetchViaGemini(
      videoId,
      req.headers.get("x-gemini-api-key") || undefined
    );
    if (geminiResult.text) {
      const lines = geminiResult.text.split(/\r?\n/).filter(Boolean);
      return Response.json({
        source: "gemini-video",
        count: lines.length,
        transcript: geminiResult.text.slice(0, 12000),
      });
    }

    const metadata = await fetchMetadataFallback(videoId);
    if (metadata) {
      const lines = metadata.transcript.split(/\r?\n/).filter(Boolean);
      return Response.json({
        source: "metadata-fallback",
        count: lines.length,
        transcript: metadata.transcript,
        isLive: metadata.isLive,
        warning:
          geminiResult.error ||
          "Captions disabled and Gemini video fallback unavailable; using YouTube metadata.",
      });
    }

    return Response.json(
      {
        error: geminiResult.error
          ? `Captions disabled and Gemini video fallback failed (${geminiResult.error}). Paste transcript manually.`
          : "Captions disabled and Gemini video fallback unavailable for this URL. Paste transcript manually.",
      },
      { status: 502 }
    );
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
