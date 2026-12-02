/* 搬家官網：分頁、估價流程、月曆、報價單。價格公式在 ../shared/quote.js，內容在 content.js */
(function () {
  'use strict';
  const S = window.SITE, P = S.pricing, B = S.brand, Q = window.MoveQuote;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '$' + Math.round(n).toLocaleString('zh-TW');
  const pad2 = Q.pad2;
  const params = new URLSearchParams(location.search);

  // demo mode when no booking URL is set
  const DEMO = !S.bookingUrl;
  $('#demoBar').classList.toggle('hide', !DEMO);
  if (DEMO) { $('#demoBar .in').textContent = 'DEMO'; $('#notifyPreview b').textContent = 'DEMO'; }

  const toast = t => { const el = $('#toast'); el.textContent = t; el.classList.remove('hide'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hide'), 2200); };

  /* ---------- 店家資料 ---------- */
  $$('[data-t]').forEach(el => { el.textContent = B[el.dataset.t] || ''; });
  $$('[data-href]').forEach(el => { el.href = B[el.dataset.href] || '#'; });

  /* ---------- 日期小工具 ---------- */
  const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const WEEK = '日一二三四五六';
  const dateText = s => { if (!s) return ''; const d = new Date(s + 'T00:00'); return `${d.getMonth() + 1}/${pad2(d.getDate())}（${WEEK[d.getDay()]}）`; };
  const TOMORROW = ymd(addDays(new Date(), 1));

  /* ---------- 哪幾天、哪些時間已經有安排 ----------
     正式版：App 會把「只有時間、沒有內容」的資料寫到 Firebase，官網讀它。
     demo mode uses sample data. */
  let AVAIL = {};
  async function loadAvail() {
    try {
      const r = await fetch(S.availabilityUrl, { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      AVAIL = JSON.parse((j.fields && j.fields.json && j.fields.json.stringValue) || '{}');
      refresh();
    } catch (e) { console.warn('讀不到已滿日期，先全部顯示可約', e); }
  }
  if (!DEMO && S.availabilityUrl) loadAvail();
  if (DEMO) {
    const t = new Date();
    AVAIL = {
      [ymd(addDays(t, 1))]: { off: true },
      [ymd(addDays(t, 2))]: { jobs: 2, busy: [[8, 11], [13, 16]] },
      [ymd(addDays(t, 3))]: { jobs: 1, busy: [[8, 11.5]] },
      [ymd(addDays(t, 4))]: { jobs: 1, busy: [[13, 16]] },
      [ymd(addDays(t, 6))]: { jobs: 1, busy: [[9, 12], [18, 20]] },
    };
    const info = [[1, '休息'], [2, '排滿'], [3, '上午有工作'], [4, '下午有工作'], [6, '上午有工作、晚上有私人行程']]
      .map(([n, x]) => `${dateText(ymd(addDays(t, n)))} ${x}`).join('；');
    $('#demoBar .in').insertAdjacentHTML('beforeend', `<br>假行事曆：${esc(info)}`);
  }

  /* =========================================================
     分頁
     ========================================================= */
  const VIEWS = ['home', 'quote', 'gallery', 'used', 'about'];
  function go(v, keepScroll) {
    if (v === 'clear') { v = 'quote'; setTimeout(() => pickSvc('haul')); }
    if (!VIEWS.includes(v)) v = 'home';
    VIEWS.forEach(x => $('#v-' + x).classList.toggle('hide', x !== v));
    $$('.tabs a').forEach(a => { if (a.dataset.go === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#mbar').classList.toggle('hide', v === 'quote');
    document.body.className = 'page-' + v;
    try { history.replaceState(null, '', location.pathname + location.search + '#' + v); } catch (e) { /* 預覽環境可能不允許 */ }
    if (!keepScroll) window.scrollTo(0, 0);
    if (v === 'quote') showStep(step);
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-go]'); if (!a) return;
    e.preventDefault(); go(a.dataset.go);
    if (a.dataset.svc) pickSvc(a.dataset.svc);
  });

  /* =========================================================
     首頁內容
     ========================================================= */
  const ICON = {
    box: '<path d="M3 9l9-5 9 5v10H3z"/><path d="M8 13h8M12 9v8"/>',
    truck: '<path d="M2 7h12v9H2zM14 10h4l3 3v3h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    bin: '<path d="M4 7h16l-2 13H6z"/><path d="M9 7V4h6v3"/>',
    tool: '<path d="M4 20l6-6M14 4l6 6-8 8-6-6z"/>',
    pack: '<rect x="4" y="6" width="16" height="12" rx="1"/><path d="M4 10h16"/>',
    home: '<path d="M3 21V9l9-6 9 6v12"/><path d="M9 21v-6h6v6"/>',
  };
  $('#belt').innerHTML = S.services.map(s => `<span><svg viewBox="0 0 24 24" fill="none" stroke="#0f2747" stroke-width="2" aria-hidden="true">${ICON[s.icon] || ''}</svg>${esc(s.title)}</span>`).join('');

  /* ---------- 後台內容：封面照、搬家實錄、評論、二手家具 ----------
     先用 content.js 的示範內容；讀到後台存的 content.json 就換成真的。 */
  let fromCms = false;
  // 後台上傳的照片路徑是 uploads/xxx.jpg，放在 GitHub
  const filesBase = location.hostname.endsWith('github.io') ? '' : S.contentFilesBase;
  const pic = p => !p ? '' : /^uploads\//.test(p) ? filesBase + p : p;

  async function loadCms() {
    try {
      const r = await fetch(filesBase + 'data/content.json', { cache: 'no-store' });
      if (!r.ok) return;
      const c = await r.json();
      for (const k of ['videos', 'cases', 'reviews', 'used']) if (Array.isArray(c[k])) S[k] = c[k];
      if (c.catOverride) S.catOverride = c.catOverride;
      if (c.hero) S.hero = c.hero;
      if (c.about && typeof c.about === 'object') S.about = c.about;
      fromCms = true;
      renderContent();
    } catch (e) { /* 還沒有後台內容，先用示範內容 */ }
  }

  // 貼文分類（依內容關鍵字自動判斷，優先順序由上到下）
  const CATS = [['一條龍', /一條龍/], ['清運', /清運|垃圾|回收|廢棄|二手/], ['清潔', /清潔/], ['倉儲', /倉庫|倉儲|存放|儲存/], ['企業', /企業|公司行號|合作廠商|辦公室/]];
  let customCats = [];                                          // 老闆在 APP 新增的分類
  const catNames = () => ['一條龍', '搬家', '清運', '清潔', '倉儲', '企業'].concat(customCats);
  const tagRe = () => new RegExp('#(' + catNames().join('|') + ')\\s*', 'g');   // 在粉專貼文裡加上 #清運 這類標籤＝指定分類
  const catOf = (t, id) => { const o = (S.catOverride || {})[id]; if (o) return o; const m = String(t).match(new RegExp('#(' + catNames().join('|') + ')')); if (m) return m[1]; for (const [n, re] of CATS) if (re.test(t)) return n; return '搬家'; };
  let galCat = '全部';

  // 粉專同步：影片＋搬家貼文直接從粉專來（失敗就維持原本內容）
  async function loadFeed() {
    if (!S.feedUrl) return;
    try {
      const r = await fetch(S.feedUrl + '/feed');
      const j = await r.json();
      // 老闆在 APP 指定的分類（public/feedcats）
      try {
        const u = (S.availabilityUrl || '').replace(/availability$/, 'feedcats');
        if (u) { const d = await fetch(u, { cache: 'no-store' }).then(x => x.ok ? x.json() : {}); const m = JSON.parse((d.fields && d.fields.json && d.fields.json.stringValue) || '{}'); customCats = Array.isArray(m._cats) ? m._cats : []; delete m._cats; S.catOverride = Object.assign({}, S.catOverride, m); }
      } catch (e) { /* 沒有就用自動分類 */ }
      if (!j.ok) return;
      const img = x => S.feedUrl + '/img/' + x.id;
      j.videos.concat(j.cases).forEach(x => { x.cat = catOf(x.text, x.id); x.text = x.text.replace(tagRe(), '').trim(); });
      const head = t => String(t).split('\n')[0].replace(/^[^\u4e00-\u9fa5A-Za-z0-9【]+/, '').slice(0, 40);
      if ((j.videos || []).length) S.videos = j.videos.map(x => ({ img: img(x), title: head(x.text), url: x.url, cat: x.cat }));
      if ((j.cases || []).length) S.cases = j.cases.map(x => ({ img: img(x), post: x.text, url: x.url, cat: x.cat }));
      fromCms = true;
      renderContent();
    } catch (e) { /* 連不到粉專就用原本的 */ }
  }

  // 關於我們：後台（記帳 App → 編輯官網內容）有填就用後台的，沒填就維持網頁上的預設內容
  function renderAbout() {
    const A = S.about; if (!A) return;
    if (A.photo) { const im = $('#aboutImg'); im.src = pic(A.photo); im.removeAttribute('width'); im.removeAttribute('height'); }
    if (A.hi) $('#aboutHi').textContent = A.hi;
    if (A.text) $('#aboutText').innerHTML = String(A.text).split(/\n\s*\n|\n/).filter(t => t.trim()).map(t => `<p>${esc(t.trim())}</p>`).join('');
    const pts = Array.isArray(A.points) ? A.points : String(A.points || '').split('\n');
    const clean = pts.map(t => String(t).trim()).filter(Boolean);
    if (Array.isArray(A.points) || A.points) {
      $('#aboutPts').innerHTML = clean.map(t => `<li>${esc(t)}</li>`).join('');
      $('#aboutPts').classList.toggle('hide', !clean.length);
    }
  }

  function renderContent() {
    const demoBadge = fromCms ? '' : '<span class="badge">示範</span>';
    if (S.hero) $('.hero-img').style.backgroundImage = `url("${pic(S.hero)}")`;
    renderAbout();
    // 手機版：依主圖本身的長寬比顯示，橫幅上的字才不會被左右裁掉
    const reelsHTML = list => list.map(v => {
      const inner = `<img src="${esc(pic(v.img))}" alt="" loading="lazy"><span class="play" aria-hidden="true"></span>${demoBadge}<span class="cap">${esc(v.title)}</span>`;
      const bg = `style="--bg:url('${esc(pic(v.img))}')"`;
      return v.url ? `<a class="reel" ${bg} href="${esc(v.url)}" target="_blank" rel="noopener" aria-label="${esc(v.title)}">${inner}</a>` : `<div class="reel" ${bg}>${inner}</div>`;
    }).join('');
    const postParts = c => { const L = String(c.post || '').trim().split(/\n+/); return { t: L[0] || '', b: L.slice(1).join('\n') }; };
    const caseTitle = c => c.post ? postParts(c).t : (c.from ? c.from + ' → ' + c.to : c.to);
    const caseTags = c => [c.type, c.floors, c.trucks, c.hours].filter(Boolean);
    // 分類按鈕（只有粉專同步來的內容才有分類）
    const cats = ['全部', ...catNames().filter(n => S.videos.concat(S.cases).some(x => x.cat === n))];
    if (!cats.includes(galCat)) galCat = '全部';
    const inCat = x => galCat === '全部' || !x.cat || x.cat === galCat;
    $('#galCats').classList.toggle('hide', cats.length < 3);
    $('#galCats').innerHTML = cats.map(n => `<button type="button" class="cat${n === galCat ? ' on' : ''}" data-cat="${n}">${n}</button>`).join('');
    const vList = S.videos.filter(inCat), cList = S.cases.filter(inCat);
    $('#reelsAll').innerHTML = vList.length ? reelsHTML(vList) : '<div class="empty">這類影片準備中。</div>';
    $('#casesAll').innerHTML = cList.map(c => `<article class="case">
        <div class="frame" style="--bg:url('${esc(pic(c.img))}')"><img src="${esc(pic(c.img))}" alt="${esc(caseTitle(c))}" loading="lazy"></div>
        <div class="case-b">
          <div class="route">${c.post ? esc(caseTitle(c)) : (c.from ? esc(c.from) + '<span aria-hidden="true">→</span>' : '') + esc(c.to)}${fromCms ? '' : '<em class="badge">示範</em>'}</div>
          <div class="tags">${caseTags(c).map(t => `<span>${esc(t)}</span>`).join('')}</div>
          <p style="white-space:pre-line">${esc(c.post ? postParts(c).b : c.text)}</p>${c.url ? `<a class="case-more" href="${esc(c.url)}" target="_blank" rel="noopener">到粉專看原文 →</a>` : ''}
        </div></article>`).join('') || '<div class="empty">這類案例準備中。</div>';

    $('#casesTitle').classList.toggle('hide', !cList.length);
    $('#casesAll').classList.toggle('hide', !cList.length);

    // 首頁：影片橫列（最多 4 支）＋貼文三張＋看更多
    const fv = S.videos.slice(0, 4), fc = S.cases.slice(0, 3);
    $('#featureHome').innerHTML = (fv.length ? `<div class="reels">${reelsHTML(fv)}</div>` : '') +
      (fc.length ? `<div class="f-cases">${fc.map(c => `
        <a class="f-case" href="#gallery" data-go="gallery">
          <span class="frame" style="--bg:url('${esc(pic(c.img))}')"><img src="${esc(pic(c.img))}" alt="" loading="lazy"></span>
          <span class="f-txt"><b>${esc(caseTitle(c))}</b><small>${esc(c.post ? '' : caseTags(c).slice(0, 3).join('・'))}</small></span>
        </a>`).join('')}</div>` : '') +
      `<a class="btn btn-n f-more" href="#gallery" data-go="gallery">看更多搬家實錄 →</a>`;

    $('#reviewSec').classList.toggle('hide', !S.reviews.length);
    // 每則評論都能點去 Google 看原文（有個別評論網址就用它，沒有就開 Google 地圖的評論頁）
    $('#reviews').innerHTML = S.reviews.map(r => `<blockquote><div class="stars" aria-label="5 顆星">★★★★★</div><p>${esc(r.text)}</p><cite>${esc(r.name)}・<a class="rev-src" href="${esc(r.url || B.googleMapsUrl || '')}" target="_blank" rel="noopener">在 Google 看原文</a></cite></blockquote>`).join('');

    // 二手家具：還沒賣掉的排前面；全部賣完就顯示「已銷售完畢」
    const onSale = S.used.filter(u => !u.sold);
    const used = [...onSale, ...S.used.filter(u => u.sold)];
    $('#usedList').innerHTML = (onSale.length ? '' : `<div class="empty" style="margin-bottom:14px">目前已銷售完畢。想找特定家具可以 <a href="${esc(B.lineUrl)}" target="_blank" rel="noopener">LINE 詢問</a>，有貨會通知你。</div>`)
      + (used.length ? `<div class="cards">${used.map(u => `<div class="card used${u.sold ? ' sold' : ''}">${u.img ? `<div class="u-img"><img src="${esc(pic(u.img))}" alt="${esc(u.title)}" loading="lazy">${u.sold ? '<span class="sold-tag">已售出</span>' : ''}</div>` : ''}<b>${esc(u.title)}</b><p class="hint">${esc(u.text)}</p>${u.price ? `<b class="num price">${money(u.price)}</b>` : ''}</div>`).join('')}</div>` : '');
  }
  renderContent();
  $('#galCats').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) { galCat = b.dataset.cat; renderContent(); } });
  loadCms().then(loadFeed);

  $('#faqList').innerHTML = S.faq.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');

  /* =========================================================
     估價：第 1 步（搬家內容）
     ========================================================= */
  $('#carry').innerHTML = S.carry.map((c, i) => `<label><input type="radio" name="carry" value="${c.id}" ${i === 0 ? 'checked' : ''}><i>${c.label}<small>${c.hint}</small></i></label>`).join('');
  $('#loads').innerHTML = P.loads.map(l => `<label><input type="radio" name="load" value="${l.id}" ${l.id === 'half' ? 'checked' : ''}><i>${l.label}<small>${l.hint}</small></i></label>`).join('');

  const cityOpts = TW_PLACES.CITIES.map(c => `<option>${c}</option>`).join('');
  $('#fromCity').innerHTML = cityOpts; $('#toCity').innerHTML = cityOpts;
  function fillDist(city, sel) {
    sel.innerHTML = TW_PLACES.districtsOf(city).map(d => `<option>${d}</option>`).join('');
  }
  fillDist('台中市', $('#fromDist'));
  fillDist('台中市', $('#toDist'));
  $('#fromDist').value = '西屯區'; $('#toDist').value = '北屯區';
  $('#fromCity').onchange = e => { fillDist(e.target.value, $('#fromDist')); askRoute(); refresh(); };
  $('#toCity').onchange = e => { fillDist(e.target.value, $('#toDist')); askRoute(); refresh(); };
  $('#fromDist').addEventListener('change', () => askRoute());
  $('#toDist').addEventListener('change', () => askRoute());
  $('#fromAddr').addEventListener('input', () => askRoute());
  $('#toAddr').addEventListener('input', () => askRoute());

  // 兩邊地址都有填 → 用開車路線算公里；查不到就用區域估算
  let route = { state: 'none', km: null, key: '' };
  let routeTimer = null;
  function askRoute() {
    clearTimeout(routeTimer);
    const from = { city: $('#fromCity').value, dist: $('#fromDist').value, addr: $('#fromAddr').value.trim() };
    const to = { city: $('#toCity').value, dist: $('#toDist').value, addr: $('#toAddr').value.trim() };
    const key = JSON.stringify([from, to].map(x => [x.city, x.dist, MoveRoute.roadOnly(x.addr)]));
    if (!from.addr || !to.addr) { route = { state: 'none', km: null, key }; refresh(); return; }
    if (key === route.key && route.state !== 'none') return;
    route = { state: 'loading', km: null, key };
    refresh();
    routeTimer = setTimeout(async () => {
      const km = await MoveRoute.drivingKm(from, to);
      if (route.key !== key) return; // 地址又改了，這次的結果不用
      route = km ? { state: 'ok', km, key } : { state: 'fail', km: null, key };
      refresh();
    }, 900);
  }

  const floorOpts = '<option value="elev">有電梯</option>' + [...Array(P.maxFloor)].map((_, i) => `<option value="${i + 1}">${i + 1} 樓${i ? '（沒電梯）' : ''}</option>`).join('');
  $('#fromFloor').innerHTML = floorOpts; $('#toFloor').innerHTML = floorOpts;
  $('#extras').innerHTML = S.extras.map(x => `<label><input type="checkbox" name="extras" value="${x.id}"> ${x.label}</label>`).join('');
  $('#heard').innerHTML = '<option value="">請選擇</option>' + S.sources.map(s => `<option>${s}</option>`).join('');

  // 大型物品：點一下加入，可以選尺寸和數量
  let bigItems = [];
  let bigSeq = 0;
  $('#bigAdd').innerHTML = S.bigItemTypes.map(t => `<button type="button" class="add" data-add="${t.id}">＋ ${t.label}</button>`).join('');
  $('#bigAdd').addEventListener('click', e => {
    const b = e.target.closest('[data-add]'); if (!b) return;
    const t = S.bigItemTypes.find(x => x.id === b.dataset.add);
    bigItems.push({ key: ++bigSeq, type: t.id, size: t.sizes[0] || '', qty: 1, name: '' });
    renderBig(); refresh();
  });
  function renderBig() {
    $('#bigList').innerHTML = bigItems.map(it => {
      const t = S.bigItemTypes.find(x => x.id === it.type);
      const sizeUI = t.sizes.length
        ? `<select data-k="${it.key}" data-f="size" aria-label="${t.label}尺寸">${t.sizes.map(s => `<option ${s === it.size ? 'selected' : ''}>${s}</option>`).join('')}</select>`
        : `<div class="other"><input data-k="${it.key}" data-f="name" placeholder="什麼東西" value="${esc(it.name)}" maxlength="20"><input data-k="${it.key}" data-f="size" placeholder="大概尺寸" value="${esc(it.size)}" maxlength="20"></div>`;
      return `<div class="bi"><b>${t.label}</b>${sizeUI}<div class="qty"><button type="button" data-k="${it.key}" data-q="-1" aria-label="減少">−</button><output>${it.qty}</output><button type="button" data-k="${it.key}" data-q="1" aria-label="增加">＋</button></div><button type="button" class="del" data-k="${it.key}" data-del aria-label="移除${t.label}">✕</button></div>`;
    }).join('');
  }
  $('#bigList').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const it = bigItems.find(x => x.key === +b.dataset.k); if (!it) return;
    if (b.hasAttribute('data-del')) bigItems = bigItems.filter(x => x !== it);
    else it.qty = Math.min(it.type === 'box' ? 200 : 20, Math.max(1, it.qty + +b.dataset.q));
    renderBig(); refresh();
  });
  const onBigEdit = e => {
    const el = e.target; const it = bigItems.find(x => x.key === +el.dataset.k); if (!it) return;
    it[el.dataset.f] = el.value;
    if (el.tagName === 'SELECT') { refresh(); } // 尺寸變了，材積跟著變
  };
  $('#bigList').addEventListener('input', onBigEdit);
  $('#bigList').addEventListener('change', onBigEdit);
  const bigText = () => bigItems.map(it => {
    const t = S.bigItemTypes.find(x => x.id === it.type);
    const name = it.type === 'other' ? (it.name || '其他') : t.label;
    return `${name}${it.size ? `（${it.size}）` : ''} × ${it.qty}`;
  });

  /* =========================================================
     估價：第 2 步（月曆＋時段）
     ========================================================= */
  // 客人只選「希望時段」，實際幾點由老闆決定；價格用時段的第一個小時算（晚上 = 16:00 起）
  // 晚上時段可以選幾點開始（選多晚加多少）
  let mode = 'move'; // move 搬家／haul 清運／clean 清潔：三種共用同一套 4 步驟
  const jobHrs = () => mode === 'move' ? Q.jobHours(readInput(), P) : 2;
  let selDate = '', selSlot = '', selNight = '';
  const slotHour = () => {
    const s = S.slots.find(x => x.id === selSlot); if (!s) return '';
    return s.pickHour && selNight !== '' ? selNight : s.hours[0];
  };
  const calStart = new Date(); calStart.setDate(1);
  let calOffset = 0; // 從這個月開始，最多看 3 個月後
  const MAX_MONTHS = 3;

  function dayStatus(d, hours) {
    if (d < TOMORROW) return { cls: 'past', label: '' };
    const day = AVAIL[d];
    if (day && day.off) return { cls: 'full', label: '休' };
    const free = S.slots.filter(s => Q.firstFreeHour(day, s, hours, P) !== null).map(s => s.id);
    if (!free.length) return { cls: 'full', label: '滿' };
    if (free.includes('am') && free.includes('pm')) return { cls: 'ok', label: '可約' };
    return { cls: 'few', label: '少量' };
  }

  // 最近 6 個可以約的日子，做成大按鈕
  function renderQuick() {
    const hours = jobHrs();
    const list = [];
    for (let i = 1; list.length < 6 && i < 60; i++) {
      const d = ymd(addDays(new Date(), i));
      const st = dayStatus(d, hours);
      if (st.cls === 'ok' || st.cls === 'few') list.push([d, st]);
    }
    $('#quickDates').innerHTML = list.map(([d, st]) => {
      const x = new Date(d + 'T00:00');
      return `<button type="button" data-d="${d}" class="${st.cls}${d === selDate ? ' sel' : ''}"><small>星期${WEEK[x.getDay()]}</small><b>${x.getMonth() + 1}/${x.getDate()}</b><span>${st.cls === 'ok' ? '可以約' : '剩少數時段'}</span></button>`;
    }).join('');
  }

  function renderCal() {
    const hours = jobHrs();
    const first = new Date(calStart); first.setMonth(first.getMonth() + calOffset);
    const y = first.getFullYear(), m = first.getMonth();
    $('#calTitle').textContent = `${y} 年 ${m + 1} 月`;
    $('#calPrev').disabled = calOffset <= 0;
    $('#calNext').disabled = calOffset >= MAX_MONTHS;
    const days = new Date(y, m + 1, 0).getDate();
    let html = '<span class="blank"></span>'.repeat(first.getDay());
    for (let i = 1; i <= days; i++) {
      const d = `${y}-${pad2(m + 1)}-${pad2(i)}`;
      const st = dayStatus(d, hours);
      const dis = st.cls === 'past' || st.cls === 'full';
      html += `<button type="button" data-d="${d}" class="${st.cls}${d === selDate ? ' sel' : ''}" ${dis ? 'disabled' : ''} aria-label="${m + 1} 月 ${i} 日${st.cls === 'full' ? '，' + (st.label === '休' ? '休息' : '已滿') : st.cls === 'few' ? '，剩少數時段' : ''}">${i}${st.label ? `<small>${st.label}</small>` : ''}</button>`;
    }
    $('#calGrid').innerHTML = html;
  }
  $('#calPrev').onclick = () => { calOffset--; renderCal(); };
  $('#calNext').onclick = () => { calOffset++; renderCal(); };
  const pickDate = e => {
    const b = e.target.closest('[data-d]'); if (!b || b.disabled) return;
    selDate = b.dataset.d;
    // 跳到那個月
    const d = new Date(selDate + 'T00:00');
    calOffset = (d.getFullYear() - calStart.getFullYear()) * 12 + d.getMonth() - calStart.getMonth();
    refresh();
    $('#slotCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('#calGrid').addEventListener('click', pickDate);
  $('#quickDates').addEventListener('click', pickDate);

  // 時段：客人選「希望」的時段；行事曆上已有安排的時段標示出來，但還是可以選，老闆再確認
  function renderSlots() {
    const hours = jobHrs();
    const day = AVAIL[selDate];
    $('#slotCard').classList.toggle('hide', !selDate);
    if (!selDate) return;
    $('#pickedDate').innerHTML = `你選的日期：<b>${dateText(selDate)}</b>`;
    const busy = s => !s.hours.some(h => Q.canBook(day, h, hours, P).ok);
    $('#slots').innerHTML = S.slots.map(s => `<label><input type="radio" name="slot" value="${s.id}" ${s.id === selSlot ? 'checked' : ''}><i>${s.label}<small>${s.range}</small>${busy(s) ? '<em>可能已有安排</em>' : s.extra ? `<em>${s.extra}</em>` : ''}</i></label>`).join('');
    const slot = S.slots.find(s => s.id === selSlot);
    const pick = !!(slot && slot.pickHour);
    $('#nightWrap').classList.toggle('hide', !pick);
    if (pick) {
      if (selNight === '') selNight = slot.hours[0];
      $('#nightHours').innerHTML = slot.hours.map(h => `<label><input type="radio" name="nightHour" value="${h}" ${h === selNight ? 'checked' : ''}><i>${pad2(h)}:00</i></label>`).join('');
    }
  }
  $('#slots').addEventListener('change', e => { selSlot = e.target.value; refresh(); });
  $('#nightHours').addEventListener('change', e => { selNight = +e.target.value; refresh(); });

  /* =========================================================
     讀資料、算價格
     ========================================================= */
  const radio = name => (document.querySelector(`input[name="${name}"]:checked`) || {}).value;
  function readInput() {
    const fromCity = $('#fromCity').value, toCity = $('#toCity').value;
    const fromDist = $('#fromDist').value, toDist = $('#toDist').value;
    return {
      carry: radio('carry'), load: radio('load'),
      fromCity, fromDist, toCity, toDist,
      km: route.state === 'ok' ? route.km : Q.estimateKm(fromCity, fromDist, toCity, toDist),
      fromFloor: $('#fromFloor').value, toFloor: $('#toFloor').value,
      bigItems: Q.bigCount(bigItems, S.bigItemTypes),
      boxes: radio('boxes') === '1',
      raise: Q.needsRaise(bigItems, S.bigItemTypes, P),
      pack: $('#pack').checked, restore: $('#restore').checked,
      extras: $$('#extras input:checked').map(i => i.value),
      date: selDate, hour: slotHour(),
    };
  }

  // 材積：大型物品佔平車多少
  const volPct = () => Q.itemsPercent(bigItems, S.bigItemTypes, P);
  const volAdvice = () => Q.loadAdvice(volPct(), radio('load'), P);
  const loadLabel = id => (P.loads.find(l => l.id === id) || {}).label;
  // 客人選的車能裝多少「台平車」：半車 0.5、一車 1、兩車 2、三車 3、不確定 → 以一車算
  const loadTrucks = () => { const l = P.loads.find(x => x.id === radio('load')); return !l ? 1 : l.rangeOf ? 1 : l.id === 'half' ? 0.5 : l.trucks; };
  function renderVol() {
    const pct = volPct();
    $('#volBox').classList.toggle('hide', !bigItems.length);
    if (!bigItems.length) return;
    const adv = volAdvice();
    const unknown = radio('load') === 'unknown';
    $('#volBar').classList.toggle('hide', unknown);
    $('#raiseMsg').classList.toggle('hide', !Q.needsRaise(bigItems, S.bigItemTypes, P));
    const msg = $('#volMsg');
    if (unknown) {   // 選「不確定」：不跟任何一種車比，只說大約多少，到現場再判斷
      $('#volHead').textContent = '這些東西大約相當於';
      $('#volPct').textContent = `${(pct / 100).toFixed(1)} 台平車`;
      $('#volSub').textContent = '';
      msg.className = 'vol-msg ok';
      msg.textContent = '你選了「不確定」，我們到現場再幫你判斷。';
      return;
    }
    const cap = loadTrucks();
    const use = Math.round(pct / cap);            // 佔「你選的車」的百分比
    const lab = loadLabel(radio('load')) || '一車';
    $('#volHead').textContent = `這些東西大約佔你選的「${lab}」`;
    $('#volPct').textContent = `約 ${use}%`;
    $('#volSub').textContent = cap === 1 ? '' : pct >= 10 ? `（相當於 ${(pct / 100).toFixed(1)} 台平車的量）` : `（約一台平車的 ${Math.round(pct)}%）`;
    $('#volFill').style.width = Math.min(100, use / 1.2) + '%';
    $('#volFill').className = use > P.truck.maxPct ? 'more' : 'ok';
    msg.className = 'vol-msg ' + adv.level;
    msg.textContent = adv.level === 'ok' ? `選「${lab}」放得下，紙箱雜物也要算進去喔。`
      : `東西有點多，建議選「${loadLabel(adv.suggest)}」，疊太滿容易壓壞東西。`;
  }

  // 車數：客人沒自己動過，就依大型物品自動建議；動過就尊重他的選擇
  let loadTouched = false, lastLoad = '';
  $('#loads').addEventListener('change', () => { loadTouched = true; });
  const setLoad = id => { const el = document.querySelector(`#loads input[value="${id}"]`); if (el) { el.checked = true; lastLoad = id; } };
  // 再點一次已選的車數：取消選取，回到「依物品自動建議」（第一次點自動建議的那一車＝鎖定它）
  $('#loads').addEventListener('click', e => {
    const inp = e.target; if (!(inp instanceof HTMLInputElement)) return;
    if (inp.value === lastLoad && loadTouched) { inp.checked = false; loadTouched = false; lastLoad = ''; refresh(); }
    else if (inp.value === lastLoad) { loadTouched = true; renderLoadHint(); }
    else lastLoad = inp.value;
  });
  function renderLoadHint() {
    const el = $('#loadHint');
    if (!bigItems.length) { el.textContent = '先選上面的大型家具、家電，我們會幫你估要幾車；也可以自己改。不確定就選「不確定」。'; return; }
    const pct = volPct(), sug = Q.suggestLoad(pct, P), cur = radio('load');
    const flat = `約佔一台平車的 ${pct}%`;
    if (cur === sug || cur === 'unknown') el.textContent = `依你選的東西，我們估「${loadLabel(sug)}」比較剛好（${flat}）。紙箱、雜物也要算進去，可以自己改。`;
    else el.textContent = `你選了「${loadLabel(cur)}」；依你選的東西，我們建議「${loadLabel(sug)}」（${flat}），可以自己決定。`;
    if (pct > P.truck.maxPct * 3) el.textContent += ' 東西很多，建議傳照片讓我們看一下。';
    if (loadTouched) el.textContent += ' 再點一次已選的車數，可以取消、回到自動建議。';
  }

  let current = null;
  function refresh() {
    if (mode !== 'move') { renderQuick(); renderCal(); renderSlots(); return; }
    if (!loadTouched) setLoad(bigItems.length ? Q.suggestLoad(volPct(), P) : 'half');
    renderVol(); renderLoadHint();
    const input = readInput();
    $('#floorRow').classList.toggle('hide', input.carry === '1');
    const kmEl = $('#kmHint');
    kmEl.className = 'km ' + route.state;
    kmEl.textContent = route.state === 'ok' ? `依地址的開車路線：約 ${input.km} 公里`
      : route.state === 'loading' ? '正在用地址計算距離…'
      : route.state === 'fail' ? `地址查不到，先用區域估算：約 ${input.km} 公里（我們會再確認）`
      : `依區域估算：約 ${input.km} 公里，填上地址會更準。`;
    $('#boxHint').textContent = input.boxes ? `箱子會先送到府，送箱時收押金 ${money(P.boxes.deposit)}，收回紙箱時歸還。` : '';
    renderQuick(); renderCal(); renderSlots();
    const hours = Q.jobHours(input, P);
    const q = Q.quote(input, P);
    const code = Q.serviceCode(input, P);
    current = { input, q, hours, code };
    if (step === 3) renderQuoteCard();
  }
  /* 客人看到的費用一律是區間：精準金額的 90%～110%（總價四捨五入到 roundTo，明細四捨五入到 10） */
  const R_LO = 0.9, R_HI = 1.1;
  const shownLow = n => Math.round(n * R_LO / P.roundTo) * P.roundTo;
  const shownHigh = n => Math.round(n * R_HI / P.roundTo) * P.roundTo;
  const priceText = q => `${money(shownLow(q.low))}～${money(shownHigh(q.high))}`;
  const lineRange = l => `${money(Math.round(l.min * R_LO / 10) * 10)}～${money(Math.round(l.max * R_HI / 10) * 10)}`;
  $('#s1').addEventListener('change', e => { refresh(); });

  /* =========================================================
     報價單（照老闆的報價文案）
     ========================================================= */
  const placeName = (city, dist) => (city === '台中市' ? dist : city + (dist || ''));
  function renderQuoteCard() {
    const { input, q } = current;
    const C = S.quoteCopy;
    const load = P.loads.find(l => l.id === input.load);
    const full = input.carry === '3';
    const slot = S.slots.find(s => s.id === selSlot);
    const included = [...C.includes[input.carry]];
    if (full && input.bigItems) included.push('大型物品包裝');
    if (input.raise) included.push('加高車篷（冰箱比平車高）');
    if (input.boxes) included.push('免費環保箱借用・送到府');
    if (input.pack) included.push(`代客打包（2 人 ${P.pack.minHours} 小時）`);
    if (input.restore) included.push(`代客歸位（2 人 ${P.restore.minHours} 小時）`);
    const extrasLabels = input.extras.map(id => S.extras.find(x => x.id === id).label);
    const notes = [];
    if (input.boxes) notes.push(`環保箱：送箱時收押金 ${money(P.boxes.deposit)}，收回紙箱時歸還；取消搬家押金不退。搬完 ${P.boxes.days} 天內歸還，延長每天 +${money(P.boxes.extraPerDay)}。`);
    if (input.pack || input.restore) notes.push(`打包、歸位先算 2 小時，現場超過每小時 +${money(P.pack.extraPerHour)}。`);
    if (input.load === 'unknown') notes.push('東西多少還不確定，先用半車到一車估，到現場再幫您看。');
    if (bigItems.length) notes.push('大型物品：' + bigText().join('、'));

    $('#qcard').innerHTML = `
      <div class="qc-head"><img src="images/logo.png" alt=""><div><h3>${esc(B.truck)}｜預估報價單</h3><small>${esc(B.name)}・${esc(B.slogan)}</small></div></div>
      <div class="qc-body">
        <div class="qc-price">
          <div class="lbl">💰 本次搬家費用</div>
          <div class="who">${full ? '全程由師傅協助搬運' : '司機開車，物品自行上下貨'}</div>
          <div class="big"><span class="pt" aria-hidden="true">👉</span> ${priceText(q)}</div>
          <div class="when">${selDate ? `${dateText(selDate)} 希望${slot ? slot.label : ''}${slot && slot.pickHour ? ` ${pad2(slotHour())}:00 開始` : ''}<br>` : ''}${esc(placeName(input.fromCity, input.fromDist))} → ${esc(placeName(input.toCity, input.toDist))}（約 ${input.km} 公里）</div>
        </div>
        <p class="qc-fit">這是線上預估費用區間（實際以現場狀況為準），留下聯絡方式後，我們確認細節會再給您正式報價單。</p>
        <div class="qc-sec"><h4>包含：</h4><ul>${included.map(t => `<li class="ck">${esc(t)}</li>`).join('')}</ul></div>
        ${notes.length ? `<div class="qc-note">${notes.map(esc).join('<br>')}</div>` : ''}
        <div class="qc-sec"><h4>📌 可能產生的額外費用</h4><ul>${C.possibleExtras.map(t => `<li class="dot">${esc(t)}</li>`).join('')}</ul>
          ${extrasLabels.length ? `<p>「${esc(extrasLabels.join('、'))}」加 LINE 傳照片，我們馬上幫您估價。</p>` : ''}
          <p>${esc(C.promise)}</p></div>
        <details class="qc-calc"><summary>看費用怎麼算</summary><ul>${q.lines.map(l => `<li><span>${esc(l.label)}</span><b>${lineRange(l)}</b></li>`).join('')}</ul></details>
        <div class="qc-sec services"><h4>😊 其他搬家服務</h4><ul>${C.otherServices.map(t => `<li class="dot">${esc(t)}</li>`).join('')}</ul></div>
        <p class="qc-closing">${esc(C.closing)}</p>
      </div>`;
  }

  /* =========================================================
     步驟切換
     ========================================================= */
  let step = 1;
  const NEXT_TEXT = { 1: '下一步：選日期', 2: '看報價單', 3: '留聯絡方式並獲取正式估價單', 4: '送出並加 LINE' };
  const nextText = n => mode === 'move' ? NEXT_TEXT[n] : ({ 1: '下一步：選日期', 2: '看估價單', 3: '留聯絡方式', 4: '送出估價' })[n];
  const sid = n => mode === 'move' ? 's' + n : (n === 1 ? 's1c' : n === 3 ? 's3c' : 's' + n);
  function showStep(n) {
    step = n;
    ['s1', 's1c', 's2', 's3', 's3c', 's4', 'sDone'].forEach(id => $('#' + id).classList.add('hide'));
    $(n === 'done' ? '#sDone' : '#' + sid(n)).classList.remove('hide');
    if (n === 3 && mode !== 'move') renderClearCard();
    $$('#stepBar li').forEach(li => {
      const s = +li.dataset.s;
      li.classList.toggle('on', s === n);
      li.classList.toggle('past', n === 'done' || s < n);
    });
    $('#qbar').classList.toggle('hide', n === 'done');
    $('#prevBtn').style.visibility = n === 1 ? 'hidden' : 'visible';
    $('#nextBtn').textContent = nextText(n) || '';
    $('#barStep').textContent = n === 'done' ? '' : `第 ${n} / 4 步`;
    $('#nextBtn').className = 'btn ' + (n === 4 ? 'btn-line' : 'btn-y');
    $('#stepWarn').classList.add('hide');
    refresh();
  }
  const warnStep = t => { $('#stepWarn').textContent = t; $('#stepWarn').classList.remove('hide'); };
  $('#prevBtn').onclick = () => { if (step > 1) { showStep(step - 1); window.scrollTo(0, 0); } };
  $('#nextBtn').onclick = () => {
    if (step === 1) {
      if (mode !== 'move') { const m = clearMissing(); if (m) return warnStep(m); }
      showStep(2); window.scrollTo(0, 0); return;
    }
    if (step === 2) {
      if (!selDate) return warnStep('請先在月曆選一天。');
      if (!selSlot) return warnStep('請選希望的時段。');
      showStep(3); window.scrollTo(0, 0); return;
    }
    if (step === 3) { showStep(4); window.scrollTo(0, 0); return; }
    if (step === 4) submit();
  };

  /* =========================================================
     送出
     ========================================================= */

  function buildBooking() {
    const { input, q, hours, code } = current;
    const load = P.loads.find(l => l.id === input.load);
    const slot = S.slots.find(s => s.id === selSlot);
    return {
      business: S.business,
      status: 'new',
      createdAt: new Date().toISOString(),
      name: $('#name').value.trim(), phone: $('#phone').value.trim(), lineName: $('#lineName').value.trim(),
      heard: $('#heard').value, src: params.get('src') || '',
      fromAddr: $('#fromAddr').value.trim(), toAddr: $('#toAddr').value.trim(), note: $('#note').value.trim(),
      date: selDate, slot: selSlot, slotLabel: slot ? slot.label + (slot.pickHour ? ` ${pad2(slotHour())}:00` : '') : '', hour: slotHour(), hours,
      code,
      job: {
        carry: input.carry, load: input.load, loadLabel: load.label,
        fromCity: input.fromCity, fromDist: input.fromDist || '', toCity: input.toCity, toDist: input.toDist || '',
        km: input.km, fromFloor: input.fromFloor, toFloor: input.toFloor,
        items: bigItems.map(({ type, size, qty, name }) => ({ type, size, qty, name })),
        boxes: input.boxes, pack: input.pack, restore: input.restore, extras: input.extras,
      },
      quote: { low: q.low, high: q.high, shown: priceText(q), lines: q.lines.map(l => `${l.label} ${l.min === l.max ? money(l.min) : money(l.min) + '～' + money(l.max)}`) },
    };
  }

  // 官方帳號傳給老闆的訊息（正式版由 Cloudflare 傳；demo mode shows it on screen）
  function notifyText(b) {
    const j = b.job;
    const carry = S.carry.find(c => c.id === j.carry);
    const add = [j.boxes && '環保箱', j.pack && '打包', j.restore && '歸位'].filter(Boolean).join('、');
    const ext = j.extras.map(id => S.extras.find(x => x.id === id).label).join('、');
    // 樓層／電梯一律寫清楚：有電梯、N 樓・無電梯、1 樓
    const flr = f => f === 'elev' ? '有電梯（樓層沒填）' : f === '1' ? '1 樓' : `${f} 樓・無電梯`;
    const place = (city, dist, addr, f) => `${city}${dist}${addr ? ' ' + addr : ''}｜${j.carry === '1' ? '客人自己上下貨，樓層沒問' : flr(f)}`;
    const price = b.quote.low === b.quote.high ? money(b.quote.low) : money(b.quote.low) + '～' + money(b.quote.high);
    return [
      '【官網新預約】',
      '',
      '▍客人',
      `稱呼：${b.name}`,
      `電話：${b.phone}`,
      b.lineName ? `LINE：${b.lineName}` : null,
      '',
      '▍時間',
      `日期：${dateText(b.date)} ${b.slotLabel}`,
      `預估：約 ${b.hours} 小時`,
      '',
      '▍地點',
      `舊家：${place(j.fromCity, j.fromDist, b.fromAddr, j.fromFloor)}`,
      `新家：${place(j.toCity, j.toDist, b.toAddr, j.toFloor)}`,
      `距離：約 ${j.km} 公里`,
      '',
      '▍搬運內容',
      `東西：${j.loadLabel}｜${carry ? carry.label : ''}`,
      bigItems.length ? `大型物品：${bigText().join('、')}` : null,
      add ? `加購：${add}` : null,
      ext ? `另外報價：${ext}` : null,
      '',
      '▍估價',
      `估價（內部精準）：${price}｜客人看到：${b.quote.shown}`,
      '',
      '▍其他',
      `來源：${b.heard || '沒填'}${b.src ? `（網址 ${b.src}）` : ''}`,
      b.note ? `附註：${b.note}` : null,
    ].filter(x => x != null).join('\n');
  }

  // 客人自己複製的版本
  function customerText(b) {
    const j = b.job;
    return [
      `你好，我是${b.name}，在官網估價：`,
      `希望 ${dateText(b.date)} ${b.slotLabel}`,
      `${j.fromCity}${j.fromDist} → ${j.toCity}${j.toDist}，${j.loadLabel}`,
      `估價 ${b.quote.shown}`,
    ].join('\n');
  }

  // 同一筆預約也存一份到 Firestore，老闆 APP 會自動把它變成待開單的報價（失敗不影響預約本身）
  function saveBookingCopy(b) {
    try {
      const f = v => ({ stringValue: String(v == null ? '' : v) });
      fetch('https://firestore.googleapis.com/v1/projects/moving-app-ac208/databases/(default)/documents/bookings?key=AIzaSyBwh4mGhuZpw-TrjZnikHc6gBGv8sue2EM', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { status: f('new'), createdAt: f(b.createdAt), name: f(b.name), date: f(b.date), json: f(JSON.stringify({ ...b, text: notifyText(b) })) } }),
      }).catch(() => {});
    } catch (e) { /* 忽略 */ }
  }

  let lastBooking = null, lastClearText = '', photoFail = 0;
  async function submit() {
    if (mode !== 'move') return clearSubmit();
    const err = $('#bError'); err.classList.add('hide');
    refresh();
    const b = buildBooking();
    const problems = [];
    if (!b.name) problems.push('稱呼');
    if ((b.phone.match(/\d/g) || []).length < 8) problems.push('電話');
    if (problems.length) { err.textContent = '請填寫：' + problems.join('、'); err.classList.remove('hide'); warnStep('請填寫：' + problems.join('、')); return; }
    if (dayStatus(b.date, b.hours).cls === 'full') { warnStep('這天剛好排滿了，請回第 2 步換一天。'); return; }

    // 先打開 LINE（要在按下的當下開，手機才不會擋）
    window.open(B.lineUrl, '_blank', 'noopener');

    const btn = $('#nextBtn'); btn.disabled = true; btn.textContent = '送出中…';
    try {
      const photoTxt = await uploadPhotos();
      if (DEMO) { await new Promise(r => setTimeout(r, 400)); console.log('demo, not sent:', b); }
      else {
        const r = await fetch(S.bookingUrl.replace(/\/$/, '') + '/booking', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...b, text: notifyText(b) + photoTxt, website: $('#website').value }),
        });
        if (!r.ok) throw new Error('booking ' + r.status + ' ' + (await r.text()).slice(0, 200));
        saveBookingCopy(b);
      }
      lastBooking = b;
      $('#notifyText').textContent = notifyText(b) + photoTxt;
      $('#notifyPreview').classList.toggle('hide', !DEMO);
      $('#doneTitle').textContent = '✓ 收到了！最後一步：'; $('#sharePhotos').classList.toggle('hide', !(cFiles.length && photoFail));
      showStep('done'); window.scrollTo(0, 0);
    } catch (ex) {
      console.error(ex);
      err.innerHTML = `送出失敗，請直接 <a href="${esc(B.lineUrl)}" target="_blank" rel="noopener">LINE 聯絡我們</a>，抱歉！`;
      err.classList.remove('hide');
    } finally { btn.disabled = false; if (step === 4) btn.textContent = NEXT_TEXT[4]; }
  }
  $('#s4').addEventListener('submit', e => { e.preventDefault(); submit(); });

  $('#backFromDone').onclick = () => { showStep(4); window.scrollTo(0, 0); };

  $('#copyMine').onclick = async () => {
    if (mode !== 'move' ? !lastClearText : !lastBooking) return;
    const t = mode !== 'move' ? lastClearText : customerText(lastBooking);
    try { await navigator.clipboard.writeText(t); toast('已複製，貼到 LINE 傳給我們'); }
    catch { toast('複製失敗，請直接加 LINE 傳訊息'); }
  };

  /* =========================================================
     清運／清潔：跟搬家同一套 4 步驟（內容 → 日期時段 → 估價單 → 聯絡方式）
     送出時用手機分享選單，把文字和照片一起傳到老闆 LINE
     ========================================================= */
  const SVC_NAME = { move: '搬家', haul: '家具／雜物清運', clean: '清潔（打掃）' };
  function pickSvc(k) {
    mode = k; const isC = k !== 'move';
    const r = document.querySelector(`input[name="svcpick"][value="${k}"]`); if (r) r.checked = true;
    const labels = $$('#stepBar li .sl');
    labels[0].textContent = k === 'move' ? '搬家內容' : k === 'clean' ? '清潔內容' : '清運內容';
    labels[2].textContent = isC ? '估價單' : '報價單';
    $('#dateTitle').textContent = k === 'move' ? '希望哪一天搬？' : k === 'clean' ? '希望哪一天清潔？' : '希望哪一天清運？';
    $('#s4Title').textContent = isC ? '留下聯絡方式，送出估價' : '留下聯絡方式，取得正式報價單';
    $('#s4Hint').innerHTML = isC ? '按「送出」後，我們會直接收到你填的資料和照片，看過後會在 LINE 回你價格。' : '剛剛的是預估報價。送出後會打開 LINE，加我們好友，確認細節後會傳<b>正式報價單</b>給你，並跟你約時間。';
    if (isC) {
      const c = k === 'clean';
      $('#cItems').placeholder = c ? '例如：廚房油垢比較多、有寵物毛、想順便清冷氣' : '例如：舊沙發 1 張、床墊 2 個、衣櫃 1 組、雜物約 10 袋';
      $('#cItemsT').textContent = c ? '📸 室內照片或影片' : '要清的東西';
      $('#cItemsL').textContent = c ? '有特別髒、特別在意的地方嗎？（選填）' : '大概有什麼、多少？（有重物、大型家具也請寫）';
      $('#cPhotoL').textContent = c ? '拍幾張室內照片，我們更能掌握現場，估得更準（最多 9 張）' : '拍照（可以一次選多張，最多 9 張）';
      $('#cAddrL').textContent = c ? '寫到區域或路名就可以（例如：台中市西屯區台灣大道三段）' : '地址（縣市區路名門牌，沒有門牌寫到路名）';
      $('#cLocT').textContent = c ? '② 清潔地址／區域' : '清運位置';
    }
    ['cCleanIntro', 'cCleanType', 'cCleanSize', 'cVideoHint'].forEach(id => $('#' + id).classList.toggle('hide', k !== 'clean'));
    ['cFloorBox', 'cRouteCard'].forEach(id => $('#' + id).classList.toggle('hide', k === 'clean'));
    if (k !== 'clean') $('#cElevRow').classList.toggle('hide', $('#cFloor').value === '1 樓');
    showStep(1); window.scrollTo(0, 0);
  }
  document.addEventListener('change', e => { if (e.target.name === 'svcpick') pickSvc(e.target.value); });
  $('#cFloor').addEventListener('change', () => $('#cElevRow').classList.toggle('hide', $('#cFloor').value === '1 樓'));

  [['szRoom', 9], ['szHall', 5], ['szBath', 5], ['szKit', 3], ['szBal', 5]].forEach(([id, n]) => { $('#' + id).innerHTML = '<option value="">—</option>' + Array.from({ length: n + 1 }, (_, i) => `<option>${i}</option>`).join(''); });
  let cFiles = [];
  const resizePhoto = f => new Promise(res => {
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => res(b ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : f), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(f); };
    img.src = url;
  });
  const drawThumbs = () => {
    const html = cFiles.map((f, i) => `<div class="th"><img src="${URL.createObjectURL(f)}" alt="照片 ${i + 1}"><button type="button" data-rm="${i}" aria-label="移除這張">✕</button></div>`).join('');
    $('#cThumbs').innerHTML = html; $('#mThumbs').innerHTML = html;
  };
  const addPhotos = async e => {
    const add = [...e.target.files].slice(0, 9 - cFiles.length);
    for (const f of add) cFiles.push(await resizePhoto(f));
    e.target.value = ''; drawThumbs();
  };
  const rmPhoto = e => { const b = e.target.closest('[data-rm]'); if (!b) return; cFiles.splice(+b.dataset.rm, 1); drawThumbs(); };
  $('#cPhotos').addEventListener('change', addPhotos); $('#mPhotos').addEventListener('change', addPhotos);
  $('#cThumbs').addEventListener('click', rmPhoto); $('#mThumbs').addEventListener('click', rmPhoto);
  // 照片先傳雲端，回傳連結；沒設定或失敗就算沒傳成功（改由客人在 LINE 傳）
  async function uploadPhotos() {
    let urls = [];
    if (cFiles.length && S.photoUrl && !DEMO) {
      const up = async f => {
        const r = await fetch(S.photoUrl.replace(/\/$/, '') + '/photo', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: f });
        if (!r.ok) throw new Error('photo ' + r.status);
        return (await r.json()).url;
      };
      const res = await Promise.allSettled(cFiles.map(up));
      urls = res.filter(x => x.status === 'fulfilled' && x.value).map(x => x.value);
      res.filter(x => x.status === 'rejected').forEach(x => console.error(x.reason));
    }
    photoFail = cFiles.length - urls.length;
    let txt = '';
    if (urls.length) txt = '\n照片連結（' + urls.length + ' 張）：\n' + urls.join('\n') + (photoFail ? `\n（另有 ${photoFail} 張沒傳成功，客人會另外在 LINE 傳）` : '');
    else if (cFiles.length) txt = '\n（照片客人會另外在 LINE 傳給你）';
    return txt;
  }

  const sizeText = () => {
    const g = id => $('#' + id).value, parts = [];
    [['szRoom', '房'], ['szHall', '廳'], ['szBath', '衛'], ['szKit', '廚'], ['szBal', '陽台']].forEach(([id, u]) => { if (g(id) !== '') parts.push(g(id) + u); });
    const ping = $('#szPing').value.trim();
    return [parts.join(''), ping ? `約 ${ping} 坪` : ''].filter(Boolean).join('，');
  };
  const cleanType = () => (document.querySelector('input[name="ctype"]:checked') || {}).value || '';
  const clearMissing = () => {
    const miss = [];
    if (mode === 'clean') {
      if (!cleanType()) miss.push('清潔類型');
      if (!$('#cAddr').value.trim()) miss.push('清潔地址／區域');
      if (!sizeText()) miss.push('空間大小（幾房幾廳，或大約幾坪）');
    } else {
      if (!$('#cAddr').value.trim()) miss.push('地址');
      if (!cFiles.length && !$('#cItems').value.trim()) miss.push('要清的東西（照片或文字至少一個）');
    }
    return miss.length ? '請填寫：' + miss.join('、') : '';
  };
  const floorText = () => { const f = $('#cFloor').value; return f === '1 樓' ? f : `${f}（${$('#cElev').value}）`; };
  const slotText = () => { const s = S.slots.find(x => x.id === selSlot); if (!s) return ''; return s.label + (s.pickHour && selNight !== '' ? ` ${pad2(selNight)}:00 開始` : ''); };
  function clearLines() {
    if (mode === 'clean') return [
      ['服務', '居家清潔'],
      ['清潔類型', cleanType()],
      ['清潔地址／區域', $('#cAddr').value.trim()],
      ['空間大小', sizeText()],
      ['補充', $('#cItems').value.trim() || '（無）'],
      ['照片', cFiles.length + ' 張'],
      ['希望日期', selDate ? `${dateText(selDate)} ${slotText()}` : '（未選）'],
    ];
    return [
      ['服務', SVC_NAME[mode]],
      ['清運位置', $('#cAddr').value.trim()],
      ['樓層', floorText()],
      ['路線', $('#cRoute').value.trim() || '（未填）'],
      ['物品', $('#cItems').value.trim() || '（見照片）'],
      ['照片', cFiles.length + ' 張'],
      ['希望日期', selDate ? `${dateText(selDate)} ${slotText()}` : '（未選）'],
    ];
  }
  function renderClearCard() {
    $('#qcardC').innerHTML = `<h3 class="qc-title">${esc(SVC_NAME[mode])}估價單（等我們回覆）</h3>
      <div class="qc-sec"><h4>📋 你填的內容</h4><ul>${clearLines().map(([k, v]) => `<li class="dot"><b>${esc(k)}：</b>${esc(v)}</li>`).join('')}</ul></div>
      ${cFiles.length ? `<div class="thumbs">${cFiles.map(f => `<div class="th"><img src="${URL.createObjectURL(f)}" alt=""></div>`).join('')}</div>` : ''}
      <div class="qc-sec"><h4>💰 費用</h4><p>${mode === 'clean' ? '清潔' : '清運'}要看現場和物品才能報價，我們看過你送出的照片與資料後，會在 LINE 回你價格。</p></div>`;
  }
  async function clearSubmit() {
    const err = $('#bError'); err.classList.add('hide');
    const problems = [];
    if (!$('#name').value.trim()) problems.push('稱呼');
    if (($('#phone').value.match(/\d/g) || []).length < 8) problems.push('電話');
    const m = clearMissing(); if (m) problems.push(m.replace('請填寫：', ''));
    if (!selDate) problems.push('日期（回第 2 步選）');
    if (problems.length) { err.textContent = '請填寫：' + problems.join('、'); err.classList.remove('hide'); warnStep('請填寫：' + problems.join('、')); return; }
    const lines = clearLines().map(([k, v]) => `${k}：${v}`);
    lines.push(`稱呼：${$('#name').value.trim()}　電話：${$('#phone').value.trim()}`);
    if ($('#lineName').value.trim()) lines.push(`LINE 名稱：${$('#lineName').value.trim()}`);
    if ($('#note').value.trim()) lines.push(`附註：${$('#note').value.trim()}`);
    const btn = $('#nextBtn'); btn.disabled = true; btn.textContent = '送出中…';
    const photoTxt = await uploadPhotos();
    const text = `【搬家專車 線上估價】${SVC_NAME[mode]}\n` + lines.join('\n') + photoTxt;
    lastClearText = text;
    const slot = S.slots.find(x => x.id === selSlot);
    let sent = false;
    try {
      if (DEMO) { await new Promise(r => setTimeout(r, 400)); console.log('demo, not sent:', text); sent = true; }
      else {
        const r = await fetch(S.bookingUrl.replace(/\/$/, '') + '/booking', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            business: S.business, status: 'new', createdAt: new Date().toISOString(),
            name: $('#name').value.trim(), phone: $('#phone').value.trim(), lineName: $('#lineName').value.trim(),
            heard: $('#heard').value, src: params.get('src') || '', fromAddr: $('#cAddr').value.trim(), toAddr: '', note: $('#note').value.trim(),
            date: selDate, slot: selSlot, slotLabel: slotText(), hour: slotHour(), hours: 2, code: '',
            job: mode === 'clean' ? { kind: mode, svc: SVC_NAME[mode], cleanType: cleanType(), size: sizeText(), items: $('#cItems').value.trim(), photos: cFiles.length } : { kind: mode, svc: SVC_NAME[mode], floor: floorText(), route: $('#cRoute').value.trim(), items: $('#cItems').value.trim(), photos: cFiles.length },
            text, website: $('#website').value,
          }),
        });
        if (!r.ok) throw new Error('booking ' + r.status + ' ' + (await r.text()).slice(0, 200));
        sent = true;
      }
    } catch (x) { console.error(x); }
    btn.disabled = false; btn.textContent = nextText(4);
    if (!sent) { // 官方帳號送失敗：改用分享選單／複製，讓客人自己傳
      try { await navigator.clipboard.writeText(text); } catch (x) { /* 沒權限就算了 */ }
      const data = { text, title: '清運／清潔估價' };
      if (cFiles.length && navigator.canShare && navigator.canShare({ files: cFiles })) data.files = cFiles;
      let shared = false;
      try { if (navigator.share) { await navigator.share(data); shared = true; } } catch (x) { if (x && x.name === 'AbortError') return; }
      if (!shared) { toast('文字已複製，貼到我們的 LINE（照片請另外傳）'); window.open(B.lineUrl, '_blank', 'noopener'); }
    }
    $('#notifyPreview').classList.toggle('hide', !DEMO);
    $('#notifyText').textContent = text;
    $('#sharePhotos').classList.toggle('hide', !(cFiles.length && photoFail));
    $('#doneTitle').textContent = sent ? '✓ 已送出，我們收到了！' : '✓ 請把資料傳給我們';
    showStep('done'); window.scrollTo(0, 0);
  }
  $('#sharePhotos').onclick = async () => {
    try {
      if (navigator.canShare && navigator.canShare({ files: cFiles })) await navigator.share({ files: cFiles, title: '清運／清潔照片' });
      else { toast('這支手機不能一次分享照片，請直接在 LINE 傳'); window.open(B.lineUrl, '_blank', 'noopener'); }
    } catch (x) { /* 取消分享 */ }
  };

  /* ---------- 開始 ---------- */
  showStep(1);
  go((location.hash || '#home').slice(1), true);
})();
