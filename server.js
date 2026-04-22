require('dotenv').config();
const express = require('express');
const multer  = require('multer');
const ftp     = require('basic-ftp');
const path    = require('path');
const fs      = require('fs');
const { v4: uuidv4 } = require('uuid');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_FILE = path.join(__dirname, 'data', 'project.json');
const TEMP_DIR  = path.join(__dirname, 'temp');

if (!fs.existsSync(TEMP_DIR))                     fs.mkdirSync(TEMP_DIR, { recursive: true });
if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });

const upload = multer({ dest: TEMP_DIR });

// ── MIME helpers ──────────────────────────────────────────────────────────────

const MIME_MAP = {
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif',
  webp:'image/webp', svg:'image/svg+xml', bmp:'image/bmp',
  pdf:'application/pdf',
  doc:'application/msword',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt:'application/vnd.ms-powerpoint',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip:'application/zip', rar:'application/x-rar-compressed', '7z':'application/x-7z-compressed',
  txt:'text/plain', csv:'text/csv',
  mp4:'video/mp4', mov:'video/quicktime', avi:'video/x-msvideo',
  mp3:'audio/mpeg', wav:'audio/wav',
};
const IMAGE_EXTS = new Set(['jpg','jpeg','png','gif','webp','svg','bmp']);

function extOf(f)      { return (f||'').split('.').pop().toLowerCase(); }
function mimeFor(f)    { return MIME_MAP[extOf(f)] || 'application/octet-stream'; }
function isImageFile(f){ return IMAGE_EXTS.has(extOf(f)); }

// ── Single-project data helpers ───────────────────────────────────────────────

const DEFAULT_PROJECT = {
  name: 'My Project', client: '', createdAt: new Date().toISOString(),
  phases: [], materials: [], services: [],
};

function readProject() {
  if (!fs.existsSync(DATA_FILE)) return { ...DEFAULT_PROJECT };
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}
function writeProject(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function findAndRemoveFile(project, filename) {
  for (const sec of (project.sections || [])) {
    for (const row of (sec.rows || [])) {
      const arr = row.files || [];
      const idx = arr.findIndex(f => f.filename === filename);
      if (idx !== -1) { const e = arr[idx]; arr.splice(idx, 1); return e; }
    }
  }
  return null;
}
function findFile(project, filename) {
  for (const sec of (project.sections || [])) {
    for (const row of (sec.rows || [])) {
      const found = (row.files || []).find(f => f.filename === filename);
      if (found) return found;
    }
  }
  return null;
}

// ── FTP helpers ───────────────────────────────────────────────────────────────

async function ftpConnect() {
  const client = new ftp.Client();
  client.ftp.verbose = false;
  await client.access({
    host:     process.env.FTP_HOST,
    port:     parseInt(process.env.FTP_PORT) || 21,
    user:     process.env.FTP_USER,
    password: process.env.FTP_PASSWORD,
    secure:   process.env.FTP_SECURE === 'true',
  });
  return client;
}
async function ensureFtpDir(client, dir) {
  try { await client.ensureDir(dir); } catch { /* already exists */ }
}

// ── Single project CRUD ───────────────────────────────────────────────────────

app.get('/api/project', (_req, res) => {
  res.json(readProject());
});

app.put('/api/project', (req, res) => {
  const current = readProject();
  const updated = { ...current, ...req.body };
  writeProject(updated);
  res.json(updated);
});

// ── File upload → FTP ─────────────────────────────────────────────────────────

app.post('/api/project/files', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });

  const originalName = req.file.originalname || 'file';
  const ext          = path.extname(originalName) || '';
  const filename     = `${Date.now()}-${uuidv4().slice(0, 8)}${ext}`;
  const remoteDir    = process.env.FTP_IMAGES_DIR || '/project-files';
  const remotePath   = `${remoteDir}/${filename}`;

  let client;
  try {
    client = await ftpConnect();
    await ensureFtpDir(client, remoteDir);
    await client.uploadFrom(req.file.path, remotePath);

    const baseUrl = process.env.FTP_IMAGES_BASE_URL
      ? process.env.FTP_IMAGES_BASE_URL.replace(/\/$/, '')
      : '';
    const url = baseUrl ? `${baseUrl}/${filename}` : `/api/project/files/${filename}`;

    res.json({
      filename, originalName, remotePath, url,
      mime:        mimeFor(originalName),
      isImage:     isImageFile(originalName),
      title:       (req.body.title       || '').trim(),
      description: (req.body.description || '').trim(),
      uploadedAt:  new Date().toISOString(),
    });
  } catch (err) {
    console.error('FTP upload error:', err.message);
    res.status(500).json({ error: 'FTP upload failed: ' + err.message });
  } finally {
    if (client) client.close();
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  }
});

// ── File proxy ────────────────────────────────────────────────────────────────

app.get('/api/project/files/:filename', async (req, res) => {
  const project  = readProject();
  const entry    = findFile(project, req.params.filename);
  const mime     = entry?.mime || mimeFor(req.params.filename);
  const origName = entry?.originalName || req.params.filename;
  const inline   = entry?.isImage || isImageFile(req.params.filename) || mime === 'application/pdf';

  const remoteDir  = process.env.FTP_IMAGES_DIR || '/project-files';
  const remotePath = `${remoteDir}/${req.params.filename}`;

  let client;
  try {
    client = await ftpConnect();
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(origName)}"`);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    await client.downloadTo(res, remotePath);
  } catch (err) {
    res.status(404).json({ error: 'File not found' });
  } finally {
    if (client) client.close();
  }
});

// ── Delete file ───────────────────────────────────────────────────────────────

app.delete('/api/project/files/:filename', async (req, res) => {
  const project = readProject();
  const entry   = findAndRemoveFile(project, req.params.filename);
  const remoteDir  = process.env.FTP_IMAGES_DIR || '/project-files';
  const remotePath = entry?.remotePath || `${remoteDir}/${req.params.filename}`;

  let client;
  try {
    client = await ftpConnect();
    await client.remove(remotePath);
  } catch (err) {
    console.warn('FTP delete warning:', err.message);
  } finally {
    if (client) client.close();
  }

  writeProject(project);
  res.json({ success: true });
});

// ── FTP test ──────────────────────────────────────────────────────────────────

app.get('/api/ftp/test', async (_req, res) => {
  let client;
  try {
    client = await ftpConnect();
    const list = await client.list('/');
    res.json({ connected: true, rootItems: list.length });
  } catch (err) {
    res.status(500).json({ connected: false, error: err.message });
  } finally {
    if (client) client.close();
  }
});

// ── SPA + global error handler ────────────────────────────────────────────────

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Project Dashboard → http://localhost:${PORT}`);
});
