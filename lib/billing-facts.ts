// Computed facts: arithmetic over the ledger that a language model is prone to
// get wrong (counting repeats, adding up timed units). They are handed to the
// model and the verifier as facts to weigh, never as verdicts: a repeated code
// can be legitimate, and only the model decides whether something is an error.
import type { LedgerLine } from "./ledger";

/**
 * CPT codes billed in 15-minute units (CMS "timed" physical medicine codes,
 * counted under the 8-minute rule). General Medicare billing knowledge, not
 * derived from any test bill.
 */
const TIMED_15_MIN = new Set([
  "97032", "97033", "97034", "97035", "97036", "97110", "97112", "97113",
  "97116", "97140", "97530", "97533", "97535", "97537", "97542", "97750",
  "97755", "97760", "97761", "97763",
]);

const usd = (n: number) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface BillingFact {
  kind: "repeated-code" | "same-amount" | "timed-units";
  lines: string[];
  text: string;
}

function sessionMinutes(transcript: string): number | null {
  const m =
    transcript.match(/\b(\d{2,3})[\s-]*(?:min|minute)s?\b[^\n]{0,20}\b(?:session|visit|treatment|appointment)\b/i) ??
    transcript.match(/\b(?:session|visit|treatment|appointment)\b[^\n]{0,20}?\b(\d{2,3})[\s-]*(?:min|minute)s?\b/i);
  return m ? Number(m[1]) : null;
}

export function computeFacts(ledger: LedgerLine[], transcript: string): BillingFact[] {
  const facts: BillingFact[] = [];

  const byCode = new Map<string, LedgerLine[]>();
  for (const l of ledger) if (l.code) byCode.set(l.code, [...(byCode.get(l.code) ?? []), l]);
  for (const [code, lines] of byCode) {
    if (lines.length < 2) continue;
    facts.push({
      kind: "repeated-code",
      lines: lines.map((l) => l.id),
      text: `Code ${code} appears on ${lines.length} lines (${lines.map((l) => l.id).join(", ")}).`,
    });
  }

  const byAmount = new Map<number, LedgerLine[]>();
  for (const l of ledger) if (l.amount >= 25) byAmount.set(l.amount, [...(byAmount.get(l.amount) ?? []), l]);
  for (const [amount, lines] of byAmount) {
    if (lines.length < 2) continue;
    const codes = new Set(lines.map((l) => l.code));
    if (codes.size === 1 && lines[0].code) continue; // already reported as a repeated code
    facts.push({
      kind: "same-amount",
      lines: lines.map((l) => l.id),
      text: `Lines ${lines.map((l) => l.id).join(", ")} each charge ${usd(amount)}.`,
    });
  }

  const timed = ledger.filter((l) => TIMED_15_MIN.has(l.code));
  if (timed.length) {
    const units = timed.reduce((a, l) => a + l.units, 0);
    const minutes = sessionMinutes(transcript);
    const minNeeded = units * 15 - 7; // 8-minute rule: n units need at least 15n - 7 minutes
    let text = `Timed 15-minute therapy codes on lines ${timed.map((l) => l.id).join(", ")} add up to ${units} unit${units > 1 ? "s" : ""} (about ${units * 15} minutes).`;
    if (minutes !== null) {
      text += ` The statement describes a ${minutes}-minute session; ${units} units need at least ${minNeeded} minutes of timed treatment.`;
    }
    facts.push({ kind: "timed-units", lines: timed.map((l) => l.id), text });
  }

  return facts;
}

export function factsBlock(facts: BillingFact[]): string {
  return facts.length ? facts.map((f) => `- ${f.text}`).join("\n") : "- (none)";
}
