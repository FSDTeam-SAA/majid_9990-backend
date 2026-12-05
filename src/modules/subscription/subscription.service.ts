import { Types } from 'mongoose';
import { sendSubscriptionConfirmedForShop } from '../reportEmails/reportEmails.service';
import { Shop } from '../shop/shop.model';
import { ensureDefaultShop, getShopkeeperId } from '../shop/shop.utils';
import { User } from '../user/user.model';
import { ISubscription } from './subscription.interface';
import Subscription from './subscription.model';
import { ShopSubscription } from './shopSubscription.model';

const createSubscription = async (payload: ISubscription) => {
      // limit total subscriptions
      const totalSubscriptions = await Subscription.countDocuments();
      if (totalSubscriptions >= 4) {
            throw new Error('You can create only 4 subscriptions');
      }

      // required fields according to new model
      if (!payload.name) {
            throw new Error('Name is required');
      }

      if (!payload.type) {
            throw new Error('Type is required');
      }

      if (payload.price === undefined || payload.price === null) {
            throw new Error('Price is required');
      }

      if (!payload.priceLabel) {
            throw new Error('Price label is required');
      }

      if (!payload.description) {
            throw new Error('Description is required');
      }

      if (!payload.ctaText) {createSubscription;
            throw new Error('CTA text is required');
      }

      // duplicate check by name
      const isExist = await Subscription.findOne({ name: payload.name });
      if (isExist) {
            throw new Error('Subscription with this name already exists');
      }

      // features default
      if (!payload.features) {
            payload.features = [];
      }

      // default flags
      if (payload.isPopular === undefined) {
            payload.isPopular = false;
      }

      if (payload.apiAccess === undefined) {
            payload.apiAccess = false;
      }

      if (payload.customPricing === undefined) {
            payload.customPricing = false;
      }

      // discount validation if provided
      if (payload.discount !== undefined && payload.discount !== null) {
            if (typeof payload.discount !== 'number') {
                  throw new Error('Discount must be a number between 0 and 100');
            }

            if (payload.discount < 0 || payload.discount > 100) {
                  throw new Error('Discount must be between 0 and 100');
            }
      }

      // create
      const result = await Subscription.create(payload);
      return result;
};

const getAllSubscriptions = async () => {
      const result = await Subscription.find();
      return result;
};

const updateSubscription = async (id: string, payload: Partial<ISubscription>) => {
      // 1️⃣ Find subscription
      const subscription = await Subscription.findById(id);

      if (!subscription) {
            throw new Error('Subscription not found');
      }

      // 2️⃣ Prevent duplicate name (if name is being updated)
      if (payload.name && payload.name !== subscription.name) {
            const isExist = await Subscription.findOne({
                  name: payload.name,
            });

            if (isExist) {
                  throw new Error('Subscription with this name already exists');
            }
      }

      // 3️⃣ Price validation (if provided)
      if (payload.price !== undefined && payload.price !== null) {
            if (typeof payload.price !== 'number' || Number.isNaN(payload.price)) {
                  throw new Error('Price must be a valid number');
            }

            if (payload.price < 0) {
                  throw new Error('Price must be >= 0');
            }
      }

      // 4️⃣ Discount validation (if provided)
      if (payload.discount !== undefined && payload.discount !== null) {
            if (typeof payload.discount !== 'number' || Number.isNaN(payload.discount)) {
                  throw new Error('Discount must be a number between 0 and 100');
            }

            if (payload.discount < 0 || payload.discount > 100) {
                  throw new Error('Discount must be between 0 and 100');
            }
      }

      // 5️⃣ Features validation (if provided)
      if (payload.features !== undefined && payload.features !== null) {
            if (!Array.isArray(payload.features)) {
                  throw new Error('Features must be an array');
            }
      }

      // 6️⃣ Update DB
      const result = await Subscription.findByIdAndUpdate(id, payload, {
            new: true,
            runValidators: true,
      });

      return result;
};

const activateShopSubscription = async (
      user: any,
      payload: {
            subscriptionId?: string;
            shopId?: string;
            planName?: string;
            billingCycle?: 'monthly' | 'annual';
            amount?: number;
            currency?: string;
            trialDays?: number;
            isDirectDebit?: boolean;
            paymentMethod?: string;
            accountHolderName?: string;
            accountLastFour?: string;
            mandateReference?: string;
            nextCollectionDate?: string | Date;
            billingEmail?: string;
            shopSlots?: number;
      }
) => {
      const shopkeeperId = getShopkeeperId(user);
      const shop = payload.shopId
            ? await Shop.findById(payload.shopId).lean()
            : await ensureDefaultShop(shopkeeperId);
      const owner = await User.findById(shopkeeperId).lean();

      const plan = payload.subscriptionId ? await Subscription.findById(payload.subscriptionId).lean() : null;
      const totalAmount = Number(payload.amount ?? plan?.price ?? 46.8);
      const vatRate = 0.2;
      const subtotal = parseFloat((totalAmount / (1 + vatRate)).toFixed(2));
      const vatAmount = parseFloat((totalAmount - subtotal).toFixed(2));

      const startDate = new Date();
      const trialDays = Math.max(0, Number(payload.trialDays ?? 0));
      const trialEndsAt = trialDays > 0 ? new Date(startDate.getTime() + trialDays * 86400000) : null;

      const billingCycle = payload.billingCycle === 'annual' ? 'annual' : 'monthly';
      const nextBillingDate = trialEndsAt
            ? new Date(trialEndsAt.getTime() + 86400000)
            : (() => {
                    const d = new Date(startDate);
                    if (billingCycle === 'annual') d.setFullYear(d.getFullYear() + 1);
                    else d.setMonth(d.getMonth() + 1);
                    return d;
              })();

      const isDirectDebit = Boolean(payload.isDirectDebit);
      const nextCollectionDate = payload.nextCollectionDate
            ? new Date(payload.nextCollectionDate)
            : isDirectDebit
              ? nextBillingDate
              : null;

      const subscriptionCode = `SUB-${Math.floor(10000 + Math.random() * 89999)}`;
      const features =
            plan?.features?.filter((f) => f.included).map((f) => f.name) || [];

      const doc = await ShopSubscription.create({
            shopkeeperId,
            shopId: shop?._id || null,
            subscriptionId: plan?._id || null,
            subscriptionCode,
            planName: payload.planName || plan?.name || 'imoscan Pro',
            billingCycle,
            shopSlots: Math.max(1, Number(payload.shopSlots) || 1),
            status: trialDays > 0 ? 'trialing' : 'active',
            currency: String(payload.currency || shop?.currency || 'GBP').toUpperCase(),
            subtotal,
            vatRate,
            vatAmount,
            totalAmount,
            startDate,
            trialDays,
            trialEndsAt,
            nextBillingDate,
            nextCollectionDate,
            currentPeriodStart: startDate,
            currentPeriodEnd: nextBillingDate,
            paymentMethod: payload.paymentMethod || (isDirectDebit ? 'Direct Debit' : 'RyftPay'),
            isDirectDebit,
            accountHolderName: payload.accountHolderName || shop?.shopName || '',
            accountLastFour: payload.accountLastFour ? String(payload.accountLastFour).slice(-4) : '',
            mandateReference: payload.mandateReference || (isDirectDebit ? `IMOSCAN-${subscriptionCode.replace('-', '')}` : ''),
            billingEmail: String(payload.billingEmail || owner?.email || '').trim().toLowerCase(),
            features,
      });

      if (shop) {
            const res = await sendSubscriptionConfirmedForShop(shop, doc.toObject()).catch(() => null);
            if (res?.sent) {
                  doc.confirmationEmailSentAt = new Date();
                  await doc.save();
            }
      }

      return doc;
};

const getMyShopSubscription = async (user: any) => {
      const shopkeeperId = getShopkeeperId(user);
      return await ShopSubscription.findOne({ shopkeeperId: new Types.ObjectId(String(shopkeeperId)) })
            .sort({ createdAt: -1 })
            .lean();
};

const updateDirectDebitBankDetails = async (
      user: any,
      payload: { accountHolderName?: string; accountLastFour?: string; nextCollectionDate?: string; billingEmail?: string }
) => {
      const shopkeeperId = getShopkeeperId(user);
      const sub = await ShopSubscription.findOne({ shopkeeperId: new Types.ObjectId(String(shopkeeperId)) }).sort({
            createdAt: -1,
      });
      if (!sub) throw new Error('No active shop subscription found');
      if (payload.accountHolderName !== undefined) sub.accountHolderName = String(payload.accountHolderName).trim();
      if (payload.accountLastFour !== undefined) sub.accountLastFour = String(payload.accountLastFour).slice(-4);
      if (payload.nextCollectionDate) sub.nextCollectionDate = new Date(payload.nextCollectionDate);
      if (payload.billingEmail) sub.billingEmail = String(payload.billingEmail).trim().toLowerCase();
      sub.isDirectDebit = true;
      sub.paymentMethod = 'Direct Debit';
      await sub.save();
      return sub;
};

const subscriptionService = {
      createSubscription,
      getAllSubscriptions,
      updateSubscription,
      activateShopSubscription,
      getMyShopSubscription,
      updateDirectDebitBankDetails,
};

export default subscriptionService;
