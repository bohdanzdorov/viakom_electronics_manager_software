const nock = require('nock');
const { searchMouser } = require('../../src/services/mouserService');
const { mouserFound, mouserNotFound, mouserError } = require('../helpers/suppliers');

describe('searchMouser', () => {
  it('returns stock, the price for the requested quantity, url and manufacturer', async () => {
    mouserFound('5750913-7', { availability: '1,234 In Stock' });

    const [result] = await searchMouser([{ name: '5750913-7', quantity: 25 }]);

    expect(result).toEqual({
      name: '5750913-7',
      mouser: {
        inStock: '1234',
        price: '$0.40',
        url: 'https://www.mouser.com/ProductDetail/5750913-7',
        manufacturer: 'TE Connectivity'
      }
    });
  });

  it('reports 0 in stock when availability is missing', async () => {
    mouserFound('BSS138', { availability: null });

    const [result] = await searchMouser([{ name: 'BSS138', quantity: 1 }]);
    expect(result.mouser.inStock).toBe('0');
  });

  it('reports N/A price when there are no price breaks', async () => {
    mouserFound('BSS138', { priceBreaks: [] });

    const [result] = await searchMouser([{ name: 'BSS138', quantity: 1 }]);
    expect(result.mouser.price).toBe('N/A');
  });

  it('marks a part as not found', async () => {
    mouserNotFound('NOPE-123');

    const [result] = await searchMouser([{ name: 'NOPE-123', quantity: 1 }]);
    expect(result.mouser).toEqual({ inStock: '0', price: 'N/A', error: 'Not found' });
  });

  it('keeps going after one failed request', async () => {
    mouserError('BROKEN');
    mouserFound('BSS138');

    const results = await searchMouser([
      { name: 'BROKEN', quantity: 1 },
      { name: 'BSS138', quantity: 1 }
    ]);

    expect(results[0].mouser).toEqual({ error: 'API Request Failed' });
    expect(results[1].mouser.price).toBe('$0.50');
  });

  it('sends the API key and keyword', async () => {
    const scope = nock('https://api.mouser.com')
      .post('/api/v1/search/keyword', (body) => body.SearchByKeywordRequest.keyword === 'BSS138')
      .query({ apiKey: 'test-mouser-key' })
      .reply(200, { SearchResults: { Parts: [] } });

    await searchMouser([{ name: 'BSS138', quantity: 1 }]);
    expect(scope.isDone()).toBe(true);
  });

  it('returns stubs without calling the API when the key is missing', async () => {
    const saved = process.env.MOUSER_API_KEY;
    delete process.env.MOUSER_API_KEY;
    try {
      const results = await searchMouser([{ name: 'BSS138', quantity: 1 }]);
      expect(results).toEqual([{ name: 'BSS138', mouser: { error: 'API key missing' } }]);
    } finally {
      process.env.MOUSER_API_KEY = saved;
    }
  });
});
