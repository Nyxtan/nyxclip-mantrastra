import test from "node:test";
import assert from "node:assert/strict";
import { toSrtTimestamp, buildSrtFromClips } from "../lib/export-utils.mjs";

test("toSrtTimestamp formats seconds to HH:MM:SS,mmm", () => {
  assert.equal(toSrtTimestamp(0), "00:00:00,000");
  assert.equal(toSrtTimestamp(65.5), "00:01:05,500");
  assert.equal(toSrtTimestamp(3661), "01:01:01,000");
});

test("buildSrtFromClips builds valid sequential SRT blocks", () => {
  const srt = buildSrtFromClips([
    { startSec: 10, endSec: 25, hookText: "Hook one" },
    { startSec: 40, endSec: 60, hookText: "Hook two" },
  ]);
  assert.match(srt, /^1\n00:00:10,000 --> 00:00:25,000\nHook one/m);
  assert.match(srt, /^2\n00:00:40,000 --> 00:01:00,000\nHook two/m);
});
