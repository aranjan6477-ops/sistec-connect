const router = require('express').Router();
const fs = require('fs'), path = require('path');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { upload, mediaType } = require('../middleware/upload');

// Stories disappear from the feed after 24 hours
const FEED_SQL = `
  SELECT s.*, u.name, u.avatar, u.branch, u.year,
    (SELECT COUNT(*) FROM story_likes sl WHERE sl.story_id = s.id) AS like_count,
    (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comment_count,
    EXISTS(SELECT 1 FROM story_likes sl WHERE sl.story_id = s.id AND sl.user_id = ?) AS liked_by_me
  FROM stories s JOIN users u ON u.id = s.user_id
  WHERE s.created_at > datetime('now','-1 day')
  ORDER BY s.created_at DESC
`;

router.get('/', requireAuth, (req, res) => {
  res.json(db.prepare(FEED_SQL).all(req.userId));
});

router.post('/', requireAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a photo or video to post.' });
  db.prepare('INSERT INTO stories (user_id, file, type, caption) VALUES (?,?,?,?)')
    .run(req.userId, '/uploads/' + req.file.filename, mediaType(req.file), (req.body.caption || '').slice(0, 200));
  res.json({ ok: true });
});

router.post('/:id/like', requireAuth, (req, res) => {
  const storyId = Number(req.params.id);
  const exists = db.prepare('SELECT 1 FROM stories WHERE id=?').get(storyId);
  if (!exists) return res.status(404).json({ error: 'Story not found.' });
  const has = db.prepare('SELECT 1 FROM story_likes WHERE story_id=? AND user_id=?').get(storyId, req.userId);
  if (has) {
    db.prepare('DELETE FROM story_likes WHERE story_id=? AND user_id=?').run(storyId, req.userId);
  } else {
    db.prepare('INSERT INTO story_likes (story_id, user_id) VALUES (?,?)').run(storyId, req.userId);
  }
  const { cnt } = db.prepare('SELECT COUNT(*) AS cnt FROM story_likes WHERE story_id=?').get(storyId);
  res.json({ liked: !has, count: cnt });
});

router.get('/:id/comments', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, u.name, u.avatar, u.branch
    FROM story_comments c JOIN users u ON u.id = c.user_id
    WHERE c.story_id = ?
    ORDER BY c.created_at ASC
  `).all(Number(req.params.id));
  res.json(rows);
});

router.post('/:id/comments', requireAuth, (req, res) => {
  const storyId = Number(req.params.id);
  const body = (req.body.body || '').trim().slice(0, 300);
  if (!body) return res.status(400).json({ error: 'Comment cannot be empty.' });
  const exists = db.prepare('SELECT 1 FROM stories WHERE id=?').get(storyId);
  if (!exists) return res.status(404).json({ error: 'Story not found.' });
  const info = db.prepare('INSERT INTO story_comments (story_id, user_id, body) VALUES (?,?,?)')
    .run(storyId, req.userId, body);
  const comment = db.prepare(`
    SELECT c.*, u.name, u.avatar, u.branch
    FROM story_comments c JOIN users u ON u.id = c.user_id
    WHERE c.id = ?
  `).get(Number(info.lastInsertRowid));
  res.json(comment);
});

router.delete('/:id', requireAuth, (req, res) => {
  const s = db.prepare('SELECT * FROM stories WHERE id=? AND user_id=?').get(req.params.id, req.userId);
  if (!s) return res.status(404).json({ error: 'Story not found.' });
  fs.unlink(path.join(__dirname, '..', '..', s.file), () => {});
  db.prepare('DELETE FROM stories WHERE id=?').run(s.id);
  res.json({ ok: true });
});

module.exports = router;
