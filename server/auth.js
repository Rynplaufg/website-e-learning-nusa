import jwt from 'jsonwebtoken';
import { db } from './db.js';

// Fallback secret is strictly for local development when JWT_SECRET is unset.
const JWT_SECRET = process.env.JWT_SECRET || 'sma-nusa-merah-putih-local-jwt-secret-2026';

export function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, email: user.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, u.identity_number, u.class_id, u.created_at, c.name as class_name
         FROM users u
         LEFT JOIN classes c ON c.id = u.class_id
         WHERE u.id = ?`
      )
      .get(payload.id);
    if (!user) {
      return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Sesi telah kedaluwarsa. Silakan masuk kembali.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin untuk aksi ini.' });
    }
    next();
  };
}
