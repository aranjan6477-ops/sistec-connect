const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, requireAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');

const safe = (u) => u && ({
  id: u.id, name: u.name, enrollment: u.enrollment, email: u.email,
  branch: u.branch, year: u.year, bio: u.bio, avatar: u.avatar,
  role: u.role || 'student', created_at: u.created_at
});

router.post('/register', async (req, res, next) => {
  try {
    const { name, enrollment, email, password, branch, year } = req.body;
    if (!name || !enrollment || !email || !password) {
      return res.status(400).json({ error: 'Name, enrollment number, email and password are required.' });
    }
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    const domain = process.env.ALLOWED_EMAIL_DOMAIN;
    if (domain && !email.toLowerCase().endsWith('@' + domain)) {
      return res.status(400).json({ error: `Use your college email (@${domain}).` });
    }

    const hash = bcrypt.hashSync(password, 10);
    const adminRow = await db.get("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'");
    const cnt = Number(adminRow?.cnt || 0);
    const role = (cnt === 0 || (process.env.ADMIN_EMAIL && email.trim().toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase())) ? 'admin' : 'student';

    try {
      const info = await db.run(
        `INSERT INTO users (name, enrollment, email, password_hash, branch, year, role) VALUES (?,?,?,?,?,?,?)`,
        [name.trim(), enrollment.trim().toUpperCase(), email.trim().toLowerCase(), hash, branch || null, year || null, role]
      );
      const user = await db.get('SELECT * FROM users WHERE id=?', [info.lastInsertRowid]);
      res.json({ token: sign(user), user: safe(user) });
    } catch {
      res.status(409).json({ error: 'This email or enrollment number is already registered.' });
    }
  } catch (err) { next(err); }
});

router.post('/login', async (req, res, next) => {
  try {
    const { identifier = '', password = '' } = req.body;
    const id = identifier.trim();
    const user = await db.get('SELECT * FROM users WHERE email=? OR enrollment=?', [id.toLowerCase(), id.toUpperCase()]);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Email/enrollment or password is incorrect.' });
    }
    res.json({ token: sign(user), user: safe(user) });
  } catch (err) { next(err); }
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email = '', enrollment = '', newPassword = '' } = req.body;
    if (!email.trim() || !enrollment.trim() || !newPassword) {
      return res.status(400).json({ error: 'Email, enrollment number, and new password are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    const user = await db.get(
      'SELECT id FROM users WHERE email=? AND enrollment=?',
      [email.trim().toLowerCase(), enrollment.trim().toUpperCase()]
    );
    if (!user) {
      return res.status(404).json({ error: 'No account matched that email and enrollment number.' });
    }
    const hash = bcrypt.hashSync(newPassword, 10);
    await db.run('UPDATE users SET password_hash=? WHERE id=?', [hash, user.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await db.get('SELECT * FROM users WHERE id=?', [req.userId]);
    if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
    res.json(safe(user));
  } catch (err) { next(err); }
});

router.put('/me', requireAuth, upload.single('avatar'), async (req, res, next) => {
  try {
    const { name, bio, branch, year, avatarPreset } = req.body;
    const cur = await db.get('SELECT * FROM users WHERE id=?', [req.userId]);
    if (!cur) return res.status(404).json({ error: 'User not found.' });
    const validPreset = typeof avatarPreset === 'string' && /^\/img\/avatars\/(male|female)-[1-4]\.svg$/.test(avatarPreset);
    console.log('Uploaded file:', req.file);
    const avatar = req.file ? await db.saveMedia(req.file) : (validPreset ? avatarPreset : cur.avatar);
    await db.run(
      'UPDATE users SET name=?, bio=?, branch=?, year=?, avatar=? WHERE id=?',
      [name || cur.name, bio ?? cur.bio, branch ?? cur.branch, year ?? cur.year, avatar, req.userId]
    );
    res.json(safe(await db.get('SELECT * FROM users WHERE id=?', [req.userId])));
  } catch (err) { next(err); }
});

module.exports = router;
