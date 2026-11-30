// The insurer's Explanation of Benefits (EOB), parsed into claim lines, and the
// arithmetic that lines it up against the provider's statement.
//
// Like the bill ledger, the parser is generic: a claim line is a text line with
// three or more dollar amounts, and the column meaning comes from the EOB's own
// header row when it has one. Nothing here knows about a particular insurer.
import type { LedgerLine } from "./ledger";

export interface EobLine {
  /** The id the model cites: "E" + the EOB's printed line number, or E1, E2, ... */
  id: string;
  code: string;
  description: string;
  billed: number | null;
  allowed: number | null;
  paid: number | null;
  /** What the EOB says the patient owes for this line (deductible + copay + coinsurance + non-covered). */
  youOwe: number | null;
  /** Remark / reason codes printed on the line, e.g. ["CO-45", "PR-2"]. */
  remarks: string[];
  raw: string;
}

export interface EobDoc {
  lines: EobLine[];
  /** Remark code -> the EOB's own explanation, from its legend. */
  legend: Record<string, string>;
  /** Network status the EOB prints for the provider, if any. */
  network: "in" | "out" | "";
}

type Col = "billed" | "allowed" | "paid" | "youOwe" | "other";

const MONEY = /\(?-?\$?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\)?/g;
const REMARK = /\b(?:CO|PR|OA|PI|CR|NSA|N|M|MA)-?\d{1,3}\b/g;
const CODE_TOKEN = /^(?:[A-Z]\d{4}|\d{5}|\d{4}[A-Z]|0?\d{3,4})$/;
const TOTALS = /\b(total|subtotal|balance|deductible met|out[- ]of[- ]pocket)\b/i;

function headerColumns(text: string): Col[] | null {
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.toUpperCase();
    if (!/ALLOWED|PLAN PAID|YOU OWE|PATIENT RESP/.test(l)) continue;
    const marks: { at: number; col: Col }[] = [];
    const find = (re: RegExp, col: Col) => {
      const m = l.match(re);
      if (m && m.index !== undefined) marks.push({ at: m.index, col });
    };
    find(/\b(BILLED|CHARGED?|AMOUNT BILLED|PROVIDER CHARGES?)\b/, "billed");
    find(/\b(ALLOWED|APPROVED|NEGOTIATED)\b/, "allowed");
    find(/\b(PLAN PAID|PLAN PAYS|PAID BY PLAN|WE PAID|INS(URANCE)? PAID)\b/, "paid");
    find(/\b(YOU OWE|YOUR SHARE|PATIENT RESP(ONSIBILITY)?|MEMBER RESP(ONSIBILITY)?|WHAT YOU OWE)\b/, "youOwe");
    if (marks.length >= 3) return marks.sort((a, b) => a.at - b.at).map((m) => m.col);
  }
  return null;
}

export function parseEob(text: string): EobDoc {
  const cols = headerColumns(text) ?? ["billed", "allowed", "paid", "youOwe"];
  const legend: Record<string, string> = {};
  const rows: (Omit<EobLine, "id"> & { printed: string | null })[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.trim();
    if (!raw) continue;
    const leg = raw.match(/^((?:CO|PR|OA|PI|CR|NSA|N|M|MA)-?\d{1,3})\s*[:\-–]\s*(.+)$/);
    if (leg) { legend[leg[1]] = leg[2].trim(); continue; }
    const money = [...raw.matchAll(MONEY)];
    if (money.length < 3 || TOTALS.test(raw)) continue;
    const firstAt = money[0].index ?? 0;
    const lastEnd = (money[money.length - 1].index ?? 0) + money[money.length - 1][0].length;
    let head = raw.slice(0, firstAt).trim();
    let printed: string | null = null;
    const lead = head.match(/^(?:line\s*|ln\s*)?#?(\d{1,3})[\s.:)\-|]+/i);
    if (lead && head.slice(lead[0].length).trim()) {
      printed = lead[1];
      head = head.slice(lead[0].length).trim();
    }
    // Drop a leading date if the EOB prints one per line.
    head = head.replace(/^\d{1,2}\/\d{1,2}\/\d{2,4}\s+/, "");
    const first = head.split(/\s+/)[0] ?? "";
    const code = CODE_TOKEN.test(first) ? first : "";
    const description = (code ? head.slice(first.length) : head).replace(/\s{2,}/g, " ").trim();
    const values = money.map((m) => Number(m[1].replace(/,/g, "")));
    const pick = (c: Col) => {
      const i = cols.indexOf(c);
      return i >= 0 && i < values.length ? values[i] : null;
    };
    const tail = raw.slice(lastEnd);
    rows.push({
      printed,
      code,
      description,
      billed: pick("billed"),
      allowed: pick("allowed"),
      paid: pick("paid"),
      youOwe: pick("youOwe") ?? values[values.length - 1],
      remarks: [...new Set(tail.match(REMARK) ?? [])],
      raw,
    });
  }
  const usePrinted =
    rows.length > 0 && rows.every((r) => r.printed !== null) && new Set(rows.map((r) => r.printed)).size === rows.length;
  const upper = text.toUpperCase();
  const network = /OUT[- ]OF[- ]NETWORK/.test(upper) ? "out" : /IN[- ]NETWORK/.test(upper) ? "in" : "";
  return {
    lines: rows.map(({ printed, ...r }, i) => ({ ...r, id: `E${usePrinted ? printed : i + 1}` })),
    legend,
    network,
  };
}

/** One bill line set against the EOB line for the same service. */
export interface LinePair {
  bill: string;
  eob: string | null;
  /** The bill's charge for the line (its first amount). */
  charge: number;
  /** What the bill asks the patient to pay for the line (its last amount). */
  billAsks: number;
  /** What the EOB says the patient owes for the matched line, or null when there is no EOB line. */
  eobOwes: number | null;
}

const cents = (n: number) => Math.round(n * 100);

/** Pair each bill line with at most one EOB line: same code first, preferring the same billed amount. */
export function pairLines(ledger: LedgerLine[], eob: EobDoc): LinePair[] {
  const used = new Set<string>();
  const out: LinePair[] = [];
  for (const l of ledger) {
    const charge = l.amounts?.[0] ?? l.amount;
    const pool = eob.lines.filter((e) => !used.has(e.id));
    const sameCode = pool.filter((e) => e.code && l.code && e.code.replace(/^0/, "") === l.code.replace(/^0/, ""));
    const sameAmount = (e: EobLine) => e.billed !== null && cents(e.billed) === cents(charge);
    const hit = sameCode.find(sameAmount) ?? sameCode[0] ?? (l.code ? undefined : pool.find(sameAmount));
    if (hit) used.add(hit.id);
    out.push({ bill: l.id, eob: hit?.id ?? null, charge, billAsks: l.amount, eobOwes: hit ? hit.youOwe : null });
  }
  return out;
}

const usd = (n: number | null) => (n === null ? "?" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** The EOB as the model sees it: one claim line per row, with its id and remark codes. */
export function eobBlock(eob: EobDoc): string {
  if (!eob.lines.length) return "(No claim lines could be read from the EOB.)";
  const rows = eob.lines.map(
    (e) =>
      `[${e.id}] ${e.code ? e.code + " | " : ""}${e.description} | billed ${usd(e.billed)} | allowed ${usd(e.allowed)} | plan paid ${usd(e.paid)} | patient owes ${usd(e.youOwe)}` +
      (e.remarks.length ? ` | remarks ${e.remarks.join(", ")}` : ""),
  );
  const legend = Object.entries(eob.legend).map(([k, v]) => `${k}: ${v}`);
  return [...rows, ...(legend.length ? ["", "Remark codes as the EOB explains them:", ...legend] : [])].join("\n");
}

/** Arithmetic facts for the model: each bill line against its EOB line. Counts, not findings. */
export function crossFacts(ledger: LedgerLine[], eob: EobDoc, pairs: LinePair[]): string {
  const facts: string[] = [];
  for (const p of pairs) {
    const l = ledger.find((x) => x.id === p.bill)!;
    const label = `Bill [${p.bill}]${l.code ? " " + l.code : ""} charge ${usd(p.charge)}, bill asks the patient ${usd(p.billAsks)}`;
    if (!p.eob) {
      facts.push(`${label}. No EOB line has this code${l.code ? "" : " or this billed amount"}.`);
      continue;
    }
    const e = eob.lines.find((x) => x.id === p.eob)!;
    const diff = p.eobOwes === null ? null : p.billAsks - p.eobOwes;
    facts.push(
      `${label}. Paired with EOB [${e.id}]: patient owes ${usd(e.youOwe)}${e.remarks.length ? ", remarks " + e.remarks.join(", ") : ""}.` +
        (diff === null ? "" : diff > 0.004 ? ` The bill asks ${usd(diff)} more than the EOB says.` : diff < -0.004 ? ` The bill asks ${usd(-diff)} less than the EOB says.` : " The two agree."),
    );
  }
  const unpaired = eob.lines.filter((e) => !pairs.some((p) => p.eob === e.id));
  for (const e of unpaired) facts.push(`EOB [${e.id}]${e.code ? " " + e.code : ""} has no matching bill line.`);
  const billTotal = pairs.reduce((a, p) => a + p.billAsks, 0);
  const eobTotal = eob.lines.reduce((a, e) => a + (e.youOwe ?? 0), 0);
  facts.push(`Sum the bill asks across its lines: ${usd(billTotal)}. Sum the EOB says the patient owes: ${usd(eobTotal)}.`);
  if (eob.network) facts.push(`The EOB lists the provider as ${eob.network === "in" ? "in-network" : "out-of-network"}.`);
  return facts.join("\n");
}
