import { useState, useEffect } from 'react';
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

function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [inputText, setInputText] = useState('');
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [coefficients, setCoefficients] = useState({ mouser: 1.5, tme: 1.5, digikey: 1.5 });
  const [exchangeRate, setExchangeRate] = useState(null);

  useEffect(() => {
    fetchCoefficients()
      .then(setCoefficients)
      .catch((err) => console.error("Failed to fetch initial coefficients:", err));

    fetchExchangeRate()
      .then(setExchangeRate)
      .catch((err) => console.error("Failed to fetch exchange rate:", err));
  }, []);

  const handleCoefficientsChange = async (newCoeffs) => {
    setCoefficients(newCoeffs);
    try {
      await saveCoefficients(newCoeffs);
    } catch (err) {
      console.error("Failed to save coefficients:", err);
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

    try {
      const data = await parseText(inputText);
      setResults(data.components || []);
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
          onFileChange={handleFileChange}
          onTextChange={handleTextChange}
          onSearch={handleSearch}
          onTextSearch={handleTextSearch}
          onExportPDF={handleExportPDF}
          onExportExcel={handleExportExcel}
        />

        {error && <div className="error-message">{error}</div>}

        {/* Results Section */}
        <section className="results-section">
          <div className="results-list">
            {results.length > 0 ? (
              results.map((item, index) => (
                <ResultCard key={index} item={item} coefficients={coefficients} exchangeRate={exchangeRate} />
              ))
            ) : (
              <div className="empty-state">No results to display. Upload a file and start searching.</div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
