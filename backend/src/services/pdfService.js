const PDFParser = require('pdf2json');
const { parseQuantities, FALLBACK_QUANTITY } = require('../utils/quantity');

// A quantity drawn as separate pieces of text ("2" and "500" side by side) could
// be 2, 500 or 2500, so it is never guessed: the manager is asked to check it.
const splitQuantity = (pieces) => ({
    quantity: FALLBACK_QUANTITY,
    warning: `quantity is split into separate pieces ${pieces.map((p) => `"${p}"`).join(', ')}; using ${FALLBACK_QUANTITY}`
});

const parsePdf = (filePath) => {
    return new Promise((resolve, reject) => {
        const pdfParser = new PDFParser();

        pdfParser.on("pdfParser_dataError", errData => {
            console.error("PDF Parsing Error:", errData.parserError);
            reject(errData.parserError);
        });

        pdfParser.on("pdfParser_dataReady", pdfData => {
            // Rows with a name and something numeric in the quantity column. Their
            // quantities are read together at the end, like one Excel column.
            const rows = [];
            
            pdfData.Pages.forEach(page => {
                const rowMap = {};
                
                page.Texts.forEach(t => {
                    // pdf2json v4 returns already-decoded text. Decoding it again threw
                    // "URI malformed" (and logged an error) for every text containing "%",
                    // e.g. "0805 1%", and could corrupt names that contain "%20"-like sequences.
                    const text = t.R[0].T;
                    const y = Math.round(t.y * 2) / 2; // Group items with similar Y
                    
                    if (!rowMap[y]) rowMap[y] = [];
                    rowMap[y].push({ x: t.x, text });
                });
                
                let boundaries = [];
                let nameColIndex = -1;
                let qtyColIndex = -1;
                
                const sortedY = Object.keys(rowMap).sort((a, b) => parseFloat(a) - parseFloat(b));
                
                sortedY.forEach(y => {
                    const items = rowMap[y].sort((a, b) => a.x - b.x);
                    const texts = items.map(i => i.text.trim());
                    
                    // Identify header row
                    // Looking for "Найменування" (\u041D\u0430\u0439\u043C\u0435\u043D\u0443\u0432\u0430\u043D\u043D\u044F) 
                    // and "Кільк" (\u041A\u0456\u043B\u044C\u043A)
                    if (texts.some(t => t.includes('\u041D\u0430\u0439\u043C\u0435\u043D\u0443\u0432\u0430\u043D\u043D\u044F')) && texts.some(t => t.includes('\u041A\u0456\u043B\u044C\u043A'))) {
                        boundaries = [];
                        
                        // Calculate midpoint boundaries between columns
                        items.forEach((item, index) => {
                            if (index === 0) {
                                boundaries.push({ start: 0, end: Infinity, label: item.text.trim() });
                            } else {
                                const midpoint = (items[index - 1].x + item.x) / 2;
                                boundaries[index - 1].end = midpoint;
                                boundaries.push({ start: midpoint, end: Infinity, label: item.text.trim() });
                            }
                        });
                        
                        boundaries.forEach((b, index) => {
                            if (b.label.includes('\u041D\u0430\u0439\u043C\u0435\u043D\u0443\u0432\u0430\u043D\u043D\u044F')) nameColIndex = index;
                            if (b.label.includes('\u041A\u0456\u043B\u044C\u043A')) qtyColIndex = index;
                        });
                        return; // Done with header row
                    }
                    
                    // Process data rows
                    if (nameColIndex !== -1 && qtyColIndex !== -1 && boundaries.length > 0) {
                        let name = "";
                        const qtyPieces = [];
                        
                        items.forEach(item => {
                            const text = item.text.trim();
                            if (!text) return;
                            
                            const colIndex = boundaries.findIndex(b => item.x >= b.start && item.x < b.end);
                            
                            if (colIndex === nameColIndex) {
                                name += (name ? " " : "") + text;
                            } else if (colIndex === qtyColIndex) {
                                // Pieces without digits ("шт") are ignored. A quantity drawn as
                                // several pieces ("1" "000") is flagged below instead of being
                                // read as one number.
                                if (/\d/.test(text)) qtyPieces.push(text);
                            }
                        });
                        
                        name = name.trim();
                        // Rows without a quantity are section titles, continuation lines or
                        // the title block. Filter out labels indicating "do not install"
                        // ("не встановлювати" / \u043D\u0435 \u0432\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u044E\u0432\u0430\u0442\u0438)
                        const doNotInstall = name.toLowerCase().includes('\u043D\u0435 \u0432\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u044E\u0432\u0430\u0442\u0438');
                        if (name && qtyPieces.length > 0 && !doNotInstall) {
                            rows.push({ name, qtyPieces });
                        }
                    }
                });
            });
            
            // Split quantities are left out of parsing (null), so they don't count
            // when the column's decimal mark is worked out.
            const quantities = parseQuantities(rows.map((r) => (r.qtyPieces.length === 1 ? r.qtyPieces[0] : null)));
            const components = [];
            rows.forEach(({ name, qtyPieces }, index) => {
                const { quantity, warning } = qtyPieces.length === 1
                    ? quantities[index]
                    : splitQuantity(qtyPieces);
                if (quantity === 0) return;
                components.push(warning ? { name, quantity, warnings: [warning] } : { name, quantity });
            });

            const warnings = components.filter((c) => c.warnings).map((c) => `${c.name}: ${c.warnings[0]}`);
            if (warnings.length > 0) {
                console.warn(`PDF import warnings:\n  ${warnings.join('\n  ')}`);
            }

            resolve(components);
        });

        pdfParser.loadPDF(filePath);
    });
};

module.exports = { parsePdf };