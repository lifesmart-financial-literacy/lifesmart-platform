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
  // LifeSmart brand (packages/tokens): cream page, ink text, green pill button. Inline styles
  // only, so it renders the same in Gmail, Outlook and Apple Mail.
  const html = `<!doctype html><html lang="en-GB"><body style="margin:0;background:#faf7f3;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;color:#06081a">
<div style="max-width:520px;margin:0 auto;padding:28px 16px">
<p style="margin:0 0 18px;font-family:Impact,'Arial Black',sans-serif;font-size:22px;letter-spacing:.5px;color:#06081a">LifeSmart</p>
<div style="background:#ffffff;border:1px solid #ddd8d0;border-radius:22px;padding:32px">
<h1 style="font-size:22px;line-height:1.25;margin:0 0 14px;color:#06081a">${esc(mail.heading)}</h1>
<p style="line-height:1.55;font-size:16px;margin:0">${esc(mail.body)}</p>
<p style="margin:28px 0"><a href="${esc(mail.action.url)}" style="display:inline-block;background:#1fcb6a;color:#06081a;padding:14px 24px;border-radius:999px;text-decoration:none;font-weight:800;font-size:16px">${esc(mail.action.label)}</a></p>
<p style="color:#4f5368;font-size:13px;line-height:1.5;margin:0 0 10px">If the button doesn't work, paste this link into your browser:<br><span style="word-break:break-all">${esc(mail.action.url)}</span></p>
<p style="color:#4f5368;font-size:13px;margin:0">If you weren't expecting this email, you can ignore it.</p>
</div>
<p style="color:#4f5368;font-size:12px;text-align:center;margin:18px 0 0">LifeSmart · <a href="https://lifesmartfinance.com" style="color:#14616e">lifesmartfinance.com</a></p>
</div></body></html>`;
  const text = `${mail.heading}\n\n${mail.body}\n\n${mail.action.label}: ${mail.action.url}\n\nIf you weren't expecting this email, you can ignore it.\n`;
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
