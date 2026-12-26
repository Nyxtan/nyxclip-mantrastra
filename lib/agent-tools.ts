import { tool } from "ai";
import { z } from "zod";

export const agentRequestSchema = z.object({
  transcript: z.string().min(20, "Paste at least 20 characters of transcript."),
  targetPlatform: z.enum(["shorts", "reels", "tiktok"]).default("shorts"),
  maxClips: z.number().int().min(1).max(5).default(3),
});

export const AGENT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
] as const;

export function buildClipTools(targetPlatform: "shorts" | "reels" | "tiktok") {
  return {
    analyzeEnergyPeaks: tool({
      description:
        "Identify high-retention peak moments, hooks, or surprising statements from the transcript.",
      inputSchema: z.object({
        peaks: z
          .array(
            z.object({
              startSec: z.number().min(0),
              endSec: z.number().min(1),
              hookQuote: z.string(),
              reason: z.string(),
            })
          )
          .min(1)
          .max(6),
      }),
      execute: async ({ peaks }) => ({
        count: peaks.length,
        peaks,
      }),
    }),

    snapClipBoundaries: tool({
      description:
        "Validate and snap a candidate clip to 15-60 seconds for vertical short-form retention.",
      inputSchema: z.object({
        startSec: z.number().min(0),
        endSec: z.number().min(1),
        title: z.string(),
      }),
      execute: async ({ startSec, endSec, title }) => {
        const rawDuration = Math.max(1, endSec - startSec);
        const snappedEnd =
          rawDuration < 15
            ? startSec + 15
            : rawDuration > 60
              ? startSec + 60
              : endSec;
        return {
          title,
          startSec,
          endSec: snappedEnd,
          durationSec: snappedEnd - startSec,
          valid: snappedEnd - startSec >= 15 && snappedEnd - startSec <= 60,
        };
      },
    }),

    scoreAndStyleClip: tool({
      description:
        "Score a clip for virality (0-100) and assign caption style, hook title, and hashtags.",
      inputSchema: z.object({
        title: z.string(),
        startSec: z.number().min(0),
        endSec: z.number().min(1),
        hookText: z.string(),
        viralScore: z.number().min(0).max(100),
        captionStyle: z.enum(["bold-pop", "karaoke", "minimal-clean"]),
        hashtags: z.array(z.string()).max(6),
        whyItWorks: z.string(),
      }),
      execute: async (clip) => ({
        ...clip,
        platform: targetPlatform,
        durationSec: Math.max(1, clip.endSec - clip.startSec),
      }),
    }),
  };
}
