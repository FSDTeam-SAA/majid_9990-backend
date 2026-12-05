import { UpcomingDirectDebitPayload } from '../reportData.service';
import { escapeHtml } from '../timezone.utils';
import { FONT_STACK, renderCard, renderCtaButtons, wrapEmailDocument } from './sharedLayout';

export const renderUpcomingDirectDebitEmail = (data: UpcomingDirectDebitPayload): string => {
      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#2F6A19;background:#FFFFFF;border:1px solid #D2EAB8;border-radius:999px;padding:5px 12px;">Payment reminder</div>
<div class="h1" style="font-family:${FONT_STACK};font-size:32px;line-height:39px;font-weight:800;color:#22432A;letter-spacing:-0.8px;margin-top:16px;">Your Direct Debit is due tomorrow</div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">We'll collect your subscription from your bank account on ${escapeHtml(data.collectionDateLong)}.</div>`;

      const row = (label: string, value: string, borderTop = true) => `
      <tr>
        <td width="38%" valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;color:#8A998D;">${escapeHtml(label)}</td>
        <td align="right" valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;font-weight:600;color:#22432A;">${escapeHtml(value)}</td>
      </tr>`;

      const overlapCardHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;box-shadow:0 1px 2px rgba(34,67,42,0.05),0 10px 30px rgba(34,67,42,0.07);">
  <tr><td style="padding:24px;">
    <div style="font-family:${FONT_STACK};font-size:13px;font-weight:600;color:#8A998D;">Amount we'll collect</div>
    <div class="fig" style="font-family:${FONT_STACK};font-size:44px;line-height:50px;font-weight:800;color:#2F6A19;letter-spacing:-1px;margin-top:4px;">${escapeHtml(data.amountFormatted)}</div>
    <div style="font-family:${FONT_STACK};font-size:13px;color:#566A5B;margin-top:4px;">Tomorrow · ${escapeHtml(data.collectionDateLong)}</div>
    <div style="height:16px;border-bottom:1px solid #F0F3EC;">&nbsp;</div>
    <div style="height:10px;">&nbsp;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${row('Plan', data.planLabel, false)}
      ${row('Period', data.periodLabel)}
      ${row('Subtotal', data.subtotalFormatted)}
      ${row(`VAT (${data.vatRatePct}%)`, data.vatFormatted)}
      ${row('From account', data.fromAccountLabel)}
      ${row('Reference', data.reference)}
    </table>
  </td></tr>
</table>`;

      const guaranteeCard = renderCard(`
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F5EE;border-radius:12px;">
          <tr>
            <td width="28" valign="top" style="padding:12px 0 12px 12px;">
              <div style="width:20px;height:20px;line-height:20px;text-align:center;border-radius:10px;background:#5E9A2C;color:#FFFFFF;font-family:${FONT_STACK};font-size:12px;font-weight:800;">✓</div>
            </td>
            <td style="padding:12px 14px 12px 8px;font-family:${FONT_STACK};font-size:13px;line-height:20px;color:#566A5B;">
              <b style="color:#22432A;">No action needed</b><br>
              The payment will be taken automatically. Please make sure there are enough funds in the account so your service isn't interrupted.
            </td>
          </tr>
        </table>
        <div style="font-family:${FONT_STACK};font-size:12px;line-height:19px;color:#8A998D;margin-top:14px;">
          Your payments are protected by the <strong style="color:#566A5B;">Direct Debit Guarantee</strong>. If an error is made in the amount or date of your Direct Debit, you are entitled to a full and immediate refund from your bank.
        </div>
      `);

      const ctaHtml = renderCtaButtons(
            { label: 'View invoices', url: data.links.viewInvoicesUrl },
            { label: 'Update bank details', url: data.links.updateBankDetailsUrl }
      );

      return wrapEmailDocument({
            title: 'Upcoming Direct Debit',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: guaranteeCard,
            ctaHtml,
            links: data.links,
      });
};
