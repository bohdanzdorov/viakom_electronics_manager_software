const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const nock = require('nock');

const app = require('../../src/app');
const { _resetCache } = require('../../src/controllers/exchangeRateController');

describe('GET /api/health', () => {
  it('200', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.message).toBe('Server is running normally');
  });
});

describe('/api/coefficients', () => {
  let tempDir;

  beforeEach(() => {
    // Never touch the real coefficients.json from tests.
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viakom-coeff-'));
    process.env.COEFF_FILE = path.join(tempDir, 'coefficients.json');
  });

  afterEach(() => {
    delete process.env.COEFF_FILE;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('GET returns defaults when no file exists yet', async () => {
    const res = await request(app).get('/api/coefficients').expect(200);
    expect(res.body).toEqual({ mouser: 1.5, tme: 1.5, digikey: 1.5 });
  });

  it('POST saves the coefficients and GET returns them', async () => {
    const coeffs = { mouser: 1.2, tme: 1.3, digikey: 1.4 };

    const saved = await request(app).post('/api/coefficients').send(coeffs).expect(200);
    expect(saved.body.coefficients).toEqual(coeffs);

    const res = await request(app).get('/api/coefficients').expect(200);
    expect(res.body).toEqual(coeffs);
  });

  it('POST returns 500 when the file cannot be written', async () => {
    process.env.COEFF_FILE = path.join(tempDir, 'missing-folder', 'coefficients.json');

    const res = await request(app).post('/api/coefficients').send({ mouser: 2 }).expect(500);
    expect(res.body.message).toBe('Failed to update coefficients');
  });

  it('GET returns 500 when the file is corrupted', async () => {
    fs.writeFileSync(process.env.COEFF_FILE, '{ not json');
    await request(app).get('/api/coefficients').expect(500);
  });
});

describe('GET /api/exchange-rate', () => {
  // Only matches a request for the USD rate in JSON, so asking for anything else fails the test.
  const nbu = () => nock('https://bank.gov.ua')
    .get('/NBUStatService/v1/statdirectory/exchange')
    .query((q) => q.valcode === 'USD' && 'json' in q);

  beforeEach(() => _resetCache());

  afterEach(() => jest.useRealTimers());

  // Fakes only the clock (Date), so HTTP and timers used by supertest keep working.
  const setToday = (isoDate) => jest.useFakeTimers({
    now: new Date(isoDate),
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout',
      'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance']
  });

  it('fetches the USD rate from NBU', async () => {
    nbu().reply(200, [{ r030: 840, cc: 'USD', rate: 41.5, exchangedate: '10.12.2026' }]);

    const res = await request(app).get('/api/exchange-rate').expect(200);
    expect(res.body).toMatchObject({ rate: 41.5, date: '10.12.2026' });
  });

  it('caches the rate for the rest of the day', async () => {
    const scope = nbu().times(2).reply(200, [{ rate: 41.5, exchangedate: '10.12.2026' }]);

    await request(app).get('/api/exchange-rate').expect(200);
    await request(app).get('/api/exchange-rate').expect(200);

    // Only one of the two allowed NBU calls was used.
    expect(scope.pendingMocks()).toHaveLength(1);
  });

  it('fetches again on the next day (Kyiv time)', async () => {
    setToday('2026-12-09T10:00:00Z');
    nbu().reply(200, [{ rate: 41.5, exchangedate: '09.12.2026' }]);
    await request(app).get('/api/exchange-rate').expect(200);

    setToday('2026-12-10T10:00:00Z');
    nbu().reply(200, [{ rate: 42.0, exchangedate: '10.12.2026' }]);
    const res = await request(app).get('/api/exchange-rate').expect(200);

    expect(res.body).toMatchObject({ rate: 42.0, date: '10.12.2026' });
  });

  it('keeps yesterday\'s rate when NBU is down today', async () => {
    setToday('2026-12-09T10:00:00Z');
    nbu().reply(200, [{ rate: 41.5, exchangedate: '09.12.2026' }]);
    await request(app).get('/api/exchange-rate').expect(200);

    setToday('2026-12-10T10:00:00Z');
    nbu().reply(503);
    const res = await request(app).get('/api/exchange-rate').expect(200);

    expect(res.body).toMatchObject({ rate: 41.5, date: '09.12.2026' });
  });

  it('falls back to 40.0 when NBU is down and nothing is cached', async () => {
    nbu().reply(503);

    const res = await request(app).get('/api/exchange-rate').expect(200);
    expect(res.body).toEqual({ rate: 40.0, date: 'Default (Error fetching)' });
  });
});
