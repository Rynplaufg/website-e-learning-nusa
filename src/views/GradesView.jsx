import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { StatePanel, formatDateTime } from '../components/UiPrimitives.jsx';

export default function GradesView({ user }) {
  const [data, setData] = useState(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadGrades(subjectOverride) {
    setLoading(true);
    setError('');
    try {
      const q = subjectOverride ? `?subjectId=${subjectOverride}` : '';
      const res = await apiRequest(`/api/grades${q}`);
      setData(res);
      if (res.selectedSubject && !subjectOverride) {
        setSelectedSubjectId(String(res.selectedSubject.id));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGrades('');
  }, []);

  function exportCsv() {
    if (!data || data.role === 'siswa' || !data.selectedSubject) return;
    const headers = [
      'Nama Siswa',
      'NISN',
      ...data.assignments.map((a) => `Tugas: ${a.title}`),
      ...data.quizzes.map((q) => `${q.quiz_type === 'ujian' ? 'Ujian' : 'Kuis'}: ${q.title}`),
      'Rata-rata',
    ];
    const lines = [headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(',')];
    for (const row of data.rows) {
      const cols = [
        row.student_name,
        row.identity_number || '',
        ...data.assignments.map((a) => row.submissions[a.id]?.score ?? ''),
        ...data.quizzes.map((q) => row.quiz_attempts[q.id]?.percentage ?? ''),
        row.average ?? '',
      ];
      lines.push(cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nilai-${data.selectedSubject.code}-${data.selectedSubject.class_name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack-lg">
      <header className="editorial-header">
        <div>
          <div className="editorial-kicker">
            {user.role === 'siswa' ? 'Transkrip Hasil Belajar' : 'Buku Nilai Mata Pelajaran'}
          </div>
          <h1>{user.role === 'siswa' ? 'Rekap Nilai Siswa' : 'Pengelolaan & Rekap Nilai'}</h1>
        </div>
        {data && data.role !== 'siswa' && data.rows?.length > 0 && (
          <button type="button" className="btn btn-secondary" onClick={exportCsv}>
            Ekspor Nilai (CSV)
          </button>
        )}
      </header>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat rekap nilai"
          description="Menghitung nilai tugas, kuis, dan rata-rata dari basis data."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Data nilai gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={() => loadGrades(selectedSubjectId)}
        />
      )}

      {!loading && !error && data && user.role === 'siswa' && (
        <>
          {data.subjects.length === 0 ? (
            <StatePanel
              title="Belum ada data nilai"
              description="Nilai tugas dan kuis Anda akan tampil di sini setelah kelas dan mata pelajaran ditetapkan."
            />
          ) : (
            <div className="stack-lg">
              {data.subjects.map((sub) => (
                <section key={sub.id} className="panel stack-md">
                  <div className="panel-header" style={{ marginBottom: 4 }}>
                    <div>
                      <span className="mono muted" style={{ fontSize: '0.82rem' }}>
                        {sub.code}
                      </span>
                      <h2>{sub.name}</h2>
                      <p className="muted" style={{ fontSize: '0.86rem' }}>
                        Guru: {sub.teacher_name || 'Belum ditetapkan'}
                      </p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="muted" style={{ fontSize: '0.8rem' }}>
                        Rata-rata Nilai
                      </div>
                      <div className="font-serif mono" style={{ fontSize: '1.75rem', fontWeight: 700 }}>
                        {sub.average !== null ? sub.average : '-'}
                      </div>
                    </div>
                  </div>

                  {sub.assignments.length === 0 && sub.quizzes.length === 0 ? (
                    <p className="muted">Belum ada tugas atau kuis yang diterbitkan pada mata pelajaran ini.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Komponen Penilaian</th>
                            <th>Jenis</th>
                            <th>Status</th>
                            <th>Nilai</th>
                            <th>Catatan</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sub.assignments.map((a) => (
                            <tr key={`a-${a.id}`}>
                              <td>
                                <strong>{a.title}</strong>
                              </td>
                              <td>Tugas</td>
                              <td>
                                {a.submitted_at
                                  ? a.score !== null && a.score !== undefined
                                    ? 'Sudah dinilai'
                                    : 'Menunggu nilai guru'
                                  : 'Belum mengumpulkan'}
                              </td>
                              <td className="mono">
                                {a.score !== null && a.score !== undefined
                                  ? `${a.score} / ${a.max_score}`
                                  : '-'}
                              </td>
                              <td className="muted">{a.feedback || '-'}</td>
                            </tr>
                          ))}
                          {sub.quizzes.map((q) => (
                            <tr key={`q-${q.id}`}>
                              <td>
                                <strong>{q.title}</strong>
                              </td>
                              <td>{q.quiz_type === 'ujian' ? 'Ujian' : 'Kuis'}</td>
                              <td>
                                {q.submitted_at
                                  ? q.needs_manual_grading
                                    ? 'Menunggu nilai esai'
                                    : `Selesai (${formatDateTime(q.submitted_at)})`
                                  : 'Belum dikerjakan'}
                              </td>
                              <td className="mono">
                                {q.percentage !== null && q.percentage !== undefined ? q.percentage : '-'}
                              </td>
                              <td className="muted">
                                {q.submitted_at ? `${q.total_score} / ${q.max_points} poin` : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {!loading && !error && data && user.role !== 'siswa' && (
        <>
          {data.subjects.length === 0 ? (
            <StatePanel
              title="Belum ada mata pelajaran untuk buku nilai"
              description="Tambahkan atau tetapkan mata pelajaran terlebih dahulu agar rekap nilai siswa dapat ditampilkan."
            />
          ) : (
            <div className="stack-md">
              <div className="filter-bar">
                <div className="field" style={{ maxWidth: 380 }}>
                  <label htmlFor="gradebook-subject">Pilih Mata Pelajaran</label>
                  <select
                    id="gradebook-subject"
                    className="select"
                    value={selectedSubjectId}
                    onChange={(e) => {
                      setSelectedSubjectId(e.target.value);
                      loadGrades(e.target.value);
                    }}
                  >
                    {data.subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.class_name} - {s.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {data.rows.length === 0 ? (
                <StatePanel
                  title="Belum ada siswa di kelas ini"
                  description="Tambahkan siswa ke kelas melalui menu Kelola Data Sekolah."
                />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nama Siswa</th>
                        <th>NISN</th>
                        {data.assignments.map((a) => (
                          <th key={`ha-${a.id}`}>Tugas: {a.title}</th>
                        ))}
                        {data.quizzes.map((q) => (
                          <th key={`hq-${q.id}`}>
                            {q.quiz_type === 'ujian' ? 'Ujian' : 'Kuis'}: {q.title}
                          </th>
                        ))}
                        <th>Rata-rata</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row) => (
                        <tr key={row.student_id}>
                          <td>
                            <strong>{row.student_name}</strong>
                          </td>
                          <td className="mono muted">{row.identity_number || '-'}</td>
                          {data.assignments.map((a) => {
                            const sub = row.submissions[a.id];
                            return (
                              <td key={`ca-${a.id}`} className="mono">
                                {sub
                                  ? sub.score !== null && sub.score !== undefined
                                    ? `${sub.score}/${a.max_score}`
                                    : 'Terkumpul'
                                  : '-'}
                              </td>
                            );
                          })}
                          {data.quizzes.map((q) => {
                            const qa = row.quiz_attempts[q.id];
                            return (
                              <td key={`cq-${q.id}`} className="mono">
                                {qa ? qa.percentage : '-'}
                              </td>
                            );
                          })}
                          <td className="mono">
                            <strong>{row.average !== null ? row.average : '-'}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
