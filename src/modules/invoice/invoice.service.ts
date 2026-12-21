import * as fs from 'fs';
import * as path from 'path';
import config from '../../config/config';
import { StatusCodes } from 'http-status-codes';
import { Types } from 'mongoose';
import AppError from '../../errors/AppError';
import { companyName } from '../../lib/globalType';
import sendEmail from '../../utils/sendEmail';
import { deleteFromCloudinary, uploadToCloudinary } from '../../utils/cloudinary';
import { User } from '../user/user.model';
import { Customer } from '../customer/customer.model';
import {
      IInvoice,
      IInvoiceFile,
      IInvoiceIdImages,
      IInvoiceLineItem,
      IInvoiceOrderDetails,
      IInvoicePayload,
      IInvoicePaymentDetails,
      IInvoiceRepairDetails,
      IInvoiceTradeInDetails,
      InvoicePaymentStatus,
      ISendInvoiceEmailPayload,
      ISendReviewRequestPayload,
      IUpdateReviewStatusPayload,
} from './invoice.interface';
import { renderRepairPhotosHtml } from '../../utils/email/email.templates';
import { getCurrencySymbol } from '../../utils/currency';
import { Invoice } from './invoice.model';
import { Inventory } from '../inventory/inventory.model';
import RepairRequest from '../repairRequest/repairRequest.model';
import { AuditLog } from '../customer/auditLog.model';
import { Shop } from '../shop/shop.model';
import cashManagementService from '../cashManagement/cashManagement.service';
import { nextSaleReceiptNumber } from '../receipt/receiptCounter.model';
import {
      applyPurchaseAccessFilter,
      completePurchasePayout,
      getRecentlyBoughtByShop,
      linkPurchaseLinesToInventory,
      upsertPurchaseDraft,
} from './purchaseInvoice.helper';

export const sanitizeInvoiceIdImages = <T>(
      invoice: T,
      viewer?: { role?: string; jobRole?: string; customerFacing?: boolean } | null
): T => {
      if (!invoice) return invoice;
      const invObj: any = typeof (invoice as any).toObject === 'function' ? (invoice as any).toObject() : { ...(invoice as any) };
      const now = Date.now();
      const deleteAfter = invObj.idImageDeleteAfter || invObj.idImages?.deleteAfter;
      if (deleteAfter && new Date(deleteAfter).getTime() <= now) {
            if (invObj.idImages) {
                  invObj.idImages = {
                        isDeleted: true,
                        front: null,
                        back: null,
                        deleteAfter,
                        deletedAt: invObj.idImages.deletedAt || new Date(deleteAfter),
                        message: 'ID image deleted automatically after 28 days per retention policy.',
                  };
            }
      }
      return applyPurchaseAccessFilter(invObj, viewer) as T;
};

const resolveShopkeeperId = async (shopkeeperId?: string) => {
      const trimmedShopkeeperId = String(shopkeeperId ?? '').trim();

      if (!trimmedShopkeeperId) {
            throw new AppError('shopkeeperId is required', StatusCodes.BAD_REQUEST);
      }

      if (!Types.ObjectId.isValid(trimmedShopkeeperId)) {
            throw new AppError('Invalid shopkeeperId', StatusCodes.BAD_REQUEST);
      }

      const user = await User.findById(trimmedShopkeeperId);

      if (!user) {
            throw new AppError('Shopkeeper not found', StatusCodes.NOT_FOUND);
      }

      return new Types.ObjectId(trimmedShopkeeperId);
};

const buildInvoiceFile = async (
      file?: Express.Multer.File,
      rawInvoice?: IInvoiceFile | string
): Promise<IInvoiceFile> => {
      if (file) {
            const uploaded = await uploadToCloudinary(file.path);

            if (!uploaded?.public_id || !uploaded.secure_url) {
                  throw new AppError('Failed to upload invoice to Cloudinary', StatusCodes.INTERNAL_SERVER_ERROR);
            }

            return {
                  public_id: uploaded.public_id,
                  url: uploaded.secure_url,
                  resource_type: 'raw' as const,
            };
      }

      if (rawInvoice) {
            const parsed = typeof rawInvoice === 'string' ? parseJsonObject<IInvoiceFile>(rawInvoice, 'invoice') : rawInvoice;
            if (parsed?.url) {
                  return {
                        public_id: parsed.public_id || `receipt_${Date.now()}`,
                        url: parsed.url,
                        resource_type: 'raw' as const,
                  };
            }
      }

      return {
            public_id: `receipt_${Date.now()}`,
            url: 'https://imoscan.com/receipt/default.pdf',
            resource_type: 'raw' as const,
      };
};

const normalizeObjectId = (value?: string) => {
      const trimmedValue = String(value ?? '').trim();

      if (!trimmedValue || !Types.ObjectId.isValid(trimmedValue)) {
            return null;
      }

      return new Types.ObjectId(trimmedValue);
};

const normalizeObjectIdArray = (value?: string | string[]) => {
      const values = Array.isArray(value) ? value : [];

      if (!Array.isArray(value) && value) {
            values.push(value);
      }

      return values
            .map((item) => String(item ?? '').trim())
            .filter((item) => item && Types.ObjectId.isValid(item))
            .map((item) => new Types.ObjectId(item));
};

const parseJsonObject = <T>(value: T | string | undefined, fieldName: string): T | undefined => {
      if (value === undefined || value === null || value === '') {
            return undefined;
      }

      if (typeof value !== 'string') {
            return value;
      }

      try {
            const parsed = JSON.parse(value);

            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                  throw new Error('Expected an object');
            }

            return parsed as T;
      } catch {
            throw new AppError(`${fieldName} must be valid JSON`, StatusCodes.BAD_REQUEST);
      }
};

const normalizeOptionalNumber = (value: unknown, fieldName: string) => {
      if (value === undefined || value === null || value === '') {
            return undefined;
      }

      const parsed = Number(value);

      if (!Number.isFinite(parsed) || parsed < 0) {
            throw new AppError(`${fieldName} must be a non-negative number`, StatusCodes.BAD_REQUEST);
      }

      return parsed;
};

const normalizePaymentDetails = (
      value: IInvoicePayload['paymentDetails'],
      payload?: IInvoicePayload
): IInvoicePaymentDetails | undefined => {
      const details = parseJsonObject<IInvoicePaymentDetails>(value, 'paymentDetails');

      const accountHolderName = String(details?.accountHolderName ?? payload?.accountHolderName ?? '').trim() || undefined;
      const bankName = String(details?.bankName ?? payload?.bankName ?? '').trim() || undefined;
      const accountNumber = String(details?.accountNumber ?? details?.bankAccountNumber ?? payload?.accountNumber ?? payload?.bankAccountNumber ?? '').trim() || undefined;
      const sortCode = String(details?.sortCode ?? payload?.sortCode ?? '').trim() || undefined;

      if (!details && !accountHolderName && !bankName && !accountNumber && !sortCode) {
            return undefined;
      }

      const dueDate = details?.dueDate ? new Date(details.dueDate) : undefined;

      if (dueDate && Number.isNaN(dueDate.getTime())) {
            throw new AppError('paymentDetails.dueDate must be a valid date', StatusCodes.BAD_REQUEST);
      }

      return {
            amountReceived: normalizeOptionalNumber(details?.amountReceived, 'paymentDetails.amountReceived'),
            changeGiven: normalizeOptionalNumber(details?.changeGiven, 'paymentDetails.changeGiven'),
            cashAmount: normalizeOptionalNumber(details?.cashAmount ?? (payload as any)?.cashAmount, 'paymentDetails.cashAmount'),
            cardAmount: normalizeOptionalNumber(details?.cardAmount ?? (payload as any)?.cardAmount, 'paymentDetails.cardAmount'),
            cardholderName: String(details?.cardholderName ?? '').trim() || undefined,
            cardLastFour: String(details?.cardLastFour ?? '').trim() || undefined,
            accountHolderName,
            bankName,
            accountNumber,
            sortCode,
            accountLastFour: String(details?.accountLastFour ?? '').trim() || (accountNumber && accountNumber.length >= 4 ? accountNumber.slice(-4) : undefined),
            transactionReference: String(details?.transactionReference ?? '').trim() || undefined,
            amountPaid: normalizeOptionalNumber(details?.amountPaid, 'paymentDetails.amountPaid'),
            dueAmount: normalizeOptionalNumber(details?.dueAmount, 'paymentDetails.dueAmount'),
            dueDate,
            notes: String(details?.notes ?? '').trim() || undefined,
      };
};

const normalizeOrderDetails = (value: IInvoicePayload['orderDetails']): IInvoiceOrderDetails | undefined => {
      const details = parseJsonObject<IInvoiceOrderDetails>(value, 'orderDetails');

      if (!details) {
            return undefined;
      }

      return {
            checkoutMode: String(details.checkoutMode ?? '').trim() || undefined,
            marketplace: String(details.marketplace ?? '').trim() || undefined,
            orderNumber: String(details.orderNumber ?? '').trim() || undefined,
            deliveryFrom: String(details.deliveryFrom ?? '').trim() || undefined,
            deliveryTo: String(details.deliveryTo ?? '').trim() || undefined,
      };
};

const createInvoice = async (
      payload: IInvoicePayload,
      file?: Express.Multer.File,
      nidFiles?: { front?: Express.Multer.File; back?: Express.Multer.File },
      actor?: { actorId?: Types.ObjectId | string; actorName?: string }
): Promise<IInvoice> => {
      const shopkeeperId = await resolveShopkeeperId(payload.shopkeeperId);
      const shopId = normalizeObjectId(payload.shopId);
      const type = String(payload.type ?? '').trim();
      const customerInfo = normalizeObjectId(payload.customerInfo ?? undefined);
      const itemsIds = normalizeObjectIdArray(payload.itemsIds);
      const paymentMethod =
            String(payload.paymentMethod ?? '')
                  .trim()
                  .toLowerCase() || undefined;
      const paymentDetails = normalizePaymentDetails(payload.paymentDetails, payload);
      const bankDetails = (paymentDetails?.accountHolderName || paymentDetails?.bankName || paymentDetails?.accountNumber || paymentDetails?.sortCode)
            ? {
                  accountHolderName: paymentDetails.accountHolderName,
                  bankName: paymentDetails.bankName,
                  accountNumber: paymentDetails.accountNumber,
                  sortCode: paymentDetails.sortCode,
            }
            : undefined;
      const orderDetails = normalizeOrderDetails(payload.orderDetails);
      const repairRequestId = normalizeObjectId(payload.repairRequestId);
      const totalAmount = normalizeOptionalNumber(payload.totalAmount, 'totalAmount');
      const dueAmount = normalizeOptionalNumber(payload.dueAmount, 'dueAmount');
      const amountPaid = normalizeOptionalNumber(payload.amountPaid, 'amountPaid');
      let lineItems: Array<IInvoiceLineItem> = [];
      try {
            lineItems = typeof payload.lineItems === 'string' ? JSON.parse(payload.lineItems) : payload.lineItems || [];
      } catch {
            throw new AppError('lineItems must be valid JSON', StatusCodes.BAD_REQUEST);
      }
      for (const line of lineItems as any[]) {
            if (!Types.ObjectId.isValid(line.itemId) || !Number.isInteger(Number(line.quantity)) || Number(line.quantity) <= 0) {
                  throw new AppError('Invalid invoice line item', StatusCodes.BAD_REQUEST);
            }
            const stockFilter: any = line.variantId
                  ? { _id: line.itemId, variants: { $elemMatch: { _id: line.variantId, quantity: { $gte: Number(line.quantity) } } } }
                  : { _id: line.itemId, quantity: { $gte: Number(line.quantity) } };
            const invItem = await Inventory.findOne(stockFilter);
            if (!invItem) {
                  throw new AppError('One or more selected items no longer have enough stock', StatusCodes.CONFLICT);
            }

            const variant = line.variantId ? invItem.variants?.find((v: any) => String(v._id) === String(line.variantId)) : undefined;
            const imeiNumber = line.imeiNumber || (variant && variant.imeiNumber) || invItem.imeiNumber || (invItem.units && invItem.units[0]?.imeiNumber) || undefined;
            const serialNumber = line.serialNumber || invItem.serialNumber || (invItem.units && invItem.units[0]?.serialNumber) || undefined;
            const upcEan = line.upcEan || (variant && ((variant as any).sku || (variant as any).barcode || (variant as any).upc || (variant as any).ean)) || invItem.sku || (invItem.categoryAttributes && (invItem.categoryAttributes.upc || invItem.categoryAttributes.ean || invItem.categoryAttributes.barcode)) || undefined;
            const name = line.name || invItem.itemName;
            const units = line.units && Array.isArray(line.units) && line.units.length > 0
                  ? line.units
                  : (invItem.units && invItem.units.length > 0
                        ? invItem.units.slice(0, Number(line.quantity)).map((u: any) => ({ imeiNumber: u.imeiNumber, serialNumber: u.serialNumber }))
                        : undefined);

            line.name = name;
            if (imeiNumber) line.imeiNumber = String(imeiNumber).trim();
            if (serialNumber) line.serialNumber = String(serialNumber).trim();
            if (upcEan) line.upcEan = String(upcEan).trim();
            if (units) line.units = units;
      }

      if (!type) {
            throw new AppError('type is required', StatusCodes.BAD_REQUEST);
      }

      if (payload.customerInfo && !customerInfo) {
            throw new AppError('Invalid customerInfo', StatusCodes.BAD_REQUEST);
      }

      if (payload.paymentStatus && !['paid', 'partial', 'due'].includes(payload.paymentStatus)) {
            throw new AppError('Invalid paymentStatus', StatusCodes.BAD_REQUEST);
      }

      let repairDetailsData = parseJsonObject<IInvoiceRepairDetails>(payload.repairDetails, 'repairDetails');
      if (repairRequestId) {
            const linkedRepair = await RepairRequest.findOne({
                  _id: repairRequestId,
                  userId: shopkeeperId,
                  status: { $in: ['completed', 'ready-for-collection', 'approved'] },
            }).lean();

            if (!linkedRepair) {
                  throw new AppError('Repair order is no longer ready for collection', StatusCodes.CONFLICT);
            }

            if (!repairDetailsData) {
                  const bookingPhotos: string[] = [];
                  const completionPhotos: string[] = [];
                  for (const photo of (linkedRepair as any).evidencePhotos || []) {
                        const url = photo?.url;
                        if (!url) continue;
                        if (photo?.photoType === 'completion' || /completion/i.test(String(photo?.usedFor || ''))) {
                              completionPhotos.push(url);
                        } else {
                              bookingPhotos.push(url);
                        }
                  }
                  repairDetailsData = {
                        orderNumber: linkedRepair.orderNumber,
                        deviceModel: linkedRepair.deviceModel,
                        modelCode: linkedRepair.modelCode,
                        imeiNumber: linkedRepair.IMEINumber || undefined,
                        serialNumber: linkedRepair.serialNumber || undefined,
                        condition: linkedRepair.condition,
                        colour: linkedRepair.colour,
                        description: linkedRepair.description,
                        reportedIssues: (linkedRepair.issues || []).map((iss: any) => ({
                              category: iss.category || iss.issueCategory,
                              problems: iss.problems || iss.commonProblems || [],
                              estimatedPrice: iss.estimatedPrice ?? 0,
                              estimatedTime: iss.estimatedTime,
                              partName: iss.selectedPart?.partName,
                        })),
                        bookingPhotos,
                        completionPhotos,
                  };
            }
      }

      if (paymentMethod === 'card' && paymentDetails?.cardLastFour && !/^\d{4}$/.test(paymentDetails.cardLastFour)) {
            throw new AppError('Card last four digits must contain exactly 4 numbers', StatusCodes.BAD_REQUEST);
      }

      const templatePromise = String(payload.invoiceTemplate ?? '').trim()
            ? Promise.resolve(String(payload.invoiceTemplate ?? '').trim())
            : User.findById(shopkeeperId)
                    .select('invoiceTemplate')
                    .lean()
                    .then((user) => user?.invoiceTemplate || 'default');

      // Run invoice PDF, optional ID image uploads, and template lookup concurrently
      const [invoiceFile, frontUpload, backUpload, invoiceTemplate] = await Promise.all([
            buildInvoiceFile(file, payload.invoice),
            nidFiles?.front
                  ? uploadToCloudinary(nidFiles.front.path).finally(() => {
                          try {
                                if (nidFiles.front && fs.existsSync(nidFiles.front.path)) {
                                      fs.unlinkSync(nidFiles.front.path);
                                }
                          } catch (_) {}
                    })
                  : Promise.resolve(null),
            nidFiles?.back
                  ? uploadToCloudinary(nidFiles.back.path).finally(() => {
                          try {
                                if (nidFiles.back && fs.existsSync(nidFiles.back.path)) {
                                      fs.unlinkSync(nidFiles.back.path);
                                }
                          } catch (_) {}
                    })
                  : Promise.resolve(null),
            templatePromise,
      ]);

      let idImagesData: IInvoiceIdImages | undefined = undefined;

      if (frontUpload?.secure_url || backUpload?.secure_url) {
            const deleteAfter = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000); // 28 days
            idImagesData = {
                  front: frontUpload?.secure_url
                        ? { url: frontUpload.secure_url, public_id: frontUpload.public_id }
                        : undefined,
                  back: backUpload?.secure_url
                        ? { url: backUpload.secure_url, public_id: backUpload.public_id }
                        : undefined,
                  deleteAfter,
                  isDeleted: false,
            };
      } else if (payload.idImages) {
            const parsed = parseJsonObject<IInvoiceIdImages>(payload.idImages, 'idImages');
            if (parsed && (parsed.front?.url || parsed.back?.url)) {
                  const deleteAfter = parsed.deleteAfter
                        ? new Date(parsed.deleteAfter)
                        : new Date(Date.now() + 28 * 24 * 60 * 60 * 1000);
                  idImagesData = {
                        ...parsed,
                        deleteAfter,
                        isDeleted: false,
                  };
            }
      }

      // invoiceTemplate already resolved concurrently with uploads above

      // Process payment allocations to previous customer invoices (Callout 4 & 5)
      let allocations: Array<{ invoiceId: string; amountApplied: number }> = [];
      try {
            allocations = typeof payload.allocations === 'string'
                  ? JSON.parse(payload.allocations)
                  : payload.allocations || [];
      } catch {
            // Ignore parse errors
      }

      const tradeInDetailsData = parseJsonObject<IInvoiceTradeInDetails>(payload.tradeInDetails, 'tradeInDetails');

      let customCreatedAt: Date | undefined = undefined;
      const rawDate = payload.createdAt || payload.paymentDate || payload.invoiceDate || payload.date;
      if (rawDate) {
            const parsed = new Date(rawDate);
            if (!isNaN(parsed.getTime())) {
                  customCreatedAt = parsed;
            }
      }

      const session = await Invoice.startSession();
      try {
            session.startTransaction();

            let resolvedCustomerInfo = customerInfo;
            let resolvedCurrency =
                  String(payload.currency ?? '')
                        .trim()
                        .toUpperCase() || undefined;

            if ((!resolvedCustomerInfo || !resolvedCurrency) && Array.isArray(allocations) && allocations.length > 0) {
                  const firstAllocId = String(allocations[0]?.invoiceId || '').trim();
                  if (firstAllocId && firstAllocId !== 'today' && Types.ObjectId.isValid(firstAllocId)) {
                        const targetInvForCustomer = await Invoice.findOne({
                              _id: new Types.ObjectId(firstAllocId),
                              shopkeeperId,
                        }).session(session);
                        if (targetInvForCustomer) {
                              if (!resolvedCustomerInfo && targetInvForCustomer.customerInfo) {
                                    resolvedCustomerInfo = targetInvForCustomer.customerInfo;
                              }
                              if (!resolvedCurrency && targetInvForCustomer.currency) {
                                    resolvedCurrency = targetInvForCustomer.currency;
                              }
                        }
                  }
            }

            const payoutDetailsData = parseJsonObject<any>((payload as any).payoutDetails, 'payoutDetails');
            const idVerificationData = parseJsonObject<any>((payload as any).idVerification, 'idVerification');

            if (tradeInDetailsData && (Number(tradeInDetailsData.buyingPrice) > 0 || Number(tradeInDetailsData.tradeInCredit) > 0)) {
                  if (!resolvedCustomerInfo) {
                        throw new AppError('Trade-in requires a named customer (not Walk-in Customer).', StatusCodes.BAD_REQUEST);
                  }
                  if (payoutDetailsData?.method === 'bank_transfer') {
                        const payee = String(payoutDetailsData.payeeName || bankDetails?.accountHolderName || '').trim();
                        const sort = String(payoutDetailsData.sortCode || bankDetails?.sortCode || '').trim();
                        const acctLast4 = String(
                              payoutDetailsData.accountLast4 ||
                              paymentDetails?.accountLastFour ||
                              (bankDetails?.accountNumber ? String(bankDetails.accountNumber).slice(-4) : '')
                        ).trim();
                        if (!payee || !sort || !acctLast4) {
                              throw new AppError('Bank transfer payout requires payee name, sort code, and account number.', StatusCodes.BAD_REQUEST);
                        }
                        payoutDetailsData.payeeName = payee;
                        payoutDetailsData.sortCode = sort;
                        payoutDetailsData.accountLast4 = acctLast4.slice(-4);
                  }
            }

            const rawReceiptNo = String((payload as any).receiptNumber || '').trim();
            const rawInvNo = String(payload.invoiceNumber ?? '').trim();
            const generatedReceiptNo = rawReceiptNo
                  ? rawReceiptNo
                  : rawInvNo.startsWith('INV-')
                    ? rawInvNo
                    : await nextSaleReceiptNumber({
                            shopId: shopId ? String(shopId) : null,
                            shopkeeperId: String(shopkeeperId),
                            date: customCreatedAt,
                      });

            const invoiceCreateDoc: any = {
                  shopkeeperId,
                  shopId,
                  invoice: invoiceFile,
                  type,
                  customerInfo: resolvedCustomerInfo,
                  itemsIds,

                  totalAmount,
                  dueAmount,
                  repairRequestId: normalizeObjectId(payload.repairRequestId),
                  repairDetails: repairDetailsData,
                  tax: normalizeOptionalNumber(payload.tax, 'tax'),
                  taxName: payload.taxName,
                  taxIncludedInPrice: payload.taxIncludedInPrice,
                  paymentMethod,
                  paymentStatus: payload.paymentStatus,
                  paymentDetails,
                  bankDetails,
                  amountPaid,
                  invoiceNumber: rawInvNo || generatedReceiptNo,
                  receiptNumber: generatedReceiptNo,
                  ...(payoutDetailsData ? { payoutDetails: payoutDetailsData } : {}),
                  ...(idVerificationData ? { idVerification: idVerificationData } : {}),
                  currency: resolvedCurrency,
                  orderDetails,
                  discountName: payload.discountName?.trim(),
                  discountPercentage: normalizeOptionalNumber(payload.discountPercentage, 'discountPercentage'),
                  discountAmount: normalizeOptionalNumber(payload.discountAmount, 'discountAmount'),
                  lineItems,
                  idImages: idImagesData,
                  idImageDeleteAfter: idImagesData?.deleteAfter,
                  tradeInConsentId:
                        payload.tradeInConsentId && Types.ObjectId.isValid(payload.tradeInConsentId)
                              ? new Types.ObjectId(payload.tradeInConsentId)
                              : null,
                  tradeInDetails: tradeInDetailsData,
                  invoiceTemplate,
            };

            if (customCreatedAt) {
                  invoiceCreateDoc.createdAt = customCreatedAt;
            }

            const [result] = await Invoice.create([invoiceCreateDoc], { session });

            if (Array.isArray(allocations) && allocations.length > 0) {
                  for (const alloc of allocations) {
                        const allocInvoiceId = String(alloc.invoiceId || '').trim();
                        const amountApplied = Number(alloc.amountApplied) || 0;

                        if (allocInvoiceId && allocInvoiceId !== 'today' && amountApplied > 0 && Types.ObjectId.isValid(allocInvoiceId)) {
                              const targetInv = await Invoice.findOne({
                                    _id: new Types.ObjectId(allocInvoiceId),
                                    shopkeeperId,
                              }).session(session);

                              if (targetInv) {
                                    const existingTotal = Number(targetInv.totalAmount) || 0;
                                    const existingPaid = Number(
                                          targetInv.amountPaid ??
                                          targetInv.paymentDetails?.amountPaid ??
                                          (targetInv.paymentStatus === 'paid' ? existingTotal : 0)
                                    ) || 0;
                                    const newPaid = existingPaid + amountApplied;

                                    let newDue = 0;
                                    if (targetInv.dueAmount !== null && targetInv.dueAmount !== undefined) {
                                          newDue = Math.max(0, Number(targetInv.dueAmount) - amountApplied);
                                    } else {
                                          newDue = Math.max(0, existingTotal - newPaid);
                                    }

                                    const newStatus: InvoicePaymentStatus = newDue <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'due';

                                    await Invoice.findByIdAndUpdate(
                                          targetInv._id,
                                          {
                                                $set: {
                                                      amountPaid: newPaid,
                                                      dueAmount: newDue,
                                                      paymentStatus: newStatus,
                                                      'paymentDetails.amountPaid': newPaid,
                                                      'paymentDetails.dueAmount': newDue,
                                                },
                                          },
                                          { session }
                                    );

                                    await AuditLog.create(
                                          [
                                                {
                                                      action: 'payment_adjustment',
                                                      shopkeeperId,
                                                      shopId: targetInv.shopId || shopId,
                                                      customerId: targetInv.customerInfo,
                                                      invoiceId: targetInv._id,
                                                      details: {
                                                            amountApplied,
                                                            previousDue: targetInv.dueAmount,
                                                            newDue,
                                                            newAmountPaid: newPaid,
                                                            paymentStatus: newStatus,
                                                            paymentMethod,
                                                            createdInvoiceId: result._id,
                                                      },
                                                      ...(customCreatedAt ? { createdAt: customCreatedAt } : {}),
                                                },
                                          ],
                                          { session }
                                    );
                              }
                        }
                  }
            }

            if (repairRequestId) {
                  const repairRequest = await RepairRequest.findOneAndUpdate(
                        {
                              _id: repairRequestId,
                              userId: shopkeeperId,
                              status: { $in: ['completed', 'ready-for-collection', 'approved'] },
                        },
                        { $set: { status: 'collected' } },
                        { new: true, session }
                  );

                  if (!repairRequest) {
                        throw new AppError('Repair order is no longer ready for collection', StatusCodes.CONFLICT);
                  }
            }

            for (const line of lineItems) {
                  let updateRes;
                  if (line.variantId) {
                        updateRes = await Inventory.updateOne(
                              { _id: line.itemId },
                              { $inc: { 'variants.$[variant].quantity': -Number(line.quantity) } },
                              {
                                    arrayFilters: [{ 'variant._id': line.variantId, 'variant.quantity': { $gte: Number(line.quantity) } }],
                                    session,
                              }
                        );
                  } else {
                        updateRes = await Inventory.updateOne(
                              { _id: line.itemId, quantity: { $gte: Number(line.quantity) } },
                              { $inc: { quantity: -Number(line.quantity) } },
                              { session }
                        );
                  }

                  if (updateRes.matchedCount === 0 || updateRes.modifiedCount === 0) {
                        throw new AppError('One or more selected items no longer have enough stock', StatusCodes.CONFLICT);
                  }
            }

            if (tradeInDetailsData && tradeInDetailsData.deviceName && (Number(tradeInDetailsData.buyingPrice) > 0 || Number(tradeInDetailsData.tradeInCredit) > 0)) {
                  try {
                        const buyingPrice = Number(tradeInDetailsData.buyingPrice) || Number(tradeInDetailsData.tradeInCredit) || 0;
                        await Inventory.create(
                              [
                                    {
                                          itemName: tradeInDetailsData.deviceName,
                                          userId: shopkeeperId,
                                          shopId: shopId ? new Types.ObjectId(shopId) : undefined,
                                          buyingPrice,
                                          expectedPrice: buyingPrice > 0 ? Math.round(buyingPrice * 1.25) : 0,
                                          quantity: 1,
                                          currentState: 'good condition',
                                          imeiNumber: tradeInDetailsData.imei || undefined,
                                          serialNumber: tradeInDetailsData.serialNumber || undefined,
                                          color: tradeInDetailsData.color ? [tradeInDetailsData.color] : [],
                                          storage: tradeInDetailsData.storage ? [tradeInDetailsData.storage] : [],
                                    },
                              ],
                              { session }
                        );
                  } catch (invErr) {
                        // Inventory creation warning logged; don't abort invoice commit
                        console.warn('[Trade-in] Optional inventory creation skipped:', invErr);
                  }
            }

            await session.commitTransaction();
            await cashManagementService
                  .recordInvoiceCashMovement({
                        invoice: result,
                        actorId: actor?.actorId,
                        actorName: actor?.actorName,
                  })
                  .catch((err) => {
                        console.error('[CashManagement] Failed to post invoice movement:', err?.message || err);
                  });
            return sanitizeInvoiceIdImages(result);
      } catch (error) {
            await session.abortTransaction();
            throw error;
      } finally {
            await session.endSession();
      }
};

type InvoicePaginationQuery = {
      page?: unknown;
      limit?: unknown;
      shopId?: unknown;
};

const getInvoiceByShopkeeperId = async (
      shopkeeperId: string,
      query: InvoicePaginationQuery = {},
      viewer?: { role?: string; jobRole?: string } | null
) => {
      const trimmedShopkeeperId = String(shopkeeperId ?? '').trim();

      if (!Types.ObjectId.isValid(trimmedShopkeeperId)) {
            throw new AppError('Invalid shopkeeperId', StatusCodes.BAD_REQUEST);
      }

      const shouldPaginate = query.page !== undefined || query.limit !== undefined;

      if (!shouldPaginate) {
            const listFilter: Record<string, unknown> = { shopkeeperId: trimmedShopkeeperId, isDraft: { $ne: true } };
            if (query.shopId && Types.ObjectId.isValid(String(query.shopId))) {
                  listFilter.$or = [{ shopId: new Types.ObjectId(String(query.shopId)) }, { shopId: null }];
            }
            const invoices = await Invoice.find(listFilter)
                  .populate('shopkeeperId')
                  .populate('customerInfo')
                  .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .sort({ createdAt: -1, _id: -1 })
                  .lean();
            return invoices.map((inv) => sanitizeInvoiceIdImages(inv, viewer));
      }

      const requestedPage = Number.parseInt(String(query.page ?? ''), 10);
      const requestedLimit = Number.parseInt(String(query.limit ?? ''), 10);
      const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
      const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 1000) : 10;
      const filter: Record<string, unknown> = { shopkeeperId: trimmedShopkeeperId, isDraft: { $ne: true } };
      if (query.shopId && Types.ObjectId.isValid(String(query.shopId))) {
            filter.$or = [{ shopId: new Types.ObjectId(String(query.shopId)) }, { shopId: null }];
      }

      const [data, total] = await Promise.all([
            Invoice.find(filter)
            .populate('shopkeeperId')
            .populate('customerInfo')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
            Invoice.countDocuments(filter),
      ]);

      return {
            data: data.map((inv) => sanitizeInvoiceIdImages(inv, viewer)),
            meta: {
                  page,
                  limit,
                  total,
                  totalPage: Math.max(1, Math.ceil(total / limit)),
            },
      };
};

const getAllInvoices = async () => {
      const invoices = await Invoice.find()
            .populate('shopkeeperId')
            .populate('customerInfo')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .sort({ createdAt: -1 });
      return invoices.map((inv) => sanitizeInvoiceIdImages(inv));
};

const getInvoiceById = async (
      id: string,
      viewer?: { role?: string; jobRole?: string; customerFacing?: boolean } | null
) => {
      const trimmedId = String(id ?? '').trim();
      if (!Types.ObjectId.isValid(trimmedId)) {
            throw new AppError('Invalid invoice ID', StatusCodes.BAD_REQUEST);
      }

      const invoice = await Invoice.findById(trimmedId)
            .populate('shopkeeperId')
            .populate('customerInfo')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image');

      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      return sanitizeInvoiceIdImages(invoice, viewer);
};

const updateInvoice = async (id: string, payload: IInvoicePayload, file?: Express.Multer.File) => {
      const invoice = await Invoice.findById(id);

      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      const updateData: Partial<
            Pick<
                  IInvoice,
                  | 'shopkeeperId'
                  | 'type'
                  | 'customerInfo'
                  | 'itemsIds'
                  | 'totalAmount'
                  | 'dueAmount'
                  | 'repairRequestId'
                  | 'tax'
                  | 'taxName'
                  | 'taxIncludedInPrice'
                  | 'paymentMethod'
                  | 'paymentStatus'
                  | 'paymentDetails'
                  | 'bankDetails'
                  | 'amountPaid'
                  | 'invoiceNumber'
                  | 'currency'
                  | 'orderDetails'
                  | 'discountName'
                  | 'discountPercentage'
                  | 'discountAmount'
                  | 'invoiceTemplate'
            >
      > & {
            invoice?: IInvoice['invoice'];
      } = {};

      if (payload.totalAmount !== undefined) {
            updateData.totalAmount = payload.totalAmount;
      }

      if (payload.dueAmount !== undefined) {
            updateData.dueAmount = payload.dueAmount;
      }

      if (payload.tax !== undefined) {
            updateData.tax = payload.tax;
      }

      if (payload.taxName !== undefined) {
            updateData.taxName = payload.taxName?.trim() || undefined;
      }

      if (payload.taxIncludedInPrice !== undefined) {
            updateData.taxIncludedInPrice = payload.taxIncludedInPrice;
      }

      if (payload.paymentMethod !== undefined) {
            updateData.paymentMethod = payload.paymentMethod?.trim().toLowerCase();
      }

      if (payload.paymentStatus !== undefined) {
            updateData.paymentStatus = payload.paymentStatus;
      }

      if (
            payload.paymentDetails !== undefined ||
            payload.sortCode !== undefined ||
            payload.accountNumber !== undefined ||
            payload.bankAccountNumber !== undefined ||
            payload.accountHolderName !== undefined ||
            payload.bankName !== undefined
      ) {
            updateData.paymentDetails = normalizePaymentDetails(payload.paymentDetails, payload);
            if (updateData.paymentDetails) {
                  updateData.bankDetails = {
                        accountHolderName: updateData.paymentDetails.accountHolderName,
                        bankName: updateData.paymentDetails.bankName,
                        accountNumber: updateData.paymentDetails.accountNumber,
                        sortCode: updateData.paymentDetails.sortCode,
                  };
            }
      }

      if (payload.amountPaid !== undefined) {
            updateData.amountPaid = normalizeOptionalNumber(payload.amountPaid, 'amountPaid');
      }

      if (payload.invoiceNumber !== undefined) {
            updateData.invoiceNumber = payload.invoiceNumber?.trim();
      }

      if (payload.currency !== undefined) {
            updateData.currency = payload.currency?.trim().toUpperCase();
      }

      if (payload.orderDetails !== undefined) {
            updateData.orderDetails = normalizeOrderDetails(payload.orderDetails);
      }

      if (payload.discountName !== undefined) {
            updateData.discountName = payload.discountName?.trim();
      }

      if (payload.discountPercentage !== undefined) {
            updateData.discountPercentage = payload.discountPercentage;
      }

      if (payload.discountAmount !== undefined) {
            updateData.discountAmount = payload.discountAmount;
      }

      if (payload.repairRequestId !== undefined) {
            const repairRequestId = normalizeObjectId(payload.repairRequestId);

            if (repairRequestId !== null) {
                  updateData.repairRequestId = repairRequestId;
            }
      }

      if (payload.shopkeeperId) {
            updateData.shopkeeperId = await resolveShopkeeperId(payload.shopkeeperId);
      }

      const type = String(payload.type ?? '').trim();

      if (type) {
            updateData.type = type;
      }

      if (payload.customerInfo) {
            const customerInfo = normalizeObjectId(payload.customerInfo);
            if (customerInfo) {
                  updateData.customerInfo = customerInfo;
            }
      }

      if (payload.itemsIds && Array.isArray(payload.itemsIds)) {
            updateData.itemsIds = normalizeObjectIdArray(payload.itemsIds);
      }

      if (payload.invoiceTemplate !== undefined) {
            updateData.invoiceTemplate = String(payload.invoiceTemplate ?? '').trim() || 'default';
      }

      if (file) {
            await deleteFromCloudinary(invoice.invoice.public_id, invoice.invoice.resource_type || 'raw');
            updateData.invoice = await buildInvoiceFile(file);
      }

      const result = await Invoice.findByIdAndUpdate(id, updateData, {
            new: true,
            runValidators: true,
      })
            .populate('shopkeeperId', 'firstName lastName email phone role shopName')
            .populate('customerInfo', 'firstName lastName email phone address')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image');

      return result;
};

const deleteInvoice = async (id: string) => {
      const invoice = await Invoice.findById(id);

      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      await deleteFromCloudinary(invoice.invoice.public_id, invoice.invoice.resource_type || 'raw');

      // Also clean up any linked ID images from Cloudinary
      if (invoice.idImages?.front?.public_id) {
            await deleteFromCloudinary(invoice.idImages.front.public_id, 'image');
      }
      if (invoice.idImages?.back?.public_id) {
            await deleteFromCloudinary(invoice.idImages.back.public_id, 'image');
      }

      await Invoice.findByIdAndDelete(id);

      return null;
};

const getInvoicesByCustomerId = async (
      customerId: string,
      shopkeeperId: string,
      shopId?: unknown,
) => {
      const trimmedCustomerId = String(customerId ?? '').trim();
      const trimmedShopkeeperId = String(shopkeeperId ?? '').trim();

      if (!Types.ObjectId.isValid(trimmedCustomerId)) {
            throw new AppError('Invalid customerId', StatusCodes.BAD_REQUEST);
      }
      if (!Types.ObjectId.isValid(trimmedShopkeeperId)) {
            throw new AppError('Invalid shopkeeperId', StatusCodes.BAD_REQUEST);
      }

      const filter: Record<string, unknown> = {
            shopkeeperId: new Types.ObjectId(trimmedShopkeeperId),
            customerInfo: new Types.ObjectId(trimmedCustomerId),
      };

      if (shopId && Types.ObjectId.isValid(String(shopId))) {
            filter.$or = [{ shopId: new Types.ObjectId(String(shopId)) }, { shopId: null }];
      }

      const invoices = await Invoice.find(filter)
            .populate('shopkeeperId')
            .populate('customerInfo')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .sort({ createdAt: -1, _id: -1 })
            .lean();

      let totalInvoiced = 0;
      let totalPaid = 0;
      let totalDue = 0;

      const formattedInvoices = invoices.map((rawInv) => {
            const inv = sanitizeInvoiceIdImages(rawInv);
            const invType = String(inv.type || '').trim().toLowerCase();
            const isPurchase = invType === 'purchase invoice' || invType === 'purchase';

            const invoiceAmount = Number(inv.totalAmount) || 0;
            const paidAmount = Number(
                  inv.amountPaid ??
                  inv.paymentDetails?.amountPaid ??
                  (inv.paymentStatus === 'paid' ? invoiceAmount : 0)
            ) || 0;

            let due = 0;
            if (inv.dueAmount !== null && inv.dueAmount !== undefined) {
                  due = Number(inv.dueAmount);
            } else {
                  due = Math.max(0, invoiceAmount - paidAmount);
            }

            const status = due <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'due';

            totalInvoiced += invoiceAmount;
            totalPaid += paidAmount;
            totalDue += due;

            return {
                  ...inv,
                  invoiceAmount,
                  paidAmount,
                  dueAmount: due,
                  status,
            };
      });

      const paymentStatus = totalDue <= 0 ? 'paid' : totalPaid > 0 ? 'partial' : 'due';

      const paymentActivities = formattedInvoices
            .filter((inv) => inv.paidAmount > 0)
            .map((inv) => ({
                  id: String(inv._id),
                  date: inv.createdAt,
                  amount: inv.paidAmount,
                  paymentMethod: inv.paymentMethod || 'cash',
                  invoiceNumber: inv.invoiceNumber || `INV-${String(inv._id).slice(-4).toUpperCase()}`,
                  invoiceType: inv.type,
            }));

      return {
            invoices: formattedInvoices,
            summary: {
                  totalInvoiced,
                  totalPaid,
                  totalDue,
                  paymentStatus,
                  count: formattedInvoices.length,
            },
            paymentActivities,
      };
};

const sendInvoiceEmail = async (userId: string, payload: ISendInvoiceEmailPayload) => {
      const email = payload.email?.trim().toLowerCase();
      if (!email || !email.includes('@')) {
            throw new AppError('Valid recipient email is required', StatusCodes.BAD_REQUEST);
      }

      const sender = await User.findById(userId).select('firstName lastName shopName email');
      const senderName = sender
            ? [sender.firstName, sender.lastName].filter(Boolean).join(' ') || (sender as any).shopName
            : 'Shopkeeper';

      const invoiceRef = payload.invoiceRef || 'Invoice';
      const amountLabel = payload.amountLabel || '';
      const customerName = payload.customerName || 'Valued Customer';
      const pdfUrl = payload.pdfUrl || '';

      let invoiceDoc: any = null;
      if (payload.invoiceId && Types.ObjectId.isValid(String(payload.invoiceId))) {
            invoiceDoc = await Invoice.findById(payload.invoiceId)
                  .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .populate('repairRequestId');
      } else if (invoiceRef && invoiceRef !== 'Invoice') {
            invoiceDoc = await Invoice.findOne({ invoiceNumber: invoiceRef })
                  .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
                  .populate('repairRequestId');
      }

      let linkedRepairDoc: any =
            invoiceDoc?.repairRequestId && typeof invoiceDoc.repairRequestId === 'object'
                  ? invoiceDoc.repairRequestId
                  : null;
      if (!linkedRepairDoc && payload.repairId && Types.ObjectId.isValid(String(payload.repairId))) {
            linkedRepairDoc = await RepairRequest.findById(payload.repairId).lean();
      }

      const effectiveRepairDetails: IInvoiceRepairDetails | null = (() => {
            if (linkedRepairDoc) {
                  const bookingPhotos: string[] = [];
                  const completionPhotos: string[] = [];
                  for (const photo of linkedRepairDoc.evidencePhotos || []) {
                        const url = photo?.url;
                        if (!url) continue;
                        if (photo?.photoType === 'completion' || /completion/i.test(String(photo?.usedFor || ''))) {
                              completionPhotos.push(url);
                        } else {
                              bookingPhotos.push(url);
                        }
                  }
                  return {
                        orderNumber: linkedRepairDoc.orderNumber,
                        deviceModel: linkedRepairDoc.deviceModel,
                        modelCode: linkedRepairDoc.modelCode,
                        imeiNumber: linkedRepairDoc.IMEINumber || undefined,
                        serialNumber: linkedRepairDoc.serialNumber || undefined,
                        condition: linkedRepairDoc.condition,
                        colour: linkedRepairDoc.colour,
                        description: linkedRepairDoc.description,
                        reportedIssues: (linkedRepairDoc.issues || []).map((iss: any) => ({
                              category: iss.category || iss.issueCategory,
                              problems: iss.problems || iss.commonProblems || [],
                              estimatedPrice: iss.estimatedPrice ?? 0,
                              estimatedTime: iss.estimatedTime,
                              partName: iss.selectedPart?.partName,
                        })),
                        bookingPhotos,
                        completionPhotos,
                  };
            }
            return invoiceDoc?.repairDetails || null;
      })();

      let repairSummaryHtml = '';
      if (effectiveRepairDetails) {
            const currSym = getCurrencySymbol(invoiceDoc?.currency || linkedRepairDoc?.currency || 'GBP');
            const issuesList = (effectiveRepairDetails.reportedIssues || [])
                  .map((iss: any) => {
                        const probs = Array.isArray(iss.problems) ? iss.problems.filter(Boolean).join(', ') : '';
                        const pStr =
                              iss.estimatedPrice && Number(iss.estimatedPrice) > 0
                                    ? `${currSym}${Number(iss.estimatedPrice).toFixed(2)}`
                                    : 'Price TBC';
                        const partStr = iss.partName ? ` <span style="color:#6b7280;">(${iss.partName})</span>` : '';
                        return `<li style="margin:3px 0;"><strong>${iss.category || 'Repair Issue'}</strong>${probs ? `: ${probs}` : ''}${partStr} &mdash; <strong>${pStr}</strong></li>`;
                  })
                  .join('');

            const photosGalleryHtml = renderRepairPhotosHtml(
                  effectiveRepairDetails.bookingPhotos,
                  effectiveRepairDetails.completionPhotos
            );

            repairSummaryHtml = `
                  <div style="margin-bottom:24px; border:1px solid #e5e7eb; border-radius:8px; overflow:hidden;">
                        <div style="background:#f9fafb; padding:10px 14px; font-weight:700; font-size:12px; color:#374151; border-bottom:1px solid #e5e7eb; text-transform:uppercase;">
                              Repair Job &amp; Intake Details
                        </div>
                        <div style="padding:14px 16px; font-size:13px; color:#374151; line-height:1.5;">
                              ${effectiveRepairDetails.orderNumber ? `<div>Job Reference: <strong>${effectiveRepairDetails.orderNumber}</strong></div>` : ''}
                              ${effectiveRepairDetails.deviceModel ? `<div>Device: <strong>${effectiveRepairDetails.deviceModel}</strong>${effectiveRepairDetails.modelCode ? ` (${effectiveRepairDetails.modelCode})` : ''}</div>` : ''}
                              <div>Intake Condition: <strong>${effectiveRepairDetails.condition || 'Not recorded'}</strong></div>
                              <div>Colour: <strong>${effectiveRepairDetails.colour || 'Not recorded'}</strong></div>
                              ${effectiveRepairDetails.imeiNumber ? `<div>IMEI Number: <strong>${effectiveRepairDetails.imeiNumber}</strong></div>` : ''}
                              ${effectiveRepairDetails.serialNumber ? `<div>Serial Number: <strong>${effectiveRepairDetails.serialNumber}</strong></div>` : ''}
                              <div style="margin-top:8px;">
                                    <strong>Reported Issues:</strong>
                                    ${issuesList ? `<ul style="margin:4px 0 0 18px; padding:0;">${issuesList}</ul>` : `<div>${effectiveRepairDetails.description || 'Not recorded'}</div>`}
                              </div>
                        </div>
                  </div>
                  ${photosGalleryHtml}
            `;
      }

      let itemsHtml = '';
      if (invoiceDoc) {
            const purchaseLines: any[] = Array.isArray(invoiceDoc.purchaseItems) ? invoiceDoc.purchaseItems : [];
            const rawItems: any[] =
                  purchaseLines.length > 0
                        ? purchaseLines.map((line: any) => ({
                                name: line.productSnapshot?.deviceName || 'Item',
                                quantity: line.quantity || 1,
                                upcEan: line.catalogueBarcode || line.productSnapshot?.upc || line.productSnapshot?.ean,
                                condition: line.categoryAttributes?.condition,
                                storage: line.categoryAttributes?.storage,
                                color: line.categoryAttributes?.color,
                                units: line.identifiers || [],
                          }))
                        : (invoiceDoc.lineItems && invoiceDoc.lineItems.length > 0)
                              ? invoiceDoc.lineItems
                              : (invoiceDoc.itemsIds && invoiceDoc.itemsIds.length > 0 ? invoiceDoc.itemsIds.map((it: any) => ({ itemId: it, quantity: 1, name: it.itemName, imeiNumber: it.imeiNumber, serialNumber: it.serialNumber, upcEan: it.sku })) : []);

            if (rawItems.length > 0) {
                  const rows = rawItems.map((line: any) => {
                        const itemObj = line.itemId || {};
                        const name = line.name || itemObj.itemName || 'Item';
                        const imei = line.imeiNumber || itemObj.imeiNumber || (line.units?.[0]?.imeiNumber) || (itemObj.units && itemObj.units[0]?.imeiNumber);
                        const serial = line.serialNumber || itemObj.serialNumber || (line.units?.[0]?.serialNumber) || (itemObj.units && itemObj.units[0]?.serialNumber);
                        const upcEan = line.upcEan || itemObj.sku || (itemObj.categoryAttributes && (itemObj.categoryAttributes.upc || itemObj.categoryAttributes.ean));
                        const units = line.units && line.units.length > 0 ? line.units : (itemObj.units && itemObj.units.length > 0 ? itemObj.units : []);
                        const qty = line.quantity || 1;
                        const isDevice = Boolean(imei || serial || upcEan || units.length > 0);

                        let detailsHtml = '';
                        if (isDevice) {
                              if (units.length > 1) {
                                    const unitLines = units.slice(0, qty).map((u: any, idx: number) => `
                                          <div>Unit ${idx + 1}: IMEI: <strong>${u.imeiNumber || 'Not recorded'}</strong> | Serial: <strong>${u.serialNumber || 'Not recorded'}</strong></div>
                                    `).join('');
                                    detailsHtml = `
                                          <div style="font-size:11px; color:#4b5563; margin-top:4px; line-height:1.4;">
                                                ${unitLines}
                                                <div>UPC/EAN: <strong>${upcEan || 'Not recorded'}</strong></div>
                                          </div>
                                    `;
                              } else {
                                    detailsHtml = `
                                          <div style="font-size:11px; color:#4b5563; margin-top:4px; line-height:1.4;">
                                                <div>IMEI: <strong>${imei || 'Not recorded'}</strong></div>
                                                <div>Serial: <strong>${serial || 'Not recorded'}</strong></div>
                                                <div>UPC/EAN: <strong>${upcEan || 'Not recorded'}</strong></div>
                                          </div>
                                    `;
                              }
                        }

                        return `
                              <tr>
                                    <td style="padding:10px 12px; border-bottom:1px solid #e5e7eb; vertical-align:top;">
                                          <div style="font-weight:600; color:#111827;">${name}</div>
                                          ${detailsHtml}
                                    </td>
                                    <td align="center" style="padding:10px 12px; border-bottom:1px solid #e5e7eb; vertical-align:top; color:#374151;">
                                          ${qty}
                                    </td>
                              </tr>
                        `;
                  }).join('');

                  itemsHtml = `
                        <div style="margin-bottom:24px; border:1px solid #e5e7eb; border-radius:8px; overflow:hidden;">
                              <div style="background:#f9fafb; padding:10px 14px; font-weight:700; font-size:12px; color:#374151; border-bottom:1px solid #e5e7eb; text-transform:uppercase;">
                                    Invoice Items & Device Details
                              </div>
                              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; font-size:13px;">
                                    <tbody>
                                          ${rows}
                                    </tbody>
                              </table>
                        </div>
                  `;
            }
      }

      const html = `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<title>Invoice ${invoiceRef}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f6f8; font-family:Arial, Helvetica, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0"
          style="background:#ffffff; border-radius:12px; overflow:hidden;
          box-shadow:0 8px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background:#111827; padding:24px 30px;">
              <h2 style="margin:0; color:#ffffff; font-size:18px; letter-spacing:0.5px;">
                ${companyName} · Invoice Copy
              </h2>
            </td>
          </tr>
          <tr>
            <td style="padding:30px;">
              <p style="margin:0 0 12px 0; font-size:15px; color:#4b5563;">
                Hello ${customerName},
              </p>
              <p style="font-size:15px; line-height:1.6; color:#4b5563; margin:0 0 20px 0;">
                Please find your invoice copy for reference <strong>${invoiceRef}</strong> below.
              </p>
              
              <div style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:8px; padding:18px 24px; margin-bottom:24px;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="font-size:13px; color:#6b7280; padding-bottom:6px;">Invoice Reference:</td>
                    <td align="right" style="font-size:14px; font-weight:700; color:#111827; padding-bottom:6px;">${invoiceRef}</td>
                  </tr>
                  ${amountLabel ? `
                  <tr>
                    <td style="font-size:13px; color:#6b7280;">Total Amount:</td>
                    <td align="right" style="font-size:16px; font-weight:700; color:#0A9F55;">${amountLabel}</td>
                  </tr>` : ''}
                </table>
              </div>

              ${itemsHtml}
              ${repairSummaryHtml}

              ${pdfUrl ? `
              <div style="text-align:center; margin:28px 0;">
                <a href="${pdfUrl}" target="_blank"
                  style="display:inline-block; background:#0A9F55; color:#ffffff; text-decoration:none;
                  padding:13px 28px; border-radius:8px; font-size:15px; font-weight:600; letter-spacing:0.3px;">
                  View & Download Invoice (PDF)
                </a>
              </div>
              ` : ''}

              <p style="margin:24px 0 0 0; font-size:14px; color:#374151;">
                Best regards,<br />
                <strong>${senderName}</strong>
              </p>

              <div style="margin:30px 0; border-top:1px solid #e5e7eb;"></div>
              <p style="font-size:12px; color:#9ca3af; margin:0;">
                This is an automated invoice email sent via ${companyName}.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f9fafb; padding:16px 30px; text-align:center;">
              <p style="margin:0; font-size:12px; color:#6b7280;">
                © ${new Date().getFullYear()} ${companyName}. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;

      const attachments: Array<{ filename: string; path: string; contentType?: string }> = [];
      if (pdfUrl && (pdfUrl.startsWith('http://') || pdfUrl.startsWith('https://'))) {
            const cleanRef = invoiceRef.replace(/[^a-zA-Z0-9_-]/g, '_');
            attachments.push({
                  filename: `${cleanRef || 'Invoice'}.pdf`,
                  path: pdfUrl,
                  contentType: 'application/pdf',
            });
      }

      if (effectiveRepairDetails) {
            const seenUrls = new Set<string>();
            const addPhotoAttachment = (url: string, prefix: string, index: number) => {
                  const clean = String(url || '').trim();
                  if (!/^https?:\/\//i.test(clean) || seenUrls.has(clean) || attachments.length >= 11) {
                        return;
                  }
                  seenUrls.add(clean);
                  const extMatch = clean.match(/\.(jpg|jpeg|png|webp|avif)(?:\?|$)/i);
                  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
                  attachments.push({
                        filename: `${prefix}_${index + 1}.${ext}`,
                        path: clean,
                  });
            };
            (effectiveRepairDetails.bookingPhotos || []).forEach((u, i) => addPhotoAttachment(u, 'Booking_Photo', i));
            (effectiveRepairDetails.completionPhotos || []).forEach((u, i) => addPhotoAttachment(u, 'Completion_Photo', i));
      }

      const result = await sendEmail({
            to: email,
            subject: `Invoice ${invoiceRef}`,
            html,
            fromName: senderName,
            attachments: attachments.length > 0 ? attachments : undefined,
      });

      if (!result.success) {
            throw new AppError(result.error || 'Failed to send invoice email', StatusCodes.INTERNAL_SERVER_ERROR);
      }

      // If customerId is provided and customer has no email, optionally save
      if (payload.customerId && Types.ObjectId.isValid(payload.customerId)) {
            const cust = await Customer.findById(payload.customerId);
            if (cust && !cust.email) {
                  await Customer.findByIdAndUpdate(payload.customerId, { email });
            }
      }

      return {
            sent: true,
            recipient: email,
            invoiceRef,
      };
};

export const PREDEFINED_INVOICE_TEMPLATES = [
      {
            id: 'default',
            name: 'Default (Classic Teal)',
            category: 'Modern',
            description: 'Clean default layout with emerald/teal header, complete item grid, and total summary bar.',
            isDefault: true,
            primaryColor: '#155E63',
            accentColor: '#84CC16',
      },
      {
            id: 'classic-editorial',
            name: 'Classic Editorial',
            category: 'Traditional',
            description: 'Refined serif typography with rich burgundy accents, structured borders, and classic editorial billing format.',
            isDefault: false,
            primaryColor: '#800020',
            accentColor: '#A11D33',
      },
      {
            id: 'warm-minimal',
            name: 'Warm Minimalist',
            category: 'Traditional',
            description: 'Warm parchment backdrop, thin framing border, centered traditional letterhead, and elegant underlined items.',
            isDefault: false,
            primaryColor: '#1C1917',
            accentColor: '#84CC16',
            backgroundColor: '#FFFDEB',
      },
      {
            id: 'neo-bold',
            name: 'Neo Bold',
            category: 'Modern',
            description: 'High-contrast neo-brutalist styling with vibrant electric lime banners, rounded cards, and bold grotesque type.',
            isDefault: false,
            primaryColor: '#0F172A',
            accentColor: '#CCFF00',
            backgroundColor: '#FDF2F8',
      },
      {
            id: 'modern-retail',
            name: 'Modern Retail',
            category: 'Modern',
            description: 'Contemporary retail invoice with calming sage green table header, checkmark paid badge, and customer promo banner.',
            isDefault: false,
            primaryColor: '#2D3748',
            accentColor: '#8EA085',
      },
      {
            id: 'nordic-modern',
            name: 'Nordic Slate',
            category: 'Modern',
            description: 'Spacious Scandinavian design with extra-large typography, prominent total highlight box, and cool slate tones.',
            isDefault: false,
            primaryColor: '#0F172A',
            accentColor: '#84CC16',
            headerColor: '#F1F5F9',
      },
];

const getInvoiceTemplates = () => {
      return PREDEFINED_INVOICE_TEMPLATES;
};

export const generateScoreReviewEmailHtml = ({
      shopName,
      customerName,
      googleReviewUrl,
      logoUrl = 'cid:scorepluslogo',
}: {
      shopName: string;
      customerName: string;
      googleReviewUrl: string;
      logoUrl?: string;
}): string => {
      const escape = (str?: string) =>
            (str || '')
                  .replace(/&/g, '&amp;')
                  .replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;')
                  .replace(/"/g, '&quot;')
                  .replace(/'/g, '&#039;');

      const safeShopName = escape(shopName || 'Mobile Kit Distribution');
      const safeCustomerName = escape(customerName || 'Valued Customer');
      const safeReviewUrl = googleReviewUrl || '#';
      const safeLogoUrl = logoUrl || 'cid:scorepluslogo';

      return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Your experience matters</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding: 32px 16px; background-color: #F8FAFC;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 500px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.03);">
          <!-- Header -->
          <tr>
            <td align="center" style="padding: 32px 32px 24px 32px; border-bottom: 1px solid #F1F5F9;">
              <table cellpadding="0" cellspacing="0" style="margin: 0 auto;">
                <tr>
                  <td align="center">
                    <img
                      src="${safeLogoUrl}"
                      alt="Score+"
                      width="150"
                      style="display: block; width: 150px; max-width: 150px; height: auto; margin: 0 auto; border: 0; outline: none; text-decoration: none;"
                    />
                    <div style="font-size: 11px; color: #64748B; margin-top: 8px; font-weight: 500; letter-spacing: 0.3px;">
                      powered by imoscan
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 32px 32px 36px 32px;">
              <div style="font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; letter-spacing: 1.2px; margin-bottom: 14px;">
                ${safeShopName}
              </div>

              <h1 style="font-size: 28px; font-weight: 800; color: #0F172A; margin: 0 0 24px 0; line-height: 1.25; letter-spacing: -0.5px;">
                Your experience matters.
              </h1>

              <p style="font-size: 15px; color: #334155; margin: 0 0 16px 0; line-height: 1.6;">
                Hi ${safeCustomerName},
              </p>

              <p style="font-size: 15px; color: #334155; margin: 0 0 16px 0; line-height: 1.6;">
                Thank you for choosing ${safeShopName}. We hope you're happy with your visit.
              </p>

              <p style="font-size: 15px; color: #334155; margin: 0 0 28px 0; line-height: 1.6;">
                How did we do? We'd appreciate an honest review on Google. Your feedback helps us improve and helps other customers decide where to shop.
              </p>

              <!-- CTA Button -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 28px;">
                <tr>
                  <td align="center">
                    <a href="${safeReviewUrl}" target="_blank" style="display: block; width: 100%; box-sizing: border-box; background-color: #84CC16; color: #000000; text-align: center; font-weight: 700; font-size: 15px; padding: 15px 20px; border-radius: 12px; text-decoration: none; box-shadow: 0 2px 8px rgba(132, 204, 22, 0.25);">
                      Share your experience on Google
                    </a>
                  </td>
                </tr>
              </table>

              <p style="font-size: 15px; color: #334155; margin: 0; line-height: 1.6;">
                Thank you for your time,<br />
                <strong>The ${safeShopName} team</strong>
              </p>

              <div style="margin: 32px 0 20px 0; border-top: 1px solid #F1F5F9;"></div>

              <p style="font-size: 11px; color: #94A3B8; text-align: center; margin: 0 0 6px 0; line-height: 1.5;">
                Sent through score+ by imoscan on behalf of ${safeShopName}.
              </p>
              <p style="font-size: 11px; color: #94A3B8; text-align: center; margin: 0; line-height: 1.5;">
                <a href="#" style="color: #64748B; text-decoration: underline;">Unsubscribe from review requests.</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const sendReviewRequest = async (
      invoiceId: string,
      shopkeeperId: string,
      payload: ISendReviewRequestPayload
) => {
      const trimmedInvoiceId = String(invoiceId ?? '').trim();
      if (!Types.ObjectId.isValid(trimmedInvoiceId)) {
            throw new AppError('Invalid invoice ID', StatusCodes.BAD_REQUEST);
      }

      const invoice = await Invoice.findById(trimmedInvoiceId).populate('customerInfo');
      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      if (invoice.shopkeeperId.toString() !== shopkeeperId.toString()) {
            throw new AppError('You are not authorized to send review requests for this invoice', StatusCodes.FORBIDDEN);
      }

      const customer: any = invoice.customerInfo;
      const recipientEmail = String(payload.email || customer?.email || '').trim();
      if (!recipientEmail) {
            throw new AppError('Recipient email is required to send a review request', StatusCodes.BAD_REQUEST);
      }

      // Resolve shopkeeper & shop details
      const shopkeeper = await User.findById(shopkeeperId);
      let shopName = 'Our Store';
      let googleReviewUrl = payload.googleReviewUrl?.trim() || '';

      const shopkeeperName = shopkeeper
            ? `${shopkeeper.firstName || ''} ${shopkeeper.lastName || ''}`.trim()
            : '';

      if (invoice.shopId) {
            const shop = await Shop.findById(invoice.shopId);
            if (shop) {
                  shopName = shop.shopName || shopkeeper?.shopName || shopkeeperName || 'Our Store';
                  if (!googleReviewUrl && shop.googleReviewPageUrl) {
                        googleReviewUrl = shop.googleReviewPageUrl.trim();
                  }
            }
      }

      if (!shopName || shopName === 'Our Store') {
            shopName = shopkeeper?.shopName || shopkeeperName || 'Our Store';
      }

      if (!googleReviewUrl && (shopkeeper as any)?.googleReviewPageUrl) {
            googleReviewUrl = (shopkeeper as any).googleReviewPageUrl.trim();
      }

      if (!googleReviewUrl) {
            googleReviewUrl = 'https://google.com';
      }

      const customerName =
            payload.customerName ||
            (customer ? `${customer.firstName || ''} ${customer.lastName || ''}`.trim() : '') ||
            'Valued Customer';

      // Resolve score-plus logo for email template
      const frontendUrl = (config.frontend_url || 'http://localhost:3000').replace(/\/+$/, '');
      const remoteLogoUrl = `${frontendUrl}/images/score-plus.png`;
      let logoAttachment: { filename: string; path: string; cid: string } | undefined = undefined;
      let logoUrl = remoteLogoUrl;

      const candidatePaths = [
            path.resolve(__dirname, '../../../assets/score-plus.png'),
            path.resolve(process.cwd(), 'assets/score-plus.png'),
            path.resolve(process.cwd(), 'src/assets/score-plus.png'),
            path.resolve(process.cwd(), '../majid-website/public/images/score-plus.png'),
            path.resolve(process.cwd(), '../majid-website/public/score-plus.png'),
      ];

      const resolvedLogoPath = candidatePaths.find((p) => fs.existsSync(p));

      if (resolvedLogoPath) {
            logoAttachment = {
                  filename: 'score-plus.png',
                  path: resolvedLogoPath,
                  cid: 'scorepluslogo',
            };
            logoUrl = 'cid:scorepluslogo';
      }

      const html = generateScoreReviewEmailHtml({
            shopName,
            customerName,
            googleReviewUrl,
            logoUrl,
      });

      const emailResult = await sendEmail({
            to: recipientEmail,
            subject: `Your experience matters - ${shopName}`,
            html,
            fromName: `${shopName} via Score+`,
            attachments: logoAttachment ? [logoAttachment] : undefined,
      });

      if (!emailResult.success) {
            throw new AppError(emailResult.error || 'Failed to send review request email', StatusCodes.INTERNAL_SERVER_ERROR);
      }

      // Update invoice scoreReview tracking. Sending request must not mark review as recorded!
      const existingScoreReview = invoice.scoreReview || { status: 'none', requestCount: 0 };
      invoice.scoreReview = {
            status: existingScoreReview.status || 'none',
            source: existingScoreReview.source || 'Linked Google review',
            linkedBy: existingScoreReview.linkedBy || 'Shopkeeper',
            reviewUrl: existingScoreReview.reviewUrl,
            recordedAt: existingScoreReview.recordedAt,
            requestSentAt: new Date(),
            requestCount: (existingScoreReview.requestCount || 0) + 1,
            lastRecipientEmail: recipientEmail,
      };

      await invoice.save();

      // If customer had no email saved, update it
      if (customer && !customer.email && customer._id) {
            await Customer.findByIdAndUpdate(customer._id, { email: recipientEmail });
      }

      return {
            success: true,
            message: 'Review request sent successfully',
            scoreReview: invoice.scoreReview,
      };
};

const updateReviewStatus = async (
      invoiceId: string,
      shopkeeperId: string,
      payload: IUpdateReviewStatusPayload
) => {
      const trimmedInvoiceId = String(invoiceId ?? '').trim();
      if (!Types.ObjectId.isValid(trimmedInvoiceId)) {
            throw new AppError('Invalid invoice ID', StatusCodes.BAD_REQUEST);
      }

      const invoice = await Invoice.findById(trimmedInvoiceId);
      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      if (invoice.shopkeeperId.toString() !== shopkeeperId.toString()) {
            throw new AppError('You are not authorized to update review status for this invoice', StatusCodes.FORBIDDEN);
      }

      const existingScoreReview = invoice.scoreReview || { status: 'none', requestCount: 0 };
      const isRecorded = payload.status === 'recorded';

      invoice.scoreReview = {
            status: isRecorded ? 'recorded' : 'none',
            source: payload.source?.trim() || existingScoreReview.source || 'Linked Google review',
            linkedBy: payload.linkedBy?.trim() || existingScoreReview.linkedBy || 'Shopkeeper',
            reviewUrl: isRecorded ? (payload.reviewUrl?.trim() || existingScoreReview.reviewUrl || '') : undefined,
            recordedAt: isRecorded ? (existingScoreReview.recordedAt || new Date()) : null,
            requestSentAt: existingScoreReview.requestSentAt || null,
            requestCount: existingScoreReview.requestCount || 0,
            lastRecipientEmail: existingScoreReview.lastRecipientEmail,
      };

      await invoice.save();

      return {
            success: true,
            message: `Review status updated to ${invoice.scoreReview.status}`,
            scoreReview: invoice.scoreReview,
      };
};

const attachCustomerToInvoice = async (
      invoiceId: string,
      shopkeeperId: string,
      payload: { customerId?: string; firstName?: string; lastName?: string; email?: string; phone?: string }
) => {
      const trimmedInvoiceId = String(invoiceId ?? '').trim();
      if (!Types.ObjectId.isValid(trimmedInvoiceId)) {
            throw new AppError('Invalid invoice ID', StatusCodes.BAD_REQUEST);
      }

      const invoice = await Invoice.findById(trimmedInvoiceId);
      if (!invoice) {
            throw new AppError('Invoice not found', StatusCodes.NOT_FOUND);
      }

      if (invoice.shopkeeperId.toString() !== shopkeeperId.toString()) {
            throw new AppError('You are not authorized to modify this invoice', StatusCodes.FORBIDDEN);
      }

      let customerIdToLink = payload.customerId;

      if (!customerIdToLink && payload.firstName?.trim()) {
            const newCustomer = await Customer.create({
                  firstName: payload.firstName.trim(),
                  lastName: payload.lastName?.trim() || '',
                  email: payload.email?.trim() || '',
                  phone: payload.phone?.trim() || '',
                  shopkeeperId: new Types.ObjectId(shopkeeperId),
                  shopId: invoice.shopId || null,
            });
            customerIdToLink = newCustomer._id.toString();
      }

      if (!customerIdToLink) {
            throw new AppError('Either customerId or customer details must be provided', StatusCodes.BAD_REQUEST);
      }

      invoice.customerInfo = new Types.ObjectId(customerIdToLink);
      await invoice.save();

      const populatedInvoice = await Invoice.findById(trimmedInvoiceId)
            .populate('shopkeeperId')
            .populate('customerInfo')
            .populate('itemsIds', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image')
            .populate('lineItems.itemId', 'itemName imeiNumber serialNumber sku modelNumber units variants expectedPrice image');

      return sanitizeInvoiceIdImages(populatedInvoice);
};

const savePurchaseDraft = async (
      user: { _id?: any; id?: any; shopkeeperId?: any; role?: string; jobRole?: string },
      shopId: string | null,
      payload: Record<string, any>
) => {
      return upsertPurchaseDraft(user, shopId, payload);
};

const finalizePurchaseInvoice = async (
      user: { _id?: any; id?: any; shopkeeperId?: any; role?: string; jobRole?: string },
      shopId: string | null,
      payload: Record<string, any>,
      files?: { invoiceFile?: Express.Multer.File; nidFront?: Express.Multer.File; nidBack?: Express.Multer.File }
) => {
      return completePurchasePayout(user, shopId, payload, files);
};

const addPurchaseInvoiceToInventory = async (
      invoiceId: string,
      user: { _id?: any; id?: any; shopkeeperId?: any; role?: string; jobRole?: string }
) => {
      if (!Types.ObjectId.isValid(invoiceId)) {
            throw new AppError('Invalid invoice ID', StatusCodes.BAD_REQUEST);
      }
      const shopkeeperId = new Types.ObjectId(
            user.role === 'staff' && user.shopkeeperId ? String(user.shopkeeperId) : String(user._id || user.id)
      );
      const inv = await Invoice.findOne({ _id: new Types.ObjectId(invoiceId), shopkeeperId });
      if (!inv) {
            throw new AppError('Purchase invoice not found', StatusCodes.NOT_FOUND);
      }
      const items = (inv as any).purchaseItems || [];
      for (const item of items) {
            item.addToInventory = true;
      }
      const res = await linkPurchaseLinesToInventory(inv, shopkeeperId, inv.shopId ? new Types.ObjectId(String(inv.shopId)) : null);
      return res;
};

const getRecentlyBought = async (
      shopkeeperIdStr: string,
      shopId?: string | null,
      categoryKey?: string
) => {
      if (!Types.ObjectId.isValid(shopkeeperIdStr)) {
            throw new AppError('Invalid shopkeeperId', StatusCodes.BAD_REQUEST);
      }
      return getRecentlyBoughtByShop(new Types.ObjectId(shopkeeperIdStr), shopId, categoryKey);
};

const invoiceService = {
      createInvoice,
      savePurchaseDraft,
      finalizePurchaseInvoice,
      addPurchaseInvoiceToInventory,
      getRecentlyBought,
      getInvoiceById,
      getInvoiceByShopkeeperId,
      getInvoicesByCustomerId,
      getAllInvoices,
      updateInvoice,
      deleteInvoice,
      sendInvoiceEmail,
      getInvoiceTemplates,
      sendReviewRequest,
      updateReviewStatus,
      attachCustomerToInvoice,
};

export default invoiceService;

