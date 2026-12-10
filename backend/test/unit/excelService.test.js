const { parseExcel } = require('../../src/services/excelService');
const { writeTempXlsx, cleanupTempXlsx } = require('../helpers/excel');

afterAll(() => cleanupTempXlsx());

describe('parseExcel', () => {
  it('reads name from column A and quantity from column B, skipping the header', async () => {
    const file = await writeTempXlsx([
      ['5750913-7', 3],
      ['TSM102A1', 10]
    ]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: '5750913-7', quantity: 3 },
      { name: 'TSM102A1', quantity: 10 }
    ]);
  });

  it('trims names and accepts quantities stored as text', async () => {
    const file = await writeTempXlsx([['  DTM06-12S  ', ' 4 ']]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'DTM06-12S', quantity: 4 }]);
  });

  it('uses quantity 1 for a missing quantity, with a warning on the component', async () => {
    const file = await writeTempXlsx([['BSS138', null]]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'BSS138', quantity: 1, warnings: ['Row 2: no quantity given; using 1'] }
    ]);
  });

  it('skips rows without a name', async () => {
    const file = await writeTempXlsx([['BSS138', 1], [null, 5], ['AO3401A', 2]]);

    const result = await parseExcel(file);
    expect(result.map((c) => c.name)).toEqual(['BSS138', 'AO3401A']);
  });

  it('reads the text of hyperlink cells', async () => {
    const file = await writeTempXlsx([[{ text: 'IRF5210SPBF', hyperlink: 'https://example.com' }, 1]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'IRF5210SPBF', quantity: 1 }]);
  });

  it('returns [] for a sheet with only a header', async () => {
    const file = await writeTempXlsx([]);

    await expect(parseExcel(file)).resolves.toEqual([]);
  });

  it('rejects a file that is not a valid .xlsx', async () => {
    await expect(parseExcel(__filename)).rejects.toThrow();
  });

  it('reads the quantity from text around the number', async () => {
    const file = await writeTempXlsx([['A', '2 шт'], ['B', 'шт 4'], ['C', '10pcs']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 2 },
      { name: 'B', quantity: 4 },
      { name: 'C', quantity: 10 }
    ]);
  });

  it('uses quantity 1 when the quantity cell has no number, with a warning', async () => {
    const file = await writeTempXlsx([['BSS138', 'шт']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'BSS138', quantity: 1, warnings: ['Row 2: no quantity given; using 1'] }
    ]);
  });

  it('skips rows with quantity 0, like the PDF parser', async () => {
    const file = await writeTempXlsx([['BSS138', 0], ['AO3401A', '0 шт'], ['LM317DCYR', 2]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'LM317DCYR', quantity: 2 }]);
  });

  it('reads rich-text name cells as plain text', async () => {
    const file = await writeTempXlsx([[{ richText: [{ text: 'LM317' }, { text: 'DCYR' }] }, 2]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'LM317DCYR', quantity: 2 }]);
  });

  it('reads space-grouped thousands', async () => {
    const file = await writeTempXlsx([['Резистор 10k', '1 000 шт'], ['Конденсатор', '12\u00A0500']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'Резистор 10k', quantity: 1000 },
      { name: 'Конденсатор', quantity: 12500 }
    ]);
  });

  it('flags ambiguous text instead of guessing', async () => {
    const file = await writeTempXlsx([['Резистор', '1,000'], ['Дріт', '2,375']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'Резистор', quantity: 1, warnings: [expect.stringMatching(/^Row 2: "1,000" can be read as 1 or 1000/)] },
      { name: 'Дріт', quantity: 1, warnings: [expect.stringMatching(/^Row 3: "2,375" can be read as 2\.375 or 2375/)] }
    ]);
    expect(console.warn.mock.calls.flat().join('\n')).toMatch(/Row 2: "1,000"/);
  });

  it('flags a fraction of a piece', async () => {
    const file = await writeTempXlsx([['Провід', '0,5 м']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'Провід', quantity: 1, warnings: ['Row 2: "0,5 м" is not a whole number of pieces; using 1'] }
    ]);
  });

  it('uses other values in the column: "0,5" shows the comma is decimal, so "1,000" is 1', async () => {
    const file = await writeTempXlsx([['Провід', '0,5 м'], ['Резистор', '1,000']]);

    const result = await parseExcel(file);
    expect(result[1]).toEqual({ name: 'Резистор', quantity: 1 });
  });

  it('reads the whole column together: a 1C-style export is read exactly', async () => {
    // "1 234,000" can only use a comma as the decimal mark, so "2,000" is 2, not 2000.
    const file = await writeTempXlsx([['A', '2,000'], ['B', '1 234,000'], ['C', '10,000']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 2 },
      { name: 'B', quantity: 1234 },
      { name: 'C', quantity: 10 }
    ]);
  });

  it('uses number cells as numbers and flags fractional ones', async () => {
    const file = await writeTempXlsx([
      ['Припій', 0.125],
      ['Формула', { formula: '19/8', result: 2.375 }],
      ['Сума', { formula: '2+3', result: 5 }],
      ['Багато', 1000]
    ]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'Припій', quantity: 1, warnings: ['Row 2: 0.125 is not a whole number of pieces; using 1'] },
      { name: 'Формула', quantity: 1, warnings: ['Row 3: 2.375 is not a whole number of pieces; using 1'] },
      { name: 'Сума', quantity: 5 },
      { name: 'Багато', quantity: 1000 }
    ]);
  });

  it('reads a merged quantity cell from its top-left cell, as a number', async () => {
    const file = await writeTempXlsx([['A', 2], ['B', null]], { customize: (sheet) => sheet.mergeCells('B2:B3') });

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 2 },
      { name: 'B', quantity: 2 }
    ]);
  });

  it('flags a fractional merged quantity cell on every row it covers', async () => {
    const file = await writeTempXlsx([['A', 2.375], ['B', null]], { customize: (sheet) => sheet.mergeCells('B2:B3') });

    // Read as the number 2.375 (not as the text "2.375", which would be "ambiguous").
    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 1, warnings: ['Row 2: 2.375 is not a whole number of pieces; using 1'] },
      { name: 'B', quantity: 1, warnings: ['Row 3: 2.375 is not a whole number of pieces; using 1'] }
    ]);
  });

  it('flags dates and TRUE/FALSE in the quantity column', async () => {
    const file = await writeTempXlsx([['A', new Date(2026, 0, 5)], ['B', true]]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 1, warnings: ['Row 2: quantity cell has a date; using 1'] },
      { name: 'B', quantity: 1, warnings: ['Row 3: quantity cell has TRUE/FALSE; using 1'] }
    ]);
  });

  it('reads a formula with a text result as text', async () => {
    const file = await writeTempXlsx([['A', { formula: '"4 "&"шт"', result: '4 шт' }]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'A', quantity: 4 }]);
  });

  // Every kind of cell in the NAME column: the name must come out as text, or the
  // row must be skipped with a warning - never silently disappear.
  describe('name column, every cell type', () => {
    it.each([
      ['plain text', 'BSS138', 'BSS138'],
      ['a number (numeric part number)', 14011213102000, '14011213102000'],
      ['a small number', 5750913, '5750913'],
      ['a formula with a number result', { formula: '1000+1', result: 1001 }, '1001'],
      ['a formula with a text result', { formula: '"BSS"&"138"', result: 'BSS138' }, 'BSS138'],
      ['rich text', { richText: [{ text: 'LM317' }, { text: 'DCYR' }] }, 'LM317DCYR'],
      ['a hyperlink', { text: 'IRF5210SPBF', hyperlink: 'https://example.com' }, 'IRF5210SPBF']
    ])('%s is used as the name', async (_type, value, expectedName) => {
      const file = await writeTempXlsx([[value, 3]]);

      await expect(parseExcel(file)).resolves.toEqual([{ name: expectedName, quantity: 3 }]);
    });

    it.each([
      ['an error', { error: '#N/A' }, /error value #N\/A/],
      ['a date', new Date(2026, 0, 5), /a date/],
      ['TRUE/FALSE', true, /TRUE\/FALSE/],
      ['a formula without a saved result', { formula: 'A1&"x"' }, /without a saved result/]
    ])('%s: the row is skipped with a warning', async (_type, value, pattern) => {
      const file = await writeTempXlsx([[value, 3], ['BSS138', 1]]);

      await expect(parseExcel(file)).resolves.toEqual([{ name: 'BSS138', quantity: 1 }]);
      expect(console.warn.mock.calls.flat().join('\n')).toMatch(pattern);
    });

    it('a merged name cell gives every row it covers the same name', async () => {
      const file = await writeTempXlsx([['BSS138', 2], [null, 3]], { customize: (sheet) => sheet.mergeCells('A2:A3') });

      await expect(parseExcel(file)).resolves.toEqual([
        { name: 'BSS138', quantity: 2 },
        { name: 'BSS138', quantity: 3 }
      ]);
    });

    it('a number name and a number quantity on the same row are read independently', async () => {
      const file = await writeTempXlsx([[4222059, 2.5]]);

      await expect(parseExcel(file)).resolves.toEqual([
        { name: '4222059', quantity: 1, warnings: ['Row 2: 2.5 is not a whole number of pieces; using 1'] }
      ]);
    });
  });

  it('flags a quantity cell with two numbers on separate lines', async () => {
    const file = await writeTempXlsx([['BSS138', '5\n100']]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'BSS138', quantity: 1, warnings: ['Row 2: "5 | 100" contains more than one number; using 1'] }
    ]);
  });

  it('skips rows whose name is an Excel error, with a warning', async () => {
    const file = await writeTempXlsx([
      [{ error: '#N/A' }, 2],
      [{ formula: 'VLOOKUP(1,C:C,1)', result: { error: '#REF!' } }, 3],
      ['BSS138', 1]
    ]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'BSS138', quantity: 1 }]);
    const warning = console.warn.mock.calls.flat().join('\n');
    expect(warning).toMatch(/row 2: skipped.*#N\/A/);
    expect(warning).toMatch(/row 3: skipped.*#REF!/);
  });

  it('skips a name formula without a saved result, with a warning', async () => {
    const file = await writeTempXlsx([[{ formula: 'A1&"x"' }, 2], ['BSS138', 1]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'BSS138', quantity: 1 }]);
    expect(console.warn.mock.calls.flat().join('\n')).toMatch(/row 2: skipped.*without a saved result/);
  });

  it('uses quantity 1 when the quantity cell is an error or an uncalculated formula, with a warning', async () => {
    const file = await writeTempXlsx([['A', { error: '#DIV/0!' }], ['B', { formula: '1+1' }]]);

    await expect(parseExcel(file)).resolves.toEqual([
      { name: 'A', quantity: 1, warnings: ['Row 2: quantity cell has error value #DIV/0!; using 1'] },
      { name: 'B', quantity: 1, warnings: [expect.stringMatching(/^Row 3: quantity cell has a formula without a saved result.*; using 1$/)] }
    ]);
    expect(console.warn.mock.calls.flat().join('\n')).toMatch(/Row 2: quantity cell has error value #DIV\/0!/);
  });

  it('does not warn for a normal file', async () => {
    const file = await writeTempXlsx([['BSS138', 5], [null, null], ['AO3401A', '0']]);

    await parseExcel(file);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('reads formula cells as their result, for both name and quantity', async () => {
    const file = await writeTempXlsx([[
      { formula: '"BSS"&"138"', result: 'BSS138' },
      { formula: '2+3', result: 5 }
    ]]);

    await expect(parseExcel(file)).resolves.toEqual([{ name: 'BSS138', quantity: 5 }]);
  });
});
