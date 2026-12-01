import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { OnePageEditor } from './OnePageEditor.js';
import type { Program } from '../../../src/domain/programs.js';
import type { ContentNode } from '../../../src/domain/content.js';
import type { DirectPart } from '../../../src/domain/parts.js';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); history.replaceState({}, '', '/'); });
const program = { id: 1, title: 'Gathering', subtitle: '', date: null, startTime: null, endTime: null, status: 'Draft' as const, version: 1 };
const section: ContentNode = { id: 'opening', parentId: null, kind: 'section', label: 'Opening', detail: '', startTime: '09:00', endTime: null };
const item: ContentNode = { id: 'prayer', parentId: 'opening', kind: 'item', label: '*Introit', detail: '<script>example</script>\nSecond line', startTime: null, endTime: '09:10' };
const song: ContentNode = { id: 'song', parentId: null, kind: 'item', label: 'Opening Song', detail: 'Amazing Grace, Hymn #321', startTime: null, endTime: null };
const pianist = { id: 'pianist', title: 'Pianist' };
const leader: DirectPart = { id: 'leader', targetId: 'song', targetKind: 'item', kind: 'role', value: '', role: 'Song Leader', name: '', extraInfo: '', intentionallyNotListed: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// Saved Participants load on mount; a test supplies the rest of the app's answers.
const stub = (handler: (input: string, init?: RequestInit) => Response | Promise<Response> = () => json({})) => vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => input === '/api/participants' && !init ? json({ participants: [] }) : handler(input, init)));
const editor = (props: Partial<Parameters<typeof OnePageEditor>[0]> = {}) => <OnePageEditor program={program} initialNodes={[song]} initialParts={[]} initialFooter={[pianist]} onSaved={vi.fn()} onDirtyChange={vi.fn()} reload={vi.fn()} {...props}/>;
const edit = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }));
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));
const saved = (over: object = {}) => ({ program: { ...program, version: 2 }, nodes: [song], parts: [], footer: [pianist], ...over });

it('shows each Item on one row with its Parts beside it, closed until opened in place', () => {
  stub();
  render(editor({ initialParts: [leader, { ...leader, id: 'second', kind: 'text', role: '', value: 'Choir' }, { ...leader, id: 'unnamed', kind: 'blank', role: '' }], initialNodes: [{ ...song, startTime: '09:00', endTime: '09:05' }] }));
  const row = screen.getByRole('group', { name: 'Item: Opening Song' });
  const parts = within(within(row).getByRole('list', { name: 'Parts for Opening Song' })).getAllByRole('listitem').map(entry => entry.textContent);
  expect(parts).toEqual(['Song Leader', 'Choir', 'Unnamed Part']);
  expect(within(row).getByText('Amazing Grace, Hymn #321')).toBeDefined();
  expect(within(row).getByText('09:00–09:05')).toBeDefined();
  expect(within(row).queryByLabelText('Item label')).toBeNull();
  edit('Opening Song');
  expect(within(row).getByRole('button', { name: 'Close Opening Song' }).getAttribute('aria-expanded')).toBe('true');
  expect((within(row).getByLabelText('Item label') as HTMLInputElement).value).toBe('Opening Song');
  expect(within(row).getAllByRole('group', { name: /Part \d/ })).toHaveLength(3);
  expect(within(row).getByRole('button', { name: 'Add a Part to Opening Song' }).textContent).toBe('Add Part');
  expect(within(row).getAllByRole('button', { name: 'Remove Part' })).toHaveLength(3);
});

it('keeps grouping, literal labels and multiline Detail in a readable preview', () => {
  stub();
  render(editor({ initialNodes: [section, item, { ...section, id: 'closing', label: '', startTime: null }] }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  const preview = screen.getByRole('region', { name: 'Rundown preview' });
  expect(within(preview).getByText('*Introit')).toBeDefined();
  expect(within(preview).getAllByRole('listitem')).toHaveLength(1);
  expect(within(preview).getByText(/<script>example<\/script>/).textContent).toContain('\nSecond line');
  expect(within(preview).getByRole('region', { name: 'Unheaded Section' })).toBeDefined();
  expect(preview.querySelector('script')).toBeNull();
});

it('previews unsaved edits live with the current Parts and Footer roles behind the Edit and Preview switch', () => {
  stub();
  const parts = [{ ...leader, id: 'leader', targetId: 'prayer', kind: 'structured' as const }, { ...leader, id: 'pianist-part', targetId: 'pianist', targetKind: 'footer' as const, kind: 'text' as const, role: '', value: 'Jamie Placeholder' }];
  render(editor({ initialNodes: [section, item], initialParts: parts }));
  edit('*Introit');
  fireEvent.change(screen.getByLabelText('Item label'), { target: { value: 'Opening Song' } });
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Draft title' } });
  expect(screen.queryByRole('article')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  const listing = screen.getByRole('article');
  expect(within(listing).getByRole('heading', { level: 1 }).textContent).toBe('Draft title');
  expect(within(within(listing).getByText('Opening Song').closest('li')!).getByText('Song Leader')).toBeDefined();
  expect(within(within(listing).getByRole('region', { name: 'Footer standing roles' })).getByText('Jamie Placeholder')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  expect(screen.queryByRole('article')).toBeNull();
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Draft title');
});

it('saves Header, rundown, Parts and Footer roles in one request and keeps entries on a network error', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(json(saved({ program: { ...program, title: 'New title', version: 2 }, nodes: [{ ...song, label: 'Edited song' }], parts: [leader] })));
  stub((input, init) => fetcher(input, init));
  const onSaved = vi.fn();
  render(editor({ onSaved }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
  edit('Opening Song');
  fireEvent.change(screen.getByLabelText('Item label'), { target: { value: 'Edited song' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add a Part to Edited song' }));
  fireEvent.change(screen.getByLabelText('Participant form'), { target: { value: 'role' } });
  fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'Song Leader' } });
  save();
  expect((await screen.findByRole('alert')).textContent).toBe('Could not connect. Your entries are kept. Try again.');
  expect((screen.getByLabelText('Item label') as HTMLInputElement).value).toBe('Edited song');
  save();
  await screen.findByText('Program saved.');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const [url, init] = fetcher.mock.calls[1];
  expect(url).toBe('/api/programs/1/editor');
  expect(init.method).toBe('PUT');
  expect(JSON.parse(init.body)).toMatchObject({ version: 1, header: { title: 'New title' }, nodes: [{ id: 'song', label: 'Edited song' }], parts: [{ kind: 'role', role: 'Song Leader', targetId: 'song' }], footer: [pianist] });
  expect(onSaved).toHaveBeenCalledOnce();
  expect(screen.getByText('All changes saved.')).toBeDefined();
});

it('announces saving, locks every control while the save is in flight, and confirms success', async () => {
  let respond!: (response: Response) => void;
  stub(() => new Promise<Response>(resolve => { respond = resolve; }));
  render(editor());
  fireEvent.click(screen.getByRole('button', { name: 'Edit Footer: Pianist' }));
  fireEvent.change(screen.getByLabelText('Footer role title'), { target: { value: 'Organist' } });
  save();
  expect(await screen.findByRole('button', { name: 'Saving…' })).toHaveProperty('disabled', true);
  expect(screen.getByLabelText('Footer role title').matches(':disabled')).toBe(true);
  expect(screen.getByRole('button', { name: 'Remove role' }).matches(':disabled')).toBe(true);
  respond(json(saved({ footer: [{ ...pianist, title: 'Organist' }] })));
  await screen.findByText('Program saved.');
  expect(screen.getByLabelText('Footer role title').matches(':disabled')).toBe(false);
});

it('keeps the Save bar on the page and enabled only for unsaved changes', () => {
  stub();
  render(editor());
  const bar = screen.getByRole('region', { name: 'Save' });
  expect(within(bar).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Subtitle (optional)'), { target: { value: 'Sabbath' } });
  expect(within(bar).getByText('Unsaved changes.')).toBeDefined();
  expect(within(bar).getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
});

it('shows server validation errors beside Header fields and preserves entries without treating them as conflicts', async () => {
  stub(() => json({ error: 'Check the Header fields.', errors: { subtitle: 'Use a Program subtitle of up to 500 characters, or leave it blank.' } }, 400));
  render(editor());
  fireEvent.change(screen.getByLabelText('Subtitle (optional)'), { target: { value: 'A long subtitle' } });
  save();
  await screen.findByText('Use a Program subtitle of up to 500 characters, or leave it blank.');
  expect(screen.getByLabelText('Subtitle (optional)').getAttribute('aria-invalid')).toBe('true');
  expect((screen.getByLabelText('Subtitle (optional)') as HTMLInputElement).value).toBe('A long subtitle');
  expect(screen.queryByRole('button', { name: 'Reload saved Program' })).toBeNull();
});

it('keeps conflict entries behind an explicit reload and reapplies them against the current version', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(json({ error: 'This Program changed since you opened it.' }, 409)).mockResolvedValueOnce(json(saved({ program: { ...program, version: 4 } })));
  stub((input, init) => fetcher(input, init));
  const reload = vi.fn(async () => {});
  const view = render(editor({ reload }));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Kept title' } });
  save();
  expect((await screen.findByRole('alert')).textContent).toContain('This Program changed since you opened it.');
  expect(screen.getByLabelText('Title').matches(':disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Reload saved Program' }));
  expect(reload).toHaveBeenCalled();
  const newer = { ...program, title: 'Other saved title', version: 3 };
  view.rerender(editor({ reload, program: newer }));
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Other saved title');
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  expect(within(screen.getByRole('complementary')).getByText(/Title: Kept title/)).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Reapply my entries' }));
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Kept title');
  save();
  await screen.findByText('Program saved.');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ version: 3, header: { title: 'Kept title' } });
});

it('discards kept stale entries so they do not return on the next open', () => {
  stub();
  window.sessionStorage.setItem('program-rundown:editor-draft:1', JSON.stringify({ version: 1, header: { ...program, title: 'Old draft' }, nodes: [song], parts: [], footer: [pianist] }));
  const newer = { ...program, version: 2 };
  const view = render(editor({ program: newer }));
  fireEvent.click(screen.getByRole('button', { name: 'Discard my kept entries' }));
  expect(screen.queryByText('Your unsaved entries')).toBeNull();
  view.unmount();
  window.sessionStorage.clear();
  render(editor({ program: newer }));
  expect(screen.queryByText('Your unsaved entries')).toBeNull();
});

it('adds a Footer role, reports its required title inline, and restores unsaved entries from a session draft', () => {
  stub();
  const view = render(editor({ initialFooter: [] }));
  fireEvent.click(screen.getByRole('button', { name: 'Add Footer role' }));
  save();
  expect(screen.getByLabelText('Footer role title').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('Enter a Footer role title.')).toBeDefined();
  fireEvent.change(screen.getByLabelText('Footer role title'), { target: { value: 'Pianist' } });
  edit('Opening Song');
  fireEvent.click(screen.getByRole('button', { name: 'Add a Part to Opening Song' }));
  fireEvent.click(screen.getAllByLabelText('Intentionally not listed')[0]);
  expect(window.sessionStorage.getItem('program-rundown:editor-draft:1')).toContain('intentionallyNotListed');
  view.unmount();
  render(editor({ initialFooter: [] }));
  edit('Footer: Pianist');
  expect((screen.getByLabelText('Footer role title') as HTMLInputElement).value).toBe('Pianist');
  edit('Opening Song');
  expect((screen.getAllByLabelText('Intentionally not listed')[0] as HTMLInputElement).checked).toBe(true);
});

it('numbers nested Sections among Section siblings and names untitled mini-program parents by kind', () => {
  stub();
  const mini: ContentNode = { id: 'mini', parentId: 'opening', kind: 'mini-program', label: '', detail: '', startTime: null, endTime: null };
  const nested: ContentNode = { id: 'nested', parentId: 'mini', kind: 'section', label: '', detail: '', startTime: null, endTime: null };
  render(editor({ initialNodes: [section, item, mini, nested, { ...nested, id: 'inner', parentId: 'opening' }] }));
  expect(screen.getByRole('region', { name: 'Mini-program: Untitled mini-program' })).toBeDefined();
  expect(screen.getByRole('region', { name: 'Section 1 in Untitled mini-program: Unheaded' })).toBeDefined();
  expect(screen.getByRole('region', { name: 'Section 1 in Opening: Unheaded' })).toBeDefined();
  edit('Untitled mini-program');
  expect(screen.getByRole('button', { name: 'Move Untitled mini-program up' })).toBeDefined();
});

it('announces the empty editor and keeps move controls disabled at sibling boundaries', () => {
  stub();
  const view = render(editor({ initialNodes: [] }));
  expect(screen.getByText('No Sections yet. Add a Section or mini-program to start your rundown.')).toBeDefined();
  view.rerender(editor({ initialNodes: [section, item] }));
  edit('Opening'); edit('*Introit');
  for (const name of ['Opening', '*Introit']) for (const direction of ['up', 'down']) expect(screen.getByRole('button', { name: `Move ${name} ${direction}` })).toHaveProperty('disabled', true);
});

it('removing an Item drops its Parts from the same save', async () => {
  const fetcher = vi.fn().mockResolvedValue(json(saved({ nodes: [], parts: [] })));
  stub((input, init) => fetcher(input, init));
  render(editor({ initialParts: [leader] }));
  edit('Opening Song');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Item' }));
  save();
  await screen.findByText('Program saved.');
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ nodes: [], parts: [] });
});

it('opens the row a review link points at, by Item or by Part', () => {
  stub();
  history.replaceState({}, '', '/programs/1#part-target-item-song');
  const view = render(editor({ initialParts: [leader] }));
  expect(screen.getByLabelText('Item label')).toBeDefined();
  view.unmount();
  history.replaceState({}, '', '/programs/1#part-leader');
  render(editor({ initialParts: [leader] }));
  expect(screen.getByLabelText('Role')).toBeDefined();
});

it('shows a reference Part as a saved Participant, clears the definition when switching form, and flags a missing definition inline', async () => {
  const speaker = { id: 7, role: 'Speaker', name: 'Alex Placeholder', honorific: '', position: '', organization: '', subtitle: '', programs: [] };
  const fetcher = vi.fn((input: string, init?: RequestInit) => input === '/api/participants' && !init ? Promise.resolve(json({ participants: [speaker] })) : Promise.resolve(json(saved({ parts: [] }))));
  vi.stubGlobal('fetch', fetcher);
  render(editor({ initialParts: [{ ...leader, kind: 'reference', role: '', participantId: 7, referenceMode: 'name' }], initialFooter: [] }));
  edit('Opening Song');
  const part = screen.getByRole('group', { name: 'Part 1' });
  await within(part).findByRole('option', { name: /Alex Placeholder/ });
  expect((within(part).getByLabelText('Participant form') as HTMLSelectElement).value).toBe('reference');
  fireEvent.change(within(part).getByLabelText('Participant definition'), { target: { value: '' } });
  save();
  expect(within(part).getByLabelText('Participant definition').getAttribute('aria-invalid')).toBe('true');
  expect(within(part).getByText('Choose a saved Participant for this Part.')).toBeDefined();
  expect(fetcher.mock.calls.filter(([input, init]) => !(input === '/api/participants' && !init))).toEqual([]);
  fireEvent.change(within(part).getByLabelText('Participant form'), { target: { value: 'text' } });
  fireEvent.change(within(part).getByLabelText('Participant text'), { target: { value: 'Choir' } });
  save();
  await screen.findByText('Program saved.');
  const put = fetcher.mock.calls.find(([, init]) => init?.method === 'PUT') as unknown as [string, RequestInit];
  expect(JSON.parse(String(put[1].body)).parts[0]).toMatchObject({ kind: 'text', value: 'Choir', participantId: null, referenceMode: null });
});

it('keeps a linked reference visible while saved Participants cannot load', async () => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ error: 'down' }, 500))));
  const details = { role: 'Speaker', name: 'Alex Placeholder', honorific: 'Dr.', position: '', organization: '', subtitle: '' };
  render(editor({ initialParts: [{ ...leader, kind: 'reference', role: '', participantId: 7, referenceMode: 'name', participant: details }], initialFooter: [] }));
  expect(within(screen.getByRole('list', { name: 'Parts for Opening Song' })).getByText('Dr. Alex Placeholder')).toBeDefined();
  edit('Opening Song');
  await vi.waitFor(() => expect(screen.getByLabelText('Participant definition')).toBeDefined());
  expect((screen.getByLabelText('Participant definition') as HTMLSelectElement).value).toBe('7');
  expect(screen.getByRole('option', { name: 'Speaker — Dr. Alex Placeholder' })).toBeDefined();
  expect(screen.queryByText(/No saved Participants match/)).toBeNull();
});

it('opens saved Participants in a side panel from More, and explains that only the creator can edit a shared definition', async () => {
  const speaker = { id: 7, role: 'Speaker', name: 'Alex Placeholder', honorific: '', position: '', organization: '', subtitle: '', programs: [] };
  const refusal = 'Only the coordinator who created this Participant can edit or delete it. You can still choose it for your Parts, or add your own definition.';
  vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => input === '/api/participants' && !init
    ? Promise.resolve(json({ participants: [speaker] }))
    : Promise.resolve(json({ error: refusal, code: 'participant-not-owner' }, 403))));
  render(editor());
  expect(screen.queryByRole('complementary', { name: 'Participant definitions' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Saved Participants' }));
  const panel = screen.getByRole('complementary', { name: 'Participant definitions' });
  fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
  fireEvent.click(within(panel).getByRole('button', { name: 'Save Participant changes' }));
  expect((await within(panel).findByRole('alert')).textContent).toBe(refusal);
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
});

const eventProgram = { ...program, eventId: 5 };
const open = async () => { edit('Opening Song'); fireEvent.click(screen.getByRole('button', { name: 'Move or copy Part' })); await screen.findByRole('option', { name: 'Opening Song' }); };

it('previews destination Parts before moving or copying and acknowledges the completed operation', async () => {
  const destinationProgram = { ...eventProgram, id: 2, title: 'Sabbath School' };
  const fetcher = vi.fn(async (input: string) => {
    if (input === '/api/programs') return json({ programs: [eventProgram, destinationProgram] });
    if (input === '/api/programs/1') return json({ program: eventProgram, nodes: [song], parts: [leader], footer: [] });
    if (input === '/api/programs/2') return json({ program: destinationProgram, nodes: [song], parts: [{ ...leader, id: 'existing', role: '', kind: 'text', value: 'Congregation' }], footer: [] });
    if (input.endsWith('/transfer')) return json({ source: { parts: [leader], footer: [], version: 2 }, destination: { parts: [leader], footer: [], version: 2 } });
    throw Error(`Unexpected request ${input}`);
  });
  stub(fetcher);
  render(editor({ program: eventProgram, initialParts: [leader], initialFooter: [] }));
  await open();
  fireEvent.change(screen.getByLabelText('Destination Program'), { target: { value: '2' } });
  await screen.findByText('Existing destination Parts will stay in place:');
  expect(within(screen.getByRole('region', { name: /Move or copy/ })).getByText('Congregation')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Copy everything' }));
  await screen.findByText(/Part copied to Opening Song/);
  const request = fetcher.mock.calls.find(([input]) => input.endsWith('/transfer'))!;
  expect(JSON.parse(String((request as unknown as [string, RequestInit])[1]?.body))).toMatchObject({ destinationProgramId: 2, operation: 'copy', copyMode: 'everything' });
});

it('sends the move or copy choice and refuses it while the editor has unsaved changes', async () => {
  const fetcher = vi.fn(async (input: string, _init?: RequestInit) => {
    if (input === '/api/programs') return json({ programs: [eventProgram] });
    if (input === '/api/programs/1') return json({ program: eventProgram, nodes: [song], parts: [leader], footer: [] });
    return json({ source: { parts: [leader], footer: [], version: 2 }, destination: { parts: [leader], footer: [], version: 2 } });
  });
  stub(fetcher);
  render(editor({ program: eventProgram, initialParts: [leader], initialFooter: [] }));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Copy without Participant' }));
  await screen.findByText(/Part copied to Opening Song/);
  const call = fetcher.mock.calls.find(([input]) => input.endsWith('/transfer'))!;
  expect(JSON.parse(String(call[1]?.body))).toMatchObject({ destinationProgramId: 1, operation: 'copy', copyMode: 'without-participant', sourceVersion: 1, destinationVersion: 1 });
  fireEvent.change(screen.getByLabelText('Item label'), { target: { value: 'Changed' } });
  expect(screen.getByRole('button', { name: 'Move or copy Part' })).toHaveProperty('disabled', true);
});

it('labels same-titled destination Programs with their date and start time', async () => {
  const worship = { ...eventProgram, title: 'Divine Worship', date: '2026-03-07', startTime: '11:00' };
  stub(input => input === '/api/programs' ? json({ programs: [worship, { ...worship, id: 2, date: '2026-03-14' }, { ...worship, id: 3, date: null, startTime: null }] }) : json({ program: worship, nodes: [song], parts: [leader], footer: [] }));
  render(editor({ program: worship, initialParts: [leader], initialFooter: [] }));
  await open();
  expect(within(screen.getByLabelText('Destination Program')).getAllByRole('option').map(option => option.textContent)).toEqual(['Divine Worship · 2026-03-07 · 11:00', 'Divine Worship · 2026-03-14 · 11:00', 'Divine Worship · Undated']);
});

it('recovers the move or copy panel after a failed load when the destination stays the same', async () => {
  let fail = true;
  const reload = vi.fn(async () => {});
  stub(input => input === '/api/programs' ? (fail ? json({ error: 'Programs are unavailable right now.' }, 500) : json({ programs: [eventProgram] })) : json({ program: eventProgram, nodes: [song], parts: [leader], footer: [] }));
  render(editor({ program: eventProgram, initialParts: [leader], initialFooter: [], reload }));
  edit('Opening Song');
  fireEvent.click(screen.getByRole('button', { name: 'Move or copy Part' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Programs are unavailable right now.');
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'Reload Programs and destination' }));
  await screen.findByRole('option', { name: 'Opening Song' });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(reload).toHaveBeenCalled();
});

it('keeps its confirmation when the page hands the saved Program straight back', async () => {
  stub(() => json(saved({ program: { ...program, title: 'New title', version: 2 } })));
  function Page() {
    const [current, setCurrent] = useState<{ program: Program; nodes: ContentNode[]; parts: DirectPart[]; footer: { id: string; title: string }[] }>({ program, nodes: [song], parts: [], footer: [pianist] });
    return <OnePageEditor program={current.program} initialNodes={current.nodes} initialParts={current.parts} initialFooter={current.footer} onDirtyChange={vi.fn()} reload={vi.fn()} onSaved={(next, nodes, parts, footer) => setCurrent({ program: next, nodes, parts, footer })}/>;
  }
  render(<Page/>);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
  save();
  await screen.findByText('Program saved.');
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(screen.getByText('Program saved.')).toBeDefined();
  expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('New title');
});
