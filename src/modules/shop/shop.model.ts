import { Schema, model } from 'mongoose';
import { IShop } from './shop.interface';

const shopImageSchema = new Schema(
  {
    public_id: { type: String, trim: true },
    url: { type: String, trim: true },
  },
  { _id: false }
);

const areaManagerSchema = new Schema(
  {
    name: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    title: { type: String, trim: true, default: 'Area Manager' },
  },
  { _id: false }
);

const storeSupportSchema = new Schema(
  {
    phone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const geofenceSchema = new Schema(
  {
    latitude: { type: Number, default: 51.5794 },
    longitude: { type: Number, default: 0.1837 },
    radiusMeters: { type: Number, default: 150 },
    enforceGeofence: { type: Boolean, default: true },
  },
  { _id: false }
);

const shopSchema = new Schema<IShop>(
  {
    shopkeeperId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    shopName: {
      type: String,
      required: true,
      trim: true,
    },
    shopAddress: {
      type: String,
      trim: true,
      default: '',
    },
    addressLine1: { type: String, trim: true, default: '' },
    town: { type: String, trim: true, default: '' },
    county: { type: String, trim: true, default: '' },
    postcode: { type: String, trim: true, default: '' },
    website: { type: String, trim: true, default: '' },
    vatNo: { type: String, trim: true, default: '' },
    companyNo: { type: String, trim: true, default: '' },
    whatsappNumber: {
      type: String,
      trim: true,
      default: '',
    },
    googleReviewPageUrl: {
      type: String,
      trim: true,
      default: '',
    },
    image: {
      type: shopImageSchema,
      default: null,
    },
    currency: {
      type: String,
      uppercase: true,
      default: 'GBP',
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    activatedAt: {
      type: Date,
      default: null,
    },
    taxEnabled: {
      type: Boolean,
      default: false,
    },
    taxName: {
      type: String,
      trim: true,
      default: 'Tax',
    },
    taxPercentage: {
      type: Number,
      default: 0,
      min: 0,
    },
    taxIncludedInPrice: {
      type: Boolean,
      default: false,
    },
    storeCode: {
      type: String,
      trim: true,
      default: 'MKD-001',
    },
    nfcToken: {
      type: String,
      sparse: true,
      unique: true,
      trim: true,
    },
    nfcTokenRotatedAt: {
      type: Date,
      default: null,
    },
    areaManager: {
      type: areaManagerSchema,
      default: () => ({}),
    },
    storeSupport: {
      type: storeSupportSchema,
      default: () => ({}),
    },
    geofence: {
      type: geofenceSchema,
      default: () => ({
        latitude: 51.5794,
        longitude: 0.1837,
        radiusMeters: 150,
        enforceGeofence: true,
      }),
    },
    purchaseTerms: {
      version: { type: String, trim: true, default: '2026-12-01' },
      bullets: {
        type: [String],
        default: [
          'They own the item and have the right to sell it',
          'It is not stolen, financed or blocked',
          'Accounts (iCloud / Google) are removed',
        ],
      },
      fullTerms: { type: String, trim: true, default: '' },
      updatedAt: { type: Date, default: null },
    },
    country: {
      type: String,
      uppercase: true,
      trim: true,
      default: 'GB',
    },
    region: {
      type: String,
      lowercase: true,
      trim: true,
      default: 'england-and-wales',
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Europe/London',
    },
    openingTime: {
      type: String,
      trim: true,
      default: '09:00',
    },
    closingTime: {
      type: String,
      trim: true,
      default: '18:00',
    },
    cashCountReasonThresholdPence: {
      type: Number,
      default: 500, // £5.00 default threshold per shop
      min: 0,
    },
    defaultFloatPence: {
      type: Number,
      default: 20000, // £200.00 default float suggestion
      min: 0,
    },
    emailPreferences: {
      dailyReport: { type: Boolean, default: true },
      weeklyReport: { type: Boolean, default: true },
      monthlyReport: { type: Boolean, default: true },
      lowStockAlert: { type: Boolean, default: true },
      subscriptionConfirmed: { type: Boolean, default: true },
      upcomingDirectDebit: { type: Boolean, default: true },
    },
    hardwareDefaults: {
      printerName: { type: String, trim: true, default: '' },
      printerModel: { type: String, trim: true, default: '' },
      printerConnectionType: { type: String, trim: true, default: '' },
      printerAddress: { type: String, trim: true, default: '' },
      printerPort: { type: Number, default: 9100 },
      paperWidthMm: { type: Number, default: 80 },
      autoPrintAfterSale: { type: Boolean, default: true },
      copiesPerReceipt: { type: Number, default: 1, min: 1 },
      openCashDrawerOnCashSale: { type: Boolean, default: true },
      labelPrinterName: { type: String, trim: true, default: '' },
      labelPrinterModel: { type: String, trim: true, default: '' },
      labelPrinterConnectionType: { type: String, trim: true, default: '' },
      labelPrinterAddress: { type: String, trim: true, default: '' },
      labelPrinterPort: { type: Number, default: 9100 },
      labelWidthMm: { type: Number, default: 58 },
      labelHeightMm: { type: Number, default: 35 },
      autoPrintLabels: { type: Boolean, default: true },
      labelCopies: { type: Number, default: 1, min: 1 },
      updatedAt: { type: Date, default: null },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

shopSchema.index({ shopkeeperId: 1, isDefault: 1 });
shopSchema.index({ shopkeeperId: 1, isActive: 1 });

export const Shop = model<IShop>('Shop', shopSchema);
export default Shop;
