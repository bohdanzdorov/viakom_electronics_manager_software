const fs = require('fs');
const path = require('path');
const request = require('supertest');
const nock = require('nock');

const mockCreate = jest.fn();
jest.mock('groq-sdk', () =>
  jest.fn().mockImplementation(() => ({
    chat: { completions: { create: mockCreate } }
  }))
);

const app = require('../../src/app');
const { _resetTokenCache } = require('../../src/services/digikeyService');
const {
  allSuppliersFound,
  mouserFound,
  mouserNotFound,
  tmeFound,
  tmeNotFound,
  digikeyFound,
  digikeyPart,
  digikeyNotFound,
  digikeyToken
} = require('../helpers/suppliers');
const { xlsxBuffer, cleanupTempXlsx } = require('../helpers/excel');

afterAll(() => cleanupTempXlsx());

const UPLOAD_DIR = path.resolve('uploads');
const SPEC_PDF = path.join(__dirname, '../fixtures/spec-sample.pdf');

const llmReplies = (content) =>
  mockCreate.mockResolvedValueOnce({ choices: [{ message: { content } }] });

const uploadedFiles = () => (fs.existsSync(UPLOAD_DIR) ? fs.readdirSync(UPLOAD_DIR) : []);

beforeEach(() => {
  // Drop replies queued by a previous test that failed before using them
  // (clearMocks only clears recorded calls, not queued once-values).
  mockCreate.mockReset();
  _resetTokenCache();
  digikeyToken();
});

describe('POST /api/components/parse-text', () => {
  it('400 when text is missing or blank', async () => {
    await request(app).post('/api/components/parse-text').send({}).expect(400);
    const res = await request(app).post('/api/components/parse-text').send({ text: '   ' }).expect(400);
    expect(res.body.message).toBe('No text provided');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('400 when text is not a string, or there is no JSON body', async () => {
    const res = await request(app).post('/api/components/parse-text').send({ text: 42 }).expect(400);
    expect(res.body.message).toBe('No text provided');
    await request(app).post('/api/components/parse-text').expect(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('400 for text over 20,000 characters, without calling the LLM', async () => {
    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'x'.repeat(20001) })
      .expect(400);

    expect(res.body.message).toBe(
      'The text is too long (20,001 characters, maximum 20,000). Split it into smaller parts.'
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('accepts text of exactly 20,000 characters', async () => {
    llmReplies('{ "components": [] }');
    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'x'.repeat(20000) })
      .expect(400);

    // Reached the LLM (which found nothing), so the length was accepted.
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(res.body.message).toMatch(/Could not extract/);
  });

  it('400 when the LLM finds no components', async () => {
    llmReplies('{ "components": [] }');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'hello, how are you?' })
      .expect(400);

    expect(res.body.message).toMatch(/Could not extract any components/);
  });

  it('502 when the LLM reply is not JSON twice, without internal error details', async () => {
    llmReplies('Sorry, I cannot help with that.');
    llmReplies('Sorry, I still cannot help with that.');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'Резистор 10k - 5 шт' })
      .expect(502);

    // Only an explanation for the manager: the JSON parse error stays in the server log.
    expect(res.body).toEqual({
      message: 'The AI\'s answer could not be used. Try again; if the list is long, split it into smaller parts.'
    });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it('503 with an explanation when Groq does not accept the key', async () => {
    mockCreate.mockRejectedValueOnce(Object.assign(new Error('401 Invalid API Key: gsk_secret'), { status: 401 }));

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'BSS138 - 5' })
      .expect(503);

    expect(res.body).toEqual({
      message: 'The AI service did not accept the server\'s key (GROQ_API_KEY), so text can\'t be searched until it is replaced. ' +
        'Excel and PDF files still work.'
    });
  });

  it('500 without details for an unexpected error', async () => {
    mockCreate.mockResolvedValueOnce(undefined); // a bug, not a failed request

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'BSS138 - 5' })
      .expect(500);

    expect(res.body).toEqual({ message: 'Internal server error processing text' });
  });

  it('warns about a component without a quantity, and searches it as 1 piece', async () => {
    llmReplies('{ "components": [{ "name": "TSM102A1", "quantity": null }, { "name": "BSS138", "quantity": 10 }] }');
    allSuppliersFound('TSM102A1');
    allSuppliersFound('BSS138');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'TSM102A1\nBSS138 - 10' })
      .expect(200);

    const [unclear, clear] = res.body.components;
    expect(unclear).toMatchObject({
      name: 'TSM102A1', requestedQuantity: 1, warnings: ['No quantity given; using 1']
    });
    expect(unclear.mouser.price).toBe('$0.50');
    expect(clear.requestedQuantity).toBe(10);
    expect(clear).not.toHaveProperty('warnings');
  });

  it('returns every component with results from all three suppliers', async () => {
    llmReplies('{ "components": [{ "name": "5750913-7", "quantity": 3 }, { "name": "TSM102A1", "quantity": 10 }] }');
    allSuppliersFound('5750913-7');
    allSuppliersFound('TSM102A1');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'ВИЛКА 5750913-7 TE Connectivity - 3шт.\nTSM102A1 - 10' })
      .expect(200);

    expect(res.body.count).toBe(2);
    expect(res.body).not.toHaveProperty('skippedLines');
    expect(res.body.components.map((c) => [c.name, c.requestedQuantity])).toEqual([
      ['5750913-7', 3],
      ['TSM102A1', 10]
    ]);
    const [connector, chip] = res.body.components;
    // qty 3 -> first price break at every supplier
    expect(connector.mouser).toMatchObject({ inStock: '1234', price: '$0.50' });
    expect(connector.tme).toMatchObject({ inStock: '500', price: '$0.3' });
    expect(connector.digikey).toMatchObject({ inStock: '2500', price: 0.45 });
    // qty 10 -> the 10+ price break at every supplier
    expect(chip.mouser.price).toBe('$0.40');
    expect(chip.tme.price).toBe('$0.25');
    expect(chip.digikey.price).toBe(0.35);
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('warns about an invented part and lists the lines that were skipped', async () => {
    llmReplies('{ "components": [{ "name": "BSS138", "quantity": 5 }, { "name": "IRF540N", "quantity": 5 }] }');
    allSuppliersFound('BSS138');
    allSuppliersFound('IRF540N');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'BSS138 - 5 шт\nBC847B - 10 шт\nДякую!' })
      .expect(200);

    const [real, invented] = res.body.components;
    expect(real).not.toHaveProperty('warnings');
    expect(invented.warnings).toEqual(['"IRF540N" is not in the text; check the part number']);
    expect(invented.mouser.price).toBe('$0.50');
    expect(res.body.skippedLines).toEqual(['BC847B - 10 шт']);
  });

  it('prices the same part separately when it appears twice with different quantities', async () => {
    llmReplies('{ "components": [{ "name": "BSS138", "quantity": 5 }, { "name": "BSS138", "quantity": 50 }] }');
    // Same part, so the suppliers answer the same; only the price break differs.
    allSuppliersFound('BSS138');
    allSuppliersFound('BSS138');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'BSS138 - 5 шт\nBSS138 - 50 шт' })
      .expect(200);

    const [few, many] = res.body.components;
    expect([few.requestedQuantity, few.mouser.price, few.tme.price, few.digikey.price])
      .toEqual([5, '$0.50', '$0.3', 0.45]);
    expect([many.requestedQuantity, many.mouser.price, many.tme.price, many.digikey.price])
      .toEqual([50, '$0.40', '$0.25', 0.35]);
  });

  it('still answers 200 when a part is found nowhere', async () => {
    llmReplies('{ "components": [{ "name": "NOPE-123", "quantity": 1 }] }');
    mouserNotFound('NOPE-123');
    tmeNotFound('NOPE-123');
    digikeyNotFound('NOPE-123');

    const res = await request(app)
      .post('/api/components/parse-text')
      .send({ text: 'NOPE-123' })
      .expect(200);

    const [component] = res.body.components;
    expect(component.mouser.error).toBe('Not found');
    expect(component.tme.error).toBe('Not found');
    expect(component.digikey.error).toBe('Not found');
  });
});

describe('POST /api/components/upload', () => {
  it('400 when no file is attached', async () => {
    const res = await request(app).post('/api/components/upload').expect(400);
    expect(res.body.message).toBe('No file uploaded');
  });

  it('searches every row of an Excel file and deletes the upload afterwards', async () => {
    const before = uploadedFiles();
    // Different data per part, so results attached to the wrong row would show.
    mouserFound('BSS138', { availability: '111 In Stock', manufacturer: 'onsemi' });
    tmeFound('BSS138', { amount: 222, producer: 'ONSEMI' });
    digikeyFound('BSS138', { exactMatches: [digikeyPart({ quantityAvailable: 333, manufacturer: 'onsemi' })] });
    mouserFound('AO3401A', { availability: '444 In Stock', manufacturer: 'Alpha & Omega' });
    tmeFound('AO3401A', { amount: 555, producer: 'ALPHA & OMEGA' });
    digikeyFound('AO3401A', { exactMatches: [digikeyPart({ quantityAvailable: 666, manufacturer: 'Alpha & Omega' })] });

    const res = await request(app)
      .post('/api/components/upload')
      .attach('file', await xlsxBuffer([['BSS138', 5], ['AO3401A', 2]]), 'bom.xlsx')
      .expect(200);

    const [first, second] = res.body.components;
    expect([first.name, first.requestedQuantity]).toEqual(['BSS138', 5]);
    expect([first.mouser.inStock, first.tme.inStock, first.digikey.inStock]).toEqual(['111', '222', '333']);
    expect([second.name, second.requestedQuantity]).toEqual(['AO3401A', 2]);
    expect([second.mouser.inStock, second.tme.inStock, second.digikey.inStock]).toEqual(['444', '555', '666']);
    expect(uploadedFiles()).toEqual(before);
  });

  it('parses an uploaded PDF specification', async () => {
    // The fixture has 14 parts; let every supplier answer "not found" for all of them.
    nock('https://api.mouser.com').post('/api/v1/search/keyword').query(true).times(14)
      .reply(200, { SearchResults: { Parts: [] } });
    nock('https://api.tme.eu').post('/Products/Search.json').times(14)
      .reply(200, { Data: { ProductList: [] } });
    nock('https://api.digikey.com').post('/products/v4/search/keyword').times(14)
      .reply(200, { ExactMatches: [], Products: [] });

    const res = await request(app)
      .post('/api/components/upload')
      .attach('file', SPEC_PDF)
      .expect(200);

    expect(res.body.count).toBe(14);
    // Warnings about unclear quantities reach the API response.
    expect(res.body.components.find((c) => c.name === 'BAT54S')).toMatchObject({
      requestedQuantity: 1,
      warnings: ['quantity is split into separate pieces "2", "500"; using 1']
    });
    expect(res.body.components[0]).toMatchObject({ name: '100nF 50V 0603 X7R', requestedQuantity: 4 });
  });

  it('400 when the file has no components, without calling any supplier, and deletes the upload', async () => {
    const before = uploadedFiles();
    // Every supplier endpoint answers if called, so a call would not fail the request;
    // the scopes below record whether any was made. (Even with an empty list,
    // searchDigikey fetches an OAuth token, so the token scope catches a missing guard.)
    nock.cleanAll();
    const supplierScopes = {
      digikeyToken: nock('https://api.digikey.com').post('/v1/oauth2/token')
        .reply(200, { access_token: 'token', expires_in: 600 }),
      digikey: nock('https://api.digikey.com').post('/products/v4/search/keyword')
        .reply(200, { ExactMatches: [], Products: [] }),
      mouser: nock('https://api.mouser.com').post('/api/v1/search/keyword').query(true)
        .reply(200, { SearchResults: { Parts: [] } }),
      tme: nock('https://api.tme.eu').post('/Products/Search.json')
        .reply(200, { Data: { ProductList: [] } })
    };

    const res = await request(app)
      .post('/api/components/upload')
      .attach('file', await xlsxBuffer([[null, 5], ['BSS138', 0]]), 'empty.xlsx')
      .expect(400);

    expect(res.body.message).toMatch(/No components found in the file/);
    expect(uploadedFiles()).toEqual(before);
    for (const [supplier, scope] of Object.entries(supplierScopes)) {
      expect({ supplier, called: scope.isDone() }).toEqual({ supplier, called: false });
    }
  });

  it('500 for a damaged .xlsx (right format, unreadable content), and the upload is still deleted', async () => {
    const before = uploadedFiles();
    const damaged = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from('not really a zip')]);

    const res = await request(app)
      .post('/api/components/upload')
      .attach('file', damaged, 'broken.xlsx')
      .expect(500);

    expect(res.body).toEqual({ message: 'Internal server error processing file' });
    expect(uploadedFiles()).toEqual(before);
  });
});

describe('POST /api/components/upload: rejected files', () => {
  // Any supplier call would mean a rejected file was processed anyway.
  beforeEach(() => nock.cleanAll());

  const upload = () => request(app).post('/api/components/upload');

  it.each([
    ['an old Excel .xls file', 'bom.xls'],
    ['a CSV file', 'bom.csv'],
    ['a file without an extension', 'bom']
  ])('400 for %s, and nothing is saved', async (_, filename) => {
    const before = uploadedFiles();

    const res = await upload().attach('file', Buffer.from('BSS138;5'), filename).expect(400);

    expect(res.body.message).toBe('Only .xlsx and .pdf files are supported');
    expect(uploadedFiles()).toEqual(before);
  });

  it('400 when a file named .xlsx is not an Excel file, and it is deleted', async () => {
    const before = uploadedFiles();

    const res = await upload()
      .attach('file', Buffer.from('this is not a spreadsheet'), 'bom.xlsx')
      .expect(400);

    expect(res.body.message).toBe('The file is not a valid Excel (.xlsx) file');
    expect(uploadedFiles()).toEqual(before);
  });

  it('400 when a file named .pdf is not a PDF (here: an Excel file), and it is deleted', async () => {
    const before = uploadedFiles();

    const res = await upload()
      .attach('file', await xlsxBuffer([['BSS138', 5]]), 'spec.pdf')
      .expect(400);

    expect(res.body.message).toBe('The file is not a valid PDF file');
    expect(uploadedFiles()).toEqual(before);
  });

  it('accepts upper-case extensions and checks the content, not the name', async () => {
    // A real PDF named .PDF reaches the parser (and is then searched).
    nock('https://api.mouser.com').post('/api/v1/search/keyword').query(true).times(14)
      .reply(200, { SearchResults: { Parts: [] } });
    nock('https://api.tme.eu').post('/Products/Search.json').times(14)
      .reply(200, { Data: { ProductList: [] } });
    _resetTokenCache();
    digikeyToken();
    nock('https://api.digikey.com').post('/products/v4/search/keyword').times(14)
      .reply(200, { ExactMatches: [], Products: [] });

    const res = await upload().attach('file', SPEC_PDF, 'SPEC.PDF').expect(200);
    expect(res.body.count).toBe(14);
  });

  it('413 for a file over 20 MB, and nothing is left behind', async () => {
    const before = uploadedFiles();
    const tooLarge = Buffer.alloc(20 * 1024 * 1024 + 1);
    tooLarge.write('PK\x03\x04', 'latin1');

    const res = await upload().attach('file', tooLarge, 'huge.xlsx').expect(413);

    expect(res.body.message).toBe('The file is too large (maximum 20 MB)');
    expect(uploadedFiles()).toEqual(before);
  });

  it('400 for two files, or a file in another field', async () => {
    const file = await xlsxBuffer([['BSS138', 5]]);

    const two = await upload()
      .attach('file', file, 'a.xlsx')
      .attach('file', file, 'b.xlsx')
      .expect(400);
    expect(two.body.message).toBe('Upload a single .xlsx or .pdf file in the "file" field');

    const otherField = await upload().attach('document', file, 'a.xlsx').expect(400);
    expect(otherField.body.message).toBe('Upload a single .xlsx or .pdf file in the "file" field');
  });
});

describe('POST /api/components/export', () => {
  it('501 until export is implemented', async () => {
    await request(app).post('/api/components/export').expect(501);
  });
});
