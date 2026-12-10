/**
 * Picks the unit price for the requested quantity from a supplier's price-break list.
 *
 * Suppliers return price breaks in ascending quantity order, e.g.
 *   [{ Quantity: 1, Price: '$0.50' }, { Quantity: 10, Price: '$0.40' }]
 * The price of the last break whose quantity is <= the requested quantity wins.
 * If the requested quantity is below the first break, the first break's price is used.
 *
 * @param {Array<object>} breaks   Supplier price breaks.
 * @param {number} quantity        Requested quantity (falls back to 1).
 * @param {{ qtyKey: string, priceKey: string }} keys  Field names used by this supplier.
 * @returns {*} The chosen price value, or null when there are no price breaks.
 */
const pickPriceForQuantity = (breaks, quantity, { qtyKey, priceKey }) => {
  if (!Array.isArray(breaks) || breaks.length === 0) {
    return null;
  }

  const requestedQty = quantity || 1;
  let bestPrice = breaks[0][priceKey];

  for (const priceBreak of breaks) {
    if (requestedQty >= priceBreak[qtyKey]) {
      bestPrice = priceBreak[priceKey];
    }
  }

  return bestPrice;
};

module.exports = { pickPriceForQuantity };
