# Toko Online Murung Raya

## Fitur
- Katalog produk dan stok
- Keranjang dan checkout
- Pembayaran Transfer, QRIS, dan COD
- Bukti transfer/QRIS dapat diunggah dari formulir setelah checkout
- Login admin dengan bcrypt + JWT cookie httpOnly
- Kelola produk, berita, galeri
- Kelola status pesanan
- Laporan omzet pesanan berstatus PAID
- Cetak nota melalui dialog print browser

## Persiapan Supabase
1. Buat project di https://supabase.com.
2. Buka SQL Editor, jalankan seluruh isi `schema.sql`.
3. Buka Storage, buat bucket bernama `toko-media`, set Public bucket agar foto katalog dapat ditampilkan.
4. Buka Project Settings > API. Salin Project URL dan `service_role` key. Service role hanya disimpan di server, jangan pernah dimasukkan ke HTML/JS publik.

## Menjalankan lokal
1. Instal Node.js versi 20 atau lebih baru di komputer, atau gunakan layanan hosting.
2. Salin `.env.example` menjadi `.env`.
3. Isi SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, dan detail toko.
4. Jalankan `npm install`, lalu `npm start`.
5. Buka `http://localhost:3000`. Admin di `/admin.html`.
6. Admin pertama otomatis dibuat dari ADMIN_EMAIL dan ADMIN_PASSWORD ketika server mulai.

## Deploy dari HP
Cara yang paling mudah adalah menggunakan GitHub dan Render melalui browser HP:
1. Buat akun GitHub dan repository private baru.
2. Unggah semua file/folder proyek ini ke repository. Jangan unggah `.env`.
3. Buka Render, buat Web Service dari repository tersebut.
4. Build Command: `npm install`. Start Command: `npm start`.
5. Tambahkan semua environment variable dari `.env.example` di menu Environment Render. Isi `NODE_ENV=production`, `COOKIE_SECURE=true`, `SITE_URL` dengan URL Render.
6. Deploy. Buka URL Render yang diberikan.
7. Login admin menggunakan email dan password dari environment variable.

## Detail pembayaran
- Transfer: isi BANK_NAME, BANK_ACCOUNT, BANK_HOLDER.
- QRIS: unggah gambar QRIS milik toko ke penyimpanan publik yang aman, lalu isi QRIS_IMAGE_URL.
- COD: pelanggan memilih COD saat checkout.
- Admin memeriksa bukti transfer lalu mengubah payment status menjadi PAID. Untuk COD, tandai PAID setelah uang diterima.

## Catatan produksi penting
- Ganti ADMIN_PASSWORD dan JWT_SECRET dengan nilai acak yang panjang. Jangan gunakan nilai contoh.
- Service role Supabase adalah rahasia server. Jangan membagikannya.
- Aktifkan HTTPS pada hosting.
- Batasi akses dashboard hanya untuk admin yang berwenang. Tambahkan prosedur pembuatan admin kedua dan reset password sebelum operasional.
- Backup database secara berkala.
- Ongkir masih 0 dan perlu disesuaikan dengan kebijakan toko.
- Form bukti transfer memakai kode pesanan; sebelum menerima pembayaran nyata, tambahkan verifikasi tambahan (misalnya nomor HP + OTP atau tautan token rahasia sekali pakai) agar orang lain tidak dapat mengganti bukti pembayaran.
- Sistem ini belum terhubung ke payment gateway. QRIS/transfer diverifikasi manual. Untuk pembayaran otomatis perlu integrasi penyedia resmi seperti Midtrans/Xendit dan webhook server.
- Untuk stok, pembatalan pesanan belum mengembalikan stok otomatis. Lakukan penanganan pembatalan sebelum dipakai operasional.
- Terapkan kebijakan privasi dan syarat layanan untuk data pelanggan.
