const CONFIG = {
  MOCK: false,            // false = قراءة حقيقية للـ QR
  MIN_TOTAL: 25,          // الحد الأدنى لكل فاتورة بالريال
  GIFT_VALUE: 40,         // قيمة الهدية بالريال
  EXPECTED_VAT: '301065475800003', // الرقم الضريبي لمطعم نخبة الدرة
  REQUIRE_TODAY: true,    // يجب أن يطابق تاريخ الفاتورة تاريخ اليوم (بتوقيت السعودية)
  TIMEZONE: 'Asia/Riyadh',
  SUPABASE_URL: 'https://slgingliwqtomxyxzose.supabase.co',
  SUPABASE_KEY: 'sb_publishable_gra4IEszypj8NfZ0bpRzkA_J1cuIf4i',
  AI_OCR_FN: ''           // معطل: القراءة تتم محلياً عبر QR
};

const COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const IDLE_RESET_MS = 1000 * 60 * 60 * 24 * 7;

const Store = {
  get(k) {
    try { const v = localStorage.getItem(k); if (v) return v; } catch {}
    const m = document.cookie.match('(?:^|; )' + k + '=([^;]*)');
    return m ? decodeURIComponent(m[1]) : null;
  },
  set(k, v) {
    try { localStorage.setItem(k, v); } catch {}
    document.cookie = `${k}=${encodeURIComponent(v)};max-age=${COOKIE_MAX_AGE};path=/;SameSite=Lax`;
  }
};

function todayYMD() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: CONFIG.TIMEZONE || 'Asia/Riyadh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find(p => p.type === 'year')?.value;
    const m = parts.find(p => p.type === 'month')?.value;
    const d = parts.find(p => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {}
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const fingerprint = r => r.fp || `${r.date}_${r.time}_${r.order}`;

const LocalDB = {
  read() {
    try { return JSON.parse(localStorage.getItem('db')) || { cards: {}, used: {}, lastSeen: {} }; }
    catch { return { cards: {}, used: {}, lastSeen: {} }; }
  },
  write(d) { try { localStorage.setItem('db', JSON.stringify(d)); } catch {} },
  async getCard(id) {
    const d = this.read();
    d.lastSeen = d.lastSeen || {};
    const last = d.lastSeen[id] || 0;
    if (last && Date.now() - last > IDLE_RESET_MS) {
      d.cards[id] = 0;
      delete d.lastSeen[id];
      this.write(d);
    }
    return d.cards[id] || 0;
  },
  async addReceipt(id, r, min) {
    if (CONFIG.REQUIRE_TODAY && r.date !== todayYMD()) throw Error('NOT_TODAY');
    const d = this.read(), n = await this.getCard(id), fp = fingerprint(r);
    if (d.used[fp]) throw Error('DUPLICATE');
    if (r.total < min) throw Error('MIN');
    if (n >= 4) throw Error('FULL');
    d.used[fp] = id;
    d.cards[id] = n + 1;
    d.lastSeen = d.lastSeen || {};
    d.lastSeen[id] = Date.now();
    this.write(d);
    return n + 1;
  },
  async redeem(id, pin) {
    if (pin !== '1234') throw Error('PIN');
    const d = this.read();
    if ((d.cards[id] || 0) < 4) throw Error('NOT_FULL');
    d.cards[id] = 0;
    if (d.lastSeen) delete d.lastSeen[id];
    this.write(d);
  }
};

async function rpc(fn, body) {
  const res = await fetch(`${CONFIG.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: CONFIG.SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await res.text(), data = text ? JSON.parse(text) : null;
  if (!res.ok) throw Error(data?.code === '23505' ? 'DUPLICATE' : data?.message);
  return data;
}
const RemoteDB = {
  getCard: id => rpc('get_card', { p_card: id }),
  async addReceipt(id, r, min) {
    // 1) التحقق أولاً من أن تاريخ الفاتورة يطابق تاريخ اليوم
    if (CONFIG.REQUIRE_TODAY && r.date !== todayYMD()) throw Error('NOT_TODAY');
    // 2) ثم إرسال البصمة إلى Supabase للتحقق من التكرار اليومي وحفظها
    return rpc('add_receipt', { p_card: id, p_fp: fingerprint(r), p_total: r.total });
  },
  async redeem(id, pin) {
    const status = await rpc('redeem', { p_card: id, p_pin: pin });
    if (status !== 'OK') throw Error(status || 'ERR');
  }
};
const DB = CONFIG.MOCK || !CONFIG.SUPABASE_URL ? LocalDB : RemoteDB;

async function sha256Hex(str) {
  try {
    if (window.crypto?.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {}
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'fnv_' + (h >>> 0).toString(16);
}

function parseZatcaTLV(base64Str) {
  try {
    const clean = String(base64Str || '').trim();
    if (!/^[A-Za-z0-9+/=]+$/.test(clean) || clean.length < 16) return null;
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

    const fields = {};
    const decoder = new TextDecoder('utf-8');
    let i = 0;
    while (i + 2 <= bytes.length) {
      const tag = bytes[i];
      const len = bytes[i + 1];
      if (i + 2 + len > bytes.length) break;
      const val = bytes.slice(i + 2, i + 2 + len);
      if (tag >= 1 && tag <= 5) fields[tag] = decoder.decode(val);
      i += 2 + len;
    }

    const seller = (fields[1] || '').trim();
    const vat = (fields[2] || '').replace(/\D/g, '');
    const timestamp = (fields[3] || '').trim();
    const total = parseFloat(fields[4]);
    const tax = parseFloat(fields[5]);

    if (!vat || !timestamp || Number.isNaN(total) || total <= 0) return null;
    if (CONFIG.EXPECTED_VAT && vat !== CONFIG.EXPECTED_VAT) throw Error('WRONG_STORE');

    const dm = timestamp.match(/(\d{4}-\d{2}-\d{2})/);
    const tm = timestamp.match(/(\d{2}:\d{2}(?::\d{2})?)/);
    const date = dm ? dm[1] : '';
    if (!date) return null;

    return {
      seller,
      vat,
      date,
      time: tm ? tm[1] : '00:00',
      order: timestamp,
      total,
      tax: Number.isNaN(tax) ? 0 : tax,
      rawQr: clean
    };
  } catch (e) {
    if (e?.message === 'WRONG_STORE') throw e;
    return null;
  }
}

async function loadJsQR() {
  if (window.jsQR) return window.jsQR;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
    s.onload = ok;
    s.onerror = no;
    document.head.appendChild(s);
  });
  return window.jsQR;
}

async function toCanvas(image, maxSide = 1600) {
  if (image instanceof HTMLCanvasElement) return image;
  const c = document.createElement('canvas');
  const bmp = await createImageBitmap(image);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

async function scanQR(image) {
  if ('BarcodeDetector' in window) {
    try {
      const det = new BarcodeDetector({ formats: ['qr_code'] });
      const res = await det.detect(image);
      if (res?.[0]?.rawValue) return res[0].rawValue;
    } catch {}
  }

  const jsQR = await loadJsQR();
  const canvas = await toCanvas(image, 1600);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const hit = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' });
  if (hit?.data) return hit.data;

  if (Math.max(canvas.width, canvas.height) > 900) {
    const c2 = document.createElement('canvas');
    const k = 900 / Math.max(canvas.width, canvas.height);
    c2.width = Math.round(canvas.width * k);
    c2.height = Math.round(canvas.height * k);
    const ctx2 = c2.getContext('2d', { willReadFrequently: true });
    ctx2.drawImage(canvas, 0, 0, c2.width, c2.height);
    const data2 = ctx2.getImageData(0, 0, c2.width, c2.height);
    const hit2 = jsQR(data2.data, data2.width, data2.height, { inversionAttempts: 'attemptBoth' });
    if (hit2?.data) return hit2.data;
  }
  return null;
}

function mockReceipt(total = 45) {
  const date = todayYMD();
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return { date, time, order: String(Math.floor(Math.random() * 9000) + 1), total, fp: `${date}_${time}_${Math.random()}` };
}

const OCR = {
  async read(image) {
    if (CONFIG.MOCK) return mockReceipt();
    const raw = await scanQR(image);
    if (!raw) throw Error('UNREADABLE');
    const zatca = parseZatcaTLV(raw);
    if (!zatca) throw Error('UNREADABLE');
    // 1) تحقق من تاريخ اليوم أولاً قبل اعتماد الفاتورة أو إرسالها للتكرار
    if (CONFIG.REQUIRE_TODAY && zatca.date !== todayYMD()) throw Error('NOT_TODAY');
    // 2) بصمة مرتبطة بتاريخ اليوم + تشفير QR لمنع التكرار اليومي
    const fp = `DAY_${zatca.date}_` + await sha256Hex(zatca.rawQr);
    return { ...zatca, fp };
  }
};
