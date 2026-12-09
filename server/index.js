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

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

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
  });
}

const uploadMaterial = createUploader(MATERIALS_DIR);
const uploadSubmission = createUploader(SUBMISSIONS_DIR);
const uploadAssignment = createUploader(ASSIGNMENTS_DIR);

function parseJsonSafe(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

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

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', school: 'SMA Nusa Merah Putih' });
});

// Public class list so students can pick their class during registration.
app.get('/api/public/classes', (_req, res) => {
  const rows = db
    .prepare('SELECT id, name, grade_level, academic_year FROM classes ORDER BY grade_level, name')
    .all();
  res.json(rows);
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, role, identity_number, class_id } = req.body || {};
  if (!name?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ error: 'Nama lengkap, email, dan kata sandi wajib diisi.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Kata sandi minimal terdiri dari 6 karakter.' });
  }
  const normalizedRole = ['admin', 'guru', 'siswa'].includes(role) ? role : 'siswa';
  const normalizedEmail = email.trim().toLowerCase();

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'Alamat email tersebut sudah terdaftar.' });
  }

  let resolvedClassId = null;
  if (normalizedRole === 'siswa' && class_id) {
    const cls = db.prepare('SELECT id FROM classes WHERE id = ?').get(Number(class_id));
    if (cls) resolvedClassId = cls.id;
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
      normalizedRole,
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
    detail: `Mendaftar akun baru dengan peran ${user.role}`,
  });

  res.status(201).json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email?.trim() || !password) {
    return res.status(400).json({ error: 'Masukkan email dan kata sandi.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    return res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
  }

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
  const id = Number(req.params.id);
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
  if (!name?.trim() || !email?.trim() || !password || !['admin', 'guru', 'siswa'].includes(role)) {
    return res.status(400).json({ error: 'Lengkapi nama, email, kata sandi, dan peran pengguna.' });
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail)) {
    return res.status(409).json({ error: 'Email sudah digunakan pengguna lain.' });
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
      (identity_number || '').trim(),
      role === 'siswa' && class_id ? Number(class_id) : null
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
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

  const { name, email, password, role, identity_number, class_id } = req.body || {};
  const nextRole = ['admin', 'guru', 'siswa'].includes(role) ? role : existing.role;
  const nextEmail = (email || existing.email).trim().toLowerCase();

  const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(nextEmail, id);
  if (dup) return res.status(409).json({ error: 'Email sudah digunakan oleh akun lain.' });

  const nextHash = password && password.length >= 6 ? bcrypt.hashSync(password, 10) : existing.password_hash;
  db.prepare(
    'UPDATE users SET name = ?, email = ?, password_hash = ?, role = ?, identity_number = ?, class_id = ? WHERE id = ?'
  ).run(
    (name || existing.name).trim(),
    nextEmail,
    nextHash,
    nextRole,
    identity_number !== undefined ? String(identity_number).trim() : existing.identity_number,
    nextRole === 'siswa' ? (class_id ? Number(class_id) : null) : null,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui data pengguna ${(name || existing.name).trim()}`,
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
  const id = Number(req.params.id);
  if (id === req.user.id) {
    return res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
  }
  const existing = db.prepare('SELECT name, role FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });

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
  if (!name?.trim() || !grade_level?.trim()) {
    return res.status(400).json({ error: 'Nama kelas dan tingkat kelas wajib diisi.' });
  }
  if (db.prepare('SELECT id FROM classes WHERE name = ?').get(name.trim())) {
    return res.status(409).json({ error: 'Nama kelas sudah ada.' });
  }
  const info = db
    .prepare(
      'INSERT INTO classes (name, grade_level, academic_year, homeroom_teacher_id) VALUES (?, ?, ?, ?)'
    )
    .run(
      name.trim(),
      grade_level.trim(),
      (academic_year || '2026/2027').trim(),
      homeroom_teacher_id ? Number(homeroom_teacher_id) : null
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
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

  const { name, grade_level, academic_year, homeroom_teacher_id } = req.body || {};
  db.prepare(
    'UPDATE classes SET name = ?, grade_level = ?, academic_year = ?, homeroom_teacher_id = ? WHERE id = ?'
  ).run(
    (name || existing.name).trim(),
    (grade_level || existing.grade_level).trim(),
    (academic_year || existing.academic_year).trim(),
    homeroom_teacher_id ? Number(homeroom_teacher_id) : null,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui data kelas ${(name || existing.name).trim()}`,
  });

  res.json(db.prepare('SELECT * FROM classes WHERE id = ?').get(id));
});

app.delete('/api/admin/classes/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT name FROM classes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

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
  if (!code?.trim() || !name?.trim() || !class_id) {
    return res.status(400).json({ error: 'Kode, nama mata pelajaran, dan kelas wajib diisi.' });
  }
  const info = db
    .prepare(
      'INSERT INTO subjects (code, name, description, class_id, teacher_id, schedule) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      code.trim().toUpperCase(),
      name.trim(),
      (description || '').trim(),
      Number(class_id),
      teacher_id ? Number(teacher_id) : null,
      (schedule || '').trim()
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
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });

  const { code, name, description, class_id, teacher_id, schedule } = req.body || {};
  db.prepare(
    'UPDATE subjects SET code = ?, name = ?, description = ?, class_id = ?, teacher_id = ?, schedule = ? WHERE id = ?'
  ).run(
    (code || existing.code).trim().toUpperCase(),
    (name || existing.name).trim(),
    description !== undefined ? String(description).trim() : existing.description,
    class_id ? Number(class_id) : existing.class_id,
    teacher_id ? Number(teacher_id) : null,
    schedule !== undefined ? String(schedule).trim() : existing.schedule,
    id
  );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'kelola_data',
    detail: `Memperbarui mata pelajaran ${(name || existing.name).trim()}`,
    subjectId: id,
  });

  res.json(db.prepare('SELECT * FROM subjects WHERE id = ?').get(id));
});

app.delete('/api/admin/subjects/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT name FROM subjects WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });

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
  if (!subject_id || !title?.trim() || !['dokumen', 'presentasi', 'video'].includes(category)) {
    return res.status(400).json({ error: 'Mata pelajaran, judul materi, dan kategori wajib diisi.' });
  }
  if (!req.file && !external_url?.trim()) {
    return res.status(400).json({ error: 'Unggah file materi atau sertakan tautan materi.' });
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
      Number(subject_id),
      req.user.id,
      title.trim(),
      (description || '').trim(),
      category,
      filePath,
      fileName,
      fileMime,
      (external_url || '').trim()
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'upload_materi',
    detail: `Mengunggah materi ${category}: "${title.trim()}"`,
    subjectId: Number(subject_id),
  });

  res.status(201).json(db.prepare('SELECT * FROM materials WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.delete('/api/materials/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM materials WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Materi tidak ditemukan.' });
  if (req.user.role === 'guru' && existing.uploaded_by !== req.user.id) {
    return res.status(403).json({ error: 'Anda hanya dapat menghapus materi yang Anda unggah.' });
  }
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
  const id = Number(req.params.id);
  const mat = db.prepare('SELECT id, title, subject_id FROM materials WHERE id = ?').get(id);
  if (!mat) return res.status(404).json({ error: 'Materi tidak ditemukan.' });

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
  if (!subject_id || !title?.trim() || !instructions?.trim() || !due_date) {
    return res.status(400).json({ error: 'Mata pelajaran, judul tugas, instruksi, dan tenggat waktu wajib diisi.' });
  }

  const attachmentPath = req.file ? `/uploads/assignments/${req.file.filename}` : '';
  const attachmentName = req.file ? req.file.originalname : '';
  const info = db
    .prepare(
      `INSERT INTO assignments (subject_id, created_by, title, instructions, due_date, max_score, attachment_path, attachment_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(subject_id),
      req.user.id,
      title.trim(),
      instructions.trim(),
      due_date,
      Math.max(1, Number(max_score) || 100),
      attachmentPath,
      attachmentName
    );

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_tugas',
    detail: `Membuat tugas "${title.trim()}" dengan tenggat ${due_date.replace('T', ' ')}`,
    subjectId: Number(subject_id),
  });

  res.status(201).json(db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.delete('/api/assignments/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });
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
  const id = Number(req.params.id);
  const assignment = db
    .prepare(
      `SELECT a.*, s.class_id, s.name as subject_name, c.name as class_name
       FROM assignments a JOIN subjects s ON s.id = a.subject_id JOIN classes c ON c.id = s.class_id
       WHERE a.id = ?`
    )
    .get(id);
  if (!assignment) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });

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
  const assignmentId = Number(req.params.id);
  const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(assignmentId);
  if (!assignment) return res.status(404).json({ error: 'Tugas tidak ditemukan.' });

  const answerText = (req.body?.answer_text || '').trim();
  const existing = db
    .prepare('SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, req.user.id);

  if (!answerText && !req.file && !existing?.file_path) {
    return res.status(400).json({ error: 'Tuliskan jawaban atau unggah berkas tugas terlebih dahulu.' });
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
  const id = Number(req.params.id);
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

  const score = Number(req.body?.score);
  if (Number.isNaN(score) || score < 0 || score > sub.max_score) {
    return res.status(400).json({ error: `Nilai harus berupa angka antara 0 dan ${sub.max_score}.` });
  }
  const feedback = (req.body?.feedback || '').trim();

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
  const id = Number(req.params.id);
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

  const myAttempt =
    req.user.role === 'siswa'
      ? db.prepare('SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?').get(id, req.user.id)
      : null;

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
  if (!subject_id || !title?.trim() || !due_date || !Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: 'Lengkapi data kuis dan tambahkan minimal satu soal.' });
  }

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    if (!q.question_text?.trim()) {
      return res.status(400).json({ error: `Teks soal nomor ${i + 1} belum diisi.` });
    }
    if (q.question_type !== 'esai') {
      if (!Array.isArray(q.options) || q.options.filter((o) => String(o).trim()).length < 2) {
        return res.status(400).json({ error: `Soal pilihan ganda nomor ${i + 1} minimal memiliki 2 opsi.` });
      }
    }
  }

  const info = db
    .prepare(
      `INSERT INTO quizzes (subject_id, created_by, title, quiz_type, description, duration_minutes, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(subject_id),
      req.user.id,
      title.trim(),
      quiz_type === 'ujian' ? 'ujian' : 'kuis',
      (description || '').trim(),
      Math.max(5, Number(duration_minutes) || 30),
      due_date
    );
  const quizId = Number(info.lastInsertRowid);

  const insertQ = db.prepare(
    `INSERT INTO quiz_questions (quiz_id, question_text, question_type, options_json, correct_option, points, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  questions.forEach((q, idx) => {
    const isEssay = q.question_type === 'esai';
    insertQ.run(
      quizId,
      q.question_text.trim(),
      isEssay ? 'esai' : 'pilihan_ganda',
      JSON.stringify(isEssay ? [] : q.options.map((o) => String(o).trim())),
      isEssay ? null : Number(q.correct_option ?? 0),
      Math.max(1, Number(q.points) || 20),
      idx + 1
    );
  });

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_kuis',
    detail: `Menerbitkan ${quiz_type === 'ujian' ? 'ujian' : 'kuis'} "${title.trim()}" (${questions.length} soal)`,
    subjectId: Number(subject_id),
  });

  res.status(201).json({ id: quizId });
});

app.delete('/api/quizzes/:id', requireAuth, requireRole('guru', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });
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
  const quizId = Number(req.params.id);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
  if (!quiz) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });

  const existing = db
    .prepare('SELECT id FROM quiz_attempts WHERE quiz_id = ? AND student_id = ?')
    .get(quizId, req.user.id);
  if (existing) {
    return res.status(409).json({ error: 'Anda sudah mengumpulkan kuis ini sebelumnya.' });
  }

  const answers = req.body?.answers || {};
  const startedAt = req.body?.started_at || new Date().toISOString();
  const questions = db.prepare('SELECT * FROM quiz_questions WHERE quiz_id = ?').all(quizId);

  let autoScore = 0;
  let maxPoints = 0;
  let hasEssay = false;

  for (const q of questions) {
    maxPoints += q.points;
    if (q.question_type === 'esai') {
      hasEssay = true;
    } else {
      const selected = answers[String(q.id)];
      if (selected !== undefined && selected !== null && Number(selected) === Number(q.correct_option)) {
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
  const quizId = Number(req.params.id);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
  if (!quiz) return res.status(404).json({ error: 'Kuis tidak ditemukan.' });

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
  const id = Number(req.params.id);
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

  const essayScores = req.body?.essay_scores || {};
  const essayQuestions = db
    .prepare("SELECT id, points FROM quiz_questions WHERE quiz_id = ? AND question_type = 'esai'")
    .all(attempt.quiz_id);

  let manualScore = 0;
  const sanitized = {};
  for (const q of essayQuestions) {
    const val = Math.min(q.points, Math.max(0, Number(essayScores[String(q.id)] || 0)));
    sanitized[String(q.id)] = val;
    manualScore += val;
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
        if (q.percentage !== null && q.percentage !== undefined) {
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

  // Guru & Admin gradebook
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
      if (qa && qa.percentage !== null && qa.percentage !== undefined) {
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
    where.push('fp.subject_id = ?');
    params.push(Number(subjectId));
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
  if (!title?.trim() || !content?.trim()) {
    return res.status(400).json({ error: 'Judul dan isi kiriman wajib diisi.' });
  }
  const resolvedType =
    post_type === 'pengumuman' && (req.user.role === 'guru' || req.user.role === 'admin')
      ? 'pengumuman'
      : 'diskusi';
  const pinned = is_pinned && (req.user.role === 'guru' || req.user.role === 'admin') ? 1 : 0;

  let classId = null;
  let subjectIdVal = null;
  if (subject_id) {
    const sub = db.prepare('SELECT id, class_id FROM subjects WHERE id = ?').get(Number(subject_id));
    if (sub) {
      subjectIdVal = sub.id;
      classId = sub.class_id;
    }
  }

  const info = db
    .prepare(
      `INSERT INTO forum_posts (subject_id, class_id, author_id, post_type, is_pinned, title, content)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(subjectIdVal, classId, req.user.id, resolvedType, pinned, title.trim(), content.trim());

  logActivity({
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'buat_post',
    detail: `Membuat ${resolvedType}: "${title.trim()}"`,
    subjectId: subjectIdVal,
  });

  res.status(201).json(db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(Number(info.lastInsertRowid)));
});

app.post('/api/forum/:id/replies', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id, title, subject_id FROM forum_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Kiriman forum tidak ditemukan.' });

  const content = (req.body?.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Isi balasan tidak boleh kosong.' });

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
  const id = Number(req.params.id);
  const post = db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(id);
  if (!post) return res.status(404).json({ error: 'Kiriman tidak ditemukan.' });
  if (post.author_id !== req.user.id && req.user.role !== 'admin' && req.user.role !== 'guru') {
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
  if (q?.trim()) {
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

  // Per-student participation table computed strictly from real database records.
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

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Terjadi kesalahan pada server.' });
});

app.listen(PORT, () => {
  console.log(`Server E-Learning SMA Nusa Merah Putih berjalan di http://localhost:${PORT}`);
});
