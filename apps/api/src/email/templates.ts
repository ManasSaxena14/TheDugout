export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

function compose(options: {
  subject: string;
  greeting: string;
  lines: string[];
  action?: { label: string; url: string };
  footer: string;
}): EmailContent {
  const { subject, greeting, lines, action, footer } = options;
  const text = [
    greeting,
    '',
    ...lines,
    ...(action ? ['', `${action.label}: ${action.url}`] : []),
    '',
    footer,
    '',
    'LeagueForge',
  ].join('\n');

  const paragraph = (line: string) =>
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#1d2a24">${escape(line)}</p>`;
  const button = action
    ? `<p style="margin:24px 0"><a href="${escape(action.url)}" style="display:inline-block;background:#0f1d17;color:#f3efe2;padding:12px 20px;border-radius:6px;font-weight:600;text-decoration:none">${escape(action.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f3efe2;padding:32px 16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #ddd6c3;border-radius:8px;padding:32px">
<p style="margin:0 0 24px;font-size:18px;font-weight:700;color:#0f1d17">Hammer<span style="color:#b07a1e">XI</span></p>
${paragraph(greeting)}${lines.map(paragraph).join('')}${button}
<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#5d6b63">${escape(footer)}</p>
</div></body></html>`;

  return { subject, text, html };
}

export const templates = {
  invitation: (organization: string, inviter: string, role: string, url: string) =>
    compose({
      subject: `${inviter} invited you to ${organization} on LeagueForge`,
      greeting: 'Hello,',
      lines: [`${inviter} invited you to join ${organization} on LeagueForge as ${role}.`],
      action: { label: 'View invitation', url },
      footer: 'The invitation expires in 7 days. If you were not expecting it, ignore this email.',
    }),
};
