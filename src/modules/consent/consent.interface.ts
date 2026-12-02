import { Types } from 'mongoose';

export type ConsentStatus = 'pending' | 'customer_accepted' | 'verified' | 'approved' | 'declined' | 'expired';
export type ConsentChannel = 'email' | 'sms' | 'both' | 'copy';

export interface IConsentTermsSnapshot {
      quickTermsUrl?: string;
      fullTermsUrl?: string;
      termsVersion?: string;
      bullets?: string[];
      privacyNoticeSummary?: string;
      confirmAge18?: boolean;
      confirmOwnership?: boolean;
      confirmTermsAgreed?: boolean;
}

export interface IConsentLineItemSummary {
      name: string;
      variantSummary?: string;
      condition?: string;
      maskedIdentifier?: string;
      quantity: number;
      unitCost: number;
      lineTotal: number;
}

export interface IConsent {
      _id?: Types.ObjectId;
      shopkeeperId: Types.ObjectId;
      shopId?: Types.ObjectId | null;
      customerId?: Types.ObjectId | null;
      draftInvoiceId?: Types.ObjectId | null;
      reference: string;
      codeHash: string;
      codeSalt: string;
      revealCodeEnc?: string;
      secureToken: string;
      customerName: string;
      customerEmail?: string;
      customerPhone?: string;
      itemName: string;
      lineItemsSummary?: IConsentLineItemSummary[];
      agreedValue: number;
      currency?: string;
      paymentMethod: string;
      channel: ConsentChannel;
      deliveryStatus?: {
            email?: 'sent' | 'failed' | 'skipped';
            sms?: 'queued' | 'sent' | 'failed' | 'skipped';
      };
      status: ConsentStatus;
      verificationAttempts: number;
      expiresAt: Date;
      lastSentAt?: Date | null;
      resendCooldownUntil?: Date | null;
      customerAcceptedAt?: Date | null;
      verifiedAt?: Date | null;
      approvedAt?: Date | null;
      declinedAt?: Date | null;
      termsVersion: string;
      termsSnapshot?: IConsentTermsSnapshot;
      deviceMetadata?: string;
      idImageDeleteAfter?: Date | null;
      createdAt?: Date;
      updatedAt?: Date;
}

export interface ICreateConsentPayload {
      shopkeeperId?: string;
      shopId?: string;
      customerId?: string;
      draftInvoiceId?: string;
      customerName: string;
      customerEmail?: string;
      customerPhone?: string;
      itemName: string;
      lineItemsSummary?: IConsentLineItemSummary[];
      agreedValue: number;
      currency?: string;
      paymentMethod: string;
      channel?: ConsentChannel;
      sendEmailNow?: boolean;
      termsVersion?: string;
}

export interface IVerifyConsentPayload {
      code: string;
      secureToken?: string;
      draftInvoiceId?: string;
      agreedValue?: number;
      termsVersion?: string;
}

export interface IApproveConsentPayload {
      secureToken?: string;
      confirmAge18: boolean;
      confirmOwnership: boolean;
      confirmTermsAgreed: boolean;
      deviceMetadata?: string;
}
