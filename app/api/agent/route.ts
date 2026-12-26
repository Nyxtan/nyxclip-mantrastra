import { generateText, stepCountIs, tool } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";

const requestSchema = z.object({
  transcript: z.string().min(20, "Paste at least 20 characters of transcript."),
  targetPlatform: z.enum(["shorts", "reels", "tiktok"]).default("shorts"),
  maxClips: z.number().int().min(1).max(5).default(3),
});

const MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
] as const;

export async function POST(req: Request) {
  try {
    const apiKey =
      process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json(
        { error: "Missing GEMINI_API_KEY in environment." },
        { status: 500 }
      );
    }

    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { transcript, targetPlatform, maxClips } = parsed.data;
    const google = createGoogleGenerativeAI({ apiKey });

    const tools = {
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

    const systemPrompt = `You are NyxClip Agent, an autonomous short-form video clipping director for ${targetPlatform}.
Given a video transcript (with or without timestamps):
1. Call analyzeEnergyPeaks to find the strongest hook moments.
2. Call snapClipBoundaries for up to ${maxClips} best clips to validate 15-60s duration.
3. Call scoreAndStyleClip for each validated clip.
4. End with a short 2-sentence summary of the editing plan.
Never invent quotes that are not in the transcript.`;

    let lastError: unknown = null;
    for (const modelName of MODELS) {
      try {
        const result = await generateText({
          model: google(modelName),
          system: systemPrompt,
          prompt: `Transcript:\n${transcript}`,
          tools,
          stopWhen: stepCountIs(5),
        });

        const clips: Array<Record<string, unknown>> = [];
        const trace: Array<{
          step: number;
          toolName: string;
          input: unknown;
          output: unknown;
        }> = [];

        let stepNum = 1;
        for (const step of result.steps) {
          for (const tr of step.toolResults) {
            trace.push({
              step: stepNum++,
              toolName: tr.toolName,
              input: tr.input,
              output: tr.output,
            });
            if (tr.toolName === "scoreAndStyleClip" && tr.output) {
              clips.push(tr.output as Record<string, unknown>);
            }
          }
        }

        return Response.json({
          model: modelName,
          summary: result.text,
          clips,
          trace,
        });
      } catch (err) {
        lastError = err;
      }
    }

    const msg =
      lastError instanceof Error ? lastError.message : "All Gemini models failed.";
    return Response.json({ error: msg }, { status: 502 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected server error.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
