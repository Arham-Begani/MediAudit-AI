// TypeScript port of bench/score.mjs, used by the preview-only /api/bench route
// so a run returns its score instead of the whole packet. Same rules: a flag
// catches an issue when it has the issue's category and its item + evidence text
// cites one of the issue's lines; flags disputed by the verifier or marked
// unsupported by the evidence check are not counted.
import key from "./bench-answer-key.json";
import type { AuditResult, Discrepancy } from "./types";

interface Issue { id: string; category: string[]; lines: string[]; optional?: boolean }
interface BillLine { line: string; code: string; desc: string; amount: number }

const STOP = new Set(["the", "and", "per", "with", "w/o", "for", "visit"]);
const words = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9/&]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w));

export function billLines(text: string): BillLine[] {
  const out: BillLine[] = [];
  for (const raw of text.split("\n")) {
    const m = raw.match(/^(\d{3})\s{3}(.{12})(.+?)\s{2,}([\d,]+\.\d\d)\s*$/);
    if (m) out.push({ line: m[1], code: m[2].trim(), desc: m[3].trim(), amount: Number(m[4].replace(/,/g, "")) });
  }
  return out;
}

export function citedLines(flag: Pick<Discrepancy, "item" | "evidence">, lines: BillLine[]): string[] {
  const text = `${flag.item ?? ""} ${flag.evidence ?? ""}`;
  const lower = text.toLowerCase();
  const tw = new Set(words(text));
  const hit = new Set<string>();
  for (const l of lines) {
    if (new RegExp(`(^|[^0-9])${l.line}([^0-9]|$)`).test(lower)) hit.add(l.line);
    if (/^[A-Z]?\d{4,5}[A-Z]?$/.test(l.code) && l.code.length >= 5 && new RegExp(`(^|[^0-9a-z])${l.code.toLowerCase()}([^0-9a-z]|$)`).test(lower)) hit.add(l.line);
    const dw = words(l.desc);
    if (dw.length && dw.filter((w) => tw.has(w)).length / dw.length >= 0.6) hit.add(l.line);
  }
  return [...hit];
}

const counted = (f: Discrepancy) =>
  f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported";

export function scoreOne(bill: string, billText: string, result: AuditResult) {
  const lines = billLines(billText);
  const issues = (key.bills as Record<string, { issues: Issue[] }>)[bill].issues;
  const all = result.discrepancies ?? [];
  const flags = all.filter(counted);
  const caught = new Set<string>();
  const falsePositives: { item: string; category: string }[] = [];
  for (const f of flags) {
    const cited = citedLines(f, lines);
    const match = issues.filter((i) => i.category.includes(f.category) && i.lines.some((l) => cited.includes(l)));
    match.forEach((i) => caught.add(i.id));
    if (!match.length) falsePositives.push({ item: f.item, category: f.category });
  }
  const required = issues.filter((i) => !i.optional);
  return {
    bill,
    required: required.length,
    caught: required.filter((i) => caught.has(i.id)).length,
    missed: required.filter((i) => !caught.has(i.id)).map((i) => i.id),
    flagsReturned: all.length,
    flagsCounted: flags.length,
    disputed: all.filter((f) => f.verification?.status === "disputed").length,
    unsupported: all.filter((f) => f.evidenceCheck?.status === "unsupported").map((f) => ({ item: f.item, note: f.evidenceCheck?.note })),
    falsePositives,
    overchargeLow: result.overview?.estimatedOverchargeLow ?? 0,
    overchargeHigh: result.overview?.estimatedOverchargeHigh ?? 0,
  };
}
