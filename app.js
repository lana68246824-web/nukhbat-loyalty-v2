import { readBarcodesFromImageData } from "https://cdn.jsdelivr.net/npm/zxing-wasm@2/dist/es/reader/index.js";

const VERIFY_ENDPOINT = "https://slgingliwqtomxyxzose.supabase.co/functions/v1/verify-invoice";
const SUPABASE_ANON_KEY = "sb_publishable_gra4IEszypj8NfZ0bpRzkA_J1cuIf4i";

const CARD_COOKIE = "nokhbat_card_id";
const STAMPS_COOKIE = "nokhbat_stamps_cache";
const LANG_COOKIE = "nokhbat_lang";
const COOKIE_DAYS = 7;

const I18N = {
  ar: {
    dir: "rtl",
    lang: "ar",
    toggle: "English",
    brand: "مطعم نخبة الدرة",
    title: "اطلب 4 مرات، والخامس علينا",
    status: (c) => `طلباتك الحالية: ${c} من 4`,
    scan: "امسح QR الفاتورة بالكاميرا",
    gallery: "إرفاق من المعرض",
    stop: "إيقاف الكاميرا",
    note: "ملاحظة: تُحفظ بطاقتك لمدة 7 أيام فقط، وإذا لم يتم تسجيل طلب جديد خلالها يتم بدء بطاقة جديدة من الصفر.",
    camUnsupported: "المتصفح لا يدعم الكاميرا أو قراءة QR مباشرة.",
    camError: "تعذّر تشغيل الكاميرا: ",
    imgReading: "جاري قراءة الصورة...",
    imgNotFound: "لم يتم العثور على QR واضح في الصورة. جرّب قص الصورة على الكود فقط.",
    rejectDefault: "تعذّر قبول الفاتورة.",
    stampOk: "تم التحقق من الفاتورة وإضافة الختم."
  },
  en: {
    dir: "ltr",
    lang: "en",
    toggle: "عربي",
    brand: "Nukhbat Aldurrah",
    title: "Order 4 times, 5th is on us",
    status: (c) => `Current orders: ${c} of 4`,
    scan: "Scan invoice QR with camera",
    gallery: "Pick from Gallery",
    stop: "Stop camera",
    note: "Note: Your card is kept for 7 days only; if no new order is recorded within that time, a new card starts from scratch.",
    camUnsupported: "Browser does not support live camera or QR detection.",
    camError: "Could not start camera: ",
    imgReading: "Scanning image...",
    imgNotFound: "No clear QR found in this image. Try cropping closer to the QR.",
    rejectDefault: "Invoice could not be verified.",
    stampOk: "Invoice verified and stamp added."
  }
};

const stampsEl = document.getElementById("stamps");
const statusEl = document.getElementById("statusText");
const titleEl = document.getElementById("titleText");
const brandEl = document.getElementById("brandText");
const noteEl = document.getElementById("noteText");
const langBtn = document.getElementById("langBtn");
const videoEl = document.getElementById("camVideo");
const msgEl = document.getElementById("msg");
const scanBtn = document.getElementById("scanBtn");
const galleryBtn = document.getElementById("galleryBtn");
const galleryInput = document.getElementById("galleryInput");
const stopBtn = document.getElementById("stopBtn");

const frameCanvas = document.createElement("canvas");
const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });

let stream = null, rafId = null, detector = null, locking = false, frameCount = 0;
let currentStamps = 0;
let currentLang = "ar";

function setCookie(name, value, days) {
  const maxAge = days * 24 * 60 * 60;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

function getCookie(name) {
  const match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

function getCardId() {
  let id = getCookie(CARD_COOKIE);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
    setCookie(CARD_COOKIE, id, COOKIE_DAYS);
    setCookie(STAMPS_COOKIE, "0", COOKIE_DAYS);
  } else {
    setCookie(CARD_COOKIE, id, COOKIE_DAYS);
  }
  return id;
}

function applyLang(lang) {
  currentLang = lang === "en" ? "en" : "ar";
  const t = I18N[currentLang];
  document.documentElement.lang = t.lang;
  document.documentElement.dir = t.dir;
  langBtn.textContent = t.toggle;
  brandEl.textContent = t.brand;
  titleEl.textContent = t.title;
  scanBtn.textContent = t.scan;
  galleryBtn.textContent = t.gallery;
  stopBtn.textContent = t.stop;
  noteEl.textContent = t.note;
  setCookie(LANG_COOKIE, currentLang, COOKIE_DAYS);
  render(currentStamps);
}

function setMsg(text, type) {
  msgEl.textContent = text;
  msgEl.className = "msg " + type;
  msgEl.style.display = "block";
}

function render(count = 0) {
  currentStamps = Math.max(0, Math.min(4, Number(count) || 0));
  const t = I18N[currentLang];
  stampsEl.innerHTML = "";
  for (let i = 1; i <= 4; i++) {
    const d = document.createElement("div");
    d.className = "stamp" + (i <= currentStamps ? " done" : "");
    d.textContent = i <= currentStamps ? "✓" : "50";
    stampsEl.appendChild(d);
  }
  const g = document.createElement("div");
  g.className = "stamp gift" + (currentStamps >= 4 ? " done" : "");
  g.textContent = "🎁";
  stampsEl.appendChild(g);
  statusEl.textContent = t.status(currentStamps);
}

function stopCamera() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  videoEl.style.display = "none";
  locking = false;
}

async function sendQrToSupabase(qrText) {
  const t = I18N[currentLang];
  const res = await fetch(VERIFY_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
    },
    body: JSON.stringify({ card_id: getCardId(), qr_text: qrText })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    setMsg(data.reason || t.rejectDefault, "err");
    return;
  }
  setCookie(CARD_COOKIE, getCardId(), COOKIE_DAYS);
  setCookie(STAMPS_COOKIE, String(data.stamps ?? 0), COOKIE_DAYS);
  render(data.stamps);
  setMsg(data.message || t.stampOk, "ok");
}

async function tryDecodeCanvas(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  try {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const results = await readBarcodesFromImageData(imageData, {
      formats: ["QRCode"],
      tryHarder: true,
      tryRotate: true,
      tryInvert: true
    });
    const text = results?.[0]?.text?.trim();
    if (text) return text;
  } catch {}

  if (detector) {
    try {
      const codes = await detector.detect(canvas);
      const raw = codes?.[0]?.rawValue?.trim();
      if (raw) return raw;
    } catch {}
  }
  return null;
}

async function detectQrFromVideo() {
  if (videoEl.readyState < 2 || !frameCtx) return null;
  const vw = videoEl.videoWidth;
  const vh = videoEl.videoHeight;
  if (!vw || !vh) return null;

  frameCount++;
  const isCropFrame = frameCount % 2 === 0;
  const sx = isCropFrame ? Math.round(vw * 0.15) : 0;
  const sy = isCropFrame ? Math.round(vh * 0.15) : 0;
  const sw = isCropFrame ? Math.round(vw * 0.7) : vw;
  const sh = isCropFrame ? Math.round(vh * 0.7) : vh;

  const scale = Math.min(1, 1400 / Math.max(sw, sh));
  frameCanvas.width = Math.round(sw * scale);
  frameCanvas.height = Math.round(sh * scale);

  frameCtx.filter = frameCount % 3 === 0 ? "contrast(1.6) grayscale(1)" : "none";
  frameCtx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, frameCanvas.width, frameCanvas.height);
  frameCtx.filter = "none";

  return await tryDecodeCanvas(frameCanvas);
}

async function scanImageFile(file) {
  const t = I18N[currentLang];
  stopCamera();
  setMsg(t.imgReading, "ok");

  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = async () => {
    URL.revokeObjectURL(url);
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    frameCanvas.width = Math.round(img.width * scale);
    frameCanvas.height = Math.round(img.height * scale);

    frameCtx.filter = "none";
    frameCtx.drawImage(img, 0, 0, frameCanvas.width, frameCanvas.height);
    let text = await tryDecodeCanvas(frameCanvas);

    if (!text) {
      frameCtx.filter = "contrast(1.8) grayscale(1)";
      frameCtx.drawImage(img, 0, 0, frameCanvas.width, frameCanvas.height);
      frameCtx.filter = "none";
      text = await tryDecodeCanvas(frameCanvas);
    }

    if (text) {
      await sendQrToSupabase(text);
    } else {
      setMsg(t.imgNotFound, "err");
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    setMsg(t.imgNotFound, "err");
  };
  img.src = url;
}

async function scanLoop() {
  if (!stream || locking) return;
  const raw = await detectQrFromVideo();
  if (raw) {
    locking = true;
    stopCamera();
    await sendQrToSupabase(raw);
    return;
  }
  rafId = requestAnimationFrame(scanLoop);
}

langBtn.addEventListener("click", () => {
  applyLang(currentLang === "ar" ? "en" : "ar");
});

scanBtn.addEventListener("click", async () => {
  const t = I18N[currentLang];
  msgEl.style.display = "none";
  stopCamera();

  if (!navigator.mediaDevices?.getUserMedia) {
    setMsg(t.camUnsupported, "err");
    return;
  }

  if (!detector && "BarcodeDetector" in window) {
    detector = new BarcodeDetector({ formats: ["qr_code"] });
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });
    videoEl.srcObject = stream;
    videoEl.style.display = "block";
    await videoEl.play();
    rafId = requestAnimationFrame(scanLoop);
  } catch (e) {
    setMsg(t.camError + e.message, "err");
  }
});

galleryBtn.addEventListener("click", () => {
  galleryInput.value = "";
  galleryInput.click();
});

galleryInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) scanImageFile(file);
});

stopBtn.addEventListener("click", stopCamera);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

const activeCardId = getCardId();
const savedLang = getCookie(LANG_COOKIE);
const cachedStamps = activeCardId ? Number(getCookie(STAMPS_COOKIE) || 0) : 0;
currentStamps = cachedStamps;
applyLang(savedLang === "en" ? "en" : "ar");
