import { parsePrice } from './price';

const NON_PROVIDER_KEYS = ['name', 'requestedQuantity', 'partNumber', 'quantity', 'matchStatus'];

const PROVIDER_NAMES = {
  tme: 'TME.eu',
  digikey: 'DigiKey',
  tti: 'TTI Europe'
};

export const formatProviderName = (providerKey) =>
  PROVIDER_NAMES[providerKey] || providerKey.charAt(0).toUpperCase() + providerKey.slice(1);

/**
 * Pulls the per-supplier results out of one component result from the API.
 * Suppliers are object fields; lists such as `warnings` (messages about the row,
 * e.g. an unclear quantity) are not suppliers.
 */
export const getProviders = (item) =>
  Object.entries(item)
    .filter(([key, value]) =>
      !NON_PROVIDER_KEYS.includes(key) && typeof value === 'object' && value !== null && !Array.isArray(value))
    .map(([providerKey, providerData]) => ({
      providerKey,
      formattedName: formatProviderName(providerKey),
      providerData
    }));

const isMissing = (d) => !d?.url || d.url === 'N/A' || !d?.price || d.price === 'N/A';

/**
 * Sorts suppliers best-first:
 *   found before not found,
 *   then fully in stock > partially in stock > out of stock,
 *   then cheapest price after the manager's coefficient.
 * Returns a new array.
 */
export const sortProviders = (providers, requestedQuantity, coefficients) =>
  [...providers].sort((a, b) => {
    const dataA = a.providerData;
    const dataB = b.providerData;

    const missingA = isMissing(dataA);
    const missingB = isMissing(dataB);

    if (missingA !== missingB) return missingA ? 1 : -1;
    if (missingA && missingB) return 0;

    const stockA = parseInt(dataA.inStock || '0', 10);
    const stockB = parseInt(dataB.inStock || '0', 10);

    // Group 1: Fully in stock | Group 2: Partially in stock | Group 3: Out of stock
    const reqQ = requestedQuantity || 0;
    const rank = (stock) => {
      if (stock >= reqQ) return 1;
      if (stock > 0) return 2;
      return 3;
    };

    const rankA = rank(stockA);
    const rankB = rank(stockB);

    if (rankA !== rankB) return rankA - rankB;

    const coeffA = coefficients?.[a.providerKey] || 1.0;
    const coeffB = coefficients?.[b.providerKey] || 1.0;
    const priceA = parsePrice(dataA.price) * coeffA;
    const priceB = parsePrice(dataB.price) * coeffB;
    return (priceA || Infinity) - (priceB || Infinity);
  });
