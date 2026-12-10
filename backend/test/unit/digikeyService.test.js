const nock = require('nock');
const { searchDigikey, _resetTokenCache } = require('../../src/services/digikeyService');
const {
  digikeyToken,
  digikeyPart,
  digikeyFound,
  digikeyNotFound
} = require('../helpers/suppliers');

describe('searchDigikey', () => {
  beforeEach(() => _resetTokenCache());

  it('returns stock, the price for the requested quantity, url and manufacturer', async () => {
    digikeyToken();
    digikeyFound('BSS138');

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 10 }]);

    expect(result).toEqual({
      name: 'BSS138',
      digikey: {
        inStock: '2500',
        price: 0.35,
        url: 'https://www.digikey.com/en/products/detail/part',
        manufacturer: 'TE Connectivity'
      }
    });
  });

  it('uses the exact match, not the keyword Products', async () => {
    digikeyToken();
    digikeyFound('BSS138', {
      exactMatches: [digikeyPart({ manufacturer: 'onsemi' })],
      products: [digikeyPart({ manufacturer: 'Somebody else' })]
    });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey.manufacturer).toBe('onsemi');
  });

  // Keyword results can be a different part, so they are deliberately not shown
  // until the UI can mark them as uncertain (docs/IMPROVEMENTS.md §4).
  it('reports Not found when there are only keyword Products (ExactMatches is [])', async () => {
    digikeyToken();
    digikeyFound('BSS138', { exactMatches: [], products: [digikeyPart({ manufacturer: 'Nexperia' })] });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey).toEqual({ inStock: '0', price: 'N/A', error: 'Not found' });
  });

  it('reports Not found when ExactMatches is missing', async () => {
    digikeyToken();
    nock('https://api.digikey.com')
      .post('/products/v4/search/keyword')
      .reply(200, { Products: [digikeyPart({ manufacturer: 'Nexperia' })] });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey).toEqual({ inStock: '0', price: 'N/A', error: 'Not found' });
  });

  it('falls back to the top-level UnitPrice when there is no price list', async () => {
    digikeyToken();
    digikeyFound('BSS138', {
      exactMatches: [{ ...digikeyPart(), ProductVariations: [{ StandardPricing: [] }], UnitPrice: 0.99 }]
    });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey.price).toBe(0.99);
  });

  it('uses the top-level UnitPrice when the part has no variations', async () => {
    digikeyToken();
    const { ProductVariations: _unused, ...partWithoutVariations } = digikeyPart();
    digikeyFound('BSS138', { exactMatches: [{ ...partWithoutVariations, UnitPrice: 1.25 }] });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey.price).toBe(1.25);
  });

  it('reports N/A price when there is no pricing at all', async () => {
    digikeyToken();
    const { ProductVariations: _unused, ...partWithoutVariations } = digikeyPart();
    digikeyFound('BSS138', { exactMatches: [partWithoutVariations] });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey.price).toBe('N/A');
  });

  it('reports 0 in stock when nothing is available', async () => {
    digikeyToken();
    digikeyFound('BSS138', { exactMatches: [digikeyPart({ quantityAvailable: 0 })] });

    const [result] = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
    expect(result.digikey.inStock).toBe('0');
  });

  it('marks a part as not found', async () => {
    digikeyToken();
    digikeyNotFound('NOPE-123');

    const [result] = await searchDigikey([{ name: 'NOPE-123', quantity: 1 }]);
    expect(result.digikey).toEqual({ inStock: '0', price: 'N/A', error: 'Not found' });
  });

  it('requests the OAuth token once and reuses it', async () => {
    const tokenScope = digikeyToken({ token: 'abc' });
    const search = nock('https://api.digikey.com', {
      reqheaders: { authorization: 'Bearer abc', 'x-digikey-client-id': 'test-digikey-id' }
    })
      .post('/products/v4/search/keyword')
      .times(2)
      .reply(200, { ExactMatches: [], Products: [] });

    await searchDigikey([{ name: 'A', quantity: 1 }]);
    await searchDigikey([{ name: 'B', quantity: 1 }]);

    expect(tokenScope.isDone()).toBe(true);
    expect(search.isDone()).toBe(true);
  });

  it('reports authentication failure for every component', async () => {
    nock('https://api.digikey.com').post('/v1/oauth2/token').reply(401, { error: 'invalid_client' });

    const results = await searchDigikey([{ name: 'A', quantity: 1 }, { name: 'B', quantity: 1 }]);
    expect(results).toEqual([
      { name: 'A', digikey: { error: 'Authentication Failed' } },
      { name: 'B', digikey: { error: 'Authentication Failed' } }
    ]);
  });

  it('keeps going after one failed search', async () => {
    digikeyToken();
    nock('https://api.digikey.com')
      .post('/products/v4/search/keyword', (body) => body.Keywords === 'BROKEN')
      .reply(500);
    digikeyFound('BSS138');

    const results = await searchDigikey([{ name: 'BROKEN', quantity: 1 }, { name: 'BSS138', quantity: 1 }]);
    expect(results[0].digikey).toEqual({ error: 'API Request Failed' });
    expect(results[1].digikey.inStock).toBe('2500');
  });

  it('returns stubs without calling the API when credentials are missing', async () => {
    const saved = process.env.DIGIKEY_CLIENT_SECRET;
    delete process.env.DIGIKEY_CLIENT_SECRET;
    try {
      const results = await searchDigikey([{ name: 'BSS138', quantity: 1 }]);
      expect(results).toEqual([{ name: 'BSS138', digikey: { error: 'Credentials missing' } }]);
    } finally {
      process.env.DIGIKEY_CLIENT_SECRET = saved;
    }
  });
});
