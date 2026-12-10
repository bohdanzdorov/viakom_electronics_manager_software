const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');

// One temp folder per test file (each Jest test file gets its own module instance).
let tempDir = null;
let fileCounter = 0;

const getTempDir = () => {
  if (!tempDir) {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'viakom-xlsx-'));
  }
  return tempDir;
};

/** Deletes everything writeTempXlsx created. Called from afterAll in the test files. */
const cleanupTempXlsx = () => {
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
};

/**
 * Writes an .xlsx with a header row and the given rows into a temp folder.
 * Each row is [nameCellValue, qtyCellValue]; cell values can be anything ExcelJS accepts.
 * `customize(sheet)` can change the sheet afterwards (e.g. merge cells).
 * Returns the file path.
 */
const writeTempXlsx = async (rows, { header = ['Найменування', 'Кількість'], customize } = {}) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('BOM');
  sheet.addRow(header);
  rows.forEach((row) => sheet.addRow(row));
  if (customize) customize(sheet);

  fileCounter += 1;
  const filePath = path.join(getTempDir(), `bom-${fileCounter}.xlsx`);
  await workbook.xlsx.writeFile(filePath);
  return filePath;
};

const xlsxBuffer = async (rows) => fs.readFileSync(await writeTempXlsx(rows));

module.exports = { writeTempXlsx, xlsxBuffer, cleanupTempXlsx };
