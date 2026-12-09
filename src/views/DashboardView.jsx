import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import {
  StatePanel,
  deadlineStatus,
  formatDateTime,
  roleLabel,
} from '../components/UiPrimitives.jsx';

export default function DashboardView({ user, onNavigate, onOpenSubject }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <StatePanel
        kind="loading"
        title="Memuat ringkasan beranda"
        description="Mengambil jadwal belajar, daftar tugas, dan pengumuman terbaru dari basis data sekolah."
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        kind="error"
        title="Ringkasan beranda gagal dimuat"
        description={error}
        actionLabel="Muat ulang"
        onAction={loadDashboard}
      />
    );
  }

  if (user.role === 'siswa') {
    const openAssignments = (data.pendingAssignments || []).filter((a) => !a.submission_id);
    const openQuizzes = (data.pendingQuizzes || []).filter((q) => !q.attempt_id);

    return (
      <div className="stack-lg">
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">
              {user.class_name ? `Kelas ${user.class_name}` : 'Belum terdaftar di kelas'}
            </div>
            <h1>Agenda Belajar, {user.name}</h1>
          </div>
          <button type="button" className="btn btn-accent" onClick={() => onNavigate('subjects')}>
            Buka Mata Pelajaran
          </button>
        </header>

        <div className="workspace-split">
          <div className="stack-lg">
            <section className="panel" aria-labelledby="siswa-tasks-heading">
              <div className="panel-header">
                <div>
                  <h2 id="siswa-tasks-heading">Tugas Menunggu Pengumpulan</h2>
                  <p className="muted" style={{ fontSize: '0.88rem' }}>
                    Diurutkan berdasarkan tenggat waktu terdekat.
                  </p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('assignments')}>
                  Semua Tugas
                </button>
              </div>

              {openAssignments.length === 0 ? (
                <StatePanel
                  title="Tidak ada tugas yang belum dikumpulkan"
                  description="Semua tugas aktif pada kelas Anda telah dikumpulkan atau belum ada tugas baru dari guru."
                  actionLabel="Lihat riwayat tugas"
                  onAction={() => onNavigate('assignments')}
                />
              ) : (
                <div>
                  {openAssignments.map((task) => {
                    const status = deadlineStatus(task.due_date);
                    return (
                      <div key={task.id} className="list-row">
                        <div className="stack-sm">
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                            <span className="tag">{task.subject_name}</span>
                            <span className={`tag ${status.tone}`}>{status.label}</span>
                          </div>
                          <strong>{task.title}</strong>
                          <span className="muted mono" style={{ fontSize: '0.84rem' }}>
                            Tenggat: {formatDateTime(task.due_date)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onNavigate('assignments')}
                        >
                          Kerjakan
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel" aria-labelledby="siswa-quiz-heading">
              <div className="panel-header">
                <h2 id="siswa-quiz-heading">Kuis & Ujian Aktif</h2>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('quizzes')}>
                  Semua Kuis
                </button>
              </div>

              {openQuizzes.length === 0 ? (
                <StatePanel
                  title="Belum ada kuis yang menunggu dikerjakan"
                  description="Anda telah menyelesaikan kuis yang tersedia atau belum ada jadwal evaluasi baru."
                  actionLabel="Lihat daftar kuis"
                  onAction={() => onNavigate('quizzes')}
                />
              ) : (
                <div>
                  {openQuizzes.map((quiz) => (
                    <div key={quiz.id} className="list-row">
                      <div className="stack-sm">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <span className="tag">{quiz.subject_name}</span>
                          <span className="tag tag-accent">
                            {quiz.quiz_type === 'ujian' ? 'Ujian' : 'Kuis'}
                          </span>
                        </div>
                        <strong>{quiz.title}</strong>
                        <span className="muted mono" style={{ fontSize: '0.84rem' }}>
                          {quiz.question_count} soal, durasi {quiz.duration_minutes} menit, tutup {formatDateTime(quiz.due_date)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-accent btn-sm"
                        onClick={() => onNavigate('quizzes')}
                      >
                        Mulai Kuis
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="stack-lg">
            <section className="panel" aria-labelledby="siswa-subjects-heading">
              <div className="panel-header">
                <h2 id="siswa-subjects-heading">Mata Pelajaran Diikuti</h2>
              </div>
              {data.subjects.length === 0 ? (
                <StatePanel
                  title="Belum ada mata pelajaran"
                  description="Hubungi Admin Sekolah agar akun Anda ditempatkan pada kelas yang sesuai."
                />
              ) : (
                <div>
                  {data.subjects.map((sub) => {
                    const pct =
                      sub.material_count > 0
                        ? Math.round((sub.completed_material_count / sub.material_count) * 100)
                        : 0;
                    return (
                      <div key={sub.id} className="list-row">
                        <div className="stack-sm" style={{ flex: 1, minWidth: 180 }}>
                          <span className="mono muted" style={{ fontSize: '0.8rem' }}>
                            {sub.code}
                          </span>
                          <strong>{sub.name}</strong>
                          <span className="muted" style={{ fontSize: '0.84rem' }}>
                            {sub.teacher_name || 'Guru belum ditetapkan'}
                          </span>
                          <div className="progress-track" aria-label={`Kemajuan materi ${pct}%`}>
                            <div className="progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="muted" style={{ fontSize: '0.78rem' }}>
                            {sub.completed_material_count} dari {sub.material_count} materi dipelajari
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onOpenSubject(sub.id)}
                        >
                          Masuk
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel-subtle" aria-labelledby="siswa-ann-heading">
              <div className="panel-header">
                <h2 id="siswa-ann-heading">Pengumuman Terbaru</h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('forum')}>
                  Forum
                </button>
              </div>
              {data.announcements.length === 0 ? (
                <p className="muted">Belum ada pengumuman yang diterbitkan.</p>
              ) : (
                <div className="stack-md">
                  {data.announcements.map((ann) => (
                    <article key={ann.id} className="stack-sm">
                      <strong>{ann.title}</strong>
                      <p className="muted" style={{ fontSize: '0.88rem' }}>
                        {ann.content}
                      </p>
                      <span className="muted" style={{ fontSize: '0.78rem' }}>
                        {ann.author_name} ({roleLabel(ann.author_role)}), {formatDateTime(ann.created_at)}
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    );
  }

  if (user.role === 'guru') {
    return (
      <div className="stack-lg">
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">Ruang Kerja Guru</div>
            <h1>Selamat datang, {user.name}</h1>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => onNavigate('materials')}>
              Unggah Materi
            </button>
            <button type="button" className="btn btn-accent" onClick={() => onNavigate('assignments')}>
              Buat Tugas Baru
            </button>
          </div>
        </header>

        <div className="workspace-split">
          <div className="stack-lg">
            <section className="panel" aria-labelledby="guru-grading-heading">
              <div className="panel-header">
                <div>
                  <h2 id="guru-grading-heading">Perlu Diperiksa & Dinilai</h2>
                  <p className="muted" style={{ fontSize: '0.88rem' }}>
                    Daftar kiriman tugas dan kuis esai siswa yang belum memiliki nilai.
                  </p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('grades')}>
                  Buku Nilai
                </button>
              </div>

              {data.ungradedSubmissions.length === 0 && data.ungradedQuizzes.length === 0 ? (
                <StatePanel
                  title="Antrean penilaian bersih"
                  description="Semua pengumpulan tugas dan jawaban esai pada mata pelajaran yang Anda ampu sudah dinilai."
                  actionLabel="Periksa semua tugas"
                  onAction={() => onNavigate('assignments')}
                />
              ) : (
                <div>
                  {data.ungradedSubmissions.map((item) => (
                    <div key={`sub-${item.id}`} className="list-row">
                      <div className="stack-sm">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <span className="tag">{item.class_name}</span>
                          <span className="tag">{item.subject_name}</span>
                          {item.is_late ? <span className="tag tag-warning">Terlambat</span> : null}
                        </div>
                        <strong>
                          {item.student_name}: {item.assignment_title}
                        </strong>
                        <span className="muted mono" style={{ fontSize: '0.82rem' }}>
                          Dikumpulkan {formatDateTime(item.submitted_at)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onNavigate('assignments')}
                      >
                        Beri Nilai
                      </button>
                    </div>
                  ))}
                  {data.ungradedQuizzes.map((item) => (
                    <div key={`quiz-${item.id}`} className="list-row">
                      <div className="stack-sm">
                        <span className="tag tag-accent">Esai Kuis</span>
                        <strong>
                          {item.student_name}: {item.quiz_title}
                        </strong>
                        <span className="muted mono" style={{ fontSize: '0.82rem' }}>
                          {item.subject_name}, dikumpulkan {formatDateTime(item.submitted_at)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onNavigate('quizzes')}
                      >
                        Nilai Esai
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel" aria-labelledby="guru-activity-heading">
              <div className="panel-header">
                <h2 id="guru-activity-heading">Aktivitas Belajar Terbaru</h2>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('activity')}>
                  Lihat Pemantauan
                </button>
              </div>
              {data.recentActivity.length === 0 ? (
                <StatePanel
                  title="Belum ada aktivitas tercatat"
                  description="Aktivitas siswa seperti membaca materi, mengumpulkan tugas, atau mengerjakan kuis akan muncul di sini."
                />
              ) : (
                <div>
                  {data.recentActivity.map((log) => (
                    <div key={log.id} className="list-row">
                      <div className="stack-sm">
                        <strong>{log.user_name}</strong>
                        <span className="muted" style={{ fontSize: '0.88rem' }}>
                          {log.detail}
                        </span>
                      </div>
                      <span className="muted mono" style={{ fontSize: '0.8rem' }}>
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <aside className="stack-lg">
            <section className="panel" aria-labelledby="guru-subjects-heading">
              <div className="panel-header">
                <h2 id="guru-subjects-heading">Mata Pelajaran Diampu</h2>
              </div>
              {data.subjects.length === 0 ? (
                <StatePanel
                  title="Belum ada mata pelajaran ditetapkan"
                  description="Minta Admin Sekolah menetapkan mata pelajaran dan kelas yang Anda ampu."
                />
              ) : (
                <div>
                  {data.subjects.map((sub) => (
                    <div key={sub.id} className="list-row">
                      <div className="stack-sm">
                        <span className="mono muted" style={{ fontSize: '0.8rem' }}>
                          {sub.code} | {sub.class_name}
                        </span>
                        <strong>{sub.name}</strong>
                        <span className="muted" style={{ fontSize: '0.84rem' }}>
                          {sub.student_count} siswa, {sub.material_count} materi, {sub.assignment_count} tugas, {sub.quiz_count} kuis
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onOpenSubject(sub.id)}
                      >
                        Kelola
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    );
  }

  // Admin Dashboard
  const c = data.counts;
  return (
    <div className="stack-lg">
      <header className="editorial-header">
        <div>
          <div className="editorial-kicker">Administrasi SMA Nusa Merah Putih</div>
          <h1>Ikhtisar Data Sekolah</h1>
        </div>
        <button type="button" className="btn btn-accent" onClick={() => onNavigate('admin')}>
          Kelola Pengguna, Kelas & Mapel
        </button>
      </header>

      <section className="summary-strip" aria-label="Jumlah data terdaftar di basis data">
        <div className="summary-cell">
          <div className="summary-cell-label">Pengguna Terdaftar</div>
          <div className="summary-cell-value mono">{c.totalUsers}</div>
          <div className="summary-cell-sub">
            {c.totalAdmins} admin, {c.totalTeachers} guru, {c.totalStudents} siswa
          </div>
        </div>
        <div className="summary-cell">
          <div className="summary-cell-label">Kelas & Mata Pelajaran</div>
          <div className="summary-cell-value mono">
            {c.totalClasses} / {c.totalSubjects}
          </div>
          <div className="summary-cell-sub">Rombongan belajar dan mapel aktif</div>
        </div>
        <div className="summary-cell">
          <div className="summary-cell-label">Konten Pembelajaran</div>
          <div className="summary-cell-value mono">
            {c.totalMaterials + c.totalAssignments + c.totalQuizzes}
          </div>
          <div className="summary-cell-sub">
            {c.totalMaterials} materi, {c.totalAssignments} tugas, {c.totalQuizzes} kuis
          </div>
        </div>
      </section>

      <div className="workspace-split">
        <section className="panel" aria-labelledby="admin-activity-heading">
          <div className="panel-header">
            <h2 id="admin-activity-heading">Catatan Aktivitas Portal Terbaru</h2>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('activity')}>
              Buka Pemantauan
            </button>
          </div>
          {data.recentActivity.length === 0 ? (
            <StatePanel
              title="Belum ada log aktivitas"
              description="Setiap aksi login, unggah materi, pengumpulan tugas, dan pengelolaan data akan terekam di sini."
            />
          ) : (
            <div>
              {data.recentActivity.map((log) => (
                <div key={log.id} className="list-row">
                  <div className="stack-sm">
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <strong>{log.user_name}</strong>
                      <span className="tag">{roleLabel(log.user_role)}</span>
                    </div>
                    <span className="muted" style={{ fontSize: '0.88rem' }}>
                      {log.detail}
                    </span>
                  </div>
                  <span className="muted mono" style={{ fontSize: '0.8rem' }}>
                    {formatDateTime(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="panel-subtle">
          <div className="panel-header">
            <h2>Aksi Cepat Administrasi</h2>
          </div>
          <div className="stack-sm">
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('admin')}>
              Tambah atau Ubah Pengguna
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onNavigate('subjects')}>
              Tinjau Semua Mata Pelajaran
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onNavigate('grades')}>
              Buka Buku Nilai Sekolah
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onNavigate('forum')}>
              Terbitkan Pengumuman Sekolah
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
