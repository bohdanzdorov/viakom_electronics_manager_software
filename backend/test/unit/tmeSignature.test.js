const crypto = require('crypto');
const { signTmeRequest, buildStrictRFC3986 } = require('../../src/services/tmeService');

describe('buildStrictRFC3986', () => {
  it('encodes the characters encodeURIComponent leaves alone', () => {
    expect(buildStrictRFC3986("a!b'c(d)e*f")).toBe('a%21b%27c%28d%29e%2Af');
  });

  it('encodes spaces, slashes and brackets', () => {
    expect(buildStrictRFC3986('SymbolList[0]')).toBe('SymbolList%5B0%5D');
    expect(buildStrictRFC3986('a b/c')).toBe('a%20b%2Fc');
  });
});

describe('signTmeRequest', () => {
  // The signature base is written out by hand here, following TME's API docs,
  // so a refactor of the signing code can't silently change the format.
  it('signs POST&<url>&<sorted params> with HMAC-SHA1 (base64)', () => {
    const url = 'https://api.tme.eu/Products/Search.json';
    const params = { SearchPlain: 'NE555', Country: 'US', Token: 'tok', Language: 'EN' };

    const expectedBase =
      'POST&https%3A%2F%2Fapi.tme.eu%2FProducts%2FSearch.json&' +
      'Country%3DUS%26Language%3DEN%26SearchPlain%3DNE555%26Token%3Dtok';
    const expected = crypto.createHmac('sha1', 'secret').update(expectedBase).digest('base64');

    expect(signTmeRequest(url, params, 'secret')).toBe(expected);
  });

  it('does not depend on the order params were added in', () => {
    const url = 'https://api.tme.eu/Products/GetPricesAndStocks.json';
    const a = signTmeRequest(url, { 'SymbolList[0]': 'X', Country: 'US', Token: 't' }, 's');
    const b = signTmeRequest(url, { Token: 't', Country: 'US', 'SymbolList[0]': 'X' }, 's');
    expect(a).toBe(b);
  });

  it('changes when the secret changes', () => {
    const url = 'https://api.tme.eu/Products/Search.json';
    const params = { SearchPlain: 'NE555', Token: 't' };
    expect(signTmeRequest(url, params, 'one')).not.toBe(signTmeRequest(url, params, 'two'));
  });
});
