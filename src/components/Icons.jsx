import React from 'react';

function BaseIcon({ children, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const IconHome = () => (
  <BaseIcon>
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5.5 9.5V20h13V9.5" />
    <path d="M9.5 20v-6h5v6" />
  </BaseIcon>
);

export const IconBook = () => (
  <BaseIcon>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5z" />
    <path d="M8 7h8" />
    <path d="M8 11h6" />
  </BaseIcon>
);

export const IconFolder = () => (
  <BaseIcon>
    <path d="M3 5h6l2 3h10v11H3V5z" />
  </BaseIcon>
);

export const IconTask = () => (
  <BaseIcon>
    <rect x="4" y="3" width="16" height="18" />
    <path d="M8 8h8" />
    <path d="M8 12h8" />
    <path d="M8 16h5" />
  </BaseIcon>
);

export const IconQuiz = () => (
  <BaseIcon>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </BaseIcon>
);

export const IconGrade = () => (
  <BaseIcon>
    <path d="M4 20h16" />
    <path d="M7 16v-5" />
    <path d="M12 16V8" />
    <path d="M17 16v-8" />
  </BaseIcon>
);

export const IconForum = () => (
  <BaseIcon>
    <path d="M4 5h16v11H9l-5 4V5z" />
    <path d="M8 9h8" />
    <path d="M8 12.5h5" />
  </BaseIcon>
);

export const IconActivity = () => (
  <BaseIcon>
    <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
  </BaseIcon>
);

export const IconAdmin = () => (
  <BaseIcon>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
    <path d="M17 7h4" />
    <path d="M17 11h4" />
    <path d="M17 15h4" />
  </BaseIcon>
);

export const IconMenu = () => (
  <BaseIcon>
    <path d="M3 6h18" />
    <path d="M3 12h18" />
    <path d="M3 18h18" />
  </BaseIcon>
);

export const IconClose = () => (
  <BaseIcon>
    <path d="M5 5l14 14" />
    <path d="M19 5L5 19" />
  </BaseIcon>
);

export const IconSidebarToggle = () => (
  <BaseIcon>
    <rect x="3" y="4" width="18" height="16" />
    <path d="M9 4v16" />
  </BaseIcon>
);

export const IconSun = () => (
  <BaseIcon>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
  </BaseIcon>
);

export const IconMoon = () => (
  <BaseIcon>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </BaseIcon>
);

export const IconLogout = () => (
  <BaseIcon>
    <path d="M10 4H4v16h6" />
    <path d="M15 8l5 4-5 4" />
    <path d="M20 12H9" />
  </BaseIcon>
);

export const IconKey = () => (
  <BaseIcon>
    <circle cx="8" cy="12" r="4" />
    <path d="M12 12h9" />
    <path d="M18 12v3" />
    <path d="M21 12v2" />
  </BaseIcon>
);
