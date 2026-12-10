const { parseExcel } = require('../services/excelService');
const { parsePdf } = require('../services/pdfService');
const { searchMouser } = require('../services/mouserService');
const { searchTME } = require('../services/tmeService');
const { searchDigikey } = require('../services/digikeyService');
const { extractComponentsFromText } = require('../services/llmService');
const fs = require('fs');

/**
 * Picks one supplier's result for the component at `index`.
 * Each supplier service returns one result per component, in input order, so the
 * result at the same position is used. Its name is checked anyway: if the order
 * ever breaks (e.g. requests run in parallel and finish out of order), fall back
 * to the first result with the same name rather than show another part's price.
 */
const pickResult = (results, index, name, supplierKey) => {
    const atIndex = results[index];
    if (atIndex?.name === name) {
        return atIndex[supplierKey] || {};
    }
    console.error(`${supplierKey} results are out of order at position ${index} (${name}); matching by name.`);
    return results.find((r) => r?.name === name)?.[supplierKey] || {};
};

/**
 * Combines the three suppliers' answers into one entry per requested component.
 * Matched by position, so a part that appears twice with different quantities
 * keeps the price break for each row's own quantity.
 * `warnings` (e.g. an unclear quantity in the file) are passed on for the manager.
 */
const mergeSupplierResults = (components, mouserResults, tmeResults, digikeyResults) =>
    components.map((comp, index) => ({
        name: comp.name,
        requestedQuantity: comp.quantity,
        ...(comp.warnings?.length ? { warnings: comp.warnings } : {}),
        mouser: pickResult(mouserResults, index, comp.name, 'mouser'),
        tme: pickResult(tmeResults, index, comp.name, 'tme'),
        digikey: pickResult(digikeyResults, index, comp.name, 'digikey')
    }));

const deleteUploadedFile = (filePath) => {
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch (cleanupError) {
        console.error(`Failed to delete file ${filePath}:`, cleanupError.message);
    }
};

const uploadAndSearch = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
    }

    const filePath = req.file.path;

    try {
        const fileExt = req.file.originalname.split('.').pop().toLowerCase();
        const mimeType = req.file.mimetype;

        let components = [];
        if (fileExt === 'pdf' || mimeType === 'application/pdf') {
            components = await parsePdf(filePath);
        } else {
            components = await parseExcel(filePath);
        }

        if (components.length === 0) {
            return res.status(400).json({
                message: 'No components found in the file. Check that it has a name column and quantities.'
            });
        }

        // 2. Call APIs
        const [mouserResults, tmeResults, digikeyResults] = await Promise.all([
            searchMouser(components),
            searchTME(components),
            searchDigikey(components)
        ]);

        // Merge results together
        const mergedResults = mergeSupplierResults(components, mouserResults, tmeResults, digikeyResults);

        // 3. Return unified data
        res.status(200).json({
            message: 'Search completed successfully',
            count: mergedResults.length,
            components: mergedResults
        });
    } catch (error) {
        console.error('Error in uploadAndSearch:', error);
        res.status(500).json({ message: 'Internal server error processing file', error: error.message });
    } finally {
        // The data is in memory by now; never leave uploads behind, whatever happened.
        deleteUploadedFile(filePath);
    }
};

const parseTextAndSearch = async (req, res) => {
    try {
        const { text } = req.body;
        if (!text || text.trim() === '') {
            return res.status(400).json({ message: 'No text provided' });
        }

        // 1. Extract components from text using LLM
        const components = await extractComponentsFromText(text);

        if (!Array.isArray(components)) {
            return res.status(400).json({ message: 'Could not extract a valid component list from text.' });
        }

        const validComponents = components.filter(
            (component) => component && typeof component.name === 'string' && component.name.trim() !== ''
        );

        if (validComponents.length === 0) {
            return res.status(400).json({ message: 'Could not extract any components from the text provided.' });
        }

        // 2. Call APIs
        const [mouserResults, tmeResults, digikeyResults] = await Promise.all([
            searchMouser(validComponents),
            searchTME(validComponents),
            searchDigikey(validComponents)
        ]);

        // Merge results together
        const mergedResults = mergeSupplierResults(validComponents, mouserResults, tmeResults, digikeyResults);

        // 3. Return unified data
        res.status(200).json({
            message: 'Search completed successfully',
            count: mergedResults.length,
            components: mergedResults
        });
    } catch (error) {
        console.error('Error in parseTextAndSearch:', error);
        res.status(500).json({ message: 'Internal server error processing text', error: error.message });
    }
};

const exportData = async (req, res) => {
    res.status(501).json({ message: 'Export not implemented yet' });
};

module.exports = {
    mergeSupplierResults,
    uploadAndSearch,
    parseTextAndSearch,
    exportData
};
