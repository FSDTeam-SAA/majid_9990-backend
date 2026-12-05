import axios from 'axios';
import { Types } from 'mongoose';
import { CalendarEvent, ICalendarEvent, ShopEventSetting } from './reportEmails.models';
import { diffDateKeysDays, getZonedDateParts, shiftDateKey } from './timezone.utils';

const pad2 = (n: number) => String(n).padStart(2, '0');
const toDateKey = (y: number, m: number, d: number) => `${y}-${pad2(m)}-${pad2(d)}`;

/**
 * Anonymous Gregorian Easter Sunday algorithm.
 */
const getEasterSunday = (year: number): string => {
      const a = year % 19;
      const b = Math.floor(year / 100);
      const c = year % 100;
      const d = Math.floor(b / 4);
      const e = b % 4;
      const f = Math.floor((b + 8) / 25);
      const g = Math.floor((b - f + 1) / 3);
      const h = (19 * a + b - d - g + 15) % 30;
      const i = Math.floor(c / 4);
      const k = c % 4;
      const l = (32 + 2 * e + 2 * i - h - k) % 7;
      const m = Math.floor((a + 11 * h + 22 * l) / 451);
      const month = Math.floor((h + l - 7 * m + 114) / 31);
      const day = ((h + l - 7 * m + 114) % 31) + 1;
      return toDateKey(year, month, day);
};

const getNthWeekdayOfMonth = (year: number, month: number, targetWeekday: number, nth: number): string => {
      const first = new Date(Date.UTC(year, month - 1, 1, 12, 0, 0));
      const firstWd = first.getUTCDay();
      const offset = (targetWeekday - firstWd + 7) % 7;
      const day = 1 + offset + (nth - 1) * 7;
      return toDateKey(year, month, day);
};

const getLastWeekdayBefore = (dateKey: string, targetWeekday: number): string => {
      const [y, m, d] = dateKey.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      for (let i = 1; i <= 7; i++) {
            const prev = new Date(dt.getTime() - i * 24 * 60 * 60 * 1000);
            if (prev.getUTCDay() === targetWeekday) {
                  return toDateKey(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate());
            }
      }
      return shiftDateKey(dateKey, -1);
};

export const buildComputedEventsForYear = (year: number, country = 'GB'): Array<Omit<ICalendarEvent, '_id'>> => {
      const upperCountry = country.toUpperCase();
      const easter = getEasterSunday(year);
      const motheringSunday = shiftDateKey(easter, -21);
      const fathersDay = getNthWeekdayOfMonth(year, 6, 0, 3); // 3rd Sunday of June
      const fourthThursdayNov = getNthWeekdayOfMonth(year, 11, 4, 4);
      const blackFriday = shiftDateKey(fourthThursdayNov, 1);
      const cyberMonday = shiftDateKey(blackFriday, 3);
      const superSaturday = getLastWeekdayBefore(toDateKey(year, 12, 25), 6);

      const events: Array<Omit<ICalendarEvent, '_id'>> = [
            {
                  name: "Valentine's Day",
                  slug: 'valentines-day',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 2, 14),
                  endDate: toDateKey(year, 2, 14),
                  windowBeforeDays: 10,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: "Mother's Day",
                  slug: 'mothers-day',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: upperCountry === 'GB' ? motheringSunday : getNthWeekdayOfMonth(year, 5, 0, 2),
                  endDate: upperCountry === 'GB' ? motheringSunday : getNthWeekdayOfMonth(year, 5, 0, 2),
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: "Father's Day",
                  slug: 'fathers-day',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: fathersDay,
                  endDate: fathersDay,
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Back to school',
                  slug: 'back-to-school',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 8, 25),
                  endDate: toDateKey(year, 9, 5),
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'New iPhone launch',
                  slug: 'new-iphone-launch',
                  type: 'product_launch',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 9, 18),
                  endDate: toDateKey(year, 9, 25),
                  windowBeforeDays: 14,
                  confidence: 'expected',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Black Friday',
                  slug: 'black-friday',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: blackFriday,
                  endDate: blackFriday,
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Cyber Monday',
                  slug: 'cyber-monday',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: cyberMonday,
                  endDate: cyberMonday,
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'School holidays start',
                  slug: 'christmas-school-holidays',
                  type: 'school',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 12, 18),
                  endDate: toDateKey(year + 1, 1, 3),
                  windowBeforeDays: 7,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Super Saturday',
                  slug: 'super-saturday',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: superSaturday,
                  endDate: superSaturday,
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Christmas Day',
                  slug: 'christmas-day',
                  type: 'public_holiday',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 12, 25),
                  endDate: toDateKey(year, 12, 25),
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
            {
                  name: 'Boxing Day sales',
                  slug: 'boxing-day-sales',
                  type: 'retail',
                  country: upperCountry,
                  region: null,
                  startDate: toDateKey(year, 12, 26),
                  endDate: toDateKey(year, 12, 28),
                  windowBeforeDays: 14,
                  confidence: 'confirmed',
                  source: 'computed',
                  year,
            },
      ];

      // Baseline religious festival table (2025-2028) with Islamic dates marked 'expected' (±1 day moon sighting)
      const religiousDates: Record<number, Array<{ name: string; slug: string; start: string; end: string; confidence: 'confirmed' | 'expected' }>> = {
            2025: [
                  { name: 'Chinese New Year', slug: 'chinese-new-year', start: '2025-01-29', end: '2025-01-29', confidence: 'confirmed' },
                  { name: 'Eid al-Fitr', slug: 'eid-al-fitr', start: '2025-03-31', end: '2025-04-01', confidence: 'expected' },
                  { name: 'Eid al-Adha', slug: 'eid-al-adha', start: '2025-06-06', end: '2025-06-07', confidence: 'expected' },
                  { name: 'Diwali', slug: 'diwali', start: '2025-10-20', end: '2025-10-21', confidence: 'confirmed' },
            ],
            2026: [
                  { name: 'Chinese New Year', slug: 'chinese-new-year', start: '2026-02-17', end: '2026-02-17', confidence: 'confirmed' },
                  { name: 'Eid al-Fitr', slug: 'eid-al-fitr', start: '2026-03-20', end: '2026-03-21', confidence: 'expected' },
                  { name: 'Eid al-Adha', slug: 'eid-al-adha', start: '2026-05-27', end: '2026-05-28', confidence: 'expected' },
                  { name: 'Diwali', slug: 'diwali', start: '2026-11-08', end: '2026-11-09', confidence: 'confirmed' },
            ],
            2027: [
                  { name: 'Chinese New Year', slug: 'chinese-new-year', start: '2027-02-06', end: '2027-02-06', confidence: 'confirmed' },
                  { name: 'Eid al-Fitr', slug: 'eid-al-fitr', start: '2027-03-10', end: '2027-03-11', confidence: 'expected' },
                  { name: 'Eid al-Adha', slug: 'eid-al-adha', start: '2027-05-17', end: '2027-05-18', confidence: 'expected' },
                  { name: 'Diwali', slug: 'diwali', start: '2027-10-29', end: '2027-10-30', confidence: 'confirmed' },
            ],
            2028: [
                  { name: 'Chinese New Year', slug: 'chinese-new-year', start: '2028-01-26', end: '2028-01-26', confidence: 'confirmed' },
                  { name: 'Eid al-Fitr', slug: 'eid-al-fitr', start: '2028-02-27', end: '2028-02-28', confidence: 'expected' },
                  { name: 'Eid al-Adha', slug: 'eid-al-adha', start: '2028-05-05', end: '2028-05-06', confidence: 'expected' },
                  { name: 'Diwali', slug: 'diwali', start: '2028-10-17', end: '2028-10-18', confidence: 'confirmed' },
            ],
      };

      for (const rel of religiousDates[year] || []) {
            events.push({
                  name: rel.name,
                  slug: rel.slug,
                  type: 'religious',
                  country: upperCountry,
                  region: null,
                  startDate: rel.start,
                  endDate: rel.end,
                  windowBeforeDays: 10,
                  confidence: rel.confidence,
                  source: 'curated',
                  year,
            });
      }

      return events;
};

const slugify = (text: string) =>
      String(text || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'event';

const upsertCalendarEvents = async (events: Array<Omit<ICalendarEvent, '_id'>>) => {
      if (!events.length) return;
      const ops = events.map((ev) => ({
            updateOne: {
                  filter: {
                        slug: ev.slug,
                        country: ev.country,
                        region: ev.region ?? null,
                        startDate: ev.startDate,
                  },
                  update: { $set: ev },
                  upsert: true,
            },
      }));
      await CalendarEvent.bulkWrite(ops, { ordered: false });
};

export const syncUkGovBankHolidays = async (): Promise<number> => {
      try {
            const response = await axios.get('https://www.gov.uk/bank-holidays.json', { timeout: 10000 });
            const data = response.data || {};
            const regions = ['england-and-wales', 'scotland', 'northern-ireland'];
            const toUpsert: Array<Omit<ICalendarEvent, '_id'>> = [];

            for (const region of regions) {
                  const list = data?.[region]?.events;
                  if (!Array.isArray(list)) continue;
                  for (const item of list) {
                        const dateStr = String(item?.date || '').trim();
                        const title = String(item?.title || '').trim();
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !title) continue;
                        const year = Number(dateStr.slice(0, 4));
                        toUpsert.push({
                              name: title,
                              slug: slugify(title),
                              type: 'public_holiday',
                              country: 'GB',
                              region,
                              startDate: dateStr,
                              endDate: dateStr,
                              windowBeforeDays: 14,
                              confidence: 'confirmed',
                              source: 'gov.uk',
                              year,
                        });
                  }
            }

            await upsertCalendarEvents(toUpsert);
            return toUpsert.length;
      } catch (err: any) {
            console.warn('[EventCalendar] GOV.UK bank holiday sync skipped:', err?.message || err);
            return 0;
      }
};

export const syncNagerPublicHolidays = async (year: number, countryCode: string): Promise<number> => {
      const code = String(countryCode || '').toUpperCase();
      if (!code || code === 'GB') return 0;
      try {
            const response = await axios.get(
                  `https://date.nager.at/api/v3/PublicHolidays/${year}/${encodeURIComponent(code)}`,
                  { timeout: 10000 }
            );
            const list = Array.isArray(response.data) ? response.data : [];
            const toUpsert: Array<Omit<ICalendarEvent, '_id'>> = list
                  .filter((item: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(item?.date || '')))
                  .map((item: any) => ({
                        name: String(item.name || item.localName || 'Public Holiday').trim(),
                        slug: slugify(item.name || item.localName || 'holiday'),
                        type: 'public_holiday',
                        country: code,
                        region: null,
                        startDate: String(item.date),
                        endDate: String(item.date),
                        windowBeforeDays: 14,
                        confidence: 'confirmed',
                        source: 'nager.date',
                        year,
                  }));
            await upsertCalendarEvents(toUpsert);
            return toUpsert.length;
      } catch (err: any) {
            console.warn(`[EventCalendar] Nager.Date sync skipped for ${code}/${year}:`, err?.message || err);
            return 0;
      }
};

export const syncEventCalendar = async (years?: number[], country = 'GB'): Promise<void> => {
      const currentYear = new Date().getUTCFullYear();
      const targetYears = years && years.length > 0 ? years : [currentYear - 1, currentYear, currentYear + 1];

      for (const y of targetYears) {
            const computed = buildComputedEventsForYear(y, country);
            await upsertCalendarEvents(computed);
            if (country.toUpperCase() !== 'GB') {
                  await syncNagerPublicHolidays(y, country);
            }
      }
      if (country.toUpperCase() === 'GB') {
            await syncUkGovBankHolidays();
      }
};

export const ensureCalendarPopulated = async (country = 'GB'): Promise<void> => {
      const currentYear = new Date().getUTCFullYear();
      const count = await CalendarEvent.countDocuments({ country: country.toUpperCase(), year: currentYear });
      if (count === 0) {
            await syncEventCalendar([currentYear - 1, currentYear, currentYear + 1], country);
      }
};

export interface ResolvedShopEvent {
      eventId: string;
      name: string;
      slug: string;
      type: string;
      startDate: string;
      endDate: string;
      windowBeforeDays: number;
      confidence: 'confirmed' | 'expected';
      daysAway: number;
      isCustom: boolean;
}

export const getUpcomingEventsForShop = async (
      shop: any,
      now: Date,
      lookaheadDays: number
): Promise<ResolvedShopEvent[]> => {
      const country = String(shop?.country || 'GB').toUpperCase();
      const region = shop?.region ? String(shop.region).toLowerCase() : 'england-and-wales';
      await ensureCalendarPopulated(country);

      const { dateKey: todayKey } = getZonedDateParts(now, shop?.timezone);
      const endWindowKey = shiftDateKey(todayKey, lookaheadDays);

      const [sharedEvents, shopSettings] = await Promise.all([
            CalendarEvent.find({
                  country,
                  $or: [{ region: null }, { region }],
                  startDate: { $gte: todayKey, $lte: endWindowKey },
            })
                  .sort({ startDate: 1 })
                  .lean(),
            ShopEventSetting.find({ shopId: new Types.ObjectId(String(shop._id)) }).lean(),
      ]);

      const settingsByEventId = new Map<string, any>();
      const customEvents: ResolvedShopEvent[] = [];

      for (const setting of shopSettings) {
            if (setting.eventId) {
                  settingsByEventId.set(String(setting.eventId), setting);
            } else if (setting.enabled && setting.startDate && setting.startDate >= todayKey && setting.startDate <= endWindowKey) {
                  customEvents.push({
                        eventId: String(setting._id),
                        name: setting.name,
                        slug: slugify(setting.name),
                        type: setting.type || 'custom',
                        startDate: setting.startDate,
                        endDate: setting.endDate || setting.startDate,
                        windowBeforeDays: setting.windowBeforeDays || 14,
                        confidence: 'confirmed',
                        daysAway: diffDateKeysDays(todayKey, setting.startDate),
                        isCustom: true,
                  });
            }
      }

      const resolved: ResolvedShopEvent[] = [];
      const seenSlugDate = new Set<string>();

      for (const ev of sharedEvents) {
            const override = settingsByEventId.get(String(ev._id));
            if (override && override.enabled === false) continue;

            const dedupKey = `${ev.slug}:${ev.startDate}`;
            if (seenSlugDate.has(dedupKey)) continue;
            seenSlugDate.add(dedupKey);

            resolved.push({
                  eventId: String(ev._id),
                  name: override?.name || ev.name,
                  slug: ev.slug,
                  type: ev.type,
                  startDate: override?.startDate || ev.startDate,
                  endDate: override?.endDate || ev.endDate,
                  windowBeforeDays: override?.windowBeforeDays || ev.windowBeforeDays || 14,
                  confidence: ev.confidence || 'confirmed',
                  daysAway: diffDateKeysDays(todayKey, override?.startDate || ev.startDate),
                  isCustom: false,
            });
      }

      return [...resolved, ...customEvents].sort((a, b) => a.startDate.localeCompare(b.startDate));
};

export const listShopCalendarEvents = async (shop: any, year?: number) => {
      const country = String(shop?.country || 'GB').toUpperCase();
      const region = shop?.region ? String(shop.region).toLowerCase() : 'england-and-wales';
      const targetYear = year || new Date().getUTCFullYear();
      await ensureCalendarPopulated(country);

      const [sharedEvents, shopSettings] = await Promise.all([
            CalendarEvent.find({
                  country,
                  year: targetYear,
                  $or: [{ region: null }, { region }],
            })
                  .sort({ startDate: 1 })
                  .lean(),
            ShopEventSetting.find({ shopId: new Types.ObjectId(String(shop._id)) }).lean(),
      ]);

      const settingsByEventId = new Map<string, any>();
      const customEvents: any[] = [];
      for (const s of shopSettings) {
            if (s.eventId) {
                  settingsByEventId.set(String(s.eventId), s);
            } else {
                  customEvents.push({
                        _id: s._id,
                        name: s.name,
                        type: s.type || 'custom',
                        startDate: s.startDate,
                        endDate: s.endDate,
                        windowBeforeDays: s.windowBeforeDays,
                        enabled: s.enabled,
                        isCustom: true,
                  });
            }
      }

      return [
            ...sharedEvents.map((ev) => {
                  const override = settingsByEventId.get(String(ev._id));
                  return {
                        _id: ev._id,
                        name: override?.name || ev.name,
                        slug: ev.slug,
                        type: ev.type,
                        startDate: override?.startDate || ev.startDate,
                        endDate: override?.endDate || ev.endDate,
                        windowBeforeDays: override?.windowBeforeDays || ev.windowBeforeDays,
                        confidence: ev.confidence,
                        source: ev.source,
                        enabled: override ? override.enabled : true,
                        isCustom: false,
                  };
            }),
            ...customEvents,
      ];
};
