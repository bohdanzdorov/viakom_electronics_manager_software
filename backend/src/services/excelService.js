const ExcelJS = require('exceljs');
const { parseQuantities, FALLBACK_QUANTITY } = require('../utils/quantity');

const { ValueType } = ExcelJS;

/**
 * What a cell holds: { text }, or { number, text } for an Excel number, or
 * { problem } when it can't be used. Quantities use the number as is (so it is
 * never re-read from text); names use the text (part numbers like 14011213102000
 * are often stored as numbers).
 * A merged cell is read from its top-left (master) cell.
 */
const readCell = (rawCell) => {
    const cell = rawCell.isMerged ? rawCell.master : rawCell;

    switch (cell.type) {
        case ValueType.Error:
            return { problem: `error value ${cell.text}` };
        case ValueType.Number:
            return { number: cell.value, text: String(cell.value) };
        case ValueType.Date:
            return { problem: 'a date' };
        case ValueType.Boolean:
            return { problem: 'TRUE/FALSE' };
        case ValueType.Formula: {
            const result = cell.result;
            if (result === undefined || result === null) {
                return { problem: 'a formula without a saved result (open and save the file in Excel)' };
            }
            if (typeof result === 'object' && 'error' in result) return { problem: `a formula error ${result.error}` };
            if (typeof result === 'number') return { number: result, text: String(result) };
            if (typeof result === 'string') return { text: result.trim() };
            return { problem: 'a formula whose result is not text or a number' };
        }
        default:
            // Plain strings, rich text, hyperlinks: cell.text is their plain text.
            return { text: cell.text.trim() };
    }
};

/**
 * Parses an uploaded Excel file to extract component names and quantities.
 * Assumes Column 1 is the Component Name/MPN and Column 2 is the Quantity.
 * Row 1 is treated as a header.
 *
 * - Rows with an empty name, or with quantity 0, are skipped.
 * - Rows whose name is an Excel error (#N/A, #REF!...) or an uncalculated formula
 *   are skipped, with a warning in the server log.
 * - A quantity that isn't clearly a whole number (missing, a fraction, ambiguous
 *   like "1,000", a date...) becomes 1 and the component gets `warnings`, so the
 *   manager can check it. See src/utils/quantity.js.
 */
const parseExcel = async (filePath) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);

    // Get the primary worksheet (usually the first one)
    const worksheet = workbook.worksheets[0];
    const rows = [];
    const skipped = [];

    worksheet.eachRow((row, rowNumber) => {
        // Skip the header row
        if (rowNumber === 1) return;

        const nameCell = readCell(row.getCell(1));
        if (nameCell.problem) {
            skipped.push(`row ${rowNumber}: skipped, name cell has ${nameCell.problem}`);
            return;
        }
        if (!nameCell.text) return;

        rows.push({ rowNumber, name: nameCell.text, qtyCell: readCell(row.getCell(2)) });
    });

    // Quantities are read together, so values that show the file's decimal mark
    // help read the ambiguous ones.
    const quantities = parseQuantities(rows.map(({ qtyCell }) => qtyCell.number ?? qtyCell.text ?? null));

    const components = [];
    rows.forEach(({ rowNumber, name, qtyCell }, i) => {
        const { quantity, warning } = qtyCell.problem
            ? { quantity: FALLBACK_QUANTITY, warning: `quantity cell has ${qtyCell.problem}; using ${FALLBACK_QUANTITY}` }
            : quantities[i];

        if (quantity === 0) return;
        components.push(warning
            ? { name, quantity, warnings: [`Row ${rowNumber}: ${warning}`] }
            : { name, quantity });
    });

    const logLines = [...skipped, ...components.flatMap((c) => c.warnings || [])];
    if (logLines.length > 0) {
        console.warn(`Excel import warnings:\n  ${logLines.join('\n  ')}`);
    }

    return components;
};

module.exports = { parseExcel };
