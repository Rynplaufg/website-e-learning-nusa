import React, { useEffect, useRef, useState } from 'react';
import { apiRequest, getToken, setToken } from './api.js';
import {
  IconActivity,
  IconAdmin,
  IconBook,
  IconClose,
  IconFolder,
  IconForum,
  IconGrade,
  IconHome,
  IconLogout,
  IconMenu,
  IconMoon,
  IconQuiz,
  IconSidebarToggle,
  IconSun,
  IconTask,
} from './components/Icons.jsx';
import { Avatar, StatePanel, roleLabel } from './components/UiPrimitives.jsx';
import AuthView from './views/AuthView.jsx';
import DashboardView from './views/DashboardView.jsx';
import SubjectsView from './views/SubjectsView.jsx';
import MaterialsView from './views/MaterialsView.jsx';
import AssignmentsView from './views/AssignmentsView.jsx';
import QuizzesView from './views/QuizzesView.jsx';
import GradesView from './views/GradesView.jsx';
import ForumView from './views/ForumView.jsx';
import ActivityView from './views/ActivityView.jsx';
import AdminView from './views/AdminView.jsx';

const THEME_KEY = 'smanusamp_theme';

function getNavGroups(role) {
  const groups = [
    {
      label: 'Ruang Belajar',
      items: [
        { id: 'dashboard', label: 'Beranda', icon: IconHome },
        { id: 'subjects', label: 'Kelas & Mapel', icon: IconBook },
        { id: 'materials', label: 'Materi Belajar', icon: IconFolder },
      ],
    },
    {
      label: 'Evaluasi & Nilai',
      items: [
        { id: 'assignments', label: 'Tugas', icon: IconTask },
        { id: 'quizzes', label: 'Kuis & Ujian', icon: IconQuiz },
        { id: 'grades', label: 'Nilai Siswa', icon: IconGrade },
      ],
    },
    {
      label: 'Komunikasi',
      items: [{ id: 'forum', label: 'Forum & Pengumuman', icon: IconForum }],
    },
  ];

  if (role === 'guru' || role === 'admin') {
    const adminItems = [{ id: 'activity', label: 'Pemantauan Aktivitas', icon: IconActivity }];
    if (role === 'admin') {
      adminItems.unshift({ id: 'admin', label: 'Kelola Data Sekolah', icon: IconAdmin });
    }
    groups.push({ label: 'Pengawasan & Data', items: adminItems });
  }
  return groups;
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'light');
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activePage, setActivePage] = useState('dashboard');
  const [selectedSubjectId, setSelectedSubjectId] = useState(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const mobileMenuBtnRef = useRef(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    apiRequest('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setToken(''))
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (!mobileDrawerOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMobileDrawerOpen(false);
        mobileMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen]);

  function toggleTheme() {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }

  function handleAuthSuccess(token, loggedInUser) {
    setToken(token);
    setUser(loggedInUser);
    setActivePage('dashboard');
    setSelectedSubjectId(null);
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    setActivePage('dashboard');
    setSelectedSubjectId(null);
    setMobileDrawerOpen(false);
  }

  function navigateTo(pageId) {
    setActivePage(pageId);
    if (pageId !== 'subjects') setSelectedSubjectId(null);
    setMobileDrawerOpen(false);
  }

  function openSubjectRoom(subjectId) {
    setSelectedSubjectId(subjectId);
    setActivePage('subjects');
    setMobileDrawerOpen(false);
  }

  if (authChecking) {
    return (
      <main style={{ maxWidth: 520, margin: '15vh auto', padding: 20 }}>
        <StatePanel
          kind="loading"
          title="Memeriksa sesi masuk"
          description="Menghubungkan ke server SMA Nusa Merah Putih."
        />
      </main>
    );
  }

  if (!user) {
    return (
      <>
        <a href="#main-content" className="skip-link">
          Lewati ke formulir masuk
        </a>
        <AuthView theme={theme} onToggleTheme={toggleTheme} onAuthSuccess={handleAuthSuccess} />
      </>
    );
  }

  const navGroups = getNavGroups(user.role);

  function renderNavContent(isMobile = false) {
    return (
      <>
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <span className="sidebar-brand-title">SMA Nusa Merah Putih</span>
            <span className="sidebar-brand-sub">Portal E-Learning</span>
          </div>
          {isMobile ? (
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => {
                setMobileDrawerOpen(false);
                mobileMenuBtnRef.current?.focus();
              }}
              aria-label="Tutup menu navigasi"
            >
              <IconClose />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={() => setRailCollapsed((c) => !c)}
              aria-expanded={!railCollapsed}
              aria-label={railCollapsed ? 'Perluas bilah navigasi' : 'Ciutkan bilah navigasi'}
              title={railCollapsed ? 'Perluas bilah navigasi' : 'Ciutkan bilah navigasi'}
            >
              <IconSidebarToggle />
            </button>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Navigasi utama portal">
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              <ul className="nav-list">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activePage === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="nav-item"
                        aria-current={isActive ? 'page' : undefined}
                        aria-label={item.label}
                        title={item.label}
                        onClick={() => navigateTo(item.id)}
                      >
                        <Icon />
                        <span className="nav-label">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user">
            <Avatar name={user.name} />
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{user.name}</div>
              <div className="sidebar-user-role">
                {roleLabel(user.role)}
                {user.class_name ? ` | ${user.class_name}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleLogout}
            aria-label="Keluar dari akun"
            title="Keluar"
          >
            <IconLogout />
            <span className="nav-label">Keluar</span>
          </button>
        </div>
      </>
    );
  }

  return (
    <div className={`app-shell ${railCollapsed ? 'rail-collapsed' : ''}`}>
      <a href="#main-content" className="skip-link">
        Lewati ke konten utama
      </a>

      <aside className="sidebar" aria-label="Bilah navigasi samping">
        {renderNavContent(false)}
      </aside>

      {mobileDrawerOpen && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi portal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setMobileDrawerOpen(false);
              mobileMenuBtnRef.current?.focus();
            }
          }}
        >
          <div className="drawer-panel">{renderNavContent(true)}</div>
        </div>
      )}

      <div className="app-main-col">
        <header className="topbar">
          <div className="topbar-left">
            <button
              ref={mobileMenuBtnRef}
              type="button"
              className="btn btn-secondary btn-sm mobile-menu-btn"
              onClick={() => setMobileDrawerOpen(true)}
              aria-expanded={mobileDrawerOpen}
              aria-label="Buka menu navigasi"
            >
              <IconMenu />
              <span>Menu</span>
            </button>
            <span className="tag">{roleLabel(user.role)}</span>
            {user.class_name && (
              <span className="muted topbar-hide-sm" style={{ fontSize: '0.88rem' }}>
                Kelas {user.class_name}
              </span>
            )}
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap'}
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
              <span className="topbar-hide-sm">
                {theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
              </span>
            </button>
          </div>
        </header>

        <main id="main-content" className="main-content">
          {activePage === 'dashboard' && (
            <DashboardView
              user={user}
              onNavigate={navigateTo}
              onOpenSubject={openSubjectRoom}
            />
          )}
          {activePage === 'subjects' && (
            <SubjectsView
              user={user}
              selectedSubjectId={selectedSubjectId}
              onSelectSubject={setSelectedSubjectId}
            />
          )}
          {activePage === 'materials' && <MaterialsView user={user} />}
          {activePage === 'assignments' && <AssignmentsView user={user} />}
          {activePage === 'quizzes' && <QuizzesView user={user} />}
          {activePage === 'grades' && <GradesView user={user} />}
          {activePage === 'forum' && <ForumView user={user} />}
          {activePage === 'activity' && (user.role === 'guru' || user.role === 'admin') && (
            <ActivityView user={user} />
          )}
          {activePage === 'admin' && user.role === 'admin' && <AdminView user={user} />}
        </main>

        <footer className="app-footer">
          <span>SMA Nusa Merah Putih | Portal Pembelajaran Daring</span>
          <span>Tahun Ajaran 2026/2027</span>
        </footer>
      </div>
    </div>
  );
}
