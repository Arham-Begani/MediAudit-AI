// Scores one bill + EOB pair against bench/eob-answer-key.json (preview-only bench).
// An issue is caught when a counted flag or finding cites one of its bill lines.
// Category is ignored, so the older pipeline, which has no insurance categories,
// is not penalised for naming the problem differently. Counted means: not
// disputed by the verifier and not marked unsupported by the evidence check.
// Anything counted that catches no issue is a false positive.
import key from "../bench/eob-answer-key.json";
import expected from "../bench/eob-expected-amounts.json";
import type { AuditResult, Discrepancy } from "./types";

interface Issue { id: string; kinds: string[]; billLines: string[] }
interface BillLine { line: string; code: string; desc: string }

const STOP = new Set(["the", "and", "per", "with", "w/o", "for", "visit"]);
const words = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9/&]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w));

function billLines(text: string): BillLine[] {
  const out: BillLine[] = [];
  for (const raw of text.split("\n")) {
    const m = raw.match(/^(\d{3})\s+(\S+)\s+(.+?)\s{2,}[\d,]+\.\d\d/);
    if (m) out.push({ line: m[1], code: m[2], desc: m[3].trim() });
  }
  return out;
}

function citedByText(flag: Pick<Discrepancy, "item" | "evidence">, lines: BillLine[]): string[] {
  const text = `${flag.item ?? ""} ${flag.evidence ?? ""}`;
  const lower = text.toLowerCase();
  const tw = new Set(words(text));
  const hit = new Set<string>();
  for (const l of lines) {
    if (new RegExp(`(^|[^0-9])${l.line}([^0-9]|$)`).test(lower)) hit.add(l.line);
    const unique = lines.filter((x) => x.code === l.code).length === 1;
    if (unique && l.code.length >= 4 && new RegExp(`(^|[^0-9a-z])${l.code.toLowerCase()}([^0-9a-z]|$)`).test(lower)) hit.add(l.line);
    const dw = words(l.desc);
    if (dw.length && dw.filter((w) => tw.has(w)).length / dw.length >= 0.6) hit.add(l.line);
  }
  return [...hit];
}

const pad = (s: string) => String(s).replace(/\D/g, "").padStart(3, "0");

export function scoreEobPair(pair: string, billText: string, result: AuditResult) {
  const issues = (key.pairs as Record<string, { issues: Issue[] }>)[pair].issues;
  const lines = billLines(billText);
  const caught = new Set<string>();
  const falsePositives: { source: "audit" | "insurance"; what: string }[] = [];
  const score = (cited: string[], source: "audit" | "insurance", what: string) => {
    const match = issues.filter((i) => i.billLines.some((l) => cited.includes(l)));
    match.forEach((i) => caught.add(i.id));
    if (!match.length) falsePositives.push({ source, what });
  };
  const flags = (result.discrepancies ?? []).filter(
    (f) => f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported" && !f.coveredByInsurance,
  );
  for (const f of flags) score(citedByText(f, lines), "audit", `${f.category}: ${f.item}`);
  const all = result.insurance?.findings ?? [];
  const findings = all.filter((f) => f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported");
  for (const f of findings) score(f.billLines.map(pad), "insurance", `${f.kind}: ${f.billLines.join(",")}`);
  return {
    pair,
    issues: issues.length,
    caught: issues.filter((i) => caught.has(i.id)).length,
    missed: issues.filter((i) => !caught.has(i.id)).map((i) => i.id),
    auditFlagsCounted: flags.length,
    insuranceFindings: all.length,
    insuranceCounted: findings.length,
    insuranceDisputed: all.filter((f) => f.verification?.status === "disputed").length,
    insuranceUnsupported: all.filter((f) => f.evidenceCheck?.status === "unsupported").map((f) => `${f.kind}: ${f.evidenceCheck?.note}`),
    falsePositives,
    // The amount the patient is told to hold back: the EOB check's figure when it ran,
    // otherwise the audit's own overcharge estimate (the only figure the old pipeline gives).
    expectedHoldBack: (expected as unknown as Record<string, number>)[pair],
    toldHoldBack: result.insurance ? result.insurance.atStake : [result.overview?.estimatedOverchargeLow ?? 0, result.overview?.estimatedOverchargeHigh ?? 0],
    auditEstimate: [result.overview?.estimatedOverchargeLow ?? 0, result.overview?.estimatedOverchargeHigh ?? 0],
    holdBackRight: (() => {
      const want = (expected as unknown as Record<string, number>)[pair];
      const told = result.insurance
        ? [result.insurance.atStake, result.insurance.atStake]
        : [result.overview?.estimatedOverchargeLow ?? 0, result.overview?.estimatedOverchargeHigh ?? 0];
      return Math.abs(told[0] - want) < 1 && Math.abs(told[1] - want) < 1;
    })(),
  };
}
