import assert from 'assert';
import {
      canUndoStatusChange,
      computeAllShopsTotals,
      computeCloseDayPlan,
      computeExpectedInDrawerPence,
      computeFlowBreakdown,
      computePeriodCheck,
      computeShopBalances,
      extractCashMovementFromInvoice,
      fromPence,
      isOwnerOrManagerRole,
      MovementLike,
      toPence,
} from '../modules/cashManagement/cashLedger.calculator';

const runTests = () => {
      console.log('Running Cash Management Ledger & Spec Acceptance Tests...\n');

      // 0. Pence conversion precision & role checks
      assert.strictEqual(toPence(369.5), 36950);
      assert.strictEqual(toPence(169.5), 16950);
      assert.strictEqual(toPence(19.99), 1999);
      assert.strictEqual(fromPence(36950), 369.5);

      assert.strictEqual(isOwnerOrManagerRole({ role: 'shopkeeper' }), true, 'Owner has manager privileges');
      assert.strictEqual(
            isOwnerOrManagerRole({ role: 'staff', jobRole: 'Store Manager' }),
            true,
            'Store Manager has manager privileges'
      );
      assert.strictEqual(
            isOwnerOrManagerRole({ role: 'staff', jobRole: 'Sales Executive' }),
            false,
            'Regular staff cannot verify/bank/reopen/see All shops'
      );
      assert.strictEqual(
            isOwnerOrManagerRole({ role: 'staff', jobRole: 'Cashier' }),
            false,
            'Cashier staff cannot verify'
      );

      // Test Case 2: Close with £369.50 expected, count £369.50, float £200 -> handover £169.50 held, next day opens at £200.00
      const day1Movements: MovementLike[] = [
            { type: 'opening_float', amountPence: 20000 },
            { type: 'cash_sale', amountPence: 25000 },
            { type: 'paid_out', amountPence: -8050 },
      ];
      const expectedBeforeClose = computeExpectedInDrawerPence(day1Movements);
      assert.strictEqual(expectedBeforeClose, 36950, 'Expected in drawer is £369.50');

      const closePlanExact = computeCloseDayPlan({
            expectedPence: expectedBeforeClose,
            countedPence: 36950,
            floatKeptPence: 20000,
            thresholdPence: 500,
      });
      assert.strictEqual(closePlanExact.differencePence, 0);
      assert.strictEqual(closePlanExact.reasonRequired, false);
      assert.strictEqual(closePlanExact.handoverAmountPence, 16950, 'Handover £169.50 created');

      const day1AfterCloseMovements: MovementLike[] = [
            ...day1Movements,
            { type: 'owner_handover', amountPence: -closePlanExact.handoverAmountPence },
      ];
      assert.strictEqual(
            computeExpectedInDrawerPence(day1AfterCloseMovements),
            20000,
            'After close handover, drawer equals float kept £200.00'
      );

      const closedBalances = computeShopBalances({
            hasOpenDay: false,
            openDayMovements: [],
            lastClosedFloatKeptPence: 20000,
            handovers: [{ status: 'held', amountPence: 16950 }],
      });
      assert.strictEqual(closedBalances.expectedInDrawerPence, 20000);
      assert.strictEqual(closedBalances.heldForOwnerPence, 16950);
      assert.strictEqual(closedBalances.cashInShopNowPence, 36950);

      // Next day opens at £200.00
      const day2Movements: MovementLike[] = [{ type: 'opening_float', amountPence: 20000 }];
      assert.strictEqual(computeExpectedInDrawerPence(day2Movements), 20000);

      // Test Case 3: £364.50 -> short £5.00, no reason required; £364.00 -> reason required
      const planShort500 = computeCloseDayPlan({
            expectedPence: 36950,
            countedPence: 36450,
            floatKeptPence: 20000,
            thresholdPence: 500,
      });
      assert.strictEqual(planShort500.differencePence, -500);
      assert.strictEqual(planShort500.reasonRequired, false, 'Exact £5.00 variance does not require reason');

      assert.throws(
            () =>
                  computeCloseDayPlan({
                        expectedPence: 36950,
                        countedPence: 36400,
                        floatKeptPence: 20000,
                        thresholdPence: 500,
                        differenceReason: '',
                  }),
            /reason is required/i,
            '£5.50 short (> £5.00) must require a reason'
      );

      const planShort550WithReason = computeCloseDayPlan({
            expectedPence: 36950,
            countedPence: 36400,
            floatKeptPence: 20000,
            thresholdPence: 500,
            differenceReason: 'Gave wrong change on morning sale',
      });
      assert.strictEqual(planShort550WithReason.differencePence, -550);
      assert.strictEqual(planShort550WithReason.reasonRequired, true);
      assert.strictEqual(planShort550WithReason.handoverAmountPence, 16400);

      // Float kept cannot exceed counted cash
      assert.throws(
            () =>
                  computeCloseDayPlan({
                        expectedPence: 20000,
                        countedPence: 15000,
                        floatKeptPence: 20000,
                  }),
            /cannot exceed/i
      );

      // Test Case 4: Hand over keeps amount in Cash in shop (orange). Verify moves it to With owner/manager; Cash in shop drops; sales unchanged.
      const openMovs: MovementLike[] = [
            { type: 'opening_float', amountPence: 20000 },
            { type: 'cash_sale', amountPence: 30000 },
            { type: 'owner_handover', amountPence: -16950 },
      ];
      const flows = computeFlowBreakdown(openMovs);
      const balancesHeld = computeShopBalances({
            hasOpenDay: true,
            openDayMovements: openMovs,
            handovers: [{ status: 'held', amountPence: 16950 }],
      });
      const balancesHandedOver = computeShopBalances({
            hasOpenDay: true,
            openDayMovements: openMovs,
            handovers: [{ status: 'handed_over', amountPence: 16950 }],
      });
      assert.strictEqual(balancesHandedOver.heldForOwnerPence, 0);
      assert.strictEqual(balancesHandedOver.notVerifiedPence, 16950);
      assert.strictEqual(
            balancesHandedOver.cashInShopNowPence,
            balancesHeld.cashInShopNowPence,
            'Hand over keeps total Cash in shop unchanged'
      );
      assert.strictEqual(balancesHandedOver.withOwnerNotBankedPence, 0);

      const balancesVerified = computeShopBalances({
            hasOpenDay: true,
            openDayMovements: openMovs,
            handovers: [{ status: 'verified', amountPence: 16950 }],
      });
      assert.strictEqual(balancesVerified.notVerifiedPence, 0);
      assert.strictEqual(balancesVerified.withOwnerNotBankedPence, 16950);
      assert.strictEqual(
            balancesVerified.cashInShopNowPence,
            balancesHandedOver.cashInShopNowPence - 16950,
            'Verify drops Cash in shop by exact handover amount'
      );
      assert.strictEqual(flows.cashSalesPence, 30000, 'Sales remain unchanged');

      // Test Case 6: Banking never changes any shop figure
      const balancesBanked = computeShopBalances({
            hasOpenDay: true,
            openDayMovements: openMovs,
            handovers: [{ status: 'banked', amountPence: 16950, bankedAmountPence: 16950 }],
      });
      assert.strictEqual(balancesBanked.expectedInDrawerPence, balancesVerified.expectedInDrawerPence);
      assert.strictEqual(balancesBanked.heldForOwnerPence, balancesVerified.heldForOwnerPence);
      assert.strictEqual(balancesBanked.notVerifiedPence, balancesVerified.notVerifiedPence);
      assert.strictEqual(balancesBanked.cashInShopNowPence, balancesVerified.cashInShopNowPence);
      assert.strictEqual(balancesBanked.withOwnerNotBankedPence, 0);
      assert.strictEqual(balancesBanked.bankedTotalPence, 16950);

      // Test Case 1: One shop -> All shops totals equal that shop's row to the penny
      const oneShopTotals = computeAllShopsTotals([
            {
                  isDayOpen: true,
                  pendingVerificationCount: 1,
                  balances: balancesHandedOver,
                  todayFlows: {
                        cashSalesPence: flows.cashSalesPence,
                        cashRefundsPence: flows.cashRefundsPence,
                        paidInPence: flows.paidInPence,
                        paidOutPence: flows.paidOutPence,
                        cardSalesPence: 12000,
                  },
            },
      ]);
      assert.strictEqual(oneShopTotals.expectedInDrawerPence, balancesHandedOver.expectedInDrawerPence);
      assert.strictEqual(oneShopTotals.heldForOwnerPence, balancesHandedOver.heldForOwnerPence);
      assert.strictEqual(oneShopTotals.notVerifiedPence, balancesHandedOver.notVerifiedPence);
      assert.strictEqual(oneShopTotals.cashInShopNowPence, balancesHandedOver.cashInShopNowPence);
      assert.strictEqual(oneShopTotals.withOwnerNotBankedPence, balancesHandedOver.withOwnerNotBankedPence);
      assert.strictEqual(oneShopTotals.todaySalesPence, flows.cashSalesPence);

      // Period check identity including cancelled held handover return
      // Start of day: drawer 20000 + held 10000 = 30000
      // Movements: +sale 15000, -refund 2000, +paid_in 5000, -paid_out 3000, diff -200,
      //            +cancelReturn paid_in 4000 (from held 10000 -> 4000 cancelled back to drawer, 6000 verified)
      // End: drawer = 20000 + 15000 - 2000 + 5000 - 3000 - 200 + 4000 = 38800, held = 0 -> cash_in_shop(end) = 38800
      // Formula: 30000 + 15000 - 2000 + 5000 - 3000 - 200 - 6000 = 38800!
      const periodCheck = computePeriodCheck({
            cashInShopStartPence: 30000,
            movementsInPeriod: [
                  { type: 'cash_sale', amountPence: 15000 },
                  { type: 'cash_refund', amountPence: -2000 },
                  { type: 'paid_in', amountPence: 5000 },
                  { type: 'paid_out', amountPence: -3000 },
                  { type: 'count_difference', amountPence: -200 },
                  { type: 'paid_in', amountPence: 4000, isHandoverCancelReturn: true },
            ],
            verifiedHandoversInPeriodPence: 6000,
            cashInShopEndPence: 38800,
      });
      assert.strictEqual(periodCheck.balanced, true, 'Period check identity holds with exact pence');
      assert.strictEqual(periodCheck.computedEndPence, 38800);

      // Invoice cash extraction: cash, split cash+card, change netted, purchase paid_out, refund
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'sale',
                  paymentMethod: 'cash',
                  paymentStatus: 'paid',
                  totalAmount: 45,
                  amountPaid: 45,
                  paymentDetails: { amountReceived: 50, changeGiven: 5 },
            }),
            { movementType: 'cash_sale', signedAmountPence: 4500 }
      );
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'sale',
                  paymentMethod: 'split',
                  paymentStatus: 'paid',
                  totalAmount: 100,
                  amountPaid: 100,
                  paymentDetails: { cashAmount: 40, cardAmount: 60 },
            }),
            { movementType: 'cash_sale', signedAmountPence: 4000 },
            'Split sale counts ONLY cash portion'
      );
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'sale',
                  paymentMethod: 'card',
                  paymentStatus: 'paid',
                  totalAmount: 120,
                  amountPaid: 120,
            }),
            { movementType: null, signedAmountPence: 0 }
      );
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'purchase',
                  paymentMethod: 'cash',
                  paymentStatus: 'paid',
                  totalAmount: 85,
                  amountPaid: 85,
                  payoutDetails: { method: 'cash', cashAmount: 85 },
            }),
            { movementType: 'paid_out', signedAmountPence: -8500 }
      );
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'purchase',
                  paymentMethod: 'split',
                  paymentStatus: 'paid',
                  totalAmount: 200,
                  amountPaid: 200,
                  payoutDetails: { method: 'split', cashAmount: 50 },
            }),
            { movementType: 'paid_out', signedAmountPence: -5000 }
      );
      assert.deepStrictEqual(
            extractCashMovementFromInvoice({
                  type: 'Refunded',
                  paymentMethod: 'cash',
                  paymentStatus: 'paid',
                  totalAmount: 30,
                  amountPaid: 30,
            }),
            { movementType: 'cash_refund', signedAmountPence: -3000 }
      );

      // 10-minute undo window check
      const now = new Date('2026-12-07T12:00:00Z');
      assert.strictEqual(
            canUndoStatusChange(new Date('2026-12-07T11:51:00Z'), true, now),
            true,
            '9 minutes ago is within 10-minute undo window'
      );
      assert.strictEqual(
            canUndoStatusChange(new Date('2026-12-07T11:49:00Z'), true, now),
            false,
            '11 minutes ago is outside 10-minute undo window'
      );

      console.log('ALL Cash Management Ledger tests passed!');
};

runTests();
