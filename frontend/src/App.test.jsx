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
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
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

  describe('a new search replaces the previous results', () => {
    const OTHER_RESULT = {
      ...SEARCH_RESULT,
      components: [{ ...SEARCH_RESULT.components[0], name: 'AO3401A', requestedQuantity: 2 }]
    };

    /** Runs a successful text search for BSS138 and waits for its card. */
    const searchTextFirst = async (user) => {
      await user.type(textArea(), 'BSS138 5');
      await user.click(textSearchButton());
      await screen.findByRole('heading', { name: /BSS138 - 5/ });
    };

    it('removes them when the next file search fails', async () => {
      mockBackend({
        'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT),
        'POST /api/components/upload': () => jsonResponse({
          message: 'No components found in the file. Check that it has a name column and quantities.'
        }, 400)
      });
      const user = userEvent.setup();
      const { container } = render(<App />);
      await searchTextFirst(user);

      await user.upload(container.querySelector('input[type="file"]'), new File(['x'], 'other.xlsx'));
      await user.click(screen.getByRole('button', { name: /Search File/i }));

      expect(await screen.findByText(/No components found in the file/)).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /BSS138/ })).not.toBeInTheDocument();
      expect(screen.queryAllByRole('row')).toHaveLength(0);
      expect(screen.getByText(/No results to display/i)).toBeInTheDocument();
    });

    it('removes them when the next text search fails', async () => {
      let calls = 0;
      mockBackend({
        'POST /api/components/parse-text': () => {
          calls += 1;
          return calls === 1
            ? jsonResponse(SEARCH_RESULT)
            : jsonResponse({ message: 'Could not extract any components from the text provided.' }, 400);
        }
      });
      const user = userEvent.setup();
      render(<App />);
      await searchTextFirst(user);

      await user.clear(textArea());
      await user.type(textArea(), 'hello');
      await user.click(textSearchButton());

      expect(await screen.findByText('Could not extract any components from the text provided.')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /BSS138/ })).not.toBeInTheDocument();
      expect(screen.getByText(/No results to display/i)).toBeInTheDocument();
    });

    it('shows "Searching..." instead of the old results while the next search runs', async () => {
      let answerSecondSearch;
      let calls = 0;
      mockBackend({
        'POST /api/components/parse-text': () => {
          calls += 1;
          if (calls === 1) return jsonResponse(SEARCH_RESULT);
          return new Promise((resolve) => {
            answerSecondSearch = () => resolve(new Response(JSON.stringify(OTHER_RESULT), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            }));
          });
        }
      });
      const user = userEvent.setup();
      render(<App />);
      await searchTextFirst(user);

      await user.clear(textArea());
      await user.type(textArea(), 'AO3401A 2');
      await user.click(textSearchButton());

      // While waiting: the old card is gone and the empty area says the search is running.
      expect(await screen.findByText('Searching...')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /BSS138/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/No results to display/i)).not.toBeInTheDocument();

      answerSecondSearch();

      expect(await screen.findByRole('heading', { name: /AO3401A - 2/ })).toBeInTheDocument();
      expect(screen.queryByText('Searching...')).not.toBeInTheDocument();
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
    });
  });

  it('shows only Mouser, TME and DigiKey rows, whatever else the result contains', async () => {
    mockBackend({
      'POST /api/components/parse-text': () => jsonResponse({
        ...SEARCH_RESULT,
        components: [{
          ...SEARCH_RESULT.components[0],
          confidence: { mouser: 'green', digikey: 'orange' },
          farnell: { inStock: '5', price: '$0.10', url: 'https://farnell.example' }
        }]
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

  describe('warnings from the backend', () => {
    const QTY_WARNING = 'Row 5: "1,000" can be read as 1 or 1000 (the file\'s decimal mark is unclear); using 1';
    const card = (name) => screen.getByRole('heading', { name }).closest('.component-result-card');

    const searchReturning = async (components) => {
      mockBackend({
        'POST /api/components/parse-text': () => jsonResponse({ ...SEARCH_RESULT, count: components.length, components })
      });
      const user = userEvent.setup();
      render(<App />);
      await user.type(textArea(), 'BSS138');
      await user.click(textSearchButton());
      await screen.findAllByRole('heading', { level: 3 });
    };

    it('are shown as a note on the card of that component only', async () => {
      const part = SEARCH_RESULT.components[0];
      await searchReturning([
        { ...part, name: 'AO3401A', requestedQuantity: 1, warnings: [QTY_WARNING] },
        { ...part, name: 'BSS138', requestedQuantity: 5 }
      ]);

      const note = within(card(/AO3401A - 1/)).getByRole('note');
      expect(note).toHaveTextContent('⚠ Please check:');
      expect(within(note).getByText(QTY_WARNING)).toBeInTheDocument();
      // The note sits above the supplier table, not inside it.
      expect(within(card(/AO3401A - 1/)).getAllByRole('row')).toHaveLength(4);

      expect(within(card(/BSS138 - 5/)).queryByRole('note')).not.toBeInTheDocument();
      expect(screen.getAllByRole('note')).toHaveLength(1);
    });

    it('are all listed when a component has several', async () => {
      const second = 'Row 5: name looked like a date; check the part number';
      await searchReturning([{ ...SEARCH_RESULT.components[0], warnings: [QTY_WARNING, second] }]);

      const items = within(screen.getByRole('note')).getAllByRole('listitem');
      expect(items.map((item) => item.textContent)).toEqual([QTY_WARNING, second]);
    });

    it('show no note for an empty or missing warnings list', async () => {
      const part = SEARCH_RESULT.components[0];
      await searchReturning([
        { ...part, name: 'AO3401A', warnings: [] },
        { ...part, name: 'BSS138' }
      ]);

      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });
  });

  describe('lines of the pasted text that were not searched', () => {
    const NOTE = '⚠ These lines were not searched. Check whether they contain parts:';
    const SKIPPED = ['Кабель МГТФ 0,35 - 0,5 м', 'BC847B - 10 шт'];

    const searchText = async (user) => {
      await user.click(textSearchButton());
      await screen.findByRole('heading', { name: /BSS138 - 5/ });
    };

    it('are listed above the results', async () => {
      mockBackend({
        'POST /api/components/parse-text': () => jsonResponse({ ...SEARCH_RESULT, skippedLines: SKIPPED })
      });
      const user = userEvent.setup();
      render(<App />);
      await user.type(textArea(), 'BSS138');
      await searchText(user);

      const note = screen.getByRole('note');
      expect(note).toHaveTextContent(NOTE);
      expect(within(note).getAllByRole('listitem').map((item) => item.textContent)).toEqual(SKIPPED);
      const heading = screen.getByRole('heading', { name: /BSS138 - 5/ });
      expect(note.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('show no note when there are none', async () => {
      mockBackend({ 'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT) });
      const user = userEvent.setup();
      render(<App />);
      await user.type(textArea(), 'BSS138');
      await searchText(user);

      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it.each([
      ['text', 'POST /api/components/parse-text'],
      ['file', 'POST /api/components/upload']
    ])('disappear when the next %s search starts', async (kind, route) => {
      let searches = 0;
      const failed = () => jsonResponse({ message: 'Second search failed' }, 500);
      mockBackend({
        [route]: failed,
        'POST /api/components/parse-text': () => {
          searches += 1;
          return searches === 1 ? jsonResponse({ ...SEARCH_RESULT, skippedLines: SKIPPED }) : failed();
        }
      });
      const user = userEvent.setup();
      render(<App />);
      await user.type(textArea(), 'BSS138');
      await searchText(user);
      expect(screen.getByRole('note')).toBeInTheDocument();

      if (kind === 'file') {
        await user.upload(document.querySelector('input[type="file"]'), new File(['x'], 'list.xlsx'));
        await user.click(screen.getByRole('button', { name: /Search File/i }));
      } else {
        await user.click(textSearchButton());
      }

      expect(await screen.findByText('Second search failed')).toBeInTheDocument();
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });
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

  describe('only one coefficient save runs at a time', () => {
    const savesSent = (fetchMock) =>
      fetchMock.mock.calls.filter(([url, opts]) => url.endsWith('/api/coefficients') && opts?.method === 'POST').length;

    it('shows "Saving..." and blocks the button until the server answers', async () => {
      let answerSave;
      const fetchMock = mockBackend({
        'POST /api/coefficients': () => new Promise((resolve) => {
          answerSave = () => resolve(new Response(JSON.stringify({ message: 'ok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }));
        })
      });
      const user = userEvent.setup();
      render(<App />);
      await waitFor(() => expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.2));

      await user.click(screen.getByRole('button', { name: 'Save Rates' }));

      const saving = screen.getByRole('button', { name: 'Saving...' });
      expect(saving).toBeDisabled();
      await user.click(saving);
      expect(savesSent(fetchMock)).toBe(1);

      answerSave();

      const saveButton = await screen.findByRole('button', { name: 'Save Rates' });
      expect(saveButton).toBeEnabled();
      // Once the save is answered, the next one can be sent.
      await user.click(saveButton);
      expect(savesSent(fetchMock)).toBe(2);
    });

    it('sends one save for a double click while the server is still answering', async () => {
      let answerSave;
      const fetchMock = mockBackend({
        'POST /api/coefficients': () => new Promise((resolve) => {
          answerSave = () => resolve(new Response(JSON.stringify({ message: 'ok' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }));
        })
      });
      const user = userEvent.setup();
      render(<App />);
      await waitFor(() => expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.2));

      await user.dblClick(screen.getByRole('button', { name: 'Save Rates' }));
      expect(savesSent(fetchMock)).toBe(1);

      answerSave();
      await screen.findByRole('button', { name: 'Save Rates' });
      expect(savesSent(fetchMock)).toBe(1);
    });

    it('unblocks the button after a failed save', async () => {
      mockBackend({
        'POST /api/coefficients': () => jsonResponse({ message: 'Failed to update coefficients' }, 500)
      });
      const user = userEvent.setup();
      render(<App />);
      await waitFor(() => expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.2));

      await user.click(screen.getByRole('button', { name: 'Save Rates' }));

      expect(await screen.findByText('Coefficients not saved: Failed to update coefficients')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save Rates' })).toBeEnabled();
    });
  });

  describe('the saved coefficients cannot be loaded at start-up', () => {
    const LOAD_WARNING = 'Saved coefficients could not be loaded (Failed to fetch coefficients), so prices use 1.5 ' +
      'for every supplier. Reload the page to try again, or enter the rates and press Save Rates.';
    const loadFails = () => jsonResponse({ message: 'Failed to fetch coefficients' }, 500);

    const saveMouser = async (user, value) => {
      const mouserInput = screen.getByLabelText(/Mouser/i);
      await user.clear(mouserInput);
      await user.type(mouserInput, value);
      await user.click(screen.getByRole('button', { name: 'Save Rates' }));
    };

    it('warns the manager that prices use the default 1.5', async () => {
      mockBackend({
        'GET /api/coefficients': loadFails,
        'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT)
      });
      const user = userEvent.setup();
      render(<App />);

      expect(await screen.findByText(LOAD_WARNING)).toBeInTheDocument();
      expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.5);

      // The warning stays while searching: $0.50 x 1.5 = $0.75.
      await user.type(textArea(), 'BSS138 5');
      await user.click(textSearchButton());
      const rows = (await screen.findAllByRole('row')).slice(1);
      expect(within(rows[0]).getByText('$0.7500')).toBeInTheDocument();
      expect(screen.getByText(LOAD_WARNING)).toBeInTheDocument();
    });

    it('also warns when the backend cannot be reached at all', async () => {
      mockBackend({ 'GET /api/coefficients': () => Promise.reject(new TypeError('Failed to fetch')) });
      render(<App />);

      expect(await screen.findByText(/Saved coefficients could not be loaded \(Failed to fetch\)/)).toBeInTheDocument();
    });

    it('removes the warning once the manager saves coefficients', async () => {
      mockBackend({
        'GET /api/coefficients': loadFails,
        'POST /api/coefficients': () => jsonResponse({ message: 'ok' })
      });
      const user = userEvent.setup();
      render(<App />);
      await screen.findByText(LOAD_WARNING);

      await saveMouser(user, '1.8');

      await waitFor(() => expect(screen.queryByText(LOAD_WARNING)).not.toBeInTheDocument());
      expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.8);
    });

    it('keeps the warning when that save fails too', async () => {
      mockBackend({
        'GET /api/coefficients': loadFails,
        'POST /api/coefficients': () => jsonResponse({ message: 'Failed to update coefficients' }, 500)
      });
      const user = userEvent.setup();
      render(<App />);
      await screen.findByText(LOAD_WARNING);

      await saveMouser(user, '1.8');

      expect(await screen.findByText('Coefficients not saved: Failed to update coefficients')).toBeInTheDocument();
      expect(screen.getByText(LOAD_WARNING)).toBeInTheDocument();
    });

    it('does not warn when the load fails after the manager already saved', async () => {
      let failLoad;
      mockBackend({
        'GET /api/coefficients': () => new Promise((resolve) => {
          failLoad = () => resolve(new Response(JSON.stringify({ message: 'Failed to fetch coefficients' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' }
          }));
        }),
        'POST /api/coefficients': () => jsonResponse({ message: 'ok' })
      });
      const user = userEvent.setup();
      render(<App />);

      await saveMouser(user, '1.8');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save Rates' })).toBeEnabled());
      failLoad();

      // Give the failed load time to arrive: the saved 1.8 is in use, nothing to warn about.
      await waitFor(() => expect(console.error).toHaveBeenCalledWith('Failed to fetch initial coefficients:', expect.any(Error)));
      expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.8);
    });
  });

  describe('the coefficients loaded at start-up arrive late (slow backend)', () => {
    /** A GET /api/coefficients that only answers when `answer()` is called. */
    const lateCoefficients = () => {
      const late = {};
      late.handler = () => new Promise((resolve) => {
        late.answer = () => resolve(new Response(JSON.stringify({ mouser: 1.2, tme: 1.3, digikey: 1.5 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }));
      });
      return late;
    };

    const setMouser = async (user, value) => {
      const mouserInput = screen.getByLabelText(/Mouser/i);
      await user.clear(mouserInput);
      await user.type(mouserInput, value);
      await user.click(screen.getByRole('button', { name: /Save Rates/i }));
    };

    it('do not replace coefficients the manager already saved', async () => {
      const late = lateCoefficients();
      mockBackend({
        'GET /api/coefficients': late.handler,
        'POST /api/coefficients': () => jsonResponse({ message: 'ok' }),
        'POST /api/components/parse-text': () => jsonResponse(SEARCH_RESULT)
      });
      const user = userEvent.setup();
      render(<App />);
      // Still loading: the inputs show the built-in defaults.
      expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.5);

      await setMouser(user, '1.8');
      await waitFor(() => expect(late.answer).toBeDefined());
      late.answer();

      // Give the late answer time to arrive, then check nothing was replaced.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.8);
      expect(screen.getByLabelText(/TME/i)).toHaveValue(1.5);

      // Prices use the saved 1.8: $0.50 x 1.8 = $0.90.
      await user.type(textArea(), 'BSS138 5');
      await user.click(textSearchButton());
      const rows = (await screen.findAllByRole('row')).slice(1);
      expect(within(rows[0]).getByText('$0.9000')).toBeInTheDocument();
    });

    it('are still used when the save before them failed', async () => {
      const late = lateCoefficients();
      mockBackend({
        'GET /api/coefficients': late.handler,
        'POST /api/coefficients': () => jsonResponse({ message: 'Failed to update coefficients' }, 500)
      });
      const user = userEvent.setup();
      render(<App />);

      await setMouser(user, '1.8');
      expect(await screen.findByText('Coefficients not saved: Failed to update coefficients')).toBeInTheDocument();

      late.answer();

      // Nothing was saved, so the server's values are the right ones to show.
      await waitFor(() => expect(screen.getByLabelText(/Mouser/i)).toHaveValue(1.2));
      expect(screen.getByLabelText(/TME/i)).toHaveValue(1.3);
    });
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
