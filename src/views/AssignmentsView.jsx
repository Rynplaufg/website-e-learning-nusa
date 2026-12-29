import React, { useEffect, useState } from 'react';
import { apiRequest, downloadAuthorizedFile } from '../api.js';
import {
  Modal,
  StatePanel,
  deadlineStatus,
  formatDateTime,
} from '../components/UiPrimitives.jsx';

function formatLocalInputDate(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

function defaultDueDateValue() {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  d.setHours(23, 59, 0, 0);
  return formatLocalInputDate(d);
}

function computeExtendedDate(currentDueDate, extraHours) {
  const currentMs = new Date(currentDueDate).getTime();
  const baseMs = Number.isNaN(currentMs) ? Date.now() : Math.max(Date.now(), currentMs);
  return formatLocalInputDate(new Date(baseMs + extraHours * 3600 * 1000));
}

export default function AssignmentsView({ user, fixedSubjectId = null }) {
  const [assignments, setAssignments] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filterSubject, setFilterSubject] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Teacher create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [subjectId, setSubjectId] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState(defaultDueDateValue);
  const [maxScore, setMaxScore] = useState(100);
  const [attachment, setAttachment] = useState(null);

  // Student submit modal
  const [submitTarget, setSubmitTarget] = useState(null);
  const [answerText, setAnswerText] = useState('');
  const [submitFile, setSubmitFile] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  // Teacher review/grade modal
  const [reviewData, setReviewData] = useState(null);
  const [gradeInputs, setGradeInputs] = useState({});
  const [gradeMsg, setGradeMsg] = useState('');

  // Teacher deadline extension modal (assignments only; excludes attendance & quizzes)
  const [extendTarget, setExtendTarget] = useState(null);
  const [extendDueDate, setExtendDueDate] = useState('');
  const [extendNote, setExtendNote] = useState('');
  const [extendError, setExtendError] = useState('');
  const [extendSaving, setExtendSaving] = useState(false);

  const canManage = user.role === 'guru' || user.role === 'admin';

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      const activeSub = fixedSubjectId ? String(fixedSubjectId) : filterSubject;
      if (activeSub) params.set('subjectId', activeSub);

      const [list, subList] = await Promise.all([
        apiRequest(`/api/assignments?${params.toString()}`),
        apiRequest('/api/subjects'),
      ]);
      setAssignments(list);
      setSubjects(subList);
      if (!subjectId && subList.length > 0) {
        setSubjectId(String(fixedSubjectId || subList[0].id));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [fixedSubjectId, filterSubject]);

  async function handleCreate(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('subject_id', fixedSubjectId ? String(fixedSubjectId) : subjectId);
      fd.append('title', title);
      fd.append('instructions', instructions);
      fd.append('due_date', dueDate);
      fd.append('max_score', String(maxScore));
      if (attachment) fd.append('attachment', attachment);

      await apiRequest('/api/assignments', { method: 'POST', body: fd });
      setCreateOpen(false);
      setTitle('');
      setInstructions('');
      setAttachment(null);
      await loadData();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(task) {
    try {
      await apiRequest(`/api/assignments/${task.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  function openStudentSubmit(task) {
    setSubmitTarget(task);
    setAnswerText(task.my_submission?.answer_text || '');
    setSubmitFile(null);
    setSubmitError('');
    setSubmitSuccess('');
  }

  async function handleStudentSubmit(e) {
    e.preventDefault();
    setSubmitError('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('answer_text', answerText);
      if (submitFile) fd.append('file', submitFile);

      await apiRequest(`/api/assignments/${submitTarget.id}/submit`, {
        method: 'POST',
        body: fd,
      });
      setSubmitSuccess('Tugas berhasil dikumpulkan.');
      await loadData();
      setTimeout(() => setSubmitTarget(null), 600);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function openReviewModal(task, preserveMsg = false) {
    if (!preserveMsg) setGradeMsg('');
    try {
      const data = await apiRequest(`/api/assignments/${task.id}/submissions`);
      setReviewData(data);
      const map = {};
      for (const st of data.students) {
        if (st.submission_id) {
          map[st.submission_id] = {
            score: st.score ?? '',
            feedback: st.feedback || '',
          };
        }
      }
      setGradeInputs(map);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveGrade(submissionId) {
    const entry = gradeInputs[submissionId];
    if (!entry || entry.score === '') {
      setGradeMsg('Masukkan nilai angka terlebih dahulu.');
      return;
    }
    setGradeMsg('');
    try {
      await apiRequest(`/api/submissions/${submissionId}/grade`, {
        method: 'PUT',
        body: { score: Number(entry.score), feedback: entry.feedback },
      });
      await openReviewModal(reviewData.assignment, true);
      setGradeMsg('Nilai dan catatan berhasil disimpan.');
      await loadData();
    } catch (err) {
      setGradeMsg(err.message);
    }
  }

  function openExtendModal(task) {
    setExtendTarget(task);
    setExtendDueDate(computeExtendedDate(task.due_date, 24));
    setExtendNote(task.extension_note || '');
    setExtendError('');
  }

  async function handleExtendDeadline(e) {
    e.preventDefault();
    if (!extendTarget) return;
    setExtendError('');
    setExtendSaving(true);
    try {
      await apiRequest(`/api/assignments/${extendTarget.id}/extend`, {
        method: 'PUT',
        body: {
          due_date: extendDueDate,
          extension_note: extendNote,
        },
      });
      setExtendTarget(null);
      await loadData();
    } catch (err) {
      setExtendError(err.message);
    } finally {
      setExtendSaving(false);
    }
  }

  return (
    <div className="stack-lg">
      {!fixedSubjectId && (
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">Penugasan & Pengumpulan Online</div>
            <h1>Daftar Tugas</h1>
          </div>
          {canManage && (
            <button type="button" className="btn btn-accent" onClick={() => setCreateOpen(true)}>
              Buat Tugas Baru
            </button>
          )}
        </header>
      )}

      <div className="filter-bar">
        {!fixedSubjectId && (
          <div className="field">
            <label htmlFor="task-filter-sub">Mata Pelajaran</label>
            <select
              id="task-filter-sub"
              className="select"
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
            >
              <option value="">Semua mata pelajaran</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.class_name})
                </option>
              ))}
            </select>
          </div>
        )}
        {fixedSubjectId && canManage && (
          <button type="button" className="btn btn-accent" onClick={() => setCreateOpen(true)}>
            Buat Tugas Baru
          </button>
        )}
      </div>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat daftar tugas"
          description="Mengambil rincian tugas, tenggat pengumpulan, dan status nilai."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Daftar tugas gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadData}
        />
      )}

      {!loading && !error && assignments.length === 0 && (
        <StatePanel
          title="Belum ada tugas yang diterbitkan"
          description={
            canManage
              ? 'Buat tugas beserta tenggat pengumpulan agar siswa dapat mengirimkan pekerjaan secara daring.'
              : 'Belum ada tugas aktif pada mata pelajaran ini.'
          }
          actionLabel={canManage ? 'Buat tugas pertama' : undefined}
          onAction={canManage ? () => setCreateOpen(true) : undefined}
        />
      )}

      {!loading && !error && assignments.length > 0 && (
        <div className="stack-md">
          {assignments.map((task) => {
            const status = deadlineStatus(task.due_date);
            const sub = task.my_submission;
            return (
              <article key={task.id} className="panel stack-md">
                <div className="list-row" style={{ padding: 0 }}>
                  <div className="stack-sm" style={{ flex: 1, minWidth: 250 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {!fixedSubjectId && (
                        <span className="tag">
                          {task.subject_name} ({task.class_name})
                        </span>
                      )}
                      <span className={`tag ${status.tone}`}>{status.label}</span>
                      {task.extended_from && (
                        <span className="tag tag-warning">Tenggat Diperpanjang</span>
                      )}
                      {user.role === 'siswa' && sub && (
                        <span className={`tag ${sub.is_late ? 'tag-warning' : 'tag-success'}`}>
                          {sub.is_late ? 'Dikumpulkan (Terlambat)' : 'Sudah dikumpulkan'}
                        </span>
                      )}
                      {user.role === 'siswa' && sub && sub.score !== null && sub.score !== undefined && (
                        <span className="tag tag-accent mono">
                          Nilai: {sub.score}/{task.max_score}
                        </span>
                      )}
                    </div>
                    <h3>{task.title}</h3>
                    <p style={{ whiteSpace: 'pre-wrap', fontSize: '0.92rem' }}>{task.instructions}</p>
                    <div className="muted mono" style={{ fontSize: '0.82rem' }}>
                      Tenggat: {formatDateTime(task.due_date)} | Skor maksimal: {task.max_score}
                      {canManage
                        ? ` | Terkumpul: ${task.submission_count}/${task.total_students} siswa (${task.graded_count} dinilai)`
                        : ''}
                    </div>
                    {task.extended_from && (
                      <div className="muted" style={{ fontSize: '0.82rem' }}>
                        Tenggat awal: <span className="mono">{formatDateTime(task.extended_from)}</span>
                        {task.extension_note ? ` | Alasan: ${task.extension_note}` : ''}
                      </div>
                    )}
                    {task.attachment_path && (
                      <div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            downloadAuthorizedFile(task.attachment_path, task.attachment_name).catch((err) =>
                              setError(err.message)
                            )
                          }
                        >
                          Lampiran Guru: {task.attachment_name}
                        </button>
                      </div>
                    )}
                    {user.role === 'siswa' && sub?.feedback && (
                      <div className="panel-subtle" style={{ marginTop: 6 }}>
                        <strong>Catatan Guru:</strong>
                        <p className="muted" style={{ marginTop: 4 }}>
                          {sub.feedback}
                        </p>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {user.role === 'siswa' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${sub ? 'btn-secondary' : 'btn-accent'}`}
                        onClick={() => openStudentSubmit(task)}
                      >
                        {sub ? 'Perbarui Pengumpulan' : 'Kumpulkan Tugas'}
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openReviewModal(task)}
                        >
                          Periksa & Nilai ({task.submission_count})
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openExtendModal(task)}
                        >
                          Perpanjang Tenggat
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(task)}
                        >
                          Hapus
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Teacher Create Assignment Modal */}
      <Modal
        open={createOpen}
        title="Buat Tugas Baru"
        subtitle="Tetapkan instruksi jelas dan tenggat pengumpulan bagi siswa."
        onClose={() => setCreateOpen(false)}
      >
        <form className="form-stack" onSubmit={handleCreate}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          {!fixedSubjectId && (
            <div className="field">
              <label htmlFor="t-sub">Mata Pelajaran</label>
              <select
                id="t-sub"
                className="select"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                required
              >
                <option value="">Pilih mata pelajaran</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.class_name})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label htmlFor="t-title">Judul Tugas</label>
            <input
              id="t-title"
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Latihan Pemfaktoran Persamaan Kuadrat"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="t-inst">Instruksi Pengerjaan</label>
            <textarea
              id="t-inst"
              className="textarea"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Tuliskan soal atau langkah pengumpulan tugas secara rinci"
              required
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="t-due">Tenggat Pengumpulan</label>
              <input
                id="t-due"
                type="datetime-local"
                className="input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="t-max">Skor Maksimal</label>
              <input
                id="t-max"
                type="number"
                className="input"
                min="1"
                max="1000"
                value={maxScore}
                onChange={(e) => setMaxScore(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="t-file">Lampiran Lembar Kerja (opsional)</label>
            <input
              id="t-file"
              type="file"
              className="input"
              onChange={(e) => setAttachment(e.target.files?.[0] || null)}
            />
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Terbitkan Tugas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Student Submit Modal */}
      <Modal
        open={Boolean(submitTarget)}
        title={submitTarget ? `Kumpulkan: ${submitTarget.title}` : 'Kumpulkan Tugas'}
        subtitle={
          submitTarget ? `Tenggat pengumpulan: ${formatDateTime(submitTarget.due_date)}` : ''
        }
        onClose={() => setSubmitTarget(null)}
      >
        <form className="form-stack" onSubmit={handleStudentSubmit}>
          {submitError && (
            <div className="alert alert-error" role="alert">
              <span>{submitError}</span>
            </div>
          )}
          {submitSuccess && (
            <div className="alert alert-success" role="status">
              <span>{submitSuccess}</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="sub-text">Jawaban Tertulis</label>
            <textarea
              id="sub-text"
              className="textarea"
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="Ketik jawaban tugas Anda atau catatan untuk berkas yang diunggah"
            />
          </div>

          <div className="field">
            <label htmlFor="sub-file">Unggah Berkas Tugas (PDF, DOCX, gambar, zip)</label>
            <input
              id="sub-file"
              type="file"
              className="input"
              onChange={(e) => setSubmitFile(e.target.files?.[0] || null)}
            />
            {submitTarget?.my_submission?.file_name && (
              <span className="field-hint">
                Berkas tersimpan sebelumnya: {submitTarget.my_submission.file_name}
              </span>
            )}
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setSubmitTarget(null)}>
              Tutup
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Mengirim...' : 'Kirim Pengumpulan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Teacher Review & Grading Modal */}
      <Modal
        open={Boolean(reviewData)}
        large
        title={reviewData ? `Pengumpulan: ${reviewData.assignment.title}` : 'Pengumpulan Tugas'}
        subtitle={
          reviewData
            ? `${reviewData.assignment.subject_name} | Kelas ${reviewData.assignment.class_name} | Skor maksimal ${reviewData.assignment.max_score}`
            : ''
        }
        onClose={() => setReviewData(null)}
      >
        {reviewData && (
          <div className="stack-md">
            {gradeMsg && (
              <div className="alert alert-success" role="status">
                <span>{gradeMsg}</span>
              </div>
            )}

            {reviewData.students.length === 0 ? (
              <StatePanel
                title="Belum ada siswa terdaftar di kelas ini"
                description="Tambahkan siswa ke kelas melalui menu Kelola Data Sekolah."
              />
            ) : (
              reviewData.students.map((st) => {
                const draft = gradeInputs[st.submission_id] || { score: '', feedback: '' };
                return (
                  <div key={st.student_id} className="panel-subtle stack-sm">
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong>{st.student_name}</strong>{' '}
                        <span className="muted mono" style={{ fontSize: '0.82rem' }}>
                          {st.identity_number}
                        </span>
                      </div>
                      {st.submission_id ? (
                        <span className={`tag ${st.is_late ? 'tag-warning' : 'tag-success'}`}>
                          {st.is_late ? 'Terlambat' : 'Tepat waktu'} | {formatDateTime(st.submitted_at)}
                        </span>
                      ) : (
                        <span className="tag tag-danger">Belum mengumpulkan</span>
                      )}
                    </div>

                    {st.submission_id && (
                      <>
                        {st.answer_text && (
                          <pre className="pre-box">{st.answer_text}</pre>
                        )}
                        {st.file_path && (
                          <div>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                downloadAuthorizedFile(st.file_path, st.file_name).catch((err) =>
                                  setGradeMsg(err.message)
                                )
                              }
                            >
                              Unduh Berkas Siswa: {st.file_name}
                            </button>
                          </div>
                        )}

                        <div className="form-grid" style={{ marginTop: 8 }}>
                          <div className="field">
                            <label htmlFor={`score-${st.submission_id}`}>
                              Nilai (0 - {reviewData.assignment.max_score})
                            </label>
                            <input
                              id={`score-${st.submission_id}`}
                              type="number"
                              min="0"
                              max={reviewData.assignment.max_score}
                              className="input"
                              value={draft.score}
                              onChange={(e) =>
                                setGradeInputs((prev) => ({
                                  ...prev,
                                  [st.submission_id]: { ...draft, score: e.target.value },
                                }))
                              }
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`fb-${st.submission_id}`}>Catatan Umpan Balik</label>
                            <input
                              id={`fb-${st.submission_id}`}
                              type="text"
                              className="input"
                              value={draft.feedback}
                              placeholder="Tulis komentar perbaikan atau apresiasi"
                              onChange={(e) =>
                                setGradeInputs((prev) => ({
                                  ...prev,
                                  [st.submission_id]: { ...draft, feedback: e.target.value },
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleSaveGrade(st.submission_id)}
                          >
                            Simpan Nilai
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </Modal>
      {/* Teacher Extend Deadline Modal */}
      <Modal
        open={Boolean(extendTarget)}
        title={extendTarget ? `Perpanjang Tenggat: ${extendTarget.title}` : 'Perpanjang Tenggat Tugas'}
        subtitle={
          extendTarget ? `Tenggat saat ini: ${formatDateTime(extendTarget.due_date)}` : ''
        }
        onClose={() => setExtendTarget(null)}
      >
        {extendTarget && (
          <form className="form-stack" onSubmit={handleExtendDeadline}>
            {extendError && (
              <div className="alert alert-error" role="alert">
                <span>{extendError}</span>
              </div>
            )}

            <div className="field">
              <span className="field-hint">
                Penambahan waktu hanya berlaku untuk tugas (tidak berlaku untuk absensi maupun kuis). Pengumpulan siswa yang masuk sebelum tenggat baru akan otomatis diperbarui menjadi tepat waktu.
              </span>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setExtendDueDate(computeExtendedDate(extendTarget.due_date, 24))}
              >
                +24 Jam
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setExtendDueDate(computeExtendedDate(extendTarget.due_date, 72))}
              >
                +3 Hari
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setExtendDueDate(computeExtendedDate(extendTarget.due_date, 168))}
              >
                +7 Hari
              </button>
            </div>

            <div className="field">
              <label htmlFor="ext-due">Tenggat Pengumpulan Baru</label>
              <input
                id="ext-due"
                type="datetime-local"
                className="input"
                value={extendDueDate}
                onChange={(e) => setExtendDueDate(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="ext-note">Alasan Perpanjangan (opsional)</label>
              <input
                id="ext-note"
                type="text"
                className="input"
                maxLength={500}
                value={extendNote}
                onChange={(e) => setExtendNote(e.target.value)}
                placeholder="Contoh: Tambahan waktu bagi siswa yang terkendala jaringan"
              />
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setExtendTarget(null)}
              >
                Batal
              </button>
              <button type="submit" className="btn btn-accent" disabled={extendSaving}>
                {extendSaving ? 'Menyimpan...' : 'Simpan Tenggat Baru'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
