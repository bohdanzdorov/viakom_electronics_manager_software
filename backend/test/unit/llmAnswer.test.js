const { readLlmAnswer, LlmAnswerError } = require('../../src/services/llmAnswer');

const reply = (content, finishReason = 'stop') => ({
  finish_reason: finishReason,
  message: { content: typeof content === 'string' || content === null ? content : JSON.stringify(content) }
});
const read = (...components) => readLlmAnswer(reply({ components }));
const errorOf = (choice) => {
  try {
    readLlmAnswer(choice);
  } catch (error) {
    return error;
  }
  throw new Error('the answer was accepted');
};

describe('a usable answer', () => {
  it('returns the components in order, without warnings', () => {
    expect(read({ name: 'TSM102A1', quantity: 10 }, { name: '5750913-7', quantity: 3 })).toEqual([
      { name: 'TSM102A1', quantity: 10 },
      { name: '5750913-7', quantity: 3 }
    ]);
  });

  it('returns [] when the text has no components', () => {
    expect(read()).toEqual([]);
  });

  it('trims names', () => {
    expect(read({ name: '  DTM06-12S ', quantity: 4 })).toEqual([{ name: 'DTM06-12S', quantity: 4 }]);
  });

  it('accepts the limits: 100 characters, 1 and 1,000,000 pieces, 200 components', () => {
    const name = 'A'.repeat(100);
    expect(read({ name, quantity: 1 }, { name, quantity: 1000000 })).toEqual([
      { name, quantity: 1 },
      { name, quantity: 1000000 }
    ]);
    expect(read(...Array(200).fill({ name: 'BSS138', quantity: 1 }))).toHaveLength(200);
  });
});

describe('a quantity the manager has to check', () => {
  it('uses 1 with a warning when the text gives none', () => {
    expect(read({ name: 'TSM102A1', quantity: null }, { name: 'BSS138', quantity: 5 })).toEqual([
      { name: 'TSM102A1', quantity: 1, warnings: ['No quantity given; using 1'] },
      { name: 'BSS138', quantity: 5 }
    ]);
  });

  it.each([0, -5, 2.5, 1000001])('uses 1 with a warning for %p', (quantity) => {
    expect(read({ name: 'TSM102A1', quantity })).toEqual([{
      name: 'TSM102A1',
      quantity: 1,
      warnings: [`Quantity ${quantity} is not a whole number from 1 to 1,000,000; using 1`]
    }]);
  });
});

describe('an unusable answer', () => {
  const ok = { name: 'BSS138', quantity: 5 };

  it.each([
    ['missing', undefined, 'the answer is empty'],
    ['null', reply(null), 'the answer is empty'],
    ['blank', reply('  '), 'the answer is empty'],
    ['not JSON', reply('Here are your components: TSM102A1'), 'the answer is not valid JSON'],
    ['JSON null', reply('null'), 'the answer has no "components" list'],
    ['a bare list (the old format)', reply([ok]), 'the answer has no "components" list'],
    ['another field name', reply({ items: [ok] }), 'the answer has no "components" list'],
    ['components not a list', reply({ components: ok }), 'the answer has no "components" list'],
    ['a component that is null', reply({ components: [ok, null] }), 'component 2 has no name'],
    ['a component that is text', reply({ components: ['BSS138'] }), 'component 1 has no name'],
    ['a blank name', reply({ components: [ok, { name: ' ', quantity: 1 }] }), 'component 2 has no name'],
    ['a name that is not text', reply({ components: [{ name: 138, quantity: 1 }] }), 'component 1 has no name'],
    ['a name over 100 characters', reply({ components: [{ name: 'A'.repeat(101), quantity: 1 }] }),
      'the name of component 1 is longer than 100 characters'],
    ['no quantity field', reply({ components: [{ name: 'BSS138' }] }),
      'the quantity of component 1 is not a number or null'],
    ['a quantity that is text', reply({ components: [{ name: 'BSS138', quantity: '5' }] }),
      'the quantity of component 1 is not a number or null']
  ])('is rejected, and worth asking again: %s', (_label, choice, message) => {
    const error = errorOf(choice);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toBe(message);
    expect(error.tooLong).toBe(false);
  });

  it.each([
    ['more than 200 components', reply({ components: Array(201).fill(ok) }),
      'the list has 201 components (maximum 200)'],
    ['an answer that was cut off', reply({ components: [ok] }, 'length'), 'the answer was cut off before its end']
  ])('is rejected as too long, so not worth asking again: %s', (_label, choice, message) => {
    const error = errorOf(choice);
    expect(error).toBeInstanceOf(LlmAnswerError);
    expect(error.message).toBe(message);
    expect(error.tooLong).toBe(true);
  });
});
