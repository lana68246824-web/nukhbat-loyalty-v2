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

let lang = localStorage.getItem("loyalty_lang") || "ar";
let stampsCount = 0;
let stream = null;
let scanning = false;
let rafId = null;
let detector = null;
let canvas = null;
let ctx = null;

const i18n = {
  ar: {
    dir: "rtl",
    langBtn: "English",
    title: "اطلب 4 مرات، والخامس علينا",
    status: (n) => `طلباتك الحالية: ${n} من ${REQUIRED_STAMPS}`,
    scan: "امسح QR الفاتورة بالكاميرا",
    upload: "إرفاق من المعرض",
    stop: "إيقاف الكاميرا",
    claim: "تسليم للكاشير",
    confirm: "تأكيد تسليم المكافأة وتصفير البطاقة؟",
    yes: "تأكيد",
    no: "إلغاء",
    note: "ملاحظة: تُحفظ بطاقتك لمدة 7 أيام فقط، وإذا لم يتم تسجيل طلب جديد خلالها يتم بدء بطاقة جديدة من الصفر.",
    camErr: "تعذر فتح الكاميرا. تأكد من فتح الرابط عبر HTTPS ومنح الإذن.",
    qrNotFound: "لم يتم العثور على QR واضح في الصورة. جرّب صورة أوضح أو امسح بالكاميرا.",
    resetOk: "تم تسليم المكافأة وتصفير البطاقة بنجاح.",
    stampOk: "تم تسجيل الفاتورة وإضافة ختم جديد.",
  },
  en: {
    dir: "ltr",
    langBtn: "العربية",
    title: "Order 4 times, 5th is on us",
    status: (n) => `Current orders: ${n} of ${REQUIRED_STAMPS}`,
    scan: "Scan Receipt QR",
    upload: "Upload from Gallery",
    stop: "Stop Camera",
    claim: "Hand to Cashier",
    confirm: "Confirm reward redemption and reset card?",
    yes: "Confirm",
    no: "Cancel",
    note: "Note: Your card is kept for 7 days only; no new order resets it to zero.",
    camErr: "Unable to open camera. Use HTTPS and allow camera permission.",
    qrNotFound: "No clear QR found in the image. Try a sharper photo or camera scan.",
    resetOk: "Reward redeemed and card reset.",
    stampOk: "Receipt recorded and stamp added.",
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

function applyLang() {
  const t = i18n[lang];
  document.documentElement.lang = lang;
  document.documentElement.dir = t.dir;
  els.langBtn.textContent = t.langBtn;
  els.title.textContent = t.title;
  els.scanBtn.textContent = t.scan;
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
    // الإبقاء على الحالة المحلية عند انقطاع الشبكة
  }
}

async function saveStampsToSupabase(nextCount) {
  saveLocalState(nextCount);
  if (!supabase) return;

  await supabase.from(TABLE_NAME).upsert(
    {
      card_id: cardId,
      stamps: nextCount,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "card_id" }
  );
}

async function resetCardInSupabase() {
  const now = new Date().toISOString();
  stampsCount = 0;
  saveLocalState(0, now);
  renderStamps();

  if (!supabase) return;

  await supabase.from(TABLE_NAME).upsert(
    {
      card_id: cardId,
      stamps: 0,
      redeemed_at: now,
      updated_at: now,
    },
    { onConflict: "card_id" }
  );
}

function stopCamera() {
  scanning = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  els.video.style.display = "none";
}

function ensureCanvas() {
  if (!canvas) {
    canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  }
}

async function decodeFromImageSource(source, width, height) {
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

  if (typeof window.jsQR === "function" && width > 0 && height > 0) {
    ensureCanvas();
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(source, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const result = window.jsQR(imgData.data, width, height, {
      inversionAttempts: "attemptBoth",
    });
    if (result && result.data) return result.data;
  }

  return null;
}

async function handleQrValue(rawValue) {
  if (!rawValue) return;
  stopCamera();
  const nextCount = Math.min(REQUIRED_STAMPS, stampsCount + 1);
  stampsCount = nextCount;
  renderStamps();
  await saveStampsToSupabase(nextCount);
  showMsg(i18n[lang].stampOk, "ok");
}

async function scanLoop() {
  if (!scanning) return;
  try {
    if (els.video.readyState === els.video.HAVE_ENOUGH_DATA) {
      const vw = els.video.videoWidth;
      const vh = els.video.videoHeight;
      const code = await decodeFromImageSource(els.video, vw, vh);
      if (code) {
        await handleQrValue(code);
        return;
      }
    }
  } catch {
    // تجاهل إطارات غير قابلة للقراءة
  }
  rafId = requestAnimationFrame(scanLoop);
}

async function startCamera() {
  hideMsg();
  stopCamera();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showMsg(i18n[lang].camErr, "err");
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });

    els.video.srcObject = stream;
    els.video.setAttribute("playsinline", "true");
    els.video.muted = true;
    els.video.style.display = "block";
    await els.video.play();

    scanning = true;
    scanLoop();
  } catch (err) {
    stopCamera();
    const reason = err?.name ? `${err.name}: ${err.message || ""}` : "";
    showMsg(`${i18n[lang].camErr}${reason ? `\n(${reason})` : ""}`, "err");
  }
}

els.langBtn.addEventListener("click", () => {
  lang = lang === "ar" ? "en" : "ar";
  localStorage.setItem("loyalty_lang", lang);
  applyLang();
});

els.scanBtn.addEventListener("click", startCamera);
els.stopBtn.addEventListener("click", stopCamera);

els.uploadBtn.addEventListener("click", () => {
  hideMsg();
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

    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));

    const code = await decodeFromImageSource(img, w, h);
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

applyLang();
loadCardFromSupabase();
