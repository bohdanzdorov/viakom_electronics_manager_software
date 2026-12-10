import { describe, it, expect } from 'vitest';
import { getProviders, sortProviders, formatProviderName } from './providers';

const offer = (inStock, price) => ({ inStock: String(inStock), price, url: 'https://example.com/p' });
const keys = (providers) => providers.map((p) => p.providerKey);

describe('formatProviderName', () => {
  it.each([
    ['tme', 'TME.eu'],
    ['digikey', 'DigiKey'],
    ['mouser', 'Mouser']
  ])('%s -> %s', (key, name) => {
    expect(formatProviderName(key)).toBe(name);
  });
});

describe('getProviders', () => {
  it('returns only supplier objects, not component fields', () => {
    const item = {
      name: 'BSS138',
      requestedQuantity: 5,
      mouser: offer(10, '$0.50'),
      tme: offer(10, '$0.30'),
      digikey: {}
    };

    expect(getProviders(item)).toEqual([
      { providerKey: 'mouser', formattedName: 'Mouser', providerData: item.mouser },
      { providerKey: 'tme', formattedName: 'TME.eu', providerData: item.tme },
      { providerKey: 'digikey', formattedName: 'DigiKey', providerData: {} }
    ]);
  });
});

describe('getProviders: lists are never suppliers', () => {
  it('skips the backend\'s warnings list', () => {
    const item = {
      name: 'BSS138',
      requestedQuantity: 1,
      warnings: ['Row 2: no quantity given; using 1'],
      mouser: offer(10, '$0.50')
    };

    expect(getProviders(item).map((p) => p.providerKey)).toEqual(['mouser']);
  });

  it('skips any other list field the backend may add', () => {
    expect(getProviders({ name: 'X', notes: ['a'], tme: offer(1, '$1') }).map((p) => p.providerKey)).toEqual(['tme']);
  });
});

describe('sortProviders', () => {
  const build = (data) => getProviders({ name: 'X', requestedQuantity: 10, ...data });

  it('puts found offers before not-found ones', () => {
    const providers = build({
      mouser: { error: 'Not found', price: 'N/A', inStock: '0' },
      tme: offer(100, '$0.90')
    });
    expect(keys(sortProviders(providers, 10, {}))).toEqual(['tme', 'mouser']);
  });

  it('ranks fully in stock > partially in stock > out of stock, even if more expensive', () => {
    const providers = build({
      mouser: offer(0, '$0.10'),
      tme: offer(5, '$0.20'),
      digikey: offer(50, '$0.90')
    });
    expect(keys(sortProviders(providers, 10, {}))).toEqual(['digikey', 'tme', 'mouser']);
  });

  it('within the same stock group, sorts by price after the coefficient', () => {
    const providers = build({
      mouser: offer(100, '$1.00'),
      tme: offer(100, '$0.80')
    });
    // Without coefficients TME is cheaper...
    expect(keys(sortProviders(providers, 10, {}))).toEqual(['tme', 'mouser']);
    // ...but a high TME coefficient makes Mouser cheaper for the customer.
    expect(keys(sortProviders(providers, 10, { mouser: 1.0, tme: 1.5 }))).toEqual(['mouser', 'tme']);
  });

  it('does not change the input array', () => {
    const providers = build({ mouser: offer(0, '$1'), tme: offer(100, '$1') });
    const original = keys(providers);
    sortProviders(providers, 10, {});
    expect(keys(providers)).toEqual(original);
  });
});
