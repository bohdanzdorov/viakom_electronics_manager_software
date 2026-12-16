const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const nock = require('nock');

const app = require('../../src/app');
const { describeStorage, REDIS_KEY } = require('../../src/services/coefficientStore');

const REDIS_URL = 'https://test-redis.upstash.io';
const REDIS_TOKEN = 'test-upstash-token';

/**
 * Fake Upstash REST API: keeps values in `data` and answers GET/SET commands
 * sent as JSON arrays, only with the right token. `calls` records the commands.
 */
const fakeUpstash = (data = {}) => {
  const calls = [];
  nock(REDIS_URL)
    .persist()
    .post('/')
    .reply(function (uri, command) {
      calls.push(command);
      if (this.req.headers.authorization !== `Bearer ${REDIS_TOKEN}`) {
        return [401, { error: 'WRONGPASS invalid password' }];
      }
      const [name, key, value] = command;
      if (name === 'GET') return [200, { result: key in data ? data[key] : null }];
      if (name === 'SET') {
        data[key] = value;
        return [200, { result: 'OK' }];
      }
      return [400, { error: `ERR unknown command ${name}` }];
    });
  return { data, calls };
};

describe('/api/coefficients with Upstash Redis', () => {
  let tempDir;

  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = REDIS_URL;
    process.env.UPSTASH_REDIS_REST_TOKEN = REDIS_TOKEN;
    // If anything still wrote the file, it would land here (and be caught below).
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viakom-coeff-'));
    process.env.COEFF_FILE = path.join(tempDir, 'coefficients.json');
  });

  afterEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.COEFF_FILE;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('GET returns the defaults when nothing is saved yet', async () => {
    fakeUpstash();
    const res = await request(app).get('/api/coefficients').expect(200);
    expect(res.body).toEqual({ mouser: 1.5, tme: 1.5, digikey: 1.5 });
  });

  it('POST saves to Redis (not the file) and GET returns the saved values', async () => {
    const { data } = fakeUpstash();
    const coeffs = { mouser: 1.2, tme: 1.3, digikey: 1.4 };

    await request(app).post('/api/coefficients').send(coeffs).expect(200);

    expect(JSON.parse(data[REDIS_KEY])).toEqual(coeffs);
    expect(fs.existsSync(process.env.COEFF_FILE)).toBe(false);
    const res = await request(app).get('/api/coefficients').expect(200);
    expect(res.body).toEqual(coeffs);
  });

  it('GET returns what another server instance saved earlier (survives restarts)', async () => {
    fakeUpstash({ [REDIS_KEY]: JSON.stringify({ mouser: 2, tme: 2.5, digikey: 3 }) });
    const res = await request(app).get('/api/coefficients').expect(200);
    expect(res.body).toEqual({ mouser: 2, tme: 2.5, digikey: 3 });
  });

  it('accepts the URL with a trailing slash', async () => {
    process.env.UPSTASH_REDIS_REST_URL = `${REDIS_URL}/`;
    fakeUpstash({ [REDIS_KEY]: JSON.stringify({ mouser: 2, tme: 2, digikey: 2 }) });
    await request(app).get('/api/coefficients').expect(200);
  });

  it('POST with invalid values is rejected and nothing is written', async () => {
    const saved = JSON.stringify({ mouser: 1.2, tme: 1.3, digikey: 1.4 });
    const { data, calls } = fakeUpstash({ [REDIS_KEY]: saved });

    await request(app).post('/api/coefficients').send({ mouser: 50, tme: 1, digikey: 1 }).expect(400);

    expect(calls).toEqual([]);
    expect(data[REDIS_KEY]).toBe(saved);
  });

  it.each([
    ['not JSON', '{ not json'],
    ['out of range', JSON.stringify({ mouser: 50, tme: 1.3, digikey: 1.4 })],
    ['missing a supplier', JSON.stringify({ mouser: 1.2, tme: 1.3 })]
  ])('GET answers 500 when the stored value is %s, so the app warns instead of using it', async (_, stored) => {
    fakeUpstash({ [REDIS_KEY]: stored });
    const res = await request(app).get('/api/coefficients').expect(500);
    expect(res.body.message).toBe('Failed to read coefficients');
  });

  it('answers 500 on both routes when the token is wrong', async () => {
    process.env.UPSTASH_REDIS_REST_TOKEN = 'wrong-token';
    fakeUpstash();

    const read = await request(app).get('/api/coefficients').expect(500);
    expect(read.body.message).toBe('Failed to read coefficients');
    const write = await request(app).post('/api/coefficients').send({ mouser: 2, tme: 2, digikey: 2 }).expect(500);
    expect(write.body.message).toBe('Failed to update coefficients');
    expect(console.error).toHaveBeenCalledWith('Error writing coefficients:', expect.objectContaining({
      message: expect.stringContaining('WRONGPASS')
    }));
  });

  it('answers 500 when Upstash cannot be reached', async () => {
    nock(REDIS_URL).post('/').times(2).replyWithError('connect ECONNREFUSED');

    await request(app).get('/api/coefficients').expect(500);
    await request(app).post('/api/coefficients').send({ mouser: 2, tme: 2, digikey: 2 }).expect(500);
  });

  it('answers 500 when Upstash returns something that is not JSON', async () => {
    nock(REDIS_URL).post('/').reply(502, '<html>Bad gateway</html>');
    await request(app).get('/api/coefficients').expect(500);
  });
});

describe('describeStorage (start-up log)', () => {
  afterEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it('says Upstash is used when both settings are present', () => {
    process.env.UPSTASH_REDIS_REST_URL = REDIS_URL;
    process.env.UPSTASH_REDIS_REST_TOKEN = REDIS_TOKEN;
    expect(describeStorage()).toBe('Coefficients are stored in Upstash Redis.');
  });

  it('warns that the file is lost on restart when Upstash is not set up', () => {
    expect(describeStorage()).toMatch(/^Coefficients are stored in .*coefficients\.json; on a hosted server they are lost when it restarts\.$/);
  });

  it('points out when only one of the two settings is present', () => {
    process.env.UPSTASH_REDIS_REST_URL = REDIS_URL;
    expect(describeStorage()).toMatch(/^Only one of UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN is set\. Coefficients are stored in /);
  });
});
