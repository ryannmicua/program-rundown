import { useEffect, useState, type FormEvent } from 'react';

export type ParticipantDefinition = { id: number; role: string; name: string; honorific: string; position: string; organization: string; subtitle: string; programs: { id: number; title: string; status: string }[] };
type ParticipantFields = Omit<ParticipantDefinition, 'id' | 'programs'>;
const emptyParticipant: ParticipantFields = { role: '', name: '', honorific: '', position: '', organization: '', subtitle: '' };
const matches = (item: ParticipantDefinition, query: string) => `${item.name} ${item.role} ${item.organization}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
export const filterDefinitions = matches;

export type DefinitionsState = 'loading' | 'ready' | 'error' | 'offline';
export function useDefinitions() {
  const [definitions, setDefinitions] = useState<ParticipantDefinition[]>([]);
  const [state, setState] = useState<DefinitionsState>('loading');
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    setState('loading'); setError(''); setSlow(false);
    const slowTimer = window.setTimeout(() => setSlow(true), 1800);
    try {
      const response = await fetch('/api/participants');
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.participants)) throw Error(response.status === 401 ? 'Your session ended. Sign in again to load saved Participants.' : response.status === 403 ? 'This account cannot view saved Participants. Sign in with the configured coordinator account.' : 'Could not load saved Participants. Try again.');
      setDefinitions(data.participants); setState('ready');
    } catch (failure) { setState(window.navigator.onLine ? 'error' : 'offline'); setError(failure instanceof Error ? failure.message : 'Could not load Participants.'); }
    finally { window.clearTimeout(slowTimer); setSlow(false); }
  }
  useEffect(() => { void load(); }, []);
  return { definitions, setDefinitions, state, slow, error, load };
}

// Saved Participants are shared across Programs, so they save on their own, immediately,
// rather than waiting for the Program's Save.
export function ParticipantPanel({ programId, definitions, setDefinitions, state, slow, error, load, onDefinitionSaved, onDefinitionDeleted, onClose }: {
  programId: number; definitions: ParticipantDefinition[]; setDefinitions: (update: (current: ParticipantDefinition[]) => ParticipantDefinition[]) => void; state: DefinitionsState; slow: boolean; error: string; load(): Promise<void>;
  onDefinitionSaved(definition: ParticipantDefinition): void; onDefinitionDeleted(id: number): void; onClose(): void;
}) {
  const draftKey = `program-rundown:participant-draft:${programId}`;
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<ParticipantFields>(() => { try { return JSON.parse(window.sessionStorage.getItem(draftKey) || 'null')?.fields || emptyParticipant; } catch { return emptyParticipant; } });
  const [editing, setEditing] = useState<number | undefined>(() => { try { return JSON.parse(window.sessionStorage.getItem(draftKey) || 'null')?.id; } catch { return undefined; } });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  useEffect(() => { try { if (Object.values(draft).some(Boolean)) window.sessionStorage.setItem(draftKey, JSON.stringify({ id: editing, fields: draft })); else window.sessionStorage.removeItem(draftKey); } catch { /* keep the form available in this page */ } }, [draft, editing, draftKey]);
  function begin(definition: ParticipantDefinition) { setEditing(definition.id); setDraft({ role: definition.role, name: definition.name, honorific: definition.honorific, position: definition.position, organization: definition.organization, subtitle: definition.subtitle }); setFormError(''); setMessage(''); }
  function reset() { setEditing(undefined); setDraft(emptyParticipant); setFormError(''); try { window.sessionStorage.removeItem(draftKey); } catch { /* the form is already cleared */ } }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFormError(''); setMessage('');
    try {
      const response = await fetch(editing ? `/api/participants/${editing}` : '/api/participants', { method: editing ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) });
      const data = await response.json();
      if (!response.ok) { setFormError(response.status === 401 ? 'Your session ended. Your Participant details are kept on this page. Sign in again, then review and save them.' : response.status === 403 && data.code !== 'participant-not-owner' ? 'This account cannot manage Participant definitions. Sign out and use the configured coordinator account.' : data.error || 'Could not save this Participant.'); return; }
      const saved = data.participant as ParticipantDefinition;
      setDefinitions(current => editing ? current.map(item => item.id === saved.id ? saved : item) : [...current, saved].sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name)));
      if (editing) onDefinitionSaved(saved);
      setMessage(editing ? 'Participant saved. Its references now show the updated definition.' : 'Participant created. Select it on any Item, block, or Footer entry.'); reset();
    } catch { setFormError(window.navigator.onLine ? 'Could not connect. Your Participant details are kept. Try again.' : 'You are offline. Your Participant details are kept. Reconnect, then try again.'); }
    finally { setBusy(false); }
  }
  async function remove(definition: ParticipantDefinition) {
    setFormError(''); setMessage('');
    try {
      const response = await fetch(`/api/participants/${definition.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!response.ok) { const data = await response.json(); setFormError(data.error || 'Could not delete this Participant.'); return; }
      setDefinitions(current => current.filter(item => item.id !== definition.id));
      onDefinitionDeleted(definition.id);
      if (editing === definition.id) reset();
      setMessage('Participant deleted. Its entries are now blank; save the Program to confirm those changes.');
    } catch { setFormError(window.navigator.onLine ? 'Could not connect. Try deleting the Participant again.' : 'You are offline. Reconnect, then try again.'); }
  }
  const roleError = formError.startsWith('Enter a role');
  const visible = definitions.filter(item => matches(item, query));
  const field = (key: keyof ParticipantFields, label: string, aria: string, required = false) => <label>{label}<input aria-label={aria} required={required} maxLength={200} value={draft[key]} onChange={event => { setDraft(current => ({ ...current, [key]: event.target.value })); if (key === 'role') setFormError(''); }}/></label>;
  return <aside className="participant-panel participant-manager" aria-label="Participant definitions">
    <div className="panel-heading"><h3>Saved Participants</h3><button type="button" onClick={onClose}>Close</button></div>
    <p>Define a person once, then reuse the saved definition by name or role. Similar names remain separate until you choose a definition. These save on their own, not with the Program's Save.</p>
    {state === 'loading' && <p role="status">{slow ? 'Still loading saved Participants… You can keep editing Parts.' : 'Loading saved Participants…'}</p>}
    {(state === 'error' || state === 'offline') && <div role="alert"><p>{state === 'offline' ? 'You are offline. Reconnect to manage saved Participants.' : error || 'Could not load saved Participants.'}</p><button type="button" onClick={() => void load()}>Try loading Participants again</button></div>}
    {message && <p role="status">{message}</p>}{formError && <p role="alert">{formError}</p>}
    <form onSubmit={event => void submit(event)}>
      <h4>{editing ? 'Edit Participant definition' : 'Add a Participant definition'}</h4>
      <label>Role<input aria-label="Definition role" required maxLength={200} value={draft.role} aria-invalid={roleError} aria-describedby={roleError ? 'participant-role-error' : undefined} onChange={event => { setDraft(current => ({ ...current, role: event.target.value })); setFormError(''); }}/>{roleError && <span className="field-error" id="participant-role-error">{formError}</span>}</label>
      {field('name', 'Name (optional)', 'Definition name')}
      {field('honorific', 'Honorific (optional)', 'Honorific')}
      {field('position', 'Position (optional)', 'Position')}
      {field('organization', 'Organization (optional)', 'Organization')}
      {field('subtitle', 'Participant subtitle (optional)', 'Participant subtitle')}
      {editing && <div><p>This change will update references in these Programs:</p><ul>{(definitions.find(item => item.id === editing)?.programs || []).length ? definitions.find(item => item.id === editing)!.programs.map(program => <li key={program.id}>{program.title} ({program.status})</li>) : <li>No saved Program references yet.</li>}</ul></div>}
      <button type="submit" disabled={busy}>{busy ? 'Saving Participant…' : editing ? 'Save Participant changes' : 'Add saved Participant'}</button>
      {editing && <button type="button" disabled={busy} onClick={reset}>Cancel editing</button>}
      {formError.startsWith('Your session ended') && <> <a href="/signin" target="_blank" rel="noreferrer">Open sign-in in another tab</a></>}
    </form>
    <label>Search saved Participants<input aria-label="Search saved Participants" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by name or role"/></label>
    {state === 'ready' && !definitions.length && <p>No saved Participants yet. Add a definition above to reuse it in this Program.</p>}
    {state === 'ready' && definitions.length > 0 && !visible.length && <p>No saved Participants match “{query}”. Try another name or role, clear the search, or add a new definition above.</p>}
    <ul>{visible.map(definition => <li key={definition.id}><strong>{definition.role}</strong>{definition.name && <> — {definition.honorific && `${definition.honorific} `}{definition.name}</>}{(definition.position || definition.organization || definition.subtitle) && <small> {[definition.position, definition.organization, definition.subtitle].filter(Boolean).join(', ')}</small>}<span> {definition.programs.length ? `Used in ${definition.programs.map(program => program.title).join(', ')}` : 'Not used in a saved Program yet.'}</span> <button type="button" onClick={() => begin(definition)}>Edit</button> <button type="button" onClick={() => void remove(definition)}>Delete</button></li>)}</ul>
  </aside>;
}
