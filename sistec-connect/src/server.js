try { process.loadEnvFile(); } catch {}
const express = require('express');
const path = require('path');
const fs = require('fs');
const app = express();
app.set('trust proxy', 1);

const uploadsDir = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

app.use(express.json());
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/stories', require('./routes/stories'));
app.use('/api/events', require('./routes/events'));
app.use('/api/users', require('./routes/users'));
app.use('/api/posts', require('./routes/posts'));
app.use('/api/admin', require('./routes/admin'));

// Friendly error messages (e.g. file too large / wrong type)
app.use((err, req, res, next) => res.status(400).json({ error: err.message || 'Something went wrong.' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`SISTEC Connect running at http://localhost:${PORT}`));
