import { model, Schema } from 'mongoose';
import { IInvoice } from './invoice.interface';

const invoiceSchema = new Schema<IInvoice>(
      {
            shopkeeperId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
            shopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  default: null,
            },
            invoice: {
                  public_id: {
                        type: String,
                        required: true,
                        trim: true,
                  },
                  url: {
                        type: String,
                        required: true,
                        trim: true,
                  },
                  resource_type: {
                        type: String,
                        required: true,
                        enum: ['raw'],
                        default: 'raw',
                  },
            },
            type: {
                  type: String,
                  required: true,
                  trim: true,
            },
            customerInfo: {
                  type: Schema.Types.ObjectId,
                  ref: 'Customer',
                  default: null,
            },
            itemsIds: {
                  type: [Schema.Types.ObjectId],
                  ref: 'Inventory',
                  default: [],
            },
            lineItems: [
                  {
                        itemId: { type: Schema.Types.ObjectId, ref: 'Inventory', required: true },
                        quantity: { type: Number, required: true, min: 1 },
                        variantId: { type: Schema.Types.ObjectId },
                        name: { type: String, trim: true },
                        imeiNumber: { type: String, trim: true },
                        serialNumber: { type: String, trim: true },
                        upcEan: { type: String, trim: true },
                        units: [
                              {
                                    imeiNumber: { type: String, trim: true },
                                    serialNumber: { type: String, trim: true },
                              },
                        ],
                  },
            ],
            totalAmount: {
                  type: Number,
                  default: null,
            },

            dueAmount: {
                  type: Number,
                  default: null,
            },

            repairRequestId: {
                  type: Schema.Types.ObjectId,
                  ref: 'RepairRequest',
                  default: null,
            },
            repairDetails: {
                  orderNumber: { type: String, trim: true, default: null },
                  deviceModel: { type: String, trim: true, default: null },
                  modelCode: { type: String, trim: true, default: null },
                  imeiNumber: { type: String, trim: true, default: null },
                  serialNumber: { type: String, trim: true, default: null },
                  condition: { type: String, trim: true, default: null },
                  colour: { type: String, trim: true, default: null },
                  description: { type: String, trim: true, default: null },
                  reportedIssues: [
                        {
                              category: { type: String, trim: true },
                              problems: [{ type: String }],
                              estimatedPrice: { type: Number, default: 0 },
                              estimatedTime: { type: String, trim: true },
                              partName: { type: String, trim: true },
                        },
                  ],
                  bookingPhotos: [{ type: String }],
                  completionPhotos: [{ type: String }],
            },

            taxName: { type: String, default: null },
            taxIncludedInPrice: { type: Boolean, default: null },
            tax: {
                  type: Number,
                  default: null,
            },

            paymentMethod: {
                  type: String,
                  trim: true,
                  default: null,
            },
            paymentStatus: {
                  type: String,
                  enum: ['paid', 'partial', 'due'],
                  default: null,
            },
            paymentDetails: {
                  amountReceived: { type: Number, default: null },
                  changeGiven: { type: Number, default: null },
                  cashAmount: { type: Number, default: null },
                  cardAmount: { type: Number, default: null },
                  cardholderName: { type: String, trim: true, default: null },
                  cardLastFour: { type: String, trim: true, default: null },
                  accountHolderName: { type: String, trim: true, default: null },
                  bankName: { type: String, trim: true, default: null },
                  accountNumber: { type: String, trim: true, default: null },
                  sortCode: { type: String, trim: true, default: null },
                  accountLastFour: { type: String, trim: true, default: null },
                  transactionReference: { type: String, trim: true, default: null },
                  amountPaid: { type: Number, default: null },
                  dueAmount: { type: Number, default: null },
                  dueDate: { type: Date, default: null },
                  notes: { type: String, trim: true, default: null },
            },
            bankDetails: {
                  accountHolderName: { type: String, trim: true, default: null },
                  bankName: { type: String, trim: true, default: null },
                  accountNumber: { type: String, trim: true, default: null },
                  sortCode: { type: String, trim: true, default: null },
            },
            amountPaid: {
                  type: Number,
                  default: null,
            },
            invoiceNumber: {
                  type: String,
                  trim: true,
                  default: null,
            },
            receiptNumber: {
                  type: String,
                  trim: true,
                  index: true,
                  default: null,
            },
            reprintedAt: {
                  type: Date,
                  default: null,
            },
            draftReference: {
                  type: String,
                  trim: true,
                  default: null,
            },
            isDraft: {
                  type: Boolean,
                  default: false,
                  index: true,
            },
            currency: {
                  type: String,
                  trim: true,
                  uppercase: true,
                  default: null,
            },
            orderDetails: {
                  checkoutMode: { type: String, trim: true, default: null },
                  marketplace: { type: String, trim: true, default: null },
                  orderNumber: { type: String, trim: true, default: null },
                  deliveryFrom: { type: String, trim: true, default: null },
                  deliveryTo: { type: String, trim: true, default: null },
            },
            discountName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            discountPercentage: {
                  type: Number,
                  default: null,
            },
            discountAmount: {
                  type: Number,
                  default: null,
            },
            idImages: {
                  front: {
                        url: { type: String, trim: true, default: null },
                        public_id: { type: String, trim: true, default: null },
                  },
                  back: {
                        url: { type: String, trim: true, default: null },
                        public_id: { type: String, trim: true, default: null },
                  },
                  deleteAfter: { type: Date, default: null },
                  isDeleted: { type: Boolean, default: false },
                  deletedAt: { type: Date, default: null },
            },
            idImageDeleteAfter: {
                  type: Date,
                  default: null,
            },
            tradeInConsentId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Consent',
                  default: null,
            },
            tradeInDetails: {
                  deviceName: { type: String, trim: true, default: null },
                  modelNumber: { type: String, trim: true, default: null },
                  storage: { type: String, trim: true, default: null },
                  color: { type: String, trim: true, default: null },
                  condition: { type: String, trim: true, default: null },
                  batteryHealth: { type: String, trim: true, default: null },
                  blacklistStatus: { type: String, trim: true, default: null },
                  networkLock: { type: String, trim: true, default: null },
                  imei: { type: String, trim: true, default: null },
                  serialNumber: { type: String, trim: true, default: null },
                  buyingPrice: { type: Number, default: 0 },
                  tradeInCredit: { type: Number, default: 0 },
                  grade: { type: String, trim: true, default: null },
                  gradeNote: { type: String, trim: true, default: null },
                  findMyOff: { type: Boolean, default: null },
                  blacklistClear: { type: Boolean, default: null },
                  noFinance: { type: Boolean, default: null },
                  dataWiped: { type: Boolean, default: null },
                  overrideReason: { type: String, trim: true, default: null },
            },
            purchaseItems: [
                  {
                        lineId: { type: String, trim: true },
                        categoryKey: { type: String, trim: true },
                        subType: { type: String, trim: true },
                        masterCatalogueId: { type: String, trim: true },
                        catalogueBarcode: { type: String, trim: true },
                        variantKey: { type: String, trim: true },
                        productSnapshot: { type: Schema.Types.Mixed, default: {} },
                        categoryAttributes: { type: Schema.Types.Mixed, default: {} },
                        quantity: { type: Number, default: 1, min: 1 },
                        unitCost: { type: Number, default: 0, min: 0 },
                        lineTotal: { type: Number, default: 0, min: 0 },
                        marketGuidePrice: { type: Number, default: null },
                        notes: { type: String, trim: true, default: '' },
                        identifiers: [
                              {
                                    imeiNumber: { type: String, trim: true },
                                    serialNumber: { type: String, trim: true },
                                    blacklistStatus: { type: String, trim: true },
                                    activationStatus: { type: String, trim: true },
                                    lockStatus: { type: String, trim: true },
                                    checkMessage: { type: String, trim: true },
                              },
                        ],
                        addToInventory: { type: Boolean, default: true },
                        linkedInventoryId: { type: String, trim: true, default: null },
                  },
            ],
            payoutDetails: {
                  method: {
                        type: String,
                        enum: ['cash', 'bank_transfer', 'split', 'store_credit', 'unpaid'],
                        default: null,
                  },
                  cashAmount: { type: Number, default: null },
                  bankTransferAmount: { type: Number, default: null },
                  storeCreditAmount: { type: Number, default: null },
                  transferStatus: {
                        type: String,
                        enum: ['pending', 'confirmed', 'not_applicable'],
                        default: null,
                  },
                  transferReference: { type: String, trim: true, default: null },
                  payeeName: { type: String, trim: true, default: null },
                  sortCode: { type: String, trim: true, default: null },
                  accountLast4: { type: String, trim: true, default: null },
                  paidAt: { type: Date, default: null },
                  idempotencyKey: { type: String, trim: true, default: null },
            },
            idVerification: {
                  documentType: {
                        type: String,
                        enum: ['driving_licence', 'passport', 'national_id'],
                        default: null,
                  },
                  nameOnId: { type: String, trim: true, default: null },
                  idNumberMasked: { type: String, trim: true, default: null },
                  idNumberLast4: { type: String, trim: true, default: null },
                  expiryDate: { type: String, trim: true, default: null },
                  nameMatchesCustomer: { type: Boolean, default: null },
                  confirmedByStaff: { type: Boolean, default: false },
                  confirmedAt: { type: Date, default: null },
                  hasFrontImage: { type: Boolean, default: false },
                  hasBackImage: { type: Boolean, default: false },
            },
            purchaseTermsSnapshot: {
                  version: { type: String, trim: true, default: null },
                  bullets: { type: [String], default: [] },
                  acceptedAt: { type: Date, default: null },
            },
            idempotencyKey: {
                  type: String,
                  trim: true,
                  sparse: true,
                  index: true,
            },
            invoiceTemplate: {
                  type: String,
                  default: 'default',
                  trim: true,
            },
            scoreReview: {
                  status: {
                        type: String,
                        enum: ['none', 'recorded'],
                        default: 'none',
                  },
                  source: {
                        type: String,
                        trim: true,
                        default: 'Linked Google review',
                  },
                  linkedBy: {
                        type: String,
                        trim: true,
                        default: 'Shopkeeper',
                  },
                  reviewUrl: {
                        type: String,
                        trim: true,
                        default: null,
                  },
                  recordedAt: {
                        type: Date,
                        default: null,
                  },
                  requestSentAt: {
                        type: Date,
                        default: null,
                  },
                  requestCount: {
                        type: Number,
                        default: 0,
                  },
                  lastRecipientEmail: {
                        type: String,
                        trim: true,
                        default: null,
                  },
            },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

export const Invoice = model<IInvoice>('Invoice', invoiceSchema);

invoiceSchema.index({ createdAt: -1 });
invoiceSchema.index({ shopkeeperId: 1, createdAt: -1 });
invoiceSchema.index({ shopkeeperId: 1, shopId: 1, createdAt: -1 });
invoiceSchema.index({ shopkeeperId: 1, customerInfo: 1, createdAt: -1 });
invoiceSchema.index({ shopId: 1, customerInfo: 1, createdAt: -1 });
invoiceSchema.index({ idImageDeleteAfter: 1 });
invoiceSchema.index({ 'idImages.deleteAfter': 1, 'idImages.isDeleted': 1 });
