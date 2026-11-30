// Scores MediAudit audit results against bench/answer-key.json.
// Usage: node bench/score.mjs results/*.json
// Each results file: { bill, mode, run, result } where result is the /api/audit JSON.
// Matching is by text only (the flag's item + evidence), the same way for every mode,
// so a mode that also returns line ids gets no scoring advantage from them.
import fs from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname);
const key = JSON.parse(fs.readFileSync(path.join(here, "answer-key.json"), "utf8")).bills;
const dataDir = path.join(here, "..", "data");

const STOP = new Set(["the", "and", "per", "with", "w/o", "for", "visit"]);
const words = (s) => s.toLowerCase().replace(/[^a-z0-9/&]+/g, " ").split(" ").filter((w) => w.length >= 3 && !STOP.has(w));

export function billLines(file) {
  const out = [];
  for (const raw of fs.readFileSync(path.join(dataDir, file), "utf8").split("\n")) {
    // Fixed columns: LINE(0-5) CODE(6-17) DESCRIPTION(18-58) CHARGE
    const m = raw.match(/^(\d{3})\s{3}(.{12})(.+?)\s{2,}([\d,]+\.\d\d)\s*$/);
    if (m) out.push({ line: m[1], code: m[2].trim(), desc: m[3].trim(), amount: Number(m[4].replace(/,/g, "")) });
  }
  return out;
}

export function citedLines(flag, lines) {
  const text = `${flag.item ?? ""} ${flag.evidence ?? ""}`;
  const lower = text.toLowerCase();
  const tw = new Set(words(text));
  const hit = new Set();
  for (const l of lines) {
    if (new RegExp(`(^|[^0-9])${l.line}([^0-9]|$)`).test(lower)) hit.add(l.line);
    if (/^[A-Z]?\d{4,5}[A-Z]?$/.test(l.code) && l.code.length >= 5 && new RegExp(`(^|[^0-9a-z])${l.code.toLowerCase()}([^0-9a-z]|$)`).test(lower)) hit.add(l.line);
    const dw = words(l.desc);
    if (dw.length && dw.filter((w) => tw.has(w)).length / dw.length >= 0.6) hit.add(l.line);
  }
  return [...hit];
}

const counted = (f) => f.verification?.status !== "disputed" && f.evidenceCheck?.status !== "unsupported";

export function scoreOne(bill, result) {
  const lines = billLines(bill);
  const issues = key[bill].issues;
  const flags = (result.discrepancies ?? []).filter(counted);
  const caught = new Set();
  let falsePos = 0;
  for (const f of flags) {
    const cited = citedLines(f, lines);
    const match = issues.filter((i) => i.category.includes(f.category) && i.lines.some((l) => cited.includes(l)));
    match.forEach((i) => caught.add(i.id));
    if (!match.length) falsePos++;
  }
  const required = issues.filter((i) => !i.optional);
  return {
    required: required.length,
    caught: required.filter((i) => caught.has(i.id)).length,
    missed: required.filter((i) => !caught.has(i.id)).map((i) => i.id),
    flags: flags.length,
    falsePos,
    overchargeHigh: result.overview?.estimatedOverchargeHigh ?? 0,
  };
}

if (process.argv[1] && process.argv[1].endsWith("score.mjs")) {
  const rows = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  const byMode = {};
  for (const r of rows) {
    if (!r.result || r.result.error) { (byMode[r.mode] ??= { errors: 0, runs: [] }).errors++; continue; }
    const s = scoreOne(r.bill, r.result);
    (byMode[r.mode] ??= { errors: 0, runs: [] }).runs.push({ bill: r.bill, run: r.run, ...s });
  }
  for (const [mode, m] of Object.entries(byMode)) {
    const sum = (k) => m.runs.reduce((a, r) => a + r[k], 0);
    const clean = m.runs.filter((r) => /bill-(02|10)/.test(r.bill));
    console.log(`\n${mode}: ${m.runs.length} audits, ${m.errors} errors`);
    console.log(`  seeded issues caught ${sum("caught")}/${sum("required")} (${(100 * sum("caught") / sum("required")).toFixed(1)}%)`);
    console.log(`  flags counted ${sum("flags")}, false positives ${sum("falsePos")} (${(100 * sum("falsePos") / Math.max(1, sum("flags"))).toFixed(1)}% of flags)`);
    console.log(`  false positives on the two near-clean bills (02, 10): ${clean.reduce((a, r) => a + r.falsePos, 0)} over ${clean.length} audits`);
    for (const r of m.runs) console.log(`   ${r.bill.slice(0, 7)} run ${r.run}: ${r.caught}/${r.required} fp ${r.falsePos}${r.missed.length ? " missed " + r.missed.join(",") : ""}`);
  }
}
