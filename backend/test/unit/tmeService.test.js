const nock = require('nock');
const { searchTME } = require('../../src/services/tmeService');
const { tmeFound, tmeNotFound } = require('../helpers/suppliers');

describe('searchTME', () => {
  it('searches, then fetches price and stock for the found symbol', async () => {
    tmeFound('1N4148W-TP', {
      symbol: '1N4148W-TP-MCC',
      producer: 'MICRO COMMERCIAL COMPONENTS',
      amount: 12000,
      priceList: [{ Amount: 1, PriceValue: 0.05 }, { Amount: 100, PriceValue: 0.02 }]
    });

    const [result] = await searchTME([{ name: '1N4148W-TP', quantity: 150 }]);

    expect(result).toEqual({
      name: '1N4148W-TP',
      tme: {
        inStock: '12000',
        price: '$0.02',
        url: 'https://www.tme.eu/en/details/1N4148W-TP-MCC',
        manufacturer: 'MICRO COMMERCIAL COMPONENTS'
      }
    });
  });

  it('reports 0 in stock when TME sends no stock amount', async () => {
    tmeFound('BSS138', { amount: null });

    const [result] = await searchTME([{ name: 'BSS138', quantity: 1 }]);
    expect(result.tme.inStock).toBe('0');
  });

  it('reports N/A price when TME has no price list', async () => {
    tmeFound('BSS138', { priceList: [] });

    const [result] = await searchTME([{ name: 'BSS138', quantity: 1 }]);
    expect(result.tme.price).toBe('N/A');
  });

  it('marks a part as not found', async () => {
    tmeNotFound('NOPE-123');

    const [result] = await searchTME([{ name: 'NOPE-123', quantity: 1 }]);
    expect(result.tme).toEqual({ inStock: '0', price: 'N/A', error: 'Not found' });
  });

  it('passes TME\'s error status through', async () => {
    nock('https://api.tme.eu')
      .post('/Products/Search.json')
      .reply(403, { Status: 'E_INVALID_SIGNATURE' });

    const [result] = await searchTME([{ name: 'BSS138', quantity: 1 }]);
    expect(result.tme).toEqual({ error: 'E_INVALID_SIGNATURE' });
  });

  it('sends the token and a signature', async () => {
    let sentBody;
    nock('https://api.tme.eu')
      .post('/Products/Search.json', (body) => { sentBody = body; return true; })
      .reply(200, { Data: { ProductList: [] } });

    await searchTME([{ name: 'BSS138', quantity: 1 }]);

    const asString = typeof sentBody === 'string' ? sentBody : new URLSearchParams(sentBody).toString();
    expect(asString).toContain('Token=test-tme-token');
    expect(asString).toMatch(/ApiSignature=/);
  });

  it('returns stubs without calling the API when credentials are missing', async () => {
    const saved = process.env.TME_TOKEN;
    delete process.env.TME_TOKEN;
    try {
      const results = await searchTME([{ name: 'BSS138', quantity: 1 }]);
      expect(results).toEqual([{ name: 'BSS138', tme: { error: 'Credentials missing' } }]);
    } finally {
      process.env.TME_TOKEN = saved;
    }
  });
});
