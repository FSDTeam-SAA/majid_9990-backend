import { Schema, model } from 'mongoose';
import { ICashDay } from './cashLedger.types';

const cashDaySchema = new Schema<ICashDay>(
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
            status: {
                  type: String,
                  enum: ['open', 'closed'],
                  default: 'open',
                  required: true,
            },
            autoOpened: {
                  type: Boolean,
                  default: false,
            },
            openedAt: {
                  type: Date,
                  required: true,
                  default: Date.now,
            },
            openedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
            openedByName: {
                  type: String,
                  required: true,
                  trim: true,
            },
            openingCountedPence: {
                  type: Number,
                  required: true,
                  min: 0,
                  validate: {
                        validator: Number.isInteger,
                        message: 'openingCountedPence must be an integer',
                  },
            },
            previousFloatKeptPence: {
                  type: Number,
                  default: null,
            },
            openingDifferencePence: {
                  type: Number,
                  default: 0,
            },
            openingDifferenceReason: {
                  type: String,
                  trim: true,
                  default: null,
            },
            openingDenominations: {
                  type: Schema.Types.Mixed,
                  default: null,
            },
            closedAt: {
                  type: Date,
                  default: null,
            },
            closedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            closedByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            expectedAtClosePence: {
                  type: Number,
                  default: null,
            },
            countedAtClosePence: {
                  type: Number,
                  default: null,
            },
            closeDenominations: {
                  type: Schema.Types.Mixed,
                  default: null,
            },
            differencePence: {
                  type: Number,
                  default: null,
            },
            differenceReason: {
                  type: String,
                  trim: true,
                  default: null,
            },
            floatKeptPence: {
                  type: Number,
                  default: null,
            },
            handoverId: {
                  type: Schema.Types.ObjectId,
                  ref: 'OwnerHandover',
                  default: null,
            },
            reopenedAt: {
                  type: Date,
                  default: null,
            },
            reopenedBy: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            reopenedByName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            reopenReason: {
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

cashDaySchema.index(
      { shopId: 1, status: 1 },
      {
            unique: true,
            partialFilterExpression: { status: 'open' },
      }
);
cashDaySchema.index({ shopId: 1, openedAt: -1 });
cashDaySchema.index({ shopkeeperId: 1, openedAt: -1 });

export const CashDay = model<ICashDay>('CashDay', cashDaySchema);
