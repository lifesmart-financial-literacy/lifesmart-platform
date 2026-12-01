import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const nf = new Intl.NumberFormat("en-GB");
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });

export function formatNumber(n: number): string {
  return Math.abs(n) >= 10_000 ? compact.format(n) : nf.format(Math.round(n));
}

/** Percentage change, or null when there is nothing to compare with. */
export function change(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return ((current - previous) / previous) * 100;
}

export function formatDuration(seconds: number): string {
  if (!seconds) return "0s";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/London",
});
export function formatDay(iso: string): string {
  return day.format(new Date(`${iso}T12:00:00Z`));
}

const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/London",
});
export function formatTime(iso: string): string {
  return `${time.format(new Date(iso))} UK time`;
}

/** Friendly names for GA4 and shared-catalogue events. */
export const EVENT_LABELS: Record<string, string> = {
  page_view: "Page views",
  session_start: "Sessions started",
  first_visit: "First visits",
  user_engagement: "Engaged moments",
  scroll: "Scrolled to the end",
  click: "Outbound clicks (GA)",
  cta_clicked: "CTA clicks",
  outbound_link_clicked: "Clicks to other apps",
  tool_started: "Tool started",
  tool_step_completed: "Tool step completed",
  tool_completed: "Tool completed",
  tool_error: "Tool errors",
  result_exported: "Results exported",
  lesson_viewed: "Lessons viewed",
  lesson_started: "Lessons started",
  lesson_activity_completed: "Lesson activities done",
  lesson_completed: "Lessons completed",
  feature_used: "Features used",
  feedback_submitted: "Feedback sent",
  login: "Sign-ins",
  sign_up: "Sign-ups",
};

export function eventLabel(name: string): string {
  return EVENT_LABELS[name] ?? name.replace(/_/g, " ");
}
