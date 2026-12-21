# SISTEC Connect

A campus platform for SISTEC students: register/login, personal profiles, a 24-hour "stories" feed for daily-life photos and clips, and event galleries where anyone with an event code can upload photos and videos.

## Project structure

```
sistec-connect/
├── package.json
├── .env.example            # settings (port, secret, optional college email domain)
├── src/
│   ├── server.js           # Express app entry point
│   ├── db.js               # SQLite database + tables
│   ├── middleware/
│   │   ├── auth.js         # JWT login protection
│   │   └── upload.js       # image/video upload rules (60 MB per file)
│   └── routes/
│       ├── auth.js         # register, login, profile
│       ├── stories.js      # daily stories (auto-hide after 24 h)
│       └── events.js       # create event, event code, media upload
├── public/                 # website (served by Express)
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
└── uploads/                # uploaded photos/videos are saved here
```

## Run it on your computer

1. Install Node.js (v18 or newer) from https://nodejs.org
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000

To let other students on the same Wi-Fi open it, use your computer's IP: `http://YOUR-IP:3000`.

## How it works

- **Register / Login:** name, enrollment number, college email, password. Passwords are hashed (bcrypt). Login with email or enrollment number.
- **Stories:** any student posts a photo/video with a caption. The feed shows the last 24 hours.
- **Events:** a student creates an event and gets a 6-character code (e.g. `A3F9C1`). Share the code; students enter it to open the event and upload up to 10 photos/videos at a time.

## Before real use (important)

- Set a strong `JWT_SECRET` in `.env` (see `.env.example`).
- Set `ALLOWED_EMAIL_DOMAIN` so only college emails can register.
- Host it on a server with HTTPS (Render, Railway, a VPS, or the college server).
- Add moderation (a report/delete option for admins) before opening it to all students.
