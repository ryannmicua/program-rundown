import { Router, type RequestHandler } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { headerValues, type Program } from '../domain/programs.js';
import { validateEditorSave, type EditorSave } from '../domain/editor.js';
import { participantAccessSql, programAccessSql } from '../domain/access.js';
import { readContent, writeContent } from './content.js';
import { readParts, writeParts } from './parts.js';

const columns = `id, title, subtitle, date, start_time AS startTime, end_time AS endTime, event_id AS eventId,
  CASE WHEN EXISTS (SELECT 1 FROM program_publications pub WHERE pub.program_id = programs.id) THEN 'Published' ELSE 'Draft' END AS status, version`;

// One request writes the Header, rundown, Parts and Footer roles under one version check, so a
// coordinator's single Save never leaves the Program half-updated.
export function editorRoutes(db: DatabaseSync, coordinator: RequestHandler) {
  const router = Router();
  router.use('/api/programs/:id/editor', coordinator);
  const find = (id: number, owner: number) => db.prepare(`SELECT ${columns} FROM programs WHERE id = ? AND ${programAccessSql()}`).get(id, owner, owner) as Program | undefined;
  router.put('/api/programs/:id/editor', (req, res) => {
    const userId = res.locals.user.id;
    const id = Number(req.params.id);
    const previous = Number.isSafeInteger(id) && id > 0 ? find(id, userId) : undefined;
    if (!previous) return res.status(404).json({ error: 'Program not found.' });
    const invalid = validateEditorSave(req.body);
    if (invalid) return res.status(400).json(invalid);
    const save = req.body as EditorSave;
    const header = headerValues(save.header, previous);
    db.exec('BEGIN IMMEDIATE');
    try {
      const unavailable = save.parts.some(part => part.kind === 'reference' && !db.prepare(`SELECT 1 FROM participants WHERE id = ? AND ${participantAccessSql()}`).get(Number(part.participantId), userId, userId, userId));
      if (unavailable) { db.exec('ROLLBACK'); return res.status(400).json({ error: 'Choose a Participant you can manage.' }); }
      const result = db.prepare(`UPDATE programs SET title = ?, subtitle = ?, date = ?, start_time = ?, end_time = ?, version = version + 1 WHERE id = ? AND ${programAccessSql()} AND version = ?`).run(header.title, header.subtitle, header.date, header.startTime, header.endTime, id, userId, userId, save.version);
      if (!result.changes) { db.exec('ROLLBACK'); return res.status(409).json({ error: 'This Program changed since you opened it. Your entries are kept. Reload the saved Program, then review and reapply them.' }); }
      writeContent(db, id, save.nodes);
      writeParts(db, id, save.parts, save.footer);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    res.json({ program: find(id, userId), nodes: readContent(db, id), ...readParts(db, id) });
  });
  return router;
}
