import { CashMovementType, HandoverStatus } from './cashLedger.types';

export const DEFAULT_COUNT_REASON_THRESHOLD_PENCE = 500; // £5.00
export const UNDO_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const AUTH_LOCKOUT_MAX_ATTEMPTS = 5;
export const AUTH_LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes

export const toPence = (amountPounds: number | string | null | undefined): number => {
      const n = Number(amountPounds ?? 0);
      if (!Number.isFinite(n)) return 0;
      return Math.round((n + Math.sign(n) * Number.EPSILON) * 100);
};

export const fromPence = (pence: number | null | undefined): number => {
      const n = Number(pence ?? 0);
      if (!Number.isFinite(n)) return 0;
      return Math.round(n) / 100;
};

export const isOwnerOrManagerRole = (user?: { role?: string; jobRole?: string } | null): boolean => {
      if (!user) return false;
      const role = String(user.role || '').trim().toLowerCase();
      if (role === 'shopkeeper' || role === 'admin' || role === 'super_admin') {
            return true;
      }
      if (role === 'staff') {
            const jobRole = String(user.jobRole || '').trim().toLowerCase();
            return /(manager|supervisor|owner|admin)/i.test(jobRole);
      }
      return false;
};

export interface MovementLike {
      type: CashMovementType;
      amountPence: number;
      isHandoverCancelReturn?: boolean;
      createdAt?: Date | string;
}

export interface HandoverLike {
      status: HandoverStatus;
      amountPence: number;
      bankedAmountPence?: number | null;
      verifiedAt?: Date | string | null;
}

export interface ShopBalances {
      expectedInDrawerPence: number;
      heldForOwnerPence: number;
      notVerifiedPence: number;
      cashInShopNowPence: number;
      withOwnerNotBankedPence: number;
      bankedTotalPence: number;
}

export interface MovementFlowBreakdown {
      openingFloatPence: number;
      cashSalesPence: number;
      cashRefundsPence: number;
      paidInPence: number;
      paidOutPence: number;
      ownerHandoversPence: number;
      countDifferencesPence: number;
}

export const computeExpectedInDrawerPence = (
      openDayMovements: ReadonlyArray<MovementLike>,
      lastClosedFloatKeptPence?: number | null
): number => {
      if (openDayMovements.length > 0) {
            return openDayMovements.reduce((sum, m) => sum + Math.trunc(Number(m.amountPence) || 0), 0);
      }
      if (lastClosedFloatKeptPence !== undefined && lastClosedFloatKeptPence !== null) {
            return Math.trunc(Number(lastClosedFloatKeptPence) || 0);
      }
      return 0;
};

export const computeFlowBreakdown = (movements: ReadonlyArray<MovementLike>): MovementFlowBreakdown => {
      let openingFloatPence = 0;
      let cashSalesPence = 0;
      let cashRefundsPence = 0;
      let paidInPence = 0;
      let paidOutPence = 0;
      let ownerHandoversPence = 0;
      let countDifferencesPence = 0;

      for (const m of movements) {
            const amt = Math.trunc(Number(m.amountPence) || 0);
            switch (m.type) {
                  case 'opening_float':
                        openingFloatPence += amt;
                        break;
                  case 'cash_sale':
                        cashSalesPence += amt;
                        break;
                  case 'cash_refund':
                        cashRefundsPence += -amt; // cash_refund movements are stored negative; report positive outflow
                        break;
                  case 'paid_in':
                        paidInPence += amt;
                        break;
                  case 'paid_out':
                        paidOutPence += -amt; // paid_out movements are stored negative; report positive outflow
                        break;
                  case 'owner_handover':
                        ownerHandoversPence += -amt; // owner_handover leaves drawer negative; report positive handover sum
                        break;
                  case 'count_difference':
                        countDifferencesPence += amt; // signed (+ over / - short)
                        break;
            }
      }

      return {
            openingFloatPence,
            cashSalesPence,
            cashRefundsPence,
            paidInPence,
            paidOutPence,
            ownerHandoversPence,
            countDifferencesPence,
      };
};

export const computeShopBalances = (params: {
      hasOpenDay: boolean;
      openDayMovements: ReadonlyArray<MovementLike>;
      lastClosedFloatKeptPence?: number | null;
      handovers: ReadonlyArray<HandoverLike>;
}): ShopBalances => {
      const expectedInDrawerPence = params.hasOpenDay
            ? params.openDayMovements.reduce((sum, m) => sum + Math.trunc(Number(m.amountPence) || 0), 0)
            : Math.trunc(Number(params.lastClosedFloatKeptPence ?? 0) || 0);

      let heldForOwnerPence = 0;
      let notVerifiedPence = 0;
      let withOwnerNotBankedPence = 0;
      let bankedTotalPence = 0;

      for (const h of params.handovers) {
            const amt = Math.trunc(Number(h.amountPence) || 0);
            if (h.status === 'held') {
                  heldForOwnerPence += amt;
            } else if (h.status === 'handed_over') {
                  notVerifiedPence += amt;
            } else if (h.status === 'verified') {
                  withOwnerNotBankedPence += amt;
            } else if (h.status === 'banked') {
                  bankedTotalPence += Math.trunc(Number(h.bankedAmountPence ?? amt) || 0);
            }
      }

      const cashInShopNowPence = expectedInDrawerPence + heldForOwnerPence + notVerifiedPence;

      return {
            expectedInDrawerPence,
            heldForOwnerPence,
            notVerifiedPence,
            cashInShopNowPence,
            withOwnerNotBankedPence,
            bankedTotalPence,
      };
};

export interface PeriodCheckResult {
      cashInShopStartPence: number;
      salesPence: number;
      refundsPence: number;
      paidInPence: number;
      paidOutPence: number;
      differencesPence: number;
      verifiedHandoversPence: number;
      cashInShopEndPence: number;
      computedEndPence: number;
      balanced: boolean;
}

/**
 * Period check:
 * cash_in_shop(start) + sales - refunds + paid_in - paid_out ± differences - verified_handovers = cash_in_shop(end)
 *
 * Note: A `paid_in` movement flagged `isHandoverCancelReturn: true` transfers money from
 * `held` handover back into `drawer` — both inside `cash_in_shop` — so it is neutral to
 * `cash_in_shop` and excluded from external `paidInPence` in the period check.
 */
export const computePeriodCheck = (params: {
      cashInShopStartPence: number;
      movementsInPeriod: ReadonlyArray<MovementLike>;
      verifiedHandoversInPeriodPence: number;
      cashInShopEndPence: number;
}): PeriodCheckResult => {
      let salesPence = 0;
      let refundsPence = 0;
      let paidInPence = 0;
      let paidOutPence = 0;
      let differencesPence = 0;

      for (const m of params.movementsInPeriod) {
            const amt = Math.trunc(Number(m.amountPence) || 0);
            if (m.type === 'cash_sale') {
                  salesPence += amt;
            } else if (m.type === 'cash_refund') {
                  refundsPence += -amt;
            } else if (m.type === 'paid_in') {
                  if (!m.isHandoverCancelReturn) {
                        paidInPence += amt;
                  }
            } else if (m.type === 'paid_out') {
                  paidOutPence += -amt;
            } else if (m.type === 'count_difference') {
                  differencesPence += amt;
            }
      }

      const cashInShopStartPence = Math.trunc(Number(params.cashInShopStartPence) || 0);
      const verifiedHandoversPence = Math.trunc(Number(params.verifiedHandoversInPeriodPence) || 0);
      const cashInShopEndPence = Math.trunc(Number(params.cashInShopEndPence) || 0);

      const computedEndPence =
            cashInShopStartPence +
            salesPence -
            refundsPence +
            paidInPence -
            paidOutPence +
            differencesPence -
            verifiedHandoversPence;

      return {
            cashInShopStartPence,
            salesPence,
            refundsPence,
            paidInPence,
            paidOutPence,
            differencesPence,
            verifiedHandoversPence,
            cashInShopEndPence,
            computedEndPence,
            balanced: computedEndPence === cashInShopEndPence,
      };
};

export interface CloseDayPlan {
      expectedPence: number;
      countedPence: number;
      floatKeptPence: number;
      differencePence: number;
      reasonRequired: boolean;
      handoverAmountPence: number;
}

export const computeCloseDayPlan = (params: {
      expectedPence: number;
      countedPence: number;
      floatKeptPence: number;
      thresholdPence?: number;
      differenceReason?: string | null;
}): CloseDayPlan => {
      const expectedPence = Math.trunc(Number(params.expectedPence) || 0);
      const countedPence = Math.trunc(Number(params.countedPence));
      const floatKeptPence = Math.trunc(Number(params.floatKeptPence));
      const thresholdPence = Math.max(0, Math.trunc(Number(params.thresholdPence ?? DEFAULT_COUNT_REASON_THRESHOLD_PENCE)));

      if (!Number.isInteger(countedPence) || countedPence < 0) {
            throw new Error('Counted cash must be a non-negative integer in pence');
      }
      if (!Number.isInteger(floatKeptPence) || floatKeptPence < 0) {
            throw new Error('Float kept must be a non-negative integer in pence');
      }
      if (floatKeptPence > countedPence) {
            throw new Error('Float kept cannot exceed counted cash in drawer');
      }

      const differencePence = countedPence - expectedPence;
      const reasonRequired = Math.abs(differencePence) > thresholdPence;

      if (reasonRequired && !String(params.differenceReason || '').trim()) {
            throw new Error(
                  `A reason is required when the cash difference exceeds £${(thresholdPence / 100).toFixed(2)}`
            );
      }

      const handoverAmountPence = countedPence - floatKeptPence;

      return {
            expectedPence,
            countedPence,
            floatKeptPence,
            differencePence,
            reasonRequired,
            handoverAmountPence,
      };
};

export interface ShopSummaryTotals {
      expectedInDrawerPence: number;
      heldForOwnerPence: number;
      notVerifiedPence: number;
      cashInShopNowPence: number;
      withOwnerNotBankedPence: number;
      bankedTotalPence: number;
      todaySalesPence: number;
      todayRefundsPence: number;
      todayPaidInPence: number;
      todayPaidOutPence: number;
      cardSalesTodayPence: number;
      openShopsCount: number;
      pendingVerificationCount: number;
}

export const computeAllShopsTotals = (
      shops: ReadonlyArray<{
            isDayOpen?: boolean;
            pendingVerificationCount?: number;
            balances: ShopBalances;
            todayFlows: {
                  cashSalesPence: number;
                  cashRefundsPence: number;
                  paidInPence: number;
                  paidOutPence: number;
                  cardSalesPence?: number;
            };
      }>
): ShopSummaryTotals => {
      const totals: ShopSummaryTotals = {
            expectedInDrawerPence: 0,
            heldForOwnerPence: 0,
            notVerifiedPence: 0,
            cashInShopNowPence: 0,
            withOwnerNotBankedPence: 0,
            bankedTotalPence: 0,
            todaySalesPence: 0,
            todayRefundsPence: 0,
            todayPaidInPence: 0,
            todayPaidOutPence: 0,
            cardSalesTodayPence: 0,
            openShopsCount: 0,
            pendingVerificationCount: 0,
      };

      for (const s of shops) {
            totals.expectedInDrawerPence += s.balances.expectedInDrawerPence;
            totals.heldForOwnerPence += s.balances.heldForOwnerPence;
            totals.notVerifiedPence += s.balances.notVerifiedPence;
            totals.cashInShopNowPence += s.balances.cashInShopNowPence;
            totals.withOwnerNotBankedPence += s.balances.withOwnerNotBankedPence;
            totals.bankedTotalPence += s.balances.bankedTotalPence;
            totals.todaySalesPence += s.todayFlows.cashSalesPence;
            totals.todayRefundsPence += s.todayFlows.cashRefundsPence;
            totals.todayPaidInPence += s.todayFlows.paidInPence;
            totals.todayPaidOutPence += s.todayFlows.paidOutPence;
            totals.cardSalesTodayPence += s.todayFlows.cardSalesPence || 0;
            if (s.isDayOpen) totals.openShopsCount += 1;
            totals.pendingVerificationCount += s.pendingVerificationCount || 0;
      }

      return totals;
};

export interface InvoiceCashExtraction {
      movementType: 'cash_sale' | 'cash_refund' | 'paid_out' | null;
      signedAmountPence: number;
}

/**
 * Extracts the exact cash movement (in signed pence) from an invoice payload/document.
 * - Cash + card splits count ONLY the cash portion.
 * - Change given is netted out (`amountReceived - changeGiven` or `amountPaid`).
 * - Purchase invoices paid in cash (full or split) post negative `paid_out`.
 * - Refunds paid in cash post negative `cash_refund`.
 */
export const extractCashMovementFromInvoice = (inv: {
      type?: string | null;
      paymentMethod?: string | null;
      paymentType?: string | null;
      paymentStatus?: string | null;
      totalAmount?: number | null;
      amountPaid?: number | null;
      paymentDetails?: {
            amountReceived?: number | null;
            changeGiven?: number | null;
            amountPaid?: number | null;
            cashAmount?: number | null;
            cardAmount?: number | null;
      } | null;
      payoutDetails?: {
            method?: string | null;
            cashAmount?: number | null;
      } | null;
}): InvoiceCashExtraction => {
      const rawType = String(inv.type || '').trim().toLowerCase();
      const isPurchase =
            rawType === 'purchase' ||
            rawType === 'purchase invoice' ||
            rawType === 'purchase-invoice' ||
            rawType === 'purchase_invoice';
      const isRefund =
            rawType.includes('refund') ||
            String(inv.paymentStatus || '').trim().toLowerCase().includes('refund');

      const method = String(
            inv.payoutDetails?.method || inv.paymentMethod || inv.paymentType || ''
      )
            .trim()
            .toLowerCase();
      const status = String(inv.paymentStatus || '').trim().toLowerCase();

      if (isPurchase) {
            let cashPounds = 0;
            if (method === 'split' || (inv.payoutDetails?.cashAmount != null && Number(inv.payoutDetails.cashAmount) > 0)) {
                  cashPounds = Number(inv.payoutDetails?.cashAmount ?? inv.paymentDetails?.cashAmount ?? 0);
            } else if (method === 'cash' || method === 'cod' || method === 'cash_on_delivery' || method === '') {
                  if (status !== 'due') {
                        cashPounds = Number(
                              inv.amountPaid ?? inv.paymentDetails?.amountPaid ?? inv.totalAmount ?? 0
                        );
                  }
            }
            const pence = toPence(Math.max(0, cashPounds));
            if (pence <= 0) return { movementType: null, signedAmountPence: 0 };
            return { movementType: 'paid_out', signedAmountPence: -pence };
      }

      if (isRefund) {
            let cashPounds = 0;
            if (method === 'split' && inv.paymentDetails?.cashAmount != null) {
                  cashPounds = Number(inv.paymentDetails.cashAmount);
            } else if (method === 'cash' || method === 'cod' || method === 'cash_on_delivery' || method === '') {
                  cashPounds = Number(
                        inv.amountPaid ?? inv.paymentDetails?.amountPaid ?? inv.totalAmount ?? 0
                  );
            }
            const pence = toPence(Math.max(0, cashPounds));
            if (pence <= 0) return { movementType: null, signedAmountPence: 0 };
            return { movementType: 'cash_refund', signedAmountPence: -pence };
      }

      // Exchange invoices with no money paid out/in don't touch the drawer
      if (rawType.includes('exchange') && !(Number(inv.amountPaid) > 0)) {
            return { movementType: null, signedAmountPence: 0 };
      }

      // Sales / Repairs / Delivery / Custom / Due Collection
      let cashPounds = 0;
      if (method === 'split' || (inv.paymentDetails?.cashAmount != null && Number(inv.paymentDetails.cashAmount) > 0)) {
            cashPounds = Number(inv.paymentDetails?.cashAmount ?? 0);
      } else if (method === 'cash' || method === 'cod' || method === 'cash_on_delivery') {
            if (status === 'due' && !(Number(inv.amountPaid) > 0)) {
                  cashPounds = 0;
            } else {
                  const received = inv.paymentDetails?.amountReceived;
                  const change = inv.paymentDetails?.changeGiven;
                  if (received != null && change != null && Number(received) > 0) {
                        cashPounds = Math.max(0, Number(received) - Number(change));
                  } else {
                        cashPounds = Number(
                              inv.amountPaid ?? inv.paymentDetails?.amountPaid ?? inv.totalAmount ?? 0
                        );
                  }
            }
      }

      const pence = toPence(Math.max(0, cashPounds));
      if (pence <= 0) return { movementType: null, signedAmountPence: 0 };
      return { movementType: 'cash_sale', signedAmountPence: pence };
};

export const canUndoStatusChange = (
      lastStatusChangedAt: Date | string | null | undefined,
      hasSnapshot: boolean,
      now: Date = new Date()
): boolean => {
      if (!hasSnapshot || !lastStatusChangedAt) return false;
      const changedMs = new Date(lastStatusChangedAt).getTime();
      if (!Number.isFinite(changedMs)) return false;
      const diff = now.getTime() - changedMs;
      return diff >= 0 && diff <= UNDO_WINDOW_MS;
};
