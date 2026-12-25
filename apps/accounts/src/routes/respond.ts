// Small answers and helpers that several groups of routes share.
import { t } from "../i18n";
import type { Ctx } from "./context";

export function tooMany(c: Ctx, retryAfterSec: number) {
  c.header("retry-after", String(retryAfterSec));
  return c.json(
    { error: "RATE_LIMITED", message: t("Too many requests. Wait a while and try again.") },
    429,
  );
}

export function slugId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
