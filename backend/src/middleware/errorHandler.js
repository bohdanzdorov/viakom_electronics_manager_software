const multer = require('multer');
const { MAX_UPLOAD_MB } = require('./upload');

/**
 * Last middleware: answers every error with JSON (Express would send an HTML page).
 * Client errors (bad upload, invalid JSON, too large) get their status and message;
 * anything else is logged and answered with a generic 500.
 */
// eslint-disable-next-line no-unused-vars -- Express recognises error handlers by their 4 arguments.
const errorHandler = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: `The file is too large (maximum ${MAX_UPLOAD_MB} MB)` });
    }
    return res.status(400).json({ message: 'Upload a single .xlsx or .pdf file in the "file" field' });
  }

  const status = err.status || err.statusCode;
  if (err.expose && status >= 400 && status < 500) {
    return res.status(status).json({ message: err.message });
  }

  console.error('Unhandled error:', err);
  res.status(500).json({ message: 'Internal server error' });
};

module.exports = errorHandler;
