/**
 * nock helpers that fake the three supplier APIs with realistic response shapes.
 * Each helper registers interceptors for one component search.
 */
const nock = require('nock');
const qs = require('qs');

const MOUSER = 'https://api.mouser.com';
const TME = 'https://api.tme.eu';
const DIGIKEY = 'https://api.digikey.com';

// TME sends form-encoded bodies; nock may hand them over as a string or parsed object.
const formBody = (body) => (typeof body === 'string' ? qs.parse(body) : body);

// ---------- Mouser ----------
const mouserFound = (keyword, {
  availability = '1,234 In Stock',
  priceBreaks = [{ Quantity: 1, Price: '$0.50' }, { Quantity: 10, Price: '$0.40' }],
  url = `https://www.mouser.com/ProductDetail/${keyword}`,
  manufacturer = 'TE Connectivity'
} = {}) =>
  nock(MOUSER)
    .post('/api/v1/search/keyword', (body) => body.SearchByKeywordRequest?.keyword === keyword)
    .query(true)
    .reply(200, {
      SearchResults: {
        Parts: [{
          Availability: availability,
          PriceBreaks: priceBreaks,
          ProductDetailUrl: url,
          Manufacturer: manufacturer
        }]
      }
    });

const mouserNotFound = (keyword) =>
  nock(MOUSER)
    .post('/api/v1/search/keyword', (body) => body.SearchByKeywordRequest?.keyword === keyword)
    .query(true)
    .reply(200, { SearchResults: { Parts: [] } });

const mouserError = (keyword, status = 500) =>
  nock(MOUSER)
    .post('/api/v1/search/keyword', (body) => body.SearchByKeywordRequest?.keyword === keyword)
    .query(true)
    .reply(status, { Errors: [{ Message: 'Invalid key' }] });

// ---------- TME ----------
const tmeFound = (keyword, {
  symbol = `${keyword}-TME`,
  producer = 'TE CONNECTIVITY',
  amount = 500,
  priceList = [{ Amount: 1, PriceValue: 0.3 }, { Amount: 10, PriceValue: 0.25 }]
} = {}) => {
  nock(TME)
    .post('/Products/Search.json', (body) => formBody(body).SearchPlain === keyword)
    .reply(200, {
      Status: 'OK',
      Data: {
        ProductList: [{
          Symbol: symbol,
          Producer: producer,
          ProductInformationPage: `//www.tme.eu/en/details/${symbol}`
        }]
      }
    });
  nock(TME)
    .post('/Products/GetPricesAndStocks.json', (body) => formBody(body).SymbolList?.[0] === symbol
      || formBody(body)['SymbolList[0]'] === symbol)
    .reply(200, {
      Status: 'OK',
      Data: { ProductList: [{ Symbol: symbol, Amount: amount, PriceList: priceList }] }
    });
};

const tmeNotFound = (keyword) =>
  nock(TME)
    .post('/Products/Search.json', (body) => formBody(body).SearchPlain === keyword)
    .reply(200, { Status: 'OK', Data: { ProductList: [] } });

// ---------- DigiKey ----------
const digikeyToken = ({ token = 'digikey-token', expiresIn = 600 } = {}) =>
  nock(DIGIKEY)
    .post('/v1/oauth2/token')
    .reply(200, { access_token: token, expires_in: expiresIn });

const digikeyPart = ({
  quantityAvailable = 2500,
  pricing = [{ BreakQuantity: 1, UnitPrice: 0.45 }, { BreakQuantity: 10, UnitPrice: 0.35 }],
  url = 'https://www.digikey.com/en/products/detail/part',
  manufacturer = 'TE Connectivity'
} = {}) => ({
  QuantityAvailable: quantityAvailable,
  ProductVariations: [{ StandardPricing: pricing }],
  ProductUrl: url,
  Manufacturer: { Name: manufacturer }
});

const digikeyFound = (keyword, { exactMatches, products } = {}) =>
  nock(DIGIKEY)
    .post('/products/v4/search/keyword', (body) => body.Keywords === keyword)
    .reply(200, {
      ExactMatches: exactMatches ?? [digikeyPart()],
      Products: products ?? []
    });

const digikeyNotFound = (keyword) =>
  nock(DIGIKEY)
    .post('/products/v4/search/keyword', (body) => body.Keywords === keyword)
    .reply(200, { ExactMatches: [], Products: [] });

/** Registers "found" responses at all three suppliers for one component. */
const allSuppliersFound = (keyword) => {
  mouserFound(keyword);
  tmeFound(keyword);
  digikeyFound(keyword);
};

module.exports = {
  mouserFound,
  mouserNotFound,
  mouserError,
  tmeFound,
  tmeNotFound,
  digikeyToken,
  digikeyPart,
  digikeyFound,
  digikeyNotFound,
  allSuppliersFound
};
