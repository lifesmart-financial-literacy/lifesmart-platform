import type { State, Status } from "./monitor";
import { DAYS_SHOWN, lasted, ukTime } from "./monitor";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

const HEADLINE: Record<State, string> = {
  up: "Everything is working",
  down: "Something is not working",
  unknown: "We cannot tell right now",
};
const LABEL: Record<State, string> = { up: "Working", down: "Not working", unknown: "Not known" };
const MARK: Record<State, string> = {
  up: '<path d="m6 12.5 4 4 8-9"/>',
  down: '<path d="M12 6.5v7M12 17.2v.3"/>',
  unknown: '<path d="M7 12h10"/>',
};
const mark = (state: State) =>
  `<svg class="mark ${state}" viewBox="0 0 24 24" aria-hidden="true">${MARK[state]}</svg>`;

/** Never rounds up to 100% when something failed. */
export const percent = (share: number) =>
  share === 1 ? "100%" : `${(Math.floor(share * 10_000) / 100).toFixed(2)}%`;

function history(service: Status["services"][number]) {
  const seen = service.days.filter((d) => d.checks);
  if (!seen.length) return `<p class="muted">No checks yet.</p>`;
  const bad = seen.filter((d) => d.failures).length;
  const said = `${percent(service.uptime!)} of checks passed over ${
    seen.length === 1 ? "1 day" : `${seen.length} days`
  }. ${bad ? `Problems on ${bad === 1 ? "1 day" : `${bad} days`}.` : "No problems."}`;
  const bars = service.days
    .map((d) => `<i class="${!d.checks ? "none" : d.failures ? "some" : "all"}"></i>`)
    .join("");
  return `<div class="days" aria-hidden="true">${bars}</div>
      <div class="ends muted" aria-hidden="true"><span class="long">${DAYS_SHOWN} days ago</span><span class="short">30 days ago</span><span>Today</span></div>
      <p class="muted">${said}</p>`;
}

function headline(status: Status, now: number) {
  const { checkedAt, state } = status;
  if (checkedAt === null) return "The first check has not run yet.";
  const ago = now - checkedAt;
  if (state === "unknown") {
    return `The last check was ${lasted(ago)} ago. LifeSmart may be working normally.`;
  }
  const when = ago < 90_000 ? "in the last minute" : `${lasted(ago)} ago`;
  return `Checked ${when}. We check every minute.`;
}

export function statusPage(status: Status, now: number, accountsUrl: string) {
  const past = status.incidents;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${HEADLINE[status.state]} - LifeSmart status</title>
<meta name="description" content="Whether you can sign in to LifeSmart right now, and what went wrong recently.">
<link rel="icon" href="/icon.png">
<link rel="stylesheet" href="/lifesmart-tokens.css">
<link rel="stylesheet" href="/status.css">
</head>
<body>
<header><a class="wordmark" href="/"><img src="/icon.png" width="28" height="28" alt="">LifeSmart <small>Status</small></a></header>
<main>
  <section class="now ${status.state}">
    ${mark(status.state)}
    <div><h1>${HEADLINE[status.state]}</h1><p>${headline(status, now)}</p></div>
  </section>
${status.notices
  .map(
    (n) => `  <section class="card notice">
    <h2>${esc(n.title)}</h2>
    <p>${esc(n.text)}</p>
    <p class="muted">${ukTime(n.at)}</p>
  </section>
`,
  )
  .join("")}${status.services
    .map(
      (s) => `  <section class="card">
    <div class="head"><h2>${esc(s.name)}</h2><span class="state ${s.state}">${mark(s.state)}${LABEL[s.state]}</span></div>
    <p>${esc(s.about)}${s.state === "down" && s.since ? `. Not working since ${ukTime(s.since)}` : ""}</p>
    ${history(s)}
  </section>
`,
    )
    .join("")}  <section class="card">
    <h2>What went wrong</h2>
${
  past.length
    ? `    <ul>${past
        .map(
          (i) =>
            `<li><strong>${esc(i.service)}</strong><span>${ukTime(i.startedAt)}, ${
              i.endedAt === null ? "still going on" : `for ${lasted(i.endedAt - i.startedAt)}`
            }</span></li>`,
        )
        .join("")}</ul>`
    : `    <p class="muted">Nothing in the last ${DAYS_SHOWN} days.</p>`
}
  </section>
</main>
<footer><a href="${esc(accountsUrl)}">LifeSmart Accounts</a><a href="https://lifesmartfinance.com/contact">Help</a><a href="/status.json">Status for computers</a></footer>
</body>
</html>`;
}
