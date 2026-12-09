# Portal E-Learning SMA Nusa Merah Putih

Aplikasi web e-learning full-stack (React + Vite + Express + SQLite) untuk **SMA Nusa Merah Putih**.

## Fitur Utama
1. Login dan pendaftaran akun sesuai peran (`admin`, `guru`, `siswa`) dengan autentikasi JWT dan bcrypt.
2. Pengelolaan data pengguna, kelas (beserta wali kelas), dan mata pelajaran oleh admin.
3. Daftar kelas dan mata pelajaran yang diikuti siswa lengkap dengan Ruang Mata Pelajaran.
4. Unggah dan akses materi pembelajaran (dokumen, presentasi, dan video) beserta pratinjau langsung dan penanda selesai dipelajari.
5. Pembuatan tugas oleh guru beserta tenggat pengumpulan dan lampiran lembar kerja.
6. Pengumpulan tugas secara online oleh siswa (teks dan/atau unggah berkas) dengan deteksi otomatis tepat waktu atau terlambat.
7. Kuis dan ujian online berwaktu (pilihan ganda dinilai otomatis dan esai dinilai guru).
8. Rekap nilai siswa per mata pelajaran serta Buku Nilai guru/admin dengan ekspor CSV.
9. Forum diskusi dan pengumuman sekolah/kelas dengan fitur sematkan pengumuman dan balasan berurutan.
10. Pemantauan aktivitas pembelajaran oleh guru dan admin (ringkasan partisipasi siswa dan log kronologis berfilter).

## Cara Menjalankan (Node.js 22+)
```bash
npm install
npm run build
npm start
```

Buka `http://localhost:3001` di peramban. Untuk mode pengembangan (Vite + Express bersamaan):
```bash
npm run dev
```

## Akun Bawaan Lokal (Seed Awal)
Database SQLite (`server/data/elearning.sqlite`) dibuat otomatis saat server pertama kali dijalankan dengan akun awal berikut:
- Admin: `admin@smanusamp.sch.id` / `admin123`
- Guru Matematika: `guru.mtk@smanusamp.sch.id` / `guru123`
- Guru Bahasa Indonesia: `guru.bind@smanusamp.sch.id` / `guru123`
- Siswa Kelas X IPA 1: `siswa1@smanusamp.sch.id` / `siswa123`
