import { AGENT_MODELS } from "@/lib/agent-tools";

export async function GET() {
  const hasGeminiKey = Boolean(
    process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY
  );

  return Response.json({
    status: hasGeminiKey ? "ok" : "degraded",
    service: "nyxclip-mantrastra",
    runtime: "nextjs-serverless",
    geminiConfigured: hasGeminiKey,
    models: AGENT_MODELS,
    timestamp: new Date().toISOString(),
  });
}
