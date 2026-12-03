import seed from '../data/catalog.json' with { type: 'json' };

export async function getState(db) {
  const saved = await db.prepare('SELECT * FROM tracker_state WHERE id = 1').first();
  if (!saved) return { revision: 0, catalog: seed, candidates: [], ok: true, attemptedAt: null };
  return { revision: saved.revision, catalog: JSON.parse(saved.snapshot), candidates: JSON.parse(saved.candidates),
    ok: Boolean(saved.refresh_ok), attemptedAt: saved.last_attempt };
}

export function fallbackState() {
  return { catalog: { ...seed, refreshFailed: true }, ok: false };
}

export async function saveState(db, fromRevision, next) {
  // An older verification must never overwrite a concurrent editorial approval or fresher refresh.
  const result = await db.prepare(`
    INSERT INTO tracker_state (id, revision, snapshot, candidates, last_attempt, refresh_ok)
    VALUES (1, 1, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET revision=tracker_state.revision+1, snapshot=excluded.snapshot,
    candidates=excluded.candidates, last_attempt=excluded.last_attempt, refresh_ok=excluded.refresh_ok
    WHERE tracker_state.revision=?`).bind(JSON.stringify(next.catalog), JSON.stringify(next.candidates),
      next.attemptedAt, next.ok ? 1 : 0, fromRevision).run();
  return result.meta.changes === 1;
}
