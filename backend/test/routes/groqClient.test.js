// The other tests replace the Groq client. These use the real one against a fake
// server, to check that its own behaviour fits ours.
const nock = require('nock');
const request = require('supertest');

const mockSleep = jest.fn().mockResolvedValue();
jest.mock('node:timers/promises', () => ({ setTimeout: (...args) => mockSleep(...args) }));

const app = require('../../src/app');

const groq = () => nock('https://api.groq.com').post('/openai/v1/chat/completions');
const search = () => request(app).post('/api/components/parse-text').send({ text: 'BSS138 - 5' });

it('answers at once when the daily limit is used up, instead of waiting for it to pass', async () => {
  groq().reply(429, { error: { message: 'Rate limit reached', code: 'rate_limit_exceeded' } }, { 'retry-after': '835' });

  const res = await search().expect(503);

  expect(res.body.message).toMatch(/^The AI's request limit is used up\. Try again in about 14 minutes/);
  expect(mockSleep).not.toHaveBeenCalled();
});

it('recognises an answer that strict mode could not finish', async () => {
  groq().reply(400, { error: { message: 'Failed to validate JSON.', code: 'json_validate_failed', failed_generation: '' } });

  const res = await search().expect(502);

  expect(res.body.message).toMatch(/^The AI's answer could not be used\./);
});

it('sends exactly three requests when Groq cannot be reached', async () => {
  groq().times(3).replyWithError('connect ECONNREFUSED');

  const res = await search().expect(503);

  expect(res.body.message).toMatch(/^The AI service is not available right now\./);
  expect(mockSleep.mock.calls).toEqual([[1000], [2000]]);
  expect(nock.isDone()).toBe(true);
});

it('reads an answer after a short wait', async () => {
  groq().reply(429, { error: { message: 'Rate limit reached' } }, { 'retry-after': '2' });
  groq().reply(200, { choices: [{ finish_reason: 'stop', message: { content: '{ "components": [] }' } }] });

  const res = await search().expect(400);

  expect(res.body.message).toMatch(/Could not extract any components/);
  expect(mockSleep.mock.calls).toEqual([[2000]]);
});
