import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import {
  Avatar,
  Modal,
  StatePanel,
  formatDateTime,
  roleLabel,
} from '../components/UiPrimitives.jsx';

export default function ForumView({ user, fixedSubjectId = null }) {
  const [posts, setPosts] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [filterSubject, setFilterSubject] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [filterType, setFilterType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [postSubject, setPostSubject] = useState(fixedSubjectId ? String(fixedSubjectId) : '');
  const [postType, setPostType] = useState('diskusi');
  const [isPinned, setIsPinned] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const [replyDrafts, setReplyDrafts] = useState({});

  const canAnnounce = user.role === 'guru' || user.role === 'admin';

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      const activeSub = fixedSubjectId ? String(fixedSubjectId) : filterSubject;
      if (activeSub) params.set('subjectId', activeSub);
      if (filterType) params.set('type', filterType);

      const [postList, subList] = await Promise.all([
        apiRequest(`/api/forum?${params.toString()}`),
        apiRequest('/api/subjects'),
      ]);
      setPosts(postList);
      setSubjects(subList);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [fixedSubjectId, filterSubject, filterType]);

  async function handleCreatePost(e) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await apiRequest('/api/forum', {
        method: 'POST',
        body: {
          subject_id: fixedSubjectId ? Number(fixedSubjectId) : postSubject ? Number(postSubject) : null,
          post_type: postType,
          is_pinned: isPinned,
          title,
          content,
        },
      });
      setCreateOpen(false);
      setTitle('');
      setContent('');
      setIsPinned(false);
      await loadData();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReply(e, postId) {
    e.preventDefault();
    const text = (replyDrafts[postId] || '').trim();
    if (!text) return;
    try {
      await apiRequest(`/api/forum/${postId}/replies`, {
        method: 'POST',
        body: { content: text },
      });
      setReplyDrafts((prev) => ({ ...prev, [postId]: '' }));
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(postId) {
    try {
      await apiRequest(`/api/forum/${postId}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="stack-lg">
      {!fixedSubjectId && (
        <header className="editorial-header">
          <div>
            <div className="editorial-kicker">Komunikasi Kelas & Sekolah</div>
            <h1>Forum Diskusi & Pengumuman</h1>
          </div>
          <button type="button" className="btn btn-accent" onClick={() => setCreateOpen(true)}>
            {canAnnounce ? 'Tulis Pengumuman / Topik' : 'Mulai Topik Diskusi'}
          </button>
        </header>
      )}

      <div className="filter-bar">
        {!fixedSubjectId && (
          <div className="field">
            <label htmlFor="forum-sub">Ruang Mata Pelajaran</label>
            <select
              id="forum-sub"
              className="select"
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
            >
              <option value="">Semua (Sekolah & Mapel)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.class_name})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="field">
          <label htmlFor="forum-type">Kategori Kiriman</label>
          <select
            id="forum-type"
            className="select"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
          >
            <option value="">Semua kategori</option>
            <option value="pengumuman">Pengumuman</option>
            <option value="diskusi">Diskusi</option>
          </select>
        </div>

        {fixedSubjectId && (
          <button type="button" className="btn btn-accent" onClick={() => setCreateOpen(true)}>
            Buat Kiriman Baru
          </button>
        )}
      </div>

      {loading && (
        <StatePanel
          kind="loading"
          title="Memuat forum diskusi dan pengumuman"
          description="Mengambil kiriman terbaru dan balasan kelas."
        />
      )}

      {!loading && error && (
        <StatePanel
          kind="error"
          title="Forum gagal dimuat"
          description={error}
          actionLabel="Muat ulang"
          onAction={loadData}
        />
      )}

      {!loading && !error && posts.length === 0 && (
        <StatePanel
          title="Belum ada pengumuman atau topik diskusi"
          description="Buat topik pertanyaan materi atau sampaikan pengumuman kelas agar diskusi dapat dimulai."
          actionLabel="Tulis kiriman pertama"
          onAction={() => setCreateOpen(true)}
        />
      )}

      {!loading && !error && posts.length > 0 && (
        <div className="stack-md">
          {posts.map((post) => (
            <article key={post.id} className="panel stack-md">
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Avatar name={post.author_name} />
                  <div>
                    <strong>{post.author_name}</strong>{' '}
                    <span className="tag">{roleLabel(post.author_role)}</span>
                    <div className="muted mono" style={{ fontSize: '0.78rem', marginTop: 2 }}>
                      {formatDateTime(post.created_at)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {post.is_pinned ? <span className="tag tag-accent">Disematkan</span> : null}
                  <span className={`tag ${post.post_type === 'pengumuman' ? 'tag-warning' : ''}`}>
                    {post.post_type === 'pengumuman' ? 'Pengumuman' : 'Diskusi'}
                  </span>
                  <span className="tag">
                    {post.subject_name ? `${post.subject_name} (${post.class_name})` : 'Umum Sekolah'}
                  </span>
                  {(post.author_id === user.id || canAnnounce) && (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDelete(post.id)}
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              <div className="stack-sm">
                <h2>{post.title}</h2>
                <p style={{ whiteSpace: 'pre-wrap' }}>{post.content}</p>
              </div>

              <div
                style={{
                  borderTop: '1px solid var(--border-hairline)',
                  paddingTop: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div className="muted" style={{ fontSize: '0.84rem', fontWeight: 600 }}>
                  Balasan ({post.replies.length})
                </div>

                {post.replies.map((rep) => (
                  <div key={rep.id} className="panel-subtle stack-sm">
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <strong>{rep.author_name}</strong>{' '}
                        <span className="tag">{roleLabel(rep.author_role)}</span>
                      </div>
                      <span className="muted mono" style={{ fontSize: '0.78rem' }}>
                        {formatDateTime(rep.created_at)}
                      </span>
                    </div>
                    <p style={{ whiteSpace: 'pre-wrap', fontSize: '0.92rem' }}>{rep.content}</p>
                  </div>
                ))}

                <form
                  onSubmit={(e) => handleReply(e, post.id)}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}
                >
                  <div className="field" style={{ flex: '1 1 240px' }}>
                    <label htmlFor={`reply-${post.id}`}>Tulis balasan</label>
                    <input
                      id={`reply-${post.id}`}
                      type="text"
                      className="input"
                      value={replyDrafts[post.id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                      }
                      placeholder="Tulis tanggapan atau pertanyaan lanjutan"
                    />
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Kirim Balasan
                  </button>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        title="Buat Kiriman Forum"
        subtitle="Bagikan pengumuman penting atau mulai diskusi materi bersama kelas."
        onClose={() => setCreateOpen(false)}
      >
        <form className="form-stack" onSubmit={handleCreatePost}>
          {formError && (
            <div className="alert alert-error" role="alert">
              <span>{formError}</span>
            </div>
          )}

          <div className="form-grid">
            {!fixedSubjectId && (
              <div className="field">
                <label htmlFor="fp-sub">Tujuan Ruang</label>
                <select
                  id="fp-sub"
                  className="select"
                  value={postSubject}
                  onChange={(e) => setPostSubject(e.target.value)}
                >
                  <option value="">Umum Sekolah</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.class_name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field">
              <label htmlFor="fp-type">Jenis Kiriman</label>
              <select
                id="fp-type"
                className="select"
                value={postType}
                onChange={(e) => setPostType(e.target.value)}
              >
                <option value="diskusi">Topik Diskusi</option>
                {canAnnounce && <option value="pengumuman">Pengumuman Resmi</option>}
              </select>
            </div>
          </div>

          {canAnnounce && (
            <label
              htmlFor="fp-pin"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 10, minHeight: 44 }}
            >
              <input
                id="fp-pin"
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
              <span>Sematkan di bagian paling atas forum</span>
            </label>
          )}

          <div className="field">
            <label htmlFor="fp-title">Judul</label>
            <input
              id="fp-title"
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ringkas isi pengumuman atau pertanyaan"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="fp-content">Isi Pesan</label>
            <textarea
              id="fp-content"
              className="textarea"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Tuliskan rincian informasi atau pertanyaan diskusi"
              required
            />
          </div>

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </button>
            <button type="submit" className="btn btn-accent" disabled={saving}>
              {saving ? 'Menerbitkan...' : 'Terbitkan Kiriman'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
