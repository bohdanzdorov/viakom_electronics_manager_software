import { formatUsd, formatWithCoefficient, formatUah } from '../../utils/price';
import './ProviderRow.css';

const ProviderRow = ({ providerName, providerData, requestedQuantity, coefficient, exchangeRate }) => {
  const inStock = providerData?.inStock || '0';
  const isStockLow = parseInt(inStock) < requestedQuantity;
  const url = providerData?.url;
  const hasUrl = url && url !== 'N/A';

  return (
    <tr>
      <td style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
        {hasUrl ? <a href={url} target="_blank" rel="noreferrer">{providerName}</a> : providerName}
      </td>
      <td className={`center-col ${isStockLow ? 'stock-low' : 'stock-ok'}`} style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
        {inStock}
      </td>
      <td className="center-col" style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
        {formatUsd(providerData?.price)}
      </td>
      <td className="center-col" style={{ padding: '8px', borderBottom: '1px solid #eee' }}>
        {formatWithCoefficient(providerData?.price, coefficient)}
      </td>
      <td className="center-col" style={{ padding: '8px', borderBottom: '1px solid #eee'}}>
        {formatUah(providerData?.price, coefficient, exchangeRate)}
      </td>
    </tr>
  );
};

export default ProviderRow;
