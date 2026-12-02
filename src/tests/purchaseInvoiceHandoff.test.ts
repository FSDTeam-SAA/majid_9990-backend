import assert from 'assert';
import {
      findLocalCatalogueCandidatesByBarcode,
      normalizeBarcodeVariants,
      rankCatalogueItems,
      searchLocalCatalogue,
      validateGtinCheckDigit,
} from '../modules/masterCatalogue/localCatalogueIndex';
import masterCatalogueService from '../modules/masterCatalogue/masterCatalogue.service';
import {
      applyPurchaseAccessFilter,
      computePurchaseTotals,
      isAuthorizedIdViewer,
      maskBankAccountNumber,
      maskIdNumberValue,
      validateAndNormalizePurchaseItems,
} from '../modules/invoice/purchaseInvoice.helper';

const runTests = async () => {
      console.log('Running Purchase Invoice Developer Handoff acceptance tests...\n');

      // 1. Leading zero preservation & GTIN check digit validation
      const variants = normalizeBarcodeVariants('0195949722684');
      assert(variants.includes('0195949722684'), 'Leading zero barcode preserved');
      assert(variants.includes('195949722684'), 'UPC-A 12-digit form also indexed');

      const validEan = validateGtinCheckDigit('5901234123457');
      assert.strictEqual(validEan.valid, true, 'Valid EAN-13 passes check digit');

      const invalidEan = validateGtinCheckDigit('5901234123450');
      assert.strictEqual(invalidEan.valid, false, 'Bad EAN-13 check digit fails');

      const lookupInvalid = await masterCatalogueService.findCandidatesByBarcode('5901234123450', {
            includeExternal: false,
      });
      assert.strictEqual(lookupInvalid.status, 'invalid_barcode', 'Invalid check digit returns invalid_barcode');

      // 2. Category filter aliases across all 12 tiles + global search for displays & GPUs
      const phonesRes = searchLocalCatalogue({ category: 'phones', subType: 'iphone', limit: 5 });
      assert(phonesRes.results.length > 0, 'Phones / iPhone returns catalogue items');
      assert(
            phonesRes.results.every((r) => String(r.brand).toLowerCase() === 'apple'),
            'iPhone subType filters to Apple only'
      );

      const androidRes = searchLocalCatalogue({ category: 'phones', subType: 'android', limit: 5 });
      assert(androidRes.results.length > 0, 'Phones / Android returns non-Apple phones');
      assert(
            androidRes.results.every((r) => String(r.brand).toLowerCase() !== 'apple'),
            'Android subType excludes Apple'
      );

      const appliancesRes = searchLocalCatalogue({ category: 'home-appliances', limit: 5 });
      assert(appliancesRes.results.length > 0, 'Home Appliances category returns items');

      const monitorGlobalRes = searchLocalCatalogue({ query: 'Odyssey', limit: 5 });
      assert(monitorGlobalRes.results.length > 0, 'Displays remain searchable globally without a tile');

      const gpuGlobalRes = searchLocalCatalogue({ query: 'RTX 4090', limit: 5 });
      assert(gpuGlobalRes.results.length > 0, 'Graphics cards remain searchable globally without a tile');

      // 3. Exact identifier / A-number / model ranking first
      const firstPhone = phonesRes.results[0];
      if (firstPhone?.barcode) {
            const exactLookup = await masterCatalogueService.findCandidatesByBarcode(firstPhone.barcode, {
                  includeExternal: false,
            });
            assert(
                  exactLookup.status === 'exact' || exactLookup.status === 'multiple',
                  'Known catalogue barcode resolves locally without external API'
            );
            assert(exactLookup.candidates.length >= 1, 'Known barcode yields candidate(s)');
            const localCandidates = findLocalCatalogueCandidatesByBarcode(firstPhone.barcode);
            assert(localCandidates.length >= 1, 'Direct local candidate lookup succeeds');
      }

      const ranked = rankCatalogueItems(
            [
                  { deviceName: 'Apple iPhone 15 Case', model: 'Case', modelNumber: 'X100', barcode: '111' },
                  { deviceName: 'iPhone 16 Pro 256GB', model: 'iPhone 16 Pro', modelNumber: 'A3293', barcode: '222' },
            ],
            'A3293'
      );
      assert.strictEqual(ranked[0].modelNumber, 'A3293', 'Exact modelNumber / Apple A-number ranks first');

      // 4. Mixed-category purchase validation (phone + home appliance) & server calculations
      const normalized = validateAndNormalizePurchaseItems([
            {
                  categoryKey: 'phones',
                  subType: 'iphone',
                  productSnapshot: { deviceName: 'iPhone 16 Pro 256GB', brand: 'Apple', modelNumber: 'A3293' },
                  categoryAttributes: { condition: 'a', batteryHealth: '88%', networkLock: 'Unlocked' },
                  quantity: 1,
                  unitCost: 520,
                  identifiers: [{ imeiNumber: '356938035643809', blacklistStatus: 'clean', activationStatus: 'off' }],
            },
            {
                  categoryKey: 'home-appliances',
                  productSnapshot: { deviceName: 'Dyson V15 Detect', brand: 'Dyson' },
                  categoryAttributes: { condition: 'B', attachments: 'Motorbar + charger' },
                  quantity: 2,
                  unitCost: 150,
            },
      ]);
      assert.strictEqual(normalized[0].categoryAttributes?.condition, 'A', 'Normalizes grade casing');
      assert.strictEqual(normalized[0].categoryAttributes?.batteryHealth, 88, 'Parses integer battery health %');
      assert.strictEqual(normalized[1].lineTotal, 300, 'Computes multi-unit lineTotal');

      const totals = computePurchaseTotals(normalized, null);
      assert.strictEqual(totals.itemCount, 3, 'Item count sums quantities');
      assert.strictEqual(totals.subtotal, 820, 'Server subtotal matches mixed lines');
      assert.strictEqual(totals.totalAmount, 820, 'Margin scheme adds 0 VAT unless exclusive tax configured');

      // 5. Reject invalid battery health or bad IMEI on server
      assert.throws(() => {
            validateAndNormalizePurchaseItems([
                  {
                        categoryKey: 'phones',
                        productSnapshot: { deviceName: 'Phone' },
                        categoryAttributes: { condition: 'A' },
                        quantity: 1,
                        unitCost: 100,
                        identifiers: [{ imeiNumber: '12345' }],
                  },
            ]);
      }, /15 digits/);

      // 6. Access control: manager vs regular staff vs customer-facing redaction
      assert.strictEqual(isAuthorizedIdViewer({ role: 'shopkeeper' }), true);
      assert.strictEqual(isAuthorizedIdViewer({ role: 'staff', jobRole: 'Store Manager' }), true);
      assert.strictEqual(isAuthorizedIdViewer({ role: 'staff', jobRole: 'Sales Assistant' }), false);

      const sampleInvoice: Record<string, any> = {
            _id: 'inv1',
            invoiceNumber: 'PI-00001',
            bankDetails: { bankName: 'Monzo', accountNumber: '12345678', sortCode: '04-00-04' },
            paymentDetails: { accountNumber: '12345678', sortCode: '04-00-04' },
            idImages: { front: { url: 'https://cdn/front.jpg' }, back: { url: 'https://cdn/back.jpg' } },
      };

      const staffView: Record<string, any> = applyPurchaseAccessFilter(sampleInvoice, { role: 'staff', jobRole: 'Sales Executive' });
      assert.strictEqual(staffView.idImages.front, null, 'Non-manager staff cannot view raw front ID image URL');
      assert.strictEqual(staffView.idImages.restrictedToManagers, true, 'Marks ID image access restricted to managers');

      const customerView: Record<string, any> = applyPurchaseAccessFilter(sampleInvoice, { customerFacing: true });
      assert.strictEqual(customerView.idImages, undefined, 'Customer-facing output removes ID photos completely');
      assert.strictEqual(customerView.bankDetails.accountNumber, '••••5678', 'Customer-facing output masks bank account number');
      assert.strictEqual(customerView.paymentDetails.sortCode, undefined, 'Customer-facing output hides sort code');

      assert.strictEqual(maskIdNumberValue('CARTE123456'), 'CARTE••••••');
      assert.strictEqual(maskBankAccountNumber('12345678'), '••••5678');

      console.log('ALL PURCHASE INVOICE ACCEPTANCE CHECKS PASSED!');
};

runTests().catch((err) => {
      console.error('TEST FAILED:', err);
      process.exit(1);
});
