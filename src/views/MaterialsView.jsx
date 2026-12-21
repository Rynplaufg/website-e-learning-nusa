import React, { useEffect, useState } from 'react';
import { apiRequest, downloadAuthorizedFile, fetchAuthorizedBlob } from '../api.js';
import { Modal, StatePanel, formatDateTime } from '../components/UiPrimitives.jsx';

const CATEGORY_LABELS = {
  dokumen: 'Dokumen',
  presentasi: 'Presentasi',
  video: 'Video',
};

function toYoutubeEmbed(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      return v ? `https://www.youtube.com/embed/${v}` : null;
    }
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.slice(1);
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

export default function MaterialsView({ user, fixedSubjectId = null }) {
  const [materials, setMaterials] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filterSubject, setFilterSubject] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [filterCategory, setFilterCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [subjectId, setSubjectId] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('dokumen');
  const [externalUrl, setExternalUrl] = useState('');
  const [file, setFile] = useState(null);

  const [previewItem, setPreviewItem] = useState(null);
  const [previewText, setPreviewText] = useState('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState('');

  const canUpload = user.role === 'guru' || user.role === 'admin';

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      const activeSub = fixedSubjectId ? String(fixedSubjectId) : filterSubject;
      if (activeSub) params.set('subjectId', activeSub);
      if (filterCategory) params.set('category', filterCategory);

      const [matList, subList] = await Promise.all([
        apiRequest(`/api/materials?${params.toString()}`),
        apiRequest('/api/subjects'),
      ]);
      setMaterials(matList);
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
  }, [fixedSubjectId, filterSubject, filterCategory]);

  async function handleUpload(e) {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('subject_id', fixedSubjectId ? String(fixedSubjectId) : subjectId);
      fd.append('title', title);
      fd.append('description', description);
      fd.append('category', category);
      fd.append('external_url', externalUrl);
      if (file) fd.append('file', file);

      await apiRequest('/api/materials', { method: 'POST', body: fd });
      setUploadOpen(false);
      setTitle('');
      setDescription('');
      setExternalUrl('');
      setFile(null);
      await loadData();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleProgress(item) {
    try {
      const res = await apiRequest(`/api/materials/${item.id}/progress`, { method: 'POST' });
      setMaterials((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, is_completed: res.is_completed } : m))
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(item) {
    try {
      await apiRequest(`/api/materials/${item.id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  function closePreview() {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      setPreviewBlobUrl('');
    }
    setPreviewItem(null);
    setPreviewText('');
  }

  async function openPreview(item) {
    closePreview();
    setPreviewItem(item);
    if (!item.file_path) return;
    try {
      const blob = await fetchAuthorizedBlob(item.file_path);
      if (item.file_mime?.startsWith('text/plain') || item.file_name?.endsWith('.txt') || item.file_name?.endsWith('.md')) {
        setPreviewText(await blob.text());
      } else {
        setPreviewBlobUrl(URL.createObjectURL(blob));
      }
    } catch (err) {
      setPreviewText(err.message || 'Pratinjau berkas tidak dapat dimuat. Gunakan tombol unduh di bawah.');
    }
  }

  async function handleDownload(item) {
    try {
      await downloadAuthorizedFile(item.file_path, item.file_name || 'materi');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="stack-lg">
      {!fixedSubjectId && (
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">Bahan Ajar Digital</div>
            <h1>Materi Pembelajaran</h1>
          </div>
          {canUpload && (
            <button type="button" className="btn btn-accent" onClick={() => setUploadOpen(true)}>
              Unggah Materi Baru
            </button>
          )}
        </header>
      )}

      <div className="filter-bar">
        {!fixedSubjectId && (
          <div className="field">
            <label htmlFor="mat-filter-subject">Mata Pelajaran</label>
            <select
              id="mat-filter-subject"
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

        <div className="field">
          <label htmlFor="mat-filter-cat">Jenis Materi</label>
          <select
            id="mat-filter-cat"
            className="select"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="">Semua jenis</option>
            <option value="dokumen">Dokumen (PDF, DOCX, TXT)</option>
            <option value="presentasi">Presentasi (PPT, Salindia)</option>
            <option value="video">Video Pembelajaran</option>
          </select>
        </div>

        {fixedSubjectId && canUpload && (
          <button type="button" className="btn btn-accent" onClick={() => setUploadOpen(true)}>
            Unggah Materi
          </button>
        )}
      </div>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat daftar materi pembelajaran"
          description="Menyiapkan dokumen, presentasi, dan video yang tersedia."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Materi gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadData}
        />
      )}

      {!loading && !error && materials.length === 0 && (
        <StatePanel
          title="Belum ada materi untuk filter ini"
          description={
            canUpload
              ? 'Unggah dokumen, presentasi, atau tautan video agar siswa dapat mulai belajar.'
              : 'Guru belum mengunggah materi untuk mata pelajaran atau kategori yang dipilih.'
          }
          actionLabel={canUpload ? 'Unggah materi pertama' : undefined}
          onAction={canUpload ? () => setUploadOpen(true) : undefined}
        />
      )}

      {!loading && !error && materials.length > 0 && (
        <div className="stack-md">
          {materials.map((item) => (
            <article key={item.id} className="panel">
              <div className="list-row" style={{ padding: 0 }}>
                <div className="stack-sm" style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span className="tag tag-accent">{CATEGORY_LABELS[item.category] || item.category}</span>
                    {!fixedSubjectId && (
                      <span className="tag">
                        {item.subject_name} ({item.class_name})
                      </span>
                    )}
                    {user.role === 'siswa' && item.is_completed && (
                      <span className="tag tag-success">Sudah dipelajari</span>
                    )}
                  </div>
                  <h3>{item.title}</h3>
                  {item.description && (
                    <p className="muted" style={{ fontSize: '0.9rem' }}>
                      {item.description}
                    </p>
                  )}
                  <div className="muted" style={{ fontSize: '0.82rem' }}>
                    Diunggah oleh {item.uploader_name} pada {formatDateTime(item.created_at)}
                    {item.file_name ? ` | Berkas: ${item.file_name}` : ''}
                    {canUpload ? ` | Dipelajari oleh ${item.completed_count} siswa` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => openPreview(item)}>
                    Buka Materi
                  </button>
                  {item.file_path && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleDownload(item)}
                    >
                      Unduh
                    </button>
                  )}
                  {user.role === 'siswa' && (
                    <button
                      type="button"
                      className={`btn btn-sm ${item.is_completed ? 'btn-secondary' : 'btn-accent'}`}
                      onClick={() => handleToggleProgress(item)}
                    >
                      {item.is_completed ? 'Batalkan Selesai' : 'Tandai Dipelajari'}
                    </button>
                  )}
                  {canUpload && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDelete(item)}
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={uploadOpen}
        title="Unggah Materi Pembelajaran"
        subtitle="Pilih kategori dokumen, presentasi, atau video lalu unggah berkas atau masukkan tautan."
        onClose={() => setUploadOpen(false)}
      >
        <form className="form-stack" onSubmit={handleUpload}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          {!fixedSubjectId && (
            <div className="field">
              <label htmlFor="up-subject">Mata Pelajaran</label>
              <select
                id="up-subject"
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

          <div className="form-grid">
            <div className="field">
              <label htmlFor="up-title">Judul Materi</label>
              <input
                id="up-title"
                type="text"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Modul Bab 2 Trigonometri Dasar"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="up-cat">Jenis Materi</label>
              <select
                id="up-cat"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="dokumen">Dokumen</option>
                <option value="presentasi">Presentasi</option>
                <option value="video">Video</option>
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="up-desc">Ringkasan Materi</label>
            <textarea
              id="up-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan topik utama dan tujuan pembelajaran dari materi ini"
            />
          </div>

          <div className="field">
            <label htmlFor="up-file">Unggah Berkas (PDF, DOCX, PPTX, MP4, TXT)</label>
            <input
              id="up-file"
              type="file"
              className="input"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </div>

          <div className="field">
            <label htmlFor="up-url">Atau Tautan Materi / Video (opsional)</label>
            <input
              id="up-url"
              type="url"
              className="input"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
            />
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setUploadOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={submitting}>
              {submitting ? 'Mengunggah...' : 'Simpan Materi'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(previewItem)}
        large
        title={previewItem?.title || 'Pratinjau Materi'}
        subtitle={
          previewItem
            ? `${CATEGORY_LABELS[previewItem.category]} | ${previewItem.subject_name} (${previewItem.class_name})`
            : ''
        }
        onClose={closePreview}
      >
        {previewItem && (
          <div className="stack-md">
            {previewItem.description && <p className="muted">{previewItem.description}</p>}

            {previewItem.category === 'video' && previewBlobUrl && (
              <video
                className="media-frame"
                width="800"
                height="450"
                controls
                src={previewBlobUrl}
              >
                Peramban Anda tidak mendukung pemutaran video langsung.
              </video>
            )}

            {previewItem.external_url && toYoutubeEmbed(previewItem.external_url) && (
              <iframe
                className="media-frame"
                width="800"
                height="450"
                src={toYoutubeEmbed(previewItem.external_url)}
                title={previewItem.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            )}

            {previewItem.file_path && previewText && (
              <pre className="pre-box">{previewText}</pre>
            )}

            {previewBlobUrl &&
              !previewText &&
              previewItem.category !== 'video' &&
              previewItem.file_mime?.includes('pdf') && (
                <iframe
                  className="doc-frame"
                  width="800"
                  height="600"
                  src={previewBlobUrl}
                  title={previewItem.title}
                />
              )}

            <div className="form-actions">
              {previewItem.external_url && (
                <a
                  className="btn btn-secondary"
                  href={previewItem.external_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Buka Tautan Asli
                </a>
              )}
              {previewItem.file_path && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleDownload(previewItem)}
                >
                  Unduh Berkas ({previewItem.file_name})
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
