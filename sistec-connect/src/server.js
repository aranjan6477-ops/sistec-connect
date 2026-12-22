try { process.loadEnvFile(); } catch {}
const express = require('express');
const path = require('path');
const fs = require('fs');
const db = require('./db');

const app = express();
app.set('trust proxy', 1);

const uploadsDir = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

// Fallback: serve uploaded media from database if ephemeral disk was reset
app.get('/uploads/:filename', async (req, res, next) => {
  try {
    const row = await db.get('SELECT mime, data FROM media_files WHERE filename = ?', [req.params.filename]);
    if (!row) return res.status(404).end();
    res.setHeader('Content-Type', row.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(row.data));
  } catch (err) {
    next(err);
  }
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/stories', require('./routes/stories'));
app.use('/api/events', require('./routes/events'));
app.use('/api/users', require('./routes/users'));
app.use('/api/posts', require('./routes/posts'));
app.use('/api/admin', require('./routes/admin'));

app.use((err, req, res, next) => res.status(400).json({ error: err.message || 'Something went wrong.' }));

const PORT = process.env.PORT || 3000;
db.init().then(() => {
  app.listen(PORT, '0.0.0.0', () => console.log(`SISTEC Connect running at http://localhost:${PORT}`));
}).catch((err) => {
  console.error('Database initialization failed:', err);
  process.exit(1);
});
