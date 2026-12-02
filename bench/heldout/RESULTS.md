# Held-out evaluation (written 2 December 2026, after the code froze)

Everything here is synthetic. No real patient data was used.

## Why a held-out set

The first benchmark ([bench/RESULTS.md](../RESULTS.md)) was written alongside the code it measures, and a few changes were made after seeing its results. So it can flatter the new pipeline. This set was written afterwards to check that the gains hold on documents the pipeline was never tuned on.

## Protocol

1. **Code freeze.** The last change to the audit pipeline is `5a3a7c2` (30 November 2026, a wording fix to one note). Nothing under `lib/` or `app/api/` that runs an audit has changed since; the only later `lib/` file is the held-out scorer.
2. **New documents, new layouts.** `bench/heldout/gen-heldout.py` writes 8 itemized bills and 6 bill + insurance EOB pairs, in layouts the dev set never used: a revenue-code column, quantity × unit price, a dated lab statement with no line numbers, and an EOB with different column names and order. Three documents are clean on purpose (h03, h07 bills; he02, he06 pairs) to measure false alarms.
3. **Answer key first.** `bench/heldout/heldout-key.json` (11 seeded bill issues, 4 seeded insurance issues, and the exact amount a patient can hold back on each pair) is committed on its own in `cbd7016`, before the scorer (`a3fcb66`) and before any run.
4. **Runs.** Old pipeline (`mode=baseline`, `main` as of 31 October) against new (`mode=evidence`), three runs each, all on the same Vercel preview build of `a3fcb66`, `gemini-3-flash-preview`, thinking level LOW, 2 December 2026 06:57 to 07:00 UTC. Every raw response summary is saved in [`runs/`](./runs/).
5. **Scoring** (`lib/bench-heldout-score.ts`). A seeded issue is caught when a counted flag cites its line (by line number, `#N`, `[N]` or the statement's own row id) or its code. A flag is counted when the second AI review did not dispute it and the evidence check did not mark it unsupported; for pairs it must also not be a cost the EOB says is the patient's. A counted flag that matches no seeded issue is a false positive. Hold-back is right when both ends of the told range are within $1 of the key.

## Results (pooled over three runs)

| | Old pipeline | New pipeline |
| :--- | :--- | :--- |
| Seeded bill issues caught | 33/33 (100%, 95% CI 90–100%) | 31/33 (94%, 95% CI 80–98%) |
| False positives on bills | 7 (0 on clean bills) | 6 (0 on clean bills) |
| Seeded insurance issues caught | 12/12 (95% CI 76–100%) | 12/12 (95% CI 76–100%) |
| False positives on pairs | 0 | 0 |
| **Exact hold-back amount** | **13/18 (72%, 95% CI 49–88%)** | **18/18 (100%, 95% CI 82–100%)** |

Intervals are Wilson 95% intervals. With this few documents, the bill-recall difference is within noise; the hold-back difference is the one that clears it.

## What this shows

- **The money figure is where the new pipeline earns its keep.** Without the EOB check, the old pipeline treats the bill and the EOB as one pasted text. It still spots the problem, but it tells the patient the wrong amount to hold back: on he05 (a deductible plus a line never sent to insurance) it said $115–165 in every run when the answer is $265; on he01 (a contractual write-off billed anyway) it said $508–558 in two of three runs. The new pipeline gave the exact figure on all 18.
- **Neither pipeline raised a false alarm on a clean document.**

## What did not go well

- **The evidence check wrongly threw out a real finding once.** On the dated lab statement with no line numbers (h05, run 1), the model cited only one of the two venipuncture rows, so the check marked a true duplicate "Your bill doesn't back this" and left it out. That is the check's job when a flag cites one line, but here it cost a real catch. A single unscored re-run of h05 afterwards caught both issues; it is not counted above.
- **One label miss.** In run 2 the new pipeline found the unbundled BMP components on h05 but labelled them Upcoding, so the scorer counted a miss and a false positive.
- **Recurring false positives, both pipelines:** a hot/cold pack (97010) on the physical-therapy bill flagged as unbundled in every run, and lab-panel prices flagged as Upcoding. Both are price or bundling judgements the reference table does not settle.
- **Small set.** 14 documents, 15 seeded issues, 3 runs. The intervals above are wide, and synthetic statements are cleaner than real scans.

## Reproduce

```bash
cp .env.example .env.local     # add GEMINI_API_KEY
npm install
npm run dev                    # terminal 1
node bench/run.mjs --set heldout --runs 3 --out bench/heldout/my-runs   # terminal 2
node bench/summarize.mjs bench/heldout/my-runs
python3 bench/heldout/gen-heldout.py   # optional: rebuilds the documents and key byte for byte
```

The `/api/bench` route answers on `npm run dev` and on preview deployments, never in production. Model output varies run to run, so expect numbers near these, not identical.
