import { formatMoney, LowStockEmailPayload } from '../reportData.service';
import { escapeHtml } from '../timezone.utils';
import { FONT_STACK, renderCard, renderCardHeader, renderCtaButtons, wrapEmailDocument } from './sharedLayout';

export const renderLowStockAlertEmail = (data: LowStockEmailPayload): string => {
      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#9A6B12;background:#FFF4D8;border:1px solid #F6DDA2;border-radius:999px;padding:5px 12px;">Stock alert · ${escapeHtml(data.dateBadge)}</div>
<div class="h1" style="font-family:${FONT_STACK};font-size:32px;line-height:39px;font-weight:800;color:#22432A;letter-spacing:-0.8px;margin-top:16px;">${data.totalCount} item${data.totalCount === 1 ? '' : 's'} need restocking</div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">${data.outOfStockCount} item${data.outOfStockCount === 1 ? ' is' : 's are'} sold out and ${data.runningLowCount} ${data.runningLowCount === 1 ? 'is' : 'are'} running low. Restock now so you don't miss sales.</div>`;

      const overlapCardHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;box-shadow:0 1px 2px rgba(34,67,42,0.05),0 10px 30px rgba(34,67,42,0.07);">
  <tr>
    <td class="stack" width="33%" valign="top" style="padding:20px 18px;border-right:1px solid #E7ECE2;">
      <div style="font-family:${FONT_STACK};font-size:12px;font-weight:600;color:#8A998D;">Out of stock</div>
      <div style="font-family:${FONT_STACK};font-size:24px;font-weight:800;color:#C8333A;margin-top:4px;">${data.outOfStockCount} items</div>
      <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-top:3px;">Can't be sold</div>
    </td>
    <td class="stack" width="33%" valign="top" style="padding:20px 18px;border-right:1px solid #E7ECE2;">
      <div style="font-family:${FONT_STACK};font-size:12px;font-weight:600;color:#8A998D;">Running low</div>
      <div style="font-family:${FONT_STACK};font-size:24px;font-weight:800;color:#9A6B12;margin-top:4px;">${data.runningLowCount} items</div>
      <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-top:3px;">Below reorder level</div>
    </td>
    <td class="stack" width="34%" valign="top" style="padding:20px 18px;">
      <div style="font-family:${FONT_STACK};font-size:12px;font-weight:600;color:#8A998D;">Sales at risk</div>
      <div style="font-family:${FONT_STACK};font-size:24px;font-weight:800;color:#22432A;margin-top:4px;">${escapeHtml(formatMoney(data.salesAtRisk, data.currency, 0))}</div>
      <div style="font-family:${FONT_STACK};font-size:12px;color:#566A5B;margin-top:3px;">Estimated this week</div>
    </td>
  </tr>
</table>`;

      const itemRows = data.items
            .map((it, idx) => {
                  const borderTop = idx > 0 ? 'border-top:1px solid #F0F3EC;' : '';
                  const pillBg = it.isOutOfStock ? '#FCE8E9' : '#FFF4D8';
                  const pillFg = it.isOutOfStock ? '#C8333A' : '#9A6B12';
                  const statusLabel = it.isOutOfStock ? 'Out of stock' : 'Running low';

                  return `
                  <tr>
                    <td style="padding:11px 0;${borderTop}font-family:${FONT_STACK};">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td width="40" valign="middle" style="padding-right:10px;">
                            <div style="width:36px;height:36px;line-height:36px;text-align:center;border-radius:10px;background:#F2F5EE;border:1px solid #E7ECE2;font-family:${FONT_STACK};font-size:10px;font-weight:800;color:#557A45;">${escapeHtml(it.badge)}</div>
                          </td>
                          <td valign="middle">
                            <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(it.itemName)}</div>
                            <div style="font-size:12px;color:#8A998D;">${escapeHtml(it.categoryName)} · ${escapeHtml(it.sku)}</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                    <td align="center" valign="middle" style="padding:11px 8px;${borderTop}font-family:${FONT_STACK};font-size:14px;white-space:nowrap;">
                      <strong style="color:${it.isOutOfStock ? '#C8333A' : '#22432A'};">${it.quantity}</strong> <span style="color:#8A998D;">/ ${it.reorderAt}</span>
                    </td>
                    <td align="right" valign="middle" style="padding:11px 0;${borderTop}font-family:${FONT_STACK};white-space:nowrap;">
                      <span style="display:inline-block;background:${pillBg};color:${pillFg};border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700;">${statusLabel}</span>
                    </td>
                  </tr>`;
            })
            .join('');

      const demandBanner = data.demandNote
            ? `
<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFF4D8;border-radius:12px;">
  <tr>
    <td width="22" valign="top" style="padding:11px 0 10px 12px;">
      <table role="presentation" width="auto" cellpadding="0" cellspacing="0" border="0"><tr><td width="18" height="18" align="center" valign="middle" style="width:18px;height:18px;border-radius:9px;background:#D97706;font-family:${FONT_STACK};font-size:11px;font-weight:800;color:#FFFFFF;">!</td></tr></table>
    </td>
    <td style="padding:10px 12px 10px 8px;font-family:${FONT_STACK};font-size:13px;line-height:20px;color:#78510B;">
      <b style="color:#5B3D07;">Customers are asking for these</b><br>${escapeHtml(data.demandNote)}
    </td>
  </tr>
</table>`
            : '';

      const itemsCard = renderCard(`
        ${renderCardHeader('Items to restock', data.checkedTimeLabel, 'Inventory →', data.links.inventoryUrl)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
          <tr>
            <th align="left" style="padding-bottom:8px;border-bottom:1px solid #E7ECE2;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#8A998D;text-transform:uppercase;">Item</th>
            <th align="center" style="padding-bottom:8px;border-bottom:1px solid #E7ECE2;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#8A998D;text-transform:uppercase;">Stock / reorder at</th>
            <th align="right" style="padding-bottom:8px;border-bottom:1px solid #E7ECE2;font-family:${FONT_STACK};font-size:11px;font-weight:700;color:#8A998D;text-transform:uppercase;">Status</th>
          </tr>
          ${itemRows}
        </table>
        ${demandBanner}
      `);

      const ctaHtml = renderCtaButtons(
            { label: 'Create purchase order', url: data.links.createPoUrl },
            { label: 'View inventory', url: data.links.inventoryUrl }
      );

      return wrapEmailDocument({
            title: 'Low stock alert',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: itemsCard,
            ctaHtml,
            links: data.links,
      });
};
