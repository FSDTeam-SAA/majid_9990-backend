import { Types } from 'mongoose';

export type CashMovementType =
      | 'opening_float'
      | 'cash_sale'
      | 'cash_refund'
      | 'paid_in'
      | 'paid_out'
      | 'owner_handover'
      | 'count_difference';

export type CashDayStatus = 'open' | 'closed';

export type HandoverSource = 'close' | 'midday';

export type HandoverStatus = 'held' | 'handed_over' | 'verified' | 'banked' | 'cancelled';

export type VerifyMethod = 'verify_now' | 'later_app' | 'later_web';

export type CredentialType = 'pin' | 'password';

export interface ICashDay {
      _id?: Types.ObjectId;
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      status: CashDayStatus;
      autoOpened?: boolean;
      openedAt: Date;
      openedBy: Types.ObjectId;
      openedByName: string;
      openingCountedPence: number;
      previousFloatKeptPence?: number | null;
      openingDifferencePence: number;
      openingDifferenceReason?: string | null;
      openingDenominations?: Record<string, number> | null;
      closedAt?: Date | null;
      closedBy?: Types.ObjectId | null;
      closedByName?: string | null;
      expectedAtClosePence?: number | null;
      countedAtClosePence?: number | null;
      closeDenominations?: Record<string, number> | null;
      differencePence?: number | null;
      differenceReason?: string | null;
      floatKeptPence?: number | null;
      handoverId?: Types.ObjectId | null;
      reopenedAt?: Date | null;
      reopenedBy?: Types.ObjectId | null;
      reopenedByName?: string | null;
      reopenReason?: string | null;
      createdAt?: Date;
      updatedAt?: Date;
}

export interface ICashMovement {
      _id?: Types.ObjectId;
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      cashDayId: Types.ObjectId;
      type: CashMovementType;
      amountPence: number;
      reason: string;
      invoiceId?: Types.ObjectId | null;
      invoiceRef?: string | null;
      handoverId?: Types.ObjectId | null;
      handoverCode?: string | null;
      repairRequestId?: Types.ObjectId | null;
      isHandoverCancelReturn?: boolean;
      createdBy: Types.ObjectId;
      createdByName: string;
      createdAt: Date;
      reversedById?: Types.ObjectId | null;
      reversesId?: Types.ObjectId | null;
      idempotencyKey?: string | null;
}

export interface IHandoverUndoSnapshot {
      status: HandoverStatus;
      queried?: boolean;
      queryReason?: string | null;
      queriedAt?: Date | null;
      queriedBy?: Types.ObjectId | null;
      queriedByName?: string | null;
      handedOverBy?: Types.ObjectId | null;
      handedOverByName?: string | null;
      handedTo?: Types.ObjectId | null;
      handedToName?: string | null;
      handedOverAt?: Date | null;
      verifiedBy?: Types.ObjectId | null;
      verifiedByName?: string | null;
      verifiedAt?: Date | null;
      verifyMethod?: VerifyMethod | null;
      verifyCredential?: CredentialType | null;
      bankedAt?: Date | null;
      bankedBy?: Types.ObjectId | null;
      bankedByName?: string | null;
      bankReference?: string | null;
      bankedAmountPence?: number | null;
      bankDifferencePence?: number | null;
      bankDifferenceNote?: string | null;
      cancelledAt?: Date | null;
      cancelledBy?: Types.ObjectId | null;
      cancelledByName?: string | null;
      cancelReason?: string | null;
      cancelReturnMovementId?: Types.ObjectId | null;
}

export interface IOwnerHandover {
      _id?: Types.ObjectId;
      handoverCode: string;
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      cashDayId?: Types.ObjectId | null;
      movementId?: Types.ObjectId | null;
      amountPence: number;
      source: HandoverSource;
      status: HandoverStatus;
      queried?: boolean;
      queryReason?: string | null;
      queriedAt?: Date | null;
      queriedBy?: Types.ObjectId | null;
      queriedByName?: string | null;
      heldByStaffId: Types.ObjectId;
      heldByStaffName: string;
      heldConfirmCredential?: CredentialType | null;
      handedOverBy?: Types.ObjectId | null;
      handedOverByName?: string | null;
      handedTo?: Types.ObjectId | null;
      handedToName?: string | null;
      handedOverAt?: Date | null;
      verifiedBy?: Types.ObjectId | null;
      verifiedByName?: string | null;
      verifiedAt?: Date | null;
      verifyMethod?: VerifyMethod | null;
      verifyCredential?: CredentialType | null;
      bankedAt?: Date | null;
      bankedBy?: Types.ObjectId | null;
      bankedByName?: string | null;
      bankReference?: string | null;
      bankedAmountPence?: number | null;
      bankDifferencePence?: number | null;
      bankDifferenceNote?: string | null;
      cancelledAt?: Date | null;
      cancelledBy?: Types.ObjectId | null;
      cancelledByName?: string | null;
      cancelReason?: string | null;
      cancelReturnMovementId?: Types.ObjectId | null;
      lastStatusChangedAt: Date;
      undoSnapshot?: IHandoverUndoSnapshot | null;
      reminder2hSentAt?: Date | null;
      nextOpenReminderSentAt?: Date | null;
      note?: string | null;
      createdAt?: Date;
      updatedAt?: Date;
}

export interface ICashAuditLog {
      _id?: Types.ObjectId;
      shopId: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      cashDayId?: Types.ObjectId | null;
      handoverId?: Types.ObjectId | null;
      movementId?: Types.ObjectId | null;
      action: string;
      actorId: Types.ObjectId;
      actorName: string;
      actorRole: string;
      targetUserId?: Types.ObjectId | null;
      targetUserName?: string | null;
      amountPence?: number | null;
      details: Record<string, unknown>;
      createdAt?: Date;
}

export interface ICashActorContext {
      shopkeeperId: Types.ObjectId;
      actorId: Types.ObjectId;
      actorName: string;
      role: string;
      jobRole: string;
      isOwnerOrManager: boolean;
      isStaffNonManager: boolean;
      assignedShopId?: Types.ObjectId | null;
}
