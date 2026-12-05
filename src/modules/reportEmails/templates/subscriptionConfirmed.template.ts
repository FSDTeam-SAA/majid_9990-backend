import { SubscriptionConfirmedPayload } from '../reportData.service';
import { escapeHtml } from '../timezone.utils';
import { FONT_STACK, renderCard, renderCtaButtons, wrapEmailDocument } from './sharedLayout';

export const renderSubscriptionConfirmedEmail = (data: SubscriptionConfirmedPayload): string => {
      const heroHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:700;color:#557A45;">${escapeHtml(data.shopName)}</td></tr></table>
<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>
<div style="display:inline-block;font-family:${FONT_STACK};font-size:12px;font-weight:700;color:#2F6A19;background:#FFFFFF;border:1px solid #D2EAB8;border-radius:999px;padding:5px 12px;">✓ Subscription active</div>
<div class="h1" style="font-family:${FONT_STACK};font-size:32px;line-height:39px;font-weight:800;color:#22432A;letter-spacing:-0.8px;margin-top:16px;">Welcome to imoscan, ${escapeHtml(data.ownerFirstName)}</div>
<div style="font-family:${FONT_STACK};font-size:15px;line-height:23px;color:#557A45;margin-top:6px;">Your ${escapeHtml(data.planName)} plan for ${escapeHtml(data.shopName)} is ready${data.trialLabel ? `, starting with a ${data.trialLabel.split(',')[0]} free trial <a href="${escapeHtml(data.links.termsUrl)}" style="color:#2F6A19;">*T&amp;Cs apply</a>` : ''}. Here's everything you need to get going.</div>`;

      const featureRows = data.features
            .map(
                  (f) => `
                  <tr>
                    <td width="22" valign="top" style="padding:4px 0;font-family:${FONT_STACK};font-size:13px;font-weight:800;color:#5E9A2C;">✓</td>
                    <td style="padding:4px 0;font-family:${FONT_STACK};font-size:14px;color:#22432A;">${escapeHtml(f)}</td>
                  </tr>`
            )
            .join('');

      const overlapCardHtml = `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;box-shadow:0 1px 2px rgba(34,67,42,0.05),0 10px 30px rgba(34,67,42,0.07);">
  <tr><td style="padding:24px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td valign="top" style="font-family:${FONT_STACK};">
          <div style="font-size:12px;font-weight:700;color:#5E9A2C;text-transform:uppercase;">Your plan</div>
          <div style="font-size:22px;font-weight:800;color:#22432A;margin-top:2px;">${escapeHtml(data.planName)}</div>
          <div style="font-size:13px;color:#8A998D;margin-top:2px;">${escapeHtml(data.planSummary)}</div>
        </td>
        <td align="right" valign="top" style="font-family:${FONT_STACK};white-space:nowrap;">
          <div style="font-size:28px;font-weight:800;color:#2F6A19;">${escapeHtml(data.priceFormatted)}</div>
          <div style="font-size:12px;color:#8A998D;">${escapeHtml(data.billingCycleLabel)}</div>
        </td>
      </tr>
    </table>
    <div style="height:14px;border-bottom:1px solid #F0F3EC;">&nbsp;</div>
    <div style="height:14px;">&nbsp;</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${featureRows}</table>
  </td></tr>
</table>`;

      const billingRow = (label: string, valHtml: string, borderTop = true) => `
      <tr>
        <td width="38%" valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;color:#8A998D;">${escapeHtml(label)}</td>
        <td valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};font-size:13px;font-weight:600;color:#22432A;">${valHtml}</td>
      </tr>`;

      const billingCard = renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:10px;">Billing details</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${billingRow('Subscription', escapeHtml(data.subscriptionCode), false)}
          ${billingRow('Start date', escapeHtml(data.startDateLabel))}
          ${
                data.trialLabel
                      ? billingRow(
                              'Free trial',
                              `${escapeHtml(data.trialLabel)} (<a href="${escapeHtml(data.links.termsUrl)}" style="color:#5E9A2C;">T&amp;Cs apply</a>). Cancel before ${escapeHtml(data.trialEndDateLabel || '')} and you won't be charged.`
                        )
                      : ''
          }
          ${billingRow('First payment', escapeHtml(data.firstPaymentLabel))}
          ${billingRow('Payment method', escapeHtml(data.paymentMethodLabel))}
          ${billingRow('Billing email', escapeHtml(data.billingEmail))}
        </table>
      `);

      const stepRow = (num: string, title: string, desc: string, borderTop = true) => `
      <tr>
        <td width="38" valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}">
          <div style="width:26px;height:26px;line-height:26px;text-align:center;border-radius:13px;background:#EEF7E4;color:#2F6A19;font-family:${FONT_STACK};font-size:13px;font-weight:800;">${num}</div>
        </td>
        <td valign="top" style="padding:10px 0;${borderTop ? 'border-top:1px solid #F0F3EC;' : ''}font-family:${FONT_STACK};">
          <div style="font-size:14px;font-weight:700;color:#22432A;">${escapeHtml(title)}</div>
          <div style="font-size:13px;color:#566A5B;margin-top:2px;">${escapeHtml(desc)}</div>
        </td>
      </tr>`;

      const setupCard = renderCard(`
        <div style="font-family:${FONT_STACK};font-size:16px;font-weight:800;color:#22432A;margin-bottom:10px;">Get set up in three steps</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${stepRow('1', 'Add your products', 'Import a spreadsheet, or scan barcodes and IMEIs.', false)}
          ${stepRow('2', 'Invite your staff', 'Each person gets their own till PIN.')}
          ${stepRow('3', 'Make your first sale', 'Open the till on any tablet, phone or computer.')}
        </table>
      `);

      const ctaHtml = renderCtaButtons(
            { label: 'Open your dashboard', url: data.links.openDashboardUrl },
            { label: 'Get the app', url: data.links.getAppUrl }
      );

      return wrapEmailDocument({
            title: 'Subscription confirmed',
            preheader: data.preheader,
            heroHtml,
            overlapCardHtml,
            bodyCardsHtml: billingCard + setupCard,
            ctaHtml,
            links: data.links,
      });
};
