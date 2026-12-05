export interface ZonedDateParts {
      year: number;
      month: number;
      day: number;
      hour: number;
      minute: number;
      second: number;
      weekdayIndex: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
      weekdayLong: string;
      weekdayShort: string;
      monthLong: string;
      monthShort: string;
      dateKey: string; // YYYY-MM-DD
      monthKey: string; // YYYY-MM
}

const WEEKDAY_MAP: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

export const resolveValidTimezone = (tz?: string): string => {
      const candidate = String(tz || 'Europe/London').trim() || 'Europe/London';
      try {
            Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
            return candidate;
      } catch {
            return 'Europe/London';
      }
};

export const getZonedDateParts = (date: Date, timeZone?: string): ZonedDateParts => {
      const tz = resolveValidTimezone(timeZone);
      const formatter = new Intl.DateTimeFormat('en-GB', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            weekday: 'short',
            hour12: false,
      });

      const parts = formatter.formatToParts(date);
      const getVal = (type: string) => parts.find((p) => p.type === type)?.value || '';
      const year = Number(getVal('year'));
      const month = Number(getVal('month'));
      const day = Number(getVal('day'));
      const rawHour = Number(getVal('hour'));
      const hour = rawHour === 24 ? 0 : rawHour;
      const minute = Number(getVal('minute'));
      const second = Number(getVal('second'));
      const weekdayShort = getVal('weekday');
      const weekdayIndex = WEEKDAY_MAP[weekdayShort] ?? 0;

      const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
      const weekdayLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(utcNoon);
      const monthLong = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' }).format(utcNoon);
      const monthShort = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(utcNoon);

      return {
            year,
            month,
            day,
            hour,
            minute,
            second,
            weekdayIndex,
            weekdayLong,
            weekdayShort,
            monthLong,
            monthShort,
            dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
            monthKey: `${year}-${pad2(month)}`,
      };
};

/**
 * Converts a local wall-clock date/time in `timeZone` into a UTC Date.
 */
export const zonedWallClockToUtc = (
      year: number,
      month: number,
      day: number,
      hour: number,
      minute: number,
      second: number,
      ms: number,
      timeZone?: string
): Date => {
      const tz = resolveValidTimezone(timeZone);
      const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second, ms);
      const zoned = getZonedDateParts(new Date(utcGuess), tz);
      const asUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, zoned.second, ms);
      const offsetMs = asUtc - utcGuess;
      return new Date(utcGuess - offsetMs);
};

export const getZonedDayBoundsUtc = (dateKey: string, timeZone?: string): { startUtc: Date; endUtc: Date } => {
      const [y, m, d] = dateKey.split('-').map(Number);
      const startUtc = zonedWallClockToUtc(y, m, d, 0, 0, 0, 0, timeZone);
      const endUtc = zonedWallClockToUtc(y, m, d, 23, 59, 59, 999, timeZone);
      return { startUtc, endUtc };
};

export const shiftDateKey = (dateKey: string, deltaDays: number): string => {
      const [y, m, d] = dateKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
      return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
};

export const diffDateKeysDays = (fromKey: string, toKey: string): number => {
      const [y1, m1, d1] = fromKey.split('-').map(Number);
      const [y2, m2, d2] = toKey.split('-').map(Number);
      const t1 = Date.UTC(y1, m1 - 1, d1);
      const t2 = Date.UTC(y2, m2 - 1, d2);
      return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
};

export const getDaysInMonth = (year: number, month: number): number => {
      return new Date(Date.UTC(year, month, 0)).getUTCDate();
};

export const formatDateKeyHuman = (dateKey: string, includeYear = false): string => {
      const [y, m, d] = dateKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      return dt.toLocaleDateString('en-GB', {
            timeZone: 'UTC',
            day: 'numeric',
            month: 'short',
            ...(includeYear ? { year: 'numeric' } : {}),
      });
};

export const formatDateKeyLong = (dateKey: string): string => {
      const [y, m, d] = dateKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      return dt.toLocaleDateString('en-GB', {
            timeZone: 'UTC',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
      });
};

export const getCurrencySymbol = (currency = 'GBP'): string => {
      const upper = String(currency || 'GBP').toUpperCase();
      if (upper === 'GBP') return '£';
      if (upper === 'EUR') return '€';
      if (upper === 'USD') return '$';
      return `${upper} `;
};

export const formatMoney = (amount: number, currency = 'GBP', decimals = 2): string => {
      const sym = getCurrencySymbol(currency);
      const num = Number(amount || 0);
      const absStr = Math.abs(num).toLocaleString('en-GB', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
      });
      return num < 0 ? `−${sym}${absStr}` : `${sym}${absStr}`;
};

export const formatCompactMoney = (amount: number, currency = 'GBP'): string => {
      const sym = getCurrencySymbol(currency);
      const num = Number(amount || 0);
      if (Math.abs(num) >= 1000) {
            return `${sym}${(num / 1000).toFixed(1)}k`;
      }
      return `${sym}${Math.round(num)}`;
};

export const escapeHtml = (value: unknown): string =>
      String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
