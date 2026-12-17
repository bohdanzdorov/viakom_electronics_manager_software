const { checkAgainstText } = require('../../src/services/textCheck');

const check = (text, ...parts) =>
  checkAgainstText(parts.map(([name, quantity]) => ({ name, quantity })), text);
const warningsFor = (text, ...parts) => check(text, ...parts).components.flatMap((c) => c.warnings || []);
const skippedIn = (text, ...parts) => check(text, ...parts).skippedLines;

// The example list from the LLM prompt, with the expected answer.
const LIST = [
  '1. З ’єднувач DEUTZ 04222059 – 2 шт.',
  '2. З’єднувач DTM06-12S Deutsch – 4 ',
  '3. З’єднувач SUB-D9 pin – 2',
  '4. Корпус 1-967325-2 TYCO – 2',
  '5. Контакт розетки 962981-1 TYCO – 6',
  '8. Розетка 0422-6828 – 2',
  '9. З’єднувач DIN 43650 – 6',
  '10. Резистор С2-23-0,25-120Ом +/-5% - 2',
  '11. Корпус р/n 282080-1 – 2',
  '12. Контакт p/n 282110-1 – 4'
].join('\n');
const LIST_PARTS = [
  ['04222059', 2], ['DTM06-12S', 4], ['SUB-D9', 2], ['1-967325-2', 2], ['962981-1', 6],
  ['0422-6828', 2], ['DIN 43650', 6], ['С2-23-0,25-120', 2], ['282080-1', 2], ['282110-1', 4]
];

describe('a correct answer', () => {
  it('gets no warnings and no skipped lines', () => {
    expect(check(LIST, ...LIST_PARTS)).toEqual({
      components: LIST_PARTS.map(([name, quantity]) => ({ name, quantity })),
      skippedLines: []
    });
  });

  it.each([
    ['a quantity joined with a dash', 'BSS138-10шт', ['BSS138', 10]],
    ['a quantity joined with x', 'BSS138x10', ['BSS138', 10]],
    ['a quantity in front', '20xBAT54S', ['BAT54S', 20]],
    ['a quantity in front, with a unit', '20шт-BAT54S', ['BAT54S', 20]],
    ['a quantity joined with a bare dash', 'BSS138-10', ['BSS138', 10]],
    ['a bare dash after a quantity in front', '10-BSS138', ['BSS138', 10]],
    ['a joined quantity after a part number without letters', '282080-10шт', ['282080', 10]],
    ['a number split by a space', 'LM358DR-1 000 шт', ['LM358DR', 1000]],
    ['a number with a comma', 'LM358DR - 1,000 pcs', ['LM358DR', 1000]],
    ['thousands as "к"', 'LM358DR 2к шт', ['LM358DR', 2000]],
    ['thousands as "тыс."', 'LM358DR - 3 тыс. шт', ['LM358DR', 3000]],
    ['p/n without a space', 'p/n282080-1 - 3', ['282080-1', 3]],
    ['an ordinary word joined with a dash', 'Розетка-282080-1 - 3', ['282080-1', 3]],
    ['lower case', 'lm358dr - 5', ['LM358DR', 5]],
    ['other spaces', 'DIN  43650 - 5', ['DIN43650', 5]],
    ['a non-breaking space', 'DIN\u00A043650 - 5', ['DIN 43650', 5]],
    ['another dash', '0422–6828 - 5', ['0422-6828', 5]],
    ['a Cyrillic С in the text', 'С2-23 - 5', ['C2-23', 5]],
    ['brackets', 'Діод (BAT54S), 5 шт', ['BAT54S', 5]]
  ])('is recognised with %s', (_label, text, part) => {
    expect(check(text, part)).toEqual({ components: [{ name: part[0], quantity: part[1] }], skippedLines: [] });
  });

  it('is recognised for two parts joined with a slash', () => {
    expect(warningsFor('LM324/LM339 - 7', ['LM324', 7], ['LM339', 7])).toEqual([]);
  });

  it('is recognised when one quantity is given for several parts', () => {
    expect(warningsFor('По 20 шт: BSS138, BAT54S', ['BSS138', 20], ['BAT54S', 20])).toEqual([]);
  });

  it('is recognised for a short part number next to a longer one', () => {
    expect(warningsFor('BSS138LT1G - 5\nBSS138 - 7', ['BSS138LT1G', 5], ['BSS138', 7])).toEqual([]);
  });
});

describe('a part number that is not in the text', () => {
  it('gets a warning, and stays in the list', () => {
    expect(check('BSS138 - 5', ['BSS138', 5], ['IRF540N', 5]).components).toEqual([
      { name: 'BSS138', quantity: 5 },
      { name: 'IRF540N', quantity: 5, warnings: ['"IRF540N" is not in the text; check the part number'] }
    ]);
  });

  it('is not put together from two lines', () => {
    expect(warningsFor('BSS\n138 - 5', ['BSS138', 5])).toEqual(['"BSS138" is not in the text; check the part number']);
  });

  it('is compared as plain text, not as a pattern', () => {
    expect(warningsFor('LM358 - 5', ['LM.58', 5])).toHaveLength(1);
    expect(warningsFor('MAX232(CPE+) - 5', ['MAX232(CPE+)', 5])).toEqual([]);
  });

  it.each([
    ['967325-2', 'Корпус 1-967325-2 TYCO - 2', '1-967325-2'],
    ['358DR', 'LM358DR - 2', 'LM358DR'],
    ['LM358', 'LM358DR, 2 шт', 'LM358DR'],
    ['LM358DR', 'LM358DR/NOPB - 2', 'LM358DR/NOPB'],
    ['LT1117CST', 'LT1117CST#PBF - 2', 'LT1117CST#PBF'],
    ['LM1117-3', 'LM1117-3.3 - 2', 'LM1117-3.3'],
    ['5750913', '5750913-7 - 2', '5750913-7'],
    ['КТ315', 'Транзистор КТ315Б - 2', 'КТ315Б']
  ])('gets a warning when shortened: %s from "%s"', (name, text, whole) => {
    expect(warningsFor(text, [name, 2])).toEqual([`The text says "${whole}", not "${name}"; check the part number`]);
  });
});

describe('a shortened part number whose missing piece equals the quantity', () => {
  it.each([
    ['967325-2', 1, 'Корпус 1-967325-2 - 1', '1-967325-2'],
    ['5750913', 7, '5750913-7 - 7 шт', '5750913-7'],
    ['LM358', 5, 'LM3585 - 5', 'LM3585'],
    ['LM1117-3', 3, 'LM1117-3.3 - 3', 'LM1117-3.3']
  ])('still gets a warning: %s x%i from "%s"', (name, quantity, text, whole) => {
    expect(warningsFor(text, [name, quantity])).toEqual([
      `The text says "${whole}", not "${name}"; check the part number`
    ]);
  });
});

describe('a quantity that is not in the text', () => {
  it('gets a warning', () => {
    expect(warningsFor('BSS138 - 5', ['BSS138', 50])).toEqual(['Quantity 50 is not written as a number in the text; check it']);
  });

  it('does not count digits of a part number', () => {
    expect(warningsFor('BSS138', ['BSS138', 138])).toEqual(['Quantity 138 is not written as a number in the text; check it']);
  });

  it('is not reported for the 1 used when no quantity was given', () => {
    const missing = { name: 'BSS138', quantity: 1, warnings: ['No quantity given; using 1'] };
    expect(checkAgainstText([missing], 'BSS138').components).toEqual([missing]);
  });

  it('is listed after the part number warning, before the earlier ones', () => {
    expect(warningsFor('BSS138 - 5', ['IRF540N', 9])).toEqual([
      '"IRF540N" is not in the text; check the part number', 'Quantity 9 is not written as a number in the text; check it'
    ]);
    const [part] = checkAgainstText([{ name: 'IRF540N', quantity: 1, warnings: ['No quantity given; using 1'] }], 'x').components;
    expect(part.warnings).toEqual(['"IRF540N" is not in the text; check the part number', 'No quantity given; using 1']);
  });
});

describe('skipped lines', () => {
  it.each([
    'Кабель МГТФ 0,35 - 0,5 м',
    'Транзистор BC847B',
    '14011213102000',
    '5750913-7',
    'Стяжка кабельна - 100',
    'Термоусадка чорна 10 шт',
    'BSS138LT1G - 7'
  ])('lists "%s"', (line) => {
    expect(skippedIn(`BSS138 - 5\n${line}`, ['BSS138', 5])).toEqual([line]);
  });

  it.each([
    'Добрий день! Потрібно 2 позиції:',
    'Спасибо, Иван, тел. 050 123-45-67',
    '(067) 123-45-67',
    '+380501234567',
    'ivan2024abc@mail.com',
    'https://viakom.example/p/12AB34',
    'Замовлення № 123456 від 10.12.2026',
    'Доставка до 25.12.2026р.',
    'Назва\tКількість, шт',
    '5 шт',
    '10',
    '---'
  ])('does not list "%s"', (line) => {
    expect(skippedIn(`BSS138 - 5\n${line}`, ['BSS138', 5])).toEqual([]);
  });

  it('lists every skipped line in order, once extracted ones are left out', () => {
    expect(skippedIn(LIST, ...LIST_PARTS.slice(2))).toEqual([
      '1. З ’єднувач DEUTZ 04222059 – 2 шт.', '2. З’єднувач DTM06-12S Deutsch – 4'
    ]);
  });

  it('does not list a line whose part number was only shortened', () => {
    expect(skippedIn('LM358DR/NOPB - 2', ['LM358DR', 2])).toEqual([]);
  });

  it('shows at most 200 characters of a line', () => {
    const [line] = skippedIn(`BSS138 - 5\nBC847B ${'я'.repeat(300)}`, ['BSS138', 5]);
    expect(line).toBe(`BC847B ${'я'.repeat(193)}…`);
  });
});

it('stays fast on the longest allowed text, whatever it contains', () => {
  const started = Date.now();
  for (const unit of ['1', '111 ', '1-', 'a1-', 'A', ' ', '5шт', 'BSS138 ', '- 1']) {
    const text = unit.repeat(Math.floor(20000 / unit.length));
    check(text, ['BSS138', 1], ['1-1', 1]);
  }
  expect(Date.now() - started).toBeLessThan(3000);
});
