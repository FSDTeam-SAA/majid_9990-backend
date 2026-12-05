import { EmailLinks } from '../reportData.service';
import { escapeHtml } from '../timezone.utils';
import { UpcomingEventOutput } from '../upliftEngine.service';

export const FONT_STACK = "'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif";

export const wrapEmailDocument = (params: {
      title: string;
      preheader: string;
      heroHtml: string;
      overlapCardHtml: string;
      bodyCardsHtml: string;
      ctaHtml?: string;
      links: EmailLinks;
}): string => {
      const { title, preheader, heroHtml, overlapCardHtml, bodyCardsHtml, ctaHtml = '', links } = params;
      return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<!--[if mso]><style>table,td,div,p,a,span{font-family:Segoe UI,Arial,sans-serif!important}</style><![endif]-->
<style>
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
table{mso-table-lspace:0;mso-table-rspace:0;}
a{color:#5E9A2C;}
@media only screen and (max-width:620px){
  .wrap{padding:0!important}
  .container{width:100%!important;border-radius:0!important}
  .gut{padding-left:12px!important;padding-right:12px!important}
  .pad{padding-left:20px!important;padding-right:20px!important}
  .stack{display:block!important;width:100%!important;box-sizing:border-box;}
  .half{display:block!important;width:100%!important;box-sizing:border-box;}
  .half-r{border-top:1px solid #E7ECE2!important;}
  .s1{padding:0 0 16px 0!important}
  .s2{padding:0!important}
  .hide-sm{display:none!important}
  .h1{font-size:26px!important;line-height:33px!important}
  .fig{font-size:40px!important;line-height:46px!important}
  .btn-c{display:block!important;width:100%!important;padding:0 0 10px 0!important}
  .btn-c a{display:block!important;text-align:center!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#F2F5EE;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#F2F5EE;font-size:1px;line-height:1px;">${escapeHtml(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F2F5EE" style="background:#F2F5EE;">
<tr><td class="wrap" align="center" style="padding:28px 12px;">
<table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#F2F5EE" style="width:600px;max-width:600px;border-collapse:separate;background:#F2F5EE;border-radius:28px;overflow:hidden;">
<tr><td class="pad" bgcolor="#D3EEB4" style="background-color:#D3EEB4;background-image:radial-gradient(circle at 90% -10%,#FFFFFF 0%,rgba(255,255,255,0) 50%),linear-gradient(180deg,#F7FCF0 0%,#D3EEB4 100%);padding:28px 36px 84px 36px;border-radius:28px 28px 0 0;">
${heroHtml}
</td></tr>
<tr><td class="gut" bgcolor="#F2F5EE" style="padding:0 24px 16px 24px;background-color:#F2F5EE;background-image:linear-gradient(180deg,#D3EEB4 0px,#D3EEB4 70px,#F2F5EE 70px,#F2F5EE 100%);">
${overlapCardHtml}
</td></tr>
${bodyCardsHtml}
${ctaHtml}
<tr><td align="center" class="pad" style="padding:22px 36px 30px 36px;font-family:${FONT_STACK};font-size:12px;line-height:19px;color:#8A998D;">
<img src="${escapeHtml(links.wordmarkSrc)}" width="148" height="26" alt="imoscan" style="display:block;margin:0 auto 10px auto;width:148px;height:26px;border:0;">
Inventory &amp; POS for phone and electronics shops<br>
Questions? Email <a href="mailto:reports@imoscan.com" style="color:#5E9A2C;font-weight:700;text-decoration:none;">reports@imoscan.com</a><br>
<a href="${escapeHtml(links.emailPreferencesUrl)}" style="color:#8A998D;">Email preferences</a> &nbsp;·&nbsp; <a href="${escapeHtml(links.unsubscribeUrl)}" style="color:#8A998D;">Unsubscribe</a> &nbsp;·&nbsp; <a href="${escapeHtml(links.termsUrl)}" style="color:#8A998D;">T&amp;Cs apply</a> &nbsp;·&nbsp; © ${new Date().getFullYear()} imoscan Ltd
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
};

export const renderCard = (innerHtml: string, padding = '22px 24px'): string => `
<tr><td class="gut" style="padding:0 24px 16px 24px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;box-shadow:0 1px 2px rgba(34,67,42,0.05),0 10px 30px rgba(34,67,42,0.07);">
    <tr><td style="padding:${padding};">${innerHtml}</td></tr>
  </table>
</td></tr>`;

export const renderCardHeader = (title: string, subtitle: string, actionLabel?: string, actionUrl?: string): string => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin-bottom:14px;">
  <tr>
    <td valign="top" style="font-family:${FONT_STACK};">
      <div style="font-size:16px;font-weight:800;color:#22432A;">${escapeHtml(title)}</div>
      <div style="font-size:12px;color:#8A998D;margin-top:2px;">${escapeHtml(subtitle)}</div>
    </td>
    ${
          actionLabel && actionUrl
                ? `<td align="right" valign="top" style="font-family:${FONT_STACK};font-size:13px;font-weight:700;white-space:nowrap;"><a href="${escapeHtml(actionUrl)}" style="color:#5E9A2C;text-decoration:none;">${escapeHtml(actionLabel)}</a></td>`
                : ''
    }
  </tr>
</table>`;

export const renderInfoBox = (textHtml: string, prefix = 'What this means:'): string => `
<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F2F5EE;border-radius:12px;">
  <tr>
    <td width="22" valign="top" style="padding:11px 0 10px 12px;">
      <table role="presentation" width="auto" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
        <tr><td width="18" height="18" align="center" valign="middle" style="width:18px;height:18px;border-radius:9px;background:#8BC34A;font-family:${FONT_STACK};font-size:11px;font-weight:800;color:#FFFFFF;">i</td></tr>
      </table>
    </td>
    <td style="padding:10px 12px 10px 8px;font-family:${FONT_STACK};font-size:13px;line-height:20px;color:#566A5B;">
      <b style="color:#22432A;">${escapeHtml(prefix)}</b> ${textHtml}
    </td>
  </tr>
</table>`;

export const renderPillBadge = (score: number, rating: 'Healthy' | 'Okay' | 'Needs attention'): string => {
      const bg = rating === 'Healthy' ? '#EEF7E4' : rating === 'Okay' ? '#FFF4D8' : '#FCE8E9';
      const fg = rating === 'Healthy' ? '#3F7D22' : rating === 'Okay' ? '#9A6B12' : '#C8333A';
      return `<span style="display:inline-block;background:${bg};color:${fg};border-radius:999px;padding:4px 10px;font-family:${FONT_STACK};font-size:12px;font-weight:700;white-space:nowrap;">${escapeHtml(rating)}</span>`;
};

export const renderHealthGauge = (score: number, rating: 'Healthy' | 'Okay' | 'Needs attention', summaryText: string): string => {
      const clamped = Math.max(4, Math.min(96, Math.round(score)));
      return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
  <tr>
    <td width="86" valign="middle" style="font-family:${FONT_STACK};font-size:34px;font-weight:800;color:#22432A;letter-spacing:-1px;font-variant-numeric:tabular-nums;">${score}%</td>
    <td valign="middle">
      <div>${renderPillBadge(score, rating)}</div>
      <div style="font-family:${FONT_STACK};font-size:13px;line-height:20px;color:#566A5B;margin-top:6px;">${escapeHtml(summaryText)}</div>
    </td>
  </tr>
</table>
<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
  <tr>
    <td width="${clamped}%" style="width:${clamped}%;font-size:0;line-height:0;">&nbsp;</td>
    <td style="font-family:${FONT_STACK};font-size:12px;line-height:12px;color:#3F7D22;">▼</td>
  </tr>
</table>
<div style="height:3px;line-height:3px;font-size:0;">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
  <tr>
    <td width="50%" style="width:50%;height:12px;background:#F6C9CB;border-radius:12px 0 0 12px;font-size:0;line-height:0;border-right:2px solid #fff;">&nbsp;</td>
    <td width="25%" style="width:25%;height:12px;background:#FBDFA8;font-size:0;line-height:0;border-right:2px solid #fff;">&nbsp;</td>
    <td width="25%" style="width:25%;height:12px;background:#BFE39A;border-radius:0 12px 12px 0;font-size:0;line-height:0;">&nbsp;</td>
  </tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
  <tr>
    <td width="50%" style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;padding-top:5px;">Needs attention</td>
    <td width="25%" style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;padding-top:5px;">Okay</td>
    <td width="25%" align="right" style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;padding-top:5px;">Healthy</td>
  </tr>
</table>`;
};

export const renderUpcomingEventsCard = (params: {
      title: string;
      subtitle: string;
      upcoming: UpcomingEventOutput[];
      links: EmailLinks;
      footerInsight: string;
}): string => {
      const { title, subtitle, upcoming, links, footerInsight } = params;
      if (!upcoming.length) {
            return '';
      }

      const rows = upcoming
            .map((ev, idx) => {
                  const dt = new Date(`${ev.date}T12:00:00Z`);
                  const mon = dt.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short' }).toUpperCase();
                  const day = dt.getUTCDate();
                  const timingLabel =
                        ev.days_away <= 7
                              ? `in ${ev.days_away} day${ev.days_away === 1 ? '' : 's'}`
                              : ev.days_away <= 27
                                ? `in ${ev.days_away} days`
                                : `in ${Math.round(ev.days_away / 7)} weeks`;
                  const suggestText = ev.suggestions.length
                        ? `Suggested: ${ev.suggestions
                                .slice(0, 2)
                                .map((s) => `+${s.qty} ${s.name}`)
                                .join(', ')}`
                        : '';
                  const borderTop = idx > 0 ? 'border-top:1px solid #F0F3EC;' : '';
                  const titleSuffix = ev.confidence === 'expected' ? ' (expected)' : '';

                  return `
                  <tr>
                    <td width="52" valign="top" style="padding:12px 12px 12px 0;${borderTop}">
                      <table role="presentation" width="46" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F2F5EE;border:1px solid #E7ECE2;border-radius:12px;">
                        <tr><td align="center" style="padding:4px 0 0 0;font-family:${FONT_STACK};font-size:10px;font-weight:800;color:#5E9A2C;letter-spacing:0.5px;">${escapeHtml(mon)}</td></tr>
                        <tr><td align="center" style="padding:0 0 5px 0;font-family:${FONT_STACK};font-size:17px;font-weight:800;color:#22432A;">${day}</td></tr>
                      </table>
                    </td>
                    <td valign="top" style="padding:12px 0;${borderTop}font-family:${FONT_STACK};">
                      <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(ev.name + titleSuffix)} <span style="font-weight:500;color:#8A998D;">· ${escapeHtml(timingLabel)}</span></div>
                      <div style="font-size:13px;line-height:19px;color:#566A5B;margin-top:3px;">${escapeHtml(ev.insight)}</div>
                      ${
                            suggestText
                                  ? `<div style="margin-top:6px;"><span style="display:inline-block;background:#EEF7E4;color:#2F6A19;border-radius:8px;padding:3px 9px;font-size:12px;font-weight:700;">${escapeHtml(suggestText)}</span></div>`
                                  : ''
                      }
                    </td>
                  </tr>`;
            })
            .join('');

      const hasSuggestions = upcoming.some((u) => u.suggestions.length > 0);
      const btnHtml = hasSuggestions
            ? `<div style="margin-top:14px;"><a href="${escapeHtml(links.createPoUrl)}" target="_blank" style="display:inline-block;background:#5E9A2C;background-image:linear-gradient(180deg,#6DB33F,#3F7D22);color:#FFFFFF;border-radius:999px;padding:11px 20px;font-family:${FONT_STACK};font-size:13px;font-weight:700;text-decoration:none;">Create purchase order</a></div>`
            : '';

      return renderCard(`
        ${renderCardHeader(title, subtitle, 'Calendar →', links.calendarUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">${rows}</table>
        ${renderInfoBox(escapeHtml(footerInsight))}
        ${btnHtml}
      `);
};

export const renderCtaButtons = (primary: { label: string; url: string }, secondary?: { label: string; url: string }): string => `
<tr><td class="gut" align="center" style="padding:8px 24px 8px 24px;">
  <table role="presentation" width="auto" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
    <tr>
      <td class="btn-c" style="padding:0 6px 10px 6px;"><a href="${escapeHtml(primary.url)}" target="_blank" style="display:inline-block;background:#5E9A2C;background-image:linear-gradient(180deg,#6DB33F,#3F7D22);color:#FFFFFF;border:1px solid #3F7D22;box-shadow:0 6px 16px rgba(63,125,34,0.28);border-radius:999px;padding:14px 26px;font-family:${FONT_STACK};font-size:15px;font-weight:700;text-decoration:none;white-space:nowrap;">${escapeHtml(primary.label)}</a></td>
      ${
            secondary
                  ? `<td class="btn-c" style="padding:0 6px 10px 6px;"><a href="${escapeHtml(secondary.url)}" target="_blank" style="display:inline-block;background:#FFFFFF;color:#22432A;border:1px solid #E7ECE2;border-radius:999px;padding:14px 26px;font-family:${FONT_STACK};font-size:15px;font-weight:700;text-decoration:none;white-space:nowrap;">${escapeHtml(secondary.label)}</a></td>`
                  : ''
      }
    </tr>
  </table>
</td></tr>`;

export const renderSummaryGrid4 = (
      cells: Array<{ label: string; value: string; sub: string; badgeHtml?: string }>
): string => {
      const renderCell = (c: { label: string; value: string; sub: string; badgeHtml?: string }) => `
      <td width="50%" valign="top" style="padding:20px 18px;">
        <div style="font-family:${FONT_STACK};font-size:12px;font-weight:600;color:#8A998D;">${escapeHtml(c.label)}</div>
        <div style="font-family:${FONT_STACK};font-size:24px;line-height:30px;font-weight:800;color:#22432A;margin-top:4px;font-variant-numeric:tabular-nums;">${escapeHtml(c.value)}</div>
        <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-top:4px;">${c.badgeHtml || escapeHtml(c.sub)}</div>
      </td>`;

      return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;box-shadow:0 1px 2px rgba(34,67,42,0.05),0 10px 30px rgba(34,67,42,0.07);">
  <tr>
    <td class="half" width="50%" valign="top" style="border-right:1px solid #E7ECE2;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
        <tr>${renderCell(cells[0])}${renderCell(cells[1])}</tr>
      </table>
    </td>
    <td class="half half-r" width="50%" valign="top">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
        <tr>${renderCell(cells[2])}${renderCell(cells[3])}</tr>
      </table>
    </td>
  </tr>
</table>`;
};
