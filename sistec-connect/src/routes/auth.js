const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, requireAuth } = require('../middleware/auth');
const { upload } = require('../middleware/upload');

const safe = (u) => u && ({ id: u.id, name: u.name, enrollment: u.enrollment, email: u.email,
  branch: u.branch, year: u.year, bio: u.bio, avatar: u.avatar, role: u.role || 'student', created_at: u.created_at });

router.post('/register', (req, res) => {
  const { name, enrollment, email, password, branch, year } = req.body;
  if (!name || !enrollment || !email || !password)
    return res.status(400).json({ error: 'Name, enrollment number, email and password are required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const domain = process.env.ALLOWED_EMAIL_DOMAIN;
  if (domain && !email.toLowerCase().endsWith('@' + domain))
    return res.status(400).json({ error: `Use your college email (@${domain}).` });
  try {
    const hash = bcrypt.hashSync(password, 10);
    const { cnt } = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get();
    const role = (cnt === 0 || (process.env.ADMIN_EMAIL && email.trim().toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase())) ? 'admin' : 'student';
    const info = db.prepare(`INSERT INTO users (name, enrollment, email, password_hash, branch, year, role)
      VALUES (?,?,?,?,?,?,?)`).run(name.trim(), enrollment.trim().toUpperCase(), email.trim().toLowerCase(), hash, branch || null, year || null, role);
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(info.lastInsertRowid));
    res.json({ token: sign(user), user: safe(user) });
  } catch (e) {
    res.status(409).json({ error: 'This email or enrollment number is already registered.' });
  }
});

router.post('/login', (req, res) => {
  const { identifier = '', password = '' } = req.body;
  const id = identifier.trim();
  const user = db.prepare('SELECT * FROM users WHERE email=? OR enrollment=?').get(id.toLowerCase(), id.toUpperCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Email/enrollment or password is incorrect.' });
  res.json({ token: sign(user), user: safe(user) });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
  if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
  res.json(safe(user));
});

router.put('/me', requireAuth, upload.single('avatar'), (req, res) => {
  const { name, bio, branch, year } = req.body;
  const cur = db.prepare('SELECT * FROM users WHERE id=?').get(req.userId);
  if (!cur) return res.status(404).json({ error: 'User not found.' });
  const avatar = req.file ? '/uploads/' + req.file.filename : cur.avatar;
  db.prepare('UPDATE users SET name=?, bio=?, branch=?, year=?, avatar=? WHERE id=?')
    .run(name || cur.name, bio ?? cur.bio, branch ?? cur.branch, year ?? cur.year, avatar, req.userId);
  res.json(safe(db.prepare('SELECT * FROM users WHERE id=?').get(req.userId)));
});

module.exports = router;
