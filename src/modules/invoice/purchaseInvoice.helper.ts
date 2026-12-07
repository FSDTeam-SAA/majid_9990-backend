import crypto from 'crypto';
import * as fs from 'fs';
import { StatusCodes } from 'http-status-codes';
import { Types } from 'mongoose';
import AppError from '../../errors/AppError';
import { uploadToCloudinary } from '../../utils/cloudinary';
import cashManagementService from '../cashManagement/cashManagement.service';
import { Consent } from '../consent/consent.model';
import { AuditLog } from '../customer/auditLog.model';
import { Customer } from '../customer/customer.model';
import { Category } from '../inventory/category/category.model';
import { Inventory } from '../inventory/inventory.model';
import { Shop } from '../shop/shop.model';
import { User } from '../user/user.model';
import {
      IInvoice,
      IInvoiceIdImages,
      IInvoicePurchaseLineSnapshot,
      IPurchaseIdVerification,
      IPurchasePayoutDetails,
      IPurchaseUnitRecord,
} from './invoice.interface';
import { Invoice } from './invoice.model';

export const ALLOWED_CONDITIONS = new Set(['New', 'A', 'B', 'C', 'Faulty', 'new', 'a', 'b', 'c', 'faulty']);

export const isAuthorizedIdViewer = (user?: { role?: string; jobRole?: string } | null): boolean => {
      if (!user) return false;
      const role = String(user.role || '').trim().toLowerCase();
      if (role === 'shopkeeper' || role === 'admin') return true;
      if (role === 'staff') {
            const jobRole = String(user.jobRole || '').trim().toLowerCase();
            return /(manager|supervisor|owner|admin)/i.test(jobRole);
      }
      return false;
};

export const maskIdNumberValue = (raw?: string | null): string => {
      const clean = String(raw || '').trim();
      if (!clean) return '';
      if (clean.length <= 4) return '•'.repeat(clean.length);
      return `${clean.slice(0, 5)}${'•'.repeat(Math.max(4, clean.length - 5))}`;
};

export const maskBankAccountNumber = (raw?: string | null): string => {
      const clean = String(raw || '').replace(/\s+/g, '');
      if (!clean) return '';
      if (clean.length <= 4) return '•'.repeat(clean.length);
      return `••••${clean.slice(-4)}`;
};

/**
 * Redacts full ID image URLs from non-manager viewers and strips all ID photos
 * and full bank details when building customer-facing views/outputs.
 */
export const applyPurchaseAccessFilter = <T extends Record<string, any>>(
      invoice: T,
      viewer?: { role?: string; jobRole?: string; customerFacing?: boolean } | null
): T => {
      if (!invoice) return invoice;
      const clone: any =
            typeof (invoice as any).toObject === 'function' ? (invoice as any).toObject() : { ...invoice };

      if (viewer?.customerFacing) {
            delete clone.idImages;
            if (clone.bankDetails) {
                  clone.bankDetails = {
                        bankName: clone.bankDetails.bankName || null,
                        accountNumber: clone.bankDetails.accountNumber
                              ? maskBankAccountNumber(clone.bankDetails.accountNumber)
                              : null,
                  };
            }
            if (clone.paymentDetails) {
                  clone.paymentDetails = {
                        ...clone.paymentDetails,
                        accountNumber: clone.paymentDetails.accountNumber
                              ? maskBankAccountNumber(clone.paymentDetails.accountNumber)
                              : undefined,
                        bankAccountNumber: undefined,
                        sortCode: undefined,
                  };
            }
            return clone as T;
      }

      if (viewer && !isAuthorizedIdViewer(viewer) && clone.idImages) {
            clone.idImages = {
                  hasFront: Boolean(clone.idImages.front?.url),
                  hasBack: Boolean(clone.idImages.back?.url),
                  deleteAfter: clone.idImages.deleteAfter || clone.idImageDeleteAfter || null,
                  isDeleted: Boolean(clone.idImages.isDeleted),
                  restrictedToManagers: true,
                  front: null,
                  back: null,
            };
      }

      return clone as T;
};

export const isValidImeiLuhn = (imei: string): boolean => {
      const digits = imei.replace(/\D/g, '');
      if (digits.length !== 15) return false;
      let sum = 0;
      for (let i = 0; i < 15; i++) {
            let d = Number(digits[i]);
            if (i % 2 === 1) {
                  d *= 2;
                  if (d > 9) d -= 9;
            }
            sum += d;
      }
      return sum % 10 === 0;
};

export const validateAndNormalizePurchaseItems = (
      rawItems: unknown[]
): IInvoicePurchaseLineSnapshot[] => {
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
            throw new AppError('At least one purchase item is required', StatusCodes.BAD_REQUEST);
      }

      return rawItems.map((raw: any, index: number) => {
            const categoryKey = String(raw.categoryKey || 'accessories').trim().toLowerCase();
            const productName = String(
                  raw.productSnapshot?.deviceName || raw.deviceName || raw.name || ''
            ).trim();
            if (!productName) {
                  throw new AppError(`Item #${index + 1}: Product name is required`, StatusCodes.BAD_REQUEST);
            }

            const quantity = Math.floor(Number(raw.quantity ?? 1));
            if (!Number.isFinite(quantity) || quantity < 1) {
                  throw new AppError(`Item #${index + 1}: Quantity must be at least 1`, StatusCodes.BAD_REQUEST);
            }

            const unitCost = Number(raw.unitCost ?? 0);
            if (!Number.isFinite(unitCost) || unitCost < 0) {
                  throw new AppError(`Item #${index + 1}: Agreed purchase price must be non-negative`, StatusCodes.BAD_REQUEST);
            }

            const attrs = raw.categoryAttributes && typeof raw.categoryAttributes === 'object'
                  ? { ...raw.categoryAttributes }
                  : {};

            if (categoryKey !== 'vapes') {
                  const cond = String(attrs.condition || 'A').trim();
                  if (!ALLOWED_CONDITIONS.has(cond)) {
                        throw new AppError(
                              `Item #${index + 1}: Condition must be New, A, B, C, or Faulty`,
                              StatusCodes.BAD_REQUEST
                        );
                  }
                  attrs.condition = cond === 'faulty' ? 'Faulty' : cond === 'new' ? 'New' : cond.toUpperCase();
            }

            if (categoryKey === 'phones' && attrs.batteryHealth !== undefined && attrs.batteryHealth !== '') {
                  const bh = Number(String(attrs.batteryHealth).replace(/%/g, '').trim());
                  if (!Number.isFinite(bh) || bh < 1 || bh > 100) {
                        throw new AppError(
                              `Item #${index + 1}: Battery health must be between 1% and 100%`,
                              StatusCodes.BAD_REQUEST
                        );
                  }
                  attrs.batteryHealth = Math.round(bh);
            }

            const identifiers: IPurchaseUnitRecord[] = Array.isArray(raw.identifiers)
                  ? raw.identifiers.map((u: any) => {
                          const imei = String(u?.imeiNumber || '').trim();
                          if (imei && !/^\d{15}$/.test(imei)) {
                                throw new AppError(
                                      `Item #${index + 1}: IMEI must be 15 digits`,
                                      StatusCodes.BAD_REQUEST
                                );
                          }
                          return {
                                imeiNumber: imei || undefined,
                                serialNumber: String(u?.serialNumber || '').trim() || undefined,
                                blacklistStatus: u?.blacklistStatus || 'unavailable',
                                activationStatus: u?.activationStatus || 'unavailable',
                                lockStatus: u?.lockStatus || 'unavailable',
                                checkMessage: u?.checkMessage ? String(u.checkMessage).trim() : undefined,
                          };
                    })
                  : [];

            const lineTotal = Math.round(unitCost * quantity * 100) / 100;

            return {
                  lineId: String(raw.lineId || `line_${index + 1}_${crypto.randomBytes(4).toString('hex')}`),
                  categoryKey,
                  subType: raw.subType ? String(raw.subType).trim() : undefined,
                  masterCatalogueId: raw.masterCatalogueId ? String(raw.masterCatalogueId).trim() : undefined,
                  catalogueBarcode: raw.catalogueBarcode ? String(raw.catalogueBarcode).trim() : undefined,
                  variantKey: raw.variantKey ? String(raw.variantKey).trim() : undefined,
                  productSnapshot: {
                        deviceName: productName,
                        brand: raw.productSnapshot?.brand || raw.brand || undefined,
                        model: raw.productSnapshot?.model || raw.model || undefined,
                        modelNumber: raw.productSnapshot?.modelNumber || raw.modelNumber || undefined,
                        partNumber: raw.productSnapshot?.partNumber || raw.partNumber || undefined,
                        upc: raw.productSnapshot?.upc || raw.upc || undefined,
                        ean: raw.productSnapshot?.ean || raw.ean || undefined,
                        sku: raw.productSnapshot?.sku || raw.sku || undefined,
                        imageUrl: raw.productSnapshot?.imageUrl || raw.imageUrl || undefined,
                        year: raw.productSnapshot?.year ? Number(raw.productSnapshot.year) : undefined,
                        specs: raw.productSnapshot?.specs || undefined,
                  },
                  categoryAttributes: attrs,
                  quantity,
                  unitCost,
                  lineTotal,
                  marketGuidePrice:
                        raw.marketGuidePrice !== undefined && raw.marketGuidePrice !== null && raw.marketGuidePrice !== ''
                              ? Number(raw.marketGuidePrice)
                              : undefined,
                  notes: raw.notes ? String(raw.notes).trim() : undefined,
                  identifiers,
                  addToInventory: raw.addToInventory !== undefined ? Boolean(raw.addToInventory) : true,
                  linkedInventoryId: raw.linkedInventoryId ? String(raw.linkedInventoryId) : undefined,
            };
      });
};

export const computePurchaseTotals = (
      items: IInvoicePurchaseLineSnapshot[],
      shop?: { taxEnabled?: boolean; taxName?: string; taxPercentage?: number; taxIncludedInPrice?: boolean } | null
) => {
      const subtotal = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
      const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

      // Customer second-hand purchases normally operate under VAT Margin Scheme (£0.00 tax added),
      // while honouring shop tax settings if explicitly configured as exclusive tax.
      const taxEnabled = Boolean(shop?.taxEnabled) && Number(shop?.taxPercentage) > 0;
      const taxIncluded = shop?.taxIncludedInPrice !== undefined ? Boolean(shop.taxIncludedInPrice) : true;
      const taxRate = taxEnabled ? Number(shop?.taxPercentage || 0) : 0;
      const taxAmount = taxEnabled && !taxIncluded ? Math.round(subtotal * (taxRate / 100) * 100) / 100 : 0;
      const taxName = shop?.taxEnabled && shop?.taxName ? shop.taxName : 'VAT (margin scheme)';
      const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

      return {
            itemCount,
            subtotal,
            taxAmount,
            taxName,
            taxIncludedInPrice: taxIncluded,
            totalAmount,
      };
};

export const generateNextPurchaseNumber = async (shopkeeperId: Types.ObjectId): Promise<string> => {
      const latest = await Invoice.find({
            shopkeeperId,
            invoiceNumber: { $regex: /^PI-\d+$/ },
      })
            .select('invoiceNumber')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

      let maxNum = 0;
      for (const row of latest) {
            const match = String(row.invoiceNumber || '').match(/^PI-(\d+)$/);
            if (match?.[1]) {
                  const n = parseInt(match[1], 10);
                  if (n > maxNum) maxNum = n;
            }
      }

      return `PI-${String(maxNum + 1).padStart(5, '0')}`;
};

const CATEGORY_KEY_TO_NAME: Record<string, string> = {
      phones: 'Smartphones',
      laptops: 'Laptops',
      tablets: 'Tablets',
      vapes: 'Vapes',
      gaming: 'Gaming',
      toys: 'Toys',
      'health-beauty': 'Health & Beauty',
      'home-appliances': 'Home Appliances',
      cameras: 'Cameras',
      drones: 'Drones',
      accessories: 'Accessories',
      smartwatches: 'Accessories',
      audio: 'Audio',
      'tvs-monitors': 'TVs & Monitors',
      components: 'Components',
};

const buildInventoryDocFromLine = async (
      line: IInvoicePurchaseLineSnapshot,
      shopkeeperId: Types.ObjectId,
      shopId: Types.ObjectId | null
) => {
      const snap = line.productSnapshot;
      const attrs = line.categoryAttributes || {};
      const preferredCatName = CATEGORY_KEY_TO_NAME[line.categoryKey] || 'Accessories';

      let categoryDoc = await Category.findOne({
            $and: [
                  { $or: [{ shopkeeperId }, { isDefault: true }] },
                  { $or: [{ key: line.categoryKey }, { name: new RegExp(`^${preferredCatName}$`, 'i') }] },
            ],
      })
            .select('_id')
            .lean();

      if (!categoryDoc) {
            categoryDoc = await Category.findOne({ isDefault: true }).select('_id').lean();
      }

      const firstUnit = line.identifiers?.[0];
      const unitsPayload =
            line.identifiers && line.identifiers.length > 0
                  ? line.identifiers.map((u) => ({
                          imeiNumber: u.imeiNumber,
                          serialNumber: u.serialNumber,
                          condition: attrs.condition,
                          batteryHealth: attrs.batteryHealth,
                          costPrice: line.unitCost,
                          status: 'available',
                    }))
                  : [];

      return {
            itemName: snap.deviceName,
            sku: line.catalogueBarcode || snap.upc || snap.ean || snap.sku || undefined,
            masterCatalogueId:
                  line.masterCatalogueId && Types.ObjectId.isValid(line.masterCatalogueId)
                        ? new Types.ObjectId(line.masterCatalogueId)
                        : undefined,
            categoryId: categoryDoc?._id,
            brand: snap.brand,
            modelNumber: snap.modelNumber,
            color: attrs.color ? [String(attrs.color)] : [],
            storage: attrs.storage ? [String(attrs.storage)] : [],
            imeiNumber: firstUnit?.imeiNumber || undefined,
            serialNumber: firstUnit?.serialNumber || undefined,
            userId: shopkeeperId,
            shopId: shopId || undefined,
            quantity: line.quantity,
            buyingPrice: line.unitCost,
            expectedPrice: line.unitCost > 0 ? Math.round(line.unitCost * 1.25 * 100) / 100 : 0,
            currentState: attrs.condition ? `Grade ${attrs.condition}` : 'Pre-owned',
            image: snap.imageUrl ? { url: snap.imageUrl } : undefined,
            categoryAttributes: {
                  ...attrs,
                  upc: snap.upc,
                  ean: snap.ean,
                  partNumber: snap.partNumber,
                  modelNumber: snap.modelNumber,
                  categoryKey: line.categoryKey,
                  subType: line.subType,
            },
            units: unitsPayload,
      };
};

export const linkPurchaseLinesToInventory = async (
      invoice: any,
      shopkeeperId: Types.ObjectId,
      shopId: Types.ObjectId | null
): Promise<{ linkedCount: number; purchaseItems: IInvoicePurchaseLineSnapshot[] }> => {
      const items: IInvoicePurchaseLineSnapshot[] = Array.isArray(invoice.purchaseItems)
            ? invoice.purchaseItems
            : [];
      let linkedCount = 0;
      const itemsIds = new Set<string>(
            Array.isArray(invoice.itemsIds) ? invoice.itemsIds.map((id: any) => String(id)) : []
      );

      for (const line of items) {
            if (line.addToInventory === false) continue;
            if (line.linkedInventoryId && Types.ObjectId.isValid(line.linkedInventoryId)) {
                  const existing = await Inventory.findById(line.linkedInventoryId).select('_id').lean();
                  if (existing) {
                        itemsIds.add(String(existing._id));
                        continue;
                  }
            }

            const docPayload = await buildInventoryDocFromLine(line, shopkeeperId, shopId);
            const created = await Inventory.create(docPayload);
            line.linkedInventoryId = String(created._id);
            itemsIds.add(String(created._id));
            linkedCount++;
      }

      if (linkedCount > 0) {
            await Invoice.findByIdAndUpdate(invoice._id, {
                  $set: {
                        purchaseItems: items,
                        itemsIds: Array.from(itemsIds).map((id) => new Types.ObjectId(id)),
                  },
            });
      }

      return { linkedCount, purchaseItems: items };
};

export const upsertPurchaseDraft = async (
      user: { _id?: any; id?: any; shopkeeperId?: any; role?: string; jobRole?: string },
      shopIdStr: string | null,
      payload: Record<string, any>
) => {
      const shopkeeperId = new Types.ObjectId(
            user.role === 'staff' && user.shopkeeperId ? String(user.shopkeeperId) : String(user._id || user.id)
      );
      const shopId = shopIdStr && Types.ObjectId.isValid(shopIdStr) ? new Types.ObjectId(shopIdStr) : null;

      const rawItems = typeof payload.purchaseItems === 'string'
            ? JSON.parse(payload.purchaseItems)
            : payload.purchaseItems;
      const purchaseItems = validateAndNormalizePurchaseItems(rawItems);

      const shop = shopId ? await Shop.findById(shopId).lean() : await Shop.findOne({ shopkeeperId, isDefault: true }).lean();
      const userDoc = await User.findById(shopkeeperId).select('currency').lean();
      const totals = computePurchaseTotals(purchaseItems, shop);
      const currency = String(payload.currency || shop?.currency || userDoc?.currency || 'GBP').toUpperCase();
      const termsVersion = shop?.purchaseTerms?.version || '2026-12-01';
      const termsBullets =
            shop?.purchaseTerms?.bullets && shop.purchaseTerms.bullets.length > 0
                  ? shop.purchaseTerms.bullets
                  : [
                          'They own the item and have the right to sell it',
                          'It is not stolen, financed or blocked',
                          'Accounts (iCloud / Google) are removed',
                    ];

      let consentInvalidated = false;
      let existingDraft: any = null;
      if (payload.draftId && Types.ObjectId.isValid(String(payload.draftId))) {
            existingDraft = await Invoice.findOne({
                  _id: new Types.ObjectId(String(payload.draftId)),
                  shopkeeperId,
            });
      }

      if (existingDraft && !existingDraft.isDraft) {
            throw new AppError('Finalized invoices cannot be modified through draft save', StatusCodes.CONFLICT);
      }

      let consentIdToKeep = existingDraft?.tradeInConsentId || null;
      if (consentIdToKeep) {
            const linkedConsent = await Consent.findById(consentIdToKeep);
            const prevHash = JSON.stringify(
                  (existingDraft.purchaseItems || []).map((i: any) => ({
                        n: i.productSnapshot?.deviceName,
                        q: i.quantity,
                        c: i.unitCost,
                  }))
            );
            const nextHash = JSON.stringify(
                  purchaseItems.map((i) => ({ n: i.productSnapshot.deviceName, q: i.quantity, c: i.unitCost }))
            );
            const amountChanged = Math.abs(Number(existingDraft.totalAmount || 0) - totals.totalAmount) > 0.01;
            const termsChanged = existingDraft.purchaseTermsSnapshot?.version !== termsVersion;

            if (prevHash !== nextHash || amountChanged || termsChanged) {
                  consentInvalidated = true;
                  consentIdToKeep = null;
                  if (linkedConsent && linkedConsent.status !== 'declined') {
                        linkedConsent.status = 'expired';
                        await linkedConsent.save();
                  }
            }
      }

      const customerId =
            payload.customerInfo && Types.ObjectId.isValid(String(payload.customerInfo))
                  ? new Types.ObjectId(String(payload.customerInfo))
                  : existingDraft?.customerInfo || null;

      const draftReference =
            existingDraft?.draftReference ||
            `PI-DRAFT-${crypto.randomInt(10000, 99999)}`;

      const updateFields: Record<string, any> = {
            shopkeeperId,
            shopId: shop?._id || shopId || null,
            type: 'purchase',
            isDraft: true,
            draftReference,
            customerInfo: customerId,
            purchaseItems,
            totalAmount: totals.totalAmount,
            dueAmount: totals.totalAmount,
            amountPaid: 0,
            tax: totals.taxAmount,
            taxName: totals.taxName,
            taxIncludedInPrice: totals.taxIncludedInPrice,
            currency,
            paymentStatus: 'due',
            tradeInConsentId: consentIdToKeep,
            purchaseTermsSnapshot: {
                  version: termsVersion,
                  bullets: termsBullets,
            },
            invoice: existingDraft?.invoice || {
                  public_id: `draft_${Date.now()}`,
                  url: 'https://imoscan.com/receipt/draft.pdf',
                  resource_type: 'raw',
            },
      };

      const saved = existingDraft
            ? await Invoice.findByIdAndUpdate(existingDraft._id, { $set: updateFields }, { new: true }).populate('customerInfo').lean()
            : await Invoice.create(updateFields);

      return {
            draft: applyPurchaseAccessFilter(saved as any, user),
            totals,
            consentInvalidated,
            termsVersion,
            termsBullets,
      };
};

export const completePurchasePayout = async (
      user: { _id?: any; id?: any; shopkeeperId?: any; role?: string; jobRole?: string; actorId?: any; actorName?: string },
      shopIdStr: string | null,
      payload: Record<string, any>,
      files?: {
            invoiceFile?: Express.Multer.File;
            nidFront?: Express.Multer.File;
            nidBack?: Express.Multer.File;
      }
) => {
      const shopkeeperId = new Types.ObjectId(
            user.role === 'staff' && user.shopkeeperId ? String(user.shopkeeperId) : String(user._id || user.id)
      );
      const shopId = shopIdStr && Types.ObjectId.isValid(shopIdStr) ? new Types.ObjectId(shopIdStr) : null;
      const idempotencyKey = String(payload.idempotencyKey || '').trim() || undefined;

      // 1. Idempotency check: retry of an already completed payout returns saved record directly
      if (idempotencyKey) {
            const existingCompleted = await Invoice.findOne({
                  shopkeeperId,
                  idempotencyKey,
                  isDraft: false,
            })
                  .populate('customerInfo')
                  .lean();
            if (existingCompleted) {
                  return {
                        invoice: applyPurchaseAccessFilter(existingCompleted, user),
                        idempotentReplay: true,
                  };
            }
      }

      const rawItems = typeof payload.purchaseItems === 'string'
            ? JSON.parse(payload.purchaseItems)
            : payload.purchaseItems;
      const purchaseItems = validateAndNormalizePurchaseItems(rawItems);
      const shop = shopId ? await Shop.findById(shopId).lean() : await Shop.findOne({ shopkeeperId, isDefault: true }).lean();
      const userDoc = await User.findById(shopkeeperId).select('currency invoiceTemplate').lean();
      const totals = computePurchaseTotals(purchaseItems, shop);
      const currency = String(payload.currency || shop?.currency || userDoc?.currency || 'GBP').toUpperCase();
      const termsVersion = String(payload.termsVersion || shop?.purchaseTerms?.version || '2026-12-01');

      // 2. Validate Customer + Approved Consent bound to this total & terms version (Screen 06 & 08)
      const customerId =
            payload.customerInfo && Types.ObjectId.isValid(String(payload.customerInfo))
                  ? new Types.ObjectId(String(payload.customerInfo))
                  : null;
      if (!customerId) {
            throw new AppError('Customer record is required before completing purchase', StatusCodes.BAD_REQUEST);
      }

      const consentId = String(payload.tradeInConsentId || payload.consentId || '').trim();
      let consentDoc: any = null;
      if (consentId) {
            if (!Types.ObjectId.isValid(consentId)) {
                  throw new AppError('Invalid customer consent ID', StatusCodes.BAD_REQUEST);
            }
            consentDoc = await Consent.findById(consentId);
            if (!consentDoc) {
                  throw new AppError('Customer consent record not found', StatusCodes.NOT_FOUND);
            }
            if (consentDoc.status !== 'approved') {
                  throw new AppError('Customer must accept the terms and verify the 6-digit code before payout', StatusCodes.FORBIDDEN);
            }
            if (Math.abs(Number(consentDoc.agreedValue) - totals.totalAmount) > 0.01) {
                  throw new AppError('Invoice payout total does not match customer approved consent amount. Re-verify consent.', StatusCodes.CONFLICT);
            }
            if (consentDoc.termsVersion && termsVersion && consentDoc.termsVersion !== termsVersion) {
                  throw new AppError('Purchase terms changed since consent was approved. Re-verify consent.', StatusCodes.CONFLICT);
            }
      }

      // 3. Validate ID capture & staff review (Screen 07 & 08)
      const idVerifRaw: Record<string, any> =
            typeof payload.idVerification === 'string'
                  ? JSON.parse(payload.idVerification)
                  : payload.idVerification || {};
      if (!idVerifRaw.confirmedByStaff) {
            throw new AppError('Customer ID must be captured and reviewed by staff before payout', StatusCodes.BAD_REQUEST);
      }

      // 4. Validate payout method and server-computed split amounts
      const payoutMethod = String(payload.payoutMethod || payload.paymentMethod || 'cash').trim().toLowerCase() as IPurchasePayoutDetails['method'];
      if (!['cash', 'bank_transfer', 'split', 'store_credit', 'unpaid'].includes(payoutMethod)) {
            throw new AppError('Invalid payout method', StatusCodes.BAD_REQUEST);
      }

      let cashAmount = 0;
      let bankTransferAmount = 0;
      let storeCreditAmount = 0;
      let amountPaid = 0;
      let dueAmount = totals.totalAmount;
      let paymentStatus: 'paid' | 'partial' | 'due' = 'due';
      let transferStatus: 'pending' | 'confirmed' | 'not_applicable' = 'not_applicable';

      if (payoutMethod === 'cash') {
            cashAmount = totals.totalAmount;
            amountPaid = totals.totalAmount;
            dueAmount = 0;
            paymentStatus = 'paid';
      } else if (payoutMethod === 'bank_transfer') {
            bankTransferAmount = totals.totalAmount;
            amountPaid = totals.totalAmount;
            dueAmount = 0;
            paymentStatus = 'paid';
            transferStatus = payload.transferStatus === 'confirmed' ? 'confirmed' : 'pending';
      } else if (payoutMethod === 'split') {
            cashAmount = Math.round(Number(payload.cashAmount || 0) * 100) / 100;
            bankTransferAmount = Math.round(Number(payload.bankTransferAmount || 0) * 100) / 100;
            if (cashAmount <= 0 || bankTransferAmount <= 0) {
                  throw new AppError('Split payout requires both a positive cash amount and a bank transfer amount', StatusCodes.BAD_REQUEST);
            }
            if (Math.abs((cashAmount + bankTransferAmount) - totals.totalAmount) > 0.01) {
                  throw new AppError('Split cash + bank transfer amounts must equal the server-calculated invoice total', StatusCodes.BAD_REQUEST);
            }
            amountPaid = totals.totalAmount;
            dueAmount = 0;
            paymentStatus = 'paid';
            transferStatus = payload.transferStatus === 'confirmed' ? 'confirmed' : 'pending';
      } else if (payoutMethod === 'store_credit') {
            storeCreditAmount = totals.totalAmount;
            amountPaid = totals.totalAmount;
            dueAmount = 0;
            paymentStatus = 'paid';
      } else if (payoutMethod === 'unpaid') {
            amountPaid = 0;
            dueAmount = totals.totalAmount;
            paymentStatus = 'due';
      }

      const paidAtRaw = payload.paidAt || payload.paymentDate || payload.createdAt;
      const paidAt = paidAtRaw && !Number.isNaN(new Date(paidAtRaw).getTime()) ? new Date(paidAtRaw) : new Date();

      // Upload invoice PDF & optional ID images concurrently
      const [invoiceUpload, frontUpload, backUpload] = await Promise.all([
            files?.invoiceFile
                  ? uploadToCloudinary(files.invoiceFile.path)
                  : Promise.resolve(null),
            files?.nidFront
                  ? uploadToCloudinary(files.nidFront.path).finally(() => {
                          try { if (files.nidFront?.path && fs.existsSync(files.nidFront.path)) fs.unlinkSync(files.nidFront.path); } catch (_) {}
                    })
                  : Promise.resolve(null),
            files?.nidBack
                  ? uploadToCloudinary(files.nidBack.path).finally(() => {
                          try { if (files.nidBack?.path && fs.existsSync(files.nidBack.path)) fs.unlinkSync(files.nidBack.path); } catch (_) {}
                    })
                  : Promise.resolve(null),
      ]);

      const deleteAfter = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000);
      const idImagesData: IInvoiceIdImages | undefined =
            frontUpload?.secure_url || backUpload?.secure_url
                  ? {
                          front: frontUpload?.secure_url ? { url: frontUpload.secure_url, public_id: frontUpload.public_id } : undefined,
                          back: backUpload?.secure_url ? { url: backUpload.secure_url, public_id: backUpload.public_id } : undefined,
                          deleteAfter,
                          isDeleted: false,
                    }
                  : undefined;

      const rawIdNum = String(idVerifRaw.idNumber || idVerifRaw.nidNumber || '').trim();
      const idVerification: IPurchaseIdVerification = {
            documentType: idVerifRaw.documentType || 'driving_licence',
            nameOnId: idVerifRaw.nameOnId ? String(idVerifRaw.nameOnId).trim() : undefined,
            idNumberMasked: maskIdNumberValue(rawIdNum),
            idNumberLast4: rawIdNum.length >= 4 ? rawIdNum.slice(-4) : rawIdNum || undefined,
            expiryDate: idVerifRaw.expiryDate ? String(idVerifRaw.expiryDate).trim() : undefined,
            nameMatchesCustomer: idVerifRaw.nameMatchesCustomer !== undefined ? Boolean(idVerifRaw.nameMatchesCustomer) : undefined,
            confirmedByStaff: true,
            confirmedAt: new Date(),
            hasFrontImage: Boolean(idImagesData?.front?.url || idVerifRaw.hasFrontImage),
            hasBackImage: Boolean(idImagesData?.back?.url || idVerifRaw.hasBackImage),
      };

      const rawBank = typeof payload.bankDetails === 'string' ? JSON.parse(payload.bankDetails) : payload.bankDetails;
      const bankDetails = rawBank && (rawBank.accountHolderName || rawBank.bankName || rawBank.accountNumber || rawBank.sortCode)
            ? {
                    accountHolderName: String(rawBank.accountHolderName || '').trim() || undefined,
                    bankName: String(rawBank.bankName || '').trim() || undefined,
                    accountNumber: String(rawBank.accountNumber || '').trim() || undefined,
                    sortCode: String(rawBank.sortCode || '').trim() || undefined,
              }
            : undefined;

      const invoiceNumber =
            (payload.invoiceNumber && /^PI-/.test(String(payload.invoiceNumber).trim()) ? String(payload.invoiceNumber).trim() : null) ||
            (await generateNextPurchaseNumber(shopkeeperId));

      const addToInventory = payload.addToInventory !== undefined ? Boolean(payload.addToInventory === true || payload.addToInventory === 'true') : true;

      const finalDocFields: Partial<IInvoice> & Record<string, any> = {
            shopkeeperId,
            shopId: shop?._id ? new Types.ObjectId(String(shop._id)) : shopId || null,
            type: 'purchase',
            isDraft: false,
            invoiceNumber,
            customerInfo: customerId,
            purchaseItems,
            totalAmount: totals.totalAmount,
            dueAmount,
            amountPaid,
            tax: totals.taxAmount,
            taxName: totals.taxName,
            taxIncludedInPrice: totals.taxIncludedInPrice,
            currency,
            paymentMethod: payoutMethod,
            paymentStatus,
            payoutDetails: {
                  method: payoutMethod,
                  cashAmount: cashAmount || undefined,
                  bankTransferAmount: bankTransferAmount || undefined,
                  storeCreditAmount: storeCreditAmount || undefined,
                  transferStatus,
                  transferReference: payload.transferReference ? String(payload.transferReference).trim() : undefined,
                  paidAt,
                  idempotencyKey,
            },
            bankDetails,
            paymentDetails: {
                  amountPaid,
                  dueAmount,
                  accountHolderName: bankDetails?.accountHolderName,
                  bankName: bankDetails?.bankName,
                  accountNumber: bankDetails?.accountNumber,
                  sortCode: bankDetails?.sortCode,
                  accountLastFour: bankDetails?.accountNumber ? bankDetails.accountNumber.slice(-4) : undefined,
                  transactionReference: payload.transferReference ? String(payload.transferReference).trim() : undefined,
            },
            idVerification,
            idImages: idImagesData,
            idImageDeleteAfter: idImagesData ? deleteAfter : undefined,
            tradeInConsentId: consentDoc?._id ?? null,
            purchaseTermsSnapshot: {
                  version: termsVersion,
                  bullets: consentDoc?.termsSnapshot?.bullets || shop?.purchaseTerms?.bullets || [],
                  acceptedAt: consentDoc?.approvedAt || new Date(),
            },
            idempotencyKey,
            invoiceTemplate: String(payload.invoiceTemplate || userDoc?.invoiceTemplate || 'default'),
            invoice: invoiceUpload?.secure_url
                  ? { public_id: invoiceUpload.public_id, url: invoiceUpload.secure_url, resource_type: 'raw' }
                  : { public_id: `purchase_${invoiceNumber}`, url: 'https://imoscan.com/receipt/purchase.pdf', resource_type: 'raw' },
            createdAt: paidAt,
      };

      const savedInvoice =
            payload.draftId && Types.ObjectId.isValid(String(payload.draftId))
                  ? await Invoice.findOneAndUpdate(
                          { _id: new Types.ObjectId(String(payload.draftId)), shopkeeperId, isDraft: true },
                          { $set: finalDocFields },
                          { new: true }
                    )
                  : await Invoice.create(finalDocFields);

      if (!savedInvoice) {
            throw new AppError('Could not finalize purchase invoice draft', StatusCodes.CONFLICT);
      }

      // 5. Post ledger / store credit / inventory side-effects safely (idempotencyKey already guarded above)
      if (cashAmount > 0) {
            await cashManagementService
                  .recordInvoiceCashMovement({
                        invoice: savedInvoice,
                        actorId: user.actorId || user._id || user.id,
                        actorName: user.actorName,
                  })
                  .catch((err) => {
                        console.error('[CashManagement] Failed to post purchase payout movement:', err?.message || err);
                  });
            await AuditLog.create({
                  action: 'purchase_cash_payout',
                  shopkeeperId,
                  shopId: shop?._id || shopId || undefined,
                  customerId,
                  invoiceId: savedInvoice._id,
                  details: { invoiceNumber, cashOutflow: cashAmount, payoutMethod, paidAt },
            });
      }

      if (storeCreditAmount > 0) {
            await Customer.findByIdAndUpdate(customerId, {
                  $inc: { storeCreditBalance: storeCreditAmount },
            });
            await AuditLog.create({
                  action: 'purchase_store_credit',
                  shopkeeperId,
                  shopId: shop?._id || shopId || undefined,
                  customerId,
                  invoiceId: savedInvoice._id,
                  details: { invoiceNumber, storeCreditAdded: storeCreditAmount, paidAt },
            });
      }

      if (addToInventory) {
            await linkPurchaseLinesToInventory(savedInvoice, shopkeeperId, shop?._id ? new Types.ObjectId(String(shop._id)) : shopId);
      }

      const populated = await Invoice.findById(savedInvoice._id)
            .populate('shopkeeperId')
            .populate('customerInfo')
            .lean();

      return {
            invoice: applyPurchaseAccessFilter(populated || savedInvoice, user),
            idempotentReplay: false,
      };
};

export const getRecentlyBoughtByShop = async (
      shopkeeperId: Types.ObjectId,
      shopId?: string | null,
      categoryKey?: string
) => {
      const filter: Record<string, any> = {
            shopkeeperId,
            isDraft: { $ne: true },
            type: { $in: ['purchase', 'Purchase Invoice', 'Trade-In'] },
      };

      if (shopId && Types.ObjectId.isValid(shopId)) {
            filter.shopId = new Types.ObjectId(shopId);
      }

      const recentInvoices = await Invoice.find(filter)
            .select('purchaseItems tradeInDetails createdAt invoiceNumber')
            .sort({ createdAt: -1 })
            .limit(20)
            .lean();

      const seen = new Set<string>();
      const items: Array<{
            deviceName: string;
            brand?: string;
            model?: string;
            modelNumber?: string;
            partNumber?: string;
            upc?: string;
            ean?: string;
            imageUrl?: string;
            categoryKey: string;
            subType?: string;
            storage?: string;
            color?: string;
            lastUnitCost?: number;
            boughtAt?: Date;
      }> = [];

      const catFilter = categoryKey ? categoryKey.trim().toLowerCase() : '';

      for (const inv of recentInvoices) {
            for (const line of (inv as any).purchaseItems || []) {
                  if (catFilter && line.categoryKey && line.categoryKey.toLowerCase() !== catFilter) continue;
                  const name = line.productSnapshot?.deviceName;
                  if (!name) continue;
                  const key = `${name.toLowerCase()}|${line.categoryKey || ''}`;
                  if (seen.has(key)) continue;
                  seen.add(key);
                  items.push({
                        deviceName: name,
                        brand: line.productSnapshot?.brand,
                        model: line.productSnapshot?.model,
                        modelNumber: line.productSnapshot?.modelNumber,
                        partNumber: line.productSnapshot?.partNumber,
                        upc: line.productSnapshot?.upc,
                        ean: line.productSnapshot?.ean,
                        imageUrl: line.productSnapshot?.imageUrl,
                        categoryKey: line.categoryKey || 'phones',
                        subType: line.subType,
                        storage: line.categoryAttributes?.storage,
                        color: line.categoryAttributes?.color,
                        lastUnitCost: line.unitCost,
                        boughtAt: inv.createdAt,
                  });
                  if (items.length >= 10) return items;
            }

            if ((inv as any).tradeInDetails?.deviceName && !catFilter) {
                  const ti = (inv as any).tradeInDetails;
                  const key = `${String(ti.deviceName).toLowerCase()}|phones`;
                  if (!seen.has(key)) {
                        seen.add(key);
                        items.push({
                              deviceName: ti.deviceName,
                              modelNumber: ti.modelNumber,
                              categoryKey: 'phones',
                              storage: ti.storage,
                              color: ti.color,
                              lastUnitCost: Number(ti.buyingPrice || ti.tradeInCredit || 0),
                              boughtAt: inv.createdAt,
                        });
                        if (items.length >= 10) return items;
                  }
            }
      }

      return items;
};
