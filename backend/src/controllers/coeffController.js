const fs = require('fs');
const path = require('path');

// COEFF_FILE lets tests (or deployments) point at a different file.
const getCoeffFilePath = () => process.env.COEFF_FILE || path.join(__dirname, '../../coefficients.json');

const SUPPLIERS = ['mouser', 'tme', 'digikey'];
const MIN_COEFF = 1;
const MAX_COEFF = 10;

/**
 * Returns what is wrong with a coefficients object, or null if it is valid:
 * exactly mouser, tme and digikey, each a number from MIN_COEFF to MAX_COEFF.
 */
const validateCoefficients = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Send the coefficients as a JSON object';
  }
  const unknown = Object.keys(body).filter((key) => !SUPPLIERS.includes(key));
  if (unknown.length > 0) {
    return `Unknown supplier: ${unknown.join(', ')}. Expected: ${SUPPLIERS.join(', ')}`;
  }
  for (const supplier of SUPPLIERS) {
    const value = body[supplier];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return `The ${supplier} coefficient must be a number`;
    }
    if (value < MIN_COEFF || value > MAX_COEFF) {
      return `The ${supplier} coefficient must be between ${MIN_COEFF} and ${MAX_COEFF} (got ${value})`;
    }
  }
  return null;
};

const getCoefficients = (req, res) => {
  const coeffFilePath = getCoeffFilePath();
  try {
    if (!fs.existsSync(coeffFilePath)) {
      return res.status(200).json({ mouser: 1.5, tme: 1.5, digikey: 1.5 });
    }
    const data = fs.readFileSync(coeffFilePath, 'utf8');
    res.status(200).json(JSON.parse(data));
  } catch (error) {
    console.error('Error reading coefficients:', error);
    res.status(500).json({ message: 'Failed to read coefficients' });
  }
};

const updateCoefficients = (req, res) => {
  try {
    const problem = validateCoefficients(req.body);
    if (problem) {
      return res.status(400).json({ message: problem });
    }
    // Only the known keys are saved, in a fixed order.
    const newCoeffs = Object.fromEntries(SUPPLIERS.map((supplier) => [supplier, req.body[supplier]]));
    fs.writeFileSync(getCoeffFilePath(), JSON.stringify(newCoeffs, null, 2), 'utf8');
    res.status(200).json({ message: 'Coefficients updated successfully', coefficients: newCoeffs });
  } catch (error) {
    console.error('Error writing coefficients:', error);
    res.status(500).json({ message: 'Failed to update coefficients' });
  }
};

module.exports = {
  getCoefficients,
  updateCoefficients
};