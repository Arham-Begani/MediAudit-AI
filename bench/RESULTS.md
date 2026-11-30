# Benchmark results (SLAY HACKS update, 30 November 2026)

Everything here is synthetic. No real patient data was used.

## What is compared
- **Old**: the pipeline exactly as it was on `main` before the event (last change 31 October 2026), kept as `mode: "baseline"` in `lib/run-audit.ts`.
- **New**: the pipeline on the `evidence-check` branch: line ledger and evidence check, and, when an EOB is added, the bill-vs-insurance check.

Runs used the preview-only `/api/bench` route on Vercel preview builds, `gemini-3-flash-preview`, thinking level LOW. Answer keys were committed before the code they score (`271a7ab` before the evidence check, `96a2066` before the EOB check).

## 1. Ten text bills (`data/*.txt`, key `bench/answer-key.json`, 25 seeded issues)
A flag catches an issue when it has the issue's category and cites one of its lines. Flags disputed by the verifier or marked "your bill doesn't back this" (the evidence check) are not counted. A counted flag that catches nothing is a false positive.

| run | build | old: caught, counted flags, false positives | new: caught, counted flags, false positives |
|---|---|---|---|
| 1 | 23f2c4b | 25/25, 40, 6 | 24/25, 37, 5 |
| 2 | 31baa78 | 25/25, 38, 8 | 25/25, 33, 5 |
| 3 | 03fb113 | 25/25, 42, 9 | 25/25, 35, 3 |
| **3 runs** | | **75/75, 120, 23 (19%)** | **74/75, 105, 13 (12%)** |

The new pipeline's one miss (run 1, bill 04) was a duplicate MRI it labelled Upcoding. Most of the drop in false positives comes from the verifier, which now sees the ledger and the evidence check. The evidence check itself marked no flag in these runs: on clean, typed bills the model cites real lines. It is there for messy photos and hallucinated lines, which this set does not test.

## 2. Ten bill + EOB pairs (`data/eob/`, key `bench/eob-answer-key.json`, 7 seeded issues)
Old gets the bill and the EOB pasted together as one document, which is all a patient could do before. An issue is caught when any counted flag or finding cites one of its bill lines; category is ignored, which favours the old pipeline. "Hold-back right" means the patient is told, to the dollar, the amount the bill asks for that the EOB says they do not owe (`bench/eob-expected-amounts.json`; this metric was added after run 1, see below).

| run | build | old: caught, hold-back right, false positives | new: caught, hold-back right, insurance false positives |
|---|---|---|---|
| 1 | df3fd4f | 6/7, (not scored), 0 | 7/7, (not scored; all six exact), 0 |
| 2 | 31baa78 | 6/7, 9/10, 0 | 7/7, 10/10, 0 |
| 3 | 03fb113 | 6/7, 9/10, 0 | 7/7, 10/10, 0 |

- Old missed the same issue every run: on pair 08 it found the facility fee that never went to insurance but not the $770 write-off billed on the ER visit, so it told the patient $1,180 instead of $1,950.
- Old labels insurance problems as Upcoding or Duplicate Billing and marks the EOB's amounts as "reference-table" grounding.
- New's audit pass added price or coding flags on lines with no seeded issue: 2 in run 1, 1 in run 2, 1 in run 3 (pair 10, the ER level 3 visit). These are counted against it here.
- On the two pairs where the patient genuinely owes money (05 deductible, 07 non-covered cosmetic service), neither pipeline flagged anything.

## Changes made after seeing results (disclosed)
- After EOB run 1: the audit pass now sees the EOB as context and is told to leave bill-vs-EOB differences to the insurance check; the hold-back metric was added because line catches gave both pipelines nearly equal credit.
- After EOB run 2: the audit pass still reported some insurance issues itself, so a flag on a line the insurance check already reports is now counted once (`coveredByInsurance`).
- Before any scored run: the text-bill scorer was fixed to parse codes with spaces and to match a flag that cites a CPT code rather than a line number.

## Limits
- Twenty synthetic documents written by the same team that built the checks. They are clean, typed, and short. They say nothing about photos, real EOB layouts, multi-page claims or real billing offices.
- Gemini output varies run to run; three runs is a small sample.
- The EOB parser reads a claim line as a text line with three or more amounts and takes column meaning from the EOB's header row. Real EOBs that print one service across several lines will need more work.
