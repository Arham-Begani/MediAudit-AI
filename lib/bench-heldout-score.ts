// Scores runs on the held-out set (bench/heldout/heldout-key.json), written after all
// pipeline work and committed before the first run. Same matching rules as the
// development scorers (bench-score.ts, bench-eob-score.ts), with one change: the bill
// lines come from the key instead of a fixed-column regex, because the held-out
// statements use layouts the development set does not have. A short printed line
// number ("2", "R5") only counts when written as a line reference ("line 2", "#2",
// "[2]", "R5"), so a stray "2" in a sentence cannot catch an issue.
import key from "../bench/heldout/heldout-key.json";
import type { AuditResult, Discrepancy } from "./types";

interface Line { id: string; code: string; desc: string }
interface BillIssue { id: string; category: string[]; lines: string[]; optional?: boolean }
interface PairIssue { id: string; kinds: string[]; billLines: string[] }

const STOP = new Set(["the", "and", "per", "with", "w/o", "for", "visit"]);
const words = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9/&]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function citedHeldout(text: string, lines: Line[]): string[] {
  const lower = text.toLowerCase();
  const tw = new Set(words(text));
  const hit = new Set<string>();
  for (const l of lines) {
    const id = l.id.toLowerCase();
    const bare = id.replace(/^r/, "");
    const lineRef = `(\\b(line|ln|row|item)s?\\s*#?\\s*${esc(bare)}\\b|#${esc(bare)}\\b|\\[${esc(id)}\\])`;
    const idRe = /^\d{3}$/.test(id)
      ? new RegExp(`(^|[^0-9])${id}([^0-9]|$)`)
      : new RegExp(id.startsWith("r") ? `(${lineRef}|\\b${esc(id)}\\b)` : lineRef);
    if (idRe.test(lower)) hit.add(l.id);
    const unique = lines.filter((x) => x.code === l.code).length === 1;
    if (unique && /^[A-Z]?\d{4,5}[A-Z]?$/.test(l.code) && new RegExp(`(^|[^0-9a-z])${l.code.toLowerCase()}([^0-9a-z]|$)`).test(lower)) hit.add(l.id);
    const dw = words(l.desc);
    if (dw.length && dw.filter((w) => tw.has(w)).length / dw.length >= 0.6) hit.add(l.id);
  }
  return [...hit];
}

const countedFlag = (f: Discrepancy) =>
  f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported";

export function scoreHeldoutBill(id: string, result: AuditResult) {
  const b = (key.bills as Record<string, { lines: Line[]; issues: BillIssue[] }>)[id];
  const all = result.discrepancies ?? [];
  const flags = all.filter(countedFlag);
  const caught = new Set<string>();
  const falsePositives: { item: string; category: string }[] = [];
  for (const f of flags) {
    const cited = citedHeldout(`${f.item ?? ""} ${f.evidence ?? ""}`, b.lines);
    const match = b.issues.filter((i) => i.category.includes(f.category) && i.lines.some((l) => cited.includes(l)));
    match.forEach((i) => caught.add(i.id));
    if (!match.length) falsePositives.push({ item: f.item, category: f.category });
  }
  const required = b.issues.filter((i) => !i.optional);
  return {
    bill: id,
    required: required.length,
    caught: required.filter((i) => caught.has(i.id)).length,
    missed: required.filter((i) => !caught.has(i.id)).map((i) => i.id),
    flagsReturned: all.length,
    flagsCounted: flags.length,
    disputed: all.filter((f) => f.verification?.status === "disputed").length,
    unsupported: all.filter((f) => f.evidenceCheck?.status === "unsupported").map((f) => ({ item: f.item, note: f.evidenceCheck?.note })),
    falsePositives,
  };
}

const pad = (s: string) => String(s).replace(/\D/g, "").padStart(3, "0");

export function scoreHeldoutPair(id: string, result: AuditResult) {
  const p = (key.pairs as Record<string, { lines: Line[]; issues: PairIssue[]; expectedHoldBack: number }>)[id];
  const caught = new Set<string>();
  const falsePositives: { source: "audit" | "insurance"; what: string }[] = [];
  const score = (cited: string[], source: "audit" | "insurance", what: string) => {
    const match = p.issues.filter((i) => i.billLines.some((l) => cited.includes(l)));
    match.forEach((i) => caught.add(i.id));
    if (!match.length) falsePositives.push({ source, what });
  };
  const flags = (result.discrepancies ?? []).filter((f) => countedFlag(f) && !f.coveredByInsurance);
  for (const f of flags) score(citedHeldout(`${f.item ?? ""} ${f.evidence ?? ""}`, p.lines), "audit", `${f.category}: ${f.item}`);
  const all = result.insurance?.findings ?? [];
  const findings = all.filter((f) => f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported");
  for (const f of findings) score(f.billLines.map(pad), "insurance", `${f.kind}: ${f.billLines.join(",")}`);
  const told = result.insurance
    ? [result.insurance.atStake, result.insurance.atStake]
    : [result.overview?.estimatedOverchargeLow ?? 0, result.overview?.estimatedOverchargeHigh ?? 0];
  return {
    pair: id,
    issues: p.issues.length,
    caught: p.issues.filter((i) => caught.has(i.id)).length,
    missed: p.issues.filter((i) => !caught.has(i.id)).map((i) => i.id),
    auditFlagsCounted: flags.length,
    insuranceFindings: all.length,
    insuranceCounted: findings.length,
    falsePositives,
    expectedHoldBack: p.expectedHoldBack,
    toldHoldBack: told,
    holdBackRight: Math.abs(told[0] - p.expectedHoldBack) < 1 && Math.abs(told[1] - p.expectedHoldBack) < 1,
  };
}
