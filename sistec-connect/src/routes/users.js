const router = require('express').Router();
const QRCode = require('qrcode');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const SAFE_COLS = 'id, name, enrollment, branch, year, bio, avatar, created_at';
const cutoff24h = () => new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ');

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const { q = '', branch = '', year = '' } = req.query;
    const search = `%${q.trim().toLowerCase()}%`;
    const rows = await db.all(`
      SELECT ${SAFE_COLS},
        (SELECT COUNT(*) FROM stories s WHERE s.user_id = users.id AND s.created_at > ?) AS active_stories,
        (SELECT COUNT(*) FROM events e WHERE e.created_by = users.id) AS events_created
      FROM users
      WHERE (LOWER(name) LIKE ? OR LOWER(enrollment) LIKE ? OR LOWER(bio) LIKE ?)
        AND (? = '' OR branch = ?)
        AND (? = '' OR year = ?)
      ORDER BY name ASC
    `, [cutoff24h(), search, search, search, branch, branch, year, year]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const user = await db.get(`SELECT ${SAFE_COLS} FROM users WHERE id = ?`, [Number(req.params.id)]);
    if (!user) return res.status(404).json({ error: 'Student not found.' });
    const stories = await db.all(`
      SELECT s.*, u.name, u.avatar, u.branch, u.year
      FROM stories s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = ? AND s.created_at > ?
      ORDER BY s.created_at DESC
    `, [user.id, cutoff24h()]);
    const events = await db.all(`
      SELECT e.*, u.name AS creator,
        (SELECT COUNT(*) FROM event_media m WHERE m.event_id = e.id) AS media_count
      FROM events e JOIN users u ON u.id = e.created_by
      WHERE e.created_by = ?
      ORDER BY e.created_at DESC
    `, [user.id]);
    res.json({ user, stories, events });
  } catch (err) { next(err); }
});

router.get('/:id/qr', requireAuth, async (req, res, next) => {
  try {
    const user = await db.get('SELECT id, name, enrollment FROM users WHERE id = ?', [Number(req.params.id)]);
    if (!user) return res.status(404).json({ error: 'Student not found.' });
    const origin = `${req.protocol}://${req.get('host')}`;
    const payload = `${origin}/#/student/${user.id}`;
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 320,
      margin: 2,
      color: { dark: '#0b4f58', light: '#ffffff' }
    });
    res.json({ qr: dataUrl, url: payload, enrollment: user.enrollment, name: user.name });
  } catch (err) { next(err); }
});

module.exports = router;
