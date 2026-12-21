import { Types } from 'mongoose';

export interface IShopImage {
  public_id?: string;
  url?: string;
}

export interface IShop {
  _id: Types.ObjectId | string;
  shopkeeperId: Types.ObjectId;
  shopName: string;
  shopAddress: string;
  addressLine1?: string;
  town?: string;
  county?: string;
  postcode?: string;
  website?: string;
  vatNo?: string;
  companyNo?: string;
  whatsappNumber?: string;
  googleReviewPageUrl?: string;
  image?: IShopImage | null;
  currency?: string;
  isDefault: boolean;
  isActive: boolean;
  activatedAt?: Date | null;
  taxEnabled?: boolean;
  taxName?: string;
  taxPercentage?: number;
  taxIncludedInPrice?: boolean;
  storeCode?: string;
  nfcToken?: string;
  nfcTokenRotatedAt?: Date | null;
  areaManager?: {
    name: string;
    email: string;
    phone: string;
    title?: string;
  };
  storeSupport?: {
    phone: string;
    email: string;
    address: string;
  };
  geofence?: {
    latitude: number;
    longitude: number;
    radiusMeters: number;
    enforceGeofence: boolean;
  };
  purchaseTerms?: {
    version: string;
    bullets: string[];
    fullTerms?: string;
    updatedAt?: Date;
  };
  country?: string;
  region?: string;
  timezone?: string;
  openingTime?: string;
  closingTime?: string;
  cashCountReasonThresholdPence?: number;
  defaultFloatPence?: number;
  emailPreferences?: {
    dailyReport: boolean;
    weeklyReport: boolean;
    monthlyReport: boolean;
    lowStockAlert: boolean;
    subscriptionConfirmed: boolean;
    upcomingDirectDebit: boolean;
  };
  hardwareDefaults?: {
    printerName?: string;
    printerModel?: string;
    printerConnectionType?: string;
    printerAddress?: string;
    printerPort?: number;
    paperWidthMm?: number;
    autoPrintAfterSale?: boolean;
    copiesPerReceipt?: number;
    openCashDrawerOnCashSale?: boolean;
    labelPrinterName?: string;
    labelPrinterModel?: string;
    labelPrinterConnectionType?: string;
    labelPrinterAddress?: string;
    labelPrinterPort?: number;
    labelWidthMm?: number;
    labelHeightMm?: number;
    autoPrintLabels?: boolean;
    labelCopies?: number;
    updatedAt?: Date;
  };
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IShopEntitlement {
  multiShopEnabled: boolean;
  defaultShopId: string | null;
  activeShopId: string | null;
  shops: IShop[];
}
