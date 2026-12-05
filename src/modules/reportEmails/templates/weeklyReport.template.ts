import { formatCompactMoney, formatMoney, WeeklyReportPayload } from '../reportData.service';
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

export const renderWeeklyReportEmail = (data: WeeklyReportPayload): string => {
      const c = data.currency;
      const isUp = data.salesGrowthPct >= 0;

      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#2F6A19;background:#FFFFFF;border:1px solid #D2EAB8;border-radius:999px;padding:5px 12px;">Weekly report · ${escapeHtml(data.rangeLabel)}</div>
<div style="font-family:${FONT_STACK};font-size:15px;font-weight:600;color:#557A45;margin-top:22px;">Total sales this week</div>
<div class="fig" style="font-family:${FONT_STACK};font-size:52px;line-height:60px;font-weight:800;color:#2F6A19;letter-spacing:-1.5px;margin-top:4px;">${escapeHtml(formatMoney(data.totalSales, c, 0))}&nbsp;&nbsp;<span style="display:inline-block;vertical-align:middle;font-family:${FONT_STACK};font-size:13px;line-height:18px;letter-spacing:0;font-weight:700;color:${isUp ? '#5E9A2C' : '#C8333A'};background:#FFFFFF;border-radius:999px;padding:5px 11px;white-space:nowrap;">${isUp ? '▲' : '▼'} ${Math.abs(data.salesGrowthPct)}%</span></div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">${data.totalSales >= data.prevWeekSales ? 'Up' : 'Down'} from ${escapeHtml(formatMoney(data.prevWeekSales, c, 0))} last week</div>`;

      const overlapCardHtml = renderSummaryGrid4([
            { label: 'Customers served', value: String(data.customersServed), sub: `${data.newCustomers} new this week` },
            { label: 'Items sold', value: String(data.itemsSold), sub: `${data.salesCount} sales` },
            { label: 'Gross profit', value: formatMoney(data.grossProfit, c, 0), sub: `${data.profitMarginPct}% margin` },
            {
                  label: 'Business health',
                  value: `${data.healthScore}%`,
                  sub: data.healthRating,
                  badgeHtml: renderPillBadge(data.healthScore, data.healthRating),
            },
      ]);

      const highlightsCard = renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:12px;">Your week in 30 seconds</div>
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
      const healthRow = (label: string, sub: string, val: string, borderTop = true) => `
      <tr>
        <td style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(label)}</div>
          <div style="font-size:12px;color:#8A998D;">${escapeHtml(sub)}</div>
        </td>
        <td align="right" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;white-space:nowrap;">${escapeHtml(val)}</td>
      </tr>`;

      const healthCard = renderCard(`
        ${renderCardHeader('Business health', 'How this week compares with your normal week')}
        ${renderHealthGauge(data.healthScore, data.healthRating, 'Calculated from sales, profit margin, stock availability, refunds and unpaid balances.')}
        <div style="height:12px;">&nbsp;</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${healthRow('Sales vs last week', hb.salesDiffText, `${hb.salesVsLastWeekPct}%`, false)}
          ${healthRow('Profit margin', `Gross profit ${formatMoney(data.grossProfit, c, 0)}`, `${hb.profitMarginPct}%`)}
          ${healthRow('Items in stock', `${hb.outOfStockCount} item(s) out of stock`, `${hb.stockAvailabilityPct}%`)}
          ${healthRow('Refunds', `${hb.refundCount} refunds, ${formatMoney(hb.refundsTotal, c)}`, `${hb.refundRatePct}%`)}
          ${healthRow('Money still owed', `${hb.dueCustomersCount} customer(s)`, formatMoney(hb.dueTotal, c, 0))}
        </table>
      `);

      const dayComparisonCols = data.daysComparison
            .map((d) => {
                  const hThis = Math.max(4, Math.round((d.thisWeekPct / 100) * 90));
                  const hLast = Math.max(4, Math.round((d.lastWeekPct / 100) * 90));
                  return `
                  <td align="center" valign="bottom" style="padding:0 4px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;">
                      <tr>
                        <td valign="bottom" style="padding-right:2px;"><div style="width:12px;height:${hThis}px;background:#5E9A2C;border-radius:4px 4px 1px 1px;font-size:0;">&nbsp;</div></td>
                        <td valign="bottom"><div style="width:12px;height:${hLast}px;background:#DCE3D5;border-radius:4px 4px 1px 1px;font-size:0;">&nbsp;</div></td>
                      </tr>
                    </table>
                    <div style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;margin-top:6px;">${escapeHtml(d.label)}</div>
                  </td>`;
            })
            .join('');

      const salesByDayCard = renderCard(`
        ${renderCardHeader('Sales by day', 'This week compared with last week')}
        <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-bottom:10px;">
          <span style="display:inline-block;width:10px;height:10px;background:#5E9A2C;border-radius:3px;"></span> This week &nbsp;&nbsp;
          <span style="display:inline-block;width:10px;height:10px;background:#DCE3D5;border-radius:3px;"></span> Last week
        </div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${dayComparisonCols}</tr></table>
        ${renderInfoBox('Each green bar is this week and each grey bar is last week.')}
      `);

      const ps = data.paymentSummary;
      const paymentsCard = renderCard(`
        ${renderCardHeader('How customers paid', 'Cash, card and transfer for each day')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${data.daysComparison
                  .map(
                        (d) => `
            <td align="center" style="padding:8px 3px;font-family:${FONT_STACK};">
              <div style="font-size:11px;font-weight:700;color:#22432A;">${escapeHtml(formatCompactMoney(d.thisWeekSales, c))}</div>
              <div style="font-size:11px;color:#8A998D;margin-top:4px;">${escapeHtml(d.label)}</div>
            </td>`
                  )
                  .join('')}
          </tr>
        </table>
        <div style="height:12px;border-top:1px solid #F0F3EC;">&nbsp;</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="padding:5px 0;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Cash (${ps.cashPct}%)</td>
            <td align="right" style="padding:5px 0;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.cashTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:5px 0;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Card (${ps.cardPct}%)</td>
            <td align="right" style="padding:5px 0;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.cardTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:5px 0;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Bank transfer (${ps.transferPct}%)</td>
            <td align="right" style="padding:5px 0;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.transferTotal, c, 0))}</td>
          </tr>
        </table>
      `);

      const customersDayCard = renderCard(`
        ${renderCardHeader('Customers served each day', `${data.customersServed} customers this week`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${data.daysComparison
                  .map(
                        (d) => `
            <td align="center" style="padding:6px 3px;font-family:${FONT_STACK};">
              <div style="font-size:14px;font-weight:800;color:#2F6A19;">${d.customers}</div>
              <div style="font-size:11px;color:#8A998D;">${escapeHtml(d.label)}</div>
            </td>`
                  )
                  .join('')}
          </tr>
        </table>
        ${renderInfoBox(escapeHtml(`${data.newCustomers} new customers joined this week.`))}
      `);

      const categoryCard = data.categories.length
            ? renderCard(`
        ${renderCardHeader('Sales by category', 'Top categories this week')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.categories
                .map(
                      (cat, idx) => `
          <tr>
            <td style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
              <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(cat.name)}</div>
              <div style="font-size:12px;color:#8A998D;">${cat.sharePct}% of sales</div>
            </td>
            <td align="right" style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;white-space:nowrap;">${escapeHtml(formatMoney(cat.revenue, c, 0))}</td>
          </tr>`
                )
                .join('')}
        </table>
      `)
            : '';

      const trendingCard = data.trending.length
            ? renderCard(`
        ${renderCardHeader('Trending this week', 'Compared with last week')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.trending
                .map((t, idx) => {
                      const up = t.changePct >= 0;
                      return `
                      <tr>
                        <td style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
                          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(t.name)}</div>
                          <div style="font-size:12px;color:#8A998D;">${escapeHtml(t.note)}</div>
                        </td>
                        <td align="right" style="padding:9px 8px;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}">
                          <span style="display:inline-block;background:${up ? '#EEF7E4' : '#FCE8E9'};color:${up ? '#3F7D22' : '#C8333A'};border-radius:999px;padding:3px 9px;font-family:${FONT_STACK};font-size:12px;font-weight:700;">${up ? '▲' : '▼'} ${Math.abs(t.changePct)}%</span>
                        </td>
                        <td align="right" style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;font-weight:700;color:#22432A;">${t.units} sold</td>
                      </tr>`;
                })
                .join('')}
        </table>
      `)
            : '';

      const upcomingCard = renderUpcomingEventsCard({
            title: 'Coming up: get ready',
            subtitle: 'Special days in the next 6 weeks',
            upcoming: data.upcoming,
            links: data.links,
            footerInsight: 'These are the busiest days coming up for your shop, with what sold more last year.',
      });

      const staffCard = data.staffList.length
            ? renderCard(`
        ${renderCardHeader('Staff this week', 'Team members on shift', 'Staff →', data.links.staffUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.staffList
                .map(
                      (s, idx) => `
          <tr>
            <td style="padding:8px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(s.name)}</td>
            <td align="right" style="padding:8px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;color:#566A5B;">${s.salesCount > 0 ? `${s.salesCount} sales · ${escapeHtml(formatMoney(s.takings, c, 0))}` : 'On shift'}</td>
          </tr>`
                )
                .join('')}
        </table>
      `)
            : '';

      const ctaHtml = renderCtaButtons(
            { label: 'View weekly report', url: data.links.openFullReportUrl },
            { label: 'Download CSV', url: data.links.downloadCsvUrl }
      );

      return wrapEmailDocument({
            title: 'Weekly sales report',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: highlightsCard + healthCard + salesByDayCard + paymentsCard + customersDayCard + categoryCard + trendingCard + upcomingCard + staffCard,
            ctaHtml,
            links: data.links,
      });
};
