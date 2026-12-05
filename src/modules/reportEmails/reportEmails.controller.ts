import { StatusCodes } from 'http-status-codes';
import AppError from '../../errors/AppError';
import catchAsync from '../../utils/catchAsync';
import sendResponse from '../../utils/sendResponse';
import { Shop } from '../shop/shop.model';
import { ensureDefaultShop, getShopkeeperId, resolveShopId } from '../shop/shop.utils';
import { ShopSubscription } from '../subscription/shopSubscription.model';
import { TEmailTemplateType } from './reportEmails.models';
import {
      generateMonthlySummaryHtmlForPrint,
      generateReportCsv,
      getShopPreferencesAndEvents,
      handleOneClickUnsubscribe,
      renderEmailPreviewHtml,
      renderPreferencesWebPage,
      renderQuickPurchaseOrderRedirectHtml,
      sendDailyReportForShop,
      sendLowStockAlertForShop,
      sendMonthlyReportForShop,
      sendSubscriptionConfirmedForShop,
      sendUpcomingDirectDebitForShop,
      sendWeeklyReportForShop,
      toggleOrCreateShopEvent,
      updateShopPreferences,
} from './reportEmails.service';

const ALLOWED_TYPES: TEmailTemplateType[] = [
      'daily',
      'weekly',
      'monthly',
      'low_stock',
      'subscription_confirmed',
      'upcoming_direct_debit',
];

const previewEmail = catchAsync(async (req, res) => {
      const type = String(req.params.type || 'daily') as TEmailTemplateType;
      if (!ALLOWED_TYPES.includes(type)) {
            throw new AppError(`Invalid template type. Expected one of: ${ALLOWED_TYPES.join(', ')}`, StatusCodes.BAD_REQUEST);
      }
      const html = await renderEmailPreviewHtml(req.user, type, {
            shopId: req.query.shopId as string | undefined,
            dateKey: req.query.dateKey as string | undefined,
            monthKey: req.query.monthKey as string | undefined,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(StatusCodes.OK).send(html);
});

const sendEmailNow = catchAsync(async (req, res) => {
      const type = String(req.body?.type || req.params.type || 'daily') as TEmailTemplateType;
      if (!ALLOWED_TYPES.includes(type)) {
            throw new AppError(`Invalid template type. Expected one of: ${ALLOWED_TYPES.join(', ')}`, StatusCodes.BAD_REQUEST);
      }

      const shopkeeperId = getShopkeeperId(req.user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, req.body?.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;
      const shop = await Shop.findById(resolvedShopId).lean();
      if (!shop) throw new AppError('Shop not found', StatusCodes.NOT_FOUND);

      const force = req.body?.force !== false;
      const recipientEmail = req.body?.to ? String(req.body.to).trim() : undefined;

      let result: any;
      switch (type) {
            case 'daily':
                  result = await sendDailyReportForShop(shop, { dateKey: req.body?.dateKey, force, recipientEmail });
                  break;
            case 'weekly':
                  result = await sendWeeklyReportForShop(shop, { dateKey: req.body?.dateKey, force, recipientEmail });
                  break;
            case 'monthly':
                  result = await sendMonthlyReportForShop(shop, { monthKey: req.body?.monthKey, force, recipientEmail });
                  break;
            case 'low_stock':
                  result = await sendLowStockAlertForShop(shop, { force, recipientEmail });
                  break;
            case 'subscription_confirmed': {
                  const sub =
                        (await ShopSubscription.findOne({ shopkeeperId }).sort({ createdAt: -1 }).lean()) ||
                        ({
                              shopkeeperId,
                              shopId: shop._id,
                              subscriptionCode: 'SUB-TEST',
                              planName: 'imoscan Pro',
                              billingCycle: 'monthly',
                              shopSlots: 1,
                              status: 'trialing',
                              currency: shop.currency || 'GBP',
                              subtotal: 39,
                              vatRate: 0.2,
                              vatAmount: 7.8,
                              totalAmount: 46.8,
                              startDate: new Date(),
                              trialDays: 30,
                              trialEndsAt: new Date(Date.now() + 30 * 86400000),
                              nextBillingDate: new Date(Date.now() + 31 * 86400000),
                              paymentMethod: 'Direct Debit',
                              isDirectDebit: true,
                              accountLastFour: '4821',
                              billingEmail: recipientEmail || req.user?.email,
                        } as any);
                  result = await sendSubscriptionConfirmedForShop(shop, sub, { force, recipientEmail });
                  break;
            }
            case 'upcoming_direct_debit': {
                  const sub =
                        (await ShopSubscription.findOne({ shopkeeperId, isDirectDebit: true }).sort({ createdAt: -1 }).lean()) ||
                        ({
                              shopkeeperId,
                              shopId: shop._id,
                              subscriptionCode: 'SUB-TEST',
                              planName: 'imoscan Pro',
                              billingCycle: 'monthly',
                              shopSlots: 1,
                              status: 'active',
                              currency: shop.currency || 'GBP',
                              subtotal: 39,
                              vatRate: 0.2,
                              vatAmount: 7.8,
                              totalAmount: 46.8,
                              startDate: new Date(),
                              trialDays: 0,
                              nextCollectionDate: new Date(Date.now() + 86400000),
                              paymentMethod: 'Direct Debit',
                              isDirectDebit: true,
                              accountHolderName: shop.shopName,
                              accountLastFour: '4821',
                              mandateReference: 'IMOSCAN-SUBTEST',
                              billingEmail: recipientEmail || req.user?.email,
                        } as any);
                  result = await sendUpcomingDirectDebitForShop(shop, sub, { force, recipientEmail });
                  break;
            }
      }

      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: result?.sent ? `${type} email dispatched` : `Dispatch skipped/failed: ${result?.reason || 'unknown'}`,
            data: result,
      });
});

const getPreferences = catchAsync(async (req, res) => {
      const result = await getShopPreferencesAndEvents(req.user, req.query.shopId as string | undefined);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Report email preferences retrieved successfully',
            data: result,
      });
});

const updatePreferences = catchAsync(async (req, res) => {
      const result = await updateShopPreferences(req.user, req.body, req.query.shopId as string | undefined);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Report email preferences updated successfully',
            data: result,
      });
});

const upsertShopEvent = catchAsync(async (req, res) => {
      const result = await toggleOrCreateShopEvent(req.user, req.body, req.query.shopId as string | undefined);
      sendResponse(res, {
            statusCode: StatusCodes.OK,
            success: true,
            message: 'Shop calendar event updated successfully',
            data: result,
      });
});

const exportCsv = catchAsync(async (req, res) => {
      const token = String(req.query.token || '');
      const period = String(req.query.period || 'weekly');
      const { filename, csv } = await generateReportCsv(token, period);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(StatusCodes.OK).send(csv);
});

const exportPdfPrint = catchAsync(async (req, res) => {
      const token = String(req.query.token || '');
      const html = await generateMonthlySummaryHtmlForPrint(token);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(StatusCodes.OK).send(html);
});

const preferencesPage = catchAsync(async (req, res) => {
      const token = String(req.query.token || '');
      const html = await renderPreferencesWebPage(token, req.query as Record<string, string>);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(StatusCodes.OK).send(html);
});

const unsubscribe = catchAsync(async (req, res) => {
      const token = String(req.query.token || '');
      const emailType = req.query.type ? String(req.query.type) : undefined;
      const html = await handleOneClickUnsubscribe(token, emailType);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(StatusCodes.OK).send(html);
});

const purchaseOrderRedirect = catchAsync(async (req, res) => {
      const token = String(req.query.token || '');
      const itemIds = req.query.itemIds ? String(req.query.itemIds) : undefined;
      const html = renderQuickPurchaseOrderRedirectHtml(token, itemIds);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(StatusCodes.OK).send(html);
});

export default {
      previewEmail,
      sendEmailNow,
      getPreferences,
      updatePreferences,
      upsertShopEvent,
      exportCsv,
      exportPdfPrint,
      preferencesPage,
      unsubscribe,
      purchaseOrderRedirect,
};
