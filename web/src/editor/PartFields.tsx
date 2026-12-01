import { useEffect, useState } from 'react';
import type { ContentNode } from '../../../src/domain/content.js';
import type { DirectPart, FooterRole } from '../../../src/domain/parts.js';
import type { Program } from '../../../src/domain/programs.js';
import { participant } from './Rundown.js';
import { filterDefinitions, type DefinitionsState, type ParticipantDefinition } from './ParticipantPanel.js';

export const makePart = (targetId: string, targetKind: DirectPart['targetKind']): DirectPart => ({ id: crypto.randomUUID(), targetId, targetKind, kind: 'blank', value: '', role: '', name: '', extraInfo: '', intentionallyNotListed: false });

export function PartFields({ part, number, definitions, definitionsState, invalid, onEdit, onRemove, transfer }: {
  part: DirectPart; number: number; definitions: ParticipantDefinition[]; definitionsState: DefinitionsState; invalid: boolean;
  onEdit(fields: Partial<DirectPart>): void; onRemove(): void; transfer: React.ReactNode;
}) {
  const [query, setQuery] = useState('');
  const matches = definitions.filter(item => filterDefinitions(item, query));
  const error = invalid ? `part-error-${part.id}` : undefined;
  return <fieldset className="part-fields" id={`part-${part.id}`}>
    <legend>Part {number}</legend>
    <label>Participant form<select aria-label="Participant form" value={part.kind} onChange={event => { const kind = event.target.value as DirectPart['kind']; onEdit(kind === 'reference' ? { kind, value: '', role: '', name: '', participantId: definitions[0]?.id ?? null, referenceMode: 'name', participant: definitions[0] } : { kind, value: '', role: '', name: '', participantId: null, referenceMode: null, participant: undefined }); }}><option value="blank">Blank</option><option value="text">Text or group</option><option value="role">Role</option><option value="structured">Role and optional name</option>{(definitions.length > 0 || part.kind === 'reference') && <option value="reference">Saved Participant</option>}</select></label>
    {part.kind === 'text' && <label>Participant text<input aria-label="Participant text" maxLength={500} value={part.value} onChange={event => onEdit({ value: event.target.value })}/></label>}
    {(part.kind === 'role' || part.kind === 'structured') && <label>Role<input aria-label="Role" maxLength={500} value={part.role} aria-invalid={invalid} aria-describedby={error} onChange={event => onEdit({ role: event.target.value })}/>{invalid && <span className="field-error" id={error}>Enter a role for this Part.</span>}</label>}
    {part.kind === 'structured' && <label>Name (optional)<input aria-label="Participant name" maxLength={500} value={part.name} onChange={event => onEdit({ name: event.target.value })}/></label>}
    {part.kind === 'reference' && <>
      <label>Find Participant to reuse<input aria-label="Find Participant to reuse" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <label>Participant definition<select aria-label="Participant definition" value={part.participantId ?? ''} aria-invalid={invalid} aria-describedby={error} onChange={event => { const definition = definitions.find(item => item.id === Number(event.target.value)); onEdit({ participantId: definition?.id ?? null, participant: definition }); }}><option value="">Choose a saved Participant</option>{[...(part.participant && part.participantId != null && !definitions.some(item => item.id === part.participantId) ? [{ ...part.participant, id: part.participantId }] : []), ...definitions.filter(item => item.id === part.participantId || matches.includes(item))].map(definition => <option key={definition.id} value={definition.id}>{definition.role}{definition.name ? ` — ${definition.honorific ? `${definition.honorific} ` : ''}${definition.name}` : ' — no name yet'}</option>)}</select>{invalid && <span className="field-error" id={error}>Choose a saved Participant for this Part.</span>}</label>
      {definitionsState === 'ready' && query.trim() && !matches.length && <p>No saved Participants match “{query}”. Try another name or role, clear the search, or add a definition from More.</p>}
      <label>Display reference by<select aria-label="Display reference by" value={part.referenceMode || 'name'} onChange={event => onEdit({ referenceMode: event.target.value as 'name' | 'role' })}><option value="name">Name</option><option value="role">Role</option></select></label>
    </>}
    <label>Part extra info (optional)<textarea aria-label="Part extra info" maxLength={2000} value={part.extraInfo} onChange={event => onEdit({ extraInfo: event.target.value })}/></label>
    <label><input type="checkbox" checked={part.intentionallyNotListed} onChange={event => onEdit({ intentionallyNotListed: event.target.checked })}/> Intentionally not listed</label>
    <div className="node-actions"><button type="button" onClick={onRemove}>Remove Part</button>{transfer}</div>
  </fieldset>;
}

type Target = { id: string; kind: DirectPart['targetKind']; label: string; parts: DirectPart[] };
// Move or copy writes to the saved Program on its own, so it only opens with no unsaved edits.
export function PartTransfer({ program, part, dirty, busy, onDone, reload }: {
  program: Program; part: DirectPart; dirty: boolean; busy: boolean; reload(): Promise<void>;
  onDone(result: { version: number; parts: DirectPart[]; footer: FooterRole[] }, message: string): void;
}) {
  const [programs, setPrograms] = useState<(Program & { eventId?: number | null })[]>([]);
  const [programId, setProgramId] = useState(program.id);
  const [version, setVersion] = useState(0);
  const [load, setLoad] = useState(0);
  const [targets, setTargets] = useState<Target[]>([]);
  const [targetKey, setTargetKey] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [working, setWorking] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    const slowTimer = window.setTimeout(() => setSlow(true), 1800);
    setSlow(false); setState('loading'); setError(''); setTargets([]); setTargetKey('');
    const read = async (url: string) => { const response = await fetch(url); const data = await response.json(); if (!response.ok) throw Error(response.status === 401 ? 'Your session ended. Sign in again to choose a destination.' : data.error || 'Could not load Programs or destination.'); return data; };
    Promise.all([read('/api/programs'), read(`/api/programs/${programId}`)]).then(([list, data]) => {
      const found = [...(data.nodes || []).map((node: ContentNode) => ({ id: node.id, kind: node.kind as DirectPart['targetKind'], label: node.label || (node.kind === 'section' ? 'Unheaded Section' : node.kind === 'item' ? 'Untitled Item' : 'Untitled mini-program') })), ...(data.footer || []).map((role: FooterRole) => ({ id: role.id, kind: 'footer' as const, label: `Footer: ${role.title}` }))].map(target => ({ ...target, parts: (data.parts || []).filter((entry: DirectPart) => entry.targetId === target.id && entry.targetKind === target.kind) }));
      if (current) { setPrograms(list.programs || []); setVersion(data.program.version); setTargets(found); setTargetKey(found[0] ? `${found[0].kind}:${found[0].id}` : ''); setState('ready'); }
    }).catch(failure => { if (current) { setError(window.navigator.onLine ? (failure instanceof Error ? failure.message : 'Could not load Programs or destination.') : 'You are offline. Reconnect, then reload Programs and destination.'); setState('error'); } }).finally(() => window.clearTimeout(slowTimer));
    return () => { current = false; window.clearTimeout(slowTimer); };
  }, [programId, load]);
  const target = targets.find(item => `${item.kind}:${item.id}` === targetKey);
  const destination = programs.find(item => item.id === programId);
  async function run(operation: 'move' | 'copy', copyMode?: 'without-participant' | 'everything') {
    if (!target || !destination || dirty) return;
    setWorking(true); setSlow(false); setError('');
    const slowTimer = window.setTimeout(() => setSlow(true), 1800);
    try {
      const response = await fetch(`/api/programs/${program.id}/parts/${encodeURIComponent(part.id)}/transfer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ destinationProgramId: destination.id, destinationTargetId: target.id, destinationTargetKind: target.kind, operation, copyMode, sourceVersion: program.version, destinationVersion: destination.id === program.id ? program.version : version }) });
      const data = await response.json();
      if (!response.ok) { setError(response.status === 401 ? 'Your session ended. Sign in again, then reload both Programs.' : response.status === 403 ? data.error || 'This destination is outside the Event you can manage.' : data.error || 'Could not complete the Part operation. Reload and try again.'); return; }
      onDone(data.source, `Part ${operation === 'move' ? 'moved' : 'copied'} to ${target.label}. Review the updated Program${destination.id === program.id ? '' : `, then open ${destination.title} to review the destination`}.`);
    } catch { setError(window.navigator.onLine ? 'Could not confirm the result. Reload both Programs before trying again.' : 'You are offline. Reconnect and reload both Programs to confirm the result before trying again.'); }
    finally { window.clearTimeout(slowTimer); setWorking(false); setSlow(false); }
  }
  return <section className="part-transfer" aria-label={`Move or copy ${participant(part) || 'blank Part'}`}>
    <h4>Move or copy this Part</h4>
    {dirty && <p>Save your changes before moving or copying.</p>}
    {state === 'loading' && <><p role="status">{slow ? 'Still loading the destination… waiting for saved Parts.' : 'Loading destination…'}</p>{slow && <div className="loading-progress" aria-label="Loading destination"/>}</>}
    {state === 'ready' && <>
      <label>Destination Program<select aria-label="Destination Program" value={programId} onChange={event => setProgramId(Number(event.target.value))}>{programs.filter(candidate => candidate.id === program.id || (program.eventId != null && candidate.eventId === program.eventId)).map(candidate => <option key={candidate.id} value={candidate.id}>{[candidate.title, candidate.date || 'Undated', candidate.startTime].filter(Boolean).join(' · ')}</option>)}</select></label>
      <label>Destination Item, block, or Footer role<select aria-label="Destination Item, block, or Footer role" value={targetKey} onChange={event => setTargetKey(event.target.value)}>{targets.map(item => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.label}</option>)}</select></label>
      {!targets.length && <p>This Program has no destination yet. Add an Item, block, or Footer role first.</p>}
      {target?.parts.length ? <div><p>Existing destination Parts will stay in place:</p><ul>{target.parts.map(existing => <li key={existing.id}>{participant(existing) || 'Blank participant'}{existing.extraInfo && ` — ${existing.extraInfo}`}</li>)}</ul></div> : <p>This destination has no Parts yet.</p>}
      <button type="button" disabled={dirty || working || busy || !targetKey} onClick={() => void run('move')}>{working ? slow ? 'Still moving or copying…' : 'Moving or copying…' : 'Move selected Part here'}</button>
      <button type="button" disabled={dirty || working || busy || !targetKey} onClick={() => void run('copy', 'without-participant')}>Copy without Participant</button>
      <button type="button" disabled={dirty || working || busy || !targetKey} onClick={() => void run('copy', 'everything')}>Copy everything</button>
    </>}
    {error && <div role="alert"><p>{error}</p><button type="button" disabled={working} onClick={() => { void reload(); setLoad(count => count + 1); }}>Reload Programs and destination</button></div>}
    {working && slow && <><p role="status">The saved Parts stay in place until the operation finishes.</p><div className="loading-progress" aria-label="Part operation in progress"/></>}
  </section>;
}
