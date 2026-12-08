import QRCode from 'qrcode';
import { renderCode128Svg } from './code128';
import { computeSoldLineTotals, formatPence } from './receipt.calculator';
import { ComputedUnifiedReceipt } from './receipt.types';

function escapeHtml(value: unknown): string {
      return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
}

function formatDateUK(value: Date | string | undefined): string {
      if (!value) return '';
      const d = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
}

function formatTime24(value: Date | string | undefined): string {
      if (!value) return '';
      const d = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${min}`;
}

function formatShortDate(value: Date | string | undefined): string {
      if (!value) return '';
      const d = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      return `${dd}/${mm}`;
}

function formatDateTimeUK(value: Date | string | undefined): string {
      const date = formatDateUK(value);
      const time = formatTime24(value);
      return date && time ? `${date} ${time}` : date || time;
}

function formatBookingDateTime(value: Date | string | undefined): string {
      if (!value) return '';
      const d = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(d.getTime())) return '';
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const dayName = days[d.getDay()];
      return `${dayName} ${formatDateUK(d)} ${formatTime24(d)}`;
}

function methodLabel(method: string): string {
      const m = (method || '').toLowerCase();
      if (m === 'cash') return 'Cash';
      if (m === 'card') return 'Card';
      if (m === 'bank_transfer' || m === 'bank transfer') return 'Bank transfer';
      if (m === 'pay_later' || m === 'pay later') return 'Pay later';
      return method || 'Payment';
}

function idTypeLabel(idType: string | undefined): string {
      const t = (idType || '').toLowerCase();
      if (t === 'driving_licence' || t === 'driving licence') return 'Driving licence';
      if (t === 'passport') return 'Passport';
      if (t === 'national_id' || t === 'national id') return 'National ID';
      return idType || '';
}

export interface RenderReceiptHtmlOptions {
      paperWidthMm?: 80 | 58;
}

/**
 * Renders a thermal/email-ready black-only HTML receipt from ComputedUnifiedReceipt.
 * 80mm = 576px wide (0 margin), 58mm = 384px wide.
 */
export async function renderUnifiedReceiptHtml(
      receipt: ComputedUnifiedReceipt,
      options: RenderReceiptHtmlOptions = {}
): Promise<string> {
      const paperMm = options.paperWidthMm === 58 ? 58 : 80;
      const widthPx = paperMm === 58 ? 384 : 576;
      const baseFontPx = paperMm === 58 ? 11 : 13;
      const smallFontPx = paperMm === 58 ? 11 : 11.5;
      const sym = receipt.shop.currencySymbol || '£';
      const { totals } = receipt;

      const soldLines = receipt.soldLines || [];
      const repairs = receipt.repairs || [];
      const tradeIns = receipt.tradeIns || [];
      const payments = receipt.payments || [];
      const isBooking = receipt.receiptType === 'booking';
      const hasTradeIn = tradeIns.length > 0;
      const hasRepair = repairs.length > 0;

      // QR Code at error correction M (>= 22mm square ~ 90px+ on 80mm)
      let qrSvg = '';
      if (isBooking && receipt.trackingUrl) {
            qrSvg = await QRCode.toString(receipt.trackingUrl, {
                  type: 'svg',
                  errorCorrectionLevel: 'M',
                  margin: 1,
                  width: paperMm === 58 ? 88 : 104,
                  color: { dark: '#000000', light: '#ffffff' },
            });
      }

      const barcodeSvg = renderCode128Svg(receipt.receiptNumber, paperMm === 58 ? 36 : 46);

      // Shop address lines
      const addressParts = [
            receipt.shop.addressLine1,
            receipt.shop.town,
            receipt.shop.county,
            receipt.shop.postcode,
      ]
            .map((v) => (v || '').trim())
            .filter(Boolean);
      const addressText = addressParts.length > 0 ? addressParts.join(', ') : (receipt.shop.fullAddress || '').trim();

      const contactParts = [receipt.shop.phone, receipt.shop.website]
            .map((v) => (v || '').trim())
            .filter(Boolean);
      const regParts = [
            receipt.shop.vatNo ? `VAT No. ${receipt.shop.vatNo}` : '',
            receipt.shop.companyNo ? `Company No. ${receipt.shop.companyNo}` : '',
      ].filter(Boolean);

      // Build sections
      const headerHtml = `
      <div class="center section-border pb">
        ${receipt.shop.logoUrl ? `<img src="${escapeHtml(receipt.shop.logoUrl)}" alt="${escapeHtml(receipt.shop.legalName)}" class="shop-logo" />` : ''}
        <div class="shop-title">${escapeHtml(receipt.shop.legalName)}</div>
        ${addressText ? `<div class="muted">&#128205; ${escapeHtml(addressText)}</div>` : ''}
        ${contactParts.length ? `<div class="muted">${contactParts.map((c) => escapeHtml(c)).join(' &middot; ')}</div>` : ''}
        ${regParts.length ? `<div class="muted">${regParts.map((r) => escapeHtml(r)).join(' &middot; ')}</div>` : ''}
        ${receipt.reprintedAt ? `<div class="reprint-banner">COPY, reprinted ${escapeHtml(formatDateTimeUK(receipt.reprintedAt))}</div>` : ''}
      </div>`;

      const metaHtml = `
      <div class="section-border py">
        <div class="kv"><span>Receipt</span><span class="mono bold">#${escapeHtml(receipt.receiptNumber)}</span></div>
        <div class="kv"><span>Date</span><span>${escapeHtml(formatDateUK(receipt.issuedAt))}</span></div>
        <div class="kv"><span>Time</span><span>${escapeHtml(formatTime24(receipt.issuedAt))}</span></div>
        <div class="kv"><span>Served by</span><span>${escapeHtml(receipt.servedBy)}</span></div>
      </div>`;

      const customerHtml = `
      <div class="section-border py">
        <div class="kv"><span>Customer</span><span class="bold">${escapeHtml(receipt.customer.name)}</span></div>
        ${receipt.customer.phone ? `<div class="kv"><span>Phone</span><span>${escapeHtml(receipt.customer.phone)}</span></div>` : ''}
        ${hasTradeIn && receipt.customer.idType ? `<div class="kv"><span>ID checked</span><span>${escapeHtml(idTypeLabel(receipt.customer.idType))}${receipt.customer.idLast4 ? ` (••••${escapeHtml(receipt.customer.idLast4)})` : ''}</span></div>` : ''}
      </div>`;

      const bookingTitleHtml = isBooking && repairs.length > 0
            ? `
      <div class="section-border py center">
        <div class="block-label">REPAIR BOOKING CONFIRMATION</div>
        <div class="booking-job mono">${escapeHtml(repairs[0].jobNo)}</div>
        <div class="small">
          ${repairs[0].bookedAt ? `Booked ${escapeHtml(formatBookingDateTime(repairs[0].bookedAt))}` : ''}
          ${repairs[0].readyBy ? ` &middot; Ready by ${escapeHtml(formatBookingDateTime(repairs[0].readyBy))}` : ''}
        </div>
      </div>`
            : '';

      const soldHtml = soldLines.length > 0
            ? `
      <div class="section-border py">
        <div class="block-header"><span class="tag">SOLD</span><span>Items you bought</span></div>
        ${soldLines
              .map((line) => {
                    const lt = computeSoldLineTotals(line);
                    const discPct = line.discountPct ?? 0;
                    const title = [line.name, line.variant].filter(Boolean).join(' ');
                    return `
              <div class="line-item">
                <div class="bold">${escapeHtml(title)}</div>
                ${line.imei ? `<div class="small mono">IMEI: ${escapeHtml(line.imei)}</div>` : ''}
                ${line.serial ? `<div class="small mono">Serial: ${escapeHtml(line.serial)}</div>` : ''}
                ${line.upc ? `<div class="small mono">UPC/EAN: ${escapeHtml(line.upc)}</div>` : ''}
                ${line.warrantyText ? `<div class="small">Warranty: ${escapeHtml(line.warrantyText)}</div>` : ''}
                <div class="kv small">
                  <span>${line.qty} &times; ${escapeHtml(formatPence(line.unitPriceP, sym))} &middot; Disc ${discPct}%</span>
                  <span class="bold">${escapeHtml(formatPence(lt.netP, sym))}</span>
                </div>
              </div>`;
              })
              .join('')}
      </div>`
            : '';

      const repairHtml = repairs.length > 0
            ? repairs
                    .map((rep) => {
                          const handedBox = rep.handedIn
                                ? `<div class="box-solid">
                    <div class="bold">&#10003; Device handed in at booking</div>
                    <div class="small">Left with us ${escapeHtml(formatDateTimeUK(rep.handedInAt || rep.bookedAt))}</div>
                  </div>`
                                : `<div class="box-dashed">
                    <div class="bold">&#10005; Device not handed in at booking</div>
                    <div class="small">Kept by customer until the part arrived.${rep.broughtInAt ? ` Brought in ${escapeHtml(formatDateTimeUK(rep.broughtInAt))}.` : ''}</div>
                  </div>`;

                          const chargeP = rep.chargeP !== undefined ? rep.chargeP : rep.quoteP;
                          return `
            <div class="section-border py">
              <div class="block-header">
                <span class="tag">${isBooking ? 'DEVICE' : 'REPAIR'}</span>
                <span>${isBooking ? 'What you left with us' : `Job <span class="mono bold">${escapeHtml(rep.jobNo)}</span>${rep.bookedAt ? `, booked ${escapeHtml(formatDateUK(rep.bookedAt))}` : ''}`}</span>
              </div>
              <div class="bold">${escapeHtml(rep.device)}</div>
              ${rep.imeiOrSerial ? `<div class="small mono">${rep.serialType === 'serial' ? 'Serial' : 'IMEI'}: ${escapeHtml(rep.imeiOrSerial)}</div>` : ''}
              ${!isBooking && rep.bookedAt ? `<div class="small">Booked: ${escapeHtml(formatDateTimeUK(rep.bookedAt))}</div>` : ''}
              ${handedBox}
              ${rep.conditionNote ? `<div class="small">Condition: ${escapeHtml(rep.conditionNote)}</div>` : ''}
              ${isBooking ? `<div class="small">Passcode given: ${rep.passcodeGiven ? 'Yes' : 'No'} &middot; Find My: ${rep.findMyOn ? 'On' : 'Off'}</div>` : ''}
              ${rep.itemsLeft ? `<div class="small">Left with device: ${escapeHtml(rep.itemsLeft)}</div>` : ''}
              ${isBooking ? `<div class="block-header mt-8"><span class="tag">REPAIR</span><span>What we'll do</span></div>` : ''}
              <div class="small">${isBooking ? 'Fault reported' : 'Fault'}: ${escapeHtml(rep.fault)}</div>
              ${rep.workDone ? `<div class="small">${isBooking ? 'Repair' : 'Work done'}: ${escapeHtml(rep.workDone)}</div>` : ''}
              ${rep.technician || rep.warrantyText ? `<div class="small">${[rep.technician ? `Repaired by: ${escapeHtml(rep.technician)}` : '', rep.warrantyText ? `Warranty: ${escapeHtml(rep.warrantyText)}` : ''].filter(Boolean).join(' &middot; ')}</div>` : ''}
              ${!isBooking ? `<div class="kv mt-6"><span class="bold">Repair charge</span><span class="bold">${escapeHtml(formatPence(chargeP, sym))}</span></div>` : ''}
            </div>`;
                    })
                    .join('')
            : '';

      const tradeInHtml = tradeIns.length > 0
            ? tradeIns
                    .map((ti) => {
                          const title = [ti.model, ti.storage, ti.colour].filter(Boolean).join(' ');
                          const checks = [
                                ti.checks.findMyOff ? 'Find My off' : 'Find My: check',
                                ti.checks.blacklistClear ? 'Blacklist clear' : 'Blacklist: check',
                                ti.checks.noFinance ? 'No finance owed' : 'Finance: check',
                                ti.checks.dataWiped ? 'Data wiped' : 'Data: check',
                          ];
                          return `
            <div class="section-border py">
              <div class="block-header"><span class="tag">TRADE-IN</span><span>Device we bought from you</span></div>
              <div class="bold">${escapeHtml(title)}</div>
              ${ti.imei ? `<div class="small mono">IMEI: ${escapeHtml(ti.imei)}</div>` : ''}
              ${ti.serial ? `<div class="small mono">Serial: ${escapeHtml(ti.serial)}</div>` : ''}
              ${ti.grade || ti.batteryPct !== undefined ? `<div class="small">${[ti.grade ? `Condition: Grade ${escapeHtml(ti.grade)}${ti.gradeNote ? `, ${escapeHtml(ti.gradeNote)}` : ''}` : '', ti.batteryPct !== undefined ? `Battery: ${escapeHtml(ti.batteryPct)}%` : ''].filter(Boolean).join(' &middot; ')}</div>` : ''}
              <div class="small">${checks.map((c) => escapeHtml(c)).join(' &middot; ')}</div>
              ${ti.checks.overrideReason ? `<div class="small">Check note: ${escapeHtml(ti.checks.overrideReason)}</div>` : ''}
              <div class="kv mt-6"><span class="bold">Trade-in value (cash)</span><span class="bold">${escapeHtml(formatPence(ti.valueP, sym, true))}</span></div>
            </div>`;
                    })
                    .join('')
            : '';

      // Totals block
      const totalLines: string[] = [];
      if (isBooking) {
            totalLines.push(`<div class="kv"><span>Quote</span><span class="bold">${escapeHtml(formatPence(totals.repairsP, sym))}</span></div>`);
      } else {
            if (totals.itemsP > 0) {
                  totalLines.push(`<div class="kv"><span>Items total</span><span>${escapeHtml(formatPence(totals.itemsP, sym))}</span></div>`);
            }
            if (totals.repairsP > 0) {
                  const repLabel = totals.itemsP > 0 ? 'Repair' : 'Repair total';
                  totalLines.push(`<div class="kv"><span>${repLabel}</span><span>${escapeHtml(formatPence(totals.repairsP, sym))}</span></div>`);
            }
            if (soldLines.length > 0 || totals.discountP > 0) {
                  totalLines.push(`<div class="kv"><span>Discount</span><span>${escapeHtml(formatPence(totals.discountP, sym, true))}</span></div>`);
            }
            if (totals.tradeInP > 0) {
                  totalLines.push(`<div class="kv"><span>Trade-in credit</span><span>${escapeHtml(formatPence(totals.tradeInP, sym, true))}</span></div>`);
            }
            if (totals.prepaidP > 0) {
                  const prepaidLabel = totals.netP === 0 ? 'Paid before collection' : 'Deposit / paid before collection';
                  totalLines.push(`<div class="kv"><span>${prepaidLabel}</span><span>${escapeHtml(formatPence(totals.prepaidP, sym, true))}</span></div>`);
            }
      }

      const totalsHtml = `
      <div class="section-border py">
        ${totalLines.join('')}
        <div class="kv bottom-line mt-6">
          <span>${escapeHtml(totals.bottomLineLabel)}</span>
          <span>${escapeHtml(formatPence(totals.bottomLineAmountP, sym))}</span>
        </div>
        ${totals.subLineText ? `<div class="small muted">${escapeHtml(totals.subLineText)}</div>` : ''}
      </div>`;

      // Payments / Payouts block
      let paymentsHtml = '';
      if (totals.netP < 0 && receipt.payout) {
            const po = receipt.payout;
            paymentsHtml = `
        <div class="section-border py">
          <div class="kv"><span>Paid out by</span><span class="bold">${escapeHtml(methodLabel(po.method))}</span></div>
          ${po.payeeName ? `<div class="kv"><span>Payee</span><span>${escapeHtml(po.payeeName)}</span></div>` : ''}
          ${po.sortCode || po.accountLast4 ? `<div class="kv"><span>Account</span><span class="mono">${po.sortCode ? `Sort ${escapeHtml(po.sortCode)} ` : ''}${po.accountLast4 ? `&middot;&middot;&middot;&middot;${escapeHtml(po.accountLast4)}` : ''}</span></div>` : ''}
          ${po.reference ? `<div class="kv"><span>Reference</span><span class="mono">${escapeHtml(po.reference)}</span></div>` : ''}
          <div class="kv"><span>Amount paid out</span><span class="bold">${escapeHtml(formatPence(po.amountP, sym))}</span></div>
          <div class="kv"><span>Customer to pay</span><span>${escapeHtml(formatPence(0, sym))}</span></div>
        </div>`;
      } else if (payments.length > 0) {
            const sortedPayments = [...payments].sort(
                  (a, b) => new Date(a.takenAt).getTime() - new Date(b.takenAt).getTime()
            );
            const hasHistoryList = hasRepair && !isBooking;
            const cashPay = sortedPayments.find((p) => p.method === 'cash' && p.isToday !== false && !p.isPayout);
            const cardPay = sortedPayments.find((p) => p.method === 'card' && p.isToday !== false && !p.isPayout);

            const lines: string[] = [];
            if (hasHistoryList) {
                  lines.push('<div class="bold small">Payments</div>');
                  for (const p of sortedPayments) {
                        const dt = formatShortDate(p.takenAt);
                        const tag = p.isDeposit ? 'deposit' : p.isToday === false ? 'at booking' : 'today';
                        lines.push(`<div class="kv small"><span>${escapeHtml(dt)} ${escapeHtml(methodLabel(p.method))}, ${tag}</span><span>${escapeHtml(formatPence(p.amountP, sym))}</span></div>`);
                  }
                  if (totals.prepaidP > 0) {
                        lines.push(`<div class="kv small"><span>Paid at booking / deposit</span><span>${escapeHtml(formatPence(totals.prepaidP, sym))}</span></div>`);
                  }
                  lines.push(`<div class="kv small"><span>Paid today</span><span>${escapeHtml(formatPence(totals.paidTodayP, sym))}</span></div>`);
                  lines.push(`<div class="kv small"><span>Remaining customer due</span><span class="bold">${escapeHtml(formatPence(totals.remainingDueP, sym))}</span></div>`);
            } else if (isBooking) {
                  if (totals.prepaidP > 0) {
                        const first = sortedPayments[0];
                        lines.push(`<div class="kv"><span>Deposit paid</span><span>${escapeHtml(methodLabel(first.method))} ${escapeHtml(formatPence(totals.prepaidP, sym))}</span></div>`);
                  }
                  lines.push(`<div class="kv"><span>To pay at collection</span><span class="bold">${escapeHtml(formatPence(totals.bottomLineAmountP, sym))}</span></div>`);
            } else {
                  const methods = Array.from(new Set(sortedPayments.map((p) => methodLabel(p.method)))).join(' + ');
                  lines.push(`<div class="kv"><span>Payment method</span><span class="bold">${escapeHtml(methods)}</span></div>`);
                  if (cardPay && (cardPay.cardBrand || cardPay.cardLast4)) {
                        const cardDesc = [cardPay.cardBrand, cardPay.cardLast4 ? `••••${cardPay.cardLast4}` : '', cardPay.entry]
                              .filter(Boolean)
                              .join(' ');
                        lines.push(`<div class="kv small"><span>Card</span><span class="mono">${escapeHtml(cardDesc)}</span></div>`);
                  }
                  if (cashPay && cashPay.cashReceivedP && cashPay.cashReceivedP > cashPay.amountP) {
                        lines.push(`<div class="kv"><span>Cash received</span><span>${escapeHtml(formatPence(cashPay.cashReceivedP, sym))}</span></div>`);
                        lines.push(`<div class="kv"><span>Change given</span><span>${escapeHtml(formatPence(totals.changeGivenP, sym))}</span></div>`);
                  } else if (totals.paidTodayP > 0) {
                        lines.push(`<div class="kv"><span>Amount charged</span><span>${escapeHtml(formatPence(totals.paidTodayP, sym))}</span></div>`);
                  }
                  lines.push(`<div class="kv"><span>Remaining customer due</span><span class="bold">${escapeHtml(formatPence(totals.remainingDueP, sym))}</span></div>`);
            }

            paymentsHtml = `<div class="section-border py">${lines.join('')}</div>`;
      }

      const stampClass = totals.stampDashed ? 'stamp-dashed' : 'stamp-solid';
      const stampHtml = `
      <div class="section-border py">
        <div class="${stampClass}">
          <div class="stamp-title">${escapeHtml(totals.stampText)}</div>
          <div class="small">${escapeHtml(totals.stampSubText)}</div>
        </div>
      </div>`;

      const trackingHtml =
            isBooking && receipt.trackingCode && repairs.length > 0
                  ? `
      <div class="section-border py tracking-box">
        <div class="tracking-row">
          ${qrSvg ? `<div class="qr-wrap">${qrSvg}</div>` : ''}
          <div class="tracking-info">
            <div class="bold">Track your repair</div>
            <div class="small">Scan, or go to <span class="bold">imoscan.com/track</span></div>
            <div class="small mono">Job ${escapeHtml(repairs[0].jobNo)} &middot; Code ${escapeHtml(receipt.trackingCode)}</div>
          </div>
        </div>
      </div>`
                  : '';

      // Declarations
      const declarations: string[] = [];
      if (hasTradeIn) {
            declarations.push(
                  `I confirm I own the trade-in device above, it is not lost, stolen or on finance, and I have sold it to ${escapeHtml(receipt.shop.legalName)} for the value shown.`
            );
      }
      if (hasRepair && !isBooking) {
            declarations.push(
                  'Device collected in working order. Keep this receipt for your repair warranty. Warranty does not cover new drops, liquid damage or other repairers opening the device.'
            );
      }
      if (isBooking) {
            declarations.push(
                  "We'll text you when it's ready. Please bring this receipt or your job number to collect. Back up your data. We are not responsible for data loss. The quote may change if we find another fault; we'll call you before doing any extra work. Devices not collected within 90 days may be sold to cover costs."
            );
      }
      const declarationHtml =
            declarations.length > 0
                  ? `<div class="section-border py small">${declarations.map((d) => `<p class="decl">${d}</p>`).join('')}</div>`
                  : '';

      const needsSignatures = hasTradeIn || hasRepair || isBooking;
      const signaturesHtml = needsSignatures
            ? `
      <div class="section-border py sig-grid">
        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="small">Customer signature</div>
        </div>
        <div class="sig-col">
          <div class="sig-line"></div>
          <div class="small">Staff signature</div>
        </div>
      </div>`
            : '';

      const footerHtml = `
      <div class="center pt">
        <div class="bold">Thank you for your business!</div>
        <div class="barcode-wrap">${barcodeSvg}</div>
        <div class="mono small">${escapeHtml(receipt.receiptNumber)}</div>
        <div class="small muted">www.imoscan.com</div>
      </div>`;

      return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Receipt ${escapeHtml(receipt.receiptNumber)}</title>
<style>
  @page { size: ${paperMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #000000;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: ${baseFontPx}px;
    line-height: 1.38;
  }
  .receipt {
    width: ${widthPx}px;
    max-width: 100%;
    margin: 0 auto;
    padding: ${paperMm === 58 ? '8px' : '12px'};
    background: #ffffff;
    color: #000000;
  }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .small { font-size: ${smallFontPx}px; }
  .muted { color: #111111; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  .shop-logo { max-height: 44px; max-width: 140px; object-fit: contain; margin-bottom: 6px; filter: grayscale(100%) contrast(140%); }
  .shop-title { font-size: ${paperMm === 58 ? 15 : 18}px; font-weight: 800; margin-bottom: 2px; }
  .reprint-banner { margin-top: 6px; padding: 3px 6px; border: 1px dashed #000; font-weight: 700; font-size: ${smallFontPx}px; }
  .section-border { border-bottom: 1px solid #000; }
  .pb { padding-bottom: 8px; }
  .pt { padding-top: 10px; }
  .py { padding: 8px 0; }
  .mt-6 { margin-top: 6px; }
  .mt-8 { margin-top: 8px; }
  .kv { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin: 2px 0; }
  .block-header { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; font-weight: 700; }
  .block-label { font-weight: 800; font-size: ${baseFontPx}px; letter-spacing: 0.4px; }
  .booking-job { font-size: ${paperMm === 58 ? 18 : 22}px; font-weight: 800; margin: 2px 0; }
  .tag { display: inline-block; border: 1px solid #000; padding: 1px 5px; font-size: ${smallFontPx}px; font-weight: 800; letter-spacing: 0.5px; }
  .line-item { margin-bottom: 8px; }
  .line-item:last-child { margin-bottom: 0; }
  .box-solid { border: 1.5px solid #000; padding: 6px 8px; margin: 6px 0; }
  .box-dashed { border: 1.5px dashed #000; padding: 6px 8px; margin: 6px 0; }
  .bottom-line { font-size: ${paperMm === 58 ? 15 : 17}px; font-weight: 800; }
  .stamp-solid { border: 2px solid #000; padding: 8px; text-align: center; }
  .stamp-dashed { border: 2px dashed #000; padding: 8px; text-align: center; }
  .stamp-title { font-size: ${paperMm === 58 ? 14 : 16}px; font-weight: 800; letter-spacing: 0.4px; }
  .tracking-row { display: flex; align-items: center; gap: 10px; }
  .qr-wrap { flex-shrink: 0; width: ${paperMm === 58 ? 88 : 104}px; height: ${paperMm === 58 ? 88 : 104}px; }
  .tracking-info { flex: 1; }
  .decl { margin: 0 0 5px 0; }
  .decl:last-child { margin-bottom: 0; }
  .sig-grid { display: flex; gap: 16px; padding-top: 26px; }
  .sig-col { flex: 1; text-align: center; }
  .sig-line { border-top: 1px solid #000; margin-bottom: 4px; }
  .barcode-wrap { margin: 8px auto 4px; max-width: 92%; }
</style>
</head>
<body>
  <div class="receipt">
    ${headerHtml}
    ${metaHtml}
    ${customerHtml}
    ${bookingTitleHtml}
    ${soldHtml}
    ${repairHtml}
    ${tradeInHtml}
    ${totalsHtml}
    ${paymentsHtml}
    ${stampHtml}
    ${trackingHtml}
    ${declarationHtml}
    ${signaturesHtml}
    ${footerHtml}
  </div>
</body>
</html>`;
}
