import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { Avatar, Modal, StatePanel, formatDateTime, roleLabel } from '../components/UiPrimitives.jsx';

export default function AdminView({ user }) {
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [passwordResets, setPasswordResets] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // User modal
  const [userModal, setUserModal] = useState(null);
  const [uForm, setUForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'siswa',
    identity_number: '',
    class_id: '',
  });

  // Class modal
  const [classModal, setClassModal] = useState(null);
  const [cForm, setCForm] = useState({
    name: '',
    grade_level: 'X',
    academic_year: '2026/2027',
    homeroom_teacher_id: '',
  });

  // Subject modal
  const [subjectModal, setSubjectModal] = useState(null);
  const [sForm, setSForm] = useState({
    code: '',
    name: '',
    description: '',
    class_id: '',
    teacher_id: '',
    schedule: '',
  });

  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [uList, cList, sList, resetList] = await Promise.all([
        apiRequest('/api/admin/users'),
        apiRequest('/api/classes'),
        apiRequest('/api/subjects'),
        apiRequest('/api/admin/password-resets').catch(() => []),
      ]);
      setUsers(uList);
      setClasses(cList);
      setSubjects(sList);
      setPasswordResets(resetList);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const teachers = users.filter((u) => u.role === 'guru');
  const filteredUsers = roleFilter ? users.filter((u) => u.role === roleFilter) : users;

  function openNewUser() {
    setFormError('');
    setUForm({
      name: '',
      email: '',
      password: '',
      role: 'siswa',
      identity_number: '',
      class_id: classes[0]?.id ? String(classes[0].id) : '',
    });
    setUserModal({ mode: 'create' });
  }

  function openEditUser(u) {
    setFormError('');
    setUForm({
      name: u.name,
      email: u.email,
      password: '',
      role: u.role,
      identity_number: u.identity_number || '',
      class_id: u.class_id ? String(u.class_id) : '',
    });
    setUserModal({ mode: 'edit', id: u.id });
  }

  async function saveUser(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (userModal.mode === 'create') {
        await apiRequest('/api/admin/users', { method: 'POST', body: uForm });
      } else {
        await apiRequest(`/api/admin/users/${userModal.id}`, { method: 'PUT', body: uForm });
      }
      setUserModal(null);
      await loadAll();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteUser(u) {
    try {
      await apiRequest(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  function openNewClass() {
    setFormError('');
    setCForm({
      name: '',
      grade_level: 'X',
      academic_year: '2026/2027',
      homeroom_teacher_id: teachers[0]?.id ? String(teachers[0].id) : '',
    });
    setClassModal({ mode: 'create' });
  }

  function openEditClass(cls) {
    setFormError('');
    setCForm({
      name: cls.name,
      grade_level: cls.grade_level,
      academic_year: cls.academic_year,
      homeroom_teacher_id: cls.homeroom_teacher_id ? String(cls.homeroom_teacher_id) : '',
    });
    setClassModal({ mode: 'edit', id: cls.id });
  }

  async function saveClass(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (classModal.mode === 'create') {
        await apiRequest('/api/admin/classes', { method: 'POST', body: cForm });
      } else {
        await apiRequest(`/api/admin/classes/${classModal.id}`, { method: 'PUT', body: cForm });
      }
      setClassModal(null);
      await loadAll();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteClass(cls) {
    try {
      await apiRequest(`/api/admin/classes/${cls.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  function openNewSubject() {
    setFormError('');
    setSForm({
      code: '',
      name: '',
      description: '',
      class_id: classes[0]?.id ? String(classes[0].id) : '',
      teacher_id: teachers[0]?.id ? String(teachers[0].id) : '',
      schedule: '',
    });
    setSubjectModal({ mode: 'create' });
  }

  function openEditSubject(sub) {
    setFormError('');
    setSForm({
      code: sub.code,
      name: sub.name,
      description: sub.description || '',
      class_id: String(sub.class_id),
      teacher_id: sub.teacher_id ? String(sub.teacher_id) : '',
      schedule: sub.schedule || '',
    });
    setSubjectModal({ mode: 'edit', id: sub.id });
  }

  async function saveSubject(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (subjectModal.mode === 'create') {
        await apiRequest('/api/admin/subjects', { method: 'POST', body: sForm });
      } else {
        await apiRequest(`/api/admin/subjects/${subjectModal.id}`, { method: 'PUT', body: sForm });
      }
      setSubjectModal(null);
      await loadAll();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteSubject(sub) {
    try {
      await apiRequest(`/api/admin/subjects/${sub.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="stack-lg">
      <header className="editorial-header">
        <div>
          <div className="editorial-kicker">Panel Administrator Sekolah</div>
          <h1>Kelola Data Pengguna, Kelas & Mata Pelajaran</h1>
        </div>
        {tab === 'users' && (
          <button type="button" className="btn btn-accent" onClick={openNewUser}>
            Tambah Pengguna
          </button>
        )}
        {tab === 'classes' && (
          <button type="button" className="btn btn-accent" onClick={openNewClass}>
            Tambah Kelas
          </button>
        )}
        {tab === 'subjects' && (
          <button type="button" className="btn btn-accent" onClick={openNewSubject}>
            Tambah Mata Pelajaran
          </button>
        )}
      </header>

      <div className="tabs-bar" role="tablist" aria-label="Kategori pengelolaan data">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'users'}
          className="tab-btn"
          onClick={() => setTab('users')}
        >
          Pengguna ({users.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'classes'}
          className="tab-btn"
          onClick={() => setTab('classes')}
        >
          Kelas ({classes.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'subjects'}
          className="tab-btn"
          onClick={() => setTab('subjects')}
        >
          Mata Pelajaran ({subjects.length})
        </button>
      </div>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat data master sekolah"
          description="Mengambil daftar pengguna, rombongan belajar, dan mata pelajaran."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Terjadi kendala saat memuat data"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadAll}
        />
      )}

      {!loading && !error && tab === 'users' && (
        <div className="stack-md">
          {passwordResets.length > 0 && (
            <section className="panel stack-sm" aria-labelledby="reset-requests-heading">
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 id="reset-requests-heading">Permintaan Reset Kata Sandi Aktif</h2>
                  <p className="muted" style={{ fontSize: '0.86rem' }}>
                    Pastikan identitas pengguna terlebih dahulu sebelum menyerahkan kode pemulihan 6 digit berikut.
                  </p>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Pengguna</th>
                      <th>Peran</th>
                      <th>Kode Pemulihan</th>
                      <th>Berlaku Hingga</th>
                    </tr>
                  </thead>
                  <tbody>
                    {passwordResets.map((reqItem) => (
                      <tr key={reqItem.id}>
                        <td>
                          <strong>{reqItem.user_name}</strong>
                          <div className="muted" style={{ fontSize: '0.82rem' }}>
                            {reqItem.email}
                          </div>
                        </td>
                        <td>
                          <span className="tag">{roleLabel(reqItem.user_role)}</span>
                        </td>
                        <td>
                          <span className="tag tag-accent mono">{reqItem.reset_code}</span>
                        </td>
                        <td className="mono muted">{formatDateTime(reqItem.expires_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="filter-bar">
            <div className="field" style={{ maxWidth: 260 }}>
              <label htmlFor="admin-role-filter">Filter Peran</label>
              <select
                id="admin-role-filter"
                className="select"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="">Semua peran</option>
                <option value="admin">Admin</option>
                <option value="guru">Guru</option>
                <option value="siswa">Siswa</option>
              </select>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Pengguna</th>
                  <th>Peran</th>
                  <th>Nomor Induk</th>
                  <th>Kelas</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Avatar name={u.name} />
                        <div>
                          <strong>{u.name}</strong>
                          <div className="muted" style={{ fontSize: '0.82rem' }}>
                            {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="tag">{roleLabel(u.role)}</span>
                    </td>
                    <td className="mono muted">{u.identity_number || '-'}</td>
                    <td>{u.role === 'siswa' ? u.class_name || 'Belum ditetapkan' : '-'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditUser(u)}
                        >
                          Ubah
                        </button>
                        {u.id !== user.id && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => deleteUser(u)}
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && !error && tab === 'classes' && (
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
                <th>Aksi</th>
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
                  <td>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEditClass(cls)}
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => deleteClass(cls)}
                      >
                        Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && tab === 'subjects' && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Mata Pelajaran</th>
                <th>Kelas</th>
                <th>Guru Pengampu</th>
                <th>Jadwal</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((sub) => (
                <tr key={sub.id}>
                  <td className="mono">{sub.code}</td>
                  <td>
                    <strong>{sub.name}</strong>
                  </td>
                  <td>{sub.class_name}</td>
                  <td>{sub.teacher_name || 'Belum ditetapkan'}</td>
                  <td className="muted">{sub.schedule || '-'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEditSubject(sub)}
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => deleteSubject(sub)}
                      >
                        Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* User Modal */}
      <Modal
        open={Boolean(userModal)}
        title={userModal?.mode === 'edit' ? 'Ubah Data Pengguna' : 'Tambah Pengguna Baru'}
        onClose={() => setUserModal(null)}
      >
        <form className="form-stack" onSubmit={saveUser}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}
          <div className="field">
            <label htmlFor="au-name">Nama Lengkap</label>
            <input
              id="au-name"
              type="text"
              className="input"
              value={uForm.name}
              onChange={(e) => setUForm({ ...uForm, name: e.target.value })}
              required
            />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="au-email">Email</label>
              <input
                id="au-email"
                type="email"
                className="input"
                value={uForm.email}
                onChange={(e) => setUForm({ ...uForm, email: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="au-pass">
                {userModal?.mode === 'edit' ? 'Kata Sandi Baru (kosongkan jika tetap)' : 'Kata Sandi'}
              </label>
              <input
                id="au-pass"
                type="password"
                className="input"
                value={uForm.password}
                onChange={(e) => setUForm({ ...uForm, password: e.target.value })}
                required={userModal?.mode === 'create'}
                minLength={6}
              />
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="au-role">Peran</label>
              <select
                id="au-role"
                className="select"
                value={uForm.role}
                onChange={(e) => setUForm({ ...uForm, role: e.target.value })}
              >
                <option value="siswa">Siswa</option>
                <option value="guru">Guru</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="au-id">NISN / NIP / Kode</label>
              <input
                id="au-id"
                type="text"
                className="input"
                value={uForm.identity_number}
                onChange={(e) => setUForm({ ...uForm, identity_number: e.target.value })}
              />
            </div>
          </div>
          {uForm.role === 'siswa' && (
            <div className="field">
              <label htmlFor="au-class">Kelas Siswa</label>
              <select
                id="au-class"
                className="select"
                value={uForm.class_id}
                onChange={(e) => setUForm({ ...uForm, class_id: e.target.value })}
              >
                <option value="">Belum ditetapkan</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setUserModal(null)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Pengguna'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Class Modal */}
      <Modal
        open={Boolean(classModal)}
        title={classModal?.mode === 'edit' ? 'Ubah Data Kelas' : 'Tambah Kelas Baru'}
        onClose={() => setClassModal(null)}
      >
        <form className="form-stack" onSubmit={saveClass}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ac-name">Nama Kelas</label>
              <input
                id="ac-name"
                type="text"
                className="input"
                value={cForm.name}
                onChange={(e) => setCForm({ ...cForm, name: e.target.value })}
                placeholder="Contoh: XII IPA 2"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="ac-grade">Tingkat</label>
              <select
                id="ac-grade"
                className="select"
                value={cForm.grade_level}
                onChange={(e) => setCForm({ ...cForm, grade_level: e.target.value })}
              >
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </select>
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ac-year">Tahun Ajaran</label>
              <input
                id="ac-year"
                type="text"
                className="input"
                value={cForm.academic_year}
                onChange={(e) => setCForm({ ...cForm, academic_year: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="ac-wali">Wali Kelas</label>
              <select
                id="ac-wali"
                className="select"
                value={cForm.homeroom_teacher_id}
                onChange={(e) => setCForm({ ...cForm, homeroom_teacher_id: e.target.value })}
              >
                <option value="">Belum ditetapkan</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setClassModal(null)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Kelas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Subject Modal */}
      <Modal
        open={Boolean(subjectModal)}
        title={subjectModal?.mode === 'edit' ? 'Ubah Mata Pelajaran' : 'Tambah Mata Pelajaran Baru'}
        onClose={() => setSubjectModal(null)}
      >
        <form className="form-stack" onSubmit={saveSubject}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="as-code">Kode Mapel</label>
              <input
                id="as-code"
                type="text"
                className="input"
                value={sForm.code}
                onChange={(e) => setSForm({ ...sForm, code: e.target.value })}
                placeholder="Contoh: FIS-10"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="as-name">Nama Mata Pelajaran</label>
              <input
                id="as-name"
                type="text"
                className="input"
                value={sForm.name}
                onChange={(e) => setSForm({ ...sForm, name: e.target.value })}
                placeholder="Contoh: Fisika"
                required
              />
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="as-class">Kelas</label>
              <select
                id="as-class"
                className="select"
                value={sForm.class_id}
                onChange={(e) => setSForm({ ...sForm, class_id: e.target.value })}
                required
              >
                <option value="">Pilih kelas</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="as-teacher">Guru Pengampu</label>
              <select
                id="as-teacher"
                className="select"
                value={sForm.teacher_id}
                onChange={(e) => setSForm({ ...sForm, teacher_id: e.target.value })}
              >
                <option value="">Belum ditetapkan</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="as-sched">Jadwal Pelajaran</label>
            <input
              id="as-sched"
              type="text"
              className="input"
              value={sForm.schedule}
              onChange={(e) => setSForm({ ...sForm, schedule: e.target.value })}
              placeholder="Contoh: Rabu, 07.30 - 09.00"
            />
          </div>
          <div className="field">
            <label htmlFor="as-desc">Deskripsi Ringkas</label>
            <textarea
              id="as-desc"
              className="textarea"
              value={sForm.description}
              onChange={(e) => setSForm({ ...sForm, description: e.target.value })}
              placeholder="Cakupan kompetensi dasar atau ringkasan materi semester ini"
            />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setSubjectModal(null)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menyimpan...' : 'Simpan Mata Pelajaran'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
