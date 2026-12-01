import { validateContent, type ContentNode } from './content.js';
import { validateHeader, type Header, type HeaderErrors } from './programs.js';
import { validateParts, type DirectPart, type FooterRole } from './parts.js';

// Worst case: 600 Parts of ~3.7 KB plus 60000 characters of rundown text.
export const editorBodyLimit = '3mb';

export type EditorSave = { version: number; header: Header; nodes: ContentNode[]; parts: DirectPart[]; footer: FooterRole[] };
export type EditorValidation = { error: string; errors?: HeaderErrors } | null;

export function validateEditorSave(body: unknown): EditorValidation {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send the whole Program as an object.' };
  const value = body as Record<string, unknown>;
  if (Object.keys(value).some(key => !['version', 'header', 'nodes', 'parts', 'footer'].includes(key))) return { error: 'Only the Header, rundown, Parts and Footer roles can be changed.' };
  if (!value.header || typeof value.header !== 'object' || Array.isArray(value.header)) return { error: 'Send the Program Header as an object.' };
  const headerErrors = validateHeader({ ...(value.header as object), version: value.version }, true);
  if (Object.keys(headerErrors).length) return { error: 'Check the Header fields.', errors: headerErrors };
  const content = validateContent({ version: value.version, nodes: value.nodes });
  if (content) return { error: content };
  const parts = validateParts({ version: value.version, parts: value.parts, footer: value.footer }, value.nodes as ContentNode[]);
  return parts ? { error: parts } : null;
}
