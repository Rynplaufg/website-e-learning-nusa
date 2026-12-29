import React, { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api.js';
import {
  Modal,
  StatePanel,
  deadlineStatus,
  formatDateTime,
} from '../components/UiPrimitives.jsx';

function defaultDue() {
  const d = new Date();
  d.setDate(d.getDate() + 4);
  d.setHours(21, 0, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function emptyQuestion() {
  return {
    question_text: '',
    question_type: 'pilihan_ganda',
    options: ['', '', '', ''],
    correct_option: 0,
    points: 25,
  };
}

function formatTimer(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function QuizzesView({ user, fixedSubjectId = null }) {
  const [quizzes, setQuizzes] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filterSubject, setFilterSubject] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Teacher builder modal
  const [builderOpen, setBuilderOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [subjectId, setSubjectId] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [title, setTitle] = useState('');
  const [quizType, setQuizType] = useState('kuis');
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState(20);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [questions, setQuestions] = useState([emptyQuestion()]);

  // Active quiz session (student taking or viewing result)
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [startedAt, setStartedAt] = useState('');
  const [submittingAttempt, setSubmittingAttempt] = useState(false);
  const submitLockRef = useRef(false);

  // Teacher attempts inspection & essay grading
  const [attemptsModal, setAttemptsModal] = useState(null);
  const [essayDrafts, setEssayDrafts] = useState({});
  const [gradeStatus, setGradeStatus] = useState('');

  const canManage = user.role === 'guru' || user.role === 'admin';

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      const activeSub = fixedSubjectId ? String(fixedSubjectId) : filterSubject;
      if (activeSub) params.set('subjectId', activeSub);

      const [list, subList] = await Promise.all([
        apiRequest(`/api/quizzes?${params.toString()}`),
        apiRequest('/api/subjects'),
      ]);
      setQuizzes(list);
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

  // Countdown timer synced with server-side quiz session.
  useEffect(() => {
    if (!activeQuiz || activeQuiz.my_attempt || activeQuiz.is_expired || user.role !== 'siswa') return undefined;
    if (secondsLeft <= 0) {
      if (!submitLockRef.current) {
        submitLockRef.current = true;
        handleSubmitQuiz();
      }
      return undefined;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuiz, secondsLeft, user.role]);

  async function openQuiz(quizSummary) {
    setError('');
    try {
      const detail = await apiRequest(`/api/quizzes/${quizSummary.id}`);
      setActiveQuiz(detail);
      setCurrentIdx(0);
      setAnswers(detail.my_attempt?.answers || {});
      setStartedAt(detail.session_started_at || new Date().toISOString());
      setSecondsLeft(
        typeof detail.remaining_seconds === 'number'
          ? detail.remaining_seconds
          : (detail.duration_minutes || 20) * 60
      );
      submitLockRef.current = false;
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSubmitQuiz() {
    if (!activeQuiz) return;
    setSubmittingAttempt(true);
    try {
      await apiRequest(`/api/quizzes/${activeQuiz.id}/attempt`, {
        method: 'POST',
        body: { answers, started_at: startedAt },
      });
      const refreshed = await apiRequest(`/api/quizzes/${activeQuiz.id}`);
      setActiveQuiz(refreshed);
      await loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingAttempt(false);
    }
  }

  async function handleCreateQuiz(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiRequest('/api/quizzes', {
        method: 'POST',
        body: {
          subject_id: fixedSubjectId ? Number(fixedSubjectId) : Number(subjectId),
          title,
          quiz_type: quizType,
          description,
          duration_minutes: Number(duration),
          due_date: dueDate,
          questions,
        },
      });
      setBuilderOpen(false);
      setTitle('');
      setDescription('');
      setQuestions([emptyQuestion()]);
      await loadData();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteQuiz(quiz) {
    try {
      await apiRequest(`/api/quizzes/${quiz.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openAttempts(quiz, preserveStatus = false) {
    if (!preserveStatus) setGradeStatus('');
    try {
      const data = await apiRequest(`/api/quizzes/${quiz.id}/attempts`);
      setAttemptsModal(data);
      const map = {};
      for (const att of data.attempts) {
        map[att.id] = { ...(att.essay_scores || {}) };
      }
      setEssayDrafts(map);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleGradeEssay(attemptId) {
    setGradeStatus('');
    try {
      await apiRequest(`/api/quiz-attempts/${attemptId}/grade`, {
        method: 'PUT',
        body: { essay_scores: essayDrafts[attemptId] || {} },
      });
      await openAttempts(attemptsModal.quiz, true);
      setGradeStatus('Nilai esai berhasil disimpan dan total skor diperbarui.');
      await loadData();
    } catch (err) {
      setGradeStatus(err.message);
    }
  }

  function updateQuestion(index, patch) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  // Focused Quiz Taking / Result Review Screen
  if (activeQuiz) {
    const attempt = activeQuiz.my_attempt;
    const isTaking = user.role === 'siswa' && !attempt && !activeQuiz.is_expired;
    const currentQ = activeQuiz.questions[currentIdx];

    return (
      <div className="stack-lg">
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveQuiz(null)}
            style={{ marginBottom: 14 }}
          >
            Kembali ke Daftar Kuis
          </button>

          <header className="editorial-header">
            <div>
              <div className="editorial-kicker">
                {activeQuiz.subject_name} ({activeQuiz.class_name}) |{' '}
                {activeQuiz.quiz_type === 'ujian' ? 'Ujian Online' : 'Kuis Online'}
              </div>
              <h1>{activeQuiz.title}</h1>
            </div>
            {isTaking && (
              <div className="tag tag-accent mono" role="timer" aria-live="off" style={{ fontSize: '1rem', padding: '8px 14px' }}>
                Sisa waktu: {formatTimer(secondsLeft)}
              </div>
            )}
          </header>
        </div>

        {attempt && (
          <section className="panel-subtle" aria-label="Ringkasan hasil kuis">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
              <div className="stack-sm">
                <h2>Hasil Penilaian Anda</h2>
                <p className="muted">
                  Dikumpulkan pada {formatDateTime(attempt.submitted_at)}.
                  {attempt.needs_manual_grading
                    ? ' Soal esai sedang menunggu pemeriksaan guru.'
                    : ' Seluruh soal telah dinilai.'}
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="muted" style={{ fontSize: '0.82rem' }}>
                  Nilai Akhir
                </div>
                <div className="font-serif mono" style={{ fontSize: '2.2rem', fontWeight: 700 }}>
                  {attempt.percentage}
                </div>
                <div className="muted mono" style={{ fontSize: '0.82rem' }}>
                  {attempt.total_score} / {attempt.max_points} poin
                </div>
              </div>
            </div>
          </section>
        )}

        {isTaking && currentQ ? (
          <div className="quiz-layout">
            <section className="panel stack-md">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="tag">
                  Soal {currentIdx + 1} dari {activeQuiz.questions.length}
                </span>
                <span className="muted mono" style={{ fontSize: '0.84rem' }}>
                  Bobot: {currentQ.points} poin
                </span>
              </div>

              <h2 style={{ fontSize: '1.2rem' }}>{currentQ.question_text}</h2>

              {currentQ.question_type === 'pilihan_ganda' ? (
                <div className="stack-sm" role="radiogroup" aria-label={`Pilihan jawaban soal ${currentIdx + 1}`}>
                  {currentQ.options.map((opt, optIdx) => {
                    const selected = String(answers[String(currentQ.id)]) === String(optIdx);
                    return (
                      <label
                        key={optIdx}
                        className={`quiz-option ${selected ? 'selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name={`q-${currentQ.id}`}
                          checked={selected}
                          onChange={() =>
                            setAnswers((prev) => ({ ...prev, [String(currentQ.id)]: optIdx }))
                          }
                        />
                        <span>
                          <strong>{String.fromCharCode(65 + optIdx)}.</strong> {opt}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <div className="field">
                  <label htmlFor={`essay-${currentQ.id}`}>Jawaban Uraian</label>
                  <textarea
                    id={`essay-${currentQ.id}`}
                    className="textarea"
                    value={answers[String(currentQ.id)] || ''}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [String(currentQ.id)]: e.target.value }))
                    }
                    placeholder="Tuliskan jawaban uraian Anda dengan jelas"
                  />
                </div>
              )}

              <div className="form-actions" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                >
                  Soal Sebelumnya
                </button>
                {currentIdx < activeQuiz.questions.length - 1 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setCurrentIdx((i) => i + 1)}
                  >
                    Soal Berikutnya
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={submittingAttempt}
                    onClick={handleSubmitQuiz}
                  >
                    {submittingAttempt ? 'Mengirim jawaban...' : 'Kumpulkan Kuis'}
                  </button>
                )}
              </div>
            </section>

            <aside className="panel stack-md">
              <h3>Navigasi Nomor Soal</h3>
              <div className="quiz-nav-grid">
                {activeQuiz.questions.map((q, idx) => {
                  const ans = answers[String(q.id)];
                  const hasAnswer = ans !== undefined && ans !== '';
                  return (
                    <button
                      key={q.id}
                      type="button"
                      className={`quiz-num-btn ${hasAnswer ? 'answered' : ''} ${idx === currentIdx ? 'current' : ''}`}
                      onClick={() => setCurrentIdx(idx)}
                      aria-label={`Pindah ke soal nomor ${idx + 1}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
              <p className="muted" style={{ fontSize: '0.82rem' }}>
                Terjawab: {Object.values(answers).filter((v) => v !== '' && v !== undefined).length} dari{' '}
                {activeQuiz.questions.length} soal.
              </p>
              <button
                type="button"
                className="btn btn-accent"
                disabled={submittingAttempt}
                onClick={handleSubmitQuiz}
              >
                {submittingAttempt ? 'Mengirim...' : 'Selesai & Kumpulkan'}
              </button>
            </aside>
          </div>
        ) : (
          <div className="stack-md">
            {activeQuiz.questions.map((q, idx) => {
              const studentAns = attempt?.answers?.[String(q.id)];
              const isCorrect =
                q.question_type === 'pilihan_ganda' &&
                studentAns !== undefined &&
                Number(studentAns) === Number(q.correct_option);
              return (
                <article key={q.id} className="panel stack-sm">
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <strong>
                      Soal {idx + 1} ({q.points} poin)
                    </strong>
                    {attempt && q.question_type === 'pilihan_ganda' && (
                      <span className={`tag ${isCorrect ? 'tag-success' : 'tag-danger'}`}>
                        {isCorrect ? 'Benar' : 'Belum tepat'}
                      </span>
                    )}
                    {q.question_type === 'esai' && <span className="tag">Esai</span>}
                  </div>
                  <p>{q.question_text}</p>
                  {q.question_type === 'pilihan_ganda' ? (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                      {q.options.map((opt, oi) => {
                        const isKey = Number(q.correct_option) === oi;
                        const isPicked = attempt && Number(studentAns) === oi;
                        return (
                          <li key={oi} style={{ marginBottom: 4 }}>
                            <strong>{String.fromCharCode(65 + oi)}.</strong> {opt}{' '}
                            {isKey && <span className="tag tag-success">Kunci Jawaban</span>}{' '}
                            {isPicked && !isKey && <span className="tag tag-danger">Pilihan Anda</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="panel-subtle">
                      <strong>Jawaban Anda:</strong>
                      <p style={{ marginTop: 4 }}>{studentAns || 'Tidak dijawab'}</p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="stack-lg">
      {!fixedSubjectId && (
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">Evaluasi Pembelajaran Daring</div>
            <h1>Kuis & Ujian Online</h1>
            <p className="muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
              Tenggat waktu kuis dan ujian bersifat tetap dan tidak dapat diperpanjang.
            </p>
          </div>
          {canManage && (
            <button type="button" className="btn btn-accent" onClick={() => setBuilderOpen(true)}>
              Buat Kuis / Ujian
            </button>
          )}
        </header>
      )}

      <div className="filter-bar">
        {!fixedSubjectId && (
          <div className="field">
            <label htmlFor="quiz-filter-sub">Mata Pelajaran</label>
            <select
              id="quiz-filter-sub"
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
          <button type="button" className="btn btn-accent" onClick={() => setBuilderOpen(true)}>
            Buat Kuis / Ujian
          </button>
        )}
      </div>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat daftar kuis dan ujian"
          description="Mengambil jadwal evaluasi dan status pengerjaan."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Daftar kuis gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadData}
        />
      )}

      {!loading && !error && quizzes.length === 0 && (
        <StatePanel
          title="Belum ada kuis atau ujian"
          description={
            canManage
              ? 'Susun soal pilihan ganda (dinilai otomatis) atau esai untuk mengevaluasi pemahaman siswa.'
              : 'Belum ada kuis atau ujian yang dijadwalkan pada mata pelajaran ini.'
          }
          actionLabel={canManage ? 'Buat kuis pertama' : undefined}
          onAction={canManage ? () => setBuilderOpen(true) : undefined}
        />
      )}

      {!loading && !error && quizzes.length > 0 && (
        <div className="stack-md">
          {quizzes.map((quiz) => {
            const st = deadlineStatus(quiz.due_date);
            const attempt = quiz.my_attempt;
            return (
              <article key={quiz.id} className="panel">
                <div className="list-row" style={{ padding: 0 }}>
                  <div className="stack-sm" style={{ flex: 1, minWidth: 240 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <span className="tag tag-accent">
                        {quiz.quiz_type === 'ujian' ? 'Ujian' : 'Kuis'}
                      </span>
                      {!fixedSubjectId && (
                        <span className="tag">
                          {quiz.subject_name} ({quiz.class_name})
                        </span>
                      )}
                      <span className={`tag ${st.tone}`}>{st.label}</span>
                      {attempt && (
                        <span className="tag tag-success mono">
                          Selesai | Nilai: {attempt.percentage}
                        </span>
                      )}
                    </div>
                    <h3>{quiz.title}</h3>
                    {quiz.description && (
                      <p className="muted" style={{ fontSize: '0.9rem' }}>
                        {quiz.description}
                      </p>
                    )}
                    <div className="muted mono" style={{ fontSize: '0.82rem' }}>
                      {quiz.question_count} soal ({quiz.total_points} poin) | Durasi {quiz.duration_minutes}{' '}
                      menit | Tenggat {formatDateTime(quiz.due_date)}
                      {canManage ? ` | Dikerjakan: ${quiz.attempt_count} siswa` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {user.role === 'siswa' && (
                      <button
                        type="button"
                        className={`btn btn-sm ${attempt ? 'btn-secondary' : 'btn-accent'}`}
                        onClick={() => openQuiz(quiz)}
                      >
                        {attempt ? 'Lihat Hasil & Pembahasan' : 'Mulai Kerjakan'}
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openQuiz(quiz)}
                        >
                          Pratinjau Soal
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openAttempts(quiz)}
                        >
                          Hasil Siswa ({quiz.attempt_count})
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDeleteQuiz(quiz)}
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

      {/* Teacher Quiz Builder Modal */}
      <Modal
        open={builderOpen}
        large
        title="Buat Kuis atau Ujian Online"
        subtitle="Soal pilihan ganda dinilai otomatis. Batas waktu kuis bersifat tetap dan tidak dapat diperpanjang."
        onClose={() => setBuilderOpen(false)}
      >
        <form className="form-stack" onSubmit={handleCreateQuiz}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <div className="form-grid">
            {!fixedSubjectId && (
              <div className="field">
                <label htmlFor="qz-sub">Mata Pelajaran</label>
                <select
                  id="qz-sub"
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
              <label htmlFor="qz-type">Jenis Evaluasi</label>
              <select
                id="qz-type"
                className="select"
                value={quizType}
                onChange={(e) => setQuizType(e.target.value)}
              >
                <option value="kuis">Kuis Harian</option>
                <option value="ujian">Ujian / Penilaian Tengah-Akhir Semester</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="qz-title">Judul Kuis / Ujian</label>
            <input
              id="qz-title"
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Penilaian Harian Bab 2"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="qz-desc">Petunjuk Pengerjaan</label>
            <textarea
              id="qz-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Aturan pengerjaan dan cakupan materi yang diujikan"
            />
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="qz-dur">Durasi (menit)</label>
              <input
                id="qz-dur"
                type="number"
                min="5"
                max="240"
                className="input"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="qz-due">Batas Waktu Pengumpulan</label>
              <input
                id="qz-due"
                type="datetime-local"
                className="input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="stack-md">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Daftar Soal ({questions.length})</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setQuestions((prev) => [...prev, emptyQuestion()])}
              >
                Tambah Soal
              </button>
            </div>

            {questions.map((q, idx) => (
              <div key={idx} className="panel-subtle stack-sm">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong>Soal {idx + 1}</strong>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Hapus Soal
                    </button>
                  )}
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor={`qt-${idx}`}>Tipe Soal</label>
                    <select
                      id={`qt-${idx}`}
                      className="select"
                      value={q.question_type}
                      onChange={(e) => updateQuestion(idx, { question_type: e.target.value })}
                    >
                      <option value="pilihan_ganda">Pilihan Ganda (Nilai Otomatis)</option>
                      <option value="esai">Esai / Uraian (Nilai Guru)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`qp-${idx}`}>Bobot Poin</label>
                    <input
                      id={`qp-${idx}`}
                      type="number"
                      min="1"
                      max="100"
                      className="input"
                      value={q.points}
                      onChange={(e) => updateQuestion(idx, { points: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor={`qtxt-${idx}`}>Pertanyaan</label>
                  <textarea
                    id={`qtxt-${idx}`}
                    className="textarea"
                    style={{ minHeight: 74 }}
                    value={q.question_text}
                    onChange={(e) => updateQuestion(idx, { question_text: e.target.value })}
                    placeholder="Tulis pertanyaan di sini"
                    required
                  />
                </div>

                {q.question_type === 'pilihan_ganda' && (
                  <div className="form-grid">
                    {q.options.map((opt, oi) => (
                      <div key={oi} className="field">
                        <label htmlFor={`q-${idx}-o-${oi}`}>
                          Opsi {String.fromCharCode(65 + oi)}
                        </label>
                        <input
                          id={`q-${idx}-o-${oi}`}
                          type="text"
                          className="input"
                          value={opt}
                          onChange={(e) => {
                            const nextOpts = [...q.options];
                            nextOpts[oi] = e.target.value;
                            updateQuestion(idx, { options: nextOpts });
                          }}
                          required
                        />
                      </div>
                    ))}
                    <div className="field">
                      <label htmlFor={`qkey-${idx}`}>Kunci Jawaban Benar</label>
                      <select
                        id={`qkey-${idx}`}
                        className="select"
                        value={q.correct_option}
                        onChange={(e) => updateQuestion(idx, { correct_option: Number(e.target.value) })}
                      >
                        <option value={0}>Opsi A</option>
                        <option value={1}>Opsi B</option>
                        <option value={2}>Opsi C</option>
                        <option value={3}>Opsi D</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setBuilderOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Terbitkan Kuis'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Teacher Attempts & Essay Grading Modal */}
      <Modal
        open={Boolean(attemptsModal)}
        large
        title={attemptsModal ? `Hasil Siswa: ${attemptsModal.quiz.title}` : 'Hasil Kuis'}
        onClose={() => setAttemptsModal(null)}
      >
        {attemptsModal && (
          <div className="stack-md">
            {gradeStatus && (
              <div className="alert alert-success" role="status">
                <span>{gradeStatus}</span>
              </div>
            )}
            {attemptsModal.attempts.length === 0 ? (
              <StatePanel
                title="Belum ada siswa yang mengerjakan kuis ini"
                description="Hasil otomatis pilihan ganda dan jawaban esai akan muncul di sini setelah siswa mengumpulkan."
              />
            ) : (
              attemptsModal.attempts.map((att) => {
                const essayQuestions = attemptsModal.questions.filter((q) => q.question_type === 'esai');
                return (
                  <div key={att.id} className="panel-subtle stack-sm">
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong>{att.student_name}</strong>{' '}
                        <span className="muted mono" style={{ fontSize: '0.82rem' }}>
                          {att.identity_number}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span className="tag tag-success mono">
                          Nilai: {att.percentage} ({att.total_score}/{att.max_points})
                        </span>
                        {att.needs_manual_grading ? (
                          <span className="tag tag-warning">Perlu nilai esai</span>
                        ) : null}
                      </div>
                    </div>
                    <span className="muted mono" style={{ fontSize: '0.8rem' }}>
                      Dikumpulkan: {formatDateTime(att.submitted_at)}
                    </span>

                    {essayQuestions.length > 0 && (
                      <div className="stack-sm" style={{ marginTop: 8 }}>
                        {essayQuestions.map((eq) => (
                          <div key={eq.id} className="panel stack-sm">
                            <strong>
                              Esai: {eq.question_text} (maks. {eq.points} poin)
                            </strong>
                            <p className="muted">{att.answers?.[String(eq.id)] || 'Tidak dijawab'}</p>
                            <div className="field" style={{ maxWidth: 220 }}>
                              <label htmlFor={`eq-${att.id}-${eq.id}`}>Skor Esai</label>
                              <input
                                id={`eq-${att.id}-${eq.id}`}
                                type="number"
                                min="0"
                                max={eq.points}
                                className="input"
                                value={essayDrafts[att.id]?.[String(eq.id)] ?? ''}
                                onChange={(e) =>
                                  setEssayDrafts((prev) => ({
                                    ...prev,
                                    [att.id]: {
                                      ...(prev[att.id] || {}),
                                      [String(eq.id)]: e.target.value,
                                    },
                                  }))
                                }
                              />
                            </div>
                          </div>
                        ))}
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleGradeEssay(att.id)}
                          >
                            Simpan Penilaian Esai
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
