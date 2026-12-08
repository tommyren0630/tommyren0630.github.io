/* 食单前端：搜索、城市筛选、收藏与去过、清单分享、附近。无依赖，渐进增强（不开 JS 也能看全部内容）。 */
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

  /* ---------- 本地清单 ---------- */
  var store = {
    key: function (kind) { return 'shidan.' + kind; },
    get: function (kind) {
      try {
        var v = JSON.parse(localStorage.getItem(store.key(kind)) || '[]');
        return Array.isArray(v) ? v : [];
      } catch (e) { return []; }
    },
    set: function (kind, ids) {
      try { localStorage.setItem(store.key(kind), JSON.stringify(ids)); return true; } catch (e) { return false; }
    },
    has: function (kind, id) { return store.get(kind).indexOf(id) !== -1; },
    toggle: function (kind, id) {
      var ids = store.get(kind);
      var i = ids.indexOf(id);
      if (i === -1) ids.unshift(id); else ids.splice(i, 1);
      return store.set(kind, ids) ? i === -1 : null;
    }
  };

  var SAVE_TEXT = {
    saved: { on: '已收藏', off: '收藏', added: '已加入“想去”', removed: '已从“想去”移除' },
    visited: { on: '已去过', off: '去过', added: '已标记为去过', removed: '已取消“去过”' }
  };

  function paintSaveButton(btn) {
    var kind = btn.getAttribute('data-kind');
    var on = store.has(kind, btn.getAttribute('data-save'));
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    var label = $('span', btn);
    if (label) label.textContent = SAVE_TEXT[kind][on ? 'on' : 'off'];
  }

  function initSaveButtons(root) {
    $$('[data-save]', root).forEach(function (btn) {
      paintSaveButton(btn);
      btn.addEventListener('click', function () {
        var kind = btn.getAttribute('data-kind');
        var added = store.toggle(kind, btn.getAttribute('data-save'));
        if (added === null) { toast('浏览器不允许保存，可能开启了无痕模式'); return; }
        paintSaveButton(btn);
        toast(SAVE_TEXT[kind][added ? 'added' : 'removed']);
      });
    });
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
    var state = { f: 'all', c: '', s: 'tier', l: '', p: '' };
    var LEVEL_ATTR = { 'michelin-star': 'data-mstar', blackpearl: 'data-bp' };
    function levelSel() { return levelSels.filter(function (s) { return s.getAttribute('data-level') === state.f; })[0]; }
    var here = null;

    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      if (h.get('f') && chips.some(function (c) { return c.getAttribute('data-chip') === h.get('f'); })) state.f = h.get('f');
      if (h.get('c') && cuisineSel && $('option[value="' + CSS.escape(h.get('c')) + '"]', cuisineSel)) state.c = h.get('c');
      if (h.get('s') === 'name') state.s = 'name';
      if (/^[123]$/.test(h.get('l') || '') && LEVEL_ATTR[state.f]) state.l = h.get('l');
      if (/^[1-4]$/.test(h.get('p') || '')) state.p = h.get('p');
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.f !== 'all') h.set('f', state.f);
      if (state.c) h.set('c', state.c);
      if (state.s === 'name') h.set('s', 'name');
      if (state.l) h.set('l', state.l);
      if (state.p) h.set('p', state.p);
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
    readHash();
    if (state.f !== 'all' || state.c || state.s !== 'tier' || state.p) apply();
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
      '<span class="row-p' + (r.p ? '' : ' none') + '">' + (r.p ? '人均 ' + esc(r.p) : '暂无价格') + '</span>' +
      (tags ? '<span class="tags">' + tags + '</span>' : '') + '</span>' + CHEV + '</a>';
  }

  /* ---------- 我的清单 ---------- */
  function initSavedPage() {
    var page = $('[data-saved-page]');
    if (!page) return;
    var listEl = $('[data-saved-list]', page);
    var emptyEl = $('[data-saved-empty]', page);
    var actions = $('[data-saved-actions]', page);
    var sharedBar = $('[data-shared]', page);
    var segs = $$('[data-tab]', page);
    var tab = 'saved';
    var sharedIds = null;

    window.addEventListener('hashchange', function () { location.reload(); });
    var h = new URLSearchParams(location.hash.slice(1));
    if (h.get('ids')) {
      sharedIds = h.get('ids').split(',').filter(function (x) { return /^[a-z0-9][a-z0-9-]*$/.test(x); }).slice(0, 200);
    }

    getJSON('restaurants.json').then(function (all) {
      var byId = {};
      all.forEach(function (r) { byId[r.id] = r; });

      function counts() {
        ['saved', 'visited'].forEach(function (k) {
          var n = store.get(k).filter(function (id) { return byId[id]; }).length;
          var el = $('[data-n="' + k + '"]', page);
          if (el) el.textContent = n ? n : '';
        });
      }

      function render() {
        var ids = sharedIds || store.get(tab);
        var items = ids.map(function (id) { return byId[id]; }).filter(Boolean);
        listEl.innerHTML = items.map(function (r) { return rowHTML(r); }).join('');
        emptyEl.hidden = items.length !== 0;
        if (sharedIds) emptyEl.textContent = '这份清单里的餐厅暂时都找不到了。';
        actions.hidden = !!sharedIds || items.length === 0;
        segs.forEach(function (s) {
          s.setAttribute('aria-pressed', !sharedIds && s.getAttribute('data-tab') === tab ? 'true' : 'false');
        });
        counts();
      }

      segs.forEach(function (s) {
        s.addEventListener('click', function () {
          if (sharedIds) {
            sharedIds = null;
            sharedBar.hidden = true;
            history.replaceState(null, '', location.pathname);
          }
          tab = s.getAttribute('data-tab');
          render();
        });
      });

      if (sharedIds) {
        sharedBar.hidden = false;
        $('[data-import]', page).addEventListener('click', function () {
          var mine = store.get('saved');
          var added = 0;
          sharedIds.forEach(function (id) { if (byId[id] && mine.indexOf(id) === -1) { mine.push(id); added++; } });
          if (!store.set('saved', mine)) { toast('浏览器不允许保存，可能开启了无痕模式'); return; }
          sharedIds = null;
          sharedBar.hidden = true;
          history.replaceState(null, '', location.pathname);
          tab = 'saved';
          render();
          toast(added ? '已加入 ' + added + ' 家到“想去”' : '这些餐厅都已经在你的清单里了');
        });
      }

      $('[data-share-list]', page).addEventListener('click', function () {
        var ids = store.get(tab).filter(function (id) { return byId[id]; });
        var url = location.origin + BASE + 'saved/#ids=' + ids.join(',');
        share(tab === 'saved' ? '我想去的餐厅' : '我去过的餐厅', url);
      });

      render();
    }, function () {
      emptyEl.textContent = '清单暂时加载不了，请稍后再试。';
      emptyEl.hidden = false;
    });
  }

  /* ---------- 附近：城市分布地图 / 列表，按需定位 ---------- */
  function loadAMap(key, sec) {
    if (window.AMap) return Promise.resolve(window.AMap);
    if (loadAMap.p) return loadAMap.p;
    if (sec) window._AMapSecurityConfig = { securityJsCode: sec };
    loadAMap.p = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(key);
      s.async = true;
      s.onload = function () { window.AMap ? resolve(window.AMap) : reject(new Error('no AMap')); };
      s.onerror = function () { loadAMap.p = null; reject(new Error('load failed')); };
      document.head.appendChild(s);
    });
    return loadAMap.p;
  }

  function initNearbyPage() {
    var page = $('[data-nearby-page]');
    if (!page) return;
    var key = page.getAttribute('data-amap-key') || '';
    var sec = page.getAttribute('data-amap-sec') || '';
    var btn = $('[data-locate]', page);
    var msg = $('[data-nearby-msg]', page);
    var sum = $('[data-nb-sum]', page);
    var listEl = $('[data-nearby-list]', page);
    var mapBox = $('[data-nb-map]', page);
    var canvas = $('[data-nb-canvas]', page);
    var off = $('[data-nb-off]', page);
    var citySel = $('[data-nb-city]', page);
    var nearOpt = $('option[data-near]', citySel);
    var views = $$('[data-view]', page);
    var state = { view: 'map', city: '', here: null };
    var all = null, map = null, layer = [], info = null;

    function say(text) { msg.textContent = text; msg.hidden = !text; }

    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      if (h.get('v') === 'list') state.view = 'list';
      if (h.get('city') && $('option[value="' + CSS.escape(h.get('city')) + '"]', citySel)) state.city = h.get('city');
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.view === 'list') h.set('v', 'list');
      if (state.city && !state.here) h.set('city', state.city);
      var s = h.toString();
      history.replaceState(null, '', location.pathname + location.search + (s ? '#' + s : ''));
    }

    // 当前要显示的餐厅：定位后按距离取最近 50 家；否则是所选城市的全部餐厅（按荣誉层级）
    function current() {
      if (state.here) {
        return all.filter(function (r) { return r.lat != null; }).map(function (r) {
          return { r: r, d: geo.meters(state.here[0], state.here[1], r.lat, r.lng) };
        }).sort(function (a, b) { return a.d - b.d; }).slice(0, 50);
      }
      return all.filter(function (r) { return r.ci === state.city; }).map(function (r) { return { r: r, d: null }; });
    }

    function summary(items) {
      var off = items.filter(function (x) { return x.r.lat == null; }).length;
      if (state.here) {
        var nearest = items.length ? items[0].d : Infinity;
        say(nearest > 50000 ? '你附近 50 公里内还没有已录入位置的上榜餐厅，下面是离你最近的几家。' : '');
        return '离你最近的 ' + items.length + ' 家上榜餐厅';
      }
      say('');
      var name = citySel.options[citySel.selectedIndex].text.replace(/（\d+）$/, '');
      return name + ' · ' + items.length + ' 家上榜餐厅' + (off ? '，其中 ' + off + ' 家暂未上图' : '');
    }

    function renderList(items) {
      listEl.innerHTML = items.map(function (x) {
        return rowHTML(x.r, x.d != null ? geo.fmt(x.d) : '', x.r.lat == null ? '暂未上图' : '');
      }).join('');
    }

    function popupHTML(r) {
      return '<div class="pop"><b>' + esc(r.n) + '</b><span>' + esc(r.m) + (r.p ? ' · 人均 ' + esc(r.p) : '') + '</span>' +
        '<span class="tags">' + tagsHTML(r) + '</span><a href="' + esc(link(r.u)) + '">查看详情' + CHEV + '</a></div>';
    }

    // 没有配置高德 key 时的替代：按经纬度画一张没有底图的分布示意，可以缩放、拖动，标记一样能点开看店名、荣誉和详情
    function drawPlain(items) {
      var pts = items.filter(function (x) { return x.r.lat != null; });
      canvas.className = 'nb-map-canvas plain';
      if (!pts.length) {
        canvas.innerHTML = '';
        off.hidden = false;
        off.innerHTML = '<b>这里的餐厅暂未上图</b><span>还没有录入精确坐标，请切换到列表查看。</span>';
        return;
      }
      off.hidden = true;
      var lats = pts.map(function (x) { return x.r.lat; }), lngs = pts.map(function (x) { return x.r.lng; });
      if (state.here) { lats.push(state.here[0]); lngs.push(state.here[1]); }
      var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
      var minLng = Math.min.apply(null, lngs), maxLng = Math.max.apply(null, lngs);
      var k = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
      var w = canvas.clientWidth, h = canvas.clientHeight, pad = 40;
      var s = Math.min((w - 2 * pad) / Math.max((maxLng - minLng) * k, 0.004), (h - 2 * pad) / Math.max(maxLat - minLat, 0.004));
      var cx = (minLng + maxLng) / 2, cy = (minLat + maxLat) / 2;
      var view = { z: 1, x: 0, y: 0 }; // 缩放倍数、平移（像素）
      function xy(lat, lng) { return [w / 2 + view.x + (lng - cx) * k * s * view.z, h / 2 + view.y - (lat - cy) * s * view.z]; }
      // 荣誉高的后画，压在上面
      var html = pts.map(function (x, i) {
        var r = x.r, style = (r.t && r.t[0] && r.t[0].s) || '';
        return '<button type="button" class="pin-at" data-i="' + i + '" aria-label="' + esc(r.n) + '"><span class="pin ' + esc(style) + '"></span></button>';
      }).reverse().join('');
      if (state.here) html += '<span class="me-at"><span class="me"></span></span>';
      canvas.innerHTML = '<div class="plain-layer">' + html + '<div class="pop-at" hidden></div></div>' +
        '<div class="plain-zoom"><button type="button" data-z="1.6" aria-label="放大">+</button><button type="button" data-z="0.625" aria-label="缩小">−</button></div>' +
        '<p class="nb-plain-note">分布示意 · 暂未接入地图底图</p>';
      var pop = canvas.querySelector('.pop-at'), pins = Array.prototype.slice.call(canvas.querySelectorAll('.pin-at'));
      var me = canvas.querySelector('.me-at'), openI = -1;
      function place() {
        pins.forEach(function (b) {
          var r = pts[Number(b.getAttribute('data-i'))].r, p = xy(r.lat, r.lng);
          b.style.left = Math.round(p[0]) + 'px'; b.style.top = Math.round(p[1]) + 'px';
        });
        if (me) { var q = xy(state.here[0], state.here[1]); me.style.left = Math.round(q[0]) + 'px'; me.style.top = Math.round(q[1]) + 'px'; }
        if (openI >= 0) showPop(openI);
      }
      function showPop(i) {
        openI = i;
        var r = pts[i].r, p = xy(r.lat, r.lng);
        pop.innerHTML = popupHTML(r);
        pop.hidden = false;
        var pw = pop.offsetWidth, ph = pop.offsetHeight;
        pop.style.left = Math.max(8, Math.min(w - pw - 8, p[0] - pw / 2)) + 'px';
        pop.style.top = (p[1] - ph - 30 >= 8 ? p[1] - ph - 30 : Math.min(h - ph - 8, p[1] + 8)) + 'px';
      }
      function zoom(f, ox, oy) {
        var z = Math.max(1, Math.min(40, view.z * f));
        f = z / view.z;
        // 以 (ox, oy) 为中心缩放
        view.x = (view.x + w / 2 - ox) * f + ox - w / 2;
        view.y = (view.y + h / 2 - oy) * f + oy - h / 2;
        view.z = z;
        if (z === 1) { view.x = 0; view.y = 0; }
        place();
      }
      place();
      var drag = null, moved = false;
      canvas.onpointerdown = function (e) {
        if (e.target.closest('.pop-at, .plain-zoom')) return;
        drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        moved = false;
      };
      canvas.onpointermove = function (e) {
        if (!drag) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
        moved = true;
        view.x = drag.vx + dx; view.y = drag.vy + dy;
        place();
      };
      canvas.onpointerup = canvas.onpointercancel = function () { drag = null; };
      canvas.onwheel = function (e) {
        e.preventDefault();
        var box = canvas.getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - box.left, e.clientY - box.top);
      };
      canvas.onclick = function (e) {
        if (moved) { moved = false; return; }
        var z = e.target.closest('[data-z]');
        if (z) { zoom(Number(z.getAttribute('data-z')), w / 2, h / 2); return; }
        var b = e.target.closest('.pin-at');
        if (b) { showPop(Number(b.getAttribute('data-i'))); return; }
        if (!e.target.closest('.pop-at')) { pop.hidden = true; openI = -1; }
      };
    }

    function drawMap(items) {
      if (!key) { drawPlain(items); return; }
      off.hidden = true;
      loadAMap(key, sec).then(function (AMap) {
        if (!map) {
          map = new AMap.Map(canvas, { zoom: 12, resizeEnable: true });
          info = new AMap.InfoWindow({ isCustom: true, offset: new AMap.Pixel(0, -34), autoMove: true });
          map.on('click', function () { info.close(); });
        }
        map.remove(layer);
        layer = [];
        items.forEach(function (x) {
          var r = x.r;
          if (r.lat == null) return;
          var style = (r.t && r.t[0] && r.t[0].s) || '';
          var mk = new AMap.Marker({
            position: [r.lng, r.lat], title: r.n, anchor: 'bottom-center',
            content: '<span class="pin ' + esc(style) + '"></span>',
          });
          mk.on('click', function () { info.setContent(popupHTML(r)); info.open(map, [r.lng, r.lat]); });
          layer.push(mk);
        });
        if (state.here) {
          layer.push(new AMap.Marker({ position: [state.here[1], state.here[0]], anchor: 'center', content: '<span class="me"></span>', zIndex: 200 }));
        }
        map.add(layer);
        if (layer.length) map.setFitView(layer, false, [48, 48, 48, 48], 16);
      }, function () {
        off.hidden = false;
        off.innerHTML = '<b>地图加载失败</b><span>请检查网络后刷新，或者先用列表查看。</span>';
      });
    }

    function render() {
      views.forEach(function (v) { v.setAttribute('aria-pressed', v.getAttribute('data-view') === state.view ? 'true' : 'false'); });
      mapBox.hidden = state.view !== 'map';
      listEl.hidden = state.view !== 'list';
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

    var resizing = null;
    window.addEventListener('resize', function () {
      if (key || state.view !== 'map' || !all) return;
      clearTimeout(resizing);
      resizing = setTimeout(function () { drawPlain(current()); }, 150);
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
      }, function () { say('数据暂时加载不了，请稍后再试。'); });
    }
    window.addEventListener('hashchange', show);
    show();
  }

  /* ---------- 启动 ---------- */
  function start() {
    initPhotoFallback();
    $$('[data-search]').forEach(initSearch);
    initSaveButtons();
    initShareButtons();
    initNavMenu();
    initCityFilters();
    initSavedPage();
    initNearbyPage();
    initStrips();
    initRestaurantShell();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
