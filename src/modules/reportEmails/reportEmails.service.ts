import { Types } from 'mongoose';
import config from '../../config/config';
import AppError from '../../errors/AppError';
import { StatusCodes } from 'http-status-codes';
import sendEmail from '../../utils/sendEmail';
import { Shop } from '../shop/shop.model';
import { ensureDefaultShop, getShopkeeperId, resolveShopId } from '../shop/shop.utils';
import { IShopSubscription, ShopSubscription } from '../subscription/shopSubscription.model';
import { User } from '../user/user.model';
import {
      buildDailyReportData,
      buildLowStockEmailData,
      buildMonthlyReportData,
      buildSubscriptionConfirmedData,
      buildUpcomingDirectDebitData,
      buildWeeklyReportData,
      verifyUnsubscribeToken,
} from './reportData.service';
import {
      EmailDispatchLog,
      ShopEventSetting,
      TEmailTemplateType,
} from './reportEmails.models';
import { renderDailyReportEmail } from './templates/dailyReport.template';
import { renderLowStockAlertEmail } from './templates/lowStockAlert.template';
import { renderMonthlyReportEmail } from './templates/monthlyReport.template';
import { renderSubscriptionConfirmedEmail } from './templates/subscriptionConfirmed.template';
import { renderUpcomingDirectDebitEmail } from './templates/upcomingDirectDebit.template';
import { renderWeeklyReportEmail } from './templates/weeklyReport.template';
import { escapeHtml, getZonedDateParts } from './timezone.utils';
import { listShopCalendarEvents } from './eventCalendar.service';

const getShopRecipientEmail = async (shop: any): Promise<string | null> => {
      if (shop?.storeSupport?.email) {
            // Prefer owner account email unless overridden; fall back cleanly
      }
      const owner = await User.findById(shop.shopkeeperId).select('email firstName lastName').lean();
      return owner?.email || shop?.storeSupport?.email || null;
};

const isPreferenceEnabled = (shop: any, type: TEmailTemplateType): boolean => {
      const prefs = shop?.emailPreferences || {};
      switch (type) {
            case 'daily':
                  return prefs.dailyReport !== false;
            case 'weekly':
                  return prefs.weeklyReport !== false;
            case 'monthly':
                  return prefs.monthlyReport !== false;
            case 'low_stock':
                  return prefs.lowStockAlert !== false;
            case 'subscription_confirmed':
                  return prefs.subscriptionConfirmed !== false;
            case 'upcoming_direct_debit':
                  return prefs.upcomingDirectDebit !== false;
      }
};

const dispatchIdempotentEmail = async (params: {
      shop: any;
      templateType: TEmailTemplateType;
      periodKey: string;
      subject: string;
      html: string;
      recipientEmail?: string;
      force?: boolean;
}): Promise<{ sent: boolean; skipped?: boolean; reason?: string; messageId?: string }> => {
      const { shop, templateType, periodKey, subject, html, force } = params;
      const shopId = new Types.ObjectId(String(shop._id));
      const shopkeeperId = new Types.ObjectId(String(shop.shopkeeperId));

      if (!force && !isPreferenceEnabled(shop, templateType)) {
            return { sent: false, skipped: true, reason: 'Email preference disabled' };
      }

      if (!force) {
            const alreadySent = await EmailDispatchLog.findOne({ shopId, templateType, periodKey, status: 'sent' }).lean();
            if (alreadySent) {
                  return { sent: false, skipped: true, reason: 'Already dispatched for period' };
            }
      }

      const to = params.recipientEmail || (await getShopRecipientEmail(shop));
      if (!to) {
            return { sent: false, skipped: true, reason: 'No recipient email found' };
      }

      const result = await sendEmail({
            to,
            subject,
            html,
            fromName: 'imoscan',
            fromEmail: config.email.reportsFromAddress || 'reports@imoscan.com',
      });

      await EmailDispatchLog.findOneAndUpdate(
            { shopId, templateType, periodKey },
            {
                  $set: {
                        shopId,
                        shopkeeperId,
                        templateType,
                        periodKey,
                        recipientEmail: to,
                        subject,
                        status: result.success ? 'sent' : 'failed',
                        messageId: result.messageId || '',
                        error: result.error || '',
                        sentAt: new Date(),
                  },
            },
            { upsert: true }
      );

      if (!result.success) {
            return { sent: false, reason: result.error || 'Email delivery failed' };
      }
      return { sent: true, messageId: result.messageId };
};

export const sendDailyReportForShop = async (shop: any, options?: { dateKey?: string; force?: boolean; recipientEmail?: string }) => {
      const now = new Date();
      const dateKey = options?.dateKey || getZonedDateParts(now, shop?.timezone).dateKey;
      const data = await buildDailyReportData(shop, dateKey, now);
      const html = renderDailyReportEmail(data);
      const subject = `Daily report · ${data.shortDateLabel} — ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'daily',
            periodKey: dateKey,
            subject,
            html,
            recipientEmail: options?.recipientEmail,
            force: options?.force,
      });
};

export const sendWeeklyReportForShop = async (shop: any, options?: { dateKey?: string; force?: boolean; recipientEmail?: string }) => {
      const now = new Date();
      const dateKey = options?.dateKey || getZonedDateParts(now, shop?.timezone).dateKey;
      const data = await buildWeeklyReportData(shop, dateKey, now);
      const html = renderWeeklyReportEmail(data);
      const subject = `Weekly report · ${data.rangeLabel} — ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'weekly',
            periodKey: `week:${dateKey}`,
            subject,
            html,
            recipientEmail: options?.recipientEmail,
            force: options?.force,
      });
};

export const sendMonthlyReportForShop = async (shop: any, options?: { monthKey?: string; force?: boolean; recipientEmail?: string }) => {
      const now = new Date();
      const data = await buildMonthlyReportData(shop, options?.monthKey, now);
      const periodKey = options?.monthKey || data.monthLabel.replace(/\s+/g, '-').toLowerCase();
      const html = renderMonthlyReportEmail(data);
      const subject = `Monthly report · ${data.monthLabel} — ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'monthly',
            periodKey: `month:${periodKey}`,
            subject,
            html,
            recipientEmail: options?.recipientEmail,
            force: options?.force,
      });
};

export const sendLowStockAlertForShop = async (shop: any, options?: { force?: boolean; recipientEmail?: string }) => {
      const now = new Date();
      const { dateKey } = getZonedDateParts(now, shop?.timezone);
      const data = await buildLowStockEmailData(shop, now);
      if (!options?.force && data.totalCount === 0) {
            return { sent: false, skipped: true, reason: 'No low stock items' };
      }
      const html = renderLowStockAlertEmail(data);
      const subject = `${data.totalCount} items need restocking at ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'low_stock',
            periodKey: `low_stock:${dateKey}`,
            subject,
            html,
            recipientEmail: options?.recipientEmail,
            force: options?.force,
      });
};

export const sendSubscriptionConfirmedForShop = async (
      shop: any,
      sub: IShopSubscription,
      options?: { force?: boolean; recipientEmail?: string }
) => {
      const owner = await User.findById(shop.shopkeeperId).lean();
      const data = await buildSubscriptionConfirmedData(shop, sub, owner);
      const html = renderSubscriptionConfirmedEmail(data);
      const subject = `Subscription confirmed — ${data.planName} for ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'subscription_confirmed',
            periodKey: `sub:${sub.subscriptionCode}`,
            subject,
            html,
            recipientEmail: options?.recipientEmail || sub.billingEmail || owner?.email,
            force: options?.force,
      });
};

export const sendUpcomingDirectDebitForShop = async (
      shop: any,
      sub: IShopSubscription,
      options?: { force?: boolean; recipientEmail?: string }
) => {
      const data = buildUpcomingDirectDebitData(shop, sub);
      const collectKey = sub.nextCollectionDate
            ? new Date(sub.nextCollectionDate).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10);
      const html = renderUpcomingDirectDebitEmail(data);
      const subject = `Upcoming Direct Debit · ${data.amountFormatted} due tomorrow — ${data.shopName}`;
      return await dispatchIdempotentEmail({
            shop,
            templateType: 'upcoming_direct_debit',
            periodKey: `dd:${sub.subscriptionCode}:${collectKey}`,
            subject,
            html,
            recipientEmail: options?.recipientEmail || sub.billingEmail || undefined,
            force: options?.force,
      });
};

export const renderEmailPreviewHtml = async (
      user: any,
      type: TEmailTemplateType,
      query: { shopId?: string; dateKey?: string; monthKey?: string }
): Promise<string> => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, query.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;
      const shop = await Shop.findById(resolvedShopId).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);

      const now = new Date();
      switch (type) {
            case 'daily':
                  return renderDailyReportEmail(await buildDailyReportData(shop, query.dateKey, now));
            case 'weekly':
                  return renderWeeklyReportEmail(await buildWeeklyReportData(shop, query.dateKey, now));
            case 'monthly':
                  return renderMonthlyReportEmail(await buildMonthlyReportData(shop, query.monthKey, now));
            case 'low_stock':
                  return renderLowStockAlertEmail(await buildLowStockEmailData(shop, now));
            case 'subscription_confirmed': {
                  const sub =
                        (await ShopSubscription.findOne({ shopkeeperId }).sort({ createdAt: -1 }).lean()) ||
                        ({
                              shopkeeperId,
                              shopId: shop._id,
                              subscriptionCode: 'SUB-PREVIEW',
                              planName: 'imoscan Pro',
                              billingCycle: 'monthly',
                              shopSlots: 1,
                              status: 'trialing',
                              currency: shop.currency || 'GBP',
                              subtotal: 39,
                              vatRate: 0.2,
                              vatAmount: 7.8,
                              totalAmount: 46.8,
                              startDate: now,
                              trialDays: 30,
                              trialEndsAt: new Date(now.getTime() + 30 * 86400000),
                              nextBillingDate: new Date(now.getTime() + 31 * 86400000),
                              paymentMethod: 'Direct Debit',
                              isDirectDebit: true,
                              accountLastFour: '4821',
                              billingEmail: user.email,
                        } as IShopSubscription);
                  return renderSubscriptionConfirmedEmail(await buildSubscriptionConfirmedData(shop, sub, user));
            }
            case 'upcoming_direct_debit': {
                  const sub =
                        (await ShopSubscription.findOne({ shopkeeperId, isDirectDebit: true }).sort({ createdAt: -1 }).lean()) ||
                        ({
                              shopkeeperId,
                              shopId: shop._id,
                              subscriptionCode: 'SUB-PREVIEW',
                              planName: 'imoscan Pro',
                              billingCycle: 'monthly',
                              shopSlots: 1,
                              status: 'active',
                              currency: shop.currency || 'GBP',
                              subtotal: 39,
                              vatRate: 0.2,
                              vatAmount: 7.8,
                              totalAmount: 46.8,
                              startDate: now,
                              trialDays: 0,
                              nextCollectionDate: new Date(now.getTime() + 86400000),
                              paymentMethod: 'Direct Debit',
                              isDirectDebit: true,
                              accountHolderName: shop.shopName,
                              accountLastFour: '4821',
                              mandateReference: 'IMOSCAN-SUBPREVIEW',
                              billingEmail: user.email,
                        } as IShopSubscription);
                  return renderUpcomingDirectDebitEmail(buildUpcomingDirectDebitData(shop, sub));
            }
      }
};

export const generateReportCsv = async (token: string, period = 'weekly'): Promise<{ filename: string; csv: string }> => {
      const verified = verifyUnsubscribeToken(token);
      if (!verified) throw new AppError('Invalid or expired download token', StatusCodes.UNAUTHORIZED);
      const shop = await Shop.findById(verified.shopId).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);

      if (period === 'monthly') {
            const data = await buildMonthlyReportData(shop);
            const lines = [
                  ['Metric', 'Value'],
                  ['Shop', data.shopName],
                  ['Period', data.monthLabel],
                  ['Total Sales', data.totalSales.toFixed(2)],
                  ['Gross Profit', data.grossProfit.toFixed(2)],
                  ['Customers Served', String(data.customersServed)],
                  ['New Customers', String(data.newCustomers)],
                  ['Business Health Score', `${data.healthScore}%`],
                  [],
                  ['Category', 'Revenue', 'Profit', 'Share %'],
                  ...data.categories.map((c) => [c.name, c.revenue.toFixed(2), c.profit.toFixed(2), `${c.sharePct}%`]),
            ];
            return {
                  filename: `imoscan-monthly-${data.monthLabel.replace(/\s+/g, '-').toLowerCase()}.csv`,
                  csv: lines.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'),
            };
      }

      const data = await buildWeeklyReportData(shop);
      const lines = [
            ['Day', 'This Week Sales', 'Last Week Sales', 'Cash', 'Card', 'Transfer', 'Customers', 'New Customers'],
            ...data.daysComparison.map((d) => [
                  d.label,
                  d.thisWeekSales.toFixed(2),
                  d.lastWeekSales.toFixed(2),
                  d.cash.toFixed(2),
                  d.card.toFixed(2),
                  d.transfer.toFixed(2),
                  String(d.customers),
                  String(d.newCustomers),
            ]),
      ];
      return {
            filename: `imoscan-weekly-${new Date().toISOString().slice(0, 10)}.csv`,
            csv: lines.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'),
      };
};

export const generateMonthlySummaryHtmlForPrint = async (token: string): Promise<string> => {
      const verified = verifyUnsubscribeToken(token);
      if (!verified) throw new AppError('Invalid or expired download token', StatusCodes.UNAUTHORIZED);
      const shop = await Shop.findById(verified.shopId).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);
      const data = await buildMonthlyReportData(shop);
      return renderMonthlyReportEmail(data).replace('</body>', '<script>window.print && window.print();</script></body>');
};

export const updateShopPreferences = async (user: any, payload: any, shopIdParam?: string) => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, shopIdParam || payload.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;
      const update: Record<string, any> = {};

      if (payload.country) update.country = String(payload.country).trim().toUpperCase();
      if (payload.region !== undefined) update.region = String(payload.region || '').trim().toLowerCase();
      if (payload.timezone) update.timezone = String(payload.timezone).trim();
      if (payload.openingTime) update.openingTime = String(payload.openingTime).trim();
      if (payload.closingTime) update.closingTime = String(payload.closingTime).trim();

      if (payload.emailPreferences && typeof payload.emailPreferences === 'object') {
            for (const key of [
                  'dailyReport',
                  'weeklyReport',
                  'monthlyReport',
                  'lowStockAlert',
                  'subscriptionConfirmed',
                  'upcomingDirectDebit',
            ]) {
                  if (typeof payload.emailPreferences[key] === 'boolean') {
                        update[`emailPreferences.${key}`] = payload.emailPreferences[key];
                  }
            }
      }

      const shop = await Shop.findOneAndUpdate(
            { _id: resolvedShopId, shopkeeperId },
            { $set: update },
            { new: true }
      ).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);
      return shop;
};

export const getShopPreferencesAndEvents = async (user: any, shopIdParam?: string) => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, shopIdParam)) || (await ensureDefaultShop(shopkeeperId))._id;
      const shop = await Shop.findById(resolvedShopId).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);
      const events = await listShopCalendarEvents(shop);
      return {
            shopId: shop._id,
            shopName: shop.shopName,
            country: shop.country || 'GB',
            region: shop.region || 'england-and-wales',
            timezone: shop.timezone || 'Europe/London',
            openingTime: shop.openingTime || '09:00',
            closingTime: shop.closingTime || '18:00',
            emailPreferences: shop.emailPreferences || {
                  dailyReport: true,
                  weeklyReport: true,
                  monthlyReport: true,
                  lowStockAlert: true,
                  subscriptionConfirmed: true,
                  upcomingDirectDebit: true,
            },
            events,
      };
};

export const toggleOrCreateShopEvent = async (user: any, payload: any, shopIdParam?: string) => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, shopIdParam || payload.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;

      if (payload.eventId && Types.ObjectId.isValid(String(payload.eventId))) {
            const eventObjId = new Types.ObjectId(String(payload.eventId));
            return await ShopEventSetting.findOneAndUpdate(
                  { shopId: resolvedShopId, eventId: eventObjId },
                  {
                        $set: {
                              shopId: resolvedShopId,
                              shopkeeperId,
                              eventId: eventObjId,
                              name: String(payload.name || 'Event').trim(),
                              windowBeforeDays: Number(payload.windowBeforeDays) || 14,
                              enabled: payload.enabled !== false,
                        },
                  },
                  { upsert: true, new: true }
            ).lean();
      }

      if (!payload.name || !payload.startDate) {
            throw new AppError('name and startDate are required for custom events', StatusCodes.BAD_REQUEST);
      }

      return await ShopEventSetting.create({
            shopId: resolvedShopId,
            shopkeeperId,
            eventId: null,
            name: String(payload.name).trim(),
            type: 'custom',
            startDate: String(payload.startDate).trim(),
            endDate: String(payload.endDate || payload.startDate).trim(),
            windowBeforeDays: Number(payload.windowBeforeDays) || 14,
            enabled: payload.enabled !== false,
      });
};

export const renderPreferencesWebPage = async (token: string, queryPrefs?: Record<string, string>): Promise<string> => {
      const verified = verifyUnsubscribeToken(token);
      if (!verified) {
            return '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>Invalid or expired link</h2><p>Please open Settings inside the imoscan app to manage email preferences.</p></body></html>';
      }

      const shop = await Shop.findOne({ _id: verified.shopId, shopkeeperId: verified.shopkeeperId });
      if (!shop) {
            return '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>Shop not found</h2></body></html>';
      }

      let savedBanner = '';
      if (queryPrefs?.save === '1') {
            shop.emailPreferences = {
                  dailyReport: queryPrefs.dailyReport === 'on',
                  weeklyReport: queryPrefs.weeklyReport === 'on',
                  monthlyReport: queryPrefs.monthlyReport === 'on',
                  lowStockAlert: queryPrefs.lowStockAlert === 'on',
                  subscriptionConfirmed: queryPrefs.subscriptionConfirmed !== 'off',
                  upcomingDirectDebit: queryPrefs.upcomingDirectDebit !== 'off',
            };
            await shop.save();
            savedBanner = '<div style="background:#EEF7E4;color:#2F6A19;padding:12px 16px;border-radius:12px;margin-bottom:18px;font-weight:700;">Preferences saved.</div>';
      }

      const prefs: any = shop.emailPreferences || {};
      const chk = (key: string, label: string, desc: string) => `
      <label style="display:flex;align-items:flex-start;gap:12px;padding:12px 0;border-bottom:1px solid #F0F3EC;cursor:pointer;">
        <input type="checkbox" name="${key}" ${prefs[key] !== false ? 'checked' : ''} style="margin-top:4px;width:18px;height:18px;accent-color:#5E9A2C;">
        <span><strong style="color:#22432A;display:block;">${escapeHtml(label)}</strong><span style="font-size:13px;color:#566A5B;">${escapeHtml(desc)}</span></span>
      </label>`;

      return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences · ${escapeHtml(shop.shopName)}</title></head>
<body style="margin:0;background:#F2F5EE;font-family:'Segoe UI',Helvetica,Arial,sans-serif;padding:28px 14px;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;padding:28px;">
    <div style="font-size:13px;font-weight:700;color:#5E9A2C;">${escapeHtml(shop.shopName)}</div>
    <h1 style="margin:6px 0 14px 0;font-size:24px;color:#22432A;">Email preferences</h1>
    ${savedBanner}
    <form method="GET">
      <input type="hidden" name="token" value="${escapeHtml(token)}">
      <input type="hidden" name="save" value="1">
      ${chk('dailyReport', 'Daily business report', 'Sent 30 minutes after your closing time')}
      ${chk('weeklyReport', 'Weekly business report', 'Sent every Monday morning at 07:00')}
      ${chk('monthlyReport', 'Monthly business report', 'Sent on the 1st of each month at 07:00')}
      ${chk('lowStockAlert', 'Low stock alerts', 'Sent when items drop to or below reorder level')}
      <button type="submit" style="margin-top:20px;width:100%;background:#5E9A2C;color:#FFFFFF;border:0;border-radius:999px;padding:13px 20px;font-size:15px;font-weight:700;cursor:pointer;">Save preferences</button>
    </form>
  </div>
</body></html>`;
};

export const handleOneClickUnsubscribe = async (token: string, emailType?: string): Promise<string> => {
      const verified = verifyUnsubscribeToken(token);
      if (!verified) {
            return '<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;"><h2>Invalid or expired unsubscribe link</h2></body></html>';
      }

      const update: Record<string, boolean> =
            emailType === 'daily'
                  ? { 'emailPreferences.dailyReport': false }
                  : emailType === 'weekly'
                    ? { 'emailPreferences.weeklyReport': false }
                    : emailType === 'monthly'
                      ? { 'emailPreferences.monthlyReport': false }
                      : emailType === 'low_stock'
                        ? { 'emailPreferences.lowStockAlert': false }
                        : {
                                'emailPreferences.dailyReport': false,
                                'emailPreferences.weeklyReport': false,
                                'emailPreferences.monthlyReport': false,
                                'emailPreferences.lowStockAlert': false,
                          };

      const shop = await Shop.findOneAndUpdate(
            { _id: verified.shopId, shopkeeperId: verified.shopkeeperId },
            { $set: update },
            { new: true }
      ).lean();

      const apiBase = String(config.api_public_url || 'https://api.imoscan.com').replace(/\/+$/, '');
      const prefsUrl = `${apiBase}/api/v1/report-emails/preferences-page?token=${encodeURIComponent(token)}`;

      return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed</title></head>
<body style="margin:0;background:#F2F5EE;font-family:'Segoe UI',Helvetica,Arial,sans-serif;padding:28px 14px;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;padding:28px;text-align:center;">
    <h1 style="margin:0 0 10px 0;font-size:24px;color:#22432A;">You've been unsubscribed</h1>
    <p style="color:#566A5B;font-size:15px;">Report and stock alert emails for <strong>${escapeHtml(shop?.shopName || 'your shop')}</strong> have been paused.</p>
    <a href="${escapeHtml(prefsUrl)}" style="display:inline-block;margin-top:12px;color:#5E9A2C;font-weight:700;">Manage email preferences</a>
  </div>
</body></html>`;
};

export const renderQuickPurchaseOrderRedirectHtml = (token: string, itemIds?: string): string => {
      const appDeepLink = `imoscan://purchase-order/new?token=${encodeURIComponent(token)}${itemIds ? `&itemIds=${encodeURIComponent(itemIds)}` : ''}`;
      const webUrl = `${String(config.frontend_url || 'https://imoscan.com').replace(/\/+$/, '')}/shopkeeper/inventory/suppliers`;
      return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Create Purchase Order · imoscan</title></head>
<body style="margin:0;background:#F2F5EE;font-family:'Segoe UI',Helvetica,Arial,sans-serif;padding:28px 14px;">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;padding:28px;text-align:center;">
    <h1 style="margin:0 0 10px 0;font-size:22px;color:#22432A;">Opening imoscan Purchase Order…</h1>
    <p style="color:#566A5B;font-size:14px;">Tap below if the imoscan app does not open automatically.</p>
    <a href="${escapeHtml(appDeepLink)}" style="display:inline-block;margin-top:14px;background:#5E9A2C;color:#FFFFFF;border-radius:999px;padding:13px 24px;font-weight:700;text-decoration:none;">Open in imoscan app</a>
    <div style="margin-top:14px;"><a href="${escapeHtml(webUrl)}" style="color:#5E9A2C;font-size:13px;">Or open web suppliers</a></div>
  </div>
  <script>setTimeout(function(){ window.location.href = ${JSON.stringify(appDeepLink)}; }, 120);</script>
</body></html>`;
};
