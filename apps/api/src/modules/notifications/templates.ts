import { env } from '../../env.js';

export type TemplateName = 'STATUS_CHANGED' | 'IMPORTANT_NOTICE';

export type TemplatePayload = {
  recipientName: string;
  complaintCode?: number;
  complaintTitle?: string;
  fromStatus?: string;
  toStatus?: string;
  note?: string | null;
  noticeTitle?: string;
  noticeBody?: string;
  complaintId?: string;
};

const readable = (value: string) => {
  const words = value.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

function layout(heading: string, paragraphs: string[], link?: { label: string; href: string }) {
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 14px;line-height:1.55">${p}</p>`)
    .join('');

  const button = link
    ? `<p style="margin:22px 0 0"><a href="${link.href}" style="background:#0f172a;color:#fff;` +
      `padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">` +
      `${link.label}</a></p>`
    : '';

  return (
    `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;` +
    `max-width:560px;margin:0 auto;padding:24px">` +
    `<h1 style="font-size:18px;margin:0 0 16px">${heading}</h1>${body}${button}` +
    `<p style="margin:26px 0 0;font-size:12px;color:#64748b">` +
    `You are receiving this because you are registered with the society maintenance tracker. ` +
    `You can turn these messages off in your account settings.</p></div>`
  );
}

export function render(template: TemplateName, payload: TemplatePayload) {
  if (template === 'STATUS_CHANGED') {
    const code = payload.complaintCode;
    const from = readable(payload.fromStatus ?? '');
    const to = readable(payload.toStatus ?? '');
    const href = `${env.APP_URL}/complaints/${payload.complaintId}`;

    const lines = [
      `Hello ${payload.recipientName},`,
      `Complaint #${code} — <strong>${escape(payload.complaintTitle ?? '')}</strong> ` +
        `has moved from ${from} to <strong>${to}</strong>.`,
      ...(payload.note ? [`Note from the administrator: “${escape(payload.note)}”`] : []),
    ];

    const text = [
      `Hello ${payload.recipientName},`,
      '',
      `Complaint #${code} - ${payload.complaintTitle}`,
      `Status: ${from} -> ${to}`,
      ...(payload.note ? ['', `Note: ${payload.note}`] : []),
      '',
      `View it: ${href}`,
    ].join('\n');

    return {
      subject: `Complaint #${code} is now ${to}`,
      html: layout(`Complaint #${code} is now ${to}`, lines, {
        label: 'View the complaint',
        href,
      }),
      text,
    };
  }

  const href = `${env.APP_URL}/notices`;
  const lines = [
    `Hello ${payload.recipientName},`,
    `<strong>${escape(payload.noticeTitle ?? '')}</strong>`,
    escape(payload.noticeBody ?? '').replace(/\n/g, '<br>'),
  ];

  return {
    subject: `Important notice: ${payload.noticeTitle}`,
    html: layout('An important notice has been posted', lines, {
      label: 'Open the notice board',
      href,
    }),
    text: [
      `Hello ${payload.recipientName},`,
      '',
      `IMPORTANT NOTICE: ${payload.noticeTitle}`,
      '',
      payload.noticeBody ?? '',
      '',
      `Notice board: ${href}`,
    ].join('\n'),
  };
}
