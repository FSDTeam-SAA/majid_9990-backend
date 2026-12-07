import crypto from 'crypto';
import { Types } from 'mongoose';
import config from '../../config/config';
import { Attendance } from '../attendance/attendance.model';
import { CashDay } from '../cashManagement/cashDay.model';
import { CashMovement } from '../cashManagement/cashMovement.model';
import { Category } from '../inventory/category/category.model';
import { Inventory } from '../inventory/inventory.model';
import { Invoice } from '../invoice/invoice.model';
import { LowStockAlert } from '../lowStockAlert/lowStockAlert.model';
import { IShopSubscription } from '../subscription/shopSubscription.model';
import { User } from '../user/user.model';
import { BusinessHealthSnapshot } from './reportEmails.models';
import {
      formatCompactMoney,
      formatDateKeyHuman,
      formatDateKeyLong,
      formatMoney,
      getCurrencySymbol,
      getDaysInMonth,
      getZonedDateParts,
      getZonedDayBoundsUtc,
      shiftDateKey,
} from './timezone.utils';
import { buildUpcomingEventsSection, UpcomingEventOutput } from './upliftEngine.service';

export interface EmailLinks {
      wordmarkSrc: string;
      openDashboardUrl: string;
      openFullReportUrl: string;
      inventoryUrl: string;
      calendarUrl: string;
      customersUrl: string;
      staffUrl: string;
      createPoUrl: string;
      downloadCsvUrl: string;
      downloadPdfUrl: string;
      viewInvoicesUrl: string;
      updateBankDetailsUrl: string;
      getAppUrl: string;
      emailPreferencesUrl: string;
      unsubscribeUrl: string;
      termsUrl: string;
}

export const createUnsubscribeToken = (shopId: string, shopkeeperId: string): string => {
      const secret = String(config.JWT_SECRET || 'imoscan-report-secret');
      const payload = `${shopId}.${shopkeeperId}`;
      const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex').slice(0, 24);
      return Buffer.from(`${payload}.${sig}`).toString('base64url');
};

export const verifyUnsubscribeToken = (token: string): { shopId: string; shopkeeperId: string } | null => {
      try {
            const decoded = Buffer.from(token, 'base64url').toString('utf8');
            const [shopId, shopkeeperId, sig] = decoded.split('.');
            if (!shopId || !shopkeeperId || !sig) return null;
            const secret = String(config.JWT_SECRET || 'imoscan-report-secret');
            const expected = crypto
                  .createHmac('sha256', secret)
                  .update(`${shopId}.${shopkeeperId}`)
                  .digest('hex')
                  .slice(0, 24);
            if (sig !== expected) return null;
            return { shopId, shopkeeperId };
      } catch {
            return null;
      }
};

export const buildEmailLinks = (shop: any, extra?: { itemIds?: string[]; period?: string }): EmailLinks => {
      const apiBase = String(config.api_public_url || 'https://api.imoscan.com').replace(/\/+$/, '');
      const webBase = String(config.frontend_url || 'https://imoscan.com').replace(/\/+$/, '');
      const shopId = String(shop?._id || '');
      const shopkeeperId = String(shop?.shopkeeperId || '');
      const token = createUnsubscribeToken(shopId, shopkeeperId);
      const wordmarkSrc = config.wordmark_src || `${apiBase}/assets/imoscan-wordmark.png`;
      const itemQuery = extra?.itemIds?.length ? `&itemIds=${encodeURIComponent(extra.itemIds.join(','))}` : '';

      return {
            wordmarkSrc,
            openDashboardUrl: `${webBase}/shopkeeper/dashboard`,
            openFullReportUrl: `${webBase}/shopkeeper/dashboard?shopId=${encodeURIComponent(shopId)}`,
            inventoryUrl: `${webBase}/shopkeeper/inventory`,
            calendarUrl: `${webBase}/shopkeeper/settings/my-shop`,
            customersUrl: `${webBase}/shopkeeper/customer`,
            staffUrl: `${webBase}/shopkeeper/staff`,
            createPoUrl: `${apiBase}/api/v1/report-emails/purchase-order-redirect?token=${encodeURIComponent(token)}${itemQuery}`,
            downloadCsvUrl: `${apiBase}/api/v1/report-emails/export/csv?token=${encodeURIComponent(token)}&period=${encodeURIComponent(extra?.period || 'weekly')}`,
            downloadPdfUrl: `${apiBase}/api/v1/report-emails/export/pdf?token=${encodeURIComponent(token)}&period=${encodeURIComponent(extra?.period || 'monthly')}`,
            viewInvoicesUrl: `${webBase}/shopkeeper/payment/history`,
            updateBankDetailsUrl: `${webBase}/shopkeeper/settings/payment-setup`,
            getAppUrl: `${webBase}`,
            emailPreferencesUrl: `${apiBase}/api/v1/report-emails/preferences-page?token=${encodeURIComponent(token)}`,
            unsubscribeUrl: `${apiBase}/api/v1/report-emails/unsubscribe?token=${encodeURIComponent(token)}`,
            termsUrl: `${webBase}/about`,
      };
};

const getShopInvoiceScope = (shop: any): Record<string, any> => {
      const shopkeeperId = new Types.ObjectId(String(shop.shopkeeperId));
      const shopId = new Types.ObjectId(String(shop._id));
      if (shop.isDefault) {
            return {
                  shopkeeperId,
                  isDraft: { $ne: true },
                  $or: [{ shopId }, { shopId: null }, { shopId: { $exists: false } }],
            };
      }
      return { shopkeeperId, shopId, isDraft: { $ne: true } };
};

const getShopInventoryScope = (shop: any): Record<string, any> => {
      const userId = new Types.ObjectId(String(shop.shopkeeperId));
      const storeId = new Types.ObjectId(String(shop._id));
      if (shop.isDefault) {
            return {
                  userId,
                  status: { $ne: 'draft' },
                  type: { $ne: 'sold' },
                  $or: [{ storeId }, { storeId: null }, { storeId: { $exists: false } }],
            };
      }
      return { userId, storeId, status: { $ne: 'draft' }, type: { $ne: 'sold' } };
};

const isPurchaseType = (type?: string): boolean => {
      const t = String(type || '').trim().toLowerCase();
      return t === 'purchase' || t === 'purchase invoice' || t === 'trade-in';
};

const isRefundType = (type?: string): boolean => {
      return String(type || '').trim().toLowerCase().includes('refund');
};

const clampScore = (v: number): number => Math.max(0, Math.min(100, Math.round(v)));

export const computeBusinessHealthScore = (params: {
      salesVsNormalPct: number;
      profitMarginPct: number;
      usualMarginPct: number;
      stockAvailabilityPct: number;
      refundRatePct: number;
      owedPct: number;
}): { score: number; rating: 'Healthy' | 'Okay' | 'Needs attention' } => {
      // 1. Sales vs normal (30%): 100 pts >= 110%, 0 pts <= 60%
      const salesFactor = clampScore(((params.salesVsNormalPct - 60) / (110 - 60)) * 100);
      // 2. Profit margin vs usual (25%): 100 pts at or above usual, 0 pts at 10 pts below usual
      const marginDiff = params.profitMarginPct - (params.usualMarginPct - 10);
      const marginFactor = clampScore((marginDiff / 10) * 100);
      // 3. Stock availability (20%): 100 pts at 100%, 0 pts <= 70%
      const stockFactor = clampScore(((params.stockAvailabilityPct - 70) / (100 - 70)) * 100);
      // 4. Refunds % of sales (10%): 100 pts <= 1%, 0 pts >= 8%
      const refundFactor = clampScore(((8 - params.refundRatePct) / (8 - 1)) * 100);
      // 5. Money owed % of sales (15%): 100 pts at 0%, 0 pts >= 20%
      const owedFactor = clampScore(((20 - params.owedPct) / 20) * 100);

      const score = clampScore(
            salesFactor * 0.3 +
                  marginFactor * 0.25 +
                  stockFactor * 0.2 +
                  refundFactor * 0.1 +
                  owedFactor * 0.15
      );
      const rating: 'Healthy' | 'Okay' | 'Needs attention' =
            score >= 75 ? 'Healthy' : score >= 50 ? 'Okay' : 'Needs attention';

      return { score, rating };
};

export interface PeriodMetricsResult {
      totalSales: number;
      salesCount: number;
      refundsTotal: number;
      refundCount: number;
      moneyKept: number;
      grossProfit: number;
      profitMarginPct: number;
      cardTotal: number;
      cardCount: number;
      cashTotal: number;
      cashCount: number;
      transferTotal: number;
      transferCount: number;
      dueTotal: number;
      dueCustomersCount: number;
      customersServed: number;
      newCustomers: number;
      returningCustomers: number;
      itemsSold: number;
      byHour: Map<number, number>;
      byDateKey: Map<string, { sales: number; cash: number; card: number; transfer: number; customers: number; newCustomers: number; returningCustomers: number }>;
      byCategory: Array<{ name: string; subtitle: string; units: number; revenue: number; profit: number; sharePct: number }>;
      bySku: Map<string, { inventoryId?: string; name: string; sku: string; units: number; revenue: number }>;
      staffSet: Set<string>;
}

const computePeriodMetrics = async (
      shop: any,
      startKey: string,
      endKey: string
): Promise<PeriodMetricsResult> => {
      const { startUtc } = getZonedDayBoundsUtc(startKey, shop?.timezone);
      const { endUtc } = getZonedDayBoundsUtc(endKey, shop?.timezone);
      const scope = getShopInvoiceScope(shop);

      const invoices = await Invoice.find({
            ...scope,
            createdAt: { $gte: startUtc, $lte: endUtc },
      })
            .select(
                  'type totalAmount amountPaid dueAmount paymentMethod paymentStatus paymentDetails payoutDetails customerInfo lineItems itemsIds createdAt'
            )
            .lean();

      const itemIds = new Set<string>();
      const customerIds = new Set<string>();
      for (const inv of invoices) {
            if (isPurchaseType(inv.type)) continue;
            if (inv.customerInfo) customerIds.add(String(inv.customerInfo));
            for (const l of inv.lineItems || []) {
                  if (l?.itemId) itemIds.add(String(l.itemId));
            }
            for (const id of inv.itemsIds || []) {
                  if (id) itemIds.add(String(id));
            }
      }

      const [invDocs, categories, firstPriorByCustomer] = await Promise.all([
            itemIds.size
                  ? Inventory.find({
                          _id: {
                                $in: Array.from(itemIds)
                                      .filter((id) => Types.ObjectId.isValid(id))
                                      .map((id) => new Types.ObjectId(id)),
                          },
                    })
                          .select('itemName sku categoryId purchasePrice expectedPrice salePrice variants')
                          .lean()
                  : [],
            Category.find({ shopkeeperId: shop.shopkeeperId }).select('_id name').lean(),
            customerIds.size
                  ? Invoice.aggregate([
                          {
                                $match: {
                                      ...scope,
                                      customerInfo: { $in: Array.from(customerIds).map((id) => new Types.ObjectId(id)) },
                                      createdAt: { $lt: startUtc },
                                },
                          },
                          { $group: { _id: '$customerInfo' } },
                    ])
                  : [],
      ]);

      const invMap = new Map(invDocs.map((d: any) => [String(d._id), d]));
      const catMap = new Map(categories.map((c: any) => [String(c._id), c.name]));
      const returningCustomerIdSet = new Set(firstPriorByCustomer.map((r: any) => String(r._id)));
      const seenCustomersInPeriod = new Set<string>();

      let totalSales = 0;
      let salesCount = 0;
      let refundsTotal = 0;
      let refundCount = 0;
      let totalCOGS = 0;
      let cardTotal = 0;
      let cardCount = 0;
      let cashTotal = 0;
      let cashCount = 0;
      let transferTotal = 0;
      let transferCount = 0;
      let dueTotal = 0;
      const dueCustomerKeys = new Set<string>();
      let walkInCount = 0;
      let itemsSold = 0;

      const byHour = new Map<number, number>();
      const byDateKey = new Map<
            string,
            { sales: number; cash: number; card: number; transfer: number; customers: number; newCustomers: number; returningCustomers: number }
      >();
      const catAgg = new Map<string, { name: string; subtitle: string; units: number; revenue: number; profit: number }>();
      const bySku = new Map<string, { inventoryId?: string; name: string; sku: string; units: number; revenue: number }>();

      for (const inv of invoices) {
            if (isPurchaseType(inv.type)) continue;
            const amount = Math.max(0, Number(inv.totalAmount) || 0);
            const parts = getZonedDateParts(new Date((inv as any).createdAt || Date.now()), shop?.timezone);

            if (isRefundType(inv.type)) {
                  refundsTotal += amount;
                  refundCount++;
                  continue;
            }

            salesCount++;
            totalSales += amount;
            byHour.set(parts.hour, (byHour.get(parts.hour) || 0) + amount);

            const dayEntry = byDateKey.get(parts.dateKey) || {
                  sales: 0,
                  cash: 0,
                  card: 0,
                  transfer: 0,
                  customers: 0,
                  newCustomers: 0,
                  returningCustomers: 0,
            };
            dayEntry.sales += amount;

            // Payment method split
            const paidAmount =
                  inv.amountPaid !== null && inv.amountPaid !== undefined
                        ? Math.max(0, Number(inv.amountPaid))
                        : Math.max(0, amount - (Number(inv.dueAmount) || 0));
            const method = String(inv.paymentMethod || '').trim().toLowerCase();
            if (method.includes('cash')) {
                  cashTotal += paidAmount;
                  cashCount++;
                  dayEntry.cash += paidAmount;
            } else if (method.includes('transfer') || method.includes('bank')) {
                  transferTotal += paidAmount;
                  transferCount++;
                  dayEntry.transfer += paidAmount;
            } else {
                  cardTotal += paidAmount;
                  cardCount++;
                  dayEntry.card += paidAmount;
            }

            const dueAmt = Math.max(0, Number(inv.dueAmount) || 0);
            if (dueAmt > 0 || inv.paymentStatus === 'due' || inv.paymentStatus === 'partial') {
                  dueTotal += dueAmt;
                  dueCustomerKeys.add(inv.customerInfo ? String(inv.customerInfo) : `inv:${String(inv._id)}`);
            }

            // Customers
            if (inv.customerInfo) {
                  const cid = String(inv.customerInfo);
                  if (!seenCustomersInPeriod.has(cid)) {
                        seenCustomersInPeriod.add(cid);
                        dayEntry.customers++;
                        if (returningCustomerIdSet.has(cid)) dayEntry.returningCustomers++;
                        else dayEntry.newCustomers++;
                  }
            } else {
                  walkInCount++;
                  dayEntry.customers++;
                  dayEntry.returningCustomers++;
            }

            byDateKey.set(parts.dateKey, dayEntry);

            // Line items & COGS
            let invCost = 0;
            if (Array.isArray(inv.lineItems) && inv.lineItems.length > 0) {
                  const totalUnits = inv.lineItems.reduce((s: number, l: any) => s + Math.max(1, Number(l?.quantity) || 1), 0);
                  for (const line of inv.lineItems) {
                        const qty = Math.max(1, Number(line?.quantity) || 1);
                        itemsSold += qty;
                        const item = line?.itemId ? invMap.get(String(line.itemId)) : undefined;
                        let unitCost = Number(item?.purchasePrice) || 0;
                        if (line?.variantId && Array.isArray(item?.variants)) {
                              const variant = item.variants.find((v: any) => String(v._id) === String(line.variantId));
                              if (variant?.purchasePrice !== undefined) unitCost = Number(variant.purchasePrice) || 0;
                        }
                        const unitPrice =
                              Number(item?.expectedPrice ?? item?.salePrice) ||
                              (totalUnits > 0 ? amount / totalUnits : 0);
                        const lineRev = unitPrice * qty;
                        if (unitCost === 0 && lineRev > 0) {
                              unitCost = String(inv.type || '').toLowerCase().includes('repair')
                                    ? unitPrice * 0.2
                                    : unitPrice * 0.7;
                        }
                        const lineCost = Math.min(unitCost * qty, lineRev * 0.95);
                        invCost += lineCost;

                        const catId = item?.categoryId ? String(item.categoryId) : 'other';
                        const catName =
                              String(inv.type || '').toLowerCase().includes('repair')
                                    ? 'Repairs'
                                    : catMap.get(catId) || 'Other';
                        const prevCat = catAgg.get(catName) || {
                              name: catName,
                              subtitle: catName === 'Repairs' ? 'Screens & batteries' : catName,
                              units: 0,
                              revenue: 0,
                              profit: 0,
                        };
                        prevCat.units += qty;
                        prevCat.revenue += lineRev;
                        prevCat.profit += Math.max(0, lineRev - lineCost);
                        catAgg.set(catName, prevCat);

                        const skuKey = line?.itemId ? String(line.itemId) : String(line?.name || 'item');
                        const prevSku = bySku.get(skuKey) || {
                              inventoryId: line?.itemId ? String(line.itemId) : undefined,
                              name: String(line?.name || item?.itemName || 'Item'),
                              sku: String(item?.sku || line?.upcEan || ''),
                              units: 0,
                              revenue: 0,
                        };
                        prevSku.units += qty;
                        prevSku.revenue += lineRev;
                        bySku.set(skuKey, prevSku);
                  }
            } else {
                  const isRepair = String(inv.type || '').toLowerCase().includes('repair');
                  const fallbackUnits = Array.isArray(inv.itemsIds) && inv.itemsIds.length > 0 ? inv.itemsIds.length : 1;
                  itemsSold += fallbackUnits;
                  invCost = amount * (isRepair ? 0.2 : 0.7);
                  const catName = isRepair ? 'Repairs' : 'General sales';
                  const prevCat = catAgg.get(catName) || {
                        name: catName,
                        subtitle: isRepair ? 'Screens & batteries' : 'POS sales',
                        units: 0,
                        revenue: 0,
                        profit: 0,
                  };
                  prevCat.units += fallbackUnits;
                  prevCat.revenue += amount;
                  prevCat.profit += Math.max(0, amount - invCost);
                  catAgg.set(catName, prevCat);
            }

            totalCOGS += invCost;
      }

      const newCustomers = Array.from(seenCustomersInPeriod).filter((id) => !returningCustomerIdSet.has(id)).length;
      const returningCustomers = seenCustomersInPeriod.size - newCustomers + walkInCount;
      const customersServed = seenCustomersInPeriod.size + walkInCount;
      const moneyKept = Math.max(0, totalSales - refundsTotal);
      const grossProfit = Math.max(0, totalSales - totalCOGS);
      const profitMarginPct = totalSales > 0 ? (grossProfit / totalSales) * 100 : 0;

      const byCategory = Array.from(catAgg.values())
            .sort((a, b) => b.revenue - a.revenue)
            .map((c) => ({
                  ...c,
                  sharePct: totalSales > 0 ? Math.round((c.revenue / totalSales) * 100) : 0,
            }));

      return {
            totalSales,
            salesCount,
            refundsTotal,
            refundCount,
            moneyKept,
            grossProfit,
            profitMarginPct,
            cardTotal,
            cardCount,
            cashTotal,
            cashCount,
            transferTotal,
            transferCount,
            dueTotal,
            dueCustomersCount: dueCustomerKeys.size,
            customersServed,
            newCustomers,
            returningCustomers,
            itemsSold,
            byHour,
            byDateKey,
            byCategory,
            bySku,
            staffSet: new Set<string>(),
      };
};

const getStockHealthSummary = async (shop: any) => {
      const invScope = getShopInventoryScope(shop);
      const alertCfg = await LowStockAlert.findOne({ shopkeeperId: shop.shopkeeperId }).lean();
      const globalMin = Number(alertCfg?.minimumStock) || 0;

      const items = await Inventory.find(invScope)
            .select('_id itemName sku categoryId quantity minStockLevel purchasePrice expectedPrice salePrice updatedAt')
            .lean();

      const categories = await Category.find({ shopkeeperId: shop.shopkeeperId }).select('_id name').lean();
      const catMap = new Map(categories.map((c: any) => [String(c._id), c.name]));

      const outOfStock: any[] = [];
      const runningLow: any[] = [];
      let totalActive = 0;
      let inStockCount = 0;

      for (const item of items) {
            totalActive++;
            const qty = Math.max(0, Number(item.quantity) || 0);
            const reorderAt = Math.max(0, Number(item.minStockLevel) || globalMin);
            const catName = item.categoryId ? catMap.get(String(item.categoryId)) || 'General' : 'General';
            const entry = {
                  inventoryId: String(item._id),
                  itemName: item.itemName,
                  sku: item.sku || '',
                  categoryName: catName,
                  quantity: qty,
                  reorderAt,
                  unitPrice: Number(item.expectedPrice ?? item.salePrice ?? item.purchasePrice ?? 0),
                  unitCost: Number(item.purchasePrice ?? 0),
                  updatedAt: (item as any).updatedAt,
            };

            if (qty > 0) inStockCount++;
            if (qty <= 0) {
                  outOfStock.push(entry);
            } else if (reorderAt > 0 && qty <= reorderAt) {
                  runningLow.push(entry);
            }
      }

      const stockAvailabilityPct = totalActive > 0 ? (inStockCount / totalActive) * 100 : 100;
      return { outOfStock, runningLow, totalActive, stockAvailabilityPct };
};

const getStaffBreakdown = async (shop: any, startKey: string, endKey: string) => {
      const { startUtc } = getZonedDayBoundsUtc(startKey, shop?.timezone);
      const { endUtc } = getZonedDayBoundsUtc(endKey, shop?.timezone);
      const shopId = new Types.ObjectId(String(shop._id));

      const attendances = await Attendance.find({
            shopId,
            date: { $gte: startUtc, $lte: endUtc },
      })
            .populate('staffId', 'firstName lastName jobRole')
            .lean();

      const staffMap = new Map<string, { name: string; role: string; shiftLabel: string; salesCount: number; takings: number }>();
      for (const att of attendances as any[]) {
            const st = att.staffId;
            if (!st) continue;
            const id = String(st._id);
            const name = [st.firstName, st.lastName].filter(Boolean).join(' ').trim() || 'Staff';
            if (!staffMap.has(id)) {
                  staffMap.set(id, {
                        name,
                        role: st.jobRole || 'Staff',
                        shiftLabel: `${att.scheduledStart || '09:00'}–${att.scheduledEnd || '18:00'}`,
                        salesCount: 0,
                        takings: 0,
                  });
            }
      }

      return Array.from(staffMap.values());
};

export interface DailyReportPayload {
      shopName: string;
      currency: string;
      dateLabel: string;
      shortDateLabel: string;
      weekdayLong: string;
      preheader: string;
      totalSales: number;
      salesGrowthPct: number;
      salesDiffAmount: number;
      customersServed: number;
      newCustomers: number;
      returningCustomers: number;
      itemsSold: number;
      salesCount: number;
      staffWorkingCount: number;
      healthScore: number;
      healthRating: 'Healthy' | 'Okay' | 'Needs attention';
      healthBreakdown: {
            salesVsNormalPct: number;
            salesDiffText: string;
            profitMarginPct: number;
            usualMarginPct: number;
            stockAvailabilityPct: number;
            lowItemsCount: number;
            refundRatePct: number;
            refundCount: number;
            dueTotal: number;
            dueCustomersCount: number;
      };
      payments: {
            cardTotal: number;
            cardCount: number;
            cashTotal: number;
            cashCount: number;
            cashShortfall: number;
            transferTotal: number;
            transferCount: number;
            dueTotal: number;
            dueCustomersCount: number;
            refundsTotal: number;
            refundCount: number;
            moneyKept: number;
            cardPct: number;
            cashPct: number;
      };
      categories: Array<{ name: string; subtitle: string; units: number; sharePct: number }>;
      trending: Array<{ name: string; note: string; changePct: number; units: number }>;
      upcoming: UpcomingEventOutput[];
      hourlySales: Array<{ hourLabel: string; amount: number; pctOfMax: number; isPeak: boolean }>;
      peakHourText: string;
      staffList: Array<{ initials: string; name: string; role: string; shiftLabel: string; salesCount: number; takings: number }>;
      highlights: string[];
      links: EmailLinks;
}

const resolveReportCurrency = (shop?: any): string => {
      const raw = String(shop?.currency || '').trim().toUpperCase();
      if (!raw || raw === 'USD') return 'GBP';
      return raw;
};

export const buildDailyReportData = async (shop: any, targetDateKey?: string, now = new Date()): Promise<DailyReportPayload> => {
      const currency = resolveReportCurrency(shop);
      const zonedNow = getZonedDateParts(now, shop?.timezone);
      const dateKey = targetDateKey || zonedNow.dateKey;
      const dateLabel = formatDateKeyLong(dateKey);
      const shortDateLabel = formatDateKeyHuman(dateKey);
      const weekdayLong = getZonedDateParts(getZonedDayBoundsUtc(dateKey, shop?.timezone).startUtc, shop?.timezone).weekdayLong;

      const todayMetrics = await computePeriodMetrics(shop, dateKey, dateKey);

      // Compare against average of same weekday over last 4 weeks
      const past4WeekKeys = [-7, -14, -21, -28].map((d) => shiftDateKey(dateKey, d));
      const past4Metrics = await Promise.all(past4WeekKeys.map((dk) => computePeriodMetrics(shop, dk, dk)));
      const nonZeroDays = past4Metrics.filter((m) => m.totalSales > 0);
      const normalSales = nonZeroDays.length > 0
            ? nonZeroDays.reduce((s, m) => s + m.totalSales, 0) / nonZeroDays.length
            : todayMetrics.totalSales;
      const usualMarginPct = nonZeroDays.length > 0
            ? nonZeroDays.reduce((s, m) => s + m.profitMarginPct, 0) / nonZeroDays.length
            : Math.max(25, todayMetrics.profitMarginPct);

      const salesDiffAmount = todayMetrics.totalSales - normalSales;
      const salesVsNormalPct = normalSales > 0 ? Math.round((todayMetrics.totalSales / normalSales) * 100) : 100;
      const salesGrowthPct = normalSales > 0 ? parseFloat((((todayMetrics.totalSales - normalSales) / normalSales) * 100).toFixed(1)) : 0;

      const { startUtc: dayStartUtc, endUtc: dayEndUtc } = getZonedDayBoundsUtc(dateKey, shop?.timezone);
      const [stockHealth, staffRows, dayDoc, upcoming] = await Promise.all([
            getStockHealthSummary(shop),
            getStaffBreakdown(shop, dateKey, dateKey),
            CashDay.findOne({
                  shopId: new Types.ObjectId(String(shop._id)),
                  openedAt: { $lte: dayEndUtc },
            })
                  .sort({ openedAt: -1 })
                  .lean(),
            buildUpcomingEventsSection(shop, now, 21, 3),
      ]);

      const refundRatePct = todayMetrics.totalSales > 0 ? parseFloat(((todayMetrics.refundsTotal / todayMetrics.totalSales) * 100).toFixed(1)) : 0;
      const owedPct = todayMetrics.totalSales > 0 ? (todayMetrics.dueTotal / todayMetrics.totalSales) * 100 : 0;

      const health = computeBusinessHealthScore({
            salesVsNormalPct,
            profitMarginPct: todayMetrics.profitMarginPct,
            usualMarginPct,
            stockAvailabilityPct: stockHealth.stockAvailabilityPct,
            refundRatePct,
            owedPct,
      });

      await BusinessHealthSnapshot.updateOne(
            { shopId: new Types.ObjectId(String(shop._id)), dateKey },
            {
                  $set: {
                        shopId: new Types.ObjectId(String(shop._id)),
                        shopkeeperId: new Types.ObjectId(String(shop.shopkeeperId)),
                        dateKey,
                        monthKey: dateKey.slice(0, 7),
                        score: health.score,
                        rating: health.rating,
                        totalSales: todayMetrics.totalSales,
                  },
            },
            { upsert: true }
      );

      // Trending items vs 4-week same-weekday average (min 3 units)
      const skuBaseline = new Map<string, number>();
      for (const m of past4Metrics) {
            for (const [k, v] of m.bySku.entries()) {
                  skuBaseline.set(k, (skuBaseline.get(k) || 0) + v.units / Math.max(1, past4Metrics.length));
            }
      }
      const trendingRaw = Array.from(todayMetrics.bySku.entries())
            .filter(([, v]) => v.units >= 3)
            .map(([k, v]) => {
                  const base = skuBaseline.get(k) || v.units;
                  const changePct = base > 0 ? Math.round(((v.units - base) / base) * 100) : 0;
                  return {
                        name: v.name,
                        note: changePct >= 0 ? `Above normal ${weekdayLong}` : 'Selling less than usual',
                        changePct,
                        units: v.units,
                  };
            });
      const risers = trendingRaw.filter((t) => t.changePct >= 0).sort((a, b) => b.changePct - a.changePct).slice(0, 3);
      const fallers = trendingRaw.filter((t) => t.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, 1);
      const trending = [...risers, ...fallers];

      // Hourly sales (9am..7pm)
      const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
      const maxHourAmt = Math.max(1, ...hours.map((h) => todayMetrics.byHour.get(h) || 0));
      let peakHour = 12;
      let peakAmt = 0;
      for (const h of hours) {
            const amt = todayMetrics.byHour.get(h) || 0;
            if (amt > peakAmt) {
                  peakAmt = amt;
                  peakHour = h;
            }
      }
      const hourlySales = hours.map((h) => {
            const amt = todayMetrics.byHour.get(h) || 0;
            const label = h === 12 ? '12' : h > 12 ? String(h - 12) : String(h);
            return {
                  hourLabel: label,
                  amount: amt,
                  pctOfMax: Math.round((amt / maxHourAmt) * 100),
                  isPeak: h === peakHour && amt > 0,
            };
      });

      const formatHourRange = (h: number) => {
            const fmt = (hr: number) => (hr === 12 ? '12 pm' : hr > 12 ? `${hr - 12} pm` : `${hr} am`);
            return `${fmt(h)} to ${fmt(h + 1)}`;
      };

      const totalPaid = todayMetrics.cardTotal + todayMetrics.cashTotal + todayMetrics.transferTotal;
      const cardPct = totalPaid > 0 ? Math.round((todayMetrics.cardTotal / totalPaid) * 100) : 0;
      const cashPct = totalPaid > 0 ? Math.round((todayMetrics.cashTotal / totalPaid) * 100) : 0;

      const staffList = staffRows.map((s) => ({
            initials: s.name
                  .split(' ')
                  .map((p) => p[0] || '')
                  .join('')
                  .slice(0, 2)
                  .toUpperCase(),
            name: s.name,
            role: s.role,
            shiftLabel: s.shiftLabel,
            salesCount: s.salesCount,
            takings: s.takings,
      }));

      let cashShortfall = 0;
      if (dayDoc) {
            if (dayDoc.status === 'closed' && dayDoc.differencePence != null && dayDoc.differencePence < 0) {
                  cashShortfall = Math.abs(dayDoc.differencePence) / 100;
            } else {
                  const dayMovs = await CashMovement.find({
                        cashDayId: dayDoc._id,
                        type: 'count_difference',
                        createdAt: { $gte: dayStartUtc, $lte: dayEndUtc },
                  })
                        .select('amountPence')
                        .lean();
                  const netDiff = dayMovs.reduce((s, m) => s + Number(m.amountPence || 0), 0);
                  if (netDiff < 0) cashShortfall = Math.abs(netDiff) / 100;
            }
      }

      const suggestedIds = upcoming
            .flatMap((u) => u.suggestions.map((s) => s.inventoryId))
            .filter((id): id is string => Boolean(id));

      const highlights: string[] = [
            `You took <strong>${formatMoney(todayMetrics.totalSales, currency)}</strong>${salesGrowthPct !== 0 ? `, ${Math.abs(salesGrowthPct)}% ${salesGrowthPct >= 0 ? 'more' : 'less'} than a normal ${weekdayLong}` : ''}.`,
            `<strong>${todayMetrics.customersServed} customers</strong> came in and <strong>${todayMetrics.newCustomers} were new</strong>.`,
      ];
      if (trending[0]) {
            highlights.push(`<strong>${trending[0].name}</strong> led today's trend (${trending[0].units} sold).`);
      }
      if (todayMetrics.dueTotal > 0) {
            highlights.push(`<strong>${formatMoney(todayMetrics.dueTotal, currency)}</strong> is still owed by ${todayMetrics.dueCustomersCount} customer(s).`);
      }

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            currency,
            dateLabel,
            shortDateLabel,
            weekdayLong,
            preheader: `${shortDateLabel}: ${todayMetrics.customersServed} customers, ${todayMetrics.itemsSold} items sold, cash ${formatMoney(todayMetrics.cashTotal, currency, 0)}, card ${formatMoney(todayMetrics.cardTotal, currency)}, ${formatMoney(todayMetrics.dueTotal, currency, 0)} due.`,
            totalSales: todayMetrics.totalSales,
            salesGrowthPct,
            salesDiffAmount,
            customersServed: todayMetrics.customersServed,
            newCustomers: todayMetrics.newCustomers,
            returningCustomers: todayMetrics.returningCustomers,
            itemsSold: todayMetrics.itemsSold,
            salesCount: todayMetrics.salesCount,
            staffWorkingCount: Math.max(staffList.length, todayMetrics.salesCount > 0 ? 1 : 0),
            healthScore: health.score,
            healthRating: health.rating,
            healthBreakdown: {
                  salesVsNormalPct,
                  salesDiffText:
                        salesDiffAmount >= 0
                              ? `${formatMoney(salesDiffAmount, currency, 0)} more than usual`
                              : `${formatMoney(Math.abs(salesDiffAmount), currency, 0)} below usual`,
                  profitMarginPct: Math.round(todayMetrics.profitMarginPct),
                  usualMarginPct: Math.round(usualMarginPct),
                  stockAvailabilityPct: Math.round(stockHealth.stockAvailabilityPct),
                  lowItemsCount: stockHealth.outOfStock.length + stockHealth.runningLow.length,
                  refundRatePct,
                  refundCount: todayMetrics.refundCount,
                  dueTotal: todayMetrics.dueTotal,
                  dueCustomersCount: todayMetrics.dueCustomersCount,
            },
            payments: {
                  cardTotal: todayMetrics.cardTotal,
                  cardCount: todayMetrics.cardCount,
                  cashTotal: todayMetrics.cashTotal,
                  cashCount: todayMetrics.cashCount,
                  cashShortfall,
                  transferTotal: todayMetrics.transferTotal,
                  transferCount: todayMetrics.transferCount,
                  dueTotal: todayMetrics.dueTotal,
                  dueCustomersCount: todayMetrics.dueCustomersCount,
                  refundsTotal: todayMetrics.refundsTotal,
                  refundCount: todayMetrics.refundCount,
                  moneyKept: todayMetrics.moneyKept,
                  cardPct,
                  cashPct,
            },
            categories: todayMetrics.byCategory.slice(0, 8),
            trending,
            upcoming,
            hourlySales,
            peakHourText: peakAmt > 0 ? `Busiest from ${formatHourRange(peakHour)}, with ${formatMoney(peakAmt, currency, 0)} taken` : 'No hourly sales recorded yet',
            staffList,
            highlights,
            links: buildEmailLinks(shop, { itemIds: suggestedIds, period: 'daily' }),
      };
};

export interface WeeklyReportPayload {
      shopName: string;
      currency: string;
      rangeLabel: string;
      preheader: string;
      totalSales: number;
      prevWeekSales: number;
      salesGrowthPct: number;
      customersServed: number;
      newCustomers: number;
      itemsSold: number;
      salesCount: number;
      grossProfit: number;
      profitMarginPct: number;
      healthScore: number;
      healthRating: 'Healthy' | 'Okay' | 'Needs attention';
      healthBreakdown: {
            salesVsLastWeekPct: number;
            salesDiffText: string;
            profitMarginPct: number;
            stockAvailabilityPct: number;
            outOfStockCount: number;
            refundsTotal: number;
            refundCount: number;
            refundRatePct: number;
            dueTotal: number;
            dueCustomersCount: number;
      };
      daysComparison: Array<{
            label: string;
            thisWeekSales: number;
            lastWeekSales: number;
            thisWeekPct: number;
            lastWeekPct: number;
            cash: number;
            card: number;
            transfer: number;
            customers: number;
            newCustomers: number;
            returningCustomers: number;
      }>;
      paymentSummary: {
            cashTotal: number;
            cashPct: number;
            cardTotal: number;
            cardPct: number;
            transferTotal: number;
            transferPct: number;
            refundsTotal: number;
            refundCount: number;
            dueTotal: number;
            dueCustomersCount: number;
      };
      categories: Array<{ name: string; sharePct: number; revenue: number }>;
      trending: Array<{ name: string; note: string; changePct: number; units: number }>;
      upcoming: UpcomingEventOutput[];
      staffList: Array<{ name: string; salesCount: number; takings: number }>;
      highlights: string[];
      links: EmailLinks;
}

export const buildWeeklyReportData = async (shop: any, anchorDateKey?: string, now = new Date()): Promise<WeeklyReportPayload> => {
      const currency = resolveReportCurrency(shop);
      const zonedNow = getZonedDateParts(now, shop?.timezone);
      const refKey = anchorDateKey || zonedNow.dateKey;
      // If run on Monday morning, report covers the completed Mon–Sun week (yesterday back 6 days)
      const endKey = shiftDateKey(refKey, zonedNow.weekdayIndex === 1 && !anchorDateKey ? -1 : 0);
      const startKey = shiftDateKey(endKey, -6);
      const prevEndKey = shiftDateKey(startKey, -1);
      const prevStartKey = shiftDateKey(prevEndKey, -6);

      const [thisWeek, prevWeek, stockHealth, staffRows, upcoming] = await Promise.all([
            computePeriodMetrics(shop, startKey, endKey),
            computePeriodMetrics(shop, prevStartKey, prevEndKey),
            getStockHealthSummary(shop),
            getStaffBreakdown(shop, startKey, endKey),
            buildUpcomingEventsSection(shop, now, 42, 3),
      ]);

      const salesGrowthPct =
            prevWeek.totalSales > 0
                  ? parseFloat((((thisWeek.totalSales - prevWeek.totalSales) / prevWeek.totalSales) * 100).toFixed(1))
                  : 0;
      const salesVsLastWeekPct = prevWeek.totalSales > 0 ? Math.round((thisWeek.totalSales / prevWeek.totalSales) * 100) : 100;
      const refundRatePct = thisWeek.totalSales > 0 ? parseFloat(((thisWeek.refundsTotal / thisWeek.totalSales) * 100).toFixed(1)) : 0;
      const owedPct = thisWeek.totalSales > 0 ? (thisWeek.dueTotal / thisWeek.totalSales) * 100 : 0;

      const health = computeBusinessHealthScore({
            salesVsNormalPct: salesVsLastWeekPct,
            profitMarginPct: thisWeek.profitMarginPct,
            usualMarginPct: prevWeek.profitMarginPct || 25,
            stockAvailabilityPct: stockHealth.stockAvailabilityPct,
            refundRatePct,
            owedPct,
      });

      const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const thisWeekKeys = Array.from({ length: 7 }, (_, i) => shiftDateKey(startKey, i));
      const prevWeekKeys = Array.from({ length: 7 }, (_, i) => shiftDateKey(prevStartKey, i));
      const maxDaySale = Math.max(
            1,
            ...thisWeekKeys.map((k) => thisWeek.byDateKey.get(k)?.sales || 0),
            ...prevWeekKeys.map((k) => prevWeek.byDateKey.get(k)?.sales || 0)
      );

      let bestDayLabel = 'Saturday';
      let bestDaySales = -1;
      const daysComparison = thisWeekKeys.map((dk, idx) => {
            const cur = thisWeek.byDateKey.get(dk) || {
                  sales: 0,
                  cash: 0,
                  card: 0,
                  transfer: 0,
                  customers: 0,
                  newCustomers: 0,
                  returningCustomers: 0,
            };
            const prev = prevWeek.byDateKey.get(prevWeekKeys[idx]) || { sales: 0 };
            if (cur.sales > bestDaySales) {
                  bestDaySales = cur.sales;
                  bestDayLabel = dayLabels[idx];
            }
            return {
                  label: dayLabels[idx] || dk.slice(5),
                  thisWeekSales: cur.sales,
                  lastWeekSales: prev.sales,
                  thisWeekPct: Math.round((cur.sales / maxDaySale) * 100),
                  lastWeekPct: Math.round((prev.sales / maxDaySale) * 100),
                  cash: cur.cash,
                  card: cur.card,
                  transfer: cur.transfer,
                  customers: cur.customers,
                  newCustomers: cur.newCustomers,
                  returningCustomers: cur.returningCustomers,
            };
      });

      const totalPaid = thisWeek.cashTotal + thisWeek.cardTotal + thisWeek.transferTotal;
      const trending = Array.from(thisWeek.bySku.entries())
            .filter(([, v]) => v.units >= 3)
            .map(([k, v]) => {
                  const prevUnits = prevWeek.bySku.get(k)?.units || v.units;
                  const changePct = prevUnits > 0 ? Math.round(((v.units - prevUnits) / prevUnits) * 100) : 0;
                  return {
                        name: v.name,
                        note: changePct >= 0 ? 'Growing week-on-week' : 'Slower than last week',
                        changePct,
                        units: v.units,
                  };
            })
            .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct))
            .slice(0, 4);

      const rangeLabel = `${formatDateKeyHuman(startKey)} – ${formatDateKeyHuman(endKey)}`;
      const suggestedIds = upcoming.flatMap((u) => u.suggestions.map((s) => s.inventoryId)).filter((x): x is string => Boolean(x));

      const highlights: string[] = [
            `Sales were <strong>${formatMoney(thisWeek.totalSales, currency, 0)}</strong>${salesGrowthPct !== 0 ? `, ${salesGrowthPct >= 0 ? 'up' : 'down'} ${Math.abs(salesGrowthPct)}% on last week` : ''}.`,
            `You served <strong>${thisWeek.customersServed} customers</strong>, and <strong>${thisWeek.newCustomers} were new</strong>.`,
      ];
      if (thisWeek.dueTotal > 0) {
            highlights.push(`<strong>${formatMoney(thisWeek.dueTotal, currency, 0)}</strong> is still owed by ${thisWeek.dueCustomersCount} customer(s).`);
      }

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            currency,
            rangeLabel,
            preheader: `${rangeLabel}: ${salesGrowthPct >= 0 ? 'up' : 'down'} ${Math.abs(salesGrowthPct)}%, ${thisWeek.customersServed} customers served, ${thisWeek.newCustomers} new. ${bestDayLabel} was your best day.`,
            totalSales: thisWeek.totalSales,
            prevWeekSales: prevWeek.totalSales,
            salesGrowthPct,
            customersServed: thisWeek.customersServed,
            newCustomers: thisWeek.newCustomers,
            itemsSold: thisWeek.itemsSold,
            salesCount: thisWeek.salesCount,
            grossProfit: thisWeek.grossProfit,
            profitMarginPct: parseFloat(thisWeek.profitMarginPct.toFixed(1)),
            healthScore: health.score,
            healthRating: health.rating,
            healthBreakdown: {
                  salesVsLastWeekPct,
                  salesDiffText:
                        thisWeek.totalSales >= prevWeek.totalSales
                              ? `${formatMoney(thisWeek.totalSales - prevWeek.totalSales, currency, 0)} more than last week`
                              : `${formatMoney(prevWeek.totalSales - thisWeek.totalSales, currency, 0)} less than last week`,
                  profitMarginPct: Math.round(thisWeek.profitMarginPct),
                  stockAvailabilityPct: Math.round(stockHealth.stockAvailabilityPct),
                  outOfStockCount: stockHealth.outOfStock.length,
                  refundsTotal: thisWeek.refundsTotal,
                  refundCount: thisWeek.refundCount,
                  refundRatePct,
                  dueTotal: thisWeek.dueTotal,
                  dueCustomersCount: thisWeek.dueCustomersCount,
            },
            daysComparison,
            paymentSummary: {
                  cashTotal: thisWeek.cashTotal,
                  cashPct: totalPaid > 0 ? Math.round((thisWeek.cashTotal / totalPaid) * 100) : 0,
                  cardTotal: thisWeek.cardTotal,
                  cardPct: totalPaid > 0 ? Math.round((thisWeek.cardTotal / totalPaid) * 100) : 0,
                  transferTotal: thisWeek.transferTotal,
                  transferPct: totalPaid > 0 ? Math.round((thisWeek.transferTotal / totalPaid) * 100) : 0,
                  refundsTotal: thisWeek.refundsTotal,
                  refundCount: thisWeek.refundCount,
                  dueTotal: thisWeek.dueTotal,
                  dueCustomersCount: thisWeek.dueCustomersCount,
            },
            categories: thisWeek.byCategory.slice(0, 6).map((c) => ({ name: c.name, sharePct: c.sharePct, revenue: c.revenue })),
            trending,
            upcoming,
            staffList: staffRows.map((s) => ({ name: s.name, salesCount: s.salesCount, takings: s.takings })),
            highlights,
            links: buildEmailLinks(shop, { itemIds: suggestedIds, period: 'weekly' }),
      };
};

export interface MonthlyReportPayload {
      shopName: string;
      currency: string;
      monthLabel: string;
      prevMonthName: string;
      preheader: string;
      totalSales: number;
      prevMonthSales: number;
      salesGrowthPct: number;
      customersServed: number;
      newCustomers: number;
      grossProfit: number;
      profitMarginPct: number;
      staffCount: number;
      salesCount: number;
      healthScore: number;
      healthRating: 'Healthy' | 'Okay' | 'Needs attention';
      healthBreakdown: {
            salesVsPrevPct: number;
            salesDiffText: string;
            profitMarginPct: number;
            stockAvailabilityPct: number;
            outOfStockCount: number;
            lowStockCount: number;
            refundsTotal: number;
            refundCount: number;
            refundRatePct: number;
            dueTotal: number;
            dueCustomersCount: number;
      };
      sixMonthHealth: Array<{ monthShort: string; score: number }>;
      sixMonthSales: Array<{ monthShort: string; totalSales: number; pctOfMax: number }>;
      sixMonthCustomers: Array<{ monthShort: string; total: number; newCustomers: number; returningCustomers: number }>;
      weeksInMonth: Array<{ label: string; sales: number; pctOfMax: number }>;
      categories: Array<{ name: string; revenue: number; profit: number; sharePct: number }>;
      paymentSummary: {
            cashTotal: number;
            cashPct: number;
            cardTotal: number;
            cardPct: number;
            transferTotal: number;
            transferPct: number;
            refundsTotal: number;
            refundCount: number;
            dueTotal: number;
            dueCustomersCount: number;
      };
      staffList: Array<{ name: string; salesCount: number; takings: number }>;
      upcoming: UpcomingEventOutput[];
      deadStockCount: number;
      deadStockValue: number;
      recommendations: Array<{ icon: string; title: string; body: string }>;
      highlights: string[];
      links: EmailLinks;
}

export const buildMonthlyReportData = async (shop: any, targetMonthKey?: string, now = new Date()): Promise<MonthlyReportPayload> => {
      const currency = resolveReportCurrency(shop);
      const zonedNow = getZonedDateParts(now, shop?.timezone);

      // Default to previous calendar month when run on the 1st of a month
      let year = zonedNow.year;
      let month = zonedNow.month;
      if (targetMonthKey && /^\d{4}-\d{2}$/.test(targetMonthKey)) {
            [year, month] = targetMonthKey.split('-').map(Number);
      } else if (zonedNow.day <= 3) {
            month -= 1;
            if (month === 0) {
                  month = 12;
                  year -= 1;
            }
      }

      const monthKeys: Array<{ year: number; month: number; monthKey: string; monthShort: string; monthLong: string }> = [];
      for (let offset = 5; offset >= 0; offset--) {
            let m = month - offset;
            let y = year;
            while (m <= 0) {
                  m += 12;
                  y -= 1;
            }
            const mk = `${y}-${String(m).padStart(2, '0')}`;
            const dt = new Date(Date.UTC(y, m - 1, 15));
            monthKeys.push({
                  year: y,
                  month: m,
                  monthKey: mk,
                  monthShort: dt.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'short' }),
                  monthLong: dt.toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long' }),
            });
      }

      const currentMeta = monthKeys[5];
      const prevMeta = monthKeys[4];
      const startKey = `${currentMeta.monthKey}-01`;
      const daysInCur = getDaysInMonth(currentMeta.year, currentMeta.month);
      const endKey = `${currentMeta.monthKey}-${String(daysInCur).padStart(2, '0')}`;

      const sixMonthMetrics = await Promise.all(
            monthKeys.map((mk) => {
                  const s = `${mk.monthKey}-01`;
                  const e = `${mk.monthKey}-${String(getDaysInMonth(mk.year, mk.month)).padStart(2, '0')}`;
                  return computePeriodMetrics(shop, s, e);
            })
      );

      const curMetrics = sixMonthMetrics[5];
      const prevMetrics = sixMonthMetrics[4];

      const [stockHealth, staffRows, upcoming, healthSnapshots] = await Promise.all([
            getStockHealthSummary(shop),
            getStaffBreakdown(shop, startKey, endKey),
            buildUpcomingEventsSection(shop, now, 90, 4),
            BusinessHealthSnapshot.find({
                  shopId: new Types.ObjectId(String(shop._id)),
                  monthKey: { $in: monthKeys.map((m) => m.monthKey) },
            }).lean(),
      ]);

      const salesGrowthPct =
            prevMetrics.totalSales > 0
                  ? parseFloat((((curMetrics.totalSales - prevMetrics.totalSales) / prevMetrics.totalSales) * 100).toFixed(1))
                  : 0;
      const salesVsPrevPct = prevMetrics.totalSales > 0 ? Math.round((curMetrics.totalSales / prevMetrics.totalSales) * 100) : 100;
      const refundRatePct = curMetrics.totalSales > 0 ? parseFloat(((curMetrics.refundsTotal / curMetrics.totalSales) * 100).toFixed(1)) : 0;
      const owedPct = curMetrics.totalSales > 0 ? (curMetrics.dueTotal / curMetrics.totalSales) * 100 : 0;

      const health = computeBusinessHealthScore({
            salesVsNormalPct: salesVsPrevPct,
            profitMarginPct: curMetrics.profitMarginPct,
            usualMarginPct: prevMetrics.profitMarginPct || 25,
            stockAvailabilityPct: stockHealth.stockAvailabilityPct,
            refundRatePct,
            owedPct,
      });

      const healthByMonth = new Map<string, number[]>();
      for (const snap of healthSnapshots) {
            const arr = healthByMonth.get(snap.monthKey) || [];
            arr.push(snap.score);
            healthByMonth.set(snap.monthKey, arr);
      }
      const sixMonthHealth = monthKeys.map((mk, idx) => {
            const arr = healthByMonth.get(mk.monthKey);
            const avg = arr && arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : idx === 5 ? health.score : 0;
            return { monthShort: mk.monthShort, score: avg };
      });

      const maxMonthlySales = Math.max(1, ...sixMonthMetrics.map((m) => m.totalSales));
      const sixMonthSales = monthKeys.map((mk, idx) => ({
            monthShort: mk.monthShort,
            totalSales: sixMonthMetrics[idx].totalSales,
            pctOfMax: Math.round((sixMonthMetrics[idx].totalSales / maxMonthlySales) * 100),
      }));

      const sixMonthCustomers = monthKeys.map((mk, idx) => ({
            monthShort: mk.monthShort,
            total: sixMonthMetrics[idx].customersServed,
            newCustomers: sixMonthMetrics[idx].newCustomers,
            returningCustomers: sixMonthMetrics[idx].returningCustomers,
      }));

      // Weekly breakdown inside month (1–7, 8–14, 15–21, 22–28, 29+)
      const weekBuckets: Array<{ label: string; from: number; to: number }> = [
            { label: '1–7', from: 1, to: 7 },
            { label: '8–14', from: 8, to: 14 },
            { label: '15–21', from: 15, to: 21 },
            { label: '22–28', from: 22, to: 28 },
      ];
      if (daysInCur > 28) {
            weekBuckets.push({ label: daysInCur === 29 ? '29' : `29–${daysInCur}`, from: 29, to: daysInCur });
      }
      const weekSales = weekBuckets.map((b) => {
            let sum = 0;
            for (let d = b.from; d <= b.to; d++) {
                  const dk = `${currentMeta.monthKey}-${String(d).padStart(2, '0')}`;
                  sum += curMetrics.byDateKey.get(dk)?.sales || 0;
            }
            return { label: b.label, sales: sum };
      });
      const maxWeekSale = Math.max(1, ...weekSales.map((w) => w.sales));
      const weeksInMonth = weekSales.map((w) => ({
            label: w.label,
            sales: w.sales,
            pctOfMax: Math.round((w.sales / maxWeekSale) * 100),
      }));

      // Dead stock (items not sold in last 60 days)
      const sixtyDaysAgo = shiftDateKey(endKey, -60);
      const last60Metrics = await computePeriodMetrics(shop, sixtyDaysAgo, endKey);
      const allInv = await Inventory.find(getShopInventoryScope(shop))
            .select('_id quantity purchasePrice')
            .lean();
      let deadStockCount = 0;
      let deadStockValue = 0;
      for (const inv of allInv) {
            if ((inv.quantity || 0) <= 0) continue;
            if (!last60Metrics.bySku.has(String(inv._id))) {
                  deadStockCount++;
                  deadStockValue += (Number(inv.quantity) || 0) * (Number(inv.purchasePrice) || 0);
            }
      }

      const totalPaid = curMetrics.cashTotal + curMetrics.cardTotal + curMetrics.transferTotal;
      const suggestedIds = upcoming.flatMap((u) => u.suggestions.map((s) => s.inventoryId)).filter((x): x is string => Boolean(x));

      const recommendations: Array<{ icon: string; title: string; body: string }> = [];
      if (upcoming[0]) {
            recommendations.push({
                  icon: '▲',
                  title: `Prepare for ${upcoming[0].name}`,
                  body: upcoming[0].insight,
            });
      }
      if (curMetrics.byCategory[0]) {
            recommendations.push({
                  icon: '★',
                  title: `Keep ${curMetrics.byCategory[0].name} well stocked`,
                  body: `${curMetrics.byCategory[0].name} generated ${formatMoney(curMetrics.byCategory[0].revenue, currency, 0)} (${curMetrics.byCategory[0].sharePct}% of sales).`,
            });
      }
      if (deadStockCount > 0) {
            recommendations.push({
                  icon: '!',
                  title: 'Clear slow stock',
                  body: `${deadStockCount} items haven't sold in 60 days (${formatMoney(deadStockValue, currency, 0)}). Try a bundle or a 15% markdown.`,
            });
      }

      const highlights: string[] = [
            `${currentMeta.monthLong} brought in <strong>${formatMoney(curMetrics.totalSales, currency, 0)}</strong>${salesGrowthPct !== 0 ? `, ${salesGrowthPct >= 0 ? 'up' : 'down'} ${Math.abs(salesGrowthPct)}% on ${prevMeta.monthLong}` : ''}.`,
            `You kept <strong>${formatMoney(curMetrics.grossProfit, currency, 0)}</strong> as gross profit (${Math.round(curMetrics.profitMarginPct)}% margin).`,
            `<strong>${curMetrics.newCustomers} new customers</strong> visited this month.`,
      ];
      if (deadStockCount > 0) {
            highlights.push(`<strong>${formatMoney(deadStockValue, currency, 0)}</strong> of stock hasn't sold in 60 days.`);
      }

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            currency,
            monthLabel: `${currentMeta.monthLong} ${currentMeta.year}`,
            prevMonthName: prevMeta.monthLong,
            preheader: `${currentMeta.monthLong}: ${formatMoney(curMetrics.totalSales, currency, 0)} sales (${salesGrowthPct >= 0 ? '+' : ''}${salesGrowthPct}% vs ${prevMeta.monthLong}), ${curMetrics.newCustomers} new customers, gross profit ${formatMoney(curMetrics.grossProfit, currency, 0)}.`,
            totalSales: curMetrics.totalSales,
            prevMonthSales: prevMetrics.totalSales,
            salesGrowthPct,
            customersServed: curMetrics.customersServed,
            newCustomers: curMetrics.newCustomers,
            grossProfit: curMetrics.grossProfit,
            profitMarginPct: parseFloat(curMetrics.profitMarginPct.toFixed(1)),
            staffCount: Math.max(staffRows.length, curMetrics.salesCount > 0 ? 1 : 0),
            salesCount: curMetrics.salesCount,
            healthScore: health.score,
            healthRating: health.rating,
            healthBreakdown: {
                  salesVsPrevPct,
                  salesDiffText:
                        curMetrics.totalSales >= prevMetrics.totalSales
                              ? `${formatMoney(curMetrics.totalSales - prevMetrics.totalSales, currency, 0)} more than ${prevMeta.monthLong}`
                              : `${formatMoney(prevMetrics.totalSales - curMetrics.totalSales, currency, 0)} less than ${prevMeta.monthLong}`,
                  profitMarginPct: Math.round(curMetrics.profitMarginPct),
                  stockAvailabilityPct: Math.round(stockHealth.stockAvailabilityPct),
                  outOfStockCount: stockHealth.outOfStock.length,
                  lowStockCount: stockHealth.runningLow.length,
                  refundsTotal: curMetrics.refundsTotal,
                  refundCount: curMetrics.refundCount,
                  refundRatePct,
                  dueTotal: curMetrics.dueTotal,
                  dueCustomersCount: curMetrics.dueCustomersCount,
            },
            sixMonthHealth,
            sixMonthSales,
            sixMonthCustomers,
            weeksInMonth,
            categories: curMetrics.byCategory.slice(0, 7).map((c) => ({
                  name: c.name,
                  revenue: c.revenue,
                  profit: c.profit,
                  sharePct: c.sharePct,
            })),
            paymentSummary: {
                  cashTotal: curMetrics.cashTotal,
                  cashPct: totalPaid > 0 ? Math.round((curMetrics.cashTotal / totalPaid) * 100) : 0,
                  cardTotal: curMetrics.cardTotal,
                  cardPct: totalPaid > 0 ? Math.round((curMetrics.cardTotal / totalPaid) * 100) : 0,
                  transferTotal: curMetrics.transferTotal,
                  transferPct: totalPaid > 0 ? Math.round((curMetrics.transferTotal / totalPaid) * 100) : 0,
                  refundsTotal: curMetrics.refundsTotal,
                  refundCount: curMetrics.refundCount,
                  dueTotal: curMetrics.dueTotal,
                  dueCustomersCount: curMetrics.dueCustomersCount,
            },
            staffList: staffRows.map((s) => ({ name: s.name, salesCount: s.salesCount, takings: s.takings })),
            upcoming,
            deadStockCount,
            deadStockValue,
            recommendations,
            highlights,
            links: buildEmailLinks(shop, { itemIds: suggestedIds, period: 'monthly' }),
      };
};

export interface LowStockEmailPayload {
      shopName: string;
      currency: string;
      dateBadge: string;
      checkedTimeLabel: string;
      preheader: string;
      totalCount: number;
      outOfStockCount: number;
      runningLowCount: number;
      salesAtRisk: number;
      items: Array<{
            inventoryId: string;
            badge: string;
            itemName: string;
            categoryName: string;
            sku: string;
            quantity: number;
            reorderAt: number;
            isOutOfStock: boolean;
      }>;
      demandNote?: string;
      links: EmailLinks;
}

export const buildLowStockEmailData = async (shop: any, now = new Date()): Promise<LowStockEmailPayload> => {
      const currency = resolveReportCurrency(shop);
      const zoned = getZonedDateParts(now, shop?.timezone);
      const stockHealth = await getStockHealthSummary(shop);
      const combined = [...stockHealth.outOfStock, ...stockHealth.runningLow];

      // Estimate weekly sales at risk from recent 28-day velocity
      const start28 = shiftDateKey(zoned.dateKey, -28);
      const recent28 = await computePeriodMetrics(shop, start28, zoned.dateKey);
      let salesAtRisk = 0;
      for (const it of combined) {
            const skuHist = recent28.bySku.get(it.inventoryId);
            const weeklyUnits = skuHist ? skuHist.units / 4 : Math.max(1, it.reorderAt || 2);
            salesAtRisk += weeklyUnits * (it.unitPrice || 0);
      }

      const items = combined.slice(0, 15).map((it) => ({
            inventoryId: it.inventoryId,
            badge: (it.sku || it.itemName || 'ITEM').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'ITEM',
            itemName: it.itemName,
            categoryName: it.categoryName,
            sku: it.sku || '—',
            quantity: it.quantity,
            reorderAt: it.reorderAt,
            isOutOfStock: it.quantity <= 0,
      }));

      const dateBadge = `${zoned.weekdayShort} ${zoned.day} ${zoned.monthShort}`;
      const timeHour12 = zoned.hour === 0 ? 12 : zoned.hour > 12 ? zoned.hour - 12 : zoned.hour;
      const ampm = zoned.hour >= 12 ? 'pm' : 'am';
      const checkedTimeLabel = `Checked at ${timeHour12}:${String(zoned.minute).padStart(2, '0')} ${ampm} against each item's reorder level`;

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            currency,
            dateBadge,
            checkedTimeLabel,
            preheader: `${stockHealth.outOfStock.length} items are out of stock and ${stockHealth.runningLow.length} are running low. Restock before the weekend.`,
            totalCount: combined.length,
            outOfStockCount: stockHealth.outOfStock.length,
            runningLowCount: stockHealth.runningLow.length,
            salesAtRisk: Math.round(salesAtRisk),
            items,
            demandNote:
                  stockHealth.outOfStock.length > 0
                        ? `${stockHealth.outOfStock.length} item(s) are currently at 0 stock and cannot be sold. Restocking now could protect around ${formatMoney(Math.round(salesAtRisk), currency, 0)} in weekly sales.`
                        : undefined,
            links: buildEmailLinks(shop, { itemIds: items.map((i) => i.inventoryId) }),
      };
};

export interface SubscriptionConfirmedPayload {
      shopName: string;
      ownerFirstName: string;
      currency: string;
      planName: string;
      planSummary: string;
      priceFormatted: string;
      billingCycleLabel: string;
      features: string[];
      subscriptionCode: string;
      startDateLabel: string;
      trialLabel?: string;
      trialEndDateLabel?: string;
      firstPaymentLabel: string;
      paymentMethodLabel: string;
      billingEmail: string;
      preheader: string;
      links: EmailLinks;
}

export const buildSubscriptionConfirmedData = async (
      shop: any,
      sub: IShopSubscription,
      owner?: any
): Promise<SubscriptionConfirmedPayload> => {
      const user = owner || (await User.findById(shop.shopkeeperId).lean());
      const currency = String(sub.currency || shop?.currency || 'GBP').toUpperCase();
      const fmtDate = (d: Date) =>
            new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      const trialEnd = sub.trialEndsAt ? fmtDate(sub.trialEndsAt) : undefined;
      const firstPayDate = sub.nextBillingDate ? fmtDate(sub.nextBillingDate) : fmtDate(sub.startDate);
      const priceFormatted = formatMoney(sub.totalAmount, currency, 2);

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            ownerFirstName: user?.firstName || 'there',
            currency,
            planName: sub.planName || 'imoscan Pro',
            planSummary: `${sub.shopSlots || 1} shop${(sub.shopSlots || 1) > 1 ? 's' : ''} · unlimited staff · billed ${sub.billingCycle}`,
            priceFormatted,
            billingCycleLabel: sub.billingCycle === 'annual' ? '/ year incl. VAT' : '/ month incl. VAT',
            features:
                  sub.features && sub.features.length > 0
                        ? sub.features
                        : [
                                'Unlimited inventory items',
                                'IMEI and serial number tracking',
                                'Unlimited staff logins',
                                'Repairs and job tickets',
                                'Daily, weekly and monthly reports',
                                'Low stock alerts',
                                'Customer records and email receipts',
                          ],
            subscriptionCode: sub.subscriptionCode,
            startDateLabel: fmtDate(sub.startDate),
            trialLabel: sub.trialDays > 0 && trialEnd ? `${sub.trialDays} days, ends ${trialEnd}` : undefined,
            trialEndDateLabel: trialEnd,
            firstPaymentLabel: `${priceFormatted} on ${firstPayDate}`,
            paymentMethodLabel: sub.accountLastFour
                  ? `${sub.paymentMethod || 'Direct Debit'} ••••${sub.accountLastFour}`
                  : sub.paymentMethod || 'RyftPay',
            billingEmail: sub.billingEmail || user?.email || '',
            preheader: `Your ${sub.planName || 'Pro'} plan is active. Here's your receipt and how to get started.`,
            links: buildEmailLinks(shop),
      };
};

export interface UpcomingDirectDebitPayload {
      shopName: string;
      currency: string;
      amountFormatted: string;
      collectionDateLong: string;
      collectionDateShort: string;
      planLabel: string;
      periodLabel: string;
      subtotalFormatted: string;
      vatRatePct: number;
      vatFormatted: string;
      fromAccountLabel: string;
      reference: string;
      preheader: string;
      links: EmailLinks;
}

export const buildUpcomingDirectDebitData = (
      shop: any,
      sub: IShopSubscription
): UpcomingDirectDebitPayload => {
      const currency = String(sub.currency || shop?.currency || 'GBP').toUpperCase();
      const collectDate = sub.nextCollectionDate ? new Date(sub.nextCollectionDate) : new Date(Date.now() + 24 * 60 * 60 * 1000);
      const collectionDateLong = collectDate.toLocaleDateString('en-GB', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
      });
      const collectionDateShort = collectDate.toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
      });

      const periodEnd = new Date(collectDate);
      if (sub.billingCycle === 'annual') periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      else periodEnd.setMonth(periodEnd.getMonth() + 1);
      periodEnd.setDate(periodEnd.getDate() - 1);

      const fmtShort = (d: Date) =>
            d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

      const amountFormatted = formatMoney(sub.totalAmount, currency, 2);
      const subtotalFormatted = formatMoney(sub.subtotal, currency, 2);
      const vatFormatted = formatMoney(sub.vatAmount, currency, 2);
      const accountHolder = sub.accountHolderName || shop?.shopName || 'Shop Account';
      const last4 = sub.accountLastFour ? `••••${sub.accountLastFour}` : '';

      return {
            shopName: shop?.shopName || 'imoscan Shop',
            currency,
            amountFormatted,
            collectionDateLong,
            collectionDateShort,
            planLabel: `${sub.planName || 'imoscan Pro'}, ${sub.billingCycle || 'monthly'}`,
            periodLabel: `${fmtShort(collectDate)} – ${fmtShort(periodEnd)}`,
            subtotalFormatted,
            vatRatePct: Math.round((sub.vatRate ?? 0.2) * 100),
            vatFormatted,
            fromAccountLabel: `${accountHolder} ${last4}`.trim(),
            reference: sub.mandateReference || `IMOSCAN-${sub.subscriptionCode.replace(/[^A-Z0-9]/gi, '')}`,
            preheader: `Your ${sub.billingCycle || 'monthly'} ${sub.planName || 'imoscan Pro'} payment of ${amountFormatted} will be taken by Direct Debit on ${collectionDateShort}.`,
            links: buildEmailLinks(shop),
      };
};

export { formatCompactMoney, formatMoney, getCurrencySymbol };
