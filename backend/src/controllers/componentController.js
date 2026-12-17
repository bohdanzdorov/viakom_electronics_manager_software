const { parseExcel } = require('../services/excelService');
const { parsePdf } = require('../services/pdfService');
const { searchMouser } = require('../services/mouserService');
const { searchTME } = require('../services/tmeService');
const { searchDigikey } = require('../services/digikeyService');
const { extractComponentsFromText } = require('../services/llmService');
const { LlmError } = require('../services/llmErrors');
const { checkAgainstText } = require('../services/textCheck');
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

// Pasted text is sent to the LLM (paid per token), so it has a size limit.
// 20,000 characters is far more than any real component list.
const MAX_TEXT_LENGTH = 20000;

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
        // kind is set by the upload middleware after checking the file's content.
        const components = req.file.kind === 'pdf' ? await parsePdf(filePath) : await parseExcel(filePath);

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
        // Details stay in the server log; the response never includes internal error text.
        res.status(500).json({ message: 'Internal server error processing file' });
    } finally {
        // The data is in memory by now; never leave uploads behind, whatever happened.
        deleteUploadedFile(filePath);
    }
};

const parseTextAndSearch = async (req, res) => {
    try {
        const text = req.body?.text;
        if (typeof text !== 'string' || text.trim() === '') {
            return res.status(400).json({ message: 'No text provided' });
        }
        if (text.length > MAX_TEXT_LENGTH) {
            return res.status(400).json({
                message: `The text is too long (${text.length.toLocaleString('en-US')} characters, maximum ${MAX_TEXT_LENGTH.toLocaleString('en-US')}). Split it into smaller parts.`
            });
        }

        // 1. Extract components from text using LLM
        const extracted = await extractComponentsFromText(text);

        if (extracted.length === 0) {
            return res.status(400).json({ message: 'Could not extract any components from the text provided.' });
        }

        // The LLM can invent, shorten or skip things: compare its answer with the text.
        const { components, skippedLines } = checkAgainstText(extracted, text);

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
            components: mergedResults,
            ...(skippedLines.length > 0 ? { skippedLines } : {})
        });
    } catch (error) {
        console.error('Error in parseTextAndSearch:', error);
        if (error instanceof LlmError) {
            return res.status(error.status).json({ message: error.message });
        }
        res.status(500).json({ message: 'Internal server error processing text' });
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
