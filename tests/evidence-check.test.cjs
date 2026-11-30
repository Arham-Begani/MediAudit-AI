const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseLedger, normalizeLineRef } = require("../.test-build/ledger.js");
const { computeFacts } = require("../.test-build/billing-facts.js");
const { checkFlag } = require("../.test-build/evidence-check.js");
const { finalizeAudit } = require("../.test-build/audit-integrity.js");

// A fictional statement written for these tests (not one of the data/ bills).
const BILL = `RIVERBEND CLINIC  ITEMIZED STATEMENT
LINE  CODE        DESCRIPTION                       CHARGE
01    99213       OFFICE VISIT EST PT LEVEL 3       150.00
02    97110       THERAPEUTIC EXERCISE 15MIN x4     360.00
03    97110       THERAPEUTIC EXERCISE ADDL         90.00
04    SUPPLY      COLD PACK                         25.00
PLAN: 30 MINUTE SESSION
TOTAL CHARGES                                       625.00
PAYMENT RECEIVED                                    (100.00)`;

test("ledger keeps charge lines, printed ids and units; skips totals and payments", () => {
  const L = parseLedger(BILL);
  assert.deepEqual(L.map((l) => l.id), ["01", "02", "03", "04"]);
  assert.equal(L[1].units, 4);
  assert.equal(L[1].code, "97110");
  assert.equal(L[3].code, "");
  assert.equal(L[0].amount, 150);
});

test("ledger falls back to row ids when lines are not numbered", () => {
  const L = parseLedger("ER VISIT LEVEL 4   1,420.00\nIV PUSH   240.00\nBALANCE DUE  1,660.00");
  assert.deepEqual(L.map((l) => l.id), ["R1", "R2"]);
  assert.equal(L[0].amount, 1420);
});

test("line references are normalized against the ledger", () => {
  const L = parseLedger(BILL);
  assert.equal(normalizeLineRef("line 2", L), "02");
  assert.equal(normalizeLineRef("[03]", L), "03");
  assert.equal(normalizeLineRef("09", L), null);
});

test("computed facts count repeated codes and timed units against the stated session", () => {
  const facts = computeFacts(parseLedger(BILL), BILL);
  assert.ok(facts.some((f) => f.kind === "repeated-code" && f.lines.join() === "02,03"));
  const t = facts.find((f) => f.kind === "timed-units");
  assert.match(t.text, /5 units/);
  assert.match(t.text, /30-minute session/);
});

const flag = (lines, chargedAmount, category = "Duplicate Billing") =>
  ({ item: "x", category, chargedAmount, benchmarkLow: 0, benchmarkHigh: 10, lines });

test("a flag citing real lines at their amounts is matched", () => {
  const L = parseLedger(BILL);
  assert.equal(checkFlag(flag(["02", "03"], 90), L).status, "matched");
  assert.equal(checkFlag(flag(["04"], 25, "Unbundled Supply Fee"), L).status, "matched");
  assert.equal(checkFlag(flag(["02"], 90, "Upcoding"), L).status, "matched"); // per-unit amount
});

test("a flag citing a missing line, a wrong amount, or no line is unsupported", () => {
  const L = parseLedger(BILL);
  assert.equal(checkFlag(flag(["07"], 25), L).status, "unsupported");
  assert.equal(checkFlag(flag(["04"], 40, "Unbundled Supply Fee"), L).status, "unsupported");
  assert.equal(checkFlag(flag([], 25), L).status, "unsupported");
  assert.equal(checkFlag(flag(["04"], 25), L).status, "unsupported"); // a duplicate needs two charges
});

test("unsupported flags stay visible but leave the estimate", () => {
  const packet = {
    overview: {}, decodedLines: [], safety: {},
    discrepancies: [
      { item: "a", chargedAmount: 90, benchmarkLow: 0, benchmarkHigh: 10, evidenceCheck: { status: "unsupported", lines: [], note: "" } },
      { item: "b", chargedAmount: 25, benchmarkLow: 0, benchmarkHigh: 5, evidenceCheck: { status: "matched", lines: ["04"], note: "" } },
    ],
  };
  const r = finalizeAudit(packet, "today");
  assert.equal(r.discrepancies.length, 2);
  assert.equal(r.overview.estimatedOverchargeLow, 20);
  assert.equal(r.overview.estimatedOverchargeHigh, 25);
});
