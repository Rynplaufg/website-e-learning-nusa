import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { Avatar, StatePanel } from '../components/UiPrimitives.jsx';
import MaterialsView from './MaterialsView.jsx';
import AssignmentsView from './AssignmentsView.jsx';
import QuizzesView from './QuizzesView.jsx';
import ForumView from './ForumView.jsx';

export default function SubjectsView({ user, selectedSubjectId, onSelectSubject }) {
  const [subjects, setSubjects] = useState([]);
  const [classes, setClasses] = useState([]);
  const [detail, setDetail] = useState(null);
  const [roomTab, setRoomTab] = useState('materi');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadList() {
    setLoading(true);
    setError('');
    try {
      const [subList, clsList] = await Promise.all([
        apiRequest('/api/subjects'),
        apiRequest('/api/classes'),
      ]);
      setSubjects(subList);
      setClasses(clsList);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadList();
  }, []);

  useEffect(() => {
    if (!selectedSubjectId) {
      setDetail(null);
      return;
    }
    apiRequest(`/api/subjects/${selectedSubjectId}`)
      .then((d) => setDetail(d))
      .catch(() => setDetail(null));
  }, [selectedSubjectId]);

  if (selectedSubjectId && detail) {
    return (
      <div className="stack-lg">
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onSelectSubject(null)}
            style={{ marginBottom: 14 }}
          >
            Kembali ke Daftar Kelas & Mapel
          </button>
          <header className="editorial-header">
            <div>
              <div className="editorial-kicker">
                {detail.code} | Kelas {detail.class_name} ({detail.academic_year})
              </div>
              <h1>{detail.name}</h1>
              <p className="muted" style={{ marginTop: 6 }}>
                Pengampu: {detail.teacher_name || 'Belum ditetapkan'}
                {detail.schedule ? ` | Jadwal: ${detail.schedule}` : ''}
              </p>
            </div>
            <span className="tag">{detail.students.length} siswa terdaftar</span>
          </header>
          {detail.description && (
            <p className="muted" style={{ marginBottom: 16 }}>
              {detail.description}
            </p>
          )}
        </div>

        <div className="tabs-bar" role="tablist" aria-label="Bagian mata pelajaran">
          {[
            ['materi', 'Materi Pembelajaran'],
            ['tugas', 'Tugas'],
            ['kuis', 'Kuis & Ujian'],
            ['forum', 'Diskusi & Pengumuman'],
            ['peserta', `Peserta Kelas (${detail.students.length})`],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={roomTab === key}
              className="tab-btn"
              onClick={() => setRoomTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {roomTab === 'materi' && <MaterialsView user={user} fixedSubjectId={detail.id} />}
        {roomTab === 'tugas' && <AssignmentsView user={user} fixedSubjectId={detail.id} />}
        {roomTab === 'kuis' && <QuizzesView user={user} fixedSubjectId={detail.id} />}
        {roomTab === 'forum' && <ForumView user={user} fixedSubjectId={detail.id} />}
        {roomTab === 'peserta' && (
          <section className="panel">
            <div className="panel-header">
              <h2>Daftar Siswa Kelas {detail.class_name}</h2>
            </div>
            {detail.students.length === 0 ? (
              <StatePanel
                title="Belum ada siswa di kelas ini"
                description="Admin dapat menambahkan siswa ke kelas ini melalui menu Kelola Data Sekolah."
              />
            ) : (
              <div>
                {detail.students.map((st) => (
                  <div key={st.id} className="list-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Avatar name={st.name} />
                      <div>
                        <strong>{st.name}</strong>
                        <div className="muted mono" style={{ fontSize: '0.82rem' }}>
                          {st.identity_number || 'NISN belum diisi'} | {st.email}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <header className="editorial-header">
        <div>
          <div className="editorial-kicker">
            {user.role === 'siswa'
              ? user.class_name
                ? `Rombongan Belajar: ${user.class_name}`
                : 'Belum ada kelas aktif'
              : user.role === 'guru'
                ? 'Mata Pelajaran yang Anda Ampu'
                : 'Seluruh Kelas & Mata Pelajaran Sekolah'}
          </div>
          <h1>Kelas & Mata Pelajaran</h1>
        </div>
      </header>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat daftar mata pelajaran"
          description="Mengambil informasi kelas, pengampu, dan jumlah materi."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Daftar mata pelajaran gagal dimuat"
          description={error}
          actionLabel="Coba lagi"
          onAction={loadList}
        />
      )}

      {!loading && !error && subjects.length === 0 && (
        <StatePanel
          title="Belum ada mata pelajaran yang terhubung dengan akun Anda"
          description={
            user.role === 'siswa'
              ? 'Pastikan akun Anda sudah ditempatkan pada sebuah kelas oleh Admin Sekolah.'
              : 'Tambahkan mata pelajaran atau tetapkan guru pengampu melalui menu Kelola Data Sekolah.'
          }
        />
      )}

      {!loading && !error && subjects.length > 0 && (
        <div className="subject-grid">
          {subjects.map((sub) => {
            const pct =
              user.role === 'siswa' && sub.material_count > 0
                ? Math.round(((sub.completed_material_count || 0) / sub.material_count) * 100)
                : null;
            return (
              <article key={sub.id} className="panel stack-md">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <span className="tag">{sub.class_name}</span>
                  <span className="mono muted" style={{ fontSize: '0.82rem' }}>
                    {sub.code}
                  </span>
                </div>

                <div className="stack-sm">
                  <h2>{sub.name}</h2>
                  <p className="muted" style={{ fontSize: '0.88rem' }}>
                    {sub.description || 'Belum ada deskripsi silabus mata pelajaran.'}
                  </p>
                </div>

                <div className="stack-sm" style={{ fontSize: '0.85rem' }}>
                  <div>
                    <strong>Pengampu:</strong> {sub.teacher_name || 'Belum ditetapkan'}
                  </div>
                  {sub.schedule && (
                    <div className="muted">
                      <strong>Jadwal:</strong> {sub.schedule}
                    </div>
                  )}
                  <div className="muted mono" style={{ fontSize: '0.82rem' }}>
                    {sub.material_count} materi | {sub.assignment_count} tugas | {sub.quiz_count} kuis
                  </div>
                </div>

                {pct !== null && (
                  <div className="stack-sm">
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="muted" style={{ fontSize: '0.8rem' }}>
                      Kemajuan materi: {sub.completed_material_count}/{sub.material_count} selesai ({pct}%)
                    </span>
                  </div>
                )}

                <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setRoomTab('materi');
                      onSelectSubject(sub.id);
                    }}
                  >
                    Buka Ruang Mapel
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {user.role !== 'siswa' && classes.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <h2>Daftar Kelas SMA Nusa Merah Putih</h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nama Kelas</th>
                  <th>Tingkat</th>
                  <th>Tahun Ajaran</th>
                  <th>Wali Kelas</th>
                  <th>Siswa</th>
                  <th>Mapel</th>
                </tr>
              </thead>
              <tbody>
                {classes.map((cls) => (
                  <tr key={cls.id}>
                    <td>
                      <strong>{cls.name}</strong>
                    </td>
                    <td>Kelas {cls.grade_level}</td>
                    <td className="mono">{cls.academic_year}</td>
                    <td>{cls.homeroom_teacher_name || 'Belum ditetapkan'}</td>
                    <td className="mono">{cls.student_count}</td>
                    <td className="mono">{cls.subject_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
