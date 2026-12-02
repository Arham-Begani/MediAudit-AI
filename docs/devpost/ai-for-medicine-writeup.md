![MediAudit AI: the bill asks $2,097, the insurer says the patient owes $147, hold back $1,950](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/01_hero.png)
*Pasting a bill and its Explanation of Benefits produces one answer: pay $147, hold back $1,950 until the billing office replies. Synthetic bill; a real Gemini result from our preview build (30 Nov 2026), replayed on a local copy. Not a real patient's bill.*

**MediAudit AI** reads a US medical bill, checks it against the insurer's Explanation of Benefits (EOB), explains every line in plain English and tells the patient how much to pay now and how much to hold back, with the words to say on the phone. Every flag has to point at real lines on the bill, or it is marked and left out of the totals.

MediAudit is **prior work, entered as it runs today**. The one thing we added for AI for Medicine is a **held-out evaluation**: 14 new synthetic documents written after the code froze, with the answer key committed before the scorer and before any run. On it, the current pipeline told the patient the exact amount to hold back **18 times out of 18**, against **13 of 18** for the pipeline it replaced.

![01 The problem](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-problem.png)

## The problem, and who has it

After a hospital visit in the US, a patient gets two papers: the hospital's bill and the insurer's EOB. They often disagree. The bill may ask for money the insurer's contract already wrote off, or include a charge that was never sent to insurance. Working out which paper is right, line by line, is hard even for people who read these for a living, and the cost of getting it wrong lands on the patient: paying money they don't owe, or a bill sent to collections.

![The bill and the EOB side by side, with the $900 ER visit and the $1,180 facility fee highlighted](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/02_problem.png)
*A synthetic Nashville ER visit. The bill asks $900 for the visit, the EOB says the patient owes $130 (remark CO-45: the rest is a contractual write-off), and a $1,180 facility fee is not on the EOB at all.*

**Who has it:** patients and the family members who handle their bills, with no billing training and a due date coming. MediAudit is about money, not care: it does not judge whether treatment was medically necessary.

![02 How it works for the patient](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-demo.png)

## How it works for the patient

**1. Paste or photograph the bill, then add the EOB.** Pick your state. Without an EOB, MediAudit audits the bill alone.

**2. Read one answer.** The result opens with what the bill asks, what the insurer says you owe, and how much to hold back until the billing office answers.

![Bill line 001 against EOB line 1: $900 asked, $130 owed, $770 write-off](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/03_insurance.png)
*Each insurance finding cites a line on both papers: bill line 001 against EOB line 1, and bill line 003, which is not on the EOB. Synthetic bill; real Gemini result, replayed.*

**3. Trust only what the bill backs.** Every flag shows the bill lines it rests on. A flag the bill doesn't support stays visible, marked, and is left out of every total.

![A duplicate-billing flag marked "Your bill doesn't back this" and "Disputed on review"](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/04_refused.png)
*Gemini's audit pass called the $1,180 facility fee a duplicate. A duplicate needs two charges and line 003 is billed once, so our server marks it "Your bill doesn't back this", and a second Gemini pass disputes it too. Synthetic bill; real Gemini result, replayed.*

![03 Method](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-method.png)

## Method

![Read, Parse (code), Find (Gemini), Check (code), Argue (Gemini)](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/06_mechanism.png)
*Code does the arithmetic; Gemini does the reading. Diagram.*

- **Read.** Gemini (`gemini-3-flash-preview`) reads a photo or PDF into text and masks identifiers; pasted text is used as is.
- **Parse and pair (code).** The bill becomes a numbered **line ledger** (`lib/ledger.ts`) with computed facts such as repeated codes and timed-unit totals (`lib/billing-facts.ts`). The EOB parser (`lib/eob.ts`) takes column meaning from the EOB's own header row, and each bill line is paired with at most one EOB line.
- **Find (Gemini).** The audit pass and the insurance check (`lib/insurance-check.ts`) run in parallel and return structured JSON that must cite line ids, amounts and a category.
- **Check (code).** The evidence check (`lib/evidence-check.ts`) tests every flag against the ledger: do the cited lines exist, does the amount match, does the claim fit (a duplicate needs two charges)? Insurance findings are checked against both papers and rejected when the bill asks no more than the EOB says the patient owes.
- **Argue (Gemini).** A second Gemini pass sees the ledger and the check results and argues against each flag. Disputed or unbacked ones stay on screen but out of the totals. The amount to hold back is added up by code, never by the model.
- **Built with** Next.js 15, React 19, TypeScript and `@google/genai`. 22 unit tests (`npm test`).

![04 Evaluation](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-eval.png)

## Evaluation

**Question.** Does the current pipeline (ledger, evidence check, EOB check) beat the pipeline it replaced on documents it was never tuned on?

**Metrics.** (1) Recall of seeded billing issues; (2) false positives, including on deliberately clean documents; (3) whether the patient is told the exact dollar amount to hold back (both ends of the range within $1 of the key). Wilson 95% intervals.

**Method.** The audit code froze on 30 November. On 2 December we wrote 8 bills and 6 bill + EOB pairs in layouts never used before (a revenue-code column, quantity × unit price, a dated statement with no line numbers, an EOB with different columns), 4 of them clean on purpose. The answer key was committed on its own (`cbd7016`) before the scorer (`a3fcb66`) and before any run. Old and new pipelines then ran three times each on the same Vercel preview build.

![Held-out test: exact hold-back 13/18 old vs 18/18 new; bill issues caught 33/33 old vs 31/33 new](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/09_heldout.png)
*Held-out test, 3 runs each, 2 Dec 2026, `gemini-3-flash-preview`. Raw runs and protocol in [`bench/heldout/RESULTS.md`](https://github.com/Arham-Begani/MediAudit-AI/blob/heldout-eval/bench/heldout/RESULTS.md).*

| Held-out, 3 runs pooled | Old pipeline | New pipeline |
|---|---|---|
| Exact hold-back amount | 13/18 (72%, CI 49–88%) | **18/18 (100%, CI 82–100%)** |
| Insurance issues caught | 12/12 | 12/12 |
| Bill issues caught | 33/33 (CI 90–100%) | 31/33 (94%, CI 80–98%) |
| False positives on bills | 7 | 6 |
| False alarms on the 4 clean documents | 0 | 0 |

Only the hold-back difference clears the noise. Without the EOB check, the old pipeline spotted the problems but told the patient the wrong amount: $115–165 instead of $265 on a pair with a deductible and a line never sent to insurance, in every run.

Earlier, a 20-document dev set written alongside the code gave the same direction (hold-back exact 20/20 new vs 18/20 old; false flags on plain bills 12% vs 19%), but it was written by the same people who tuned the code, so we weight the held-out test.

**Reproduce:** `npm run dev`, then `node bench/run.mjs --set heldout --runs 3` and `node bench/summarize.mjs bench/heldout/runs`. `python3 bench/heldout/gen-heldout.py` rebuilds the documents and key byte for byte.

![05 Who benefits, who could be harmed](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-harm.png)

## Who benefits, and who could be harmed

**Who benefits.** Patients and caregivers facing a bill they can't read, who get one number to act on and lines to point at on the phone. Billing offices also get a clearer, line-cited question instead of a vague complaint.

**Who could be harmed, and how.**
- **A false flag** could lead someone to hold back money they really owe, and a bill could go to collections. *What we did:* flags the bill doesn't back are left out of every total; deductibles, copays and coinsurance the EOB assigns to the patient are left alone; the result says to hold back *until the billing office answers*, not to refuse payment. Price flags still misfire (see Limitations).
- **A missed error** gives false reassurance. *What we did:* every report says its estimates come from AI and that charges and coverage should be confirmed with the provider or insurer.
- **Privacy.** Bills carry identifiers. *What we did:* the reader masks names, dates of birth and account numbers, nothing is stored, and all our testing used synthetic documents only.
- **Over-trust in AI price ranges.** Price ranges are model estimates, not a lookup of the hospital's chargemaster, and the app says so on every report.

![06 Limitations](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-limits.png)

## Limitations

- **The evidence check can throw out a true finding.** On the held-out statement with no line numbers, Gemini once cited only one of two duplicate rows, so the check rejected a real duplicate.
- **Recurring false positives** in both pipelines: a hot/cold pack on a physical-therapy bill flagged as unbundled in every run, and lab-panel prices flagged as upcoding.
- **Small, synthetic tests.** 14 held-out documents and 15 seeded issues; the intervals are wide. Synthetic statements are cleaner than real scans, multi-page claims or real EOB layouts.
- **It stays quiet where it should speak.** When the patient genuinely owes a line, it doesn't flag it, but it doesn't say so explicitly either.
- **US only,** and state protections are summarised by the model, not looked up.

![07 With another month](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-month.png)

## What we would do with another month

- Test on real, consented, de-identified EOBs from several insurers and on phone photos, with a billing advocate writing the answer key.
- Fix the evidence check's one-row duplicate case: let the server find the matching second row before rejecting.
- Say explicitly when the patient does owe a line.
- Generate a dispute letter that cites the same lines, and measure whether billing offices act on it.

![08 Prior work and attribution](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/a-credit.png)

## Prior work and attribution

![Before AI for Medicine: reader, audit, evidence check, EOB check. Added 2 Dec 2026: held-out set, answer key, scorer, runs](https://raw.githubusercontent.com/Arham-Begani/MediAudit-AI/heldout-eval/docs/devpost/10_prior.png)

**Before this event:** the bill reader, plain-English translation, audit pass, verifier, phone script (on `main`, to 31 October 2026), then the evidence check, the EOB check and a 20-document dev benchmark (branch `evidence-check`, 30 November 2026, also entered in SLAY HACKS). **Added for AI for Medicine, 2 December 2026** (branch [`heldout-eval`](https://github.com/Arham-Begani/MediAudit-AI/tree/heldout-eval)): the held-out documents and key, the scorer, the local runner and summary, the runs and their write-up. No audit code changed.

**Models, data and code.** Audits run on Google's Gemini (`gemini-3-flash-preview`) via `@google/genai`. Next.js, React, lucide-react; fonts Fraunces, Hanken Grotesk, IBM Plex. Every bill, EOB and test document is synthetic and written by us. The film's narration is a synthetic voice (Kokoro TTS). MIT licence.

**AI tools used.** The code for the recent updates, the synthetic test documents, the page images, the film and this write-up were made with help from an AI coding assistant (Claude).

**Run it yourself:** `git clone https://github.com/Arham-Begani/MediAudit-AI`, `git checkout heldout-eval`, `cp .env.example .env.local` and add a Gemini key as `GEMINI_API_KEY`, then `npm install`, `npm run dev`, and click **Try a bill with its EOB**.
