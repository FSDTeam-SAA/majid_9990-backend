import { DailyReportPayload, formatMoney } from '../reportData.service';
import { escapeHtml } from '../timezone.utils';
import {
      FONT_STACK,
      renderCard,
      renderCardHeader,
      renderCtaButtons,
      renderHealthGauge,
      renderInfoBox,
      renderPillBadge,
      renderSummaryGrid4,
      renderUpcomingEventsCard,
      wrapEmailDocument,
} from './sharedLayout';

const renderMetricBarRow = (
      title: string,
      subtitle: string,
      barPct: number,
      valueLabel: string,
      barColor = '#8BC34A',
      valueColor = '#22432A',
      borderTop = true
) => {
      const clamped = Math.max(0, Math.min(100, Math.round(barPct)));
      return `
      <tr>
        <td style="padding:11px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(title)}</div>
          <div style="font-size:12px;color:#8A998D;margin-top:1px;">${escapeHtml(subtitle)}</div>
        </td>
        <td class="hide-sm" width="26%" valign="middle" style="padding:11px 12px;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#F0F3EC;border-radius:8px;">
            <tr>
              ${clamped > 0 ? `<td width="${clamped}%" style="width:${clamped}%;background:${barColor};border-radius:8px;font-size:0;line-height:0;height:8px;">&nbsp;</td>` : ''}
              ${clamped < 100 ? `<td style="background:#F0F3EC;border-radius:8px;font-size:0;line-height:0;height:8px;">&nbsp;</td>` : ''}
            </tr>
          </table>
        </td>
        <td align="right" width="68" valign="middle" style="padding:11px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:${valueColor};white-space:nowrap;font-variant-numeric:tabular-nums;">
          ${escapeHtml(valueLabel)}
        </td>
      </tr>`;
};

export const renderDailyReportEmail = (data: DailyReportPayload): string => {
      const c = data.currency;
      const isUp = data.salesGrowthPct >= 0;
      const arrow = isUp ? '▲' : '▼';
      const badgeColor = isUp ? '#5E9A2C' : '#C8333A';

      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#2F6A19;background:#FFFFFF;border:1px solid #D2EAB8;border-radius:999px;padding:5px 12px;">Daily report · ${escapeHtml(data.dateLabel)}</div>
<div style="font-family:${FONT_STACK};font-size:15px;font-weight:600;color:#557A45;margin-top:22px;">Total sales today</div>
<div class="fig" style="font-family:${FONT_STACK};font-size:52px;line-height:60px;font-weight:800;color:#2F6A19;letter-spacing:-1.5px;margin-top:4px;font-variant-numeric:tabular-nums;">${escapeHtml(formatMoney(data.totalSales, c))}&nbsp;&nbsp;<span style="display:inline-block;vertical-align:middle;font-family:${FONT_STACK};font-size:13px;line-height:18px;letter-spacing:0;font-weight:700;color:${badgeColor};background:#FFFFFF;border-radius:999px;padding:5px 11px;white-space:nowrap;">${arrow} ${Math.abs(data.salesGrowthPct)}%</span></div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">${Math.abs(data.salesGrowthPct)}% ${isUp ? 'more' : 'less'} than a normal ${escapeHtml(data.weekdayLong)}</div>`;

      const overlapCardHtml = renderSummaryGrid4([
            {
                  label: 'Customers served',
                  value: String(data.customersServed),
                  sub: `${data.newCustomers} new · ${data.returningCustomers} returning`,
            },
            {
                  label: 'Items sold',
                  value: String(data.itemsSold),
                  sub: `Across ${data.salesCount} sales`,
            },
            {
                  label: 'Staff working',
                  value: String(data.staffWorkingCount),
                  sub: 'On shift today',
            },
            {
                  label: 'Business health',
                  value: `${data.healthScore}%`,
                  sub: data.healthRating,
                  badgeHtml: renderPillBadge(data.healthScore, data.healthRating),
            },
      ]);

      const highlightsCard = renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:12px;">Today in 30 seconds</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.highlights
                .map(
                      (h) => `
          <tr>
            <td width="16" valign="top" style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;color:#5E9A2C;font-weight:800;">•</td>
            <td style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;line-height:21px;color:#566A5B;">${h}</td>
          </tr>`
                )
                .join('')}
        </table>
      `);

      const hb = data.healthBreakdown;
      const healthCard = renderCard(`
        ${renderCardHeader('Business health', 'One score for how the day went')}
        ${renderHealthGauge(data.healthScore, data.healthRating, `We compare today with your usual ${data.weekdayLong}.`)}
        <div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${renderMetricBarRow(`Sales vs a normal ${data.weekdayLong}`, hb.salesDiffText, Math.min(100, hb.salesVsNormalPct), `${hb.salesVsNormalPct}%`, '#8BC34A', '#3F7D22', false)}
          ${renderMetricBarRow('Profit margin', `Your usual is ${hb.usualMarginPct}%`, Math.min(100, hb.profitMarginPct * 2.5), `${hb.profitMarginPct}%`, '#8BC34A', '#22432A')}
          ${renderMetricBarRow('Items in stock', `${hb.lowItemsCount} popular items ran low`, hb.stockAvailabilityPct, `${hb.stockAvailabilityPct}%`, '#8BC34A', '#22432A')}
          ${renderMetricBarRow('Refunds', `${hb.refundCount} refund(s) out of ${data.salesCount} sales`, Math.max(5, 100 - hb.refundRatePct * 10), `${hb.refundRatePct}%`, '#BFE39A', '#22432A')}
          ${renderMetricBarRow('Money still owed', `${hb.dueCustomersCount} customer(s) haven't paid in full`, Math.min(100, hb.dueTotal > 0 ? 35 : 0), formatMoney(hb.dueTotal, c, 0), '#FBDFA8', '#9A6B12')}
        </table>
      `);

      const p = data.payments;
      const payRow = (icon: string, bg: string, fg: string, label: string, sub: string, amt: string, amtColor = '#22432A', borderTop = true) => `
      <tr>
        <td width="40" valign="middle" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}">
          <div style="width:32px;height:32px;line-height:32px;text-align:center;border-radius:10px;background:${bg};color:${fg};font-family:${FONT_STACK};font-size:13px;font-weight:800;">${icon}</div>
        </td>
        <td valign="middle" style="padding:10px 8px;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(label)}</div>
          <div style="font-size:12px;color:#8A998D;">${escapeHtml(sub)}</div>
        </td>
        <td align="right" valign="middle" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:${amtColor};white-space:nowrap;">
          ${escapeHtml(amt)}
        </td>
      </tr>`;

      const paymentsCard = renderCard(`
        ${renderCardHeader('Cash, card, due and refunds', `Total sales ${formatMoney(data.totalSales, c)}`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${payRow('C', '#EEF7E4', '#2F6A19', 'Card payments', `Card and contactless · ${p.cardCount} payments`, formatMoney(p.cardTotal, c), '#22432A', false)}
          ${payRow('C', '#E8F3FF', '#1D4ED8', 'Cash', `${p.cashCount} payments${p.cashShortfall > 0 ? ` · drawer ${formatMoney(p.cashShortfall, c)} short` : ''}`, formatMoney(p.cashTotal, c))}
          ${payRow('B', '#F3EEFF', '#6D28D9', 'Bank transfer', `${p.transferCount} payments`, formatMoney(p.transferTotal, c))}
          ${payRow('D', '#FFF4D8', '#9A6B12', 'Due', `Owed by ${p.dueCustomersCount} customer(s)`, formatMoney(p.dueTotal, c), '#9A6B12')}
          ${payRow('R', '#FCE8E9', '#C8333A', 'Refunds', `${p.refundCount} refund(s)`, formatMoney(-p.refundsTotal, c), '#C8333A')}
          <tr>
            <td colspan="2" style="padding:12px 0 0 0;border-top:2px solid #E7ECE2;font-family:${FONT_STACK};font-size:15px;font-weight:800;color:#22432A;">Money you kept today</td>
            <td align="right" style="padding:12px 0 0 0;border-top:2px solid #E7ECE2;font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#2F6A19;white-space:nowrap;">${escapeHtml(formatMoney(p.moneyKept, c))}</td>
          </tr>
        </table>
        ${renderInfoBox(escapeHtml(`Card made up ${p.cardPct}% and cash ${p.cashPct}% of paid sales.${p.dueTotal > 0 ? ` Follow up on the ${formatMoney(p.dueTotal, c, 0)} still owed.` : ''}`))}
      `);

      const categoriesCard = data.categories.length
            ? renderCard(`
        ${renderCardHeader('Items sold today', `${data.itemsSold} items across ${data.salesCount} sales`, 'All items →', data.links.inventoryUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.categories
                .map((cat, idx) =>
                      renderMetricBarRow(cat.name, cat.subtitle, Math.max(8, cat.sharePct), `${cat.units} sold`, '#8BC34A', '#22432A', idx > 0)
                )
                .join('')}
        </table>
        ${renderInfoBox(escapeHtml(`${data.itemsSold} items sold today across ${data.categories.length} categories.`))}
      `)
            : '';

      const trendingCard = data.trending.length
            ? renderCard(`
        ${renderCardHeader('Trending today', `Compared with a normal ${data.weekdayLong}`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.trending
                .map((t, idx) => {
                      const up = t.changePct >= 0;
                      const pillBg = up ? '#EEF7E4' : '#FCE8E9';
                      const pillFg = up ? '#3F7D22' : '#C8333A';
                      const borderTop = idx > 0 ? 'border-top:1px solid #F0F3EC;' : '';
                      return `
                      <tr>
                        <td style="padding:10px 0;${borderTop}font-family:${FONT_STACK};">
                          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(t.name)}</div>
                          <div style="font-size:12px;color:#8A998D;">${escapeHtml(t.note)}</div>
                        </td>
                        <td align="right" style="padding:10px 8px;${borderTop}white-space:nowrap;">
                          <span style="display:inline-block;background:${pillBg};color:${pillFg};border-radius:999px;padding:3px 9px;font-family:${FONT_STACK};font-size:12px;font-weight:700;">${up ? '▲' : '▼'} ${Math.abs(t.changePct)}%</span>
                        </td>
                        <td align="right" width="60" style="padding:10px 0;${borderTop}font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#22432A;white-space:nowrap;">${t.units} sold</td>
                      </tr>`;
                })
                .join('')}
        </table>
        ${renderInfoBox(escapeHtml(`Trending compares today's unit volume with your 4-week ${data.weekdayLong} average.`))}
      `)
            : '';

      const upcomingCard = renderUpcomingEventsCard({
            title: 'Coming up: get ready',
            subtitle: 'Special days in the next 3 weeks',
            upcoming: data.upcoming,
            links: data.links,
            footerInsight: 'imoscan checks your sales from the same time last year and tells you what to stock before each busy day.',
      });

      const hourlyBars = data.hourlySales
            .map((h) => {
                  const barHeight = Math.max(4, Math.round((h.pctOfMax / 100) * 86));
                  const barColor = h.isPeak ? '#2F6A19' : '#BFE39A';
                  return `
                  <td align="center" valign="bottom" style="padding:0 3px;">
                    ${h.isPeak ? `<div style="font-family:${FONT_STACK};font-size:10px;font-weight:800;color:#2F6A19;margin-bottom:3px;">${escapeHtml(formatMoney(h.amount, c, 0))}</div>` : ''}
                    <div style="height:${barHeight}px;width:100%;max-width:28px;margin:0 auto;background:${barColor};border-radius:6px 6px 2px 2px;font-size:0;line-height:0;">&nbsp;</div>
                    <div style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;margin-top:6px;">${escapeHtml(h.hourLabel)}</div>
                  </td>`;
            })
            .join('');

      const hourlyCard = renderCard(`
        ${renderCardHeader('Sales by hour', data.peakHourText)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="height:125px;">
          <tr>${hourlyBars}</tr>
        </table>
      `);

      const newPct = data.customersServed > 0 ? Math.round((data.newCustomers / data.customersServed) * 100) : 0;
      const retPct = 100 - newPct;
      const customersCard = renderCard(`
        ${renderCardHeader('Customers', `${data.customersServed} people served today`, 'Customers →', data.links.customersUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td width="50%" style="padding:0 8px 12px 0;font-family:${FONT_STACK};">
              <div style="font-size:12px;color:#8A998D;">Customers served</div>
              <div style="font-size:24px;font-weight:800;color:#22432A;">${data.customersServed}</div>
              <div style="font-size:12px;color:#566A5B;">${data.salesCount} sales today</div>
            </td>
            <td width="50%" style="padding:0 0 12px 8px;font-family:${FONT_STACK};">
              <div style="font-size:12px;color:#8A998D;">New customers</div>
              <div style="font-size:24px;font-weight:800;color:#2F6A19;">${data.newCustomers}</div>
              <div style="font-size:12px;color:#566A5B;">${newPct}% of today's customers</div>
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
          <tr>
            ${newPct > 0 ? `<td width="${newPct}%" style="width:${newPct}%;height:10px;background:#5E9A2C;border-radius:10px 0 0 10px;font-size:0;line-height:0;">&nbsp;</td>` : ''}
            ${retPct > 0 ? `<td width="${retPct}%" style="width:${retPct}%;height:10px;background:#D3EEB4;border-radius:${newPct === 0 ? '10px' : '0 10px 10px 0'};font-size:0;line-height:0;">&nbsp;</td>` : ''}
          </tr>
        </table>
        <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-top:8px;">New customers: <strong>${newPct}% (${data.newCustomers})</strong> &nbsp;·&nbsp; Returning: <strong>${retPct}% (${data.returningCustomers})</strong></div>
      `);

      const staffCard = data.staffList.length
            ? renderCard(`
        ${renderCardHeader('Staff working today', `${data.staffList.length} people were on shift`, 'Staff →', data.links.staffUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.staffList
                .map((st, idx) => {
                      const borderTop = idx > 0 ? 'border-top:1px solid #F0F3EC;' : '';
                      return `
                      <tr>
                        <td width="38" style="padding:9px 0;${borderTop}">
                          <div style="width:32px;height:32px;line-height:32px;text-align:center;border-radius:16px;background:#EEF7E4;color:#2F6A19;font-family:${FONT_STACK};font-size:11px;font-weight:800;">${escapeHtml(st.initials)}</div>
                        </td>
                        <td style="padding:9px 8px;${borderTop}font-family:${FONT_STACK};">
                          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(st.name)}</div>
                          <div style="font-size:12px;color:#8A998D;">${escapeHtml(st.role)} · ${escapeHtml(st.shiftLabel)}</div>
                        </td>
                        <td align="right" style="padding:9px 0;${borderTop}font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#22432A;white-space:nowrap;">${st.salesCount > 0 ? `${st.salesCount} sales · ${escapeHtml(formatMoney(st.takings, c))}` : 'On shift'}</td>
                      </tr>`;
                })
                .join('')}
        </table>
      `)
            : '';

      const ctaHtml = renderCtaButtons(
            { label: 'Open full report', url: data.links.openFullReportUrl },
            { label: 'Create purchase order', url: data.links.createPoUrl }
      );

      return wrapEmailDocument({
            title: 'Daily sales report',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: highlightsCard + healthCard + paymentsCard + categoriesCard + trendingCard + upcomingCard + hourlyCard + customersCard + staffCard,
            ctaHtml,
            links: data.links,
      });
};
