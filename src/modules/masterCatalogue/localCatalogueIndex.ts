import fs from 'fs';
import path from 'path';
import {
      ICatalogueSearchParams,
      ICatalogueSearchResult,
      IMasterCatalogue,
} from './masterCatalogue.interface';

const STRUCTURED_CATALOGUE_FILES = [
      'IMOSCAN_Apple_Watch_Developer_Catalogue.json',
      'Apple_Audio_Catalogue.json',
      'IMOSCAN_Android_Mobile_Tablet_Catalogue.json',
      'IMOSCAN_Mac_Catalogue.json',
      'IMOSCAN_Laptop_PC_Monitor_Catalogue.json',
      'IMOSCAN_Components_Consoles_Home_Catalogue.json',
      'IMOSCAN_Bang_And_Olufsen_Audio_Catalogue.json',
      'IMOSCAN_Bose_Audio_Catalogue.json',
      'IMOSCAN_Seven_Brand_UK_Audio_Catalogue.json',
      'IMOSCAN_Sonos_Audio_Catalogue.json',
      'IMOSCAN_UK_Vape_Catalogue.json',
      'IMOSCAN_Android_Tablets_Catalogue.json',
      'IMOSCAN_DJI_Catalogue.json',
      'IMOSCAN_Gaming_Consoles_Catalogue.json',
      'IMOSCAN_Shark_Dyson_Catalogue.json',
      'IMOSCAN_Smartwatches_Catalogue.json',
      'IMOSCAN_TVs_Catalogue.json',
      'IMOSCAN_Windows_Laptops_Catalogue.json',
      'IMOSCAN_Monitors_2010_2026_Catalogue.json',
];

let cachedItems: Partial<IMasterCatalogue>[] | null = null;
let cachedByCode: Map<string, Partial<IMasterCatalogue>[]> | null = null;

/**
 * Validates standard GS1 numeric barcode check digits (EAN-8, UPC-A, EAN-13, GTIN-14)
 * while preserving leading zeros.
 */
export const validateGtinCheckDigit = (
      rawCode: string
): { valid: boolean; isNumericBarcode: boolean; format?: string; reason?: string } => {
      const code = String(rawCode || '').trim();
      if (!code) {
            return { valid: false, isNumericBarcode: false, reason: 'Barcode is empty' };
      }

      if (!/^\d+$/.test(code)) {
            return { valid: false, isNumericBarcode: false, reason: 'Non-numeric identifier' };
      }

      const formats: Record<number, string> = {
            8: 'EAN-8',
            12: 'UPC-A',
            13: 'EAN-13',
            14: 'GTIN-14',
      };

      const format = formats[code.length];
      if (!format) {
            return {
                  valid: false,
                  isNumericBarcode: true,
                  reason: `Barcode must be 8, 12, 13, or 14 digits (got ${code.length})`,
            };
      }

      const digits = code.split('').map(Number);
      const checkDigit = digits[digits.length - 1];
      let sum = 0;
      // Weights alternate 3, 1 moving from right to left (excluding check digit)
      for (let i = digits.length - 2, pos = 0; i >= 0; i--, pos++) {
            sum += digits[i] * (pos % 2 === 0 ? 3 : 1);
      }
      const expected = (10 - (sum % 10)) % 10;
      if (expected !== checkDigit) {
            return {
                  valid: false,
                  isNumericBarcode: true,
                  format,
                  reason: `Invalid ${format} check digit`,
            };
      }

      return { valid: true, isNumericBarcode: true, format };
};

/**
 * Generates normalized GTIN variants (EAN-8, UPC-A, EAN-13, GTIN-14)
 * while preserving leading zeros.
 */
export const normalizeBarcodeVariants = (rawCode: string): string[] => {
      const code = String(rawCode || '').trim();
      if (!code) return [];

      const variants = new Set<string>([code]);

      if (/^\d+$/.test(code)) {
            if (code.length === 8) {
                  variants.add(code.padStart(12, '0'));
                  variants.add(code.padStart(13, '0'));
                  variants.add(code.padStart(14, '0'));
            } else if (code.length === 12) {
                  variants.add(`0${code}`);
                  variants.add(`00${code}`);
            } else if (code.length === 13) {
                  variants.add(`0${code}`);
                  if (code.startsWith('0')) {
                        variants.add(code.substring(1));
                  }
            } else if (code.length === 14) {
                  if (code.startsWith('00')) {
                        variants.add(code.substring(2));
                        variants.add(code.substring(1));
                  } else if (code.startsWith('0')) {
                        variants.add(code.substring(1));
                  }
            }
      }

      return Array.from(variants);
};

const getCatalogueDir = (): string => {
      return path.resolve(__dirname, '../../../data/catalogue');
};

const mapStructuredRow = (r: Record<string, any>): Partial<IMasterCatalogue> | null => {
      const barcode = String(r.barcode || r.ean || r.upc || r.gtin14 || '').trim();
      if (!barcode) return null;

      const model = String(r.model || r.deviceName || '').trim();
      const deviceName = String(r.deviceName || model).trim();
      if (!model && !deviceName) return null;

      return {
            rowId: r.rowId || r.row_id || undefined,
            deviceName: deviceName || model,
            model: model || deviceName,
            brand: String(r.brand || 'Apple').trim(),
            category: r.category ? String(r.category).trim() : undefined,
            year: r.year ? Number(r.year) : undefined,
            storage: r.storage ? String(r.storage).trim() : undefined,
            colour: r.colour ? String(r.colour).trim() : undefined,
            connectivity: r.connectivity ? String(r.connectivity).trim() : undefined,
            glass: r.glass ? String(r.glass).trim() : undefined,
            modelNumber: r.modelNumber || r.model_number ? String(r.modelNumber || r.model_number).trim() : undefined,
            partNumber: r.partNumber || r.part_number ? String(r.partNumber || r.part_number).trim() : undefined,
            partBase: r.partBase || r.part_base ? String(r.partBase || r.part_base).trim() : undefined,
            upc: r.upc ? String(r.upc).trim() : undefined,
            ean: r.ean ? String(r.ean).trim() : undefined,
            gtin14: r.gtin14 ? String(r.gtin14).trim() : undefined,
            barcode,
            sku: r.sku || r.partNumber || r.part_number || undefined,
            imageUrl: r.imageUrl || r.image_url || undefined,
            imageKey: r.imageKey || r.image_key || undefined,
            sourceStatus: r.sourceStatus || 'preloaded',
            sourceUrl: r.sourceUrl || r.source_url || undefined,
            sources: Array.isArray(r.sources) ? r.sources : undefined,
            market: r.market ? String(r.market).trim() : undefined,
            specs:
                  r.specs && typeof r.specs === 'object'
                        ? r.specs
                        : typeof r.specs === 'string' && r.specs.trim()
                              ? { summary: r.specs.trim() }
                              : undefined,
            autoFillApproved: typeof r.autoFillApproved === 'boolean' ? r.autoFillApproved : true,
            isActive: true,
      };
};

const parseLegacyIpadRows = (rows: any[]): Partial<IMasterCatalogue>[] => {
      return rows
            .map((r): Partial<IMasterCatalogue> | null => {
                  const barcode = String(r.ean || r.upc || '').trim();
                  if (!barcode || !r.model) return null;
                  return {
                        rowId: r.row_id,
                        deviceName: r.device_name || r.model,
                        model: r.model,
                        brand: 'Apple',
                        category: 'Tablet',
                        year: r.year ? Number(r.year) : undefined,
                        storage: r.storage || undefined,
                        colour: r.colour || undefined,
                        connectivity: r.connectivity || undefined,
                        glass: r.glass || undefined,
                        modelNumber: r.model_number || undefined,
                        partNumber: r.part_number || undefined,
                        partBase: r.part_base || undefined,
                        upc: r.upc || undefined,
                        ean: r.ean || undefined,
                        barcode,
                        sku: r.part_number || undefined,
                        sourceStatus: r.source_status || 'preloaded',
                        market: r.market || undefined,
                        autoFillApproved: r.auto_fill_approved ?? true,
                        isActive: true,
                  };
            })
            .filter((item): item is Partial<IMasterCatalogue> => item !== null);
};

const parseLegacyIphoneRows = (rows: any[]): Partial<IMasterCatalogue>[] => {
      return rows
            .map((r): Partial<IMasterCatalogue> | null => {
                  const barcode = String(r.ean || r.upc || '').trim();
                  if (!barcode || !r.model) return null;
                  const deviceName = [r.model, r.storage, r.colour].filter(Boolean).join(' ');
                  return {
                        deviceName,
                        model: r.model,
                        brand: 'Apple',
                        category: 'Smartphone',
                        year: r.year ? Number(r.year) : undefined,
                        storage: r.storage || undefined,
                        colour: r.colour || undefined,
                        modelNumber: r.model_number || r.modelNumber || undefined,
                        partNumber: r.part_number || undefined,
                        upc: r.upc || undefined,
                        ean: r.ean || undefined,
                        barcode,
                        sku: r.part_number || undefined,
                        imageUrl: r.image_url || undefined,
                        imageKey: r.image_key || undefined,
                        sourceStatus: 'preloaded',
                        market: r.market || undefined,
                        autoFillApproved: true,
                        isActive: true,
                  };
            })
            .filter((item): item is Partial<IMasterCatalogue> => item !== null);
};

/**
 * Loads all structured JSON datasets (`rows` format using IMasterCatalogue fields).
 * Reused by both `seedMasterCatalogue` and the local lookup fallback index.
 */
export const loadStructuredCatalogueItems = (catalogueDir = getCatalogueDir()): Partial<IMasterCatalogue>[] => {
      const items: Partial<IMasterCatalogue>[] = [];

      for (const fileName of STRUCTURED_CATALOGUE_FILES) {
            const filePath = path.join(catalogueDir, fileName);
            if (!fs.existsSync(filePath)) continue;
            try {
                  const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                  const rows = Array.isArray(data?.rows) ? data.rows : [];
                  for (const row of rows) {
                        const mapped = mapStructuredRow(row);
                        if (mapped) items.push(mapped);
                  }
            } catch {
                  // Ignore malformed file so remaining catalogues stay usable
            }
      }

      return items;
};

const PURCHASE_CATEGORY_MAP: Record<string, string[]> = {
      phones: ['Smartphone', 'Phone', 'Phones', 'Mobile', 'Cell Phone'],
      smartphone: ['Smartphone', 'Phone', 'Phones'],
      laptops: ['Laptop', 'Laptops', 'Desktop', 'All-in-One PC', 'Mini PC', 'Mac'],
      laptop: ['Laptop', 'Laptops', 'Desktop', 'All-in-One PC', 'Mini PC'],
      computers: ['Laptop', 'Desktop', 'All-in-One PC', 'Mini PC'],
      tablets: ['Tablet', 'Tablets', 'iPad'],
      tablet: ['Tablet', 'Tablets', 'iPad'],
      vapes: ['Vape', 'Vapes'],
      vape: ['Vape', 'Vapes'],
      gaming: ['Gaming Console', 'Gaming Accessory', 'Gaming', 'Console'],
      toys: ['Toy', 'Toys', 'LEGO', 'Collectables'],
      'health-beauty': ['Health & Beauty', 'Health &amp; Beauty', 'Beauty'],
      'health & beauty': ['Health & Beauty', 'Health &amp; Beauty', 'Beauty'],
      'home-appliances': ['Home Appliances', 'Home Appliance', 'Smart Home'],
      'home appliances': ['Home Appliances', 'Home Appliance', 'Smart Home'],
      cameras: ['Camera', 'Cameras'],
      camera: ['Camera', 'Cameras'],
      drones: ['Drone', 'Drones'],
      drone: ['Drone', 'Drones'],
      accessories: ['Accessory', 'Accessories', 'Smartwatch', 'Smartwatches', 'Care', 'Smart Home'],
      accessory: ['Accessory', 'Accessories', 'Smartwatch', 'Care'],
      smartwatches: ['Smartwatch', 'Smartwatches'],
      smartwatch: ['Smartwatch', 'Smartwatches'],
      audio: ['Audio', 'Speakers', 'Headphones'],
      speakers: ['Audio', 'Speakers'],
      care: ['Care'],
      'tvs-monitors': ['TV', 'Monitor', 'TVs & Monitors'],
      tv: ['TV'],
      monitor: ['Monitor'],
      components: ['Graphics Card', 'Component', 'GPU'],
      'graphics card': ['Graphics Card'],
};

export const resolvePurchaseCategoryFilter = (
      category?: string,
      subType?: string
): { categories: string[]; brandInclude?: string; brandExclude?: string; deviceKeywords?: string[] } => {
      const catKey = String(category || '').trim().toLowerCase();
      const subKey = String(subType || '').trim().toLowerCase();

      let categories: string[] = [];
      if (catKey) {
            if (PURCHASE_CATEGORY_MAP[catKey]) {
                  categories = PURCHASE_CATEGORY_MAP[catKey];
            } else if (catKey.includes(',')) {
                  categories = catKey.split(',').map((s) => s.trim()).filter(Boolean);
            } else {
                  categories = [String(category || '').trim()];
            }
      }

      let brandInclude: string | undefined;
      let brandExclude: string | undefined;
      let deviceKeywords: string[] | undefined;

      if (subKey === 'iphone') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.phones;
            brandInclude = 'Apple';
      } else if (subKey === 'android') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.phones;
            brandExclude = 'Apple';
      } else if (subKey === 'macbook' || subKey === 'mac') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.laptops;
            brandInclude = 'Apple';
      } else if (subKey === 'windows') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.laptops;
            brandExclude = 'Apple';
      } else if (subKey === 'ipad') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.tablets;
            brandInclude = 'Apple';
      } else if (subKey === 'android-tablet') {
            if (!categories.length) categories = PURCHASE_CATEGORY_MAP.tablets;
            brandExclude = 'Apple';
      } else if (subKey === 'watches' || subKey === 'smartwatches') {
            categories = ['Smartwatch', 'Smartwatches'];
      } else if (subKey === 'chargers' || subKey === 'cables' || subKey === 'care') {
            categories = subKey === 'care' ? ['Care'] : ['Accessory', 'Accessories'];
            if (subKey !== 'care') deviceKeywords = [subKey.slice(0, -1)];
      } else if (subKey === 'airpods') {
            categories = ['Audio'];
            brandInclude = 'Apple';
      } else if (subKey === 'speakers') {
            categories = ['Audio'];
            deviceKeywords = ['speaker', 'soundbar', 'sub', 'era', 'move', 'roam', 'beosound', 'soundlink'];
      } else if (subKey === 'playstation' || subKey === 'xbox' || subKey === 'switch') {
            categories = PURCHASE_CATEGORY_MAP.gaming;
            deviceKeywords = subKey === 'switch' ? ['switch', 'nintendo'] : [subKey];
      }

      return { categories, brandInclude, brandExclude, deviceKeywords };
};

export const rankCatalogueItems = (
      items: Partial<IMasterCatalogue>[],
      rawQuery?: string
): Partial<IMasterCatalogue>[] => {
      const q = String(rawQuery || '').trim().toLowerCase();
      if (!q) return items;

      const qNorm = q.replace(/\s+/g, ' ');
      const words = qNorm.split(' ').filter(Boolean);

      const scoreItem = (item: Partial<IMasterCatalogue>): number => {
            const codeFields = [
                  item.barcode,
                  item.ean,
                  item.upc,
                  item.gtin14,
                  item.sku,
                  item.partNumber,
                  item.modelNumber,
            ]
                  .filter(Boolean)
                  .map((v) => String(v).trim().toLowerCase());

            if (codeFields.includes(qNorm)) return 1000;
            if (codeFields.some((c) => c.startsWith(qNorm))) return 750;

            const model = String(item.model || '').trim().toLowerCase();
            const deviceName = String(item.deviceName || '').trim().toLowerCase();

            if (model === qNorm || deviceName === qNorm) return 650;
            if (model.startsWith(qNorm)) return 500;
            if (deviceName.startsWith(qNorm)) return 420;
            if (model.includes(qNorm)) return 350;
            if (deviceName.includes(qNorm)) return 300;

            let wordHits = 0;
            const hay = `${deviceName} ${model} ${item.brand || ''} ${codeFields.join(' ')}`.toLowerCase();
            for (const w of words) {
                  if (hay.includes(w)) wordHits += 20;
            }
            return wordHits + (Number(item.year) || 0) * 0.01;
      };

      return [...items].sort((a, b) => {
            const diff = scoreItem(b) - scoreItem(a);
            if (Math.abs(diff) > 0.001) return diff;
            return String(a.deviceName || '').localeCompare(String(b.deviceName || ''));
      });
};

const ensureLocalIndexLoaded = (): {
      items: Partial<IMasterCatalogue>[];
      byCode: Map<string, Partial<IMasterCatalogue>[]>;
} => {
      if (cachedItems && cachedByCode) {
            return { items: cachedItems, byCode: cachedByCode };
      }

      const catalogueDir = getCatalogueDir();
      const combined: Partial<IMasterCatalogue>[] = [];

      const ipadPath = path.join(catalogueDir, 'IMOSCAN_iPad_Barcode_Lookup.json');
      if (fs.existsSync(ipadPath)) {
            try {
                  const d = JSON.parse(fs.readFileSync(ipadPath, 'utf-8'));
                  combined.push(...parseLegacyIpadRows(Array.isArray(d?.rows) ? d.rows : []));
            } catch {
                  // Keep going
            }
      }

      const iphonePath = path.join(catalogueDir, 'IMOSCAN_iPhone_EAN_UPC_Research.json');
      if (fs.existsSync(iphonePath)) {
            try {
                  const d = JSON.parse(fs.readFileSync(iphonePath, 'utf-8'));
                  combined.push(...parseLegacyIphoneRows(Array.isArray(d?.rows) ? d.rows : []));
            } catch {
                  // Keep going
            }
      }

      combined.push(...loadStructuredCatalogueItems(catalogueDir));

      const dedupedMap = new Map<string, Partial<IMasterCatalogue>>();
      const byCode = new Map<string, Partial<IMasterCatalogue>[]>();

      const addCandidate = (key: string, item: Partial<IMasterCatalogue>) => {
            const list = byCode.get(key) || [];
            if (!list.includes(item)) {
                  list.push(item);
                  byCode.set(key, list);
            }
      };

      const indexCode = (code: string | undefined, item: Partial<IMasterCatalogue>, allowVariants = true) => {
            const clean = String(code || '').trim();
            if (!clean) return;
            if (!allowVariants) {
                  addCandidate(clean, item);
                  return;
            }
            for (const variant of normalizeBarcodeVariants(clean)) {
                  addCandidate(variant, item);
            }
      };

      for (const item of combined) {
            if (!item.barcode) continue;
            const variantKey = [
                  item.barcode,
                  String(item.brand || '').toLowerCase(),
                  String(item.deviceName || '').toLowerCase(),
                  String(item.partNumber || '').toLowerCase(),
                  String(item.modelNumber || '').toLowerCase(),
            ].join('|');
            if (!dedupedMap.has(variantKey)) {
                  dedupedMap.set(variantKey, item);
            }
            const canonical = dedupedMap.get(variantKey)!;
            indexCode(canonical.barcode, canonical);
            indexCode(canonical.ean, canonical);
            indexCode(canonical.upc, canonical);
            indexCode(canonical.gtin14, canonical);
            indexCode(canonical.sku, canonical, false);
            indexCode(canonical.partNumber, canonical, false);
      }

      cachedItems = Array.from(dedupedMap.values());
      cachedByCode = byCode;
      return { items: cachedItems, byCode: cachedByCode };
};

export const findLocalCatalogueCandidatesByBarcode = (code: string): IMasterCatalogue[] => {
      const cleanCode = String(code || '').trim();
      if (!cleanCode) return [];

      const { byCode } = ensureLocalIndexLoaded();
      const found = new Set<Partial<IMasterCatalogue>>();

      for (const item of byCode.get(cleanCode) || []) {
            found.add(item);
      }
      for (const variant of normalizeBarcodeVariants(cleanCode)) {
            for (const item of byCode.get(variant) || []) {
                  found.add(item);
            }
      }

      return Array.from(found) as IMasterCatalogue[];
};

export const findLocalCatalogueByBarcode = (code: string): IMasterCatalogue | null => {
      const candidates = findLocalCatalogueCandidatesByBarcode(code);
      return candidates[0] || null;
};

export const searchLocalCatalogue = (params: ICatalogueSearchParams): ICatalogueSearchResult => {
      const {
            query,
            brand,
            category,
            subType,
            model,
            storage,
            colour,
            autoFillApproved,
            page = 1,
            limit = 20,
            sortOrder = 'asc',
      } = params;

      const { items } = ensureLocalIndexLoaded();
      const { categories, brandInclude, brandExclude, deviceKeywords } = resolvePurchaseCategoryFilter(
            category,
            subType
      );
      const brandRe = brand ? new RegExp(`^${escapeRegExp(brand.trim())}$`, 'i') : null;
      const catSet = categories.length > 0 ? new Set(categories.map((c) => c.toLowerCase())) : null;
      const modelRe = model ? new RegExp(escapeRegExp(model.trim()), 'i') : null;
      const storageRe = storage ? new RegExp(`^${escapeRegExp(storage.trim())}$`, 'i') : null;
      const colourRe = colour ? new RegExp(`^${escapeRegExp(colour.trim())}$`, 'i') : null;
      const words = query ? query.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];

      const filtered = items.filter((item) => {
            const itemBrand = String(item.brand || '');
            if (brandRe && !brandRe.test(itemBrand)) return false;
            if (brandInclude && itemBrand.toLowerCase() !== brandInclude.toLowerCase()) return false;
            if (brandExclude && itemBrand.toLowerCase() === brandExclude.toLowerCase()) return false;
            if (catSet && !catSet.has(String(item.category || '').toLowerCase())) return false;
            if (modelRe && !modelRe.test(String(item.model || ''))) return false;
            if (storageRe && !storageRe.test(String(item.storage || ''))) return false;
            if (colourRe && !colourRe.test(String(item.colour || ''))) return false;
            if (typeof autoFillApproved === 'boolean' && item.autoFillApproved !== autoFillApproved) return false;
            if (deviceKeywords && deviceKeywords.length > 0) {
                  const devHay = `${item.deviceName || ''} ${item.model || ''}`.toLowerCase();
                  if (!deviceKeywords.some((kw) => devHay.includes(kw))) return false;
            }
            if (words.length > 0) {
                  const hay = [
                        item.deviceName,
                        item.model,
                        item.partNumber,
                        item.modelNumber,
                        item.barcode,
                        item.upc,
                        item.ean,
                        item.gtin14,
                        item.sku,
                        item.brand,
                  ]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase();
                  if (!words.every((w) => hay.includes(w))) return false;
            }
            return true;
      });

      const ordered =
            words.length > 0
                  ? rankCatalogueItems(filtered, query)
                  : [...filtered].sort((a, b) => {
                          const cmp = String(a.deviceName || '').localeCompare(String(b.deviceName || ''));
                          return sortOrder === 'desc' ? -cmp : cmp;
                    });

      const currentPage = Math.max(1, Number(page));
      const pageSize = Math.min(100, Math.max(1, Number(limit)));
      const skip = (currentPage - 1) * pageSize;
      const results = ordered.slice(skip, skip + pageSize) as IMasterCatalogue[];
      const total = ordered.length;
      const totalPages = Math.ceil(total / pageSize);

      return {
            results,
            pagination: {
                  total,
                  page: currentPage,
                  limit: pageSize,
                  totalPages,
                  hasNextPage: currentPage < totalPages,
                  hasPrevPage: currentPage > 1,
            },
      };
};

export const getLocalCatalogueStats = () => {
      const { items } = ensureLocalIndexLoaded();
      const brands = Array.from(new Set(items.map((i) => i.brand).filter(Boolean) as string[])).sort();
      const categories = Array.from(new Set(items.map((i) => i.category).filter(Boolean) as string[])).sort();
      const autoFillApprovedCount = items.filter((i) => i.autoFillApproved).length;

      return {
            totalItems: items.length,
            totalBrands: brands.length,
            brands,
            totalCategories: categories.length,
            categories,
            autoFillApprovedCount,
            reviewPendingCount: items.length - autoFillApprovedCount,
      };
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
