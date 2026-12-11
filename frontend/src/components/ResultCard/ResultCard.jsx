import ResultTable from '../ResultTable/ResultTable';
import './ResultCard.css';

const ResultCard = ({ item, coefficients, exchangeRate }) => {
  // Problems the backend found with this row, e.g. a quantity it could not read
  // safely and replaced with 1. Shown so the manager checks them before ordering.
  const warnings = Array.isArray(item.warnings) ? item.warnings : [];

  return (
    <div className="component-result-card" style={{ marginBottom: '2rem', border: '1px solid #ddd', padding: '1rem', borderRadius: '8px' }}>
      <div className="component-result-header" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <h3 style={{ margin: 0 }}>{item.name} - {item.requestedQuantity}stk.</h3>
      </div>
      {warnings.length > 0 && (
        <div className="result-warnings" role="note">
          <strong>⚠ Please check:</strong>
          <ul>
            {warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </div>
      )}
      <ResultTable item={item} coefficients={coefficients} exchangeRate={exchangeRate} />
    </div>
  );
};

export default ResultCard;
