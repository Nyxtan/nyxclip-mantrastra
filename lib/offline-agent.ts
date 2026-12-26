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
  "fast",
  "free",
];

function parseTime(line: string): number | null {
  const m = line.match(/\[(\d{1,2}):(\d{2})\]/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function runOfflineClipAgent(
  transcript: string,
  targetPlatform: "shorts" | "reels" | "tiktok",
  maxClips: number
) {
  const lines = transcript
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const scored = lines.map((line, idx) => {
    const clean = line.replace(/^\[\d{1,2}:\d{2}\]\s*/, "");
    const lower = clean.toLowerCase();
    const hits = HOOK_WORDS.filter((w) => lower.includes(w)).length;
    const score = Math.min(
      98,
      55 + hits * 12 + (clean.includes("!") ? 8 : 0) + (clean.includes("?") ? 8 : 0)
    );
    const startSec = parseTime(line) ?? idx * 15;
    return { startSec, clean, score };
  });

  const topPeaks = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxClips)
    .sort((a, b) => a.startSec - b.startSec);

  const styles = ["bold-pop", "karaoke", "minimal-clean"] as const;
  const clips = topPeaks.map((p, i) => {
    const endSec = p.startSec + 30;
    const title = p.clean.split(/\s+/).slice(0, 6).join(" ").replace(/[.,!?;:]+$/, "");
    return {
      title: title || `Highlight Clip ${i + 1}`,
      startSec: p.startSec,
      endSec,
      durationSec: 30,
      hookText: p.clean.slice(0, 110),
      viralScore: p.score,
      captionStyle: styles[i % styles.length],
      hashtags: [`#${targetPlatform}`, "#viral", "#highlights", "#nyxclip"],
      whyItWorks: "Selected by local offline retention scorer (hook words + punctuation).",
      platform: targetPlatform,
    };
  });

  const trace = [
    {
      step: 1,
      toolName: "analyzeEnergyPeaks",
      input: { lines: lines.length, mode: "offline" },
      output: { count: topPeaks.length, peaks: topPeaks },
    },
    ...clips.map((c, idx) => ({
      step: idx + 2,
      toolName: "scoreAndStyleClip",
      input: { title: c.title, startSec: c.startSec, endSec: c.endSec },
      output: c,
    })),
  ];

  return {
    model: "offline-heuristic",
    summary: `Offline mode generated ${clips.length} clip plan(s) without an API key using local hook-density scoring and 30s boundary snapping.`,
    clips,
    trace,
  };
}
