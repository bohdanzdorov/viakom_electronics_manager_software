/**
 * Compares the LLM's answer with the text the manager pasted. The LLM can invent or
 * shorten a part number, change a quantity or skip a line, and the answer still looks
 * fine. Nothing is removed or corrected here: every doubt becomes a warning, so a
 * false alarm never hides a result.
 */

const DASH = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/;
const BLANK = /[\s\u00AD\u200B-\u200D\u2060\uFEFF]/;
// Cyrillic capitals that look exactly like Latin ones: "С2-23" can be typed with either.
const LOOKALIKES = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', У: 'Y', Х: 'X', І: 'I', '×': 'X'
};

/** Text in one common spelling, always of the same length (so positions still match). */
const unify = (text) => text.split('').map((char) => {
    if (BLANK.test(char)) return ' ';
    if (DASH.test(char)) return '-';
    const upper = char.toUpperCase();
    return LOOKALIKES[upper] || (upper.length === 1 ? upper : char);
}).join('');

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

// Units written right after a number ("120Ом", "10шт"), in the unified spelling.
const UNITS = ['шт', 'штук', 'штуки', 'штука', 'pcs', 'pc', 'ом', 'ком', 'мом', 'мкф', 'нф', 'пф']
    .map(unify).join('|');
// Enough text around a part number to see whether it continues there.
const CONTEXT = 24;

/** "1000" as it may be written: "1000", "1 000", "1,000". */
const quantityPattern = (quantity) => String(quantity).split('').join('[ .,]?');

/** Does the part number start earlier in the line: "967325-2" in "1-967325-2"? */
const startsEarlier = (line, start, quantity, key) => {
    const before = line.unified.slice(Math.max(0, start - CONTEXT), start);
    if (!/[\p{L}\p{N}]-?$/u.test(before)) return false;
    // "p/n282080-1"
    if (/(?:^|[^\p{L}\p{N}])P\/?N-?$/u.test(before)) return false;
    // "10шт-BSS138", "10xBSS138". A bare "10-BSS138" too, but "1-967325-2" is one number.
    const separator = /^\p{L}/u.test(key) ? `(?:(?:${UNITS}|X)-?|-)` : `(?:${UNITS}|X)-?`;
    if (new RegExp(`(?:^|[^\\p{L}\\p{N}])${quantityPattern(quantity)} ?${separator}$`, 'u').test(before)) return false;
    // "Розетка-282080-1": an ordinary word.
    return !/[а-яіїєґ]{3,}-?$/i.test(line.original.slice(Math.max(0, start - CONTEXT), start));
};

/** Does the part number go on: "LM358DR" in "LM358DR/NOPB"? */
const endsLater = (line, end, quantity, key, keys) => {
    const after = line.unified.slice(end, end + CONTEXT);
    const goesOn = /^[-/#_]?[\p{L}\p{N}]/u.test(after) || (/^\.\d/.test(after) && /\d/.test(line.unified[end - 1]));
    if (!goesOn) return false;
    // "С2-23-0,25-120Ом"
    if (new RegExp(`^(?:${UNITS})(?![\\p{L}\\p{N}])`, 'u').test(after)) return false;
    // "BSS138x10", "BSS138-10шт". A bare "BSS138-10" too, but "5750913-7" is one number.
    const amount = quantityPattern(quantity);
    const bare = /\p{L}/u.test(key) ? `|[-/]${amount}` : '';
    if (new RegExp(`^(?:[-/]?X${amount}(?:${UNITS})?|[-/]${amount}(?:${UNITS})${bare})(?![\\p{L}\\p{N}])`, 'u').test(after)) return false;
    // "LM358/LM324": another component of the list.
    if (after[0] === '/' && keys.some((key) => line.unified.startsWith(key, end + 1))) return false;
    // "BSS138-транзистор": an ordinary word.
    return !/^[-/]?[а-яіїєґ]{3,}/i.test(line.original.slice(end, end + CONTEXT));
};

/** The whole word around a match, as the manager typed it. */
const wholeWord = (line, start, end) => {
    const before = line.original.slice(Math.max(0, start - CONTEXT), start).match(/\S*$/)[0];
    const after = line.original.slice(end, end + CONTEXT).match(/^\S*/)[0];
    return (before + line.original.slice(start, end) + after).replace(/^[("'«]+|[)"'»,;:.]+$/g, '');
};

/**
 * Where a component's part number is in the text: `whole` places, and places where it
 * is only a part of a longer number (`cut`). Spaces, letter case, dash types and
 * Latin/Cyrillic look-alikes don't matter.
 */
const findName = (key, quantity, lines, keys) => {
    const pattern = new RegExp(key.split('').map(escapeRegExp).join(' *'), 'g');
    const whole = [];
    const cut = [];
    for (const line of lines) {
        for (const match of line.unified.matchAll(pattern)) {
            const start = match.index;
            const end = start + match[0].length;
            if (startsEarlier(line, start, quantity, key) || endsLater(line, end, quantity, key, keys)) {
                cut.push({ line, word: wholeWord(line, start, end) });
            } else {
                whole.push({ line });
            }
        }
    }
    return { whole, cut };
};

/**
 * Every whole number the text can contain. "1,000" counts as 1, 0 and 1000: the aim is
 * to catch a quantity that isn't there at all, not to decide what the manager meant.
 */
const numbersIn = (lines) => {
    const numbers = new Set();
    for (const { unified, original } of lines) {
        const runs = [...unified.matchAll(/\d+/g)];
        runs.forEach((run, index) => {
            // Digits inside a part number ("BSS138") are not a quantity; "x10" is.
            const before = original.slice(Math.max(0, run.index - 2), run.index);
            if (/[a-z]$/i.test(before) && !/(?:^|\P{L})x$/iu.test(before)) return;

            let digits = run[0];
            let end = run.index + digits.length;
            numbers.add(Number(digits));
            // Up to 9 digits: longer than any accepted quantity, and quick on endless rows of numbers.
            for (let i = index + 1; i < runs.length && digits.length <= 6; i++) {
                const next = runs[i];
                if (next[0].length !== 3 || !/^[ .,]$/.test(unified.slice(end, next.index))) break;
                digits += next[0];
                end = next.index + 3;
                numbers.add(Number(digits));
            }
            // "2к", "2 тыс."
            if (/^ ?(?:K(?![\p{L}\p{N}])|TЫC|TИC)/u.test(unified.slice(end, end + 5))) numbers.add(Number(digits) * 1000);
        });
    }
    return numbers;
};

const CONTACTS = new RegExp([
    '@', 'https?:', 'www\\.', '\\+38', '\\(?\\b0\\d{2}\\)?[ -]\\d{3}[ -]\\d{2}[ -]?\\d{2}', 'UA\\d{20}',
    '(?:^|[^\\p{L}])(?:тел|моб|tel|phone|viber|telegram|iban|єдрпоу|іпн|инн)(?:[^\\p{L}]|$)'
].join('|'), 'iu');
const DATES = /\d{1,2}[./]\d{1,2}[./]\d{2,4}/g;
const DOCUMENT = /замовлен|заказ|рахун|сч[её]т|догов|накладн|invoice|order/i;
const COUNTED = /\d ?(?:шт|штук\p{L}*|pcs|pc|м|метр\p{L}*|кг|уп|компл\p{L}*|к-т)(?![\p{L}\p{N}])|[-–—] ?\d+ ?[.;,]?$/iu;

/**
 * Does a line nobody searched for look like it names a component? It has a word with
 * letters and digits ("BC847B"), a long number ("14011213102000"), or text with an
 * amount ("Кабель МГТФ - 5 м"). Greetings, contacts, dates and a lone "5 шт" don't.
 */
const looksLikeComponent = (original) => {
    if (CONTACTS.test(original)) return false;
    const line = original.replace(DATES, ' ').trim();

    const words = line.split(/[\s,;()]+/);
    const isPartNumber = (word) =>
        /\d.*\d/.test(word) && /\p{L}/u.test(word) && !/^\d+[а-яіїєґ]{1,6}\.?$/i.test(word);
    if (words.some(isPartNumber)) return true;
    if (/\d[\d-]{4,}\d/.test(line) && !DOCUMENT.test(line)) return true;
    return /\p{L}{3}/u.test(line.replace(COUNTED, ' ')) && COUNTED.test(line);
};

const MAX_LINE_SHOWN = 200;
const shorten = (line) => (line.length > MAX_LINE_SHOWN ? `${line.slice(0, MAX_LINE_SHOWN)}…` : line);

/**
 * Adds warnings to components ([{ name, quantity, warnings? }]) whose part number or
 * quantity is not in `text`, and lists the lines that look like a component but were
 * not extracted. Returns { components, skippedLines }.
 */
const checkAgainstText = (components, text) => {
    const lines = text.split(/[\n\r\v\f\u0085\u2028\u2029]+/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((original) => ({ original, unified: unify(original) }));
    const numbers = numbersIn(lines);
    const keys = components.map(({ name }) => unify(name).replace(/ /g, ''));
    const searchedLines = new Set();

    const checked = components.map((component, index) => {
        const { name, quantity, warnings = [] } = component;
        const found = [];

        const { whole, cut } = findName(keys[index], quantity, lines, keys);
        (whole.length > 0 ? whole : cut).forEach(({ line }) => searchedLines.add(line));
        if (whole.length === 0) {
            found.push(cut.length > 0
                ? `The text says "${cut[0].word}", not "${name}"; check the part number`
                : `"${name}" is not in the text; check the part number`);
        }
        // With a warning, the quantity is already our own 1.
        if (warnings.length === 0 && !numbers.has(quantity)) {
            found.push(`Quantity ${quantity} is not written as a number in the text; check it`);
        }
        return found.length > 0 ? { ...component, warnings: [...found, ...warnings] } : component;
    });

    const skippedLines = lines
        .filter((line) => !searchedLines.has(line) && looksLikeComponent(line.original))
        .map((line) => shorten(line.original));
    return { components: checked, skippedLines };
};

module.exports = { checkAgainstText };
