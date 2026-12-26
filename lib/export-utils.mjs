export function toSrtTimestamp(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return (
    `${String(hrs).padStart(2, "0")}:` +
    `${String(mins).padStart(2, "0")}:` +
    `${String(secs).padStart(2, "0")},` +
    `${String(ms).padStart(3, "0")}`
  );
}

export function buildSrtFromClips(clips) {
  return clips
    .map(
      (c, idx) =>
        `${idx + 1}\n${toSrtTimestamp(c.startSec)} --> ${toSrtTimestamp(c.endSec)}\n${c.hookText}`
    )
    .join("\n\n");
}
