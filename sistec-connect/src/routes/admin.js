const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

router.use(requireAuth, requireAdmin);

const cutoff24h = () => new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ');

router.get('/stats', async (req, res, next) => {
  try {
    const users = await db.get("SELECT COUNT(*) AS total, SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admins FROM users");
    const posts = await db.get('SELECT COUNT(*) AS total FROM posts');
    const stories = await db.get('SELECT COUNT(*) AS total, SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS active FROM stories', [cutoff24h()]);
    const events = await db.get('SELECT COUNT(*) AS total FROM events');
    const media = await db.get('SELECT COUNT(*) AS total FROM event_media');
    res.json({
      users: Number(users?.total || 0),
      admins: Number(users?.admins || 0),
      posts: Number(posts?.total || 0),
      stories: Number(stories?.total || 0),
      activeStories: Number(stories?.active || 0),
      events: Number(events?.total || 0),
      eventMedia: Number(media?.total || 0)
    });
  } catch (err) { next(err); }
});

router.get('/users', async (req, res, next) => {
  try {
    const q = `%${(req.query.q || '').trim().toLowerCase()}%`;
    const rows = await db.all(`
      SELECT id, name, enrollment, email, branch, year, bio, avatar, role, created_at
      FROM users
      WHERE LOWER(name) LIKE ? OR LOWER(enrollment) LIKE ? OR LOWER(email) LIKE ?
      ORDER BY created_at DESC
    `, [q, q, q]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.put('/users/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const cur = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    if (!cur) return res.status(404).json({ error: 'User not found.' });

    const { name, enrollment, email, branch, year, bio, role, password } = req.body;
    const nextRole = role === 'admin' || role === 'student' ? role : cur.role;
    const nextHash = password && password.length >= 6 ? bcrypt.hashSync(password, 10) : cur.password_hash;

    try {
      await db.run(
        'UPDATE users SET name=?, enrollment=?, email=?, branch=?, year=?, bio=?, role=?, password_hash=? WHERE id=?',
        [
          (name || cur.name).trim(),
          (enrollment || cur.enrollment).trim().toUpperCase(),
          (email || cur.email).trim().toLowerCase(),
          branch ?? cur.branch,
          year ?? cur.year,
          bio ?? cur.bio,
          nextRole,
          nextHash,
          id
        ]
      );
      const updated = await db.get('SELECT id, name, enrollment, email, branch, year, bio, avatar, role, created_at FROM users WHERE id=?', [id]);
      res.json(updated);
    } catch {
      res.status(409).json({ error: 'Email or enrollment number already belongs to another user.' });
    }
  } catch (err) { next(err); }
});

router.delete('/users/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (id === Number(req.userId)) return res.status(400).json({ error: 'You cannot delete your own admin account.' });
    const u = await db.get('SELECT avatar FROM users WHERE id=?', [id]);
    if (!u) return res.status(404).json({ error: 'User not found.' });
    await db.deleteMedia(u.avatar);
    await db.run('DELETE FROM users WHERE id=?', [id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/posts', async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT p.*, u.name, u.enrollment, u.branch,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count
      FROM posts p JOIN users u ON u.id = p.user_id
      ORDER BY p.created_at DESC
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

router.put('/posts/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const cur = await db.get('SELECT * FROM posts WHERE id=?', [id]);
    if (!cur) return res.status(404).json({ error: 'Post not found.' });
    const body = req.body.body !== undefined ? String(req.body.body).trim().slice(0, 600) : cur.body;
    const category = req.body.category || cur.category;
    await db.run('UPDATE posts SET category=?, body=? WHERE id=?', [category, body, id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/posts/:id', async (req, res, next) => {
  try {
    const p = await db.get('SELECT * FROM posts WHERE id=?', [Number(req.params.id)]);
    if (!p) return res.status(404).json({ error: 'Post not found.' });
    await db.deleteMedia(p.file);
    await db.run('DELETE FROM posts WHERE id=?', [p.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/stories', async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT s.*, u.name, u.enrollment, u.branch,
        (s.created_at > ?) AS is_active,
        (SELECT COUNT(*) FROM story_likes sl WHERE sl.story_id = s.id) AS like_count,
        (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comment_count
      FROM stories s JOIN users u ON u.id = s.user_id
      ORDER BY s.created_at DESC
    `, [cutoff24h()]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.put('/stories/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const cur = await db.get('SELECT * FROM stories WHERE id=?', [id]);
    if (!cur) return res.status(404).json({ error: 'Story not found.' });
    const caption = String(req.body.caption || '').slice(0, 200);
    await db.run('UPDATE stories SET caption=? WHERE id=?', [caption, id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/stories/:id', async (req, res, next) => {
  try {
    const s = await db.get('SELECT * FROM stories WHERE id=?', [Number(req.params.id)]);
    if (!s) return res.status(404).json({ error: 'Story not found.' });
    await db.deleteMedia(s.file);
    await db.run('DELETE FROM stories WHERE id=?', [s.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/events', async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT e.*, u.name AS creator, u.enrollment,
        (SELECT COUNT(*) FROM event_media m WHERE m.event_id = e.id) AS media_count
      FROM events e JOIN users u ON u.id = e.created_by
      ORDER BY e.created_at DESC
    `);
    res.json(rows);
  } catch (err) { next(err); }
});

router.put('/events/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const cur = await db.get('SELECT * FROM events WHERE id=?', [id]);
    if (!cur) return res.status(404).json({ error: 'Event not found.' });
    const { title, description, event_date, code } = req.body;
    try {
      await db.run(
        'UPDATE events SET title=?, description=?, event_date=?, code=? WHERE id=?',
        [(title || cur.title).trim(), description ?? cur.description, event_date ?? cur.event_date, (code || cur.code).trim().toUpperCase(), id]
      );
      res.json({ ok: true });
    } catch {
      res.status(409).json({ error: 'Event code already in use.' });
    }
  } catch (err) { next(err); }
});

router.delete('/events/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const ev = await db.get('SELECT * FROM events WHERE id=?', [id]);
    if (!ev) return res.status(404).json({ error: 'Event not found.' });
    const media = await db.all('SELECT file FROM event_media WHERE event_id=?', [id]);
    for (const m of media) await db.deleteMedia(m.file);
    await db.run('DELETE FROM events WHERE id=?', [id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/media/:id', async (req, res, next) => {
  try {
    const m = await db.get('SELECT * FROM event_media WHERE id=?', [Number(req.params.id)]);
    if (!m) return res.status(404).json({ error: 'Media not found.' });
    await db.deleteMedia(m.file);
    await db.run('DELETE FROM event_media WHERE id=?', [m.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
