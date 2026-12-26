"use client";

import { useEffect, useRef } from "react";
import { Upload, X } from "lucide-react";

export type PreviewClip = {
  title: string;
  startSec: number;
  endSec: number;
  hookText: string;
  captionStyle: string;
};

type Props = {
  videoUrl: string | null;
  activeClip: PreviewClip | null;
  onFileSelect: (file: File) => void;
  onClear: () => void;
};

const CAPTION_CLASSES: Record<string, string> = {
  "bold-pop": "bg-emerald-500 text-zinc-950 font-extrabold uppercase tracking-wide",
  karaoke: "bg-amber-400 text-zinc-950 font-bold",
  "minimal-clean": "bg-zinc-950/80 text-white font-medium border border-white/20",
};

export function ClipPreview({
  videoUrl,
  activeClip,
  onFileSelect,
  onClear,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    video.currentTime = activeClip.startSec;
    video.play().catch(() => {});

    const onTimeUpdate = () => {
      if (video.currentTime >= activeClip.endSec) {
        video.pause();
        video.currentTime = activeClip.startSec;
      }
    };
    video.addEventListener("timeupdate", onTimeUpdate);
    return () => video.removeEventListener("timeupdate", onTimeUpdate);
  }, [activeClip]);

  if (!videoUrl) {
    return (
      <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/40 p-6 cursor-pointer hover:border-emerald-500/60 transition">
        <Upload className="w-5 h-5 text-zinc-400" />
        <span className="text-sm text-zinc-300">
          Optional: attach local video for 9:16 clip preview
        </span>
        <span className="text-xs text-zinc-500">
          MP4 / WebM / MOV · stays 100% in your browser
        </span>
        <input
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFileSelect(file);
          }}
        />
      </label>
    );
  }

  const captionStyle =
    CAPTION_CLASSES[activeClip?.captionStyle || ""] || CAPTION_CLASSES["minimal-clean"];

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span>
          9:16 Vertical Preview {activeClip ? `— ${activeClip.title}` : ""}
        </span>
        <button
          type="button"
          onClick={onClear}
          className="inline-flex items-center gap-1 hover:text-zinc-200"
        >
          <X className="w-3.5 h-3.5" /> Remove
        </button>
      </div>
      <div className="relative mx-auto w-full max-w-[260px] aspect-[9/16] rounded-xl overflow-hidden bg-black border border-zinc-800">
        <video
          ref={videoRef}
          src={videoUrl}
          controls
          className="w-full h-full object-cover"
        />
        {activeClip && (
          <div className="pointer-events-none absolute inset-x-3 bottom-12 flex justify-center">
            <p className={`px-3 py-1.5 rounded-md text-center text-xs leading-snug shadow-lg ${captionStyle}`}>
              {activeClip.hookText}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
