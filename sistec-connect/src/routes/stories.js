const router = require('express').Router();
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

const cutoff24h = () => new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ');

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT s.*, u.name, u.avatar, u.branch, u.year,
        (SELECT COUNT(*) FROM story_likes sl WHERE sl.story_id = s.id) AS like_count,
        (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comment_count,
        EXISTS(SELECT 1 FROM story_likes sl WHERE sl.story_id = s.id AND sl.user_id = ?) AS liked_by_me
      FROM stories s JOIN users u ON u.id = s.user_id
      WHERE s.created_at > ?
      ORDER BY s.created_at DESC
    `, [req.userId, cutoff24h()]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a photo or video to post.' });
    const fileUrl = await db.saveMedia(req.file);
    await db.run(
      'INSERT INTO stories (user_id, file, type, caption) VALUES (?,?,?,?)',
      [req.userId, fileUrl, mediaType(req.file), (req.body.caption || '').slice(0, 200)]
    );
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/:id/like', requireAuth, async (req, res, next) => {
  try {
    const storyId = Number(req.params.id);
    const exists = await db.get('SELECT 1 FROM stories WHERE id=?', [storyId]);
    if (!exists) return res.status(404).json({ error: 'Story not found.' });
    const has = await db.get('SELECT 1 FROM story_likes WHERE story_id=? AND user_id=?', [storyId, req.userId]);
    if (has) {
      await db.run('DELETE FROM story_likes WHERE story_id=? AND user_id=?', [storyId, req.userId]);
    } else {
      await db.run('INSERT INTO story_likes (story_id, user_id) VALUES (?,?)', [storyId, req.userId]);
    }
    const row = await db.get('SELECT COUNT(*) AS cnt FROM story_likes WHERE story_id=?', [storyId]);
    res.json({ liked: !has, count: Number(row?.cnt || 0) });
  } catch (err) { next(err); }
});

router.get('/:id/comments', requireAuth, async (req, res, next) => {
  try {
    const rows = await db.all(`
      SELECT c.*, u.name, u.avatar, u.branch
      FROM story_comments c JOIN users u ON u.id = c.user_id
      WHERE c.story_id = ?
      ORDER BY c.created_at ASC
    `, [Number(req.params.id)]);
    res.json(rows);
  } catch (err) { next(err); }
});

router.post('/:id/comments', requireAuth, async (req, res, next) => {
  try {
    const storyId = Number(req.params.id);
    const body = (req.body.body || '').trim().slice(0, 300);
    if (!body) return res.status(400).json({ error: 'Comment cannot be empty.' });
    const exists = await db.get('SELECT 1 FROM stories WHERE id=?', [storyId]);
    if (!exists) return res.status(404).json({ error: 'Story not found.' });
    const info = await db.run('INSERT INTO story_comments (story_id, user_id, body) VALUES (?,?,?)', [storyId, req.userId, body]);
    const comment = await db.get(`
      SELECT c.*, u.name, u.avatar, u.branch
      FROM story_comments c JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `, [info.lastInsertRowid]);
    res.json(comment);
  } catch (err) { next(err); }
});

router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const s = await db.get('SELECT * FROM stories WHERE id=? AND user_id=?', [Number(req.params.id), req.userId]);
    if (!s) return res.status(404).json({ error: 'Story not found.' });
    await db.deleteMedia(s.file);
    await db.run('DELETE FROM stories WHERE id=?', [s.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
