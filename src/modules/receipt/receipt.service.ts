import { Types } from 'mongoose';
import { getCurrencySymbol } from '../../utils/email/email.templates';
import { Invoice } from '../invoice/invoice.model';
import RepairRequest from '../repairRequest/repairRequest.model';
import Shop from '../shop/shop.model';
import { User } from '../user/user.model';
import { computeUnifiedReceipt, toPence } from './receipt.calculator';
import { renderUnifiedReceiptHtml } from './receipt.html';
import {
      ComputedUnifiedReceipt,
      ReceiptPaymentRecord,
      ReceiptPayoutRecord,
      ReceiptRepairJobBlock,
      ReceiptShopInfo,
      ReceiptSoldLine,
      ReceiptTradeInBlock,
      UnifiedReceiptInput,
} from './receipt.types';

// In-memory rate limiter for wrong tracking codes: max 5 failed attempts per 15 min per IP
const TRACK_RATE_WINDOW_MS = 15 * 60 * 1000;
const TRACK_MAX_FAILED_ATTEMPTS = 5;
const failedTrackAttempts = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
      const now = Date.now();
      const hits = (failedTrackAttempts.get(ip) || []).filter((ts) => now - ts < TRACK_RATE_WINDOW_MS);
      failedTrackAttempts.set(ip, hits);
      return hits.length >= TRACK_MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(ip: string): void {
      const now = Date.now();
      const hits = (failedTrackAttempts.get(ip) || []).filter((ts) => now - ts < TRACK_RATE_WINDOW_MS);
      hits.push(now);
      failedTrackAttempts.set(ip, hits);
}

export function clearTrackRateLimitForTest(): void {
      failedTrackAttempts.clear();
}

export async function resolveReceiptShopInfo(
      shopId?: Types.ObjectId | string | null,
      shopkeeperId?: Types.ObjectId | string | null
): Promise<ReceiptShopInfo> {
      let shopDoc: any = null;
      if (shopId && Types.ObjectId.isValid(String(shopId))) {
            shopDoc = await Shop.findById(shopId).lean();
      }
      if (!shopDoc && shopkeeperId && Types.ObjectId.isValid(String(shopkeeperId))) {
            shopDoc = await Shop.findOne({ shopkeeperId, isDefault: true }).lean();
            if (!shopDoc) {
                  shopDoc = await Shop.findOne({ shopkeeperId }).lean();
            }
      }
      const userDoc: any =
            shopkeeperId && Types.ObjectId.isValid(String(shopkeeperId))
                  ? await User.findById(shopkeeperId).lean()
                  : null;

      const currencyCode = shopDoc?.currency || userDoc?.currency || 'GBP';
      const symbol = getCurrencySymbol(currencyCode);

      return {
            legalName:
                  shopDoc?.shopName ||
                  userDoc?.companyName ||
                  [userDoc?.firstName, userDoc?.lastName].filter(Boolean).join(' ') ||
                  'Shop',
            shortCode: shopDoc?.storeCode || '',
            addressLine1: shopDoc?.addressLine1 || '',
            town: shopDoc?.town || '',
            county: shopDoc?.county || '',
            postcode: shopDoc?.postcode || '',
            fullAddress: shopDoc?.shopAddress || shopDoc?.storeSupport?.address || userDoc?.address || '',
            phone: shopDoc?.storeSupport?.phone || shopDoc?.whatsappNumber || userDoc?.phoneNumber || '',
            website: shopDoc?.website || '',
            vatNo: shopDoc?.vatNo || '',
            companyNo: shopDoc?.companyNo || '',
            logoUrl: shopDoc?.image?.url || userDoc?.avatar?.url || '',
            currencySymbol: symbol,
      };
}

function mapRepairDocToBlock(rep: any): ReceiptRepairJobBlock {
      const jobNo = rep.jobNumber || rep.orderNumber || `RP-${String(rep._id).slice(-4).toUpperCase()}`;
      const issuesText = Array.isArray(rep.issues) && rep.issues.length > 0
            ? rep.issues
                    .map((i: any) => `${i.category || ''}${Array.isArray(i.problems) && i.problems.length ? `: ${i.problems.join(', ')}` : ''}`)
                    .filter(Boolean)
                    .join('; ')
            : rep.description || 'Device repair';

      const itemsLeftParts: string[] = [];
      if (rep.itemsLeft) {
            itemsLeftParts.push(rep.itemsLeft);
      } else if (rep.collectedWithCase === 'with_case') {
            itemsLeftParts.push('Phone case');
      } else if (rep.collectedWithCase === 'other_devices') {
            itemsLeftParts.push('Other accessories/devices');
      }

      const conditionParts: string[] = [];
      if (rep.conditionNote) {
            conditionParts.push(rep.conditionNote);
      } else if (rep.condition) {
            conditionParts.push(rep.condition);
      }

      return {
            jobNo,
            device: [rep.modelName || rep.deviceModel, rep.colour].filter(Boolean).join(' '),
            imeiOrSerial: rep.IMEINumber || rep.serialNumber || '',
            serialType: rep.serialType === 'serial' ? 'serial' : 'imei',
            bookedAt: rep.createdAt,
            readyBy: rep.readyBy || rep.expectedCollectionDate,
            handedIn: rep.handedIn !== false,
            handedInAt: rep.handedInAt || rep.createdAt,
            broughtInAt: rep.broughtInAt,
            conditionNote: conditionParts.join(' '),
            passcodeGiven: Boolean(rep.passcodeGiven || rep.devicePasscode?.isSet),
            findMyOn: Boolean(rep.findMyOn),
            itemsLeft: itemsLeftParts.length > 0 ? itemsLeftParts.join(', ') : 'None',
            fault: issuesText,
            workDone: rep.workDone || rep.technicianFeedback || '',
            technician: rep.technician || rep.technicianDetails?.name || '',
            warrantyText: rep.warrantyText || '90 days on parts and labour',
            quoteP: toPence(rep.price || 0),
            chargeP: toPence(rep.price || 0),
      };
}

export async function buildReceiptFromInvoice(
      invoiceId: string,
      options: { paperWidthMm?: 80 | 58; reprint?: boolean } = {}
): Promise<{ receipt: ComputedUnifiedReceipt; html: string }> {
      const inv: any = await Invoice.findById(invoiceId)
            .populate('customerInfo')
            .populate('itemsIds')
            .populate('repairRequestId')
            .populate('shopkeeperId')
            .lean();

      if (!inv) {
            throw Object.assign(new Error('Invoice not found'), { statusCode: 404 });
      }

      const shopkeeperId = inv.shopkeeperId?._id || inv.shopkeeperId;
      const shop = await resolveReceiptShopInfo(inv.shopId, shopkeeperId);
      if (inv.currency) {
            shop.currencySymbol = getCurrencySymbol(inv.currency);
      }

      const cust = inv.customerInfo || {};
      const customerName =
            [cust.firstName, cust.lastName].filter(Boolean).join(' ').trim() ||
            cust.name ||
            'Walk-in Customer';
      const customerPhone = cust.phoneNumber || cust.phone || '';

      const servedBy =
            [inv.shopkeeperId?.firstName, inv.shopkeeperId?.lastName].filter(Boolean).join(' ').trim() ||
            'Staff';

      // Map sold lines
      const soldLines: ReceiptSoldLine[] = [];
      const rawLineItems = Array.isArray(inv.lineItems) ? inv.lineItems : [];
      const populatedItems = Array.isArray(inv.itemsIds) ? inv.itemsIds : [];

      if (rawLineItems.length > 0) {
            for (const li of rawLineItems) {
                  const invItem = populatedItems.find(
                        (it: any) => String(it._id) === String(li.itemId)
                  );
                  const qty = Math.max(1, Number(li.quantity) || 1);
                  const unitPrice = Number(li.unitPrice ?? invItem?.sellingPrice ?? invItem?.price ?? 0);
                  const firstUnit = Array.isArray(li.units) && li.units.length > 0 ? li.units[0] : {};
                  soldLines.push({
                        name: li.name || invItem?.itemName || invItem?.name || 'Item',
                        variant: invItem?.storage?.join?.('/') || '',
                        imei: li.imeiNumber || firstUnit?.imeiNumber || invItem?.imeiNumber || '',
                        serial: li.serialNumber || firstUnit?.serialNumber || invItem?.serialNumber || '',
                        upc: li.upcEan || invItem?.barcode || '',
                        warrantyText: invItem?.warranty || '',
                        qty,
                        unitPriceP: toPence(unitPrice),
                        discountPct: Number(li.discountPct ?? 0),
                  });
            }
      } else if (populatedItems.length > 0) {
            for (const item of populatedItems) {
                  soldLines.push({
                        name: item.itemName || item.name || 'Item',
                        imei: item.imeiNumber || '',
                        serial: item.serialNumber || '',
                        upc: item.barcode || '',
                        qty: 1,
                        unitPriceP: toPence(item.sellingPrice ?? item.price ?? 0),
                        discountPct: 0,
                  });
            }
      }

      // Map repair job if linked
      const repairs: ReceiptRepairJobBlock[] = [];
      if (inv.repairRequestId && typeof inv.repairRequestId === 'object') {
            repairs.push(mapRepairDocToBlock(inv.repairRequestId));
      } else if (inv.repairDetails && inv.repairDetails.deviceModel) {
            repairs.push({
                  jobNo: inv.repairDetails.orderNumber || 'RP-0000',
                  device: [inv.repairDetails.deviceModel, inv.repairDetails.colour].filter(Boolean).join(' '),
                  imeiOrSerial: inv.repairDetails.imeiNumber || inv.repairDetails.serialNumber || '',
                  serialType: inv.repairDetails.serialNumber && !inv.repairDetails.imeiNumber ? 'serial' : 'imei',
                  handedIn: true,
                  fault: inv.repairDetails.description || 'Repair',
                  quoteP: toPence(inv.totalAmount || 0),
                  chargeP: toPence(inv.totalAmount || 0),
            });
      }

      // Map trade-in block
      const tradeIns: ReceiptTradeInBlock[] = [];
      if (inv.tradeInDetails && (inv.tradeInDetails.deviceName || Number(inv.tradeInDetails.tradeInCredit) > 0 || Number(inv.tradeInDetails.buyingPrice) > 0)) {
            const ti = inv.tradeInDetails;
            const tiVal = Number(ti.tradeInCredit || ti.buyingPrice || 0);
            tradeIns.push({
                  model: ti.deviceName || ti.modelNumber || 'Trade-in device',
                  storage: ti.storage || '',
                  colour: ti.color || '',
                  imei: ti.imei || '',
                  serial: ti.serialNumber || '',
                  grade: ti.grade || ti.condition || '',
                  gradeNote: ti.gradeNote || '',
                  batteryPct: ti.batteryHealth || undefined,
                  checks: {
                        findMyOff: ti.findMyOff !== false,
                        blacklistClear: ti.blacklistClear !== undefined ? Boolean(ti.blacklistClear) : (ti.blacklistStatus || '').toLowerCase() !== 'blacklisted',
                        noFinance: ti.noFinance !== false,
                        dataWiped: ti.dataWiped !== false,
                        overrideReason: ti.overrideReason || '',
                  },
                  valueP: toPence(tiVal),
            });
      }

      // Map payments & payouts
      const payments: ReceiptPaymentRecord[] = [];
      let payout: ReceiptPayoutRecord | null = null;

      if (inv.repairRequestId && Array.isArray(inv.repairRequestId.paymentHistory) && inv.repairRequestId.paymentHistory.length > 0) {
            for (const ph of inv.repairRequestId.paymentHistory) {
                  payments.push({
                        takenAt: ph.takenAt || inv.createdAt,
                        method: ph.method || 'cash',
                        amountP: toPence(ph.amount || 0),
                        cardLast4: ph.cardLast4,
                        cardBrand: ph.cardBrand,
                        entry: ph.entry,
                        isDeposit: Boolean(ph.isDeposit),
                        isPayout: Boolean(ph.isPayout),
                        isToday: !ph.isDeposit,
                  });
            }
      } else if (inv.repairRequestId && Number(inv.repairRequestId.depositPaid || 0) > 0) {
            payments.push({
                  takenAt: inv.repairRequestId.createdAt || inv.createdAt,
                  method: inv.repairRequestId.depositMethod || 'cash',
                  amountP: toPence(inv.repairRequestId.depositPaid),
                  isDeposit: true,
                  isToday: false,
            });
      }

      const paidAmt = Number(inv.amountPaid ?? inv.paymentDetails?.amountPaid ?? 0);
      if (paidAmt > 0) {
            payments.push({
                  takenAt: inv.createdAt || new Date(),
                  method: inv.paymentMethod || 'cash',
                  amountP: toPence(paidAmt),
                  cashReceivedP: inv.paymentDetails?.amountReceived ? toPence(inv.paymentDetails.amountReceived) : undefined,
                  cardLast4: inv.paymentDetails?.cardLastFour || undefined,
                  cardBrand: inv.paymentDetails?.cardholderName ? 'Card' : undefined,
                  isToday: true,
            });
      }

      if (inv.payoutDetails && inv.payoutDetails.method && inv.payoutDetails.method !== 'unpaid') {
            const po = inv.payoutDetails;
            const poAmt = Number(po.bankTransferAmount || po.cashAmount || 0);
            payout = {
                  method: po.method,
                  payeeName: po.payeeName || inv.bankDetails?.accountHolderName || customerName,
                  sortCode: po.sortCode || inv.bankDetails?.sortCode || '',
                  accountLast4: po.accountLast4 || inv.paymentDetails?.accountLastFour || (inv.bankDetails?.accountNumber ? String(inv.bankDetails.accountNumber).slice(-4) : ''),
                  reference: po.transferReference || inv.paymentDetails?.transactionReference || '',
                  amountP: toPence(poAmt),
                  paidAt: po.paidAt || inv.createdAt,
            };
      }

      const receiptNumber = inv.receiptNumber || inv.invoiceNumber || `INV-${String(inv._id).slice(-8).toUpperCase()}`;
      const reprintedAt = options.reprint ? new Date() : inv.reprintedAt || null;
      if (options.reprint) {
            await Invoice.findByIdAndUpdate(invoiceId, { $set: { reprintedAt } });
      }

      const input: UnifiedReceiptInput = {
            receiptType: 'sale',
            receiptNumber,
            issuedAt: inv.createdAt || new Date(),
            servedBy,
            reprintedAt,
            shop,
            customer: {
                  name: customerName,
                  phone: customerPhone,
                  idType: inv.idVerification?.documentType || '',
                  idLast4: inv.idVerification?.idNumberLast4 || '',
            },
            soldLines,
            repairs,
            tradeIns,
            billDiscountP: toPence(inv.discountAmount || 0),
            payments,
            payout,
      };

      const receipt = computeUnifiedReceipt(input);
      const html = await renderUnifiedReceiptHtml(receipt, { paperWidthMm: options.paperWidthMm });
      return { receipt, html };
}

export async function buildReceiptFromRepair(
      repairId: string,
      options: { mode?: 'booking' | 'collection'; paperWidthMm?: 80 | 58; reprint?: boolean } = {}
): Promise<{ receipt: ComputedUnifiedReceipt; html: string }> {
      const rep: any = await RepairRequest.findById(repairId)
            .populate('customerId')
            .populate('userId')
            .lean();

      if (!rep) {
            throw Object.assign(new Error('Repair request not found'), { statusCode: 404 });
      }

      const shopkeeperId = rep.userId?._id || rep.userId;
      const shop = await resolveReceiptShopInfo(rep.shopId, shopkeeperId);
      if (rep.currency) {
            shop.currencySymbol = getCurrencySymbol(rep.currency);
      }

      const cust = rep.customerId || {};
      const customerName =
            rep.firstName ||
            [cust.firstName, cust.lastName].filter(Boolean).join(' ').trim() ||
            'Customer';
      const customerPhone = rep.phoneNumber || cust.phoneNumber || '';
      const servedBy =
            [rep.userId?.firstName, rep.userId?.lastName].filter(Boolean).join(' ').trim() || 'Staff';

      const isBooking = (options.mode || 'booking') === 'booking';
      const jobBlock = mapRepairDocToBlock(rep);

      const payments: ReceiptPaymentRecord[] = [];
      if (Array.isArray(rep.paymentHistory) && rep.paymentHistory.length > 0) {
            for (const ph of rep.paymentHistory) {
                  payments.push({
                        takenAt: ph.takenAt || rep.createdAt,
                        method: ph.method || 'cash',
                        amountP: toPence(ph.amount || 0),
                        cardLast4: ph.cardLast4,
                        cardBrand: ph.cardBrand,
                        entry: ph.entry,
                        isDeposit: Boolean(ph.isDeposit),
                        isPayout: Boolean(ph.isPayout),
                        isToday: isBooking ? true : !ph.isDeposit,
                  });
            }
      } else if (Number(rep.depositPaid || 0) > 0) {
            payments.push({
                  takenAt: rep.createdAt || new Date(),
                  method: rep.depositMethod || 'cash',
                  amountP: toPence(rep.depositPaid),
                  isDeposit: true,
                  isToday: isBooking,
            });
      }

      const trackingCode = rep.trackingCode || '';
      const jobNo = jobBlock.jobNo;
      const trackingUrl = trackingCode
            ? `https://imoscan.com/track/${encodeURIComponent(`${jobNo}-${trackingCode}`)}`
            : `https://imoscan.com/track`;

      const receiptNumber = isBooking
            ? rep.bookingNumber || `BK-${String(rep._id).slice(-8).toUpperCase()}`
            : rep.orderNumber || `INV-${String(rep._id).slice(-8).toUpperCase()}`;

      const reprintedAt = options.reprint ? new Date() : rep.reprintedAt || null;
      if (options.reprint) {
            await RepairRequest.findByIdAndUpdate(repairId, { $set: { reprintedAt } });
      }

      const input: UnifiedReceiptInput = {
            receiptType: isBooking ? 'booking' : 'sale',
            receiptNumber,
            issuedAt: rep.createdAt || new Date(),
            servedBy,
            reprintedAt,
            shop,
            customer: {
                  name: customerName,
                  phone: customerPhone,
            },
            repairs: [jobBlock],
            payments,
            trackingCode,
            trackingUrl,
      };

      const receipt = computeUnifiedReceipt(input);
      const html = await renderUnifiedReceiptHtml(receipt, { paperWidthMm: options.paperWidthMm });
      return { receipt, html };
}

export interface PublicRepairTrackResult {
      jobNumber: string;
      firstName: string;
      device: string;
      repairSummary: string;
      status: string;
      statusLabel: string;
      sideState: 'waiting-for-part' | 'cant-be-repaired' | null;
      currentStepIndex: number;
      steps: Array<{
            key: string;
            label: string;
            subtitle: string;
            completed: boolean;
            active: boolean;
      }>;
      readyBy: Date | string | null;
      quoteP: number;
      paidP: number;
      toPayP: number;
      currencySymbol: string;
      shop: {
            name: string;
            address: string;
            hours: string;
            phone: string;
      };
}

function mapStatusToTracker(rep: any): {
      statusLabel: string;
      sideState: 'waiting-for-part' | 'cant-be-repaired' | null;
      stepIndex: number;
} {
      const s = String(rep.status || 'inProgress').toLowerCase();
      if (s === 'waiting-for-parts') {
            return { statusLabel: 'Waiting for part', sideState: 'waiting-for-part', stepIndex: 1 };
      }
      if (s === 'unable-to-repair' || s === 'rejected') {
            return { statusLabel: "Can't be repaired", sideState: 'cant-be-repaired', stepIndex: 1 };
      }
      if (s === 'collected') {
            return { statusLabel: 'Collected', sideState: null, stepIndex: 4 };
      }
      if (s === 'completed' || s === 'ready-for-collection') {
            return { statusLabel: 'Ready to collect', sideState: null, stepIndex: 3 };
      }
      if (s === 'start-work' || s === 'repairing' || s === 'order-assigned') {
            return { statusLabel: 'Being repaired', sideState: null, stepIndex: 2 };
      }
      if (s === 'diagnosing' || s === 'inreview' || s === 'quote_sent' || s === 'quote-sent' || s === 'approved') {
            return { statusLabel: 'Checked', sideState: null, stepIndex: 1 };
      }
      return { statusLabel: 'Booked in', sideState: null, stepIndex: 0 };
}

export async function trackPublicRepair(params: {
      job?: string;
      code?: string;
      jobCode?: string;
      clientIp?: string;
}): Promise<PublicRepairTrackResult> {
      const ip = params.clientIp || 'unknown';
      if (isRateLimited(ip)) {
            throw Object.assign(
                  new Error('Too many incorrect tracking attempts. Please try again in 15 minutes.'),
                  { statusCode: 429 }
            );
      }

      let rawJob = (params.job || '').trim().toUpperCase();
      let rawCode = (params.code || '').trim().toUpperCase();

      if (params.jobCode && (!rawJob || !rawCode)) {
            const cleaned = params.jobCode.trim().toUpperCase();
            const lastDash = cleaned.lastIndexOf('-');
            if (lastDash > 0) {
                  rawJob = cleaned.slice(0, lastDash);
                  rawCode = cleaned.slice(lastDash + 1);
            }
      }

      if (!rawJob || !rawCode) {
            throw Object.assign(new Error('Job number and 4-character code are required.'), {
                  statusCode: 400,
            });
      }

      const rep: any = await RepairRequest.findOne({
            $or: [{ jobNumber: rawJob }, { orderNumber: rawJob }],
            trackingCode: rawCode,
      }).lean();

      if (!rep) {
            recordFailedAttempt(ip);
            throw Object.assign(new Error('Invalid job number or tracking code.'), {
                  statusCode: 404,
            });
      }

      // Expire 90 days after collection
      if (rep.collectedAt) {
            const expiryMs = new Date(rep.collectedAt).getTime() + 90 * 24 * 60 * 60 * 1000;
            if (Date.now() > expiryMs) {
                  throw Object.assign(
                        new Error('This tracking link has expired (more than 90 days since collection).'),
                        { statusCode: 410 }
                  );
            }
      }

      const shopInfo = await resolveReceiptShopInfo(rep.shopId, rep.userId);
      const shopDoc: any = rep.shopId
            ? await Shop.findById(rep.shopId).lean()
            : await Shop.findOne({ shopkeeperId: rep.userId, isDefault: true }).lean();

      const quoteP = toPence(rep.price || 0);
      const paidP = Array.isArray(rep.paymentHistory) && rep.paymentHistory.length > 0
            ? rep.paymentHistory.reduce((acc: number, p: any) => acc + toPence(p.amount || 0), 0)
            : toPence(rep.depositPaid || 0);
      const toPayP = Math.max(0, quoteP - paidP);

      const { statusLabel, sideState, stepIndex } = mapStatusToTracker(rep);

      const firstName = String(rep.firstName || 'Customer').trim().split(/\s+/)[0] || 'Customer';
      const device = [rep.modelName || rep.deviceModel, rep.colour].filter(Boolean).join(' ');
      const repairSummary = Array.isArray(rep.issues) && rep.issues.length > 0
            ? rep.issues.map((i: any) => i.category).filter(Boolean).join(', ')
            : 'Device repair';

      const openHours =
            shopDoc?.openingTime && shopDoc?.closingTime
                  ? `Open today ${shopDoc.openingTime} to ${shopDoc.closingTime}`
                  : 'Open today';

      const stepDefs = [
            { key: 'booked', label: 'Booked in', subtitle: 'Device booked with shop' },
            { key: 'checked', label: 'Checked', subtitle: 'Diagnostics completed' },
            { key: 'repairing', label: 'Being repaired', subtitle: rep.technician ? `Technician: ${rep.technician}` : 'Work in progress' },
            { key: 'ready', label: 'Ready to collect', subtitle: "We'll text you when it's ready" },
            { key: 'collected', label: 'Collected', subtitle: 'Device collected by customer' },
      ];

      // Strictly return non-PII fields only (never IMEI, full phone, passcode, or condition notes)
      return {
            jobNumber: rep.jobNumber || rep.orderNumber,
            firstName,
            device,
            repairSummary,
            status: rep.status,
            statusLabel,
            sideState,
            currentStepIndex: stepIndex,
            steps: stepDefs.map((s, idx) => ({
                  ...s,
                  completed: idx < stepIndex || (stepIndex === 4 && idx === 4),
                  active: idx === stepIndex && stepIndex < 4,
            })),
            readyBy: rep.readyBy || rep.expectedCollectionDate || null,
            quoteP,
            paidP,
            toPayP,
            currencySymbol: shopInfo.currencySymbol || '£',
            shop: {
                  name: shopInfo.legalName,
                  address:
                        [shopInfo.addressLine1, shopInfo.town, shopInfo.postcode].filter(Boolean).join(', ') ||
                        shopInfo.fullAddress ||
                        '',
                  hours: openHours,
                  phone: shopInfo.phone || '',
            },
      };
}
