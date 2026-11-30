// Prompt and schema additions for the evidence-check pipeline (SLAY HACKS, Dec 2026).
// The baseline prompt and schemas in system-prompt.ts are left exactly as they were,
// so the benchmark can run the old pipeline unchanged.
import { Type, type Schema } from "@google/genai";
import { AUDIT_JSON_SCHEMA } from "./system-prompt";

export const EVIDENCE_PROTOCOL = `

# EVIDENCE PROTOCOL (this deployment checks your citations)
The user message contains a LINE LEDGER: every charge line the server could read from the statement, each with an id in square brackets, and a list of COMPUTED FACTS, which are arithmetic over that ledger (repeated codes, equal amounts, timed-unit totals).
- For every decodedLines entry, set "line" to the ledger id it decodes ("" if it is not on the ledger).
- For every discrepancy, set "lines" to the ledger ids of the charge(s) the flag is about. For a duplicate, cite every copy. Use only ids that appear in the ledger.
- chargedAmount must be the amount on the cited line, or the sum of the cited lines you are disputing. For a duplicate, it is the amount of the extra copy or copies.
- The server checks each flag against the ledger. A flag that cites a line that does not exist, or an amount those lines do not charge, is shown to the patient as "not found on your bill" and left out of the estimate. Do not guess an id.
- COMPUTED FACTS are counts and sums, not findings. A repeated code or an equal amount can be legitimate (two different X-rays, a second visit). Decide from the whole statement whether each one is an error, and say why in the rationale.`;

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export const AUDIT_JSON_SCHEMA_EVIDENCE: Schema = (() => {
  const s = clone(AUDIT_JSON_SCHEMA) as Loose;
  const dl = s.properties.decodedLines.items;
  dl.properties.line = { type: Type.STRING };
  dl.required = [...dl.required, "line"];
  dl.propertyOrdering = ["line", ...dl.propertyOrdering];
  const d = s.properties.discrepancies.items;
  d.properties.lines = { type: Type.ARRAY, items: { type: Type.STRING } };
  d.required = [...d.required, "lines"];
  d.propertyOrdering = ["item", "lines", ...d.propertyOrdering.filter((k: string) => k !== "item")];
  return s as Schema;
})();

export const VERIFIER_EVIDENCE_ADDENDUM = `

You also receive the LINE LEDGER and the COMPUTED FACTS the first pass saw, and for each flag the server's evidence check ("matched": the cited lines exist and charge the disputed amount; "unsupported": they do not). The evidence check is mechanical and already final; your job is the judgment it cannot make: is a matched flag actually an error, or could the provider reasonably defend it? A repeated code or equal amount is not proof of a duplicate.`;
