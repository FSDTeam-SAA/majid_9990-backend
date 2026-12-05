import { formatCompactMoney, formatMoney, MonthlyReportPayload } from '../reportData.service';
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

export const renderMonthlyReportEmail = (data: MonthlyReportPayload): string => {
      const c = data.currency;
      const isUp = data.salesGrowthPct >= 0;

      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#2F6A19;background:#FFFFFF;border:1px solid #D2EAB8;border-radius:999px;padding:5px 12px;">Monthly report · ${escapeHtml(data.monthLabel)}</div>
<div style="font-family:${FONT_STACK};font-size:15px;font-weight:600;color:#557A45;margin-top:22px;">Total sales in ${escapeHtml(data.monthLabel.split(' ')[0])}</div>
<div class="fig" style="font-family:${FONT_STACK};font-size:52px;line-height:60px;font-weight:800;color:#2F6A19;letter-spacing:-1.5px;margin-top:4px;">${escapeHtml(formatMoney(data.totalSales, c, 0))}&nbsp;&nbsp;<span style="display:inline-block;vertical-align:middle;font-family:${FONT_STACK};font-size:13px;line-height:18px;letter-spacing:0;font-weight:700;color:${isUp ? '#5E9A2C' : '#C8333A'};background:#FFFFFF;border-radius:999px;padding:5px 11px;white-space:nowrap;">${isUp ? '▲' : '▼'} ${Math.abs(data.salesGrowthPct)}%</span></div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">${data.totalSales >= data.prevMonthSales ? 'Up' : 'Down'} from ${escapeHtml(formatMoney(data.prevMonthSales, c, 0))} in ${escapeHtml(data.prevMonthName)}</div>`;

      const overlapCardHtml = renderSummaryGrid4([
            { label: 'Customers served', value: String(data.customersServed), sub: `${data.newCustomers} new` },
            { label: 'Gross profit', value: formatMoney(data.grossProfit, c, 0), sub: `${data.profitMarginPct}% margin` },
            { label: 'Staff', value: String(data.staffCount), sub: `${data.salesCount} sales` },
            {
                  label: 'Business health',
                  value: `${data.healthScore}%`,
                  sub: data.healthRating,
                  badgeHtml: renderPillBadge(data.healthScore, data.healthRating),
            },
      ]);

      const highlightsCard = renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:12px;">Your month in 30 seconds</div>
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
      const healthTrendCols = data.sixMonthHealth
            .map(
                  (m, idx) => `
            <td align="center" valign="bottom" style="padding:0 4px;">
              <div style="font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#2F6A19;margin-bottom:3px;">${m.score > 0 ? `${m.score}%` : '—'}</div>
              <div style="height:${Math.max(4, Math.round((m.score / 100) * 60))}px;width:24px;margin:0 auto;background:${idx === 5 ? '#2F6A19' : '#BFE39A'};border-radius:6px 6px 2px 2px;font-size:0;">&nbsp;</div>
              <div style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;margin-top:5px;">${escapeHtml(m.monthShort)}</div>
            </td>`
            )
            .join('');

      const healthCard = renderCard(`
        ${renderCardHeader('Business health', 'This month, and the last six months')}
        ${renderHealthGauge(data.healthScore, data.healthRating, `Sales ${hb.salesDiffText}.`)}
        <div style="height:14px;">&nbsp;</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="padding:8px 0;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Sales vs ${escapeHtml(data.prevMonthName)}</td>
            <td align="right" style="padding:8px 0;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;">${hb.salesVsPrevPct}%</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Items in stock</td>
            <td align="right" style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;">${hb.stockAvailabilityPct}% (${hb.outOfStockCount} out, ${hb.lowStockCount} low)</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Refunds (${hb.refundCount})</td>
            <td align="right" style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;">${hb.refundRatePct}%</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Money still owed (${hb.dueCustomersCount})</td>
            <td align="right" style="padding:8px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#9A6B12;">${escapeHtml(formatMoney(hb.dueTotal, c, 0))}</td>
          </tr>
        </table>
        <div style="height:14px;border-top:1px solid #F0F3EC;">&nbsp;</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${healthTrendCols}</tr></table>
      `);

      const sixMonthSalesCard = renderCard(`
        ${renderCardHeader('Sales, last six months', 'Monthly revenue trend')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${data.sixMonthSales
                  .map(
                        (m, idx) => `
            <td align="center" valign="bottom" style="padding:0 4px;">
              <div style="font-family:${FONT_STACK};font-size:10px;font-weight:700;color:#22432A;margin-bottom:4px;">${escapeHtml(formatCompactMoney(m.totalSales, c))}</div>
              <div style="height:${Math.max(4, Math.round((m.pctOfMax / 100) * 86))}px;width:28px;margin:0 auto;background:${idx === 5 ? '#2F6A19' : '#BFE39A'};border-radius:6px 6px 2px 2px;font-size:0;">&nbsp;</div>
              <div style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;margin-top:6px;">${escapeHtml(m.monthShort)}</div>
            </td>`
                  )
                  .join('')}
          </tr>
        </table>
      `);

      const weeksCard = renderCard(`
        ${renderCardHeader('Sales by week', `${data.monthLabel}, week by week`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${data.weeksInMonth
                  .map(
                        (w) => `
            <td align="center" valign="bottom" style="padding:0 5px;">
              <div style="font-family:${FONT_STACK};font-size:10px;font-weight:700;color:#22432A;margin-bottom:4px;">${escapeHtml(formatCompactMoney(w.sales, c))}</div>
              <div style="height:${Math.max(4, Math.round((w.pctOfMax / 100) * 76))}px;width:30px;margin:0 auto;background:#5E9A2C;border-radius:6px 6px 2px 2px;font-size:0;">&nbsp;</div>
              <div style="font-family:${FONT_STACK};font-size:11px;color:#8A998D;margin-top:6px;">${escapeHtml(w.label)}</div>
            </td>`
                  )
                  .join('')}
          </tr>
        </table>
      `);

      const categoriesCard = data.categories.length
            ? renderCard(`
        ${renderCardHeader('Sales by category', 'With the profit each one made')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.categories
                .map(
                      (cat, idx) => `
          <tr>
            <td style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
              <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(cat.name)}</div>
              <div style="font-size:12px;color:#8A998D;">Profit ${escapeHtml(formatMoney(cat.profit, c, 0))}</div>
            </td>
            <td align="right" style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#22432A;white-space:nowrap;">${escapeHtml(formatMoney(cat.revenue, c, 0))}</td>
          </tr>`
                )
                .join('')}
        </table>
      `)
            : '';

      const customersCard = renderCard(`
        ${renderCardHeader('Customers each month', 'New and returning')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${data.sixMonthCustomers
                  .map(
                        (m) => `
            <td align="center" style="padding:6px 3px;font-family:${FONT_STACK};">
              <div style="font-size:14px;font-weight:800;color:#2F6A19;">${m.total}</div>
              <div style="font-size:10px;color:#5E9A2C;">+${m.newCustomers} new</div>
              <div style="font-size:11px;color:#8A998D;margin-top:3px;">${escapeHtml(m.monthShort)}</div>
            </td>`
                  )
                  .join('')}
          </tr>
        </table>
      `);

      const ps = data.paymentSummary;
      const paymentsCard = renderCard(`
        ${renderCardHeader('Payments, refunds and money owed', 'Monthly breakdown')}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="padding:6px 0;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Cash (${ps.cashPct}%)</td>
            <td align="right" style="padding:6px 0;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.cashTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Card (${ps.cardPct}%)</td>
            <td align="right" style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.cardTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#566A5B;">Transfer (${ps.transferPct}%)</td>
            <td align="right" style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(formatMoney(ps.transferTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#C8333A;">Refunds (${ps.refundCount})</td>
            <td align="right" style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#C8333A;">${escapeHtml(formatMoney(-ps.refundsTotal, c, 0))}</td>
          </tr>
          <tr>
            <td style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:13px;color:#9A6B12;">Due (${ps.dueCustomersCount} customers)</td>
            <td align="right" style="padding:6px 0;border-top:1px solid #F0F3EC;font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#9A6B12;">${escapeHtml(formatMoney(ps.dueTotal, c, 0))}</td>
          </tr>
        </table>
      `);

      const upcomingCard = renderUpcomingEventsCard({
            title: 'Coming up: the next 3 months',
            subtitle: 'Occasions that change what your customers buy',
            upcoming: data.upcoming,
            links: data.links,
            footerInsight: 'imoscan learns how each special day changes your sales and reminds you early, so you can order stock before suppliers run out.',
      });

      const recsCard = data.recommendations.length
            ? renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:10px;">What to do next</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${data.recommendations
                .map(
                      (r, idx) => `
          <tr>
            <td width="30" valign="top" style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:14px;font-weight:800;color:#5E9A2C;">${escapeHtml(r.icon)}</td>
            <td style="padding:9px 0;${idx > 0 ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
              <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(r.title)}</div>
              <div style="font-size:13px;color:#566A5B;margin-top:2px;">${escapeHtml(r.body)}</div>
            </td>
          </tr>`
                )
                .join('')}
        </table>
      `)
            : '';

      const ctaHtml = renderCtaButtons(
            { label: 'Open monthly report', url: data.links.openFullReportUrl },
            { label: 'Download PDF', url: data.links.downloadPdfUrl }
      );

      return wrapEmailDocument({
            title: 'Monthly report',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: highlightsCard + healthCard + sixMonthSalesCard + weeksCard + categoriesCard + customersCard + paymentsCard + upcomingCard + recsCard,
            ctaHtml,
            links: data.links,
      });
};
