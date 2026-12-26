import type { Sql } from "../db";

/** What an organisation shows instead of LifeSmart's own name, mark and green. */
export interface Brand {
  id: string;
  slug: string;
  name: string;
  logo: string | null;
  colour: string | null;
  replyTo: string | null;
}

const HEX = /^#[0-9a-f]{6}$/;
export const isColour = (value: string) => HEX.test(value);

export async function loadBrands(sql: Sql, ids: string[]): Promise<Map<string, Brand>> {
  if (!ids.length) return new Map();
  const rows = await sql.query(
    `SELECT id, slug, coalesce(display_name, name) AS name, logo_version, brand_colour, reply_to
     FROM organisation WHERE id = ANY($1)`,
    [ids],
  );
  return new Map(
    rows.map((r) => [
      String(r.id),
      {
        id: String(r.id),
        slug: String(r.slug),
        name: String(r.name),
        logo: r.logo_version ? logoPath(String(r.id), String(r.logo_version)) : null,
        colour: (r.brand_colour as string | null) ?? null,
        replyTo: (r.reply_to as string | null) ?? null,
      },
    ]),
  );
}
export const loadBrand = async (sql: Sql, id: string) =>
  (await loadBrands(sql, [id])).get(id) ?? null;

const logoPath = (id: string, version: string) => `/brand/org/${id}/${version}`;
export const themePath = (colour: string | null | undefined) =>
  colour ? `/brand/theme/${colour.slice(1)}.css` : undefined;

// ---- Colour

type Rgb = [number, number, number];
const toRgb = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) =>
  `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;

function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
const mix = (from: string, to: string, amount: number) => {
  const [a, b] = [toRgb(from), toRgb(to)];
  return toHex(a.map((n, i) => n + (b[i]! - n) * amount) as Rgb);
};

/** Moves a colour towards `end` only as far as it takes to be readable on every background. */
function readable(colour: string, end: string, backgrounds: string[]) {
  for (let step = 0; step <= 20; step += 1) {
    const candidate = mix(colour, end, step / 20);
    if (backgrounds.every((bg) => contrast(candidate, bg) >= 4.6)) return candidate;
  }
  return end;
}

// The values of --ls-color-paper, -cream, -ink, -ink-800 and -navy in packages/tokens.
const PAPER = "#ffffff";
const CREAM = "#faf7f3";
const INK = "#06081a";
const DARK = ["#06081a", "#0d1130", "#161b45"];

/** The organisation's colour, adjusted so it always passes WCAG AA in light and dark. */
export function accents(colour: string) {
  const soft = mix(PAPER, colour, 0.12);
  return {
    light: { accent: readable(colour, INK, [PAPER, CREAM, soft]), text: PAPER, soft },
    dark: { accent: readable(colour, CREAM, DARK), text: INK, soft: mix(DARK[1]!, colour, 0.18) },
  };
}

export function themeCss(colour: string) {
  const { light, dark } = accents(colour);
  const block = (a: typeof light) =>
    `{--accent:${a.accent};--accent-text:${a.text};--accent-soft:${a.soft};--rail-active-text:${a.accent}}`;
  return [
    `:root:not([data-area="admin"])${block(light)}`,
    `:root[data-theme="dark"]:not([data-area="admin"])${block(dark)}`,
    `@media (prefers-color-scheme:dark){:root[data-theme="system"]:not([data-area="admin"])${block(dark)}}`,
  ].join("\n");
}

// The accounts site's own page and card surfaces, so a chosen accent reads clearly on both.
const ACCOUNTS_LIGHT = ["#ffffff", "#f6f6f7"];
const ACCOUNTS_DARK = ["#070708", "#111113"];

/** A person's chosen accent, darkened or lightened enough for WCAG AA on the accounts pages. */
export function chosenAccents(colour: string) {
  const lightSoft = mix(PAPER, colour, 0.14);
  const darkSoft = mix(ACCOUNTS_DARK[1]!, colour, 0.24);
  return {
    light: {
      accent: readable(colour, INK, [...ACCOUNTS_LIGHT, lightSoft]),
      text: PAPER,
      soft: lightSoft,
    },
    dark: {
      accent: readable(colour, CREAM, [...ACCOUNTS_DARK, darkSoft]),
      text: INK,
      soft: darkSoft,
    },
  };
}

/** One person's accent, applied on every page they open in their own account. */
export function accentThemeCss(colour: string) {
  const { light, dark } = chosenAccents(colour);
  const block = (a: typeof light) =>
    `{--accent:${a.accent};--accent-text:${a.text};--accent-soft:${a.soft};--link:${a.accent};--focus:${a.accent}}`;
  return [
    `:root${block(light)}`,
    `:root[data-theme="dark"]${block(dark)}`,
    `@media (prefers-color-scheme:dark){:root[data-theme="system"]${block(dark)}}`,
  ].join("\n");
}

/** Where the stylesheet for one person's accent lives. */
export const accentPath = (colour: string | null | undefined) =>
  colour && isColour(colour) ? `/brand/accent/${colour.slice(1)}.css` : undefined;

// ---- Logo

export const LOGO_MAX_BYTES = 200 * 1024;

/** The picture's real type, from its first bytes. Not SVG, which can carry scripts. */
export function imageType(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  const at = (i: number, ...want: number[]) => want.every((b, n) => bytes[i + n] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

export async function saveLogo(sql: Sql, id: string, bytes: Uint8Array, type: string) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const version = crypto.randomUUID().slice(0, 8);
  await sql.transaction([
    {
      text: `INSERT INTO organisation_logo (organisation_id, type, data) VALUES ($1, $2, $3)
             ON CONFLICT (organisation_id) DO UPDATE SET type = EXCLUDED.type, data = EXCLUDED.data`,
      params: [id, type, btoa(binary)],
    },
    { text: `UPDATE organisation SET logo_version = $2 WHERE id = $1`, params: [id, version] },
  ]);
}

export const removeLogo = (sql: Sql, id: string) =>
  sql.transaction([
    { text: `DELETE FROM organisation_logo WHERE organisation_id = $1`, params: [id] },
    { text: `UPDATE organisation SET logo_version = NULL WHERE id = $1`, params: [id] },
  ]);

export async function readLogo(sql: Sql, id: string) {
  const [row] = await sql.query(
    `SELECT type, data FROM organisation_logo WHERE organisation_id = $1`,
    [id],
  );
  if (!row) return null;
  const bytes = Uint8Array.from(atob(String(row.data)), (ch) => ch.charCodeAt(0));
  return { type: String(row.type), bytes };
}
