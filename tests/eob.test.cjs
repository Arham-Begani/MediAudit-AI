// Parser, pairing and evidence-check tests for the bill vs EOB cross-check,
// on the synthetic pairs in data/eob/.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parseLedger } = require("../.test-build/ledger.js");
const { parseEob, pairLines } = require("../.test-build/eob.js");
const { checkFinding } = require("../.test-build/insurance-check.js");

const read = (id, kind) => fs.readFileSync(path.join(__dirname, "..", "data", "eob", `${id}.${kind}.txt`), "utf8");
const load = (id) => {
  const ledger = parseLedger(read(id, "bill"));
  const eob = parseEob(read(id, "eob"));
  return { ledger, eob, pairs: pairLines(ledger, eob) };
};

test("an after-insurance statement keeps every printed amount", () => {
  const { ledger } = load("eob-08-ed-tn");
  assert.equal(ledger.length, 3);
  assert.deepEqual(ledger[0].amounts, [1420, 520, 0, 900]);
  assert.equal(ledger[0].amount, 900);
  assert.equal(ledger[0].code, "99284");
});

test("EOB columns come from the header row, remarks and legend are read", () => {
  const { eob } = load("eob-04-pt-mi");
  assert.equal(eob.lines.length, 3);
  assert.deepEqual(eob.lines.map((e) => e.id), ["E1", "E2", "E3"]);
  assert.equal(eob.lines[0].allowed, 120);
  assert.equal(eob.lines[0].youOwe, 24);
  assert.deepEqual(eob.lines[2].remarks, ["CO-18"]);
  assert.match(eob.legend["CO-18"], /duplicate/i);
  assert.equal(eob.network, "in");
});

test("a repeated code pairs with a different EOB line each time", () => {
  const { pairs } = load("eob-04-pt-mi");
  assert.deepEqual(pairs.map((p) => p.eob), ["E1", "E2", "E3"]);
  assert.equal(pairs[2].eobOwes, 0);
});

test("a bill line missing from the EOB pairs with nothing", () => {
  const { pairs } = load("eob-03-urgent-nc");
  assert.equal(pairs[2].eob, null);
});

test("a finding that matches both documents is matched", () => {
  const { ledger, eob, pairs } = load("eob-02-imaging-or");
  const f = { kind: "above-patient-responsibility", billLines: ["001"], eobLines: ["E1"], billAsks: 2068, eobSaysYouOwe: 103 };
  assert.equal(checkFinding(f, ledger, eob, pairs).status, "matched");
});

test("wrong amounts, missing lines and owed amounts are unsupported", () => {
  const { ledger, eob, pairs } = load("eob-02-imaging-or");
  const base = { kind: "above-patient-responsibility", billLines: ["001"], eobLines: ["E1"], billAsks: 2068, eobSaysYouOwe: 103 };
  assert.equal(checkFinding({ ...base, billAsks: 2480 }, ledger, eob, pairs).status, "unsupported");
  assert.equal(checkFinding({ ...base, eobLines: ["E9"] }, ledger, eob, pairs).status, "unsupported");
  assert.equal(checkFinding({ ...base, billLines: ["002"], eobLines: ["E2"], billAsks: 15.4, eobSaysYouOwe: 15.4 }, ledger, eob, pairs).status, "unsupported");
});

test("not-on-eob is refused for a line the EOB does list", () => {
  const { ledger, eob, pairs } = load("eob-03-urgent-nc");
  assert.equal(checkFinding({ kind: "not-on-eob", billLines: ["003"], eobLines: [], billAsks: 145, eobSaysYouOwe: 0 }, ledger, eob, pairs).status, "matched");
  assert.equal(checkFinding({ kind: "not-on-eob", billLines: ["001"], eobLines: [], billAsks: 50, eobSaysYouOwe: 0 }, ledger, eob, pairs).status, "unsupported");
});

test("a provider-liability denial needs a CO denial code on the EOB line", () => {
  const { ledger, eob, pairs } = load("eob-09-gi-wi");
  assert.equal(checkFinding({ kind: "denied-provider-liability", billLines: ["003"], eobLines: ["E3"], billAsks: 225, eobSaysYouOwe: 0 }, ledger, eob, pairs).status, "matched");
  assert.equal(checkFinding({ kind: "denied-provider-liability", billLines: ["001"], eobLines: ["E1"], billAsks: 172, eobSaysYouOwe: 172 }, ledger, eob, pairs).status, "unsupported");
});
