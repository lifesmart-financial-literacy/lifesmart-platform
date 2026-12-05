import type {
  AppDetailResponse,
  EnquiryCounts,
  OverviewResponse,
  Sources,
  Totals,
} from "../../worker/types";

/** What the wizard includes. App ids are the per-app detail sections. */
export interface AiExportSelection {
  overview: boolean;
  enquiries: boolean;
  appApis: boolean;
  appIds: string[];
}

export interface AiExportInput {
  preparedFor?: { name?: string; email?: string };
  overview: OverviewResponse | null;
  details: AppDetailResponse[];
  selection: AiExportSelection;
}

export function defaultSelection(appIds: string[]): AiExportSelection {
  return { overview: true, enquiries: true, appApis: true, appIds: [...appIds] };
}

export function selectionIsEmpty(selection: AiExportSelection): boolean {
  return (
    !selection.overview &&
    !selection.enquiries &&
    !selection.appApis &&
    selection.appIds.length === 0
  );
}

function n(value: number): string {
  return String(Math.round(value));
}

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function table(headers: string[], rows: string[][]): string {
  if (!rows.length) return "_None in this period._";
  const head = `| ${headers.map(cell).join(" | ")} |`;
  const rule = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n");
  return `${head}\n${rule}\n${body}`;
}

function changeText(current: number, previous: number): string {
  if (!previous && !current) return "0%";
  if (!previous) return "no previous period";
  const pct = ((current - previous) / previous) * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}% (previous ${n(previous)})`;
}

function sourceLine(sources: Sources): string {
  return (Object.keys(sources) as (keyof Sources)[])
    .map((key) => `${key}: ${sources[key]}`)
    .join(", ");
}

function totalsTable(current: Totals, previous: Totals): string {
  const rows: [string, number, number][] = [
    ["GA4 visitors", current.visitors, previous.visitors],
    ["Sessions", current.sessions, previous.sessions],
    ["Page views", current.pageViews, previous.pageViews],
    ["Cloudflare visits", current.cfVisits, previous.cfVisits],
    ["Cloudflare page views", current.cfPageViews, previous.cfPageViews],
  ];
  return table(
    ["Measure", "This period", "Change"],
    rows.map(([label, now, before]) => [label, n(now), changeText(now, before)]),
  );
}

function trendTable(
  points: { date: string; visitors: number; sessions: number; cfVisits: number }[],
): string {
  return table(
    ["Date", "GA4 visitors", "Sessions", "Cloudflare visits"],
    points.map((point) => [point.date, n(point.visitors), n(point.sessions), n(point.cfVisits)]),
  );
}

function enquiryBlock(enquiries: EnquiryCounts, heading: string): string {
  const lines = [
    `### ${heading}`,
    "",
    table(
      ["Measure", "Count"],
      [
        ["Total", n(enquiries.total)],
        ["Previous period", n(enquiries.previous)],
        ["Change", changeText(enquiries.total, enquiries.previous)],
        ["Quotes", n(enquiries.quote)],
        ["Sign-ups", n(enquiries.signup)],
        ["School", n(enquiries.byOrg.school)],
        ["Business", n(enquiries.byOrg.business)],
        ["Charity", n(enquiries.byOrg.charity)],
        ["New", n(enquiries.byStatus.new)],
        ["Contacted", n(enquiries.byStatus.contacted)],
        ["Won", n(enquiries.byStatus.won)],
        ["Closed", n(enquiries.byStatus.closed)],
        ["Flagged", n(enquiries.flagged)],
      ],
    ),
  ];
  if (enquiries.bySource.length) {
    lines.push(
      "",
      "Pages the form was opened from:",
      "",
      table(
        ["Path", "Count"],
        enquiries.bySource.map((row) => [row.path, n(row.count)]),
      ),
    );
  }
  if (enquiries.byDay.length) {
    lines.push(
      "",
      "Enquiries by day:",
      "",
      table(
        ["Date", "Count"],
        enquiries.byDay.map((row) => [row.date, n(row.count)]),
      ),
    );
  }
  return lines.join("\n");
}

function detailSection(detail: AppDetailResponse): string {
  const parts = [
    `## ${detail.app.name}`,
    "",
    `${detail.app.tagline} (${detail.app.url})`,
    "",
    `Sources: ${sourceLine(detail.sources)}.`,
    "",
    totalsTable(detail.current, detail.previous),
    "",
    `Engagement rate: ${(detail.current.engagementRate * 100).toFixed(1)}%. Average session: ${n(detail.current.avgSessionSeconds)} seconds.`,
    "",
    "### Daily trend",
    "",
    trendTable(detail.trend),
  ];
  if (detail.breakdowns) {
    const groups = [
      { title: "Country", rows: detail.breakdowns.country },
      { title: "Device", rows: detail.breakdowns.device },
      { title: "Channel", rows: detail.breakdowns.channel },
    ].filter((group) => group.rows.length);
    if (groups.length) {
      parts.push(
        "",
        "### Where people came from",
        "",
        ...groups.map(
          (group) =>
            `${group.title}: ${group.rows.map((row) => `${row.label} ${n(row.value)}`).join(", ")}`,
        ),
      );
    }
  }
  if (detail.topPages.length) {
    parts.push(
      "",
      "### Top pages (GA4)",
      "",
      table(
        ["Path", "Views", "Visitors"],
        detail.topPages.map((row) => [row.path, n(row.views), n(row.visitors)]),
      ),
    );
  }
  if (detail.cfTopPaths.length) {
    parts.push(
      "",
      "### Top paths (Cloudflare)",
      "",
      table(
        ["Path", "Views", "Visitors"],
        detail.cfTopPaths.map((row) => [row.path, n(row.views), n(row.visitors)]),
      ),
    );
  }
  if (detail.events.length) {
    parts.push(
      "",
      "### Events",
      "",
      table(
        ["Event", "Count", "Change"],
        detail.events.map((row) => [row.name, n(row.count), changeText(row.count, row.previous)]),
      ),
    );
  }
  if (detail.conversions.length) {
    parts.push(
      "",
      "### Conversions",
      "",
      table(
        ["Conversion", "Event", "Count", "Change"],
        detail.conversions.map((row) => [
          row.label,
          row.event,
          n(row.count),
          changeText(row.count, row.previous),
        ]),
      ),
    );
  }
  if (detail.enquiries) {
    parts.push("", enquiryBlock(detail.enquiries, "Enquiries"));
  }
  if (detail.appApi) {
    parts.push("", "### First-party app API", "", apiRow(detail.appApi));
  }
  return parts.join("\n");
}

function apiRow(row: OverviewResponse["appApis"][number]): string {
  const metrics = row.metrics
    ? Object.entries(row.metrics)
        .map(([key, value]) => `${key}: ${n(value)}`)
        .join("; ")
    : "";
  const bits = [`${row.name} (${row.app}): ${row.status}`];
  if (row.message) bits.push(row.message);
  if (metrics) bits.push(metrics);
  return bits.join(". ");
}

/**
 * Markdown brief: instructions for Claude first, then only the selected numbers.
 * Figures stay as plain integers so a model does not have to unpack "1.2K".
 */
export function buildAiExport(input: AiExportInput): string {
  const { overview, details, selection, preparedFor } = input;
  const span = overview ?? details[0];
  const who = [preparedFor?.name, preparedFor?.email].filter(Boolean).join(" ");
  const lines = [
    "# LifeSmart analytics export",
    "",
    "You are reading an export from LifeSmart Analytics (analytics.lifesmartfinance.com). Answer only from the figures in this document. Do not invent numbers, apps, dates, or people. When a source is marked demo, say those figures are sample data, not live traffic. When a source is off or error, say that measurement is missing.",
    "",
    "LifeSmart is a financial-education suite. This file is counts only: visitors, sessions, page views, events, and enquiry totals. It has no names, emails, messages, or school lists.",
    "",
    span
      ? `Period: ${span.from} to ${span.to} (${span.range} days), compared with the previous ${span.range} days.`
      : "Period: not included.",
    span ? `Generated: ${span.generatedAt}.` : "",
    who ? `Prepared for: ${who}.` : "",
    "",
    "How to answer:",
    "- Lead with the change versus the previous period.",
    "- Name the app when a number belongs to one product.",
    "- Quote paths and event names exactly as written.",
    "- If asked for a person, a message, or a school name, say this export does not contain that.",
    "",
  ].filter((line) => line !== undefined);

  if (selection.overview && overview) {
    lines.push(
      "## Suite overview",
      "",
      `Sources: ${sourceLine(overview.sources)}.`,
      "",
      totalsTable(overview.current, overview.previous),
      "",
      "### Daily trend",
      "",
      trendTable(overview.trend),
      "",
      "### Apps",
      "",
      table(
        ["App", "Visitors", "Change", "Sessions", "Page views", "Cloudflare visits"],
        overview.apps.map((app) => [
          app.name,
          n(app.hasGa4 ? app.current.visitors : app.current.cfVisits),
          changeText(
            app.hasGa4 ? app.current.visitors : app.current.cfVisits,
            app.hasGa4 ? app.previous.visitors : app.previous.cfVisits,
          ),
          n(app.current.sessions),
          n(app.current.pageViews || app.current.cfPageViews),
          n(app.current.cfVisits),
        ]),
      ),
      "",
    );
  }

  if (selection.enquiries && overview?.enquiries) {
    const enquiries = overview.enquiries;
    lines.push(
      "## Marketing enquiries",
      "",
      "Aggregates from the marketing site form. No personal details.",
      "",
      table(
        ["Measure", "Count"],
        [
          ["Total", n(enquiries.total)],
          ["Previous period", n(enquiries.previous)],
          ["Change", changeText(enquiries.total, enquiries.previous)],
          ["Quotes", n(enquiries.quote)],
          ["Sign-ups", n(enquiries.signup)],
          ["School", n(enquiries.byOrg.school)],
          ["Business", n(enquiries.byOrg.business)],
          ["Charity", n(enquiries.byOrg.charity)],
        ],
      ),
      "",
    );
  }

  if (selection.appApis && overview?.appApis.length) {
    lines.push(
      "## First-party app APIs",
      "",
      "Each app's own summary endpoint. missing_key means that app has no key yet; the other numbers are unaffected.",
      "",
      ...overview.appApis.map((row) => `- ${apiRow(row)}`),
      "",
    );
  }

  const wanted = new Set(selection.appIds);
  for (const detail of details) {
    if (!wanted.has(detail.app.id)) continue;
    lines.push(detailSection(detail), "");
  }

  return (
    lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}
