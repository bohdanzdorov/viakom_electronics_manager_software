import ProviderRow from '../ProviderRow/ProviderRow';
import { getProviders, sortProviders } from '../../utils/providers';
import './ResultTable.css';

const ResultTable = ({ item, coefficients, exchangeRate }) => {
  // Sort logically: In-Stock > Out-of-Stock > Not Found, then by Price
  const providers = sortProviders(getProviders(item), item.requestedQuantity, coefficients);

  return (
    <div className="table-responsive">
      <table className="results-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', borderBottom: '2px solid #ddd', padding: '8px' }}>Seller Name</th>
            <th className="center-col" style={{ borderBottom: '2px solid #ddd', padding: '8px' }}>In Stock Amount</th>
            <th className="center-col" style={{ borderBottom: '2px solid #ddd', padding: '8px' }}>Price (Unit)</th>
            <th className="center-col" style={{ borderBottom: '2px solid #ddd', padding: '8px' }}>Price w/ Coeff (Unit)</th>
            <th className="center-col" style={{ borderBottom: '2px solid #ddd', padding: '8px' }}>Price w/ Coeff (UAH)</th>
          </tr>
        </thead>
        <tbody>
          {providers.map(({ providerKey, formattedName, providerData }) => (
            <ProviderRow 
              key={providerKey}
              providerName={formattedName} 
              providerData={providerData} 
              requestedQuantity={item.requestedQuantity} 
              coefficient={coefficients?.[providerKey] || 1.0}
              exchangeRate={exchangeRate}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default ResultTable;
