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
    orderLabel: (i) => `طلب ${i}`,
    status: (c) => `طلباتك الحالية: ${c} من 4`,
    reward: "الهدية: مفاجأة بعد 4 طلبات مؤهلة",
    scan: "امسح QR الفاتورة بالكاميرا",
    upload: "رفع صورة QR",
    stop: "إيقاف الكاميرا",
    note: "البطاقة بتروح عليك إذا ما طلبت خلال 7 أيام.",
    camUnsupported: "المتصفح لا يدعم الكاميرا المباشرة، استخدم زر رفع صورة QR.",
    camError: "تعذّر تشغيل الكاميرا: ",
    imgNoQr: "ما قدر يقرأ الكود من الصورة. جرّب تصوير المربع مستقيم بدون انحناء أو قصّه.",
    imgReadErr: "خطأ أثناء قراءة الصورة: ",
    imgOpenErr: "تعذّر فتح الصورة المختارة، جرّب صورة ثانية.",
    checking: "جاري التحقق من الفاتورة...",
    rejectDefault: "تعذّر قبول الفاتورة.",
    stampOk: "تم التحقق من الفاتورة وإضافة الختم."
  },
  en: {
    dir: "ltr",
    lang: "en",
    toggle: "عربي",
    brand: "Nukhbat Aldurrah",
    title: "Order 4 times, 5th is on us",
    orderLabel: (i) => `Order ${i}`,
    status: (c) => `Current orders: ${c} of 4`,
    reward: "Reward: Surprise after 4 qualifying orders",
    scan: "Scan invoice QR with camera",
    upload: "Upload QR image",
    stop: "Stop camera",
    note: "Your card resets if you don't order within 7 days.",
    camUnsupported: "Browser does not support live camera, use Upload QR image.",
    camError: "Could not start camera: ",
    imgNoQr: "Could not decode the QR from the image. Crop flat without curve and retry.",
    imgReadErr: "Error reading image: ",
    imgOpenErr: "Could not open selected image, try another one.",
    checking: "Verifying invoice...",
    rejectDefault: "Invoice could not be verified.",
    stampOk: "Invoice verified and stamp added."
  }
};

const stampsEl = document.getElementById("stamps");
const statusEl = document.getElementById("statusText");
const rewardEl = document.getElementById("rewardText");
const titleEl = document.getElementById("titleText");
const brandEl = document.getElementById("brandText");
const noteEl = document.getElementById("noteText");
const langBtn = document.getElementById("langBtn");
const videoEl = document.getElementById("camVideo");
const msgEl = document.getElementById("msg");
const scanBtn = document.getElementById("scanBtn");
const uploadBtn = document.getElementById("uploadBtn");
const qrFileEl = document.getElementById("qrFile");
const stopBtn = document.getElementById("stopBtn");

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const zxingReader = window.ZXing?.BrowserMultiFormatReader
  ? new window.ZXing.BrowserMultiFormatReader()
  : (window.ZXing?.BrowserQRCodeReader ? new window.ZXing.BrowserQRCodeReader() : null);

let stream = null, rafId = null, detector = null, locking = false, zxingBusy = false;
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
  let id = getCookie(CARD_COOKIE) || localStorage.getItem(CARD_COOKIE);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
  }
  setCookie(CARD_COOKIE, id, COOKIE_DAYS);
  localStorage.setItem(CARD_COOKIE, id);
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
  rewardEl.textContent = t.reward;
  scanBtn.textContent = t.scan;
  uploadBtn.textContent = t.upload;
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
    d.textContent = i <= currentStamps ? "✓" : t.orderLabel(i);
    stampsEl.appendChild(d);
  }
  const g = document.createElement("div");
  g.className = "stamp" + (currentStamps >= 4 ? " done" : "");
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
  zxingBusy = false;
}

async function sendQrToSupabase(qrText) {
  const t = I18N[currentLang];
  setMsg(t.checking, "ok");
  try {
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
    setCookie(STAMPS_COOKIE, String(data.stamps ?? 0), COOKIE_DAYS);
    render(data.stamps);
    setMsg(data.message || t.stampOk, "ok");
  } catch (e) {
    setMsg(t.rejectDefault + " (" + e.message + ")", "err");
  }
}

function drawScaledToCanvas(source, sx, sy, sw, sh, maxDim) {
  let w = sw, h = sh;
  if (Math.max(w, h) > maxDim) {
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  }
  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
  return { w, h };
}

function decodeJsQRFromCurrentCanvas() {
  if (typeof jsQR !== "function") return null;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" });
  return code?.data?.trim() || null;
}

async function decodeZxingFromCanvas() {
  if (!zxingReader || !zxingReader.decodeFromCanvas) return null;
  try {
    const res = await zxingReader.decodeFromCanvas(canvas);
    return res?.getText?.()?.trim() || null;
  } catch {
    return null;
  }
}

async function decodeImageElement(img) {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  if (!nw || !nh) return null;

  if (detector) {
    try {
      const codes = await detector.detect(img);
      const raw = codes[0]?.rawValue?.trim();
      if (raw) return raw;
    } catch {}
  }

  const crops = [
    [0, 0, nw, nh],
    [nw * 0.1, nh * 0.1, nw * 0.8, nh * 0.8],
    [nw * 0.2, nh * 0.2, nw * 0.6, nh * 0.6]
  ];

  for (const [sx, sy, sw, sh] of crops) {
    for (const dim of [1800, 1200, 900]) {
      drawScaledToCanvas(img, sx, sy, sw, sh, dim);
      const jsRaw = decodeJsQRFromCurrentCanvas();
      if (jsRaw) return jsRaw;
      const zxRaw = await decodeZxingFromCanvas();
      if (zxRaw) return zxRaw;
    }
  }

  if (zxingReader?.decodeFromImageElement) {
    try {
      const res = await zxingReader.decodeFromImageElement(img);
      const raw = res?.getText?.()?.trim();
      if (raw) return raw;
    } catch {}
  }

  return null;
}

async function scanLoop() {
  if (!stream || locking) return;
  try {
    if (videoEl.readyState >= 2) {
      let raw = null;
      if (detector) {
        try {
          const codes = await detector.detect(videoEl);
          raw = codes[0]?.rawValue?.trim() || null;
        } catch {}
      }
      if (!raw) {
        drawScaledToCanvas(videoEl, 0, 0, videoEl.videoWidth, videoEl.videoHeight, 1024);
        raw = decodeJsQRFromCurrentCanvas();
      }
      if (!raw && !zxingBusy) {
        zxingBusy = true;
        raw = await decodeZxingFromCanvas();
        zxingBusy = false;
      }
      if (raw) {
        locking = true;
        stopCamera();
        await sendQrToSupabase(raw);
        return;
      }
    }
  } catch {
    zxingBusy = false;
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
  if ("BarcodeDetector" in window) {
    try { detector = new BarcodeDetector({ formats: ["qr_code"] }); } catch { detector = null; }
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

uploadBtn.addEventListener("click", () => qrFileEl.click());

qrFileEl.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const t = I18N[currentLang];
  stopCamera();
  setMsg(t.checking, "ok");

  const img = new Image();
  img.onload = async () => {
    try {
      const raw = await decodeImageElement(img);
      URL.revokeObjectURL(img.src);
      qrFileEl.value = "";
      if (!raw) {
        setMsg(t.imgNoQr, "err");
        return;
      }
      await sendQrToSupabase(raw);
    } catch (err) {
      URL.revokeObjectURL(img.src);
      qrFileEl.value = "";
      setMsg(t.imgReadErr + err.message, "err");
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(img.src);
    qrFileEl.value = "";
    setMsg(t.imgOpenErr, "err");
  };
  img.src = URL.createObjectURL(file);
});

stopBtn.addEventListener("click", stopCamera);

getCardId();
const savedLang = getCookie(LANG_COOKIE);
const cachedStamps = Number(getCookie(STAMPS_COOKIE) || 0);
currentStamps = cachedStamps;
applyLang(savedLang === "en" ? "en" : "ar");
