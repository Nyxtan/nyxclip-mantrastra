"use client";

import { useEffect, useState } from "react";
import { Toaster, toast } from "sonner";
import { Scissors, Sparkles, Copy, Loader2, ChevronDown, Play, Download, Link2, KeyRound } from "lucide-react";
import { ClipPreview } from "@/components/ClipPreview";
import { buildSrtFromClips } from "@/lib/export-utils.mjs";

type Clip = {
  title: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  hookText: string;
  viralScore: number;
  captionStyle: string;
  hashtags: string[];
  whyItWorks: string;
  platform: string;
};

type TraceItem = {
  step: number;
  toolName: string;
  input: unknown;
  output: unknown;
};

type PeakItem = {
  index: number;
  startSec: number;
  endSec: number;
  score: number;
  text: string;
};

const SAMPLE_TRANSCRIPT = `[00:00] Most students build chatbots and wonder why judges walk away in 10 seconds.
[00:18] Here is the exact trick that wins hackathons: show a real multi-step agent taking actions on screen.
[00:42] When our tool detects a spike in audio energy, it snaps the boundary to a clean 30-second hook automatically.
[01:05] You don't need a heavy Python server to ship fast — run media parsing in the browser and keep the AI agent lean on Vercel.
[01:32] That drops deploy time from two hours to under five minutes and never crashes during the live demo.`;

function extractYtId(rawUrl: string): string | null {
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

function captionOverlayClass(style: string) {
  if (style === "bold-pop") {
    return "font-[var(--font-anton)] bg-black/90 text-white uppercase tracking-wider text-base [text-shadow:2px_2px_0_#000,-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000]";
  }
  if (style === "karaoke") {
    return "font-[var(--font-archivo-black)] bg-black/90 text-yellow-400 uppercase tracking-wide text-sm [text-shadow:2px_2px_0_#000,-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000]";
  }
  return "font-[var(--font-archivo-black)] bg-black/80 text-white text-xs border border-white/15";
}

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function Home() {
  const [transcript, setTranscript] = useState(SAMPLE_TRANSCRIPT);
  const [platform, setPlatform] = useState<"shorts" | "reels" | "tiktok">("shorts");
  const [maxClips, setMaxClips] = useState(3);
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState("");
  const [model, setModel] = useState("");
  const [clips, setClips] = useState<Clip[]>([]);
  const [trace, setTrace] = useState<TraceItem[]>([]);
  const [peaks, setPeaks] = useState<PeakItem[]>([]);
  const [scanningPeaks, setScanningPeaks] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [activeClip, setActiveClip] = useState<Clip | null>(null);
  const [activeYtClip, setActiveYtClip] = useState<Clip | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const ytVideoId = extractYtId(youtubeUrl);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [health, setHealth] = useState<"ok" | "degraded" | null>(null);
  const [customApiKey, setCustomApiKey] = useState("");
  const [showKeyInput, setShowKeyInput] = useState(false);

  function authHeaders(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (customApiKey.trim()) h["x-gemini-api-key"] = customApiKey.trim();
    return h;
  }

  function saveApiKey(val: string) {
    setCustomApiKey(val);
    try {
      if (val.trim()) localStorage.setItem("nyxclip_gemini_key", val.trim());
      else localStorage.removeItem("nyxclip_gemini_key");
    } catch {}
  }

  async function autoClipFromUrl() {
    const trimmed = youtubeUrl.trim();
    if (!trimmed) {
      toast.error("Paste a YouTube video link first.");
      return;
    }
    setFetchingUrl(true);
    try {
      const tRes = await fetch("/api/transcript", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ url: trimmed }),
      });
      const tData = await tRes.json();
      if (!tRes.ok || !tData.transcript) {
        toast.error(tData.error || "Could not fetch transcript. Paste manually.");
        return;
      }
      setTranscript(tData.transcript);
      if (tData.source === "metadata-fallback") {
        toast.warning(
          tData.warning ||
            "Live stream has no captions yet. Use a captioned YouTube video or paste a transcript."
        );
        setPeaks([]);
        setClips([]);
        setTrace([]);
        setSummary(
          "No spoken transcript available for this active live stream yet. Click Try Demo or paste a captioned YouTube video URL / transcript to detect real peak clips."
        );
        return;
      } else {
        toast.success(`Fetched ${tData.count} timestamped lines.`);
      }

      setScanningPeaks(true);
      const pRes = await fetch("/api/peaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: tData.transcript, maxPeaks: maxClips + 2 }),
      });
      if (pRes.ok) {
        const pData = await pRes.json();
        setPeaks(pData.peaks || []);
      }
      setScanningPeaks(false);

      setLoading(true);
      setClips([]);
      setTrace([]);
      setSummary("");
      const aRes = await fetch("/api/agent", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          transcript: tData.transcript,
          targetPlatform: platform,
          maxClips,
        }),
      });
      const aData = await aRes.json();
      if (!aRes.ok) {
        toast.error(aData.error || "Agent failed.");
        return;
      }
      setModel(aData.model || "");
      setSummary(aData.summary || "");
      setClips(aData.clips || []);
      setTrace(aData.trace || []);
      toast.success(`Auto-generated ${(aData.clips || []).length} clip plan(s).`);
    } catch {
      toast.error("Network error fetching video link.");
    } finally {
      setFetchingUrl(false);
      setScanningPeaks(false);
      setLoading(false);
    }
  }

  useEffect(() => {
    try {
      const saved = localStorage.getItem("nyxclip_gemini_key");
      if (saved) setCustomApiKey(saved);
    } catch {}
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d.status === "ok" ? "ok" : "degraded"))
      .catch(() => setHealth("degraded"));
  }, []);

  function handleFileSelect(file: File) {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(URL.createObjectURL(file));
    toast.success(`Loaded "${file.name}" for local 9:16 preview.`);
  }

  function clearVideo() {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl(null);
    setActiveClip(null);
  }

  async function scanPeaks() {
    if (transcript.trim().length < 20) {
      toast.error("Paste at least 20 characters of transcript.");
      return;
    }
    setScanningPeaks(true);
    try {
      const res = await fetch("/api/peaks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, maxPeaks: maxClips + 2 }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Peak scan failed.");
        return;
      }
      setPeaks(data.peaks || []);
      toast.success(`Found ${(data.peaks || []).length} high-retention peak(s).`);
    } catch {
      toast.error("Network error calling /api/peaks.");
    } finally {
      setScanningPeaks(false);
    }
  }

  async function runAgent() {
    if (transcript.trim().length < 20) {
      toast.error("Paste at least 20 characters of transcript.");
      return;
    }
    setLoading(true);
    setClips([]);
    setTrace([]);
    setSummary("");
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ transcript, targetPlatform: platform, maxClips }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Agent failed.");
        return;
      }
      setModel(data.model || "");
      setSummary(data.summary || "");
      setClips(data.clips || []);
      setTrace(data.trace || []);
      toast.success(`Generated ${(data.clips || []).length} clip plan(s).`);
    } catch {
      toast.error("Network error calling /api/agent.");
    } finally {
      setLoading(false);
    }
  }

  function copyClip(clip: Clip) {
    const text = `${clip.title} (${fmt(clip.startSec)} - ${fmt(clip.endSec)})\n\n${clip.hookText}\n\n${clip.hashtags.join(" ")}`;
    navigator.clipboard.writeText(text);
    toast.success("Copied clip caption & hashtags.");
  }

  function updateClipTrim(idx: number, field: "startSec" | "endSec", value: number) {
    setClips((prev) =>
      prev.map((c, i) => {
        if (i !== idx) return c;
        const nextStart = field === "startSec" ? Math.max(0, value) : c.startSec;
        const nextEnd = field === "endSec" ? Math.max(nextStart + 5, value) : Math.max(nextStart + 5, c.endSec);
        return {
          ...c,
          startSec: nextStart,
          endSec: nextEnd,
          durationSec: Math.round(nextEnd - nextStart),
        };
      })
    );
  }

  function downloadFile(filename: string, content: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}.`);
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 px-6 py-10">
      <Toaster position="top-right" richColors />
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="flex items-center justify-between border-b border-zinc-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Scissors className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">NyxClip Agent</h1>
              <p className="text-sm text-zinc-400">
                Agentic short-form clip director · Next.js + Vercel AI SDK + Gemini
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowKeyInput((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-emerald-500/60"
            >
              <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
              {customApiKey.trim()
                ? "Custom Key"
                : health === "ok"
                  ? "API Ready"
                  : "Offline / Add Key"}
            </button>
            {model && (
              <span className="text-xs px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-zinc-300">
                {model}
              </span>
            )}
          </div>
        </header>

        {showKeyInput && (
          <section className="flex flex-col sm:flex-row items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
            <input
              type="password"
              value={customApiKey}
              onChange={(e) => saveApiKey(e.target.value)}
              placeholder="Paste your Gemini API key (stored only in your browser)"
              className="flex-1 w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            {customApiKey && (
              <button
                type="button"
                onClick={() => {
                  saveApiKey("");
                  toast.success("Cleared custom API key.");
                }}
                className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                Clear
              </button>
            )}
          </section>
        )}

        <section className="space-y-4 bg-zinc-900/60 border border-zinc-800 rounded-xl p-5">
          <div className="flex flex-col sm:flex-row gap-2 pb-4 border-b border-zinc-800">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="Paste YouTube video link (auto-fetches captions & clips)..."
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 pl-9 pr-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setYoutubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
                toast.info("Loaded demo URL. Click Auto-Clip URL to run.");
              }}
              className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-xs transition shrink-0"
            >
              Try Demo
            </button>
            <button
              type="button"
              onClick={autoClipFromUrl}
              disabled={fetchingUrl || loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-zinc-950 font-medium text-sm transition shrink-0"
            >
              {fetchingUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {fetchingUrl ? "Auto-Clipping..." : "Auto-Clip URL"}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="text-sm font-medium text-zinc-200">
              Video Transcript / Script
            </label>
            <div className="flex items-center gap-2 text-xs">
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as "shorts" | "reels" | "tiktok")}
                className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-200"
              >
                <option value="shorts">YouTube Shorts</option>
                <option value="reels">Instagram Reels</option>
                <option value="tiktok">TikTok</option>
              </select>
              <select
                value={maxClips}
                onChange={(e) => setMaxClips(Number(e.target.value))}
                className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-200"
              >
                <option value={1}>1 clip</option>
                <option value={2}>2 clips</option>
                <option value={3}>3 clips</option>
                <option value={5}>5 clips</option>
              </select>
            </div>
          </div>

          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={7}
            placeholder="Paste timestamped transcript here..."
            className="w-full rounded-lg bg-zinc-950 border border-zinc-800 p-3 text-sm text-zinc-100 focus:outline-none focus:border-emerald-500"
          />

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setTranscript(SAMPLE_TRANSCRIPT)}
              className="text-xs text-zinc-400 hover:text-zinc-200 underline"
            >
              Load sample transcript
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={scanPeaks}
                disabled={scanningPeaks || loading}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200 font-medium text-sm transition"
              >
                {scanningPeaks ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {scanningPeaks ? "Scanning..." : "Scan Peaks"}
              </button>
              <button
                type="button"
                onClick={runAgent}
                disabled={loading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-medium text-sm transition"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {loading ? "Analyzing..." : "Generate Clip Plan"}
              </button>
            </div>
          </div>
        </section>

        {peaks.length > 0 && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-2">
            <div className="text-xs font-medium text-zinc-400">
              Detected Peaks ({peaks.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {peaks.map((p) => (
                <div
                  key={p.index}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300"
                >
                  <span className="text-emerald-400 font-mono mr-1.5">
                    {fmt(p.startSec)}
                  </span>
                  <span className="text-zinc-500 mr-1.5">({p.score})</span>
                  <span>{p.text.slice(0, 60)}{p.text.length > 60 ? "..." : ""}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <ClipPreview
          videoUrl={videoUrl}
          activeClip={activeClip}
          onFileSelect={handleFileSelect}
          onClear={clearVideo}
        />

        {ytVideoId && activeYtClip && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>
                9:16 YouTube Clip Preview — {activeYtClip.title} ({fmt(activeYtClip.startSec)} → {fmt(activeYtClip.endSec)})
              </span>
              <button
                type="button"
                onClick={() => setActiveYtClip(null)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                Close
              </button>
            </div>
            <div className="relative mx-auto w-full max-w-[280px] aspect-[9/16] rounded-xl overflow-hidden bg-black border border-zinc-800">
              <iframe
                src={`https://www.youtube.com/embed/${ytVideoId}?start=${Math.floor(activeYtClip.startSec)}&end=${Math.floor(activeYtClip.endSec)}&rel=0`}
                title={activeYtClip.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full"
              />
              <div className="pointer-events-none absolute inset-x-3 bottom-12 flex justify-center">
                <p className="px-3 py-1.5 rounded-md bg-emerald-500 text-zinc-950 font-bold text-center text-xs leading-snug shadow-lg">
                  {activeYtClip.hookText}
                </p>
              </div>
            </div>
          </section>
        )}

        {summary && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-300">
            <span className="text-emerald-400 font-medium">Agent Summary: </span>
            {summary}
          </section>
        )}

        {clips.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">
                Generated Clips ({clips.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      "nyxclip-subtitles.srt",
                      buildSrtFromClips(clips),
                      "text/plain"
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  <Download className="w-3 h-3" /> Export SRT
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      "nyxclip-plan.json",
                      JSON.stringify({ model, platform, clips }, null, 2),
                      "application/json"
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                >
                  <Download className="w-3 h-3" /> Export JSON
                </button>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
            {clips.map((clip, i) => (
              <article
                key={`${clip.title}-${i}`}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-zinc-100 leading-snug">{clip.title}</h2>
                  <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {clip.viralScore}/100
                  </span>
                </div>
                {ytVideoId && (
                  <div className="space-y-2">
                    <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-zinc-800 shadow-lg">
                      <iframe
                        src={`https://www.youtube.com/embed/${ytVideoId}?start=${Math.floor(clip.startSec)}&end=${Math.floor(clip.endSec)}&autoplay=1&mute=1&rel=0&modestbranding=1`}
                        title={clip.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="w-full h-full"
                      />
                    </div>
                    <p
                      className={`px-3 py-1.5 rounded-md text-center text-xs leading-snug ${captionOverlayClass(clip.captionStyle)}`}
                    >
                      {clip.hookText}
                    </p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                    <span>Start</span>
                    <input
                      type="number"
                      min={0}
                      value={Math.floor(clip.startSec)}
                      onChange={(e) => updateClipTrim(i, "startSec", Number(e.target.value))}
                      className="w-12 bg-transparent text-zinc-200 font-mono focus:outline-none"
                    />
                    <span>s</span>
                  </label>
                  <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                    <span>End</span>
                    <input
                      type="number"
                      min={5}
                      value={Math.floor(clip.endSec)}
                      onChange={(e) => updateClipTrim(i, "endSec", Number(e.target.value))}
                      className="w-12 bg-transparent text-zinc-200 font-mono focus:outline-none"
                    />
                    <span>s</span>
                  </label>
                  <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                    {clip.durationSec}s
                  </span>
                  <span className="px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800">
                    style: {clip.captionStyle}
                  </span>
                </div>
                <p className="text-sm text-zinc-200 border-l-2 border-emerald-500 pl-3 italic">
                  &ldquo;{clip.hookText}&rdquo;
                </p>
                <p className="text-xs text-zinc-400">{clip.whyItWorks}</p>
                <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
                  <div className="flex flex-wrap gap-1.5 text-xs text-sky-400">
                    {clip.hashtags.map((tag) => (
                      <span key={tag}>{tag.startsWith("#") ? tag : `#${tag}`}</span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {ytVideoId && (
                      <button
                        type="button"
                        onClick={() => setActiveYtClip(clip)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
                      >
                        <Play className="w-3 h-3" /> Watch 9:16
                      </button>
                    )}
                    {videoUrl && (
                      <button
                        type="button"
                        onClick={() => setActiveClip(clip)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30"
                      >
                        <Play className="w-3 h-3" /> Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyClip(clip)}
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                </div>
              </article>
            ))}
            </div>
          </section>
        )}

        {trace.length > 0 && (
          <details className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <summary className="cursor-pointer flex items-center justify-between text-xs font-medium text-zinc-400 hover:text-zinc-200">
              <span>Technical Agent Trace ({trace.length} tool calls)</span>
              <ChevronDown className="w-4 h-4" />
            </summary>
            <div className="mt-4 space-y-3">
              {trace.map((t) => (
                <div
                  key={t.step}
                  className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono"
                >
                  <div className="text-emerald-400 font-semibold mb-1">
                    Step {t.step}: {t.toolName}()
                  </div>
                  <pre className="text-zinc-400 overflow-x-auto whitespace-pre-wrap">
                    {JSON.stringify({ input: t.input, output: t.output }, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </main>
  );
}
