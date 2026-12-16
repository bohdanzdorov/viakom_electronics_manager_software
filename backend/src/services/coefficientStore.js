const fs = require('fs');
const path = require('path');

/**
 * Where the managers' coefficients are kept.
 *
 * With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, they are stored
 * in Upstash Redis: shared by everyone using the app and kept across deploys and
 * restarts. Without them (local development), they are kept in a JSON file,
 * which a hosted server loses whenever it restarts.
 */

const REDIS_KEY = 'viakom:coefficients';
// An unreachable Redis must not leave the manager waiting: fail and show the error.
const REDIS_TIMEOUT_MS = 5000;

// COEFF_FILE lets tests (or deployments) point at a different file.
const getCoeffFilePath = () => process.env.COEFF_FILE || path.join(__dirname, '../../coefficients.json');

const getRedisConfig = () => {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    return url && token ? { url, token } : null;
};

/** Where the coefficients are stored, for the start-up log. */
const describeStorage = () => {
    if (getRedisConfig()) return 'Coefficients are stored in Upstash Redis.';
    const partial = process.env.UPSTASH_REDIS_REST_URL || process.env.UPSTASH_REDIS_REST_TOKEN;
    return (partial ? 'Only one of UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN is set. ' : '') +
        `Coefficients are stored in ${getCoeffFilePath()}; on a hosted server they are lost when it restarts.`;
};

/** Sends one command (e.g. ["GET", key]) to the Upstash REST API and returns its result. */
const redisCommand = async ({ url, token }, command) => {
    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(REDIS_TIMEOUT_MS)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) {
        throw new Error(`Upstash ${command[0]} failed (status ${response.status}): ${body.error || 'no details'}`);
    }
    return body.result;
};

/** The saved coefficients as stored (JSON text), or null if none are saved yet. */
const readRaw = async () => {
    const redis = getRedisConfig();
    if (redis) return redisCommand(redis, ['GET', REDIS_KEY]);

    const filePath = getCoeffFilePath();
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
};

const writeRaw = async (text) => {
    const redis = getRedisConfig();
    if (redis) {
        await redisCommand(redis, ['SET', REDIS_KEY, text]);
        return;
    }
    fs.writeFileSync(getCoeffFilePath(), text, 'utf8');
};

module.exports = { readRaw, writeRaw, describeStorage, REDIS_KEY };
