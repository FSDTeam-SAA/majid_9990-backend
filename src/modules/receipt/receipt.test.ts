import assert from 'node:assert/strict';
import { computeUnifiedReceipt, toPence } from './receipt.calculator';
import { renderUnifiedReceiptHtml } from './receipt.html';
import { generateTrackingCode } from './receiptCounter.model';
import { ReceiptShopInfo } from './receipt.types';

const shop: ReceiptShopInfo = {
      legalName: 'Mobile Kit Distribution Ltd',
      addressLine1: 'Unit 22, The Liberty Shopping Centre',
      town: 'Romford',
      county: 'Essex',
      postcode: 'RM1 3RL',
      phone: '07777 787771',
      website: 'mkdmobiles.co.uk',
      vatNo: 'GB 123 4567 89',
      companyNo: '12345678',
      currencySymbol: '£',
};

async function runTests() {
      // Case 1: £450 sale, £250 trade-in, £220 cash
      const case1 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-281821',
            issuedAt: '2026-12-06T23:04:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Sarah Ahmed', phone: '07700 900 412', idType: 'driving_licence' },
            soldLines: [{ name: 'Galaxy S25 Ultra 256GB Titanium Black', imei: '356789104512873', qty: 1, unitPriceP: toPence(450) }],
            tradeIns: [{
                  model: 'iPhone 15 Pro',
                  storage: '256GB',
                  colour: 'Natural Titanium',
                  imei: '353912108876540',
                  grade: 'B',
                  batteryPct: 88,
                  checks: { findMyOff: true, blacklistClear: true, noFinance: true, dataWiped: true },
                  valueP: toPence(250),
            }],
            payments: [{ takenAt: '2026-12-06T23:04:00Z', method: 'cash', amountP: toPence(200), cashReceivedP: toPence(220), isToday: true }],
      });
      assert.equal(case1.totals.netP, 20000);
      assert.equal(case1.totals.changeGivenP, 2000);
      assert.equal(case1.totals.stampKind, 'PAID IN FULL');
      assert.equal(case1.totals.stampDashed, false);

      // Case 1b: As above, £100 cash -> Remaining due £100, OWES £100
      const case1b = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-281822',
            issuedAt: '2026-12-06T23:05:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Sarah Ahmed', phone: '07700 900 412', idType: 'driving_licence' },
            soldLines: [{ name: 'Galaxy S25 Ultra', qty: 1, unitPriceP: 45000 }],
            tradeIns: [{
                  model: 'iPhone 15 Pro',
                  checks: { findMyOff: true, blacklistClear: true, noFinance: true, dataWiped: true },
                  valueP: 25000,
            }],
            payments: [{ takenAt: '2026-12-06T23:05:00Z', method: 'cash', amountP: 10000, cashReceivedP: 10000, isToday: true }],
      });
      assert.equal(case1b.totals.netP, 20000);
      assert.equal(case1b.totals.remainingDueP, 10000);
      assert.equal(case1b.totals.stampKind, 'OWES');
      assert.equal(case1b.totals.stampText, 'OWES £100.00');
      assert.equal(case1b.totals.stampDashed, true);

      // Case 2: £300 sale, £650 trade-in -> Paid to customer £350
      const case2 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-281904',
            issuedAt: '2026-12-06T23:19:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Daniel Okafor', phone: '07700 900 873', idType: 'passport' },
            soldLines: [{ name: 'iPhone 13 128GB Midnight', imei: '352094117783216', qty: 1, unitPriceP: 30000 }],
            tradeIns: [{
                  model: 'iPhone 16 Pro Max',
                  storage: '512GB',
                  colour: 'Desert Titanium',
                  imei: '357221405519086',
                  grade: 'A',
                  batteryPct: 97,
                  checks: { findMyOff: true, blacklistClear: true, noFinance: true, dataWiped: true },
                  valueP: 65000,
            }],
            payout: {
                  method: 'bank_transfer',
                  payeeName: 'Daniel Okafor',
                  sortCode: '20-45-77',
                  accountLast4: '4821',
                  reference: '281904 TRADE',
                  amountP: 35000,
            },
      });
      assert.equal(case2.totals.netP, -35000);
      assert.equal(case2.totals.bottomLineLabel, 'Paid to customer');
      assert.equal(case2.totals.bottomLineAmountP, 35000);
      assert.equal(case2.totals.stampKind, 'PAID TO CUSTOMER');

      // Case 3: £40 accessories + £149 repair - £40 deposit, card -> Balance to pay £149
      const case3 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-281937',
            issuedAt: '2026-12-06T23:31:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Aisha Khan', phone: '07700 900 155' },
            soldLines: [
                  { name: 'Tempered glass protector', qty: 1, unitPriceP: 1500 },
                  { name: 'Smart folio case', qty: 1, unitPriceP: 2500 },
            ],
            repairs: [{
                  jobNo: 'RP-1042',
                  device: 'iPad Air (5th gen)',
                  handedIn: true,
                  fault: 'Cracked screen',
                  quoteP: 14900,
            }],
            payments: [
                  { takenAt: '2026-12-02T10:00:00Z', method: 'cash', amountP: 4000, isDeposit: true, isToday: false },
                  { takenAt: '2026-12-06T23:31:00Z', method: 'card', amountP: 14900, cardBrand: 'Visa', cardLast4: '1234', entry: 'contactless', isToday: true },
            ],
      });
      assert.equal(case3.totals.netP, 14900);
      assert.equal(case3.totals.bottomLineAmountP, 14900);
      assert.equal(case3.totals.stampKind, 'PAID IN FULL');

      // Case 4: £129 repair, paid at booking -> Nothing to pay £0.00, ALREADY PAID
      const case4 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-282010',
            issuedAt: '2026-12-06T16:42:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Priya Patel', phone: '07700 900 264' },
            repairs: [{ jobNo: 'RP-1039', device: 'iPad 10th gen', handedIn: true, fault: 'Cracked screen', quoteP: 12900 }],
            payments: [{ takenAt: '2026-12-01T10:15:00Z', method: 'card', amountP: 12900, isDeposit: true, isToday: false }],
      });
      assert.equal(case4.totals.netP, 0);
      assert.equal(case4.totals.bottomLineLabel, 'Nothing to pay');
      assert.equal(case4.totals.stampKind, 'ALREADY PAID');

      // Case 5: £89 repair, £30 deposit -> Balance to pay £59
      const case5 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-282033',
            issuedAt: '2026-12-06T17:05:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Liam Walsh', phone: '07700 900 591' },
            repairs: [{ jobNo: 'RP-1044', device: 'Galaxy S23', handedIn: false, broughtInAt: '2026-12-06T15:20:00Z', fault: 'Back glass smashed', quoteP: 8900 }],
            payments: [
                  { takenAt: '2026-12-03T12:30:00Z', method: 'cash', amountP: 3000, isDeposit: true, isToday: false },
                  { takenAt: '2026-12-06T17:05:00Z', method: 'cash', amountP: 5900, isToday: true },
            ],
      });
      assert.equal(case5.totals.netP, 5900);
      assert.equal(case5.totals.stampKind, 'PAID IN FULL');

      // Case 6: £59 repair, nothing paid before -> Balance to pay £59
      const case6 = computeUnifiedReceipt({
            receiptType: 'sale',
            receiptNumber: 'INV-20261206-282047',
            issuedAt: '2026-12-06T17:26:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Grace Bennett', phone: '07700 900 702' },
            repairs: [{ jobNo: 'RP-1046', device: 'iPhone 13', handedIn: true, itemsLeft: 'SIM tray, phone case', fault: 'Not charging', quoteP: 5900 }],
            payments: [{ takenAt: '2026-12-06T17:26:00Z', method: 'card', amountP: 5900, isToday: true }],
      });
      assert.equal(case6.totals.netP, 5900);
      assert.equal(case6.totals.stampKind, 'PAID IN FULL');

      // Case 7: Booking, £119 quote, £40 deposit -> To pay at collection £79
      const case7 = computeUnifiedReceipt({
            receiptType: 'booking',
            receiptNumber: 'BK-20261206-0148',
            issuedAt: '2026-12-06T14:15:00Z',
            reprintedAt: '2026-12-06T15:00:00Z',
            servedBy: 'Muhammad Majid',
            shop,
            customer: { name: 'Hannah Clarke', phone: '07700 900 446' },
            repairs: [{
                  jobNo: 'RP-1048',
                  device: 'iPhone 15 128GB Black',
                  imeiOrSerial: '356741229018834',
                  bookedAt: '2026-12-06T14:15:00Z',
                  readyBy: '2026-12-07T16:00:00Z',
                  handedIn: true,
                  passcodeGiven: true,
                  findMyOn: true,
                  itemsLeft: 'Clear case',
                  fault: 'Screen cracked after a drop',
                  quoteP: 11900,
            }],
            payments: [{ takenAt: '2026-12-06T14:15:00Z', method: 'cash', amountP: 4000, isDeposit: true, isToday: true }],
            trackingCode: '7K2Q',
            trackingUrl: 'https://imoscan.com/track/RP-1048-7K2Q',
      });
      assert.equal(case7.totals.bottomLineLabel, 'To pay at collection');
      assert.equal(case7.totals.bottomLineAmountP, 7900);
      assert.equal(case7.totals.stampDashed, true);

      // HTML rendering checks (80mm & 58mm, reprint banner, QR + Code 128 barcode)
      const html80 = await renderUnifiedReceiptHtml(case7, { paperWidthMm: 80 });
      assert.ok(html80.includes('width: 576px'));
      assert.ok(html80.includes('COPY, reprinted'));
      assert.ok(html80.includes('imoscan.com/track'));
      assert.ok(html80.includes('<svg'));

      const html58 = await renderUnifiedReceiptHtml(case5, { paperWidthMm: 58 });
      assert.ok(html58.includes('width: 384px'));
      assert.ok(html58.includes('Device not handed in at booking'));

      // Tracking code alphabet check (no 0/O/1/I/L)
      for (let i = 0; i < 50; i++) {
            const code = generateTrackingCode();
            assert.equal(code.length, 4);
            assert.ok(!/[0O1IL]/.test(code), `Unexpected ambiguous char in ${code}`);
      }

      console.log('ALL RECEIPT TESTS PASSED (Cases 1, 1b, 2, 3, 4, 5, 6, 7 + HTML + TrackingCode)');
}

runTests().catch((err) => {
      console.error(err);
      process.exit(1);
});
