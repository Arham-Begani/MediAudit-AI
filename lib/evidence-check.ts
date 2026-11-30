// The evidence check: does the bill itself support each flag?
//
// A flag must cite lines that exist on the statement, and the amount it
// disputes must be what those lines charge. A flag that fails is kept and
// shown to the patient, marked "not found on your bill", and left out of
// the estimated overcharge. This is a structural check; it does not judge
// whether a charge is fair.
import type { LedgerLine } from "./ledger";
import { normalizeLineRef } from "./ledger";
import type { Discrepancy, EvidenceCheck } from "./types";

const cents = (n: number) => Math.round(n * 100);

export function checkFlag(flag: Discrepancy, ledger: LedgerLine[]): EvidenceCheck {
  if (!ledger.length) {
    return { status: "unchecked", lines: [], note: "The statement's charge lines could not be read, so this flag was not checked against them." };
  }
  const refs = Array.isArray(flag.lines) ? flag.lines : [];
  const found: string[] = [];
  const missing: string[] = [];
  for (const r of refs) {
    const id = normalizeLineRef(r, ledger);
    if (id) { if (!found.includes(id)) found.push(id); } else missing.push(String(r));
  }
  if (!refs.length) {
    return { status: "unsupported", lines: [], note: "This flag does not say which line of the bill it is about." };
  }
  if (missing.length) {
    return { status: "unsupported", lines: found, note: `The bill has no line ${missing.join(", ")}.` };
  }
  const cited = ledger.filter((l) => found.includes(l.id));
  const charged = cents(flag.chargedAmount);
  const amounts = cited.map((l) => cents(l.amount));
  const sum = amounts.reduce((a, b) => a + b, 0);
  const perUnit = cited.map((l) => cents(l.amount / l.units));
  // On a statement after insurance a flag may dispute the line's charge rather than its balance.
  const printed = cited.flatMap((l) => (l.amounts ?? []).map(cents));
  const amountOk =
    amounts.includes(charged) || sum === charged || perUnit.includes(charged) || printed.includes(charged) ||
    // a subset of the cited lines (e.g. the extra copies of a duplicate)
    subsetSums(amounts).has(charged);
  if (!amountOk) {
    return {
      status: "unsupported",
      lines: found,
      note: `The disputed $${(charged / 100).toFixed(2)} is not what line${found.length > 1 ? "s" : ""} ${found.join(", ")} charge${found.length > 1 ? "" : "s"}.`,
    };
  }
  if (flag.category === "Duplicate Billing" && cited.length < 2 && cited.every((l) => l.units < 2)) {
    return { status: "unsupported", lines: found, note: "A duplicate needs two charges, but this flag cites one line billed once." };
  }
  return { status: "matched", lines: found, note: `Found on your bill: line${found.length > 1 ? "s" : ""} ${found.join(", ")}.` };
}

function subsetSums(values: number[]): Set<number> {
  const out = new Set<number>();
  const n = Math.min(values.length, 12);
  for (let mask = 1; mask < 1 << n; mask++) {
    let s = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) s += values[i];
    out.add(s);
  }
  return out;
}

export function checkAll(flags: Discrepancy[], ledger: LedgerLine[]): Discrepancy[] {
  return flags.map((f) => ({ ...f, evidenceCheck: checkFlag(f, ledger) }));
}
