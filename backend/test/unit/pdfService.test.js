const path = require('path');
const { parsePdf } = require('../../src/services/pdfService');

// Invented specification with the same layout as the real "Специфікація" PDFs.
// See test/fixtures/generate-fixtures.js for its full content.
const SPEC_PDF = path.join(__dirname, '../fixtures/spec-sample.pdf');

describe('parsePdf', () => {
  let components;

  beforeAll(async () => {
    components = await parsePdf(SPEC_PDF);
  });

  it('extracts every part with its quantity, across both pages, in document order', () => {
    expect(components).toEqual([
      { name: '100nF 50V 0603 X7R', quantity: 4 },
      { name: '10uF 25V 0805 X5R', quantity: 2 },
      { name: 'LED (GREEN) 0805', quantity: 4 },
      { name: 'STM32F103C8T6', quantity: 1 },
      { name: 'LM317DCYR', quantity: 2 },
      { name: '4.7k RMC 1/10W 0603 1%', quantity: 2 },
      { name: '10k RMC 1/10W 0603 1%', quantity: 5 },
      { name: '2045-01-02P', quantity: 1 },
      { name: 'AO3401A', quantity: 3 },
      { name: 'B2B-PH-K-S(LF)(SN)', quantity: 5 },
      { name: 'RC0402FR-0710KL', quantity: 1000 },
      { name: 'Провід МГТФ 0,12', quantity: 1, warnings: ['"0,5" is not a whole number of pieces; using 1'] },
      { name: 'SMBJ5.0A', quantity: 2 },
      { name: 'BAT54S', quantity: 1, warnings: ['quantity is split into separate pieces "2", "500"; using 1'] }
    ]);
  });

  it('reads quantities with the same rules as Excel: clear numbers exactly, the rest flagged', () => {
    // Before, only the leading digits were read: "1 000" became 1, and "0,5" became 0
    // so the row was silently dropped.
    expect(components).toContainEqual({ name: 'RC0402FR-0710KL', quantity: 1000 });
    expect(components).toContainEqual(expect.objectContaining({ name: 'Провід МГТФ 0,12', warnings: [expect.any(String)] }));
  });

  it('reads the quantity column as a whole: "0,5" shows the comma is decimal, so "2,000" is 2', () => {
    expect(components).toContainEqual({ name: 'SMBJ5.0A', quantity: 2 });
  });

  it('flags a quantity drawn as two separate pieces instead of reading one of them', () => {
    expect(components).toContainEqual(expect.objectContaining({ name: 'BAT54S', quantity: 1, warnings: [expect.stringMatching(/split into separate pieces "2", "500"/)] }));
  });

  it('logs the flagged rows', async () => {
    await parsePdf(SPEC_PDF);
    expect(console.warn.mock.calls.flat().join('\n')).toMatch(/BAT54S: quantity is split into separate pieces "2", "500"/);
  });

  it('joins a name stored as several text pieces in the name column', () => {
    // The fixture draws "LED (GREEN)" and "0805" as two separate pieces.
    expect(components).toContainEqual({ name: 'LED (GREEN) 0805', quantity: 4 });
  });

  it('skips "Не встановлювати" (do not install) rows', () => {
    expect(components.some((c) => /встановлювати/i.test(c.name))).toBe(false);
  });

  it('skips section titles, continuation lines and the title block (no quantity)', () => {
    const names = components.map((c) => c.name);
    expect(names).not.toContain('Мікросхеми');
    expect(names).not.toContain('Оптоелектроніка');
    expect(names).not.toContain('(Sensor_Board_V3)');
    expect(names).not.toContain('Sensor_Board_V3');
    expect(names).not.toContain('Специфікація');
  });

  it('skips rows with quantity 0', () => {
    expect(components.map((c) => c.name)).not.toContain('PLS-40');
  });

  it('keeps designators and notes out of the name', () => {
    const transistor = components.find((c) => c.name.includes('AO3401A'));
    expect(transistor.name).toBe('AO3401A');
  });

  it('parses names containing "%" without logging errors', async () => {
    // console.error is a spy (see test/setupAfterEnv.js). The old decode step logged
    // "URI malformed" for every text with "%", e.g. "4.7k RMC 1/10W 0603 1%".
    const result = await parsePdf(SPEC_PDF);

    expect(result).toContainEqual({ name: '4.7k RMC 1/10W 0603 1%', quantity: 2 });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('rejects a file that is not a PDF', async () => {
    await expect(parsePdf(__filename)).rejects.toBeDefined();
  });
});
