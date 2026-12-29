import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { IconMoon, IconSun } from '../components/Icons.jsx';

export default function AuthView({ theme, onToggleTheme, onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [forgotStep, setForgotStep] = useState('request');
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regIdentity, setRegIdentity] = useState('');
  const [regClassId, setRegClassId] = useState('');

  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  useEffect(() => {
    apiRequest('/api/public/classes')
      .then((list) => {
        setClasses(list);
        if (list.length > 0) setRegClassId(String(list[0].id));
      })
      .catch(() => setClasses([]));
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          name: regName,
          email: regEmail,
          password: regPassword,
          role: 'siswa',
          identity_number: regIdentity,
          class_id: regClassId || null,
        },
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotRequest(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: resetEmail },
      });
      setNotice(data.message);
      setForgotStep('reset');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: {
          email: resetEmail,
          code: resetCode,
          new_password: resetNewPassword,
        },
      });
      setEmail(resetEmail);
      setPassword('');
      setResetCode('');
      setResetNewPassword('');
      setMode('login');
      setForgotStep('request');
      setNotice(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-editorial" aria-label="Informasi portal sekolah">
        <div className="auth-brand-top">
          <span className="school-wordmark">SMA Nusa Merah Putih</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap'}
          >
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
            <span>{theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}</span>
          </button>
        </div>

        <div className="auth-body">
          <h1>Ruang Belajar Daring SMA Nusa Merah Putih</h1>
          <p className="muted">
            Satu portal pembelajaran untuk mengelola kelas, berbagi materi, mengumpulkan tugas, melaksanakan kuis berwaktu, dan memantau perkembangan belajar siswa.
          </p>

          <ul className="auth-role-list">
            <li>
              <div className="auth-role-title">Materi & Ruang Kelas</div>
              <p className="muted">
                Akses mata pelajaran kelas beserta modul dokumen, salindia presentasi, dan tautan video pembelajaran secara terstruktur.
              </p>
            </li>
            <li>
              <div className="auth-role-title">Tugas & Evaluasi Daring</div>
              <p className="muted">
                Kumpulkan tugas tepat waktu dengan lampiran berkas, ikuti kuis dan ujian online berwaktu, serta pantau tenggat yang aktif.
              </p>
            </li>
            <li>
              <div className="auth-role-title">Rekap Nilai & Forum Diskusi</div>
              <p className="muted">
                Tinjau perkembangan nilai tugas maupun evaluasi serta ikuti pengumuman resmi dan diskusi kelas dalam satu tempat.
              </p>
            </li>
          </ul>
        </div>

        <p className="muted" style={{ fontSize: '0.82rem' }}>
          SMA Nusa Merah Putih. Tahun Ajaran 2026/2027.
        </p>
      </section>

      <main className="auth-form-col" id="main-content">
        <div className="auth-card">
          {mode !== 'forgot' && (
            <div className="auth-tabs" role="tablist" aria-label="Pilihan autentikasi">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className="auth-tab"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
              >
                Masuk Akun
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className="auth-tab"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setNotice('');
                }}
              >
                Daftar Baru
              </button>
            </div>
          )}

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="alert alert-success" role="status" style={{ marginBottom: 16 }}>
              <span>{notice}</span>
            </div>
          )}

          {mode === 'login' && (
            <form className="form-stack" onSubmit={handleLogin}>
              <div className="field">
                <label htmlFor="login-email">Alamat Email</label>
                <input
                  id="login-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@smanusamp.sch.id"
                  autoComplete="email"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="login-password">Kata Sandi</label>
                <input
                  id="login-password"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  autoComplete="current-password"
                  required
                />
              </div>

              <button type="submit" className="btn btn-accent" disabled={loading}>
                {loading ? 'Memeriksa akun...' : 'Masuk ke Portal'}
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setMode('forgot');
                  setForgotStep('request');
                  setResetEmail(email);
                  setError('');
                  setNotice('');
                }}
              >
                Lupa kata sandi?
              </button>
            </form>
          )}

          {mode === 'register' && (
            <form className="form-stack" onSubmit={handleRegister}>
              <div className="field">
                <label htmlFor="reg-name">Nama Lengkap</label>
                <input
                  id="reg-name"
                  type="text"
                  className="input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Nama lengkap sesuai data sekolah"
                  maxLength={160}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="reg-class">Kelas Siswa</label>
                <select
                  id="reg-class"
                  className="select"
                  value={regClassId}
                  onChange={(e) => setRegClassId(e.target.value)}
                >
                  <option value="">Pilih kelas</option>
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} ({cls.academic_year})
                    </option>
                  ))}
                </select>
                <span className="field-hint">
                  Pendaftaran mandiri hanya untuk akun siswa. Akun staf dan pendidik diterbitkan oleh Tata Usaha sekolah.
                </span>
              </div>

              <div className="field">
                <label htmlFor="reg-id">NISN (opsional)</label>
                <input
                  id="reg-id"
                  type="text"
                  className="input"
                  value={regIdentity}
                  onChange={(e) => setRegIdentity(e.target.value)}
                  placeholder="Nomor induk siswa"
                  maxLength={64}
                />
              </div>

              <div className="field">
                <label htmlFor="reg-email">Alamat Email</label>
                <input
                  id="reg-email"
                  type="email"
                  className="input"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="nama@smanusamp.sch.id"
                  autoComplete="email"
                  maxLength={160}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="reg-password">Kata Sandi</label>
                <input
                  id="reg-password"
                  type="password"
                  className="input"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  required
                />
              </div>

              <button type="submit" className="btn btn-accent" disabled={loading}>
                {loading ? 'Mendaftarkan akun...' : 'Buat Akun Baru'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <div className="stack-md">
              <div>
                <h2 style={{ fontSize: '1.3rem' }}>Pemulihan Kata Sandi</h2>
                <p className="muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
                  {forgotStep === 'request'
                    ? 'Ajukan permintaan kode pemulihan dengan email terdaftar, lalu konfirmasikan ke Admin Tata Usaha.'
                    : 'Masukkan kode pemulihan 6 digit yang diberikan Admin Tata Usaha beserta kata sandi baru Anda.'}
                </p>
              </div>

              {forgotStep === 'request' ? (
                <form className="form-stack" onSubmit={handleForgotRequest}>
                  <div className="field">
                    <label htmlFor="forgot-email">Alamat Email Terdaftar</label>
                    <input
                      id="forgot-email"
                      type="email"
                      className="input"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="nama@smanusamp.sch.id"
                      autoComplete="email"
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-accent" disabled={loading}>
                    {loading ? 'Mengirim permintaan...' : 'Minta Kode Pemulihan'}
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setForgotStep('reset');
                      setError('');
                    }}
                  >
                    Sudah punya kode 6 digit? Atur ulang sandi
                  </button>
                </form>
              ) : (
                <form className="form-stack" onSubmit={handleResetPassword}>
                  <div className="field">
                    <label htmlFor="reset-email">Alamat Email</label>
                    <input
                      id="reset-email"
                      type="email"
                      className="input"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="nama@smanusamp.sch.id"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="reset-code">Kode Pemulihan (6 Digit)</label>
                    <input
                      id="reset-code"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      className="input mono"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="reset-new-password">Kata Sandi Baru</label>
                    <input
                      id="reset-new-password"
                      type="password"
                      className="input"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      autoComplete="new-password"
                      minLength={6}
                      maxLength={128}
                      required
                    />
                  </div>

                  <button type="submit" className="btn btn-accent" disabled={loading}>
                    {loading ? 'Menyimpan kata sandi...' : 'Simpan Kata Sandi Baru'}
                  </button>
                </form>
              )}

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setMode('login');
                  setForgotStep('request');
                  setError('');
                  setNotice('');
                }}
              >
                Kembali ke Halaman Masuk
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
