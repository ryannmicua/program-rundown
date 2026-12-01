import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Programs } from './Programs.js';
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); history.replaceState({}, '', '/'); });
function withParticipants(fetcher: (...args: any[]) => any) {
  return vi.fn((input: string, ...args: any[]) => input === '/api/participants'
    ? Promise.resolve({ ok: true, json: async () => ({ participants: [] }) })
    : fetcher(input, ...args));
}

it('shows field errors without losing a new Header', async () => {
  history.replaceState({}, '', '/programs/new');
  vi.stubGlobal('fetch', withParticipants(vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'Check the Header fields.', errors: { title: 'Enter a title between 1 and 200 characters.' } }) })));
  render(<Programs />);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  ' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Program Header' }));
  await screen.findByText('Enter a title between 1 and 200 characters.');
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('  ');
});

it('shows loading, empty, and access-denied states for the Program list', async () => {
  history.replaceState({}, '', '/');
  let complete!: (value: { ok: boolean; status?: number; json(): Promise<unknown> }) => void;
  const fetcher = vi.fn(() => new Promise(resolve => { complete = resolve; }));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<Programs/>);
  expect(screen.getByRole('status').textContent).toContain('Loading Programs');
  complete({ ok: true, json: async () => ({ programs: [] }) });
  await screen.findByText('Create a Draft with a title. You can add a date or either time whenever you’re ready.');
  expect(screen.getByRole('heading', { name: 'No programs yet' })).toBeDefined();
  fetcher.mockImplementationOnce(() => Promise.resolve({ ok: false, status: 403, json: async () => ({ error: 'Dev tester access required.' }) }));
  history.replaceState({}, '', '/unauthorized-list-check');
  rerender(<Programs/>);
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('This account cannot manage Programs. Sign out and use the configured coordinator account.'));
  expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
});

it('shows progress while Program loading is slow and gives an offline retry route', async () => {
  history.replaceState({}, '', '/');
  vi.useFakeTimers();
  let complete!: (value: { ok: boolean; json(): Promise<unknown> }) => void;
  vi.stubGlobal('fetch', withParticipants(vi.fn(() => new Promise(resolve => { complete = resolve; }))));
  render(<Programs/>);
  expect(screen.getByRole('status').textContent).toContain('Loading Programs');
  await act(async () => { await vi.advanceTimersByTimeAsync(1800); });
  expect(screen.getByRole('status').textContent).toContain('Still loading Programs');
  expect(screen.getByText('Still loading Programs… Your saved work will appear as soon as it arrives.')).toBeDefined();
  complete({ ok: true, json: async () => ({ programs: [] }) });
  vi.useRealTimers();
  await screen.findByText(/Create a Draft with a title/);

  vi.stubGlobal('navigator', { onLine: false });
  vi.stubGlobal('fetch', withParticipants(vi.fn().mockRejectedValue(new TypeError('offline'))));
  history.replaceState({}, '', '/offline-list-check');
  render(<Programs/>);
  expect((await screen.findByRole('alert')).textContent).toContain('You are offline. Reconnect, then try again.');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
});

const program = { id: 1, title: 'Original Gathering', subtitle: '', date: null, startTime: null, endTime: null, status: 'Draft', version: 1 };
const section = { id: 'opening', parentId: null, kind: 'section', label: 'Opening', detail: '', startTime: null, endTime: null };
const loaded = { ok: true, json: async () => ({ program, nodes: [section], parts: [], footer: [] }) };
const savedPage = (over: object = {}) => ({ ok: true, json: async () => ({ program: { ...program, version: 2 }, nodes: [section], parts: [], footer: [], ...over }) });

it('keeps Header and rundown entries together on conflict and lets the coordinator explicitly reload the saved Program', async () => {
  history.replaceState({}, '', '/programs/1');
  const fetcher = vi.fn()
    .mockResolvedValueOnce(loaded)
    .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: 'This Program changed since you opened it. Your entries are kept.' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ program: { ...program, title: 'Other saved title', version: 2 }, nodes: [section], parts: [], footer: [] }) });
  vi.stubGlobal('fetch', withParticipants(fetcher));
  render(<Programs />);
  await screen.findByDisplayValue('Original Gathering');
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My unsaved title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Edit Opening' }));
  fireEvent.change(screen.getByLabelText('Section heading (optional)'), { target: { value: 'Unsaved heading' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText(/Your entries are kept/);
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('My unsaved title');
  fireEvent.click(screen.getByRole('button', { name: 'Reload saved Program' }));
  await screen.findByDisplayValue('Other saved title');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ version: 1, header: { title: 'My unsaved title' }, nodes: [{ label: 'Unsaved heading' }] });
  const kept = screen.getByRole('complementary');
  expect(kept.textContent).toContain('Title: My unsaved title');
  expect(kept.textContent).toContain('Section: Unsaved heading');
});

it('keeps unsaved entries on a failed save of an existing Draft without offering a reload', async () => {
  history.replaceState({}, '', '/programs/1');
  const fetcher = vi.fn().mockResolvedValueOnce(loaded).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(savedPage({ program: { ...program, title: 'My unsaved title', version: 2 } }));
  vi.stubGlobal('fetch', withParticipants(fetcher));
  render(<Programs />);
  await screen.findByDisplayValue('Original Gathering');
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My unsaved title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Could not connect. Your entries are kept. Try again.');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('My unsaved title');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Program saved.');
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ header: { title: 'My unsaved title' }, version: 1 });
});

it('keeps Publish disabled until the one Save has written Header, rundown and Parts', async () => {
  history.replaceState({}, '', '/programs/1');
  const fetcher = vi.fn()
    .mockResolvedValueOnce(loaded)
    .mockResolvedValueOnce(savedPage({ program: { ...program, title: 'New title', version: 2 }, nodes: [{ ...section, label: 'Welcome' }] }))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
  vi.stubGlobal('fetch', withParticipants(fetcher));
  render(<Programs />);
  await screen.findByDisplayValue('Original Gathering');
  const publish = () => screen.getByRole('button', { name: 'Publish Program' }) as HTMLButtonElement;
  expect(publish().disabled).toBe(false);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Edit Opening' }));
  fireEvent.change(screen.getByLabelText('Section heading (optional)'), { target: { value: 'Welcome' } });
  expect(publish().disabled).toBe(true);
  expect(screen.getByText('Save your Header, rundown, and Parts and Footer changes before publishing.')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Program saved.');
  expect(publish().disabled).toBe(false);
  expect(screen.queryByText('Save your Header, rundown, and Parts and Footer changes before publishing.')).toBeNull();
  fireEvent.click(publish());
  await screen.findByText('Program published. Anyone with the link can read and print it.');
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['/api/programs/1', '/api/programs/1/editor', '/api/programs/1/publish']);
});
