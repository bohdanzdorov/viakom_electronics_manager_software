import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

const jsonResponse = (body, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  }));

const SEARCH_RESULT = {
  message: 'Search completed successfully',
  count: 1,
  components: [{
    name: 'BSS138',
    requestedQuantity: 5,
    mouser: { inStock: '1000', price: '$0.50', url: 'https://mouser.example/bss138', manufacturer: 'onsemi' },
    tme: { inStock: '0', price: 'N/A', error: 'Not found' },
    digikey: { inStock: '2', price: 0.4, url: 'https://digikey.example/bss138', manufacturer: 'onsemi' }
  }]
};

/**
 * Fake backend. `routes` maps "METHOD /path" to a handler returning a Response promise.
 * Unknown routes fail loudly so a test can't silently hit something unexpected.
 */
const mockBackend = (routes = {}) => {
  const defaults = {
    'GET /api/coefficients': () => jsonResponse({ mouser: 1.2, tme: 1.3, digikey: 1.5 }),
    'GET /api/exchange-rate': () => jsonResponse({ rate: 41.5, date: '10.12.2026' })
  };
  const all = { ...defaults, ...routes };

  const fetchMock = vi.fn((url, options = {}) => {
    const key = `${options.method || 'GET'} ${new URL(url).pathname}`;
    const handler = all[key];
    if (!handler) throw new Error(`Unexpected request: ${key}`);
    return handler(options);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const textArea = () => screen.getByPlaceholderText(/Paste components here/i);
const textSearchButton = () => screen.getByRole('button', { name: /Extract Text & Search/i });

describe('App', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('loads the exchange rate and coefficients on start', async () => {
    mockBackend();
    render(<App />);

    expect(await screen.findByText(/1\$ = 41\.50/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.2));
    expect(screen.getByLabelText(/TME/i)).toHaveValue(1.3);
    expect(screen.getByLabelText(/DigiKey/i)).toHaveValue(1.5);
  });

  it('shows the empty state before any search', () => {
    mockBackend();
    render(<App />);

    expect(screen.getByText(/No results to display/i)).toBeInTheDocument();
  });

  it('disables the text search button until text is entered', async () => {
    mockBackend();
    const user = userEvent.setup();
    render(<App />);

    expect(textSearchButton()).toBeDisabled();
    await user.type(textArea(), 'BSS138 - 5 шт');
    expect(textSearchButton()).toBeEnabled();
  });

  it('sends pasted text to the backend and shows the results, best supplier first', async () => {
    const fetchMock = mockBackend({
      'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT)
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText(/1\$ = 41\.50/);

    await user.type(textArea(), 'Транзистор BSS138 - 5 шт');
    await user.click(textSearchButton());

    expect(await screen.findByRole('heading', { name: /BSS138 - 5/ })).toBeInTheDocument();

    const [, request] = fetchMock.mock.calls.find(([url]) => url.endsWith('/parse-text'));
    expect(JSON.parse(request.body)).toEqual({ text: 'Транзистор BSS138 - 5 шт' });

    // Mouser has enough stock, DigiKey only 2 of 5, TME not found.
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0].textContent))
      .toEqual(['Mouser', 'DigiKey', 'TME.eu']);

    // Mouser: $0.50 x 1.2 = $0.60, x 41.5 = 24.90 UAH
    expect(within(rows[0]).getByText('$0.6000')).toBeInTheDocument();
    expect(within(rows[0]).getByText('24.90 ₴')).toBeInTheDocument();
    expect(within(rows[2]).getAllByText('N/A')).toHaveLength(3);
  });

  it('shows the backend\'s error message when the search fails', async () => {
    mockBackend({
      'POST /api/components/parse-text': () => jsonResponse({ message: 'Failed to extract components from text.' }, 500)
    });
    const user = userEvent.setup();
    render(<App />);

    await user.type(textArea(), 'BSS138');
    await user.click(textSearchButton());

    expect(await screen.findByText('Failed to extract components from text.')).toBeInTheDocument();
    expect(screen.getByText(/No results to display/i)).toBeInTheDocument();
  });

  it('falls back to the status when the error response has no message', async () => {
    mockBackend({
      'POST /api/components/parse-text': () => Promise.resolve(new Response('<html>Bad Gateway</html>', { status: 502 }))
    });
    const user = userEvent.setup();
    render(<App />);

    await user.type(textArea(), 'BSS138');
    await user.click(textSearchButton());

    expect(await screen.findByText('Failed to parse text and fetch components. Status: 502')).toBeInTheDocument();
  });

  it('shows why an uploaded file gave no components', async () => {
    mockBackend({
      'POST /api/components/upload': () => jsonResponse({
        message: 'No components found in the file. Check that it has a name column and quantities.'
      }, 400)
    });
    const user = userEvent.setup();
    const { container } = render(<App />);

    await user.upload(container.querySelector('input[type="file"]'), new File(['x'], 'empty.xlsx'));
    await user.click(screen.getByRole('button', { name: /Search File/i }));

    expect(await screen.findByText(/No components found in the file/)).toBeInTheDocument();
  });

  it('does not show the warnings list as a supplier', async () => {
    mockBackend({
      'POST /api/components/parse-text': () => jsonResponse({
        ...SEARCH_RESULT,
        components: [{ ...SEARCH_RESULT.components[0], warnings: ['Row 2: no quantity given; using 1'] }]
      })
    });
    const user = userEvent.setup();
    render(<App />);

    await user.type(textArea(), 'BSS138');
    await user.click(textSearchButton());
    await screen.findByRole('heading', { name: /BSS138 - 5/ });

    const supplierNames = screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent);
    expect(supplierNames).toEqual(['Mouser', 'DigiKey', 'TME.eu']);
  });

  it('uploads the chosen file', async () => {
    const fetchMock = mockBackend({
      'POST /api/components/upload': () => jsonResponse(SEARCH_RESULT)
    });
    const user = userEvent.setup();
    const { container } = render(<App />);

    const file = new File(['fake'], 'bom.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    await user.upload(container.querySelector('input[type="file"]'), file);
    expect(screen.getByText('bom.xlsx')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Search File/i }));

    expect(await screen.findByRole('heading', { name: /BSS138 - 5/ })).toBeInTheDocument();
    const [, request] = fetchMock.mock.calls.find(([url]) => url.endsWith('/upload'));
    expect(request.body.get('file').name).toBe('bom.xlsx');
  });

  it('saves edited coefficients and prices use them', async () => {
    const fetchMock = mockBackend({
      'POST /api/coefficients': () => jsonResponse({ message: 'ok' }),
      'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT)
    });
    const user = userEvent.setup();
    render(<App />);
    const mouserInput = screen.getByLabelText(/Mouser/i);
    await waitFor(() => expect(mouserInput).toHaveValue(1.2));

    await user.clear(mouserInput);
    await user.type(mouserInput, '1.8');
    await user.click(screen.getByRole('button', { name: /Save Rates/i }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url, opts]) => url.endsWith('/api/coefficients') && opts?.method === 'POST');
      expect(JSON.parse(call[1].body)).toEqual({ mouser: 1.8, tme: 1.3, digikey: 1.5 });
    });

    // Prices use the saved 1.8: $0.50 x 1.8 = $0.90.
    await user.type(textArea(), 'BSS138 5');
    await user.click(textSearchButton());
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(within(rows[0]).getByText('$0.9000')).toBeInTheDocument();
    expect(screen.queryByText(/Coefficients not saved/)).not.toBeInTheDocument();
  });

  it('shows why a coefficient was rejected and puts the saved value back', async () => {
    mockBackend({
      'POST /api/coefficients': () =>
        jsonResponse({ message: 'The mouser coefficient must be between 1 and 10 (got 0.9)' }, 400),
      'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT)
    });
    const user = userEvent.setup();
    render(<App />);
    const mouserInput = screen.getByLabelText(/Mouser/i);
    await waitFor(() => expect(mouserInput).toHaveValue(1.2));

    await user.clear(mouserInput);
    await user.type(mouserInput, '0.9');
    await user.click(screen.getByRole('button', { name: /Save Rates/i }));

    expect(await screen.findByText(
      'Coefficients not saved: The mouser coefficient must be between 1 and 10 (got 0.9)'
    )).toBeInTheDocument();
    await waitFor(() => expect(mouserInput).toHaveValue(1.2));

    // Prices still use the saved 1.2: $0.50 x 1.2 = $0.60.
    await user.type(textArea(), 'BSS138 5');
    await user.click(textSearchButton());
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(within(rows[0]).getByText('$0.6000')).toBeInTheDocument();
  });

  it('reports a coefficient save that fails without an answer', async () => {
    mockBackend({
      'POST /api/coefficients': () => Promise.reject(new TypeError('Failed to fetch'))
    });
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText(/TME/i)).toHaveValue(1.3));

    await user.click(screen.getByRole('button', { name: /Save Rates/i }));

    expect(await screen.findByText('Coefficients not saved: Failed to fetch')).toBeInTheDocument();
  });
});
