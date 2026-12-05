import { model, Schema, Types } from 'mongoose';

export type TCalendarEventType =
      | 'public_holiday'
      | 'religious'
      | 'retail'
      | 'school'
      | 'product_launch'
      | 'local'
      | 'custom';

export interface ICalendarEvent {
      _id?: Types.ObjectId;
      name: string;
      slug: string;
      type: TCalendarEventType;
      country: string;
      region?: string | null;
      startDate: string; // YYYY-MM-DD
      endDate: string;   // YYYY-MM-DD
      windowBeforeDays: number;
      confidence: 'confirmed' | 'expected';
      source: string;
      year: number;
      updatedAt?: Date;
}

const calendarEventSchema = new Schema<ICalendarEvent>(
      {
            name: { type: String, required: true, trim: true },
            slug: { type: String, required: true, trim: true },
            type: {
                  type: String,
                  enum: ['public_holiday', 'religious', 'retail', 'school', 'product_launch', 'local', 'custom'],
                  required: true,
            },
            country: { type: String, uppercase: true, trim: true, default: 'GB' },
            region: { type: String, lowercase: true, trim: true, default: null },
            startDate: { type: String, required: true, index: true },
            endDate: { type: String, required: true },
            windowBeforeDays: { type: Number, default: 14, min: 1, max: 60 },
            confidence: { type: String, enum: ['confirmed', 'expected'], default: 'confirmed' },
            source: { type: String, trim: true, default: 'system' },
            year: { type: Number, required: true, index: true },
      },
      { timestamps: true, versionKey: false }
);

calendarEventSchema.index({ slug: 1, country: 1, region: 1, startDate: 1 }, { unique: true });
calendarEventSchema.index({ country: 1, region: 1, startDate: 1 });

export const CalendarEvent = model<ICalendarEvent>('CalendarEvent', calendarEventSchema);

export interface IShopEventSetting {
      _id?: Types.ObjectId;
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      eventId?: Types.ObjectId | null;
      name: string;
      type?: TCalendarEventType;
      startDate?: string;
      endDate?: string;
      windowBeforeDays: number;
      enabled: boolean;
}

const shopEventSettingSchema = new Schema<IShopEventSetting>(
      {
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
            shopkeeperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            eventId: { type: Schema.Types.ObjectId, ref: 'CalendarEvent', default: null },
            name: { type: String, required: true, trim: true },
            type: {
                  type: String,
                  enum: ['public_holiday', 'religious', 'retail', 'school', 'product_launch', 'local', 'custom'],
                  default: 'custom',
            },
            startDate: { type: String, trim: true },
            endDate: { type: String, trim: true },
            windowBeforeDays: { type: Number, default: 14, min: 1, max: 60 },
            enabled: { type: Boolean, default: true },
      },
      { timestamps: true, versionKey: false }
);

shopEventSettingSchema.index({ shopId: 1, eventId: 1 });

export const ShopEventSetting = model<IShopEventSetting>('ShopEventSetting', shopEventSettingSchema);

export interface IShopEventUplift {
      _id?: Types.ObjectId;
      shopId: Types.ObjectId;
      country: string;
      region?: string | null;
      eventId?: Types.ObjectId | null;
      eventName: string;
      categoryId?: Types.ObjectId | null;
      categoryName?: string;
      inventoryId?: Types.ObjectId | null;
      sku?: string | null;
      itemName?: string;
      uplift: number;
      sampleDays: number;
      yearsUsed: number;
      computedAt: Date;
}

const shopEventUpliftSchema = new Schema<IShopEventUplift>(
      {
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
            country: { type: String, uppercase: true, default: 'GB' },
            region: { type: String, lowercase: true, default: null },
            eventId: { type: Schema.Types.ObjectId, ref: 'CalendarEvent', default: null },
            eventName: { type: String, required: true, trim: true, index: true },
            categoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
            categoryName: { type: String, trim: true, default: '' },
            inventoryId: { type: Schema.Types.ObjectId, ref: 'Inventory', default: null },
            sku: { type: String, trim: true, default: null },
            itemName: { type: String, trim: true, default: '' },
            uplift: { type: Number, required: true, min: 1 },
            sampleDays: { type: Number, default: 0 },
            yearsUsed: { type: Number, default: 1 },
            computedAt: { type: Date, default: Date.now },
      },
      { timestamps: false, versionKey: false }
);

shopEventUpliftSchema.index({ shopId: 1, eventName: 1, inventoryId: 1, categoryId: 1 });
shopEventUpliftSchema.index({ country: 1, region: 1, eventName: 1 });

export const ShopEventUplift = model<IShopEventUplift>('ShopEventUplift', shopEventUpliftSchema);

export interface IInventoryDailySnapshot {
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      dateKey: string; // YYYY-MM-DD in shop timezone
      items: Array<{
            inventoryId: Types.ObjectId;
            sku: string;
            itemName: string;
            categoryId?: Types.ObjectId | null;
            onHand: number;
      }>;
}

const inventoryDailySnapshotSchema = new Schema<IInventoryDailySnapshot>(
      {
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
            shopkeeperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            dateKey: { type: String, required: true },
            items: [
                  {
                        inventoryId: { type: Schema.Types.ObjectId, ref: 'Inventory', required: true },
                        sku: { type: String, default: '' },
                        itemName: { type: String, default: '' },
                        categoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
                        onHand: { type: Number, default: 0 },
                  },
            ],
      },
      { timestamps: true, versionKey: false }
);

inventoryDailySnapshotSchema.index({ shopId: 1, dateKey: 1 }, { unique: true });

export const InventoryDailySnapshot = model<IInventoryDailySnapshot>(
      'InventoryDailySnapshot',
      inventoryDailySnapshotSchema
);

export interface IBusinessHealthSnapshot {
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      dateKey: string;
      monthKey: string; // YYYY-MM
      score: number;
      rating: 'Healthy' | 'Okay' | 'Needs attention';
      totalSales: number;
}

const businessHealthSnapshotSchema = new Schema<IBusinessHealthSnapshot>(
      {
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
            shopkeeperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            dateKey: { type: String, required: true },
            monthKey: { type: String, required: true, index: true },
            score: { type: Number, required: true, min: 0, max: 100 },
            rating: { type: String, enum: ['Healthy', 'Okay', 'Needs attention'], required: true },
            totalSales: { type: Number, default: 0 },
      },
      { timestamps: true, versionKey: false }
);

businessHealthSnapshotSchema.index({ shopId: 1, dateKey: 1 }, { unique: true });

export const BusinessHealthSnapshot = model<IBusinessHealthSnapshot>(
      'BusinessHealthSnapshot',
      businessHealthSnapshotSchema
);

export type TEmailTemplateType =
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'low_stock'
      | 'subscription_confirmed'
      | 'upcoming_direct_debit';

export interface IEmailDispatchLog {
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      templateType: TEmailTemplateType;
      periodKey: string;
      recipientEmail: string;
      subject: string;
      status: 'sent' | 'failed' | 'skipped';
      messageId?: string;
      error?: string;
      sentAt: Date;
}

const emailDispatchLogSchema = new Schema<IEmailDispatchLog>(
      {
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', required: true },
            shopkeeperId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            templateType: {
                  type: String,
                  enum: ['daily', 'weekly', 'monthly', 'low_stock', 'subscription_confirmed', 'upcoming_direct_debit'],
                  required: true,
            },
            periodKey: { type: String, required: true },
            recipientEmail: { type: String, required: true },
            subject: { type: String, required: true },
            status: { type: String, enum: ['sent', 'failed', 'skipped'], default: 'sent' },
            messageId: { type: String, default: '' },
            error: { type: String, default: '' },
            sentAt: { type: Date, default: Date.now },
      },
      { timestamps: true, versionKey: false }
);

emailDispatchLogSchema.index({ shopId: 1, templateType: 1, periodKey: 1 }, { unique: true });

export const EmailDispatchLog = model<IEmailDispatchLog>('EmailDispatchLog', emailDispatchLogSchema);
