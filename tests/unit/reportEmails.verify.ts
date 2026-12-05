import assert from 'node:assert/strict';
import { buildComputedEventsForYear } from '../../src/modules/reportEmails/eventCalendar.service';
import {
      buildEmailLinks,
      computeBusinessHealthScore,
      createUnsubscribeToken,
      verifyUnsubscribeToken,
} from '../../src/modules/reportEmails/reportData.service';
import { renderDailyReportEmail } from '../../src/modules/reportEmails/templates/dailyReport.template';
import { renderLowStockAlertEmail } from '../../src/modules/reportEmails/templates/lowStockAlert.template';
import { renderMonthlyReportEmail } from '../../src/modules/reportEmails/templates/monthlyReport.template';
import { renderSubscriptionConfirmedEmail } from '../../src/modules/reportEmails/templates/subscriptionConfirmed.template';
import { renderUpcomingDirectDebitEmail } from '../../src/modules/reportEmails/templates/upcomingDirectDebit.template';
import { renderWeeklyReportEmail } from '../../src/modules/reportEmails/templates/weeklyReport.template';
import { getZonedDateParts, shiftDateKey } from '../../src/modules/reportEmails/timezone.utils';

// 1. Token sign & verify
const token = createUnsubscribeToken('674f00000000000000000001', '674f00000000000000000002');
const verified = verifyUnsubscribeToken(token);
assert.deepEqual(verified, {
      shopId: '674f00000000000000000001',
      shopkeeperId: '674f00000000000000000002',
});
assert.equal(verifyUnsubscribeToken(`${token}tampered`), null);

// 2. Timezone helpers
assert.equal(shiftDateKey('2026-12-01', -1), '2026-11-30');
const londonParts = getZonedDateParts(new Date('2026-07-15T18:30:00Z'), 'Europe/London');
assert.equal(londonParts.hour, 19);
assert.equal(londonParts.minute, 30);

// 3. Computed retail events for 2026
const events2026 = buildComputedEventsForYear(2026, 'GB');
const blackFriday = events2026.find((e) => e.slug === 'black-friday');
const christmas = events2026.find((e) => e.slug === 'christmas-day');
assert.ok(blackFriday && blackFriday.startDate === '2026-11-27', 'Black Friday 2026 should be 2026-11-27');
assert.ok(christmas && christmas.startDate === '2026-12-25', 'Christmas 2026 should be 2026-12-25');

// 4. Business Health Score exact weights
const healthy = computeBusinessHealthScore({
      salesVsNormalPct: 112,
      profitMarginPct: 27,
      usualMarginPct: 25,
      stockAvailabilityPct: 95,
      refundRatePct: 1,
      owedPct: 2,
});
assert.ok(healthy.score >= 75 && healthy.rating === 'Healthy');

const poor = computeBusinessHealthScore({
      salesVsNormalPct: 50,
      profitMarginPct: 10,
      usualMarginPct: 25,
      stockAvailabilityPct: 60,
      refundRatePct: 10,
      owedPct: 25,
});
assert.equal(poor.score, 0);
assert.equal(poor.rating, 'Needs attention');

// 5. Render all 6 templates & assert HTML structure + XSS escaping
const links = buildEmailLinks({ _id: 'shop1', shopkeeperId: 'owner1' }, { itemIds: ['item1'], period: 'daily' });

const dailyHtml = renderDailyReportEmail({
      shopName: 'Northgate <Mobiles>',
      currency: 'GBP',
      dateLabel: 'Thursday 3 December',
      shortDateLabel: '3 Dec',
      weekdayLong: 'Thursday',
      preheader: 'Daily summary',
      totalSales: 6248.5,
      salesGrowthPct: 12.4,
      salesDiffAmount: 680,
      customersServed: 47,
      newCustomers: 9,
      returningCustomers: 38,
      itemsSold: 124,
      salesCount: 71,
      staffWorkingCount: 4,
      healthScore: 86,
      healthRating: 'Healthy',
      healthBreakdown: {
            salesVsNormalPct: 112,
            salesDiffText: '£680 more than usual',
            profitMarginPct: 27,
            usualMarginPct: 25,
            stockAvailabilityPct: 94,
            lowItemsCount: 6,
            refundRatePct: 2.2,
            refundCount: 2,
            dueTotal: 420,
            dueCustomersCount: 3,
      },
      payments: {
            cardTotal: 4071.5,
            cardCount: 46,
            cashTotal: 1842,
            cashCount: 22,
            cashShortfall: 2,
            transferTotal: 335,
            transferCount: 3,
            dueTotal: 420,
            dueCustomersCount: 3,
            refundsTotal: 134.99,
            refundCount: 2,
            moneyKept: 6113.51,
            cardPct: 65,
            cashPct: 29,
      },
      categories: [{ name: 'Accessories', subtitle: 'Cases & chargers', units: 80, sharePct: 65 }],
      trending: [{ name: 'MagSafe case', note: 'Popular', changePct: 180, units: 9 }],
      upcoming: [
            {
                  event_id: 'xmas',
                  name: 'Christmas Day',
                  date: '2026-12-25',
                  end_date: '2026-12-25',
                  days_away: 22,
                  confidence: 'confirmed',
                  insight: 'Last year, accessories sold 46% more.',
                  source: 'shop_history',
                  suggestions: [{ sku: 'ACC-1508', name: 'iPhone 15 MagSafe case', qty: 40, expectedExtraRevenue: 500, packSize: 10 }],
            },
      ],
      hourlySales: [{ hourLabel: '12', amount: 845, pctOfMax: 100, isPeak: true }],
      peakHourText: 'Busiest from 12 pm to 1 pm',
      staffList: [{ initials: 'AK', name: 'Ayesha Khan', role: 'Manager', shiftLabel: '9:00–18:00', salesCount: 24, takings: 2410 }],
      highlights: ['You took <strong>£6,248.50</strong>.'],
      links,
});
assert.ok(dailyHtml.includes('Northgate &lt;Mobiles&gt;'));
assert.ok(dailyHtml.includes('Coming up: get ready'));
assert.ok(dailyHtml.includes('Create purchase order'));

const weeklyHtml = renderWeeklyReportEmail({
      shopName: 'Northgate Mobiles',
      currency: 'GBP',
      rangeLabel: '23 Nov – 29 Nov',
      preheader: 'Weekly summary',
      totalSales: 36190,
      prevWeekSales: 33480,
      salesGrowthPct: 8.1,
      customersServed: 371,
      newCustomers: 54,
      itemsSold: 698,
      salesCount: 412,
      grossProfit: 9410,
      profitMarginPct: 26,
      healthScore: 82,
      healthRating: 'Healthy',
      healthBreakdown: {
            salesVsLastWeekPct: 108,
            salesDiffText: '£2,710 more than last week',
            profitMarginPct: 26,
            stockAvailabilityPct: 91,
            outOfStockCount: 5,
            refundsTotal: 612.4,
            refundCount: 9,
            refundRatePct: 1.7,
            dueTotal: 1240,
            dueCustomersCount: 7,
      },
      daysComparison: [
            {
                  label: 'Mon',
                  thisWeekSales: 4100,
                  lastWeekSales: 3800,
                  thisWeekPct: 50,
                  lastWeekPct: 45,
                  cash: 1100,
                  card: 2800,
                  transfer: 200,
                  customers: 44,
                  newCustomers: 6,
                  returningCustomers: 38,
            },
      ],
      paymentSummary: {
            cashTotal: 9860,
            cashPct: 27,
            cardTotal: 24410,
            cardPct: 67,
            transferTotal: 1920,
            transferPct: 5,
            refundsTotal: 612.4,
            refundCount: 9,
            dueTotal: 1240,
            dueCustomersCount: 7,
      },
      categories: [{ name: 'iPhones', sharePct: 35, revenue: 12640 }],
      trending: [{ name: 'MagSafe case', note: 'Sold out', changePct: 210, units: 48 }],
      upcoming: [],
      staffList: [{ name: 'Ayesha Khan', salesCount: 118, takings: 11240 }],
      highlights: ['Sales were <strong>£36,190</strong>.'],
      links,
});
assert.ok(weeklyHtml.includes('Weekly report'));
assert.ok(weeklyHtml.includes('Download CSV'));

const monthlyHtml = renderMonthlyReportEmail({
      shopName: 'Northgate Mobiles',
      currency: 'GBP',
      monthLabel: 'November 2026',
      prevMonthName: 'October',
      preheader: 'Monthly summary',
      totalSales: 148620,
      prevMonthSales: 131940,
      salesGrowthPct: 12.6,
      customersServed: 720,
      newCustomers: 218,
      grossProfit: 38640,
      profitMarginPct: 26,
      staffCount: 5,
      salesCount: 1572,
      healthScore: 84,
      healthRating: 'Healthy',
      healthBreakdown: {
            salesVsPrevPct: 113,
            salesDiffText: '£16,680 more than October',
            profitMarginPct: 26,
            stockAvailabilityPct: 90,
            outOfStockCount: 5,
            lowStockCount: 12,
            refundsTotal: 1186.4,
            refundCount: 14,
            refundRatePct: 0.8,
            dueTotal: 2380,
            dueCustomersCount: 11,
      },
      sixMonthHealth: [{ monthShort: 'Nov', score: 84 }],
      sixMonthSales: [{ monthShort: 'Nov', totalSales: 148620, pctOfMax: 100 }],
      sixMonthCustomers: [{ monthShort: 'Nov', total: 720, newCustomers: 218, returningCustomers: 502 }],
      weeksInMonth: [{ label: '22–28', sales: 36190, pctOfMax: 100 }],
      categories: [{ name: 'iPhones', revenue: 51200, profit: 12100, sharePct: 34 }],
      paymentSummary: {
            cashTotal: 41020,
            cashPct: 28,
            cardTotal: 99830,
            cardPct: 67,
            transferTotal: 7770,
            transferPct: 5,
            refundsTotal: 1186,
            refundCount: 14,
            dueTotal: 2380,
            dueCustomersCount: 11,
      },
      staffList: [{ name: 'Ayesha Khan', salesCount: 468, takings: 44310 }],
      upcoming: [],
      deadStockCount: 23,
      deadStockValue: 6140,
      recommendations: [{ icon: '!', title: 'Clear slow stock', body: '23 items unsold' }],
      highlights: ['Best month'],
      links,
});
assert.ok(monthlyHtml.includes('Monthly report · November 2026'));
assert.ok(monthlyHtml.includes('Download PDF'));

const lowStockHtml = renderLowStockAlertEmail({
      shopName: 'Northgate Mobiles',
      currency: 'GBP',
      dateBadge: 'Thu 3 Dec',
      checkedTimeLabel: 'Checked at 6:00 pm',
      preheader: 'Low stock alert',
      totalCount: 2,
      outOfStockCount: 1,
      runningLowCount: 1,
      salesAtRisk: 1240,
      items: [
            {
                  inventoryId: '1',
                  badge: 'CASE',
                  itemName: 'iPhone 15 MagSafe clear case',
                  categoryName: 'Accessories',
                  sku: 'ACC-1508',
                  quantity: 0,
                  reorderAt: 10,
                  isOutOfStock: true,
            },
            {
                  inventoryId: '2',
                  badge: 'A15',
                  itemName: 'Samsung Galaxy A15',
                  categoryName: 'Android phones',
                  sku: 'AND-1512',
                  quantity: 2,
                  reorderAt: 5,
                  isOutOfStock: false,
            },
      ],
      demandNote: 'Restocking could protect £1,240 this week.',
      links,
});
assert.ok(lowStockHtml.includes('2 items need restocking'));
assert.ok(lowStockHtml.includes('Out of stock'));

const subHtml = renderSubscriptionConfirmedEmail({
      shopName: 'Northgate Mobiles',
      ownerFirstName: 'Imran',
      currency: 'GBP',
      planName: 'imoscan Pro',
      planSummary: '1 shop · unlimited staff · billed monthly',
      priceFormatted: '£46.80',
      billingCycleLabel: '/ month incl. VAT',
      features: ['Unlimited inventory items', 'Daily, weekly and monthly reports'],
      subscriptionCode: 'SUB-20481',
      startDateLabel: '3 Dec 2026',
      trialLabel: '30 days, ends 1 Jan 2027',
      trialEndDateLabel: '1 Jan 2027',
      firstPaymentLabel: '£46.80 on 2 Jan 2027',
      paymentMethodLabel: 'Direct Debit ••••4821',
      billingEmail: 'imran@northgatemobiles.co.uk',
      preheader: 'Subscription active',
      links,
});
assert.ok(subHtml.includes('Welcome to imoscan, Imran'));
assert.ok(subHtml.includes('SUB-20481'));

const ddHtml = renderUpcomingDirectDebitEmail({
      shopName: 'Northgate Mobiles',
      currency: 'GBP',
      amountFormatted: '£46.80',
      collectionDateLong: 'Friday 4 December',
      collectionDateShort: 'Fri 4 Dec',
      planLabel: 'imoscan Pro, monthly',
      periodLabel: '4 Dec 2026 – 3 Jan 2027',
      subtotalFormatted: '£39.00',
      vatRatePct: 20,
      vatFormatted: '£7.80',
      fromAccountLabel: 'Northgate Mobiles Ltd ••••4821',
      reference: 'IMOSCAN-SUB20481',
      preheader: 'Upcoming Direct Debit',
      links,
});
assert.ok(ddHtml.includes('Your Direct Debit is due tomorrow'));
assert.ok(ddHtml.includes('Direct Debit Guarantee'));

console.log('ALL_REPORT_EMAIL_VERIFICATIONS_PASSED');
