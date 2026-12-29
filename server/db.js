import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.join(__dirname, 'data');
export const UPLOADS_DIR = path.join(__dirname, 'uploads');
export const MATERIALS_DIR = path.join(UPLOADS_DIR, 'materials');
export const SUBMISSIONS_DIR = path.join(UPLOADS_DIR, 'submissions');
export const ASSIGNMENTS_DIR = path.join(UPLOADS_DIR, 'assignments');

for (const dir of [DATA_DIR, UPLOADS_DIR, MATERIALS_DIR, SUBMISSIONS_DIR, ASSIGNMENTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'elearning.sqlite');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      grade_level TEXT NOT NULL,
      academic_year TEXT NOT NULL DEFAULT '2026/2027',
      homeroom_teacher_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'guru', 'siswa')),
      identity_number TEXT DEFAULT '',
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      schedule TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      uploaded_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT NOT NULL CHECK(category IN ('dokumen', 'presentasi', 'video')),
      file_path TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      file_mime TEXT DEFAULT '',
      external_url TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS material_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      UNIQUE(material_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      due_date TEXT NOT NULL,
      extended_from TEXT DEFAULT '',
      extension_note TEXT DEFAULT '',
      max_score INTEGER NOT NULL DEFAULT 100,
      attachment_path TEXT DEFAULT '',
      attachment_name TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answer_text TEXT DEFAULT '',
      file_path TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      is_late INTEGER NOT NULL DEFAULT 0,
      score REAL,
      feedback TEXT DEFAULT '',
      graded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      graded_at TEXT,
      UNIQUE(assignment_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      quiz_type TEXT NOT NULL CHECK(quiz_type IN ('kuis', 'ujian')) DEFAULT 'kuis',
      description TEXT DEFAULT '',
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      due_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS quiz_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      question_text TEXT NOT NULL,
      question_type TEXT NOT NULL CHECK(question_type IN ('pilihan_ganda', 'esai')) DEFAULT 'pilihan_ganda',
      options_json TEXT DEFAULT '[]',
      correct_option INTEGER,
      points INTEGER NOT NULL DEFAULT 20,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS quiz_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL,
      UNIQUE(quiz_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      answers_json TEXT NOT NULL,
      essay_scores_json TEXT DEFAULT '{}',
      auto_score REAL NOT NULL DEFAULT 0,
      manual_score REAL NOT NULL DEFAULT 0,
      total_score REAL NOT NULL DEFAULT 0,
      max_points REAL NOT NULL DEFAULT 100,
      percentage REAL NOT NULL DEFAULT 0,
      needs_manual_grading INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      submitted_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      UNIQUE(quiz_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS forum_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE,
      class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_type TEXT NOT NULL CHECK(post_type IN ('pengumuman', 'diskusi')) DEFAULT 'diskusi',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS forum_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL,
      subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      reset_code TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  // Safe schema migration for existing SQLite databases created before deadline extensions
  const assignmentCols = new Set(
    db.prepare('PRAGMA table_info(assignments)').all().map((col) => col.name)
  );
  if (!assignmentCols.has('extended_from')) {
    db.exec("ALTER TABLE assignments ADD COLUMN extended_from TEXT DEFAULT ''");
  }
  if (!assignmentCols.has('extension_note')) {
    db.exec("ALTER TABLE assignments ADD COLUMN extension_note TEXT DEFAULT ''");
  }

  seedStarterData();
}

export function closeDatabase() {
  try {
    db.close();
  } catch {
    // Ignore if already closed during shutdown.
  }
}

export function logActivity({ userId, userName, userRole, action, detail, subjectId = null }) {
  const stmt = db.prepare(`
    INSERT INTO activity_logs (user_id, user_name, user_role, action, detail, subject_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(userId, userName, userRole, action, detail, subjectId);
}

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function seedStarterData() {
  const row = db.prepare('SELECT COUNT(*) as count FROM users').get();
  if (row.count > 0) return;

  const adminPass = bcrypt.hashSync('admin123', 10);
  const guruPass = bcrypt.hashSync('guru123', 10);
  const siswaPass = bcrypt.hashSync('siswa123', 10);

  const insertClass = db.prepare(
    'INSERT INTO classes (name, grade_level, academic_year) VALUES (?, ?, ?)'
  );
  const classX = Number(insertClass.run('X IPA 1', 'X', '2026/2027').lastInsertRowid);
  const classXI = Number(insertClass.run('XI IPS 1', 'XI', '2026/2027').lastInsertRowid);

  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, role, identity_number, class_id) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const adminId = Number(
    insertUser.run('Admin Tata Usaha', 'admin@smanusamp.sch.id', adminPass, 'admin', 'ADM-001', null).lastInsertRowid
  );
  const guruMtkId = Number(
    insertUser.run('Guru Matematika', 'guru.mtk@smanusamp.sch.id', guruPass, 'guru', 'NIP-19870101', null).lastInsertRowid
  );
  const guruBindId = Number(
    insertUser.run('Guru Bahasa Indonesia', 'guru.bind@smanusamp.sch.id', guruPass, 'guru', 'NIP-19900412', null).lastInsertRowid
  );
  const siswa1Id = Number(
    insertUser.run('Siswa Kelas X-1', 'siswa1@smanusamp.sch.id', siswaPass, 'siswa', 'NISN-00910001', classX).lastInsertRowid
  );
  const siswa2Id = Number(
    insertUser.run('Siswa Kelas X-2', 'siswa2@smanusamp.sch.id', siswaPass, 'siswa', 'NISN-00910002', classX).lastInsertRowid
  );

  db.prepare('UPDATE classes SET homeroom_teacher_id = ? WHERE id = ?').run(guruMtkId, classX);
  db.prepare('UPDATE classes SET homeroom_teacher_id = ? WHERE id = ?').run(guruBindId, classXI);

  const insertSubject = db.prepare(
    'INSERT INTO subjects (code, name, description, class_id, teacher_id, schedule) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const mtkId = Number(
    insertSubject.run(
      'MTK-10',
      'Matematika Wajib',
      'Pembahasan fungsi kuadrat, sistem persamaan linear tiga variabel, dan trigonometri dasar kelas X.',
      classX,
      guruMtkId,
      'Senin & Kamis, 07.30 - 09.00'
    ).lastInsertRowid
  );
  const bindId = Number(
    insertSubject.run(
      'BIND-10',
      'Bahasa Indonesia',
      'Kajian teks laporan hasil observasi, teks eksposisi, dan penyusunan argumen tertulis yang baku.',
      classX,
      guruBindId,
      'Selasa & Jumat, 09.15 - 10.45'
    ).lastInsertRowid
  );
  insertSubject.run(
    'SEJ-11',
    'Sejarah Indonesia',
    'Kajian pergerakan nasional Indonesia hingga proklamasi kemerdekaan dan pembentukan pemerintahan awal.',
    classXI,
    guruBindId,
    'Rabu, 10.00 - 11.30'
  );

  const docFile = 'modul-fungsi-kuadrat.txt';
  fs.writeFileSync(
    path.join(MATERIALS_DIR, docFile),
    [
      'SMA NUSA MERAH PUTIH - MODUL MATEMATIKA WAJIB KELAS X',
      'Bab 1: Fungsi Kuadrat',
      '',
      '1. Bentuk Umum',
      '   f(x) = ax^2 + bx + c, dengan a != 0.',
      '',
      '2. Sumbu Simetri dan Titik Puncak',
      '   x_p = -b / (2a)',
      '   y_p = f(x_p) = -D / (4a), dengan diskriminan D = b^2 - 4ac.',
      '',
      '3. Sifat Grafik Berdasarkan Nilai a dan D',
      '   - Jika a > 0, parabola terbuka ke atas (memiliki nilai minimum).',
      '   - Jika a < 0, parabola terbuka ke bawah (memiliki nilai maksimum).',
      '   - Jika D > 0, memotong sumbu X di dua titik berbeda.',
      '   - Jika D = 0, menyinggung sumbu X di satu titik.',
      '   - Jika D < 0, tidak memotong sumbu X.',
      '',
      'Latihan Singkat:',
      'Tentukan titik puncak dari f(x) = x^2 - 6x + 8 dan gambarkan sketsanya.',
    ].join('\n'),
    'utf8'
  );

  const slideFile = 'salindia-teks-eksposisi.txt';
  fs.writeFileSync(
    path.join(MATERIALS_DIR, slideFile),
    [
      'PRESENTASI: STRUKTUR TEKS EKSPOSISI (BAHASA INDONESIA KELAS X)',
      '',
      '[SLIDE 1 / 3] Pengertian',
      'Teks eksposisi memaparkan gagasan atau pendapat penulis yang didukung fakta dan argumen logis untuk memperluas wawasan pembaca.',
      '',
      '[SLIDE 2 / 3] Struktur Utama',
      '- Tesis: pernyataan pendapat awal penulis.',
      '- Argumentasi: rangkaian bukti, data, dan penalaran.',
      '- Penegasan Ulang: ringkasan penguat posisi penulis.',
      '',
      '[SLIDE 3 / 3] Kaidah Kebahasaan',
      'Menggunakan kata teknis sesuai topik, konjungsi kausalitas (karena, sehingga, akibatnya), serta kalimat baku yang objektif.',
    ].join('\n'),
    'utf8'
  );

  const insertMaterial = db.prepare(`
    INSERT INTO materials (subject_id, uploaded_by, title, description, category, file_path, file_name, file_mime, external_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const mat1 = Number(
    insertMaterial.run(
      mtkId,
      guruMtkId,
      'Modul Ringkasan: Grafik dan Titik Puncak Fungsi Kuadrat',
      'Catatan inti persamaan fungsi kuadrat, rumus sumbu simetri, serta contoh latihan untuk persiapan kuis bab 1.',
      'dokumen',
      `/uploads/materials/${docFile}`,
      docFile,
      'text/plain',
      ''
    ).lastInsertRowid
  );
  insertMaterial.run(
    bindId,
    guruBindId,
    'Salindia Presentasi: Struktur dan Kaidah Teks Eksposisi',
    'Materi ringkas tiga bagian struktur teks eksposisi beserta contoh konjungsi kausalitas.',
    'presentasi',
    `/uploads/materials/${slideFile}`,
    slideFile,
    'text/plain',
    ''
  );
  insertMaterial.run(
    mtkId,
    guruMtkId,
    'Video Pembahasan: Menentukan Akar Persamaan Kuadrat',
    'Tautan video pembelajaran pembahasan pemfaktoran dan rumus ABC untuk dipelajari mandiri sebelum pertemuan Kamis.',
    'video',
    '',
    '',
    '',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  );

  db.prepare('INSERT INTO material_progress (material_id, student_id) VALUES (?, ?)').run(mat1, siswa1Id);

  const insertAssignment = db.prepare(`
    INSERT INTO assignments (subject_id, created_by, title, instructions, due_date, max_score)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const task1 = Number(
    insertAssignment.run(
      mtkId,
      guruMtkId,
      'Latihan Soal Bab 1: Analisis Titik Puncak Parabola',
      'Kerjakan 3 soal berikut pada dokumen atau langsung di kolom jawaban:\n1. Tentukan titik puncak f(x) = x^2 - 6x + 8.\n2. Tentukan nilai diskriminan f(x) = 2x^2 + 4x + 5 dan simpulkan sifat perpotongan sumbu X.\n3. Susun fungsi kuadrat yang memiliki titik puncak (2, -1) dan melalui titik (0, 3).',
      addDaysIso(3),
      100
    ).lastInsertRowid
  );
  insertAssignment.run(
    bindId,
    guruBindId,
    'Menulis Kerangka Teks Eksposisi Isu Lingkungan Sekolah',
    'Susun kerangka teks eksposisi sepanjang 3 paragraf yang memuat Tesis, Argumentasi berdasar pengamatan di lingkungan sekolah, dan Penegasan Ulang.',
    addDaysIso(5),
    100
  );

  db.prepare(`
    INSERT INTO submissions (assignment_id, student_id, answer_text, is_late, score, feedback, graded_by, graded_at)
    VALUES (?, ?, ?, 0, 92, 'Langkah perhitungan sudah runtut dan jelas. Periksa kembali penulisan koordinat pada nomor 3 agar lebih teliti.', ?, datetime('now', 'localtime'))
  `).run(
    task1,
    siswa2Id,
    '1. x_p = 6/2 = 3, y_p = 9 - 18 + 8 = -1, jadi titik puncak (3, -1).\n2. D = 16 - 40 = -24 < 0, parabola tidak memotong sumbu X.\n3. f(x) = a(x-2)^2 - 1 -> 3 = 4a - 1 -> a = 1, sehingga f(x) = x^2 - 4x + 3.',
    guruMtkId
  );

  const insertQuiz = db.prepare(`
    INSERT INTO quizzes (subject_id, created_by, title, quiz_type, description, duration_minutes, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const quiz1 = Number(
    insertQuiz.run(
      mtkId,
      guruMtkId,
      'Kuis Bab 1: Fungsi Kuadrat',
      'kuis',
      'Evaluasi pemahaman konsep sumbu simetri, diskriminan, dan arah buka grafik fungsi kuadrat. Nilai pilihan ganda dihitung otomatis.',
      20,
      addDaysIso(4)
    ).lastInsertRowid
  );

  const insertQuestion = db.prepare(`
    INSERT INTO quiz_questions (quiz_id, question_text, question_type, options_json, correct_option, points, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertQuestion.run(
    quiz1,
    'Persamaan sumbu simetri dari fungsi kuadrat f(x) = x^2 - 8x + 12 adalah...',
    'pilihan_ganda',
    JSON.stringify(['x = -4', 'x = 2', 'x = 4', 'x = 8']),
    2,
    25,
    1
  );
  insertQuestion.run(
    quiz1,
    'Jika nilai a < 0 pada f(x) = ax^2 + bx + c, maka grafik parabola akan...',
    'pilihan_ganda',
    JSON.stringify([
      'Terbuka ke atas dan memiliki nilai minimum',
      'Terbuka ke bawah dan memiliki nilai maksimum',
      'Selalu memotong sumbu X di dua titik',
      'Berbentuk garis lurus sejajar sumbu X',
    ]),
    1,
    25,
    2
  );
  insertQuestion.run(
    quiz1,
    'Nilai diskriminan dari f(x) = x^2 - 4x + 4 adalah...',
    'pilihan_ganda',
    JSON.stringify(['0', '4', '16', '-16']),
    0,
    25,
    3
  );
  insertQuestion.run(
    quiz1,
    'Titik potong grafik f(x) = 2x^2 - 5x + 7 terhadap sumbu Y adalah...',
    'pilihan_ganda',
    JSON.stringify(['(0, 2)', '(0, -5)', '(7, 0)', '(0, 7)']),
    3,
    25,
    4
  );

  const insertPost = db.prepare(`
    INSERT INTO forum_posts (subject_id, class_id, author_id, post_type, is_pinned, title, content)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertPost.run(
    null,
    null,
    adminId,
    'pengumuman',
    1,
    'Jadwal Penerbitan Materi dan Kuis Semester Ganjil 2026/2027',
    'Seluruh siswa SMA Nusa Merah Putih diimbau memeriksa tenggat tugas dan kuis secara berkala di masing-masing mata pelajaran. Apabila kelas belum sesuai dengan daftar rombel, silakan hubungi Admin Tata Usaha.'
  );
  const post2 = Number(
    insertPost.run(
      mtkId,
      classX,
      guruMtkId,
      'diskusi',
      0,
      'Tanya Jawab Latihan Titik Puncak Fungsi Kuadrat',
      'Silakan tuliskan bagian yang masih membingungkan dari Modul Bab 1 atau Latihan Soal sebelum tenggat pengumpulan berakhir.'
    ).lastInsertRowid
  );

  db.prepare('INSERT INTO forum_replies (post_id, author_id, content) VALUES (?, ?, ?)').run(
    post2,
    siswa1Id,
    'Pak/Bu, untuk soal nomor 3 apakah bentuk akhir wajib dijabarkan menjadi ax^2 + bx + c atau boleh tetap dalam bentuk puncak a(x-p)^2 + q?'
  );
  db.prepare('INSERT INTO forum_replies (post_id, author_id, content) VALUES (?, ?, ?)').run(
    post2,
    guruMtkId,
    'Sebaiknya dijabarkan sampai bentuk umum ax^2 + bx + c agar terbiasa membaca koefisien a, b, dan c.'
  );

  logActivity({
    userId: adminId,
    userName: 'Admin Tata Usaha',
    userRole: 'admin',
    action: 'kelola_data',
    detail: 'Menyiapkan data kelas awal X IPA 1 dan XI IPS 1 serta mata pelajaran semester 2026/2027',
  });
  logActivity({
    userId: guruMtkId,
    userName: 'Guru Matematika',
    userRole: 'guru',
    action: 'upload_materi',
    detail: 'Mengunggah modul "Grafik dan Titik Puncak Fungsi Kuadrat"',
    subjectId: mtkId,
  });
  logActivity({
    userId: siswa1Id,
    userName: 'Siswa Kelas X-1',
    userRole: 'siswa',
    action: 'baca_materi',
    detail: 'Menandai selesai materi "Grafik dan Titik Puncak Fungsi Kuadrat"',
    subjectId: mtkId,
  });
  logActivity({
    userId: siswa2Id,
    userName: 'Siswa Kelas X-2',
    userRole: 'siswa',
    action: 'kumpul_tugas',
    detail: 'Mengumpulkan tugas "Latihan Soal Bab 1: Analisis Titik Puncak Parabola"',
    subjectId: mtkId,
  });
  logActivity({
    userId: guruMtkId,
    userName: 'Guru Matematika',
    userRole: 'guru',
    action: 'nilai_tugas',
    detail: 'Memberi nilai 92 pada tugas Siswa Kelas X-2',
    subjectId: mtkId,
  });
}
