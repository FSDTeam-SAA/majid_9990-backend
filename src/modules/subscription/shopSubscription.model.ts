import { model, Schema, Types } from 'mongoose';

export interface IShopSubscription {
      _id?: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      shopId?: Types.ObjectId | null;
      subscriptionId?: Types.ObjectId | null;
      subscriptionCode: string;
      planName: string;
      billingCycle: 'monthly' | 'annual';
      shopSlots: number;
      status: 'trialing' | 'active' | 'past_due' | 'cancelled';
      currency: string;
      subtotal: number;
      vatRate: number;
      vatAmount: number;
      totalAmount: number;
      startDate: Date;
      trialDays: number;
      trialEndsAt?: Date | null;
      nextBillingDate?: Date | null;
      nextCollectionDate?: Date | null;
      currentPeriodStart?: Date | null;
      currentPeriodEnd?: Date | null;
      paymentMethod: string;
      isDirectDebit: boolean;
      accountHolderName?: string;
      accountLastFour?: string;
      mandateReference?: string;
      billingEmail?: string;
      features?: string[];
      confirmationEmailSentAt?: Date | null;
      createdAt?: Date;
      updatedAt?: Date;
}

const shopSubscriptionSchema = new Schema<IShopSubscription>(
      {
            shopkeeperId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
                  index: true,
            },
            shopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  default: null,
                  index: true,
            },
            subscriptionId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Subscription',
                  default: null,
            },
            subscriptionCode: {
                  type: String,
                  required: true,
                  unique: true,
                  trim: true,
            },
            planName: {
                  type: String,
                  required: true,
                  trim: true,
                  default: 'imoscan Pro',
            },
            billingCycle: {
                  type: String,
                  enum: ['monthly', 'annual'],
                  default: 'monthly',
            },
            shopSlots: {
                  type: Number,
                  default: 1,
                  min: 1,
            },
            status: {
                  type: String,
                  enum: ['trialing', 'active', 'past_due', 'cancelled'],
                  default: 'active',
                  index: true,
            },
            currency: {
                  type: String,
                  uppercase: true,
                  default: 'GBP',
            },
            subtotal: {
                  type: Number,
                  required: true,
                  min: 0,
            },
            vatRate: {
                  type: Number,
                  default: 0.2,
                  min: 0,
            },
            vatAmount: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            totalAmount: {
                  type: Number,
                  required: true,
                  min: 0,
            },
            startDate: {
                  type: Date,
                  default: Date.now,
            },
            trialDays: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            trialEndsAt: {
                  type: Date,
                  default: null,
            },
            nextBillingDate: {
                  type: Date,
                  default: null,
                },
            nextCollectionDate: {
                  type: Date,
                  default: null,
                  index: true,
            },
            currentPeriodStart: {
                  type: Date,
                  default: null,
            },
            currentPeriodEnd: {
                  type: Date,
                  default: null,
            },
            paymentMethod: {
                  type: String,
                  trim: true,
                  default: 'RyftPay',
            },
            isDirectDebit: {
                  type: Boolean,
                  default: false,
                  index: true,
            },
            accountHolderName: {
                  type: String,
                  trim: true,
                  default: '',
            },
            accountLastFour: {
                  type: String,
                  trim: true,
                  default: '',
                },
            mandateReference: {
                  type: String,
                  trim: true,
                  default: '',
            },
            billingEmail: {
                  type: String,
                  trim: true,
                  lowercase: true,
                  default: '',
            },
            features: {
                  type: [String],
                  default: [],
            },
            confirmationEmailSentAt: {
                  type: Date,
                  default: null,
            },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

shopSubscriptionSchema.index({ shopkeeperId: 1, status: 1 });
shopSubscriptionSchema.index({ isDirectDebit: 1, status: 1, nextCollectionDate: 1 });

export const ShopSubscription = model<IShopSubscription>('ShopSubscription', shopSubscriptionSchema);
