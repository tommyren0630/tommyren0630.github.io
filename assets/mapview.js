/* 全屏地图：城市页、附近、美食档案共用。地图本体在 map.js，这里管底部的卡片、“这一片有几家”和往上拉的列表、回到我的位置。
   用法：view = ShidanMapView(容器, { top（浮在上面的筛选条）, all（点“全部”时做什么）, onHere(位置) })，然后 view.show(true)、view.set(点, {...})。 */
window.ShidanMapView = function (el, o) {
  'use strict';
  var S = window.Shidan, M = window.ShidanMap, $ = S.$, esc = S.esc, root = document.documentElement;
  var PEEK = 54, FAR = 50000, PAGE = 30; // 列表收起时露出的高度；超过 50 公里就不算“附近”；列表每次画几行
  var ICON = {
    nav: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 4L4 11l7 2 2 7z"/></svg>',
    near: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 4L4 11l7 2 2 7z"/></svg>',
    save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>'
  };
  el.classList.add('mv');
  el.innerHTML = '<div class="mv-map"></div><p class="mv-empty" hidden></p>' +
    '<button type="button" class="mv-loc" aria-label="回到我的位置">' + ICON.near + '</button>' +
    '<div class="mv-cards" hidden></div>' +
    '<section class="mv-sheet" aria-label="这一片的餐厅"><div class="mv-head"><button type="button" class="mv-grab" aria-expanded="false"><span></span></button>' +
    '<button type="button" class="mv-all" hidden></button></div><div class="mv-list list"></div></section>';
  var mapEl = $('.mv-map', el), empty = $('.mv-empty', el), loc = $('.mv-loc', el), cards = $('.mv-cards', el);
  var sheet = $('.mv-sheet', el), head = $('.mv-head', el), grab = $('.mv-grab', el), all = $('.mv-all', el), listEl = $('.mv-list', el);
  var map = null, todo = [], on = false, first = true, pts = [], byId = {}, inside = [], here = null;
  var chain = [], dealing = 0, cur = -1, picked = null, open = false, y = 0, drawn = 0;

  function withMap(fn) { if (map) fn(map); else todo.push(fn); }
  function start() {
    if (start.done) return;
    start.done = true;
    M.make(mapEl, { onTap: tap, onIdle: idle, onSize: pads }, function (m) {
      map = m;
      pads();
      todo.splice(0).forEach(function (fn) { fn(m); });
    });
  }
  function pads() {
    if (!map || !on) return;
    var box = el.getBoundingClientRect(), top = o.top ? o.top.getBoundingClientRect().bottom - box.top : 0;
    if (picked) el.style.setProperty('--cards', cards.offsetHeight + 'px');
    map.setPad({ top: Math.max(0, top), left: 0, right: 0, bottom: picked ? cards.offsetHeight + 20 : PEEK });
  }

  /* ---------- 地图停下来：数一数这一片有几家，记住镜头（从餐厅页返回时还在原处） ---------- */
  function idle() {
    if (!on || !map || !map.sized()) return; // 还没有尺寸时镜头是空的，记下来的话返回时就会跳到没有餐厅的地方
    var was = inside;
    inside = map.inView();
    paintHead();
    if (open && (was.length !== inside.length || was.some(function (p, i) { return p !== inside[i]; }))) paintList();
    S.remember({ mv: map.view(), sel: picked });
    if (o.onIdle) o.onIdle(map.view(), inside);
  }
  function paintHead() {
    $('span', grab).textContent = inside.length ? '这一片有 ' + inside.length + ' 家' : pts.length ? '这一片没有，去看最近的' : '没有餐厅';
  }

  /* ---------- 底部卡片：左右滑换下一家，地图跟着动 ---------- */
  function tap(id) {
    if (open) { slide(false); if (!id) return; }
    if (id) pick(id); else unpick();
  }
  function near(from) { // 从点中的这家出发，每次接离得最近的一家，连成一串
    var rest = pts.filter(function (p) { return p !== from; }), out = [from], at = from, k = Math.cos(from.lat * Math.PI / 180);
    while (rest.length && out.length < 40) {
      var best = 0, min = Infinity;
      for (var i = 0; i < rest.length; i++) {
        var a = rest[i].lat - at.lat, b = (rest[i].lng - at.lng) * k, d = a * a + b * b;
        if (d < min) { min = d; best = i; }
      }
      at = rest.splice(best, 1)[0];
      out.push(at);
    }
    return out;
  }
  function pick(id) {
    if (!byId[id]) return;
    chain = near(byId[id]);
    cur = 0;
    picked = id;
    cards.innerHTML = '';
    deal(2);
    clearTimeout(dealing);
    dealing = setTimeout(function () { deal(6); }, 340);
    cards.hidden = false;
    cards.scrollLeft = 0;
    el.classList.add('picked');
    pads();
    map.select(id);
    map.reveal(id);
    idle();
  }
  function deal(n) { // 接着做 n 张卡片。一次做 40 张，点下去那一瞬间会卡住
    var from = cards.children.length;
    if (!picked || from >= chain.length) return;
    cards.insertAdjacentHTML('beforeend', chain.slice(from, from + n).map(function (p, k) {
      var i = from + k;
      return '<article class="mv-card">' + p.card() + '<div class="mv-acts">' +
        (p.off ? '' : '<button type="button" data-nav="' + i + '">' + ICON.nav + '导航</button>') +
        '<button type="button" data-save="' + esc(p.id) + '" data-kind="saved" aria-pressed="false">' + ICON.save + '<span>收藏</span></button>' +
        '<a href="' + esc(p.u) + '">详情</a></div></article>';
    }).join(''));
    S.paintHours(cards);
    S.paintSaveButtons();
  }
  function unpick() {
    if (!picked) return;
    picked = null; cur = -1;
    el.classList.remove('picked');
    cards.hidden = true;
    cards.innerHTML = '';
    cards.style.transform = '';
    pads();
    if (map) map.select(null);
    idle();
  }
  cards.addEventListener('scroll', function () {
    var c = cards.children;
    if (!picked || c.length < 2) return;
    var i = Math.max(0, Math.min(chain.length - 1, Math.round(cards.scrollLeft / (c[1].offsetLeft - c[0].offsetLeft))));
    if (i > c.length - 4) deal(6);
    if (i === cur) return;
    cur = i;
    picked = chain[i].id;
    map.select(picked);
    map.reveal(picked);
  }, { passive: true });
  var pull = null; // 卡片往下一拨就收起
  cards.addEventListener('pointerdown', function (e) { pull = { x: e.clientX, y: e.clientY, d: 0 }; });
  cards.addEventListener('pointermove', function (e) {
    if (!pull) return;
    var dy = e.clientY - pull.y;
    if (!pull.d && Math.abs(e.clientX - pull.x) > Math.abs(dy)) { if (Math.abs(e.clientX - pull.x) > 8) pull = null; return; }
    if (dy > 6) { pull.d = dy; cards.style.transform = 'translateY(' + dy + 'px)'; }
  });
  function letGo() {
    if (!pull) return;
    var d = pull.d;
    pull = null;
    if (d > 44) unpick(); else cards.style.transform = '';
    if (d > 6) setTimeout(function () { stop = false; }, 0), stop = true;
  }
  var stop = false;
  cards.addEventListener('pointerup', letGo);
  cards.addEventListener('pointercancel', letGo);
  cards.addEventListener('click', function (e) {
    if (stop) { e.preventDefault(); return; }
    var b = e.target.closest('[data-nav]');
    if (b) navigate(chain[Number(b.getAttribute('data-nav'))]);
  });
  function navigate(p) { // 和餐厅页的三个链接一致（shidan/derive.py 的 nav_links）
    var q = encodeURIComponent(p.n), gps = p.gps ? M.geo.toWgs(p.lat, p.lng).map(function (v) { return v.toFixed(6); }) : [p.lat, p.lng];
    S.openSheet('<div class="sheet-h"><h2>' + esc(p.n) + '</h2><button type="button" class="sheet-x" data-close aria-label="关闭">×</button></div><div class="mv-nav">' + [
      ['高德地图', 'https://uri.amap.com/marker?position=' + p.lng + ',' + p.lat + '&name=' + q + '&coordinate=gaode&callnative=1'],
      ['百度地图', 'https://api.map.baidu.com/marker?location=' + p.lat + ',' + p.lng + '&title=' + q + '&content=' + q + '&output=html&coord_type=gcj02&src=webapp.shidan'],
      ['Apple 地图', 'https://maps.apple.com/?q=' + q + '&ll=' + gps.join(',')]
    ].map(function (x) { return '<a href="' + esc(x[1]) + '" target="_blank" rel="noopener" data-close>' + x[0] + S.CHEV + '</a>'; }).join('') + '</div>', '导航');
  }

  /* ---------- 往上拉出列表 ---------- */
  function height() { return sheet.offsetHeight - PEEK; }
  function slide(to) {
    open = to;
    y = to ? 0 : height();
    sheet.classList.remove('drag');
    sheet.style.transform = to ? 'translateY(0)' : '';
    el.classList.toggle('open', to);
    grab.setAttribute('aria-expanded', to ? 'true' : 'false');
    listEl.inert = !to;
    if (to) paintList();
  }
  function paintList() {
    drawn = 0;
    listEl.innerHTML = '';
    listEl.scrollTop = 0;
    more();
  }
  function more() {
    var next = inside.slice(drawn, drawn + PAGE);
    if (!next.length) return;
    drawn += next.length;
    listEl.insertAdjacentHTML('beforeend', next.map(function (p) {
      return p.row(here ? M.geo.fmt(M.geo.meters(here[0], here[1], p.lat, p.lng)) : '');
    }).join(''));
    S.paintHours(listEl);
  }
  listEl.addEventListener('scroll', function () { if (listEl.scrollTop + listEl.clientHeight > listEl.scrollHeight - 400) more(); }, { passive: true });

  var hold = null; // 正在拖列表：手指到哪，列表顶到哪
  function grabAt(py) { hold = { y: py, from: open ? 0 : height(), t: performance.now(), last: py, v: 0, moved: false }; }
  function dragTo(py) {
    var now = performance.now(), d = py - hold.y;
    if (!hold.moved) {
      if (Math.abs(d) < 5) return;
      hold.moved = true;
      if (!open) paintList();
      sheet.classList.add('drag');
    }
    hold.v = 0.6 * (py - hold.last) / Math.max(1, now - hold.t) + 0.4 * hold.v;
    hold.last = py; hold.t = now;
    y = Math.max(0, Math.min(height(), hold.from + d));
    sheet.style.transform = 'translateY(' + y + 'px)';
  }
  function drop() {
    var h = hold;
    hold = null;
    if (!h || !h.moved) return false;
    if (performance.now() - h.t > 90) h.v = 0;
    slide(Math.abs(h.v) > 0.35 ? h.v < 0 : y < height() / 2);
    return true;
  }
  var dragged = false;
  head.addEventListener('pointerdown', function (e) { if (!e.button) { dragged = false; grabAt(e.clientY); } });
  window.addEventListener('pointermove', function (e) { if (hold && !hold.list) dragTo(e.clientY); });
  window.addEventListener('pointerup', function () { if (hold && !hold.list) dragged = drop(); });
  window.addEventListener('pointercancel', function () { if (hold && !hold.list) drop(); });
  grab.addEventListener('click', function () {
    if (dragged) { dragged = false; return; }
    if (!inside.length && pts.length) { nearest(); return; }
    slide(!open);
  });
  // 列表已经滚到顶，再往下拉就收起
  listEl.addEventListener('touchstart', function (e) { listEl._y = e.touches[0].clientY; listEl._top = listEl.scrollTop <= 0; }, { passive: true });
  listEl.addEventListener('touchmove', function (e) {
    var py = e.touches[0].clientY;
    if (!hold && listEl._top && py - listEl._y > 4) { grabAt(listEl._y); hold.list = true; }
    listEl._top = listEl._top && py >= listEl._y;
    if (hold && hold.list) { if (e.cancelable) e.preventDefault(); dragTo(py); }
  }, { passive: false });
  ['touchend', 'touchcancel'].forEach(function (n) { listEl.addEventListener(n, function () { if (hold && hold.list) drop(); }); });
  all.addEventListener('click', function () { if (!dragged && o.all) { slide(false); o.all(); } });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !on || $('dialog[open]')) return;
    if (open) slide(false); else unpick();
  });

  function nearest() {
    var v = map.view(), best = null, min = Infinity;
    pts.forEach(function (p) { var d = M.geo.meters(v.lat, v.lng, p.lat, p.lng); if (d < min) { min = d; best = p; } });
    if (best) map.fly(best.lat, best.lng, Math.max(12, Math.min(15, v.z)));
  }

  /* ---------- 回到我的位置：点了才请求定位，位置不上传 ---------- */
  loc.addEventListener('click', function () {
    loc.disabled = true;
    M.locate().then(function (pos) {
      loc.disabled = false;
      goHere(pos);
    }, function (err) { loc.disabled = false; S.toast(M.locateError(err)); });
  });
  function goHere(pos) {
    here = pos;
    withMap(function (m) { m.setMe(pos); });
    var close = pts.some(function (p) { return M.geo.meters(pos[0], pos[1], p.lat, p.lng) < FAR; });
    if (close) { unpick(); withMap(function (m) { m.fly(pos[0], pos[1], 14); }); }
    else S.toast('你附近 50 公里内没有' + (o.what || '上榜餐厅'));
    if (o.onHere) o.onHere(pos, close);
  }

  return {
    goHere: goHere,
    total: function (text) { all.textContent = text; },
    show: function (to) {
      if (to === on) return;
      on = to;
      el.hidden = !to;
      root.classList.toggle('mapping', to);
      if (!to) { slide(false); return; }
      start();
      sheet.style.transform = '';
      pads();
    },
    /* list：所有的点（荣誉高的排前面）；q：{ fit（镜头对准哪些点）, empty（没有点时写什么）, all（列表右上角“全部 177 家”）, stay（这一片没有时镜头也不动） } */
    set: function (list, q) {
      q = q || {};
      pts = list; byId = {};
      pts.forEach(function (p) { byId[p.id] = p; });
      empty.textContent = q.empty || '没有符合条件的餐厅';
      empty.hidden = !!pts.length;
      sheet.hidden = !pts.length;
      all.textContent = q.all || '';
      all.hidden = !q.all || !o.all;
      if (picked && !byId[picked]) unpick();
      withMap(function (m) {
        pads();
        m.setPoints(pts);
        var back = first && S.recall('mv'), sel = S.recall('sel');
        if (back) { m.jump(back); if (sel && byId[sel]) pick(sel); }
        else if (!pts.length) { if (first) m.jump({ lat: 31, lng: 112, z: 4.4 }); } // 还没有记录：先摆一张全国图
        else if (q.fit) { if (!first) unpick(); m.fit(q.fit, 15, !first); }
        else if (!q.stay && !m.inView().length) m.fit(M.core(pts), 15, true);
        first = false;
        idle();
      });
    }
  };
};
