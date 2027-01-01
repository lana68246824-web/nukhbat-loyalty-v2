(() => {
  const SUPABASE_URL = "https://slgingliwqtomxyxzose.supabase.co";
  const SUPABASE_ANON_KEY = "sb_publishable_gra4itszypj8NfZ0bpRzkA_J1cuI_";
  const TABLE_NAME = "loyalty_cards";

  const REQUIRED_STAMPS = 4;
  const MIN_AMOUNT = 50;
  const EXPIRY_DAYS = 7;

  // حط هنا كلمة/رابط لازم يكون موجود في QR المطعم (مثال: "nokhbat" أو "INV-"). اتركه فارغاً لو تبي تختبر أي QR حالياً.
  const ALLOWED_QR_CONTAINS = "";

  // خلّه true فقط لو تبي البطاقة تشتغل محلياً بدون Supabase (ينصح بـ false مع RPC)
  const ALLOW_OFFLINE_STAMP = false;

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
  let supabaseClient = null;

  const i18n = {
    ar: {
      dir: "rtl",
      langBtn: "English",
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
      qrNotFound: "ما قدر يلتقط الرمز من الصورة. قرّب الكيو آر أو خذ لقطة أوضح.",
      resetOk: "تم تسليم المكافأة وتصفير البطاقة بنجاح.",
      resetNotReady: "البطاقة لم تكتمل بعد.",
      stampOk: "تم تسجيل الفاتورة وإضافة ختم جديد.",
      tooLow: (amt) => `عذراً، مبلغ الفاتورة (${amt}) أقل من الحد الأدنى (${MIN_AMOUNT}).`,
      alreadyUsed: "تم استخدام هذه الفاتورة من قبل.",
      invalidCode: "هذا الرمز لا يخص الفاتورة.",
      syncErr: "تعذر التحقق من الفاتورة الآن. حاول مرة أخرى.",
    },
    en: {
      dir: "ltr",
      langBtn: "اردو",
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
      qrNotFound: "Could not read QR from image. Try a clearer crop.",
      resetOk: "Reward redeemed and card reset.",
      resetNotReady: "Card is not completed yet.",
      stampOk: "Receipt recorded and stamp added.",
      tooLow: (amt) => `Sorry, amount (${amt}) is below the minimum (${MIN_AMOUNT}).`,
      alreadyUsed: "This receipt has already been used.",
      invalidCode: "This QR does not match the receipt.",
      syncErr: "Could not verify receipt right now. Try again.",
    },
    ur: {
      dir: "rtl",
      langBtn: "العربية",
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
      qrNotFound: "تصویر سے QR نہیں پڑھا جا سکا۔ واضح تصویر لیں۔",
      resetOk: "انعام مکمل اور کارڈ ری سیٹ ہو گیا۔",
      resetNotReady: "کارڈ ابھی مکمل نہیں ہوا۔",
      stampOk: "بل ریکارڈ ہو گیا اور اسٹیمپ شامل ہو گئی۔",
      tooLow: (amt) => `معذرت، رقم (${amt}) کم از کم حد (${MIN_AMOUNT}) سے کم ہے۔`,
      alreadyUsed: "یہ بل پہلے ہی استعمال ہو چکا ہے۔",
      invalidCode: "یہ QR بل کا نہیں ہے۔",
      syncErr: "ابھی بل کی تصدیق نہیں ہو سکی۔ دوبارہ کوشش کریں۔",
    },
  };

  function getCardId() {
    let id = localStorage.getItem("loyalty_card_id");
    if (!id) {
      id =
        window.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("loyalty_card_id", id);
    }
    return id;
  }

  const cardId = getCardId();

  async function sha256Hex(text) {
    const buf = new TextEncoder().encode(text.trim());
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function extractExplicitAmount(raw) {
    const m = raw.match(/(?:amt|total|amount|sar)\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i);
    if (!m) return null;
    const num = parseFloat(m[1]);
    return Number.isFinite(num) ? num : null;
  }

  function showMsg(text, type = "ok") {
    if (!els.msg) return;
    els.msg.textContent = text;
    els.msg.className = `msg ${type}`;
    els.msg.style.display = "block";
  }

  function hideMsg() {
    if (!els.msg) return;
    els.msg.style.display = "none";
  }

  function syncScanButtonLabel() {
    if (!els.scanBtn) return;
    const t = i18n[lang];
    if (cameraBusy) {
      els.scanBtn.textContent = t.starting;
    } else if (stream && scanning) {
      els.scanBtn.textContent = t.switchCam;
    } else {
      els.scanBtn.textContent = t.scan;
    }
  }

  function renderStamps() {
    const t = i18n[lang];
    if (els.status) els.status.textContent = t.status(stampsCount);

    els.stamps.forEach((el, idx) => {
      el.classList.remove("done");
      if (idx < REQUIRED_STAMPS) {
        if (idx < stampsCount) el.classList.add("done");
      } else if (stampsCount >= REQUIRED_STAMPS) {
        el.classList.add("done");
      }
    });

    if (els.claimBtn) {
      els.claimBtn.style.display = stampsCount >= REQUIRED_STAMPS ? "block" : "none";
    }
  }

  function applyLang() {
    const t = i18n[lang];
    document.documentElement.lang = lang;
    document.documentElement.dir = t.dir;
    if (els.title) els.title.remove();
    if (els.langBtn) els.langBtn.textContent = t.langBtn;
    syncScanButtonLabel();
    if (els.uploadBtn) els.uploadBtn.textContent = t.upload;
    if (els.stopBtn) els.stopBtn.textContent = t.stop;
    if (els.claimBtn) els.claimBtn.textContent = t.claim;
    if (els.confirmText) els.confirmText.textContent = t.confirm;
    if (els.confirmYes) els.confirmYes.textContent = t.yes;
    if (els.confirmNo) els.confirmNo.textContent = t.no;
    if (els.note) els.note.textContent = t.note;
    renderStamps();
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

  async function initSupabaseQuietly() {
    const valid =
      SUPABASE_URL.startsWith("https://") &&
      SUPABASE_ANON_KEY.length > 20 &&
      !SUPABASE_ANON_KEY.endsWith("_");
    if (!valid) return;

    try {
      const mod = await import("https://esm.sh/@supabase/supabase-js@2");
      supabaseClient = mod.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      await loadCardFromSupabase();
    } catch {
      supabaseClient = null;
    }
  }

  async function loadCardFromSupabase() {
    if (!supabaseClient) return;
    try {
      const { data, error } = await supabaseClient
        .from(TABLE_NAME)
        .select("stamps, updated_at")
        .eq("card_id", cardId)
        .maybeSingle();

      if (error || !data) return;

      const lastUpdate = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
      const diffDays = (Date.now() - lastUpdate) / (1000 * 60 * 60 * 24);

      if (diffDays > EXPIRY_DAYS) {
        stampsCount = 0;
        saveLocalState(0);
        renderStamps();
        return;
      }

      stampsCount = Math.min(REQUIRED_STAMPS, Number(data.stamps || 0));
      saveLocalState(stampsCount);
      renderStamps();
    } catch {
      // تجاهل بصمت
    }
  }

  async function claimRewardServerSide() {
    if (!supabaseClient) {
      if (!ALLOW_OFFLINE_STAMP) {
        showMsg(i18n[lang].syncErr, "err");
        return;
      }
      stampsCount = 0;
      saveLocalState(0, new Date().toISOString());
      renderStamps();
      showMsg(i18n[lang].resetOk, "ok");
      return;
    }

    try {
      const { data, error } = await supabaseClient.rpc("claim_loyalty_reward", {
        p_card_id: cardId,
        p_required_stamps: REQUIRED_STAMPS,
      });

      if (error || !data || data.ok !== true) {
        showMsg(i18n[lang].resetNotReady, "err");
        return;
      }

      stampsCount = 0;
      saveLocalState(0, new Date().toISOString());
      renderStamps();
      showMsg(i18n[lang].resetOk, "ok");
    } catch {
      showMsg(i18n[lang].syncErr, "err");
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

    if (els.video) {
      els.video.pause();
      els.video.srcObject = null;
      els.video.style.display = "none";
    }
    syncScanButtonLabel();
  }

  function ensureCanvas() {
    if (!canvas) {
      canvas = document.createElement("canvas");
      ctx = canvas.getContext("2d", { willReadFrequently: true });
    }
  }

  async function tryBarcodeDetector(source) {
    if (!("BarcodeDetector" in window)) return null;
    try {
      if (!detector) detector = new BarcodeDetector({ formats: ["qr_code"] });
      const codes = await detector.detect(source);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return String(codes[0].rawValue).trim();
      }
    } catch {
      // تجاهل
    }
    return null;
  }

  function tryJsQrScaled(source, srcW, srcH, maxSide) {
    if (typeof window.jsQR !== "function" || srcW <= 0 || srcH <= 0) return null;
    ensureCanvas();
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(source, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const res = window.jsQR(imgData.data, w, h, {
      inversionAttempts: "attemptBoth",
    });
    return res && res.data ? String(res.data).trim() : null;
  }

  async function decodeVideoFrame(video) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw <= 0 || vh <= 0) return null;

    const nativeCode = await tryBarcodeDetector(video);
    if (nativeCode) return nativeCode;

    ensureCanvas();
    const size = Math.min(vw, vh);
    const sx = Math.floor((vw - size) / 2);
    const sy = Math.floor((vh - size) / 2);
    const target = Math.min(size, 720);

    canvas.width = target;
    canvas.height = target;
    ctx.drawImage(video, sx, sy, size, size, 0, 0, target, target);

    const imgData = ctx.getImageData(0, 0, target, target);
    const res = window.jsQR(imgData.data, target, target, {
      inversionAttempts: "attemptBoth",
    });
    return res && res.data ? String(res.data).trim() : null;
  }

  async function decodeUploadedImage(img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (iw <= 0 || ih <= 0) return null;

    const nativeCode = await tryBarcodeDetector(img);
    if (nativeCode) return nativeCode;

    for (const maxSide of [1600, 1024, 640]) {
      const code = tryJsQrScaled(img, iw, ih, maxSide);
      if (code) return code;
    }
    return null;
  }

  async function handleQrValue(rawValue) {
    if (!rawValue) return;
    const now = Date.now();
    if (now - lastDecodedAt < 1200) return;
    lastDecodedAt = now;

    stopCamera();
    const cleaned = String(rawValue).trim();

    if (ALLOWED_QR_CONTAINS) {
      if (!cleaned.toLowerCase().includes(ALLOWED_QR_CONTAINS.toLowerCase())) {
        showMsg(i18n[lang].invalidCode, "err");
        return;
      }
    }

    const explicitAmount = extractExplicitAmount(cleaned);
    if (explicitAmount !== null && explicitAmount < MIN_AMOUNT) {
      showMsg(i18n[lang].tooLow(explicitAmount), "err");
      return;
    }

    const invoiceHash = await sha256Hex(cleaned);

    if (!supabaseClient) {
      if (!ALLOW_OFFLINE_STAMP) {
        showMsg(i18n[lang].syncErr, "err");
        return;
      }
      const nextCount = Math.min(REQUIRED_STAMPS, stampsCount + 1);
      stampsCount = nextCount;
      saveLocalState(nextCount);
      renderStamps();
      showMsg(i18n[lang].stampOk, "ok");
      return;
    }

    try {
      const { data, error } = await supabaseClient.rpc("redeem_invoice_stamp", {
        p_card_id: cardId,
        p_invoice_hash: invoiceHash,
        p_amount: explicitAmount ?? MIN_AMOUNT,
        p_min_amount: MIN_AMOUNT,
        p_required_stamps: REQUIRED_STAMPS,
        p_expiry_days: EXPIRY_DAYS,
      });

      if (error || !data) {
        showMsg(i18n[lang].syncErr, "err");
        return;
      }

      if (data.reason === "duplicate") {
        showMsg(i18n[lang].alreadyUsed, "err");
        return;
      }

      if (data.reason === "low_amount") {
        showMsg(i18n[lang].tooLow(explicitAmount ?? 0), "err");
        return;
      }

      if (data.ok !== true) {
        showMsg(i18n[lang].syncErr, "err");
        return;
      }

      stampsCount = Math.min(REQUIRED_STAMPS, Number(data.stamps || stampsCount + 1));
      saveLocalState(stampsCount);
      renderStamps();
      showMsg(i18n[lang].stampOk, "ok");
    } catch {
      showMsg(i18n[lang].syncErr, "err");
    }
  }

  function scheduleNextScan() {
    if (!scanning) return;
    scanTimer = setTimeout(async () => {
      if (!scanning || !els.video) return;
      try {
        if (els.video.readyState >= 2) {
          const code = await decodeVideoFrame(els.video);
          if (code) {
            await handleQrValue(code);
            return;
          }
        }
      } catch {
        // تجاهل بصمت
      }
      scheduleNextScan();
    }, 180);
  }

  async function tryGetStream(facing) {
    const candidates = [
      {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 1280 },
        },
        audio: false,
      },
      { video: { facingMode: { ideal: facing } }, audio: false },
      { video: true, audio: false },
    ];

    for (const constraints of candidates) {
      try {
        const s = await navigator.mediaDevices.getUserMedia(constraints);
        if (s) return s;
      } catch {
        // تجاهل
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

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !els.video) {
      cameraBusy = false;
      syncScanButtonLabel();
      showMsg(i18n[lang].camSoft, "ok");
      if (els.fileInput) els.fileInput.click();
      return;
    }

    const nextStream = await tryGetStream(preferredFacing);
    if (!nextStream) {
      cameraBusy = false;
      syncScanButtonLabel();
      showMsg(i18n[lang].camSoft, "ok");
      if (els.fileInput) els.fileInput.click();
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
      // تجاهل
    }

    scanning = true;
    cameraBusy = false;
    syncScanButtonLabel();
    scheduleNextScan();
  }

  if (els.langBtn) {
    els.langBtn.addEventListener("click", () => {
      const idx = LANG_ORDER.indexOf(lang);
      lang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
      localStorage.setItem("loyalty_lang", lang);
      applyLang();
    });
  }

  if (els.scanBtn) {
    els.scanBtn.addEventListener("click", () => {
      if (cameraBusy) return;
      startCamera(Boolean(stream));
    });
  }

  if (els.stopBtn) {
    els.stopBtn.addEventListener("click", () => {
      hideMsg();
      stopCamera();
    });
  }

  if (els.uploadBtn) {
    els.uploadBtn.addEventListener("click", () => {
      hideMsg();
      stopCamera();
      if (els.fileInput) els.fileInput.click();
    });
  }

  if (els.fileInput) {
    els.fileInput.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;

      try {
        const img = new Image();
        const url = URL.createObjectURL(file);
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = url;
        });

        const code = await decodeUploadedImage(img);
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
  }

  if (els.claimBtn) {
    els.claimBtn.addEventListener("click", () => {
      if (els.confirmModal) els.confirmModal.style.display = "flex";
    });
  }

  if (els.confirmNo) {
    els.confirmNo.addEventListener("click", () => {
      if (els.confirmModal) els.confirmModal.style.display = "none";
    });
  }

  if (els.confirmYes) {
    els.confirmYes.addEventListener("click", async () => {
      if (els.confirmModal) els.confirmModal.style.display = "none";
      await claimRewardServerSide();
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopCamera();
  });

  stampsCount = loadLocalState();
  applyLang();
  initSupabaseQuietly();
})();
