// Optional email. Configure SMTP_* to turn it on; otherwise everything still
// works in-app (Inbox + realtime notifications) and emails are skipped.
import nodemailer from 'nodemailer';

const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT ?? 587);
const transport = host
  ? nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  : null;

export const mailEnabled = !!transport;
export const APP_URL = (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const FROM = process.env.MAIL_FROM ?? 'GDG on Campus ENSIA <no-reply@ensia.edu.dz>';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A simple Google-style email: title, a few lines, one button. */
export function layout(title: string, lines: string[], cta?: { label: string; link: string }) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1f1f1f">
  <div style="font-size:13px;color:#4285F4;font-weight:bold">GDG on Campus · ENSIA</div>
  <h2 style="font-weight:normal;margin:12px 0 16px">${esc(title)}</h2>
  ${lines.map((l) => `<p style="margin:0 0 8px;line-height:1.5">${esc(l)}</p>`).join('')}
  ${cta ? `<p style="margin-top:20px"><a href="${APP_URL}${cta.link}" style="background:#0b57d0;color:#fff;padding:10px 20px;border-radius:20px;text-decoration:none">${esc(cta.label)}</a></p>` : ''}
  </div>`;
  const text = [title, '', ...lines, cta ? `\n${cta.label}: ${APP_URL}${cta.link}` : ''].join('\n');
  return { html, text };
}

export async function sendMail(to: string | string[], subject: string, body: { html: string; text: string }) {
  if (!transport) return false;
  const list = Array.isArray(to) ? to : [to];
  if (!list.length) return false;
  try {
    await transport.sendMail({ from: FROM, bcc: list.length > 1 ? list : undefined, to: list.length === 1 ? list[0] : undefined, subject, ...body });
    return true;
  } catch (e) {
    console.error('Email failed:', (e as Error).message);
    return false;
  }
}
