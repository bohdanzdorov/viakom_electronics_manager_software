const mockCreate = jest.fn();

jest.mock('groq-sdk', () =>
  jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } }
  }))
);

const {
  extractComponentsFromText,
  normalizeExtractedComponents
} = require('../../src/services/llmService');

const llmReplies = (content) =>
  mockCreate.mockResolvedValueOnce({ choices: [{ message: { content } }] });

// Drop replies queued by a previous test that failed before using them
// (clearMocks only clears recorded calls, not queued once-values).
beforeEach(() => mockCreate.mockReset());

describe('normalizeExtractedComponents', () => {
  const expected = [{ name: 'TSM102A1', quantity: 10 }];

  it.each([
    ['a plain array', [{ name: 'TSM102A1', quantity: 10 }]],
    ['{ components: [...] }', { components: [{ name: 'TSM102A1', quantity: 10 }] }],
    ['{ items: [...] }', { items: [{ name: 'TSM102A1', quantity: 10 }] }],
    ['{ data: [...] }', { data: [{ name: 'TSM102A1', quantity: 10 }] }],
    ['a single object', { name: 'TSM102A1', quantity: 10 }]
  ])('accepts %s', (_label, input) => {
    expect(normalizeExtractedComponents(input)).toEqual(expected);
  });

  it.each(['partNumber', 'part_number', 'mpn'])('accepts "%s" as the name field', (field) => {
    expect(normalizeExtractedComponents([{ [field]: 'TSM102A1', quantity: 10 }])).toEqual(expected);
  });

  it('turns bare strings into quantity 1', () => {
    expect(normalizeExtractedComponents(['  5750913-7  ', ''])).toEqual([{ name: '5750913-7', quantity: 1 }]);
  });

  it('trims names and drops entries without a name', () => {
    expect(normalizeExtractedComponents([
      { name: '  DTM06-12S ', quantity: 4 },
      { name: '   ', quantity: 2 },
      { quantity: 3 },
      null,
      42
    ])).toEqual([{ name: 'DTM06-12S', quantity: 4 }]);
  });

  it.each([
    ['missing', undefined, 1],
    ['zero', 0, 1],
    ['negative', -5, 1],
    ['not a number', 'many', 1],
    ['a numeric string', '7', 7],
    ['a decimal', 2.9, 2]
  ])('quantity %s -> %i', (_label, quantity, expectedQty) => {
    expect(normalizeExtractedComponents([{ name: 'X', quantity }])).toEqual([{ name: 'X', quantity: expectedQty }]);
  });

  it.each([[null], [undefined], ['text'], [{ foo: 'bar' }]])('returns [] for unusable input %p', (input) => {
    expect(normalizeExtractedComponents(input)).toEqual([]);
  });
});

describe('extractComponentsFromText', () => {
  it('sends the user text to the model with temperature 0', async () => {
    llmReplies('[{ "name": "TSM102A1", "quantity": 10 }]');

    await extractComponentsFromText('Мікросхема TSM102A1 - 10 шт');

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const request = mockCreate.mock.calls[0][0];
    expect(request.temperature).toBe(0);
    expect(request.messages[0].content).toContain('Мікросхема TSM102A1 - 10 шт');
  });

  it('parses a plain JSON reply', async () => {
    llmReplies('[{ "name": "TSM102A1", "quantity": 10 }, { "name": "5750913-7", "quantity": 3 }]');

    await expect(extractComponentsFromText('...')).resolves.toEqual([
      { name: 'TSM102A1', quantity: 10 },
      { name: '5750913-7', quantity: 3 }
    ]);
  });

  it('strips a ```json markdown fence around the reply', async () => {
    llmReplies('```json\n[{ "name": "TSM102A1", "quantity": 10 }]\n```');

    await expect(extractComponentsFromText('...')).resolves.toEqual([{ name: 'TSM102A1', quantity: 10 }]);
  });

  it.each([
    ['an empty reply', ''],
    ['invalid JSON', 'Here are your components: TSM102A1'],
    ['a null reply', null]
  ])('throws a clear error for %s', async (_label, content) => {
    llmReplies(content);

    await expect(extractComponentsFromText('...')).rejects.toThrow('Failed to parse component text using LLM.');
  });

  it('throws a clear error when the API call fails', async () => {
    mockCreate.mockRejectedValueOnce(new Error('429 rate limited'));

    await expect(extractComponentsFromText('...')).rejects.toThrow('Failed to parse component text using LLM.');
  });
});
