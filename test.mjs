import assert from "node:assert/strict";
import { compact, prettyModel, toolName, breakdowns, stickers, status, rank } from "./wrapped.mjs";

assert.equal(compact(18_481_174_039), "18.5B");
assert.equal(compact(959_076_815), "959M");
assert.equal(compact(61_100_000), "61.1M");
assert.equal(prettyModel("claude-opus-5-5"), "Opus 5.5");
assert.equal(prettyModel("claude-4.5-opus-high-thinking"), "Opus 4.5");
assert.equal(prettyModel("claude-4-sonnet"), "Sonnet 4");
assert.equal(prettyModel("claude-fable-5"), "Fable 5");
assert.equal(prettyModel("gpt-5.3-codex"), "GPT-5.3 Codex");
assert.equal(toolName("claude"), "Claude Code");
assert.equal(toolName("windsurf"), "Windsurf");

const at = (iso, model, t) => ({ hour_start: new Date(iso).toISOString(), model, billable_total_tokens: t, cached_input_tokens: t * 0.9, output_tokens: t / 100, total_cost_usd: 1 });
const b = breakdowns(
  [at("2026-03-04T10:00", "claude-opus-5-5", 300), at("2026-03-04T11:00", "claude-opus-5-5-high", 100), at("2026-11-06T10:00", "claude-4-sonnet", 600), at("2025-12-31T10:00", "claude-4-sonnet", 9999)],
  2026,
);
assert.equal(b.total, 1000, "other years are excluded");
assert.equal(b.cost, 3);
assert.equal(b.weekend, 0);
assert.equal(b.night, 0);
const st = stickers(b);
assert.deepEqual(st[0], ["60%", "of it with Sonnet 4", "relationship status: it's complicated"]);
assert.equal(stickers({ ...b, models: [] }).length, 2, "no model sticker without model names");
assert.deepEqual(st[1], ["$3", "in API value", "your cloud bill sends regards"]);
assert.deepEqual(st[2], ["0%", "of it on weekends", "you touch grass. respect."]);
assert.deepEqual(stickers({ ...b, cost: 0 })[1], ["90%", "cache hits", "you mostly re-read your context"], "cache sticker when cost is unknown");
assert.equal(status(18.5e9), "the GPUs know you by name");
assert.equal(status(5e6), "just browsing");
const love = (share) => stickers({ ...b, models: [{ name: "X", share }] })[0][2];
assert.deepEqual([0.1, 0.25, 0.69, 0.75, 1].map(love), ["commitment issues: confirmed", "relationship status: situationship", "relationship status: it's complicated", "relationship status: married, no prenup", "relationship status: married, no prenup"]);
console.log("ok");
