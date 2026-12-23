/* 食单前端：搜索、城市筛选、收藏与打卡、附近、地图。我的美食档案在 archive.js，统计在 visits.js。无依赖，渐进增强（不开 JS 也能看全部内容）。 */
(function () {
  'use strict';

  var BASE = document.documentElement.getAttribute('data-base') || '/';
  // 数据里的链接：绝对路径原样用；相对路径（相对链接版）要加上当前页面到网站根目录的前缀
  function link(u) { return /^(\/|[a-z]+:)/i.test(u) ? u : BASE + u; }
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  /* ---------- 数据（按需加载，同页只取一次） ---------- */
  var cache = {};
  function getJSON(name) {
    if (!cache[name]) {
      cache[name] = fetch(BASE + 'assets/' + name, { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      });
    }
    return cache[name];
  }

  /* ---------- 轻提示 ---------- */
  var toastTimer;
  function toast(text) {
    var el = $('[data-toast]');
    if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------- 本地记录：想去（saved，只存编号）和打卡（visits，编号 + 日期 + 评分） ---------- */
  var aliases = JSON.parse(document.documentElement.getAttribute('data-aliases') || '{}');
  var V = window.ShidanVisits;
  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem('shidan.' + key)); } catch (e) { return null; }
  }
  function writeLocal(key, value) {
    try { localStorage.setItem('shidan.' + key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  var store = {
    saved: function () { return V.cleanIds(readLocal('saved'), aliases); },
    setSaved: function (ids) { return writeLocal('saved', ids); },
    // 2026-12-23 以前“去过”只存编号（shidan.visited），没有日期；第一次改动时转成新格式
    visits: function () { return V.clean(readLocal('visits') || readLocal('visited'), aliases); },
    setVisits: function (list) { return writeLocal('visits', list); },
    visit: function (id) { return store.visits().filter(function (v) { return v.id === id; })[0] || null; },
    has: function (kind, id) { return kind === 'visited' ? !!store.visit(id) : store.saved().indexOf(id) !== -1; },
    toggleSaved: function (id) {
      var ids = store.saved(), i = ids.indexOf(id);
      if (i === -1) ids.unshift(id); else ids.splice(i, 1);
      return store.setSaved(ids) ? i === -1 : null;
    }
  };
  var CANT_SAVE = '浏览器不允许保存，可能开启了无痕模式';

  var SAVE_TEXT = { saved: { on: '已收藏', off: '收藏' }, visited: { on: '已去过', off: '去过' } };

  function paintSaveButton(btn) {
    var kind = btn.getAttribute('data-kind');
    var on = store.has(kind, btn.getAttribute('data-save'));
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = $('span', btn);
    if (label) label.textContent = SAVE_TEXT[kind][on ? 'on' : 'off'];
    else btn.setAttribute('aria-label', SAVE_TEXT[kind][on ? 'on' : 'off']);
  }
  function paintSaveButtons() { $$('[data-save]').forEach(paintSaveButton); }  // 餐厅页右上角和下面各有一个收藏按钮，一起更新

  function initSaveButtons(root) {
    $$('[data-save]', root).forEach(function (btn) {
      paintSaveButton(btn);
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-save');
        if (btn.getAttribute('data-kind') === 'visited') { openVisit(id, btn.getAttribute('data-name'), paintSaveButtons); return; }
        var added = store.toggleSaved(id);
        if (added === null) { toast(CANT_SAVE); return; }
        paintSaveButtons();
        toast(added ? '已加入心愿清单' : '已从心愿清单移除');
      });
    });
  }

  /* ---------- 打卡弹窗：选日期、点星，新打卡和修改都用它 ---------- */
  var STAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z"/></svg>';
  function starsHTML(n) {
    var h = '';
    for (var i = 1; i <= 5; i++) h += '<i' + (i <= n ? ' class="on"' : '') + '>' + STAR + '</i>';
    return h;
  }

  var sheet = null;
  function openSheet(html, label) {
    if (!sheet) {
      sheet = document.createElement('dialog');
      sheet.className = 'sheet';
      document.body.appendChild(sheet);
      sheet.addEventListener('click', function (e) { if (e.target === sheet || e.target.closest('[data-close]')) closeSheet(); });
      sheet.addEventListener('close', function () { document.documentElement.classList.remove('locked'); });
    }
    sheet.setAttribute('aria-label', label);
    sheet.innerHTML = '<div class="sheet-in" tabindex="-1" autofocus>' + html + '</div>';
    document.documentElement.classList.add('locked');
    if (sheet.open) return sheet;
    if (sheet.showModal) sheet.showModal(); else sheet.setAttribute('open', '');
    return sheet;
  }
  function closeSheet() {
    if (!sheet) return;
    if (sheet.close) sheet.close(); else sheet.removeAttribute('open');
    document.documentElement.classList.remove('locked');
  }

  function openVisit(id, name, done) {
    var old = store.visit(id), wished = store.has('saved', id), today = V.day(new Date());
    var rate = old ? old.r : 0, sure = false;
    var box = openSheet(
      '<div class="sheet-h"><h2>' + esc(name || '打卡') + '</h2><button type="button" class="sheet-x" data-close aria-label="关闭">×</button></div>' +
      '<label class="f-row"><span>日期</span><input type="date" data-v-date max="' + today + '" value="' + (old ? old.d : today) + '"></label>' +
      '<div class="f-row"><span id="v-rate">评分</span><span class="rate" role="group" aria-labelledby="v-rate">' + [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" data-n="' + n + '" aria-label="' + n + ' 星">' + STAR + '</button>';
      }).join('') + '</span></div>' +
      (wished ? '<label class="f-row"><span>从心愿清单移除</span><input type="checkbox" class="sw" data-v-wish' + (old ? '' : ' checked') + '></label>' : '') +
      '<p class="f-err" role="alert" data-v-err></p>' +
      '<button type="button" class="btn full" data-v-ok>' + (old ? '保存' : '打卡') + '</button>' +
      (old ? '<button type="button" class="btn full plain" data-v-del>取消打卡</button>' : ''), '打卡');
    var date = $('[data-v-date]', box), err = $('[data-v-err]', box), wish = $('[data-v-wish]', box), del = $('[data-v-del]', box);

    function paint() {
      $$('.rate button', box).forEach(function (b) {
        var n = Number(b.getAttribute('data-n'));
        b.classList.toggle('on', n <= rate);
        b.setAttribute('aria-pressed', n === rate ? 'true' : 'false');
      });
    }
    function finish(list, text) {
      if (!store.setVisits(list)) { err.textContent = CANT_SAVE; return; }
      if (wish && wish.checked && store.has('saved', id)) store.toggleSaved(id);
      closeSheet();
      toast(text);
      if (done) done();
    }
    $$('.rate button', box).forEach(function (b) {
      b.addEventListener('click', function () {
        var n = Number(b.getAttribute('data-n'));
        rate = n === rate ? 0 : n;  // 再点一下同一颗星，取消评分
        paint();
      });
    });
    $('[data-v-ok]', box).addEventListener('click', function () {
      if (date.validity && date.validity.badInput) { err.textContent = '日期没有填完整。不记得哪天可以整个清空。'; return; }
      if (date.value && !V.validDate(date.value)) { err.textContent = '请检查日期。'; return; }
      if (date.value > today) { err.textContent = '日期不能晚于今天。'; return; }
      var list = store.visits(), rec = { id: id, d: date.value, r: rate }, at = -1;
      list.forEach(function (v, i) { if (v.id === id) at = i; });
      if (at === -1) list.unshift(rec); else list[at] = rec;
      finish(list, old ? '已保存' : '已打卡');
    });
    if (del) del.addEventListener('click', function () {
      if (!sure) { sure = true; del.textContent = '再点一次，删掉这条打卡'; del.classList.add('danger'); return; }
      if (wish) wish.checked = false;
      finish(store.visits().filter(function (v) { return v.id !== id; }), '已取消打卡');
    });
    paint();
  }

  /* ---------- 分享 ---------- */
  function share(title, url) {
    if (navigator.share) {
      navigator.share({ title: title, url: url }).catch(function () {});
      return;
    }
    copy(url).then(function () { toast('链接已复制'); }, function () { window.prompt('复制这个链接', url); });
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) resolve(); else reject();
    });
  }

  function initShareButtons(root) {
    $$('[data-share]', root).forEach(function (btn) {
      btn.addEventListener('click', function () {
        // 打包版的餐厅页靠 #编号 区分是哪家，分享时要带上
        var url = $('[data-r-shell]') ? location.href : location.href.split('#')[0];
        share((btn.getAttribute('data-title') || document.title) + ' · 食单', url);
      });
    });
  }

  /* ---------- 导航菜单：点外面收起 ---------- */
  function initNavMenu() {
    document.addEventListener('click', function (e) {
      $$('details.navmenu[open]').forEach(function (d) {
        if (!d.contains(e.target)) d.removeAttribute('open');
      });
    });
  }

  /* ---------- 搜索（支持中文、英文、全拼、首字母） ---------- */
  function norm(s) { return String(s || '').toLowerCase().trim(); }

  function searchItems(items, query) {
    var q = norm(query);
    if (!q) return [];
    var qs = q.replace(/\s+/g, '');
    var scored = [];
    items.forEach(function (it, i) {
      var hay = norm(it.q);
      var name = norm(it.n);
      var score;
      if (name.indexOf(q) === 0) score = 0;
      else if (name.indexOf(q) !== -1) score = 1;
      else if (hay.indexOf(q) !== -1 || hay.replace(/\s+/g, '').indexOf(qs) !== -1) score = 2;
      else return;
      if (it.k === 'city') score -= 0.5;
      scored.push({ it: it, s: score, i: i });
    });
    scored.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
    return scored.slice(0, 8).map(function (x) { return x.it; });
  }

  function initSearch(box) {
    var input = $('input', box);
    var list = $('[data-results]', box);
    var active = -1;
    var results = [];

    function close() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      active = -1;
    }
    function mark() {
      $$('a', list).forEach(function (a, i) {
        a.setAttribute('aria-selected', i === active ? 'true' : 'false');
        if (i === active) a.scrollIntoView({ block: 'nearest' });
      });
    }
    function render(q) {
      if (!norm(q)) { close(); return; }
      getJSON('search.json').then(function (items) {
        if (input.value !== q) return;
        results = searchItems(items, q);
        active = -1;
        if (!results.length) {
          list.innerHTML = '<li class="none">没有找到“' + esc(q) + '”。可以试试拼音或英文名。</li>';
        } else {
          list.innerHTML = results.map(function (it, i) {
            var sub = it.k === 'city' ? '城市 · ' + it.s : it.s;
            var tags = it.k === 'city' ? '' : (it.t || []).join('\u3000');
            return '<li role="option" id="' + list.id + '-' + i + '"><a href="' + esc(link(it.u)) + '"><b>' + esc(it.n) + '</b>' +
              (sub ? '<span>' + esc(sub) + '</span>' : '') + (tags ? '<span>' + esc(tags) + '</span>' : '') + '</a></li>';
          }).join('');
        }
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
      }, function () {
        list.innerHTML = '<li class="none">搜索暂时不可用，请稍后再试。</li>';
        list.hidden = false;
      });
    }

    input.addEventListener('focus', function () { getJSON('search.json'); if (input.value) render(input.value); });
    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('keydown', function (e) {
      var n = results.length;
      if (e.key === 'ArrowDown' && n) { active = (active + 1) % n; mark(); e.preventDefault(); }
      else if (e.key === 'ArrowUp' && n) { active = (active - 1 + n) % n; mark(); e.preventDefault(); }
      else if (e.key === 'Enter') {
        var target = results[active === -1 ? 0 : active];
        if (target) { location.href = link(target.u); e.preventDefault(); }
      } else if (e.key === 'Escape') { close(); input.blur(); }
    });
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) close(); });
  }

  /* ---------- 坐标：WGS-84（浏览器定位）→ GCJ-02（国内地图） ---------- */
  var geo = (function () {
    var A = 6378245.0, EE = 0.00669342162296594323, PI = Math.PI;
    function outOfChina(lat, lng) { return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271; }
    function tLat(x, y) {
      var r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
      r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
      r += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
      r += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
      return r;
    }
    function tLng(x, y) {
      var r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
      r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
      r += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
      r += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
      return r;
    }
    function toGcj(lat, lng) {
      if (outOfChina(lat, lng)) return [lat, lng];
      var dLat = tLat(lng - 105, lat - 35), dLng = tLng(lng - 105, lat - 35);
      var rad = lat / 180 * PI, magic = Math.sin(rad);
      magic = 1 - EE * magic * magic;
      var sq = Math.sqrt(magic);
      dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sq) * PI);
      dLng = (dLng * 180) / (A / sq * Math.cos(rad) * PI);
      return [lat + dLat, lng + dLng];
    }
    function meters(lat1, lng1, lat2, lng2) {
      var R = 6371000, toR = PI / 180;
      var dLat = (lat2 - lat1) * toR, dLng = (lng2 - lng1) * toR;
      var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * toR) * Math.cos(lat2 * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return 2 * R * Math.asin(Math.sqrt(h));
    }
    function fmt(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' 米' : (m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)) + ' 公里'; }
    return { toGcj: toGcj, meters: meters, fmt: fmt };
  })();

  function locate() {
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) { reject({ code: 0 }); return; }
      navigator.geolocation.getCurrentPosition(function (p) {
        resolve(geo.toGcj(p.coords.latitude, p.coords.longitude));
      }, reject, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    });
  }

  function locateError(err) {
    if (err && err.code === 1) return '没有获得定位权限。可以在浏览器设置里允许本站使用位置，或者按城市浏览。';
    if (err && err.code === 0) return '这个浏览器不支持定位，可以按城市浏览。';
    return '暂时没能获取位置，请稍后再试，或者按城市浏览。';
  }

  var NO_COORDS = '餐厅的精确坐标还在录入中，暂时没法按距离查找。可以先按城市浏览。';

  /* ---------- 城市页：筛选、菜系、排序 ---------- */
  function priceCompare(x, y, order) {
    if (!x || !y) return Number(!x) - Number(!y);
    return order === 'price-asc' ? x - y : y - x;
  }

  function initCityFilters() {
    var wrap = $('[data-rows]');
    if (!wrap) return;
    var rows = $$('[data-row]', wrap);
    rows.forEach(function (r, i) { r._order = i; });
    var chips = $$('[data-chip]');
    var sortSel = $('[data-sort]');
    var cuisineSel = $('[data-cuisine]');
    var levelSels = $$('[data-level]');
    var priceSel = $('[data-price-sel]');
    var countEl = $('[data-count]');
    var emptyEl = $('[data-empty]');
    var viewBtns = $$('[data-cview]');
    var state = { f: 'all', c: '', s: 'tier', l: '', p: '', v: 'list' };
    var showMap = initCityMap(function () { return $$('[data-row]', wrap).filter(function (r) { return !r.hidden; }); });
    var LEVEL_ATTR = { 'michelin-star': 'data-mstar', blackpearl: 'data-bp' };
    function levelSel() { return levelSels.filter(function (s) { return s.getAttribute('data-level') === state.f; })[0]; }
    var here = null;

    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      if (h.get('f') && chips.some(function (c) { return c.getAttribute('data-chip') === h.get('f'); })) state.f = h.get('f');
      if (h.get('c') && cuisineSel && $('option[value="' + CSS.escape(h.get('c')) + '"]', cuisineSel)) state.c = h.get('c');
      if (['name', 'price-asc', 'price-desc'].includes(h.get('s'))) state.s = h.get('s');
      if (/^[123]$/.test(h.get('l') || '') && LEVEL_ATTR[state.f]) state.l = h.get('l');
      if (/^[1-4]$/.test(h.get('p') || '')) state.p = h.get('p');
      if (h.get('v') === 'map' && showMap) state.v = 'map';
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.f !== 'all') h.set('f', state.f);
      if (state.c) h.set('c', state.c);
      if (['name', 'price-asc', 'price-desc'].includes(state.s)) h.set('s', state.s);
      if (state.l) h.set('l', state.l);
      if (state.p) h.set('p', state.p);
      if (state.v === 'map') h.set('v', 'map');
      var s = h.toString();
      history.replaceState(null, '', location.pathname + location.search + (s ? '#' + s : ''));
    }

    function apply() {
      var shown = 0;
      rows.forEach(function (r) {
        var ok = true;
        if (state.f === 'consensus') ok = Number(r.getAttribute('data-consensus')) >= 2;
        else if (state.f !== 'all') ok = (' ' + r.getAttribute('data-filters') + ' ').indexOf(' ' + state.f + ' ') !== -1;
        if (ok && state.c) {
          var have = ' ' + r.getAttribute('data-cuisines') + ' ';
          ok = state.c.split('|').some(function (c) { return have.indexOf(' ' + c + ' ') !== -1; }); // 一个选项可能对应几个同名菜系
        }
        if (ok && state.l && LEVEL_ATTR[state.f]) ok = r.getAttribute(LEVEL_ATTR[state.f]) === state.l;
        if (ok && state.p) ok = r.getAttribute('data-price') === state.p;
        r.hidden = !ok;
        if (ok) shown++;
      });
      var sorted = rows.slice().sort(function (a, b) {
        if (state.s === 'price-asc' || state.s === 'price-desc') {
          var x = a.getAttribute('data-cny'), y = b.getAttribute('data-cny');
          return priceCompare(x, y, state.s) || a._order - b._order;
        }
        if (state.s === 'name') return a.getAttribute('data-pinyin').localeCompare(b.getAttribute('data-pinyin'));
        if (state.s === 'distance') return (a._dist == null ? Infinity : a._dist) - (b._dist == null ? Infinity : b._dist) || a._order - b._order;
        return a._order - b._order;
      });
      sorted.forEach(function (r) { wrap.appendChild(r); });
      chips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-chip') === state.f ? 'true' : 'false'); });
      if (sortSel) sortSel.value = state.s;
      if (cuisineSel) cuisineSel.value = state.c;
      levelSels.forEach(function (s) {
        var on = s.getAttribute('data-level') === state.f;
        s.hidden = !on;
        s.value = on ? state.l : '';
      });
      if (priceSel) priceSel.value = state.p;
      if (countEl) countEl.textContent = shown + ' 家餐厅';
      if (emptyEl) emptyEl.hidden = shown !== 0;
      viewBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-cview') === state.v ? 'true' : 'false'); });
      wrap.hidden = state.v === 'map';
      if (showMap) showMap(state.v === 'map' && shown > 0, here);
      writeHash();
    }

    function sortByDistance() {
      var withCoords = rows.filter(function (r) { return r.getAttribute('data-lat'); });
      if (!withCoords.length) { toast(NO_COORDS); state.s = 'tier'; apply(); return; }
      var go = function (pos) {
        here = pos;
        rows.forEach(function (r) {
          var lat = parseFloat(r.getAttribute('data-lat')), lng = parseFloat(r.getAttribute('data-lng'));
          var d = $('[data-dist]', r);
          if (isNaN(lat)) { r._dist = null; if (d) d.textContent = ''; return; }
          r._dist = geo.meters(pos[0], pos[1], lat, lng);
          if (d) d.textContent = ' · ' + geo.fmt(r._dist);
        });
        state.s = 'distance';
        apply();
      };
      if (here) { go(here); return; }
      toast('正在获取位置…');
      locate().then(go, function (err) { toast(locateError(err)); state.s = 'tier'; apply(); });
    }

    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        var f = c.getAttribute('data-chip');
        if (f !== state.f) state.l = '';  // 换榜单时清掉之前选的等级
        state.f = f;
        apply();
      });
    });
    if (cuisineSel) cuisineSel.addEventListener('change', function () { state.c = cuisineSel.value; apply(); });
    levelSels.forEach(function (s) { s.addEventListener('change', function () { state.l = s.value; apply(); }); });
    if (priceSel) priceSel.addEventListener('change', function () { state.p = priceSel.value; apply(); });
    if (sortSel) sortSel.addEventListener('change', function () {
      if (sortSel.value === 'distance') sortByDistance();
      else { state.s = sortSel.value; apply(); }
    });
    viewBtns.forEach(function (b) { b.addEventListener('click', function () { state.v = b.getAttribute('data-cview'); apply(); }); });
    readHash();
    if (state.f !== 'all' || state.c || state.s !== 'tier' || state.p || state.v !== 'list') apply();
  }

  /* ---------- 由精简数据生成一行 ---------- */
  function tagsHTML(r) {
    return (r.t || []).map(function (t) { return '<span class="tag ' + esc(t.s) + '">' + esc(t.x) + '</span>'; }).join('');
  }
  function thumbHTML(r) {
    return '<span class="thumb' + (r.ph ? '' : ' none') + '" aria-hidden="true">' +
      (r.ph ? '<img src="' + esc(link(r.ph)) + '" alt="" loading="lazy" decoding="async" data-photo>' : '') + '<i>暂无<br>照片</i></span>';
  }
  function rowHTML(r, extra, flag) {
    var tags = tagsHTML(r);
    return '<a class="row" href="' + esc(link(r.u)) + '">' + thumbHTML(r) +
      '<span class="row-b"><span class="row-n">' + esc(r.n) + (flag ? ' <span class="flag">' + esc(flag) + '</span>' : '') + '</span>' +
      '<span class="row-m">' + esc(r.m) + (extra ? ' · ' + esc(extra) : '') + '</span>' +
      '<span class="row-p' + (r.p ? '' : ' none') + '">' + (r.p ? esc(r.p) : '暂无价格') + '</span>' +
      (tags ? '<span class="tags">' + tags + '</span>' : '') + '</span>' + CHEV + '</a>';
  }

  /* ---------- 地图：配置了高德 key 用高德地图；没有就用 OpenStreetMap 底图（自己画瓦片，不依赖别的库） ---------- */
  var AMAP_KEY = document.documentElement.getAttribute('data-amap-key') || '';
  var AMAP_SEC = document.documentElement.getAttribute('data-amap-sec') || '';
  var DARK = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

  function loadAMap(key, sec) {
    if (window.AMap) return Promise.resolve(window.AMap);
    if (loadAMap.p) return loadAMap.p;
    if (sec) window._AMapSecurityConfig = { securityJsCode: sec };
    loadAMap.p = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key) + '&plugin=AMap.MarkerCluster';
      s.async = true;
      s.onload = function () { window.AMap ? resolve(window.AMap) : reject(new Error('no AMap')); };
      s.onerror = function () { loadAMap.p = null; reject(new Error('load failed')); };
      document.head.appendChild(s);
    });
    return loadAMap.p;
  }

  // 和 shidan/geo.py 使用相同的三次迭代，将站内 GCJ-02 转回 OpenStreetMap 的 WGS-84。
  function toWgs(lat, lng) {
    var y = lat, x = lng;
    for (var i = 0; i < 3; i++) {
      var g = geo.toGcj(y, x);
      y += lat - g[0]; x += lng - g[1];
    }
    return [y, x];
  }

  function pinHTML(p) { return '<span class="pin ' + esc(p.s || '') + (p.hl ? ' hl' : '') + '"></span>'; }

  // 地图上的一个点：{ id, lat, lng（GCJ-02）, s（颜色：michelin/bib/blackpearl/fifty/selected）, n（店名）, u（链接）, html（点开后的卡片）, hl（当前这家） }
  function litePoint(r) {
    return { id: r.id, lat: r.lat, lng: r.lng, s: (r.t && r.t[0] && r.t[0].s) || '', n: r.n, u: link(r.u), html: popupHTML(r) };
  }
  function popupHTML(r) {
    return '<div class="pop"><b>' + esc(r.n) + '</b><span>' + esc(r.m) + (r.p ? ' · ' + esc(r.p) : '') + '</span>' +
      '<span class="tags">' + tagsHTML(r) + '</span><a href="' + esc(link(r.u)) + '">查看详情' + CHEV + '</a></div>';
  }
  // 城市页、餐厅页：直接用页面上的餐厅行生成点
  function rowPoint(a) {
    var tags = $('.tags', a), first = tags && tags.firstElementChild;
    var price = $('.row-p', a);
    var meta = ($('.row-m', a) || {}).textContent || '';
    var p = price && !price.classList.contains('none') ? price.textContent : '';
    var n = ($('.row-n', a) || {}).textContent || '';
    return {
      id: a.getAttribute('data-id'), lat: parseFloat(a.getAttribute('data-lat')), lng: parseFloat(a.getAttribute('data-lng')),
      s: first ? first.className.replace(/\btag\b/, '').trim() : '', n: n, u: a.getAttribute('href'),
      html: '<div class="pop"><b>' + esc(n) + '</b><span>' + esc(meta.replace(/^\s+|\s+$/g, '') + (p ? ' · ' + p : '')) + '</span>' +
        (tags ? '<span class="tags">' + tags.innerHTML + '</span>' : '') +
        '<a href="' + esc(a.getAttribute('href')) + '">查看详情' + CHEV + '</a></div>',
    };
  }

  // 没有高德 key 时的地图：OpenStreetMap 瓦片 + 自己画的标记、聚合、弹出卡片
  function TileMap(el, opts) {
    var coop = !!opts.coop; // 小地图：触屏上单指留给页面滚动，用 +/− 缩放
    el.classList.add('smap');
    if (coop) el.classList.add('coop');
    el.innerHTML = '<div class="smap-tiles"></div><div class="smap-pins"></div><div class="smap-pop" hidden></div>' +
      '<div class="smap-zoom"><button type="button" data-z="1" aria-label="放大">+</button><button type="button" data-z="-1" aria-label="缩小">−</button></div>' +
      '<a class="smap-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
    var tilesEl = el.children[0], pinsEl = el.children[1], pop = el.children[2];
    var W = 0, H = 0, z = 11, c = [31.23, 121.47];
    var pts = [], here = null, tiles = {}, groups = [], openId = null, raf = 0, pendingFit = null;
    var MINZ = 3, MAXZ = 18;

    function ws(zz) { return 256 * Math.pow(2, zz); }
    function proj(lat, lng, zz) {
      var s = ws(zz), sin = Math.max(-0.9999, Math.min(0.9999, Math.sin(lat * Math.PI / 180)));
      return [(lng + 180) / 360 * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
    }
    function unproj(x, y, zz) {
      var s = ws(zz), n = Math.PI - 2 * Math.PI * y / s;
      return [180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), x / s * 360 - 180];
    }
    function screen(w) { var p = proj(w[0], w[1], z), q = proj(c[0], c[1], z); return [p[0] - q[0] + W / 2, p[1] - q[1] + H / 2]; }
    function schedule() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; draw(); }); }

    function placeTile(img) {
      var t = img._t, sc = Math.pow(2, z - t[0]), cp = proj(c[0], c[1], t[0]);
      var x = (t[1] * 256 - (cp[0] - W / 2 / sc)) * sc, y = (t[2] * 256 - (cp[1] - H / 2 / sc)) * sc;
      img.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + (sc * 256 + 0.6) / 256 + ')';
    }
    function draw() {
      W = el.clientWidth; H = el.clientHeight;
      if (!W || !H) return;
      if (pendingFit) { var f = pendingFit; pendingFit = null; fit(f.list, f.maxZ); }
      var tz = Math.max(MINZ, Math.min(MAXZ, Math.round(z))), sc = Math.pow(2, z - tz), n = Math.pow(2, tz);
      var cp = proj(c[0], c[1], tz), x0 = cp[0] - W / 2 / sc, y0 = cp[1] - H / 2 / sc;
      var need = {}, waiting = 0;
      for (var tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W / sc) / 256); tx++) {
        for (var ty = Math.max(0, Math.floor(y0 / 256)); ty <= Math.min(n - 1, Math.floor((y0 + H / sc) / 256)); ty++) {
          var k = tz + '/' + tx + '/' + ty, img = tiles[k];
          need[k] = 1;
          if (!img) {
            img = tiles[k] = document.createElement('img');
            img._t = [tz, tx, ty];
            img.alt = ''; img.draggable = false; img.decoding = 'async';
            img.onload = function () { this.classList.add('on'); schedule(); };
            img.onerror = function () { this.classList.add('on', 'bad'); };
            img.src = 'https://tile.openstreetmap.org/' + tz + '/' + (((tx % n) + n) % n) + '/' + ty + '.png';
            tilesEl.appendChild(img);
          }
          img.classList.remove('old');
          if (!img.classList.contains('on')) waiting++;
          placeTile(img);
        }
      }
      // 别的缩放级别的瓦片：新瓦片还没加载完时先垫在下面，加载完再移走，避免缩放时闪白
      Object.keys(tiles).forEach(function (k) {
        if (need[k]) return;
        var img = tiles[k];
        if (waiting && img._t[0] !== tz && img.classList.contains('on') && Math.abs(img._t[0] - tz) <= 2) { img.classList.add('old'); placeTile(img); }
        else { img.remove(); delete tiles[k]; }
      });
      drawPins();
    }

    function drawPins() {
      var R = z >= 16.5 ? 0 : 30;
      groups = [];
      pts.forEach(function (p) {
        var s = screen(p.w);
        if (s[0] < -80 || s[0] > W + 80 || s[1] < -80 || s[1] > H + 80) return;
        var hit = null;
        if (R && !p.hl) {
          for (var j = 0; j < groups.length; j++) {
            var g = groups[j];
            if (!g.hl && Math.abs(g.x - s[0]) < R && Math.abs(g.y - s[1]) < R) { hit = g; break; }
          }
        }
        if (hit) hit.items.push(p);
        else groups.push({ x: s[0], y: s[1], items: [p], hl: !!p.hl });
      });
      var html = '';
      for (var j = groups.length - 1; j >= 0; j--) { // 荣誉高的排在前面，最后画，压在上面
        var g = groups[j], p0 = g.items[0], pos = 'left:' + g.x.toFixed(1) + 'px;top:' + g.y.toFixed(1) + 'px';
        html += g.items.length === 1
          ? '<button type="button" class="smap-pin' + (p0.hl ? ' hl' : '') + '" data-g="' + j + '" style="' + pos + '" aria-label="' + esc(p0.n) + '">' + pinHTML(p0) + '</button>'
          : '<button type="button" class="smap-cl ' + esc(p0.s || '') + '" data-g="' + j + '" style="' + pos + '" aria-label="' + g.items.length + ' 家餐厅">' + g.items.length + '</button>';
      }
      if (here) { var m = screen(here); html += '<span class="smap-me" style="left:' + m[0].toFixed(1) + 'px;top:' + m[1].toFixed(1) + 'px"><span class="me"></span></span>'; }
      pinsEl.innerHTML = html;
      if (openId != null) placePop();
    }

    function openPop(html, id) { openId = id; pop.innerHTML = html; pop.hidden = false; placePop(); }
    function closePop() { openId = null; pop.hidden = true; }
    function placePop() {
      var p = null;
      for (var i = 0; i < pts.length; i++) if (pts[i].id === openId) { p = pts[i]; break; }
      if (!p) { closePop(); return; }
      var s = screen(p.w), pw = pop.offsetWidth, ph = pop.offsetHeight;
      pop.style.left = Math.max(8, Math.min(W - pw - 8, s[0] - pw / 2)) + 'px';
      pop.style.top = (s[1] - ph - 32 >= 8 ? s[1] - ph - 32 : Math.max(8, Math.min(H - ph - 8, s[1] + 10))) + 'px';
    }

    function zoomAt(nz, sx, sy) {
      nz = Math.max(MINZ, Math.min(MAXZ, nz));
      var q = proj(c[0], c[1], z), f = Math.pow(2, nz - z);
      var wx = q[0] + sx - W / 2, wy = q[1] + sy - H / 2;
      z = nz;
      c = unproj(wx * f - (sx - W / 2), wy * f - (sy - H / 2), z);
      schedule();
    }
    function fit(list, maxZ) {
      if (!list.length) return;
      var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      list.forEach(function (w) { var p = proj(w[0], w[1], 0); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
      var pad = Math.min(56, W / 6), nz = Math.log(Math.min((W - 2 * pad) / Math.max(x1 - x0, 1e-9), (H - 2 * pad - 30) / Math.max(y1 - y0, 1e-9))) / Math.LN2;
      z = Math.max(MINZ, Math.min(maxZ || 16, nz));
      var s = Math.pow(2, z);
      c = unproj((x0 + x1) / 2 * s, (y0 + y1) / 2 * s - 14, z); // 往下挪一点，给标记的尖头和卡片留地方
    }

    // ----- 拖动、双指缩放、滚轮、双击 -----
    var ptrs = {}, drag = null, pinch = null, moved = false;
    function ptrCount() { return Object.keys(ptrs).length; }
    function startDrag(x, y) { drag = { x: x, y: y, q: proj(c[0], c[1], z) }; }
    el.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.smap-pop, .smap-zoom, .smap-attr')) return;
      if (coop && e.pointerType === 'touch') return;
      ptrs[e.pointerId] = [e.clientX, e.clientY];
      moved = false;
      if (ptrCount() === 1) startDrag(e.clientX, e.clientY);
      else if (ptrCount() === 2) {
        var a = ptrs[Object.keys(ptrs)[0]], b = ptrs[Object.keys(ptrs)[1]];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
        drag = null;
      }
    });
    window.addEventListener('pointermove', function (e) {
      if (!(e.pointerId in ptrs)) return;
      ptrs[e.pointerId] = [e.clientX, e.clientY];
      var box = el.getBoundingClientRect();
      if (pinch && ptrCount() >= 2) {
        var ids = Object.keys(ptrs), a = ptrs[ids[0]], b = ptrs[ids[1]];
        var d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        zoomAt(z + Math.log(d / pinch.d) / Math.LN2, (a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top);
        pinch.d = d;
        moved = true;
      } else if (drag) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
        moved = true;
        c = unproj(drag.q[0] - dx, drag.q[1] - dy, z);
        schedule();
      }
    });
    function up(e) {
      if (!(e.pointerId in ptrs)) return;
      delete ptrs[e.pointerId];
      if (ptrCount() < 2) pinch = null;
      if (ptrCount() === 1) { var p = ptrs[Object.keys(ptrs)[0]]; startDrag(p[0], p[1]); }
      else if (!ptrCount()) drag = null;
    }
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      var box = el.getBoundingClientRect();
      zoomAt(z - e.deltaY * (e.deltaMode ? 0.06 : 0.0022), e.clientX - box.left, e.clientY - box.top);
    }, { passive: false });
    el.addEventListener('dblclick', function (e) {
      if (e.target.closest('.smap-pop, .smap-zoom')) return;
      var box = el.getBoundingClientRect();
      zoomAt(z + 1, e.clientX - box.left, e.clientY - box.top);
    });
    el.addEventListener('click', function (e) {
      if (moved) { moved = false; return; }
      var zb = e.target.closest('[data-z]');
      if (zb) { zoomAt(Math.round(z) + Number(zb.getAttribute('data-z')), W / 2, H / 2); return; }
      if (e.target.closest('.smap-pop, .smap-attr')) return;
      var gb = e.target.closest('[data-g]');
      if (!gb) { closePop(); return; }
      var g = groups[Number(gb.getAttribute('data-g'))];
      if (!g) return;
      if (g.items.length === 1) { openPop(g.items[0].html, g.items[0].id); return; }
      // 聚合点：放大到能分开；已经最大或者叠在同一处，就列出店名
      var ws_ = g.items.map(function (p) { return p.w; });
      var span = 0;
      ws_.forEach(function (w) { span = Math.max(span, Math.abs(w[0] - ws_[0][0]) + Math.abs(w[1] - ws_[0][1])); });
      if (z >= MAXZ - 0.5 || span < 0.0003) {
        openPop('<div class="pop"><b>' + g.items.length + ' 家餐厅</b><ul class="pop-list">' + g.items.map(function (p) {
          return '<li><a href="' + esc(p.u) + '">' + pinHTML(p) + esc(p.n) + '</a></li>';
        }).join('') + '</ul></div>', g.items[0].id);
        return;
      }
      closePop();
      fit(ws_, Math.min(MAXZ, z + 3));
      schedule();
    });

    if (window.ResizeObserver) new ResizeObserver(function () { schedule(); }).observe(el);
    else window.addEventListener('resize', schedule);

    this.set = function (list, o) {
      o = o || {};
      pts = list.filter(function (p) { return !isNaN(p.lat) && p.lat != null; });
      pts.forEach(function (p) { p.w = toWgs(p.lat, p.lng); });
      here = o.here ? toWgs(o.here[0], o.here[1]) : null;
      closePop();
      if (o.fit !== false) {
        var all = pts.map(function (p) { return p.w; });
        if (here) all.push(here);
        if (all.length) pendingFit = { list: all, maxZ: o.maxZoom || 16 };
      }
      schedule();
    };
    this.refresh = schedule;
  }

  // 配置了高德 key：用高德地图（同样的点、颜色、卡片），点多时用高德的聚合插件
  function AMapMap(el, AMap) {
    var map = new AMap.Map(el, { zoom: 12, resizeEnable: true, mapStyle: DARK ? 'amap://styles/dark' : 'amap://styles/whitesmoke' });
    var info = new AMap.InfoWindow({ isCustom: true, offset: new AMap.Pixel(0, -30), autoMove: true });
    map.on('click', function () { info.close(); });
    var cluster = null, markers = [], me = null, pts = [];
    function open(p) { info.setContent(p.html); info.open(map, [p.lng, p.lat]); }
    this.set = function (list, o) {
      o = o || {};
      pts = list.filter(function (p) { return !isNaN(p.lat) && p.lat != null; });
      info.close();
      if (cluster) { cluster.setMap(null); cluster = null; }
      if (markers.length) { map.remove(markers); markers = []; }
      if (me) { map.remove(me); me = null; }
      if (pts.length > 12 && AMap.MarkerCluster) {
        cluster = new AMap.MarkerCluster(map, pts.map(function (p, i) { return { lnglat: [p.lng, p.lat], i: i }; }), {
          gridSize: 48,
          renderMarker: function (ctx) {
            var p = pts[ctx.data[0].i];
            ctx.marker.setContent(pinHTML(p));
            ctx.marker.setAnchor('bottom-center');
            ctx.marker.setTitle(p.n);
            ctx.marker.on('click', function () { open(p); });
          },
          renderClusterMarker: function (ctx) {
            var p = pts[ctx.clusterData[0].i];
            ctx.marker.setContent('<span class="smap-cl ' + esc(p.s || '') + '">' + ctx.count + '</span>');
            ctx.marker.setAnchor('center');
          },
        });
      } else {
        markers = pts.map(function (p) {
          var mk = new AMap.Marker({ position: [p.lng, p.lat], title: p.n, anchor: 'bottom-center', content: pinHTML(p), zIndex: p.hl ? 150 : 100 });
          mk.on('click', function () { open(p); });
          return mk;
        });
        if (markers.length) map.add(markers);
      }
      if (o.here) { me = new AMap.Marker({ position: [o.here[1], o.here[0]], anchor: 'center', content: '<span class="me"></span>', zIndex: 200 }); map.add(me); }
      if (o.fit === false) return;
      var all = pts.map(function (p) { return [p.lng, p.lat]; });
      if (o.here) all.push([o.here[1], o.here[0]]);
      if (all.length === 1) { map.setZoomAndCenter(o.maxZoom || 16, all[0]); return; }
      if (!all.length) return;
      var lngs = all.map(function (a) { return a[0]; }), lats = all.map(function (a) { return a[1]; });
      map.setBounds(new AMap.Bounds([Math.min.apply(null, lngs), Math.min.apply(null, lats)], [Math.max.apply(null, lngs), Math.max.apply(null, lats)]), false, [56, 56, 56, 56]);
      if (map.getZoom() > (o.maxZoom || 16)) map.setZoom(o.maxZoom || 16);
    };
    this.refresh = function () { if (map.resize) map.resize(); };
  }

  function makeMap(el, opts) {
    opts = opts || {};
    var api = { impl: null, last: null };
    function useTiles() { el.innerHTML = ''; api.impl = new TileMap(el, opts); if (api.last) api.impl.set(api.last[0], api.last[1]); }
    if (AMAP_KEY) {
      loadAMap(AMAP_KEY, AMAP_SEC).then(function (AMap) {
        try { api.impl = new AMapMap(el, AMap); if (api.last) api.impl.set(api.last[0], api.last[1]); }
        catch (err) { useTiles(); }
      }, useTiles);
    } else useTiles();
    api.set = function (list, o) { api.last = [list, o]; if (api.impl) api.impl.set(list, o); };
    api.refresh = function () { if (api.impl) api.impl.refresh(); };
    return api;
  }

  // 只在地图滚到眼前时才创建（省流量，餐厅页大多数人不往下翻）
  function whenVisible(el, fn) {
    if (!window.IntersectionObserver) { fn(); return; }
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); fn(); }
    }, { rootMargin: '200px' });
    io.observe(el);
  }

  /* ---------- 餐厅页：小地图 ---------- */
  function initRestaurantMap() {
    var el = $('[data-rmap]');
    if (!el) return;
    var name = el.getAttribute('data-name') || '';
    var self = {
      id: '_self', lat: parseFloat(el.getAttribute('data-lat')), lng: parseFloat(el.getAttribute('data-lng')),
      s: el.getAttribute('data-style') || '', n: name, hl: true,
      html: '<div class="pop"><b>' + esc(name) + '</b><span>' + esc(el.getAttribute('data-addr') || '这家餐厅') + '</span></div>',
    };
    whenVisible(el, function () {
      makeMap(el, { coop: true }).set([self], { maxZoom: 16 });
    });
  }

  /* ---------- 城市页：列表 / 地图 ---------- */
  function initCityMap(getVisible) {
    var box = $('[data-city-map]');
    if (!box) return null;
    var canvas = $('[data-city-canvas]', box), note = $('[data-city-map-note]', box);
    var smap = null;
    return function show(on, here) {
      box.hidden = !on;
      if (!on) return;
      var rows = getVisible();
      var placed = rows.filter(function (a) { return a.getAttribute('data-lat'); });
      if (!smap) smap = makeMap(canvas);
      smap.set(placed.map(rowPoint), { here: here, maxZoom: 16 });
      smap.refresh();
      var off = rows.length - placed.length;
      note.textContent = rows.length + ' 家餐厅' + (off ? '，其中 ' + off + ' 家暂未上图（可切到列表查看）' : '');
    };
  }

  /* ---------- 附近：城市地图 / 列表，按榜单筛选，按需定位 ---------- */
  function initNearbyPage() {
    var page = $('[data-nearby-page]');
    if (!page) return;
    var btn = $('[data-locate]', page);
    var msg = $('[data-nearby-msg]', page);
    var sum = $('[data-nb-sum]', page);
    var listEl = $('[data-nearby-list]', page);
    var mapBox = $('[data-nb-map]', page);
    var canvas = $('[data-nb-canvas]', page);
    var off = $('[data-nb-off]', page);
    var citySel = $('[data-nb-city]', page);
    var sortSel = $('[data-nb-sort]', page);
    var nearOpt = $('option[data-near]', citySel);
    var views = $$('[data-view]', page);
    var chips = $$('[data-nb-f]', page);
    var state = { view: 'map', city: '', here: null, f: 'all' };
    var all = null, smap = null;

    function say(text) { msg.textContent = text; msg.hidden = !text; }
    function pass(r) {
      if (r.inactive || r.closed) return false;
      if (state.f === 'all') return true;
      var f = r.f || [];
      if (state.f === 'fifty') return f.indexOf('w50b') !== -1 || f.indexOf('a50b') !== -1;
      return f.indexOf(state.f) !== -1;
    }

    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      if (h.get('v') === 'list') state.view = 'list';
      if (['price-asc', 'price-desc'].includes(h.get('s'))) sortSel.value = h.get('s');
      if (h.get('city') && $('option[value="' + CSS.escape(h.get('city')) + '"]', citySel)) state.city = h.get('city');
      if (h.get('f') && chips.some(function (c) { return c.getAttribute('data-nb-f') === h.get('f'); })) state.f = h.get('f');
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.view === 'list') h.set('v', 'list');
      if (sortSel.value) h.set('s', sortSel.value);
      if (state.city && !state.here) h.set('city', state.city);
      if (state.f !== 'all') h.set('f', state.f);
      var s = h.toString();
      history.replaceState(null, '', location.pathname + location.search + (s ? '#' + s : ''));
    }

    // 当前要显示的餐厅：定位后按距离取最近 50 家；否则是所选城市的全部餐厅（按荣誉层级）
    function current() {
      var rows = all.filter(pass);
      if (state.here) {
        return rows.filter(function (r) { return r.lat != null; }).map(function (r) {
          return { r: r, d: geo.meters(state.here[0], state.here[1], r.lat, r.lng) };
        }).sort(function (a, b) { return a.d - b.d; }).slice(0, 50);
      }
      return rows.filter(function (r) { return r.ci === state.city; }).map(function (r) { return { r: r, d: null }; });
    }

    function summary(items) {
      var n = items.filter(function (x) { return x.r.lat == null; }).length;
      var label = state.f === 'all' ? '上榜餐厅' : (chips.filter(function (c) { return c.getAttribute('data-nb-f') === state.f; })[0] || {}).textContent + '餐厅';
      if (state.here) {
        var nearest = items.length ? items[0].d : Infinity;
        say(nearest > 50000 ? '你附近 50 公里内还没有已录入位置的' + label + '，下面是离你最近的几家。' : '');
        return '离你最近的 ' + items.length + ' 家' + label;
      }
      say('');
      var name = citySel.options[citySel.selectedIndex].text.replace(/（\d+）$/, '');
      return name + ' · ' + items.length + ' 家' + label + (n ? '，其中 ' + n + ' 家暂未上图' : '');
    }

    function renderList(items) {
      if (sortSel.value) items.sort(function (a, b) {
        return priceCompare(a.r.cents, b.r.cents, sortSel.value);
      });
      listEl.innerHTML = items.length ? items.map(function (x) {
        return rowHTML(x.r, x.d != null ? geo.fmt(x.d) : '', x.r.lat == null ? '暂未上图' : '');
      }).join('') : '<p class="empty">没有符合条件的餐厅。</p>';
    }

    function drawMap(items) {
      var pts = items.filter(function (x) { return x.r.lat != null; }).map(function (x) { return litePoint(x.r); });
      off.hidden = !!pts.length;
      if (!pts.length) off.innerHTML = '<b>这里没有可以上图的餐厅</b><span>' + (items.length ? '这些餐厅还没有录入精确坐标，请切换到列表查看。' : '换一个榜单或城市试试。') + '</span>';
      if (!smap) smap = makeMap(canvas);
      smap.set(pts, { here: state.here, maxZoom: 16 });
      smap.refresh();
    }

    function render() {
      views.forEach(function (v) { v.setAttribute('aria-pressed', v.getAttribute('data-view') === state.view ? 'true' : 'false'); });
      chips.forEach(function (c) { c.setAttribute('aria-pressed', c.getAttribute('data-nb-f') === state.f ? 'true' : 'false'); });
      mapBox.hidden = state.view !== 'map';
      listEl.hidden = state.view !== 'list';
      sortSel.hidden = listEl.hidden;
      sortSel.options[0].textContent = state.here ? '按距离' : '按荣誉层级';
      nearOpt.hidden = !state.here;
      citySel.value = state.here ? '' : state.city;
      if (!all) return;
      var items = current();
      sum.textContent = summary(items);
      if (state.view === 'list') renderList(items);
      else drawMap(items);
      writeHash();
    }

    views.forEach(function (v) {
      v.addEventListener('click', function () { state.view = v.getAttribute('data-view'); render(); });
    });
    chips.forEach(function (c) {
      c.addEventListener('click', function () { state.f = c.getAttribute('data-nb-f'); render(); });
    });
    sortSel.addEventListener('change', render);
    citySel.addEventListener('change', function () {
      if (!citySel.value) return;
      state.city = citySel.value;
      state.here = null;
      render();
    });
    btn.addEventListener('click', function () {
      btn.disabled = true;
      say('正在获取位置…');
      locate().then(function (pos) {
        state.here = pos;
        btn.disabled = false;
        btn.classList.add('ghost');
        btn.lastChild.textContent = '重新定位';
        render();
      }, function (err) { say(locateError(err)); btn.disabled = false; });
    });

    readHash();
    if (!state.city) state.city = $('option:not([data-near])', citySel).value;
    render();
    getJSON('restaurants.json').then(function (data) { all = data; render(); }, function () { say('数据暂时加载不了，请稍后再试。'); });
  }

  /* ---------- 首页“更多城市”左右翻页（只在电脑上显示按钮） ---------- */
  function initStrips() {
    $$('[data-strip]').forEach(function (strip) {
      var head = strip.previousElementSibling;
      var btns = head ? $$('[data-strip-go]', head) : [];
      if (!btns.length) return;
      function paint() {
        var max = strip.scrollWidth - strip.clientWidth - 2;
        btns[0].disabled = strip.scrollLeft <= 2;
        btns[1].disabled = strip.scrollLeft >= max;
        strip.classList.toggle('at-end', strip.scrollLeft >= max);
      }
      btns.forEach(function (b) {
        b.addEventListener('click', function () {
          strip.scrollBy({ left: Number(b.getAttribute('data-strip-go')) * strip.clientWidth * 0.85 });
        });
      });
      strip.addEventListener('scroll', paint, { passive: true });
      window.addEventListener('resize', paint);
      paint();
    });
  }

  /* ---------- 照片加载失败时显示“暂无照片” ---------- */
  function initPhotoFallback() {
    function fail(img) {
      img.parentNode.classList.add('none');
      img.hidden = true;
    }
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (img && img.tagName === 'IMG' && img.hasAttribute('data-photo')) fail(img);
    }, true);
    // 脚本运行前就已经加载失败的图片
    $$('img[data-photo]').forEach(function (img) {
      if (img.complete && !img.naturalWidth) fail(img);
    });
  }

  /* ---------- 餐厅详情（Claude artifact 版：正文打包在 assets/rb/*.json，按网址里的 #餐厅编号 显示） ---------- */
  function rBucket(slug, n) {
    // 和 shidan/site.py 的 r_bucket 算法一致
    var h = 0;
    for (var i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) % 4294967296;
    return h % n;
  }

  function initRestaurantShell() {
    var main = $('[data-r-shell]');
    if (!main) return;
    var n = Number(main.getAttribute('data-r-buckets')) || 1;
    function say(html) { main.innerHTML = '<p class="empty">' + html + '</p>'; }
    function show() {
      var slug = '';
      try { slug = decodeURIComponent(location.hash.slice(1)); } catch (e) { slug = ''; }
      var notFound = '没有找到这家餐厅。<a href="' + esc(BASE + 'cities/index.html') + '">按城市浏览</a>';
      if (!slug) { say(notFound); document.title = '没有找到这家餐厅 · 食单'; return; }
      getJSON('rb/' + rBucket(slug, n) + '.json').then(function (bucket) {
        var r = bucket[slug];
        if (!r) { say(notFound); document.title = '没有找到这家餐厅 · 食单'; return; }
        main.innerHTML = r.m;
        document.title = r.t;
        window.scrollTo(0, 0);
        initSaveButtons(main);
        initShareButtons(main);
        initMatrix(main);
      }, function () { say('数据暂时加载不了，请稍后再试。'); });
    }
    window.addEventListener('hashchange', show);
    show();
  }

  /* 历年荣誉表年份太多时，先停在最近几年，往左滑看更早的 */
  function initMatrix(root) {
    $$('[data-end]', root).forEach(function (box) { box.scrollLeft = box.scrollWidth; });
  }

  /* ---------- 启动 ---------- */
  function start() {
    initPhotoFallback();
    $$('[data-search]').forEach(initSearch);
    initSaveButtons();
    initShareButtons();
    initNavMenu();
    initCityFilters();
    initNearbyPage();
    initRestaurantMap();
    initStrips();
    initMatrix();
    initRestaurantShell();
  }
  // 从餐厅页返回时，浏览器会直接拿出之前的页面；别的标签页也可能刚改过，按钮要重新对一遍
  window.addEventListener('pageshow', function (e) { if (e.persisted) paintSaveButtons(); });
  window.addEventListener('storage', paintSaveButtons);

  // 给“我的美食档案”页（archive.js）用
  window.Shidan = {
    BASE: BASE, $: $, $$: $$, esc: esc, link: link, getJSON: getJSON, toast: toast, store: store, share: share, copy: copy, CANT_SAVE: CANT_SAVE,
    openVisit: openVisit, openSheet: openSheet, closeSheet: closeSheet, starsHTML: starsHTML, tagsHTML: tagsHTML, thumbHTML: thumbHTML,
    makeMap: makeMap, litePoint: litePoint, CHEV: CHEV
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
