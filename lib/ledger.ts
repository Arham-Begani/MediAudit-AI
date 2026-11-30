// The line ledger: the statement transcript parsed into numbered charge lines.
//
// The model cites these ids, and the server uses them to check each flag
// against the bill itself. Parsing is deliberately generic (a charge line is
// a text line that ends in a dollar amount); it knows nothing about any
// particular bill.

export interface LedgerLine {
  /** The id the model cites: the bill's own line number when it prints one, else R1, R2, ... */
  id: string;
  /** True when the id is the statement's printed line number. */
  printed: boolean;
  /** First code-like token (CPT, HCPCS, revenue code) or "" when none. */
  code: string;
  description: string;
  /** Units from "x5", "x 5", "5 UNITS" or "5 UNITS"; 1 when not stated. */
  units: number;
  /** The line's last amount: what it charges, or on a statement after insurance, what it asks the patient to pay. */
  amount: number;
  /** Every amount printed on the line, in order (charge, insurance paid, adjustment, you owe ...). */
  amounts: number[];
  raw: string;
}

const MONEY_AT_END = /\(?-?\$?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\)?\s*$/;
const NOT_A_CHARGE =
  /\b(total|subtotal|balance|responsibility|payment|paid|adjustment|discount|amount due|insurance|deductible|copay|coinsurance|write[- ]?off|credit)\b/i;
const LEADING_NUMBER = /^\s*(?:line\s*)?#?(\d{1,4})[\s.:)\-|]+/i;
const CODE_TOKEN = /^(?:[A-Z]\d{4}|\d{5}|\d{4}[A-Z]|0?\d{3,4})$/;
const UNITS = /(?:\bx\s?(\d{1,3})\b|\b(\d{1,3})\s*units?\b)/i;

export function parseLedger(transcript: string): LedgerLine[] {
  const rows: Omit<LedgerLine, "id" | "printed">[] = [];
  const printedIds: (string | null)[] = [];
  for (const rawLine of transcript.split(/\r?\n/)) {
    const raw = rawLine.trim();
    if (!raw) continue;
    const money = raw.match(MONEY_AT_END);
    if (!money || NOT_A_CHARGE.test(raw)) continue;
    let rest = raw.slice(0, money.index).trim();
    // A statement after insurance prints several amounts per line (charge, paid, adjustment, you owe).
    const amounts: number[] = [];
    while (true) {
      const more = rest.match(/(?:^|\s)\(?-?\$?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})\)?\s*$/);
      if (!more || more.index === undefined) break;
      amounts.unshift(Number(more[1].replace(/,/g, "")));
      rest = rest.slice(0, more.index).trim();
    }
    amounts.push(Number(money[1].replace(/,/g, "")));
    let printed: string | null = null;
    const lead = rest.match(LEADING_NUMBER);
    if (lead && rest.slice(lead[0].length).trim()) {
      printed = lead[1];
      rest = rest.slice(lead[0].length).trim();
    }
    const first = rest.split(/\s+/)[0] ?? "";
    const code = CODE_TOKEN.test(first) ? first : "";
    const description = (code ? rest.slice(first.length) : rest).replace(/\s{2,}/g, " ").trim();
    const u = description.match(UNITS);
    const units = u ? Number(u[1] ?? u[2]) : 1;
    rows.push({ code, description, units: units > 0 ? units : 1, amount: amounts[amounts.length - 1], amounts, raw });
    printedIds.push(printed);
  }
  // Use printed line numbers only when every charge line has one and none repeats.
  const usePrinted =
    rows.length > 0 &&
    printedIds.every((p) => p !== null) &&
    new Set(printedIds).size === printedIds.length;
  return rows.map((r, i) => ({
    ...r,
    id: usePrinted ? (printedIds[i] as string) : `R${i + 1}`,
    printed: usePrinted,
  }));
}

/** The ledger as the model sees it: one charge per line, with its id. */
export function ledgerBlock(ledger: LedgerLine[]): string {
  if (!ledger.length) return "(No charge lines could be parsed; cite evidence by quoting the statement.)";
  return ledger
    .map((l) =>
      `[${l.id}] ${l.code ? l.code + " | " : ""}${l.description} | units ${l.units} | ` +
      (l.amounts.length > 1
        ? `amounts in printed order ${l.amounts.map((a) => "$" + a.toFixed(2)).join(" / ")}`
        : `$${l.amount.toFixed(2)}`))
    .join("\n");
}

/** Accept "002", "line 002", "L002", "R3" or a bare number that matches a ledger id. */
export function normalizeLineRef(ref: string, ledger: LedgerLine[]): string | null {
  const s = String(ref).trim().replace(/^(line|ln|row)\s*#?/i, "").replace(/^\[|\]$/g, "").trim();
  if (ledger.some((l) => l.id === s)) return s;
  const n = s.replace(/^[LR]/i, "");
  if (/^\d+$/.test(n)) {
    const hit = ledger.find((l) => (l.printed ? Number(l.id) : Number(l.id.slice(1))) === Number(n));
    if (hit) return hit.id;
  }
  return null;
}
