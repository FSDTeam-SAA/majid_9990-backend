import { Schema, model } from 'mongoose';
import { ICashAuditLog } from './cashLedger.types';

const cashAuditLogSchema = new Schema<ICashAuditLog>(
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
                  default: null,
            },
            handoverId: {
                  type: Schema.Types.ObjectId,
                  ref: 'OwnerHandover',
                  default: null,
                  index: true,
            },
            movementId: {
                  type: Schema.Types.ObjectId,
                  ref: 'CashMovement',
                  default: null,
            },
            action: {
                  type: String,
                  required: true,
                  trim: true,
            },
            actorId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  required: true,
            },
            actorName: {
                  type: String,
                  required: true,
                  trim: true,
            },
            actorRole: {
                  type: String,
                  required: true,
                  trim: true,
            },
            targetUserId: {
                  type: Schema.Types.ObjectId,
                  ref: 'User',
                  default: null,
            },
            targetUserName: {
                  type: String,
                  trim: true,
                  default: null,
            },
            amountPence: {
                  type: Number,
                  default: null,
            },
            details: {
                  type: Schema.Types.Mixed,
                  default: {},
            },
      },
      {
            timestamps: { createdAt: true, updatedAt: false },
            versionKey: false,
      }
);

cashAuditLogSchema.index({ shopId: 1, createdAt: -1 });
cashAuditLogSchema.index({ shopkeeperId: 1, createdAt: -1 });

export const CashAuditLog = model<ICashAuditLog>('CashAuditLog', cashAuditLogSchema);
