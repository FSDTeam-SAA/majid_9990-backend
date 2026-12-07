import { Schema, model } from 'mongoose';
import { ICashMovement } from './cashLedger.types';

const cashMovementSchema = new Schema<ICashMovement>(
      {
            shopId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Shop',
                  required: true,
                  index: true,
            },
            shopkeeperId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
                  index: true,
            },
            cashDayId: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashDay',
                  required: true,
                  index: true,
            },
            type: {
                  type: String,
                  enum: [
                        'opening_float',
                        'cash_sale',
                        'cash_refund',
                        'paid_in',
                        'paid_out',
                        'owner_handover',
                        'count_difference',
                  ],
                  required: true,
            },
            amountPence: {
                  type: Number,
                  required: true,
                  validate: {
                        validator: Number.isInteger,
                        message: 'amountPence must be an integer (pence)',
                  },
            },
            reason: {
                  type: String,
                  required: true,
                  trim: true,
            },
            invoiceId: {
                  type: Schema.Types.ObjectId,
                  ref: 'Invoice',
                  default: null,
                  index: true,
            },
            invoiceRef: {
                  type: String,
                  trim: true,
                  default: null,
            },
            handoverId: {
                  type: Schema.Types.ObjectId,
                  ref: 'OwnerHandover',
                  default: null,
                  index: true,
            },
            handoverCode: {
                  type: String,
                  trim: true,
                  default: null,
            },
            repairRequestId: {
                  type: Schema.Types.ObjectId,
                  ref: 'RepairRequest',
                  default: null,
                  index: true,
            },
            isHandoverCancelReturn: {
                  type: Boolean,
                  default: false,
            },
            createdBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
            createdByName: {
                  type: String,
                  required: true,
                  trim: true,
            },
            createdAt: {
                  type: Date,
                  default: Date.now,
                  immutable: true,
                  index: true,
            },
            reversedById: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashMovement',
                  default: null,
            },
            reversesId: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashMovement',
                  default: null,
            },
            idempotencyKey: {
                  type: String,
                  trim: true,
                  sparse: true,
                  unique: true,
            },
      },
      {
            timestamps: false,
            versionKey: false,
      }
);

cashMovementSchema.index({ shopId: 1, createdAt: -1 });
cashMovementSchema.index({ cashDayId: 1, createdAt: 1 });
cashMovementSchema.index({ shopkeeperId: 1, createdAt: -1 });

// Enforce ledger immutability: never delete movements, never mutate financial fields.
// Only linking `reversedById` once when a reversing movement is posted is permitted.
const rejectDelete = function () {
      throw new Error('CashMovement records are immutable and cannot be deleted');
};

cashMovementSchema.pre('deleteOne', rejectDelete);
cashMovementSchema.pre('deleteMany', rejectDelete);
cashMovementSchema.pre('findOneAndDelete', rejectDelete);

const guardUpdate = function (this: any, next: (err?: Error) => void) {
      const update = this.getUpdate() || {};
      const keys = new Set<string>();
      for (const k of Object.keys(update)) {
            if (k.startsWith('$')) {
                  if (update[k] && typeof update[k] === 'object') {
                        Object.keys(update[k]).forEach((subKey) => keys.add(subKey));
                  }
            } else {
                  keys.add(k);
            }
      }
      const forbidden = [...keys].filter((k) => k !== 'reversedById');
      if (forbidden.length > 0) {
            return next(new Error(`CashMovement is append-only; cannot update fields: ${forbidden.join(', ')}`));
      }
      next();
};

cashMovementSchema.pre('updateOne', guardUpdate);
cashMovementSchema.pre('updateMany', guardUpdate);
cashMovementSchema.pre('findOneAndUpdate', guardUpdate);

export const CashMovement = model<ICashMovement>('CashMovement', cashMovementSchema);
