/* ==========================================================================
   SpeaCoach — app.js (revisi lengkap)
   ========================================================================== */

const $ = (selector) => document.querySelector(selector);

let STORAGE_KEY = "speacoach-sessions-v3-guest";
let currentUser = null;
const PUBLIC_PAGES = ["onboard", "login", "daftar"];
const ONBOARD_KEY = "speacoach-onboarded";

const FEATURE_INFO = {
  gaze: {
    title: "Kontak mata",
    kicker: "01 · FOKUS",
    image: "./assets/feature-eye.svg",
    description: "Kamera memperkirakan seberapa sering pandanganmu mengarah ke lensa. Gunakan sebagai panduan ringan, bukan penilaian.",
  },
  posture: {
    title: "Bahasa tubuh",
    kicker: "02 · POSTUR",
    image: "./assets/feature-posture.svg",
    description: "Analisis posisi bahu dan badan membantu kamu menemukan postur yang terasa tegap dan nyaman.",
  },
  gesture: {
    title: "Gestur tangan",
    kicker: "03 · GERAK",
    image: "./assets/feature-gesture.svg",
    description: "Lihat kapan tanganmu bergerak, lalu gunakan gestur alami untuk memberi penekanan pada ide.",
  },
  expression: {
    title: "Ekspresi wajah",
    kicker: "04 · EKSPRESI",
    image: "./assets/feature-expression.svg",
    description: "Indikator senyum memberi gambaran sederhana tentang ekspresi. Wajah netral juga wajar saat presentasi.",
  },
};

const pages = [...document.querySelectorAll(".page")];
const navItems = [...document.querySelectorAll(".nav-item")];

const pageNames = {
  beranda: "Beranda",
  latihan: "Persiapan",
  laporan: "Hasil",
  panduan: "Panduan",
  profil: "Profil",
  login: "Masuk",
  daftar: "Daftar",
  onboard: "Selamat datang",
  analisis: "Analisis",
};

const toast = $("#toast");
const setupForm = $("#setup-form");
const cameraVideo = $("#camera-video");
const trackingCanvas = $("#tracking-canvas");
const trackingContext = trackingCanvas.getContext("2d");
const videoPlaceholder = $("#video-placeholder");
const cameraToggle = $("#camera-toggle");
const recordToggle = $("#record-toggle");
const finishSession = $("#finish-session");

const samples = {
  gaze: [],
  posture: [],
  gesture: [],
  expression: [],
};

const frameCanvas = document.createElement("canvas");
const frameContext = frameCanvas.getContext("2d", { alpha: false });

let stream = null;
let timerInterval = null;
let animationFrame = 0;
let lastInference = 0;
let lastHandPosition = null;
let remainingSeconds = 180;
let selectedDuration = 3;
let sessionStartedAt = 0;
let currentTopic = "";
let sessionStarted = false;
let toastTimeout;
let backendAvailable = false;
let analysisRequestActive = false;
let backendFailureReported = false;
let activeAnalysisController = null;

let recordVideoEnabled = false;
let recorder = null;
let recordedChunks = [];
let lastRecording = null;

/* ---------- Utilitas umum ---------- */

function showToast(message, duration = 4500) {
  toast.textContent = message;
  toast.classList.add("show");

  window.clearTimeout(toastTimeout);

  toastTimeout = window.setTimeout(
    () => toast.classList.remove("show"),
    duration
  );
}

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} dtk`;

  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;

  return remainder
    ? `${minutes} m ${remainder} dtk`
    : `${minutes} menit`;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");

  const remainder = (seconds % 60)
    .toString()
    .padStart(2, "0");

  return `${minutes}:${remainder}`;
}

/* ---------- Dialog fitur ---------- */

document.querySelectorAll("[data-feature]").forEach((card) => {
  card.addEventListener("click", () => {
    const feature = FEATURE_INFO[card.dataset.feature];

    if (!feature) return;

    $("#feature-dialog-kicker").textContent = feature.kicker;
    $("#feature-dialog-art").src = feature.image;
    $("#feature-dialog-title").textContent = feature.title;
    $("#feature-dialog-copy").textContent = feature.description;

    $("#feature-dialog").showModal();
  });
});

const featureDialog = $("#feature-dialog");

$("#feature-dialog-close").addEventListener("click", () => {
  featureDialog.close();
});

featureDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    featureDialog.close();
  }
});

featureDialog.addEventListener("click", (event) => {
  if (event.target === featureDialog) {
    featureDialog.close();
  }
});

$("#feature-dialog-cta").addEventListener("click", () => {
  featureDialog.close();
  navigate("latihan");
});

document.querySelectorAll("[data-topic]").forEach((suggestion) => {
  suggestion.addEventListener("click", () => {
    const topicInput = $("#topic");

    topicInput.value = suggestion.dataset.topic;

    topicInput.dispatchEvent(
      new Event("input", { bubbles: true })
    );

    topicInput.focus();
  });
});

/* ---------- Riwayat & laporan ---------- */

function readSessions() {
  try {
    const stored = JSON.parse(
      localStorage.getItem(STORAGE_KEY) || "[]"
    );

    return Array.isArray(stored)
      ? stored.filter(
          (item) => item && typeof item.topic === "string"
        )
      : [];

  } catch (error) {
    showToast(
      "Riwayat latihan tidak dapat dibaca dari penyimpanan browser."
    );

    return [];
  }
}

function writeSession(session) {
  const sessions = [
    ...readSessions(),
    session,
  ].slice(-30);

  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(sessions)
    );
  } catch (error) {
    showToast(
      "Sesi selesai, tetapi riwayat tidak dapat disimpan di browser."
    );
  }

  renderHistory();
  void pushSession(session);
}

function renderHistory() {
  const sessions = readSessions();
  const latest = sessions[sessions.length - 1];

  if (!latest) return;

  showReport(latest);
}

function showReport(session) {
  const keys = [
    "gaze",
    "posture",
    "gesture",
    "expression",
  ];

  const titles = {
    gaze: "Kontak mata",
    posture: "Postur tubuh",
    gesture: "Gestur tangan",
    expression: "Ekspresi wajah",
  };

  $("#report-topic").textContent = session.topic;

  $("#report-date").textContent =
    `${new Date(session.createdAt).toLocaleString("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
    })} · ${formatDuration(session.duration)}`;

  $("#report-status-title").textContent =
    session.score === null
      ? "Latihan selesai · tanpa analisis kamera"
      : "Analisis kamera selesai";

  $("#report-status-copy").textContent =
    session.score === null
      ? "Nyalakan kamera saat latihan berikutnya untuk melihat metrik."
      : "Frame dianalisis lokal dan tidak disimpan atau diunggah.";

  $("#report-status-tag").textContent =
    session.score === null
      ? "TANPA KAMERA"
      : "ANALISIS AI";

  $("#report-score").textContent =
    session.score === null
      ? "—"
      : `${session.score}%`;

  $("#report-ring").style.setProperty(
    "--p",
    session.score ?? 0
  );

  $("#report-score-caption").textContent =
    session.score === null
      ? "Belum ada skor"
      : "Rata-rata area terukur";

  $("#report-progress").style.width =
    session.score === null
      ? "0%"
      : `${session.score}%`;

  $("#report-summary-caption").textContent =
    session.score === null
      ? "Gunakan kamera agar metrik dapat diukur."
      : "Skor ringkasan dari metrik kamera terdeteksi.";

  for (const key of keys) {
    const score = session.metrics?.[key] ?? null;

    $(`#report-${key}`).textContent =
      score === null ? "—" : `${score}%`;

    $(`#report-${key}-bar`).style.width =
      score === null ? "0%" : `${score}%`;
  }

  const available = keys.filter(
    (key) =>
      session.metrics?.[key] !== null &&
      session.metrics?.[key] !== undefined
  );

  const weakest = available.sort(
    (left, right) =>
      session.metrics[left] - session.metrics[right]
  )[0];

  $("#feedback-title").textContent =
    weakest
      ? `${titles[weakest]} untuk dilatih`
      : "Mulai dengan kamera";

  $("#feedback-copy").textContent = weakest
    ? coachingTip(weakest, session.metrics[weakest])
    : "Laporan tanpa kamera hanya mencatat topik dan durasi latihan.";

  renderRecording(session);
}

function coachingTip(key, score) {
  const advice = {
    gaze:
      score >= 70
        ? "Pandanganmu sering mengarah ke kamera. Pertahankan kontak mata yang nyaman."
        : "Coba lihat lensa kamera saat menyampaikan poin utama.",

    posture:
      score >= 70
        ? "Postur terlihat cukup stabil. Pertahankan posisi yang terasa nyaman."
        : "Atur posisi tubuh di tengah bingkai dan rilekskan bahu.",

    gesture:
      score >= 45
        ? "Gerakan tangan terdeteksi. Gunakan gestur untuk menekankan ide penting."
        : "Coba gerakkan tangan dengan natural saat menjelaskan poin.",

    expression:
      score >= 35
        ? "Senyum terdeteksi. Gunakan ekspresi yang terasa alami."
        : "Ekspresi netral juga wajar; ini hanya indikator senyum.",
  };

  return advice[key];
}

/* ---------- Metrik langsung ---------- */

function updateMetric(name, score, state) {
  $(`#live-${name}`).textContent =
    score === null ? "—" : `${Math.round(score)}%`;

  $(`#${name}-bar`).style.width =
    score === null ? "0%" : `${Math.round(score)}%`;

  $(`#${name}-state`).textContent = state;
}

function average(values) {
  return values.length
    ? Math.round(
        values.reduce(
          (total, value) => total + value,
          0
        ) / values.length
      )
    : null;
}

function currentMetrics() {
  return Object.fromEntries(
    Object.keys(samples).map((key) => [
      key,
      average(samples[key]),
    ])
  );
}

function updateLiveMetrics() {
  const metrics = currentMetrics();

  const faceDetected = metrics.gaze !== null;
  const poseDetected = metrics.posture !== null;
  const handDetected = metrics.gesture !== null;

  const faceState = faceDetected
    ? metrics.gaze >= 70
      ? "Menghadap kamera"
      : "Arahkan pandangan ke kamera"
    : "Wajah belum terdeteksi";

  const postureState = poseDetected
    ? metrics.posture >= 70
      ? "Postur stabil"
      : "Coba tegakkan badan"
    : "Berdiri dalam bingkai";

  const gestureState = handDetected
    ? metrics.gesture >= 45
      ? "Gerakan terdeteksi"
      : "Gerakkan tangan dengan natural"
    : "Tangan belum terdeteksi";

  const expressionState =
    metrics.expression === null
      ? "Wajah belum terdeteksi"
      : metrics.expression >= 35
        ? "Senyum terdeteksi"
        : "Ekspresi rileks";

  updateMetric("gaze", metrics.gaze, faceState);
  updateMetric("posture", metrics.posture, postureState);
  updateMetric("gesture", metrics.gesture, gestureState);
  updateMetric("expression", metrics.expression, expressionState);
}

function resetSamples() {
  Object.values(samples).forEach((values) => {
    values.length = 0;
  });

  lastHandPosition = null;

  for (const key of Object.keys(samples)) {
    updateMetric(key, null, "Menunggu kamera");
  }
}

/* ---------- Navigasi ---------- */

function resetPractice() {
  window.clearInterval(timerInterval);
  timerInterval = null;

  sessionStarted = false;

  stopCamera();

  setupForm.reset();
  setupForm.classList.remove("hidden");
  $(".practice-aside").classList.remove("hidden");

  remainingSeconds = 180;
  selectedDuration = 3;
  sessionStartedAt = 0;
  currentTopic = "";

  $("#timer").textContent = formatTime(remainingSeconds);
  $("#timer-status").textContent = "Siap saat kamu siap";
  $("#analysis-status").textContent = "Aktifkan kamera untuk mulai analisis";
  $("#analysis-badge").innerHTML = "<span></span> KAMERA MATI";
  $("#analysis-live-dot").classList.remove("active");

  resetSamples();

  recordToggle.classList.remove("hidden");
  finishSession.classList.add("hidden");
}

function navigate(pageName, preservePractice = false) {
  if (!currentUser && !PUBLIC_PAGES.includes(pageName)) {
    pageName = "login";
  }

  if (sessionStarted && pageName !== "kamera") {
    showToast(
      "Latihan sedang berlangsung. Selesaikan sesi sebelum berpindah halaman."
    );
    return;
  }

  if (pageName === "latihan" && !preservePractice) {
    resetPractice();
  } else if (
    pageName !== "kamera" &&
    (stream || sessionStarted)
  ) {
    window.clearInterval(timerInterval);
    timerInterval = null;
    sessionStarted = false;

    stopCamera();

    showToast("Kamera dimatikan saat meninggalkan latihan.");
  }

  pages.forEach((page) => {
    page.classList.toggle(
      "active",
      page.id === `page-${pageName}`
    );
  });

  navItems.forEach((item) => {
    item.classList.toggle(
      "active",
      item.dataset.page === pageName
    );
  });

  $("#page-label").textContent =
    pageNames[pageName] || "Latihan langsung";

  document.body.classList.toggle(
    "camera-mode",
    pageName === "kamera"
  );

  document.body.classList.toggle(
    "landing-mode",
    pageName === "beranda"
  );

  document.body.classList.toggle(
    "auth-mode",
    PUBLIC_PAGES.includes(pageName)
  );

  updateSteps(pageName);

  if (pageName === "profil") {
    renderProfile();
  }

  closeMenu();

  const heading = $(`#page-${pageName} h1`);

  if (heading) {
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }

  $(".main-content").scrollTo({
    top: 0,
    behavior: "instant",
  });

  window.scrollTo({
    top: 0,
    behavior: "instant",
  });
}

document.querySelectorAll("[data-page]").forEach((button) => {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    navigate(button.dataset.page);
  });
});

document.body.classList.add("landing-mode");

function updateSteps(pageName) {
  const current = {
    latihan: 1,
    kamera: 2,
    analisis: 2,
    laporan: 3,
  }[pageName] || 0;

  document.body.classList.toggle(
    "has-steps",
    current > 0
  );

  document.querySelectorAll("#stepper li[data-step]").forEach((item) => {
    const step = Number(item.dataset.step);

    item.classList.toggle("done", step < current);
    item.classList.toggle("on", step === current);

    item.firstElementChild.textContent =
      step < current ? "✓" : String(step);
  });
}

function closeMenu() {
  $("#menu").hidden = true;

  $("#menu-open").setAttribute(
    "aria-expanded",
    "false"
  );
}

$("#menu-open").addEventListener("click", () => {
  $("#menu").hidden = false;

  $("#menu-open").setAttribute(
    "aria-expanded",
    "true"
  );
});

$("#menu-close").addEventListener("click", closeMenu);

/* Menu desktop: tutup saat klik di luar atau tekan Escape */

document.addEventListener("click", (event) => {
  if ($("#menu").hidden) return;

  if (
    event.target.closest("#menu") ||
    event.target.closest("#menu-open")
  ) {
    return;
  }

  closeMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#menu").hidden) {
    closeMenu();
  }
});

document.querySelectorAll(".tabs [data-tab]").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tabs [data-tab]").forEach((item) => {
      item.classList.toggle("active", item === tab);
    });

    document.querySelectorAll(".tab-body").forEach((body) => {
      body.classList.toggle(
        "active",
        body.id === `tab-${tab.dataset.tab}`
      );
    });
  });
});

/* ---------- Status backend analisis ---------- */

$("#backend-indicator").addEventListener("click", async () => {
  const health = await refreshAnalysisBackend();

  if (health?.ready) {
    showToast(
      health.status === "degraded"
        ? "Sebagian model siap. Fitur analisis yang tersedia tetap dapat digunakan."
        : "Analisis kamera lokal siap. Frame diproses tanpa disimpan."
    );
  } else if (health) {
    showToast(
      health.status === "loading"
        ? "Model AI sedang disiapkan. Tunggu sebentar sebelum menyalakan kamera."
        : "Model AI belum siap. Pastikan internet tersedia saat pertama kali menjalankan backend."
    );
  } else {
    showToast(
      "Backend belum aktif. Jalankan: .venv\\Scripts\\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8000"
    );
  }
});

async function checkAnalysisBackend() {
  let response;

  try {
    response = await fetch("/api/health", {
      cache: "no-store",
    });
  } catch {
    throw new Error(
      "Backend belum aktif. Jalankan server FastAPI lokal terlebih dahulu."
    );
  }

  if (!response.ok) {
    throw new Error(
      "Endpoint backend lokal tidak ditemukan. Buka aplikasi melalui server FastAPI."
    );
  }

  const health = await response.json();

  backendAvailable = Boolean(health.ready);

  const indicator = $("#backend-indicator");
  const label = $("#backend-label");

  indicator.dataset.status = backendAvailable
    ? "ready"
    : health.status === "loading"
      ? "loading"
      : "offline";

  label.textContent = backendAvailable
    ? health.status === "degraded"
      ? "AI lokal · sebagian siap"
      : "AI lokal siap"
    : health.status === "loading"
      ? "Menyiapkan AI lokal…"
      : "AI lokal perlu model";

  indicator.title = backendAvailable
    ? `${health.available.length} model lokal siap. Klik untuk memeriksa status.`
    : "Klik untuk memeriksa layanan analisis lokal.";

  return health;
}

async function refreshAnalysisBackend() {
  try {
    return await checkAnalysisBackend();
  } catch (error) {
    backendAvailable = false;

    $("#backend-indicator").dataset.status = "offline";
    $("#backend-label").textContent = "AI lokal offline";
    $("#backend-indicator").title = error.message;

    return null;
  }
}

/* ---------- Kamera & analisis frame ---------- */

function stopCamera() {
  cancelRecording();

  activeAnalysisController?.abort();
  activeAnalysisController = null;

  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
  }

  stream = null;

  window.cancelAnimationFrame(animationFrame);
  animationFrame = 0;

  cameraVideo.srcObject = null;
  cameraVideo.classList.add("hidden");
  trackingCanvas.classList.add("hidden");

  clearTracking();

  videoPlaceholder.classList.remove("hidden");

  cameraToggle.textContent = "Aktifkan kamera";

  analysisRequestActive = false;

  $("#analysis-badge").innerHTML = "<span></span> KAMERA MATI";
  $("#analysis-live-dot").classList.remove("active");
}

cameraToggle.addEventListener("click", async () => {
  if (stream) {
    stopCamera();

    $("#analysis-status").textContent = "Kamera dimatikan";

    return;
  }

  if (
    !navigator.mediaDevices?.getUserMedia ||
    !window.isSecureContext
  ) {
    showToast(
      "Kamera perlu HTTPS atau localhost. Jalankan web di alamat lokal yang aman."
    );

    return;
  }

  cameraToggle.disabled = true;
  cameraToggle.textContent = "Memeriksa analisis lokal…";

  try {
    const health = await checkAnalysisBackend();

    if (!health.ready) {
      const detail = Object.values(
        health.errors || {}
      )[0];

      throw new Error(
        detail
          ? `Model AI lokal belum siap: ${detail}`
          : health.status === "loading"
            ? "Model AI lokal sedang disiapkan. Tunggu sebentar lalu coba lagi."
            : "Backend analisis belum aktif. Jalankan server lokal terlebih dahulu."
      );
    }

    stream = await openCameraStream();

    cameraVideo.srcObject = stream;

    await cameraVideo.play();

    cameraVideo.classList.remove("hidden");
    trackingCanvas.classList.remove("hidden");
    videoPlaceholder.classList.add("hidden");

    cameraToggle.textContent = "Matikan kamera";

    $("#analysis-live-dot").classList.add("active");

    $("#analysis-status").textContent = sessionStarted
      ? "Analisis berlangsung di server lokal"
      : "AI siap — mulai latihan untuk mengukur";

    $("#analysis-badge").innerHTML =
      `<span></span> ${sessionStarted ? "AI AKTIF" : "AI SIAP"}`;

    lastInference = 0;
    backendFailureReported = false;

    animationFrame = window.requestAnimationFrame(analyzeFrame);

    if (sessionStarted && recordVideoEnabled && !recorder) {
      startRecording();
    }

  } catch (error) {
    stopCamera();

    $("#analysis-status").textContent = "Analisis belum aktif";

    showToast(
      error.name === "NotAllowedError"
        ? "Izin kamera ditolak. Aktifkan akses kamera di pengaturan browser."
        : error.name === "NotFoundError"
          ? "Kamera tidak ditemukan pada perangkat ini."
          : error.message ||
            "Kamera atau model AI gagal dimuat. Periksa server lokal."
    );

  } finally {
    cameraToggle.disabled = false;

    if (!stream) {
      cameraToggle.textContent = "Aktifkan kamera";
    }
  }
});

function analyzeFrame(timestamp) {
  if (
    !stream ||
    cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
    !cameraVideo.videoWidth
  ) {
    animationFrame = window.requestAnimationFrame(analyzeFrame);
    return;
  }

  if (
    backendAvailable &&
    !analysisRequestActive &&
    timestamp - lastInference >= 500
  ) {
    lastInference = timestamp;

    void sendFrameToLocalAnalysis();
  }

  if (stream) {
    animationFrame = window.requestAnimationFrame(analyzeFrame);
  }
}

async function sendFrameToLocalAnalysis() {
  if (
    analysisRequestActive ||
    !stream ||
    !backendAvailable
  ) {
    return;
  }

  analysisRequestActive = true;

  const controller = new AbortController();
  activeAnalysisController = controller;

  try {
    const width = Math.min(
      cameraVideo.videoWidth,
      640
    );

    const height = Math.round(
      cameraVideo.videoHeight *
      (width / cameraVideo.videoWidth)
    );

    frameCanvas.width = width;
    frameCanvas.height = height;

    frameContext.drawImage(
      cameraVideo,
      0,
      0,
      width,
      height
    );

    const frame = await new Promise((resolve) => {
      frameCanvas.toBlob(
        resolve,
        "image/jpeg",
        0.75
      );
    });

    if (!frame) {
      throw new Error(
        "Frame kamera tidak dapat disiapkan."
      );
    }

    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: {
        "Content-Type": "image/jpeg",
      },
      body: frame,
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorData = await response
        .json()
        .catch(() => null);

      throw new Error(
        errorData?.detail ||
        `Analisis lokal merespons ${response.status}.`
      );
    }

    const result = await response.json();

    if (!stream || controller.signal.aborted) {
      return;
    }

    const metrics = result.metrics;

    if (sessionStarted) {
      for (const key of [
        "gaze",
        "posture",
        "expression",
      ]) {
        if (Number.isFinite(metrics[key])) {
          samples[key].push(metrics[key]);
        }
      }

      const gesture = estimateGestures(result.hands);

      if (gesture !== null) {
        samples.gesture.push(gesture);
      }
    }

    drawTracking(result);
    updateLiveMetrics();

    $("#analysis-status").textContent = sessionStarted
      ? "Analisis berlangsung di server lokal"
      : "AI siap — mulai latihan untuk mengukur";

  } catch (error) {
    if (error.name === "AbortError") {
      return;
    }

    backendAvailable = false;

    $("#analysis-status").textContent = "Analisis lokal terputus";
    $("#analysis-badge").innerHTML = "<span></span> AI OFFLINE";

    $("#backend-indicator").dataset.status = "offline";
    $("#backend-label").textContent = "AI lokal offline";

    if (!backendFailureReported) {
      showToast(
        `Analisis kamera berhenti: ${error.message}`
      );

      backendFailureReported = true;
    }

  } finally {
    analysisRequestActive = false;

    if (activeAnalysisController === controller) {
      activeAnalysisController = null;
    }
  }
}

function estimateGestures(hands) {
  const wrists = (hands || [])
    .map((hand) => hand[0])
    .filter(Boolean);

  if (!wrists.length) {
    lastHandPosition = null;
    return null;
  }

  const center = wrists.reduce(
    (position, wrist) => ({
      x: position.x + wrist.x / wrists.length,
      y: position.y + wrist.y / wrists.length,
    }),
    { x: 0, y: 0 }
  );

  const motion = lastHandPosition
    ? Math.hypot(
        center.x - lastHandPosition.x,
        center.y - lastHandPosition.y
      )
    : 0;

  lastHandPosition = center;

  return Math.round(
    Math.min(100, 20 + motion * 1600)
  );
}

function drawTracking(result) {
  const width = result.width || cameraVideo.videoWidth;
  const height = result.height || cameraVideo.videoHeight;

  if (
    trackingCanvas.width !== width ||
    trackingCanvas.height !== height
  ) {
    trackingCanvas.width = width;
    trackingCanvas.height = height;
  }

  const canvasWidth = trackingCanvas.width;
  const canvasHeight = trackingCanvas.height;

  trackingContext.clearRect(
    0,
    0,
    canvasWidth,
    canvasHeight
  );

  trackingContext.lineWidth = Math.max(
    canvasWidth / 320,
    2
  );

  trackingContext.strokeStyle = "#a6ff65";
  trackingContext.fillStyle = "#a6ff65";

  const poseLines = [
    [11, 12],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
    [11, 23],
    [12, 24],
    [23, 24],
  ];

  const pose = result.posePoints || {};

  for (const [start, end] of poseLines) {
    if (!pose[start] || !pose[end]) continue;

    trackingContext.beginPath();

    trackingContext.moveTo(
      pose[start].x * canvasWidth,
      pose[start].y * canvasHeight
    );

    trackingContext.lineTo(
      pose[end].x * canvasWidth,
      pose[end].y * canvasHeight
    );

    trackingContext.stroke();
  }

  const handLines = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [17, 0],
  ];

  for (const hand of result.hands || []) {
    for (const [start, end] of handLines) {
      if (!hand[start] || !hand[end]) continue;

      trackingContext.beginPath();

      trackingContext.moveTo(
        hand[start].x * canvasWidth,
        hand[start].y * canvasHeight
      );

      trackingContext.lineTo(
        hand[end].x * canvasWidth,
        hand[end].y * canvasHeight
      );

      trackingContext.stroke();
    }

    for (const landmark of hand) {
      trackingContext.beginPath();

      trackingContext.arc(
        landmark.x * canvasWidth,
        landmark.y * canvasHeight,
        Math.max(canvasWidth / 240, 3),
        0,
        Math.PI * 2
      );

      trackingContext.fill();
    }
  }

  if (result.faceBox) {
    const {
      x,
      y,
      width: boxWidth,
      height: boxHeight,
    } = result.faceBox;

    trackingContext.strokeRect(
      x * canvasWidth,
      y * canvasHeight,
      boxWidth * canvasWidth,
      boxHeight * canvasHeight
    );
  }
}

function clearTracking() {
  trackingContext.clearRect(
    0,
    0,
    trackingCanvas.width,
    trackingCanvas.height
  );
}

/* ---------- Persiapan & sesi latihan ---------- */

setupForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const formData = new FormData(setupForm);

  currentTopic = formData.get("topic").trim();
  selectedDuration = Number(formData.get("duration"));
  recordVideoEnabled = $("#record-video").checked;

  if (!currentTopic) {
    $("#topic").setAttribute("aria-invalid", "true");
    $("#topic-error").classList.remove("hidden");
    $("#topic").focus();
    return;
  }

  $("#topic").setAttribute("aria-invalid", "false");
  $("#topic-error").classList.add("hidden");

  remainingSeconds = selectedDuration * 60;
  sessionStarted = false;

  resetSamples();

  $("#session-topic").textContent = currentTopic;

  $("#session-notes").textContent =
    formData.get("notes").trim() ||
    "Tidak ada catatan. Sampaikan presentasimu dengan gayamu sendiri.";

  $("#timer").textContent = formatTime(remainingSeconds);
  $("#timer-status").textContent = "Siap mulai";

  $("#analysis-status").textContent = stream
    ? "Analisis kamera siap"
    : "Aktifkan kamera untuk mulai analisis";

  recordToggle.classList.remove("hidden");
  finishSession.classList.add("hidden");

  navigate("kamera");
});

$("#topic").addEventListener("input", () => {
  $("#topic").setAttribute("aria-invalid", "false");
  $("#topic-error").classList.add("hidden");
});

$("#camera-back").addEventListener("click", () => {
  if (sessionStarted) {
    $("#abandon-dialog").showModal();
    return;
  }

  returnToSetup();
});

function returnToSetup() {
  window.clearInterval(timerInterval);
  timerInterval = null;

  sessionStarted = false;

  stopCamera();

  navigate("latihan", true);
}

const abandonDialog = $("#abandon-dialog");

$("#keep-session").addEventListener("click", () => {
  abandonDialog.close();
});

$("#discard-session").addEventListener("click", () => {
  abandonDialog.close();
  returnToSetup();
});

let teleprompterFontSize = 16;

$("#font-smaller").addEventListener("click", () => {
  teleprompterFontSize = Math.max(
    14,
    teleprompterFontSize - 2
  );

  $("#session-notes").style.fontSize =
    `${teleprompterFontSize}px`;
});

$("#font-larger").addEventListener("click", () => {
  teleprompterFontSize = Math.min(
    32,
    teleprompterFontSize + 2
  );

  $("#session-notes").style.fontSize =
    `${teleprompterFontSize}px`;
});

const teleprompterContent = $("#session-notes");
const teleprompterToggle = $("#teleprompter-toggle");

function setTeleprompterOpen(open) {
  teleprompterContent.classList.toggle(
    "hidden",
    !open
  );

  teleprompterToggle.setAttribute(
    "aria-expanded",
    String(open)
  );

  teleprompterToggle.textContent =
    open ? "Sembunyikan" : "Tampilkan";
}

setTeleprompterOpen(true);

teleprompterToggle.addEventListener("click", () => {
  setTeleprompterOpen(
    teleprompterContent.classList.contains("hidden")
  );
});

/* ---------- Rekam & simpan video latihan ---------- */

async function openCameraStream() {
  const video = recordVideoEnabled
    ? {
        facingMode: "user",
        width: { ideal: 1280 },
        height: { ideal: 720 },
      }
    : {
        facingMode: "user",
        width: { ideal: 640 },
        height: { ideal: 480 },
      };

  if (recordVideoEnabled) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video,
      });
    } catch {
      showToast(
        "Mikrofon tidak tersedia, video akan direkam tanpa suara."
      );
    }
  }

  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video,
  });
}

function pickRecordingType() {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];

  return candidates.find((type) =>
    window.MediaRecorder?.isTypeSupported?.(type)
  ) || "";
}

function startRecording() {
  if (!stream) {
    showToast("Aktifkan kamera terlebih dahulu.");
    return false;
  }

  if (!window.MediaRecorder) {
    showToast(
      "Browser ini belum mendukung perekaman video."
    );
    return false;
  }

  try {
    recordedChunks = [];

    const mimeType = pickRecordingType();

    const options = {
      videoBitsPerSecond: 2500000,
    };

    if (mimeType) {
      options.mimeType = mimeType;
    }

    recorder = new MediaRecorder(stream, options);

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        recordedChunks.push(event.data);
      }
    };

    recorder.onerror = (event) => {
      console.error(
        "Kesalahan perekaman video:",
        event.error
      );
    };

    recorder.start(1000);

    $("#rec-badge").classList.remove("hidden");

    return true;

  } catch (error) {
    console.error("Gagal memulai rekaman:", error);

    recorder = null;
    recordedChunks = [];

    showToast(
      "Rekaman gagal dimulai. Periksa dukungan browser dan kamera."
    );

    return false;
  }
}

function finalizeRecording() {
  $("#rec-badge").classList.add("hidden");

  return new Promise((resolve) => {
    if (!recorder || recorder.state === "inactive") {
      recorder = null;
      recordedChunks = [];
      resolve(null);
      return;
    }

    const activeRecorder = recorder;
    recorder = null;

    activeRecorder.onstop = () => {
      const blob = new Blob(recordedChunks, {
        type: activeRecorder.mimeType || "video/webm",
      });

      recordedChunks = [];

      resolve(blob.size > 0 ? blob : null);
    };

    activeRecorder.onerror = (event) => {
      console.error(
        "Gagal menyelesaikan rekaman:",
        event.error
      );

      recordedChunks = [];
      resolve(null);
    };

    try {
      if (activeRecorder.state === "recording") {
        activeRecorder.requestData();
        activeRecorder.stop();
      } else {
        recordedChunks = [];
        resolve(null);
      }
    } catch (error) {
      console.error(
        "Gagal menghentikan rekaman:",
        error
      );

      recordedChunks = [];
      resolve(null);
    }
  });
}

function cancelRecording() {
  $("#rec-badge").classList.add("hidden");

  if (recorder) {
    const activeRecorder = recorder;

    recorder = null;

    activeRecorder.ondataavailable = null;
    activeRecorder.onstop = null;
    activeRecorder.onerror = null;

    try {
      if (activeRecorder.state !== "inactive") {
        activeRecorder.stop();
      }
    } catch (error) {
      console.warn("Rekaman dibatalkan:", error);
    }
  }

  recordedChunks = [];
}

function setLastRecording(blob, session) {
  if (lastRecording?.url) {
    URL.revokeObjectURL(lastRecording.url);
  }

  lastRecording = null;

  if (blob && blob.size > 0) {
    const extension = blob.type.includes("mp4")
      ? "mp4"
      : "webm";

    lastRecording = {
      blob,
      url: URL.createObjectURL(blob),
      ext: extension,
      createdAt: session.createdAt,
      topic: session.topic,
      saved: false,
    };
  }

  renderRecording(session);
}

function renderRecording(session) {
  const card = $("#recording-card");
  const player = $("#rec-player");

  const matchesSession = Boolean(
    lastRecording &&
    session &&
    lastRecording.createdAt === session.createdAt
  );

  card.classList.toggle(
    "hidden",
    !matchesSession
  );

  if (!matchesSession) {
    player.pause();
    player.removeAttribute("src");
    player.load();
    return;
  }

  if (player.getAttribute("src") !== lastRecording.url) {
    player.src = lastRecording.url;
    player.load();
  }

  const size = (
    lastRecording.blob.size / 1048576
  ).toFixed(2);

  $("#rec-note").textContent =
    `${lastRecording.ext.toUpperCase()} · ${size} MB. ` +
    "Video tersimpan sementara di browser. Unduh agar tersimpan di perangkat.";
}

$("#rec-download").addEventListener("click", () => {
  if (!lastRecording?.blob?.size) {
    showToast("Tidak ada video yang dapat diunduh.");
    return;
  }

  const slug = lastRecording.topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "latihan";

  const date = new Date(lastRecording.createdAt)
    .toISOString()
    .slice(0, 10);

  const link = document.createElement("a");

  link.href = lastRecording.url;

  link.download =
    `speacoach-${slug}-${date}.${lastRecording.ext}`;

  document.body.appendChild(link);
  link.click();
  link.remove();

  lastRecording.saved = true;

  showToast("Video berhasil diunduh ke perangkat.");
});

/* ---------- Simpan hasil: JSON, CSV, PDF ---------- */

function downloadFile(name, content, type) {
  const blobUrl = URL.createObjectURL(
    new Blob([content], { type })
  );

  const link = document.createElement("a");

  link.href = blobUrl;
  link.download = name;

  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 1000);
}

function csvCell(value) {
  let text =
    value === null || value === undefined
      ? ""
      : String(value);

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

function exportSessions(format) {
  const sessions = readSessions();

  if (!sessions.length) {
    showToast(
      "Belum ada hasil latihan untuk disimpan."
    );
    return;
  }

  const stamp = new Date()
    .toISOString()
    .slice(0, 10);

  if (format === "json") {
    const exportData = {
      schema: "speacoach.sessions/v1",
      exportedAt: new Date().toISOString(),
      sessions,
    };

    downloadFile(
      "speacoach-sessions.json",
      JSON.stringify(exportData, null, 2),
      "application/json"
    );

    return;
  }

  if (format === "csv") {
    const header = [
      "Topik",
      "Tanggal",
      "Durasi (detik)",
      "Skor",
      "Kontak mata",
      "Postur",
      "Gestur",
      "Ekspresi",
    ];

    const rows = sessions.map((item) => [
      item.topic,
      new Date(item.createdAt).toLocaleString("id-ID"),
      item.duration,
      item.score,
      item.metrics?.gaze,
      item.metrics?.posture,
      item.metrics?.gesture,
      item.metrics?.expression,
    ]);

    const csv = [
      header,
      ...rows,
    ]
      .map((row) =>
        row.map(csvCell).join(",")
      )
      .join("\r\n");

    downloadFile(
      `speacoach-hasil-${stamp}.csv`,
      `\ufeff${csv}`,
      "text/csv;charset=utf-8"
    );

    return;
  }

    if (format === "pdf") {
    if (!window.jspdf?.jsPDF) {
      showToast(
        "Fitur PDF belum tersedia. Periksa koneksi internet lalu muat ulang."
      );
      return;
    }

    const { jsPDF } = window.jspdf;

    const doc = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: "a4",
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const margin = 17;
    const contentWidth = pageWidth - margin * 2;

    let y = 19;

    function ensureSpace(height = 10) {
      if (y + height > pageHeight - 17) {
        doc.addPage();
        y = 19;
      }
    }

    function addWrappedText(value, options = {}) {
      const fontSize = options.fontSize || 9;
      const indent = options.indent || 0;
      const width = options.width || contentWidth - indent;

      doc.setFontSize(fontSize);

      const lines = doc.splitTextToSize(
        String(value ?? "Belum tersedia"),
        width
      );

      const lineHeight = fontSize * 0.45;

      ensureSpace(lines.length * lineHeight + 3);

      doc.text(
        lines,
        margin + indent,
        y
      );

      y += lines.length * lineHeight + 2;
    }

    // Header laporan

    doc.setFillColor(225, 83, 48);

    doc.roundedRect(
      margin,
      y,
      contentWidth,
      27,
      3,
      3,
      "F"
    );

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);

    doc.text(
      "SpeaCoach",
      margin + 6,
      y + 11
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);

    doc.text(
      "Laporan Evaluasi Latihan Presentasi",
      margin + 6,
      y + 19
    );

    y += 36;

    doc.setTextColor(35, 35, 35);

    addWrappedText(
      `Tanggal ekspor: ${new Date().toLocaleString("id-ID")}`,
      { fontSize: 9 }
    );

    addWrappedText(
      `Jumlah sesi latihan: ${sessions.length}`,
      { fontSize: 10 }
    );

    y += 3;

    const metricLabels = [
      ["gaze", "Kontak mata"],
      ["posture", "Postur tubuh"],
      ["gesture", "Gestur tangan"],
      ["expression", "Ekspresi wajah"],
    ];

    sessions.forEach((session, index) => {
      ensureSpace(48);

      doc.setFillColor(250, 244, 236);
      doc.setDrawColor(225, 225, 225);

      doc.roundedRect(
        margin,
        y,
        contentWidth,
        9,
        2,
        2,
        "FD"
      );

      doc.setTextColor(190, 70, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);

      doc.text(
        `SESI ${index + 1}`,
        margin + 4,
        y + 6
      );

      y += 14;

      doc.setTextColor(35, 35, 35);
      doc.setFont("helvetica", "bold");

      addWrappedText(
        `Topik: ${session.topic}`,
        { fontSize: 10 }
      );

      doc.setFont("helvetica", "normal");

      addWrappedText(
        `Tanggal: ${new Date(session.createdAt).toLocaleString("id-ID")}`
      );

      addWrappedText(
        `Durasi: ${formatDuration(session.duration)}`
      );

      addWrappedText(
        `Skor keseluruhan: ${
          session.score === null ||
          session.score === undefined
            ? "Belum tersedia"
            : `${session.score}%`
        }`
      );

      doc.setFont("helvetica", "bold");

      addWrappedText(
        "Hasil indikator:",
        { fontSize: 9 }
      );

      doc.setFont("helvetica", "normal");

      metricLabels.forEach(([key, label]) => {
        const value = session.metrics?.[key];

        const result =
          value === null || value === undefined
            ? "Belum tersedia"
            : `${value}%`;

        addWrappedText(
          `${label}: ${result}`,
          {
            indent: 3,
            fontSize: 9,
          }
        );
      });

      y += 4;

      ensureSpace(5);

      doc.setDrawColor(225, 225, 225);

      doc.line(
        margin,
        y,
        pageWidth - margin,
        y
      );

      y += 7;
    });

    // Footer dan nomor halaman

    const totalPages = doc.internal.getNumberOfPages();

    for (let page = 1; page <= totalPages; page += 1) {
      doc.setPage(page);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(125, 125, 125);

      doc.text(
        "SpeaCoach | Laporan latihan presentasi",
        margin,
        pageHeight - 9
      );

      doc.text(
        `Halaman ${page} dari ${totalPages}`,
        pageWidth - margin,
        pageHeight - 9,
        { align: "right" }
      );
    }

    doc.save(
      `SpeaCoach-Laporan-${stamp}.pdf`
    );

    showToast(
      "Laporan PDF berhasil dibuat dan diunduh."
    );

    return;
  }
}

$("#export-sessions").addEventListener("click", () => {
  const menu = $("#export-menu");

  menu.classList.toggle("hidden");

  $("#export-sessions").setAttribute(
    "aria-expanded",
    String(!menu.classList.contains("hidden"))
  );
});

document.querySelectorAll("[data-export]").forEach((button) => {
  button.addEventListener("click", () => {
    exportSessions(button.dataset.export);

    $("#export-menu").classList.add("hidden");

    $("#export-sessions").setAttribute(
      "aria-expanded",
      "false"
    );
  });
});

/* ---------- Mulai latihan ---------- */

recordToggle.addEventListener("click", () => {
  // Pastikan kamera dan perekam siap sebelum sesi dimulai.

  if (recordVideoEnabled) {
    if (!stream) {
      showToast(
        "Aktifkan kamera terlebih dahulu untuk merekam video."
      );
      return;
    }

    if (!startRecording()) {
      showToast(
        "Perekaman tidak dapat dimulai. Periksa kamera dan browser."
      );
      return;
    }
  }

  sessionStarted = true;
  sessionStartedAt = Date.now();

  resetSamples();

  recordToggle.classList.add("hidden");
  finishSession.classList.remove("hidden");

  $("#timer-status").textContent = "Sedang latihan";

  $("#analysis-status").textContent = stream
    ? "Analisis berlangsung"
    : "Latihan berlangsung tanpa kamera";

  timerInterval = window.setInterval(() => {
    remainingSeconds -= 1;

    $("#timer").textContent = formatTime(
      Math.max(0, remainingSeconds)
    );

    if (remainingSeconds <= 0) {
      void completeSession();
    }
  }, 1000);
});

/* ---------- Animasi analisis ---------- */

function playAnalysis(done) {
  navigate("analisis");

  const steps = [
    ...document.querySelectorAll("#an-steps li"),
  ];

  let index = 0;

  const render = () => {
    steps.forEach((item, position) => {
      item.className =
        position < index
          ? "done"
          : position === index
            ? "cur"
            : "";
    });

    const percent = Math.min(
      100,
      index * 20
    );

    $("#an-fill").style.width = `${percent}%`;
    $("#an-pct").textContent = `${percent}%`;

    if (index >= steps.length) {
      window.setTimeout(done, 350);
      return;
    }

    index += 1;

    window.setTimeout(render, 450);
  };

  render();
}

/* ---------- Selesaikan sesi latihan ---------- */

async function completeSession() {
  if (!sessionStarted) return;

  window.clearInterval(timerInterval);
  timerInterval = null;

  sessionStarted = false;
  finishSession.disabled = true;

  const metrics = currentMetrics();

  const available = Object.values(metrics).filter(
    (value) => value !== null
  );

  const elapsedSeconds = Math.max(
    1,
    Math.floor(
      (Date.now() - sessionStartedAt) / 1000
    )
  );

  const session = {
    topic: currentTopic,

    duration: Math.min(
      selectedDuration * 60,
      elapsedSeconds
    ),

    score: available.length
      ? Math.round(
          available.reduce(
            (sum, value) => sum + value,
            0
          ) / available.length
        )
      : null,

    metrics,

    createdAt: new Date().toISOString(),
  };

  // Selesaikan rekaman terlebih dahulu sebelum kamera dimatikan.

  let recordingBlob = null;

  if (recordVideoEnabled && recorder) {
    recordingBlob = await finalizeRecording();
  }

  writeSession(session);

  setLastRecording(
    recordingBlob,
    session
  );

  // Kamera boleh dihentikan setelah data video diterima.

  stopCamera();

  const videoNote = recordVideoEnabled
    ? recordingBlob
      ? " Video siap diputar dan diunduh."
      : " Video tidak berhasil direkam."
    : "";

  playAnalysis(() => {
    navigate("laporan");

    showToast(
      (
        session.score === null
          ? "Latihan tersimpan. Nyalakan kamera untuk mendapat analisis."
          : "Latihan dan hasil analisis berhasil disimpan."
      ) + videoNote
    );

    finishSession.disabled = false;
  });
}

finishSession.addEventListener("click", () => {
  void completeSession();
});

window.addEventListener("beforeunload", (event) => {
  if (
    !sessionStarted &&
    !(lastRecording && !lastRecording.saved)
  ) {
    return;
  }

  event.preventDefault();
  event.returnValue = "";
});

window.addEventListener("pagehide", stopCamera);

/* ---------- Onboarding ---------- */

const ONBOARD_SLIDES = [
  {
    art: "🎥",
    bg: "#ffd9c9",
    title: "Kamera jadi pelatihmu",
    copy: "Berdiri, tatap lensa, dan mulai bicara. SpeaCoach menemanimu berlatih seolah audiensnya sudah duduk di depan.",
  },
  {
    art: "👁️",
    bg: "#cfe3ff",
    title: "Lihat apa yang dilihat audiens",
    copy: "Kontak mata, senyum, postur, dan gestur dibaca langsung saat kamu berbicara. Tanpa perlu minta teman menonton.",
  },
  {
    art: "📈",
    bg: "#c9f2dd",
    title: "Tahu persis apa yang diperbaiki",
    copy: "Setiap sesi ditutup dengan skor dan satu saran yang jelas, jadi latihan berikutnya lebih terarah.",
  },
  {
    art: "🔒",
    bg: "#fde7a8",
    title: "Videomu tetap milikmu",
    copy: "Analisis berjalan di perangkatmu dan tidak ada video yang diunggah. Kamu yang memutuskan: rekam lalu unduh, atau tidak sama sekali.",
  },
];

let onboardIndex = 0;

$("#ob-dots").replaceChildren(
  ...ONBOARD_SLIDES.map(() => document.createElement("i"))
);

function renderOnboard() {
  const slide = ONBOARD_SLIDES[onboardIndex];

  const last =
    onboardIndex === ONBOARD_SLIDES.length - 1;

  const art = $("#ob-art");

  art.textContent = slide.art;
  art.style.setProperty("--ob-bg", slide.bg);

  $("#ob-title").textContent = slide.title;
  $("#ob-copy").textContent = slide.copy;

  $("#ob-count").textContent =
    `${onboardIndex + 1} / ${ONBOARD_SLIDES.length}`;

  [...$("#ob-dots").children].forEach(
    (dot, position) => {
      dot.classList.toggle(
        "on",
        position === onboardIndex
      );
    }
  );

  $("#ob-next").textContent =
    last ? "Mulai latihan" : "Lanjut";

  $("#ob-back").classList.toggle(
    "ob-back-off",
    onboardIndex === 0
  );

  $("#ob-skip").classList.toggle(
    "hidden",
    last
  );

  for (const element of [
    art,
    $("#ob-title"),
    $("#ob-copy"),
  ]) {
    element.classList.remove("swap");

    void element.offsetWidth;

    element.classList.add("swap");
  }
}

function finishOnboarding() {
  try {
    localStorage.setItem(ONBOARD_KEY, "1");
  } catch {
    /* penyimpanan tidak tersedia */
  }

  navigate(
    currentUser ? "beranda" : "login"
  );
}

$("#ob-next").addEventListener("click", () => {
  if (onboardIndex < ONBOARD_SLIDES.length - 1) {
    onboardIndex += 1;
    renderOnboard();
  } else {
    finishOnboarding();
  }
});

$("#ob-back").addEventListener("click", () => {
  if (onboardIndex > 0) {
    onboardIndex -= 1;
    renderOnboard();
  }
});

$("#ob-skip").addEventListener(
  "click",
  finishOnboarding
);

/* Geser kiri/kanan di HP */

let swipeStartX = null;

$("#page-onboard").addEventListener(
  "touchstart",
  (event) => {
    swipeStartX = event.touches[0].clientX;
  },
  { passive: true }
);

$("#page-onboard").addEventListener(
  "touchend",
  (event) => {
    if (swipeStartX === null) return;

    const delta =
      event.changedTouches[0].clientX - swipeStartX;

    swipeStartX = null;

    if (Math.abs(delta) < 50) return;

    if (
      delta < 0 &&
      onboardIndex < ONBOARD_SLIDES.length - 1
    ) {
      $("#ob-next").click();
    } else if (delta > 0) {
      $("#ob-back").click();
    }
  },
  { passive: true }
);

/* ---------- Auth ---------- */

function setUser(user) {
  currentUser = user;

  STORAGE_KEY = `speacoach-sessions-v3-${user.id}`;

  $("#greeting").textContent = `Halo, ${user.name} 👋`;
  $("#menu-user").textContent = user.email;

  renderHistory();

  void syncHistory();
}

async function authRequest(path, payload, errorBox) {
  errorBox.classList.add("hidden");

  try {
    const response = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        typeof data.detail === "string"
          ? data.detail
          : "Data belum valid. Periksa kembali isian kamu."
      );
    }

    return data.user;

  } catch (error) {
    errorBox.textContent =
      error instanceof TypeError
        ? "Server tidak dapat dihubungi. Pastikan SpeaCoach sedang berjalan."
        : error.message;

    errorBox.classList.remove("hidden");

    return null;
  }
}

$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const user = await authRequest(
    "login",
    {
      email: $("#login-email").value,
      password: $("#login-pass").value,
    },
    $("#login-error")
  );

  if (!user) return;

  $("#login-form").reset();

  setUser(user);
  navigate("beranda");
});

$("#register-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const box = $("#reg-error");

  if ($("#reg-pass").value.length < 6) {
    box.textContent = "Kata sandi minimal 6 karakter.";
    box.classList.remove("hidden");
    return;
  }

  const user = await authRequest(
    "register",
    {
      name: $("#reg-name").value,
      email: $("#reg-email").value,
      password: $("#reg-pass").value,
    },
    box
  );

  if (!user) return;

  $("#register-form").reset();

  setUser(user);
  navigate("beranda");
});

$("#logout-btn").addEventListener("click", async () => {
  if (sessionStarted) {
    closeMenu();

    showToast(
      "Selesaikan latihan dulu sebelum keluar."
    );

    return;
  }

  try {
    await fetch("/api/auth/logout", {
      method: "POST",
    });
  } catch {
    /* tetap keluar di sisi browser */
  }

  window.location.reload();
});

/* ---------- Sinkronisasi riwayat dengan server ---------- */

const syncFlagKey = () =>
  `speacoach-synced-${currentUser?.id}`;

function sessionPayload(item) {
  const metrics = item.metrics || {};

  return {
    topic: String(item.topic).slice(0, 80),

    duration: Math.max(
      0,
      Math.round(item.duration || 0)
    ),

    score: item.score ?? null,

    metrics: {
      gaze: metrics.gaze ?? null,
      posture: metrics.posture ?? null,
      gesture: metrics.gesture ?? null,
      expression: metrics.expression ?? null,
    },

    createdAt: item.createdAt,
  };
}

async function pushSession(session) {
  try {
    const response = await fetch("/api/history", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(sessionPayload(session)),
    });

    if (!response.ok) {
      throw new Error("gagal");
    }

  } catch {
    // Tandai agar sesi lokal dapat diunggah ulang.
    try {
      localStorage.removeItem(syncFlagKey());
    } catch {
      /* abaikan */
    }
  }
}

async function syncHistory() {
  if (!currentUser) return;

  try {
    let migrated = false;

    try {
      migrated = Boolean(
        localStorage.getItem(syncFlagKey())
      );
    } catch {
      /* abaikan */
    }

    const local = readSessions().filter(
      (item) => item.topic && item.createdAt
    );

    if (!migrated && local.length) {
      const imported = await fetch(
        "/api/history/import",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sessions: local.map(sessionPayload),
          }),
        }
      );

      if (!imported.ok) return;
    }

    try {
      localStorage.setItem(syncFlagKey(), "1");
    } catch {
      /* abaikan */
    }

    const response = await fetch("/api/history", {
      cache: "no-store",
    });

    if (!response.ok) return;

    const data = await response.json();

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(
          (data.sessions || []).slice(-30)
        )
      );
    } catch {
      /* abaikan */
    }

    renderHistory();

    if (
      $("#page-profil").classList.contains("active")
    ) {
      renderProfile();
    }

  } catch {
    /* Server tidak terjangkau: gunakan cache lokal. */
  }
}

/* ---------- Profil ---------- */

function renderProfile() {
  if (!currentUser) return;

  const sessions = readSessions();

  const scored = sessions.filter(
    (item) => typeof item.score === "number"
  );

  const totalSeconds = sessions.reduce(
    (total, item) => total + (item.duration || 0),
    0
  );

  $("#profile-avatar").textContent =
    currentUser.name.trim().charAt(0).toUpperCase() || "?";

  $("#profile-name").textContent = currentUser.name;
  $("#profile-email").textContent = currentUser.email;

  $("#pf-name-input").value = currentUser.name;

  $("#pf-sessions").textContent =
    String(sessions.length);

  $("#pf-avg").textContent = scored.length
    ? `${Math.round(
        scored.reduce(
          (total, item) => total + item.score,
          0
        ) / scored.length
      )}%`
    : "—";

  $("#pf-minutes").textContent =
    String(Math.round(totalSeconds / 60));

  const list = $("#pf-history");

  list.replaceChildren();

  const recent = sessions.slice(-5).reverse();

  if (!recent.length) {
    const empty = document.createElement("li");

    empty.className = "empty";

    empty.textContent =
      "Belum ada latihan. Mulai sesi pertamamu lewat menu Latihan baru.";

    list.append(empty);

    return;
  }

  for (const item of recent) {
    const row = document.createElement("li");

    const main = document.createElement("div");

    main.className = "h-main";

    const topic = document.createElement("span");

    topic.className = "h-topic";
    topic.textContent = item.topic;

    const meta = document.createElement("span");

    meta.className = "h-meta";

    meta.textContent =
      `${new Date(item.createdAt).toLocaleDateString("id-ID", {
        dateStyle: "medium",
      })} · ${formatDuration(item.duration)}`;

    main.append(topic, meta);

    const score = document.createElement("span");

    score.className =
      item.score === null
        ? "h-score none"
        : "h-score";

    score.textContent =
      item.score === null
        ? "Tanpa kamera"
        : `${item.score}%`;

    row.append(main, score);

    list.append(row);
  }
}

$("#profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const box = $("#pf-error");

  const name = $("#pf-name-input").value.trim();

  if (!name) {
    box.textContent = "Nama tidak boleh kosong.";
    box.classList.remove("hidden");
    return;
  }

  const user = await authRequest(
    "profile",
    { name },
    box
  );

  if (!user) return;

  setUser(user);
  renderProfile();

  showToast("Nama berhasil diperbarui.");
});

let clearTimer = 0;

$("#clear-history").addEventListener("click", () => {
  const button = $("#clear-history");

  if (!button.classList.contains("confirm")) {
    button.classList.add("confirm");

    button.textContent =
      "Tekan lagi untuk menghapus semua";

    clearTimer = window.setTimeout(() => {
      button.classList.remove("confirm");

      button.textContent =
        "Hapus riwayat latihan";
    }, 4000);

    return;
  }

  window.clearTimeout(clearTimer);

  void clearAllHistory();
});

async function clearAllHistory() {
  try {
    const response = await fetch(
      "/api/history",
      { method: "DELETE" }
    );

    if (!response.ok) {
      throw new Error("gagal");
    }

  } catch {
    showToast(
      "Riwayat belum bisa dihapus dari server. Coba lagi sebentar."
    );

    return;
  }

  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* abaikan */
  }

  window.location.reload();
}

$("#profile-logout").addEventListener("click", () => {
  $("#logout-btn").click();
});

/* ---------- Boot: splash -> onboarding / login / beranda ---------- */

void refreshAnalysisBackend();

(async function boot() {
  const splash = $("#splash");

  const fetchMe = fetch("/api/auth/me", {
    cache: "no-store",
  })
    .then((response) => response.json())
    .then((data) => data.user || null)
    .catch(() => null);

  const [user] = await Promise.all([
    fetchMe,
    new Promise((resolve) => {
      window.setTimeout(resolve, 1600);
    }),
  ]);

  if (user) {
    setUser(user);
    navigate("beranda");

  } else {
    let seen = false;

    try {
      seen = Boolean(
        localStorage.getItem(ONBOARD_KEY)
      );
    } catch {
      /* abaikan */
    }

    renderOnboard();

    navigate(
      seen ? "login" : "onboard"
    );
  }

  splash.classList.add("hide");

  window.setTimeout(() => {
    splash.remove();
  }, 600);

})();