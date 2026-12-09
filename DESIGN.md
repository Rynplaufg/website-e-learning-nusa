# DESIGN.md - Portal E-Learning SMA Nusa Merah Putih

## Identity
- School Name: SMA Nusa Merah Putih
- Logo: Text-only editorial wordmark (`SMA Nusa Merah Putih`); graphic logo intentionally deferred per owner instruction (R-23).
- Avatars: Initial-based geometric badges generated from each user's name.

## Design Read & Dials
Reading this as: Full-stack Indonesian high school e-learning web app (SMA Nusa Merah Putih) for admins, teachers, and students, in a Warm Academic Editorial style (warm paper, deep navy ink, terracotta accent, light and dark modes), dial ENERGY 2 / RHYTHM 2 / MOTION 1.

- Dial: ENERGY 2 / RHYTHM 2 / MOTION 1
- ENERGY 2: Structured editorial confidence with high-contrast serif titles and warm paper surfaces, suited for daily academic focus without marketing theatrics.
- RHYTHM 2: Consistent navigation chrome paired with asymmetric focal-plus-rail workspace compositions that adapt to each role's primary task.
- MOTION 1: Tactile hover, active, and focus transitions only; zero looping animations, zero scroll-jacking, full `prefers-reduced-motion` support.

## Color Palette (Core + 1 Accent, WCAG AA Verified)
- Core 1 (Warm Archival Paper): Light `#FAF7F2` canvas, `#FFFFFF` surface, `#F2ECE1` subtle tint; Dark `#141923` canvas, `#1C2331` surface, `#242D3E` subtle tint.
- Core 2 (Academic Navy Ink): Light `#18263C` primary text (14.23:1 on paper), `#465164` secondary text (7.50:1), `#1B365D` structural primary (12.12:1 with white); Dark `#F4EFE6` primary text (15.37:1), `#B8C0CE` secondary text (9.61:1), `#8EB6EA` structural primary (8.41:1 with `#141923`).
- Deliberate Accent (Terracotta / Merah Bata): Light `#A93B24` (6.29:1 with white, 5.89:1 on paper); Dark `#E58267` (6.47:1 with `#141923`, 5.79:1 on surface). Reserved strictly for primary CTAs, active editorial rules, and urgent deadlines.
- UI Borders (WCAG 1.4.11 >= 3:1): Light `#756C60` (4.83:1 on paper); Dark `#7E8B9F` (4.56:1 on surface).

## Typography
- Display / Headings: `Newsreader` (editorial serif) for school wordmark, page titles, and subject mastheads, giving textbook authority and clear hierarchy.
- Body / UI Controls: `Plus Jakarta Sans` (Indonesian geometric-humanist sans-serif by Tokotype) for readable Indonesian prose, forms, and tables.
- Tabular Data: `IBM Plex Mono` only for scores, timestamps, quiz timers, and NISN/NIP codes.

## Identity Motif & Geometry
- Editorial double-rule header (`2px` top navy border + subtle bottom rule) on subject mastheads and section headers.
- Deliberate radius scale: `4px` for inputs and functional status tags, `8px` for cards, panels, and buttons, `12px` for dialogs, `999px` only for initial avatars.
- Flat paper surfaces by default; subtle elevation shadow reserved strictly for modals, mobile drawers, and popovers.
