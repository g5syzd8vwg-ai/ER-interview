import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../platform/module-manifest.json", import.meta.url), "utf8"));

test("manifest contains the four approved modules under Engine and Deck", () => {
  assert.deepEqual(manifest.departments.map(d => d.id), ["ENGINE", "DECK"]);
  const ids = manifest.departments.flatMap(d => d.modules.map(m => m.moduleId)).sort();
  assert.deepEqual(ids, ["CE", "EOW", "MST", "OOW"]);
});

test("OOW exposes two rank profiles with separate Initial/Promotion purposes", () => {
  const oow = manifest.departments[1].modules.find(m => m.moduleId === "OOW");
  assert.deepEqual(oow.profiles.map(p => p.rank), ["Second Officer", "Third Officer"]);
  for (const profile of oow.profiles) assert.deepEqual(profile.purposes, ["Initial", "Promotion"]);
});

test("MST is one module with Master/Chief Officer rank choice and СПКМ alias", () => {
  const mst = manifest.departments[1].modules.find(m => m.moduleId === "MST");
  assert.equal(mst.profiles.length, 1);
  assert.deepEqual(mst.profiles[0].rankOptions, ["Master", "Chief Officer"]);
  assert.equal(mst.profiles[0].positionAliasMap["СПКМ"], "Chief Officer");
});

test("manifest declares no bank payload or private Guidance data", () => {
  const serialized = JSON.stringify(manifest);
  assert.equal(serialized.includes("questions"), false);
  assert.equal(serialized.includes("expected_answer"), false);
  assert.equal(serialized.includes("auditor_hint"), false);
});
