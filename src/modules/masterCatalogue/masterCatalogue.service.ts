import { FilterQuery, Types } from 'mongoose';
import AppError from '../../errors/AppError';
import {
      IBarcodeLookupResult,
      ICatalogueSearchParams,
      ICatalogueSearchResult,
      IMasterCatalogue,
} from './masterCatalogue.interface';
import {
      findLocalCatalogueByBarcode,
      findLocalCatalogueCandidatesByBarcode,
      getLocalCatalogueStats,
      normalizeBarcodeVariants,
      rankCatalogueItems,
      resolvePurchaseCategoryFilter,
      searchLocalCatalogue,
      validateGtinCheckDigit,
} from './localCatalogueIndex';
import { MasterCatalogue } from './masterCatalogue.model';

export { normalizeBarcodeVariants, validateGtinCheckDigit };

const isDbConnected = (): boolean => MasterCatalogue.db?.readyState === 1;

const deduplicateCandidates = (items: Partial<IMasterCatalogue>[]): IMasterCatalogue[] => {
      const seen = new Set<string>();
      const out: IMasterCatalogue[] = [];
      for (const item of items) {
            const key = [
                  String(item.barcode || '').trim(),
                  String(item.brand || '').trim().toLowerCase(),
                  String(item.deviceName || '').trim().toLowerCase(),
                  String(item.partNumber || '').trim().toLowerCase(),
                  String(item.modelNumber || '').trim().toLowerCase(),
            ].join('|');
            if (!seen.has(key)) {
                  seen.add(key);
                  out.push(item as IMasterCatalogue);
            }
      }
      return out;
};

const parseStorageSizeMb = (val: string): number => {
      const m = String(val || '').match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)/i);
      if (!m) return Number.MAX_SAFE_INTEGER;
      const num = parseFloat(m[1]);
      const unit = m[2].toUpperCase();
      if (unit === 'TB') return num * 1024 * 1024;
      if (unit === 'GB') return num * 1024;
      return num;
};

export const buildStructuredSpecs = (item: Partial<IMasterCatalogue>): Record<string, string> => {
      const specsObj = item.specs && typeof item.specs === 'object' ? item.specs : {};
      const out: Record<string, string> = {};
      const setIf = (label: string, val: unknown) => {
            const str = String(val ?? '').trim();
            if (str && !out[label]) out[label] = str;
      };

      setIf('Release Year', item.year || specsObj.releaseYear || specsObj.year);
      setIf('Display', specsObj.display || specsObj.screen || specsObj.screenSize);
      setIf('Chip', specsObj.chip || specsObj.chipset || specsObj.cpu || specsObj.processor);
      setIf('Memory (Storage)', item.storage || specsObj.storage || specsObj.capacity);
      setIf('RAM', specsObj.ram || specsObj.memory);
      setIf('Rear Camera', specsObj.rearCamera || specsObj.camera || specsObj.mainCamera);
      setIf('Front Camera', specsObj.frontCamera || specsObj.selfieCamera);
      setIf(
            'Connectivity',
            item.connectivity || specsObj.connectivity || specsObj.network || specsObj.wireless
      );
      setIf('SIM', specsObj.sim);
      setIf('GPU', specsObj.gpu);
      setIf('Resolution', specsObj.resolution);
      setIf('Refresh Rate', specsObj.refreshRate);
      setIf('VRAM', specsObj.vram);
      setIf('Case Size', specsObj.caseSize);
      setIf('Colour', item.colour);
      setIf('Model Number', item.modelNumber);
      setIf('Part Number', item.partNumber);
      setIf('UPC/EAN', item.ean || item.upc || item.barcode);
      setIf('Dimensions', specsObj.dimensions);
      setIf('Weight', specsObj.weight);

      if (typeof specsObj.summary === 'string' && specsObj.summary.trim()) {
            const parts = specsObj.summary.split('|').map((s: string) => s.trim()).filter(Boolean);
            for (const p of parts) {
                  if (/\bram\b/i.test(p)) setIf('RAM', p.replace(/\s*ram\b/i, '').trim());
                  else if (/\d+\s*(gb|tb)\b/i.test(p) && !out['Memory (Storage)']) setIf('Memory (Storage)', p);
                  else if (/(\d+(\.\d+)?["″]|oled|amoled|retina|lcd)/i.test(p)) setIf('Display', p);
            }
            if (!specsObj.display && !specsObj.cpu && !specsObj.ram) {
                  setIf('Specs Summary', specsObj.summary.trim());
            }
      }

      return out;
};

/**
 * Multi-candidate lookup by barcode / UPC / EAN / GTIN / SKU / Part Number.
 * Preserves leading zeros and returns exact vs conflicting multiple candidates,
 * plus sibling variations (colour thumbnails & memory options) for Scan Result UI.
 */
const findCandidatesByBarcode = async (
      rawCode: string,
      options: { includeExternal?: boolean } = {}
): Promise<IBarcodeLookupResult> => {
      const cleanCode = String(rawCode || '').trim();
      if (!cleanCode) {
            return {
                  status: 'invalid_barcode',
                  code: '',
                  barcodeValid: false,
                  validationReason: 'Barcode is required',
                  candidates: [],
                  item: null,
                  message: 'Please enter or scan a barcode or model number',
            };
      }

      const check = validateGtinCheckDigit(cleanCode);
      const codeVariants = normalizeBarcodeVariants(cleanCode);
      const collected: Partial<IMasterCatalogue>[] = [];

      if (isDbConnected()) {
            const dbItems = await MasterCatalogue.find({
                  $or: [
                        { barcode: { $in: codeVariants } },
                        { ean: { $in: codeVariants } },
                        { upc: { $in: codeVariants } },
                        { gtin14: { $in: codeVariants } },
                        { sku: cleanCode },
                        { partNumber: cleanCode },
                        { modelNumber: cleanCode },
                  ],
                  isActive: true,
            })
                  .limit(25)
                  .lean();
            collected.push(...dbItems);
      }

      // Always check local verified JSON catalogues so any conflicting or newly added entries surface
      collected.push(...findLocalCatalogueCandidatesByBarcode(cleanCode));

      const candidates = deduplicateCandidates(collected);

      if (candidates.length >= 1) {
            const primary = candidates[0];
            let variations: Array<{ colour: string; imageUrl?: string; barcode?: string; sampleItem?: IMasterCatalogue }> = [];
            let memoryOptions: string[] = [];
            let variantMatrix: IMasterCatalogue[] = candidates;

            if (primary?.model) {
                  try {
                        const fam = await getModelVariants({
                              model: primary.model,
                              brand: primary.brand,
                              category: primary.category,
                        });
                        if (fam.variants.length > 0) {
                              variantMatrix = fam.variants.slice(0, 60);
                              variations = fam.variations;
                              memoryOptions = fam.storages;
                        }
                  } catch {
                        // Keep candidate-level data if sibling query fails
                  }
            }

            if (variations.length === 0 && primary.colour) {
                  variations = [
                        {
                              colour: primary.colour,
                              imageUrl: primary.imageUrl,
                              barcode: primary.ean || primary.upc || primary.barcode,
                              sampleItem: primary,
                        },
                  ];
            }
            if (memoryOptions.length === 0 && primary.storage) {
                  memoryOptions = [primary.storage];
            }

            const isPreloaded = String(primary.sourceStatus || 'preloaded') !== 'external-api';
            return {
                  status: candidates.length === 1 ? 'exact' : 'multiple',
                  code: cleanCode,
                  barcodeValid: check.isNumericBarcode ? check.valid : true,
                  format: check.format,
                  candidates,
                  item: primary,
                  variations,
                  memoryOptions,
                  variantMatrix,
                  structuredSpecs: buildStructuredSpecs(primary),
                  sourceLabel: isPreloaded ? 'IMOSCAN Product Catalog' : 'External Barcode Lookup',
                  isPreloaded,
                  message:
                        candidates.length > 1
                              ? `Found ${candidates.length} matching products for ${cleanCode}. Please select one.`
                              : 'Match found in IMOSCAN Product Catalog',
            };
      }

      // If numeric barcode failed GTIN check digit and had no catalogue match, report invalid barcode immediately
      if (check.isNumericBarcode && !check.valid) {
            return {
                  status: 'invalid_barcode',
                  code: cleanCode,
                  barcodeValid: false,
                  format: check.format,
                  validationReason: check.reason,
                  candidates: [],
                  item: null,
                  message: check.reason || 'Invalid barcode format or check digit',
            };
      }

      // Optional configured external provider fallback for valid unseen barcodes
      if (options.includeExternal && check.valid) {
            try {
                  // Lazy require to avoid circular import at module load time
                  // eslint-disable-next-line @typescript-eslint/no-var-requires
                  const barcodeService = require('../barcode/barcode.service').default;
                  const externalRes = await barcodeService.lookupExternalByBarcode(cleanCode);
                  if (externalRes) {
                        const mappedExternal: IMasterCatalogue = {
                              deviceName: externalRes.name || 'External Product',
                              model: externalRes.name || 'External Product',
                              brand: externalRes.brand || 'Unknown',
                              category: externalRes.category || 'Accessory',
                              storage: externalRes.size || undefined,
                              colour: externalRes.color || undefined,
                              barcode: externalRes.barcode || cleanCode,
                              ean: cleanCode.length === 13 ? cleanCode : undefined,
                              upc: cleanCode.length === 12 ? cleanCode : undefined,
                              imageUrl: externalRes.image || externalRes.images?.[0] || undefined,
                              sourceStatus: 'external-api',
                              autoFillApproved: false,
                              specs: externalRes.description ? { summary: externalRes.description } : undefined,
                              isActive: true,
                        };
                        return {
                              status: 'exact',
                              code: cleanCode,
                              barcodeValid: true,
                              format: check.format,
                              candidates: [mappedExternal],
                              item: mappedExternal,
                              variations: mappedExternal.colour
                                    ? [{ colour: mappedExternal.colour, imageUrl: mappedExternal.imageUrl, barcode: mappedExternal.barcode, sampleItem: mappedExternal }]
                                    : [],
                              memoryOptions: mappedExternal.storage ? [mappedExternal.storage] : [],
                              variantMatrix: [mappedExternal],
                              structuredSpecs: buildStructuredSpecs(mappedExternal),
                              sourceLabel: 'External Barcode Lookup',
                              isPreloaded: false,
                              externalMatch: externalRes,
                              message: 'Match found via External Barcode Lookup',
                        };
                  }
            } catch {
                  // Fall through to not_found with clear fallback message
            }
      }

      return {
            status: 'not_found',
            code: cleanCode,
            barcodeValid: check.isNumericBarcode ? check.valid : true,
            format: check.format,
            candidates: [],
            item: null,
            message: 'No product found for this code. Search by model, scan again, or add a custom item manually.',
      };
};

/**
 * Fast indexed lookup by barcode (UPC / EAN / GTIN / SKU / Part Number)
 */
const findByBarcode = async (code: string): Promise<IMasterCatalogue | null> => {
      const result = await findCandidatesByBarcode(code, { includeExternal: false });
      return result.item || findLocalCatalogueByBarcode(code);
};

/**
 * Lightweight, paginated search on server for shopkeeper auto-complete / search
 * Optimized for low bandwidth & fast mobile response (10-20 items per page)
 */
const searchCatalogue = async (params: ICatalogueSearchParams): Promise<ICatalogueSearchResult> => {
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
            sortBy = 'deviceName',
            sortOrder = 'asc',
      } = params;

      if (!isDbConnected()) {
            return searchLocalCatalogue(params);
      }

      const { categories, brandInclude, brandExclude, deviceKeywords } = resolvePurchaseCategoryFilter(
            category,
            subType
      );
      const filter: FilterQuery<IMasterCatalogue> = { isActive: true };
      const andClauses: FilterQuery<IMasterCatalogue>[] = [];

      if (brand) {
            filter.brand = { $regex: new RegExp(`^${escapeRegExp(brand.trim())}$`, 'i') };
      } else if (brandInclude) {
            filter.brand = { $regex: new RegExp(`^${escapeRegExp(brandInclude)}$`, 'i') };
      } else if (brandExclude) {
            filter.brand = { $not: new RegExp(`^${escapeRegExp(brandExclude)}$`, 'i') };
      }

      if (categories.length === 1) {
            filter.category = { $regex: new RegExp(`^${escapeRegExp(categories[0])}$`, 'i') };
      } else if (categories.length > 1) {
            filter.category = { $in: categories.map((c) => new RegExp(`^${escapeRegExp(c)}$`, 'i')) };
      }

      if (model) {
            filter.model = { $regex: new RegExp(escapeRegExp(model.trim()), 'i') };
      }

      if (storage) {
            filter.storage = { $regex: new RegExp(`^${escapeRegExp(storage.trim())}$`, 'i') };
      }

      if (colour) {
            filter.colour = { $regex: new RegExp(`^${escapeRegExp(colour.trim())}$`, 'i') };
      }

      if (typeof autoFillApproved === 'boolean') {
            filter.autoFillApproved = autoFillApproved;
      }

      if (deviceKeywords && deviceKeywords.length > 0) {
            andClauses.push({
                  $or: deviceKeywords.flatMap((kw) => [
                        { deviceName: { $regex: escapeRegExp(kw), $options: 'i' } },
                        { model: { $regex: escapeRegExp(kw), $options: 'i' } },
                  ]),
            });
      }

      if (query && query.trim().length > 0) {
            const cleanQuery = query.trim();
            const words = cleanQuery.split(/\s+/).filter(Boolean);

            for (const word of words) {
                  const rx = escapeRegExp(word);
                  andClauses.push({
                        $or: [
                              { deviceName: { $regex: rx, $options: 'i' } },
                              { model: { $regex: rx, $options: 'i' } },
                              { partNumber: { $regex: rx, $options: 'i' } },
                              { modelNumber: { $regex: rx, $options: 'i' } },
                              { sku: { $regex: rx, $options: 'i' } },
                              { barcode: { $regex: rx, $options: 'i' } },
                              { ean: cleanQuery },
                              { upc: cleanQuery },
                              { brand: { $regex: rx, $options: 'i' } },
                        ],
                  });
            }
      }

      if (andClauses.length > 0) {
            filter.$and = andClauses;
      }

      const currentPage = Math.max(1, Number(page));
      const pageSize = Math.min(100, Math.max(1, Number(limit)));
      const skip = (currentPage - 1) * pageSize;

      // Project lightweight fields + specs needed for category auto-fill
      const projection = {
            deviceName: 1,
            model: 1,
            brand: 1,
            category: 1,
            year: 1,
            storage: 1,
            colour: 1,
            connectivity: 1,
            glass: 1,
            modelNumber: 1,
            partNumber: 1,
            partBase: 1,
            barcode: 1,
            upc: 1,
            ean: 1,
            gtin14: 1,
            sku: 1,
            imageUrl: 1,
            autoFillApproved: 1,
            sourceStatus: 1,
            specs: 1,
      };

      // When a text query is present, fetch top matching batch and rank exact identifier/model matches first
      const hasQuery = Boolean(query && query.trim().length > 0);
      if (hasQuery && currentPage === 1) {
            const [rawMatches, total] = await Promise.all([
                  MasterCatalogue.find(filter, projection).limit(200).lean(),
                  MasterCatalogue.countDocuments(filter),
            ]);

            if (total === 0) {
                  const localResult = searchLocalCatalogue(params);
                  if (localResult.pagination.total > 0) {
                        return localResult;
                  }
            }

            const ranked = rankCatalogueItems(rawMatches, query).slice(0, pageSize) as IMasterCatalogue[];
            const totalPages = Math.ceil(total / pageSize);
            return {
                  results: ranked,
                  pagination: {
                        total,
                        page: currentPage,
                        limit: pageSize,
                        totalPages,
                        hasNextPage: currentPage < totalPages,
                        hasPrevPage: false,
                  },
            };
      }

      const sortOptions: Record<string, 1 | -1> = {
            [sortBy]: sortOrder === 'desc' ? -1 : 1,
      };

      const [results, total] = await Promise.all([
            MasterCatalogue.find(filter, projection).sort(sortOptions).skip(skip).limit(pageSize).lean(),
            MasterCatalogue.countDocuments(filter),
      ]);

      if (total === 0) {
            const localResult = searchLocalCatalogue(params);
            if (localResult.pagination.total > 0) {
                  return localResult;
            }
      }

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

/**
 * Returns variant attribute choices + colour variations with thumbnails for a model family
 */
const getModelVariants = async (params: { model: string; brand?: string; category?: string }) => {
      const searchRes = await searchCatalogue({
            model: params.model,
            brand: params.brand,
            category: params.category,
            limit: 100,
            page: 1,
      });

      const variants = searchRes.results || [];
      const storages = Array.from(new Set(variants.map((v) => v.storage).filter(Boolean) as string[]))
            .sort((a, b) => parseStorageSizeMb(a) - parseStorageSizeMb(b));
      const colours = Array.from(new Set(variants.map((v) => v.colour).filter(Boolean) as string[]));
      const connectivities = Array.from(new Set(variants.map((v) => v.connectivity).filter(Boolean) as string[]));

      const colourMap = new Map<
            string,
            { colour: string; imageUrl?: string; barcode?: string; sampleItem: IMasterCatalogue }
      >();
      for (const v of variants) {
            if (!v.colour) continue;
            const key = v.colour.toLowerCase().trim();
            const existing = colourMap.get(key);
            if (!existing || (!existing.imageUrl && v.imageUrl)) {
                  colourMap.set(key, {
                        colour: v.colour,
                        imageUrl: v.imageUrl,
                        barcode: v.ean || v.upc || v.barcode,
                        sampleItem: v,
                  });
            }
      }

      return {
            model: params.model,
            totalVariants: variants.length,
            storages,
            colours,
            connectivities,
            variations: Array.from(colourMap.values()),
            variants,
      };
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Retrieve single complete product variant details by Mongo ID
 */
const getById = async (id: string): Promise<IMasterCatalogue> => {
      if (!Types.ObjectId.isValid(id)) {
            throw new AppError('Invalid catalogue item ID', 400);
      }

      const item = await MasterCatalogue.findById(id).lean();
      if (!item) {
            throw new AppError('Master catalogue item not found', 404);
      }

      return item;
};

/**
 * Save or update a product variant into the master catalogue
 * (Used when a shopkeeper confirms an unlisted or external lookup item)
 */
const saveVariant = async (data: Partial<IMasterCatalogue>): Promise<IMasterCatalogue> => {
      const barcode = String(data.barcode || data.ean || data.upc || '').trim();
      if (!barcode) {
            throw new AppError('Barcode (or EAN/UPC) is required to save catalogue item', 400);
      }

      const cleanModel = String(data.model || '').trim();
      const cleanDeviceName = String(data.deviceName || `${data.brand || ''} ${cleanModel}`).trim();

      const payload: Partial<IMasterCatalogue> = {
            ...data,
            barcode,
            model: cleanModel || cleanDeviceName,
            deviceName: cleanDeviceName || cleanModel,
            brand: String(data.brand || 'Apple').trim(),
            sourceStatus: data.sourceStatus || 'user-verified',
            autoFillApproved: typeof data.autoFillApproved === 'boolean' ? data.autoFillApproved : true,
      };

      // Normalise barcode representations if missing
      if (/^\d{12}$/.test(barcode) && !payload.upc) payload.upc = barcode;
      if (/^\d{13}$/.test(barcode) && !payload.ean) payload.ean = barcode;
      if (/^\d{14}$/.test(barcode) && !payload.gtin14) payload.gtin14 = barcode;

      const updated = await MasterCatalogue.findOneAndUpdate(
            { barcode },
            { $set: payload },
            { upsert: true, new: true, runValidators: true }
      ).lean();

      return updated;
};

/**
 * Bulk upsert variants (Used by catalogue import/seeding scripts)
 */
const bulkUpsert = async (
      items: Partial<IMasterCatalogue>[]
): Promise<{ insertedCount: number; modifiedCount: number; total: number }> => {
      if (!items || items.length === 0) {
            return { insertedCount: 0, modifiedCount: 0, total: 0 };
      }

      const operations = items
            .map((item) => {
                  const barcode = String(item.barcode || item.ean || item.upc || '').trim();
                  if (!barcode) return null;

                  return {
                        updateOne: {
                              filter: { barcode },
                              update: {
                                    $set: {
                                          ...item,
                                          barcode,
                                          updatedAt: new Date(),
                                    },
                                    $setOnInsert: {
                                          createdAt: new Date(),
                                    },
                              },
                              upsert: true,
                        },
                  };
            })
            .filter((op): op is NonNullable<typeof op> => op !== null);

      if (operations.length === 0) {
            return { insertedCount: 0, modifiedCount: 0, total: 0 };
      }

      const result = await MasterCatalogue.bulkWrite(operations as any, { ordered: false });

      return {
            insertedCount: result.upsertedCount,
            modifiedCount: result.modifiedCount,
            total: operations.length,
      };
};

/**
 * Get statistics of the master catalogue
 */
const getStats = async () => {
      if (!isDbConnected()) {
            return getLocalCatalogueStats();
      }

      const [totalCount, brands, categories, autoApprovedCount] = await Promise.all([
            MasterCatalogue.countDocuments({ isActive: true }),
            MasterCatalogue.distinct('brand', { isActive: true }),
            MasterCatalogue.distinct('category', { isActive: true }),
            MasterCatalogue.countDocuments({ isActive: true, autoFillApproved: true }),
      ]);

      if (totalCount === 0) {
            return getLocalCatalogueStats();
      }

      return {
            totalItems: totalCount,
            totalBrands: brands.length,
            brands,
            totalCategories: categories.length,
            categories,
            autoFillApprovedCount: autoApprovedCount,
            reviewPendingCount: totalCount - autoApprovedCount,
      };
};

export default {
      findByBarcode,
      findCandidatesByBarcode,
      searchCatalogue,
      getModelVariants,
      getById,
      saveVariant,
      bulkUpsert,
      getStats,
      normalizeBarcodeVariants,
      validateGtinCheckDigit,
};
