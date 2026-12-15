import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../eow-report.js", import.meta.url), "utf8");

test("EOW Rev.2 red labels and engine-type explanations use approved 5pt styling", () => {
  assert.match(source, /\.engine-notes\{color:#a33;font-size:5pt;line-height:1\.1;margin:-1\.5mm 0 2mm\}/);
  assert.match(source, /\.red-note\{color:#a33;font-size:5pt;margin:1\.5mm 0 0\}/);
});

test("EOW Rev.2 preserves both approved engine-type notes exactly and without a blank line", () => {
  const first = "* MAN B&amp;W, KOBE DIESEL, MAK, PIELSTICK, SULZER, MAN, WARTSILA, etc.";
  const second = "** YANMAR, MAN B&amp;W, WARTSILA, DAIHATSU, DEUTZ, CATERPILLAR, WARTSILA, etc.";
  assert.ok(source.includes(first));
  assert.ok(source.includes(second));
  assert.ok(source.includes(first + "</div><div>" + second));
});

test("EOW Rev.2 omits both legacy Recruiting Manager labels", () => {
  assert.equal(source.includes("TO BE COMPLETED BY RECRUITING MANAGER"), false);
  assert.equal((source.match(/class=\"red-note\"/g) || []).length, 2);
});
