const router = require('express').Router();
const crypto = require('crypto');
const fs = require('fs'), path = require('path');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const newCode = () => crypto.randomBytes(3).toString('hex').toUpperCase(); // e.g. A3F9C1

router.get('/', requireAuth, (req, res) =>
  res.json(db.prepare(`SELECT e.*, u.name AS creator,
    (SELECT COUNT(*) FROM event_media m WHERE m.event_id=e.id) AS media_count
    FROM events e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC`).all()));

router.post('/', requireAuth, (req, res) => {
  const { title, description, event_date } = req.body;
  if (!title) return res.status(400).json({ error: 'Give the event a title.' });
  let code = newCode();
  while (db.prepare('SELECT 1 FROM events WHERE code=?').get(code)) code = newCode();
  db.prepare('INSERT INTO events (code,title,description,event_date,created_by) VALUES (?,?,?,?,?)')
    .run(code, title, description || '', event_date || null, req.userId);
  res.json({ code });
});

router.delete('/media/:id', requireAuth, (req, res) => {
  const m = db.prepare('SELECT * FROM event_media WHERE id=? AND user_id=?').get(req.params.id, req.userId);
  if (!m) return res.status(404).json({ error: 'Media not found.' });
  fs.unlink(path.join(__dirname, '..', '..', m.file), () => {});
  db.prepare('DELETE FROM event_media WHERE id=?').run(m.id);
  res.json({ ok: true });
});

router.delete('/:code', requireAuth, (req, res) => {
  const ev = db.prepare('SELECT * FROM events WHERE code=? AND created_by=?').get(req.params.code.toUpperCase(), req.userId);
  if (!ev) return res.status(404).json({ error: 'Event not found or you are not the creator.' });
  const media = db.prepare('SELECT file FROM event_media WHERE event_id=?').all(ev.id);
  media.forEach(m => fs.unlink(path.join(__dirname, '..', '..', m.file), () => {}));
  db.prepare('DELETE FROM events WHERE id=?').run(ev.id);
  res.json({ ok: true });
});

router.get('/:code', requireAuth, (req, res) => {
  const ev = db.prepare(`SELECT e.*, u.name AS creator FROM events e JOIN users u ON u.id=e.created_by WHERE e.code=?`)
    .get(req.params.code.toUpperCase());
  if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
  const media = db.prepare(`SELECT m.*, u.name, u.avatar FROM event_media m JOIN users u ON u.id=m.user_id
    WHERE m.event_id=? ORDER BY m.created_at DESC`).all(ev.id);
  res.json({ event: ev, media });
});

// Uploading requires the event code, so only people who know it can add media
router.post('/:code/media', requireAuth, upload.array('files', 10), (req, res) => {
  const ev = db.prepare('SELECT * FROM events WHERE code=?').get(req.params.code.toUpperCase());
  if (!ev) return res.status(404).json({ error: 'No event found with this code.' });
  if (!req.files?.length) return res.status(400).json({ error: 'Choose at least one photo or video.' });
  const ins = db.prepare('INSERT INTO event_media (event_id,user_id,file,type) VALUES (?,?,?,?)');
  req.files.forEach((f) => ins.run(ev.id, req.userId, '/uploads/' + f.filename, mediaType(f)));
  res.json({ ok: true, count: req.files.length });
});

module.exports = router;
