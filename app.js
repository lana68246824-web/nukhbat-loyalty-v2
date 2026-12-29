import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ضع بيانات مشروعك في Supabase هنا
const SUPABASE_URL = "YOUR_SUPABASE_URL";
const SUPABASE_ANON_KEY = "YOUR_SUPABASE_ANON_KEY";
const TABLE_NAME = "loyalty_cards";

const REQUIRED_STAMPS = 4;
const EXPIRY_DAYS = 7;

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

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
    resetOk: "Reward redeemed and card reset.",
    stampOk: "Receipt recorded and stamp added.",
  },
};

function getCardId() {
  let id = localStorage.getItem("loyalty_card_id");
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

async function loadCardFromSupabase() {
  try {
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select("stamps, updated_at")
      .eq("card_id", cardId)
      .maybeSingle();

    if (error || !data) {
      stampsCount = 0;
      renderStamps();
      return;
    }

    const lastUpdate = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
    const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);

    if (diffDays > EXPIRY_DAYS) {
      await resetCardInSupabase();
      return;
    }

    stampsCount = Math.min(REQUIRED_STAMPS, Number(data.stamps || 0));
    renderStamps();
  } catch {
    renderStamps();
  }
}

async function saveStampsToSupabase(nextCount) {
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
  stampsCount = 0;
  renderStamps();
  await supabase.from(TABLE_NAME).upsert(
    {
      card_id: cardId,
      stamps: 0,
      redeemed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "card_id" }
  );
}

function stopCamera() {
  scanning = false;
  if (rafId) cancelAnimationFrame(rafId);
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  els.video.style.display = "none";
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
  if (!scanning || !detector) return;
  try {
    if (els.video.readyState === els.video.HAVE_ENOUGH_DATA) {
      const codes = await detector.detect(els.video);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        await handleQrValue(codes[0].rawValue);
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
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 640 },
        height: { ideal: 640 },
      },
      audio: false,
    });

    els.video.srcObject = stream;
    els.video.setAttribute("playsinline", "true");
    els.video.muted = true;
    els.video.style.display = "block";
    await els.video.play();

    if ("BarcodeDetector" in window) {
      detector = new BarcodeDetector({ formats: ["qr_code"] });
      scanning = true;
      scanLoop();
    }
  } catch {
    stopCamera();
    showMsg(i18n[lang].camErr, "err");
  }
}

els.langBtn.addEventListener("click", () => {
  lang = lang === "ar" ? "en" : "ar";
  localStorage.setItem("loyalty_lang", lang);
  applyLang();
});

els.scanBtn.addEventListener("click", startCamera);
els.stopBtn.addEventListener("click", stopCamera);

els.uploadBtn.addEventListener("click", () => els.fileInput.click());
els.fileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    if ("BarcodeDetector" in window) {
      const bitmap = await createImageBitmap(file);
      const imgDetector = new BarcodeDetector({ formats: ["qr_code"] });
      const codes = await imgDetector.detect(bitmap);
      if (codes?.length) {
        await handleQrValue(codes[0].rawValue);
        return;
      }
    }
    await handleQrValue(file.name);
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
