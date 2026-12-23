/* 城市页的筛选、排序和地图；附近页。要先加载 map.js。 */
(function () {
  'use strict';
  var S = window.Shidan, M = window.ShidanMap, $ = S.$, $$ = S.$$, geo = M.geo;
  var SORTS = ['name', 'price-asc', 'price-desc'], TIMES = ['now', 'lunch', 'dinner'];

  function press(buttons, attr, value) {
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute(attr) === value ? 'true' : 'false'); });
  }
  /* 没有价格的不管怎么排都在最后 */
  function byPrice(x, y, order) {
    if (!x || !y) return Number(!x) - Number(!y);
    return order === 'price-asc' ? x - y : y - x;
  }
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

  /* ---------- 城市页 ---------- */
  function initCity(wrap) {
    var rows = $$('[data-row]', wrap).map(function (el, i) {
      var get = function (k) { return el.getAttribute('data-' + k) || ''; }, h = $('[data-h]', el);
      return {
        el: el, i: i, f: get('codes').split(' '), cny: Number(get('cny')), tier: get('price'), pinyin: get('pinyin'), hours: h ? h.getAttribute('data-h') : '',
        lat: parseFloat(get('lat')), lng: parseFloat(get('lng')), dist: null, on: true
      };
    });
    var chips = $$('[data-chip]'), views = $$('[data-cview]'), levels = $$('[data-level]');
    var sortSel = $('[data-sort]'), cuisineSel = $('[data-cuisine]'), priceSel = $('[data-price-sel]'), timeSel = $('[data-time]');
    var countEl = $('[data-count]'), emptyEl = $('[data-empty]');
    var mapBox = $('[data-city-map]'), map = null;
    var state = { f: 'all', c: '', s: 'tier', l: '', p: '', t: '', v: 'list' }, here = null;

    function hasOption(sel, value) { return !!sel && Array.prototype.some.call(sel.options, function (o) { return o.value === value; }); }
    function levelSel() { return levels.filter(function (s) { return s.getAttribute('data-level') === state.f; })[0]; }
    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1)), get = function (k) { return h.get(k) || ''; };
      if (chips.some(function (c) { return c.getAttribute('data-chip') === get('f'); })) state.f = get('f');
      if (hasOption(cuisineSel, get('c'))) state.c = get('c');
      if (SORTS.indexOf(get('s')) !== -1) state.s = get('s');
      if (hasOption(levelSel(), get('l'))) state.l = get('l');
      if (hasOption(priceSel, get('p'))) state.p = get('p');
      if (TIMES.indexOf(get('t')) !== -1) state.t = get('t');
      if (get('v') === 'map' && mapBox) state.v = 'map';
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.f !== 'all') h.set('f', state.f);
      if (SORTS.indexOf(state.s) !== -1) h.set('s', state.s);
      ['c', 'l', 'p', 't'].forEach(function (k) { if (state[k]) h.set(k, state[k]); });
      if (state.v === 'map') h.set('v', 'map');
      S.setHash(h.toString());
      S.remember({ near: state.s === 'distance' }); // 只记“按距离排”这件事，不记位置
    }
    function pass(r) {
      function any(codes) { return codes.some(function (c) { return r.f.indexOf(c) !== -1; }); }
      return (state.f === 'all' || any([state.f])) && (!state.l || any([state.l])) &&
        (!state.c || any(state.c.split('|'))) && // 一个选项可能对应几个同名菜系
        (!state.p || r.tier === state.p) && (!state.t || window.ShidanHours.match(r.hours, state.t));
    }
    function order(a, b) {
      var d = 0;
      if (state.s === 'name') d = a.pinyin.localeCompare(b.pinyin);
      else if (state.s === 'distance') d = (a.dist == null ? Infinity : a.dist) < (b.dist == null ? Infinity : b.dist) ? -1 : a.dist === b.dist ? 0 : 1;
      else if (state.s !== 'tier') d = byPrice(a.cny, b.cny, state.s);
      return d || a.i - b.i;
    }
    function apply() {
      var shown = rows.filter(function (r) { r.on = pass(r); r.el.hidden = !r.on; return r.on; });
      rows.slice().sort(order).forEach(function (r) { wrap.appendChild(r.el); });
      press(chips, 'data-chip', state.f);
      press(views, 'data-cview', state.v);
      levels.forEach(function (s) { s.hidden = s !== levelSel(); s.value = s.hidden ? '' : state.l; });
      sortSel.value = state.s;
      if (cuisineSel) cuisineSel.value = state.c;
      priceSel.value = state.p;
      timeSel.value = state.t;
      countEl.textContent = shown.length + ' 家餐厅';
      emptyEl.hidden = shown.length > 0;
      wrap.hidden = state.v === 'map';
      if (mapBox) mapBox.hidden = state.v !== 'map' || !shown.length;
      if (mapBox && !mapBox.hidden) drawMap(shown);
      writeHash();
    }
    function drawMap(shown) {
      var pts = shown.filter(function (r) { return !isNaN(r.lat); }).map(function (r) { return M.rowPoint(r.el); });
      var focus = M.focus(pts), off = shown.length - pts.length, far = pts.length - focus.length;
      if (!map) map = M.make($('[data-city-canvas]', mapBox));
      map.set(pts, { here: here, focus: focus });
      map.refresh();
      $('[data-city-map-note]', mapBox).textContent = shown.length + ' 家餐厅' + (far ? '，其中 ' + far + ' 家离市区较远，缩小地图可以看到' : '') +
        (off ? (far ? '，' : '，其中 ') + off + ' 家暂未上图' : '');
    }
    function sortByDistance() {
      if (!rows.some(function (r) { return !isNaN(r.lat); })) { S.toast('这里的餐厅还没有精确坐标，暂时不能按距离排。'); apply(); return; }
      if (!here) S.toast('正在获取位置…');
      (here ? Promise.resolve(here) : locate()).then(function (pos) {
        here = pos;
        rows.forEach(function (r) {
          r.dist = isNaN(r.lat) ? null : geo.meters(pos[0], pos[1], r.lat, r.lng);
          $('[data-dist]', r.el).textContent = r.dist == null ? '' : ' · ' + geo.fmt(r.dist);
        });
        state.s = 'distance';
        apply();
        S.restoreScroll();
      }, function (err) { S.toast(locateError(err)); state.s = 'tier'; apply(); });
    }

    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        if (c.getAttribute('data-chip') !== state.f) state.l = ''; // 换榜单时清掉之前选的等级
        state.f = c.getAttribute('data-chip');
        apply();
      });
    });
    views.forEach(function (b) { b.addEventListener('click', function () { state.v = b.getAttribute('data-cview'); apply(); }); });
    [[cuisineSel, 'c'], [priceSel, 'p'], [timeSel, 't']].concat(levels.map(function (s) { return [s, 'l']; })).forEach(function (x) {
      if (x[0]) x[0].addEventListener('change', function () { state[x[1]] = x[0].value; apply(); });
    });
    sortSel.addEventListener('change', function () {
      if (sortSel.value === 'distance') sortByDistance();
      else { state.s = sortSel.value; apply(); }
    });
    // 停在这一页时到了开门、关门的点，“现在营业”要跟着变
    document.addEventListener('visibilitychange', function () { if (!document.hidden && state.t === 'now') apply(); });
    readHash();
    if (location.hash.length > 1) apply();
    if (S.recall('near')) sortByDistance();
  }

  /* ---------- 附近：城市地图 / 列表，按榜单筛选，点了按钮才定位 ---------- */
  function initNearby(page) {
    var btn = $('[data-locate]', page), msg = $('[data-nearby-msg]', page), sum = $('[data-nb-sum]', page), listEl = $('[data-nearby-list]', page);
    var mapBox = $('[data-nb-map]', page), offEl = $('[data-nb-off]', page);
    var citySel = $('[data-nb-city]', page), sortSel = $('[data-nb-sort]', page), timeSel = $('[data-nb-time]', page), nearOpt = $('option[data-near]', citySel);
    var views = $$('[data-view]', page), chips = $$('[data-nb-f]', page);
    var state = { view: 'map', city: '', here: null, f: 'all' };
    var all = null, map = null;

    function say(text) { msg.textContent = text; msg.hidden = !text; }
    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      if (h.get('v') === 'list') state.view = 'list';
      if (SORTS.indexOf(h.get('s')) > 0) sortSel.value = h.get('s');
      if (TIMES.indexOf(h.get('t')) !== -1) timeSel.value = h.get('t');
      if (h.get('city') && $('option[value="' + CSS.escape(h.get('city')) + '"]', citySel)) state.city = h.get('city');
      if (chips.some(function (c) { return c.getAttribute('data-nb-f') === h.get('f'); })) state.f = h.get('f');
    }
    function writeHash() {
      var h = new URLSearchParams();
      if (state.view === 'list') h.set('v', 'list');
      if (sortSel.value) h.set('s', sortSel.value);
      if (timeSel.value) h.set('t', timeSel.value);
      if (state.city && !state.here) h.set('city', state.city);
      if (state.f !== 'all') h.set('f', state.f);
      S.setHash(h.toString());
      S.remember({ near: !!state.here });
    }
    function pass(r) {
      var f = r.f || [];
      return !!r.on && (state.f === 'all' || state.f.split('|').some(function (c) { return f.indexOf(c) !== -1; })) &&
        (!timeSel.value || window.ShidanHours.match(r.h, timeSel.value));
    }
    /* 定位后按距离取最近 50 家；否则是所选城市的全部餐厅（按荣誉层级） */
    function current() {
      var rows = all.filter(pass);
      if (!state.here) return rows.filter(function (r) { return r.ci === state.city; }).map(function (r) { return { r: r, d: null }; });
      return rows.filter(function (r) { return r.lat != null; }).map(function (r) {
        return { r: r, d: geo.meters(state.here[0], state.here[1], r.lat, r.lng) };
      }).sort(function (a, b) { return a.d - b.d; }).slice(0, 50);
    }
    function summary(items) {
      var off = items.filter(function (x) { return x.r.lat == null; }).length;
      var label = state.f === 'all' ? '上榜餐厅' : chips.filter(function (c) { return c.getAttribute('data-nb-f') === state.f; })[0].textContent + '餐厅';
      if (state.here) {
        say(!items.length || items[0].d > 50000 ? '你附近 50 公里内没有符合条件的' + label + (items.length ? '，下面是离你最近的几家。' : '。') : '');
        return items.length ? '离你最近的 ' + items.length + ' 家' + label : '';
      }
      say('');
      return citySel.options[citySel.selectedIndex].text.replace(/（\d+）$/, '') + ' · ' + items.length + ' 家' + label + (off ? '，其中 ' + off + ' 家暂未上图' : '');
    }
    function drawList(items) {
      if (sortSel.value) items.sort(function (a, b) { return byPrice(a.r.p, b.r.p, sortSel.value); });
      listEl.innerHTML = items.length ? items.map(function (x) {
        return S.rowHTML(x.r, x.d != null ? geo.fmt(x.d) : x.r.lat == null ? '暂未上图' : '');
      }).join('') : '<p class="empty">没有符合条件的餐厅。</p>';
      S.paintHours(listEl);
    }
    function drawMap(items) {
      var pts = items.filter(function (x) { return x.r.lat != null; }).map(function (x) { return M.litePoint(x.r); });
      offEl.hidden = !!pts.length;
      if (!pts.length) offEl.innerHTML = '<b>这里没有可以上图的餐厅</b><span>' + (items.length ? '这些餐厅还没有录入精确坐标，请切换到列表查看。' : '换一个榜单、时间或城市试试。') + '</span>';
      if (!map) map = M.make($('[data-nb-canvas]', page));
      map.set(pts, { here: state.here, focus: state.here ? null : M.focus(pts) });
      map.refresh();
    }
    function render() {
      press(views, 'data-view', state.view);
      press(chips, 'data-nb-f', state.f);
      mapBox.hidden = $('.map-legend', page).hidden = state.view !== 'map';
      listEl.hidden = sortSel.hidden = state.view !== 'list';
      sortSel.options[0].textContent = state.here ? '按距离' : '按荣誉层级';
      nearOpt.hidden = !state.here;
      citySel.value = state.here ? '' : state.city;
      if (!all) return;
      var items = current();
      sum.textContent = summary(items);
      if (state.view === 'list') drawList(items); else drawMap(items);
      writeHash();
    }
    function useHere() {
      btn.disabled = true;
      say('正在获取位置…');
      return locate().then(function (pos) {
        state.here = pos;
        btn.classList.add('ghost');
        $('span', btn).textContent = '重新定位';
        btn.disabled = false;
        render();
      }, function (err) { btn.disabled = false; say(locateError(err)); });
    }

    views.forEach(function (v) { v.addEventListener('click', function () { state.view = v.getAttribute('data-view'); render(); }); });
    chips.forEach(function (c) { c.addEventListener('click', function () { state.f = c.getAttribute('data-nb-f'); render(); }); });
    sortSel.addEventListener('change', render);
    timeSel.addEventListener('change', render);
    citySel.addEventListener('change', function () { state.city = citySel.value; state.here = null; render(); });
    btn.addEventListener('click', useHere);

    readHash();
    if (!state.city) state.city = $('option:not([data-near])', citySel).value;
    render();
    S.getData().then(function (data) {
      all = data.rows;
      if (S.recall('near')) useHere().then(S.restoreScroll); // 从餐厅页返回，之前是按距离看的
      else { render(); S.restoreScroll(); }
    }, function () { say('数据暂时加载不了，请稍后再试。'); });
  }

  var rows = $('[data-rows]'), page = $('[data-nearby-page]');
  if (rows) initCity(rows);
  if (page) initNearby(page);
})();
