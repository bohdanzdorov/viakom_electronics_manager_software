const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');

const MAX_UPLOAD_MB = 20;

// The formats the parsers can read, with the bytes each file type starts with.
// The extension is only what the user named the file; the first bytes show what it is.
const FILE_TYPES = {
  '.xlsx': { kind: 'xlsx', matches: (head) => head.subarray(0, 4).equals(Buffer.from('PK\x03\x04', 'latin1')) },
  // The PDF standard allows a few bytes before the header, so look in the first 1 KB.
  '.pdf': { kind: 'pdf', matches: (head) => head.includes('%PDF-') }
};
const SUPPORTED = 'Only .xlsx and .pdf files are supported';

/** An error caused by the request itself; the error handler sends it as 400 with this message. */
class UploadError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.expose = true;
  }
}

// Ensure uploads directory exists for cloud deployments
const uploadDir = 'uploads/';
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const extensionOf = (file) => path.extname(file.originalname).toLowerCase();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  // A random name, never the user's: the original name is only used for its extension.
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomUUID()}${extensionOf(file)}`)
});

const multerUpload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
  fileFilter: (req, file, cb) => {
    if (FILE_TYPES[extensionOf(file)]) cb(null, true);
    else cb(new UploadError(SUPPORTED));
  }
}).single('file');

const readHead = (filePath) => {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(1024);
    const bytesRead = fs.readSync(fd, head, 0, head.length, 0);
    return head.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
};

/**
 * Receives the uploaded file (form field "file") and checks it before the controller runs:
 * at most one file of up to MAX_UPLOAD_MB, named .xlsx or .pdf, whose content really is
 * that format. Sets req.file.kind to 'xlsx' or 'pdf'. Rejected files are deleted;
 * errors go to the app's error handler.
 */
const uploadFile = (req, res, next) => {
  multerUpload(req, res, (err) => {
    if (err || !req.file) return next(err);

    const type = FILE_TYPES[extensionOf(req.file)];
    let valid = false;
    try {
      valid = type.matches(readHead(req.file.path));
    } catch (readError) {
      console.error('Failed to read uploaded file:', readError.message);
    }
    if (!valid) {
      try {
        fs.unlinkSync(req.file.path);
      } catch (deleteError) {
        console.error(`Failed to delete rejected upload ${req.file.path}:`, deleteError.message);
      }
      return next(new UploadError(`The file is not a valid ${type.kind === 'pdf' ? 'PDF' : 'Excel (.xlsx)'} file`));
    }

    req.file.kind = type.kind;
    next();
  });
};

module.exports = { uploadFile, MAX_UPLOAD_MB, UploadError };
