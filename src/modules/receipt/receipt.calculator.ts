import {
      ComputedUnifiedReceipt,
      ReceiptSoldLine,
      ReceiptTotals,
      UnifiedReceiptInput,
} from './receipt.types';

/**
 * Converts a pound/decimal amount to integer pence safely.
 */
export function toPence(amount: number | string | null | undefined): number {
      const n = Number(amount ?? 0);
      if (!Number.isFinite(n)) return 0;
      return Math.round(n * 100);
}

/**
 * Formats integer pence to currency string e.g. £450.00 or -£250.00.
 */
export function formatPence(pence: number, symbol = '£', showNegativeSign = false): string {
      const abs = Math.abs(Math.round(pence));
      const pounds = (abs / 100).toFixed(2);
      if (pence < 0 || showNegativeSign) {
            return `−${symbol}${pounds}`;
      }
      return `${symbol}${pounds}`;
}

export function computeSoldLineTotals(line: ReceiptSoldLine): {
      grossP: number;
      discountP: number;
      netP: number;
} {
      const qty = Math.max(1, Math.round(line.qty || 1));
      const unitP = Math.max(0, Math.round(line.unitPriceP || 0));
      const grossP = qty * unitP;
      let discountP = Math.max(0, Math.round(line.lineDiscountP || 0));
      if (discountP === 0 && (line.discountPct || 0) > 0) {
            discountP = Math.round((grossP * (line.discountPct || 0)) / 100);
      }
      if (discountP > grossP) discountP = grossP;
      return {
            grossP,
            discountP,
            netP: grossP - discountP,
      };
}

function describeReceiptBreakdown(params: {
      itemsP: number;
      repairsP: number;
      discountP: number;
      tradeInP: number;
      prepaidP: number;
      netP: number;
      soldCount: number;
      repairCount: number;
      symbol: string;
      isBooking: boolean;
      quoteP: number;
      paidAtBookingP: number;
}): string {
      const {
            itemsP,
            repairsP,
            discountP,
            tradeInP,
            prepaidP,
            netP,
            soldCount,
            repairCount,
            symbol,
            isBooking,
            quoteP,
            paidAtBookingP,
      } = params;

      if (isBooking) {
            if (paidAtBookingP > 0 && quoteP > paidAtBookingP) {
                  return `${formatPence(quoteP, symbol)} quote − ${formatPence(paidAtBookingP, symbol)} paid today`;
            }
            if (paidAtBookingP > 0 && paidAtBookingP >= quoteP) {
                  return `Paid in full at booking`;
            }
            return `Nothing paid at booking`;
      }

      if (netP < 0) {
            const parts: string[] = [];
            if (tradeInP > 0) parts.push(`${formatPence(tradeInP, symbol)} trade-in`);
            if (itemsP > 0) parts.push(`${formatPence(itemsP, symbol)} ${soldCount === 1 ? 'item' : 'items'}`);
            if (repairsP > 0) parts.push(`${formatPence(repairsP, symbol)} repair`);
            return `${parts.join(' − ')}. Shop owes the customer.`;
      }

      if (netP === 0 && prepaidP > 0) {
            return `Paid in full at booking`;
      }

      if (prepaidP > 0) {
            const totalBeforePrepaid = itemsP + repairsP - discountP - tradeInP;
            if (itemsP > 0 && repairsP > 0) {
                  return `${formatPence(totalBeforePrepaid, symbol)} total − ${formatPence(prepaidP, symbol)} deposit already paid`;
            }
            return `${formatPence(totalBeforePrepaid, symbol)} repair − ${formatPence(prepaidP, symbol)} deposit`;
      }

      if (prepaidP === 0 && repairsP > 0 && itemsP === 0 && tradeInP === 0) {
            return `Nothing was paid at booking`;
      }

      if (tradeInP > 0 && itemsP > 0) {
            const itemLabel = soldCount === 1 ? 'phone' : 'items';
            const parts = [`${formatPence(itemsP, symbol)} ${itemLabel}`];
            if (discountP > 0) parts.push(`− ${formatPence(discountP, symbol)} discount`);
            parts.push(`− ${formatPence(tradeInP, symbol)} trade-in`);
            return parts.join(' ');
      }

      if (repairCount > 0 && itemsP === 0 && discountP > 0) {
            return `${formatPence(repairsP, symbol)} repair − ${formatPence(discountP, symbol)} discount`;
      }

      return '';
}

/**
 * Computes all receipt totals using integer pence only.
 * Formula: net = items + repairs - discount - trade_in - prepaid
 */
export function computeUnifiedReceipt(input: UnifiedReceiptInput): ComputedUnifiedReceipt {
      const symbol = input.shop.currencySymbol || '£';
      const soldLines = input.soldLines || [];
      const repairs = input.repairs || [];
      const tradeIns = input.tradeIns || [];
      const payments = input.payments || [];

      let itemsP = 0;
      let lineDiscountP = 0;
      for (const line of soldLines) {
            const { grossP, discountP } = computeSoldLineTotals(line);
            itemsP += grossP;
            lineDiscountP += discountP;
      }

      const billDiscountP = Math.max(0, Math.round(input.billDiscountP || 0));
      const discountP = lineDiscountP + billDiscountP;

      let repairsP = 0;
      for (const rep of repairs) {
            const charge = rep.chargeP !== undefined ? rep.chargeP : rep.quoteP;
            repairsP += Math.max(0, Math.round(charge || 0));
      }

      let tradeInP = 0;
      for (const ti of tradeIns) {
            tradeInP += Math.max(0, Math.round(ti.valueP || 0));
      }

      let prepaidP = 0;
      let paidTodayP = 0;
      let cashTenderedP = 0;
      let cashDuePortionP = 0;
      let payoutPaidP = 0;

      for (const p of payments) {
            const amt = Math.max(0, Math.round(p.amountP || 0));
            if (p.isPayout) {
                  payoutPaidP += amt;
                  continue;
            }
            if (p.isToday === false || (p.isDeposit && input.receiptType === 'sale')) {
                  prepaidP += amt;
            } else {
                  paidTodayP += amt;
                  if (p.method === 'cash') {
                        cashDuePortionP += amt;
                        cashTenderedP += Math.max(amt, Math.round(p.cashReceivedP ?? amt));
                  }
            }
      }

      const netP = itemsP + repairsP - discountP - tradeInP - prepaidP;

      let totals: ReceiptTotals;

      if (input.receiptType === 'booking') {
            const quoteP = repairs.reduce((acc, r) => acc + Math.max(0, Math.round(r.quoteP || 0)), 0);
            const paidAtBookingP = paidTodayP + prepaidP;
            const toPayAtCollectionP = Math.max(0, quoteP - paidAtBookingP);
            const changeGivenP = cashTenderedP > cashDuePortionP ? cashTenderedP - cashDuePortionP : 0;

            const isPaidInFull = toPayAtCollectionP === 0 && quoteP > 0;
            totals = {
                  itemsP,
                  repairsP: quoteP,
                  discountP,
                  tradeInP,
                  prepaidP: paidAtBookingP,
                  paidTodayP,
                  netP: toPayAtCollectionP,
                  remainingDueP: toPayAtCollectionP,
                  changeGivenP,
                  payoutP: 0,
                  bottomLineLabel: isPaidInFull ? 'Nothing to pay' : 'To pay at collection',
                  bottomLineAmountP: toPayAtCollectionP,
                  subLineText: describeReceiptBreakdown({
                        itemsP,
                        repairsP: quoteP,
                        discountP,
                        tradeInP,
                        prepaidP: paidAtBookingP,
                        netP: toPayAtCollectionP,
                        soldCount: soldLines.length,
                        repairCount: repairs.length,
                        symbol,
                        isBooking: true,
                        quoteP,
                        paidAtBookingP,
                  }),
                  stampKind: isPaidInFull ? 'PAID IN FULL' : 'TO PAY AT COLLECTION',
                  stampText: isPaidInFull
                        ? 'PAID IN FULL'
                        : `TO PAY AT COLLECTION ${formatPence(toPayAtCollectionP, symbol)}`,
                  stampSubText: isPaidInFull
                        ? `${formatPence(paidAtBookingP, symbol)} paid at booking`
                        : 'Cash, card or bank transfer',
                  stampDashed: !isPaidInFull,
            };
      } else if (netP < 0) {
            const payoutP = Math.abs(netP);
            const actualPayout = input.payout?.amountP ?? (payoutPaidP || payoutP);
            const methodLabel =
                  (input.payout?.method || 'cash') === 'bank_transfer'
                        ? 'sent by bank transfer'
                        : 'paid in cash';
            totals = {
                  itemsP,
                  repairsP,
                  discountP,
                  tradeInP,
                  prepaidP,
                  paidTodayP: 0,
                  netP,
                  remainingDueP: 0,
                  changeGivenP: 0,
                  payoutP,
                  bottomLineLabel: 'Paid to customer',
                  bottomLineAmountP: payoutP,
                  subLineText: describeReceiptBreakdown({
                        itemsP,
                        repairsP,
                        discountP,
                        tradeInP,
                        prepaidP,
                        netP,
                        soldCount: soldLines.length,
                        repairCount: repairs.length,
                        symbol,
                        isBooking: false,
                        quoteP: 0,
                        paidAtBookingP: 0,
                  }),
                  stampKind: 'PAID TO CUSTOMER',
                  stampText: 'PAID TO CUSTOMER',
                  stampSubText: `${formatPence(actualPayout, symbol)} ${methodLabel}`,
                  stampDashed: false,
            };
      } else if (netP === 0 && prepaidP > 0) {
            totals = {
                  itemsP,
                  repairsP,
                  discountP,
                  tradeInP,
                  prepaidP,
                  paidTodayP: 0,
                  netP: 0,
                  remainingDueP: 0,
                  changeGivenP: 0,
                  payoutP: 0,
                  bottomLineLabel: 'Nothing to pay',
                  bottomLineAmountP: 0,
                  subLineText: 'Paid in full at booking',
                  stampKind: 'ALREADY PAID',
                  stampText: 'ALREADY PAID',
                  stampSubText: 'Paid in full at booking',
                  stampDashed: false,
            };
      } else {
            // netP > 0 (or netP == 0 without prepaid)
            const appliedTodayP = Math.min(netP, paidTodayP);
            const remainingDueP = Math.max(0, netP - appliedTodayP);
            const changeGivenP =
                  cashTenderedP > netP && remainingDueP === 0
                        ? cashTenderedP - netP
                        : cashTenderedP > cashDuePortionP
                          ? cashTenderedP - cashDuePortionP
                          : 0;

            const isPaidInFull = remainingDueP === 0;
            const todayMethods = Array.from(
                  new Set(
                        payments
                              .filter((p) => !p.isPayout && p.isToday !== false && !(p.isDeposit && input.receiptType === 'sale'))
                              .map((p) => p.method)
                  )
            );
            let paidDesc = `${formatPence(netP, symbol)} paid`;
            if (prepaidP > 0 && appliedTodayP > 0) {
                  paidDesc = `${formatPence(prepaidP, symbol)} deposit + ${formatPence(appliedTodayP, symbol)} today`;
            } else if (todayMethods.length === 1) {
                  const m = todayMethods[0];
                  if (m === 'cash') paidDesc = `${formatPence(netP, symbol)} paid in cash`;
                  else if (m === 'card') paidDesc = `${formatPence(netP, symbol)} paid by card`;
                  else if (m === 'bank_transfer') paidDesc = `${formatPence(netP, symbol)} paid by bank transfer`;
            }

            totals = {
                  itemsP,
                  repairsP,
                  discountP,
                  tradeInP,
                  prepaidP,
                  paidTodayP: appliedTodayP,
                  netP,
                  remainingDueP,
                  changeGivenP,
                  payoutP: 0,
                  bottomLineLabel: 'Balance to pay',
                  bottomLineAmountP: netP,
                  subLineText: describeReceiptBreakdown({
                        itemsP,
                        repairsP,
                        discountP,
                        tradeInP,
                        prepaidP,
                        netP,
                        soldCount: soldLines.length,
                        repairCount: repairs.length,
                        symbol,
                        isBooking: false,
                        quoteP: 0,
                        paidAtBookingP: 0,
                  }),
                  stampKind: isPaidInFull ? 'PAID IN FULL' : 'OWES',
                  stampText: isPaidInFull ? 'PAID IN FULL' : `OWES ${formatPence(remainingDueP, symbol)}`,
                  stampSubText: isPaidInFull
                        ? paidDesc
                        : `Part paid (${formatPence(appliedTodayP, symbol)} paid today)`,
                  stampDashed: !isPaidInFull,
            };
      }

      return {
            ...input,
            totals,
      };
}
