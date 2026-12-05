import config from '../config/config';
import { ensureCalendarPopulated, syncEventCalendar } from '../modules/reportEmails/eventCalendar.service';
import {
      sendDailyReportForShop,
      sendLowStockAlertForShop,
      sendMonthlyReportForShop,
      sendSubscriptionConfirmedForShop,
      sendUpcomingDirectDebitForShop,
      sendWeeklyReportForShop,
} from '../modules/reportEmails/reportEmails.service';
import { getZonedDateParts, shiftDateKey } from '../modules/reportEmails/timezone.utils';
import { recordDailyInventorySnapshotForShop } from '../modules/reportEmails/upliftEngine.service';
import { Shop } from '../modules/shop/shop.model';
import { ShopSubscription } from '../modules/subscription/shopSubscription.model';

const parseTimeMinutes = (hhmm?: string, fallbackMinutes = 18 * 60): number => {
      const match = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
      if (!match) return fallbackMinutes;
      const h = Number(match[1]);
      const m = Number(match[2]);
      if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
            return fallbackMinutes;
      }
      return h * 60 + m;
};

let lastCalendarSyncMonth = '';
let isTickRunning = false;

export const runReportEmailTick = async (now = new Date()): Promise<void> => {
      if (isTickRunning) return;
      isTickRunning = true;

      try {
            const utcMonth = now.toISOString().slice(0, 7);
            if (lastCalendarSyncMonth !== utcMonth) {
                  lastCalendarSyncMonth = utcMonth;
                  await syncEventCalendar().catch((err) => {
                        console.warn('[ReportScheduler] Calendar sync warning:', err?.message || err);
                  });
            } else {
                  await ensureCalendarPopulated().catch(() => undefined);
            }

            const shops = await Shop.find({ isActive: true }).lean();
            for (const shop of shops) {
                  try {
                        const zoned = getZonedDateParts(now, shop.timezone);
                        const nowMinutes = zoned.hour * 60 + zoned.minute;
                        const closingMinutes = parseTimeMinutes(shop.closingTime, 18 * 60);
                        // Daily report sends 30 minutes after closing time (Developer Notes §8)
                        const dailySendMinutes = closingMinutes + 30;

                        // Daily inventory snapshot (once per day after closing or 18:00)
                        if (nowMinutes >= Math.min(closingMinutes, 18 * 60)) {
                              await recordDailyInventorySnapshotForShop(shop, now).catch((err) => {
                                    console.error(`[ReportScheduler] Snapshot failed for shop ${shop._id}:`, err?.message || err);
                              });
                        }

                        // Daily report: 30 minutes after closing time
                        if (nowMinutes >= dailySendMinutes) {
                              await sendDailyReportForShop(shop, { dateKey: zoned.dateKey }).catch((err) => {
                                    console.error(`[ReportScheduler] Daily report failed for shop ${shop._id}:`, err?.message || err);
                              });
                        }

                        // Weekly report: Monday at 07:00 shop local time
                        if (zoned.weekdayIndex === 1 && nowMinutes >= 7 * 60) {
                              await sendWeeklyReportForShop(shop, { dateKey: zoned.dateKey }).catch((err) => {
                                    console.error(`[ReportScheduler] Weekly report failed for shop ${shop._id}:`, err?.message || err);
                              });
                        }

                        // Monthly report: 1st of month at 07:00 shop local time
                        if (zoned.day === 1 && nowMinutes >= 7 * 60) {
                              let prevMonth = zoned.month - 1;
                              let prevYear = zoned.year;
                              if (prevMonth === 0) {
                                    prevMonth = 12;
                                    prevYear -= 1;
                              }
                              const prevMonthKey = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
                              await sendMonthlyReportForShop(shop, { monthKey: prevMonthKey }).catch((err) => {
                                    console.error(`[ReportScheduler] Monthly report failed for shop ${shop._id}:`, err?.message || err);
                              });
                        }

                        // Scheduled low stock digest at 18:00 local time
                        if (nowMinutes >= 18 * 60) {
                              await sendLowStockAlertForShop(shop).catch((err) => {
                                    console.error(`[ReportScheduler] Low stock email failed for shop ${shop._id}:`, err?.message || err);
                              });
                        }

                        // Upcoming Direct Debit reminder: 1 day before collectionDate
                        const tomorrowKey = shiftDateKey(zoned.dateKey, 1);
                        const ddSubs = await ShopSubscription.find({
                              shopkeeperId: shop.shopkeeperId,
                              isDirectDebit: true,
                              status: { $in: ['active', 'trialing'] },
                              nextCollectionDate: { $ne: null },
                        }).lean();

                        for (const sub of ddSubs) {
                              if (!sub.nextCollectionDate) continue;
                              const collectParts = getZonedDateParts(new Date(sub.nextCollectionDate), shop.timezone);
                              if (collectParts.dateKey === tomorrowKey) {
                                    await sendUpcomingDirectDebitForShop(shop, sub).catch((err) => {
                                          console.error(`[ReportScheduler] Upcoming Direct Debit email failed:`, err?.message || err);
                                    });
                              }
                        }

                        // Catch-up for any newly created active subscription whose confirmation email wasn't sent yet
                        const unconfirmedSubs = await ShopSubscription.find({
                              shopkeeperId: shop.shopkeeperId,
                              confirmationEmailSentAt: null,
                        }).lean();
                        for (const sub of unconfirmedSubs) {
                              const res = await sendSubscriptionConfirmedForShop(shop, sub).catch(() => null);
                              if (res?.sent) {
                                    await ShopSubscription.updateOne(
                                          { _id: sub._id },
                                          { $set: { confirmationEmailSentAt: new Date() } }
                                    );
                              }
                        }
                  } catch (shopErr: any) {
                        console.error(`[ReportScheduler] Error processing shop ${shop._id}:`, shopErr?.message || shopErr);
                  }
            }
      } finally {
            isTickRunning = false;
      }
};

export const startReportEmailScheduler = () => {
      if (!config.reports?.enableScheduler) {
            console.log('[ReportScheduler] Disabled by configuration.');
            return;
      }

      const intervalMs = Math.max(60 * 1000, Number(config.reports.schedulerIntervalMs || 5 * 60 * 1000));

      setTimeout(() => {
            void runReportEmailTick().catch((err) => {
                  console.error('[ReportScheduler] Initial tick failed:', err);
            });
      }, 20000);

      setInterval(() => {
            void runReportEmailTick().catch((err) => {
                  console.error('[ReportScheduler] Scheduled tick failed:', err);
            });
      }, intervalMs);

      console.log(`[ReportScheduler] Started (interval ${Math.round(intervalMs / 1000)}s).`);
};
