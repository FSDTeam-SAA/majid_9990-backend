import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { StatusCodes } from 'http-status-codes';
import config from '../../config/config';
import AppError from '../../errors/AppError';
import { getCurrencySymbol } from '../../utils/currency';
import { createNotification } from '../socket/notification.service';
import { Invoice } from '../invoice/invoice.model';
import { Shop } from '../shop/shop.model';
import { ensureDefaultShop, isValidObjectId } from '../shop/shop.utils';
import { User } from '../user/user.model';
import { CashAuditLog } from './cashAuditLog.model';
import { CashDay } from './cashDay.model';
import {
      AUTH_LOCKOUT_DURATION_MS,
      AUTH_LOCKOUT_MAX_ATTEMPTS,
      DEFAULT_COUNT_REASON_THRESHOLD_PENCE,
      canUndoStatusChange,
      computeAllShopsTotals,
      computeCloseDayPlan,
      computeFlowBreakdown,
      computePeriodCheck,
      computeShopBalances,
      extractCashMovementFromInvoice,
      fromPence,
      isOwnerOrManagerRole,
      toPence,
} from './cashLedger.calculator';
import {
      CashMovementType,
      CredentialType,
      HandoverStatus,
      ICashActorContext,
      IHandoverUndoSnapshot,
      VerifyMethod,
} from './cashLedger.types';
import { CashMovement } from './cashMovement.model';
import { OwnerHandover } from './ownerHandover.model';

const formatUserName = (u: any, fallback = 'Staff'): string => {
      if (!u) return fallback;
      const full = `${u.firstName || ''} ${u.lastName || ''}`.trim();
      return full || u.shopName || u.email || fallback;
};

const formatPounds = (pence: number, currency = 'GBP'): string => {
      const symbol = getCurrencySymbol(currency);
      return `${symbol}${(pence / 100).toFixed(2)}`;
};

const getDayBounds = (period: string, fromStr?: string, toStr?: string) => {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

      if (period === 'custom' && fromStr && toStr) {
            const from = new Date(fromStr);
            const to = new Date(toStr);
            if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
                  from.setHours(0, 0, 0, 0);
                  to.setHours(23, 59, 59, 999);
                  return { from, to };
            }
      }

      if (period === 'yesterday') {
            const from = new Date(startOfToday);
            from.setDate(from.getDate() - 1);
            const to = new Date(startOfToday.getTime() - 1);
            return { from, to };
      }

      if (period === 'week' || period === '7d') {
            const from = new Date(startOfToday);
            from.setDate(from.getDate() - 6);
            return { from, to: now };
      }

      if (period === 'month' || period === '30d') {
            const from = new Date(startOfToday);
            from.setDate(from.getDate() - 29);
            return { from, to: now };
      }

      return { from: startOfToday, to: now };
};

class CashManagementService {
      /**
       * Resolves the effective actor (respecting X-Staff-Session header when the mobile
       * POS switches to a staff member under an owner login token).
       */
      public async resolveActorContext(req: any): Promise<ICashActorContext> {
            const baseUser = req.user;
            if (!baseUser) {
                  throw new AppError('You are not authorized', StatusCodes.UNAUTHORIZED);
            }

            const shopkeeperId = new Types.ObjectId(
                  baseUser.role === 'staff' && baseUser.shopkeeperId
                        ? String(baseUser.shopkeeperId)
                        : String(baseUser._id)
            );

            let effectiveUser: any = baseUser;
            const staffSessionToken = req.headers?.['x-staff-session'] as string | undefined;

            if (staffSessionToken && staffSessionToken !== 'invalid') {
                  try {
                        const decoded: any = jwt.verify(staffSessionToken, config.JWT_SECRET as string);
                        if (decoded?._id && Types.ObjectId.isValid(String(decoded._id))) {
                              const staffUser = await User.findById(decoded._id).lean();
                              if (
                                    staffUser &&
                                    (String(staffUser.shopkeeperId || '') === String(shopkeeperId) ||
                                          String(staffUser._id) === String(shopkeeperId))
                              ) {
                                    effectiveUser = staffUser;
                              }
                        }
                  } catch {
                        throw new AppError('Invalid or expired staff session', StatusCodes.UNAUTHORIZED);
                  }
            }

            const role = String(effectiveUser.role || '').toLowerCase();
            const jobRole = String(effectiveUser.jobRole || '');
            const ownerOrMgr = isOwnerOrManagerRole({ role, jobRole });
            const assignedRaw = effectiveUser.assignedShopId || effectiveUser.shopId || null;

            return {
                  shopkeeperId,
                  actorId: new Types.ObjectId(String(effectiveUser._id)),
                  actorName: formatUserName(effectiveUser, role === 'staff' ? 'Staff' : 'Owner'),
                  role,
                  jobRole,
                  isOwnerOrManager: ownerOrMgr,
                  isStaffNonManager: !ownerOrMgr,
                  assignedShopId:
                        assignedRaw && Types.ObjectId.isValid(String(assignedRaw))
                              ? new Types.ObjectId(String(assignedRaw))
                              : null,
            };
      }

      public async resolveShopForActor(actor: ICashActorContext, requestedShopId?: string | null) {
            const defaultShop = await ensureDefaultShop(actor.shopkeeperId);

            if (actor.isStaffNonManager) {
                  if (actor.assignedShopId) {
                        const assigned = await Shop.findOne({
                              _id: actor.assignedShopId,
                              shopkeeperId: actor.shopkeeperId,
                              isActive: true,
                        }).lean();
                        if (assigned) return assigned;
                  }
                  return defaultShop;
            }

            if (requestedShopId && isValidObjectId(requestedShopId)) {
                  const found = await Shop.findOne({
                        _id: new Types.ObjectId(String(requestedShopId)),
                        shopkeeperId: actor.shopkeeperId,
                  }).lean();
                  if (found) return found;
            }

            return defaultShop;
      }

      private async writeAuditLog(params: {
            shopId: Types.ObjectId;
            shopkeeperId: Types.ObjectId;
            cashDayId?: Types.ObjectId | null;
            handoverId?: Types.ObjectId | null;
            movementId?: Types.ObjectId | null;
            action: string;
            actorId: Types.ObjectId;
            actorName: string;
            actorRole: string;
            targetUserId?: Types.ObjectId | null;
            targetUserName?: string | null;
            amountPence?: number | null;
            details?: Record<string, unknown>;
      }) {
            await CashAuditLog.create({
                  shopId: params.shopId,
                  shopkeeperId: params.shopkeeperId,
                  cashDayId: params.cashDayId ?? null,
                  handoverId: params.handoverId ?? null,
                  movementId: params.movementId ?? null,
                  action: params.action,
                  actorId: params.actorId,
                  actorName: params.actorName,
                  actorRole: params.actorRole,
                  targetUserId: params.targetUserId ?? null,
                  targetUserName: params.targetUserName ?? null,
                  amountPence: params.amountPence ?? null,
                  details: params.details || {},
            });
      }

      /**
       * Verifies a staff/owner's imoscan login password or 4-digit PIN.
       * Enforces 5 wrong tries -> 5-minute lockout per user. Never logs/stores credentials.
       */
      public async verifyUserCredential(params: {
            userId: string;
            shopkeeperId: Types.ObjectId;
            shopId: Types.ObjectId;
            credential: string;
            credentialType: CredentialType;
            actor: ICashActorContext;
      }) {
            if (!Types.ObjectId.isValid(params.userId)) {
                  throw new AppError('Please select a valid team member', StatusCodes.BAD_REQUEST);
            }

            const target = await User.findById(params.userId).select(
                  '+password +staffPin +cashAuthFailedAttempts +cashAuthLockedUntil firstName lastName email role jobRole shopkeeperId'
            );

            if (!target) {
                  throw new AppError('Team member not found', StatusCodes.NOT_FOUND);
            }

            const belongsToShop =
                  String(target._id) === String(params.shopkeeperId) ||
                  String(target.shopkeeperId || '') === String(params.shopkeeperId);
            if (!belongsToShop) {
                  throw new AppError('Team member does not belong to this shop', StatusCodes.FORBIDDEN);
            }

            const targetName = formatUserName(target, 'Team member');
            const now = new Date();
            const lockedUntil = target.cashAuthLockedUntil ? new Date(target.cashAuthLockedUntil) : null;

            if (lockedUntil && lockedUntil > now) {
                  const minsLeft = Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 60000));
                  throw new AppError(
                        `${targetName} is locked after 5 incorrect attempts. Try again in ${minsLeft} minute(s).`,
                        StatusCodes.TOO_MANY_REQUESTS
                  );
            }

            const rawCredential = String(params.credential || '');
            if (!rawCredential) {
                  throw new AppError(
                        params.credentialType === 'pin'
                              ? 'Enter the 4-digit PIN'
                              : 'Enter your imoscan login password',
                        StatusCodes.BAD_REQUEST
                  );
            }

            let matched = false;
            if (params.credentialType === 'pin') {
                  if (!/^\d{4}$/.test(rawCredential.trim())) {
                        throw new AppError('PIN must be exactly 4 digits', StatusCodes.BAD_REQUEST);
                  }
                  if (!target.staffPin) {
                        throw new AppError(
                              `${targetName} does not have a 4-digit PIN set yet. Confirm using their login password or set a PIN.`,
                              StatusCodes.BAD_REQUEST
                        );
                  }
                  matched = await bcrypt.compare(rawCredential.trim(), target.staffPin);
            } else {
                  matched = await bcrypt.compare(rawCredential, target.password);
            }

            if (!matched) {
                  const previousAttempts =
                        lockedUntil && lockedUntil <= now ? 0 : Number(target.cashAuthFailedAttempts || 0);
                  const nextAttempts = previousAttempts + 1;

                  if (nextAttempts >= AUTH_LOCKOUT_MAX_ATTEMPTS) {
                        const newLockedUntil = new Date(now.getTime() + AUTH_LOCKOUT_DURATION_MS);
                        await User.updateOne(
                              { _id: target._id },
                              {
                                    $set: {
                                          cashAuthFailedAttempts: nextAttempts,
                                          cashAuthLockedUntil: newLockedUntil,
                                    },
                              }
                        );
                        await this.writeAuditLog({
                              shopId: params.shopId,
                              shopkeeperId: params.shopkeeperId,
                              action: 'auth_locked',
                              actorId: params.actor.actorId,
                              actorName: params.actor.actorName,
                              actorRole: params.actor.role,
                              targetUserId: new Types.ObjectId(String(target._id)),
                              targetUserName: targetName,
                              details: {
                                    credentialType: params.credentialType,
                                    lockedUntil: newLockedUntil.toISOString(),
                              },
                        });
                        throw new AppError(
                              `5 incorrect attempts for ${targetName}. Locked for 5 minutes.`,
                              StatusCodes.TOO_MANY_REQUESTS
                        );
                  }

                  await User.updateOne(
                        { _id: target._id },
                        { $set: { cashAuthFailedAttempts: nextAttempts, cashAuthLockedUntil: null } }
                  );
                  await this.writeAuditLog({
                        shopId: params.shopId,
                        shopkeeperId: params.shopkeeperId,
                        action: 'auth_failed',
                        actorId: params.actor.actorId,
                        actorName: params.actor.actorName,
                        actorRole: params.actor.role,
                        targetUserId: new Types.ObjectId(String(target._id)),
                        targetUserName: targetName,
                        details: {
                              credentialType: params.credentialType,
                              attempts: nextAttempts,
                              remaining: AUTH_LOCKOUT_MAX_ATTEMPTS - nextAttempts,
                        },
                  });
                  throw new AppError(
                        `Incorrect ${params.credentialType === 'pin' ? 'PIN' : 'password'} for ${targetName}. ${AUTH_LOCKOUT_MAX_ATTEMPTS - nextAttempts} attempt(s) left before 5-minute lock.`,
                        StatusCodes.UNAUTHORIZED
                  );
            }

            if ((target.cashAuthFailedAttempts || 0) > 0 || target.cashAuthLockedUntil) {
                  await User.updateOne(
                        { _id: target._id },
                        { $set: { cashAuthFailedAttempts: 0, cashAuthLockedUntil: null } }
                  );
            }

            return {
                  userId: new Types.ObjectId(String(target._id)),
                  name: targetName,
                  role: String(target.role || '').toLowerCase(),
                  jobRole: String((target as any).jobRole || ''),
                  isOwnerOrManager: isOwnerOrManagerRole({
                        role: target.role,
                        jobRole: (target as any).jobRole,
                  }),
                  credentialType: params.credentialType,
            };
      }

      private async nextHandoverCode(shopkeeperId: Types.ObjectId): Promise<string> {
            const latest = await OwnerHandover.find({ shopkeeperId })
                  .select('handoverCode')
                  .sort({ createdAt: -1 })
                  .limit(50)
                  .lean();
            let maxNum = 0;
            for (const row of latest) {
                  const m = String(row.handoverCode || '').match(/^HO-(\d+)$/i);
                  if (m?.[1]) {
                        const n = parseInt(m[1], 10);
                        if (n > maxNum) maxNum = n;
                  }
            }
            return `HO-${String(maxNum + 1).padStart(4, '0')}`;
      }

      /**
       * Finds the open CashDay for a shop, or auto-opens one carrying yesterday's
       * `floatKeptPence` if an invoice/purchase occurs before staff manually clicks Open day.
       */
      public async getOrAutoOpenDay(params: {
            shopId: Types.ObjectId;
            shopkeeperId: Types.ObjectId;
            actorId: Types.ObjectId;
            actorName: string;
      }) {
            const existing = await CashDay.findOne({ shopId: params.shopId, status: 'open' });
            if (existing) return existing;

            const lastClosed = await CashDay.findOne({
                  shopId: params.shopId,
                  status: 'closed',
            })
                  .sort({ closedAt: -1 })
                  .lean();

            const floatCarried = lastClosed?.floatKeptPence ?? 0;

            try {
                  const created = await CashDay.create({
                        shopId: params.shopId,
                        shopkeeperId: params.shopkeeperId,
                        status: 'open',
                        autoOpened: true,
                        openedAt: new Date(),
                        openedBy: params.actorId,
                        openedByName: params.actorName,
                        openingCountedPence: floatCarried,
                        previousFloatKeptPence: lastClosed?.floatKeptPence ?? null,
                        openingDifferencePence: 0,
                  });

                  if (floatCarried > 0) {
                        await CashMovement.create({
                              shopId: params.shopId,
                              shopkeeperId: params.shopkeeperId,
                              cashDayId: created._id,
                              type: 'opening_float',
                              amountPence: floatCarried,
                              reason: 'Opening float carried from last close',
                              createdBy: params.actorId,
                              createdByName: params.actorName,
                              idempotencyKey: `open:${created._id}:opening_float`,
                        });
                  }

                  return created;
            } catch (err: any) {
                  if (err?.code === 11000) {
                        const retry = await CashDay.findOne({ shopId: params.shopId, status: 'open' });
                        if (retry) return retry;
                  }
                  throw err;
            }
      }

      /**
       * Automatically records a ledger movement whenever an invoice, stock purchase,
       * refund, or due payment involves cash. Idempotent per invoice + movementType.
       */
      public async recordInvoiceCashMovement(params: {
            invoice: any;
            actorId?: Types.ObjectId | string | null;
            actorName?: string | null;
      }) {
            const inv = params.invoice;
            if (!inv || inv.isDraft) return null;

            const extraction = extractCashMovementFromInvoice(inv);
            if (!extraction.movementType || extraction.signedAmountPence === 0) {
                  return null;
            }

            const shopkeeperId = new Types.ObjectId(String(inv.shopkeeperId));
            let shopId = inv.shopId && Types.ObjectId.isValid(String(inv.shopId))
                  ? new Types.ObjectId(String(inv.shopId))
                  : null;
            if (!shopId) {
                  const defaultShop = await ensureDefaultShop(shopkeeperId);
                  shopId = new Types.ObjectId(String(defaultShop._id));
            }

            const invoiceId = new Types.ObjectId(String(inv._id));
            const idempotencyKey = `inv:${invoiceId}:${extraction.movementType}`;
            const existing = await CashMovement.findOne({ idempotencyKey }).lean();
            if (existing) return existing;

            const actorId = params.actorId && Types.ObjectId.isValid(String(params.actorId))
                  ? new Types.ObjectId(String(params.actorId))
                  : shopkeeperId;
            let actorName = String(params.actorName || '').trim();
            if (!actorName) {
                  const user = await User.findById(actorId).select('firstName lastName email shopName').lean();
                  actorName = formatUserName(user, 'Staff');
            }

            const day = await this.getOrAutoOpenDay({
                  shopId,
                  shopkeeperId,
                  actorId,
                  actorName,
            });

            const invoiceRef =
                  inv.invoiceNumber ||
                  `INV-${String(inv._id).slice(-6).toUpperCase()}`;

            let reason = `Cash sale ${invoiceRef}`;
            if (extraction.movementType === 'paid_out') {
                  const firstPurchaseName = Array.isArray(inv.purchaseItems)
                        ? inv.purchaseItems[0]?.productSnapshot?.deviceName
                        : undefined;
                  reason = firstPurchaseName
                        ? `Stock purchase ${invoiceRef} · ${firstPurchaseName}`
                        : `Stock purchase ${invoiceRef}`;
            } else if (extraction.movementType === 'cash_refund') {
                  reason = `Cash refund ${invoiceRef}`;
            } else if (String(inv.paymentMethod || '').toLowerCase() === 'split') {
                  reason = `Cash part of split sale ${invoiceRef}`;
            }

            try {
                  return await CashMovement.create({
                        shopId,
                        shopkeeperId,
                        cashDayId: day._id,
                        type: extraction.movementType,
                        amountPence: extraction.signedAmountPence,
                        reason,
                        invoiceId,
                        invoiceRef,
                        createdBy: actorId,
                        createdByName: actorName,
                        createdAt: inv.createdAt ? new Date(inv.createdAt) : new Date(),
                        idempotencyKey,
                  });
            } catch (err: any) {
                  if (err?.code === 11000) {
                        return CashMovement.findOne({ idempotencyKey }).lean();
                  }
                  throw err;
            }
      }

      /**
       * Records a cash deposit taken on the day a repair is booked.
       */
      public async recordRepairDepositCashMovement(params: {
            repairRequest: any;
            actorId?: Types.ObjectId | string | null;
            actorName?: string | null;
      }) {
            const rep = params.repairRequest;
            const depositPounds = Number(rep?.depositPaid || 0);
            const method = String(rep?.depositMethod || 'cash').trim().toLowerCase();
            if (!(depositPounds > 0) || !['cash', 'cod', 'cash_on_delivery'].includes(method)) {
                  return null;
            }

            const pence = toPence(depositPounds);
            if (pence <= 0) return null;

            const shopkeeperId = new Types.ObjectId(String(rep.userId));
            let shopId = rep.shopId && Types.ObjectId.isValid(String(rep.shopId))
                  ? new Types.ObjectId(String(rep.shopId))
                  : null;
            if (!shopId) {
                  const defaultShop = await ensureDefaultShop(shopkeeperId);
                  shopId = new Types.ObjectId(String(defaultShop._id));
            }

            const repairId = new Types.ObjectId(String(rep._id));
            const idempotencyKey = `repair_deposit:${repairId}`;
            const existing = await CashMovement.findOne({ idempotencyKey }).lean();
            if (existing) return existing;

            const actorId = params.actorId && Types.ObjectId.isValid(String(params.actorId))
                  ? new Types.ObjectId(String(params.actorId))
                  : shopkeeperId;
            let actorName = String(params.actorName || '').trim();
            if (!actorName) {
                  const user = await User.findById(actorId).select('firstName lastName email shopName').lean();
                  actorName = formatUserName(user, 'Staff');
            }

            const day = await this.getOrAutoOpenDay({
                  shopId,
                  shopkeeperId,
                  actorId,
                  actorName,
            });

            const ref = rep.orderNumber || `R-${String(rep._id).slice(-5).toUpperCase()}`;
            return CashMovement.create({
                  shopId,
                  shopkeeperId,
                  cashDayId: day._id,
                  type: 'cash_sale',
                  amountPence: pence,
                  reason: `Repair deposit ${ref} · ${rep.deviceModel || 'Device'}`,
                  repairRequestId: repairId,
                  invoiceRef: ref,
                  createdBy: actorId,
                  createdByName: actorName,
                  idempotencyKey,
            });
      }

      /**
       * Point-in-time reconstruction of `cash_in_shop` at timestamp `atDate` for period checks.
       */
      private async computeCashInShopAt(shopId: Types.ObjectId, atDate: Date): Promise<number> {
            const day = await CashDay.findOne({
                  shopId,
                  openedAt: { $lte: atDate },
            })
                  .sort({ openedAt: -1 })
                  .lean();

            let drawerAtT = 0;
            if (day) {
                  if (day.closedAt && new Date(day.closedAt) <= atDate) {
                        drawerAtT = Number(day.floatKeptPence || 0);
                  } else {
                        const movements = await CashMovement.find({
                              cashDayId: day._id,
                              createdAt: { $lte: atDate },
                        })
                              .select('amountPence')
                              .lean();
                        drawerAtT = movements.reduce((s, m) => s + Number(m.amountPence || 0), 0);
                  }
            }

            const handovers = await OwnerHandover.find({
                  shopId,
                  createdAt: { $lte: atDate },
            })
                  .select('amountPence verifiedAt cancelledAt')
                  .lean();

            let inShopHandovers = 0;
            for (const h of handovers) {
                  const verifiedByT = h.verifiedAt && new Date(h.verifiedAt) <= atDate;
                  const cancelledByT = h.cancelledAt && new Date(h.cancelledAt) <= atDate;
                  if (!verifiedByT && !cancelledByT) {
                        inShopHandovers += Number(h.amountPence || 0);
                  }
            }

            return drawerAtT + inShopHandovers;
      }

      private async computeSingleShopSummary(shop: any, period = 'today', fromStr?: string, toStr?: string) {
            const shopId = new Types.ObjectId(String(shop._id));
            const shopkeeperId = new Types.ObjectId(String(shop.shopkeeperId));
            const currency = String(shop.currency || 'GBP').toUpperCase();
            const currencySymbol = getCurrencySymbol(currency);

            const [openDay, lastClosedDay, handovers, staffUsers, ownerUser] = await Promise.all([
                  CashDay.findOne({ shopId, status: 'open' }).lean(),
                  CashDay.findOne({ shopId, status: 'closed' }).sort({ closedAt: -1 }).lean(),
                  OwnerHandover.find({ shopId }).sort({ createdAt: -1 }).limit(200).lean(),
                  User.find({ shopkeeperId, role: 'staff' })
                        .select('+staffPin +cashAuthLockedUntil firstName lastName email role jobRole shopId assignedShopId')
                        .lean(),
                  User.findById(shopkeeperId)
                        .select('+staffPin +cashAuthLockedUntil firstName lastName email role jobRole shopName')
                        .lean(),
            ]);

            const openDayMovements = openDay
                  ? await CashMovement.find({ cashDayId: openDay._id }).sort({ createdAt: -1, _id: -1 }).lean()
                  : [];

            const handoverMap = new Map<string, any>();
            for (const h of handovers) {
                  handoverMap.set(String(h._id), h);
            }

            const balances = computeShopBalances({
                  hasOpenDay: Boolean(openDay),
                  openDayMovements,
                  lastClosedFloatKeptPence: lastClosedDay?.floatKeptPence ?? 0,
                  handovers,
            });

            const todayFlows = computeFlowBreakdown(openDayMovements);

            const startOfToday = new Date();
            startOfToday.setHours(0, 0, 0, 0);
            const todayCardInvoices = await Invoice.find({
                  shopkeeperId,
                  isDraft: { $ne: true },
                  createdAt: { $gte: openDay?.openedAt || startOfToday },
                  type: {
                        $nin: [
                              'purchase',
                              'Purchase Invoice',
                              'Purchase',
                              'purchase-invoice',
                              'purchase_invoice',
                              'Refunded',
                              'refund_invoice',
                              'refund',
                        ],
                  },
                  $or: [{ shopId }, ...(shop.isDefault ? [{ shopId: null }] : [])],
            })
                  .select('paymentMethod paymentDetails totalAmount amountPaid')
                  .lean();

            let cardSalesPence = 0;
            for (const inv of todayCardInvoices) {
                  const m = String(inv.paymentMethod || '').toLowerCase();
                  if (m === 'split' && (inv as any).paymentDetails?.cardAmount != null) {
                        cardSalesPence += toPence(Number((inv as any).paymentDetails.cardAmount));
                  } else if (m.includes('card') || m.includes('stripe') || m.includes('ryft')) {
                        cardSalesPence += toPence(Number(inv.amountPaid ?? inv.totalAmount ?? 0));
                  }
            }

            const { from, to } = getDayBounds(period, fromStr, toStr);
            const [cashInShopStartPence, cashInShopEndPence, periodMovements, periodVerifiedHandovers, periodFirstDays] =
                  await Promise.all([
                        this.computeCashInShopAt(shopId, new Date(from.getTime() - 1)),
                        this.computeCashInShopAt(shopId, to),
                        CashMovement.find({
                              shopId,
                              createdAt: { $gte: from, $lte: to },
                        }).lean(),
                        OwnerHandover.find({
                              shopId,
                              status: { $in: ['verified', 'banked'] },
                              verifiedAt: { $gte: from, $lte: to },
                        })
                              .select('amountPence')
                              .lean(),
                        CashDay.find({
                              shopId,
                              openedAt: { $gte: from, $lte: to },
                              previousFloatKeptPence: null,
                        })
                              .select('_id openingCountedPence')
                              .lean(),
                  ]);

            const firstDayIds = new Set(periodFirstDays.map((d) => String(d._id)));
            const periodMovementsWithInitialFloat = periodMovements.map((m) => {
                  if (m.type === 'opening_float' && firstDayIds.has(String(m.cashDayId))) {
                        return { ...m, type: 'paid_in' as CashMovementType };
                  }
                  return m;
            });

            const verifiedInPeriodPence = periodVerifiedHandovers.reduce(
                  (sum, h) => sum + Number(h.amountPence || 0),
                  0
            );

            const periodBreakdown = computePeriodCheck({
                  cashInShopStartPence,
                  movementsInPeriod: periodMovementsWithInitialFloat,
                  verifiedHandoversInPeriodPence: verifiedInPeriodPence,
                  cashInShopEndPence,
            });

            const now = new Date();
            const movementsDto = openDayMovements.map((m) => {
                  const linkedHandover = m.handoverId ? handoverMap.get(String(m.handoverId)) : null;
                  return {
                        id: String(m._id),
                        shopId: String(m.shopId),
                        cashDayId: String(m.cashDayId),
                        type: m.type,
                        amountPence: m.amountPence,
                        amount: fromPence(m.amountPence),
                        reason: m.reason,
                        invoiceId: m.invoiceId ? String(m.invoiceId) : null,
                        invoiceRef: m.invoiceRef || null,
                        handoverId: m.handoverId ? String(m.handoverId) : null,
                        handoverCode: m.handoverCode || linkedHandover?.handoverCode || null,
                        handoverStatus: linkedHandover?.status || null,
                        handoverQueried: Boolean(linkedHandover?.queried),
                        repairRequestId: m.repairRequestId ? String(m.repairRequestId) : null,
                        createdBy: String(m.createdBy),
                        createdByName: m.createdByName,
                        createdAt: m.createdAt,
                        reversedById: m.reversedById ? String(m.reversedById) : null,
                        reversesId: m.reversesId ? String(m.reversesId) : null,
                  };
            });

            const handoversDto = handovers.map((h) => ({
                  id: String(h._id),
                  handoverCode: h.handoverCode,
                  shopId: String(h.shopId),
                  shopName: shop.shopName,
                  cashDayId: h.cashDayId ? String(h.cashDayId) : null,
                  movementId: h.movementId ? String(h.movementId) : null,
                  amountPence: h.amountPence,
                  amount: fromPence(h.amountPence),
                  source: h.source,
                  status: h.status,
                  queried: Boolean(h.queried),
                  queryReason: h.queryReason || null,
                  queriedAt: h.queriedAt || null,
                  queriedByName: h.queriedByName || null,
                  heldByStaffId: String(h.heldByStaffId),
                  heldByStaffName: h.heldByStaffName,
                  heldConfirmCredential: h.heldConfirmCredential || null,
                  handedOverBy: h.handedOverBy ? String(h.handedOverBy) : null,
                  handedOverByName: h.handedOverByName || null,
                  handedTo: h.handedTo ? String(h.handedTo) : null,
                  handedToName: h.handedToName || null,
                  handedOverAt: h.handedOverAt || null,
                  verifiedBy: h.verifiedBy ? String(h.verifiedBy) : null,
                  verifiedByName: h.verifiedByName || null,
                  verifiedAt: h.verifiedAt || null,
                  verifyMethod: h.verifyMethod || null,
                  verifyCredential: h.verifyCredential || null,
                  bankedAt: h.bankedAt || null,
                  bankedByName: h.bankedByName || null,
                  bankReference: h.bankReference || null,
                  bankedAmountPence: h.bankedAmountPence ?? null,
                  bankedAmount: h.bankedAmountPence != null ? fromPence(h.bankedAmountPence) : null,
                  bankDifferencePence: h.bankDifferencePence ?? null,
                  bankDifferenceNote: h.bankDifferenceNote || null,
                  cancelledAt: h.cancelledAt || null,
                  cancelledByName: h.cancelledByName || null,
                  cancelReason: h.cancelReason || null,
                  lastStatusChangedAt: h.lastStatusChangedAt,
                  canUndo: canUndoStatusChange(h.lastStatusChangedAt, Boolean(h.undoSnapshot), now),
                  undoExpiresAt: h.undoSnapshot
                        ? new Date(new Date(h.lastStatusChangedAt).getTime() + 10 * 60 * 1000).toISOString()
                        : null,
                  note: h.note || null,
                  createdAt: h.createdAt,
            }));

            const heldCount = handoversDto.filter((h) => h.status === 'held').length;
            const notVerifiedCount = handoversDto.filter((h) => h.status === 'handed_over').length;
            const pendingVerificationCount = heldCount + notVerifiedCount;

            const teamMembers = [
                  ...(ownerUser
                        ? [
                                {
                                      id: String(ownerUser._id),
                                      name: formatUserName(ownerUser, 'Owner'),
                                      role: 'shopkeeper',
                                      jobRole: 'Owner',
                                      isOwnerOrManager: true,
                                      hasPin: Boolean((ownerUser as any).staffPin),
                                      lockedUntil: (ownerUser as any).cashAuthLockedUntil || null,
                                },
                          ]
                        : []),
                  ...staffUsers.map((st: any) => ({
                        id: String(st._id),
                        name: formatUserName(st, 'Staff'),
                        role: 'staff',
                        jobRole: st.jobRole || 'Sales Executive',
                        isOwnerOrManager: isOwnerOrManagerRole({ role: 'staff', jobRole: st.jobRole }),
                        hasPin: Boolean(st.staffPin),
                        lockedUntil: st.cashAuthLockedUntil || null,
                  })),
            ];

            return {
                  shop: {
                        id: String(shop._id),
                        shopName: shop.shopName,
                        shopAddress: shop.shopAddress || '',
                        storeCode: shop.storeCode || '',
                        currency,
                        currencySymbol,
                        cashCountReasonThresholdPence:
                              shop.cashCountReasonThresholdPence ?? DEFAULT_COUNT_REASON_THRESHOLD_PENCE,
                        defaultFloatPence: shop.defaultFloatPence ?? 20000,
                        isDefault: Boolean(shop.isDefault),
                  },
                  isDayOpen: Boolean(openDay),
                  activeDay: openDay
                        ? {
                                id: String(openDay._id),
                                status: openDay.status,
                                autoOpened: Boolean(openDay.autoOpened),
                                openedAt: openDay.openedAt,
                                openedBy: String(openDay.openedBy),
                                openedByName: openDay.openedByName,
                                openingCountedPence: openDay.openingCountedPence,
                                previousFloatKeptPence: openDay.previousFloatKeptPence ?? null,
                                openingDifferencePence: openDay.openingDifferencePence || 0,
                                openingDifferenceReason: openDay.openingDifferenceReason || null,
                          }
                        : null,
                  lastClosedDay: lastClosedDay
                        ? {
                                id: String(lastClosedDay._id),
                                status: lastClosedDay.status,
                                openedAt: lastClosedDay.openedAt,
                                openedByName: lastClosedDay.openedByName,
                                closedAt: lastClosedDay.closedAt,
                                closedByName: lastClosedDay.closedByName,
                                expectedAtClosePence: lastClosedDay.expectedAtClosePence ?? 0,
                                countedAtClosePence: lastClosedDay.countedAtClosePence ?? 0,
                                differencePence: lastClosedDay.differencePence ?? 0,
                                differenceReason: lastClosedDay.differenceReason || null,
                                floatKeptPence: lastClosedDay.floatKeptPence ?? 0,
                                handoverId: lastClosedDay.handoverId ? String(lastClosedDay.handoverId) : null,
                          }
                        : null,
                  balances: {
                        ...balances,
                        expectedInDrawer: fromPence(balances.expectedInDrawerPence),
                        heldForOwner: fromPence(balances.heldForOwnerPence),
                        notVerified: fromPence(balances.notVerifiedPence),
                        cashInShopNow: fromPence(balances.cashInShopNowPence),
                        withOwnerNotBanked: fromPence(balances.withOwnerNotBankedPence),
                        bankedTotal: fromPence(balances.bankedTotalPence),
                  },
                  todayFlows: {
                        ...todayFlows,
                        cardSalesPence,
                        todayTotalSalesPence: todayFlows.cashSalesPence + cardSalesPence,
                        cashSales: fromPence(todayFlows.cashSalesPence),
                        cashRefunds: fromPence(todayFlows.cashRefundsPence),
                        paidIn: fromPence(todayFlows.paidInPence),
                        paidOut: fromPence(todayFlows.paidOutPence),
                        cardSales: fromPence(cardSalesPence),
                        todayTotalSales: fromPence(todayFlows.cashSalesPence + cardSalesPence),
                  },
                  counts: {
                        heldCount,
                        notVerifiedCount,
                        pendingVerificationCount,
                  },
                  movements: movementsDto,
                  handovers: handoversDto,
                  periodBreakdown: {
                        period,
                        from: from.toISOString(),
                        to: to.toISOString(),
                        ...periodBreakdown,
                  },
                  teamMembers,
            };
      }

      public async getSummary(
            actor: ICashActorContext,
            query: { shopId?: string; period?: string; from?: string; to?: string }
      ) {
            const shop = await this.resolveShopForActor(actor, query.shopId);
            const summary = await this.computeSingleShopSummary(
                  shop,
                  query.period || 'today',
                  query.from,
                  query.to
            );

            return {
                  ...summary,
                  permissions: {
                        actorId: String(actor.actorId),
                        actorName: actor.actorName,
                        role: actor.role,
                        jobRole: actor.jobRole,
                        isOwnerOrManager: actor.isOwnerOrManager,
                        canVerifyHandover: actor.isOwnerOrManager,
                        canMarkBanked: actor.isOwnerOrManager,
                        canReopenDay: actor.isOwnerOrManager,
                        canViewAllShops: actor.isOwnerOrManager,
                        canReverseMovement: actor.isOwnerOrManager,
                        canCancelHandover: actor.isOwnerOrManager,
                  },
            };
      }

      /**
       * All shops summary: owner/manager only, uses the exact same per-shop calculation
       * grouped over every active shop so 1-shop totals equal that shop's row to the penny.
       */
      public async getAllShopsSummary(
            actor: ICashActorContext,
            query: { period?: string; from?: string; to?: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError(
                        'Only owners or managers can view All shops cash summary',
                        StatusCodes.FORBIDDEN
                  );
            }

            await ensureDefaultShop(actor.shopkeeperId);
            const shops = await Shop.find({ shopkeeperId: actor.shopkeeperId, isActive: true })
                  .sort({ isDefault: -1, createdAt: 1 })
                  .lean();

            const shopSummaries = await Promise.all(
                  shops.map((s) =>
                        this.computeSingleShopSummary(s, query.period || 'today', query.from, query.to)
                  )
            );

            const totals = computeAllShopsTotals(
                  shopSummaries.map((s) => ({
                        isDayOpen: s.isDayOpen,
                        pendingVerificationCount: s.counts.pendingVerificationCount,
                        balances: {
                              expectedInDrawerPence: s.balances.expectedInDrawerPence,
                              heldForOwnerPence: s.balances.heldForOwnerPence,
                              notVerifiedPence: s.balances.notVerifiedPence,
                              cashInShopNowPence: s.balances.cashInShopNowPence,
                              withOwnerNotBankedPence: s.balances.withOwnerNotBankedPence,
                              bankedTotalPence: s.balances.bankedTotalPence,
                        },
                        todayFlows: {
                              cashSalesPence: s.todayFlows.cashSalesPence,
                              cashRefundsPence: s.todayFlows.cashRefundsPence,
                              paidInPence: s.todayFlows.paidInPence,
                              paidOutPence: s.todayFlows.paidOutPence,
                              cardSalesPence: s.todayFlows.cardSalesPence,
                        },
                  }))
            );

            return {
                  shops: shopSummaries.map((s) => ({
                        shop: s.shop,
                        isDayOpen: s.isDayOpen,
                        activeDay: s.activeDay,
                        lastClosedDay: s.lastClosedDay,
                        balances: s.balances,
                        todayFlows: s.todayFlows,
                        counts: s.counts,
                  })),
                  totals: {
                        ...totals,
                        expectedInDrawer: fromPence(totals.expectedInDrawerPence),
                        heldForOwner: fromPence(totals.heldForOwnerPence),
                        notVerified: fromPence(totals.notVerifiedPence),
                        cashInShopNow: fromPence(totals.cashInShopNowPence),
                        withOwnerNotBanked: fromPence(totals.withOwnerNotBankedPence),
                        bankedTotal: fromPence(totals.bankedTotalPence),
                        todaySales: fromPence(totals.todaySalesPence),
                        todayRefunds: fromPence(totals.todayRefundsPence),
                        todayPaidIn: fromPence(totals.todayPaidInPence),
                        todayPaidOut: fromPence(totals.todayPaidOutPence),
                        cardSalesToday: fromPence(totals.cardSalesTodayPence),
                  },
            };
      }

      public async openDay(
            actor: ICashActorContext,
            payload: {
                  shopId?: string;
                  openingCountedPence?: number;
                  openingCounted?: number;
                  denominations?: Record<string, number>;
                  differenceReason?: string;
                  staffUserId?: string;
                  credential?: string;
                  credentialType?: CredentialType;
            }
      ) {
            const shop = await this.resolveShopForActor(actor, payload.shopId);
            const shopId = new Types.ObjectId(String(shop._id));

            const countedPence =
                  payload.openingCountedPence !== undefined
                        ? Math.trunc(Number(payload.openingCountedPence))
                        : toPence(payload.openingCounted ?? 0);

            if (!Number.isInteger(countedPence) || countedPence < 0) {
                  throw new AppError('Opening counted cash must be 0 or greater', StatusCodes.BAD_REQUEST);
            }

            let openedBy = actor.actorId;
            let openedByName = actor.actorName;
            if (payload.staffUserId && payload.credential && payload.credentialType) {
                  const verified = await this.verifyUserCredential({
                        userId: payload.staffUserId,
                        shopkeeperId: actor.shopkeeperId,
                        shopId,
                        credential: payload.credential,
                        credentialType: payload.credentialType,
                        actor,
                  });
                  openedBy = verified.userId;
                  openedByName = verified.name;
            }

            const existingOpen = await CashDay.findOne({ shopId, status: 'open' });
            const lastClosed = await CashDay.findOne({ shopId, status: 'closed' })
                  .sort({ closedAt: -1 })
                  .lean();

            const prevFloat = lastClosed?.floatKeptPence ?? null;
            const hasPrevFloat = prevFloat !== null && prevFloat !== undefined;
            const diffFromPrev = hasPrevFloat ? countedPence - prevFloat : 0;

            if (hasPrevFloat && diffFromPrev !== 0 && !String(payload.differenceReason || '').trim()) {
                  throw new AppError(
                        `Opening count differs from last night's float kept (${formatPounds(prevFloat, shop.currency)}). Please enter a reason.`,
                        StatusCodes.BAD_REQUEST
                  );
            }

            let day;
            if (existingOpen) {
                  if (!existingOpen.autoOpened) {
                        throw new AppError('A day is already open for this shop', StatusCodes.CONFLICT);
                  }

                  const existingOpeningMov = await CashMovement.findOne({
                        cashDayId: existingOpen._id,
                        type: 'opening_float',
                  }).lean();

                  const baseFloat = hasPrevFloat ? prevFloat! : countedPence;
                  if (!existingOpeningMov && baseFloat > 0) {
                        await CashMovement.create({
                              shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: existingOpen._id,
                              type: 'opening_float',
                              amountPence: baseFloat,
                              reason: hasPrevFloat
                                    ? "Opening float (last night's float kept)"
                                    : 'Opening float counted',
                              createdBy: openedBy,
                              createdByName: openedByName,
                              idempotencyKey: `open:${existingOpen._id}:opening_float`,
                        });
                  }

                  const diffFromExisting = existingOpeningMov
                        ? countedPence - existingOpeningMov.amountPence
                        : diffFromPrev;

                  if (diffFromExisting !== 0) {
                        await CashMovement.create({
                              shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: existingOpen._id,
                              type: 'count_difference',
                              amountPence: diffFromExisting,
                              reason: `Opening count difference: ${String(payload.differenceReason || 'Opening adjustment').trim()}`,
                              createdBy: openedBy,
                              createdByName: openedByName,
                              idempotencyKey: `open:${existingOpen._id}:count_diff:${Date.now()}`,
                        });
                  }

                  existingOpen.autoOpened = false;
                  existingOpen.openedAt = new Date();
                  existingOpen.openedBy = openedBy;
                  existingOpen.openedByName = openedByName;
                  existingOpen.openingCountedPence = countedPence;
                  existingOpen.previousFloatKeptPence = prevFloat;
                  existingOpen.openingDifferencePence = diffFromPrev;
                  existingOpen.openingDifferenceReason = payload.differenceReason?.trim() || null;
                  existingOpen.openingDenominations = payload.denominations || null;
                  await existingOpen.save();
                  day = existingOpen;
            } else {
                  day = await CashDay.create({
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        status: 'open',
                        autoOpened: false,
                        openedAt: new Date(),
                        openedBy,
                        openedByName,
                        openingCountedPence: countedPence,
                        previousFloatKeptPence: prevFloat,
                        openingDifferencePence: diffFromPrev,
                        openingDifferenceReason: payload.differenceReason?.trim() || null,
                        openingDenominations: payload.denominations || null,
                  });

                  const floatMovementAmount = hasPrevFloat ? prevFloat! : countedPence;
                  await CashMovement.create({
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        cashDayId: day._id,
                        type: 'opening_float',
                        amountPence: floatMovementAmount,
                        reason: hasPrevFloat
                              ? "Opening float (last night's float kept)"
                              : 'Opening float counted',
                        createdBy: openedBy,
                        createdByName: openedByName,
                        idempotencyKey: `open:${day._id}:opening_float`,
                  });

                  if (hasPrevFloat && diffFromPrev !== 0) {
                        await CashMovement.create({
                              shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: day._id,
                              type: 'count_difference',
                              amountPence: diffFromPrev,
                              reason: `Opening count difference: ${String(payload.differenceReason).trim()}`,
                              createdBy: openedBy,
                              createdByName: openedByName,
                              idempotencyKey: `open:${day._id}:count_diff`,
                        });
                  }
            }

            await this.writeAuditLog({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  action: 'day_opened',
                  actorId: openedBy,
                  actorName: openedByName,
                  actorRole: actor.role,
                  amountPence: countedPence,
                  details: {
                        previousFloatKeptPence: prevFloat,
                        openingDifferencePence: diffFromPrev,
                        openingDifferenceReason: payload.differenceReason?.trim() || null,
                  },
            });

            await this.sendUnverifiedOpenDayReminders(shopId, shop.currency || 'GBP');

            return this.getSummary(actor, { shopId: String(shopId) });
      }

      public async addMovement(
            actor: ICashActorContext,
            payload: {
                  shopId?: string;
                  type: 'paid_in' | 'paid_out';
                  amountPence?: number;
                  amount?: number;
                  reason: string;
            }
      ) {
            if (payload.type !== 'paid_in' && payload.type !== 'paid_out') {
                  throw new AppError('Cash in / out only accepts paid_in or paid_out', StatusCodes.BAD_REQUEST);
            }

            const reason = String(payload.reason || '').trim();
            if (!reason) {
                  throw new AppError('Please enter a reason for this cash movement', StatusCodes.BAD_REQUEST);
            }

            const rawPence =
                  payload.amountPence !== undefined
                        ? Math.trunc(Number(payload.amountPence))
                        : toPence(payload.amount ?? 0);

            if (!Number.isInteger(rawPence) || rawPence <= 0) {
                  throw new AppError('Amount must be greater than £0.00', StatusCodes.BAD_REQUEST);
            }

            const shop = await this.resolveShopForActor(actor, payload.shopId);
            const shopId = new Types.ObjectId(String(shop._id));
            const day = await this.getOrAutoOpenDay({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  actorId: actor.actorId,
                  actorName: actor.actorName,
            });

            const signedPence = payload.type === 'paid_in' ? rawPence : -rawPence;
            const movement = await CashMovement.create({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id,
                  type: payload.type,
                  amountPence: signedPence,
                  reason,
                  createdBy: actor.actorId,
                  createdByName: actor.actorName,
            });

            await this.writeAuditLog({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  movementId: movement._id as Types.ObjectId,
                  action: 'movement_created',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: signedPence,
                  details: { type: payload.type, reason },
            });

            return movement;
      }

      public async reverseMovement(
            actor: ICashActorContext,
            movementId: string,
            payload: { reason: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can reverse a movement', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(movementId)) {
                  throw new AppError('Invalid movement ID', StatusCodes.BAD_REQUEST);
            }
            const reason = String(payload.reason || '').trim();
            if (!reason) {
                  throw new AppError('A reason is required to reverse a movement', StatusCodes.BAD_REQUEST);
            }

            const original = await CashMovement.findOne({
                  _id: new Types.ObjectId(movementId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!original) {
                  throw new AppError('Movement not found', StatusCodes.NOT_FOUND);
            }
            if (original.reversedById) {
                  throw new AppError('This movement has already been reversed', StatusCodes.CONFLICT);
            }
            if (original.reversesId) {
                  throw new AppError('Reversing lines cannot themselves be reversed', StatusCodes.BAD_REQUEST);
            }

            const day = await this.getOrAutoOpenDay({
                  shopId: original.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  actorId: actor.actorId,
                  actorName: actor.actorName,
            });

            const reversal = await CashMovement.create({
                  shopId: original.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: original.cashDayId || day._id,
                  type: original.type,
                  amountPence: -original.amountPence,
                  reason: `Reversal (${original.reason}): ${reason}`,
                  invoiceId: original.invoiceId || null,
                  invoiceRef: original.invoiceRef || null,
                  handoverId: original.handoverId || null,
                  handoverCode: original.handoverCode || null,
                  createdBy: actor.actorId,
                  createdByName: actor.actorName,
                  reversesId: original._id,
            });

            await CashMovement.updateOne(
                  { _id: original._id },
                  { $set: { reversedById: reversal._id } }
            );

            if (original.handoverId) {
                  const handover = await OwnerHandover.findById(original.handoverId);
                  if (handover && (handover.status === 'held' || handover.status === 'handed_over')) {
                        handover.status = 'cancelled';
                        handover.queried = false;
                        handover.cancelledAt = new Date();
                        handover.cancelledBy = actor.actorId;
                        handover.cancelledByName = actor.actorName;
                        handover.cancelReason = `Reversed: ${reason}`;
                        handover.lastStatusChangedAt = new Date();
                        handover.undoSnapshot = null;
                        await handover.save();
                  }
            }

            await this.writeAuditLog({
                  shopId: original.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: original.cashDayId,
                  movementId: reversal._id as Types.ObjectId,
                  handoverId: original.handoverId || null,
                  action: 'movement_reversed',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: reversal.amountPence,
                  details: { originalMovementId: String(original._id), reason },
            });

            return reversal;
      }

      public async closeDay(
            actor: ICashActorContext,
            payload: {
                  shopId?: string;
                  countedAtClosePence?: number;
                  countedAtClose?: number;
                  floatKeptPence?: number;
                  floatKept?: number;
                  denominations?: Record<string, number>;
                  differenceReason?: string;
                  staffUserId: string;
                  credential: string;
                  credentialType: CredentialType;
            }
      ) {
            const shop = await this.resolveShopForActor(actor, payload.shopId);
            const shopId = new Types.ObjectId(String(shop._id));

            const day = await CashDay.findOne({ shopId, status: 'open' });
            if (!day) {
                  throw new AppError('There is no open cash day to close', StatusCodes.BAD_REQUEST);
            }

            const staffVerified = await this.verifyUserCredential({
                  userId: payload.staffUserId || String(actor.actorId),
                  shopkeeperId: actor.shopkeeperId,
                  shopId,
                  credential: payload.credential,
                  credentialType: payload.credentialType || 'pin',
                  actor,
            });

            const openMovements = await CashMovement.find({ cashDayId: day._id }).lean();
            const expectedPence = openMovements.reduce((s, m) => s + Number(m.amountPence || 0), 0);

            const countedPence =
                  payload.countedAtClosePence !== undefined
                        ? Math.trunc(Number(payload.countedAtClosePence))
                        : toPence(payload.countedAtClose ?? 0);
            const floatKeptPence =
                  payload.floatKeptPence !== undefined
                        ? Math.trunc(Number(payload.floatKeptPence))
                        : toPence(payload.floatKept ?? 0);

            const thresholdPence = shop.cashCountReasonThresholdPence ?? DEFAULT_COUNT_REASON_THRESHOLD_PENCE;

            let plan;
            try {
                  plan = computeCloseDayPlan({
                        expectedPence,
                        countedPence,
                        floatKeptPence,
                        thresholdPence,
                        differenceReason: payload.differenceReason,
                  });
            } catch (err: any) {
                  throw new AppError(err?.message || 'Invalid close day figures', StatusCodes.BAD_REQUEST);
            }

            if (plan.differencePence !== 0) {
                  await CashMovement.create({
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        cashDayId: day._id,
                        type: 'count_difference',
                        amountPence: plan.differencePence,
                        reason: String(payload.differenceReason || '').trim() || 'Closing count variance (within tolerance)',
                        createdBy: staffVerified.userId,
                        createdByName: staffVerified.name,
                  });
            }

            let handover: any = null;
            if (plan.handoverAmountPence > 0) {
                  const handoverCode = await this.nextHandoverCode(actor.shopkeeperId);
                  handover = await OwnerHandover.create({
                        handoverCode,
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        cashDayId: day._id,
                        amountPence: plan.handoverAmountPence,
                        source: 'close',
                        status: 'held',
                        heldByStaffId: staffVerified.userId,
                        heldByStaffName: staffVerified.name,
                        heldConfirmCredential: staffVerified.credentialType,
                        lastStatusChangedAt: new Date(),
                  });

                  const handoverMov = await CashMovement.create({
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        cashDayId: day._id,
                        type: 'owner_handover',
                        amountPence: -plan.handoverAmountPence,
                        reason: `Day close handover ${handoverCode} · Held by ${staffVerified.name}`,
                        handoverId: handover._id,
                        handoverCode,
                        createdBy: staffVerified.userId,
                        createdByName: staffVerified.name,
                  });

                  handover.movementId = handoverMov._id;
                  await handover.save();

                  await this.writeAuditLog({
                        shopId,
                        shopkeeperId: actor.shopkeeperId,
                        cashDayId: day._id as Types.ObjectId,
                        handoverId: handover._id,
                        movementId: handoverMov._id as Types.ObjectId,
                        action: 'handover_created',
                        actorId: staffVerified.userId,
                        actorName: staffVerified.name,
                        actorRole: staffVerified.role,
                        amountPence: plan.handoverAmountPence,
                        details: { handoverCode, source: 'close', status: 'held' },
                  });
            }

            day.status = 'closed';
            day.autoOpened = false;
            day.closedAt = new Date();
            day.closedBy = staffVerified.userId;
            day.closedByName = staffVerified.name;
            day.expectedAtClosePence = plan.expectedPence;
            day.countedAtClosePence = plan.countedPence;
            day.closeDenominations = payload.denominations || null;
            day.differencePence = plan.differencePence;
            day.differenceReason = payload.differenceReason?.trim() || null;
            day.floatKeptPence = plan.floatKeptPence;
            day.handoverId = handover?._id || null;
            await day.save();

            await this.writeAuditLog({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  handoverId: handover?._id || null,
                  action: 'day_closed',
                  actorId: staffVerified.userId,
                  actorName: staffVerified.name,
                  actorRole: staffVerified.role,
                  amountPence: plan.countedPence,
                  details: {
                        expectedPence: plan.expectedPence,
                        countedPence: plan.countedPence,
                        differencePence: plan.differencePence,
                        floatKeptPence: plan.floatKeptPence,
                        handoverAmountPence: plan.handoverAmountPence,
                  },
            });

            return this.getSummary(actor, { shopId: String(shopId) });
      }

      public async reopenDay(
            actor: ICashActorContext,
            dayId: string,
            payload: { reason?: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can reopen a closed day', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(dayId)) {
                  throw new AppError('Invalid cash day ID', StatusCodes.BAD_REQUEST);
            }

            const day = await CashDay.findOne({
                  _id: new Types.ObjectId(dayId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!day) {
                  throw new AppError('Cash day not found', StatusCodes.NOT_FOUND);
            }
            if (day.status !== 'closed') {
                  throw new AppError('Only a closed cash day can be reopened', StatusCodes.BAD_REQUEST);
            }

            const existingOpen = await CashDay.findOne({ shopId: day.shopId, status: 'open' }).lean();
            if (existingOpen) {
                  throw new AppError('Another day is already open for this shop', StatusCodes.CONFLICT);
            }

            const reason = String(payload.reason || '').trim() || 'Reopened by owner/manager';

            if (day.handoverId) {
                  const handover = await OwnerHandover.findById(day.handoverId);
                  if (handover && handover.status !== 'cancelled') {
                        if (handover.status !== 'held') {
                              throw new AppError(
                                    `Cannot reopen day: closing handover ${handover.handoverCode} is already ${handover.status}`,
                                    StatusCodes.CONFLICT
                              );
                        }

                        if (handover.movementId) {
                              const origMov = await CashMovement.findById(handover.movementId);
                              if (origMov && !origMov.reversedById) {
                                    const rev = await CashMovement.create({
                                          shopId: day.shopId,
                                          shopkeeperId: actor.shopkeeperId,
                                          cashDayId: day._id,
                                          type: 'owner_handover',
                                          amountPence: -origMov.amountPence,
                                          reason: `Day reopened (${handover.handoverCode}): ${reason}`,
                                          handoverId: handover._id,
                                          handoverCode: handover.handoverCode,
                                          createdBy: actor.actorId,
                                          createdByName: actor.actorName,
                                          reversesId: origMov._id,
                                    });
                                    await CashMovement.updateOne(
                                          { _id: origMov._id },
                                          { $set: { reversedById: rev._id } }
                                    );
                              }
                        }

                        handover.status = 'cancelled';
                        handover.cancelledAt = new Date();
                        handover.cancelledBy = actor.actorId;
                        handover.cancelledByName = actor.actorName;
                        handover.cancelReason = `Day reopened: ${reason}`;
                        handover.lastStatusChangedAt = new Date();
                        handover.undoSnapshot = null;
                        await handover.save();
                  }
            }

            if (day.closedAt && day.differencePence && day.differencePence !== 0) {
                  const closeDiffMov = await CashMovement.findOne({
                        cashDayId: day._id,
                        type: 'count_difference',
                        reversedById: null,
                        reversesId: null,
                  }).sort({ createdAt: -1 });
                  if (closeDiffMov && closeDiffMov.amountPence === day.differencePence) {
                        const revDiff = await CashMovement.create({
                              shopId: day.shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: day._id,
                              type: 'count_difference',
                              amountPence: -closeDiffMov.amountPence,
                              reason: `Day reopened (reverse close variance): ${reason}`,
                              createdBy: actor.actorId,
                              createdByName: actor.actorName,
                              reversesId: closeDiffMov._id,
                        });
                        await CashMovement.updateOne(
                              { _id: closeDiffMov._id },
                              { $set: { reversedById: revDiff._id } }
                        );
                  }
            }

            day.status = 'open';
            day.reopenedAt = new Date();
            day.reopenedBy = actor.actorId;
            day.reopenedByName = actor.actorName;
            day.reopenReason = reason;
            day.closedAt = null;
            day.closedBy = null;
            day.closedByName = null;
            day.expectedAtClosePence = null;
            day.countedAtClosePence = null;
            day.differencePence = null;
            day.differenceReason = null;
            day.floatKeptPence = null;
            day.handoverId = null;
            await day.save();

            await this.writeAuditLog({
                  shopId: day.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  action: 'day_reopened',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  details: { reason },
            });

            return this.getSummary(actor, { shopId: String(day.shopId) });
      }

      /**
       * Creates a midday handover ("Hand cash to owner/manager") directly from the drawer.
       */
      public async createHandover(
            actor: ICashActorContext,
            payload: {
                  shopId?: string;
                  amountPence?: number;
                  amount?: number;
                  staffUserId: string;
                  staffCredential: string;
                  staffCredentialType: CredentialType;
                  mode: 'hold' | 'verify_later' | 'verify_now';
                  handedToUserId?: string;
                  ownerCredential?: string;
                  ownerCredentialType?: CredentialType;
                  note?: string;
            }
      ) {
            const shop = await this.resolveShopForActor(actor, payload.shopId);
            const shopId = new Types.ObjectId(String(shop._id));

            const amountPence =
                  payload.amountPence !== undefined
                        ? Math.trunc(Number(payload.amountPence))
                        : toPence(payload.amount ?? 0);

            if (!Number.isInteger(amountPence) || amountPence <= 0) {
                  throw new AppError('Handover amount must be greater than £0.00', StatusCodes.BAD_REQUEST);
            }

            const day = await this.getOrAutoOpenDay({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  actorId: actor.actorId,
                  actorName: actor.actorName,
            });

            const openMovs = await CashMovement.find({ cashDayId: day._id }).select('amountPence').lean();
            const expectedInDrawer = openMovs.reduce((s, m) => s + Number(m.amountPence || 0), 0);
            if (amountPence > expectedInDrawer) {
                  throw new AppError(
                        `Cannot hand over ${formatPounds(amountPence, shop.currency)}: only ${formatPounds(expectedInDrawer, shop.currency)} expected in drawer`,
                        StatusCodes.BAD_REQUEST
                  );
            }

            const staffVerified = await this.verifyUserCredential({
                  userId: payload.staffUserId || String(actor.actorId),
                  shopkeeperId: actor.shopkeeperId,
                  shopId,
                  credential: payload.staffCredential,
                  credentialType: payload.staffCredentialType || 'pin',
                  actor,
            });

            const mode = payload.mode || 'verify_later';
            let status: HandoverStatus = 'held';
            let handedOverBy: Types.ObjectId | null = null;
            let handedOverByName: string | null = null;
            let handedTo: Types.ObjectId | null = null;
            let handedToName: string | null = null;
            let handedOverAt: Date | null = null;
            let verifiedBy: Types.ObjectId | null = null;
            let verifiedByName: string | null = null;
            let verifiedAt: Date | null = null;
            let verifyMethod: VerifyMethod | null = null;
            let verifyCredential: CredentialType | null = null;

            if (mode === 'verify_later' || mode === 'verify_now') {
                  if (!payload.handedToUserId || !Types.ObjectId.isValid(payload.handedToUserId)) {
                        throw new AppError('Please choose the owner or manager receiving the cash', StatusCodes.BAD_REQUEST);
                  }
                  const recipient = await User.findById(payload.handedToUserId)
                        .select('firstName lastName email role jobRole shopkeeperId')
                        .lean();
                  if (!recipient) {
                        throw new AppError('Recipient owner/manager not found', StatusCodes.NOT_FOUND);
                  }
                  const sameShopkeeper =
                        String(recipient._id) === String(actor.shopkeeperId) ||
                        String(recipient.shopkeeperId || '') === String(actor.shopkeeperId);
                  if (!sameShopkeeper || !isOwnerOrManagerRole(recipient)) {
                        throw new AppError(
                              'Cash can only be handed over to an owner or manager account',
                              StatusCodes.FORBIDDEN
                        );
                  }

                  handedOverBy = staffVerified.userId;
                  handedOverByName = staffVerified.name;
                  handedTo = new Types.ObjectId(String(recipient._id));
                  handedToName = formatUserName(recipient, 'Owner');
                  handedOverAt = new Date();
                  status = 'handed_over';

                  if (mode === 'verify_now') {
                        const ownerVerified = await this.verifyUserCredential({
                              userId: String(recipient._id),
                              shopkeeperId: actor.shopkeeperId,
                              shopId,
                              credential: payload.ownerCredential || '',
                              credentialType: payload.ownerCredentialType || 'pin',
                              actor,
                        });
                        status = 'verified';
                        verifiedBy = ownerVerified.userId;
                        verifiedByName = ownerVerified.name;
                        verifiedAt = new Date();
                        verifyMethod = 'verify_now';
                        verifyCredential = ownerVerified.credentialType;
                  }
            }

            const handoverCode = await this.nextHandoverCode(actor.shopkeeperId);
            const now = new Date();

            const handover = await OwnerHandover.create({
                  handoverCode,
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id,
                  amountPence,
                  source: 'midday',
                  status,
                  heldByStaffId: staffVerified.userId,
                  heldByStaffName: staffVerified.name,
                  heldConfirmCredential: staffVerified.credentialType,
                  handedOverBy,
                  handedOverByName,
                  handedTo,
                  handedToName,
                  handedOverAt,
                  verifiedBy,
                  verifiedByName,
                  verifiedAt,
                  verifyMethod,
                  verifyCredential,
                  lastStatusChangedAt: now,
                  note: payload.note?.trim() || null,
            });

            const movReason =
                  status === 'verified'
                        ? `Owner handover ${handoverCode} · ${staffVerified.name} handed to ${handedToName} (verified)`
                        : status === 'handed_over'
                          ? `Owner handover ${handoverCode} · ${staffVerified.name} handed to ${handedToName}`
                          : `Owner handover ${handoverCode} · Held by ${staffVerified.name}`;

            const movement = await CashMovement.create({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id,
                  type: 'owner_handover',
                  amountPence: -amountPence,
                  reason: movReason,
                  handoverId: handover._id,
                  handoverCode,
                  createdBy: staffVerified.userId,
                  createdByName: staffVerified.name,
            });

            handover.movementId = movement._id as Types.ObjectId;
            await handover.save();

            await this.writeAuditLog({
                  shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  handoverId: handover._id as Types.ObjectId,
                  movementId: movement._id as Types.ObjectId,
                  action: 'handover_created',
                  actorId: staffVerified.userId,
                  actorName: staffVerified.name,
                  actorRole: staffVerified.role,
                  targetUserId: handedTo,
                  targetUserName: handedToName,
                  amountPence,
                  details: { handoverCode, source: 'midday', status, verifyMethod },
            });

            if (status === 'handed_over' && handedTo) {
                  await this.sendHandoverVerifyNotification({
                        to: handedTo,
                        staffName: staffVerified.name,
                        amountPence,
                        currency: shop.currency || 'GBP',
                        handoverCode,
                        handoverId: handover._id as Types.ObjectId,
                  });
            }

            return handover;
      }

      /**
       * held -> handed_over (or straight to verified via verify_now on the spot)
       */
      public async handOverHeld(
            actor: ICashActorContext,
            handoverId: string,
            payload: {
                  staffUserId: string;
                  staffCredential: string;
                  staffCredentialType: CredentialType;
                  handedToUserId: string;
                  verifyMode: 'verify_later' | 'verify_now';
                  ownerCredential?: string;
                  ownerCredentialType?: CredentialType;
            }
      ) {
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'held') {
                  throw new AppError(
                        `Only a held handover can be handed over (current status: ${handover.status})`,
                        StatusCodes.BAD_REQUEST
                  );
            }

            const staffVerified = await this.verifyUserCredential({
                  userId: payload.staffUserId || String(actor.actorId),
                  shopkeeperId: actor.shopkeeperId,
                  shopId: handover.shopId,
                  credential: payload.staffCredential,
                  credentialType: payload.staffCredentialType || 'pin',
                  actor,
            });

            if (!payload.handedToUserId || !Types.ObjectId.isValid(payload.handedToUserId)) {
                  throw new AppError('Please choose who is receiving the cash', StatusCodes.BAD_REQUEST);
            }
            const recipient = await User.findById(payload.handedToUserId)
                  .select('firstName lastName email role jobRole shopkeeperId')
                  .lean();
            if (!recipient || !isOwnerOrManagerRole(recipient)) {
                  throw new AppError('Recipient must be an owner or manager account', StatusCodes.FORBIDDEN);
            }
            const sameShopkeeper =
                  String(recipient._id) === String(actor.shopkeeperId) ||
                  String(recipient.shopkeeperId || '') === String(actor.shopkeeperId);
            if (!sameShopkeeper) {
                  throw new AppError('Recipient does not belong to this shop', StatusCodes.FORBIDDEN);
            }

            const recipientName = formatUserName(recipient, 'Owner');
            let ownerVerified: any = null;
            if (payload.verifyMode === 'verify_now') {
                  ownerVerified = await this.verifyUserCredential({
                        userId: String(recipient._id),
                        shopkeeperId: actor.shopkeeperId,
                        shopId: handover.shopId,
                        credential: payload.ownerCredential || '',
                        credentialType: payload.ownerCredentialType || 'pin',
                        actor,
                  });
            }

            handover.undoSnapshot = this.captureUndoSnapshot(handover);
            const now = new Date();

            handover.handedOverBy = staffVerified.userId;
            handover.handedOverByName = staffVerified.name;
            handover.handedTo = new Types.ObjectId(String(recipient._id));
            handover.handedToName = recipientName;
            handover.handedOverAt = now;
            handover.queried = false;
            handover.lastStatusChangedAt = now;

            if (ownerVerified) {
                  handover.status = 'verified';
                  handover.verifiedBy = ownerVerified.userId;
                  handover.verifiedByName = ownerVerified.name;
                  handover.verifiedAt = now;
                  handover.verifyMethod = 'verify_now';
                  handover.verifyCredential = ownerVerified.credentialType;
            } else {
                  handover.status = 'handed_over';
            }

            await handover.save();

            const shop = await Shop.findById(handover.shopId).select('currency').lean();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: ownerVerified ? 'handover_verified' : 'handover_handed_over',
                  actorId: staffVerified.userId,
                  actorName: staffVerified.name,
                  actorRole: staffVerified.role,
                  targetUserId: handover.handedTo,
                  targetUserName: recipientName,
                  amountPence: handover.amountPence,
                  details: {
                        handoverCode: handover.handoverCode,
                        verifyMode: payload.verifyMode,
                        verifyMethod: handover.verifyMethod,
                  },
            });

            if (handover.status === 'handed_over') {
                  await this.sendHandoverVerifyNotification({
                        to: handover.handedTo,
                        staffName: staffVerified.name,
                        amountPence: handover.amountPence,
                        currency: shop?.currency || 'GBP',
                        handoverCode: handover.handoverCode,
                        handoverId: handover._id as Types.ObjectId,
                  });
            }

            return handover;
      }

      /**
       * handed_over -> verified.
       * Strictly owner/manager only, AND must be the named `handedTo` recipient verifying
       * with their own PIN or login password.
       */
      public async verifyHandover(
            actor: ICashActorContext,
            handoverId: string,
            payload: {
                  credential: string;
                  credentialType: CredentialType;
                  channel?: 'app' | 'web';
            }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError(
                        'Staff accounts cannot verify handovers. Only the named owner or manager can verify.',
                        StatusCodes.FORBIDDEN
                  );
            }
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'handed_over') {
                  throw new AppError(
                        `Only a handed-over record can be verified (current status: ${handover.status})`,
                        StatusCodes.BAD_REQUEST
                  );
            }
            if (!handover.handedTo || String(handover.handedTo) !== String(actor.actorId)) {
                  throw new AppError(
                        `Only ${handover.handedToName || 'the named owner/manager'} can verify this handover`,
                        StatusCodes.FORBIDDEN
                  );
            }

            const verified = await this.verifyUserCredential({
                  userId: String(actor.actorId),
                  shopkeeperId: actor.shopkeeperId,
                  shopId: handover.shopId,
                  credential: payload.credential,
                  credentialType: payload.credentialType || 'pin',
                  actor,
            });

            handover.undoSnapshot = this.captureUndoSnapshot(handover);
            const now = new Date();
            handover.status = 'verified';
            handover.queried = false;
            handover.verifiedBy = verified.userId;
            handover.verifiedByName = verified.name;
            handover.verifiedAt = now;
            handover.verifyMethod = payload.channel === 'app' ? 'later_app' : 'later_web';
            handover.verifyCredential = verified.credentialType;
            handover.lastStatusChangedAt = now;
            await handover.save();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: 'handover_verified',
                  actorId: verified.userId,
                  actorName: verified.name,
                  actorRole: verified.role,
                  amountPence: handover.amountPence,
                  details: {
                        handoverCode: handover.handoverCode,
                        verifyMethod: handover.verifyMethod,
                        verifyCredential: handover.verifyCredential,
                  },
            });

            return handover;
      }

      /**
       * Owner/manager unticks "I received" -> sends back to staff as a query.
       * Stays orange (`handed_over`, `queried: true`) until settled with a reversing line.
       */
      public async queryHandover(
            actor: ICashActorContext,
            handoverId: string,
            payload: { reason: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can dispute a handover', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }
            const reason = String(payload.reason || '').trim();
            if (!reason) {
                  throw new AppError('Please explain what is wrong with the amount', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'handed_over') {
                  throw new AppError('Only an unverified handover can be queried', StatusCodes.BAD_REQUEST);
            }
            if (handover.handedTo && String(handover.handedTo) !== String(actor.actorId)) {
                  throw new AppError(
                        `Only ${handover.handedToName || 'the named recipient'} can query this handover`,
                        StatusCodes.FORBIDDEN
                  );
            }

            handover.undoSnapshot = this.captureUndoSnapshot(handover);
            const now = new Date();
            handover.queried = true;
            handover.queryReason = reason;
            handover.queriedAt = now;
            handover.queriedBy = actor.actorId;
            handover.queriedByName = actor.actorName;
            handover.lastStatusChangedAt = now;
            await handover.save();

            const notifyStaffId = handover.handedOverBy || handover.heldByStaffId;
            if (notifyStaffId) {
                  const shop = await Shop.findById(handover.shopId).select('currency').lean();
                  await createNotification({
                        to: new Types.ObjectId(String(notifyStaffId)),
                        title: `Cash handover query · ${handover.handoverCode}`,
                        message: `${actor.actorName} queried ${handover.handoverCode} (${formatPounds(handover.amountPence, shop?.currency)}): ${reason}`,
                        type: 'CASH_HANDOVER_QUERY',
                        id: handover._id as Types.ObjectId,
                  }).catch(() => undefined);
            }

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: 'handover_queried',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  targetUserId: notifyStaffId || null,
                  amountPence: handover.amountPence,
                  details: { handoverCode: handover.handoverCode, reason },
            });

            return handover;
      }

      /**
       * Settles a queried handover with a reversing line (owner/manager only).
       */
      public async resolveQueriedHandover(
            actor: ICashActorContext,
            handoverId: string,
            payload: { reason: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can settle a queried handover', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }
            const reason = String(payload.reason || '').trim();
            if (!reason) {
                  throw new AppError('Please provide a resolution reason', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'handed_over') {
                  throw new AppError('Handover is not awaiting verification/resolution', StatusCodes.BAD_REQUEST);
            }

            if (handover.movementId) {
                  const origMov = await CashMovement.findById(handover.movementId);
                  if (origMov && !origMov.reversedById) {
                        const day = await this.getOrAutoOpenDay({
                              shopId: handover.shopId,
                              shopkeeperId: actor.shopkeeperId,
                              actorId: actor.actorId,
                              actorName: actor.actorName,
                        });
                        const reversal = await CashMovement.create({
                              shopId: handover.shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: day._id,
                              type: 'owner_handover',
                              amountPence: -origMov.amountPence,
                              reason: `Settled query (${handover.handoverCode}): ${reason}`,
                              handoverId: handover._id,
                              handoverCode: handover.handoverCode,
                              createdBy: actor.actorId,
                              createdByName: actor.actorName,
                              reversesId: origMov._id,
                        });
                        await CashMovement.updateOne(
                              { _id: origMov._id },
                              { $set: { reversedById: reversal._id } }
                        );
                  }
            }

            handover.undoSnapshot = null;
            handover.status = 'cancelled';
            handover.queried = false;
            handover.cancelledAt = new Date();
            handover.cancelledBy = actor.actorId;
            handover.cancelledByName = actor.actorName;
            handover.cancelReason = `Query settled by reversal: ${reason}`;
            handover.lastStatusChangedAt = new Date();
            await handover.save();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: 'handover_query_settled',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: handover.amountPence,
                  details: { handoverCode: handover.handoverCode, reason },
            });

            return handover;
      }

      /**
       * verified -> banked (owner/manager only). Banking NEVER changes any shop figure.
       */
      public async markBanked(
            actor: ICashActorContext,
            handoverId: string,
            payload: {
                  bankedAt?: string;
                  bankReference: string;
                  bankedAmountPence?: number;
                  bankedAmount?: number;
                  bankDifferenceNote?: string;
            }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can mark cash as banked', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }

            const bankReference = String(payload.bankReference || '').trim();
            if (!bankReference) {
                  throw new AppError('Paying-in reference is required', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'verified') {
                  throw new AppError(
                        'Only verified handovers can be marked banked',
                        StatusCodes.BAD_REQUEST
                  );
            }

            const bankedAmountPence =
                  payload.bankedAmountPence !== undefined
                        ? Math.trunc(Number(payload.bankedAmountPence))
                        : payload.bankedAmount !== undefined
                          ? toPence(payload.bankedAmount)
                          : handover.amountPence;

            if (!Number.isInteger(bankedAmountPence) || bankedAmountPence < 0) {
                  throw new AppError('Banked amount must be 0 or greater', StatusCodes.BAD_REQUEST);
            }

            const diffPence = bankedAmountPence - handover.amountPence;
            const note = String(payload.bankDifferenceNote || '').trim();
            if (diffPence !== 0 && !note) {
                  throw new AppError(
                        'A note is required when the banked amount differs from the verified handover amount',
                        StatusCodes.BAD_REQUEST
                  );
            }

            const bankedDate = payload.bankedAt ? new Date(payload.bankedAt) : new Date();
            if (Number.isNaN(bankedDate.getTime())) {
                  throw new AppError('Invalid banking date', StatusCodes.BAD_REQUEST);
            }

            handover.undoSnapshot = this.captureUndoSnapshot(handover);
            const now = new Date();
            handover.status = 'banked';
            handover.bankedAt = bankedDate;
            handover.bankedBy = actor.actorId;
            handover.bankedByName = actor.actorName;
            handover.bankReference = bankReference;
            handover.bankedAmountPence = bankedAmountPence;
            handover.bankDifferencePence = diffPence;
            handover.bankDifferenceNote = note || null;
            handover.lastStatusChangedAt = now;
            await handover.save();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: 'handover_banked',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: bankedAmountPence,
                  details: {
                        handoverCode: handover.handoverCode,
                        bankReference,
                        bankedAmountPence,
                        bankDifferencePence: diffPence,
                        bankDifferenceNote: note || null,
                  },
            });

            return handover;
      }

      /**
       * held -> cancelled (owner/manager only): puts the amount back in the drawer with a paid_in line.
       */
      public async cancelHeldHandover(
            actor: ICashActorContext,
            handoverId: string,
            payload: { reason?: string }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only an owner or manager can cancel a held handover', StatusCodes.FORBIDDEN);
            }
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }
            if (handover.status !== 'held') {
                  throw new AppError('Only a held handover can be cancelled back to the drawer', StatusCodes.BAD_REQUEST);
            }

            const reason = String(payload.reason || '').trim() || 'Cancelled by owner/manager';
            const day = await this.getOrAutoOpenDay({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  actorId: actor.actorId,
                  actorName: actor.actorName,
            });

            const returnMov = await CashMovement.create({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id,
                  type: 'paid_in',
                  amountPence: handover.amountPence,
                  reason: `Cancelled handover ${handover.handoverCode} returned to drawer: ${reason}`,
                  handoverId: handover._id,
                  handoverCode: handover.handoverCode,
                  isHandoverCancelReturn: true,
                  createdBy: actor.actorId,
                  createdByName: actor.actorName,
            });

            handover.undoSnapshot = this.captureUndoSnapshot(handover);
            const now = new Date();
            handover.status = 'cancelled';
            handover.cancelledAt = now;
            handover.cancelledBy = actor.actorId;
            handover.cancelledByName = actor.actorName;
            handover.cancelReason = reason;
            handover.cancelReturnMovementId = returnMov._id as Types.ObjectId;
            handover.lastStatusChangedAt = now;
            await handover.save();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: day._id as Types.ObjectId,
                  handoverId: handover._id as Types.ObjectId,
                  movementId: returnMov._id as Types.ObjectId,
                  action: 'handover_cancelled',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: handover.amountPence,
                  details: { handoverCode: handover.handoverCode, reason },
            });

            return handover;
      }

      /**
       * Undo last status change within 10 minutes.
       */
      public async undoHandoverStatus(actor: ICashActorContext, handoverId: string) {
            if (!Types.ObjectId.isValid(handoverId)) {
                  throw new AppError('Invalid handover ID', StatusCodes.BAD_REQUEST);
            }

            const handover = await OwnerHandover.findOne({
                  _id: new Types.ObjectId(handoverId),
                  shopkeeperId: actor.shopkeeperId,
            });
            if (!handover) {
                  throw new AppError('Handover not found', StatusCodes.NOT_FOUND);
            }

            if (!canUndoStatusChange(handover.lastStatusChangedAt, Boolean(handover.undoSnapshot))) {
                  throw new AppError(
                        'The 10-minute undo window has expired. An owner or manager must post a reversal.',
                        StatusCodes.FORBIDDEN
                  );
            }

            if (
                  actor.isStaffNonManager &&
                  (handover.status === 'verified' ||
                        handover.status === 'banked' ||
                        handover.status === 'cancelled')
            ) {
                  throw new AppError(
                        'Only an owner or manager can undo this status change',
                        StatusCodes.FORBIDDEN
                  );
            }

            const snap = handover.undoSnapshot!;
            const prevStatus = handover.status;

            if (prevStatus === 'cancelled' && handover.cancelReturnMovementId) {
                  const returnMov = await CashMovement.findById(handover.cancelReturnMovementId);
                  if (returnMov && !returnMov.reversedById) {
                        const rev = await CashMovement.create({
                              shopId: handover.shopId,
                              shopkeeperId: actor.shopkeeperId,
                              cashDayId: returnMov.cashDayId,
                              type: 'paid_in',
                              amountPence: -returnMov.amountPence,
                              reason: `Undo cancel of ${handover.handoverCode}`,
                              handoverId: handover._id,
                              handoverCode: handover.handoverCode,
                              isHandoverCancelReturn: true,
                              createdBy: actor.actorId,
                              createdByName: actor.actorName,
                              reversesId: returnMov._id,
                        });
                        await CashMovement.updateOne(
                              { _id: returnMov._id },
                              { $set: { reversedById: rev._id } }
                        );
                  }
            }

            handover.status = snap.status;
            handover.queried = Boolean(snap.queried);
            handover.queryReason = snap.queryReason ?? null;
            handover.queriedAt = snap.queriedAt ?? null;
            handover.queriedBy = snap.queriedBy ?? null;
            handover.queriedByName = snap.queriedByName ?? null;
            handover.handedOverBy = snap.handedOverBy ?? null;
            handover.handedOverByName = snap.handedOverByName ?? null;
            handover.handedTo = snap.handedTo ?? null;
            handover.handedToName = snap.handedToName ?? null;
            handover.handedOverAt = snap.handedOverAt ?? null;
            handover.verifiedBy = snap.verifiedBy ?? null;
            handover.verifiedByName = snap.verifiedByName ?? null;
            handover.verifiedAt = snap.verifiedAt ?? null;
            handover.verifyMethod = snap.verifyMethod ?? null;
            handover.verifyCredential = snap.verifyCredential ?? null;
            handover.bankedAt = snap.bankedAt ?? null;
            handover.bankedBy = snap.bankedBy ?? null;
            handover.bankedByName = snap.bankedByName ?? null;
            handover.bankReference = snap.bankReference ?? null;
            handover.bankedAmountPence = snap.bankedAmountPence ?? null;
            handover.bankDifferencePence = snap.bankDifferencePence ?? null;
            handover.bankDifferenceNote = snap.bankDifferenceNote ?? null;
            handover.cancelledAt = snap.cancelledAt ?? null;
            handover.cancelledBy = snap.cancelledBy ?? null;
            handover.cancelledByName = snap.cancelledByName ?? null;
            handover.cancelReason = snap.cancelReason ?? null;
            handover.cancelReturnMovementId = snap.cancelReturnMovementId ?? null;
            handover.undoSnapshot = null;
            handover.lastStatusChangedAt = new Date();
            await handover.save();

            await this.writeAuditLog({
                  shopId: handover.shopId,
                  shopkeeperId: actor.shopkeeperId,
                  cashDayId: handover.cashDayId || null,
                  handoverId: handover._id as Types.ObjectId,
                  action: 'handover_undone',
                  actorId: actor.actorId,
                  actorName: actor.actorName,
                  actorRole: actor.role,
                  amountPence: handover.amountPence,
                  details: {
                        handoverCode: handover.handoverCode,
                        revertedFrom: prevStatus,
                        restoredTo: snap.status,
                  },
            });

            return handover;
      }

      private captureUndoSnapshot(h: any): IHandoverUndoSnapshot {
            return {
                  status: h.status,
                  queried: Boolean(h.queried),
                  queryReason: h.queryReason ?? null,
                  queriedAt: h.queriedAt ?? null,
                  queriedBy: h.queriedBy ?? null,
                  queriedByName: h.queriedByName ?? null,
                  handedOverBy: h.handedOverBy ?? null,
                  handedOverByName: h.handedOverByName ?? null,
                  handedTo: h.handedTo ?? null,
                  handedToName: h.handedToName ?? null,
                  handedOverAt: h.handedOverAt ?? null,
                  verifiedBy: h.verifiedBy ?? null,
                  verifiedByName: h.verifiedByName ?? null,
                  verifiedAt: h.verifiedAt ?? null,
                  verifyMethod: h.verifyMethod ?? null,
                  verifyCredential: h.verifyCredential ?? null,
                  bankedAt: h.bankedAt ?? null,
                  bankedBy: h.bankedBy ?? null,
                  bankedByName: h.bankedByName ?? null,
                  bankReference: h.bankReference ?? null,
                  bankedAmountPence: h.bankedAmountPence ?? null,
                  bankDifferencePence: h.bankDifferencePence ?? null,
                  bankDifferenceNote: h.bankDifferenceNote ?? null,
                  cancelledAt: h.cancelledAt ?? null,
                  cancelledBy: h.cancelledBy ?? null,
                  cancelledByName: h.cancelledByName ?? null,
                  cancelReason: h.cancelReason ?? null,
                  cancelReturnMovementId: h.cancelReturnMovementId ?? null,
            };
      }

      private async sendHandoverVerifyNotification(params: {
            to: Types.ObjectId;
            staffName: string;
            amountPence: number;
            currency: string;
            handoverCode: string;
            handoverId: Types.ObjectId;
      }) {
            const formatted = formatPounds(params.amountPence, params.currency);
            await createNotification({
                  to: params.to,
                  title: `Verify handover · ${params.handoverCode}`,
                  message: `${params.staffName} handed you ${formatted} · ${params.handoverCode} · verify`,
                  type: 'CASH_HANDOVER_VERIFY',
                  id: params.handoverId,
            }).catch((err) => {
                  console.warn('[CashManagement] Notification send warning:', err?.message || err);
            });
      }

      public async sendDue2HourReminders(now = new Date()): Promise<number> {
            const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
            const pending = await OwnerHandover.find({
                  status: 'handed_over',
                  handedOverAt: { $lte: twoHoursAgo },
                  reminder2hSentAt: null,
                  handedTo: { $ne: null },
            }).limit(100);

            let sentCount = 0;
            for (const h of pending) {
                  try {
                        const shop = await Shop.findById(h.shopId).select('currency').lean();
                        const formatted = formatPounds(h.amountPence, shop?.currency || 'GBP');
                        await createNotification({
                              to: new Types.ObjectId(String(h.handedTo)),
                              title: `Reminder: verify ${h.handoverCode}`,
                              message: `Reminder (2h+): ${h.handedOverByName || h.heldByStaffName} handed you ${formatted} · ${h.handoverCode} · verify`,
                              type: 'CASH_HANDOVER_REMINDER',
                              id: h._id as Types.ObjectId,
                        });
                        h.reminder2hSentAt = now;
                        await h.save();
                        sentCount += 1;
                  } catch {
                        // Continue with remaining reminders
                  }
            }
            return sentCount;
      }

      private async sendUnverifiedOpenDayReminders(shopId: Types.ObjectId, currency: string) {
            const pending = await OwnerHandover.find({
                  shopId,
                  status: 'handed_over',
                  handedTo: { $ne: null },
            });
            const now = new Date();
            for (const h of pending) {
                  const formatted = formatPounds(h.amountPence, currency);
                  await createNotification({
                        to: new Types.ObjectId(String(h.handedTo)),
                        title: `Day opened with unverified handover · ${h.handoverCode}`,
                        message: `${h.handedOverByName || h.heldByStaffName} handed you ${formatted} · ${h.handoverCode} · still not verified`,
                        type: 'CASH_HANDOVER_REMINDER',
                        id: h._id as Types.ObjectId,
                  }).catch(() => undefined);
                  h.nextOpenReminderSentAt = now;
                  await h.save();
            }
      }

      public async getAuditLogs(actor: ICashActorContext, shopIdParam?: string, limit = 100) {
            const shop = await this.resolveShopForActor(actor, shopIdParam);
            return CashAuditLog.find({ shopId: shop._id })
                  .sort({ createdAt: -1 })
                  .limit(Math.min(limit, 200))
                  .lean();
      }

      public async getTransactionsIntegration(actor: ICashActorContext, shopIdParam?: string) {
            const shop = await this.resolveShopForActor(actor, shopIdParam);
            const summary = await this.computeSingleShopSummary(shop, 'today');

            const invoiceMovements = await CashMovement.find({
                  shopId: shop._id,
                  invoiceId: { $ne: null },
            })
                  .select('_id invoiceId cashDayId type amountPence')
                  .sort({ createdAt: -1 })
                  .limit(500)
                  .lean();

            const invoiceMovementMap: Record<
                  string,
                  { movementId: string; cashDayId: string; type: string; amountPence: number }
            > = {};
            for (const m of invoiceMovements) {
                  if (m.invoiceId) {
                        invoiceMovementMap[String(m.invoiceId)] = {
                              movementId: String(m._id),
                              cashDayId: String(m.cashDayId),
                              type: m.type,
                              amountPence: m.amountPence,
                        };
                  }
            }

            return {
                  shop: summary.shop,
                  isDayOpen: summary.isDayOpen,
                  balances: summary.balances,
                  todayFlows: summary.todayFlows,
                  handovers: summary.handovers,
                  invoiceMovementMap,
                  isOwnerOrManager: actor.isOwnerOrManager,
            };
      }

      public async setOwnOrStaffPin(
            actor: ICashActorContext,
            payload: { targetUserId?: string; pin: string; currentPassword?: string }
      ) {
            const pin = String(payload.pin || '').trim();
            if (!/^\d{4}$/.test(pin)) {
                  throw new AppError('PIN must be exactly 4 digits', StatusCodes.BAD_REQUEST);
            }

            const targetId = payload.targetUserId && Types.ObjectId.isValid(payload.targetUserId)
                  ? new Types.ObjectId(payload.targetUserId)
                  : actor.actorId;

            const isSelf = String(targetId) === String(actor.actorId);
            if (!isSelf && !actor.isOwnerOrManager) {
                  throw new AppError('Only owners or managers can set another user PIN', StatusCodes.FORBIDDEN);
            }

            const target = await User.findById(targetId).select('+password role shopkeeperId firstName lastName');
            if (!target) {
                  throw new AppError('User not found', StatusCodes.NOT_FOUND);
            }

            const sameOrg =
                  String(target._id) === String(actor.shopkeeperId) ||
                  String(target.shopkeeperId || '') === String(actor.shopkeeperId);
            if (!sameOrg) {
                  throw new AppError('User does not belong to this shop', StatusCodes.FORBIDDEN);
            }

            if (isSelf && payload.currentPassword) {
                  const ok = await bcrypt.compare(payload.currentPassword, target.password);
                  if (!ok) {
                        throw new AppError('Incorrect login password', StatusCodes.UNAUTHORIZED);
                  }
            }

            target.staffPin = await bcrypt.hash(pin, 10);
            target.cashAuthFailedAttempts = 0;
            target.cashAuthLockedUntil = null;
            await target.save();

            return { success: true };
      }

      public async updateShopCashSettings(
            actor: ICashActorContext,
            payload: { shopId?: string; cashCountReasonThresholdPence?: number; defaultFloatPence?: number }
      ) {
            if (!actor.isOwnerOrManager) {
                  throw new AppError('Only owners or managers can update cash settings', StatusCodes.FORBIDDEN);
            }
            const shop = await this.resolveShopForActor(actor, payload.shopId);
            const update: Record<string, number> = {};
            if (payload.cashCountReasonThresholdPence !== undefined) {
                  const t = Math.trunc(Number(payload.cashCountReasonThresholdPence));
                  if (!Number.isInteger(t) || t < 0) {
                        throw new AppError('Invalid threshold', StatusCodes.BAD_REQUEST);
                  }
                  update.cashCountReasonThresholdPence = t;
            }
            if (payload.defaultFloatPence !== undefined) {
                  const f = Math.trunc(Number(payload.defaultFloatPence));
                  if (!Number.isInteger(f) || f < 0) {
                        throw new AppError('Invalid default float', StatusCodes.BAD_REQUEST);
                  }
                  update.defaultFloatPence = f;
            }
            return Shop.findByIdAndUpdate(shop._id, { $set: update }, { new: true }).lean();
      }

      public async getLegacyCompatibleMetrics(actor: ICashActorContext, shopIdParam?: string) {
            const summary = await this.getSummary(actor, { shopId: shopIdParam });
            return {
                  startingDayCash: fromPence(summary.todayFlows.openingFloatPence),
                  banked: fromPence(summary.balances.bankedTotalPence),
                  cashInDrawer: summary.balances.expectedInDrawer,
                  availableCashToday: summary.balances.expectedInDrawer,
                  expectedInDrawerPence: summary.balances.expectedInDrawerPence,
                  heldForOwnerPence: summary.balances.heldForOwnerPence,
                  notVerifiedPence: summary.balances.notVerifiedPence,
                  cashInShopNowPence: summary.balances.cashInShopNowPence,
                  withOwnerNotBankedPence: summary.balances.withOwnerNotBankedPence,
                  currency: summary.shop.currency,
                  currencySymbol: summary.shop.currencySymbol,
                  todayMetrics: {
                        cashSales: summary.todayFlows.cashSales,
                        cashExpenses: summary.todayFlows.paidOut,
                        netCash: fromPence(
                              summary.todayFlows.cashSalesPence -
                                    summary.todayFlows.cashRefundsPence -
                                    summary.todayFlows.paidOutPence
                        ),
                  },
            };
      }
}

export default new CashManagementService();
