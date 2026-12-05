import { Types } from 'mongoose';
import { Category } from '../inventory/category/category.model';
import { Inventory } from '../inventory/inventory.model';
import { Invoice } from '../invoice/invoice.model';
import { getOnOrderQuantities } from '../purchaseOrder/purchaseOrder.service';
import { Supplier } from '../supplier/supplier.model';
import { getUpcomingEventsForShop, ResolvedShopEvent } from './eventCalendar.service';
import {
      CalendarEvent,
      InventoryDailySnapshot,
      ShopEventUplift,
} from './reportEmails.models';
import {
      diffDateKeysDays,
      getZonedDateParts,
      getZonedDayBoundsUtc,
      shiftDateKey,
} from './timezone.utils';

export interface UpcomingSuggestionItem {
      inventoryId?: string;
      sku: string;
      name: string;
      qty: number;
      expectedExtraRevenue: number;
      packSize: number;
}

export interface UpcomingEventOutput {
      event_id: string;
      name: string;
      date: string;
      end_date: string;
      days_away: number;
      confidence: 'confirmed' | 'expected';
      insight: string;
      source: 'shop_history' | 'network_median';
      suggestions: UpcomingSuggestionItem[];
}

const isPurchaseOrRefund = (type?: string): boolean => {
      const t = String(type || '').trim().toLowerCase();
      return t === 'purchase' || t === 'purchase invoice' || t.includes('refund');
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

export const recordDailyInventorySnapshotForShop = async (shop: any, now = new Date()): Promise<void> => {
      const { dateKey } = getZonedDateParts(now, shop?.timezone);
      const shopId = new Types.ObjectId(String(shop._id));
      const shopkeeperId = new Types.ObjectId(String(shop.shopkeeperId));
      const invScope = getShopInventoryScope(shop);

      const items = await Inventory.find(invScope)
            .select('_id sku itemName categoryId quantity')
            .lean();

      await InventoryDailySnapshot.updateOne(
            { shopId, dateKey },
            {
                  $set: {
                        shopId,
                        shopkeeperId,
                        dateKey,
                        items: items.map((it: any) => ({
                              inventoryId: it._id,
                              sku: String(it.sku || ''),
                              itemName: String(it.itemName || ''),
                              categoryId: it.categoryId || null,
                              onHand: Math.max(0, Number(it.quantity) || 0),
                        })),
                  },
            },
            { upsert: true }
      );
};

interface DailySkuSale {
      units: number;
      revenue: number;
}

const aggregateDailySalesBySku = async (
      shop: any,
      startKey: string,
      endKey: string
): Promise<{
      bySkuDay: Map<string, Map<string, DailySkuSale>>;
      itemMeta: Map<string, { inventoryId?: string; sku: string; itemName: string; categoryId?: string; avgPrice: number }>;
}> => {
      const { startUtc } = getZonedDayBoundsUtc(startKey, shop?.timezone);
      const { endUtc } = getZonedDayBoundsUtc(endKey, shop?.timezone);

      const invoices = await Invoice.find({
            ...getShopInvoiceScope(shop),
            createdAt: { $gte: startUtc, $lte: endUtc },
      })
            .select('type totalAmount lineItems itemsIds createdAt')
            .lean();

      const itemIds = new Set<string>();
      for (const inv of invoices) {
            if (isPurchaseOrRefund(inv.type)) continue;
            for (const line of inv.lineItems || []) {
                  if (line?.itemId) itemIds.add(String(line.itemId));
            }
            for (const id of inv.itemsIds || []) {
                  if (id) itemIds.add(String(id));
            }
      }

      const invDocs = itemIds.size
            ? await Inventory.find({
                    _id: { $in: Array.from(itemIds).filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)) },
              })
                    .select('itemName sku categoryId expectedPrice salePrice')
                    .lean()
            : [];

      const invById = new Map(invDocs.map((d: any) => [String(d._id), d]));
      const bySkuDay = new Map<string, Map<string, DailySkuSale>>();
      const itemMeta = new Map<string, { inventoryId?: string; sku: string; itemName: string; categoryId?: string; avgPrice: number }>();

      const record = (
            key: string,
            dateKey: string,
            qty: number,
            rev: number,
            meta: { inventoryId?: string; sku: string; itemName: string; categoryId?: string; avgPrice: number }
      ) => {
            if (!bySkuDay.has(key)) bySkuDay.set(key, new Map());
            const dayMap = bySkuDay.get(key)!;
            const prev = dayMap.get(dateKey) || { units: 0, revenue: 0 };
            prev.units += qty;
            prev.revenue += rev;
            dayMap.set(dateKey, prev);
            if (!itemMeta.has(key)) {
                  itemMeta.set(key, meta);
            }
      };

      for (const inv of invoices) {
            if (isPurchaseOrRefund(inv.type)) continue;
            const { dateKey } = getZonedDateParts(new Date((inv as any).createdAt || Date.now()), shop?.timezone);
            const totalAmt = Math.max(0, Number(inv.totalAmount) || 0);

            if (Array.isArray(inv.lineItems) && inv.lineItems.length > 0) {
                  const totalUnits = inv.lineItems.reduce((s: number, l: any) => s + Math.max(1, Number(l?.quantity) || 1), 0);
                  for (const line of inv.lineItems) {
                        const invDoc = line?.itemId ? invById.get(String(line.itemId)) : undefined;
                        const qty = Math.max(1, Number(line?.quantity) || 1);
                        const unitPrice =
                              Number(invDoc?.expectedPrice ?? invDoc?.salePrice) ||
                              (totalUnits > 0 ? totalAmt / totalUnits : 0);
                        const sku = String(line?.upcEan || invDoc?.sku || line?.itemId || line?.name || '').trim();
                        const key = line?.itemId ? String(line.itemId) : sku;
                        if (!key) continue;
                        record(key, dateKey, qty, unitPrice * qty, {
                              inventoryId: line?.itemId ? String(line.itemId) : undefined,
                              sku: String(invDoc?.sku || line?.upcEan || ''),
                              itemName: String(line?.name || invDoc?.itemName || 'Item'),
                              categoryId: invDoc?.categoryId ? String(invDoc.categoryId) : undefined,
                              avgPrice: unitPrice,
                        });
                  }
            } else if (Array.isArray(inv.itemsIds) && inv.itemsIds.length > 0) {
                  const perUnit = inv.itemsIds.length > 0 ? totalAmt / inv.itemsIds.length : 0;
                  for (const id of inv.itemsIds) {
                        const invDoc = invById.get(String(id));
                        const key = String(id);
                        record(key, dateKey, 1, perUnit, {
                              inventoryId: key,
                              sku: String(invDoc?.sku || ''),
                              itemName: String(invDoc?.itemName || 'Item'),
                              categoryId: invDoc?.categoryId ? String(invDoc.categoryId) : undefined,
                              avgPrice: Number(invDoc?.expectedPrice ?? invDoc?.salePrice ?? perUnit) || 0,
                        });
                  }
            }
      }

      return { bySkuDay, itemMeta };
};

const getStockOutDaysMap = async (shopId: Types.ObjectId, startKey: string, endKey: string): Promise<Map<string, Set<string>>> => {
      const snaps = await InventoryDailySnapshot.find({
            shopId,
            dateKey: { $gte: startKey, $lte: endKey },
      })
            .select('dateKey items')
            .lean();

      const out = new Map<string, Set<string>>();
      for (const snap of snaps) {
            for (const item of snap.items || []) {
                  if ((item.onHand ?? 0) <= 0) {
                        const key = String(item.inventoryId);
                        if (!out.has(key)) out.set(key, new Set());
                        out.get(key)!.add(snap.dateKey);
                  }
            }
      }
      return out;
};

const enumerateDateKeys = (startKey: string, endKey: string): string[] => {
      const keys: string[] = [];
      let cur = startKey;
      let guard = 0;
      while (cur <= endKey && guard < 120) {
            keys.push(cur);
            cur = shiftDateKey(cur, 1);
            guard++;
      }
      return keys;
};

export const computeAndStoreEventUpliftsForShop = async (
      shop: any,
      eventName: string,
      now = new Date()
): Promise<void> => {
      const country = String(shop?.country || 'GB').toUpperCase();
      const region = shop?.region ? String(shop.region).toLowerCase() : 'england-and-wales';
      const currentYear = getZonedDateParts(now, shop?.timezone).year;

      // Match past occurrences by event name (Developer Notes §9: Easter/Eid move dates, match by name)
      const pastEvents = await CalendarEvent.find({
            name: eventName,
            country,
            $or: [{ region: null }, { region }],
            year: { $in: [currentYear - 1, currentYear - 2] },
      })
            .sort({ year: -1 })
            .lean();

      if (!pastEvents.length) return;

      const allEventsForExclusion = await CalendarEvent.find({
            country,
            $or: [{ region: null }, { region }],
            year: { $in: [currentYear - 1, currentYear - 2] },
      })
            .select('name startDate endDate windowBeforeDays')
            .lean();

      const otherEventDays = new Set<string>();
      for (const ev of allEventsForExclusion) {
            if (ev.name === eventName) continue;
            const winStart = shiftDateKey(ev.startDate, -(ev.windowBeforeDays || 14));
            for (const dk of enumerateDateKeys(winStart, ev.endDate)) {
                  otherEventDays.add(dk);
            }
      }

      const shopId = new Types.ObjectId(String(shop._id));
      const categories = await Category.find({ shopkeeperId: shop.shopkeeperId }).select('_id name').lean();
      const catNameMap = new Map(categories.map((c: any) => [String(c._id), c.name]));

      // Compute per-year uplifts for SKUs and categories
      const skuYearUplifts = new Map<string, Array<{ yearIdx: number; uplift: number; sampleDays: number }>>();
      const catYearUplifts = new Map<string, Array<{ yearIdx: number; uplift: number; sampleDays: number }>>();
      const mergedMeta = new Map<string, { inventoryId?: string; sku: string; itemName: string; categoryId?: string }>();

      for (let idx = 0; idx < Math.min(2, pastEvents.length); idx++) {
            const ev = pastEvents[idx];
            const winStart = shiftDateKey(ev.startDate, -(ev.windowBeforeDays || 14));
            const winEnd = ev.endDate;
            const baseStart = shiftDateKey(winStart, -28);
            const baseEnd = shiftDateKey(winStart, -1);

            const [{ bySkuDay, itemMeta }, stockOutMap] = await Promise.all([
                  aggregateDailySalesBySku(shop, baseStart, winEnd),
                  getStockOutDaysMap(shopId, baseStart, winEnd),
            ]);

            for (const [k, m] of itemMeta.entries()) {
                  if (!mergedMeta.has(k)) mergedMeta.set(k, m);
            }

            const windowDays = enumerateDateKeys(winStart, winEnd);
            const baselineDaysAll = enumerateDateKeys(baseStart, baseEnd).filter((dk) => !otherEventDays.has(dk));

            // Category aggregates per day
            const catWindowTotals = new Map<string, { units: number; days: number }>();
            const catBaseTotals = new Map<string, { units: number; days: number }>();

            for (const [key, dayMap] of bySkuDay.entries()) {
                  const meta = itemMeta.get(key);
                  const outSet = stockOutMap.get(key) || new Set<string>();

                  let winUnits = 0;
                  let winDaysCount = 0;
                  for (const dk of windowDays) {
                        if (outSet.has(dk)) continue;
                        winDaysCount++;
                        winUnits += dayMap.get(dk)?.units || 0;
                  }

                  let baseUnits = 0;
                  let baseDaysCount = 0;
                  for (const dk of baselineDaysAll) {
                        if (outSet.has(dk)) continue;
                        baseDaysCount++;
                        baseUnits += dayMap.get(dk)?.units || 0;
                  }

                  if (meta?.categoryId) {
                        const cw = catWindowTotals.get(meta.categoryId) || { units: 0, days: Math.max(1, windowDays.length) };
                        cw.units += winUnits;
                        catWindowTotals.set(meta.categoryId, cw);

                        const cb = catBaseTotals.get(meta.categoryId) || { units: 0, days: Math.max(1, baselineDaysAll.length) };
                        cb.units += baseUnits;
                        catBaseTotals.set(meta.categoryId, cb);
                  }

                  // Developer Notes §4: ignore < 3 units or uplift < 1.10 (+10%)
                  if (winUnits < 3 || winDaysCount === 0 || baseDaysCount === 0 || baseUnits <= 0) continue;
                  const winAvg = winUnits / winDaysCount;
                  const baseAvg = baseUnits / baseDaysCount;
                  const uplift = winAvg / baseAvg;
                  if (uplift >= 1.1) {
                        const arr = skuYearUplifts.get(key) || [];
                        arr.push({ yearIdx: idx, uplift, sampleDays: winDaysCount });
                        skuYearUplifts.set(key, arr);
                  }
            }

            for (const [catId, cw] of catWindowTotals.entries()) {
                  const cb = catBaseTotals.get(catId);
                  if (!cb || cb.units <= 0 || cw.units < 3) continue;
                  const uplift = (cw.units / cw.days) / (cb.units / cb.days);
                  if (uplift >= 1.1) {
                        const arr = catYearUplifts.get(catId) || [];
                        arr.push({ yearIdx: idx, uplift, sampleDays: cw.days });
                        catYearUplifts.set(catId, arr);
                  }
            }
      }

      const docsToInsert: any[] = [];
      const computeWeighted = (entries: Array<{ yearIdx: number; uplift: number; sampleDays: number }>) => {
            if (entries.length >= 2) {
                  const y0 = entries.find((e) => e.yearIdx === 0);
                  const y1 = entries.find((e) => e.yearIdx === 1);
                  if (y0 && y1) {
                        return {
                              uplift: parseFloat((y0.uplift * 0.7 + y1.uplift * 0.3).toFixed(3)),
                              yearsUsed: 2,
                              sampleDays: y0.sampleDays + y1.sampleDays,
                        };
                  }
            }
            return {
                  uplift: parseFloat(entries[0].uplift.toFixed(3)),
                  yearsUsed: 1,
                  sampleDays: entries[0].sampleDays,
            };
      };

      for (const [key, entries] of skuYearUplifts.entries()) {
            const meta = mergedMeta.get(key);
            const weighted = computeWeighted(entries);
            docsToInsert.push({
                  shopId,
                  country,
                  region,
                  eventName,
                  categoryId: meta?.categoryId && Types.ObjectId.isValid(meta.categoryId) ? new Types.ObjectId(meta.categoryId) : null,
                  categoryName: meta?.categoryId ? catNameMap.get(meta.categoryId) || '' : '',
                  inventoryId: meta?.inventoryId && Types.ObjectId.isValid(meta.inventoryId) ? new Types.ObjectId(meta.inventoryId) : null,
                  sku: meta?.sku || key,
                  itemName: meta?.itemName || '',
                  uplift: weighted.uplift,
                  sampleDays: weighted.sampleDays,
                  yearsUsed: weighted.yearsUsed,
                  computedAt: now,
            });
      }

      for (const [catId, entries] of catYearUplifts.entries()) {
            const weighted = computeWeighted(entries);
            docsToInsert.push({
                  shopId,
                  country,
                  region,
                  eventName,
                  categoryId: Types.ObjectId.isValid(catId) ? new Types.ObjectId(catId) : null,
                  categoryName: catNameMap.get(catId) || 'Products',
                  inventoryId: null,
                  sku: null,
                  itemName: '',
                  uplift: weighted.uplift,
                  sampleDays: weighted.sampleDays,
                  yearsUsed: weighted.yearsUsed,
                  computedAt: now,
            });
      }

      await ShopEventUplift.deleteMany({ shopId, eventName });
      if (docsToInsert.length > 0) {
            await ShopEventUplift.insertMany(docsToInsert);
      }
};

const median = (nums: number[]): number => {
      if (!nums.length) return 1;
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

const formatUpliftLabel = (uplift: number): string => {
      if (uplift >= 2.0) {
            return `${uplift.toFixed(1).replace(/\.0$/, '')}× more`;
      }
      const pct = Math.round((uplift - 1) * 100);
      return `${pct}% more`;
};

export const buildUpcomingEventsSection = async (
      shop: any,
      now: Date,
      lookaheadDays: number,
      maxEvents: number
): Promise<UpcomingEventOutput[]> => {
      const candidateEvents = await getUpcomingEventsForShop(shop, now, lookaheadDays);
      if (!candidateEvents.length) return [];

      const shopId = new Types.ObjectId(String(shop._id));
      const shopkeeperId = new Types.ObjectId(String(shop.shopkeeperId));
      const country = String(shop?.country || 'GB').toUpperCase();
      const region = shop?.region ? String(shop.region).toLowerCase() : 'england-and-wales';
      const { dateKey: todayKey } = getZonedDateParts(now, shop?.timezone);

      // Fetch last 28 days sales, current inventory, open POs, and supplier lead times
      const last28Start = shiftDateKey(todayKey, -28);
      const last28End = shiftDateKey(todayKey, -1);

      const [{ bySkuDay }, stockOutLast28, inventories, suppliers, onOrderMap] = await Promise.all([
            aggregateDailySalesBySku(shop, last28Start, last28End),
            getStockOutDaysMap(shopId, last28Start, last28End),
            Inventory.find(getShopInventoryScope(shop))
                  .select('_id itemName sku categoryId quantity purchasePrice expectedPrice salePrice itemsPerPack supplierId')
                  .lean(),
            Supplier.find({ createdBy: shopkeeperId }).select('_id leadTimeDays').lean(),
            getOnOrderQuantities(shopkeeperId, shopId),
      ]);

      const supplierLeadMap = new Map<string, number>(
            suppliers.map((s: any) => [String(s._id), Math.max(1, Number(s.leadTimeDays) || 3)])
      );

      // Compute recent_daily over last 28 days excluding stock-out days
      const recentDailyByInvId = new Map<string, number>();
      for (const inv of inventories) {
            const idStr = String(inv._id);
            const dayMap = bySkuDay.get(idStr);
            const outSet = stockOutLast28.get(idStr) || new Set<string>();
            if (!dayMap) {
                  recentDailyByInvId.set(idStr, 0);
                  continue;
            }
            let totalUnits = 0;
            let activeDays = 0;
            for (const dk of enumerateDateKeys(last28Start, last28End)) {
                  if (outSet.has(dk)) continue;
                  activeDays++;
                  totalUnits += dayMap.get(dk)?.units || 0;
            }
            recentDailyByInvId.set(idStr, activeDays > 0 ? totalUnits / activeDays : 0);
      }

      const outputs: Array<{ event: ResolvedShopEvent; output: UpcomingEventOutput; maxUplift: number }> = [];

      for (const ev of candidateEvents) {
            // Recompute if stale (> 7 days) or missing
            const existingShopUplifts = await ShopEventUplift.find({
                  shopId,
                  eventName: ev.name,
            }).lean();

            const staleCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            if (existingShopUplifts.length === 0 || existingShopUplifts.some((u) => new Date(u.computedAt) < staleCutoff)) {
                  await computeAndStoreEventUpliftsForShop(shop, ev.name, now);
            }

            let shopUplifts = await ShopEventUplift.find({ shopId, eventName: ev.name }).lean();
            let source: 'shop_history' | 'network_median' = 'shop_history';

            if (!shopUplifts.length) {
                  // Fallback: anonymised regional median across >= 5 shops (Developer Notes §4 & §9)
                  const peerUplifts = await ShopEventUplift.find({
                        country,
                        $or: [{ region }, { region: null }],
                        eventName: ev.name,
                        shopId: { $ne: shopId },
                  }).lean();

                  const distinctShops = new Set(peerUplifts.map((p) => String(p.shopId)));
                  if (distinctShops.size >= 5) {
                        source = 'network_median';
                        const byCategory = new Map<string, { name: string; vals: number[] }>();
                        for (const p of peerUplifts) {
                              if (!p.categoryName && !p.categoryId) continue;
                              const cKey = p.categoryName || String(p.categoryId);
                              const bucket = byCategory.get(cKey) || { name: cKey, vals: [] };
                              bucket.vals.push(p.uplift);
                              byCategory.set(cKey, bucket);
                        }
                        shopUplifts = Array.from(byCategory.entries()).map(([cKey, bucket]) => ({
                              shopId,
                              country,
                              region,
                              eventName: ev.name,
                              categoryId: null,
                              categoryName: bucket.name || cKey,
                              inventoryId: null,
                              sku: null,
                              itemName: '',
                              uplift: median(bucket.vals),
                              sampleDays: 14,
                              yearsUsed: 1,
                              computedAt: now,
                        })) as any;
                  }
            }

            // Skip events with neither shop history nor >=5 peer network fallback (Developer Notes §6)
            if (!shopUplifts.length) continue;

            const categoryUplifts = shopUplifts
                  .filter((u) => !u.sku && u.uplift >= 1.1)
                  .sort((a, b) => b.uplift - a.uplift);
            const skuUpliftMap = new Map<string, number>();
            for (const u of shopUplifts) {
                  if (u.inventoryId) skuUpliftMap.set(String(u.inventoryId), u.uplift);
                  else if (u.sku) skuUpliftMap.set(u.sku, u.uplift);
            }

            const catUpliftById = new Map<string, number>();
            for (const c of categoryUplifts) {
                  if (c.categoryId) catUpliftById.set(String(c.categoryId), c.uplift);
            }

            const daysToCover = Math.max(1, diffDateKeysDays(todayKey, ev.endDate) + 1);
            const daysUntilStart = ev.daysAway;

            // Developer Notes §5: Suggested order quantity
            const suggestions: UpcomingSuggestionItem[] = [];
            for (const inv of inventories) {
                  const idStr = String(inv._id);
                  const supplierLead = inv.supplierId ? supplierLeadMap.get(String(inv.supplierId)) ?? 3 : 3;
                  // Show only when days_until_event_start <= supplier_lead_time + 7 and event hasn't started
                  if (daysUntilStart <= 0 || daysUntilStart > supplierLead + 7) continue;

                  const uplift =
                        skuUpliftMap.get(idStr) ??
                        (inv.sku ? skuUpliftMap.get(inv.sku) : undefined) ??
                        (inv.categoryId ? catUpliftById.get(String(inv.categoryId)) : undefined) ??
                        0;
                  if (uplift < 1.1) continue;

                  const recentDaily = recentDailyByInvId.get(idStr) || 0;
                  if (recentDaily <= 0) continue;

                  const forecastDaily = recentDaily * uplift;
                  const need = forecastDaily * daysToCover;
                  const safety = 0.2 * need;
                  const onHand = Math.max(0, Number(inv.quantity) || 0);
                  const onOrder =
                        onOrderMap.get(`id:${idStr}`)?.onOrderQty ||
                        (inv.sku ? onOrderMap.get(`sku:${String(inv.sku).toLowerCase()}`)?.onOrderQty : 0) ||
                        0;

                  const rawSuggest = need + safety - onHand - onOrder;
                  if (rawSuggest <= 0) continue;

                  const packSize = Math.max(1, Number(inv.itemsPerPack) || 1);
                  const qty = Math.ceil(rawSuggest / packSize) * packSize;
                  if (qty <= 0) continue;

                  const avgPrice = Math.max(0, Number(inv.expectedPrice ?? inv.salePrice ?? inv.purchasePrice) || 0);
                  const expectedExtraRevenue = (forecastDaily - recentDaily) * daysToCover * avgPrice;

                  suggestions.push({
                        inventoryId: idStr,
                        sku: String(inv.sku || ''),
                        name: String(inv.itemName || 'Item'),
                        qty,
                        expectedExtraRevenue,
                        packSize,
                  });
            }

            suggestions.sort((a, b) => b.expectedExtraRevenue - a.expectedExtraRevenue);
            const top3 = suggestions.slice(0, 3);

            const strongestCats = categoryUplifts.slice(0, 2);
            const maxUplift = Math.max(
                  ...shopUplifts.map((u) => u.uplift),
                  1.1
            );

            let insight = '';
            if (strongestCats.length >= 2) {
                  insight = `${source === 'network_median' ? 'Based on similar shops, ' : 'Last year, '}${strongestCats[0].categoryName || 'top items'} sold ${formatUpliftLabel(strongestCats[0].uplift)} and ${strongestCats[1].categoryName || 'other categories'} ${formatUpliftLabel(strongestCats[1].uplift)} in the ${ev.windowBeforeDays} days before.`;
            } else if (strongestCats.length === 1) {
                  insight = `${source === 'network_median' ? 'Based on similar shops, ' : 'Last year, '}${strongestCats[0].categoryName || 'popular items'} sold ${formatUpliftLabel(strongestCats[0].uplift)} around ${ev.name}.`;
            } else {
                  const topSku = shopUplifts.sort((a, b) => b.uplift - a.uplift)[0];
                  insight = `${source === 'network_median' ? 'Based on similar shops, ' : 'Last year, '}${topSku?.itemName || 'key items'} sold ${formatUpliftLabel(topSku?.uplift || 1.2)} ahead of ${ev.name}.`;
            }

            outputs.push({
                  event: ev,
                  maxUplift,
                  output: {
                        event_id: ev.eventId,
                        name: ev.name,
                        date: ev.startDate,
                        end_date: ev.endDate,
                        days_away: ev.daysAway,
                        confidence: ev.confidence,
                        insight,
                        source,
                        suggestions: top3,
                  },
            });
      }

      // Developer Notes §9: When two events overlap, count the uplift once and use the larger one
      const deduplicated: UpcomingEventOutput[] = [];
      for (const item of outputs) {
            const overlappingIdx = deduplicated.findIndex(
                  (kept) => !(item.event.endDate < kept.date || item.event.startDate > kept.end_date)
            );
            if (overlappingIdx === -1) {
                  deduplicated.push(item.output);
            } else {
                  const existingEntry = outputs.find((o) => o.output.event_id === deduplicated[overlappingIdx].event_id);
                  if (existingEntry && item.maxUplift > existingEntry.maxUplift) {
                        deduplicated[overlappingIdx] = item.output;
                  }
            }
      }

      return deduplicated
            .sort((a, b) => a.date.localeCompare(b.date))
            .slice(0, maxEvents);
};
