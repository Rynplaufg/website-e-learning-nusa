import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { StatePanel, formatDateTime, roleLabel } from '../components/UiPrimitives.jsx';

const ACTION_LABELS = {
  login: 'Masuk Portal',
  register: 'Pendaftaran Akun',
  ganti_sandi: 'Ganti Sandi',
  minta_reset_sandi: 'Minta Reset Sandi',
  reset_sandi: 'Reset Sandi',
  upload_materi: 'Unggah Materi',
  baca_materi: 'Selesai Materi',
  buat_tugas: 'Buat Tugas',
  perpanjang_tugas: 'Perpanjang Tugas',
  kumpul_tugas: 'Kumpul Tugas',
  nilai_tugas: 'Penilaian Tugas',
  buat_kuis: 'Buat Kuis',
  kerjakan_kuis: 'Kerjakan Kuis',
  nilai_kuis: 'Penilaian Kuis',
  buat_post: 'Kiriman Forum',
  balas_forum: 'Balasan Forum',
  kelola_data: 'Kelola Data',
};

export default function ActivityView({ user }) {
  const [data, setData] = useState({ logs: [], studentSummary: [] });
  const [subjects, setSubjects] = useState([]);
  const [filterRole, setFilterRole] = useState('');
  const [filterAction, setFilterAction] = useState('');
  const [filterSubject, setFilterSubject] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filterRole) params.set('role', filterRole);
      if (filterAction) params.set('action', filterAction);
      if (filterSubject) params.set('subjectId', filterSubject);
      if (search.trim()) params.set('q', search.trim());

      const [act, subList] = await Promise.all([
        apiRequest(`/api/activity?${params.toString()}`),
        apiRequest('/api/subjects'),
      ]);
      setData(act);
      setSubjects(subList);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [filterRole, filterAction, filterSubject]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    loadData();
  }

  return (
    <div className="stack-lg">
      <header className="editorial-header">
        <div>
          <div className="editorial-kicker">
            {user.role === 'admin' ? 'Pemantauan Seluruh Sekolah' : 'Pemantauan Kelas Diampu'}
          </div>
          <h1>Pemantauan Aktivitas Pembelajaran</h1>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadData}>
          Segarkan Catatan
        </button>
      </header>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat catatan aktivitas pembelajaran"
          description="Menyusun ringkasan partisipasi siswa dan log aktivitas terbaru."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Data pemantauan gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadData}
        />
      )}

      {!loading && !error && (
        <>
          <section className="panel stack-md" aria-labelledby="student-engagement-heading">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 id="student-engagement-heading">Ringkasan Partisipasi Siswa</h2>
                <p className="muted" style={{ fontSize: '0.88rem' }}>
                  Dihitung langsung dari catatan materi selesai, tugas terkumpul, kuis dikerjakan, dan keaktifan forum.
                </p>
              </div>
            </div>

            {data.studentSummary.length === 0 ? (
              <StatePanel
                title="Belum ada siswa yang terdaftar pada cakupan Anda"
                description="Setelah siswa terdaftar di kelas Anda, progres aktivitas belajar mereka akan tampil di tabel ini."
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nama Siswa</th>
                      <th>Kelas</th>
                      <th>Materi Selesai</th>
                      <th>Tugas Terkumpul</th>
                      <th>Kuis Selesai</th>
                      <th>Kontribusi Forum</th>
                      <th>Aktivitas Terakhir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.studentSummary.map((st) => (
                      <tr key={st.id}>
                        <td>
                          <strong>{st.name}</strong>
                          {st.identity_number && (
                            <div className="muted mono" style={{ fontSize: '0.78rem' }}>
                              {st.identity_number}
                            </div>
                          )}
                        </td>
                        <td>{st.class_name || 'Belum ada kelas'}</td>
                        <td className="mono">{st.materials_completed}</td>
                        <td className="mono">{st.assignments_submitted}</td>
                        <td className="mono">{st.quizzes_completed}</td>
                        <td className="mono">{st.forum_contributions}</td>
                        <td className="mono muted">
                          {st.last_active ? formatDateTime(st.last_active) : 'Belum ada catatan'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel stack-md" aria-labelledby="activity-log-heading">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 id="activity-log-heading">Log Kronologis Aktivitas</h2>
            </div>

            <form className="filter-bar" onSubmit={handleSearchSubmit}>
              <div className="field">
                <label htmlFor="act-q">Cari Pengguna atau Keterangan</label>
                <input
                  id="act-q"
                  type="search"
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Nama pengguna atau judul materi/tugas"
                />
              </div>

              <div className="field">
                <label htmlFor="act-role">Peran</label>
                <select
                  id="act-role"
                  className="select"
                  value={filterRole}
                  onChange={(e) => setFilterRole(e.target.value)}
                >
                  <option value="">Semua peran</option>
                  <option value="siswa">Siswa</option>
                  <option value="guru">Guru</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="act-action">Jenis Aksi</label>
                <select
                  id="act-action"
                  className="select"
                  value={filterAction}
                  onChange={(e) => setFilterAction(e.target.value)}
                >
                  <option value="">Semua aksi</option>
                  {Object.entries(ACTION_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="act-sub">Mata Pelajaran</label>
                <select
                  id="act-sub"
                  className="select"
                  value={filterSubject}
                  onChange={(e) => setFilterSubject(e.target.value)}
                >
                  <option value="">Semua mapel</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.class_name})
                    </option>
                  ))}
                </select>
              </div>

              <button type="submit" className="btn btn-primary">
                Terapkan Filter
              </button>
            </form>

            {data.logs.length === 0 ? (
              <StatePanel
                title="Tidak ada log yang cocok dengan filter"
                description="Ubah kata kunci pencarian atau hapus filter untuk melihat catatan aktivitas lainnya."
                actionLabel="Reset filter"
                onAction={() => {
                  setFilterRole('');
                  setFilterAction('');
                  setFilterSubject('');
                  setSearch('');
                }}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Pengguna</th>
                      <th>Peran</th>
                      <th>Aksi</th>
                      <th>Rincian Aktivitas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.logs.map((log) => (
                      <tr key={log.id}>
                        <td className="mono muted" style={{ whiteSpace: 'nowrap' }}>
                          {formatDateTime(log.created_at)}
                        </td>
                        <td>
                          <strong>{log.user_name}</strong>
                        </td>
                        <td>
                          <span className="tag">{roleLabel(log.user_role)}</span>
                        </td>
                        <td>
                          <span className="tag tag-accent">{ACTION_LABELS[log.action] || log.action}</span>
                        </td>
                        <td>
                          {log.detail}
                          {log.subject_name && (
                            <span className="muted"> ({log.subject_name})</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
