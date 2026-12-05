import { model, Schema } from 'mongoose';
import { IPurchaseOrder, IPurchaseOrderItem } from './purchaseOrder.interface';

const purchaseOrderItemSchema = new Schema<IPurchaseOrderItem>(
      {
            inventoryId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Inventory',
                  default: null,
            },
            sku: {
                  type: String,
                  trim: true,
                  default: '',
            },
            itemName: {
                  type: String,
                  required: true,
                  trim: true,
            },
            currentStock: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            orderQuantity: {
                  type: Number,
                  required: true,
                  min: 1,
            },
            receivedQuantity: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            unitCost: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            packSize: {
                  type: Number,
                  default: 1,
                  min: 1,
            },
      },
      { _id: false }
);

const purchaseOrderSchema = new Schema<IPurchaseOrder>(
      {
            poNumber: {
                  type: String,
                  required: true,
                  unique: true,
                  trim: true,
            },
            shopkeeperId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
                  index: true,
            },
            shopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  required: true,
                  index: true,
            },
            supplierId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Supplier',
                  default: null,
            },
            supplierName: {
                  type: String,
                  trim: true,
                  default: '',
            },
            supplierEmail: {
                  type: String,
                  trim: true,
                  lowercase: true,
                  default: '',
            },
            supplierPhone: {
                  type: String,
                  trim: true,
                  default: '',
            },
            items: {
                  type: [purchaseOrderItemSchema],
                  required: true,
                  validate: [(val: IPurchaseOrderItem[]) => Array.isArray(val) && val.length > 0, 'At least one item is required'],
            },
            notes: {
                  type: String,
                  trim: true,
                  default: '',
            },
            currency: {
                  type: String,
                  uppercase: true,
                  default: 'GBP',
            },
            subtotal: {
                  type: Number,
                  default: 0,
                  min: 0,
            },
            status: {
                  type: String,
                  enum: ['draft', 'sent', 'partial', 'received', 'cancelled'],
                  default: 'draft',
                  index: true,
            },
            sentVia: {
                  type: String,
                  enum: ['email', 'whatsapp', 'pdf', null],
                  default: null,
            },
            sentAt: {
                  type: Date,
                  default: null,
            },
            expectedDeliveryDate: {
                  type: Date,
                  default: null,
            },
            receivedAt: {
                  type: Date,
                  default: null,
            },
            createdBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

purchaseOrderSchema.index({ shopId: 1, status: 1, createdAt: -1 });
purchaseOrderSchema.index({ shopkeeperId: 1, createdAt: -1 });

export const PurchaseOrder = model<IPurchaseOrder>('PurchaseOrder', purchaseOrderSchema);
