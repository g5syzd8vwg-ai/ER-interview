import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const BANKS = [
  "../data/ce-question-bank.json",
  "../data/eow-question-bank.json",
  "../data/mst-question-bank.json",
  "../data/oow-question-bank.json"
];

const PRIVATE_GUIDANCE_PAYLOAD_FIELDS = new Set([
  "expected_answer",
  "acceptable_alternatives",
  "suggested_follow_up",
  "critical_red_flags",
  "key_technical_points",
  "evaluation_guidance",
  "key_points_to_verify",
  "auditor_hint",
  "follow_up_question",
  "critical_error_red_flag",
  "expectedAnswer",
  "acceptableAlternatives",
  "suggestedFollowUp",
  "criticalRedFlags",
  "keyTechnicalPoints",
  "evaluationGuidance",
  "keyPointsToVerify",
  "auditorHint",
  "followUpQuestion",
  "criticalErrorRedFlag"
]);

for (const relativePath of BANKS) {
  test(`${relativePath} contains no private Auditor Guidance payload`, async () => {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    const bank = JSON.parse(source);
    const hits = [];
    function inspect(value, path = "$") {
      if (Array.isArray(value)) {
        value.forEach((item, index) => inspect(item, `${path}[${index}]`));
        return;
      }
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (PRIVATE_GUIDANCE_PAYLOAD_FIELDS.has(key)) hits.push(`${path}.${key}`);
        inspect(child, `${path}.${key}`);
      }
    }
    inspect(bank);
    assert.deepEqual(hits, [], "Private Guidance payload fields must remain in encrypted Vault assets only.");
  });
}
