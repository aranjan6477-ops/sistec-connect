const router = require('express').Router();
const fs = require('fs'), path = require('path');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const CATEGORIES = new Set(['General', 'Club', 'Hackathon', 'Placement', 'Lost & Found']);

router.get('/', requireAuth, (req, res) => {
  const cat = req.query.category || '';
  const rows = db.prepare(`
    SELECT p.*, u.name, u.avatar, u.branch, u.year, u.enrollment,
      (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count,
      EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
    FROM posts p JOIN users u ON u.id = p.user_id
    WHERE (? = '' OR p.category = ?)
    ORDER BY p.created_at DESC
    LIMIT 60
  `).all(req.userId, cat, cat);
  res.json(rows);
});

router.post('/', requireAuth, upload.single('file'), (req, res) => {
  const body = (req.body.body || '').trim().slice(0, 600);
  const category = CATEGORIES.has(req.body.category) ? req.body.category : 'General';
  if (!body && !req.file) return res.status(400).json({ error: 'Write something or attach a photo.' });
  const file = req.file ? '/uploads/' + req.file.filename : null;
  const type = req.file ? mediaType(req.file) : null;
  const info = db.prepare('INSERT INTO posts (user_id, category, body, file, type) VALUES (?,?,?,?,?)')
    .run(req.userId, category, body, file, type);
  const post = db.prepare(`
    SELECT p.*, u.name, u.avatar, u.branch, u.year, u.enrollment,
      0 AS like_count, 0 AS liked_by_me
    FROM posts p JOIN users u ON u.id = p.user_id
    WHERE p.id = ?
  `).get(Number(info.lastInsertRowid));
  res.json(post);
});

router.post('/:id/like', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const exists = db.prepare('SELECT 1 FROM posts WHERE id=?').get(postId);
  if (!exists) return res.status(404).json({ error: 'Post not found.' });
  const has = db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?').get(postId, req.userId);
  if (has) {
    db.prepare('DELETE FROM post_likes WHERE post_id=? AND user_id=?').run(postId, req.userId);
  } else {
    db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)').run(postId, req.userId);
  }
  const { cnt } = db.prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id=?').get(postId);
  res.json({ liked: !has, count: cnt });
});

router.delete('/:id', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=? AND user_id=?').get(req.params.id, req.userId);
  if (!p) return res.status(404).json({ error: 'Post not found.' });
  if (p.file) fs.unlink(path.join(__dirname, '..', '..', p.file), () => {});
  db.prepare('DELETE FROM posts WHERE id=?').run(p.id);
  res.json({ ok: true });
});

module.exports = router;
