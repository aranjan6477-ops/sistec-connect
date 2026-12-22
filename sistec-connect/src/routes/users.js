const router = require('express').Router();
const QRCode = require('qrcode');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const SAFE_COLS = 'id, name, enrollment, branch, year, bio, avatar, created_at';

router.get('/', requireAuth, (req, res) => {
  const { q = '', branch = '', year = '' } = req.query;
  const search = `%${q.trim().toLowerCase()}%`;
  const rows = db.prepare(`
    SELECT ${SAFE_COLS},
      (SELECT COUNT(*) FROM stories s WHERE s.user_id = users.id AND s.created_at > datetime('now','-1 day')) AS active_stories,
      (SELECT COUNT(*) FROM events e WHERE e.created_by = users.id) AS events_created
    FROM users
    WHERE (LOWER(name) LIKE ? OR LOWER(enrollment) LIKE ? OR LOWER(bio) LIKE ?)
      AND (? = '' OR branch = ?)
      AND (? = '' OR year = ?)
    ORDER BY name ASC
  `).all(search, search, search, branch, branch, year, year);
  res.json(rows);
});

router.get('/:id', requireAuth, (req, res) => {
  const user = db.prepare(`SELECT ${SAFE_COLS} FROM users WHERE id = ?`).get(req.params.id);
  if (!user) return res.status(404).json({ error: 'Student not found.' });
  const stories = db.prepare(`
    SELECT s.*, u.name, u.avatar, u.branch, u.year
    FROM stories s JOIN users u ON u.id = s.user_id
    WHERE s.user_id = ? AND s.created_at > datetime('now','-1 day')
    ORDER BY s.created_at DESC
  `).all(user.id);
  const events = db.prepare(`
    SELECT e.*, u.name AS creator,
      (SELECT COUNT(*) FROM event_media m WHERE m.event_id = e.id) AS media_count
    FROM events e JOIN users u ON u.id = e.created_by
    WHERE e.created_by = ?
    ORDER BY e.created_at DESC
  `).all(user.id);
  res.json({ user, stories, events });
});

router.get('/:id/qr', requireAuth, async (req, res, next) => {
  try {
    const user = db.prepare(`SELECT id, name, enrollment FROM users WHERE id = ?`).get(req.params.id);
    if (!user) return res.status(404).json({ error: 'Student not found.' });
    const origin = `${req.protocol}://${req.get('host')}`;
    const payload = `${origin}/#/student/${user.id}`;
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 320,
      margin: 2,
      color: { dark: '#0b4f58', light: '#ffffff' }
    });
    res.json({ qr: dataUrl, url: payload, enrollment: user.enrollment, name: user.name });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
