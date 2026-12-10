const multer = require('multer');
const errorHandler = require('../../src/middleware/errorHandler');

const mockRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const handle = (err) => {
  const res = mockRes();
  errorHandler(err, {}, res, jest.fn());
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
};

describe('errorHandler', () => {
  it('413 with the limit for a file that is too large', () => {
    expect(handle(new multer.MulterError('LIMIT_FILE_SIZE'))).toEqual({
      status: 413,
      body: { message: 'The file is too large (maximum 20 MB)' }
    });
  });

  it('400 for other upload problems', () => {
    expect(handle(new multer.MulterError('LIMIT_FIELD_COUNT')).status).toBe(400);
  });

  it('passes on the status and message of client errors (e.g. invalid JSON)', () => {
    const err = Object.assign(new Error('Unexpected token'), { status: 400, expose: true });
    expect(handle(err)).toEqual({ status: 400, body: { message: 'Unexpected token' } });

    const tooLarge = Object.assign(new Error('request entity too large'), { statusCode: 413, expose: true });
    expect(handle(tooLarge)).toEqual({ status: 413, body: { message: 'request entity too large' } });
  });

  it('hides the details of anything else behind a generic 500', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(handle(new Error('database password is wrong'))).toEqual({
      status: 500,
      body: { message: 'Internal server error' }
    });
    // A 5xx is never exposed, even if marked so.
    expect(handle(Object.assign(new Error('secret'), { status: 503, expose: true })).body)
      .toEqual({ message: 'Internal server error' });
    expect(spy).toHaveBeenCalled();
  });
});
