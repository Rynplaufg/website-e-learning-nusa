import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import {
  db,
  initDatabase,
  closeDatabase,
  logActivity,
  UPLOADS_DIR,
  MATERIALS_DIR,
  SUBMISSIONS_DIR,
  ASSIGNMENTS_DIR,
} from './db.js';
import { signToken, requireAuth, requireRole } from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDatabase();

const app = express();
const PORT = Number(process.env.PORT || 3001);

const ALLOWED_CORS = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true;
app.use(cors({ origin: ALLOWED_CORS }));
app.use(express.json({ limit: '5mb' }));

// Allowed academic extensions; HTML/SVG/JS/executables are explicitly blocked (BB-42).
const ALLOWED_UPLOAD_EXTS = new Set([
  '.pdf',
  '.txt',
  '.md',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.mp4',
  '.webm',
  '.zip',
]);
const BLOCKED_UPLOAD_MIMES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/javascript',
  'application/javascript',
]);

const UPLOAD_FOLDER_MAP = {
  materials: MATERIALS_DIR,
  submissions: SUBMISSIONS_DIR,
  assignments: ASSIGNMENTS_DIR,
};

function createUploader(destDir) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (_req, file, cb) => {
      const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}-${safeName}`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const mime = String(file.mimetype || '').toLowerCase();
      if (!ALLOWED_UPLOAD_EXTS.has(ext) || BLOCKED_UPLOAD_MIMES.has(mime)) {
        const err = new Error('Jenis berkas tidak diizinkan demi keamanan.');
        err.status = 400;
        return cb(err);
      }
      cb(null, true);
    },
  });
}

const uploadMaterial = createUploader(MATERIALS_DIR);
const uploadSubmission = createUploader(SUBMISSIONS_DIR);
const uploadAssignment = createUploader(ASSIGNMENTS_DIR);

function unlinkUploadSafe(filePath) {
  if (!filePath || typeof filePath !== 'string' || !filePath.startsWith('/uploads/')) return;
  const rel = filePath.replace(/^\/uploads\//, '');
  const full = path.resolve(UPLOADS_DIR, rel);
  if (!full.startsWith(path.resolve(UPLOADS_DIR))) return;
  try {
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch {
    // Ignore cleanup errors if the file was already removed.
  }
}

// Validation helpers (BB-09, BB-11, BB-18, BB-28, BB-32, BB-38, BB-45, Data Declaration #4)
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const MAX_SHORT_TEXT = 160;
const MAX_MEDIUM_TEXT = 500;
const MAX_LONG_TEXT = 5000;
const MAX_PASSWORD_LEN = 128;

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function exceedsMaxLength(val, maxLen) {
  return typeof val === 'string' && val.trim().length > maxLen;
}

function isValidEmail(val) {
  return typeof val === 'string' && val.trim().length <= MAX_SHORT_TEXT && EMAIL_RE.test(val.trim());
}

function isValidHttpUrl(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  try {
    const parsed = new URL(val.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidDateString(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  return !Number.isNaN(new Date(val).getTime());
}

function parseStrictNumber(val) {
  if (val === '' || val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseOptionalPositiveInt(val) {
  if (val === undefined) return { provided: false, value: undefined };
  if (val === null || val === '') return { provided: true, value: null };
  const n = parseStrictNumber(val);
  if (n === null || !Number.isInteger(n) || n <= 0) return { provided: true, invalid: true };
  return { provided: true, value: n };
}

function parseJsonSafe(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

// In-memory sliding-window login rate limiter (BB-51)
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_PER_ACCOUNT = 5;
const MAX_FAILED_PER_IP = 15;
const failedLoginBuckets = new Map();

function pruneBucket(key, now) {
  const list = (failedLoginBuckets.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (list.length === 0) failedLoginBuckets.delete(key);
  else failedLoginBuckets.set(key, list);
  return list;
}

function isLoginRateLimited(ip, email) {
  const now = Date.now();
  const accList = pruneBucket(`acc:${ip}:${email}`, now);
  const ipList = pruneBucket(`ip:${ip}`, now);
  return accList.length >= MAX_FAILED_PER_ACCOUNT || ipList.length >= MAX_FAILED_PER_IP;
}

function recordFailedLogin(ip, email) {
  const now = Date.now();
  for (const key of [`acc:${ip}:${email}`, `ip:${ip}`]) {
    const list = pruneBucket(key, now);
    list.push(now);
    failedLoginBuckets.set(key, list);
  }
}

function clearFailedLogin(ip, email) {
  failedLoginBuckets.delete(`acc:${ip}:${email}`);
}

const RESET_WINDOW_MS = 15 * 60 * 1000;
const MAX_RESET_ATTEMPTS = 5;
const resetRateBuckets = new Map();

function isResetRateLimited(ip, email) {
  const now = Date.now();
  const key = `rst:${ip}:${email}`;
  const list = (resetRateBuckets.get(key) || []).filter((ts) => now - ts < RESET_WINDOW_MS);
  if (list.length === 0) resetRateBuckets.delete(key);
  else resetRateBuckets.set(key, list);
  return list.length >= MAX_RESET_ATTEMPTS;
}

function recordResetAttempt(ip, email) {
  const now = Date.now();
  const key = `rst:${ip}:${email}`;
  const list = (resetRateBuckets.get(key) || []).filter((ts) => now - ts < RESET_WINDOW_MS);
  list.push(now);
  resetRateBuckets.set(key, list);
}

function clearResetAttempts(ip, email) {
  resetRateBuckets.delete(`rst:${ip}:${email}`);
}

function unlinkSubjectUploads(subjectId) {
  const matFiles = db.prepare('SELECT file_path FROM materials WHERE subject_id = ?').all(subjectId);
  for (const mf of matFiles) unlinkUploadSafe(mf.file_path);

  const taskFiles = db.prepare('SELECT id, attachment_path FROM assignments WHERE subject_id = ?').all(subjectId);
  for (const tf of taskFiles) {
    unlinkUploadSafe(tf.attachment_path);
    const subFiles = db.prepare('SELECT file_path FROM submissions WHERE assignment_id = ?').all(tf.id);
    for (const sf of subFiles) unlinkUploadSafe(sf.file_path);
  }
}

// Resource ownership helpers (BB-29, BB-39, BB-40, BB-41)
function getAccessibleSubjectIds(user) {
  if (user.role === 'admin') {
    return db.prepare('SELECT id FROM subjects').all().map((r) => r.id);
  }
  if (user.role === 'guru') {
    return db
      .prepare('SELECT id FROM subjects WHERE teacher_id = ?')
      .all(user.id)
      .map((r) => r.id);
  }
  if (!user.class_id) return [];
  return db
    .prepare('SELECT id FROM subjects WHERE class_id = ?')
    .all(user.class_id)
    .map((r) => r.id);
}

function canAccessSubject(user, subjectId) {
  if (user.role === 'admin') return true;
  const sub = db.prepare('SELECT class_id, teacher_id FROM subjects WHERE id = ?').get(subjectId);
  if (!sub) return false;
  if (user.role === 'guru') return sub.teacher_id === user.id;
  return Boolean(user.class_id) && sub.class_id === user.class_id;
}

function canManageSubject(user, subjectId) {
  if (user.role === 'admin') return true;
  if (user.role !== 'guru') return false;
  const sub = db.prepare('SELECT teacher_id FROM subjects WHERE id = ?').get(subjectId);
  return Boolean(sub) && sub.teacher_id === user.id;
}

// Authenticated file downloads with ownership verification (BB-43)
app.get('/uploads/:folder/:filename', requireAuth, (req, res) => {
  const { folder, filename } = req.params;
  const baseDir = UPLOAD_FOLDER_MAP[folder];
  if (!baseDir || !filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(404).json({ error: 'Berkas tidak ditemukan.' });
  }

  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
    return res.status(403).json({ error: 'Berkas tidak diizinkan untuk diakses.' });
  }

  const fileUrlPath = `/uploads/${folder}/${filename}`;
  if (folder === 'submissions') {
    const sub = db
      .prepare(
        `SELECT sub.student_id, a.subject_id
         FROM submissions sub JOIN assignments a ON a.id = sub.assignment_id
         WHERE sub.file_path = ?`
      )
      .get(fileUrlPath);
    if (!sub) return res.status(404).json({ error: 'Berkas pengumpulan tidak ditemukan.' });
    const allowed =
      req.user.role === 'admin' ||
      (req.user.role === 'siswa' && sub.student_id === req.user.id) ||
      canManageSubject(req.user, sub.subject_id);
    if (!allowed) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses berkas ini.' });
    }
  } else if (folder === 'materials') {
    const mat = db.prepare('SELECT subject_id FROM materials WHERE file_path = ?').get(fileUrlPath);
    if (!mat) return res.status(404).json({ error: 'Berkas materi tidak ditemukan.' });
    if (!canAccessSubject(req.user, mat.subject_id)) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses materi ini.' });
    }
  } else if (folder === 'assignments') {
    const task = db.prepare('SELECT subject_id FROM assignments WHERE attachment_path = ?').get(fileUrlPath);
    if (!task) return res.status(404).json({ error: 'Lampiran tugas tidak ditemukan.' });
    if (!canAccessSubject(req.user, task.subject_id)) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses lampiran ini.' });
    }
  }

  const fullPath = path.resolve(baseDir, filename);
  if (!fullPath.startsWith(path.resolve(baseDir)) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Berkas tidak ditemukan di penyimpanan.' });
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${path.basename(filename)}"`);
  return res.sendFile(fullPath);
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', school: 'SMA Nusa Merah Putih' });
});

app.get('/api/public/classes', (_req, res) => {
  const rows = db
    .prepare('SELECT id, name, grade_level, academic_year FROM classes ORDER BY grade_level, name')
    .all();
  res.json(rows);
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, role, identity_number, class_id } = req.body || {};
  if (!isNonEmptyString(name) || !isNonEmptyString(email) || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Nama lengkap, email, dan kata sandi wajib diisi dengan teks yang valid.' });
  }
  if (exceedsMaxLength(name, MAX_SHORT_TEXT) || exceedsMaxLength(email, MAX_SHORT_TEXT)) {
    return res.status(400).json({ error: `Nama dan email maksimal ${MAX_SHORT_TEXT} karakter.` });
  }
  if (identity_number !== undefined && identity_number !== null && typeof identity_number !== 'string') {
    return res.status(400).json({ error: 'Nomor induk harus berupa teks.' });
  }
  if (exceedsMaxLength(identity_number, 64)) {
    return res.status(400).json({ error: 'Nomor induk maksimal 64 karakter.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (password.length < 6 || password.length > MAX_PASSWORD_LEN) {
    return res.status(400).json({ error: `Kata sandi harus terdiri dari 6 sampai ${MAX_PASSWORD_LEN} karakter.` });
  }
  if (role !== undefined && role !== null && role !== '' && role !== 'siswa') {
    return res.status(403).json({
      error: 'Registrasi publik hanya diperbolehkan untuk peran siswa. Akun guru dan admin dibuat oleh Admin Sekolah.',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
    return res.status(409).json({ error: 'Alamat email tersebut sudah terdaftar.' });
  }

  const parsedClass = parseOptionalPositiveInt(class_id);
  if (parsedClass.invalid) {
    return res.status(400).json({ error: 'ID kelas tidak valid.' });
  }
  let resolvedClassId = null;
  if (parsedClass.value) {
    const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(parsedClass.value);
    if (!cls) return res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });
    resolvedClassId = cls.id;
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, role, identity_number, class_id) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      name.trim(),
      normalizedEmail,
      hash,
      'siswa',
      (identity_number || '').trim(),
      resolvedClassId
    );

  const user = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`
    )
    .get(Number(info.lastInsertRowid));

  logActivity({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'register',
    detail: 'Mendaftar akun baru dengan peran siswa',
  });

  res.status(201).json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!isNonEmptyString(email) || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Masukkan email dan kata sandi.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const ip = req.ip || req.socket?.remoteAddress || 'local';

  if (isLoginRateLimited(ip, normalizedEmail)) {
    res.setHeader('Retry-After', String(Math.ceil(LOGIN_WINDOW_MS / 1000)));
    return res.status(429).json({
      error: 'Terlalu banyak percobaan masuk gagal. Silakan coba lagi beberapa menit lagi.',
    });
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    recordFailedLogin(ip, normalizedEmail);
    return res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
  }

  clearFailedLogin(ip, normalizedEmail);

  const user = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`
    )
    .get(row.id);

  logActivity({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'login',
    detail: `Masuk ke portal sebagai ${user.role}`,
  });

  res.json({ token: signToken(user), user });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Self-service password change (Lampiran Other Checks #5)
app.put('/api/auth/change-password', requireAuth, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (typeof current_password !== 'string' || !current_password || typeof new_password !== 'string' || !new_password) {
    return res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
  }
  if (new_password.length < 6 || new_password.length > MAX_PASSWORD_LEN) {
    return res.status(400).json({ error: `Kata sandi baru harus terdiri dari 6 sampai ${MAX_PASSWORD_LEN} karakter.` });
  }
  if (new_password === current_password) {
    return res.status(400).json({ error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' });
  }

  const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!row || !bcrypt.compareSync(current_password, row.password_hash)) {
    return res.status(401).json({ error: 'Kata sandi saat ini tidak sesuai.' });
  }

  const nextHash = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, req.user.id);

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'ganti_sandi',
    detail: 'Memperbarui kata sandi akun secara mandiri',
  });

  res.json({ updated: true, message: 'Kata sandi berhasil diperbarui.' });
});

// Forgot password: generates a 6-digit recovery code viewable by Admin Tata Usaha (offline-safe)
app.post('/api/auth/forgot-password', (req, res) => {
  const { email } = req.body || {};
  if (!isNonEmptyString(email) || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Masukkan alamat email terdaftar dengan format yang valid.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const ip = req.ip || req.socket?.remoteAddress || 'local';
  if (isResetRateLimited(ip, normalizedEmail)) {
    return res.status(429).json({
      error: 'Terlalu banyak permintaan reset sandi. Silakan coba kembali beberapa menit lagi.',
    });
  }
  recordResetAttempt(ip, normalizedEmail);

  const userRow = db.prepare('SELECT id, name, email, role FROM users WHERE email = ?').get(normalizedEmail);
  if (userRow) {
    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = bcrypt.hashSync(code, 10);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    db.prepare(
      "UPDATE password_reset_requests SET used_at = datetime('now', 'localtime') WHERE user_id = ? AND used_at IS NULL"
    ).run(userRow.id);

    db.prepare(
      `INSERT INTO password_reset_requests (user_id, email, reset_code, code_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(userRow.id, userRow.email, code, codeHash, expiresAt);

    logActivity({
      userId: userRow.id,
      userName: userRow.name,
      userRole: userRow.role,
      action: 'minta_reset_sandi',
      detail: 'Mengajukan permintaan kode pemulihan kata sandi',
    });
  }

  // Always return a generic response so account existence is never leaked.
  res.json({
    requested: true,
    message:
      'Permintaan pemulihan telah dicatat. Jika email terdaftar, hubungi Admin Tata Usaha untuk memperoleh kode pemulihan 6 digit.',
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const { email, code, new_password } = req.body || {};
  if (!isNonEmptyString(email) || !isValidEmail(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (typeof code !== 'string' && typeof code !== 'number') {
    return res.status(400).json({ error: 'Kode pemulihan 6 digit wajib diisi.' });
  }
  const cleanCode = String(code).trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return res.status(400).json({ error: 'Kode pemulihan harus berupa 6 digit angka.' });
  }
  if (typeof new_password !== 'string' || new_password.length < 6 || new_password.length > MAX_PASSWORD_LEN) {
    return res.status(400).json({ error: `Kata sandi baru harus terdiri dari 6 sampai ${MAX_PASSWORD_LEN} karakter.` });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const ip = req.ip || req.socket?.remoteAddress || 'local';
  if (isResetRateLimited(ip, `verify:${normalizedEmail}`)) {
    return res.status(429).json({
      error: 'Terlalu banyak percobaan kode pemulihan gagal. Silakan coba lagi nanti.',
    });
  }

  const reqRow = db
    .prepare(
      `SELECT prr.*, u.name as user_name, u.role as user_role
       FROM password_reset_requests prr
       JOIN users u ON u.id = prr.user_id
       WHERE prr.email = ? AND prr.used_at IS NULL
       ORDER BY prr.id DESC LIMIT 1`
    )
    .get(normalizedEmail);

  const isExpired = !reqRow || new Date(reqRow.expires_at).getTime() < Date.now();
  if (!reqRow || isExpired || !bcrypt.compareSync(cleanCode, reqRow.code_hash)) {
    recordResetAttempt(ip, `verify:${normalizedEmail}`);
    return res.status(400).json({ error: 'Kode pemulihan tidak valid atau sudah kedaluwarsa.' });
  }

  clearResetAttempts(ip, `verify:${normalizedEmail}`);
  clearResetAttempts(ip, normalizedEmail);

  const nextHash = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, reqRow.user_id);
  db.prepare("UPDATE password_reset_requests SET used_at = datetime('now', 'localtime') WHERE id = ?").run(reqRow.id);

  logActivity({
    userId: reqRow.user_id,
    userName: reqRow.user_name,
    userRole: reqRow.user_role,
    action: 'reset_sandi',
    detail: 'Mengatur ulang kata sandi menggunakan kode pemulihan',
  });

  res.json({ reset: true, message: 'Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru.' });
});

app.get('/api/admin/password-resets', requireAuth, requireRole('admin'), (_req, res) => {
  const nowIso = new Date().toISOString();
  const rows = db
    .prepare(
      `SELECT prr.id, prr.user_id, prr.email, prr.reset_code, prr.expires_at, prr.created_at,
        u.name as user_name, u.role as user_role, u.identity_number
       FROM password_reset_requests prr
       JOIN users u ON u.id = prr.user_id
       WHERE prr.used_at IS NULL AND prr.expires_at > ?
       ORDER BY prr.id DESC`
    )
    .all(nowIso);
  res.json(rows);
});

app.get('/api/dashboard', requireAuth, (req, res) => {
  const user = req.user;
  const subjectIds = getAccessibleSubjectIds(user);

  const announcements = db
    .prepare(
      `SELECT fp.*, u.name as author_name, u.role as author_role, s.name as subject_name
       FROM forum_posts fp
       JOIN users u ON u.id = fp.author_id
       LEFT JOIN subjects s ON s.id = fp.subject_id
       WHERE fp.post_type = 'pengumuman'
       ORDER BY fp.is_pinned DESC, fp.created_at DESC
       LIMIT 4`
    )
    .all();

  if (user.role === 'siswa') {
    const subjects = user.class_id
      ? db
          .prepare(
            `SELECT s.*, u.name as teacher_name, c.name as class_name,
              (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id) as material_count,
              (SELECT COUNT(*) FROM material_progress mp JOIN materials m ON m.id = mp.material_id WHERE m.subject_id = s.id AND mp.student_id = ?) as completed_material_count,
              (SELECT COUNT(*) FROM assignments a WHERE a.subject_id = s.id) as assignment_count,
              (SELECT COUNT(*) FROM quizzes q WHERE q.subject_id = s.id) as quiz_count
             FROM subjects s
             LEFT JOIN users u ON u.id = s.teacher_id
             JOIN classes c ON c.id = s.class_id
             WHERE s.class_id = ?
             ORDER BY s.name`
          )
          .all(user.id, user.class_id)
      : [];

    const pendingAssignments = user.class_id
      ? db
          .prepare(
            `SELECT a.*, s.name as subject_name, s.code as subject_code, sub.id as submission_id, sub.score
             FROM assignments a
             JOIN subjects s ON s.id = a.subject_id
             LEFT JOIN submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
             WHERE s.class_id = ?
             ORDER BY a.due_date ASC`
          )
          .all(user.id, user.class_id)
      : [];

    const pendingQuizzes = user.class_id
      ? db
          .prepare(
            `SELECT q.*, s.name as subject_name, s.code as subject_code, qa.id as attempt_id, qa.percentage,
              (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) as question_count
             FROM quizzes q
             JOIN subjects s ON s.id = q.subject_id
             LEFT JOIN quiz_attempts qa ON qa.quiz_id = q.id AND qa.student_id = ?
             WHERE s.class_id = ?
             ORDER BY q.due_date ASC`
          )
          .all(user.id, user.class_id)
      : [];

    return res.json({
      role: 'siswa',
      subjects,
      pendingAssignments,
      pendingQuizzes,
      announcements,
    });
  }

  if (user.role === 'guru') {
    const subjects = db
      .prepare(
        `SELECT s.*, c.name as class_name,
          (SELECT COUNT(*) FROM users st WHERE st.class_id = s.class_id AND st.role = 'siswa') as student_count,
          (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id) as material_count,
          (SELECT COUNT(*) FROM assignments a WHERE a.subject_id = s.id) as assignment_count,
          (SELECT COUNT(*) FROM quizzes q WHERE q.subject_id = s.id) as quiz_count
         FROM subjects s
         JOIN classes c ON c.id = s.class_id
         WHERE s.teacher_id = ?
         ORDER BY c.name, s.name`
      )
      .all(user.id);

    const ungradedSubmissions = db
      .prepare(
        `SELECT sub.id, sub.assignment_id, sub.submitted_at, sub.is_late,
          u.name as student_name, a.title as assignment_title, s.name as subject_name, s.id as subject_id, c.name as class_name
         FROM submissions sub
         JOIN assignments a ON a.id = sub.assignment_id
         JOIN subjects s ON s.id = a.subject_id
         JOIN classes c ON c.id = s.class_id
         JOIN users u ON u.id = sub.student_id
         WHERE s.teacher_id = ? AND sub.score IS NULL
         ORDER BY sub.submitted_at ASC
         LIMIT 12`
      )
      .all(user.id);

    const ungradedQuizzes = db
      .prepare(
        `SELECT qa.id, qa.quiz_id, qa.submitted_at, u.name as student_name, q.title as quiz_title, s.name as subject_name
         FROM quiz_attempts qa
         JOIN quizzes q ON q.id = qa.quiz_id
         JOIN subjects s ON s.id = q.subject_id
         JOIN users u ON u.id = qa.student_id
         WHERE s.teacher_id = ? AND qa.needs_manual_grading = 1
         ORDER BY qa.submitted_at ASC
         LIMIT 10`
      )
      .all(user.id);

    const recentActivity =
      subjectIds.length > 0
        ? db
            .prepare(
              `SELECT al.*, s.name as subject_name
               FROM activity_logs al
               LEFT JOIN subjects s ON s.id = al.subject_id
               WHERE al.subject_id IN (${subjectIds.map(() => '?').join(',')}) OR al.user_id = ?
               ORDER BY al.id DESC LIMIT 10`
            )
            .all(...subjectIds, user.id)
        : [];

    return res.json({
      role: 'guru',
      subjects,
      ungradedSubmissions,
      ungradedQuizzes,
      recentActivity,
      announcements,
    });
  }

  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Peran pengguna tidak dikenali.' });
  }

  const counts = {
    totalUsers: db.prepare('SELECT COUNT(*) as c FROM users').get().c,
    totalAdmins: db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get().c,
    totalTeachers: db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'guru'").get().c,
    totalStudents: db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'siswa'").get().c,
    totalClasses: db.prepare('SELECT COUNT(*) as c FROM classes').get().c,
    totalSubjects: db.prepare('SELECT COUNT(*) as c FROM subjects').get().c,
    totalMaterials: db.prepare('SELECT COUNT(*) as c FROM materials').get().c,
    totalAssignments: db.prepare('SELECT COUNT(*) as c FROM assignments').get().c,
    totalQuizzes: db.prepare('SELECT COUNT(*) as c FROM quizzes').get().c,
  };

  const recentActivity = db
    .prepare(
      `SELECT al.*, s.name as subject_name
       FROM activity_logs al
       LEFT JOIN subjects s ON s.id = al.subject_id
       ORDER BY al.id DESC LIMIT 12`
    )
    .all();

  res.json({
    role: 'admin',
    counts,
    recentActivity,
    announcements,
  });
});

// Classes & Subjects
app.get('/api/classes', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*, u.name as homeroom_teacher_name,
        (SELECT COUNT(*) FROM users st WHERE st.class_id = c.id AND st.role = 'siswa') as student_count,
        (SELECT COUNT(*) FROM subjects s WHERE s.class_id = c.id) as subject_count
       FROM classes c
       LEFT JOIN users u ON u.id = c.homeroom_teacher_id
       ORDER BY c.grade_level, c.name`
    )
    .all();
  res.json(rows);
});

app.get('/api/subjects', requireAuth, (req, res) => {
  const user = req.user;
  let query = `
    SELECT s.*, c.name as class_name, c.grade_level, u.name as teacher_name,
      (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id) as material_count,
      (SELECT COUNT(*) FROM assignments a WHERE a.subject_id = s.id) as assignment_count,
      (SELECT COUNT(*) FROM quizzes q WHERE q.subject_id = s.id) as quiz_count,
      (SELECT COUNT(*) FROM users st WHERE st.class_id = s.class_id AND st.role = 'siswa') as student_count
    FROM subjects s
    JOIN classes c ON c.id = s.class_id
    LEFT JOIN users u ON u.id = s.teacher_id
  `;
  const params = [];
  if (user.role === 'guru') {
    query += ' WHERE s.teacher_id = ?';
    params.push(user.id);
  } else if (user.role === 'siswa') {
    if (!user.class_id) return res.json([]);
    query += ' WHERE s.class_id = ?';
    params.push(user.class_id);
  }
  query += ' ORDER BY c.name, s.name';

  const rows = db.prepare(query).all(...params);
  if (user.role === 'siswa') {
    const progressStmt = db.prepare(
      `SELECT COUNT(*) as c FROM material_progress mp
       JOIN materials m ON m.id = mp.material_id
       WHERE m.subject_id = ? AND mp.student_id = ?`
    );
    for (const row of rows) {
      row.completed_material_count = progressStmt.get(row.id, user.id).c;
    }
  }
  res.json(rows);
});

app.get('/api/subjects/:id', requireAuth, (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
  }
  const subject = db
    .prepare(
      `SELECT s.*, c.name as class_name, c.grade_level, c.academic_year, u.name as teacher_name, u.email as teacher_email
       FROM subjects s
       JOIN classes c ON c.id = s.class_id
       LEFT JOIN users u ON u.id = s.teacher_id
       WHERE s.id = ?`
    )
    .get(id);
  if (!subject) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
  if (!canAccessSubject(req.user, id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses mata pelajaran ini.' });
  }

  const students = db
    .prepare(
      "SELECT id, name, email, identity_number FROM users WHERE class_id = ? AND role = 'siswa' ORDER BY name"
    )
    .all(subject.class_id);

  res.json({ ...subject, students });
});

// Admin CRUD: Users, Classes, Subjects
app.get('/api/admin/users', requireAuth, requireRole('admin', 'guru'), (req, res) => {
  const { role } = req.query;
  let sql = `
    SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
    FROM users u
    LEFT JOIN classes c ON c.id = u.class_id
  `;
  const params = [];
  if (role && ['admin', 'guru', 'siswa'].includes(role)) {
    sql += ' WHERE u.role = ?';
    params.push(role);
  }
  sql += ' ORDER BY u.role, u.name';
  res.json(db.prepare(sql).all(...params));
});

app.post('/api/admin/users', requireAuth, requireRole('admin'), (req, res) => {
  const { name, email, password, role, identity_number, class_id } = req.body || {};
  if (!isNonEmptyString(name) || !isNonEmptyString(email) || typeof password !== 'string' || !['admin', 'guru', 'siswa'].includes(role)) {
    return res.status(400).json({ error: 'Lengkapi nama, email, kata sandi, dan peran pengguna.' });
  }
  if (exceedsMaxLength(name, MAX_SHORT_TEXT) || exceedsMaxLength(email, MAX_SHORT_TEXT) || exceedsMaxLength(identity_number, 64)) {
    return res.status(400).json({ error: `Panjang teks melebihi batas (nama/email maksimal ${MAX_SHORT_TEXT} karakter).` });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (password.length < 6 || password.length > MAX_PASSWORD_LEN) {
    return res.status(400).json({ error: `Kata sandi harus terdiri dari 6 sampai ${MAX_PASSWORD_LEN} karakter.` });
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
    return res.status(409).json({ error: 'Email sudah digunakan pengguna lain.' });
  }

  let resolvedClassId = null;
  if (role === 'siswa') {
    const parsedClass = parseOptionalPositiveInt(class_id);
    if (parsedClass.invalid) return res.status(400).json({ error: 'ID kelas tidak valid.' });
    if (parsedClass.value) {
      const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(parsedClass.value);
      if (!cls) return res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });
      resolvedClassId = cls.id;
    }
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, role, identity_number, class_id) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      name.trim(),
      normalizedEmail,
      hash,
      role,
      typeof identity_number === 'string' ? identity_number.trim() : '',
      resolvedClassId
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menambahkan akun ${role}: ${name.trim()}`,
  });

  const created = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`
    )
    .get(Number(info.lastInsertRowid));
  res.status(201).json(created);
});

app.put('/api/admin/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID pengguna tidak valid.' });
  }
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  const { name, email, password, role, identity_number, class_id } = req.body || {};
  if (name !== undefined && (!isNonEmptyString(name) || exceedsMaxLength(name, MAX_SHORT_TEXT))) {
    return res.status(400).json({ error: `Nama pengguna wajib diisi dan maksimal ${MAX_SHORT_TEXT} karakter.` });
  }
  if (email !== undefined && !isValidEmail(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (password !== undefined && password !== '' && (typeof password !== 'string' || password.length < 6 || password.length > MAX_PASSWORD_LEN)) {
    return res.status(400).json({ error: `Kata sandi baru harus terdiri dari 6 sampai ${MAX_PASSWORD_LEN} karakter.` });
  }
  if (role !== undefined && !['admin', 'guru', 'siswa'].includes(role)) {
    return res.status(400).json({ error: 'Peran pengguna tidak valid.' });
  }

  const nextRole = role !== undefined ? role : existing.role;
  const nextName = name !== undefined ? name.trim() : existing.name;
  const nextEmail = email !== undefined ? email.trim().toLowerCase() : existing.email;

  const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(nextEmail, id);
  if (dup) return res.status(409).json({ error: 'Email sudah digunakan oleh akun lain.' });

  let nextClassId = existing.class_id;
  if (nextRole !== 'siswa') {
    nextClassId = null;
  } else {
    const parsedClass = parseOptionalPositiveInt(class_id);
    if (parsedClass.invalid) return res.status(400).json({ error: 'ID kelas tidak valid.' });
    if (parsedClass.provided) {
      if (parsedClass.value) {
        const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(parsedClass.value);
        if (!cls) return res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });
      }
      nextClassId = parsedClass.value;
    }
  }

  const nextHash = password && password.length >= 6 ? bcrypt.hashSync(password, 10) : existing.password_hash;
  db.prepare(
    'UPDATE users SET name = ?, email = ?, password_hash = ?, role = ?, identity_number = ?, class_id = ? WHERE id = ?'
  ).run(
    nextName,
    nextEmail,
    nextHash,
    nextRole,
    identity_number !== undefined ? String(identity_number).trim() : existing.identity_number,
    nextClassId,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui data pengguna ${nextName}`,
  });

  const updated = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`
    )
    .get(id);
  res.json(updated);
});

app.delete('/api/admin/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID pengguna tidak valid.' });
  }
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
  }
  const existing = db.prepare('SELECT name, role FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  const subFiles = db.prepare('SELECT file_path FROM submissions WHERE student_id = ?').all(id);
  for (const sf of subFiles) unlinkUploadSafe(sf.file_path);

  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus akun ${existing.role}: ${existing.name}`,
  });
  res.json({ deleted: true });
});

app.post('/api/admin/classes', requireAuth, requireRole('admin'), (req, res) => {
  const { name, grade_level, academic_year, homeroom_teacher_id } = req.body || {};
  if (!isNonEmptyString(name) || !isNonEmptyString(grade_level)) {
    return res.status(400).json({ error: 'Nama kelas dan tingkat kelas wajib diisi.' });
  }
  if (exceedsMaxLength(name, 80) || exceedsMaxLength(grade_level, 20) || exceedsMaxLength(academic_year, 30)) {
    return res.status(400).json({ error: 'Panjang data kelas melebihi batas yang diizinkan.' });
  }
  if (db.prepare('SELECT id FROM classes WHERE name = ?').get(name.trim())) {
    return res.status(409).json({ error: 'Nama kelas sudah ada.' });
  }

  const parsedTeacher = parseOptionalPositiveInt(homeroom_teacher_id);
  if (parsedTeacher.invalid) return res.status(400).json({ error: 'ID wali kelas tidak valid.' });
  if (parsedTeacher.value) {
    const teacher = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'guru'").get(parsedTeacher.value);
    if (!teacher) return res.status(400).json({ error: 'Wali kelas yang dipilih tidak ditemukan.' });
  }

  const info = db
    .prepare(
      'INSERT INTO classes (name, grade_level, academic_year, homeroom_teacher_id) VALUES (?, ?, ?, ?)'
    )
    .run(
      name.trim(),
      grade_level.trim(),
      isNonEmptyString(academic_year) ? academic_year.trim() : '2026/2027',
      parsedTeacher.value ?? null
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menambahkan kelas baru ${name.trim()}`,
  });

  res.status(201).json(db.prepare('SELECT * FROM classes WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.put('/api/admin/classes/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID kelas tidak valid.' });
  }
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

  const { name, grade_level, academic_year, homeroom_teacher_id } = req.body || {};
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'Nama kelas tidak boleh kosong.' });
  }

  let nextHomeroom = existing.homeroom_teacher_id;
  const parsedTeacher = parseOptionalPositiveInt(homeroom_teacher_id);
  if (parsedTeacher.invalid) return res.status(400).json({ error: 'ID wali kelas tidak valid.' });
  if (parsedTeacher.provided) {
    if (parsedTeacher.value) {
      const teacher = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'guru'").get(parsedTeacher.value);
      if (!teacher) return res.status(400).json({ error: 'Wali kelas yang dipilih tidak ditemukan.' });
    }
    nextHomeroom = parsedTeacher.value;
  }

  const nextName = name !== undefined ? name.trim() : existing.name;
  const dup = db.prepare('SELECT id FROM classes WHERE name = ? AND id != ?').get(nextName, id);
  if (dup) return res.status(409).json({ error: 'Nama kelas sudah ada.' });

  db.prepare(
    'UPDATE classes SET name = ?, grade_level = ?, academic_year = ?, homeroom_teacher_id = ? WHERE id = ?'
  ).run(
    nextName,
    isNonEmptyString(grade_level) ? grade_level.trim() : existing.grade_level,
    isNonEmptyString(academic_year) ? academic_year.trim() : existing.academic_year,
    nextHomeroom,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui data kelas ${nextName}`,
  });

  res.json(db.prepare('SELECT * FROM classes WHERE id = ?').get(id));
});

app.delete('/api/admin/classes/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID kelas tidak valid.' });
  }
  const existing = db.prepare('SELECT name FROM classes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

  const classSubjects = db.prepare('SELECT id FROM subjects WHERE class_id = ?').all(id);
  for (const sub of classSubjects) unlinkSubjectUploads(sub.id);

  db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus kelas ${existing.name}`,
  });
  res.json({ deleted: true });
});

app.post('/api/admin/subjects', requireAuth, requireRole('admin'), (req, res) => {
  const { code, name, description, class_id, teacher_id, schedule } = req.body || {};
  const parsedClass = parseOptionalPositiveInt(class_id);
  if (!isNonEmptyString(code) || !isNonEmptyString(name) || !parsedClass.value) {
    return res.status(400).json({ error: 'Kode, nama mata pelajaran, dan kelas wajib diisi.' });
  }
  if (
    exceedsMaxLength(code, 32) ||
    exceedsMaxLength(name, MAX_SHORT_TEXT) ||
    exceedsMaxLength(schedule, MAX_SHORT_TEXT) ||
    exceedsMaxLength(description, MAX_LONG_TEXT)
  ) {
    return res.status(400).json({ error: 'Panjang teks mata pelajaran melebihi batas yang diizinkan.' });
  }
  const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(parsedClass.value);
  if (!cls) return res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });

  const parsedTeacher = parseOptionalPositiveInt(teacher_id);
  if (parsedTeacher.invalid) return res.status(400).json({ error: 'ID guru pengampu tidak valid.' });
  if (parsedTeacher.value) {
    const teacher = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'guru'").get(parsedTeacher.value);
    if (!teacher) return res.status(400).json({ error: 'Guru pengampu tidak ditemukan.' });
  }

  const info = db
    .prepare(
      'INSERT INTO subjects (code, name, description, class_id, teacher_id, schedule) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      code.trim().toUpperCase(),
      name.trim(),
      typeof description === 'string' ? description.trim() : '',
      cls.id,
      parsedTeacher.value ?? null,
      typeof schedule === 'string' ? schedule.trim() : ''
    );

  const subjectId = Number(info.lastInsertRowid);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menambahkan mata pelajaran ${name.trim()} (${code.trim().toUpperCase()})`,
    subjectId,
  });

  res.status(201).json(db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId));
});

app.put('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
  }
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });

  const { code, name, description, class_id, teacher_id, schedule } = req.body || {};
  if (name !== undefined && !isNonEmptyString(name)) {
    return res.status(400).json({ error: 'Nama mata pelajaran tidak boleh kosong.' });
  }
  if (code !== undefined && !isNonEmptyString(code)) {
    return res.status(400).json({ error: 'Kode mata pelajaran tidak boleh kosong.' });
  }

  let nextClassId = existing.class_id;
  const parsedClass = parseOptionalPositiveInt(class_id);
  if (parsedClass.invalid) return res.status(400).json({ error: 'ID kelas tidak valid.' });
  if (parsedClass.provided) {
    if (!parsedClass.value) return res.status(400).json({ error: 'Mata pelajaran wajib memiliki kelas.' });
    const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(parsedClass.value);
    if (!cls) return res.status(400).json({ error: 'Kelas yang dipilih tidak ditemukan.' });
    nextClassId = cls.id;
  }

  // Partial update preserves teacher_id when omitted (BB-17).
  let nextTeacherId = existing.teacher_id;
  const parsedTeacher = parseOptionalPositiveInt(teacher_id);
  if (parsedTeacher.invalid) return res.status(400).json({ error: 'ID guru pengampu tidak valid.' });
  if (parsedTeacher.provided) {
    if (parsedTeacher.value) {
      const teacher = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'guru'").get(parsedTeacher.value);
      if (!teacher) return res.status(400).json({ error: 'Guru pengampu tidak ditemukan.' });
    }
    nextTeacherId = parsedTeacher.value;
  }

  const nextName = name !== undefined ? name.trim() : existing.name;
  db.prepare(
    'UPDATE subjects SET code = ?, name = ?, description = ?, class_id = ?, teacher_id = ?, schedule = ? WHERE id = ?'
  ).run(
    code !== undefined ? code.trim().toUpperCase() : existing.code,
    nextName,
    description !== undefined ? String(description).trim() : existing.description,
    nextClassId,
    nextTeacherId,
    schedule !== undefined ? String(schedule).trim() : existing.schedule,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui mata pelajaran ${nextName}`,
    subjectId: id,
  });

  res.json(db.prepare('SELECT * FROM subjects WHERE id = ?').get(id));
});

app.delete('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
  }
  const existing = db.prepare('SELECT name FROM subjects WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });

  unlinkSubjectUploads(id);

  db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus mata pelajaran ${existing.name}`,
  });
  res.json({ deleted: true });
});

// Learning Materials
app.get('/api/materials', requireAuth, (req, res) => {
  const { subjectId, category } = req.query;
  const user = req.user;
  const allowedIds = getAccessibleSubjectIds(user);
  if (allowedIds.length === 0) return res.json([]);

  const where = [`m.subject_id IN (${allowedIds.map(() => '?').join(',')})`];
  const params = [...allowedIds];

  if (subjectId) {
    where.push('m.subject_id = ?');
    params.push(Number(subjectId));
  }
  if (category && ['dokumen', 'presentasi', 'video'].includes(category)) {
    where.push('m.category = ?');
    params.push(category);
  }

  const rows = db
    .prepare(
      `SELECT m.*, s.name as subject_name, s.code as subject_code, c.name as class_name, u.name as uploader_name,
        (SELECT COUNT(*) FROM material_progress mp WHERE mp.material_id = m.id) as completed_count
       FROM materials m
       JOIN subjects s ON s.id = m.subject_id
       JOIN classes c ON c.id = s.class_id
       JOIN users u ON u.id = m.uploaded_by
       WHERE ${where.join(' AND ')}
       ORDER BY m.created_at DESC, m.id DESC`
    )
    .all(...params);

  if (user.role === 'siswa') {
    const doneRows = db
      .prepare('SELECT material_id FROM material_progress WHERE student_id = ?')
      .all(user.id);
    const doneSet = new Set(doneRows.map((r) => r.material_id));
    for (const row of rows) {
      row.is_completed = doneSet.has(row.id);
    }
  }
  res.json(rows);
});

app.post('/api/materials', requireAuth, requireRole('guru', 'admin'), uploadMaterial.single('file'), (req, res) => {
  const { subject_id, title, description, category, external_url } = req.body || {};
  const parsedSubjectId = parseStrictNumber(subject_id);
  if (parsedSubjectId === null || !Number.isInteger(parsedSubjectId) || !isNonEmptyString(title) || !['dokumen', 'presentasi', 'video'].includes(category)) {
    if (req.file) unlinkUploadSafe(`/uploads/materials/${req.file.filename}`);
    return res.status(400).json({ error: 'Mata pelajaran, judul materi, dan kategori wajib diisi.' });
  }
  if (exceedsMaxLength(title, MAX_SHORT_TEXT) || exceedsMaxLength(description, MAX_LONG_TEXT) || exceedsMaxLength(external_url, MAX_MEDIUM_TEXT)) {
    if (req.file) unlinkUploadSafe(`/uploads/materials/${req.file.filename}`);
    return res.status(400).json({ error: 'Panjang judul, deskripsi, atau tautan materi melebihi batas.' });
  }
  if (!db.prepare('SELECT id FROM subjects WHERE id = ?').get(parsedSubjectId)) {
    if (req.file) unlinkUploadSafe(`/uploads/materials/${req.file.filename}`);
    return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
  }
  if (!canManageSubject(req.user, parsedSubjectId)) {
    if (req.file) unlinkUploadSafe(`/uploads/materials/${req.file.filename}`);
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengunggah materi pada mata pelajaran ini.' });
  }

  const cleanUrl = typeof external_url === 'string' ? external_url.trim() : '';
  if (!req.file && !cleanUrl) {
    return res.status(400).json({ error: 'Unggah file materi atau sertakan tautan materi.' });
  }
  if (cleanUrl && !isValidHttpUrl(cleanUrl)) {
    if (req.file) unlinkUploadSafe(`/uploads/materials/${req.file.filename}`);
    return res.status(400).json({ error: 'Tautan eksternal harus menggunakan protokol http:// atau https://.' });
  }

  const filePath = req.file ? `/uploads/materials/${req.file.filename}` : '';
  const fileName = req.file ? req.file.originalname : '';
  const fileMime = req.file ? req.file.mimetype : '';

  const info = db
    .prepare(
      `INSERT INTO materials (subject_id, uploaded_by, title, description, category, file_path, file_name, file_mime, external_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsedSubjectId,
      req.user.id,
      title.trim(),
      typeof description === 'string' ? description.trim() : '',
      category,
      filePath,
      fileName,
      fileMime,
      cleanUrl
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'upload_materi',
    detail: `Mengunggah materi ${category}: "${title.trim()}"`,
    subjectId: parsedSubjectId,
  });

  res.status(201).json(db.prepare('SELECT * FROM materials WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.delete('/api/materials/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID materi tidak valid.' });
  const existing = db.prepare('SELECT * FROM materials WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Materi tidak ditemukan.' });
  if (req.user.role === 'guru' && existing.uploaded_by !== req.user.id && !canManageSubject(req.user, existing.subject_id)) {
    return res.status(403).json({ error: 'Anda hanya dapat menghapus materi pada mata pelajaran yang Anda ampu.' });
  }
  unlinkUploadSafe(existing.file_path);
  db.prepare('DELETE FROM materials WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus materi "${existing.title}"`,
    subjectId: existing.subject_id,
  });
  res.json({ deleted: true });
});

app.post('/api/materials/:id/progress', requireAuth, (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID materi tidak valid.' });
  const mat = db.prepare('SELECT id, title, subject_id FROM materials WHERE id = ?').get(id);
  if (!mat) return res.status(404).json({ error: 'Materi tidak ditemukan.' });
  if (!canAccessSubject(req.user, mat.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses materi ini.' });
  }

  const existing = db
    .prepare('SELECT id FROM material_progress WHERE material_id = ? AND student_id = ?')
    .get(id, req.user.id);

  if (existing) {
    db.prepare('DELETE FROM material_progress WHERE id = ?').run(existing.id);
    return res.json({ is_completed: false });
  }

  db.prepare('INSERT INTO material_progress (material_id, student_id) VALUES (?, ?)').run(id, req.user.id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'baca_materi',
    detail: `Menandai selesai materi "${mat.title}"`,
    subjectId: mat.subject_id,
  });
  res.json({ is_completed: true });
});

// Assignments & Online Submissions
app.get('/api/assignments', requireAuth, (req, res) => {
  const { subjectId } = req.query;
  const user = req.user;
  const allowedIds = getAccessibleSubjectIds(user);
  if (allowedIds.length === 0) return res.json([]);

  const where = [`a.subject_id IN (${allowedIds.map(() => '?').join(',')})`];
  const params = [...allowedIds];
  if (subjectId) {
    where.push('a.subject_id = ?');
    params.push(Number(subjectId));
  }

  const rows = db
    .prepare(
      `SELECT a.*, s.name as subject_name, s.code as subject_code, c.name as class_name, u.name as creator_name,
        (SELECT COUNT(*) FROM submissions sub WHERE sub.assignment_id = a.id) as submission_count,
        (SELECT COUNT(*) FROM submissions sub WHERE sub.assignment_id = a.id AND sub.score IS NOT NULL) as graded_count,
        (SELECT COUNT(*) FROM users st WHERE st.class_id = s.class_id AND st.role = 'siswa') as total_students
       FROM assignments a
       JOIN subjects s ON s.id = a.subject_id
       JOIN classes c ON c.id = s.class_id
       JOIN users u ON u.id = a.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY a.due_date ASC`
    )
    .all(...params);

  if (user.role === 'siswa') {
    const subStmt = db.prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?');
    for (const row of rows) {
      row.my_submission = subStmt.get(row.id, user.id) || null;
    }
  }
  res.json(rows);
});

app.post('/api/assignments', requireAuth, requireRole('guru', 'admin'), uploadAssignment.single('attachment'), (req, res) => {
  const { subject_id, title, instructions, due_date, max_score } = req.body || {};
  const parsedSubjectId = parseStrictNumber(subject_id);
  if (parsedSubjectId === null || !Number.isInteger(parsedSubjectId) || !isNonEmptyString(title) || !isNonEmptyString(instructions) || !due_date) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(400).json({ error: 'Mata pelajaran, judul tugas, instruksi, dan tenggat waktu wajib diisi.' });
  }
  if (exceedsMaxLength(title, MAX_SHORT_TEXT) || exceedsMaxLength(instructions, MAX_LONG_TEXT)) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(400).json({ error: 'Panjang judul atau instruksi tugas melebihi batas.' });
  }
  if (!isValidDateString(due_date)) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(400).json({ error: 'Format tanggal tenggat tidak valid.' });
  }
  if (!db.prepare('SELECT id FROM subjects WHERE id = ?').get(parsedSubjectId)) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
  }
  if (!canManageSubject(req.user, parsedSubjectId)) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(403).json({ error: 'Anda tidak memiliki izin membuat tugas pada mata pelajaran ini.' });
  }

  const parsedMax = max_score !== undefined && max_score !== '' ? parseStrictNumber(max_score) : 100;
  if (parsedMax === null || parsedMax < 1 || parsedMax > 1000) {
    if (req.file) unlinkUploadSafe(`/uploads/assignments/${req.file.filename}`);
    return res.status(400).json({ error: 'Skor maksimal harus berupa angka antara 1 dan 1000.' });
  }

  const attachmentPath = req.file ? `/uploads/assignments/${req.file.filename}` : '';
  const attachmentName = req.file ? req.file.originalname : '';
  const info = db
    .prepare(
      `INSERT INTO assignments (subject_id, created_by, title, instructions, due_date, max_score, attachment_path, attachment_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsedSubjectId,
      req.user.id,
      title.trim(),
      instructions.trim(),
      due_date,
      Math.round(parsedMax),
      attachmentPath,
      attachmentName
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_tugas',
    detail: `Membuat tugas "${title.trim()}" dengan tenggat ${due_date.replace('T', ' ')}`,
    subjectId: parsedSubjectId,
  });

  res.status(201).json(db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(info.lastInsertRowid)));
});

// Extend assignment deadline (assignments ONLY; quizzes and attendance are excluded)
app.put('/api/assignments/:id/extend', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID tugas tidak valid.' });
  }
  const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });
  if (!canManageSubject(req.user, existing.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin memperpanjang tenggat tugas ini.' });
  }

  const { due_date, extension_note } = req.body || {};
  if (!isValidDateString(due_date)) {
    return res.status(400).json({ error: 'Format tanggal tenggat baru tidak valid.' });
  }
  if (extension_note !== undefined && extension_note !== null && typeof extension_note !== 'string') {
    return res.status(400).json({ error: 'Alasan perpanjangan harus berupa teks.' });
  }
  if (exceedsMaxLength(extension_note, MAX_MEDIUM_TEXT)) {
    return res.status(400).json({ error: `Alasan perpanjangan maksimal ${MAX_MEDIUM_TEXT} karakter.` });
  }

  const nextDueMs = new Date(due_date).getTime();
  const prevDueMs = new Date(existing.due_date).getTime();
  if (nextDueMs <= Date.now()) {
    return res.status(400).json({ error: 'Tenggat waktu perpanjangan harus lebih baru dari waktu sekarang.' });
  }
  if (!Number.isNaN(prevDueMs) && nextDueMs <= prevDueMs) {
    return res.status(400).json({ error: 'Tenggat waktu baru harus lebih panjang daripada tenggat sebelumnya.' });
  }

  const originalDueDate = existing.extended_from || existing.due_date;
  const cleanNote = typeof extension_note === 'string' ? extension_note.trim() : '';

  db.prepare(
    'UPDATE assignments SET due_date = ?, extended_from = ?, extension_note = ? WHERE id = ?'
  ).run(due_date, originalDueDate, cleanNote, id);

  // Recalculate late flags for submissions now falling within the extended deadline.
  const subs = db.prepare('SELECT id, submitted_at FROM submissions WHERE assignment_id = ?').all(id);
  const updateLateStmt = db.prepare('UPDATE submissions SET is_late = ? WHERE id = ?');
  for (const sub of subs) {
    const subMs = new Date(String(sub.submitted_at).replace(' ', 'T')).getTime();
    const isLateNow = !Number.isNaN(subMs) && subMs > nextDueMs ? 1 : 0;
    updateLateStmt.run(isLateNow, sub.id);
  }

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'perpanjang_tugas',
    detail: `Memperpanjang tenggat tugas "${existing.title}" hingga ${due_date.replace('T', ' ')}${cleanNote ? ` (${cleanNote})` : ''}`,
    subjectId: existing.subject_id,
  });

  res.json(db.prepare('SELECT * FROM assignments WHERE id = ?').get(id));
});

app.delete('/api/assignments/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID tugas tidak valid.' });
  const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });
  if (!canManageSubject(req.user, existing.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus tugas ini.' });
  }
  unlinkUploadSafe(existing.attachment_path);
  const subFiles = db.prepare('SELECT file_path FROM submissions WHERE assignment_id = ?').all(id);
  for (const sf of subFiles) unlinkUploadSafe(sf.file_path);

  db.prepare('DELETE FROM assignments WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus tugas "${existing.title}"`,
    subjectId: existing.subject_id,
  });
  res.json({ deleted: true });
});

app.get('/api/assignments/:id/submissions', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID tugas tidak valid.' });
  const assignment = db
    .prepare(
      `SELECT a.*, s.class_id, s.name as subject_name, c.name as class_name
       FROM assignments a JOIN subjects s ON s.id = a.subject_id JOIN classes c ON c.id = s.class_id
       WHERE a.id = ?`
    )
    .get(id);
  if (!assignment) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });
  if (!canManageSubject(req.user, assignment.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin melihat pengumpulan tugas ini.' });
  }

  const students = db
    .prepare(
      `SELECT u.id as student_id, u.name as student_name, u.identity_number,
        sub.id as submission_id, sub.answer_text, sub.file_path, sub.file_name,
        sub.submitted_at, sub.is_late, sub.score, sub.feedback, sub.graded_at
       FROM users u
       LEFT JOIN submissions sub ON sub.student_id = u.id AND sub.assignment_id = ?
       WHERE u.class_id = ? AND u.role = 'siswa'
       ORDER BY sub.submitted_at IS NULL, u.name`
    )
    .all(id, assignment.class_id);

  res.json({ assignment, students });
});

app.post('/api/assignments/:id/submit', requireAuth, requireRole('siswa'), uploadSubmission.single('file'), (req, res) => {
  const assignmentId = parseStrictNumber(req.params.id);
  if (assignmentId === null || !Number.isInteger(assignmentId)) {
    if (req.file) unlinkUploadSafe(`/uploads/submissions/${req.file.filename}`);
    return res.status(400).json({ error: 'ID tugas tidak valid.' });
  }
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(assignmentId);
  if (!assignment) {
    if (req.file) unlinkUploadSafe(`/uploads/submissions/${req.file.filename}`);
    return res.status(404).json({ error: 'Tugas tidak ditemukan.' });
  }
  if (!canAccessSubject(req.user, assignment.subject_id)) {
    if (req.file) unlinkUploadSafe(`/uploads/submissions/${req.file.filename}`);
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengumpulkan tugas untuk kelas lain.' });
  }

  const answerText = typeof req.body?.answer_text === 'string' ? req.body.answer_text.trim() : '';
  if (exceedsMaxLength(answerText, MAX_LONG_TEXT)) {
    if (req.file) unlinkUploadSafe(`/uploads/submissions/${req.file.filename}`);
    return res.status(400).json({ error: `Jawaban tertulis maksimal ${MAX_LONG_TEXT} karakter.` });
  }
  const existing = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, req.user.id);

  if (!answerText && !req.file && !existing?.file_path) {
    return res.status(400).json({ error: 'Tuliskan jawaban atau unggah berkas tugas terlebih dahulu.' });
  }

  if (req.file && existing?.file_path) {
    unlinkUploadSafe(existing.file_path);
  }
  const filePath = req.file ? `/uploads/submissions/${req.file.filename}` : existing?.file_path || '';
  const fileName = req.file ? req.file.originalname : existing?.file_name || '';
  const isLate = new Date() > new Date(assignment.due_date) ? 1 : 0;

  if (existing) {
    db.prepare(
      `UPDATE submissions
       SET answer_text = ?, file_path = ?, file_name = ?, submitted_at = datetime('now', 'localtime'), is_late = ?
       WHERE id = ?`
    ).run(answerText, filePath, fileName, isLate, existing.id);
  } else {
    db.prepare(
      `INSERT INTO submissions (assignment_id, student_id, answer_text, file_path, file_name, is_late)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(assignmentId, req.user.id, answerText, filePath, fileName, isLate);
  }

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kumpul_tugas',
    detail: `${existing ? 'Memperbarui' : 'Mengumpulkan'} tugas "${assignment.title}" (${isLate ? 'Terlambat' : 'Tepat waktu'})`,
    subjectId: assignment.subject_id,
  });

  const saved = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, req.user.id);
  res.json(saved);
});

app.put('/api/submissions/:id/grade', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) {
    return res.status(400).json({ error: 'ID pengumpulan tidak valid.' });
  }
  const sub = db
    .prepare(
      `SELECT sub.*, a.title as assignment_title, a.max_score, a.subject_id, u.name as student_name
       FROM submissions sub
       JOIN assignments a ON a.id = sub.assignment_id
       JOIN users u ON u.id = sub.student_id
       WHERE sub.id = ?`
    )
    .get(id);
  if (!sub) return res.status(404).json({ error: 'Pengumpulan tugas tidak ditemukan.' });
  if (!canManageSubject(req.user, sub.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin menilai tugas pada mata pelajaran ini.' });
  }

  const score = parseStrictNumber(req.body?.score);
  if (score === null || score < 0 || score > sub.max_score) {
    return res.status(400).json({ error: `Nilai harus berupa angka antara 0 dan ${sub.max_score}.` });
  }
  const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';
  if (exceedsMaxLength(feedback, MAX_MEDIUM_TEXT)) {
    return res.status(400).json({ error: `Catatan umpan balik maksimal ${MAX_MEDIUM_TEXT} karakter.` });
  }

  db.prepare(
    `UPDATE submissions SET score = ?, feedback = ?, graded_by = ?, graded_at = datetime('now', 'localtime') WHERE id = ?`
  ).run(score, feedback, req.user.id, id);

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'nilai_tugas',
    detail: `Memberi nilai ${score}/${sub.max_score} untuk ${sub.student_name} pada "${sub.assignment_title}"`,
    subjectId: sub.subject_id,
  });

  res.json(db.prepare('SELECT * FROM submissions WHERE id = ?').get(id));
});

// Quizzes & Online Exams
app.get('/api/quizzes', requireAuth, (req, res) => {
  const { subjectId } = req.query;
  const user = req.user;
  const allowedIds = getAccessibleSubjectIds(user);
  if (allowedIds.length === 0) return res.json([]);

  const where = [`q.subject_id IN (${allowedIds.map(() => '?').join(',')})`];
  const params = [...allowedIds];
  if (subjectId) {
    where.push('q.subject_id = ?');
    params.push(Number(subjectId));
  }

  const rows = db
    .prepare(
      `SELECT q.*, s.name as subject_name, s.code as subject_code, c.name as class_name, u.name as creator_name,
        (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) as question_count,
        (SELECT COALESCE(SUM(points), 0) FROM quiz_questions qq WHERE qq.quiz_id = q.id) as total_points,
        (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = q.id) as attempt_count,
        (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.needs_manual_grading = 1) as pending_grading_count
       FROM quizzes q
       JOIN subjects s ON s.id = q.subject_id
       JOIN classes c ON c.id = s.class_id
       JOIN users u ON u.id = q.created_by
       WHERE ${where.join(' AND ')}
       ORDER BY q.due_date ASC`
    )
    .all(...params);

  if (user.role === 'siswa') {
    const attemptStmt = db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?');
    for (const row of rows) {
      row.my_attempt = attemptStmt.get(row.id, user.id) || null;
    }
  }
  res.json(rows);
});

app.get('/api/quizzes/:id', requireAuth, (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID kuis tidak valid.' });
  const quiz = db
    .prepare(
      `SELECT q.*, s.name as subject_name, s.code as subject_code, c.name as class_name
       FROM quizzes q
       JOIN subjects s ON s.id = q.subject_id
       JOIN classes c ON c.id = s.class_id
       WHERE q.id = ?`
    )
    .get(id);
  if (!quiz) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });
  if (!canAccessSubject(req.user, quiz.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses kuis ini.' });
  }

  const myAttempt =
    req.user.role === 'siswa'
      ? db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?').get(id, req.user.id)
      : null;

  let sessionStartedAt = null;
  let remainingSeconds = null;
  const isExpired = new Date() > new Date(quiz.due_date);

  // Record server-side start time once so refreshing cannot reset the quiz timer.
  if (req.user.role === 'siswa' && !myAttempt && !isExpired) {
    const nowIso = new Date().toISOString();
    db.prepare(
      'INSERT OR IGNORE INTO quiz_sessions (quiz_id, student_id, started_at) VALUES (?, ?, ?)'
    ).run(id, req.user.id, nowIso);
    const session = db
      .prepare('SELECT started_at FROM quiz_sessions WHERE quiz_id = ? AND student_id = ?')
      .get(id, req.user.id);
    sessionStartedAt = session.started_at;
    const elapsedSec = Math.floor((Date.now() - new Date(sessionStartedAt).getTime()) / 1000);
    const dueRemainingSec = Math.floor((new Date(quiz.due_date).getTime() - Date.now()) / 1000);
    remainingSeconds = Math.max(0, Math.min(quiz.duration_minutes * 60 - elapsedSec, dueRemainingSec));
  }

  const revealAnswers = req.user.role !== 'siswa' || Boolean(myAttempt);
  const rawQuestions = db
    .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY sort_order, id')
    .all(id);

  const questions = rawQuestions.map((q) => ({
    id: q.id,
    question_text: q.question_text,
    question_type: q.question_type,
    options: parseJsonSafe(q.options_json, []),
    points: q.points,
    sort_order: q.sort_order,
    ...(revealAnswers ? { correct_option: q.correct_option } : {}),
  }));

  res.json({
    ...quiz,
    is_expired: isExpired,
    session_started_at: sessionStartedAt,
    remaining_seconds: remainingSeconds,
    questions,
    my_attempt: myAttempt
      ? {
          ...myAttempt,
          answers: parseJsonSafe(myAttempt.answers_json, {}),
          essay_scores: parseJsonSafe(myAttempt.essay_scores_json, {}),
        }
      : null,
  });
});

app.post('/api/quizzes', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const { subject_id, title, quiz_type, description, duration_minutes, due_date, questions } = req.body || {};
  const parsedSubjectId = parseStrictNumber(subject_id);
  if (parsedSubjectId === null || !Number.isInteger(parsedSubjectId) || !isNonEmptyString(title) || !due_date || !Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: 'Lengkapi data kuis dan tambahkan minimal satu soal.' });
  }
  if (exceedsMaxLength(title, MAX_SHORT_TEXT) || exceedsMaxLength(description, MAX_LONG_TEXT)) {
    return res.status(400).json({ error: 'Panjang judul atau petunjuk kuis melebihi batas.' });
  }
  if (!isValidDateString(due_date)) {
    return res.status(400).json({ error: 'Format tanggal batas waktu kuis tidak valid.' });
  }
  if (!db.prepare('SELECT id FROM subjects WHERE id = ?').get(parsedSubjectId)) {
    return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
  }
  if (!canManageSubject(req.user, parsedSubjectId)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin membuat kuis pada mata pelajaran ini.' });
  }

  const parsedDuration = duration_minutes !== undefined ? parseStrictNumber(duration_minutes) : 30;
  if (parsedDuration === null || parsedDuration < 1 || parsedDuration > 300) {
    return res.status(400).json({ error: 'Durasi kuis harus antara 1 sampai 300 menit.' });
  }

  const normalizedQuestions = [];
  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q || !isNonEmptyString(q.question_text)) {
      return res.status(400).json({ error: `Teks soal nomor ${i + 1} belum diisi.` });
    }
    const isEssay = q.question_type === 'esai';
    const points = q.points !== undefined ? parseStrictNumber(q.points) : 20;
    if (points === null || points < 1 || points > 1000) {
      return res.status(400).json({ error: `Bobot poin soal nomor ${i + 1} harus antara 1 dan 1000.` });
    }
    if (!isEssay) {
      if (!Array.isArray(q.options)) {
        return res.status(400).json({ error: `Soal pilihan ganda nomor ${i + 1} wajib memiliki daftar opsi.` });
      }
      const cleanOptions = q.options.map((o) => String(o ?? '').trim()).filter(Boolean);
      if (cleanOptions.length < 2) {
        return res.status(400).json({ error: `Soal pilihan ganda nomor ${i + 1} minimal memiliki 2 opsi.` });
      }
      const correctIdx = parseStrictNumber(q.correct_option ?? 0);
      if (correctIdx === null || !Number.isInteger(correctIdx) || correctIdx < 0 || correctIdx >= cleanOptions.length) {
        return res.status(400).json({
          error: `Kunci jawaban soal nomor ${i + 1} berada di luar rentang opsi (0 sampai ${cleanOptions.length - 1}).`,
        });
      }
      normalizedQuestions.push({
        question_text: q.question_text.trim(),
        question_type: 'pilihan_ganda',
        options: cleanOptions,
        correct_option: correctIdx,
        points: Math.round(points),
      });
    } else {
      normalizedQuestions.push({
        question_text: q.question_text.trim(),
        question_type: 'esai',
        options: [],
        correct_option: null,
        points: Math.round(points),
      });
    }
  }

  const info = db
    .prepare(
      `INSERT INTO quizzes (subject_id, created_by, title, quiz_type, description, duration_minutes, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      parsedSubjectId,
      req.user.id,
      title.trim(),
      quiz_type === 'ujian' ? 'ujian' : 'kuis',
      typeof description === 'string' ? description.trim() : '',
      Math.round(parsedDuration),
      due_date
    );
  const quizId = Number(info.lastInsertRowid);

  const insertQ = db.prepare(
    `INSERT INTO quiz_questions (quiz_id, question_text, question_type, options_json, correct_option, points, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  normalizedQuestions.forEach((q, idx) => {
    insertQ.run(
      quizId,
      q.question_text,
      q.question_type,
      JSON.stringify(q.options),
      q.correct_option,
      q.points,
      idx + 1
    );
  });

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_kuis',
    detail: `Menerbitkan ${quiz_type === 'ujian' ? 'ujian' : 'kuis'} "${title.trim()}" (${normalizedQuestions.length} soal)`,
    subjectId: parsedSubjectId,
  });

  res.status(201).json({ id: quizId });
});

// Explicitly forbid extending quiz/exam deadlines
app.put('/api/quizzes/:id/extend', requireAuth, (_req, res) => {
  return res.status(403).json({
    error: 'Perpanjangan waktu tidak tersedia untuk kuis, ujian, maupun absensi.',
  });
});

app.delete('/api/quizzes/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID kuis tidak valid.' });
  const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });
  if (!canManageSubject(req.user, existing.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus kuis ini.' });
  }
  db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Menghapus kuis "${existing.title}"`,
    subjectId: existing.subject_id,
  });
  res.json({ deleted: true });
});

app.post('/api/quizzes/:id/attempt', requireAuth, requireRole('siswa'), (req, res) => {
  const quizId = parseStrictNumber(req.params.id);
  if (quizId === null || !Number.isInteger(quizId)) return res.status(400).json({ error: 'ID kuis tidak valid.' });
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
  if (!quiz) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });
  if (!canAccessSubject(req.user, quiz.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin mengerjakan kuis kelas lain.' });
  }

  const existing = db
    .prepare('SELECT id FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?')
    .get(quizId, req.user.id);
  if (existing) {
    return res.status(409).json({ error: 'Anda sudah mengumpulkan kuis ini sebelumnya.' });
  }

  // Enforce server-side deadline and duration (BB-36).
  const nowMs = Date.now();
  const dueMs = new Date(quiz.due_date).getTime();
  if (!Number.isNaN(dueMs) && nowMs > dueMs) {
    return res.status(400).json({ error: 'Tenggat waktu pengumpulan kuis telah berakhir.' });
  }

  const session = db
    .prepare('SELECT started_at FROM quiz_sessions WHERE quiz_id = ? AND student_id = ?')
    .get(quizId, req.user.id);
  const startedAt = session?.started_at || new Date(nowMs).toISOString();
  const GRACE_MS = 15 * 1000;
  if (session) {
    const startMs = new Date(session.started_at).getTime();
    if (!Number.isNaN(startMs) && nowMs - startMs > quiz.duration_minutes * 60 * 1000 + GRACE_MS) {
      return res.status(400).json({ error: 'Durasi pengerjaan kuis telah habis.' });
    }
  }

  const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const questions = db.prepare('SELECT * FROM quiz_questions WHERE quiz_id = ?').all(quizId);

  let autoScore = 0;
  let maxPoints = 0;
  let hasEssay = false;

  for (const q of questions) {
    maxPoints += q.points;
    if (q.question_type === 'esai') {
      hasEssay = true;
    } else {
      const selected = parseStrictNumber(answers[String(q.id)]);
      if (selected !== null && selected === Number(q.correct_option)) {
        autoScore += q.points;
      }
    }
  }

  const totalScore = autoScore;
  const percentage = maxPoints > 0 ? Math.round((totalScore / maxPoints) * 1000) / 10 : 0;

  db.prepare(
    `INSERT INTO quiz_attempts
      (quiz_id, student_id, answers_json, auto_score, manual_score, total_score, max_points, percentage, needs_manual_grading, started_at)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
  ).run(
    quizId,
    req.user.id,
    JSON.stringify(answers),
    autoScore,
    totalScore,
    maxPoints,
    percentage,
    hasEssay ? 1 : 0,
    startedAt
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kerjakan_kuis',
    detail: `Menyelesaikan ${quiz.quiz_type} "${quiz.title}" dengan skor awal ${percentage}`,
    subjectId: quiz.subject_id,
  });

  const saved = db
    .prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?')
    .get(quizId, req.user.id);
  res.status(201).json({
    ...saved,
    answers: parseJsonSafe(saved.answers_json, {}),
  });
});

app.get('/api/quizzes/:id/attempts', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const quizId = parseStrictNumber(req.params.id);
  if (quizId === null || !Number.isInteger(quizId)) return res.status(400).json({ error: 'ID kuis tidak valid.' });
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
  if (!quiz) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });
  if (!canManageSubject(req.user, quiz.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin melihat hasil kuis ini.' });
  }

  const questions = db
    .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY sort_order, id')
    .all(quizId)
    .map((q) => ({ ...q, options: parseJsonSafe(q.options_json, []) }));

  const attempts = db
    .prepare(
      `SELECT qa.*, u.name as student_name, u.identity_number
       FROM quiz_attempts qa
       JOIN users u ON u.id = qa.student_id
       WHERE qa.quiz_id = ?
       ORDER BY qa.submitted_at DESC`
    )
    .all(quizId)
    .map((a) => ({
      ...a,
      answers: parseJsonSafe(a.answers_json, {}),
      essay_scores: parseJsonSafe(a.essay_scores_json, {}),
    }));

  res.json({ quiz, questions, attempts });
});

app.put('/api/quiz-attempts/:id/grade', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID percobaan kuis tidak valid.' });
  const attempt = db
    .prepare(
      `SELECT qa.*, q.title as quiz_title, q.subject_id, u.name as student_name
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       JOIN users u ON u.id = qa.student_id
       WHERE qa.id = ?`
    )
    .get(id);
  if (!attempt) return res.status(404).json({ error: 'Hasil kuis tidak ditemukan.' });
  if (!canManageSubject(req.user, attempt.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin menilai kuis pada mata pelajaran ini.' });
  }

  const essayScores = req.body?.essay_scores && typeof req.body.essay_scores === 'object' ? req.body.essay_scores : {};
  const essayQuestions = db
    .prepare("SELECT id, points FROM quiz_questions WHERE quiz_id = ? AND question_type = 'esai'")
    .all(attempt.quiz_id);

  let manualScore = 0;
  const sanitized = {};
  for (const q of essayQuestions) {
    const rawVal = essayScores[String(q.id)];
    const parsed = parseStrictNumber(rawVal);
    if (parsed === null) {
      return res.status(400).json({ error: 'Skor esai harus berupa angka yang valid.' });
    }
    const clamped = Math.min(q.points, Math.max(0, parsed));
    sanitized[String(q.id)] = clamped;
    manualScore += clamped;
  }

  const totalScore = attempt.auto_score + manualScore;
  const percentage = attempt.max_points > 0 ? Math.round((totalScore / attempt.max_points) * 1000) / 10 : 0;

  db.prepare(
    `UPDATE quiz_attempts
     SET essay_scores_json = ?, manual_score = ?, total_score = ?, percentage = ?, needs_manual_grading = 0
     WHERE id = ?`
  ).run(JSON.stringify(sanitized), manualScore, totalScore, percentage, id);

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'nilai_kuis',
    detail: `Menilai esai kuis "${attempt.quiz_title}" untuk ${attempt.student_name} (nilai akhir ${percentage})`,
    subjectId: attempt.subject_id,
  });

  res.json(db.prepare('SELECT * FROM quiz_attempts WHERE id = ?').get(id));
});

// Grades
app.get('/api/grades', requireAuth, (req, res) => {
  const user = req.user;

  if (user.role === 'siswa') {
    if (!user.class_id) return res.json({ role: 'siswa', subjects: [] });

    const subjects = db
      .prepare(
        `SELECT s.id, s.code, s.name, u.name as teacher_name
         FROM subjects s LEFT JOIN users u ON u.id = s.teacher_id
         WHERE s.class_id = ? ORDER BY s.name`
      )
      .all(user.class_id);

    const assignmentStmt = db.prepare(
      `SELECT a.id, a.title, a.due_date, a.max_score, sub.score, sub.feedback, sub.submitted_at, sub.is_late
       FROM assignments a
       LEFT JOIN submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
       WHERE a.subject_id = ?
       ORDER BY a.due_date ASC`
    );
    const quizStmt = db.prepare(
      `SELECT q.id, q.title, q.quiz_type, q.due_date, qa.total_score, qa.max_points, qa.percentage, qa.needs_manual_grading, qa.submitted_at
       FROM quizzes q
       LEFT JOIN quiz_attempts qa ON qa.quiz_id = q.id AND qa.student_id = ?
       WHERE q.subject_id = ?
       ORDER BY q.due_date ASC`
    );

    const detailed = subjects.map((s) => {
      const assignments = assignmentStmt.all(user.id, s.id);
      const quizzes = quizStmt.all(user.id, s.id);
      const scoreValues = [];
      for (const a of assignments) {
        if (a.score !== null && a.score !== undefined && a.max_score > 0) {
          scoreValues.push((a.score / a.max_score) * 100);
        }
      }
      for (const q of quizzes) {
        if (q.percentage !== null && q.percentage !== undefined && !q.needs_manual_grading) {
          scoreValues.push(q.percentage);
        }
      }
      const average =
        scoreValues.length > 0
          ? Math.round((scoreValues.reduce((acc, v) => acc + v, 0) / scoreValues.length) * 10) / 10
          : null;
      return { ...s, assignments, quizzes, average };
    });

    return res.json({ role: 'siswa', subjects: detailed });
  }

  const { subjectId } = req.query;
  const allowedIds = getAccessibleSubjectIds(user);
  if (allowedIds.length === 0) return res.json({ role: user.role, subjects: [], rows: [] });

  const subjects = db
    .prepare(
      `SELECT s.id, s.code, s.name, s.class_id, c.name as class_name
       FROM subjects s JOIN classes c ON c.id = s.class_id
       WHERE s.id IN (${allowedIds.map(() => '?').join(',')})
       ORDER BY c.name, s.name`
    )
    .all(...allowedIds);

  const selectedSubject = subjects.find((s) => s.id === Number(subjectId)) || subjects[0];
  if (!selectedSubject) return res.json({ role: user.role, subjects, selectedSubject: null, rows: [] });

  const students = db
    .prepare(
      "SELECT id, name, identity_number FROM users WHERE class_id = ? AND role = 'siswa' ORDER BY name"
    )
    .all(selectedSubject.class_id);

  const assignments = db
    .prepare('SELECT id, title, max_score FROM assignments WHERE subject_id = ? ORDER BY due_date')
    .all(selectedSubject.id);
  const quizzes = db
    .prepare('SELECT id, title, quiz_type FROM quizzes WHERE subject_id = ? ORDER BY due_date')
    .all(selectedSubject.id);

  const subStmt = db.prepare(
    `SELECT sub.assignment_id, sub.id as submission_id, sub.score, sub.feedback
     FROM submissions sub JOIN assignments a ON a.id = sub.assignment_id
     WHERE a.subject_id = ? AND sub.student_id = ?`
  );
  const qaStmt = db.prepare(
    `SELECT qa.quiz_id, qa.percentage, qa.needs_manual_grading
     FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
     WHERE q.subject_id = ? AND qa.student_id = ?`
  );

  const rows = students.map((st) => {
    const subs = subStmt.all(selectedSubject.id, st.id);
    const qas = qaStmt.all(selectedSubject.id, st.id);
    const subMap = Object.fromEntries(subs.map((x) => [x.assignment_id, x]));
    const qaMap = Object.fromEntries(qas.map((x) => [x.quiz_id, x]));

    const numericScores = [];
    for (const a of assignments) {
      const s = subMap[a.id];
      if (s && s.score !== null && s.score !== undefined && a.max_score > 0) {
        numericScores.push((s.score / a.max_score) * 100);
      }
    }
    for (const q of quizzes) {
      const qa = qaMap[q.id];
      if (qa && qa.percentage !== null && qa.percentage !== undefined && !qa.needs_manual_grading) {
        numericScores.push(qa.percentage);
      }
    }
    const average =
      numericScores.length > 0
        ? Math.round((numericScores.reduce((acc, v) => acc + v, 0) / numericScores.length) * 10) / 10
        : null;

    return {
      student_id: st.id,
      student_name: st.name,
      identity_number: st.identity_number,
      submissions: subMap,
      quiz_attempts: qaMap,
      average,
    };
  });

  res.json({
    role: user.role,
    subjects,
    selectedSubject,
    assignments,
    quizzes,
    rows,
  });
});

// Forum & Announcements
app.get('/api/forum', requireAuth, (req, res) => {
  const { subjectId, type } = req.query;
  const user = req.user;
  const allowedIds = getAccessibleSubjectIds(user);

  const where = [];
  const params = [];

  if (subjectId) {
    const sid = parseStrictNumber(subjectId);
    if (sid === null || !Number.isInteger(sid)) return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
    if (!canAccessSubject(user, sid)) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengakses forum mata pelajaran ini.' });
    }
    where.push('fp.subject_id = ?');
    params.push(sid);
  } else if (user.role !== 'admin') {
    if (allowedIds.length > 0) {
      where.push(`(fp.subject_id IS NULL OR fp.subject_id IN (${allowedIds.map(() => '?').join(',')}))`);
      params.push(...allowedIds);
    } else {
      where.push('fp.subject_id IS NULL');
    }
  }

  if (type && ['pengumuman', 'diskusi'].includes(type)) {
    where.push('fp.post_type = ?');
    params.push(type);
  }

  const sql = `
    SELECT fp.*, u.name as author_name, u.role as author_role,
      s.name as subject_name, s.code as subject_code, c.name as class_name
    FROM forum_posts fp
    JOIN users u ON u.id = fp.author_id
    LEFT JOIN subjects s ON s.id = fp.subject_id
    LEFT JOIN classes c ON c.id = fp.class_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY fp.is_pinned DESC, fp.created_at DESC, fp.id DESC
  `;
  const posts = db.prepare(sql).all(...params);
  const replyStmt = db.prepare(
    `SELECT fr.*, u.name as author_name, u.role as author_role
     FROM forum_replies fr
     JOIN users u ON u.id = fr.author_id
     WHERE fr.post_id = ?
     ORDER BY fr.created_at ASC, fr.id ASC`
  );
  for (const post of posts) {
    post.replies = replyStmt.all(post.id);
  }
  res.json(posts);
});

app.post('/api/forum', requireAuth, (req, res) => {
  const { subject_id, post_type, is_pinned, title, content } = req.body || {};
  if (!isNonEmptyString(title) || !isNonEmptyString(content)) {
    return res.status(400).json({ error: 'Judul dan isi kiriman wajib diisi.' });
  }
  if (exceedsMaxLength(title, MAX_SHORT_TEXT) || exceedsMaxLength(content, MAX_LONG_TEXT)) {
    return res.status(400).json({ error: 'Panjang judul atau isi kiriman forum melebihi batas.' });
  }
  const resolvedType =
    post_type === 'pengumuman' && (req.user.role === 'guru' || req.user.role === 'admin')
      ? 'pengumuman'
      : 'diskusi';
  const pinned = is_pinned && (req.user.role === 'guru' || req.user.role === 'admin') ? 1 : 0;

  let classId = null;
  let targetSubjectId = null;
  const parsedSub = parseOptionalPositiveInt(subject_id);
  if (parsedSub.invalid) return res.status(400).json({ error: 'ID mata pelajaran tidak valid.' });
  if (parsedSub.value) {
    const sub = db.prepare('SELECT id, class_id FROM subjects WHERE id = ?').get(parsedSub.value);
    if (!sub) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    if (!canAccessSubject(req.user, sub.id)) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin mengirim di forum mata pelajaran ini.' });
    }
    targetSubjectId = sub.id;
    classId = sub.class_id;
  }

  const info = db
    .prepare(
      `INSERT INTO forum_posts (subject_id, class_id, author_id, post_type, is_pinned, title, content)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(targetSubjectId, classId, req.user.id, resolvedType, pinned, title.trim(), content.trim());

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_post',
    detail: `Membuat ${resolvedType}: "${title.trim()}"`,
    subjectId: targetSubjectId,
  });

  res.status(201).json(db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.post('/api/forum/:id/replies', requireAuth, (req, res) => {
  const postId = parseStrictNumber(req.params.id);
  if (postId === null || !Number.isInteger(postId)) return res.status(400).json({ error: 'ID kiriman tidak valid.' });
  const post = db.prepare('SELECT id, title, subject_id FROM forum_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Kiriman forum tidak ditemukan.' });
  if (post.subject_id && !canAccessSubject(req.user, post.subject_id)) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin membalas diskusi mata pelajaran ini.' });
  }

  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  if (!content) return res.status(400).json({ error: 'Isi balasan tidak boleh kosong.' });
  if (exceedsMaxLength(content, MAX_LONG_TEXT)) {
    return res.status(400).json({ error: `Isi balasan maksimal ${MAX_LONG_TEXT} karakter.` });
  }

  const info = db
    .prepare('INSERT INTO forum_replies (post_id, author_id, content) VALUES (?, ?, ?)')
    .run(postId, req.user.id, content);

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'balas_forum',
    detail: `Membalas topik "${post.title}"`,
    subjectId: post.subject_id,
  });

  const reply = db
    .prepare(
      `SELECT fr.*, u.name as author_name, u.role as author_role
       FROM forum_replies fr JOIN users u ON u.id = fr.author_id
       WHERE fr.id = ?`
    )
    .get(Number(info.lastInsertRowid));
  res.status(201).json(reply);
});

app.delete('/api/forum/:id', requireAuth, (req, res) => {
  const id = parseStrictNumber(req.params.id);
  if (id === null || !Number.isInteger(id)) return res.status(400).json({ error: 'ID kiriman tidak valid.' });
  const post = db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(id);
  if (!post) return res.status(404).json({ error: 'Kiriman tidak ditemukan.' });
  const canDelete =
    post.author_id === req.user.id ||
    req.user.role === 'admin' ||
    (post.subject_id && canManageSubject(req.user, post.subject_id));
  if (!canDelete) {
    return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus kiriman ini.' });
  }
  db.prepare('DELETE FROM forum_posts WHERE id = ?').run(id);
  res.json({ deleted: true });
});

// Learning Activity Monitoring (Guru & Admin)
app.get('/api/activity', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const { role, action, subjectId, q } = req.query;
  const user = req.user;
  const allowedIds = getAccessibleSubjectIds(user);

  const where = [];
  const params = [];

  if (user.role === 'guru') {
    if (allowedIds.length > 0) {
      where.push(`(al.subject_id IN (${allowedIds.map(() => '?').join(',')}) OR al.user_id = ?)`);
      params.push(...allowedIds, user.id);
    } else {
      where.push('al.user_id = ?');
      params.push(user.id);
    }
  }
  if (role && ['admin', 'guru', 'siswa'].includes(role)) {
    where.push('al.user_role = ?');
    params.push(role);
  }
  if (action) {
    where.push('al.action = ?');
    params.push(action);
  }
  if (subjectId) {
    where.push('al.subject_id = ?');
    params.push(Number(subjectId));
  }
  if (typeof q === 'string' && q.trim()) {
    where.push('(al.user_name LIKE ? OR al.detail LIKE ?)');
    params.push(`%${q.trim()}%`, `%${q.trim()}%`);
  }

  const logs = db
    .prepare(
      `SELECT al.*, s.name as subject_name, s.code as subject_code
       FROM activity_logs al
       LEFT JOIN subjects s ON s.id = al.subject_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY al.id DESC
       LIMIT 100`
    )
    .all(...params);

  let studentWhere = "u.role = 'siswa'";
  const studentParams = [];
  if (user.role === 'guru') {
    const classIds = db
      .prepare('SELECT DISTINCT class_id FROM subjects WHERE teacher_id = ?')
      .all(user.id)
      .map((r) => r.class_id);
    if (classIds.length === 0) {
      return res.json({ logs, studentSummary: [] });
    }
    studentWhere += ` AND u.class_id IN (${classIds.map(() => '?').join(',')})`;
    studentParams.push(...classIds);
  }

  const studentSummary = db
    .prepare(
      `SELECT u.id, u.name, u.identity_number, c.name as class_name,
        (SELECT COUNT(*) FROM material_progress mp WHERE mp.student_id = u.id) as materials_completed,
        (SELECT COUNT(*) FROM submissions sub WHERE sub.student_id = u.id) as assignments_submitted,
        (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.student_id = u.id) as quizzes_completed,
        (SELECT COUNT(*) FROM forum_replies fr WHERE fr.author_id = u.id) +
        (SELECT COUNT(*) FROM forum_posts fp WHERE fp.author_id = u.id) as forum_contributions,
        (SELECT MAX(al.created_at) FROM activity_logs al WHERE al.user_id = u.id) as last_active
       FROM users u
       LEFT JOIN classes c ON c.id = u.class_id
       WHERE ${studentWhere}
       ORDER BY c.name, u.name`
    )
    .all(...studentParams);

  res.json({ logs, studentSummary });
});

// Serve built frontend in production when dist/ exists.
const DIST_DIR = path.resolve(__dirname, '../dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Never leak internal database or stack errors to clients.
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: 'Gagal mengunggah berkas. Periksa ukuran atau format berkas.' });
  }
  if (err && typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  return res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
});

if (!process.env.JWT_SECRET) {
  console.warn('Peringatan: JWT_SECRET belum diatur di environment, menggunakan nilai cadangan lokal.');
}

const server = app.listen(PORT, () => {
  console.log(`Server E-Learning SMA Nusa Merah Putih berjalan di http://localhost:${PORT}`);
});

function handleGracefulShutdown(signal) {
  console.log(`Menerima sinyal ${signal}, menutup server dan basis data...`);
  const forceExitTimer = setTimeout(() => {
    closeDatabase();
    process.exit(0);
  }, 3000);
  forceExitTimer.unref();

  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));
process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
