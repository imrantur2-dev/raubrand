/* Каталог: загрузка из Google Таблицы, кэш и нормализация данных.
   Не трогает страницу — его можно проверять отдельно (node test). */
(function (root) {
  'use strict';

  const KNOWN_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'ONE SIZE',
    '36', '38', '40', '42', '44', '46', '48', '50', '52', '54', '56', '58'];

  const COLOR_WORDS = [
    ['черн', '#151515'], ['бел', '#f4f2ee'], ['молоч', '#efe7d8'], ['крем', '#ece1cc'], ['айвор', '#efe7d8'],
    ['беж', '#d8c3a5'], ['песоч', '#d6c1a1'], ['шокол', '#4a3426'], ['коричн', '#5a3d2b'], ['кэмел', '#b38a5e'],
    ['графит', '#3f4044'], ['сер', '#8d8d8d'], ['бордо', '#6d1a24'], ['красн', '#b3261e'], ['син', '#23366f'],
    ['голуб', '#9fb6cf'], ['розов', '#e8b4bf'], ['пудр', '#e3c3bd'], ['бирюз', '#2e9c9a'], ['мят', '#a8d5c2'],
    ['олив', '#6b6b3a'], ['хаки', '#7a7550'], ['зелен', '#3d5a40'], ['желт', '#e6c34a'], ['оранж', '#e0782a'],
    ['фиолет', '#5b3f7a'], ['лаванд', '#b9a7d6'], ['black', '#151515'], ['white', '#f4f2ee'], ['beige', '#d8c3a5']
  ];

  // --- простые чистильщики ---
  const str = v => (v == null ? '' : String(v)).replace(/[\s ]+/g, ' ').trim();
  const text = v => (v == null ? '' : String(v)).replace(/\r/g, '').split('\n').map(str).filter(Boolean).join('\n');
  const key = v => str(v).toLowerCase().replace(/ё/g, 'е');
  const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let s = str(v).replace(/[^\d.,-]/g, '');
    if (!s) return 0;
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');   // 18.900 / 18,900
    else s = s.replace(/,/g, '.');
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function truthy(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v > 0;
    return /^(да|yes|true|есть|в наличии|1|\+)$/i.test(str(v));
  }

  function hash(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h).toString(36).toUpperCase();
  }

  // Ссылка на фото: Google Drive → прямая картинка, имя файла → photoBase + имя.
  function photoUrl(u, base) {
    u = str(u).replace(/^["'(]+|["'),;]+$/g, '');
    if (!u) return '';
    const img = u.match(/IMAGE\(\s*"([^"]+)"/i);
    if (img) return photoUrl(img[1], base);
    const d = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=|thumbnail\?(?:[^#]*&)?id=)([\w-]{10,})/i) ||
      u.match(/docs\.google\.com\/uc\?(?:[^#]*&)?id=([\w-]{10,})/i);
    if (d) return 'https://drive.google.com/thumbnail?id=' + d[1] + '&sz=w1600';
    if (/drive\.google\.com\/drive\/folders/i.test(u)) return '';         // ссылка на папку — не фото
    if (/^https?:\/\//i.test(u)) return u;
    if (/^\/\//.test(u)) return 'https:' + u;
    if (/^[\w./%-]+\.(jpe?g|png|webp|gif|avif)(\?.*)?$/i.test(u)) {
      u = u.replace(/^\.?\//, '');
      return u.indexOf('/') >= 0 ? u : (base || '') + u;   // «img/x.jpg» — уже путь, «x.jpg» — имя файла
    }
    return '';
  }

  function photoList(v, base) {
    const parts = [];
    (Array.isArray(v) ? v : [v]).forEach(x => {
      if (Array.isArray(x)) x.forEach(y => parts.push(y));
      else String(x == null ? '' : x).split(/[\s;|]+|,(?=\s*(?:https?:|\/\/|[\w-]+\.(?:jpe?g|png|webp|gif|avif)))/i).forEach(y => parts.push(y));
    });
    const out = [];
    parts.forEach(p => { const u = photoUrl(p, base); if (u && out.indexOf(u) < 0) out.push(u); });
    return out;
  }

  function colorHex(hex, name) {
    const h = str(hex).replace(/^#/, '');
    if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(h)) return '#' + h.toLowerCase();
    const n = key(name);
    for (const [w, c] of COLOR_WORDS) if (n.indexOf(w) >= 0) return c;
    return '';
  }

  function sizeName(k) { return str(k).toUpperCase().replace(/^РАЗМЕР\s*/, ''); }

  function sizesOf(r, known) {
    const out = {};
    const add = (k, v) => {
      const s = sizeName(k);
      if (known.indexOf(s) < 0) return;
      if (v === '' || v == null || str(v) === '') return;      // пусто — у модели нет такого размера
      out[s] = Math.max(0, Math.floor(num(v)));
    };
    if (r.sizes && typeof r.sizes === 'object' && !Array.isArray(r.sizes)) Object.keys(r.sizes).forEach(k => add(k, r.sizes[k]));
    else Object.keys(r).forEach(k => add(k, r[k]));            // плоский формат: XS, S, M…
    return out;
  }

  function isPublished(s) {
    return /^(опубликован|опубликовано|published|publish|да|yes|в продаже|активен|active)$/.test(key(s));
  }

  // Одна строка таблицы → товар. Возвращает {product} или {skip: причина}.
  function normalizeProduct(r, i, opt) {
    opt = opt || {};
    if (!r || typeof r !== 'object') return { skip: 'пустая строка' };
    const title = cap(str(r.title || r.name || r['название']));
    if (!title) return { skip: 'нет названия' };
    if (!isPublished(r.status)) return { skip: 'статус «' + (str(r.status) || 'пусто') + '»' };
    const price = num(r.price);
    if (!(price > 0)) return { skip: 'нет цены' };

    const known = (opt.sizes || []).map(sizeName).concat(KNOWN_SIZES);
    const sizes = sizesOf(r, known);
    const order = Object.keys(sizes).sort((a, b) => known.indexOf(a) - known.indexOf(b));
    let total = null;                                          // null — размеров нет, считаем «в наличии»
    if (order.length) total = order.reduce((a, k) => a + sizes[k], 0);
    else if (str(r.total_stock) !== '') total = Math.max(0, Math.floor(num(r.total_stock)));
    else if (str(r.in_stock) !== '') total = truthy(r.in_stock) ? null : 0;

    const old = num(r.old_price);
    const color = cap(str(r.color));
    const photos = photoList(r.photos, opt.photoBase);
    const collection = cap(str(r.collection));
    const category = cap(str(r.category)) || 'Другое';
    const sku = str(r.sku).toUpperCase().replace(/\s+/g, '-') || 'AUTO-' + hash(title + '|' + color + '|' + i);

    return {
      product: {
        sku, title, color, hex: colorHex(r.color_hex, color),
        price: Math.round(price), old: old > price ? Math.round(old) : 0,
        off: old > price ? Math.round((1 - price / old) * 100) : 0,
        collection, collectionKey: key(collection), category, categoryKey: key(category),
        description: text(r.description), composition: str(r.composition), badge: str(r.badge),
        sizes, sizeOrder: order, total, inStock: total === null || total > 0,
        photos, model: key(r.model) || key(title) + '|' + key(category),
        row: Number(r.row) || i + 2, idx: i
      }
    };
  }

  // Весь ответ таблицы → готовый каталог для витрины.
  function normalizeCatalog(raw, opt) {
    opt = opt || {};
    const list = Array.isArray(raw) ? raw : (raw && (raw.products || raw.items || raw.data)) || [];
    const products = [], skipped = [], bySku = {}, models = new Map();
    const sizes = (raw && Array.isArray(raw.sizes) ? raw.sizes : []).concat(opt.sizes || []);
    list.forEach((r, i) => {
      let res;
      try { res = normalizeProduct(r, i, { sizes, photoBase: opt.photoBase }); } catch (e) { res = { skip: 'ошибка в данных' }; }
      if (!res.product) { skipped.push({ row: (r && Number(r.row)) || i + 2, reason: res.skip, title: r && str(r.title) }); return; }
      const p = res.product;
      if (bySku[p.sku]) { let n = 2; while (bySku[p.sku + '-' + n]) n++; p.sku += '-' + n; }   // повтор артикула
      bySku[p.sku] = p;
      products.push(p);
      if (!models.has(p.model)) models.set(p.model, []);
      models.get(p.model).push(p);
    });
    products.forEach(p => { p.variants = models.get(p.model); });

    const collections = [], categories = [];
    products.forEach(p => {
      if (p.collectionKey && !collections.some(c => c.key === p.collectionKey)) collections.push({ key: p.collectionKey, name: p.collection });
      if (!categories.some(c => c.key === p.categoryKey)) categories.push({ key: p.categoryKey, name: p.category });
    });
    if (Array.isArray(opt.categoryOrder) && opt.categoryOrder.length) {
      const ord = opt.categoryOrder.map(key);
      const pos = c => { const i = ord.indexOf(c.key); return i < 0 ? 999 : i; };
      categories.sort((a, b) => pos(a) - pos(b));
    }
    const wanted = key(opt.newCollection);
    const newKey = wanted && collections.some(c => c.key === wanted) ? wanted : collections[0] ? collections[0].key : '';
    return { products, bySku, models, collections, categories, newKey, skipped,
      updated: raw && raw.updated ? raw.updated : null };
  }

  // --- загрузка с кэшем ---
  // Сначала мгновенно отдаём кэш (если есть), потом тихо обновляем.
  function createLoader(cfg) {
    const storeKey = 'store:' + (cfg.id || 'shop') + ':catalog';
    const ttl = Math.max(1, Number(cfg.cacheMinutes) || 5) * 60000;
    const read = () => { try { return JSON.parse(localStorage.getItem(storeKey)); } catch (e) { return null; } };
    const write = v => { try { localStorage.setItem(storeKey, JSON.stringify(v)); } catch (e) {} };

    async function fetchFresh(force) {
      if (!cfg.sheetApiUrl) throw new Error('no-url');
      const url = cfg.sheetApiUrl + (cfg.sheetApiUrl.indexOf('?') < 0 ? '?' : '&') + (force ? 'nocache=1&' : '') + 't=' + Date.now();
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => ctl && ctl.abort(), (Number(cfg.timeoutSeconds) || 20) * 1000);
      try {
        const r = await fetch(url, { signal: ctl && ctl.signal, redirect: 'follow' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (!data || !(Array.isArray(data) || Array.isArray(data.products))) throw new Error('bad-json');
        write({ at: Date.now(), data });
        return data;
      } finally { clearTimeout(timer); }
    }

    return {
      cached() { const c = read(); return c && c.data ? { data: c.data, at: c.at, fresh: Date.now() - c.at < ttl } : null; },
      fetchFresh,
      stale() { const c = read(); return !c || Date.now() - c.at >= ttl; }
    };
  }

  const api = { normalizeProduct, normalizeCatalog, createLoader, photoUrl, photoList, num, str, colorHex, KNOWN_SIZES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Catalog = api;
})(typeof window !== 'undefined' ? window : globalThis);
