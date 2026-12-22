const path = require('path');
const fs = require('fs');

const usePg = Boolean(process.env.DATABASE_URL);

const SCHEMA_SQLITE = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  enrollment TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  branch TEXT, year TEXT, bio TEXT DEFAULT '',
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file TEXT NOT NULL, type TEXT NOT NULL, caption TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL, description TEXT DEFAULT '', event_date TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS event_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file TEXT NOT NULL, type TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS story_likes (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (story_id, user_id)
);
CREATE TABLE IF NOT EXISTS story_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'General',
  body TEXT NOT NULL,
  file TEXT,
  type TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS media_files (
  filename TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`;

const SCHEMA_PG = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  enrollment TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  branch TEXT, year TEXT, bio TEXT DEFAULT '',
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS stories (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file TEXT NOT NULL, type TEXT NOT NULL, caption TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL, description TEXT DEFAULT '', event_date TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS event_media (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file TEXT NOT NULL, type TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS story_likes (
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (story_id, user_id)
);
CREATE TABLE IF NOT EXISTS story_comments (
  id SERIAL PRIMARY KEY,
  story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS posts (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'General',
  body TEXT NOT NULL,
  file TEXT,
  type TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS media_files (
  filename TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;

let pool = null;
let sqlite = null;

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

const db = {
  isPg: usePg,

  async init() {
    if (usePg) {
      const { Pool } = require('pg');
      pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false }
      });
      await pool.query(SCHEMA_PG);
      await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'student'");
      const hasAdmin = await db.get("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1");
      if (!hasAdmin) {
        await pool.query("UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users)");
      }
      console.log('Connected to PostgreSQL database.');
    } else {
      const { DatabaseSync } = require('node:sqlite');
      sqlite = new DatabaseSync(process.env.DB_PATH || path.join(__dirname, '..', 'campus.db'));
      sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      sqlite.exec(SCHEMA_SQLITE);
      try { sqlite.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'student'"); } catch {}
      try {
        const hasAdmin = sqlite.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").get();
        if (!hasAdmin) sqlite.exec("UPDATE users SET role = 'admin' WHERE id = (SELECT MIN(id) FROM users)");
      } catch {}
      console.log('Connected to SQLite database.');
    }
  },

  async get(sql, params = []) {
    if (usePg) {
      const res = await pool.query(toPgSql(sql), params);
      return res.rows[0];
    }
    return sqlite.prepare(sql).get(...params);
  },

  async all(sql, params = []) {
    if (usePg) {
      const res = await pool.query(toPgSql(sql), params);
      return res.rows;
    }
    return sqlite.prepare(sql).all(...params);
  },

  async run(sql, params = []) {
    if (usePg) {
      let pgSql = toPgSql(sql).trim();
      const hasReturningId = /^INSERT\s+INTO\s+(users|stories|events|event_media|story_comments|posts)\b/i.test(pgSql)
        && !/\bRETURNING\b/i.test(pgSql);
      if (hasReturningId) pgSql += ' RETURNING id';
      const res = await pool.query(pgSql, params);
      return { lastInsertRowid: res.rows[0]?.id ?? null, changes: res.rowCount };
    }
    const info = sqlite.prepare(sql).run(...params);
    return { lastInsertRowid: Number(info.lastInsertRowid), changes: info.changes };
  },

  async saveMedia(file) {
    if (!file) return null;
    try {
      const buf = fs.readFileSync(file.path);
      await db.run(
        'INSERT INTO media_files (filename, mime, data) VALUES (?, ?, ?) ON CONFLICT (filename) DO NOTHING',
        [file.filename, file.mimetype || 'application/octet-stream', buf]
      );
    } catch { /* ignore if too large or already saved */ }
    return '/uploads/' + file.filename;
  },

  async deleteMedia(fileUrl) {
    if (!fileUrl) return;
    const filename = path.basename(fileUrl);
    fs.unlink(path.join(__dirname, '..', 'uploads', filename), () => {});
    try { await db.run('DELETE FROM media_files WHERE filename = ?', [filename]); } catch {}
  }
};

module.exports = db;
