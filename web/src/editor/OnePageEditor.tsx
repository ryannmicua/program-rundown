import { useEffect, useRef, useState, type FormEvent } from 'react';
import { contentLimits, moveSibling, type ContentNode } from '../../../src/domain/content.js';
import type { Header, HeaderErrors, Program } from '../../../src/domain/programs.js';
import type { DirectPart, FooterRole } from '../../../src/domain/parts.js';
import { ProgramRenderer } from '../programs/ProgramRenderer.js';
import { participant } from './Rundown.js';
import { ParticipantPanel, useDefinitions, type ParticipantDefinition } from './ParticipantPanel.js';
import { makePart, PartFields, PartTransfer } from './PartFields.js';

type Snapshot = { header: Header; nodes: ContentNode[]; parts: DirectPart[]; footer: FooterRole[] };
type Draft = Snapshot & { version: number };
const headerOf = (program: Program): Header => ({ title: program.title, subtitle: program.subtitle || '', date: program.date, startTime: program.startTime, endTime: program.endTime });
const headerKeys = ['title', 'subtitle', 'date', 'startTime', 'endTime'] as const;
const nodeName = (node: ContentNode) => node.label || (node.kind === 'section' ? 'Unheaded Section' : node.kind === 'mini-program' ? 'Untitled mini-program' : 'New Item');

// One page for the whole Program: every Section, Item and Footer role is a row with its Parts beside
// it, and one Save writes Header, rundown, Parts and Footer roles together.
export function OnePageEditor({ program, initialNodes, initialParts, initialFooter, onSaved, onDirtyChange, reload }: {
  program: Program; initialNodes: ContentNode[]; initialParts: DirectPart[]; initialFooter: FooterRole[];
  onSaved(program: Program, nodes: ContentNode[], parts: DirectPart[], footer: FooterRole[]): void; onDirtyChange(dirty: boolean): void; reload(): Promise<void>;
}) {
  const draftKey = `program-rundown:editor-draft:${program.id}`;
  const readDraft = () => { try { const draft = JSON.parse(window.sessionStorage.getItem(draftKey) || 'null'); if (Number.isSafeInteger(draft?.version) && draft.header && Array.isArray(draft.nodes) && Array.isArray(draft.parts) && Array.isArray(draft.footer)) return draft as Draft; } catch { /* use saved data when browser storage is unavailable */ } return undefined; };
  const clearDraft = () => { try { window.sessionStorage.removeItem(draftKey); } catch { /* saved server state is authoritative */ } };
  const [start] = useState(() => { const draft = readDraft(); return draft?.version === program.version ? { draft, stale: undefined } : { draft: undefined, stale: draft }; });
  const [header, setHeader] = useState<Header>(start.draft?.header || headerOf(program));
  const [nodes, setNodes] = useState(start.draft?.nodes || initialNodes);
  const [parts, setParts] = useState(start.draft?.parts || initialParts);
  const [footer, setFooter] = useState(start.draft?.footer || initialFooter);
  const [dirty, setDirty] = useState(Boolean(start.draft));
  const [kept, setKept] = useState<Snapshot | undefined>(start.stale);
  const [errors, setErrors] = useState<HeaderErrors>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [invalidId, setInvalidId] = useState('');
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState(false);
  const [transferPartId, setTransferPartId] = useState('');
  const [transferMessage, setTransferMessage] = useState('');
  const hashTarget = () => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (hash.startsWith('part-target-')) return hash.slice('part-target-'.length).replace(/^(item|section|mini-program|footer)-/, '$1:');
    const part = hash.startsWith('part-') ? initialParts.find(entry => entry.id === hash.slice(5)) : undefined;
    return part ? `${part.targetKind}:${part.targetId}` : '';
  };
  const [open, setOpen] = useState<Set<string>>(() => new Set(hashTarget() ? [hashTarget()] : []));
  const people = useDefinitions();
  const dirtyRef = useRef(dirty);
  const latest = useRef<Snapshot>({ header, nodes, parts, footer });
  dirtyRef.current = dirty; latest.current = { header, nodes, parts, footer };
  const first = useRef(true);
  // What this editor itself just reported upward; the parent hands the same objects back, which must not reset the page.
  const own = useRef<unknown[]>([]);
  function report(next: Program, nextNodes: ContentNode[], nextParts: DirectPart[], nextFooter: FooterRole[]) { own.current = [next, nextNodes, nextParts, nextFooter]; onDirtyChange(false); onSaved(next, nextNodes, nextParts, nextFooter); }

  useEffect(() => { onDirtyChange(dirty); }, [dirty]);
  useEffect(() => { try { if (dirty) window.sessionStorage.setItem(draftKey, JSON.stringify({ version: program.version, header, nodes, parts, footer })); } catch { /* current page state remains available */ } }, [header, nodes, parts, footer, dirty, program.version]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if ([program, initialNodes, initialParts, initialFooter].every((value, index) => value === own.current[index])) return;
    if (dirtyRef.current) setKept(latest.current);
    setHeader(headerOf(program)); setNodes(initialNodes); setParts(initialParts); setFooter(initialFooter);
    setDirty(false); setConflict(false); setError(''); setErrors({}); setInvalidId(''); setMessage(''); clearDraft();
  }, [program, initialNodes, initialParts, initialFooter]);
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView?.();
  }, []);

  function change(update: () => void) { update(); setDirty(true); setMessage(''); setInvalidId(''); }
  const editNode = (id: string, fields: Partial<ContentNode>) => change(() => setNodes(current => current.map(node => node.id === id ? { ...node, ...fields } : node)));
  const toggle = (key: string) => setOpen(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  function add(kind: ContentNode['kind'], parentId: string | null) {
    const node: ContentNode = { id: crypto.randomUUID(), parentId, kind, label: '', detail: '', startTime: null, endTime: null, date: null, blockLabel: '' };
    change(() => setNodes(current => [...current, node])); setOpen(current => new Set(current).add(`${kind}:${node.id}`));
  }
  function removeNode(id: string) {
    const removed = new Set([id]);
    for (let changed = true; changed;) { changed = false; for (const node of nodes) if (node.parentId && removed.has(node.parentId) && !removed.has(node.id)) { removed.add(node.id); changed = true; } }
    change(() => { setNodes(current => current.filter(node => !removed.has(node.id))); setParts(current => current.filter(part => part.targetKind === 'footer' || !removed.has(part.targetId))); });
  }
  const editPart = (id: string, fields: Partial<DirectPart>) => change(() => setParts(current => current.map(part => part.id === id ? { ...part, ...fields } : part)));
  const addPart = (part: DirectPart) => change(() => setParts(current => [...current, part]));
  const removePart = (id: string) => change(() => setParts(current => current.filter(part => part.id !== id)));
  function addFooter() {
    const role = { id: crypto.randomUUID(), title: '' };
    change(() => { setFooter(current => [...current, role]); setParts(current => [...current, makePart(role.id, 'footer')]); }); setOpen(current => new Set(current).add(`footer:${role.id}`));
  }
  function moveFooter(index: number, direction: -1 | 1) { change(() => setFooter(current => { const next = [...current]; [next[index], next[index + direction]] = [next[index + direction], next[index]]; return next; })); }

  async function save(event?: FormEvent) {
    event?.preventDefault();
    const invalidFooter = footer.find(role => !role.title.trim());
    const invalidPart = parts.find(part => (['role', 'structured'].includes(part.kind) && !part.role.trim()) || (part.kind === 'reference' && part.participantId == null));
    if (invalidFooter || invalidPart) {
      const target = invalidFooter ? `footer:${invalidFooter.id}` : `${invalidPart!.targetKind}:${invalidPart!.targetId}`;
      setOpen(current => new Set(current).add(target)); setInvalidId(invalidFooter?.id || invalidPart!.id);
      setError(invalidFooter || invalidPart!.kind !== 'reference' ? 'Complete the highlighted role title before saving.' : 'Choose the highlighted saved Participant before saving.'); return;
    }
    setBusy(true); setSlow(false); setError(''); setErrors({}); setMessage('');
    const slowTimer = window.setTimeout(() => setSlow(true), 1800);
    try {
      const response = await fetch(`/api/programs/${program.id}/editor`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: program.version, header, nodes, parts: parts.map(({ participant: _details, ...part }) => part), footer }) });
      const data = await response.json();
      if (!response.ok) {
        setErrors(data.errors || {});
        if (response.status === 409) { setConflict(true); setKept(latest.current); }
        setError(response.status === 401 ? 'Your session ended. Your entries are kept on this page. Sign in again, then review and save them.'
          : response.status === 403 ? 'This account cannot edit this Program. Sign out and use the configured coordinator account.'
            : data.error || 'Could not save. Your entries are kept. Try again.');
        return;
      }
      setHeader(headerOf(data.program)); setNodes(data.nodes); setParts(data.parts); setFooter(data.footer); setKept(undefined); setDirty(false); clearDraft();
      report(data.program, data.nodes, data.parts, data.footer); setMessage('Program saved.'); void people.load();
    } catch { setError(window.navigator.onLine ? 'Could not connect. Your entries are kept. Try again.' : 'You are offline. Your entries are kept. Reconnect, then try again.'); }
    finally { window.clearTimeout(slowTimer); setSlow(false); setBusy(false); }
  }

  const locked = busy || conflict;
  const partsOf = (id: string, kind: DirectPart['targetKind']) => parts.filter(part => part.targetId === id && part.targetKind === kind);
  const chips = (id: string, kind: DirectPart['targetKind'], name: string) => {
    const list = partsOf(id, kind);
    return <ul className="row-parts" aria-label={`Parts for ${name}`}>{list.map(part => <li key={part.id} className={participant(part) ? 'part-chip' : 'part-chip part-chip-empty'}>{participant(part) || 'Unnamed Part'}</li>)}</ul>;
  };
  function partEditors(id: string, kind: DirectPart['targetKind'], name: string) {
    return <div className="part-list">
      {partsOf(id, kind).map((part, index) => <PartFields key={part.id} part={part} number={index + 1} definitions={people.definitions} definitionsState={people.state} invalid={invalidId === part.id}
        onEdit={fields => editPart(part.id, fields)} onRemove={() => removePart(part.id)}
        transfer={<><button type="button" disabled={dirty || busy} onClick={() => { setTransferMessage(''); setTransferPartId(transferPartId === part.id ? '' : part.id); }}>{transferPartId === part.id ? 'Close move or copy' : 'Move or copy Part'}</button>
          {transferPartId === part.id && <PartTransfer program={program} part={part} dirty={dirty} busy={busy} reload={reload} onDone={(result, text) => { setParts(result.parts); setFooter(result.footer); setTransferPartId(''); setTransferMessage(text); report({ ...program, version: result.version }, nodes, result.parts, result.footer); }}/>}</>}/>)}
      <div className="node-actions"><button type="button" aria-label={`Add a Part to ${name}`} onClick={() => addPart(makePart(id, kind))}>Add Part</button>
        {people.definitions.length > 0 && <button type="button" aria-label={`Reuse a saved Participant for ${name}`} onClick={() => addPart({ ...makePart(id, kind), kind: 'reference', participantId: people.definitions[0].id, referenceMode: 'name', participant: people.definitions[0] })}>Reuse a saved Participant</button>}</div>
    </div>;
  }
  function nodeFields(node: ContentNode) {
    return <div className="header-fields">
      <div className="title-field"><label htmlFor={`${node.id}-label`}>{node.kind === 'section' ? 'Section heading (optional)' : node.kind === 'mini-program' ? 'Mini-program title' : 'Item label'}</label>
        <input id={`${node.id}-label`} maxLength={contentLimits.label} required={node.kind !== 'section'} value={node.label} onChange={event => editNode(node.id, { label: event.target.value })}/></div>
      {node.kind !== 'item' && <div><label htmlFor={`${node.id}-blockLabel`}>Block label (optional)</label><input id={`${node.id}-blockLabel`} maxLength={contentLimits.blockLabel} value={node.blockLabel || ''} onChange={event => editNode(node.id, { blockLabel: event.target.value })}/></div>}
      {node.kind === 'mini-program' && <div><label htmlFor={`${node.id}-date`}>Mini-program date (optional)</label><input id={`${node.id}-date`} type="date" value={node.date || ''} onChange={event => editNode(node.id, { date: event.target.value || null })}/></div>}
      {node.kind === 'item' && <div className="title-field"><label htmlFor={`${node.id}-detail`}>Detail (optional)</label><textarea id={`${node.id}-detail`} maxLength={contentLimits.detail} value={node.detail} onChange={event => editNode(node.id, { detail: event.target.value })}/></div>}
      {(['startTime', 'endTime'] as const).map(key => <div key={key}><label htmlFor={`${node.id}-${key}`}>{key === 'startTime' ? 'Start time' : 'End time'} (optional)</label><input id={`${node.id}-${key}`} type="time" value={node[key] || ''} onChange={event => editNode(node.id, { [key]: event.target.value || null })}/></div>)}
    </div>;
  }
  function nodeControls(node: ContentNode) {
    const siblings = nodes.filter(other => other.parentId === node.parentId);
    const position = siblings.findIndex(other => other.id === node.id);
    const name = nodeName(node);
    return <div className="node-actions">
      <button type="button" disabled={position === 0 || locked} aria-label={`Move ${name} up`} onClick={() => { change(() => setNodes(moveSibling(nodes, node.id, -1))); setMessage(`${name} moved up. Save to keep this order.`); }}>↑ Move up</button>
      <button type="button" disabled={position === siblings.length - 1 || locked} aria-label={`Move ${name} down`} onClick={() => { change(() => setNodes(moveSibling(nodes, node.id, 1))); setMessage(`${name} moved down. Save to keep this order.`); }}>↓ Move down</button>
      <button type="button" disabled={locked} onClick={() => removeNode(node.id)}>Remove {node.kind === 'section' ? 'Section and its contents' : node.kind === 'mini-program' ? 'mini-program and its contents' : 'Item'}</button>
    </div>;
  }
  function row(node: ContentNode, parent?: ContentNode) {
    const key = `${node.kind}:${node.id}`;
    const isOpen = open.has(key);
    const name = nodeName(node);
    const times = [node.startTime, node.endTime].filter(Boolean).join('–');
    const summary = <div className="row-summary">
      <button type="button" className="row-main" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${name}`} onClick={() => toggle(key)}>
        <span className="row-label">{name}</span>{times && <span className="row-time">{times}</span>}{node.kind === 'item' && node.detail && <span className="row-detail">{node.detail.split('\n')[0]}</span>}
      </button>
      {chips(node.id, node.kind, name)}
    </div>;
    const body = isOpen && <div className="row-body">{nodeFields(node)}{partEditors(node.id, node.kind, name)}{nodeControls(node)}</div>;
    if (node.kind === 'item') return <li key={node.id}><div className="content-item content-row" id={`part-target-item-${node.id}`} role="group" aria-label={`Item: ${name}`}>{summary}{body}</div></li>;
    const number = nodes.filter(other => other.parentId === node.parentId && other.kind === 'section').indexOf(node) + 1;
    const title = node.kind === 'section' ? `Section ${number}${parent ? ` in ${nodeName(parent)}` : ''}: ${node.label || 'Unheaded'}` : `Mini-program: ${name}`;
    return <li key={node.id}><section className="content-section content-row" id={`part-target-${node.kind}-${node.id}`} aria-label={title}>{summary}{body}
      <ol className="content-items">{nodes.filter(child => child.parentId === node.id).map(child => row(child, node))}</ol>
      <div className="node-actions">{node.kind === 'section' && <button type="button" disabled={locked} onClick={() => add('item', node.id)}>Add Item</button>}
        <button type="button" disabled={locked} onClick={() => add('section', node.id)}>Add Section</button><button type="button" disabled={locked} onClick={() => add('mini-program', node.id)}>Add mini-program</button></div>
    </section></li>;
  }
  function footerRow(role: FooterRole, index: number) {
    const key = `footer:${role.id}`;
    const isOpen = open.has(key);
    const name = `Footer: ${role.title || 'Untitled role'}`;
    const invalid = invalidId === role.id;
    return <li key={role.id}><div className="content-row footer-row" id={`part-target-footer-${role.id}`} role="group" aria-label={name}>
      <div className="row-summary"><button type="button" className="row-main" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Edit'} ${name}`} onClick={() => toggle(key)}><span className="row-label">{role.title || 'Untitled role'}</span></button>{chips(role.id, 'footer', name)}</div>
      {isOpen && <div className="row-body">
        <label>Footer role title<input aria-label="Footer role title" required maxLength={200} value={role.title} aria-invalid={invalid} aria-describedby={invalid ? `footer-error-${role.id}` : undefined} onChange={event => change(() => setFooter(current => current.map(entry => entry.id === role.id ? { ...entry, title: event.target.value } : entry)))}/>{invalid && <span className="field-error" id={`footer-error-${role.id}`}>Enter a Footer role title.</span>}</label>
        {partEditors(role.id, 'footer', name)}
        <div className="node-actions"><button type="button" disabled={index === 0 || locked} onClick={() => moveFooter(index, -1)}>Move role up</button><button type="button" disabled={index === footer.length - 1 || locked} onClick={() => moveFooter(index, 1)}>Move role down</button>
          <button type="button" disabled={locked} onClick={() => change(() => { setFooter(current => current.filter(entry => entry.id !== role.id)); setParts(current => current.filter(part => part.targetId !== role.id)); })}>Remove role</button></div>
      </div>}
    </div></li>;
  }
  const keptSummary = (snapshot: Snapshot) => {
    const titles = new Map<string, string>([...snapshot.nodes.map(node => [node.id, node.label || 'Untitled'] as const), ...snapshot.footer.map(role => [role.id, `Footer: ${role.title || 'Untitled role'}`] as const)]);
    return [`Title: ${snapshot.header.title}`, ...snapshot.nodes.map(node => `${node.kind === 'section' ? 'Section: ' : node.kind === 'mini-program' ? 'Mini-program: ' : 'Item: '}${node.label || '(unheaded)'}${node.date ? `\nDate: ${node.date}` : ''}${node.detail ? `\n${node.detail}` : ''}${node.startTime ? `\nStart: ${node.startTime}` : ''}${node.endTime ? `\nEnd: ${node.endTime}` : ''}`),
      ...snapshot.footer.filter(role => !snapshot.parts.some(part => part.targetId === role.id)).map(role => `Footer: ${role.title || 'Untitled role'}`),
      ...snapshot.parts.map(part => `${titles.get(part.targetId) || 'Removed entry'}: ${participant(part) || '(blank)'}${part.intentionallyNotListed ? ' - intentionally not listed' : ''}${part.extraInfo ? `\n${part.extraInfo}` : ''}`)].join('\n\n');
  };
  const roots = nodes.filter(node => node.parentId === null);
  const headerLabels = { title: 'Title', date: 'Date', startTime: 'Start time', endTime: 'End time' } as const;
  return <section className={`card one-page-editor${panel ? ' with-panel' : ''}`} aria-label="Program editor">
    <div className="editor-toolbar">
      <div role="group" aria-label="Editor view" className="view-switch">
        <button type="button" aria-pressed={view === 'edit'} onClick={() => setView('edit')}>Edit</button>
        <button type="button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Preview</button>
      </div>
      <div className="more-menu"><button type="button" aria-haspopup="true" aria-expanded={menu} onClick={() => setMenu(!menu)}>More</button>
        {menu && <ul className="menu-list"><li><button type="button" onClick={() => { setPanel(true); setMenu(false); }}>Saved Participants</button></li>{!program.eventId && <li><a href={`/programs/${program.id}/participants`}>View Participants</a></li>}</ul>}</div>
    </div>
    {error && <div role="alert"><p>{error}</p>{error.startsWith('Your session ended') && <a href="/signin" target="_blank" rel="noreferrer">Open sign-in in another tab</a>}{conflict && <button type="button" disabled={busy} onClick={() => void reload()}>Reload saved Program</button>}</div>}
    {transferMessage && <p role="status">{transferMessage}</p>}
    {kept && <aside className="kept-header"><h3>Your unsaved entries</h3><p>This Program changed elsewhere. The saved Program is shown below. Review your entries, then reapply them if you still want them.</p><pre className="note-text">{keptSummary(kept)}</pre>
      {!conflict && <button type="button" disabled={busy} onClick={() => { setHeader(kept.header); setNodes(kept.nodes); setParts(kept.parts); setFooter(kept.footer); setKept(undefined); setDirty(true); setMessage('Review your entries, then save against the latest Program.'); }}>Reapply my entries</button>}
      <button type="button" disabled={busy} onClick={() => setKept(undefined)}>Discard my kept entries</button></aside>}
    {view === 'preview' && <ProgramRenderer program={{ ...program, ...header }} nodes={nodes} parts={parts} footer={footer} showHeading/>}
    <form aria-label="Program" noValidate hidden={view !== 'edit'} onSubmit={event => void save(event)}>
      <fieldset disabled={locked} className="editor-fieldset">
        <legend className="sr-only">Header, rundown, Parts and Footer roles</legend>
        <div className="header-fields" role="group" aria-label="Program Header">
          {(['title', 'date', 'startTime', 'endTime'] as const).map(key => <div className={key === 'title' ? 'title-field' : ''} key={key}>
            <label htmlFor={`header-${key}`}>{headerLabels[key]}</label>
            <input id={`header-${key}`} type={key === 'title' ? 'text' : key === 'date' ? 'date' : 'time'} required={key === 'title'} maxLength={key === 'title' ? 200 : undefined} value={header[key] || ''} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `error-${key}` : undefined} onChange={event => change(() => setHeader({ ...header, [key]: event.target.value || (key === 'title' ? '' : null) }))}/>
            {errors[key] && <p className="field-error" id={`error-${key}`}>{errors[key]}</p>}
          </div>)}
          <div className="title-field"><label htmlFor="header-subtitle">Subtitle (optional)</label><input id="header-subtitle" type="text" maxLength={contentLimits.subtitle} value={header.subtitle} aria-invalid={Boolean(errors.subtitle)} aria-describedby={errors.subtitle ? 'error-subtitle' : undefined} onChange={event => change(() => setHeader({ ...header, subtitle: event.target.value }))}/>{errors.subtitle && <p className="field-error" id="error-subtitle">{errors.subtitle}</p>}</div>
        </div>
        {errors.form && <p className="field-error">{errors.form}</p>}{errors.version && <p className="field-error">{errors.version}</p>}
        <div className="rows-heading"><h2>Rundown</h2><p className="rows-legend">Parts show beside each row. Open a row to edit it in place.</p></div>
        {!roots.length && <p>No Sections yet. Add a Section or mini-program to start your rundown.</p>}
        <ol className="content-sections">{roots.map(node => row(node))}</ol>
        <div className="node-actions"><button type="button" onClick={() => add('section', null)}>Add top-level Section</button><button type="button" onClick={() => add('mini-program', null)}>Add top-level mini-program</button></div>
        <section className="footer-role-editor" aria-label="Footer standing roles"><h3>Footer standing roles</h3>
          {!footer.length && <p>No Footer roles yet. Add a standing role such as Pianist or Program Coordinator.</p>}
          <ol className="content-sections">{footer.map(footerRow)}</ol>
          <button type="button" onClick={addFooter}>Add Footer role</button>
        </section>
      </fieldset>
      <div className="save-bar" role="region" aria-label="Save">
        <span className="save-state">{dirty ? 'Unsaved changes.' : 'All changes saved.'}</span>
        {message && <span role="status">{message}</span>}
        <button className="primary" type="submit" disabled={!dirty || busy || conflict}>{busy ? slow ? 'Still saving… Your changes are kept.' : 'Saving…' : 'Save'}</button>
        {busy && slow && <div className="loading-progress" aria-label="Saving progress"/>}
      </div>
    </form>
    {panel && <ParticipantPanel programId={program.id} {...people}
      onDefinitionSaved={(saved: ParticipantDefinition) => setParts(current => current.map(part => part.participantId === saved.id ? { ...part, participant: saved } : part))}
      onDefinitionDeleted={id => change(() => setParts(current => current.map(part => part.participantId === id ? { ...part, kind: 'blank', value: '', role: '', name: '', participantId: null, referenceMode: null, participant: undefined } : part)))}
      onClose={() => setPanel(false)}/>}
  </section>;
}
