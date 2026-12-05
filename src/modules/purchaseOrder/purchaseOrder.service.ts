import { StatusCodes } from 'http-status-codes';
import { Types } from 'mongoose';
import AppError from '../../errors/AppError';
import sendEmail from '../../utils/sendEmail';
import { Inventory } from '../inventory/inventory.model';
import { Shop } from '../shop/shop.model';
import { buildShopScopeFilter, ensureDefaultShop, getShopkeeperId, resolveShopId } from '../shop/shop.utils';
import { Supplier } from '../supplier/supplier.model';
import { IPurchaseOrder, IPurchaseOrderItem } from './purchaseOrder.interface';
import { PurchaseOrder } from './purchaseOrder.model';

const escapeHtml = (value: unknown): string =>
      String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');

const formatMoney = (amount: number, currency = 'GBP'): string => {
      const symbol = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : '$';
      return `${symbol}${Number(amount || 0).toFixed(2)}`;
};

const generatePoNumber = async (): Promise<string> => {
      const now = new Date();
      const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
      const suffix = Math.floor(1000 + Math.random() * 9000);
      const candidate = `PO-${ym}-${suffix}`;
      const exists = await PurchaseOrder.exists({ poNumber: candidate });
      if (exists) {
            return `PO-${ym}-${Date.now().toString().slice(-5)}`;
      }
      return candidate;
};

const renderPurchaseOrderEmailHtml = (po: IPurchaseOrder, shop: any): string => {
      const shopName = shop?.shopName || 'imoscan Shop';
      const shopAddress = shop?.shopAddress || '';
      const shopPhone = shop?.whatsappNumber || shop?.storeSupport?.phone || '';
      const currency = po.currency || shop?.currency || 'GBP';
      const expectedStr = po.expectedDeliveryDate
            ? new Date(po.expectedDeliveryDate).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
              })
            : 'As soon as possible';

      const rowsHtml = po.items
            .map((item) => {
                  const lineTotal = (Number(item.orderQuantity) || 0) * (Number(item.unitCost) || 0);
                  return `
                  <tr>
                    <td style="padding:10px 8px;border-bottom:1px solid #F0F3EC;font-size:13px;color:#22432A;">
                      <strong>${escapeHtml(item.itemName)}</strong>
                      ${item.sku ? `<div style="font-size:11px;color:#8A998D;">SKU: ${escapeHtml(item.sku)}</div>` : ''}
                    </td>
                    <td align="center" style="padding:10px 8px;border-bottom:1px solid #F0F3EC;font-size:13px;font-weight:700;color:#22432A;">
                      ${item.orderQuantity}
                    </td>
                    <td align="right" style="padding:10px 8px;border-bottom:1px solid #F0F3EC;font-size:13px;color:#566A5B;">
                      ${item.unitCost > 0 ? escapeHtml(formatMoney(item.unitCost, currency)) : '—'}
                    </td>
                    <td align="right" style="padding:10px 8px;border-bottom:1px solid #F0F3EC;font-size:13px;font-weight:700;color:#22432A;">
                      ${lineTotal > 0 ? escapeHtml(formatMoney(lineTotal, currency)) : '—'}
                    </td>
                  </tr>`;
            })
            .join('');

      return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Purchase Order ${escapeHtml(po.poNumber)}</title></head>
<body style="margin:0;padding:0;background:#F2F5EE;font-family:'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F2F5EE;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#FFFFFF;border:1px solid #E7ECE2;border-radius:22px;overflow:hidden;">
        <tr><td style="background:linear-gradient(180deg,#F7FCF0 0%,#D3EEB4 100%);padding:26px 30px;">
          <div style="font-size:13px;font-weight:700;color:#557A45;">${escapeHtml(shopName)}</div>
          <h1 style="margin:8px 0 4px 0;font-size:24px;line-height:30px;color:#2F6A19;">Purchase Order ${escapeHtml(po.poNumber)}</h1>
          <div style="font-size:13px;color:#557A45;">Expected delivery: ${escapeHtml(expectedStr)}</div>
        </td></tr>
        <tr><td style="padding:24px 30px;">
          ${po.supplierName ? `<p style="margin:0 0 14px 0;font-size:14px;color:#22432A;">Hello <strong>${escapeHtml(po.supplierName)}</strong>, please find our stock order below:</p>` : ''}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
            <thead>
              <tr>
                <th align="left" style="padding:8px;border-bottom:2px solid #E7ECE2;font-size:11px;text-transform:uppercase;color:#8A998D;">Item</th>
                <th align="center" style="padding:8px;border-bottom:2px solid #E7ECE2;font-size:11px;text-transform:uppercase;color:#8A998D;">Qty</th>
                <th align="right" style="padding:8px;border-bottom:2px solid #E7ECE2;font-size:11px;text-transform:uppercase;color:#8A998D;">Unit cost</th>
                <th align="right" style="padding:8px;border-bottom:2px solid #E7ECE2;font-size:11px;text-transform:uppercase;color:#8A998D;">Total</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          ${po.subtotal > 0 ? `<div style="margin-top:16px;text-align:right;font-size:16px;font-weight:800;color:#2F6A19;">Estimated total: ${escapeHtml(formatMoney(po.subtotal, currency))}</div>` : ''}
          ${po.notes ? `<div style="margin-top:16px;padding:12px 14px;background:#F7FAF3;border:1px solid #E7ECE2;border-radius:12px;font-size:13px;color:#566A5B;"><strong>Notes:</strong> ${escapeHtml(po.notes)}</div>` : ''}
          <div style="margin-top:20px;padding-top:16px;border-top:1px solid #F0F3EC;font-size:12px;color:#8A998D;">
            ${escapeHtml(shopName)}${shopAddress ? ` · ${escapeHtml(shopAddress)}` : ''}${shopPhone ? ` · ${escapeHtml(shopPhone)}` : ''}
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
};

const createPurchaseOrder = async (user: any, payload: any) => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, payload.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;
      const shop = await Shop.findById(resolvedShopId).lean();

      let supplierId = payload.supplierId ? new Types.ObjectId(String(payload.supplierId)) : null;
      let supplierDoc: any = null;

      if (!supplierId && payload.newSupplier?.name) {
            supplierDoc = await Supplier.create({
                  name: String(payload.newSupplier.name).trim(),
                  phone: payload.newSupplier.phone ? String(payload.newSupplier.phone).trim() : undefined,
                  email: payload.newSupplier.email ? String(payload.newSupplier.email).trim().toLowerCase() : undefined,
                  address: payload.newSupplier.address ? String(payload.newSupplier.address).trim() : undefined,
                  notes: payload.newSupplier.notes ? String(payload.newSupplier.notes).trim() : undefined,
                  leadTimeDays: Number(payload.newSupplier.leadTimeDays) > 0 ? Number(payload.newSupplier.leadTimeDays) : 3,
                  createdBy: shopkeeperId,
                  shopId: resolvedShopId,
                  isActive: true,
            });
            supplierId = supplierDoc._id;
      } else if (supplierId) {
            supplierDoc = await Supplier.findOne({ _id: supplierId, createdBy: shopkeeperId }).lean();
            if (!supplierDoc) {
                  throw new AppError('Supplier not found', StatusCodes.NOT_FOUND);
            }
      }

      const rawItems = Array.isArray(payload.items) ? payload.items : [];
      if (rawItems.length === 0) {
            throw new AppError('At least one order item is required', StatusCodes.BAD_REQUEST);
      }

      const invIds = rawItems
            .map((item: any) => item.inventoryId)
            .filter((id: any) => id && Types.ObjectId.isValid(String(id)))
            .map((id: any) => new Types.ObjectId(String(id)));

      const inventories = invIds.length
            ? await Inventory.find({ _id: { $in: invIds }, userId: shopkeeperId }).lean()
            : [];
      const invMap = new Map(inventories.map((inv: any) => [String(inv._id), inv]));

      const items: IPurchaseOrderItem[] = rawItems.map((raw: any) => {
            const inv = raw.inventoryId ? invMap.get(String(raw.inventoryId)) : undefined;
            const orderQuantity = Math.max(1, Math.round(Number(raw.orderQuantity ?? raw.quantity ?? 1)));
            const unitCost = Math.max(0, Number(raw.unitCost ?? inv?.purchasePrice ?? 0));
            const packSize = Math.max(1, Math.round(Number(raw.packSize ?? inv?.itemsPerPack ?? 1)));
            return {
                  inventoryId: inv ? inv._id : raw.inventoryId && Types.ObjectId.isValid(String(raw.inventoryId)) ? new Types.ObjectId(String(raw.inventoryId)) : undefined,
                  sku: String(raw.sku ?? inv?.sku ?? '').trim(),
                  itemName: String(raw.itemName ?? inv?.itemName ?? '').trim() || 'Inventory item',
                  currentStock: Math.max(0, Number(raw.currentStock ?? inv?.quantity ?? 0)),
                  orderQuantity,
                  receivedQuantity: 0,
                  unitCost,
                  packSize,
            };
      });

      const subtotal = parseFloat(
            items.reduce((sum, item) => sum + item.orderQuantity * item.unitCost, 0).toFixed(2)
      );
      const leadTimeDays = Number(supplierDoc?.leadTimeDays) > 0 ? Number(supplierDoc.leadTimeDays) : 3;
      const expectedDeliveryDate = payload.expectedDeliveryDate
            ? new Date(payload.expectedDeliveryDate)
            : new Date(Date.now() + leadTimeDays * 24 * 60 * 60 * 1000);

      const poNumber = await generatePoNumber();
      const po = await PurchaseOrder.create({
            poNumber,
            shopkeeperId,
            shopId: resolvedShopId,
            supplierId,
            supplierName: String(payload.supplierName ?? supplierDoc?.name ?? '').trim(),
            supplierEmail: String(payload.supplierEmail ?? supplierDoc?.email ?? '').trim().toLowerCase(),
            supplierPhone: String(payload.supplierPhone ?? supplierDoc?.phone ?? '').trim(),
            items,
            notes: String(payload.notes ?? '').trim(),
            currency: String(payload.currency ?? shop?.currency ?? 'GBP').toUpperCase(),
            subtotal,
            status: 'draft',
            expectedDeliveryDate,
            createdBy: user._id || shopkeeperId,
      });

      if (payload.sendEmailNow && (po.supplierEmail || payload.supplierEmail)) {
            return await sendPurchaseOrderEmail(user, String(po._id), payload.supplierEmail);
      }

      return po;
};

const getPurchaseOrders = async (user: any, query: { shopId?: string; status?: string; page?: number; limit?: number }) => {
      const shopkeeperId = getShopkeeperId(user);
      const filter: Record<string, unknown> = await buildShopScopeFilter(
            shopkeeperId.toString(),
            query.shopId,
            'shopkeeperId',
            'shopId'
      );
      if (query.status) {
            filter.status = query.status;
      }

      const page = Math.max(1, Number(query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
      const skip = (page - 1) * limit;

      const [purchaseOrders, total] = await Promise.all([
            PurchaseOrder.find(filter).populate('supplierId', 'name email phone leadTimeDays').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
            PurchaseOrder.countDocuments(filter),
      ]);

      return {
            purchaseOrders,
            meta: {
                  total,
                  page,
                  limit,
                  totalPage: Math.ceil(total / limit),
            },
      };
};

const getPurchaseOrderById = async (user: any, id: string) => {
      const shopkeeperId = getShopkeeperId(user);
      const po = await PurchaseOrder.findOne({ _id: id, shopkeeperId })
            .populate('supplierId', 'name email phone address leadTimeDays')
            .lean();
      if (!po) {
            throw new AppError('Purchase order not found', StatusCodes.NOT_FOUND);
      }
      return po;
};

const sendPurchaseOrderEmail = async (user: any, id: string, overrideEmail?: string) => {
      const shopkeeperId = getShopkeeperId(user);
      const po = await PurchaseOrder.findOne({ _id: id, shopkeeperId });
      if (!po) {
            throw new AppError('Purchase order not found', StatusCodes.NOT_FOUND);
      }

      const recipientEmail = String(overrideEmail || po.supplierEmail || '').trim().toLowerCase();
      if (!recipientEmail) {
            throw new AppError('Supplier email address is required to send purchase order', StatusCodes.BAD_REQUEST);
      }

      const shop = await Shop.findById(po.shopId).lean();
      const html = renderPurchaseOrderEmailHtml(po.toObject(), shop);
      const result = await sendEmail({
            to: recipientEmail,
            subject: `Purchase Order ${po.poNumber} from ${shop?.shopName || 'imoscan'}`,
            html,
            fromName: shop?.shopName || 'imoscan',
      });

      if (!result.success) {
            throw new AppError(result.error || 'Failed to send purchase order email', StatusCodes.BAD_GATEWAY);
      }

      po.supplierEmail = recipientEmail;
      if (po.status === 'draft') {
            po.status = 'sent';
      }
      po.sentVia = 'email';
      po.sentAt = po.sentAt || new Date();
      await po.save();
      return po;
};

const markPurchaseOrderShared = async (user: any, id: string, via: 'whatsapp' | 'pdf') => {
      const shopkeeperId = getShopkeeperId(user);
      const po = await PurchaseOrder.findOne({ _id: id, shopkeeperId });
      if (!po) {
            throw new AppError('Purchase order not found', StatusCodes.NOT_FOUND);
      }
      if (po.status === 'draft') {
            po.status = 'sent';
      }
      po.sentVia = via;
      po.sentAt = po.sentAt || new Date();
      await po.save();
      return po;
};

const receivePurchaseOrder = async (
      user: any,
      id: string,
      receivedQuantities?: Array<{ inventoryId?: string; sku?: string; receivedQuantity: number }>
) => {
      const shopkeeperId = getShopkeeperId(user);
      const po = await PurchaseOrder.findOne({ _id: id, shopkeeperId });
      if (!po) {
            throw new AppError('Purchase order not found', StatusCodes.NOT_FOUND);
      }
      if (po.status === 'cancelled') {
            throw new AppError('Cannot receive a cancelled purchase order', StatusCodes.BAD_REQUEST);
      }

      const now = new Date();
      let allReceived = true;

      for (const item of po.items) {
            const override = receivedQuantities?.find(
                  (r) =>
                        (item.inventoryId && r.inventoryId && String(r.inventoryId) === String(item.inventoryId)) ||
                        (item.sku && r.sku && r.sku === item.sku)
            );
            const targetTotalReceived = override
                  ? Math.max(0, Math.round(Number(override.receivedQuantity)))
                  : item.orderQuantity;
            const delta = Math.max(0, targetTotalReceived - (item.receivedQuantity || 0));

            if (delta > 0 && item.inventoryId) {
                  await Inventory.updateOne(
                        { _id: item.inventoryId, userId: shopkeeperId },
                        { $inc: { quantity: delta } }
                  );
            }
            item.receivedQuantity = Math.max(item.receivedQuantity || 0, targetTotalReceived);
            if (item.receivedQuantity < item.orderQuantity) {
                  allReceived = false;
            }
      }

      po.status = allReceived ? 'received' : 'partial';
      if (allReceived) {
            po.receivedAt = now;
            // Learn supplier lead time from sentAt -> receivedAt (Developer Notes §2)
            if (po.supplierId && po.sentAt) {
                  const elapsedDays = Math.max(
                        1,
                        Math.round((now.getTime() - new Date(po.sentAt).getTime()) / (24 * 60 * 60 * 1000))
                  );
                  const supplier = await Supplier.findById(po.supplierId);
                  if (supplier) {
                        const prev = Number(supplier.leadTimeDays) || 3;
                        supplier.leadTimeDays = Math.max(1, Math.round(prev * 0.6 + elapsedDays * 0.4));
                        await supplier.save();
                  }
            }
      }

      await po.save();
      return po;
};

export const getOnOrderQuantities = async (
      shopkeeperId: Types.ObjectId | string,
      shopId: Types.ObjectId | string
): Promise<Map<string, { onOrderQty: number; expectedDeliveryDate: Date | null }>> => {
      const openPos = await PurchaseOrder.find({
            shopkeeperId: new Types.ObjectId(String(shopkeeperId)),
            shopId: new Types.ObjectId(String(shopId)),
            status: { $in: ['sent', 'partial'] },
      })
            .select('items expectedDeliveryDate')
            .lean();

      const map = new Map<string, { onOrderQty: number; expectedDeliveryDate: Date | null }>();
      for (const po of openPos) {
            for (const item of po.items || []) {
                  const remaining = Math.max(0, (item.orderQuantity || 0) - (item.receivedQuantity || 0));
                  if (remaining <= 0) continue;
                  const keys = [
                        item.inventoryId ? `id:${String(item.inventoryId)}` : '',
                        item.sku ? `sku:${String(item.sku).toLowerCase()}` : '',
                  ].filter(Boolean);
                  for (const key of keys) {
                        const existing = map.get(key) || { onOrderQty: 0, expectedDeliveryDate: null };
                        existing.onOrderQty += remaining;
                        if (
                              po.expectedDeliveryDate &&
                              (!existing.expectedDeliveryDate ||
                                    new Date(po.expectedDeliveryDate) < existing.expectedDeliveryDate)
                        ) {
                              existing.expectedDeliveryDate = new Date(po.expectedDeliveryDate);
                        }
                        map.set(key, existing);
                  }
            }
      }
      return map;
};

const getLowStockPrefill = async (user: any, query: { shopId?: string; itemIds?: string }) => {
      const shopkeeperId = getShopkeeperId(user);
      const resolvedShopId = (await resolveShopId(shopkeeperId, query.shopId)) || (await ensureDefaultShop(shopkeeperId))._id;
      const scopeFilter = await buildShopScopeFilter(shopkeeperId.toString(), String(resolvedShopId), 'userId', 'storeId');

      const specificIds = query.itemIds
            ? query.itemIds
                    .split(',')
                    .map((s) => s.trim())
                    .filter((s) => Types.ObjectId.isValid(s))
                    .map((s) => new Types.ObjectId(s))
            : [];

      const invFilter: Record<string, any> = {
            ...scopeFilter,
            status: { $ne: 'draft' },
            type: { $ne: 'sold' },
      };

      if (specificIds.length > 0) {
            invFilter._id = { $in: specificIds };
      } else {
            invFilter.$expr = { $lte: [{ $ifNull: ['$quantity', 0] }, { $ifNull: ['$minStockLevel', 0] }] };
      }

      const items = await Inventory.find(invFilter)
            .select('itemName sku quantity minStockLevel purchasePrice expectedPrice itemsPerPack supplierId')
            .sort({ quantity: 1 })
            .limit(50)
            .lean();

      const onOrderMap = await getOnOrderQuantities(shopkeeperId, resolvedShopId);

      return items.map((inv: any) => {
            const onOrder = onOrderMap.get(`id:${String(inv._id)}`)?.onOrderQty || 0;
            const current = Math.max(0, Number(inv.quantity) || 0);
            const reorderAt = Math.max(0, Number(inv.minStockLevel) || 0);
            const packSize = Math.max(1, Number(inv.itemsPerPack) || 1);
            const target = Math.max(reorderAt * 2, reorderAt + 5, 5);
            const rawNeed = Math.max(1, target - current - onOrder);
            const suggestedQty = Math.ceil(rawNeed / packSize) * packSize;
            return {
                  inventoryId: String(inv._id),
                  sku: inv.sku || '',
                  itemName: inv.itemName,
                  currentStock: current,
                  minStockLevel: reorderAt,
                  onOrderQty: onOrder,
                  unitCost: Number(inv.purchasePrice) || 0,
                  packSize,
                  suggestedQuantity: suggestedQty,
                  supplierId: inv.supplierId ? String(inv.supplierId) : null,
            };
      });
};

const purchaseOrderService = {
      createPurchaseOrder,
      getPurchaseOrders,
      getPurchaseOrderById,
      sendPurchaseOrderEmail,
      markPurchaseOrderShared,
      receivePurchaseOrder,
      getOnOrderQuantities,
      getLowStockPrefill,
};

export default purchaseOrderService;
