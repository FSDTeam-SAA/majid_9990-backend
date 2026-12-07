import { Schema, model } from 'mongoose';
import { IOwnerHandover } from './cashLedger.types';

const ownerHandoverSchema = new Schema<IOwnerHandover>(
      {
            handoverCode: {
                  type: String,
                  required: true,
                  trim: true,
                  index: true,
            },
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
                  default: null,
            },
            movementId: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashMovement',
                  default: null,
            },
            amountPence: {
                  type: Number,
                  required: true,
                  min: 1,
                  validate: {
                        validator: Number.isInteger,
                        message: 'amountPence must be an integer',
                  },
            },
            source: {
                  type: String,
                  enum: ['close', 'midday'],
                  required: true,
            },
            status: {
                  type: String,
                  enum: ['held', 'handed_over', 'verified', 'banked', 'cancelled'],
                  default: 'held',
                  required: true,
                  index: true,
            },
            queried: {
                  type: Boolean,
                  default: false,
            },
            queryReason: {
                  type: String,
                  trim: true,
                  default: null,
            },
            queriedAt: {
                  type: Date,
                  default: null,
            },
            queriedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            queriedByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            heldByStaffId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
            heldByStaffName: {
                  type: String,
                  required: true,
                  trim: true,
            },
            heldConfirmCredential: {
                  type: String,
                  enum: ['pin', 'password', null],
                  default: null,
            },
            handedOverBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            handedOverByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            handedTo: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            handedToName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            handedOverAt: {
                  type: Date,
                  default: null,
            },
            verifiedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            verifiedByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            verifiedAt: {
                  type: Date,
                  default: null,
            },
            verifyMethod: {
                  type: String,
                  enum: ['verify_now', 'later_app', 'later_web', null],
                  default: null,
            },
            verifyCredential: {
                  type: String,
                  enum: ['pin', 'password', null],
                  default: null,
            },
            bankedAt: {
                  type: Date,
                  default: null,
            },
            bankedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            bankedByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            bankReference: {
                  type: String,
                  trim: true,
                  default: null,
            },
            bankedAmountPence: {
                  type: Number,
                  default: null,
            },
            bankDifferencePence: {
                  type: Number,
                  default: null,
            },
            bankDifferenceNote: {
                  type: String,
                  trim: true,
                  default: null,
            },
            cancelledAt: {
                  type: Date,
                  default: null,
            },
            cancelledBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            cancelledByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            cancelReason: {
                  type: String,
                  trim: true,
                  default: null,
            },
            cancelReturnMovementId: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashMovement',
                  default: null,
            },
            lastStatusChangedAt: {
                  type: Date,
                  required: true,
                  default: Date.now,
            },
            undoSnapshot: {
                  type: Schema.Types.Mixed,
                  default: null,
            },
            reminder2hSentAt: {
                  type: Date,
                  default: null,
            },
            nextOpenReminderSentAt: {
                  type: Date,
                  default: null,
            },
            note: {
                  type: String,
                  trim: true,
                  default: null,
            },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

ownerHandoverSchema.index({ shopkeeperId: 1, handoverCode: 1 }, { unique: true });
ownerHandoverSchema.index({ shopId: 1, status: 1, createdAt: -1 });
ownerHandoverSchema.index({ status: 1, handedOverAt: 1 });

export const OwnerHandover = model<IOwnerHandover>('OwnerHandover', ownerHandoverSchema);
