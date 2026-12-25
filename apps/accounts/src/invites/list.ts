import { normalizeEmail } from "../access";

/** One person from a pasted list or a spreadsheet, before anything about them is checked. */
export interface ListedPerson {
  email: string;
  name: string | null;
  role: string | null;
  organisation: string | null;
}

const COLUMNS: Record<string, keyof ListedPerson> = {
  email: "email",
  "email address": "email",
  "e-mail": "email",
  name: "name",
  "full name": "name",
  role: "role",
  "access level": "role",
  organisation: "organisation",
  organization: "organisation",
  school: "organisation",
};

/** Splits comma, semicolon or tab separated text into rows of cells. Quotes may hold a line break. */
export function cellsOf(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') cell += text[++i];
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (ch === "," || ch === ";" || ch === "\t") endCell();
    else if (ch === "\n" || ch === "\r") {
      endCell();
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  endCell();
  rows.push(row);
  return rows.filter((cells) => cells.some(Boolean));
}

/** "Sam Reed <sam@example.com>", as mail programs copy it. */
function addressed(cell: string): { email: string; name: string | null } {
  const [, name, email] = /^(.*?)<([^<>]+)>$/.exec(cell) ?? [];
  return email
    ? { email: normalizeEmail(email), name: name!.replace(/"/g, "").trim() || null }
    : { email: normalizeEmail(cell), name: null };
}

/**
 * Reads people from pasted text or a CSV file. With a heading row, columns go by name. Without
 * one, a line is either several addresses, or one address with a name beside it.
 */
export function readList(text: string): ListedPerson[] {
  const rows = cellsOf(text.replace(/^\uFEFF/, ""));
  const headings = (rows[0] ?? []).map((cell) => COLUMNS[cell.toLowerCase()]);
  if (headings.includes("email")) {
    return rows.slice(1).map((cells) => {
      const cell = (key: keyof ListedPerson) => cells[headings.indexOf(key)]?.slice(0, 254) || null;
      return {
        email: normalizeEmail(cell("email") ?? ""),
        name: cell("name")?.slice(0, 100) ?? null,
        role: cell("role"),
        organisation: cell("organisation"),
      };
    });
  }
  return rows.flatMap((cells) => {
    const filled = cells.filter(Boolean);
    const emails = filled.filter((cell) => cell.includes("@"));
    const plain = { role: null, organisation: null };
    if (emails.length === 1 && filled.length > 1) {
      const found = addressed(emails[0]!);
      const name = found.name ?? filled.find((cell) => cell !== emails[0])!;
      return [{ ...plain, email: found.email.slice(0, 254), name: name.slice(0, 100) }];
    }
    return filled.map((cell) => {
      const { email, name } = addressed(cell.slice(0, 400));
      return { ...plain, email: email.slice(0, 254), name: name?.slice(0, 100) ?? null };
    });
  });
}
