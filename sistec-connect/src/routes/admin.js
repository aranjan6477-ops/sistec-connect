const router = require('express').Router();
const bcrypt = require('bcryptjs');
const fs = require('fs'), path = require('path');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

router.use(requireAuth, requireAdmin);

const unlinkUpload = (fileUrl) => {
  if (fileUrl) fs.unlink(path.join(__dirname, '..', '..', fileUrl), () => {});
};

/* ---------- Overview Stats ---------- */
router.get('/stats', (req, res) => {
  const users = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admins FROM users").get();
  const posts = db.prepare('SELECT COUNT(*) AS total FROM posts').get();
  const stories = db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN created_at > datetime('now','-1 day') THEN 1 ELSE 0 END) AS active FROM stories`).get();
  const events = db.prepare('SELECT COUNT(*) AS total FROM events').get();
  const media = db.prepare('SELECT COUNT(*) AS total FROM event_media').get();
  res.json({
    users: users.total || 0,
    admins: users.admins || 0,
    posts: posts.total || 0,
    stories: stories.total || 0,
    activeStories: stories.active || 0,
    events: events.total || 0,
    eventMedia: media.total || 0
  });
});

/* ---------- Users ---------- */
router.get('/users', (req, res) => {
  const q = `%${(req.query.q || '').trim().toLowerCase()}%`;
  const rows = db.prepare(`
    SELECT id, name, enrollment, email, branch, year, bio, avatar, role, created_at
    FROM users
    WHERE LOWER(name) LIKE ? OR LOWER(enrollment) LIKE ? OR LOWER(email) LIKE ?
    ORDER BY created_at DESC
  `).all(q, q, q);
  res.json(rows);
});

router.put('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!cur) return res.status(404).json({ error: 'User not found.' });

  const { name, enrollment, email, branch, year, bio, role, password } = req.body;
  const nextRole = role === 'admin' || role === 'student' ? role : cur.role;
  const nextHash = password && password.length >= 6 ? bcrypt.hashSync(password, 10) : cur.password_hash;

  try {
    db.prepare(`
      UPDATE users SET name=?, enrollment=?, email=?, branch=?, year=?, bio=?, role=?, password_hash=? WHERE id=?
    `).run(
      (name || cur.name).trim(),
      (enrollment || cur.enrollment).trim().toUpperCase(),
      (email || cur.email).trim().toLowerCase(),
      branch ?? cur.branch,
      year ?? cur.year,
      bio ?? cur.bio,
      nextRole,
      nextHash,
      id
    );
    const updated = db.prepare('SELECT id, name, enrollment, email, branch, year, bio, avatar, role, created_at FROM users WHERE id=?').get(id);
    res.json(updated);
  } catch {
    res.status(409).json({ error: 'Email or enrollment number already belongs to another user.' });
  }
});

router.delete('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  if (id === Number(req.userId)) return res.status(400).json({ error: 'You cannot delete your own admin account.' });
  const u = db.prepare('SELECT avatar FROM users WHERE id=?').get(id);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  unlinkUpload(u.avatar);
  db.prepare('DELETE FROM users WHERE id=?').run(id);
  res.json({ ok: true });
});

/* ---------- Posts ---------- */
router.get('/posts', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, u.name, u.enrollment, u.branch,
      (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count
    FROM posts p JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at DESC
  `).all();
  res.json(rows);
});

router.put('/posts/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM posts WHERE id=?').get(id);
  if (!cur) return res.status(404).json({ error: 'Post not found.' });
  const body = req.body.body !== undefined ? String(req.body.body).trim().slice(0, 600) : cur.body;
  const category = req.body.category || cur.category;
  db.prepare('UPDATE posts SET category=?, body=? WHERE id=?').run(category, body, id);
  res.json({ ok: true });
});

router.delete('/posts/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(Number(req.params.id));
  if (!p) return res.status(404).json({ error: 'Post not found.' });
  unlinkUpload(p.file);
  db.prepare('DELETE FROM posts WHERE id=?').run(p.id);
  res.json({ ok: true });
});

/* ---------- Stories ---------- */
router.get('/stories', (req, res) => {
  const rows = db.prepare(`
    SELECT s.*, u.name, u.enrollment, u.branch,
      (s.created_at > datetime('now','-1 day')) AS is_active,
      (SELECT COUNT(*) FROM story_likes sl WHERE sl.story_id = s.id) AS like_count,
      (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comment_count
    FROM stories s JOIN users u ON u.id = s.user_id
    ORDER BY s.created_at DESC
  `).all();
  res.json(rows);
});

router.put('/stories/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM stories WHERE id=?').get(id);
  if (!cur) return res.status(404).json({ error: 'Story not found.' });
  const caption = String(req.body.caption || '').slice(0, 200);
  db.prepare('UPDATE stories SET caption=? WHERE id=?').run(caption, id);
  res.json({ ok: true });
});

router.delete('/stories/:id', (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id=?').get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'Story not found.' });
  unlinkUpload(s.file);
  db.prepare('DELETE FROM stories WHERE id=?').run(s.id);
  res.json({ ok: true });
});

/* ---------- Events & Media ---------- */
router.get('/events', (req, res) => {
  const rows = db.prepare(`
    SELECT e.*, u.name AS creator, u.enrollment,
      (SELECT COUNT(*) FROM event_media m WHERE m.event_id = e.id) AS media_count
    FROM events e JOIN users u ON u.id = e.created_by
    ORDER BY e.created_at DESC
  `).all();
  res.json(rows);
});

router.put('/events/:id', (req, res) => {
  const id = Number(req.params.id);
  const cur = db.prepare('SELECT * FROM events WHERE id=?').get(id);
  if (!cur) return res.status(404).json({ error: 'Event not found.' });
  const { title, description, event_date, code } = req.body;
  try {
    db.prepare('UPDATE events SET title=?, description=?, event_date=?, code=? WHERE id=?')
      .run(
        (title || cur.title).trim(),
        description ?? cur.description,
        event_date ?? cur.event_date,
        (code || cur.code).trim().toUpperCase(),
        id
      );
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'Event code already in use.' });
  }
});

router.delete('/events/:id', (req, res) => {
  const id = Number(req.params.id);
  const ev = db.prepare('SELECT * FROM events WHERE id=?').get(id);
  if (!ev) return res.status(404).json({ error: 'Event not found.' });
  const media = db.prepare('SELECT file FROM event_media WHERE event_id=?').all(id);
  media.forEach(m => unlinkUpload(m.file));
  db.prepare('DELETE FROM events WHERE id=?').run(id);
  res.json({ ok: true });
});

router.delete('/media/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM event_media WHERE id=?').get(Number(req.params.id));
  if (!m) return res.status(404).json({ error: 'Media not found.' });
  unlinkUpload(m.file);
  db.prepare('DELETE FROM event_media WHERE id=?').run(m.id);
  res.json({ ok: true });
});

module.exports = router;
