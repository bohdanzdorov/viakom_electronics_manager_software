const express = require('express');
const router = express.Router();
const { uploadAndSearch, exportData, parseTextAndSearch } = require('../controllers/componentController');
const { uploadFile } = require('../middleware/upload');

router.post('/upload', uploadFile, uploadAndSearch);
router.post('/parse-text', parseTextAndSearch);
router.post('/export', exportData);

module.exports = router;
