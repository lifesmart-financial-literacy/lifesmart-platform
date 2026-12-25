const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** "signInMethods" or "created_at" as words. */
const words = (key: string) => {
  const text = key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const when = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});
const empty = (v: unknown) => v === null || v === undefined || v === "";

function value(v: unknown): string {
  if (empty(v)) return "Not set";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (v instanceof Date || (typeof v === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v))) {
    return esc(when.format(new Date(v)));
  }
  if (Array.isArray(v)) return v.map(value).join(", ") || "None";
  if (typeof v === "object") {
    return Object.entries(v)
      .map(([k, inner]) => `${esc(words(k))}: ${value(inner)}`)
      .join("; ");
  }
  return esc(v);
}
const facts = (o: object) =>
  `<dl>${Object.entries(o)
    .map(([k, v]) => `<div><dt>${esc(words(k))}</dt><dd>${value(v)}</dd></div>`)
    .join("")}</dl>`;

/** The same copy as the JSON file, laid out to be read or printed. It loads nothing. */
export function exportAsPage(file: Record<string, unknown>): string {
  const { about, exportedAt, ...parts } = file;
  const sections = Object.entries(parts).map(([key, part]) => {
    const body = Array.isArray(part)
      ? part.length
        ? `<ol>${part.map((item) => `<li>${typeof item === "object" && item ? facts(item) : value(item)}</li>`).join("")}</ol>`
        : "<p>Nothing.</p>"
      : part && typeof part === "object"
        ? facts(part)
        : `<p>${empty(part) ? "Nothing." : value(part)}</p>`;
    return `<section><h2>${esc(words(key))}</h2>${body}</section>`;
  });
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Your LifeSmart data</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1.5rem;color:#06081a;background:#fff}h2{margin:2rem 0 .5rem;border-top:1px solid #ddd8d0;padding-top:1rem}dl{margin:0}dl div{display:flex;flex-wrap:wrap;gap:0 1rem}dt{color:#4f5368;min-width:11rem}dd{margin:0;overflow-wrap:anywhere}li{margin:.6rem 0}</style>
</head><body><h1>Your LifeSmart data</h1><p>${esc(about)}</p><p>Made on ${value(exportedAt)}.</p>${sections.join("")}</body></html>
`;
}
