export type ReceiptType = 'sale' | 'booking';

export type ReceiptStampKind =
      | 'PAID IN FULL'
      | 'ALREADY PAID'
      | 'OWES'
      | 'PAID TO CUSTOMER'
      | 'TO PAY AT COLLECTION';

export interface ReceiptShopInfo {
      legalName: string;
      shortCode?: string;
      addressLine1?: string;
      town?: string;
      county?: string;
      postcode?: string;
      fullAddress?: string;
      phone?: string;
      website?: string;
      vatNo?: string;
      companyNo?: string;
      logoUrl?: string;
      currencySymbol?: string;
}

export interface ReceiptCustomerInfo {
      name: string;
      phone?: string;
      idType?: string;
      idLast4?: string;
}

export interface ReceiptSoldLine {
      name: string;
      variant?: string;
      imei?: string;
      serial?: string;
      upc?: string;
      warrantyText?: string;
      qty: number;
      unitPriceP: number;
      discountPct?: number;
      lineDiscountP?: number;
      isVatMargin?: boolean;
}

export interface ReceiptTradeInChecks {
      findMyOff: boolean;
      blacklistClear: boolean;
      noFinance: boolean;
      dataWiped: boolean;
      overrideReason?: string;
}

export interface ReceiptTradeInBlock {
      model: string;
      storage?: string;
      colour?: string;
      imei?: string;
      serial?: string;
      grade?: 'A' | 'B' | 'C' | 'Faulty' | string;
      gradeNote?: string;
      batteryPct?: number | string;
      checks: ReceiptTradeInChecks;
      valueP: number;
}

export interface ReceiptRepairJobBlock {
      jobNo: string;
      device: string;
      imeiOrSerial?: string;
      serialType?: 'imei' | 'serial' | 'both' | string;
      bookedAt?: Date | string;
      readyBy?: Date | string;
      handedIn: boolean;
      handedInAt?: Date | string;
      broughtInAt?: Date | string;
      conditionNote?: string;
      passcodeGiven?: boolean;
      findMyOn?: boolean;
      itemsLeft?: string;
      fault: string;
      workDone?: string;
      technician?: string;
      warrantyText?: string;
      quoteP: number;
      chargeP?: number;
}

export interface ReceiptPaymentRecord {
      takenAt: Date | string;
      method: 'cash' | 'card' | 'bank_transfer' | 'pay_later' | string;
      amountP: number;
      cashReceivedP?: number;
      cardLast4?: string;
      cardBrand?: string;
      entry?: 'contactless' | 'chip' | string;
      isDeposit?: boolean;
      isPayout?: boolean;
      isToday?: boolean;
}

export interface ReceiptPayoutRecord {
      method: 'cash' | 'bank_transfer' | string;
      payeeName?: string;
      sortCode?: string;
      accountLast4?: string;
      reference?: string;
      amountP: number;
      paidAt?: Date | string;
}

export interface UnifiedReceiptInput {
      receiptType: ReceiptType;
      receiptNumber: string;
      issuedAt: Date | string;
      servedBy: string;
      reprintedAt?: Date | string | null;
      shop: ReceiptShopInfo;
      customer: ReceiptCustomerInfo;
      soldLines?: ReceiptSoldLine[];
      repairs?: ReceiptRepairJobBlock[];
      tradeIns?: ReceiptTradeInBlock[];
      billDiscountP?: number;
      payments?: ReceiptPaymentRecord[];
      payout?: ReceiptPayoutRecord | null;
      trackingCode?: string;
      trackingUrl?: string;
      showVatBreakdown?: boolean;
}

export interface ReceiptTotals {
      itemsP: number;
      repairsP: number;
      discountP: number;
      tradeInP: number;
      prepaidP: number;
      paidTodayP: number;
      netP: number;
      remainingDueP: number;
      changeGivenP: number;
      payoutP: number;
      bottomLineLabel: string;
      bottomLineAmountP: number;
      subLineText: string;
      stampKind: ReceiptStampKind;
      stampText: string;
      stampSubText: string;
      stampDashed: boolean;
}

export interface ComputedUnifiedReceipt extends UnifiedReceiptInput {
      totals: ReceiptTotals;
}
