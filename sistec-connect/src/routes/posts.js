const router = require('express').Router();
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const CATEGORIES = new Set(['General', 'Club', 'Hackathon', 'Placement', 'Lost & Found']);

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const cat = req.query.category || '';
    const rows = await db.all(`
      SELECT p.*, u.name, u.avatar, u.branch, u.year, u.enrollment,
        (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS like_count,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
      FROM posts p JOIN users u ON u.id = p.user_id
      WHERE (? = '' OR p.category = ?)
      ORDER BY p.created_at DESC
      LIMIT 60
    `, [req.userId, cat, cat]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    const body = (req.body.body || '').trim().slice(0, 600);
    const category = CATEGORIES.has(req.body.category) ? req.body.category : 'General';
    if (!body && !req.file) return res.status(400).json({ error: 'Write something or attach a photo.' });
    const file = req.file ? await db.saveMedia(req.file) : null;
    const type = req.file ? mediaType(req.file) : null;
    const info = await db.run('INSERT INTO posts (user_id, category, body, file, type) VALUES (?,?,?,?,?)', [req.userId, category, body, file, type]);
    const post = await db.get(`
      SELECT p.*, u.name, u.avatar, u.branch, u.year, u.enrollment,
        0 AS like_count, 0 AS liked_by_me
      FROM posts p JOIN users u ON u.id = p.user_id
      WHERE p.id = ?
    `, [info.lastInsertRowid]);
    res.json(post);
  } catch (err) { next(err); }
});

router.post('/:id/like', requireAuth, async (req, res, next) => {
  try {
    const postId = Number(req.params.id);
    const exists = await db.get('SELECT 1 FROM posts WHERE id=?', [postId]);
    if (!exists) return res.status(404).json({ error: 'Post not found.' });
    const has = await db.get('SELECT 1 FROM post_likes WHERE post_id=? AND user_id=?', [postId, req.userId]);
    if (has) {
      await db.run('DELETE FROM post_likes WHERE post_id=? AND user_id=?', [postId, req.userId]);
    } else {
      await db.run('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)', [postId, req.userId]);
    }
    const row = await db.get('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id=?', [postId]);
    res.json({ liked: !has, count: Number(row?.cnt || 0) });
  } catch (err) { next(err); }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const p = await db.get('SELECT * FROM posts WHERE id=? AND user_id=?', [Number(req.params.id), req.userId]);
    if (!p) return res.status(404).json({ error: 'Post not found.' });
    await db.deleteMedia(p.file);
    await db.run('DELETE FROM posts WHERE id=?', [p.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
