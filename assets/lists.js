/* 城市页的筛选、排序和地图；附近页。要先加载 map.js 和 mapview.js。 */
(function () {
  'use strict';
  var S = window.Shidan, M = window.ShidanMap, $ = S.$, $$ = S.$$, geo = M.geo;
  var SORTS = ['name', 'price-asc', 'price-desc'], TIMES = ['now', 'lunch', 'dinner'];

  var touched = false; // 有人点过之后才用滑的；刚打开、从餐厅页返回时直接到位
  window.addEventListener('pointerdown', function () { touched = true; }, { capture: true, once: true });
  function press(buttons, attr, value) {
    buttons.forEach(function (b) {
      var on = b.getAttribute(attr) === value, bar = b.parentNode;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on && (b.offsetLeft < bar.scrollLeft || b.offsetLeft + b.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollTo({ left: b.offsetLeft - 60, behavior: touched ? 'smooth' : 'auto' }); // 选中的筛选滑到看得见的地方
    });
  }
  /* 全屏地图顶上的下拉框只显示字：把选中的那一项写出来，选过的变黑 */
  function picks() {
    $$('[data-pick]').forEach(function (p) {
      var s = $('select', p), o = s.options[s.selectedIndex];
      p.hidden = s.hidden;
      p.classList.toggle('on', !!s.value);
      p.firstElementChild.textContent = o ? o.text.replace(/（\d+）$/, '').replace(/^超过 ([\d,]+) 至 ([\d,]+) 元$/, '¥$1–$2') : ''; // 胶囊里写短一点
    });
  }
  /* 没有价格的不管怎么排都在最后 */
  function byPrice(x, y, order) {
    if (!x || !y) return Number(!x) - Number(!y);
    return order === 'price-asc' ? x - y : y - x;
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
    var mapBox = $('[data-map-view]'), aimed = false;
    var map = mapBox && window.ShidanMapView(mapBox, { top: $('[data-filters]'), all: closeMap, what: '这座城市的上榜餐厅' });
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
      picks();
      countEl.textContent = shown.length + ' 家餐厅';
      emptyEl.hidden = shown.length > 0;
      wrap.inert = state.v === 'map';
      if (map) map.show(state.v === 'map');
      if (map && state.v === 'map') drawMap(shown);
      writeHash();
    }
    function drawMap(shown) {
      var pts = shown.filter(function (r) { return !isNaN(r.lat); }).map(function (r) { return M.dress(r.pt || (r.pt = M.rowPoint(r.el)), state.f); });
      map.set(pts, { fit: aimed ? null : M.core(pts), all: '全部 ' + shown.length + ' 家' });
      aimed = true;
    }
    /* 进地图时在浏览器历史里多记一步，手机上往回滑就是回到列表 */
    function openMap() {
      history.pushState({ pushed: 1 }, '', location.href);
      state.v = 'map';
      apply();
    }
    function closeMap() {
      if (S.recall('pushed')) { history.back(); return; }
      state.v = 'list';
      apply();
    }
    function sortByDistance() {
      if (!rows.some(function (r) { return !isNaN(r.lat); })) { S.toast('这里的餐厅还没有精确坐标，暂时不能按距离排。'); apply(); return; }
      if (!here) S.toast('正在获取位置…');
      (here ? Promise.resolve(here) : M.locate()).then(function (pos) {
        here = pos;
        rows.forEach(function (r) {
          r.dist = isNaN(r.lat) ? null : geo.meters(pos[0], pos[1], r.lat, r.lng);
          $('[data-dist]', r.el).textContent = r.dist == null ? '' : ' · ' + geo.fmt(r.dist);
        });
        state.s = 'distance';
        apply();
        S.restoreScroll();
      }, function (err) { S.toast(M.locateError(err)); state.s = 'tier'; apply(); });
    }

    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        if (c.getAttribute('data-chip') !== state.f) state.l = ''; // 换榜单时清掉之前选的等级
        state.f = c.getAttribute('data-chip');
        apply();
      });
    });
    views.forEach(function (b) { b.addEventListener('click', function () { if (b.getAttribute('data-cview') === 'map' && state.v !== 'map') openMap(); }); });
    if (map) $('[data-map-back]').addEventListener('click', closeMap);
    window.addEventListener('popstate', function () {
      state.v = map && new URLSearchParams(location.hash.slice(1)).get('v') === 'map' ? 'map' : 'list';
      apply();
    });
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

  /* ---------- 附近：全屏地图上是所有城市的餐厅，选城市就是把镜头挪过去；也可以看列表 ---------- */
  function initNearby(page) {
    var btn = $('[data-locate]', page), msg = $('[data-nearby-msg]', page), sum = $('[data-nb-sum]', page), listEl = $('[data-nearby-list]', page);
    var citySel = $('[data-nb-city]', page), sortSel = $('[data-nb-sort]', page), timeSel = $('[data-nb-time]', page), nearOpt = $('option[data-near]', citySel);
    var views = $$('[data-view]', page), chips = $$('[data-nb-f]', page);
    var state = { view: 'map', city: '', here: null, f: 'all' };
    var all = null, points = {}, aim = true; // aim：下次画地图时把镜头对准所选城市
    var map = window.ShidanMapView($('[data-map-view]', page), {
      top: $('[data-filters]', page),
      all: function () { state.view = 'list'; render(); window.scrollTo(0, 0); },
      onHere: function (pos, close) { if (close) { state.here = pos; render(); } },
      onIdle: follow
    });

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
    /* 列表：定位后按距离取最近 50 家；否则是所选城市的全部餐厅（按荣誉层级） */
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
    function allText(n) { return (state.here ? '最近 ' : '全部 ') + n + ' 家'; }
    function drawMap(count) {
      var pts = all.filter(function (r) { return r.lat != null && pass(r); }).map(function (r) { return M.dress(points[r.id] || (points[r.id] = M.litePoint(r)), state.f); });
      var town = pts.filter(function (p) { return p.ci === state.city; });
      map.set(pts, { fit: aim && !state.here && town.length ? M.core(town) : null, stay: true, all: allText(count) });
      var go = aim && state.here;
      aim = false;
      if (go) map.goHere(go);
    }
    /* 地图拖到别的城市，上面的城市名跟着换 */
    function follow(view, inside) {
      if (!all || !inside.length || view.z < 8) return;
      var best = inside[0], min = Infinity;
      inside.forEach(function (p) { var d = geo.meters(view.lat, view.lng, p.lat, p.lng); if (d < min) { min = d; best = p; } });
      var at = state.here && geo.meters(state.here[0], state.here[1], view.lat, view.lng) < 20000;
      if (best.ci === state.city && !!at === !!state.here) return;
      state.city = best.ci;
      if (!at) state.here = null;
      paintBars();
      map.total(allText(current().length));
      writeHash();
    }
    function paintBars() {
      press(views, 'data-view', state.view);
      press(chips, 'data-nb-f', state.f);
      listEl.hidden = sortSel.hidden = state.view !== 'list';
      sortSel.options[0].textContent = state.here ? '按距离' : '按荣誉层级';
      nearOpt.hidden = !state.here;
      citySel.value = state.here ? '' : state.city;
      picks();
      btn.classList.toggle('ghost', !!state.here);
      $('span', btn).textContent = state.here ? '重新定位' : '使用我的位置';
    }
    function render() {
      paintBars();
      map.show(state.view === 'map');
      if (!all) return;
      var items = current();
      sum.textContent = summary(items);
      if (state.view === 'list') drawList(items); else drawMap(items.length);
      writeHash();
    }
    function useHere() {
      btn.disabled = true;
      say('正在获取位置…');
      return M.locate().then(function (pos) {
        state.here = pos;
        aim = true;
        btn.disabled = false;
        render();
      }, function (err) { btn.disabled = false; say(M.locateError(err)); });
    }

    views.forEach(function (v) { v.addEventListener('click', function () { state.view = v.getAttribute('data-view'); render(); }); });
    chips.forEach(function (c) { c.addEventListener('click', function () { state.f = c.getAttribute('data-nb-f'); render(); }); });
    sortSel.addEventListener('change', render);
    timeSel.addEventListener('change', render);
    citySel.addEventListener('change', function () { state.city = citySel.value; state.here = null; aim = true; render(); });
    btn.addEventListener('click', useHere);

    readHash();
    if (!state.city) state.city = $('option:not([data-near])', citySel).value;
    render();
    S.getData().then(function (data) {
      all = data.rows;
      if (S.recall('near') && state.view === 'list') useHere().then(S.restoreScroll); // 从餐厅页返回，之前是按距离看的
      else { render(); S.restoreScroll(); }
    }, function () { say('数据暂时加载不了，请稍后再试。'); S.toast('数据暂时加载不了，请稍后再试。'); });
  }

  var rows = $('[data-rows]'), page = $('[data-nearby-page]');
  if (rows) initCity(rows);
  if (page) initNearby(page);
})();
