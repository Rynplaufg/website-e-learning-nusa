import React, { useEffect } from 'react';
import { IconClose } from './Icons.jsx';

export function getInitials(name = '') {
  const parts = String(name)
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Avatar({ name, size = 'sm' }) {
  return (
    <span className={`avatar avatar-${size}`} aria-hidden="true">
      {getInitials(name)}
    </span>
  );
}

export function roleLabel(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'guru') return 'Guru';
  return 'Siswa';
}

export function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value.includes('T') ? value : value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function isPastDue(dueDate) {
  if (!dueDate) return false;
  return new Date() > new Date(dueDate);
}

export function deadlineStatus(dueDate) {
  if (!dueDate) return { label: 'Tanpa tenggat', tone: '' };
  const diffMs = new Date(dueDate).getTime() - Date.now();
  if (diffMs < 0) return { label: 'Lewat tenggat', tone: 'tag-danger' };
  const hours = diffMs / (1000 * 60 * 60);
  if (hours <= 48) return { label: 'Tenggat dekat', tone: 'tag-warning' };
  return { label: 'Aktif', tone: 'tag-success' };
}

export function Modal({ open, title, subtitle, onClose, large = false, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`modal-card ${large ? 'modal-card-lg' : ''}`}>
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted" style={{ marginTop: 4 }}>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Tutup dialog"
          >
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatePanel({ kind = 'empty', title, description, actionLabel, onAction }) {
  const roleAttr = kind === 'error' ? 'alert' : 'status';
  return (
    <div className="state-panel" role={roleAttr}>
      <h3>{title}</h3>
      <p className="muted">{description}</p>
      {actionLabel && onAction && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
