const { FALLBACK_QUANTITY } = require('../utils/quantity');

// Longer than any real part number: the model copied a whole line instead.
const MAX_NAME_LENGTH = 100;
const MAX_QUANTITY = 1000000;
const MAX_COMPONENTS = 200;

/** The model's answer can't be used. Asking again may help, unless the list is `tooLong`. */
class LlmAnswerError extends Error {
    constructor(message, { tooLong = false } = {}) {
        super(message);
        this.name = 'LlmAnswerError';
        this.tooLong = tooLong;
    }
}

/**
 * One component of the answer, ready to search. A missing or impossible quantity
 * becomes 1 with a warning, so the part is still searched and the manager knows
 * to check it. Anything else that is wrong makes the whole answer unusable.
 */
const checkComponent = (component, position) => {
    const name = typeof component?.name === 'string' ? component.name.trim() : '';
    if (name === '') {
        throw new LlmAnswerError(`component ${position} has no name`);
    }
    if (name.length > MAX_NAME_LENGTH) {
        throw new LlmAnswerError(`the name of component ${position} is longer than ${MAX_NAME_LENGTH} characters`);
    }

    const { quantity } = component;
    if (quantity === null) {
        return { name, quantity: FALLBACK_QUANTITY, warnings: [`No quantity given; using ${FALLBACK_QUANTITY}`] };
    }
    if (typeof quantity !== 'number') {
        throw new LlmAnswerError(`the quantity of component ${position} is not a number or null`);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
        return {
            name,
            quantity: FALLBACK_QUANTITY,
            warnings: [
                `Quantity ${quantity} is not a whole number from 1 to ${MAX_QUANTITY.toLocaleString('en-US')}; ` +
                `using ${FALLBACK_QUANTITY}`
            ]
        };
    }
    return { name, quantity };
};

/**
 * Checks one choice of the model's reply and returns its components:
 * [{ name, quantity, warnings? }], or [] if the text contains none.
 * Strict mode should already guarantee the format; this makes sure nothing else
 * ever reaches the suppliers. Throws LlmAnswerError if the answer can't be used.
 */
const readLlmAnswer = (choice) => {
    // The list is too long for one answer; asking again would cut it off again.
    if (choice?.finish_reason === 'length') {
        throw new LlmAnswerError('the answer was cut off before its end', { tooLong: true });
    }

    const content = choice?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
        throw new LlmAnswerError('the answer is empty');
    }

    let answer;
    try {
        answer = JSON.parse(content);
    } catch {
        throw new LlmAnswerError('the answer is not valid JSON');
    }

    const components = answer?.components;
    if (!Array.isArray(components)) {
        throw new LlmAnswerError('the answer has no "components" list');
    }
    // Asking again would return the same long list.
    if (components.length > MAX_COMPONENTS) {
        throw new LlmAnswerError(
            `the list has ${components.length} components (maximum ${MAX_COMPONENTS})`,
            { tooLong: true }
        );
    }
    return components.map((component, index) => checkComponent(component, index + 1));
};

module.exports = { readLlmAnswer, LlmAnswerError, MAX_NAME_LENGTH, MAX_QUANTITY, MAX_COMPONENTS };
