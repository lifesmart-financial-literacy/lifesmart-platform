import type { Env } from "./env";

// Transactional email for accounts (verification, password reset) through Resend.
// Only on when RESEND_API_KEY is set; without it the flows stay off and nothing changes.

export interface Mail {
  to: string;
  subject: string;
  heading: string;
  body: string;
  action: { label: string; url: string };
}

export function emailEnabled(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function renderMail(mail: Mail): { html: string; text: string } {
  const html = `<!doctype html><html lang="en-GB"><body style="margin:0;background:#f6f4ff;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d1b2c">
<div style="max-width:480px;margin:32px auto;background:#fff;border-radius:16px;padding:32px">
<h1 style="font-size:20px;margin:0 0 16px">${esc(mail.heading)}</h1>
<p style="line-height:1.5">${esc(mail.body)}</p>
<p style="margin:24px 0"><a href="${esc(mail.action.url)}" style="background:#5a2fd6;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">${esc(mail.action.label)}</a></p>
<p style="color:#5d5a72;font-size:13px;line-height:1.5">If the button doesn't work, paste this link into your browser:<br>${esc(mail.action.url)}</p>
<p style="color:#5d5a72;font-size:13px">If you didn't ask for this, you can ignore this email.</p>
</div></body></html>`;
  const text = `${mail.heading}\n\n${mail.body}\n\n${mail.action.label}: ${mail.action.url}\n\nIf you didn't ask for this, you can ignore this email.\n`;
  return { html, text };
}

export async function sendMail(env: Env, mail: Mail, fetchImpl: typeof fetch): Promise<void> {
  const { html, text } = renderMail(mail);
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM?.trim() || "LifeSmart <accounts@lifesmartfinance.com>",
      to: [mail.to],
      subject: mail.subject,
      html,
      text,
    }),
  });
  if (!res.ok) throw new Error(`email send failed (${res.status})`);
}
