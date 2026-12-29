const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const newCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

function hasEventAccess(req, ev) {
  if (!ev.password_hash) return true;
  if (Number(ev.created_by) === Number(req.userId)) return true;
  const token = req.headers['x-event-token'];
  if (!token) return false;
  try {
    const payload = jwt.verify(String(token), SECRET);
    return payload.eventCode === ev.code;
  } catch {
    return false;
  }
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT e.id, e.code, e.title, e.description, e.event_date, e.created_by, e.created_at,
        CASE WHEN e.password_hash IS NOT NULL THEN 1 ELSE 0 END AS is_locked,
        u.name AS creator,
        (SELECT COUNT(*) FROM event_media m WHERE m.event_id=e.id) AS media_count
      FROM events e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', requireAuth, async (req, res, next) => {
  try {
    const { title, description, event_date, password } = req.body;
    if (!title) return res.status(400).json({ error: 'Give the event a title.' });
    const pw = (password || '').trim();
    if (pw && pw.length < 4) return res.status(400).json({ error: 'Event password must be at least 4 characters.' });
    const pwHash = pw ? bcrypt.hashSync(pw, 10) : null;

    let code = newCode();
    while (await db.get('SELECT 1 FROM events WHERE code=?', [code])) code = newCode();
    await db.run(
      'INSERT INTO events (code,title,description,event_date,password_hash,created_by) VALUES (?,?,?,?,?,?)',
      [code, title.trim(), description || '', event_date || null, pwHash, req.userId]
    );
    res.json({ code, locked: Boolean(pwHash) });
  } catch (err) { next(err); }
});

router.post('/:code/unlock', requireAuth, async (req, res, next) => {
  try {
    const ev = await db.get('SELECT id, code, title, password_hash FROM events WHERE code=?', [req.params.code.toUpperCase()]);
    if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
    if (!ev.password_hash) {
      return res.json({ unlocked: true, eventToken: jwt.sign({ eventCode: ev.code }, SECRET, { expiresIn: '7d' }) });
    }
    const { password = '' } = req.body;
    if (!bcrypt.compareSync(String(password), ev.password_hash)) {
      return res.status(403).json({ error: 'Incorrect event password.' });
    }
    const eventToken = jwt.sign({ eventCode: ev.code }, SECRET, { expiresIn: '7d' });
    res.json({ unlocked: true, eventToken });
  } catch (err) { next(err); }
});

router.put('/:code/lock', requireAuth, async (req, res, next) => {
  try {
    const ev = await db.get('SELECT * FROM events WHERE code=? AND created_by=?', [req.params.code.toUpperCase(), req.userId]);
    if (!ev) return res.status(404).json({ error: 'Event not found or you are not the creator.' });
    const pw = (req.body.password || '').trim();
    if (pw && pw.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters.' });
    const pwHash = pw ? bcrypt.hashSync(pw, 10) : null;
    await db.run('UPDATE events SET password_hash=? WHERE id=?', [pwHash, ev.id]);
    res.json({ ok: true, locked: Boolean(pwHash) });
  } catch (err) { next(err); }
});

router.delete('/media/:id', requireAuth, async (req, res, next) => {
  try {
    const m = await db.get('SELECT * FROM event_media WHERE id=? AND user_id=?', [Number(req.params.id), req.userId]);
    if (!m) return res.status(404).json({ error: 'Media not found.' });
    await db.deleteMedia(m.file);
    await db.run('DELETE FROM event_media WHERE id=?', [m.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/:code', requireAuth, async (req, res, next) => {
  try {
    const ev = await db.get('SELECT * FROM events WHERE code=? AND created_by=?', [req.params.code.toUpperCase(), req.userId]);
    if (!ev) return res.status(404).json({ error: 'Event not found or you are not the creator.' });
    const media = await db.all('SELECT file FROM event_media WHERE event_id=?', [ev.id]);
    for (const m of media) await db.deleteMedia(m.file);
    await db.run('DELETE FROM events WHERE id=?', [ev.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/:code', requireAuth, async (req, res, next) => {
  try {
    const ev = await db.get(
      `SELECT e.id, e.code, e.title, e.description, e.event_date, e.password_hash, e.created_by, e.created_at,
        u.name AS creator
       FROM events e JOIN users u ON u.id=e.created_by WHERE e.code=?`,
      [req.params.code.toUpperCase()]
    );
    if (!ev) return res.status(404).json({ error: 'No event found with this code.' });

    const isLocked = Boolean(ev.password_hash);
    if (!hasEventAccess(req, ev)) {
      return res.status(403).json({
        error: 'This event is locked. Enter the event password to view and upload.',
        locked: true,
        code: ev.code,
        title: ev.title,
        creator: ev.creator
      });
    }

    const media = await db.all(`
      SELECT m.*, u.name, u.avatar FROM event_media m JOIN users u ON u.id=m.user_id
      WHERE m.event_id=? ORDER BY m.created_at DESC
    `, [ev.id]);

    const { password_hash, ...safeEvent } = ev;
    res.json({ event: { ...safeEvent, is_locked: isLocked }, media });
  } catch (err) { next(err); }
});

router.post('/:code/media', requireAuth, upload.array('files', 10), async (req, res, next) => {
  try {
    const ev = await db.get('SELECT * FROM events WHERE code=?', [req.params.code.toUpperCase()]);
    if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
    if (!hasEventAccess(req, ev)) {
      return res.status(403).json({ error: 'This event is locked. Unlock it first.', locked: true });
    }
    if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one photo or video.' });
    for (const f of req.files) {
      const fileUrl = await db.saveMedia(f);
      await db.run('INSERT INTO event_media (event_id,user_id,file,type) VALUES (?,?,?,?)', [ev.id, req.userId, fileUrl, mediaType(f)]);
    }
    res.json({ ok: true, count: req.files.length });
  } catch (err) { next(err); }
});

module.exports = router;
