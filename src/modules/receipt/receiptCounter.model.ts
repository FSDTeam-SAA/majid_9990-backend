import crypto from 'crypto';
import { Schema, model } from 'mongoose';

export interface IReceiptCounter {
      scopeKey: string;
      prefix: string;
      seq: number;
}

const receiptCounterSchema = new Schema<IReceiptCounter>(
      {
            scopeKey: { type: String, required: true, trim: true },
            prefix: { type: String, required: true, trim: true },
            seq: { type: Number, required: true, default: 0 },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

receiptCounterSchema.index({ scopeKey: 1, prefix: 1 }, { unique: true });

export const ReceiptCounter = model<IReceiptCounter>('ReceiptCounter', receiptCounterSchema);

const TRACKING_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a 4-character booking tracking code from the unambiguous alphabet
 * (excludes 0, O, 1, I, L).
 */
export function generateTrackingCode(length = 4): string {
      let code = '';
      for (let i = 0; i < length; i++) {
            code += TRACKING_ALPHABET[crypto.randomInt(0, TRACKING_ALPHABET.length)];
      }
      return code;
}

function formatYyyymmdd(date: Date): string {
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, '0');
      const d = String(date.getUTCDate()).padStart(2, '0');
      return `${y}${m}${d}`;
}

function normalizeScopeKey(shopId?: string | null, shopkeeperId?: string | null): string {
      const s = String(shopId || '').trim();
      if (s) return `shop:${s}`;
      const k = String(shopkeeperId || '').trim();
      if (k) return `keeper:${k}`;
      return 'global';
}

async function incrementCounter(scopeKey: string, prefix: string): Promise<number> {
      const doc = await ReceiptCounter.findOneAndUpdate(
            { scopeKey, prefix },
            { $inc: { seq: 1 } },
            { new: true, upsert: true, setDefaultsOnInsert: true }
      ).lean();
      return doc?.seq || 1;
}

/**
 * Generates a never-reused per-shop sale receipt number: INV-YYYYMMDD-nnnnnn
 */
export async function nextSaleReceiptNumber(params: {
      shopId?: string | null;
      shopkeeperId?: string | null;
      date?: Date;
}): Promise<string> {
      const scopeKey = normalizeScopeKey(params.shopId, params.shopkeeperId);
      const yyyymmdd = formatYyyymmdd(params.date ?? new Date());
      const seq = await incrementCounter(scopeKey, `INV-${yyyymmdd}`);
      return `INV-${yyyymmdd}-${String(seq).padStart(6, '0')}`;
}

/**
 * Generates a never-reused per-shop repair booking receipt number: BK-YYYYMMDD-nnnn
 */
export async function nextBookingReceiptNumber(params: {
      shopId?: string | null;
      shopkeeperId?: string | null;
      date?: Date;
}): Promise<string> {
      const scopeKey = normalizeScopeKey(params.shopId, params.shopkeeperId);
      const yyyymmdd = formatYyyymmdd(params.date ?? new Date());
      const seq = await incrementCounter(scopeKey, `BK-${yyyymmdd}`);
      return `BK-${yyyymmdd}-${String(seq).padStart(4, '0')}`;
}

/**
 * Generates a never-reused per-shop repair job number: RP-nnnn
 */
export async function nextRepairJobNumber(params: {
      shopId?: string | null;
      shopkeeperId?: string | null;
}): Promise<string> {
      const scopeKey = normalizeScopeKey(params.shopId, params.shopkeeperId);
      const seq = await incrementCounter(scopeKey, 'RP');
      return `RP-${String(seq).padStart(4, '0')}`;
}
