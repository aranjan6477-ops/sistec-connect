/* ---------- Helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

let me = null;
let viewerState = { items: [], index: 0, onDelete: null, isStory: false, onRefresh: null };
let qrStream = null;

const NAV_ITEMS = [
  { id: 'feed', label: 'Feed', icon: '<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>' },
  { id: 'stories', label: 'Stories', icon: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2"/>' },
  { id: 'events', label: 'Events', icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>' },
  { id: 'students', label: 'Students', icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>' },
  { id: 'profile', label: 'Profile', icon: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' },
  { id: 'admin', label: 'Admin', adminOnly: true, icon: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>' }
];

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2800);
}

function getEventToken(code) {
  return sessionStorage.getItem('ev_token_' + String(code || '').toUpperCase()) || '';
}
function setEventToken(code, token) {
  const k = 'ev_token_' + String(code || '').toUpperCase();
  if (token) sessionStorage.setItem(k, token);
  else sessionStorage.removeItem(k);
}
function generateEventPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: 'Bearer ' + (localStorage.token || '') };
  const evMatch = path.match(/^\/events\/([^/]+)/);
  if (evMatch) {
    const evTok = getEventToken(evMatch[1]);
    if (evTok) headers['X-Event-Token'] = evTok;
  }
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : form });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && localStorage.token) logout();
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong.');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function withBusy(btn, busyText, fn) {
  const orig = btn.textContent;
  btn.disabled = true;
  if (busyText) btn.textContent = busyText;
  try { return await fn(); }
  finally { btn.disabled = false; btn.textContent = orig; }
}

const timeAgo = (d) => {
  if (!d) return '';
  const m = Math.floor((Date.now() - new Date(d.replace(' ', 'T') + 'Z')) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};

const mediaTag = (m, controls = false) => m.type === 'video'
  ? `<video src="${esc(m.file)}" ${controls ? 'controls autoplay' : 'muted preload="metadata"'} playsinline></video>`
  : `<img src="${esc(m.file)}" alt="" loading="lazy" onerror="this.onerror=null;this.style.opacity='0.25';">`;

async function normalizeImageFile(file) {
  if (!file || !file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  try {
    const bmp = await createImageBitmap(file);
    const max = 1600;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.86));
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

async function normalizeFormMedia(formEl) {
  const fd = new FormData(formEl);
  const out = new FormData();
  for (const [key, val] of fd.entries()) {
    if (val instanceof File && val.size > 0 && val.type.startsWith('image/')) {
      out.append(key, await normalizeImageFile(val));
    } else {
      out.append(key, val);
    }
  }
  return out;
}

const AVATAR_PRESETS = {
  male: [
    { src: '/img/avatars/male-1.svg', label: 'Classic' },
    { src: '/img/avatars/male-2.svg', label: 'Coder' },
    { src: '/img/avatars/male-3.svg', label: 'Chill' },
    { src: '/img/avatars/male-4.svg', label: 'Sporty' }
  ],
  female: [
    { src: '/img/avatars/female-1.svg', label: 'Creative' },
    { src: '/img/avatars/female-2.svg', label: 'Scholar' },
    { src: '/img/avatars/female-3.svg', label: 'Modest' },
    { src: '/img/avatars/female-4.svg', label: 'Classic' }
  ]
};

const avatar = (u, cls = 'avatar') => {
  const initial = esc((u?.name || '?')[0].toUpperCase());
  if (!u?.avatar) return `<div class="${cls}">${initial}</div>`;
  return `<img class="${cls}" src="${esc(u.avatar)}" alt="" onerror="const d=document.createElement('div');d.className='${cls}';d.textContent='${initial}';this.replaceWith(d);">`;
};

function copyText(text, label = 'Copied') {
  navigator.clipboard?.writeText(text).then(() => toast(`${label}: ${text}`)).catch(() => toast(text));
}

function bindPreview(inputEl, boxEl, labelEl, defaultLabel) {
  inputEl.onchange = () => {
    const f = inputEl.files[0];
    if (!f) {
      boxEl.innerHTML = '';
      boxEl.classList.add('hidden');
      if (labelEl) labelEl.textContent = defaultLabel;
      return;
    }
    if (labelEl) labelEl.textContent = f.name;
    const url = URL.createObjectURL(f);
    boxEl.innerHTML = `
      ${f.type.startsWith('video') ? `<video src="${url}" muted></video>` : `<img src="${url}" alt="Preview">`}
      <span style="font-size:.84rem">${esc(f.name)}</span>
      <button type="button" class="btn ghost sm" id="clear-preview-btn">Remove</button>
    `;
    boxEl.classList.remove('hidden');
    $('#clear-preview-btn', boxEl).onclick = () => { inputEl.value = ''; inputEl.onchange(); };
  };
}

/* ---------- Theme (Light / Dark) ---------- */
const SUN_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const MOON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.theme = next;
  const icon = next === 'dark' ? SUN_SVG : MOON_SVG;
  ['#theme-toggle', '#auth-theme-toggle'].forEach(sel => {
    const b = $(sel);
    if (b) b.innerHTML = icon;
  });
  document.querySelectorAll('.theme-opt').forEach(b => b.classList.toggle('active', b.dataset.themeOpt === next));
}
applyTheme(localStorage.theme || 'dark');
$('#theme-toggle').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#auth-theme-toggle').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------- Spotlight Hover & Password Eye ---------- */
document.querySelectorAll('.spotlight-card').forEach(card => {
  card.addEventListener('mousemove', (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
});

document.querySelectorAll('.pw-eye').forEach(btn => {
  btn.onclick = () => {
    const inp = btn.previousElementSibling;
    inp.type = inp.type === 'password' ? 'text' : 'password';
  };
});

/* ---------- QR Code Generator & Scanner ---------- */
async function renderQrCard(container, userId) {
  try {
    const data = await api(`/users/${userId}/qr`);
    container.innerHTML = `
      <div class="panel qr-card">
        <h3>Profile QR Code</h3>
        <img class="qr-img" src="${data.qr}" alt="Profile QR for ${esc(data.name)}">
        <small style="color:var(--muted)">Scan to open ${esc(data.name)}'s profile (${esc(data.enrollment)})</small>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap;justify-content:center">
          <a class="btn sm" href="${data.qr}" download="${esc(data.enrollment)}-qr.png">Download QR</a>
          <button class="btn ghost sm" id="copy-qr-url" type="button">Copy link</button>
        </div>
      </div>
    `;
    $('#copy-qr-url', container).onclick = () => copyText(data.url, 'Profile link copied');
  } catch { /* ignore */ }
}

function stopQrCamera() {
  if (qrStream) {
    qrStream.getTracks().forEach(t => t.stop());
    qrStream = null;
  }
}

async function handleQrResult(rawText) {
  const txt = (rawText || '').trim();
  const idMatch = txt.match(/#?\/student\/(\d+)/i) || txt.match(/^(\d+)$/);
  if (idMatch) {
    stopQrCamera();
    closeModal();
    toast('Batchmate found!');
    location.hash = '#/student/' + idMatch[1];
    return true;
  }
  // Try enrollment lookup
  const users = await api('/users?q=' + encodeURIComponent(txt));
  if (users.length === 1) {
    stopQrCamera();
    closeModal();
    toast(`Found ${users[0].name}`);
    location.hash = '#/student/' + users[0].id;
    return true;
  }
  return false;
}

function openQrScanner() {
  openModalForm('Scan Batchmate QR', `
    <div class="qr-scanner-box">
      <video id="qr-video" class="qr-video" playsinline muted></video>
      <div class="qr-frame"><div class="qr-laser"></div></div>
    </div>
    <p id="qr-status" style="font-size:.85rem;color:var(--muted);margin-bottom:.85rem;text-align:center">Point camera at a batchmate's Profile QR code.</p>
    <div style="display:grid;gap:.75rem">
      <label class="file-picker" style="justify-content:center">
        <span>Or upload QR image from gallery</span>
        <input type="file" id="qr-file-input" accept="image/*">
      </label>
      <form id="qr-manual-form" style="display:flex;gap:.5rem">
        <input name="q" placeholder="Or enter enrollment (e.g. 0187CS...)" style="margin:0">
        <button class="btn sm" type="submit">Find</button>
      </form>
    </div>
  `);

  const video = $('#qr-video');
  const statusEl = $('#qr-status');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let scanning = true;

  if (navigator.mediaDevices?.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(stream => {
      if ($('#modal').classList.contains('hidden')) { stream.getTracks().forEach(t => t.stop()); return; }
      qrStream = stream;
      video.srcObject = stream;
      video.play();

      const tick = async () => {
        if (!scanning || $('#modal').classList.contains('hidden')) return;
        if (video.readyState === video.HAVE_ENOUGH_DATA && window.jsQR) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          if (code?.data) {
            scanning = false;
            const ok = await handleQrResult(code.data);
            if (!ok) {
              statusEl.textContent = 'Not a valid SISTEC Connect profile QR. Try again.';
              scanning = true;
            }
            return;
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }).catch(() => {
      statusEl.textContent = 'Camera unavailable or permission denied. Upload a QR image or search enrollment below.';
    });
  } else {
    statusEl.textContent = 'Camera not supported in this browser. Upload a QR image below.';
  }

  $('#qr-file-input').onchange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const img = new Image();
    img.onload = async () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR ? window.jsQR(data.data, data.width, data.height) : null;
      if (!code?.data || !(await handleQrResult(code.data))) {
        toast('Could not find a valid batchmate QR in that image.');
      }
    };
    img.src = URL.createObjectURL(f);
  };

  $('#qr-manual-form').onsubmit = async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    if (!q) return;
    if (!(await handleQrResult(q))) toast('No matching student found.');
  };
}
$('#nav-scan-qr').onclick = openQrScanner;

/* ---------- Shared Grid Renderers ---------- */
function renderStoriesGrid(container, stories, { emptyText = 'No stories yet.', isStory = true, onDelete = null, onRefresh = null } = {}) {
  container.innerHTML = stories.length ? `
    <div class="grid-stories">
      ${stories.map((s, i) => `
        <button class="tile" data-i="${i}" style="--i:${i}" type="button">
          ${mediaTag(s)}
          ${avatar(s, 'tile-avatar')}
          ${s.type === 'video' ? '<span class="vid">Video</span>' : ''}
          <div class="meta">
            <b>${esc(s.name)}</b>
            ${s.caption ? `<span>${esc(s.caption)}</span>` : ''}
            <small>${esc([s.branch, s.year ? s.year + ' yr' : ''].filter(Boolean).join(' • '))} &middot; ${timeAgo(s.created_at)}</small>
            ${isStory ? `<div class="tile-stats"><span>&#10084; ${s.like_count || 0}</span><span>&#128172; ${s.comment_count || 0}</span></div>` : ''}
          </div>
        </button>
      `).join('')}
    </div>
  ` : `<div class="empty">${emptyText}</div>`;

  container.querySelectorAll('.tile').forEach(t => {
    t.onclick = () => openViewer(stories, Number(t.dataset.i), { isStory, onDelete, onRefresh });
  });
}

function renderEventCards(container, events, emptyText = 'No events found.') {
  container.innerHTML = events.length ? `
    <div class="event-list">
      ${events.map((ev, i) => `
        <button class="event" data-code="${esc(ev.code)}" style="--i:${i}" type="button">
          <div class="code-row">
            <span class="code">${esc(ev.code)}</span>
            ${ev.is_locked ? `<span class="badge amber">&#128274; Locked</span>` : ''}
          </div>
          <h3>${esc(ev.title)}</h3>
          ${ev.description ? `<p>${esc(ev.description)}</p>` : ''}
          <small>${ev.event_date ? esc(ev.event_date) + ' &middot; ' : ''}${ev.creator ? `By ${esc(ev.creator)} &middot; ` : ''}${ev.media_count} item${ev.media_count === 1 ? '' : 's'}</small>
        </button>
      `).join('')}
    </div>
  ` : `<div class="empty">${emptyText}</div>`;

  container.querySelectorAll('.event').forEach(b => { b.onclick = () => { location.hash = '#/event/' + b.dataset.code; }; });
}

/* ---------- Lightbox Viewer ---------- */
async function renderViewer() {
  const { items, index, onDelete, isStory, onRefresh } = viewerState;
  const item = items[index];
  if (!item) return closeViewer();

  const canDelete = onDelete && me && Number(item.user_id) === Number(me.id);
  const subtitle = [item.name, item.caption, item.created_at ? timeAgo(item.created_at) : ''].filter(Boolean).map(esc).join(' • ');

  $('#viewer-body').innerHTML = `
    ${mediaTag(item, true)}
    <div class="viewer-meta">
      ${subtitle ? `<span>${subtitle}</span>` : ''}
      ${isStory ? `<button id="viewer-like" class="like-btn ${item.liked_by_me ? 'liked' : ''}" type="button">&#10084; <span>${item.like_count || 0}</span></button>` : ''}
      ${canDelete ? `<button id="viewer-delete" class="btn danger sm" type="button">Delete</button>` : ''}
    </div>
    ${isStory ? `
      <div id="viewer-comments" class="viewer-comments"><small style="opacity:.7">Loading comments...</small></div>
      <form id="comment-form" class="comment-form">
        <input name="body" placeholder="Add a comment..." maxlength="300" required>
        <button class="btn accent sm" type="submit">Send</button>
      </form>
    ` : ''}
  `;

  $('#viewer-prev').classList.toggle('hidden', items.length <= 1);
  $('#viewer-next').classList.toggle('hidden', items.length <= 1);

  if (canDelete) {
    $('#viewer-delete').onclick = async () => {
      try { await onDelete(item); closeViewer(); } catch (err) { toast(err.message); }
    };
  }

  if (isStory) {
    $('#viewer-like').onclick = async () => {
      try {
        const res = await api(`/stories/${item.id}/like`, { method: 'POST' });
        item.liked_by_me = res.liked ? 1 : 0;
        item.like_count = res.count;
        const btn = $('#viewer-like');
        btn.classList.toggle('liked', res.liked);
        btn.querySelector('span').textContent = res.count;
        if (onRefresh) onRefresh();
      } catch (err) { toast(err.message); }
    };

    const loadComments = async () => {
      try {
        const list = await api(`/stories/${item.id}/comments`);
        const box = $('#viewer-comments');
        if (!box) return;
        box.innerHTML = list.length
          ? list.map(c => `<div class="comment-item"><span><b>${esc(c.name)}</b>${esc(c.body)}</span><small>${timeAgo(c.created_at)}</small></div>`).join('')
          : `<div class="comment-empty">No comments yet. Say hi!</div>`;
        box.scrollTop = box.scrollHeight;
      } catch { /* ignore */ }
    };
    loadComments();

    $('#comment-form').onsubmit = async (e) => {
      e.preventDefault();
      const body = e.target.body.value.trim();
      if (!body) return;
      try {
        await api(`/stories/${item.id}/comments`, { method: 'POST', body: { body } });
        e.target.body.value = '';
        item.comment_count = (item.comment_count || 0) + 1;
        await loadComments();
        if (onRefresh) onRefresh();
      } catch (err) { toast(err.message); }
    };
  }
}

function openViewer(items, index = 0, opts = {}) {
  const options = typeof opts === 'function' ? { onDelete: opts } : opts;
  viewerState = { items, index, onDelete: options.onDelete || null, isStory: !!options.isStory, onRefresh: options.onRefresh || null };
  renderViewer();
  $('#viewer').classList.remove('hidden');
}

function closeViewer() { $('#viewer').classList.add('hidden'); $('#viewer-body').innerHTML = ''; }
$('#viewer-close').onclick = closeViewer;
$('#viewer').onclick = (e) => { if (e.target.id === 'viewer') closeViewer(); };
$('#viewer-prev').onclick = () => { viewerState.index = (viewerState.index - 1 + viewerState.items.length) % viewerState.items.length; renderViewer(); };
$('#viewer-next').onclick = () => { viewerState.index = (viewerState.index + 1) % viewerState.items.length; renderViewer(); };
window.addEventListener('keydown', (e) => {
  if ($('#viewer').classList.contains('hidden')) return;
  if (e.key === 'Escape') closeViewer();
  else if (e.key === 'ArrowLeft' && viewerState.items.length > 1 && document.activeElement?.tagName !== 'INPUT') $('#viewer-prev').click();
  else if (e.key === 'ArrowRight' && viewerState.items.length > 1 && document.activeElement?.tagName !== 'INPUT') $('#viewer-next').click();
});

/* ---------- Modal ---------- */
function openModalForm(title, html, onSubmit) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal').classList.remove('hidden');
  const form = $('#modal-body form');
  if (form && onSubmit) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      try { await onSubmit(Object.fromEntries(new FormData(form))); }
      catch (err) { toast(err.message); }
    };
  }
}
function closeModal() { stopQrCamera(); $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }
$('#modal-close').onclick = closeModal;
$('#modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };

/* ---------- Auth ---------- */
function showAuth(mode) {
  $('#login-form').classList.toggle('hidden', mode !== 'login');
  $('#register-form').classList.toggle('hidden', mode !== 'register');
  $('#forgot-form').classList.toggle('hidden', mode !== 'forgot');
  $('#tab-login').classList.toggle('active', mode === 'login' || mode === 'forgot');
  $('#tab-register').classList.toggle('active', mode === 'register');
  $('#tab-login').setAttribute('aria-selected', mode === 'login' || mode === 'forgot');
  $('#tab-register').setAttribute('aria-selected', mode === 'register');
  $('#auth-error').textContent = '';
}
$('#tab-login').onclick = () => showAuth('login');
$('#tab-register').onclick = () => showAuth('register');
$('#show-forgot').onclick = () => showAuth('forgot');
$('#back-to-login').onclick = () => showAuth('login');

async function submitAuth(e, path) {
  e.preventDefault();
  try {
    await withBusy(e.target.querySelector('button[type="submit"]'), 'Please wait...', async () => {
      const data = await api(path, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      localStorage.token = data.token;
      me = data.user;
      location.hash = me?.role === 'admin' ? '#/admin' : '#/feed';
      boot();
    });
  } catch (err) { $('#auth-error').textContent = err.message; }
}
$('#login-form').onsubmit = (e) => submitAuth(e, '/auth/login');
$('#register-form').onsubmit = (e) => submitAuth(e, '/auth/register');
$('#forgot-form').onsubmit = async (e) => {
  e.preventDefault();
  $('#auth-error').textContent = '';
  try {
    await withBusy(e.target.querySelector('button[type="submit"]'), 'Resetting...', async () => {
      await api('/auth/forgot-password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      e.target.reset();
      showAuth('login');
      toast('Password updated! Please log in.');
    });
  } catch (err) { $('#auth-error').textContent = err.message; }
};

function logout() { localStorage.removeItem('token'); me = null; location.hash = ''; boot(); }
$('#logout').onclick = logout;

/* ---------- Views ---------- */
async function feedView() {
  const categories = ['All', 'General', 'Club', 'Hackathon', 'Placement', 'Lost & Found'];
  let activeCat = 'All';

  const postsInitial = await api('/posts');

  view.innerHTML = `
    <div class="welcome-banner">
      <div>
        <h2>Hey ${esc(me.name.split(' ')[0])}, welcome to SISTEC Connect</h2>
        <p>Share campus updates, club news, hackathon teams, or lost &amp; found notices.</p>
      </div>
    </div>

    <form id="post-form" class="panel feed-composer">
      <textarea name="body" placeholder="Share an update, club announcement, or question with campus..." maxlength="600"></textarea>
      <div id="post-preview" class="preview-box hidden"></div>
      <div class="feed-composer-bar">
        <div style="display:flex;gap:.6rem;align-items:center;flex-wrap:wrap">
          <select name="category" aria-label="Post category">
            ${categories.slice(1).map(c => `<option>${esc(c)}</option>`).join('')}
          </select>
          <label class="file-picker" style="padding:.48rem .85rem">
            <span id="post-file-label">+ Photo / Video</span>
            <input type="file" name="file" accept="image/*,video/*">
          </label>
        </div>
        <button class="btn accent" type="submit">Publish post</button>
      </div>
    </form>

    <div class="pills" id="cat-pills">
      ${categories.map(c => `<button type="button" class="pill ${c === 'All' ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>

    <div id="post-list-wrap"></div>
  `;

  bindPreview($('#post-form input[type="file"]'), $('#post-preview'), $('#post-file-label'), '+ Photo / Video');

  const renderPosts = (posts) => {
    const wrap = $('#post-list-wrap');
    wrap.innerHTML = posts.length ? `
      <div class="post-list">
        ${posts.map((p, i) => `
          <article class="post-card" style="--i:${i}">
            <div class="post-head">
              <div class="post-author" data-uid="${p.user_id}">
                ${avatar(p, 'avatar-sm')}
                <div>
                  <b>${esc(p.name)}</b>
                  <small>${esc([p.branch, p.year ? p.year + ' Yr' : ''].filter(Boolean).join(' • '))} &middot; ${timeAgo(p.created_at)}</small>
                </div>
              </div>
              <span class="badge cat-${esc(p.category.split(' ')[0])}">${esc(p.category)}</span>
            </div>
            ${p.body ? `<p class="post-body">${esc(p.body)}</p>` : ''}
            ${p.file ? `<div class="post-media">${mediaTag(p, p.type === 'video')}</div>` : ''}
            <div class="post-actions">
              <button class="like-btn ${p.liked_by_me ? 'liked' : ''}" data-like="${p.id}" type="button">&#10084; <span>${p.like_count}</span></button>
              ${Number(p.user_id) === Number(me.id) ? `<button class="btn ghost sm" data-del="${p.id}" type="button">Delete</button>` : ''}
            </div>
          </article>
        `).join('')}
      </div>
    ` : `<div class="empty">No posts in this category yet.</div>`;

    wrap.querySelectorAll('.post-author').forEach(el => { el.onclick = () => { location.hash = '#/student/' + el.dataset.uid; }; });
    wrap.querySelectorAll('[data-like]').forEach(btn => {
      btn.onclick = async () => {
        try {
          const res = await api(`/posts/${btn.dataset.like}/like`, { method: 'POST' });
          btn.classList.toggle('liked', res.liked);
          btn.querySelector('span').textContent = res.count;
        } catch (err) { toast(err.message); }
      };
    });
    wrap.querySelectorAll('[data-del]').forEach(btn => {
      btn.onclick = async () => {
        try { await api(`/posts/${btn.dataset.del}`, { method: 'DELETE' }); toast('Post deleted'); loadCat(activeCat); }
        catch (err) { toast(err.message); }
      };
    });
  };

  const loadCat = async (cat) => {
    activeCat = cat;
    renderPosts(await api('/posts' + (cat === 'All' ? '' : '?category=' + encodeURIComponent(cat))));
  };

  renderPosts(postsInitial);

  $('#cat-pills').querySelectorAll('.pill').forEach(pill => {
    pill.onclick = () => {
      $('#cat-pills').querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      loadCat(pill.dataset.cat);
    };
  });

  $('#post-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await withBusy(e.target.querySelector('button[type="submit"]'), 'Publishing...', async () => {
        await api('/posts', { method: 'POST', form: await normalizeFormMedia(e.target) });
        e.target.reset();
        $('#post-preview').classList.add('hidden');
        $('#post-preview').innerHTML = '';
        $('#post-file-label').textContent = '+ Photo / Video';
        toast('Post published');
        await loadCat(activeCat);
      });
    } catch (err) { toast(err.message); }
  };
}

async function storiesView() {
  const stories = await api('/stories');
  view.innerHTML = `
    <div class="head"><div><h2>Today on campus</h2><p class="sub">24-hour photo &amp; video stories. Tap any story to like or comment.</p></div></div>
    <form id="story-form" class="panel composer">
      <label class="file-picker">
        <span id="story-file-label">Choose photo / video</span>
        <input type="file" name="file" accept="image/*,video/*" required>
      </label>
      <input class="composer-caption" name="caption" placeholder="What's happening on campus?" maxlength="200">
      <button class="btn accent" type="submit">Post story</button>
      <div id="story-preview" class="preview-box hidden" style="flex-basis:100%"></div>
    </form>
    <div id="stories-grid-wrap"></div>
  `;

  bindPreview($('#story-form input[type="file"]'), $('#story-preview'), $('#story-file-label'), 'Choose photo / video');

  const draw = () => renderStoriesGrid($('#stories-grid-wrap'), stories, {
    emptyText: 'No stories yet today. Share the first campus moment!',
    onRefresh: draw,
    onDelete: async (item) => { await api(`/stories/${item.id}`, { method: 'DELETE' }); toast('Story deleted'); storiesView(); }
  });
  draw();

  $('#story-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await withBusy(e.target.querySelector('button[type="submit"]'), 'Posting...', async () => {
        await api('/stories', { method: 'POST', form: await normalizeFormMedia(e.target) });
        toast('Story posted'); storiesView();
      });
    } catch (err) { toast(err.message); }
  };
}

async function eventsView() {
  const events = await api('/events');
  view.innerHTML = `
    <div class="head"><div><h2>Campus Events</h2><p class="sub">Enter a 6-character event code or create a shared gallery.</p></div></div>
    <form id="join-form" class="join-box">
      <input name="code" placeholder="Enter event code (e.g. A3F9C1)" maxlength="8" required>
      <button class="btn" type="submit">Open event</button>
    </form>
    <details class="panel" style="margin-bottom:1.4rem">
      <summary style="cursor:pointer"><b>+ Create a new event gallery</b></summary>
      <form id="event-form" style="margin-top:1rem;max-width:460px">
        <label>Event title<input name="title" placeholder="e.g. Sagar Fiesta 2026" required></label>
        <label>Date<input name="event_date" type="date"></label>
        <label>Description<textarea name="description" rows="2" placeholder="What is this event about?"></textarea></label>
        <label>Event password (optional — locks gallery)
          <div style="display:flex;gap:.5rem;margin-top:.35rem">
            <input id="ev-pw-input" name="password" placeholder="Leave blank for open event, or generate" minlength="4" style="margin:0">
            <button id="gen-ev-pw" class="btn ghost sm" type="button">Generate</button>
          </div>
        </label>
        <button class="btn" type="submit">Create and get code</button>
      </form>
    </details>
    <div class="toolbar"><input id="event-search" class="search-input" placeholder="Search events by title, creator, or code..."></div>
    <div id="event-list-wrap"></div>
  `;

  const draw = (q = '') => {
    const s = q.trim().toLowerCase();
    renderEventCards($('#event-list-wrap'), events.filter(ev =>
      !s || ev.title.toLowerCase().includes(s) || ev.code.toLowerCase().includes(s) || ev.creator.toLowerCase().includes(s)
    ), 'No matching events found.');
  };
  draw();
  $('#event-search').oninput = (e) => draw(e.target.value);

  $('#join-form').onsubmit = (e) => {
    e.preventDefault();
    const code = new FormData(e.target).get('code').trim().toUpperCase();
    if (code) location.hash = '#/event/' + code;
  };

  $('#gen-ev-pw').onclick = () => {
    const pw = generateEventPassword();
    $('#ev-pw-input').value = pw;
    copyText(pw, 'Generated password');
  };

  $('#event-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const formObj = Object.fromEntries(new FormData(e.target));
      const { code, locked } = await api('/events', { method: 'POST', body: formObj });
      toast(locked ? `Locked event created! Code: ${code}` : `Event created! Code: ${code}`);
      location.hash = '#/event/' + code;
    } catch (err) { toast(err.message); }
  };
}

async function eventDetail(code) {
  try {
    const { event: ev, media } = await api('/events/' + code);
    const isCreator = me && Number(ev.created_by) === Number(me.id);

    view.innerHTML = `
      <a href="#/events" class="link">&larr; All events</a>
      <div class="head" style="margin-top:.7rem">
        <div>
          <div class="code-row">
            <span class="code">${esc(ev.code)}</span>
            ${ev.is_locked ? `<span class="badge amber">&#128274; Locked</span>` : `<span class="badge">Open</span>`}
            <button id="copy-code" class="btn ghost sm" type="button">Copy code</button>
            ${isCreator ? `<button id="lock-event-btn" class="btn ghost sm" type="button">${ev.is_locked ? 'Change / Unlock' : 'Lock Event'}</button>` : ''}
            ${isCreator ? `<button id="delete-event" class="btn danger sm" type="button">Delete event</button>` : ''}
          </div>
          <h2 style="margin-top:.6rem">${esc(ev.title)}</h2>
          <p class="sub" style="margin-bottom:0">${ev.description ? esc(ev.description) + ' &middot; ' : ''}${ev.event_date ? esc(ev.event_date) + ' &middot; ' : ''}Hosted by ${esc(ev.creator || 'Student')}</p>
        </div>
      </div>

      <form id="media-form" class="panel composer">
        <label class="file-picker">
          <span id="event-files-label">Select photos / videos (up to 10)</span>
          <input type="file" name="files" accept="image/*,video/*" multiple required>
        </label>
        <button class="btn accent" type="submit">Upload to gallery</button>
      </form>

      ${media.length ? `
        <div class="gallery">
          ${media.map((m, i) => `
            <div class="item" data-i="${i}" style="--i:${i}">
              ${mediaTag(m)}
              <div class="item-author">By ${esc(m.name)}</div>
            </div>
          `).join('')}
        </div>
      ` : `<div class="empty">No uploads yet. Share code <b>${esc(ev.code)}</b> or upload the first photo!</div>`}
    `;

    $('#copy-code').onclick = () => copyText(ev.code, 'Event code copied');
    if (isCreator) {
      $('#lock-event-btn').onclick = () => {
        openModalForm(ev.is_locked ? 'Manage Event Lock' : 'Lock Event with Password', `
          <form>
            <label>New Event Password (leave empty to remove lock)
              <div style="display:flex;gap:.5rem;margin-top:.35rem">
                <input id="modal-ev-pw" name="password" placeholder="Min 4 chars, or leave blank to unlock" minlength="4" style="margin:0">
                <button id="modal-gen-pw" class="btn ghost sm" type="button">Generate</button>
              </div>
            </label>
            <button class="btn" type="submit" style="width:100%">Save Lock Settings</button>
          </form>
        `, async (body) => {
          const res = await api(`/events/${ev.code}/lock`, { method: 'PUT', body });
          toast(res.locked ? 'Event locked with new password' : 'Event unlocked (now open)');
          closeModal();
          eventDetail(ev.code);
        });
        $('#modal-gen-pw').onclick = () => {
          const pw = generateEventPassword();
          $('#modal-ev-pw').value = pw;
          copyText(pw, 'Generated password');
        };
      };

      $('#delete-event').onclick = async () => {
        if (!confirm(`Delete "${ev.title}" and all its photos?`)) return;
        try { await api(`/events/${ev.code}`, { method: 'DELETE' }); toast('Event deleted'); location.hash = '#/events'; }
        catch (err) { toast(err.message); }
      };
    }

    const filesInput = $('#media-form input[type="file"]');
    filesInput.onchange = () => {
      const n = filesInput.files.length;
      $('#event-files-label').textContent = n ? `${n} file${n > 1 ? 's' : ''} selected` : 'Select photos / videos (up to 10)';
    };

    view.querySelectorAll('.item').forEach(el => {
      el.onclick = () => openViewer(media, Number(el.dataset.i), async (item) => {
        await api(`/events/media/${item.id}`, { method: 'DELETE' });
        toast('Media removed'); eventDetail(ev.code);
      });
    });

    $('#media-form').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await withBusy(e.target.querySelector('button[type="submit"]'), 'Uploading...', async () => {
          const r = await api(`/events/${ev.code}/media`, { method: 'POST', form: await normalizeFormMedia(e.target) });
          toast(`${r.count} file${r.count > 1 ? 's' : ''} uploaded`);
          eventDetail(ev.code);
        });
      } catch (err) { toast(err.message); }
    };
  } catch (err) {
    if (err.data?.locked) {
      const evInfo = err.data;
      view.innerHTML = `
        <a href="#/events" class="link">&larr; All events</a>
        <div class="panel" style="max-width:460px;margin:1.5rem auto;text-align:center">
          <div class="code-row" style="justify-content:center;margin-bottom:.75rem">
            <span class="code">${esc(evInfo.code || code)}</span>
            <span class="badge amber">&#128274; Locked Event</span>
          </div>
          <h2>${esc(evInfo.title || 'Protected Event')}</h2>
          <p class="sub" style="margin-bottom:1.2rem">Hosted by ${esc(evInfo.creator || 'Student')}. Enter the event password to view &amp; upload photos.</p>
          <form id="unlock-form" style="display:grid;gap:.8rem;text-align:left">
            <label>Event password
              <input name="password" type="password" placeholder="Enter event password" required autofocus>
            </label>
            <button class="btn accent" type="submit">Unlock Event</button>
          </form>
        </div>
      `;
      $('#unlock-form').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await withBusy(e.target.querySelector('button[type="submit"]'), 'Unlocking...', async () => {
            const password = new FormData(e.target).get('password');
            const res = await api(`/events/${evInfo.code || code}/unlock`, { method: 'POST', body: { password } });
            setEventToken(evInfo.code || code, res.eventToken);
            toast('Event unlocked');
            eventDetail(evInfo.code || code);
          });
        } catch (uErr) { toast(uErr.message); }
      };
      return;
    }
    view.innerHTML = `<div class="empty">${esc(err.message)}<br><br><a href="#/events" class="link">Back to events</a></div>`;
  }
}

async function studentsView() {
  view.innerHTML = `
    <div class="head">
      <div><h2>Campus Directory</h2><p class="sub">Find batchmates by branch, year, name, or scan their Profile QR.</p></div>
      <button id="open-qr-btn" class="btn accent" type="button">Scan Batchmate QR</button>
    </div>
    <div class="toolbar">
      <input id="stu-q" class="search-input" placeholder="Search name, enrollment, or bio...">
      <select id="stu-branch">
        <option value="">All branches</option>
        <option>CSE</option><option>IT</option><option>ECE</option><option>EE</option>
        <option>ME</option><option>CE</option><option>AI &amp; DS</option><option>MBA</option>
      </select>
      <select id="stu-year">
        <option value="">All years</option><option>1st</option><option>2nd</option><option>3rd</option><option>4th</option>
      </select>
    </div>
    <div id="student-results"></div>
  `;

  $('#open-qr-btn').onclick = openQrScanner;

  async function loadStudents() {
    const params = new URLSearchParams({ q: $('#stu-q').value, branch: $('#stu-branch').value, year: $('#stu-year').value });
    const users = await api('/users?' + params.toString());
    $('#student-results').innerHTML = users.length ? `
      <div class="student-grid">
        ${users.map((u, i) => `
          <button class="student-card" data-id="${u.id}" style="--i:${i}" type="button">
            <div class="student-top">
              ${avatar(u, 'avatar-sm')}
              <div><h3>${esc(u.name)}</h3><small>${esc(u.enrollment)}</small></div>
            </div>
            <div class="badges">
              ${u.branch ? `<span class="badge">${esc(u.branch)}</span>` : ''}
              ${u.year ? `<span class="badge amber">${esc(u.year)} Year</span>` : ''}
            </div>
            <p class="student-bio">${esc(u.bio) || 'SISTEC student'}</p>
          </button>
        `).join('')}
      </div>
    ` : `<div class="empty">No students match those filters.</div>`;

    view.querySelectorAll('.student-card').forEach(c => { c.onclick = () => { location.hash = '#/student/' + c.dataset.id; }; });
  }

  let debounce;
  $('#stu-q').oninput = () => { clearTimeout(debounce); debounce = setTimeout(loadStudents, 220); };
  $('#stu-branch').onchange = loadStudents;
  $('#stu-year').onchange = loadStudents;
  await loadStudents();
}

async function studentDetailView(id) {
  try {
    const { user: u, stories, events } = await api('/users/' + id);
    view.innerHTML = `
      <a href="#/students" class="link">&larr; All students</a>
      <div class="profile-grid" style="margin-top:.8rem">
        <div class="panel">
          <div class="profile">
            ${avatar(u)}
            <div>
              <h2>${esc(u.name)}</h2>
              <p class="sub" style="margin-bottom:.4rem">${esc(u.enrollment)} &middot; ${esc(u.branch || '')} &middot; ${esc(u.year || '')} Year</p>
              <p>${esc(u.bio) || 'No bio added yet.'}</p>
            </div>
          </div>
        </div>
        <div id="student-qr-wrap"></div>
      </div>

      <h3 style="margin:1.6rem 0 .8rem">Active Stories (${stories.length})</h3>
      <div id="stu-stories"></div>
      <h3 style="margin:1.6rem 0 .8rem">Events Created (${events.length})</h3>
      <div id="stu-events"></div>
    `;
    renderQrCard($('#student-qr-wrap'), u.id);
    renderStoriesGrid($('#stu-stories'), stories, { emptyText: 'No active stories in the last 24 hours.' });
    renderEventCards($('#stu-events'), events, 'No events created yet.');
  } catch (err) {
    view.innerHTML = `<div class="empty">${esc(err.message)}<br><br><a href="#/students" class="link">Back to directory</a></div>`;
  }
}

function profileView() {
  let avatarGender = me.avatar?.includes('female-') ? 'female' : 'male';
  let selectedPreset = me.avatar?.startsWith('/img/avatars/') ? me.avatar : '';

  view.innerHTML = `
    <div class="profile-grid">
      <div class="panel">
        <div class="profile">
          <div id="profile-avatar-wrap">${avatar(me)}</div>
          <div>
            <h2>${esc(me.name)}</h2>
            <p class="sub" style="margin-bottom:.4rem">${esc(me.enrollment)} &middot; ${esc(me.branch || '')} &middot; ${esc(me.year || '')} Year</p>
            <p>${esc(me.bio) || 'Add a short bio below so classmates know what you are into.'}</p>
          </div>
        </div>

        <div class="avatar-picker-box">
          <div class="avatar-picker-head">
            <div>
              <b style="font-size:.95rem">Choose Character Avatar</b>
              <small style="display:block;color:var(--muted);font-size:.8rem">Use a Male or Female character instead of showing your face.</small>
            </div>
            <div class="avatar-tabs">
              <button type="button" class="avatar-tab ${avatarGender === 'male' ? 'active' : ''}" data-gender="male">Male</button>
              <button type="button" class="avatar-tab ${avatarGender === 'female' ? 'active' : ''}" data-gender="female">Female</button>
            </div>
          </div>
          <div id="avatar-preset-grid" class="avatar-grid"></div>
        </div>

        <form id="profile-form" class="profile-form">
          <input type="hidden" name="avatarPreset" value="${esc(selectedPreset)}">
          <label>Full name<input name="name" value="${esc(me.name)}" required></label>
          <div class="row">
            <label>Branch<input name="branch" value="${esc(me.branch || '')}"></label>
            <label>Year<input name="year" value="${esc(me.year || '')}"></label>
          </div>
          <label>Bio<textarea name="bio" rows="3" maxlength="200">${esc(me.bio || '')}</textarea></label>
          <label>Or upload your own photo<input type="file" name="avatar" accept="image/*"></label>
          <button class="btn" type="submit">Save profile</button>
        </form>
      </div>

      <div id="my-qr-wrap"></div>
    </div>
  `;

  renderQrCard($('#my-qr-wrap'), me.id);

  const renderAvatarGrid = () => {
    const list = AVATAR_PRESETS[avatarGender];
    $('#avatar-preset-grid').innerHTML = list.map(a => `
      <button type="button" class="avatar-opt ${selectedPreset === a.src ? 'selected' : ''}" data-src="${a.src}">
        <img src="${a.src}" alt="${a.label}">
        <span>${a.label}</span>
      </button>
    `).join('');

    $('#avatar-preset-grid').querySelectorAll('.avatar-opt').forEach(btn => {
      btn.onclick = () => {
        selectedPreset = btn.dataset.src;
        $('#profile-form input[name="avatarPreset"]').value = selectedPreset;
        $('#profile-form input[name="avatar"]').value = '';
        $('#profile-avatar-wrap').innerHTML = `<img class="avatar" src="${selectedPreset}" alt="">`;
        renderAvatarGrid();
      };
    });
  };
  renderAvatarGrid();

  view.querySelectorAll('.avatar-tab').forEach(tab => {
    tab.onclick = () => {
      avatarGender = tab.dataset.gender;
      view.querySelectorAll('.avatar-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderAvatarGrid();
    };
  });

  $('#profile-form input[name="avatar"]').onchange = (e) => {
    const f = e.target.files[0];
    if (f) {
      selectedPreset = '';
      $('#profile-form input[name="avatarPreset"]').value = '';
      renderAvatarGrid();
      $('#profile-avatar-wrap').innerHTML = `<img class="avatar" src="${URL.createObjectURL(f)}" alt="Preview">`;
    }
  };

  $('#profile-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await withBusy(e.target.querySelector('button[type="submit"]'), 'Saving...', async () => {
        me = await api('/auth/me', { method: 'PUT', form: await normalizeFormMedia(e.target) });
        renderNav();
        toast('Profile saved');
        profileView();
      });
    } catch (err) { toast(err.message); }
  };
}

/* ---------- Admin Panel ---------- */
async function adminView() {
  if (me?.role !== 'admin') { view.innerHTML = `<div class="empty">Admin access required.</div>`; return; }

  let tab = 'users';
  const stats = await api('/admin/stats');

  view.innerHTML = `
    <div class="head"><div><h2>Admin Control Panel</h2><p class="sub">Manage all students, posts, stories, and campus events.</p></div></div>
    <div class="admin-stats">
      <div class="stat-card"><small>Total Users (${stats.admins} Admin)</small><strong>${stats.users}</strong></div>
      <div class="stat-card"><small>Campus Feed Posts</small><strong>${stats.posts}</strong></div>
      <div class="stat-card"><small>Stories (${stats.activeStories} Active 24h)</small><strong>${stats.stories}</strong></div>
      <div class="stat-card"><small>Events (${stats.eventMedia} Media)</small><strong>${stats.events}</strong></div>
    </div>
    <div class="pills" id="admin-tabs">
      ${['users', 'posts', 'stories', 'events'].map(t =>
        `<button type="button" class="pill ${t === 'users' ? 'active' : ''}" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`
      ).join('')}
    </div>
    <div id="admin-content"></div>
  `;

  async function renderTab() {
    const box = $('#admin-content');
    if (tab === 'users') {
      const users = await api('/admin/users');
      box.innerHTML = `<div class="toolbar"><input id="adm-user-q" class="search-input" placeholder="Search users by name, enrollment, or email..."></div><div id="adm-users-list" class="admin-list"></div>`;
      const drawUsers = (q = '') => {
        const s = q.trim().toLowerCase();
        const filtered = users.filter(u => !s || u.name.toLowerCase().includes(s) || u.enrollment.toLowerCase().includes(s) || u.email.toLowerCase().includes(s));
        $('#adm-users-list').innerHTML = filtered.map(u => `
          <div class="admin-row">
            <div class="admin-row-info">
              ${avatar(u, 'avatar-sm')}
              <div>
                <b>${esc(u.name)} <span class="badge ${u.role === 'admin' ? 'amber' : ''}">${esc(u.role.toUpperCase())}</span></b>
                <small>${esc(u.enrollment)} &middot; ${esc(u.email)} &middot; ${esc([u.branch, u.year ? u.year + ' Yr' : ''].filter(Boolean).join(' • '))}</small>
              </div>
            </div>
            <div class="admin-actions">
              <button class="btn ghost sm" data-edit-user="${u.id}" type="button">Edit</button>
              ${Number(u.id) !== Number(me.id) ? `<button class="btn danger sm" data-del-user="${u.id}" type="button">Delete</button>` : ''}
            </div>
          </div>
        `).join('') || `<div class="empty">No users found.</div>`;

        box.querySelectorAll('[data-edit-user]').forEach(btn => {
          btn.onclick = () => {
            const u = users.find(x => x.id === Number(btn.dataset.editUser));
            openModalForm('Edit User', `
              <form>
                <label>Name<input name="name" value="${esc(u.name)}" required></label>
                <div class="row">
                  <label>Enrollment<input name="enrollment" value="${esc(u.enrollment)}" required></label>
                  <label>Role<select name="role"><option value="student" ${u.role === 'student' ? 'selected' : ''}>Student</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></label>
                </div>
                <label>Email<input name="email" type="email" value="${esc(u.email)}" required></label>
                <div class="row">
                  <label>Branch<input name="branch" value="${esc(u.branch || '')}"></label>
                  <label>Year<input name="year" value="${esc(u.year || '')}"></label>
                </div>
                <label>Bio<textarea name="bio" rows="2">${esc(u.bio || '')}</textarea></label>
                <label>New Password (optional)<input name="password" type="password" minlength="6" placeholder="Leave blank to keep current"></label>
                <button class="btn" type="submit" style="width:100%">Save Changes</button>
              </form>
            `, async (body) => {
              await api(`/admin/users/${u.id}`, { method: 'PUT', body });
              if (Number(u.id) === Number(me.id)) { me = await api('/auth/me'); renderNav(); }
              toast('User updated'); closeModal(); adminView();
            });
          };
        });

        box.querySelectorAll('[data-del-user]').forEach(btn => {
          btn.onclick = async () => {
            if (!confirm('Delete this user and all their content?')) return;
            try { await api(`/admin/users/${btn.dataset.delUser}`, { method: 'DELETE' }); toast('User deleted'); adminView(); }
            catch (err) { toast(err.message); }
          };
        });
      };
      drawUsers();
      $('#adm-user-q').oninput = (e) => drawUsers(e.target.value);
    } else if (tab === 'posts') {
      const posts = await api('/admin/posts');
      box.innerHTML = `<div class="admin-list">${posts.map(p => `
        <div class="admin-row">
          <div class="admin-row-info">
            ${p.file ? (p.type === 'video' ? `<video class="admin-thumb" src="${esc(p.file)}" muted></video>` : `<img class="admin-thumb" src="${esc(p.file)}" alt="">`) : ''}
            <div><b>${esc(p.name)} <span class="badge cat-${esc(p.category.split(' ')[0])}">${esc(p.category)}</span></b><small>${esc(p.body || '(Media only)')} &middot; &#10084; ${p.like_count}</small></div>
          </div>
          <div class="admin-actions"><button class="btn ghost sm" data-edit-post="${p.id}" type="button">Edit</button><button class="btn danger sm" data-del-post="${p.id}" type="button">Delete</button></div>
        </div>
      `).join('') || `<div class="empty">No posts yet.</div>`}</div>`;

      box.querySelectorAll('[data-edit-post]').forEach(btn => {
        btn.onclick = () => {
          const p = posts.find(x => x.id === Number(btn.dataset.editPost));
          openModalForm('Edit Post', `
            <form>
              <label>Category<select name="category">${['General', 'Club', 'Hackathon', 'Placement', 'Lost & Found'].map(c => `<option ${p.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
              <label>Body<textarea name="body" rows="4" maxlength="600">${esc(p.body)}</textarea></label>
              <button class="btn" type="submit" style="width:100%">Save Post</button>
            </form>
          `, async (body) => { await api(`/admin/posts/${p.id}`, { method: 'PUT', body }); toast('Post updated'); closeModal(); renderTab(); });
        };
      });
      box.querySelectorAll('[data-del-post]').forEach(btn => {
        btn.onclick = async () => {
          if (!confirm('Delete this post?')) return;
          try { await api(`/admin/posts/${btn.dataset.delPost}`, { method: 'DELETE' }); toast('Post deleted'); renderTab(); }
          catch (err) { toast(err.message); }
        };
      });
    } else if (tab === 'stories') {
      const stories = await api('/admin/stories');
      box.innerHTML = `<div class="admin-list">${stories.map(s => `
        <div class="admin-row">
          <div class="admin-row-info">
            ${s.type === 'video' ? `<video class="admin-thumb" src="${esc(s.file)}" muted></video>` : `<img class="admin-thumb" src="${esc(s.file)}" alt="">`}
            <div><b>${esc(s.name)} <span class="badge ${s.is_active ? '' : 'amber'}">${s.is_active ? 'Active' : 'Expired'}</span></b><small>${esc(s.caption || '(No caption)')} &middot; &#10084; ${s.like_count} &middot; &#128172; ${s.comment_count}</small></div>
          </div>
          <div class="admin-actions"><button class="btn ghost sm" data-edit-story="${s.id}" type="button">Edit</button><button class="btn danger sm" data-del-story="${s.id}" type="button">Delete</button></div>
        </div>
      `).join('') || `<div class="empty">No stories yet.</div>`}</div>`;

      box.querySelectorAll('[data-edit-story]').forEach(btn => {
        btn.onclick = () => {
          const s = stories.find(x => x.id === Number(btn.dataset.editStory));
          openModalForm('Edit Story Caption', `<form><label>Caption<input name="caption" value="${esc(s.caption || '')}" maxlength="200"></label><button class="btn" type="submit" style="width:100%">Save Story</button></form>`,
            async (body) => { await api(`/admin/stories/${s.id}`, { method: 'PUT', body }); toast('Story updated'); closeModal(); renderTab(); });
        };
      });
      box.querySelectorAll('[data-del-story]').forEach(btn => {
        btn.onclick = async () => {
          if (!confirm('Delete this story permanently?')) return;
          try { await api(`/admin/stories/${btn.dataset.delStory}`, { method: 'DELETE' }); toast('Story deleted'); renderTab(); }
          catch (err) { toast(err.message); }
        };
      });
    } else if (tab === 'events') {
      const events = await api('/admin/events');
      box.innerHTML = `<div class="admin-list">${events.map(ev => `
        <div class="admin-row">
          <div class="admin-row-info"><span class="code">${esc(ev.code)}</span><div><b>${esc(ev.title)}</b><small>By ${esc(ev.creator)} &middot; ${ev.event_date || 'No date'} &middot; ${ev.media_count} media</small></div></div>
          <div class="admin-actions"><a class="btn ghost sm" href="#/event/${esc(ev.code)}">Open</a><button class="btn ghost sm" data-edit-ev="${ev.id}" type="button">Edit</button><button class="btn danger sm" data-del-ev="${ev.id}" type="button">Delete</button></div>
        </div>
      `).join('') || `<div class="empty">No events yet.</div>`}</div>`;

      box.querySelectorAll('[data-edit-ev]').forEach(btn => {
        btn.onclick = () => {
          const ev = events.find(x => x.id === Number(btn.dataset.editEv));
          openModalForm('Edit Event', `
            <form>
              <label>Title<input name="title" value="${esc(ev.title)}" required></label>
              <div class="row"><label>Code<input name="code" value="${esc(ev.code)}" maxlength="8" required></label><label>Date<input name="event_date" type="date" value="${esc(ev.event_date || '')}"></label></div>
              <label>Description<textarea name="description" rows="2">${esc(ev.description || '')}</textarea></label>
              <button class="btn" type="submit" style="width:100%">Save Event</button>
            </form>
          `, async (body) => { await api(`/admin/events/${ev.id}`, { method: 'PUT', body }); toast('Event updated'); closeModal(); renderTab(); });
        };
      });
      box.querySelectorAll('[data-del-ev]').forEach(btn => {
        btn.onclick = async () => {
          if (!confirm('Delete this event and all its media?')) return;
          try { await api(`/admin/events/${btn.dataset.delEv}`, { method: 'DELETE' }); toast('Event deleted'); renderTab(); }
          catch (err) { toast(err.message); }
        };
      });
    }
  }

  $('#admin-tabs').querySelectorAll('.pill').forEach(p => {
    p.onclick = () => { $('#admin-tabs').querySelectorAll('.pill').forEach(x => x.classList.remove('active')); p.classList.add('active'); tab = p.dataset.tab; renderTab(); };
  });

  await renderTab();
}

/* ---------- Navigation & Router ---------- */
function renderNav() {
  if (!me) return;
  const isAdmin = me.role === 'admin';
  const items = NAV_ITEMS.filter(n => !n.adminOnly || isAdmin);
  const links = (size) => items.map(n => `
    <a href="#/${n.id}" data-nav="${n.id}">
      <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${n.icon}</svg>
      <span>${n.label}</span>
    </a>
  `).join('');

  $('.desktop-nav').innerHTML = links(16);
  $('.mobile-nav').innerHTML = links(20);
  $('.mobile-nav').classList.toggle('has-admin', isAdmin);
  $('#topbar-user').innerHTML = `${avatar(me, 'avatar-xs')}<span>${esc(me.name.split(' ')[0])}</span>`;
}

async function route() {
  if (!me) return;
  const defaultRoute = me.role === 'admin' ? '#/admin' : '#/feed';
  const [, page, arg] = (location.hash || defaultRoute).split('/');
  const activeNav = page === 'event' ? 'events' : page === 'student' ? 'students' : (page || (me.role === 'admin' ? 'admin' : 'feed'));
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === activeNav));

  view.classList.remove('view-animate');
  void view.offsetWidth;
  view.classList.add('view-animate');

  try {
    if (page === 'stories') await storiesView();
    else if (page === 'events') await eventsView();
    else if (page === 'event') await eventDetail(arg);
    else if (page === 'students') await studentsView();
    else if (page === 'student') await studentDetailView(arg);
    else if (page === 'profile') profileView();
    else if (page === 'admin') await adminView();
    else await feedView();
  } catch (err) { toast(err.message); }
}
window.addEventListener('hashchange', route);

async function boot() {
  if (localStorage.token && !me) {
    try { me = await api('/auth/me'); } catch { localStorage.removeItem('token'); }
  }
  $('#auth').classList.toggle('hidden', !!me);
  $('#app').classList.toggle('hidden', !me);
  if (me) { renderNav(); route(); }
}

/* ---------- PWA App Install & Service Worker ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  $('#install-app-btn')?.classList.remove('hidden');
});

$('#install-app-btn')?.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === 'accepted') toast('Installing SISTEC Connect app...');
  deferredPrompt = null;
  $('#install-app-btn')?.classList.add('hidden');
});

boot();
