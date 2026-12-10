export const DEFAULT_UAH_RATE = 40.0;

/** Turns a supplier price ("$0.45", 0.45, "N/A") into a number, or NaN if there is none. */
export const parsePrice = (priceStr) => {
  if (!priceStr || priceStr === 'N/A') return NaN;
  const cleaned = priceStr.toString().replace(/[^0-9.]/g, '');
  return parseFloat(cleaned);
};

/** Supplier price as shown in the table, e.g. "$0.45". */
export const formatUsd = (priceStr) => {
  const price = parsePrice(priceStr);
  if (isNaN(price)) return 'N/A';
  return `$${price}`;
};

/** Price multiplied by the manager's coefficient, in USD. */
export const formatWithCoefficient = (priceStr, coefficient) => {
  const price = parsePrice(priceStr);
  if (isNaN(price)) return 'N/A';
  return `$${(price * (coefficient || 1)).toFixed(4)}`;
};

/** Price multiplied by the coefficient and converted to UAH. */
export const formatUah = (priceStr, coefficient, exchangeRate) => {
  const price = parsePrice(priceStr);
  if (isNaN(price)) return 'N/A';
  const uahMultiplier = exchangeRate?.rate || DEFAULT_UAH_RATE;
  return `${(price * (coefficient || 1) * uahMultiplier).toFixed(2)} ₴`;
};
