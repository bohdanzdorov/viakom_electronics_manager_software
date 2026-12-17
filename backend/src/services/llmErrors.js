const MAX_COMPONENTS_HINT = 100;

/** The text could not be read by the LLM. `message` is written for the manager. */
class LlmError extends Error {
    constructor(status, message, cause) {
        super(message, { cause });
        this.name = 'LlmError';
        this.status = status;
    }
}

const listTooLong = (cause) => new LlmError(
    400,
    `The list is too long for the AI. Split it into parts of at most ${MAX_COMPONENTS_HINT} components and search them one by one.`,
    cause
);

const unusableAnswer = (cause) => new LlmError(
    502,
    'The AI\'s answer could not be used. Try again; if the list is long, split it into smaller parts.',
    cause
);

/** How long Groq asks us to wait after a 429, in seconds, or null if it doesn't say. */
const retryAfterSeconds = (error) => {
    const seconds = Number.parseFloat(error.headers?.get?.('retry-after'));
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
};

const duration = (seconds) => {
    const minutes = Math.ceil(seconds / 60);
    return minutes <= 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
};

const limitReached = (error) => {
    const seconds = retryAfterSeconds(error);
    // The per-minute limit passes by itself; a longer wait means the daily one is used up.
    return new LlmError(
        503,
        seconds !== null && seconds > 60
            ? `The AI's request limit is used up. Try again in about ${duration(seconds)}, or upload the list as an Excel or PDF file.`
            : 'The AI service is busy. Try again in a minute.',
        error
    );
};

/** Explains a failed request to Groq (an error of its client, with the HTTP `status` if there was an answer). */
const requestFailed = (error) => {
    if (error.status === 413) return listTooLong(error);
    if (error.status === 429) return limitReached(error);
    // Strict mode could not finish the answer, e.g. because it was cut off.
    if (error.status === 400 && error.error?.error?.code === 'json_validate_failed') return unusableAnswer(error);
    if (error.status === 401 || error.status === 403) {
        return new LlmError(
            503,
            'The AI service did not accept the server\'s key (GROQ_API_KEY), so text can\'t be searched until it is replaced. ' +
            'Excel and PDF files still work.',
            error
        );
    }
    return new LlmError(
        503,
        'The AI service is not available right now. Try again in a few minutes, or upload the list as an Excel or PDF file.',
        error
    );
};

module.exports = { LlmError, listTooLong, unusableAnswer, requestFailed, retryAfterSeconds };
