import { expect, it } from 'vitest';
import { fixture } from './support.js';

const nodes = [
  { id: 'section', kind: 'section', parentId: null, label: 'Opening', detail: '', startTime: null, endTime: null },
  { id: 'song', kind: 'item', parentId: 'section', label: 'Opening Song', detail: 'Amazing Grace', startTime: '09:00', endTime: null },
];
const part = (id: string, targetId = 'song') => ({ id, targetId, targetKind: 'item', kind: 'structured', value: '', role: 'Song Leader', name: 'Alex Placeholder', extraInfo: 'Stand', intentionallyNotListed: false });
const header = { title: 'Divine Worship', subtitle: 'Sabbath', date: '2026-12-05', startTime: '09:00', endTime: '12:00' };

it('saves Header, rundown, Parts and Footer roles in one request, and writes nothing when any piece is refused', async () => {
  const f = await fixture();
  try {
    const cookie = await f.signIn();
    const send = (path: string, body: unknown, method = 'PUT', headers: Record<string, string> = { cookie }) => fetch(`${f.origin}/api/programs${path}`, { method, headers: { ...headers, origin: f.origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const { program } = await (await send('', { title: 'Draft' }, 'POST')).json();
    const read = () => fetch(`${f.origin}/api/programs/${program.id}`, { headers: { cookie } }).then(response => response.json());
    const footer = [{ id: 'pianist', title: 'Pianist' }];
    const body = { version: 1, header, nodes, parts: [part('lead'), { ...part('pianist-part', 'pianist'), targetKind: 'footer' }], footer };

    const saved = await send(`/${program.id}/editor`, body);
    expect(saved.status).toBe(200);
    const result = await saved.json();
    expect(result.program).toMatchObject({ title: 'Divine Worship', subtitle: 'Sabbath', date: '2026-12-05', startTime: '09:00', endTime: '12:00', version: 2 });
    expect(result.nodes.map((node: { id: string }) => node.id)).toEqual(['section', 'song']);
    expect(result.parts.map((entry: { id: string }) => entry.id)).toEqual(['lead', 'pianist-part']);
    const stored = await read();
    expect(stored.program.version).toBe(2);
    expect(stored.footer).toEqual(footer);

    // A refused piece (here a Part on a missing Item) must not leave the Header or rundown half-saved.
    const refused = await send(`/${program.id}/editor`, { ...body, version: 2, header: { ...header, title: 'Half saved' }, nodes: [nodes[0]], parts: [part('lost', 'gone')] });
    expect(refused.status).toBe(400);
    expect(await read()).toEqual(stored);
    const badHeader = await send(`/${program.id}/editor`, { ...body, version: 2, header: { ...header, date: '2026-13-45' } });
    expect(badHeader.status).toBe(400);
    expect((await badHeader.json()).errors.date).toContain('real date');
    expect(await read()).toEqual(stored);

    // A stale version is refused as a whole.
    const stale = await send(`/${program.id}/editor`, { ...body, version: 1, header: { ...header, title: 'Stale' }, parts: [] });
    expect(stale.status).toBe(409);
    expect(await read()).toEqual(stored);

    // Removing an Item with its Part and renaming in the same save.
    const edited = await send(`/${program.id}/editor`, { version: 2, header: { ...header, title: 'Renamed' }, nodes: [nodes[0]], parts: [], footer: [] });
    expect(edited.status).toBe(200);
    expect(await read()).toMatchObject({ program: { title: 'Renamed', version: 3 }, nodes: [{ id: 'section' }], parts: [], footer: [] });

    expect((await send(`/${program.id}/editor`, body, 'PUT', {})).status).toBe(401);
    f.issuer.setSubject('other-placeholder');
    const other = await f.signIn();
    expect((await send(`/${program.id}/editor`, { ...body, version: 3 }, 'PUT', { cookie: other })).status).toBe(403);
    expect((await read()).program.title).toBe('Renamed');
  } finally { await f.close(); }
});

it('accepts 200 Parts in one save', async () => {
  const f = await fixture();
  try {
    const cookie = await f.signIn();
    const send = (path: string, body: unknown, method = 'PUT') => fetch(`${f.origin}/api/programs${path}`, { method, headers: { cookie, origin: f.origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const { program } = await (await send('', { title: 'Draft' }, 'POST')).json();
    const parts = Array.from({ length: 200 }, (_, index) => part(`p${index}`));
    const response = await send(`/${program.id}/editor`, { version: 1, header, nodes, parts, footer: [] });
    expect(response.status).toBe(200);
    expect((await response.json()).parts).toHaveLength(200);
  } finally { await f.close(); }
});
