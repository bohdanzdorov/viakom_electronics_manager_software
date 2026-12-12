const { parseQuantity, parseQuantities } = require('../../src/utils/quantity');

const ok = (quantity) => ({ quantity });
const flagged = (pattern) => ({ quantity: 1, warning: expect.stringMatching(pattern) });

describe('parseQuantity: clear whole numbers', () => {
  it.each([
    ['5', 5],
    ['0', 0],
    ['0,000', 0],
    ['2 шт', 2],
    ['шт 4', 4],
    ['12pcs', 12],
    // space-grouped thousands (Ukrainian standard), incl. non-breaking spaces
    ['1 000', 1000],
    ['1 000 шт', 1000],
    ['12\u00A0500', 12500],
    ['1\u202F234\u202F567', 1234567],
    ['100 000 000', 100000000],
    // zero decimals: 2 digits after the mark can't be thousands, so it is a decimal
    ['10,00', 10],
    ['10.00', 10],
    // 1C-style three decimals with space grouping: the space shows the comma is decimal
    ['1 000,000', 1000],
    // repeated separators can only be thousands
    ['1,234,567', 1234567],
    ['1.234.567', 1234567],
    // both marks: the order shows which is which
    ['1,234.00', 1234],
    ['1.234,00', 1234]
  ])('%p -> %p', (input, expected) => {
    expect(parseQuantity(input)).toEqual(ok(expected));
  });

  it.each([[5, 5], [0, 0], [1000, 1000], [2.0000000000000004, 2], [0.1 * 3 * 10, 3]])(
    'number cell %p -> %p (floating-point noise ignored)',
    (input, expected) => {
      expect(parseQuantity(input)).toEqual(ok(expected));
    }
  );
});

describe('parseQuantity: anything unclear is flagged and becomes 1, never guessed', () => {
  it.each([
    // could be thousands or decimals: the file's convention decides, and one value alone doesn't show it
    ['1,000', /"1,000" can be read as 1 or 1000/],
    ['1.000', /"1\.000" can be read as 1 or 1000/],
    ['2,375', /"2,375" can be read as 2\.375 or 2375/],
    ['2,375 м', /can be read as 2\.375 or 2375/],
    // fractions of a piece
    ['0,5 м', /not a whole number of pieces/],
    ['0.5', /not a whole number of pieces/],
    ['2.5', /not a whole number of pieces/],
    ['0,125', /not a whole number of pieces/],
    ['1,234.5', /not a whole number of pieces/],
    ['1.234,5', /not a whole number of pieces/],
    ['1 000,5', /not a whole number of pieces/],
    ['.5', /not a whole number of pieces/],
    // malformed or several numbers
    ['12 50', /not a recognisable number/],
    ['12,34,567', /not a recognisable number/],
    ['2 шт 5', /more than one number/],
    ['1’234', /more than one number/],
    ['2x5', /more than one number/],
    ['-5', /negative/],
    ['\u22125', /negative/],
    // missing
    ['шт', /no quantity given/],
    ['', /no quantity given/],
    ['   ', /no quantity given/],
    [null, /no quantity given/],
    [undefined, /no quantity given/]
  ])('%p is flagged', (input, pattern) => {
    expect(parseQuantity(input)).toEqual(flagged(pattern));
  });

  it.each([[0.125], [2.375], [2.5], [-3], [NaN], [Infinity]])('number cell %p is flagged', (input) => {
    expect(parseQuantity(input)).toEqual(flagged(/not a whole number|negative|not a number/));
  });

  it('says it used 1', () => {
    expect(parseQuantity('0,5').warning).toMatch(/; using 1$/);
  });
});

describe('parseQuantities: other values in the column show the decimal mark', () => {
  it('reads 1C-style "N,000" as N when another value shows the comma is decimal', () => {
    expect(parseQuantities(['2,000', '10,000', '1 234,000'])).toEqual([ok(2), ok(10), ok(1234)]);
  });

  it('then flags a real fraction in the same column', () => {
    expect(parseQuantities(['2,375', '10,00'])).toEqual([flagged(/not a whole number/), ok(10)]);
  });

  it('reads "2,375" as 2375 when another value shows the comma groups thousands', () => {
    expect(parseQuantities(['2,375', '1,234,567'])).toEqual([ok(2375), ok(1234567)]);
  });

  it('keeps flagging when the column contradicts itself', () => {
    expect(parseQuantities(['1,000', '10,00', '1,234,567'])[0]).toEqual(flagged(/can be read as 1 or 1000/));
  });

  it('is not swayed by values that fit both conventions', () => {
    expect(parseQuantities(['1,000', '5', '1 000'])[0]).toEqual(flagged(/can be read as 1 or 1000/));
  });

  it('number cells and flagged values do not count as evidence', () => {
    expect(parseQuantities(['1,000', 2.5, '12 50', null])[0]).toEqual(flagged(/can be read as 1 or 1000/));
  });

  it('returns one result per input, in order', () => {
    expect(parseQuantities([])).toEqual([]);
    expect(parseQuantities([3, '4', null])).toEqual([ok(3), ok(4), flagged(/no quantity/)]);
  });
});

/*
 * Cells typed by people, not formatted by software: line breaks, tabs, units,
 * several values. Each must be read exactly or flagged.
 */
describe('human-typed cells', () => {
  it.each([
    ['5\n100', /"5 ↵ 100" contains more than one number/],
    ['5\r\n100', /more than one number/],
    ['2\t500', /more than one number/],
    ['1\n000', /more than one number/],
    ['5\u2028100', /more than one number/],
    ['5 шт\n(резерв 100)', /more than one number/]
  ])('%p: values on separate lines/columns are never joined', (input, pattern) => {
    expect(parseQuantity(input)).toEqual(flagged(pattern));
  });

  // The warning shows the cell the way it looks in the file, so the manager can
  // find it: a line break as "↵", a tab or other wide gap as "⇥".
  it.each([
    ['5\r\n100', '"5 ↵ 100" contains more than one number; using 1'],
    ['5\n\n100', '"5 ↵ 100" contains more than one number; using 1'],
    ['5 \n 100', '"5 ↵ 100" contains more than one number; using 1'],
    ['5\n \t\n100', '"5 ↵ 100" contains more than one number; using 1'],
    ['\n\n5\n\n100\n\n', '"5 ↵ 100" contains more than one number; using 1'],
    ['5\u2028100', '"5 ↵ 100" contains more than one number; using 1'],
    ['5 шт\n(резерв 100)', '"5 шт ↵ (резерв 100)" contains more than one number; using 1'],
    ['2\t500', '"2 ⇥ 500" contains more than one number; using 1'],
    ['2\u3000500', '"2 ⇥ 500" contains more than one number; using 1'],
    ['1\n-5', '"1 ↵ -5" contains more than one number; using 1'],
    // A "|" typed in the cell is shown as it is.
    ['5 | 100', '"5 | 100" contains more than one number; using 1']
  ])('%p is shown in the warning as it looks in the file', (input, warning) => {
    expect(parseQuantity(input)).toEqual({ quantity: 1, warning });
  });

  it.each([
    ['7\n', 7],
    ['\t12\t', 12],
    ['1 000\nшт', 1000],
    ['1\u2009000', 1000]
  ])('%p -> %p (whitespace around one number is fine)', (input, expected) => {
    expect(parseQuantity(input)).toEqual(ok(expected));
  });

  // Cells come from uploaded files, so a crafted cell must not stall the server.
  // A quadratic pattern took 2-3 s for each of these; a linear one takes ~1 ms.
  it('reads cells with very long runs of whitespace quickly', () => {
    const run = 30000;
    const cells = [
      '1' + ' '.repeat(run) + '2',
      '1' + '\t'.repeat(run) + '2',
      '1' + ' \t'.repeat(run / 2) + '\n2',
      '1' + '\n '.repeat(run / 2) + '2',
      '1' + '\u00A0'.repeat(run) + '2'
    ];
    const start = Date.now();
    const results = cells.map(parseQuantity);
    expect(Date.now() - start).toBeLessThan(500);
    expect(results.every((r) => r.quantity === 1 && r.warning)).toBe(true);
  });

  // Two numbers with any separator that isn't a thousands space must never be read
  // as one number. Every pair of small numbers, with every kind of separator.
  it('never joins two numbers separated by anything other than a thousands space', () => {
    const separators = ['\n', '\r\n', '\t', ' | ', '/', 'x', '-', '+', ';', ' шт ', '(', '\u2028', '\u3000'];
    const wrong = [];
    for (const a of [1, 2, 5, 10, 25, 100]) {
      for (const b of [1, 5, 10, 100, 250, 500, 999]) {
        for (const sep of separators) {
          const text = `${a}${sep}${b}`;
          const { warning, quantity } = parseQuantity(text);
          if (!warning) wrong.push(`${JSON.stringify(text)} -> ${quantity}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

/*
 * The guarantee: whatever convention a file uses, a quantity is either read as the
 * number the author wrote, or flagged. It is never silently read as another number.
 *
 * Checked by writing numbers the way real software does (Intl.NumberFormat, the
 * same formatting Excel, 1C and browsers use for each country) and parsing them back.
 */
describe('never reads a different number than the one written', () => {
  const LOCALES = ['uk-UA', 'ru-RU', 'pl-PL', 'en-US', 'en-GB', 'de-DE', 'fr-FR', 'it-IT', 'es-ES', 'de-CH', 'en-IN'];
  const formatters = LOCALES.flatMap((locale) => [
    { name: `${locale} grouped`, fmt: new Intl.NumberFormat(locale) },
    { name: `${locale} plain`, fmt: new Intl.NumberFormat(locale, { useGrouping: false }) },
    { name: `${locale} 2 decimals`, fmt: new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }) },
    { name: `${locale} 3 decimals (1C)`, fmt: new Intl.NumberFormat(locale, { minimumFractionDigits: 3 }) }
  ]);

  // Every quantity up to 2500, plus large ones spread across the range (fixed seed).
  let seed = 42;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const integers = [
    ...Array.from({ length: 2501 }, (_, i) => i),
    ...Array.from({ length: 400 }, () => Math.floor(random() * 1e9))
  ];
  const fractions = [0.5, 0.25, 0.125, 0.375, 0.75, 0.1, 0.05, 0.001];

  it.each(formatters)('whole numbers written as $name', ({ fmt }) => {
    const wrong = [];
    for (const n of integers) {
      const text = fmt.format(n);
      const { quantity, warning } = parseQuantity(text);
      if (!warning && quantity !== n) wrong.push(`${text} -> ${quantity}`);
      if (warning && quantity !== 1) wrong.push(`${text} flagged but quantity ${quantity}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each(formatters)('fractions written as $name are always flagged', ({ fmt }) => {
    const wrong = [];
    for (const n of integers.slice(0, 300)) {
      for (const f of fractions) {
        const text = fmt.format(n + f);
        const { quantity, warning } = parseQuantity(text);
        if (!warning) wrong.push(`${text} -> ${quantity}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each(formatters)('a whole column written as $name is never misread', ({ fmt }) => {
    // Read together, as one Excel/PDF column: evidence from some values must not
    // lead to a wrong reading of others.
    const column = integers.slice(0, 1200).map((n) => fmt.format(n));
    const wrong = parseQuantities(column)
      .map((r, n) => (!r.warning && r.quantity !== n ? `${column[n]} -> ${r.quantity}` : null))
      .filter(Boolean);
    expect(wrong).toEqual([]);
  });

  it('Ukrainian formats are always read exactly, with no warnings', () => {
    for (const { name, fmt } of formatters.filter((f) => f.name.startsWith('uk-UA') && !f.name.includes('3 decimals'))) {
      const flaggedTexts = integers.filter((n) => parseQuantity(fmt.format(n)).warning).map((n) => fmt.format(n));
      expect({ name, flaggedTexts }).toEqual({ name, flaggedTexts: [] });
    }
  });

  it('1C-style columns with a value of 1000 or more are read exactly', () => {
    const fmt = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 3 });
    const column = [2, 10, 1, 1500, 4].map((n) => fmt.format(n));
    expect(parseQuantities(column)).toEqual([ok(2), ok(10), ok(1), ok(1500), ok(4)]);
  });

  it('whole and fractional numbers from Excel number cells', () => {
    for (const n of integers) expect(parseQuantity(n)).toEqual(ok(n));
    for (const n of integers.slice(0, 300)) {
      for (const f of fractions) expect(parseQuantity(n + f).warning).toBeDefined();
    }
  });
});
