/**
 * Generates test/fixtures/spec-sample.pdf: an invented component specification
 * laid out like the real "Специфікація" documents managers upload
 * (columns Зона / Позначення / Найменування / Кільк. / Примітка, section titles,
 * "Не встановлювати" rows, a continuation line and a second page).
 *
 * The generated PDF is committed, so CI never runs this script.
 * Re-run it only when the fixture needs to change:
 *   npm run fixtures
 * It needs a TTF font with Cyrillic letters. Defaults to Arial on Windows and
 * DejaVu Sans on Linux; override with FIXTURE_FONT=/path/to/font.ttf.
 */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const FONT_CANDIDATES = [
  process.env.FIXTURE_FONT,
  'C:/Windows/Fonts/arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/Library/Fonts/Arial Unicode.ttf'
].filter(Boolean);

const fontPath = FONT_CANDIDATES.find((p) => fs.existsSync(p));
if (!fontPath) {
  console.error('No Cyrillic-capable font found. Set FIXTURE_FONT=/path/to/font.ttf');
  process.exit(1);
}

// Column x positions (points). Header labels start at these positions,
// the parser derives column boundaries from them.
const COL = { zone: 40, ref: 80, name: 220, qty: 440, note: 490 };
const ROW_HEIGHT = 22;

// [designator, name, quantity, note]. A row with only a name is a section title.
// A name given as an array is drawn as separate text pieces in the same column,
// the way real PDFs often store it (different fonts, kerning, manual spacing).
const PAGE_1 = [
  [null, '.Не встановлювати'],
  ['R3,R9', 'Не встановлювати', '2'],
  [],
  [null, 'Конденсатори 0603'],
  ['C1..C4', '100nF 50V 0603 X7R', '4'],
  ['C7', '10uF 25V 0805 X5R', '2'],
  [],
  [null, 'Оптоелектроніка'],
  ['VD1..VD4', ['LED (GREEN)', '0805'], '4'],
  [],
  [null, 'Мікросхеми'],
  ['DD1', 'STM32F103C8T6', '1'],
  ['DA1,DA2', 'LM317DCYR', '2'],
  [],
  [null, 'Резистори 0603 1%'],
  ['R1,R2', '4.7k RMC 1/10W 0603 1%', '2'],
  ['R4..R8', '10k RMC 1/10W 0603 1%', '5'],
  [],
  [null, 'Друковані плати'],
  ['PCB', '2045-01-02P', '1'],
  [null, '(Sensor_Board_V3)']
];

const PAGE_2 = [
  [null, 'Транзистори'],
  ['VT1..VT3', 'AO3401A', '3', 'Допуск. заміна'],
  [],
  [null, 'Комутаційні елементи'],
  ['XS1', 'B2B-PH-K-S(LF)(SN)', '5'],
  ['XS2', 'PLS-40', '0'],
  [],
  [null, 'Матеріали'],
  ['', 'RC0402FR-0710KL', '1 000', 'Котушка'],
  ['', 'Провід МГТФ 0,12', '0,5', 'м'],
  // 1C-style "2,000": alone it could be 2 or 2000, but "0,5" above shows the comma is decimal.
  ['VD1, VD2', 'SMBJ5.0A', '2,000'],
  // A quantity drawn as two separate text pieces: must be flagged, not read as 1 or 0.
  ['', 'BAT54S', ['2', '500']]
];

const drawPage = (doc, rows, sheetNumber) => {
  let y = 60;
  doc.fontSize(10);
  doc.text('Зона', COL.zone, y, { lineBreak: false });
  doc.text('Позначення', COL.ref, y, { lineBreak: false });
  doc.text('Найменування', COL.name, y, { lineBreak: false });
  doc.text('Кільк.', COL.qty, y, { lineBreak: false });
  doc.text('Примітка', COL.note, y, { lineBreak: false });

  for (const [ref, name, qty, note] of rows) {
    y += ROW_HEIGHT;
    if (ref) doc.text(ref, COL.ref, y, { lineBreak: false });
    if (Array.isArray(name)) {
      let x = COL.name;
      for (const piece of name) {
        doc.text(piece, x, y, { lineBreak: false });
        x += doc.widthOfString(piece) + 8;
      }
    } else if (name) {
      doc.text(name, COL.name, y, { lineBreak: false });
    }
    if (Array.isArray(qty)) {
      doc.text(qty[0], COL.qty, y, { lineBreak: false });
      doc.text(qty[1], COL.qty + 14, y, { lineBreak: false });
    } else if (qty) {
      doc.text(qty, COL.qty, y, { lineBreak: false });
    }
    if (note) doc.text(note, COL.note, y, { lineBreak: false });
  }

  // Title block at the bottom, like the real documents.
  doc.fontSize(14).text('Sensor_Board_V3', COL.name, 760, { lineBreak: false });
  doc.fontSize(10).text('Специфікація', COL.ref, 790, { lineBreak: false });
  doc.text(String(sheetNumber), COL.note + 30, 790, { lineBreak: false });
};

const outPath = path.join(__dirname, 'spec-sample.pdf');
const doc = new PDFDocument({ size: 'A4', margin: 0, info: { CreationDate: new Date('2026-01-01T00:00:00Z') } });
doc.pipe(fs.createWriteStream(outPath));
doc.registerFont('cyr', fontPath);
doc.font('cyr');

drawPage(doc, PAGE_1, 1);
doc.addPage({ size: 'A4', margin: 0 });
drawPage(doc, PAGE_2, 2);
doc.end();

console.log(`Wrote ${outPath} using font ${fontPath}`);
