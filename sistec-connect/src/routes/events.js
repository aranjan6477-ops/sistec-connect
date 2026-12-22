const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const newCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT e.*, u.name AS creator,
        (SELECT COUNT(*) FROM event_media m WHERE m.event_id=e.id) AS media_count
      FROM events e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', requireAuth, async (req, res, next) => {
  try {
    const { title, description, event_date } = req.body;
    if (!title) return res.status(400).json({ error: 'Give the event a title.' });
    let code = newCode();
    while (await db.get('SELECT 1 FROM events WHERE code=?', [code])) code = newCode();
    await db.run(
      'INSERT INTO events (code,title,description,event_date,created_by) VALUES (?,?,?,?,?)',
      [code, title, description || '', event_date || null, req.userId]
    );
    res.json({ code });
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
      'SELECT e.*, u.name AS creator FROM events e JOIN users u ON u.id=e.created_by WHERE e.code=?',
      [req.params.code.toUpperCase()]
    );
    if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
    const media = await db.all(`
      SELECT m.*, u.name, u.avatar FROM event_media m JOIN users u ON u.id=m.user_id
      WHERE m.event_id=? ORDER BY m.created_at DESC
    `, [ev.id]);
    res.json({ event: ev, media });
  } catch (err) { next(err); }
});

router.post('/:code/media', requireAuth, upload.array('files', 10), async (req, res, next) => {
  try {
    const ev = await db.get('SELECT * FROM events WHERE code=?', [req.params.code.toUpperCase()]);
    if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
    if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one photo or video.' });
    for (const f of req.files) {
      const fileUrl = await db.saveMedia(f);
      await db.run('INSERT INTO event_media (event_id,user_id,file,type) VALUES (?,?,?,?)', [ev.id, req.userId, fileUrl, mediaType(f)]);
    }
    res.json({ ok: true, count: req.files.length });
  } catch (err) { next(err); }
});

module.exports = router;
