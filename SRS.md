# SRS — Software Requirements Specification (Sprint 1)

**Aplikasi:** PPK LabPortal — Presensi & Manajemen Sesi Praktikum  
**Institusi:** Departemen Informatika, Fakultas Sains dan Matematika, Universitas Diponegoro (UNDIP)  
**Mata Praktikum:** Praktikum Pengembangan Platform Khusus (PPK)  
**Platform Target:** Android (Expo Go & Production Build), iOS, dan Web Browser modern.  
**Teknologi Utama:** React Native, Expo SDK 57, Expo Router, React Context State Management.  
**Strategi Kolaborasi:** Pembagian kerja paralel menjadi 2 sub-tim pengembang independen (**Programmer 1** dan **Programmer 2**) berbasis kontrak bersama `PraktikumContext` dan `DESIGN.md`.

---

## 1. Pendahuluan

### 1.1 Tujuan
Dokumen ini menetapkan spesifikasi kebutuhan perangkat lunak (*Software Requirements Specification*) untuk **PPK LabPortal** pada **Sprint 1: Antarmuka dan Alur Praktikum**. Dokumen ini menjadi acuan mutlak bagi seluruh tim pengembang agar pengembangan fitur, antarmuka, dan navigasi tetap kohesif, tepat sasaran, dan konsisten tanpa konflik.

### 1.2 Kepatuhan Desain Mutlak (Single Source of Truth: DESIGN.md)
Setiap pengembang maupun AI coding assistant yang mengimplementasikan kode pada repositori ini **WAJIB MEMATUHI DAN MERUJUK PADA `DESIGN.md`**:
- **Palet Warna:** Mahasiswa/Praktikan menggunakan Terracotta Orange (`#EA580C`), Asisten Lab menggunakan Academic Teal (`#0D9488`), Kanvas utama `#F8FAFC`, kartu `#FFFFFF`, border `#E2E8F0`.
- **Anti-Slop (Zero Emojis):** Dilarang keras menggunakan emoji di UI, tombol, maupun notifikasi. Gunakan simbol geometris rapi (`●`, `←`, `→`).
- **Layout Responsif:** Layar desktop dibungkus kontainer terpusat `maxWidth: 960px` dengan padding adaptif (`web: 20`, `mobile: 14`).
- **Token Komponen:** `cardRadius: 14`, `buttonRadius: 10`, `pillRadius: 20`, `modalRadius: 20`, area sentuh minimal `minHeight: 44`.

### 1.3 Ruang Lingkup
Aplikasi mendemonstrasikan kegiatan operasional laboratorium praktikum secara terpadu melalui dua sudut pandang peran:
1. **Praktikan (Mahasiswa Informatika):** Melihat jadwal praktikum, memeriksa rincian sesi dan materi, melakukan presensi kehadiran mandiri saat sesi dibuka dengan verifikasi integritas, serta memantau catatan riwayat kehadiran pribadi.
2. **Asisten Laboratorium:** Mengelola sesi praktikum (menambah sesi baru, membuka sesi saat praktikum dimulai, menyunting materi/ruang, memantau kehadiran mahasiswa secara real-time, menutup sesi, membuka kembali sesi untuk presensi susulan, dan menghapus sesi jika dibatalkan).

Data aplikasi pada Sprint 1 bersifat *in-memory runtime state* menggunakan data dummy lokal yang tersinkronisasi antar peran secara instan melalui React Context.

---

## 2. Model Data & Kontrak Entitas

```typescript
// Entitas Mahasiswa / Praktikan
export type Praktikan = {
  id: string;
  nama: string;
  nim: string;       // Format resmi Informatika UNDIP (14 digit: '240601...')
  kelas: string;     // 'A' | 'B'
};

// Entitas Asisten Laboratorium
export type Asisten = {
  id: string;
  nama: string;      // mis. 'Kak Dzaki M.'
};

// Status Siklus Hidup Sesi
export type SesiStatus = 'belum-dibuka' | 'dibuka' | 'ditutup';

// Entitas Sesi Praktikum
export type Sesi = {
  id: string;
  praktikum: string; // mis. 'Praktikum PPK'
  kelas: string;     // 'Kelas A' | 'Kelas B'
  tanggal: string;   // mis. '22 Okt 2026'
  waktuMulai: string;// mis. '07.30'
  waktuSelesai: string; // mis. '09.30'
  status: SesiStatus;
  ruang?: string;    // mis. 'Lab Komputasi 1'
  materi?: string;   // mis. 'Modul 2: Komponen Interaktif & State Management'
  kodeSesi?: string; // 4 digit kode numerik verifikasi presensi (mis. '2401')
};

// Entitas Pencatatan Kehadiran
export type Presensi = {
  id: string;
  sesiId: string;
  praktikanId: string;
  waktuKehadiran: string; // Format waktu lokal WIB: 'DD MMM YYYY, HH:mm WIB'
};

// Entitas Riwayat Gabungan (untuk Tampilan Praktikan)
export type RiwayatItem = Presensi & {
  sesi?: Sesi;
};
```

---

## 3. Kebutuhan Fungsional (Functional Requirements)

### FR-01 — Pemilihan Peran & Identitas Mandiri
- **FR-01.1:** Pengguna memulai dari halaman portal utama (`/`) untuk memilih peran (*Mahasiswa/Praktikan* atau *Asisten Laboratorium*).
- **FR-01.2:** Setelah peran dipilih, pengguna memilih akun identitas dari daftar akun dummy terstruktur (menampilkan nama, NIM/pengampu, dan kelas).
- **FR-01.3:** Header universal (`RoleHeader`) menampilkan identitas pengguna aktif dan menyediakan tombol **`Ganti Akun`** yang memunculkan modal popup terpusat untuk beralih akun atau keluar ke portal utama tanpa perlu reload halaman.

### FR-02 — Jadwal Praktikum & Visualisasi Status
- **FR-02.1:** Pengguna dapat melihat daftar seluruh jadwal sesi praktikum yang tersedia.
- **FR-02.2:** Jadwal dilengkapi filter chips interaktif berdasarkan status (`Semua`, `Dibuka`, `Belum Dibuka`, `Ditutup`) dan filter cerdas praktikan **`Kelas Saya (Kelas A/B)`** untuk memfilter sesi sesuai kelas terdaftar.
- **FR-02.3:** Setiap kartu sesi menampilkan nama praktikum, kelas, materi modul, ruang lab, jam pelaksanaan, pill kode sesi (khusus asisten saat sesi dibuka), dan badge status visual (`StatusBadge`).

### FR-03 — Kartu Ringkasan Metrik (Stats Overview)
- **FR-03.1:** Layar jadwal asisten menampilkan 4 kartu metrik: Total Sesi, Sesi Dibuka, Total Presensi Masuk, dan Sesi Ditutup.
- **FR-03.2:** Layar jadwal praktikan menampilkan 4 kartu metrik: Total Sesi, Sesi Dibuka, Sudah Hadir, dan Belum Buka.

### FR-04 — Tambah Sesi Praktikum Baru (Asisten)
- **FR-04.1:** Asisten dapat menjadwalkan sesi baru dengan menekan tombol **`+ Tambah Sesi`** pada layar jadwal.
- **FR-04.2:** Form modal terpusat menerima masukan: Mata Praktikum, Materi Modul (wajib), Pilihan Kelas (`Kelas A` / `Kelas B`), Tanggal, Jam Mulai & Selesai, dan Ruang Lab. Sistem meng-generate kode sesi 4 digit otomatis.
- **FR-04.3:** Setelah sesi disimpan, sistem secara otomatis mengalihkan (*redirect*) asisten ke halaman detail sesi baru tersebut.

### FR-05 — Kontrol Pembukaan Sesi & Kode Akses (Asisten)
- **FR-05.1:** Asisten dapat membuka sesi yang berstatus `belum-dibuka`.
- **FR-05.2:** Aksi pembukaan sesi diamankan dengan dialog modal konfirmasi (`ConfirmationModal`).
- **FR-05.3:** Perubahan status menjadi `dibuka` langsung tersinkronisasi ke seluruh aplikasi secara real-time.
- **FR-05.4:** Saat sesi berstatus `dibuka`, antarmuka asisten menampilkan kartu **Kode Sesi Presensi Aktif (4 Digit)** untuk dibagikan secara lisan/visual kepada praktikan di laboratorium.

### FR-06 — Kontrol Penutupan Sesi (Asisten)
- **FR-06.1:** Asisten dapat menutup sesi praktikum yang sedang berstatus `dibuka`.
- **FR-06.2:** Aksi penutupan sesi diamankan dengan dialog modal konfirmasi bahaya (*danger variant*).
- **FR-06.3:** Status sesi berubah menjadi `ditutup`, dan formulir presensi mahasiswa pada sesi tersebut langsung terkunci.

### FR-07 — Buka Kembali Sesi Praktikum (Asisten)
- **FR-07.1:** Pada sesi yang telah `ditutup`, asisten memiliki opsi untuk menekan **`Buka Kembali Sesi Praktikum`**.
- **FR-07.2:** Setelah dikonfirmasi melalui modal, status sesi kembali menjadi `dibuka` sehingga mahasiswa dapat melakukan presensi susulan.

### FR-08 — Penyuntingan & Penghapusan Sesi (Asisten)
- **FR-08.1:** Asisten dapat menekan **`Edit Informasi Sesi`** untuk mengubah materi praktikum, ruang lab, jam, dan tanggal pelaksanaan melalui form modal popup.
- **FR-08.2:** Asisten dapat menekan **`Hapus Sesi`** untuk membatalkan dan menghapus sesi beserta riwayat presensinya dengan konfirmasi aman. Setelah dihapus, asisten langsung dialihkan kembali ke daftar jadwal.

### FR-09 — Pencatatan Presensi Mandiri (Praktikan)
- **FR-09.1:** Praktikan hanya dapat melakukan presensi pada sesi yang sedang berstatus `dibuka`.
- **FR-09.2:** Praktikan wajib memasukkan **4 Digit Kode Sesi Presensi** yang dibagikan oleh asisten lab yang memimpin sesi.
- **FR-09.3:** Formulir presensi dilengkapi kolom catatan kehadiran opsional dan checkbox persetujuan integritas kehadiran mandiri.
- **FR-09.4:** Penekanan tombol kirim presensi menampilkan modal ringkasan identitas, jadwal, dan kode sesi untuk konfirmasi akhir.
- **FR-09.5:** Waktu kehadiran (timestamp WIB) dicatat secara otomatis oleh sistem saat presensi diverifikasi dan berhasil dikirimkan.
- **FR-09.6:** Modal umpan balik berhasil memberikan opsi tombol aksi utama **`Lihat Riwayat Presensi`** yang langsung mengalihkan mahasiswa ke tab riwayat kehadiran.

### FR-10 — Validasi Anti-Duplikasi & Kesesuaian Kelas
- **FR-10.1:** Praktikan yang sama **dilarang keras melakukan presensi dua kali** pada sesi yang sama. Antarmuka otomatis menampilkan banner hijau *"Anda Sudah Presensi"* beserta waktu kehadiran, dan tombol presensi terkunci permanen.
- **FR-10.2:** Sistem **memvalidasi kesesuaian kelas** mahasiswa dengan kelas sesi praktikum (misal mahasiswa Kelas B dilarang presensi di sesi Kelas A). Antarmuka menampilkan banner peringatan merah dan menolak presensi jika kelas tidak cocok.
- **FR-10.3:** Sistem **memvalidasi kebenaran kode 4 digit**. Jika kode salah atau tidak lengkap 4 digit, presensi ditolak dengan pesan dialog kesalahan yang informatif.

### FR-11 — Roster Kehadiran Lengkap Kelas (Asisten)
- **FR-11.1:** Halaman detail sesi dan rekap asisten menampilkan **seluruh mahasiswa terdaftar pada kelas tersebut**.
- **FR-11.2:** Menampilkan pemisahan status jelas: mahasiswa **Hadir** (disertai jam presensi spesifik) dan mahasiswa **Belum Hadir**.
- **FR-11.3:** Dilengkapi filter tab roster: `Semua`, `Hadir`, dan `Belum Hadir`.

### FR-12 — Riwayat Kehadiran Pribadi (Praktikan)
- **FR-12.1:** Praktikan dapat melihat rekap seluruh sesi praktikum yang telah diikutinya pada tab Riwayat.
- **FR-12.2:** Menampilkan kartu riwayat per-sesi lengkap dengan waktu presensi resmi dan banner persentase keaktifan pribadi.

### FR-13 — Pengelolaan Data Master Pengguna (CRUD Praktikan & Asisten)
- **FR-13.1:** Asisten dapat mengakses tab navigasi **`Pengguna`** (`/asisten/mahasiswa`) untuk mengelola data mahasiswa dan asisten laboratorium melalui tab switcher.
- **FR-13.2:** Asisten dapat **menambahkan mahasiswa baru** melalui modal `+ Tambah Praktikan` dengan masukan nama lengkap, NIM (14 digit), dan penempatan kelas (`Kelas A` / `Kelas B`).
- **FR-13.3:** Asisten dapat **mengubah data mahasiswa** (nama, NIM, atau kelas) melalui tombol `Edit` pada kartu mahasiswa.
- **FR-13.4:** Asisten dapat **menghapus data mahasiswa** melalui tombol `Hapus` dengan konfirmasi modal bahaya. Penghapusan mahasiswa secara otomatis menghapus catatan presensinya.
- **FR-13.5:** Asisten dapat **menambah, mengedit, dan menghapus akun Asisten Laboratorium** (`+ Tambah Asisten`), dengan perlindungan sistem agar minimal tersisa 1 akun asisten aktif.
- **FR-13.6:** Dilengkapi fitur **pencarian instan** (*search bar*) dan filter cerdas berdasarkan kelas.
- **FR-13.7:** Seluruh perubahan data praktikan dan asisten langsung tersinkronisasi secara real-time ke halaman pemilihan identitas portal utama (`/`), selector `Ganti Akun`, dan roster kehadiran kelas.

---

## 4. Kebutuhan Navigasi & Pola Pengalihan (Routing & Redirection)

Aplikasi menerapkan pola navigasi ketat untuk mencegah kebuntuan antarmuka (*dead-ends*):

| Jenis Navigasi | Skenario | Pola Pengalihan (Redirect) |
|---|---|---|
| **Route Guard** | Pengguna mengakses route `/asisten/*` tanpa role asisten | Otomatis dialihkan ke `/` menggunakan `<Redirect href="/" />` |
| **Route Guard** | Pengguna mengakses route `/praktikan/*` tanpa role praktikan | Otomatis dialihkan ke `/` menggunakan `<Redirect href="/" />` |
| **Next Action** | Asisten selesai membuat sesi baru di modal | Otomatis dialihkan ke `/asisten/detail-sesi/[id]` sesi baru |
| **Next Action** | Praktikan selesai melakukan presensi di modal sukses | Otomatis dialihkan ke `/praktikan/riwayat` |
| **Post-Action** | Asisten menghapus sesi | Otomatis dialihkan kembali ke `/asisten/jadwal` |
| **Safe Back** | Pengguna menekan breadcrumb `← Kembali ke Jadwal` | Memeriksa `router.canGoBack()`; jika kosong, fallback ke `/asisten/jadwal` atau `/praktikan/jadwal` |
| **Switch Role** | Pengguna menekan *Ganti Peran* pada popup modal akun | Reset state dan dialihkan ke portal utama `/` |

---

## 5. Kebutuhan Non-Fungsional (Non-Functional Requirements)

- **NFR-01 (Multi-Platform Responsiveness):** Menggunakan tata letak Flexbox murni tanpa dimensi kaku. Pada layar lebar web browser dibatasi kontainer `maxWidth: 960px` terpusat dan navigasi tab mengambang (*floating pill*). Pada layar mobile Android/iOS menerapkan layout elastis full-width dengan safe-area insets.
- **NFR-02 (Aksesibilitas & Standar Sentuh):** Seluruh elemen interaktif memiliki area sentuh $\ge 44$px (`minTouchTarget`) dan kontras warna memenuhi standar WCAG AA (rasio teks utama $\ge 4.5:1$).
- **NFR-03 (State Immediacy):** Setiap tindakan pengguna (buka sesi, presensi, edit, hapus) langsung memberikan umpan balik visual dan memperbarui status tampilan secara reaktif tanpa perlu memuat ulang (*refresh*) halaman.
- **NFR-04 (Anti-Slop Standard):** Nol penggunaan emoji artifisial pada ikon UI. Menggunakan tipografi terstruktur, badge teks bersih, dan simbol panah geometris terstandarisasi.
- **NFR-05 (Integritas Kode):** Validasi penuh TypeScript strict (`npx tsc --noEmit` 0 error) dan linter Expo (`npx expo lint` 0 warning/error).
- **NFR-06 (Kompatibilitas Native):** Kompatibel 100% dengan aplikasi **Expo Go di Android & iOS**, serta seluruh browser web modern tanpa modul native kustom yang memerlukan rebuild lokal.

---

## 6. Pembagian Tugas Pengembang (Programmer 1 & Programmer 2)

Agar pengembangan Sprint 1 berjalan paralel tanpa konflik berkas maupun logika, pekerjaan dibagi menjadi dua tanggung jawab independen dengan kontrak bersama pada `PraktikumContext` (`src/context/praktikum-context.tsx`):

| No | Modul / Fitur | Programmer | Berkas yang Dimiliki / Diubah | Spesifikasi Logika Kunci | Kriteria Lolos (Definition of Done) |
|---|---|---|---|:---|---|
| 1 | **Portal Pemilihan Peran, Navigasi & Header Universal** | **Programmer 1** | - `src/app/_layout.tsx`<br>- `src/app/index.tsx`<br>- `src/components/role-header.tsx` | • Portal pemilihan peran (*Praktikan* / *Asisten*) dan pemilihan akun dummy.<br>• Modal `Ganti Akun` & kembali ke portal utama tanpa reload.<br>• Navigasi dasar Expo Router & safe-area layout. | Pengguna dapat memilih peran/akun dan beralih akun dengan lancar dari navbar atas. |
| 2 | **State Runtime In-Memory, Data Dummy & Komponen Bersama** | **Programmer 1** | - `src/context/praktikum-context.tsx`<br>- `src/data/`<br>- `src/constants/theme.ts`<br>- `src/components/sesi-card.tsx`<br>- `src/components/status-badge.tsx`<br>- `src/components/empty-state.tsx`<br>- `src/components/confirmation-modal.tsx` | • State runtime in-memory untuk sesi, presensi, daftar praktikan, dan asisten.<br>• Token warna `DESIGN.md` (`#EA580C` Praktikan, `#0D9488` Asisten), anti-slop tanpa emoji.<br>• Komponen kartu sesi, badge status, empty state, dan modal konfirmasi. | Seluruh aksi asisten dan praktikan langsung tersinkron di memori aplikasi saat berjalan. |
| 3 | **Portal Praktikan (Jadwal, Presensi & Riwayat Pribadi)** | **Programmer 1** | - `src/app/praktikan/_layout.tsx`<br>- `src/app/praktikan/jadwal.tsx`<br>- `src/app/praktikan/detail-sesi/[id].tsx`<br>- `src/app/praktikan/riwayat.tsx` | • Daftar jadwal dengan filter status (`Semua`, `Dibuka`, `Belum Dibuka`, `Ditutup`) & `Kelas Saya`.<br>• Form presensi kode 4 digit, validasi kesesuaian kelas & anti-duplikasi (`FR-09`, `FR-10`).<br>• Riwayat kehadiran pribadi & persentase keaktifan (`FR-12`). | Praktikan hanya bisa presensi 1x saat sesi `dibuka` dengan kode & kelas sesuai, lalu tercatat di Riwayat. |
| 4 | **Portal Asisten & Kontrol Siklus Sesi (CRUD, Buka/Tutup/Reopen)** | **Programmer 2** | - `src/app/asisten/_layout.tsx`<br>- `src/app/asisten/jadwal.tsx`<br>- `src/app/asisten/detail-sesi/[id].tsx` | • Route guard Asisten & 4 kartu metrik ringkasan (`FR-03.1`).<br>• Modal `+ Tambah Sesi` (auto-generate kode 4 digit & redirect ke detail sesi).<br>• Kontrol **Buka Sesi**, **Tutup Sesi**, **Buka Kembali Sesi**, **Edit**, dan **Hapus Sesi** dengan `ConfirmationModal` (`FR-04` s.d. `FR-08`). | Asisten dapat membuat, membuka, menyunting, menutup, membuka kembali, dan menghapus sesi secara konsisten. |
| 5 | **Roster Kehadiran Kelas & Rekap Asisten** | **Programmer 2** | - `src/app/asisten/detail-sesi/[id].tsx`<br>- `src/app/asisten/rekap.tsx` | • Roster seluruh mahasiswa kelas pada sesi terkait (pemisahan **Hadir** + jam WIB vs **Belum Hadir**).<br>• Filter tab roster: `Semua`, `Hadir`, dan `Belum Hadir` (`FR-11`). | Perubahan presensi oleh praktikan langsung terlihat pada roster detail sesi dan rekap asisten. |
| 6 | **Pengelolaan Data Master Pengguna (CRUD Praktikan & Asisten)** | **Programmer 2** | - `src/app/asisten/mahasiswa.tsx` | • Tab switcher kelola **Praktikan** dan **Asisten Lab**.<br>• Modal tambah/edit/hapus praktikan (NIM 14 digit, Kelas A/B) & asisten (minimal 1 asisten aktif) (`FR-13`).<br>• Search bar instan & filter kelas yang tersinkron ke portal utama. | Data praktikan dan asisten yang ditambah/diubah/dihapus langsung tercermin di portal login & roster. |

### Kontrak Antarmuka Bersama (Sprint 1)
- **Penyedia (`PraktikumContext` — Programmer 1):** Menyediakan hook `usePraktikum()` berisi daftar `sesiList`, `presensiList`, `daftarPraktikan`, `daftarAsisten`, akun aktif, serta mutator (`tambahSesi`, `ubahStatusSesi`, `suntingSesi`, `hapusSesi`, `catatPresensi`, dan CRUD master pengguna).
- **Pengonsumsi (Programmer 2):** Menggunakan `usePraktikum()` pada seluruh layar `/asisten/*` tanpa menduplikasi state lokal, sehingga perubahan di Portal Asisten langsung konsisten dengan Portal Praktikan.

---

## 7. Skenario Pengujian & Evaluasi Alur Praktikum

Untuk mendemonstrasikan pemenuhan seluruh kriteria Sprint 1, jalankan skenario berikut:

1. **Langkah 1: Masuk Sebagai Asisten & Buat Sesi Baru**
   - Di portal utama (`/`), pilih **Masuk sebagai Asisten Lab** → pilih akun **Kak Dzaki M.**.
   - Pada halaman jadwal, tekan tombol **`+ Tambah Sesi`**.
   - Masukkan materi modul (misal: *Modul 4: Integrasi Form & Modal*), pilih Kelas A, lalu tekan **Simpan & Buat Sesi**.
   - Sistem langsung melakukan redirect ke halaman detail sesi baru tersebut.
2. **Langkah 2: Asisten Membuka Sesi**
   - Pada halaman detail sesi, tekan tombol **Buka Sesi Praktikum** dan konfirmasi pada modal dialog.
   - Status sesi langsung berubah menjadi `Dibuka` (hijau).
3. **Langkah 3: Beralih ke Akun Praktikan & Melakukan Presensi**
   - Tekan tombol **`Ganti Akun`** di navbar atas → pilih **Ganti Peran ke Portal Utama**.
   - Pilih **Masuk sebagai Praktikan** → pilih **Ahmad Dahlan** (Kelas A).
   - Pada jadwal praktikan, buka sesi *Modul 4* yang sedang dibuka.
   - Masukkan catatan kehadiran, centang checkbox integritas, lalu tekan **Kirim Presensi Kehadiran**.
   - Konfirmasi modal ringkasan. Pada modal sukses, tekan **Lihat Riwayat Presensi**.
   - Sistem langsung melakukan redirect ke tab Riwayat dan menampilkan catatan kehadiran dengan timestamp resmi WIB.
4. **Langkah 4: Asisten Melihat Rekap & Roster Kelas**
   - Tekan **`Ganti Akun`** di header dan kembali ke akun **Kak Dzaki M.**.
   - Buka tab **Rekap Presensi** atau detail sesi *Modul 4*.
   - Terlihat nama **Ahmad Dahlan** berstatus **Hadir** lengkap dengan jam kehadirannya, sedangkan mahasiswa lain berstatus **Belum Hadir**.
5. **Langkah 5: Asisten Menutup & Membuka Kembali Sesi**
   - Di detail sesi, tekan **Tutup Sesi Praktikum** dan konfirmasi modal. Status berubah menjadi `Ditutup` (merah).
   - Tekan tombol **Buka Kembali Sesi Praktikum** dan konfirmasi modal. Status kembali menjadi `Dibuka`.
6. **Langkah 6: Validasi Anti-Duplikasi Presensi**
   - Kembali ke akun **Ahmad Dahlan** dan buka sesi tersebut.
   - Form terkunci dan menampilkan status *"Anda Sudah Presensi"* sehingga tidak dapat melakukan presensi ganda.
