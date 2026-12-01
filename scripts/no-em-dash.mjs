#!/usr/bin/env node
/**
 * Find or fix em dashes (U+2014) across the repo.
 *
 *   node scripts/no-em-dash.mjs [--check] [paths...]
 *   node scripts/no-em-dash.mjs --fix [paths...]
 *
 * Dependency-free (Node 18+). Copied identically between LifeSmart repos.
 */
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const EM = String.fromCharCode(0x2014);
const SELF = fileURLToPath(import.meta.url);
const MAX_BYTES = 5 * 1024 * 1024;
const LOCKFILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb"]);
const SKIP_DIR_PARTS = new Set(["vendor", "dist", "build", ".next", "node_modules"]);

const args = process.argv.slice(2);
const fix = args.includes("--fix");
const check = args.includes("--check") || !fix;
const pathArgs = args.filter((a) => a !== "--fix" && a !== "--check");

function gitList() {
  const tracked = spawnSync("git", ["ls-files", "-z"], { encoding: "buffer" });
  const others = spawnSync("git", ["ls-files", "-z", "--others", "--exclude-standard"], {
    encoding: "buffer",
  });
  if (tracked.status !== 0) {
    console.error(tracked.stderr?.toString() || "git ls-files failed");
    process.exit(2);
  }
  const out = Buffer.concat([tracked.stdout || Buffer.alloc(0), others.stdout || Buffer.alloc(0)]);
  const files = [];
  let start = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === 0) {
      if (i > start) files.push(out.subarray(start, i).toString("utf8"));
      start = i + 1;
    }
  }
  return files;
}

function shouldSkip(file) {
  const abs = resolve(file);
  if (abs === SELF) return true;
  const base = file.split(/[/\\]/).pop() || file;
  if (LOCKFILES.has(base)) return true;
  if (/\.min\./i.test(base)) return true;
  const parts = file.split(/[/\\]/);
  for (const p of parts) {
    if (SKIP_DIR_PARTS.has(p)) return true;
  }
  try {
    const st = statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return true;
  } catch {
    return true;
  }
  return false;
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8192);
  for (let i = 0; i < n; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

/** Detect BOM + normalize to \n for scanning; remember original EOL. */
function decode(buf) {
  let bom = "";
  let offset = 0;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    bom = "\uFEFF";
    offset = 3;
  }
  let text = buf.subarray(offset).toString("utf8");
  let eol = "\n";
  if (text.includes("\r\n")) eol = "\r\n";
  else if (text.includes("\r")) eol = "\r";
  return { bom, text, eol };
}

function normalizeRepresentations(text) {
  return text
    .replace(/&mdash;/gi, EM)
    .replace(/&#8212;/g, EM)
    .replace(/\\u2014/g, EM)
    .replace(/\\u\{2014\}/gi, EM);
}

/**
 * Replacement rules (in order), per the no-em-dash standard:
 * 1. Between word characters or closing punctuation -> " - "
 * 2. At start of line / list item -> "- "
 * 3. Numeric range between digits -> "-"
 * 4. Any remaining -> "-"
 *
 * Word characters for rule 1 are letters (not digits) so rule 3 can own ranges.
 */
function replaceEm(text) {
  let t = normalizeRepresentations(text);

  // Rule 1: letter/closing-punct EM letter/opening-or-letter.
  // Quotes are omitted so a lone placeholder EM between quotes becomes "-" via
  // rule 4, not " - " via this rule.
  t = t.replace(new RegExp(`([\\p{L}_)\\]}».,!?])\\s*${EM}\\s*([\\p{L}_(\\[{«])`, "gu"), "$1 - $2");

  // Rule 2: start of line or list item
  t = t.replace(new RegExp(`(^|\\n)([ \\t]*)${EM}\\s*`, "g"), "$1$2- ");

  // Rule 3: numeric range
  t = t.replace(new RegExp(`(\\d)\\s*${EM}\\s*(\\d)`, "g"), "$1-$2");

  // Rule 4: remaining
  t = t.replace(new RegExp(EM, "g"), "-");

  return t;
}

function findMatches(text) {
  const normalized = normalizeRepresentations(text);
  const hits = [];
  const lines = normalized.split(/\n/);
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let col = line.indexOf(EM);
    while (col !== -1) {
      hits.push({ line: li + 1, col: col + 1 });
      col = line.indexOf(EM, col + 1);
    }
  }
  return hits;
}

function limitToPathArgs(files) {
  if (pathArgs.length === 0) return files;
  const absArgs = pathArgs.map((p) => resolve(p));
  return files.filter((f) => {
    const abs = resolve(f);
    return absArgs.some((a) => abs === a || abs.startsWith(a + sep));
  });
}

function main() {
  let files = gitList().filter((f) => !shouldSkip(f));
  files = limitToPathArgs(files);

  let dirtyFiles = 0;
  let dirtyCount = 0;
  let exitCode = 0;

  for (const file of files) {
    let buf;
    try {
      buf = readFileSync(file);
    } catch {
      continue;
    }
    if (isBinary(buf)) continue;

    const { bom, text, eol } = decode(buf);
    // Work in \n-normalized form for rules; re-apply EOL on write.
    const normalizedEol = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const hits = findMatches(normalizedEol);
    if (hits.length === 0) continue;

    if (check && !fix) {
      const rel = relative(process.cwd(), file) || file;
      for (const h of hits) {
        console.log(`${rel}:${h.line}:${h.col}`);
      }
      exitCode = 1;
      dirtyFiles += 1;
      dirtyCount += hits.length;
      continue;
    }

    if (fix) {
      const fixed = replaceEm(normalizedEol);
      const out = bom + (eol === "\n" ? fixed : fixed.replace(/\n/g, eol));
      writeFileSync(file, out, "utf8");
      const rel = relative(process.cwd(), file) || file;
      const n = hits.length;
      console.log(`${rel}: ${n}`);
      dirtyFiles += 1;
      dirtyCount += n;
    }
  }

  if (fix) {
    console.log(`Fixed ${dirtyCount} em dash(es) in ${dirtyFiles} file(s).`);
  } else if (exitCode !== 0) {
    console.error(
      `Found ${dirtyCount} em dash(es) in ${dirtyFiles} file(s). Run: npm run fix:dashes`,
    );
  }

  process.exit(exitCode);
}

main();
