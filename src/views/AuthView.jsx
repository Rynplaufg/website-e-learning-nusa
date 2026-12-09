import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { IconMoon, IconSun } from '../components/Icons.jsx';

const STARTER_ACCOUNTS = [
  { label: 'Admin Tata Usaha', email: 'admin@smanusamp.sch.id', pass: 'admin123' },
  { label: 'Guru Matematika', email: 'guru.mtk@smanusamp.sch.id', pass: 'guru123' },
  { label: 'Siswa Kelas X-1', email: 'siswa1@smanusamp.sch.id', pass: 'siswa123' },
];

export default function AuthView({ theme, onToggleTheme, onAuthSuccess }) {
  const [mode, setMode] = useState('login');
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regRole, setRegRole] = useState('siswa');
  const [regIdentity, setRegIdentity] = useState('');
  const [regClassId, setRegClassId] = useState('');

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
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          name: regName,
          email: regEmail,
          password: regPassword,
          role: regRole,
          identity_number: regIdentity,
          class_id: regRole === 'siswa' ? regClassId : null,
        },
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function fillStarter(account) {
    setMode('login');
    setEmail(account.email);
    setPassword(account.pass);
    setError('');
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
              <div className="auth-role-title">Untuk Siswa</div>
              <p className="muted">
                Akses mata pelajaran kelas, baca materi dokumen, presentasi, dan video, kumpulkan tugas sebelum tenggat, kerjakan kuis online, serta pantau rekap nilai.
              </p>
            </li>
            <li>
              <div className="auth-role-title">Untuk Guru</div>
              <p className="muted">
                Unggah bahan ajar, terbitkan tugas dan kuis pilihan ganda atau esai, periksa hasil kerja siswa, buka forum kelas, dan pantau partisipasi belajar.
              </p>
            </li>
            <li>
              <div className="auth-role-title">Untuk Admin Sekolah</div>
              <p className="muted">
                Kelola akun pengguna lintas peran, atur rombongan belajar dan wali kelas, tetapkan pengampu mata pelajaran, serta tinjau catatan aktivitas portal.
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
              }}
            >
              Daftar Baru
            </button>
          </div>

          {error && (
            <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
              <span>{error}</span>
            </div>
          )}

          {mode === 'login' ? (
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
            </form>
          ) : (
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
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="reg-role">Peran Akun</label>
                <select
                  id="reg-role"
                  className="select"
                  value={regRole}
                  onChange={(e) => setRegRole(e.target.value)}
                >
                  <option value="siswa">Siswa</option>
                  <option value="guru">Guru</option>
                  <option value="admin">Admin Sekolah</option>
                </select>
              </div>

              {regRole === 'siswa' && (
                <div className="field">
                  <label htmlFor="reg-class">Kelas</label>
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
                </div>
              )}

              <div className="field">
                <label htmlFor="reg-id">
                  {regRole === 'siswa' ? 'NISN (opsional)' : regRole === 'guru' ? 'NIP (opsional)' : 'Kode Staf (opsional)'}
                </label>
                <input
                  id="reg-id"
                  type="text"
                  className="input"
                  value={regIdentity}
                  onChange={(e) => setRegIdentity(e.target.value)}
                  placeholder={regRole === 'siswa' ? 'Nomor induk siswa' : 'Nomor induk pegawai'}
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
                  required
                />
              </div>

              <button type="submit" className="btn btn-accent" disabled={loading}>
                {loading ? 'Mendaftarkan akun...' : 'Buat Akun Baru'}
              </button>
            </form>
          )}

          <div className="demo-box">
            <p style={{ fontSize: '0.84rem', fontWeight: 700 }}>
              Akses cepat akun bawaan lokal
            </p>
            <p className="field-hint" style={{ marginTop: 2 }}>
              Klik salah satu tombol untuk mengisi formulir masuk secara otomatis.
            </p>
            <div className="demo-btn-row">
              {STARTER_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fillStarter(acc)}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
