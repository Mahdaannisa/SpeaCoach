# 🎤 SpeaCoach

**Asisten Latihan Presentasi dan Public Speaking Berbasis Analisis Ekspresi Wajah dan Gestur**

SpeaCoach merupakan aplikasi web berbasis *Computer Vision* yang membantu pengguna berlatih presentasi secara mandiri melalui kamera. Aplikasi ini menganalisis indikator visual seperti kontak mata, postur tubuh, gestur tangan, dan ekspresi wajah untuk memberikan gambaran hasil latihan serta saran perbaikan.

## ✨ Fitur Utama

- **AI Presentation Analysis:** Analisis indikator visual menggunakan MediaPipe dan OpenCV.
- **Practice Studio:** Latihan presentasi menggunakan kamera.
- **Video Recording:** Merekam dan mengunduh hasil latihan.
- **Evaluation Dashboard:** Menampilkan skor dan ringkasan evaluasi.
- **Practice History:** Menyimpan dan melihat riwayat latihan.
- **PDF Report:** Mengunduh laporan hasil latihan dalam format PDF.
- **User Authentication:** Registrasi, login, dan pengelolaan profil.

## 🛠️ Teknologi

| Bagian | Teknologi |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Python, FastAPI |
| Computer Vision | MediaPipe, OpenCV, NumPy |
| PDF Export | jsPDF |
| Database | SQLite |
| Deployment | Docker, GitHub, Vercel |

## 🚀 Menjalankan Aplikasi

Clone repository:

```bash
git clone https://github.com/Mahdaannisa/SpeaCoach.git
cd SpeaCoach
```

Build Docker:

```bash
docker build -f Dockerfile.vercel -t speacoach .
```

Jalankan aplikasi:

```bash
docker run --rm -p 8000:80 --env-file .env speacoach
```

Buka aplikasi melalui:

```text
http://localhost:8000
```

## 👥 Tim Pengembang

**Ketua Tim**
- Rahiqul Munadhil

**Anggota**
- Niswatul ‘Azimah
- Mahda Annisa

**Dosen Pendamping**
- Dr. Ir. Irvanizam, S.Si., M.Sc., IPM., ASEAN Eng.

## 🏆 Kompetisi

**Lomba Inovasi Digital Mahasiswa (LIDM) 2026**

Divisi: Inovasi Teknologi Digital Pendidikan (ITDP)

Universitas Syiah Kuala

---

<p align="center">

**SpeaCoach — Practice. Improve. Present with Confidence.**

*Kamera ON. Grogi? Gas!*

</p>
