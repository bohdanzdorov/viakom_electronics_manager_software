export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/**
 * Error for a failed request. Uses the backend's own explanation when it sends one
 * (e.g. "No components found in the file..."), otherwise `fallback` and the status.
 */
const requestError = async (response, fallback) => {
  try {
    const body = await response.json();
    if (typeof body?.message === 'string' && body.message.trim()) {
      return new Error(body.message);
    }
  } catch {
    // Not JSON (e.g. a proxy error page): use the fallback below.
  }
  return new Error(`${fallback}. Status: ${response.status}`);
};

const getJson = async (path) => {
  const response = await fetch(`${API_URL}${path}`);
  if (!response.ok) {
    throw await requestError(response, `Request to ${path} failed`);
  }
  return response.json();
};

export const fetchCoefficients = () => getJson('/api/coefficients');

export const fetchExchangeRate = () => getJson('/api/exchange-rate');

export const saveCoefficients = async (coefficients) => {
  const response = await fetch(`${API_URL}/api/coefficients`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(coefficients)
  });

  if (!response.ok) {
    throw await requestError(response, 'Failed to save coefficients');
  }
  return response.json();
};

export const uploadFile = async (file) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${API_URL}/api/components/upload`, {
    method: 'POST',
    body: formData
  });

  if (!response.ok) {
    throw await requestError(response, 'Failed to upload and fetch components');
  }
  return response.json();
};

export const parseText = async (text) => {
  const response = await fetch(`${API_URL}/api/components/parse-text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });

  if (!response.ok) {
    throw await requestError(response, 'Failed to parse text and fetch components');
  }
  return response.json();
};
