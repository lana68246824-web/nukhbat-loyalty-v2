const CONFIG = {
  MOCK: false,
  MIN_TOTAL: 50,
  GIFT_VALUE: 40,
  SUPABASE_URL: 'https://slgingliwqtomxyxzose.supabase.co',
  SUPABASE_KEY: 'sb_publishable_gra4IEszypj8NfZ0bpRzkA_J1cuIf4i',
  AI_OCR_FN: 'read-receipt',
  DEBUG_ERRORS: true // اجعلها false بعد التأكد من عمل النظام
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

const normalizeNum = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v ?? '')
    .replace(/[٠-٩]/g, d => '0123456789'['٠-٩'.indexOf(d)])
    .replace(/[^\d.]/g, '');
  return Number(s);
};

const fingerprint = r => `${String(r.date).trim()}_${String(r.time).trim()}_${String(r.order).trim()}`;

class AppError extends Error {
  constructor(code, detail = '') {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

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
    const d = this.read(), n = await this.getCard(id), fp = fingerprint(r);
    if (d.used[fp]) throw new AppError('DUPLICATE');
    if (r.total < min) throw new AppError('MIN');
    if (n >= 4) throw new AppError('FULL');
    d.used[fp] = id;
    d.cards[id] = n + 1;
    d.lastSeen = d.lastSeen || {};
    d.lastSeen[id] = Date.now();
    this.write(d);
    return n + 1;
  },
  async redeem(id, pin) {
    if (pin !== '1234') throw new AppError('PIN');
    const d = this.read();
    if ((d.cards[id] || 0) < 4) throw new AppError('NOT_FULL');
    d.cards[id] = 0;
    if (d.lastSeen) delete d.lastSeen[id];
    this.write(d);
  }
};

async function rpc(fn, body) {
  const url = `${CONFIG.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: CONFIG.SUPABASE_KEY,
      Authorization: `Bearer ${CONFIG.SUPABASE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const code = data?.code === '23505' ? 'DUPLICATE' : 'ERR';
    throw new AppError(code, `RPC ${fn} (${res.status}): ${text.slice(0, 180)}`);
  }
  return data;
}

const RemoteDB = {
  getCard: id => rpc('get_card', { p_card: id }),
  addReceipt: (id, r, min) => rpc('add_receipt', { p_card: id, p_fp: fingerprint(r), p_total: r.total, p_min: min }),
  async redeem(id, pin) {
    const status = await rpc('redeem', { p_card: id, p_pin: pin });
    if (status !== 'OK') throw new AppError(status || 'ERR');
  }
};

const DB = CONFIG.MOCK || !CONFIG.SUPABASE_URL ? LocalDB : RemoteDB;

function mockReceipt(total = 45) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}`,
    order: String(Math.floor(Math.random() * 9000) + 1),
    total
  };
}

// متوافق 100% مع iOS Safari (بما فيه الإصدارات القديمة) و Android Chrome
function loadImageFallback(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = e => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

async function imageToDataUrl(image, maxSide = 1280) {
  const c = document.createElement('canvas');
  let w, h, src;
  let shouldClose = false;

  if (image instanceof HTMLCanvasElement) {
    w = image.width; h = image.height; src = image;
  } else {
    try {
      if (typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(image);
        w = bmp.width; h = bmp.height; src = bmp; shouldClose = true;
      } else {
        throw new Error('no createImageBitmap');
      }
    } catch {
      const img = await loadImageFallback(image);
      w = img.naturalWidth || img.width;
      h = img.naturalHeight || img.height;
      src = img;
    }
  }

  const k = Math.min(1, maxSide / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  if (shouldClose && src.close) src.close();
  return c.toDataURL('image/jpeg', 0.8);
}

const OCR = {
  async read(image) {
    if (CONFIG.MOCK) return mockReceipt();
    if (!CONFIG.SUPABASE_URL || !CONFIG.AI_OCR_FN) {
      throw new AppError('UNREADABLE', 'Missing Supabase config');
    }
    const dataUrl = await imageToDataUrl(image);
    const url = `${CONFIG.SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/${CONFIG.AI_OCR_FN}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: CONFIG.SUPABASE_KEY,
        Authorization: `Bearer ${CONFIG.SUPABASE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ image: dataUrl })
    });
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch {}
    if (!res.ok) {
      throw new AppError('ERR', `OCR HTTP ${res.status}: ${raw.slice(0, 180)}`);
    }
    const total = normalizeNum(data?.total);
    if (!data?.date || !data?.time || !data?.order || !Number.isFinite(total)) {
      throw new AppError('UNREADABLE', `Bad OCR payload: ${raw.slice(0, 180)}`);
    }
    return { date: data.date, time: data.time, order: data.order, total };
  }
};
