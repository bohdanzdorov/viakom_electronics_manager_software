import { useState, useEffect, useRef } from 'react';
import Header from './components/Header/Header';
import ControlBar from './components/ControlBar/ControlBar';
import ResultCard from './components/ResultCard/ResultCard';
import {
  fetchCoefficients,
  fetchExchangeRate,
  saveCoefficients,
  uploadFile,
  parseText
} from './api';
import './App.css';

// Used until the saved coefficients are loaded, or if they can't be.
const DEFAULT_COEFFICIENT = 1.5;

function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [inputText, setInputText] = useState('');
  const [results, setResults] = useState([]);
  // Lines of the pasted text that look like a part but were not searched.
  const [skippedLines, setSkippedLines] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [coeffError, setCoeffError] = useState(null);
  // Set when the saved coefficients could not be loaded at start-up, so the
  // prices use the defaults below. Cleared once the manager saves coefficients.
  const [coeffLoadError, setCoeffLoadError] = useState(null);
  const [isSavingCoefficients, setIsSavingCoefficients] = useState(false);
  const [coefficients, setCoefficients] = useState({
    mouser: DEFAULT_COEFFICIENT,
    tme: DEFAULT_COEFFICIENT,
    digikey: DEFAULT_COEFFICIENT
  });
  const [exchangeRate, setExchangeRate] = useState(null);
  // Set once the manager has saved coefficients. The start-up load can arrive
  // after that (slow backend start) and must not replace the saved values.
  const coefficientsSaved = useRef(false);

  useEffect(() => {
    fetchCoefficients()
      .then((loaded) => {
        if (!coefficientsSaved.current) setCoefficients(loaded);
      })
      .catch((err) => {
        console.error("Failed to fetch initial coefficients:", err);
        if (!coefficientsSaved.current) {
          setCoeffLoadError(
            `Saved coefficients could not be loaded (${err.message}), so prices use ${DEFAULT_COEFFICIENT} for every supplier. ` +
            'Reload the page to try again, or enter the rates and press Save Rates.'
          );
        }
      });

    fetchExchangeRate()
      .then(setExchangeRate)
      .catch((err) => console.error("Failed to fetch exchange rate:", err));
  }, []);

  // Prices only use coefficients the server accepted. If saving fails, the inputs
  // go back to the saved values (a new object makes ControlBar reset them).
  // Only one save at a time (the button is disabled meanwhile), so answers to
  // overlapping saves can't arrive out of order and show the wrong result.
  const handleCoefficientsChange = async (newCoeffs) => {
    setCoeffError(null);
    setIsSavingCoefficients(true);
    try {
      await saveCoefficients(newCoeffs);
      coefficientsSaved.current = true;
      setCoefficients(newCoeffs);
      setCoeffLoadError(null);
    } catch (err) {
      console.error("Failed to save coefficients:", err);
      setCoefficients((saved) => ({ ...saved }));
      setCoeffError(`Coefficients not saved: ${err.message}`);
    } finally {
      setIsSavingCoefficients(false);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleTextChange = (e) => {
    setInputText(e.target.value);
  };

  const handleSearch = async () => {
    if (!selectedFile) return;

    setIsLoading(true);
    setError(null);
    // Old results must not stay under a new search's error or look like its answer.
    setResults([]);
    setSkippedLines([]);

    try {
      const data = await uploadFile(selectedFile);
      setResults(data.components || []);
    } catch (err) {
      console.error("Search error:", err);
      setError(err.message || "An error occurred while searching");
    } finally {
      setIsLoading(false);
    }
  };

  const handleTextSearch = async () => {
    if (!inputText.trim()) return;

    setIsLoading(true);
    setError(null);
    // Old results must not stay under a new search's error or look like its answer.
    setResults([]);
    setSkippedLines([]);

    try {
      const data = await parseText(inputText);
      setResults(data.components || []);
      setSkippedLines(data.skippedLines || []);
    } catch (err) {
      console.error("Search error:", err);
      setError(err.message || "An error occurred while searching");
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportPDF = () => {
    console.log("Exporting to PDF...");
    alert("PDF Export triggered!");
  };

  const handleExportExcel = () => {
    console.log("Exporting to Excel...");
    alert("Excel Export triggered!");
  };

  return (
    <div className="app-wrapper">
      <Header exchangeRate={exchangeRate} />

      <main className="container main-content">
        {/* Control Bar (Upload & Actions) */}
        <ControlBar
          selectedFile={selectedFile}
          inputText={inputText}
          isLoading={isLoading}
          coefficients={coefficients}
          onCoefficientsChange={handleCoefficientsChange}
          isSavingCoefficients={isSavingCoefficients}
          onFileChange={handleFileChange}
          onTextChange={handleTextChange}
          onSearch={handleSearch}
          onTextSearch={handleTextSearch}
          onExportPDF={handleExportPDF}
          onExportExcel={handleExportExcel}
        />

        {coeffLoadError && <div className="error-message">{coeffLoadError}</div>}
        {coeffError && <div className="error-message">{coeffError}</div>}
        {error && <div className="error-message">{error}</div>}

        {/* Results Section */}
        <section className="results-section">
          {skippedLines.length > 0 && (
            <div className="result-warnings skipped-lines" role="note">
              <strong>⚠ These lines were not searched. Check whether they contain parts:</strong>
              <ul>
                {skippedLines.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="results-list">
            {results.length > 0 ? (
              results.map((item, index) => (
                <ResultCard key={index} item={item} coefficients={coefficients} exchangeRate={exchangeRate} />
              ))
            ) : (
              <div className="empty-state">
                {isLoading ? 'Searching...' : 'No results to display. Upload a file and start searching.'}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
