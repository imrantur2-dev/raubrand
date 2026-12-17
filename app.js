/* Витрина: рисует страницу из store.config.js и каталога (catalog.js). */
(function () {
'use strict';
const C = window.STORE_CONFIG || {};
const K = window.Catalog;
const $ = id => document.getElementById(id);
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const br = t => esc(t).replace(/\n/g, '<br>');
const fmt = n => Math.round(n).toLocaleString('ru-RU').replace(/\s/g, ' ') + ' ' + (C.currency || '₸');
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
const pic = f => K.photoUrl(f, C.photoBase) || '';
const heart = '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/></svg>';
const FALLBACK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 600"><rect width="400" height="600" fill="' + ((C.colors || {}).sand || '#efe6dc') + '"/><text x="200" y="292" text-anchor="middle" font-family="Georgia,serif" font-size="34" fill="#8a8079">' + esc(C.name || '') + '</text><text x="200" y="332" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" letter-spacing="3" fill="#a59d95">ФОТО СКОРО</text></svg>');
const img = (src, alt, eager) => `<img src="${esc(src || FALLBACK)}" alt="${esc(alt || '')}"${eager ? '' : ' loading="lazy"'} decoding="async">`;
const mob = () => innerWidth < 760;
const toast = t => { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2800); };
const params = new URLSearchParams(location.search);
const CHECK = params.has('check');           // ?check — панель проверки для менеджера

// Битая или пустая ссылка на фото → аккуратная заглушка.
document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && !t.dataset.fb) { t.dataset.fb = 1; t.src = FALLBACK; } }, true);

/* ---------- тема ---------- */
(function theme() {
  const col = C.colors || {}, r = document.documentElement.style, f = C.fonts || {};
  const map = { ink: '--ink', muted: '--mut', line: '--line', sand: '--sand', accent: '--choc', sale: '--sale' };
  Object.keys(map).forEach(k => col[k] && r.setProperty(map[k], col[k]));
  if (f.display) r.setProperty('--fd', `"${f.display}",Georgia,serif`);
  if (f.text) r.setProperty('--ft', `"${f.text}",system-ui,sans-serif`);
  document.title = (C.name || 'Магазин') + (C.city ? ' — одежда, ' + C.city : '');
})();

/* ---------- состояние ---------- */
const H = window.claude && window.claude.hot;
const LS_KEY = 'store:' + (C.id || 'shop') + ':state';
let S = { cart: [], fav: [], cat: 'all', coll: 'all', cols: 4, sort: 'new' };
let D = K.normalizeCatalog({ products: [] }, {});   // текущий каталог
let source = 'none', loadedAt = 0, loading = false, loadError = '';
const saveLocal = () => { try { localStorage.setItem(LS_KEY, JSON.stringify({ cart: S.cart, fav: S.fav })); } catch (e) {} };
const snap = () => { if (H && H.snapshot) H.snapshot(() => ({ cart: S.cart, fav: S.fav, cat: S.cat, coll: S.coll, cols: S.cols, sort: S.sort })); };
const persist = () => { saveLocal(); snap(); };
const bySku = s => D.bySku[s];
const stockOf = (p, s) => !p ? 0 : s === '—' ? (p.total === null ? 99 : p.total) : (p.sizes[s] || 0);

/* ---------- данные ---------- */
const loader = K.createLoader(C);
const norm = raw => K.normalizeCatalog(raw, { photoBase: C.photoBase, sizes: C.sizes, newCollection: C.newCollection, categoryOrder: C.categoryOrder });

function useData(raw, src, at) {
  D = norm(raw); source = src; loadedAt = at || Date.now(); loadError = '';
  reconcileCart();
  renderAll();
}

async function refresh(force, quiet) {
  if (loading) return;
  if (!C.sheetApiUrl) {
    if (!quiet) toast('Таблица ещё не подключена — показан демо-каталог');
    return;
  }
  loading = true; $('refresh').classList.add('spin');
  try {
    const data = await loader.fetchFresh(force);
    useData(data, 'sheet', Date.now());
    if (!quiet) toast(`Каталог обновлён · ${D.products.length} ${plural(D.products.length, 'товар', 'товара', 'товаров')}`);
  } catch (e) {
    loading = false;
    const err = e && e.name === 'AbortError' ? 'Таблица долго не отвечает' : 'Не удалось загрузить таблицу';
    if (!D.products.length && C.demoCatalog !== false && window.DEMO_CATALOG) useData(window.DEMO_CATALOG, 'demo');
    loadError = err;
    if (!D.products.length) renderGrid();
    if (!quiet) toast(loadError + (D.products.length ? ' — показываем сохранённый каталог' : ''));
    renderStatus();
  } finally { loading = false; $('refresh').classList.remove('spin'); }
}

function boot() {
  const cached = C.sheetApiUrl ? loader.cached() : null;
  if (cached) {
    useData(cached.data, 'cache', cached.at);
    if (!cached.fresh || CHECK || params.has('refresh')) refresh(CHECK || params.has('refresh'), true);
  } else if (C.sheetApiUrl) {
    renderAll();               // скелет, пока таблица отвечает
    refresh(CHECK || params.has('refresh'), true);
  } else if (C.demoCatalog !== false && window.DEMO_CATALOG) {
    useData(window.DEMO_CATALOG, 'demo');
  } else { loadError = 'Каталог не подключён'; renderAll(); }
}
// Вернулись на вкладку, а кэш устарел — тихо обновляем.
document.addEventListener('visibilitychange', () => { if (!document.hidden && C.sheetApiUrl && loader.stale()) refresh(false, true); });

function reconcileCart() {
  if (!D.products.length) return;
  let changed = 0;
  S.cart = S.cart.filter(c => {
    const p = bySku(c.sku), st = stockOf(p, c.s);
    if (!p || st <= 0) { changed++; return false; }
    if (c.q > st) { c.q = st; changed++; }
    return true;
  });
  S.fav = S.fav.filter(bySku);
  if (changed) { persist(); setTimeout(() => toast('Наличие изменилось — корзина обновлена'), 600); }
}

/* ---------- витрина ---------- */
function modelsView() {
  const q = K.str($('q').value).toLowerCase().replace(/ё/g, 'е');
  const out = [];
  D.models.forEach(vars => {
    let pool = vars;
    if (S.coll !== 'all') pool = pool.filter(p => p.collectionKey === S.coll);
    if (S.cat === 'sale') pool = pool.filter(p => p.off > 0);
    else if (S.cat === 'new') pool = pool.filter(p => p.collectionKey === D.newKey);
    else if (S.cat !== 'all') pool = pool.filter(p => p.categoryKey === S.cat);
    if (q) pool = pool.filter(p => (p.title + ' ' + p.color + ' ' + p.sku + ' ' + p.category + ' ' + p.collection).toLowerCase().replace(/ё/g, 'е').includes(q));
    if (!pool.length) return;
    const show = pool.find(p => p.inStock) || pool[0];
    const anyStock = vars.some(p => p.inStock);
    if (C.soldOut === 'hide' && !anyStock) return;
    out.push({ p: show, vars, anyStock });
  });
  const isNew = m => m.p.collectionKey === D.newKey ? 0 : 1;
  if (S.sort === 'lo') out.sort((a, b) => a.p.price - b.p.price);
  else if (S.sort === 'hi') out.sort((a, b) => b.p.price - a.p.price);
  else out.sort((a, b) => isNew(a) - isNew(b) || a.p.idx - b.p.idx);
  if (C.soldOut !== 'show') out.sort((a, b) => (b.anyStock ? 1 : 0) - (a.anyStock ? 1 : 0));   // стабильная: распроданное в конец
  return out;
}

const badge = p => p.off ? `<span class="tg s u">−${p.off}%</span>` : p.badge ? `<span class="tg u">${esc(p.badge)}</span>` : p.collectionKey && p.collectionKey === D.newKey ? '<span class="tg u">Новинка</span>' : '';
const priceHtml = p => `${p.old ? `<s>${fmt(p.old)}</s>` : ''}${fmt(p.price)}`;

function card(m) {
  const p = m.p, out = !m.anyStock;
  const ph = p.photos.length ? p.photos.slice(0, 2) : [''];
  return `<article class="p${out ? ' so' : ''}" data-open="${esc(p.sku)}" tabindex="0" aria-label="${esc(p.title + ', ' + p.color)}">
  <div class="pi">${ph.map(f => img(f, p.title + (p.color ? ', ' + p.color : ''))).join('')}
   ${out ? '' : badge(p)}
   <button class="fav ${S.fav.includes(p.sku) ? 'on' : ''}" data-fav="${esc(p.sku)}" aria-label="В избранное">${heart}</button>
   ${out ? '<span class="soldo u">Нет в наличии</span>' : ''}</div>
  <div class="pn"><span>${esc(p.title)}</span><span class="pr${p.off ? ' s' : ''}">${priceHtml(p)}</span></div>
  ${m.vars.length > 1 ? `<div class="sw" aria-label="${m.vars.length} цвета">${m.vars.map(v => `<i style="--c:${esc(v.hex || '#ccc')}" class="${v === p ? 'on' : ''}" title="${esc(v.color)}"></i>`).join('')}<small>${m.vars.length} ${plural(m.vars.length, 'цвет', 'цвета', 'цветов')}</small></div>` : ''}
 </article>`;
}

function renderCats() {
  const list = [['all', 'Все']];
  if (D.newKey && D.collections.length > 1) list.push(['new', 'Новая коллекция']);
  D.categories.forEach(c => list.push([c.key, c.name]));
  if (D.products.some(p => p.off > 0)) list.push(['sale', 'Sale']);
  if (!list.some(c => c[0] === S.cat)) S.cat = 'all';
  $('cats').innerHTML = list.map(([k, l]) => `<button class="${k === S.cat ? 'on' : ''}${k === 'sale' ? ' s' : ''}" data-cat="${esc(k)}">${esc(l)}</button>`).join('');
  $('mlist').innerHTML = list.map(([k, l]) => `<button class="${k === 'sale' ? 's' : ''}" data-cat="${esc(k)}">${esc(k === 'all' ? 'Весь каталог' : l)}</button>`).join('') +
    (!$('looks').hidden ? '<a href="#looks" data-close>Готовые луки</a>' : '') + '<a href="#visit" data-close>Контакты</a>';
  const sel = $('coll');
  if (D.collections.length > 1) {
    if (S.coll !== 'all' && !D.collections.some(c => c.key === S.coll)) S.coll = 'all';
    sel.innerHTML = '<option value="all">Все коллекции</option>' + D.collections.map(c => `<option value="${esc(c.key)}" ${c.key === S.coll ? 'selected' : ''}>${esc(c.name)}${c.key === D.newKey ? ' · новая' : ''}</option>`).join('');
    sel.hidden = false;
  } else { sel.hidden = true; S.coll = 'all'; }
}

function renderDens() {
  const o = mob() ? [1, 2] : [2, 4, 6];
  if (!o.includes(S.cols)) S.cols = mob() ? 2 : 4;
  $('dens').innerHTML = o.map(n => `<button class="${n === S.cols ? 'on' : ''}" data-cols="${n}" aria-label="${n} в ряд">${n}</button>`).join('');
  $('grid').style.setProperty('--cols', S.cols);
}

function renderGrid() {
  const g = $('grid');
  if (!D.products.length) {
    if (loading || (C.sheetApiUrl && !loadError)) {
      g.innerHTML = Array.from({ length: mob() ? 4 : 8 }, () => '<div class="p sk" aria-hidden="true"><div class="pi"></div><div class="pn"><span>Загрузка товара</span><span>00 000</span></div></div>').join('');
      $('ccount').textContent = 'Загружаем каталог…';
    } else {
      g.innerHTML = `<div class="msg"><span class="u">${esc(loadError || 'Каталог пуст')}</span><button class="btn" id="retry">Попробовать ещё раз</button></div>`;
      $('ccount').textContent = ' ';
    }
    return;
  }
  const L = modelsView(), n = L.length, q = K.str($('q').value);
  const catName = S.cat === 'all' ? 'Каталог' : S.cat === 'sale' ? 'Sale' : S.cat === 'new' ? 'Новая коллекция' : (D.categories.find(c => c.key === S.cat) || {}).name || 'Каталог';
  const coll = S.coll !== 'all' ? (D.collections.find(c => c.key === S.coll) || {}).name : '';
  $('ctitle').textContent = q ? `Поиск: «${q}»` : coll && S.cat === 'all' ? coll : catName;
  $('ccount').textContent = `${n} ${plural(n, 'модель', 'модели', 'моделей')}${coll && S.cat !== 'all' ? ' · ' + coll : ''}`;
  g.innerHTML = n ? L.map(card).join('') : `<div class="empty u">Ничего не найдено${q || S.cat !== 'all' || S.coll !== 'all' ? '<br><br><button class="lk" data-cat="all">Показать всё</button>' : ''}</div>`;
}

function renderStatus() {
  const t = loadedAt ? new Date(loadedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
  $('upd').textContent = source === 'demo' ? 'Демо-каталог' + (loadError && C.sheetApiUrl ? ' · ' + loadError.toLowerCase() : '') :
    source === 'none' ? '' : `Данные на ${t}${loadError ? ' · ' + loadError.toLowerCase() : ''}`;
  if (CHECK) renderCheck();
}

function renderCheck() {
  let box = $('chk');
  if (!box) { box = document.createElement('div'); box.id = 'chk'; box.className = 'chk'; document.body.appendChild(box); }
  const sk = D.skipped, soldout = D.products.filter(p => !p.inStock), nophoto = D.products.filter(p => !p.photos.length);
  const src = { sheet: 'Google Таблица', cache: 'сохранённая копия таблицы', demo: 'демо-каталог', none: '—' }[source];
  box.innerHTML = `<button data-chk-close aria-label="Закрыть">×</button><b>Проверка каталога</b><br>
  Источник: ${src}${loadedAt ? ', ' + new Date(loadedAt).toLocaleTimeString('ru-RU') : ''}<br>
  На сайте: ${D.products.length} ${plural(D.products.length, 'позиция', 'позиции', 'позиций')} · без остатка: ${soldout.length} · без фото: ${nophoto.length}
  ${sk.length ? `<br><b>Не показаны (${sk.length}):</b><ul>${sk.slice(0, 40).map(s => `<li>Строка ${s.row}${s.title ? ' «' + esc(s.title) + '»' : ''}: ${esc(s.reason)}</li>`).join('')}</ul>` : ''}
  ${nophoto.length ? `<b>Без фото:</b><ul>${nophoto.slice(0, 20).map(p => `<li>Строка ${p.row}: ${esc(p.title)}</li>`).join('')}</ul>` : ''}`;
}

/* ---------- статичные блоки из конфига ---------- */
function renderStatic() {
  $('logo').textContent = $('mlogo').textContent = C.name || '';
  const h = C.hero || {};
  const hi = (h.images || []).slice(0, 2);
  $('hero').innerHTML = hi.map(f => `<figure>${img(pic(f), '', true)}</figure>`).join('') +
    `<div class="hcap">${h.kicker ? `<span class="u">${esc(h.kicker)}</span>` : ''}<h1>${br(h.title || C.name)}</h1><button class="u lk" id="herocta">${esc(h.cta || 'Смотреть каталог')}</button></div>`;
  if (hi.length < 2) $('hero').style.gridTemplateColumns = 'minmax(0,1fr)';

  const q = C.quote;
  $('quote').hidden = !q;
  if (q) $('quote').innerHTML = `<figure class="rv">${img(pic((q.images || [])[0]))}</figure><div class="q rv">${q.kicker ? `<span class="u">${esc(q.kicker)}</span>` : ''}<blockquote>${br(q.text)}</blockquote>${q.link ? `<button class="u lk" data-cat-name="${esc(q.category || '')}">${esc(q.link)}</button>` : ''}</div><figure class="rv">${img(pic((q.images || [])[1]))}</figure>`;

  const r = C.reviews;
  $('reviews').hidden = !(r && r.items && r.items.length);
  if (r && r.items && r.items.length) {
    $('reviews').innerHTML = `<div class="sec-h" style="padding-top:0"><h2>Отзывы</h2><div class="arr"><button id="rp" aria-label="Назад">←</button><button id="rn" aria-label="Вперёд">→</button></div></div>
    <div class="rrow" id="rrow" tabindex="0" aria-label="Отзывы">${r.items.map(x => `<figure class="rc"><span aria-label="5 из 5">★★★★★</span><q>${esc(x[0])}</q><figcaption class="u">${esc(x[1])}</figcaption></figure>`).join('')}</div>
    ${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}`;
    const rr = $('rrow'), sl = d => rr.scrollBy({ left: d * (rr.firstElementChild.offsetWidth + 4), behavior: 'smooth' });
    $('rp').onclick = () => sl(-1); $('rn').onclick = () => sl(1);
  }

  const v = C.visit || {};
  const wa = C.whatsapp ? [{ label: 'WhatsApp', text: '+' + C.whatsapp.replace(/^(\d)(\d{3})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4 $5') + ' →', href: 'https://wa.me/' + C.whatsapp }] : [];
  $('visit').innerHTML = `${v.image ? `<figure class="rv">${img(pic(v.image))}</figure>` : ''}<div class="tx rv">${v.kicker ? `<span class="u" style="color:var(--mut)">${esc(v.kicker)}</span>` : ''}<h2>${br(v.title || 'Контакты')}</h2>
   <div class="vl">${C.address ? `<div><span class="u">Адрес</span><b>${esc(C.address)}</b></div>` : ''}${C.hours ? `<div><span class="u">Часы</span><b>${esc(C.hours)}</b></div>` : ''}
   ${wa.concat(C.links || []).map(l => `<a href="${esc(l.href)}" target="_blank" rel="noopener"><span class="u">${esc(l.label)}</span><b>${esc(l.text)}</b></a>`).join('')}</div></div>`;
  if (!v.image) $('visit').style.gridTemplateColumns = 'minmax(0,1fr)';

  const f = C.footer || {};
  $('foot').innerHTML = `<div class="pad cols u"><nav><a href="#catalog">Каталог</a><a href="#looks" id="flooks">Луки</a><a href="#visit">Контакты</a></nav>${f.note ? `<span>${esc(f.note)}</span>` : ''}</div>
   <div class="pad fl" aria-hidden="true">${esc(C.name || '')}</div><div class="pad"><small>${esc(f.copyright || '© ' + new Date().getFullYear() + ' ' + (C.name || ''))}</small></div>`;
  $('mfoot').innerHTML = `${C.address ? `<span>${esc(C.address)}</span>` : ''}${C.hours ? `<span style="color:var(--mut)">${esc(C.hours)}</span>` : ''}`;
}

/* ---------- блоки, зависящие от товаров ---------- */
function renderDynamic() {
  const f = C.feature;
  const fi = f ? (f.skus || []).map(bySku).filter(Boolean) : [];
  $('feature').hidden = !fi.length;
  if (fi.length) {
    $('feature').innerHTML = `<figure class="rv">${img(pic(f.image) || fi[0].photos[0])}</figure><div class="tx rv">${f.kicker ? `<span class="u" style="color:var(--mut)">${esc(f.kicker)}</span>` : ''}<h2>${br(f.title)}</h2>${f.text ? `<p>${esc(f.text)}</p>` : ''}
     <ol>${fi.map(p => `<li><button data-open="${esc(p.sku)}"><span>${esc(p.title)}</span><span>${p.inStock ? fmt(p.price) : 'Нет в наличии'}</span></button></li>`).join('')}</ol></div>`;
  }

  const lk = C.looks;
  const looks = lk && lk.items ? lk.items.map(l => ({ l, it: (l.skus || []).map(bySku).filter(Boolean) })).filter(x => x.it.length) : [];
  $('looks').hidden = !looks.length;
  $('flooks') && ($('flooks').hidden = !looks.length);
  if (looks.length) {
    $('looks').innerHTML = `<div class="sec-h"><h2>${esc(lk.title || 'Готовые луки')}</h2>${lk.subtitle ? `<span class="u" style="color:var(--mut)">${esc(lk.subtitle)}</span>` : ''}</div>
    <div class="looks">${looks.map(({ l, it }) => `<article class="look rv" data-open="${esc(it[0].sku)}">${img(pic(l.image) || it[0].photos[0], 'Образ ' + l.title)}<div class="lt"><span class="u">${it.length} ${plural(it.length, 'вещь', 'вещи', 'вещей')} · ${fmt(it.reduce((a, p) => a + p.price, 0))}</span><h3>${esc(l.title)}</h3>
     <span style="font-size:14px;opacity:.9;display:flex;flex-wrap:wrap;gap:2px 10px">${it.map(p => `<button data-open="${esc(p.sku)}" style="border-bottom:1px solid rgba(255,255,255,.5);text-align:left">${esc(p.title)}</button>`).join('')}</span></div></article>`).join('')}</div>`;
  }

  const s = C.sale;
  const top = s ? D.products.filter(p => p.off > 0 && p.inStock).sort((a, b) => b.off - a.off)[0] : null;
  $('sale').hidden = !top;
  if (top) {
    const left = top.sizeOrder.filter(z => top.sizes[z] > 0);
    $('sale').innerHTML = `<figure class="rv">${img(top.photos[0], top.title)}</figure><div class="tx rv"><span class="u">${esc(s.kicker || 'Sale')} · −${top.off}%</span><div class="big">${fmt(top.price)}</div>
     <h2>${esc(top.title)} — вместо ${fmt(top.old)}</h2><p>${left.length ? `Остались размеры ${left.join(', ')}. ` : ''}${esc(s.text || '')}</p>
     <div class="row"><button class="btn f" data-open="${esc(top.sku)}">Выбрать размер</button><button class="btn" data-cat="sale">Весь sale</button></div></div>`;
  }
  observe();
}

function renderAll() {
  renderDynamic(); renderCats(); renderDens(); renderGrid(); counts(); renderStatus();
  if ($('cart').classList.contains('on')) renderCart();
  if (cur && $('modal').classList.contains('on')) { const p = bySku(cur.sku); if (p) renderModal(p, true); else closeAll(); }
}

/* ---------- корзина ---------- */
const counts = () => { $('cc').textContent = S.cart.reduce((a, c) => a + c.q, 0); $('fc').textContent = S.fav.length; };
const total = () => S.cart.reduce((a, c) => { const p = bySku(c.sku); return a + (p ? p.price * c.q : 0); }, 0);
const sizeLabel = s => s === '—' ? 'один размер' : 'размер ' + s;

function addCart(sku, s) {
  const p = bySku(sku), st = stockOf(p, s);
  const e = S.cart.find(c => c.sku === sku && c.s === s);
  const have = e ? e.q : 0;
  if (have + 1 > st) { toast(st ? `В наличии только ${st} шт.` : 'Этого размера нет в наличии'); return false; }
  e ? e.q++ : S.cart.push({ sku, s, q: 1 });
  persist(); counts(); toast('Добавлено в корзину'); return true;
}
function toggleFav(sku) { const i = S.fav.indexOf(sku); i < 0 ? S.fav.push(sku) : S.fav.splice(i, 1); persist(); counts(); }

function lock(on) { $('scrim').classList.toggle('on', on); document.body.classList.toggle('lock', on); hdr(); }
function openDrawer(id) { closeAll(1); $(id).classList.add('on'); lock(true); $(id).querySelector('.x').focus(); }
function closeAll(keep) { document.querySelectorAll('.drawer.on,.modal.on').forEach(e => e.classList.remove('on')); if (!keep) lock(false); }

let mode = 'cart';
function renderCart() {
  if (mode === 'fav') {
    $('dtitle').textContent = `Избранное (${S.fav.length})`;
    $('clist').innerHTML = S.fav.length ? S.fav.map(bySku).filter(Boolean).map(p => `<div class="ci"><div class="th">${img(p.photos[0])}</div><div class="m"><span>${esc(p.title)}</span><small>${esc(p.color)} · ${p.inStock ? fmt(p.price) : 'нет в наличии'}</small><div class="qty"><button class="lk" data-open="${esc(p.sku)}" style="width:auto;height:auto;border-width:0 0 1px">Выбрать размер</button><button class="rm" data-fav="${esc(p.sku)}">Убрать</button></div></div></div>`).join('') : '<p class="hint" style="padding:50px 0">Нажмите ♡ на товаре, чтобы сохранить его</p>';
    $('cfoot').innerHTML = '<button class="btn" data-close>Продолжить покупки</button>'; return;
  }
  $('dtitle').textContent = `Корзина (${S.cart.reduce((a, c) => a + c.q, 0)})`;
  $('clist').innerHTML = S.cart.length ? S.cart.map((c, i) => {
    const p = bySku(c.sku); if (!p) return '';
    return `<div class="ci"><div class="th">${img(p.photos[0])}</div><div class="m"><span>${esc(p.title)}</span><small>${esc(p.color)} · ${sizeLabel(c.s)}</small><span>${fmt(p.price * c.q)}</span>
    <div class="qty"><button data-dq="${i}" aria-label="Меньше">−</button><span>${c.q}</span><button data-iq="${i}" aria-label="Больше">+</button><button class="rm" data-rm="${i}">Удалить</button></div></div></div>`;
  }).join('') : '<p class="hint" style="padding:50px 0">Корзина пуста</p>';
  $('cfoot').innerHTML = `<div class="tot"><span>Итого</span><span>${fmt(total())}</span></div>
  <button class="btn f" id="checkout" aria-disabled="${!S.cart.length}">Оформить заказ</button>
  <p class="hint">Регистрация не нужна. Заказ уйдёт менеджеру в WhatsApp.</p>`;
}

/* ---------- карточка товара ---------- */
let cur = null, size = null;
function openModal(sku) {
  const p = bySku(sku); if (!p) return;
  size = null; renderModal(p);
  closeAll(1); $('modal').classList.add('on'); $('modal').scrollTop = 0; lock(true); $('modal').querySelector('.mx').focus();
}
function renderModal(p, keep) {
  const prevSize = keep || (cur && cur.model === p.model) ? size : null;
  cur = p;
  const one = !p.sizeOrder.length;
  size = one ? '—' : prevSize && stockOf(p, prevSize) > 0 ? prevSize : null;
  const vars = p.variants || [p];
  const photos = p.photos.length ? p.photos : [''];
  const wa = C.whatsapp ? `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(`Здравствуйте! Подскажите, пожалуйста, по товару: ${p.title}, ${p.color} (арт. ${p.sku})`)}` : '';
  $('mbox').innerHTML = `<div class="mg"><div class="galw"><div class="gal" id="gal">${photos.map((f, i) => `<figure>${img(f, p.title + (p.color ? ', ' + p.color : '') + (photos.length > 1 ? `, фото ${i + 1}` : ''), i === 0)}</figure>`).join('')}</div>
   ${photos.length > 1 ? `<div class="dots" id="dots" aria-hidden="true">${photos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}</div>
  <div class="inf">
   <h3>${esc(p.title)}</h3>
   <div class="oprice">${p.old ? `<s>${fmt(p.old)}</s><span class="pr" style="color:var(--sale)">${fmt(p.price)}</span><span class="tg u">−${p.off}%</span>` : `<span class="pr">${fmt(p.price)}</span>`}</div>
   ${vars.length > 1 ? `<div style="display:grid;gap:10px"><span class="u" style="color:var(--mut)">Цвет: ${esc(p.color)}</span><div class="vsw">${vars.map(v => `<button data-variant="${esc(v.sku)}" class="${v === p ? 'on' : ''}${v.inStock ? '' : ' so'}" aria-pressed="${v === p}" aria-label="${esc(v.color)}${v.inStock ? '' : ', нет в наличии'}"><i style="--c:${esc(v.hex || '#ccc')}"></i><span>${esc(v.color)}</span></button>`).join('')}</div></div>` : p.color ? `<p>${esc(p.color)}</p>` : ''}
   ${p.description ? `<p>${br(p.description)}</p>` : ''}
   ${one ? '' : `<div><div class="sz" id="msz" role="group" aria-label="Размер" style="grid-template-columns:repeat(${Math.min(p.sizeOrder.length, 6)},minmax(0,1fr))">${p.sizeOrder.map(s => { const st = p.sizes[s]; return `<button data-sz="${esc(s)}" class="${s === size ? 'on' : ''}" ${st > 0 ? '' : `disabled aria-label="${esc(s)}, нет в наличии" title="Нет в наличии"`}>${esc(s)}</button>`; }).join('')}</div>
    <div class="stk" id="mstk">${size ? stockHint(p, size) : ''}</div><div class="err" id="merr"></div></div>`}
   <div class="mrow">${p.inStock ? '<button class="btn f" id="madd">Добавить в корзину</button>' : `<button class="btn f" aria-disabled="true" disabled>Нет в наличии</button>`}<button class="fav ${S.fav.includes(p.sku) ? 'on' : ''}" data-fav="${esc(p.sku)}" aria-label="В избранное">${heart}</button></div>
   ${!p.inStock && wa ? `<a class="lk u" href="${wa}" target="_blank" rel="noopener" style="justify-self:start">Узнать о поступлении в WhatsApp</a>` : ''}
   <div class="dl">${p.composition ? `<span>Состав: ${esc(p.composition)}</span>` : ''}<span>Артикул: ${esc(p.sku)}</span>${C.address ? `<span>Примерка: ${esc(C.address)}</span>` : ''}${C.hours ? `<span>${esc(C.hours)}</span>` : ''}${wa ? `<a href="${wa}" target="_blank" rel="noopener" style="text-decoration:underline">Не уверены в размере? Спросите в WhatsApp</a>` : ''}</div>
  </div></div>`;
  const g = $('gal'), dots = $('dots');
  if (g && dots) g.addEventListener('scroll', () => { const i = Math.round(g.scrollLeft / (g.firstElementChild.offsetWidth + 4)); dots.querySelectorAll('i').forEach((d, j) => d.classList.toggle('on', j === i)); }, { passive: true });
}
function stockHint(p, s) { const st = stockOf(p, s); return st > 0 && st <= (Number(C.lowStock) || 0) ? `Осталось ${st} шт.` : ''; }

/* ---------- оформление заказа ---------- */
const DEL = (C.delivery && C.delivery.length ? C.delivery : [{ id: 'pick', label: 'Самовывоз', note: C.address || '', price: 0 }]);
let CO = { name: '', phone: '', del: DEL[0].id, addr: '', note: '', agree: false, err: {}, done: null };
const delOpt = () => DEL.find(d => d.id === CO.del) || DEL[0];
const delFee = () => Number(delOpt().price) || 0;
const phoneDigits = v => { let d = v.replace(/\D/g, ''); const t = v.trim(); if (t.startsWith('+7')) d = d.slice(1); else if (d.length === 11 && /^[78]/.test(d)) d = d.slice(1); else if (d[0] === '8') d = d.slice(1); return d.slice(0, 10); };
const fmtPhone = v => { const d = phoneDigits(v); if (!d) return v.trim() ? '+7 ' : ''; let o = '+7 ' + d.slice(0, 3); if (d.length > 3) o += ' ' + d.slice(3, 6); if (d.length > 6) o += ' ' + d.slice(6, 8); if (d.length > 8) o += ' ' + d.slice(8, 10); return o; };
function coItems() { return S.cart.map((c, i) => { const p = bySku(c.sku); if (!p) return ''; return `<div class="coi"><div class="th">${img(p.photos[0])}</div><div class="m"><span>${esc(p.title)}</span><small>${esc(p.color)} · ${sizeLabel(c.s)} · ${fmt(p.price)}</small></div><div class="qty"><button data-dq="${i}" aria-label="Меньше">−</button><span>${c.q}</span><button data-iq="${i}" aria-label="Больше">+</button></div></div>`; }).join(''); }
function coSum() { const t = total(), f = delFee(); return `<div><span>Товары</span><span>${fmt(t)}</span></div><div><span>${esc(delOpt().label)}</span><span>${f ? fmt(f) : 'Бесплатно'}</span></div><div class="it"><span>Итого</span><span>${fmt(t + f)}</span></div>`; }
const waLink = text => C.whatsapp ? `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(text)}` : '';

function renderCheckout() {
  const B = $('cobox'), E = CO.err;
  if (CO.done) {
    const o = CO.done, wa = waLink(o.text);
    B.innerHTML = `<div class="coh"><span class="t">Заказ принят</span><span class="logo">${esc(C.name)}</span></div>
    <div class="done"><span class="u no">Заказ № ${esc(o.no)}</span><h2>Спасибо, ${esc(o.name)}!</h2>
    <p>${wa ? 'Мы открыли WhatsApp с текстом заказа — нажмите «Отправить». ' : ''}Менеджер проверит наличие и ${esc(C.replyTime || 'скоро')} пришлёт подтверждение и ссылку на оплату в WhatsApp на номер <b style="color:var(--ink);font-weight:400;white-space:nowrap">${esc(o.phone)}</b>.</p>
    <div class="sum" style="max-width:420px;width:100%">${o.sum}</div>
    ${wa ? `<a class="btn f" href="${wa}" target="_blank" rel="noopener">Открыть WhatsApp</a>` : ''}
    <button class="btn${wa ? '' : ' f'}" data-co-close>Вернуться в магазин</button></div>`;
    return;
  }
  B.innerHTML = `<div class="coh"><button class="back" id="coback" aria-label="Назад в корзину">‹</button><span class="t">Оформление</span><span class="logo">${esc(C.name)}</span></div>
  <section class="cs"><h4 class="u">Ваш заказ</h4><div id="coitems" style="display:grid;gap:14px">${coItems()}</div></section>
  <section class="cs"><h4 class="u">Контакты</h4>
   <label class="fld"><span class="u">Имя</span><input id="coname" autocomplete="name" value="${esc(CO.name)}" placeholder="Как к вам обращаться" aria-invalid="${!!E.name}"><span class="err">${E.name || ''}</span></label>
   <label class="fld"><span class="u">Телефон с WhatsApp</span><input id="cophone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(CO.phone)}" placeholder="+7 7XX XXX XX XX" aria-invalid="${!!E.phone}"><span class="err">${E.phone || ''}</span></label>
  </section>
  <section class="cs"><h4 class="u">Получение</h4>
   <div class="opts" role="radiogroup">${DEL.map(d => `<label class="opt ${CO.del === d.id ? 'on' : ''}"><input type="radio" name="del" value="${esc(d.id)}" ${CO.del === d.id ? 'checked' : ''}><span><b>${esc(d.label)}</b>${d.note ? `<small>${esc(d.note)}</small>` : ''}</span><span class="pr">${d.price ? fmt(d.price) : '0 ' + (C.currency || '₸')}</span></label>`).join('')}</div>
   ${delOpt().address ? `<label class="fld"><span class="u">Адрес доставки</span><textarea id="coaddr" rows="2" autocomplete="street-address" placeholder="Улица, дом, квартира" aria-invalid="${!!E.addr}">${esc(CO.addr)}</textarea><span class="err">${E.addr || ''}</span></label>` : ''}
   <label class="fld"><span class="u">Комментарий</span><input id="conote" value="${esc(CO.note)}" placeholder="Необязательно: удобное время, пожелания"></label>
  </section>
  <section class="cs" style="border:0">
   <div class="pay"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5v5m0 3v.01"/></svg><span>Оплата после подтверждения наличия: менеджер пришлёт ссылку на оплату в WhatsApp. Деньги идут напрямую магазину.</span></div>
   <div class="sum" id="cosum">${coSum()}</div>
   <label class="agree"><input type="checkbox" id="coagree" ${CO.agree ? 'checked' : ''}><span>${esc(C.consent || 'Согласен(на) на обработку моих данных для оформления заказа.')}<span class="err" style="display:block">${E.agree || ''}</span></span></label>
  </section>
  <div class="cobar"><div class="in"><button class="btn f" id="cosend">Оформить заказ · <span id="cobtn" style="margin-left:.4em">${fmt(total() + delFee())}</span></button><p class="hint">Регистрация не нужна. ${C.whatsapp ? 'Заказ откроется в WhatsApp — останется нажать «Отправить».' : 'Подтверждение придёт в WhatsApp.'}</p></div></div>`;
}
function coRefresh() {
  if (!$('co').classList.contains('on') || CO.done) return;
  if (!S.cart.length) { closeAll(1); mode = 'cart'; renderCart(); openDrawer('cart'); return; }
  $('coitems').innerHTML = coItems(); $('cosum').innerHTML = coSum(); $('cobtn').textContent = fmt(total() + delFee());
}
function openCheckout() { if (!S.cart.length) return; CO.err = {}; CO.done = null; renderCheckout(); closeAll(1); $('co').classList.add('on'); $('co').scrollTop = 0; lock(true); $('coback').focus(); }

function sendOrder() {
  const E = {}, d = phoneDigits(CO.phone);
  if (CO.name.trim().length < 2) E.name = 'Укажите имя';
  if (!/^7\d{9}$/.test(d)) E.phone = 'Введите номер в формате +7 7XX XXX XX XX';
  if (delOpt().address && CO.addr.trim().length < 5) E.addr = 'Укажите адрес доставки';
  if (!CO.agree) E.agree = 'Нужно согласие, чтобы мы могли связаться с вами';
  CO.err = E;
  if (Object.keys(E).length) { renderCheckout(); const k = Object.keys(E)[0]; const el = $({ name: 'coname', phone: 'cophone', addr: 'coaddr', agree: 'coagree' }[k]); el && el.focus(); return; }
  const no = (C.orderPrefix || 'ORD') + '-' + String(Date.now()).slice(-6), phone = fmtPhone(CO.phone), t = total(), f = delFee(), dl = delOpt();
  const items = S.cart.map(c => { const p = bySku(c.sku); return { sku: p.sku, title: p.title, color: p.color, size: c.s, qty: c.q, price: p.price }; });
  const text = `Здравствуйте! Заказ ${no} с сайта ${C.name || ''}\n\n` +
    items.map((x, i) => `${i + 1}) ${x.title} — ${x.color}, ${sizeLabel(x.size)}, ${x.qty} шт. × ${fmt(x.price)} (арт. ${x.sku})`).join('\n') +
    `\n\n${dl.label}${dl.address ? ': ' + CO.addr.trim() : ''}\nТовары: ${fmt(t)}${f ? `\nДоставка: ${fmt(f)}` : ''}\nИтого: ${fmt(t + f)}\n\nИмя: ${CO.name.trim()}\nТелефон: ${phone}` +
    (CO.note.trim() ? `\nКомментарий: ${CO.note.trim()}` : '');
  const order = { no, created: new Date().toISOString(), name: CO.name.trim(), phone: '+7' + d, delivery: dl.label, address: dl.address ? CO.addr.trim() : '', note: CO.note.trim(), items, goods: t, deliveryFee: f, total: t + f };
  // Записываем заказ в таблицу (лист «Заказы») — без ожидания ответа.
  if (C.sheetApiUrl && C.saveOrdersToSheet !== false) {
    try { fetch(C.sheetApiUrl, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(order), keepalive: true }).catch(() => {}); } catch (e) {}
  }
  // Открываем WhatsApp менеджера с готовым текстом (прямо по нажатию, чтобы телефон не заблокировал).
  if (C.whatsapp) { try { window.open(waLink(text), '_blank', 'noopener'); } catch (e) {} }
  CO.done = { no, name: CO.name.trim(), phone, text, sum: coSum() };
  S.cart = []; persist(); counts(); CO.note = ''; CO.agree = false;
  renderCheckout(); $('co').scrollTop = 0;
}

/* ---------- события ---------- */
function setCat(k) { S.cat = k; $('q').value = ''; renderCats(); renderGrid(); closeAll(); $('catalog').scrollIntoView(); snap(); }
document.addEventListener('click', e => {
  if (e.target === $('scrim')) { closeAll(); return; }
  const t = e.target.closest('[data-cat],[data-cat-name],[data-cols],[data-fav],[data-variant],[data-open],[data-close],[data-sz],[data-iq],[data-dq],[data-rm],[data-co-close],[data-chk-close],#madd,#checkout,#coback,#cosend,#herocta,#retry,#refresh');
  if (!t) return; const d = t.dataset;
  if (d.cat) { setCat(d.cat); return; }
  if (d.catName !== undefined) { const c = D.categories.find(x => x.name.toLowerCase() === d.catName.toLowerCase()); setCat(c ? c.key : 'all'); return; }
  if (d.cols) { S.cols = +d.cols; renderDens(); snap(); return; }
  if (d.fav) { e.stopPropagation(); toggleFav(d.fav); document.querySelectorAll(`[data-fav="${CSS.escape(d.fav)}"]`).forEach(b => b.classList.toggle('on', S.fav.includes(d.fav))); if (mode === 'fav' && $('cart').classList.contains('on')) renderCart(); return; }
  if (d.variant) { const p = bySku(d.variant); if (p) { const top = $('modal').scrollTop; renderModal(p); $('modal').scrollTop = top; } return; }
  if (d.open) { e.stopPropagation(); openModal(d.open); return; }
  if (d.close !== undefined) { if (t.tagName !== 'A') e.preventDefault(); closeAll(); return; }
  if (d.sz) { size = d.sz; $('msz').querySelectorAll('button').forEach(b => b.classList.toggle('on', b === t)); $('merr').textContent = ''; $('mstk').textContent = stockHint(cur, size); return; }
  if (d.iq) { const c = S.cart[+d.iq]; if (c.q + 1 > stockOf(bySku(c.sku), c.s)) { toast(`В наличии только ${stockOf(bySku(c.sku), c.s)} шт.`); return; } c.q++; persist(); counts(); renderCart(); coRefresh(); return; }
  if (d.dq) { const c = S.cart[+d.dq]; c.q > 1 ? c.q-- : S.cart.splice(+d.dq, 1); persist(); counts(); renderCart(); coRefresh(); return; }
  if (d.rm) { S.cart.splice(+d.rm, 1); persist(); counts(); renderCart(); return; }
  if (d.coClose !== undefined) { CO.done = null; closeAll(); return; }
  if (d.chkClose !== undefined) { t.parentElement.remove(); return; }
  if (t.id === 'madd') { if (!size) { $('merr').textContent = 'Выберите размер'; return; } if (addCart(cur.sku, size)) closeAll(); return; }
  if (t.id === 'checkout') { openCheckout(); return; }
  if (t.id === 'coback') { closeAll(1); mode = 'cart'; renderCart(); openDrawer('cart'); return; }
  if (t.id === 'cosend') { sendOrder(); return; }
  if (t.id === 'herocta') { if (D.newKey && D.collections.length > 1) setCat('new'); else $('catalog').scrollIntoView(); return; }
  if (t.id === 'retry') { loadError = ''; renderGrid(); refresh(true); return; }
  if (t.id === 'refresh') { refresh(true); return; }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAll(); if (e.key === 'Enter' && e.target.matches && e.target.matches('.p[data-open]')) openModal(e.target.dataset.open); });
$('co').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'coname') { CO.name = t.value; if (CO.err.name && t.value.trim().length > 1) { delete CO.err.name; t.setAttribute('aria-invalid', 'false'); t.nextElementSibling.textContent = ''; } }
  if (t.id === 'cophone') { const v = fmtPhone(t.value); if (v !== t.value) t.value = v; CO.phone = v; if (CO.err.phone && /^7\d{9}$/.test(phoneDigits(v))) { delete CO.err.phone; t.setAttribute('aria-invalid', 'false'); t.nextElementSibling.textContent = ''; } }
  if (t.id === 'coaddr') CO.addr = t.value;
  if (t.id === 'conote') CO.note = t.value;
});
$('co').addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'del') { CO.del = t.value; delete CO.err.addr; renderCheckout(); const a = $('coaddr'); (a || document.querySelector('#co input[name=del]:checked')).focus(); }
  if (t.id === 'coagree') { CO.agree = t.checked; if (t.checked && CO.err.agree) { delete CO.err.agree; t.nextElementSibling.querySelector('.err').textContent = ''; } }
});
$('co').addEventListener('focusin', e => { if (e.target.id === 'cophone' && !e.target.value) { e.target.value = '+7 '; CO.phone = '+7 '; } });
$('mbtn').onclick = () => openDrawer('menu');
$('cbtn').onclick = () => { mode = 'cart'; renderCart(); openDrawer('cart'); };
$('fbtn').onclick = () => { mode = 'fav'; renderCart(); openDrawer('cart'); };
$('sbtn').onclick = () => { $('catalog').scrollIntoView(); setTimeout(() => { const s = document.querySelector('.srch'); Object.assign(s.style, { display: 'flex', position: 'fixed', left: '16px', right: '16px', top: '80px', width: 'auto', background: '#fff', color: 'var(--ink)', padding: '8px 12px', zIndex: 35 }); $('q').focus(); }, 50); };
$('q').addEventListener('input', () => { renderGrid(); if ($('q').value) $('catalog').scrollIntoView({ block: 'start' }); });
$('q').addEventListener('blur', () => { if (mob() && !$('q').value) document.querySelector('.srch').removeAttribute('style'); });
$('sort').onchange = e => { S.sort = e.target.value; renderGrid(); snap(); };
$('coll').onchange = e => { S.coll = e.target.value; renderGrid(); snap(); };
const hero = $('hero');
function hdr() { $('hdr').classList.toggle('top', scrollY < hero.offsetHeight - 80 && !document.body.classList.contains('lock')); }
addEventListener('scroll', hdr, { passive: true });
let wm = mob(); addEventListener('resize', () => { if (mob() !== wm) { wm = mob(); renderDens(); } });
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('on'); io.unobserve(x.target); } }), { threshold: 0.1 }) : null;
function observe() { document.querySelectorAll('.rv:not(.on)').forEach(el => io ? io.observe(el) : el.classList.add('on')); }

/* ---------- старт ---------- */
function start(d) {
  let ls = {}; try { ls = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (e) {}
  const v = d && Object.keys(d).length ? d : ls;
  if (Array.isArray(v.cart)) S.cart = v.cart.filter(c => c && typeof c.sku === 'string' && c.q > 0);
  if (Array.isArray(v.fav)) S.fav = v.fav.filter(x => typeof x === 'string');
  ['cat', 'coll', 'sort'].forEach(k => { if (typeof v[k] === 'string') S[k] = v[k]; });
  if (v.cols) S.cols = v.cols;
  $('sort').value = S.sort;
  renderStatic(); hdr(); boot(); observe(); snap();
}
if (H && H.ready) H.ready(start); else start(H && H.data ? H.data : {});
})();
