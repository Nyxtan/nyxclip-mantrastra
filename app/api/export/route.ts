import { z } from "zod";
import { buildSrtFromClips } from "@/lib/export-utils.mjs";

const exportSchema = z.object({
  format: z.enum(["srt", "json", "md"]).default("srt"),
  platform: z.enum(["shorts", "reels", "tiktok"]).default("shorts"),
  clips: z
    .array(
      z.object({
        title: z.string(),
        startSec: z.number().min(0),
        endSec: z.number().min(1),
        hookText: z.string(),
        viralScore: z.number().min(0).max(100).optional(),
        hashtags: z.array(z.string()).optional(),
      })
    )
    .min(1),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = exportSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid export payload." },
        { status: 400 }
      );
    }

    const { format, platform, clips } = parsed.data;

    if (format === "srt") {
      return new Response(buildSrtFromClips(clips), {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="nyxclip-subtitles.srt"',
        },
      });
    }

    if (format === "md") {
      const lines = clips.map(
        (c, i) =>
          `## ${i + 1}. ${c.title} (${c.startSec}s - ${c.endSec}s)\n- Score: ${c.viralScore ?? "N/A"}/100\n- Hook: "${c.hookText}"\n- Hashtags: ${(c.hashtags || []).join(" ")}`
      );
      const md = `# NyxClip Plan (${platform})\n\n${lines.join("\n\n")}\n`;
      return new Response(md, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="nyxclip-plan.md"',
        },
      });
    }

    return new Response(JSON.stringify({ platform, clips }, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="nyxclip-plan.json"',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Export failed.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
