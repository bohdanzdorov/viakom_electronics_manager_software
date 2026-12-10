const { mergeSupplierResults } = require('../../src/controllers/componentController');

const offer = (name, supplier, inStock) => ({ name, [supplier]: { inStock } });

describe('mergeSupplierResults', () => {
  it('combines the three suppliers per component, in input order', () => {
    const components = [{ name: 'A', quantity: 1 }, { name: 'B', quantity: 2 }];

    expect(mergeSupplierResults(
      components,
      [offer('A', 'mouser', '1'), offer('B', 'mouser', '2')],
      [offer('A', 'tme', '3'), offer('B', 'tme', '4')],
      [offer('A', 'digikey', '5'), offer('B', 'digikey', '6')]
    )).toEqual([
      { name: 'A', requestedQuantity: 1, mouser: { inStock: '1' }, tme: { inStock: '3' }, digikey: { inStock: '5' } },
      { name: 'B', requestedQuantity: 2, mouser: { inStock: '2' }, tme: { inStock: '4' }, digikey: { inStock: '6' } }
    ]);
  });

  it('keeps each row\'s own result when the same part appears twice', () => {
    const components = [{ name: 'A', quantity: 5 }, { name: 'A', quantity: 500 }];
    const mouser = [offer('A', 'mouser', 'first'), offer('A', 'mouser', 'second')];

    const [first, second] = mergeSupplierResults(components, mouser, [], []);
    expect(first.mouser).toEqual({ inStock: 'first' });
    expect(second.mouser).toEqual({ inStock: 'second' });
  });

  it('matches by name, and logs an error, when a supplier\'s results are out of order', () => {
    const components = [{ name: 'A', quantity: 1 }, { name: 'B', quantity: 1 }];
    const tmeOutOfOrder = [offer('B', 'tme', 'b-stock'), offer('A', 'tme', 'a-stock')];

    const [a, b] = mergeSupplierResults(components, [], tmeOutOfOrder, []);

    expect(a.tme).toEqual({ inStock: 'a-stock' });
    expect(b.tme).toEqual({ inStock: 'b-stock' });
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/tme results are out of order/));
  });

  it('passes a component\'s warnings on, and adds no warnings key when there are none', () => {
    const components = [{ name: 'A', quantity: 1, warnings: ['Row 2: no quantity given; using 1'] }, { name: 'B', quantity: 2 }];

    const [a, b] = mergeSupplierResults(components, [], [], []);
    expect(a.warnings).toEqual(['Row 2: no quantity given; using 1']);
    expect(b).not.toHaveProperty('warnings');
  });

  it('gives {} when a supplier has no result for a component', () => {
    const [a] = mergeSupplierResults([{ name: 'A', quantity: 1 }], [], [], []);

    expect(a).toEqual({ name: 'A', requestedQuantity: 1, mouser: {}, tme: {}, digikey: {} });
  });
});
