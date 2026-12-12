/**
 * Quantities in a parts list are a whole number of pieces.
 *
 * The same text means different numbers in different countries:
 * "1,000" is one thousand in English but 1 (with three decimals) in Ukrainian
 * documents and 1C exports; "2,375" is 2375 or 2.375. No single rule reads every
 * file correctly, so this parser never guesses:
 *
 * 1. It tries every common way of writing numbers (thousands separator: none,
 *    space, comma or dot; decimal mark: comma or dot) and keeps the readings
 *    that are valid.
 * 2. If all valid readings agree on one whole number, that is the quantity.
 * 3. Otherwise (a fraction, two possible numbers, no number...) the row gets a
 *    warning for the manager and quantity 1, so the part is still searched and
 *    nothing is silently dropped or multiplied.
 *
 * Several values from the same column are read together (parseQuantities): if
 * one of them shows which decimal mark the file uses ("1 234,000" or "10,00"
 * can only use a comma), the ambiguous ones are read with that mark.
 */

const FALLBACK_QUANTITY = 1;

// A run of digits, possibly with spaces, dots or commas between digit groups.
const TOKEN = /\d+(?:[ .,]\d+)*/g;
// Spaces that can separate thousands ("1 000", incl. non-breaking/thin spaces).
const GROUP_SPACES = /[\u00A0\u202F\u2007\u2009]/g;
// Any other whitespace separates two values: "5" and "100" on two lines of one
// cell are not 5100. In warnings, line breaks are shown as "↵" and tabs or other
// wide gaps as "⇥", so the manager sees the cell as it looks in the file.
// (Plain character classes only: a pattern like /\s*\n/ takes quadratic time on
// a long run of spaces, and cells come from uploaded files.)
const LINE_BREAKS = /[\n\r\v\f\u0085\u2028\u2029]+/;
const OTHER_GAPS = /[^\S \u00A0\u202F\u2007\u2009]+/g;

/** The cell's lines, trimmed and without blank ones, joined with " ↵ ". */
const joinLines = (text) =>
    text.split(LINE_BREAKS).map((line) => line.trim()).filter(Boolean).join(' ↵ ');

// [thousands separator, decimal mark]
const CONVENTIONS = [
    ['', '.'], [' ', '.'], [',', '.'],
    ['', ','], [' ', ','], ['.', ',']
];

/** Reads `token` under one convention: the integer digits and fraction digits, or null if invalid. */
const readAs = (token, group, decimal) => {
    const parts = token.split(decimal);
    if (parts.length > 2) return null;
    const [intPart, fraction = ''] = parts;
    if (parts.length === 2 && !/^\d+$/.test(fraction)) return null;

    if (/^\d+$/.test(intPart)) return { digits: intPart, fraction };
    if (group === '') return null;

    // Grouped: "1 234 567" - first group 1-3 digits (not starting with 0), then groups of 3.
    const groups = intPart.split(group);
    if (!/^[1-9]\d{0,2}$/.test(groups[0])) return null;
    if (!groups.slice(1).every((g) => /^\d{3}$/.test(g))) return null;
    return { digits: groups.join(''), fraction };
};

/** Canonical text of a reading, so equal values compare equal ("0010" + "500" -> "10.5"). */
const canonical = ({ digits, fraction }) => {
    const int = digits.replace(/^0+(?=\d)/, '');
    const frac = fraction.replace(/0+$/, '');
    return frac ? `${int}.${frac}` : int;
};

/** For each decimal mark, the set of values `token` can mean when that mark is used. */
const readingsByDecimal = (token) => {
    const byDecimal = { '.': new Set(), ',': new Set() };
    for (const [group, decimal] of CONVENTIONS) {
        const reading = readAs(token, group, decimal);
        if (reading) byDecimal[decimal].add(canonical(reading));
    }
    return byDecimal;
};

const result = (quantity, warning) => (warning ? { quantity, warning } : { quantity });
const fallback = (reason) => result(FALLBACK_QUANTITY, `${reason}; using ${FALLBACK_QUANTITY}`);

/** Splits a raw cell into its single number token, or explains why it can't. */
const tokenize = (input) => {
    const text = joinLines(String(input))
        .replace(OTHER_GAPS, ' ⇥ ')
        .replace(GROUP_SPACES, ' ');
    const tokens = [...text.matchAll(TOKEN)];

    if (tokens.length === 0) return { problem: 'no quantity given' };
    if (tokens.length > 1) return { problem: `"${text}" contains more than one number` };

    const [match] = tokens;
    const before = text[match.index - 1];
    if (before === '-' || before === '\u2212') return { problem: `"${text}" is negative` };
    if (before === '.' || before === ',') return { problem: `"${text}" is not a whole number of pieces` };

    return { text, token: match[0], byDecimal: readingsByDecimal(match[0]) };
};

const resolveNumber = (value) => {
    if (!Number.isFinite(value)) return fallback('quantity is not a number');
    if (value < 0) return fallback(`${value} is negative`);
    const rounded = Math.round(value);
    // Formulas can leave floating-point noise: 2.0000000000000004 is 2.
    if (Math.abs(value - rounded) > 1e-9) return fallback(`${value} is not a whole number of pieces`);
    return result(rounded);
};

const resolveToken = ({ text, byDecimal }, allowedDecimals) => {
    const values = new Set(allowedDecimals.flatMap((d) => [...byDecimal[d]]));

    if (values.size === 0) return fallback(`"${text}" is not a recognisable number`);
    if (values.size > 1) {
        const readings = [...values].sort((x, y) => Number(x) - Number(y)).join(' or ');
        return fallback(`"${text}" can be read as ${readings} (the file's decimal mark is unclear)`);
    }
    const [value] = values;
    if (value.includes('.')) return fallback(`"${text}" is not a whole number of pieces`);
    return result(Number(value));
};

/** The decimal mark the column uses, if some value shows it and none contradicts it. */
const columnDecimals = (parsed) => {
    const onlyComma = parsed.some((p) => p.byDecimal && p.byDecimal[','].size > 0 && p.byDecimal['.'].size === 0);
    const onlyDot = parsed.some((p) => p.byDecimal && p.byDecimal['.'].size > 0 && p.byDecimal[','].size === 0);
    if (onlyComma && !onlyDot) return [','];
    if (onlyDot && !onlyComma) return ['.'];
    return ['.', ','];
};

/**
 * Reads the quantities of one column (strings from text cells/PDF, numbers from
 * Excel number cells, null/undefined for empty cells).
 * Returns, in order, { quantity } or { quantity: 1, warning } for each input.
 * quantity 0 means an explicit zero (callers skip those rows).
 */
const parseQuantities = (inputs) => {
    const parsed = inputs.map((input) => {
        if (typeof input === 'number') return { number: input };
        if (input === null || input === undefined || String(input).trim() === '') {
            return { problem: 'no quantity given' };
        }
        return tokenize(input);
    });
    const decimals = columnDecimals(parsed);

    return parsed.map((p) => {
        if ('number' in p) return resolveNumber(p.number);
        if (p.problem) return fallback(p.problem);
        return resolveToken(p, decimals);
    });
};

/** Reads a single quantity on its own (no other values to learn the file's decimal mark from). */
const parseQuantity = (input) => parseQuantities([input])[0];

module.exports = { parseQuantity, parseQuantities, FALLBACK_QUANTITY };
