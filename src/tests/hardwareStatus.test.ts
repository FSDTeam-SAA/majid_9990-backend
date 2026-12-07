import assert from 'assert';
import http from 'http';
import app from '../app';
import { buildRyftTerminalSummary } from '../modules/payment/payment.service';

const requestStatus = (server: http.Server, path: string): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      reject(new Error('Invalid server address'));
      return;
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method: 'GET',
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += String(chunk);
        });
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });

const runTests = async () => {
  console.log('Running Backend Health & Ryft Terminal Status Tests...\n');

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const rootHealth = await requestStatus(server, '/health');
    assert.strictEqual(rootHealth.status, 204, 'GET /health must return 204');
    assert.strictEqual(rootHealth.body, '', 'GET /health must return empty body');

    const v1Health = await requestStatus(server, '/api/v1/health');
    assert.strictEqual(v1Health.status, 204, 'GET /api/v1/health must return 204');
    assert.strictEqual(v1Health.body, '', 'GET /api/v1/health must return empty body');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }

  const connected = buildRyftTerminalSummary({
    accountId: 'acc_123',
    accountStatus: 'enabled',
    payoutsEnabled: true,
    isConfigured: true,
    isSandbox: false,
    lastPaymentAt: new Date('2026-12-07T12:41:00.000Z'),
  });
  assert.strictEqual(connected.connected, true);
  assert.strictEqual(connected.status, 'connected');
  assert.strictEqual(connected.detail, 'Online');
  assert.strictEqual(connected.lastPaymentAt, '2026-12-07T12:41:00.000Z');

  const pending = buildRyftTerminalSummary({
    accountId: 'acc_123',
    accountStatus: 'pending',
    payoutsEnabled: false,
    isConfigured: true,
    isSandbox: false,
  });
  assert.strictEqual(pending.connected, false);
  assert.strictEqual(pending.status, 'attention');

  const notSetup = buildRyftTerminalSummary({
    accountId: null,
    accountStatus: 'not_created',
    payoutsEnabled: false,
    isConfigured: true,
    isSandbox: false,
  });
  assert.strictEqual(notSetup.connected, false);
  assert.strictEqual(notSetup.status, 'not_setup');

  const terminalOnline = buildRyftTerminalSummary({
    accountId: 'acc_123',
    accountStatus: 'enabled',
    payoutsEnabled: true,
    isConfigured: true,
    isSandbox: false,
    terminals: [{ id: 'term_1', name: 'WisePOS E', status: 'online' }],
  });
  assert.strictEqual(terminalOnline.connected, true);
  assert.strictEqual(terminalOnline.label, 'WisePOS E');

  console.log('All Backend Health & Ryft Terminal Status Tests passed.');
};

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
