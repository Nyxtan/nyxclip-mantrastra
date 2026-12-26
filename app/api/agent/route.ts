import { generateText, stepCountIs } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import {
  AGENT_MODELS,
  agentRequestSchema,
  buildClipTools,
} from "@/lib/agent-tools";
import { runOfflineClipAgent } from "@/lib/offline-agent";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = agentRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { transcript, targetPlatform, maxClips } = parsed.data;
    const apiKey =
      req.headers.get("x-gemini-api-key")?.trim() ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json(
        runOfflineClipAgent(transcript, targetPlatform, maxClips)
      );
    }

    const google = createGoogleGenerativeAI({ apiKey });
    const tools = buildClipTools(targetPlatform);

    const systemPrompt = `You are NyxClip Agent, an autonomous short-form video clipping director for ${targetPlatform}.
Given a video transcript (with or without timestamps):
1. Call analyzeEnergyPeaks to find the strongest hook moments.
2. Call snapClipBoundaries for up to ${maxClips} best clips to validate 15-60s duration.
3. Call scoreAndStyleClip for each validated clip.
4. End with a short 2-sentence summary of the editing plan.
Never invent quotes that are not in the transcript.`;

    let lastError: unknown = null;
    for (const modelName of AGENT_MODELS) {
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

    const fallback = runOfflineClipAgent(transcript, targetPlatform, maxClips);
    return Response.json({
      ...fallback,
      warning:
        lastError instanceof Error
          ? `Online Gemini unavailable (${lastError.message}); used offline engine.`
          : "Online Gemini unavailable; used offline engine.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected server error.";
    return Response.json({ error: msg }, { status: 500 });
  }
}
