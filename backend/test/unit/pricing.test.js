const { pickPriceForQuantity } = require('../../src/utils/pricing');

const MOUSER_KEYS = { qtyKey: 'Quantity', priceKey: 'Price' };
const breaks = [
  { Quantity: 1, Price: '$1.00' },
  { Quantity: 10, Price: '$0.80' },
  { Quantity: 100, Price: '$0.50' }
];

describe('pickPriceForQuantity', () => {
  it.each([
    [1, '$1.00'],
    [9, '$1.00'],
    [10, '$0.80'],
    [99, '$0.80'],
    [100, '$0.50'],
    [5000, '$0.50']
  ])('quantity %i -> %s', (qty, expected) => {
    expect(pickPriceForQuantity(breaks, qty, MOUSER_KEYS)).toBe(expected);
  });

  it('uses the first break when the quantity is below the smallest break', () => {
    const minOrder = [{ Quantity: 50, Price: '$0.20' }, { Quantity: 500, Price: '$0.10' }];
    expect(pickPriceForQuantity(minOrder, 5, MOUSER_KEYS)).toBe('$0.20');
  });

  it('treats a missing quantity as 1', () => {
    expect(pickPriceForQuantity(breaks, undefined, MOUSER_KEYS)).toBe('$1.00');
    expect(pickPriceForQuantity(breaks, 0, MOUSER_KEYS)).toBe('$1.00');
  });

  it('works with other suppliers\' field names', () => {
    const tme = [{ Amount: 1, PriceValue: 0.3 }, { Amount: 25, PriceValue: 0.2 }];
    expect(pickPriceForQuantity(tme, 30, { qtyKey: 'Amount', priceKey: 'PriceValue' })).toBe(0.2);
  });

  it.each([[[]], [undefined], [null]])('returns null for no price breaks (%p)', (input) => {
    expect(pickPriceForQuantity(input, 10, MOUSER_KEYS)).toBeNull();
  });
});
