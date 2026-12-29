import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://slgingliwqtomxyxzose.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_gra4itszypj8NfZ0bpRzkA_J1cuI_";
const TABLE_NAME = "loyalty_cards";

const REQUIRED_STAMPS = 4;
const EXPIRY_DAYS = 7;

const hasSupabaseConfig =
  SUPABASE_URL.startsWith("https://") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.endsWith("_");

const supabase = hasSupabaseConfig
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const els = {
  langBtn: document.getElementById("lang-btn"),
  title: document.getElementById("title"),
  stamps: Array.from(document.querySelectorAll(".stamp")),
  status: document.getElementById("status"),
  video: document.getElementById("video"),
  msg: document.getElementById("msg"),
  scanBtn: document.getElementById("scan-btn"),
  uploadBtn: document.getElementById("upload-btn"),
  stopBtn: document.getElementById("stop-btn"),
  claimBtn: document.getElementById("claim-btn"),
  fileInput: document.getElementById("file-input"),
  note: document.getElementById("note"),
  confirmModal: document.getElementById("confirm-modal"),
  confirmText: document.getElementById("confirm-text"),
  confirmYes: document.getElementById("confirm-yes"),
  confirmNo: document.getElementById("confirm-no"),
};

const LANG_ORDER = ["ar", "en", "ur"];
let lang = localStorage.getItem("loyalty_lang") || "ar";
if (!LANG_ORDER.includes(lang)) lang = "ar";

let stampsCount = 0;
let stream = null;
let scanning = false;
let scanTimer = null;
let detector = null;
let canvas = null;
let ctx = null;
let cameraBusy = false;
let preferredFacing = "environment";
let lastDecodedAt = 0;

const i18n = {
  ar: {
    dir: "rtl",
    langBtn: "English",
    title: "اطلب 4 مرات، والخامس علينا",
    status: (n) => `طلباتك الحالية: ${n} من ${REQUIRED_STAMPS}`,
    scan: "امسح QR الفاتورة بالكاميرا",
    starting: "جاري تشغيل الكاميرا...",
    switchCam: "تبديل الكاميرا (جاري المسح)",
    upload: "إرفاق من المعرض",
    stop: "إيقاف الكاميرا",
    claim: "تسليم للكاشير",
    confirm: "تأكيد تسليم المكافأة وتصفير البطاقة؟",
    yes: "تأكيد",
    no: "إلغاء",
    note: "ملاحظة: تُحفظ بطاقتك لمدة 7 أيام فقط، وإذا لم يتم تسجيل طلب جديد خلالها يتم بدء بطاقة جديدة من الصفر.",
    camSoft: "تم فتح المعرض لإرفاق صورة الفاتورة.",
    qrNotFound: "جرّب صورة أوضح أو امسح بالكاميرا.",
    resetOk: "تم تسليم المكافأة وتصفير البطاقة بنجاح.",
    stampOk: "تم تسجيل الفاتورة وإضافة ختم جديد.",
  },
  en: {
    dir: "ltr",
    langBtn: "اردو",
    title: "Order 4 times, 5th is on us",
    status: (n) => `Current orders: ${n} of ${REQUIRED_STAMPS}`,
    scan: "Scan Receipt QR",
    starting: "Starting camera...",
    switchCam: "Switch Camera (Scanning)",
    upload: "Upload from Gallery",
    stop: "Stop Camera",
    claim: "Hand to Cashier",
    confirm: "Confirm reward redemption and reset card?",
    yes: "Confirm",
    no: "Cancel",
    note: "Note: Your card is kept for 7 days only; no new order resets it to zero.",
    camSoft: "Gallery opened to attach the receipt photo.",
    qrNotFound: "Try a clearer photo or camera scan.",
    resetOk: "Reward redeemed and card reset.",
    stampOk: "Receipt recorded and stamp added.",
  },
  ur: {
    dir: "rtl",
    langBtn: "العربية",
    title: "4 بار آرڈر کریں، 5واں ہماری طرف سے",
    status: (n) => `موجودہ آرڈرز: ${n} از ${REQUIRED_STAMPS}`,
    scan: "کیمرے سے بل کا QR اسکین کریں",
    starting: "کیمرہ شروع ہو رہا ہے...",
    switchCam: "کیمرہ تبدیل کریں (اسکین جاری)",
    upload: "گیلری سے تصویر منسلک کریں",
    stop: "کیمرہ بند کریں",
    claim: "کیشئر کو دیں",
    confirm: "انعام کی تصدیق اور کارڈ ری سیٹ کریں؟",
    yes: "تصدیق",
    no: "منسوخ",
    note: "نوٹ: آپ کا کارڈ صرف 7 دن محفوظ رہتا ہے؛ نیا آرڈر نہ ہو تو صفر سے شروع ہوتا ہے۔",
    camSoft: "بل کی تصویر کے لیے گیلری کھولی گئی ہے۔",
    qrNotFound: "زیادہ واضح تصویر آزمائیں یا کیمرے سے اسکین کریں۔",
    resetOk: "انعام مکمل اور کارڈ ری سیٹ ہو گیا۔",
    stampOk: "بل ریکارڈ ہو گیا اور اسٹیمپ شامل ہو گئی۔",
  },
};

function getCardId() {
  let id = localStorage.getItem("loyalty_card_id");
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem("loyalty_card_id", id);
  }
  return id;
}

const cardId = getCardId();

function showMsg(text, type = "ok") {
  els.msg.textContent = text;
  els.msg.className = `msg ${type}`;
  els.msg.style.display = "block";
}

function hideMsg() {
  els.msg.style.display = "none";
}

function syncScanButtonLabel() {
  const t = i18n[lang];
  if (cameraBusy) {
    els.scanBtn.textContent = t.starting;
  } else if (stream && scanning) {
    els.scanBtn.textContent = t.switchCam;
  } else {
    els.scanBtn.textContent = t.scan;
  }
}

function applyLang() {
  const t = i18n[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = t.dir;
  els.langBtn.textContent = t.langBtn;
  els.title.textContent = t.title;
  syncScanButtonLabel();
  els.uploadBtn.textContent = t.upload;
  els.stopBtn.textContent = t.stop;
  els.claimBtn.textContent = t.claim;
  els.confirmText.textContent = t.confirm;
  els.confirmYes.textContent = t.yes;
  els.confirmNo.textContent = t.no;
  els.note.textContent = t.note;
  renderStamps();
}

function renderStamps() {
  const t = i18n[lang];
  els.status.textContent = t.status(stampsCount);

  els.stamps.forEach((el, idx) => {
    el.classList.remove("done");
    if (idx < REQUIRED_STAMPS) {
      if (idx < stampsCount) el.classList.add("done");
    } else if (stampsCount >= REQUIRED_STAMPS) {
      el.classList.add("done");
    }
  });

  els.claimBtn.style.display = stampsCount >= REQUIRED_STAMPS ? "block" : "none";
}

function saveLocalState(count, redeemedAt = null) {
  localStorage.setItem(
    `loyalty_state_${cardId}`,
    JSON.stringify({
      stamps: count,
      updated_at: new Date().toISOString(),
      redeemed_at: redeemedAt,
    })
  );
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(`loyalty_state_${cardId}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const lastUpdate = parsed.updated_at ? new Date(parsed.updated_at).getTime() : Date.now();
    const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);
    if (diffDays > EXPIRY_DAYS) {
      saveLocalState(0);
      return 0;
    }
    return Math.min(REQUIRED_STAMPS, Number(parsed.stamps || 0));
  } catch {
    return 0;
  }
}

async function loadCardFromSupabase() {
  stampsCount = loadLocalState();
  renderStamps();

  if (!supabase) return;

  try {
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select("stamps, updated_at")
      .eq("card_id", cardId)
      .maybeSingle();

    if (error || !data) return;

    const lastUpdate = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
    const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);

    if (diffDays > EXPIRY_DAYS) {
      await resetCardInSupabase();
      return;
    }

    stampsCount = Math.min(REQUIRED_STAMPS, Number(data.stamps || 0));
    saveLocalState(stampsCount);
    renderStamps();
  } catch {
    // الإبقاء على الحالة المحلية بصمت
  }
}

async function saveStampsToSupabase(nextCount) {
  saveLocalState(nextCount);
  if (!supabase) return;

  try {
    await supabase.from(TABLE_NAME).upsert(
      {
        card_id: cardId,
        stamps: nextCount,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "card_id" }
    );
  } catch {
    // تجاهل أخطاء الشبكة بصمت
  }
}

async function resetCardInSupabase() {
  const now = new Date().toISOString();
  stampsCount = 0;
  saveLocalState(0, now);
  renderStamps();

  if (!supabase) return;

  try {
    await supabase.from(TABLE_NAME).upsert(
      {
        card_id: cardId,
        stamps: 0,
        redeemed_at: now,
        updated_at: now,
      },
      { onConflict: "card_id" }
    );
  } catch {
    // تجاهل أخطاء الشبكة بصمت
  }
}

function stopCamera() {
  scanning = false;
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }

  if (stream) {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // تجاهل
      }
    });
    stream = null;
  }

  els.video.pause();
  els.video.srcObject = null;
  els.video.style.display = "none";
  syncScanButtonLabel();
}

function ensureCanvas() {
  if (!canvas) {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  }
}

function decodeWithJsQR(source, srcW, srcH, maxSide = 640) {
  if (typeof window.jsQR !== "function" || srcW <= 0 || srcH <= 0) return null;
  ensureCanvas();
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(source, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const result = window.jsQR(imgData.data, w, h, {
    inversionAttempts: "attemptBoth",
  });
  return result && result.data ? result.data : null;
}

async function decodeFromImageSource(source, width, height, maxSide = 640) {
  if ("BarcodeDetector" in window) {
    try {
      if (!detector) detector = new BarcodeDetector({ formats: ["qr_code"] });
      const codes = await detector.detect(source);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return codes[0].rawValue;
      }
    } catch {
      // الانتقال إلى jsQR
    }
  }
  return decodeWithJsQR(source, width, height, maxSide);
}

async function handleQrValue(rawValue) {
  if (!rawValue) return;
  const now = Date.now();
  if (now - lastDecodedAt < 1200) return;
  lastDecodedAt = now;

  stopCamera();
  const nextCount = Math.min(REQUIRED_STAMPS, stampsCount + 1);
  stampsCount = nextCount;
  renderStamps();
  await saveStampsToSupabase(nextCount);
  showMsg(i18n[lang].stampOk, "ok");
}

function scheduleNextScan() {
  if (!scanning) return;
  scanTimer = setTimeout(async () => {
    if (!scanning) return;
    try {
      if (els.video.readyState >= 2) {
        const vw = els.video.videoWidth;
        const vh = els.video.videoHeight;
        const code = await decodeFromImageSource(els.video, vw, vh, 512);
        if (code) {
          await handleQrValue(code);
          return;
        }
      }
    } catch {
      // تجاهل إطارات غير قابلة للقراءة بصمت
    }
    scheduleNextScan();
  }, 180);
}

async function tryGetStream(facing) {
  const candidates = [
    { video: { facingMode: { ideal: facing } }, audio: false },
    { video: { facingMode: facing }, audio: false },
    { video: true, audio: false },
  ];

  for (const constraints of candidates) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(constraints);
      if (s) return s;
    } catch {
      // تجربة البديل التالي بصمت
    }
  }
  return null;
}

async function startCamera(toggleFacing = false) {
  if (cameraBusy) return;
  cameraBusy = true;
  syncScanButtonLabel();
  hideMsg();

  const wasOpen = Boolean(stream);
  stopCamera();

  if (toggleFacing && wasOpen) {
    preferredFacing = preferredFacing === "environment" ? "user" : "environment";
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraBusy = false;
    syncScanButtonLabel();
    showMsg(i18n[lang].camSoft, "ok");
    els.fileInput.click();
    return;
  }

  const nextStream = await tryGetStream(preferredFacing);
  if (!nextStream) {
    cameraBusy = false;
    syncScanButtonLabel();
    showMsg(i18n[lang].camSoft, "ok");
    els.fileInput.click();
    return;
  }

  stream = nextStream;
  els.video.srcObject = stream;
  els.video.setAttribute("playsinline", "true");
  els.video.setAttribute("webkit-playsinline", "true");
  els.video.muted = true;
  els.video.style.display = "block";

  try {
    await els.video.play();
  } catch {
    // بعض المتصفحات تبدأ البث تلقائياً بعد الإسناد
  }

  scanning = true;
  cameraBusy = false;
  syncScanButtonLabel();
  scheduleNextScan();
}

els.langBtn.addEventListener("click", () => {
  const idx = LANG_ORDER.indexOf(lang);
  lang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
  localStorage.setItem("loyalty_lang", lang);
  applyLang();
});

els.scanBtn.addEventListener("click", () => {
  if (cameraBusy) return;
  startCamera(Boolean(stream));
});

els.stopBtn.addEventListener("click", () => {
  hideMsg();
  stopCamera();
});

els.uploadBtn.addEventListener("click", () => {
  hideMsg();
  stopCamera();
  els.fileInput.click();
});

els.fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const img = new Image();
    const url = URL.createObjectURL(file);
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });

    const code = await decodeFromImageSource(img, img.width || 1, img.height || 1, 1024);
    URL.revokeObjectURL(url);

    if (!code) {
      showMsg(i18n[lang].qrNotFound, "err");
      return;
    }

    await handleQrValue(code);
  } catch {
    showMsg(i18n[lang].qrNotFound, "err");
  } finally {
    els.fileInput.value = "";
  }
});

els.claimBtn.addEventListener("click", () => {
  els.confirmModal.style.display = "flex";
});

els.confirmNo.addEventListener("click", () => {
  els.confirmModal.style.display = "none";
});

els.confirmYes.addEventListener("click", async () => {
  els.confirmModal.style.display = "none";
  await resetCardInSupabase();
  showMsg(i18n[lang].resetOk, "ok");
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopCamera();
});

applyLang();
loadCardFromSupabase();
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://slgingliwqtomxyxzose.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_gra4itszypj8NfZ0bpRzkA_J1cuI_";
const TABLE_NAME = "loyalty_cards";

const REQUIRED_STAMPS = 4;
const EXPIRY_DAYS = 7;

const hasSupabaseConfig =
  SUPABASE_URL.startsWith("https://") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.endsWith("_");

const supabase = hasSupabaseConfig
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const els = {
  langBtn: document.getElementById("lang-btn"),
  title: document.getElementById("title"),
  stamps: Array.from(document.querySelectorAll(".stamp")),
  status: document.getElementById("status"),
  video: document.getElementById("video"),
  msg: document.getElementById("msg"),
  scanBtn: document.getElementById("scan-btn"),
  uploadBtn: document.getElementById("upload-btn"),
  stopBtn: document.getElementById("stop-btn"),
  claimBtn: document.getElementById("claim-btn"),
  fileInput: document.getElementById("file-input"),
  note: document.getElementById("note"),
  confirmModal: document.getElementById("confirm-modal"),
  confirmText: document.getElementById("confirm-text"),
  confirmYes: document.getElementById("confirm-yes"),
  confirmNo: document.getElementById("confirm-no"),
};

const LANG_ORDER = ["ar", "en", "ur"];
let lang = localStorage.getItem("loyalty_lang") || "ar";
if (!LANG_ORDER.includes(lang)) lang = "ar";

let stampsCount = 0;
let stream = null;
let scanning = false;
let scanTimer = null;
let detector = null;
let canvas = null;
let ctx = null;
let cameraBusy = false;
let preferredFacing = "environment";
let lastDecodedAt = 0;

const i18n = {
  ar: {
    dir: "rtl",
    langBtn: "English",
    title: "اطلب 4 مرات، والخامس علينا",
    status: (n) => `طلباتك الحالية: ${n} من ${REQUIRED_STAMPS}`,
    scan: "امسح QR الفاتورة بالكاميرا",
    starting: "جاري تشغيل الكاميرا...",
    switchCam: "تبديل الكاميرا (جاري المسح)",
    upload: "إرفاق من المعرض",
    stop: "إيقاف الكاميرا",
    claim: "تسليم للكاشير",
    confirm: "تأكيد تسليم المكافأة وتصفير البطاقة؟",
    yes: "تأكيد",
    no: "إلغاء",
    note: "ملاحظة: تُحفظ بطاقتك لمدة 7 أيام فقط، وإذا لم يتم تسجيل طلب جديد خلالها يتم بدء بطاقة جديدة من الصفر.",
    camSoft: "تم فتح المعرض لإرفاق صورة الفاتورة.",
    qrNotFound: "جرّب صورة أوضح أو امسح بالكاميرا.",
    resetOk: "تم تسليم المكافأة وتصفير البطاقة بنجاح.",
    stampOk: "تم تسجيل الفاتورة وإضافة ختم جديد.",
  },
  en: {
    dir: "ltr",
    langBtn: "اردو",
    title: "Order 4 times, 5th is on us",
    status: (n) => `Current orders: ${n} of ${REQUIRED_STAMPS}`,
    scan: "Scan Receipt QR",
    starting: "Starting camera...",
    switchCam: "Switch Camera (Scanning)",
    upload: "Upload from Gallery",
    stop: "Stop Camera",
    claim: "Hand to Cashier",
    confirm: "Confirm reward redemption and reset card?",
    yes: "Confirm",
    no: "Cancel",
    note: "Note: Your card is kept for 7 days only; no new order resets it to zero.",
    camSoft: "Gallery opened to attach the receipt photo.",
    qrNotFound: "Try a clearer photo or camera scan.",
    resetOk: "Reward redeemed and card reset.",
    stampOk: "Receipt recorded and stamp added.",
  },
  ur: {
    dir: "rtl",
    langBtn: "العربية",
    title: "4 بار آرڈر کریں، 5واں ہماری طرف سے",
    status: (n) => `موجودہ آرڈرز: ${n} از ${REQUIRED_STAMPS}`,
    scan: "کیمرے سے بل کا QR اسکین کریں",
    starting: "کیمرہ شروع ہو رہا ہے...",
    switchCam: "کیمرہ تبدیل کریں (اسکین جاری)",
    upload: "گیلری سے تصویر منسلک کریں",
    stop: "کیمرہ بند کریں",
    claim: "کیشئر کو دیں",
    confirm: "انعام کی تصدیق اور کارڈ ری سیٹ کریں؟",
    yes: "تصدیق",
    no: "منسوخ",
    note: "نوٹ: آپ کا کارڈ صرف 7 دن محفوظ رہتا ہے؛ نیا آرڈر نہ ہو تو صفر سے شروع ہوتا ہے۔",
    camSoft: "بل کی تصویر کے لیے گیلری کھولی گئی ہے۔",
    qrNotFound: "زیادہ واضح تصویر آزمائیں یا کیمرے سے اسکین کریں۔",
    resetOk: "انعام مکمل اور کارڈ ری سیٹ ہو گیا۔",
    stampOk: "بل ریکارڈ ہو گیا اور اسٹیمپ شامل ہو گئی۔",
  },
};

function getCardId() {
  let id = localStorage.getItem("loyalty_card_id");
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem("loyalty_card_id", id);
  }
  return id;
}

const cardId = getCardId();

function showMsg(text, type = "ok") {
  els.msg.textContent = text;
  els.msg.className = `msg ${type}`;
  els.msg.style.display = "block";
}

function hideMsg() {
  els.msg.style.display = "none";
}

function syncScanButtonLabel() {
  const t = i18n[lang];
  if (cameraBusy) {
    els.scanBtn.textContent = t.starting;
  } else if (stream && scanning) {
    els.scanBtn.textContent = t.switchCam;
  } else {
    els.scanBtn.textContent = t.scan;
  }
}

function applyLang() {
  const t = i18n[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = t.dir;
  els.langBtn.textContent = t.langBtn;
  els.title.textContent = t.title;
  syncScanButtonLabel();
  els.uploadBtn.textContent = t.upload;
  els.stopBtn.textContent = t.stop;
  els.claimBtn.textContent = t.claim;
  els.confirmText.textContent = t.confirm;
  els.confirmYes.textContent = t.yes;
  els.confirmNo.textContent = t.no;
  els.note.textContent = t.note;
  renderStamps();
}

function renderStamps() {
  const t = i18n[lang];
  els.status.textContent = t.status(stampsCount);

  els.stamps.forEach((el, idx) => {
    el.classList.remove("done");
    if (idx < REQUIRED_STAMPS) {
      if (idx < stampsCount) el.classList.add("done");
    } else if (stampsCount >= REQUIRED_STAMPS) {
      el.classList.add("done");
    }
  });

  els.claimBtn.style.display = stampsCount >= REQUIRED_STAMPS ? "block" : "none";
}

function saveLocalState(count, redeemedAt = null) {
  localStorage.setItem(
    `loyalty_state_${cardId}`,
    JSON.stringify({
      stamps: count,
      updated_at: new Date().toISOString(),
      redeemed_at: redeemedAt,
    })
  );
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(`loyalty_state_${cardId}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    const lastUpdate = parsed.updated_at ? new Date(parsed.updated_at).getTime() : Date.now();
    const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);
    if (diffDays > EXPIRY_DAYS) {
      saveLocalState(0);
      return 0;
    }
    return Math.min(REQUIRED_STAMPS, Number(parsed.stamps || 0));
  } catch {
    return 0;
  }
}

async function loadCardFromSupabase() {
  stampsCount = loadLocalState();
  renderStamps();

  if (!supabase) return;

  try {
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select("stamps, updated_at")
      .eq("card_id", cardId)
      .maybeSingle();

    if (error || !data) return;

    const lastUpdate = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
    const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);

    if (diffDays > EXPIRY_DAYS) {
      await resetCardInSupabase();
      return;
    }

    stampsCount = Math.min(REQUIRED_STAMPS, Number(data.stamps || 0));
    saveLocalState(stampsCount);
    renderStamps();
  } catch {
    // الإبقاء على الحالة المحلية بصمت
  }
}

async function saveStampsToSupabase(nextCount) {
  saveLocalState(nextCount);
  if (!supabase) return;

  try {
    await supabase.from(TABLE_NAME).upsert(
      {
        card_id: cardId,
        stamps: nextCount,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "card_id" }
    );
  } catch {
    // تجاهل أخطاء الشبكة بصمت
  }
}

async function resetCardInSupabase() {
  const now = new Date().toISOString();
  stampsCount = 0;
  saveLocalState(0, now);
  renderStamps();

  if (!supabase) return;

  try {
    await supabase.from(TABLE_NAME).upsert(
      {
        card_id: cardId,
        stamps: 0,
        redeemed_at: now,
        updated_at: now,
      },
      { onConflict: "card_id" }
    );
  } catch {
    // تجاهل أخطاء الشبكة بصمت
  }
}

function stopCamera() {
  scanning = false;
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }

  if (stream) {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // تجاهل
      }
    });
    stream = null;
  }

  els.video.pause();
  els.video.srcObject = null;
  els.video.style.display = "none";
  syncScanButtonLabel();
}

function ensureCanvas() {
  if (!canvas) {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  }
}

function decodeWithJsQR(source, srcW, srcH, maxSide = 640) {
  if (typeof window.jsQR !== "function" || srcW <= 0 || srcH <= 0) return null;
  ensureCanvas();
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(source, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const result = window.jsQR(imgData.data, w, h, {
    inversionAttempts: "attemptBoth",
  });
  return result && result.data ? result.data : null;
}

async function decodeFromImageSource(source, width, height, maxSide = 640) {
  if ("BarcodeDetector" in window) {
    try {
      if (!detector) detector = new BarcodeDetector({ formats: ["qr_code"] });
      const codes = await detector.detect(source);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return codes[0].rawValue;
      }
    } catch {
      // الانتقال إلى jsQR
    }
  }
  return decodeWithJsQR(source, width, height, maxSide);
}

async function handleQrValue(rawValue) {
  if (!rawValue) return;
  const now = Date.now();
  if (now - lastDecodedAt < 1200) return;
  lastDecodedAt = now;

  stopCamera();
  const nextCount = Math.min(REQUIRED_STAMPS, stampsCount + 1);
  stampsCount = nextCount;
  renderStamps();
  await saveStampsToSupabase(nextCount);
  showMsg(i18n[lang].stampOk, "ok");
}

function scheduleNextScan() {
  if (!scanning) return;
  scanTimer = setTimeout(async () => {
    if (!scanning) return;
    try {
      if (els.video.readyState >= 2) {
        const vw = els.video.videoWidth;
        const vh = els.video.videoHeight;
        const code = await decodeFromImageSource(els.video, vw, vh, 512);
        if (code) {
          await handleQrValue(code);
          return;
        }
      }
    } catch {
      // تجاهل إطارات غير قابلة للقراءة بصمت
    }
    scheduleNextScan();
  }, 180);
}

async function tryGetStream(facing) {
  const candidates = [
    { video: { facingMode: { ideal: facing } }, audio: false },
    { video: { facingMode: facing }, audio: false },
    { video: true, audio: false },
  ];

  for (const constraints of candidates) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(constraints);
      if (s) return s;
    } catch {
      // تجربة البديل التالي بصمت
    }
  }
  return null;
}

async function startCamera(toggleFacing = false) {
  if (cameraBusy) return;
  cameraBusy = true;
  syncScanButtonLabel();
  hideMsg();

  const wasOpen = Boolean(stream);
  stopCamera();

  if (toggleFacing && wasOpen) {
    preferredFacing = preferredFacing === "environment" ? "user" : "environment";
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraBusy = false;
    syncScanButtonLabel();
    showMsg(i18n[lang].camSoft, "ok");
    els.fileInput.click();
    return;
  }

  const nextStream = await tryGetStream(preferredFacing);
  if (!nextStream) {
    cameraBusy = false;
    syncScanButtonLabel();
    showMsg(i18n[lang].camSoft, "ok");
    els.fileInput.click();
    return;
  }

  stream = nextStream;
  els.video.srcObject = stream;
  els.video.setAttribute("playsinline", "true");
  els.video.setAttribute("webkit-playsinline", "true");
  els.video.muted = true;
  els.video.style.display = "block";

  try {
    await els.video.play();
  } catch {
    // بعض المتصفحات تبدأ البث تلقائياً بعد الإسناد
  }

  scanning = true;
  cameraBusy = false;
  syncScanButtonLabel();
  scheduleNextScan();
}

els.langBtn.addEventListener("click", () => {
  const idx = LANG_ORDER.indexOf(lang);
  lang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
  localStorage.setItem("loyalty_lang", lang);
  applyLang();
});

els.scanBtn.addEventListener("click", () => {
  if (cameraBusy) return;
  startCamera(Boolean(stream));
});

els.stopBtn.addEventListener("click", () => {
  hideMsg();
  stopCamera();
});

els.uploadBtn.addEventListener("click", () => {
  hideMsg();
  stopCamera();
  els.fileInput.click();
});

els.fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  try {
    const img = new Image();
    const url = URL.createObjectURL(file);
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });

    const code = await decodeFromImageSource(img, img.width || 1, img.height || 1, 1024);
    URL.revokeObjectURL(url);

    if (!code) {
      showMsg(i18n[lang].qrNotFound, "err");
      return;
    }

    await handleQrValue(code);
  } catch {
    showMsg(i18n[lang].qrNotFound, "err");
  } finally {
    els.fileInput.value = "";
  }
});

els.claimBtn.addEventListener("click", () => {
  els.confirmModal.style.display = "flex";
});

els.confirmNo.addEventListener("click", () => {
  els.confirmModal.style.display = "none";
});

els.confirmYes.addEventListener("click", async () => {
  els.confirmModal.style.display = "none";
  await resetCardInSupabase();
  showMsg(i18n[lang].resetOk, "ok");
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopCamera();
});

applyLang();
loadCardFromSupabase();
