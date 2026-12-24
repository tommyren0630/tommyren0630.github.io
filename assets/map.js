/* 地图：坐标换算、手势、标记和地名怎么摆。底图是矢量的，由 basemap.js 按屏幕精度现画；在 config/site.json 填了高德 key 就改用高德地图。
   餐厅页的小地图直接在这里建；城市、附近、美食档案的全屏地图（底部卡片、列表）在 mapview.js。 */
window.ShidanMap = (function () {
  'use strict';
  var S = window.Shidan, $ = S.$, esc = S.esc, SELF = (document.currentScript || {}).src || '';

  /* ---------- 坐标：站内一律是 GCJ-02（国内地图），浏览器定位和 OpenStreetMap 用 WGS-84 ---------- */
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
    // 和 shidan/geo.py 一样迭代三次，把 GCJ-02 转回 WGS-84
    function toWgs(lat, lng) {
      var y = lat, x = lng;
      for (var i = 0; i < 3; i++) {
        var g = toGcj(y, x);
        y += lat - g[0]; x += lng - g[1];
      }
      return [y, x];
    }
    return { toGcj: toGcj, toWgs: toWgs, meters: meters, fmt: fmt };
  })();

  /* ---------- 地图上的一个点 ----------
     { id, lat, lng（GCJ-02）, s（颜色：michelin/bib/blackpearl/fifty/selected）, b（牌子上的字：★★、◆、50佳、必比登、入选）, n（店名）, u（链接）, off（闭店等，不给导航）, gps（港澳台：Apple 地图要用 GPS 坐标）, card()（底部卡片）, row()（列表里的一行） } */
  function badge(style, text) {
    var marks = /^[★◆]+/.exec(text || '');
    return marks ? marks[0] : style === 'fifty' ? '50佳' : style === 'bib' ? '必比登' : '入选';
  }
  // 星和钻画成图形，不当文字排：字体不同、微信放大字号，都不会让它们偏离中间
  var SHAPE = { '★': 'M6 .57 7.5 4.51l4.21.21-3.28 2.64 1.1 4.07L6 9.12l-3.53 2.31 1.1-4.07L.29 4.72 4.5 4.51z', '◆': 'M6 .6 11.4 6 6 11.4 .6 6z' };
  function badgeHTML(b) {
    return /^[★◆]+$/.test(b) ? b.split('').map(function (c) { return '<svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="' + SHAPE[c] + '"/></svg>'; }).join('') : esc(b);
  }
  // 荣誉层级，和 config/levels.json 一致：三星三钻 1、二星二钻 2、一星一钻 3、50佳排在它们后面、必比登 4、入选 5。同级时米其林在前
  function tier(t) {
    var marks = /^[★◆]+/.exec(t[1] || '');
    return marks ? 4 - marks[0].length : t[0] === 'fifty' ? 3.5 : t[0] === 'bib' ? 4 : 5;
  }
  /* 牌子上写哪份荣誉：平时写最高的那份；只看某个榜单时写那个榜单的（筛黑珍珠就写 ◆） */
  function dress(p, filter) {
    var want = { 'michelin-star': 'michelin', w50b: 'fifty', a50b: 'fifty', 'w50b|a50b': 'fifty' }[filter] || filter;
    var t = p.tags.filter(function (x) { return x[0] === want; })[0] || p.tags.slice().sort(function (a, b) { return tier(a) - tier(b); })[0] || ['', ''], b = badge(t[0], t[1]);
    if (p.b !== b && p.el) p.el.firstChild.innerHTML = badgeHTML(b);
    p.s = t[0]; p.b = b; p.k = tier(t); p.nw = null;
    return p;
  }
  function litePoint(r, note) {
    return dress({
      tags: (r.t || []).map(function (t) { return [t.s, t.x]; }),
      id: r.id, lat: r.lat, lng: r.lng, n: r.n, u: S.url(r), ci: r.ci, off: !r.on, gps: !!r.g,
      row: function (extra) { return S.rowHTML(r, extra); },
      card: function () { return cardHTML(S.url(r), S.thumbHTML(r), r.n, esc(S.meta(r)), S.priceHTML(r), S.tagsHTML(r), note); }
    });
  }
  // 城市页：直接用页面上的餐厅行生成点
  function rowPoint(a) {
    var tags = $('.tags', a);
    return dress({
      tags: S.$$('.tag', a).map(function (t) { return [t.className.replace(/\btag\b/, '').trim(), t.textContent]; }),
      id: a.getAttribute('data-id'), lat: parseFloat(a.getAttribute('data-lat')), lng: parseFloat(a.getAttribute('data-lng')),
      n: $('.row-n', a).textContent, u: a.getAttribute('href'), gps: a.hasAttribute('data-gps'),
      row: function () { var el = a.cloneNode(true); el.hidden = false; el.removeAttribute('data-row'); return el.outerHTML; },
      card: function () { return cardHTML(a.getAttribute('href'), $('.thumb', a).outerHTML, $('.row-n', a).textContent, $('.row-m', a).innerHTML, $('.row-p', a).innerHTML, tags ? tags.innerHTML : ''); }
    });
  }
  function cardHTML(url, thumb, name, meta, price, tags, note) {
    return '<a class="mv-card-a" href="' + esc(url) + '">' + thumb + '<span class="row-b"><span class="row-n">' + esc(name) + '</span><span class="row-m">' + meta + '</span>' +
      '<span class="row-p">' + price + '</span>' + (note || (tags ? '<span class="tags">' + tags + '</span>' : '')) + '</span></a>'; // 有打卡日期和评分时就不再写荣誉标签，牌子上已经有了
  }

  /* 第一次打开时镜头对准哪里：离中心最近的三分之二。偏远的（例如上海的崇明）点还在，缩小就能看到 */
  function core(pts) {
    if (pts.length < 8) return pts;
    function middle(k) { return pts.map(function (p) { return p[k]; }).sort(function (a, b) { return a - b; })[pts.length >> 1]; }
    var lat = middle('lat'), lng = middle('lng');
    return pts.map(function (p) { return [geo.meters(lat, lng, p.lat, p.lng), p]; }).sort(function (a, b) { return a[0] - b[0]; })
      .slice(0, Math.ceil(pts.length * 0.66)).map(function (x) { return x[1]; });
  }

  /* ---------- 标记怎么摆：所有榜单、所有城市同一个标准 ----------
     每家店都是“牌子 + 店名”；地方不够就变成同样大小的圆点，放大后再变回牌子。荣誉高的先占位置，但一块牌子最多盖住两家店，再多就让出来画圆点；也不能盖住荣誉比自己高的店。
     list：[{ p, x, y }]，x、y 是屏幕上的位置，荣誉高的排在前面。结果写在 p.m：0 不画（压在牌子底下，或和别家几乎重合），1 圆点，2 牌子加店名。
     返回占用的格子 [x0, y0, x1, y1, …]，地名要让开；选中那家占的格子另放在 over 里。 */
  var CLOSE = 17, COVER = 2, SAME = 5; // 放大到 17 级，所有的店都画出来；牌子最多盖住几家；相距几个像素以内算重合
  function textWidth(s, wide, thin) {
    var w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 0x24ff ? wide : thin;
    return w;
  }
  function free(boxes, x0, y0, x1, y1) {
    for (var j = 0; j < boxes.length; j += 4) if (x0 < boxes[j + 2] && x1 > boxes[j] && y0 < boxes[j + 3] && y1 > boxes[j + 1]) return false;
    return true;
  }
  function place(list, z, selected) {
    var tags = [], boxes = [], sel = null, j;
    function measure(o, big) { // 选中的画得大一号，店名也写得更全；店名四周再多让几个像素，圆点不从字底下露出来
      var p = o.p;
      if (p.nw == null) { p.nw = Math.min(112, textWidth(p.n, 13, 7.6)); p.bw = textWidth(p.b, 13, 8) + 20; }
      o.nw = big ? Math.min(180, textWidth(p.n, 14, 8.2)) + 10 : p.nw;
      o.bw = big ? textWidth(p.b, 19, 10) + 28 : p.bw;
      o.up = big ? 17 : 14; o.down = big ? 41 : 31;
      var w = Math.max(o.nw, o.bw) / 2 + 3;
      o.box = [o.x - w, o.y - o.up, o.x + w, o.y + o.down];
    }
    function clear(all, r) { return free(all, r[0], r[1], r[2], r[3]); }
    function under(o, q) { // q 是不是压在 o 的牌子或店名底下
      var dx = Math.abs(q.x - o.x), dy = q.y - o.y;
      return dy > -o.up && dy < o.down && dx < (dy < o.up ? o.bw / 2 + 2 : o.nw / 2 + 3);
    }
    function same(o, q) { return Math.abs(q.x - o.x) < SAME && Math.abs(q.y - o.y) < SAME; }
    function rest() { // 没有牌子的都画圆点
      var dots = [];
      list.forEach(function (o) {
        if (tags.indexOf(o) !== -1) { o.p.m = 2; return; }
        o.p.m = z < CLOSE && (tags.some(function (t) { return under(t, o); }) || dots.some(function (d) { return same(d, o); })) ? 0 : 1;
        if (o.p.m) dots.push(o);
      });
      return dots;
    }
    list.forEach(function (o) {
      var n = 0;
      measure(o);
      if (o.p.id === selected) sel = o;
      if (!clear(boxes, o.box)) return;
      if (z < CLOSE) for (j = 0; j < list.length; j++) if (under(o, list[j]) && (list[j].p.k < o.p.k || (!same(o, list[j]) && ++n > COVER))) return;
      boxes.push.apply(boxes, o.box);
      tags.push(o);
    });
    rest().forEach(function (d) { boxes.push(d.x - 9, d.y - 9, d.x + 9, d.y + 9); });
    if (sel) { // 选中一家时，只有挨着它的让开，其他的一个都不动
      measure(sel, true);
      tags = [sel].concat(tags.filter(function (t) { return t !== sel && clear(sel.box, t.box); }));
      rest();
      boxes.over = sel.box;
    }
    return boxes;
  }

  /* ---------- 地名和路名：只留认路用得上的几个 ----------
     list：[{ n, c（种类）, k（级别，越小越大）, x, y, a（路的方向）, l（路有多长，像素） }]；taken 是标记占用的格子。返回要写出来的那几个。 */
  var SHOWN = { city: [3, 12.2], district: [9.6, 14.6], town: [10.8, 15.2], suburb: [12.6, 19], quarter: [12.6, 19], neighbourhood: [13.2, 19], village: [13.2, 19],
    primary: [15.2, 19], motorway: [15.2, 19], secondary: [15.6, 19], tertiary: [16.4, 19], minor: [17, 19] };
  var KINDS = Object.keys(SHOWN);
  function pickNames(list, z, taken, W, H) {
    var out = [], seen = {}, left = Math.min(16, Math.round(W * H / 34000)), roads = Math.min(8, Math.round(W * H / 60000)); // 手机一屏大约 8 个地名、5 个路名
    list.forEach(function (o) { o.kind = o.c === 'city' && o.k > 10 ? 'district' : o.c; });
    list.filter(function (o) { var r = SHOWN[o.kind]; return r && z >= r[0] && z < r[1]; })
      .sort(function (a, b) { return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.a == null ? a.k - b.k : b.l - a.l); })
      .forEach(function (o) {
        var road = o.a != null, w = textWidth(o.n, 12.5, 7.5), inside = o.x > 0 && o.x < W && o.y > 0 && o.y < H;
        if (seen[o.n] || (inside && (road ? roads : left) < 1) || (road && o.l < w * 1.4)) return;
        var hx = road ? Math.abs(Math.cos(o.a)) * w / 2 + 8 : w / 2 + 2, hy = road ? Math.abs(Math.sin(o.a)) * w / 2 + 8 : 9;
        if (!free(taken, o.x - hx, o.y - hy, o.x + hx, o.y + hy)) return;
        if (!out.every(function (q) { return Math.abs(q.x - o.x) > hx + q.hx + 26 || Math.abs(q.y - o.y) > hy + q.hy + 22; })) return;
        o.hx = hx; o.hy = hy;
        seen[o.n] = 1;
        if (inside) { if (road) roads--; else left--; }
        out.push(o);
      });
    return out;
  }
  // 同一栋楼里的几家店坐标一样，放大后围成一圈摆开，不然永远点不到下面那几家
  function spread(pts) {
    var spots = {};
    pts.forEach(function (p) {
      var k = p.lat.toFixed(4) + ',' + p.lng.toFixed(4);
      p.dx = p.dy = 0;
      (spots[k] = spots[k] || []).push(p);
    });
    Object.keys(spots).forEach(function (k) {
      var g = spots[k], r = Math.max(26, g.length * 6);
      if (g.length > 1) g.forEach(function (p, i) { var a = 2 * Math.PI * i / g.length; p.dx = r * Math.sin(a); p.dy = -r * Math.cos(a); });
    });
  }
  function markHTML(p) { return '<i>' + badgeHTML(p.b || '') + '</i><b>' + esc(p.n) + '</b>'; }
  function markClass(p, selected) { return 'mk ' + (p.s || 'selected') + ' m' + p.m + (selected ? ' sel' : ''); }

  /* ---------- 底图：交给后台线程画（basemap.js），整页共用一个；浏览器太旧就在页面里画 ---------- */
  var DARK = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : { matches: false };
  var base = null;
  function basemap() {
    if (base) return base;
    var seq = 0, asked = {}, early = [], send = null, url = SELF.replace('map.js', 'basemap.js'), alive = false;
    base = {
      names: {}, // 数据块 → 里面的地名
      draw: function (job, fn) { job.id = ++seq; asked[job.id] = { fn: fn, job: job }; if (send) send(job); else early.push(job); return job.id; },
      drop: function (id) { if (!asked[id]) return; delete asked[id]; if (send) send({ drop: id }); }
    };
    function got(m) {
      var a = asked[m.id];
      alive = true;
      if (m.names) base.names[m.key] = m.names;
      delete asked[m.id];
      if (a) a.fn(m); else if (m.img) m.img.close();
    }
    function local() {
      var s = document.createElement('script');
      s.src = url;
      s.onload = function () {
        send = window.ShidanBase.serve(got, function (px) { var c = document.createElement('canvas'); c.width = c.height = px; return c; });
        early.splice(0).forEach(function (j) { if (asked[j.id]) send(j); });
      };
      document.head.appendChild(s);
    }
    if (!window.Worker || !window.OffscreenCanvas) { local(); return base; }
    var w;
    try { w = new Worker(url); } catch (err) { local(); return base; }
    send = function (j) { w.postMessage(j); };
    w.onmessage = function (e) { got(e.data); };
    w.onerror = function () { // 线程没起来：没画完的活拿回页面里做
      if (alive) return;
      alive = true; send = null;
      early = Object.keys(asked).map(function (k) { return asked[k].job; });
      local();
    };
    return base;
  }

  /* ---------- 地图本体（手势自己写，不依赖别的库） ----------
     跟手的关键：手指一动，只移动整层图片和整层标记（交给显卡），不重新生成内容；
     松手后按手指的速度滑一段再停；标记怎么摆放在空当里做，底图在后台线程画。
     缩放时先把旧图放大缩小顶着，停下来再按当前的级别重画一遍，所以停住时线条总是清晰的。
     o：{ small（餐厅页小地图：单指留给页面滚动）, onTap(id 或 null), onIdle(), onMove() } */
  function TileMap(el, o) {
    var MINZ = 3, MAXZ = 18, still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    el.classList.add('smap');
    if (o.small) el.classList.add('small');
    el.innerHTML = '<div class="smap-tiles"></div><div class="smap-marks"></div>' +
      '<div class="smap-zoom"><button type="button" data-z="1" aria-label="放大">+</button><button type="button" data-z="-1" aria-label="缩小">−</button></div>' +
      '<a class="smap-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener"><span>OpenFreeMap © OpenMapTiles © OpenStreetMap</span></a>';
    var tilesEl = el.children[0], marksEl = el.children[1], attr = el.children[3];
    function tuck() { attr.classList.add('min'); } // 来源说明（数据方要求写）：一碰地图或过 5 秒就缩成一个小圆标，点它再展开
    setTimeout(tuck, 5000);
    var W = 0, H = 0, box = null, cx = 0.5, cy = 0.4, z = 11;       // 镜头：中心（0 到 1 的世界坐标）和缩放级别
    var pad = { top: 0, right: 0, bottom: 0, left: 0 };             // 四边被筛选条、卡片挡住的宽度
    var pts = [], byId = {}, shown = [], selected = null, me = null, meEl = null;
    var levels = [], names = [], raf = 0, idleTimer = 0, nameTimer = 0, anim = null, crisp = false, calm = '', was = null, leaving = [];
    var waiting = [], home = null; // 地图还没有尺寸时先排队的动作；最近一次对准的镜头（用户碰过地图就作废）
    var DPR = window.devicePixelRatio || 1, SHARP = Math.min(2.5, Math.max(1.5, DPR)); // 画布精度；再高肉眼看不出，手机内存吃不消
    var mx = 0.5, my = 0.4, mz = -1, laid = { x: 0, y: 0, z: -1, t: 0 };

    function norm(w) { // 经纬度 → 世界坐标
      var sin = Math.max(-0.9999, Math.min(0.9999, Math.sin(w[0] * Math.PI / 180)));
      return [(w[1] + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
    }
    function unnorm(x, y) { return [180 / Math.PI * Math.atan(Math.sinh(Math.PI * (1 - 2 * y))), x * 360 - 180]; }
    function size(zz) { return 256 * Math.pow(2, zz); }
    function clampZ(v) { return Math.max(MINZ, Math.min(MAXZ, v)); }
    function px(p) { var s = size(z), far = z >= CLOSE ? 1 : 0; return [(p.w[0] - cx) * s + W / 2 + p.dx * far, (p.w[1] - cy) * s + H / 2 + p.dy * far]; }
    function measure() { box = el.getBoundingClientRect(); W = box.width; H = box.height; return W && H; }

    // ----- 画一帧：只改几个 transform -----
    function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
    function frame(now) {
      raf = 0;
      if (!W && !measure()) return;
      ready();
      if (anim) step(now);
      var at = cx + ',' + cy + ',' + z;
      if (!anim && !fingers() && !idleTimer) calm = at;
      drawTiles(calm === at); // 停稳后对齐像素。镜头没动就一直算停着，不然点一下，所有标记都会挪半个像素再挪回来
      drawMarks(now, calm === at);
      if (o.onMove) o.onMove();
      if (anim) schedule();
    }
    function touched() { // 停下来 120 毫秒后再做整理工作
      schedule();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(function () {
        idleTimer = 0;
        if (anim || fingers()) { touched(); return; }
        schedule();
        layout(true);
        if (o.onIdle && W) o.onIdle();
      }, 120);
    }

    // ----- 底图：levels 最后一个是正在用的，前面留一层旧的垫底，新的画齐了才拿掉，缩放时不会闪空白 -----
    function snap(v) { return Math.round(v * DPR) / DPR; }
    function level() {
      var fixed = anim && anim.z1 != null, goal = clampZ(fixed ? anim.z1 : z), loose = !fixed && (anim || fingers() || idleTimer), cur = levels[levels.length - 1];
      if (cur && Math.abs(goal - cur.q) < (loose ? 0.6 : 0.015)) return cur;
      var q = loose ? clampZ(Math.round(goal * 4) / 4) : goal, r = Math.min(MAXZ, Math.floor(q + 1e-6)), n = Math.pow(2, r);
      var under = levels.filter(function (v) { return v.full; }).pop() || cur;
      levels.forEach(function (v) { if (v !== under) drop(v); });
      cur = { q: q, r: r, s: size(q) / n, el: document.createElement('div'), ox: Math.floor(cx * n), oy: Math.floor(cy * n), tiles: {}, full: false };
      cur.el.className = 'smap-level';
      tilesEl.appendChild(cur.el);
      levels = under ? [under, cur] : [cur];
      return cur;
    }
    function drawTiles(settled) {
      var lv = level(), n = Math.pow(2, lv.r), s = lv.s * Math.pow(2, z - lv.q), edge = o.small ? 0.1 : 0.4, fresh = [], waiting = 0, tx, ty, key, t;
      var x0 = cx * n - W / 2 / s, y0 = cy * n - H / 2 / s, x1 = x0 + W / s, y1 = y0 + H / s;
      for (tx = Math.floor(x0 - edge); tx <= Math.floor(x1 + edge); tx++) {
        for (ty = Math.max(0, Math.floor(y0 - edge)); ty <= Math.min(n - 1, Math.floor(y1 + edge)); ty++) {
          t = lv.tiles[key = tx + '/' + ty];
          if (!t) { t = lv.tiles[key] = { x: tx, y: ty, ok: false, el: null, job: 0 }; fresh.push(t); }
          if (!t.ok && tx + 1 > x0 && tx < x1 && ty + 1 > y0 && ty < y1) waiting++;
        }
      }
      fresh.map(function (t) { return [Math.hypot(t.x + 0.5 - cx * n, t.y + 0.5 - cy * n), t]; }).sort(function (a, b) { return a[0] - b[0]; }) // 先画中间的
        .forEach(function (a) { load(lv, a[1], n); });
      for (key in lv.tiles) { // 离屏幕远的拿掉，省内存
        t = lv.tiles[key];
        if (t.x + 1 < x0 - 1.2 || t.x > x1 + 1.2 || t.y + 1 < y0 - 1.2 || t.y > y1 + 1.2) { wipe(t); delete lv.tiles[key]; }
      }
      if (!waiting) {
        lv.full = true;
        if (levels.length > 1) { drop(levels[0]); levels = [lv]; }
      }
      levels.forEach(function (v) {
        var m = Math.pow(2, v.r), x = (v.ox / m - cx) * size(z) + W / 2, y = (v.oy / m - cy) * size(z) + H / 2;
        if (settled) { x = snap(x); y = snap(y); }
        v.el.style.transform = 'translate3d(' + x.toFixed(3) + 'px,' + y.toFixed(3) + 'px,0) scale(' + (Math.abs(z - v.q) < 0.015 ? 1 : Math.pow(2, z - v.q).toFixed(5)) + ')';
      });
    }
    function wipe(t) {
      if (t.job) basemap().drop(t.job);
      if (t.el) { t.el.remove(); t.el.width = t.el.height = 0; } // 手机浏览器要这样才马上归还内存
      t.job = 0; t.el = null; t.gone = true;
    }
    function drop(v) { for (var k in v.tiles) wipe(v.tiles[k]); v.el.remove(); }
    function dataZoom(r) { return r > 15 ? 14 : Math.min(13, r - 1); } // 一块数据管 4 张以上的图；再细的数据又大又没有必要
    function load(lv, t, n) {
      var v = dataZoom(lv.r), f = Math.pow(2, lv.r - v), wx = ((t.x % n) + n) % n, s = lv.s * SHARP;
      t.job = basemap().draw({ q: lv.q, v: v, tx: Math.floor(wx / f), ty: Math.floor(t.y / f), x: (wx % f) * s, y: (t.y % f) * s, k: s * f / 4096, px: Math.ceil(s + SHARP), d: SHARP, dark: DARK.matches }, function (m) {
        t.job = 0;
        if (m.fail) { setTimeout(function () { if (!t.gone) { delete lv.tiles[t.x + '/' + t.y]; schedule(); } }, 3000); return; }
        var cv = m.cv || document.createElement('canvas'), px = m.cv ? cv.width : m.img.width;
        if (m.img) {
          cv.width = cv.height = px;
          var ctx = cv.getContext('bitmaprenderer');
          if (ctx) ctx.transferFromImageBitmap(m.img); else { cv.getContext('2d').drawImage(m.img, 0, 0); m.img.close(); }
        }
        cv.className = levels.length > 1 ? '' : 'in';
        cv.style.cssText = 'left:' + (t.x - lv.ox) * lv.s + 'px;top:' + (t.y - lv.oy) * lv.s + 'px;width:' + px / SHARP + 'px;height:' + px / SHARP + 'px';
        t.el = cv; t.ok = true;
        lv.el.appendChild(cv);
        if (m.names && !nameTimer) nameTimer = setTimeout(function () { nameTimer = 0; layout(); }, 80);
        schedule();
      });
    }

    // ----- 标记 -----
    function drawMarks(now, settled) {
      if (mz !== z || (settled && !crisp)) { // 缩放：逐个挪位置（只有画出来的几十个）；停稳后对齐一次像素，边才清楚。平移时只挪外面那一层
        if (mz !== z) { mx = cx; my = cy; mz = z; leaving.splice(0).forEach(function (el) { el.remove(); }); }
        crisp = settled;
        shown.forEach(spot);
        names.forEach(spotName);
        spotMe();
      }
      var x = (mx - cx) * size(z) + W / 2, y = (my - cy) * size(z) + H / 2;
      if (settled) { x = snap(x); y = snap(y); }
      marksEl.style.transform = 'translate3d(' + x.toFixed(3) + 'px,' + y.toFixed(3) + 'px,0)';
      var s = size(z), moved = Math.abs(laid.x - cx) * s + Math.abs(laid.y - cy) * s;
      if (laid.z !== z ? now - laid.t > (Math.abs(laid.z - z) > 0.25 ? 30 : 140) : moved > 110) layout(); // 缩放得快就马上重排，不然牌子会叠成一团
    }
    function put(x, y) { return 'translate(' + (crisp ? snap(x) : x).toFixed(3) + 'px,' + (crisp ? snap(y) : y).toFixed(3) + 'px)'; }
    function leave(el) { // 拿掉一个标记：地图停着时留个影子淡出，和新标记的淡入接上，不会闪一下；缩放时直接拿掉
      if (crisp && el.isConnected && !document.hidden) {
        var ghost = el.cloneNode(true);
        ghost.className += ' out';
        ghost.tabIndex = -1;
        ghost.setAttribute('aria-hidden', 'true');
        el.parentNode.insertBefore(ghost, el);
        leaving.push(ghost);
        setTimeout(function () { ghost.remove(); leaving = leaving.filter(function (g) { return g !== ghost; }); }, 200);
      }
      el.remove();
    }
    function spot(p) {
      var s = size(mz), far = mz >= CLOSE ? 1 : 0;
      p.el.style.transform = put((p.w[0] - mx) * s + p.dx * far, (p.w[1] - my) * s + p.dy * far);
    }
    function spotName(q) {
      var s = size(mz);
      q.el.style.transform = put((q.w[0] - mx) * s, (q.w[1] - my) * s);
    }
    function spotMe() {
      if (!me) return;
      var s = size(mz);
      meEl.style.transform = 'translate(' + ((me[0] - mx) * s).toFixed(1) + 'px,' + ((me[1] - my) * s).toFixed(1) + 'px)';
    }
    function layout() {
      if (!W) return;
      laid = { x: cx, y: cy, z: z, t: performance.now() };
      var list = [];
      pts.forEach(function (p) {
        var a = px(p);
        p.m = 0;
        if (a[0] > -170 && a[0] < W + 170 && a[1] > -170 && a[1] < H + 170) list.push({ p: p, x: a[0], y: a[1] });
      });
      layoutNames(place(list, z, selected));
      var next = [], fresh = document.createDocumentFragment();
      list.forEach(function (it) {
        var p = it.p;
        if (!p.m) return;
        next.push(p);
        if (!p.el) {
          p.el = document.createElement('button');
          p.el.type = 'button';
          p.el.tabIndex = o.small ? -1 : 0;
          p.el.setAttribute('aria-label', p.n);
          p.el.innerHTML = markHTML(p);
          p.el._p = p;
        }
        if (!p.up) { p.up = true; spot(p); fresh.appendChild(p.el); }
        var c = markClass(p, p.id === selected) + (p.id === was && p.id !== selected ? ' was' : ''); // was：刚取消选中，慢慢变回小号
        if (p.el.className !== c) p.el.className = c;
        p.el.style.zIndex = p.id === selected ? 9999 : p.m * 3000 - next.length; // 挨得近时荣誉高的压在上面
      });
      shown.forEach(function (p) { if (!p.m) { p.up = false; leave(p.el); } });
      shown = next;
      marksEl.appendChild(fresh);
    }
    /* 地名：从眼前这几块数据里挑几个，写在标记之间的空当里 */
    function layoutNames(taken) {
      var lv = levels[levels.length - 1];
      if (!lv) return;
      var v = dataZoom(lv.r), n = Math.pow(2, v), s = size(z), all = [], tx, ty, late = false;
      var left = cx - (W / 2 + 60) / s, top = cy - (H / 2 + 30) / s, right = cx + (W / 2 + 60) / s, bottom = cy + (H / 2 + 30) / s;
      function add(o, wx, wy) {
        if (wx < left || wx > right || wy < top || wy > bottom) return;
        if (z < 10 && !pts.some(function (p) { return Math.abs(p.w[0] - wx) < 0.004 && Math.abs(p.w[1] - wy) < 0.004; })) return; // 远看时只写上榜餐厅附近（约 150 公里内）的城市
        all.push({ n: o.n, c: o.c, k: o.k, a: o.a, l: o.l && o.l * s, len: o.l, w: [wx, wy], x: (wx - cx) * s + W / 2, y: (wy - cy) * s + H / 2 });
      }
      for (tx = Math.floor(left * n); tx <= Math.floor(right * n); tx++) for (ty = Math.max(0, Math.floor(top * n)); ty <= Math.min(n - 1, Math.floor(bottom * n)); ty++) {
        var d = basemap().names[v + '/' + (((tx % n) + n) % n) + '/' + ty];
        if (!d) { late = true; continue; }
        d.places.forEach(function (o) { add(o, (tx + o.x) / n, (ty + o.y) / n); });
        if (z > 15) d.roads.forEach(function (o) { add({ n: o.n, c: o.c, a: o.a, l: o.l / n }, (tx + o.x) / n, (ty + o.y) / n); });
      }
      if (late) names.forEach(function (q) { add({ n: q.n, c: q.c, k: q.k, a: q.a, l: q.len }, q.w[0], q.w[1]); }); // 新数据还在路上：已经写出来的先留着
      var old = {}, next = pickNames(all, z, taken, W, H);
      if (taken.over) next = next.filter(function (q) { return free(taken.over, q.x - q.hx, q.y - q.hy, q.x + q.hx, q.y + q.hy); });
      names.forEach(function (q) { old[q.kind + q.n] = q; });
      names = next.map(function (q) {
        var was = old[q.kind + q.n];
        if (was) { q.el = was.el; delete old[q.kind + q.n]; }
        else { q.el = document.createElement('span'); q.el.innerHTML = '<em>' + esc(q.n) + '</em>'; marksEl.insertBefore(q.el, marksEl.firstChild); }
        q.el.className = 'smap-name ' + q.kind + (q.a == null ? '' : ' road');
        if (q.a != null) { // 路名顺着路写；路快竖起来时改成一个字一个字往下写
          var a = Math.atan(Math.tan(q.a)), up = Math.abs(a) > 1.05 && /[\u3400-\u9fff]/.test(q.n);
          if (up) { q.el.className += ' up'; a += a > 0 ? -Math.PI / 2 : Math.PI / 2; }
          q.el.firstChild.style.transform = 'translate(-50%,-50%) rotate(' + a.toFixed(3) + 'rad)';
        }
        spotName(q);
        return q;
      });
      Object.keys(old).forEach(function (k) { leave(old[k].el); });
    }
    function hit(x, y) { // 手指点得不准也能点中：牌子按整块算，圆点放宽到 24 像素
      var best = null, near = 24;
      shown.forEach(function (p) {
        var a = px(p), dx = Math.abs(a[0] - x), dy = y - a[1], d;
        if (p.m > 1) {
          d = Math.max(0, dx - Math.max(p.nw, p.bw) / 2) + Math.max(0, -13 - dy, dy - 29);
          if (!d) d = Math.hypot(dx, dy) / 100;
        } else d = Math.hypot(dx, dy);
        if (d < near) { near = d; best = p; }
      });
      return best;
    }

    // ----- 动画：松手后的惯性、平滑移动和缩放 -----
    function step(now) {
      var a = anim, t = now - a.t0;
      if (t < 0) t = 0;
      if (a.vx != null) { // 惯性：越来越慢，剩不到半个像素就停
        var left = Math.exp(-t / 325);
        cx = a.x0 - a.vx * 325 * (1 - left) / a.s;
        cy = clampY(a.y0 - a.vy * 325 * (1 - left) / a.s);
        if (Math.hypot(a.vx, a.vy) * 325 * left < 0.5) anim = null;
      } else {
        var u = Math.min(1, t / a.ms), e = 1 - Math.pow(1 - u, 3);
        z = a.z0 + (a.z1 - a.z0) * e;
        var k0 = Math.pow(2, -a.z0), k1 = Math.pow(2, -a.z1), r = Math.abs(a.z1 - a.z0) < 0.01 ? 1 - e : (Math.pow(2, -z) - k1) / (k0 - k1);
        cx = a.x1 + (a.x0 - a.x1) * r;
        cy = a.y1 + (a.y0 - a.y1) * r;
        if (u === 1) anim = null;
      }
      if (!anim) touched();
    }
    function clampY(y) { return Math.max(0.02, Math.min(0.98, y)); }
    function moveTo(x, y, nz, ms) {
      nz = clampZ(nz); y = clampY(y);
      var far = Math.hypot(x - cx, y - cy) * size(Math.min(z, nz)) > 4 * Math.max(W, H);
      if (still || !ms || far) { anim = null; cx = x; cy = y; z = nz; touched(); return; }
      anim = { t0: performance.now(), ms: ms, x0: cx, y0: cy, z0: z, x1: x, y1: y, z1: nz };
      touched();
    }
    function around(sx, sy, nz) { // 缩放到 nz 时，屏幕上 (sx, sy) 那一点不动，镜头中心应该在哪
      nz = clampZ(nz);
      var wx = cx + (sx - W / 2) / size(z), wy = cy + (sy - H / 2) / size(z);
      return [wx - (sx - W / 2) / size(nz), clampY(wy - (sy - H / 2) / size(nz)), nz];
    }
    function zoomBy(d, sx, sy) { var a = around(sx, sy, d % 1 ? z + d : Math.round((anim && anim.z1 != null ? anim.z1 : z) + d)); moveTo(a[0], a[1], a[2], 260); }

    // ----- 手势：一指拖、两指缩放、双击放大、双击按住上下滑缩放、滚轮 -----
    var ptrs = {}, trail = [], drag = null, pinch = null, quick = null, far = 0, wasMoving = false, downAt = 0, lastTap = { t: 0, x: 0, y: 0 };
    function fingers() { return Object.keys(ptrs).length; }
    function startDrag(x, y) { drag = { x: x, y: y, cx: cx, cy: cy, s: size(z) }; trail = []; }
    function mark(x, y) { var now = performance.now(); trail.push([now, x, y]); while (trail.length > 2 && now - trail[0][0] > 90) trail.shift(); }
    function two() { var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; }
    el.addEventListener('pointerdown', function (e) {
      if (!e.target.closest('.smap-attr')) { tuck(); home = null; }
      if (e.target.closest('.smap-zoom, .smap-attr') || (e.pointerType === 'mouse' && e.button)) return;
      if (o.small && e.pointerType === 'touch') return;
      measure();
      var x = e.clientX - box.left, y = e.clientY - box.top;
      if (!fingers()) { wasMoving = !!anim; far = 0; downAt = performance.now(); }
      anim = null; // 手指按下，立刻停住
      ptrs[e.pointerId] = [x, y];
      if (fingers() === 1) {
        startDrag(x, y);
        mark(x, y);
        if (downAt - lastTap.t < 300 && Math.hypot(x - lastTap.x, y - lastTap.y) < 36) quick = { x: x, y: y, z: z };
      } else if (fingers() === 2) {
        var g = two();
        quick = drag = null;
        far = 99;
        pinch = { d: g.d, z: z, wx: cx + (g.x - W / 2) / size(z), wy: cy + (g.y - H / 2) / size(z), v: [] };
      }
    });
    window.addEventListener('pointermove', function (e) {
      if (!(e.pointerId in ptrs)) return;
      var x = e.clientX - box.left, y = e.clientY - box.top;
      ptrs[e.pointerId] = [x, y];
      if (pinch) {
        var g = two(), now = performance.now();
        z = clampZ(pinch.z + Math.log2(g.d / pinch.d));
        cx = pinch.wx - (g.x - W / 2) / size(z);
        cy = clampY(pinch.wy - (g.y - H / 2) / size(z));
        pinch.x = g.x; pinch.y = g.y;
        pinch.v.push([now, z]);
        while (pinch.v.length > 2 && now - pinch.v[0][0] > 90) pinch.v.shift();
      } else if (drag) {
        far = Math.max(far, Math.hypot(x - drag.x, y - drag.y));
        if (quick) {
          if (far < 6) return;
          var a = around(quick.x, quick.y, quick.z + (y - quick.y) / 110);
          cx = a[0]; cy = a[1]; z = a[2];
        } else {
          cx = drag.cx - (x - drag.x) / drag.s;
          cy = clampY(drag.cy - (y - drag.y) / drag.s);
          mark(x, y);
        }
      }
      touched();
    });
    function lift(e) {
      if (!(e.pointerId in ptrs)) return;
      var at = ptrs[e.pointerId], now = performance.now();
      delete ptrs[e.pointerId];
      if (pinch) {
        var v = pinch.v, dz = v.length > 1 && now - v[v.length - 1][0] < 60 ? (v[v.length - 1][1] - v[0][1]) / Math.max(16, v[v.length - 1][0] - v[0][0]) : 0;
        var px0 = pinch.x, py0 = pinch.y;
        pinch = null;
        if (fingers() === 1) { var rest = ptrs[Object.keys(ptrs)[0]]; startDrag(rest[0], rest[1]); }
        if (Math.abs(dz) > 0.0012 && px0 != null) { var a = around(px0, py0, z + Math.max(-0.7, Math.min(0.7, dz * 110))); ptrs = {}; drag = null; moveTo(a[0], a[1], a[2], 280); }
        touched();
        return;
      }
      if (fingers() || !drag) return;
      drag = null;
      if (e.type === 'pointercancel') { quick = null; touched(); return; }
      if (quick) {
        if (far < 6) zoomBy(1, quick.x, quick.y);
        quick = null; lastTap.t = 0;
        touched();
        return;
      }
      if (far < 8) { // 没怎么动，算点一下
        if (now - downAt < 600 && !wasMoving && o.onTap) {
          var p = hit(at[0], at[1]);
          if (!p) lastTap = { t: now, x: at[0], y: at[1] };
          o.onTap(p ? p.id : null);
        }
        touched();
        return;
      }
      var first = trail[0], last = trail[trail.length - 1], dt = trail.length > 1 ? last[0] - first[0] : 0; // 双指松开后剩下的那根手指可能一动没动
      if (dt > 8 && now - last[0] < 50 && !still) {
        var vx = (last[1] - first[1]) / dt, vy = (last[2] - first[2]) / dt, v0 = Math.hypot(vx, vy), cap = Math.min(1, 3.5 / (v0 || 1));
        if (v0 > 0.12) anim = { t0: now, vx: vx * cap, vy: vy * cap, x0: cx, y0: cy, s: size(z) };
      }
      touched();
    }
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    el.addEventListener('wheel', function (e) {
      tuck();
      home = null;
      e.preventDefault();
      measure();
      anim = null;
      var a = around(e.clientX - box.left, e.clientY - box.top, z - e.deltaY * (e.deltaMode ? 0.06 : e.ctrlKey ? 0.012 : 0.0026));
      cx = a[0]; cy = a[1]; z = a[2];
      touched();
    }, { passive: false });
    ['gesturestart', 'gesturechange'].forEach(function (n) { el.addEventListener(n, function (e) { e.preventDefault(); }); });
    el.addEventListener('click', function (e) {
      if (attr.contains(e.target) && attr.classList.contains('min')) { e.preventDefault(); attr.classList.remove('min'); return; }
      var zb = e.target.closest('[data-z]'), mk = e.target.closest('.mk');
      if (zb) zoomBy(Number(zb.getAttribute('data-z')), W / 2, H / 2);
      else if (mk && !e.detail && o.onTap) o.onTap(mk._p.id); // 键盘回车；手指和鼠标在 lift 里处理
    });
    if (DARK.addEventListener) DARK.addEventListener('change', function () { levels.forEach(drop); levels = []; schedule(); });
    function resized() {
      if (!measure()) return;
      if (o.onSize) o.onSize();
      if (home) home(); // 还没碰过地图：按新的大小重新对准
      touched();
    }
    if (window.ResizeObserver) new ResizeObserver(resized).observe(el);
    else window.addEventListener('resize', resized);

    // ----- 给外面用的 -----
    function centre(x, y, nz) { var s = size(nz); return [x + (pad.right - pad.left) / 2 / s, y + (pad.bottom - pad.top) / 2 / s]; }
    function ready() { waiting.splice(0).forEach(function (fn) { fn(); }); }
    function whenSized(fn) { if (W || measure()) { ready(); fn(); } else waiting.push(fn); } // 页面在后台打开时尺寸是 0，等有了尺寸再按顺序做
    this.sized = function () { return W > 0; };
    this.setPoints = function (list) {
      var keep = {};
      list.forEach(function (p) { keep[p.id] = p; if (!p.w) p.w = norm(geo.toWgs(p.lat, p.lng)); });
      shown = shown.filter(function (p) { if (keep[p.id] === p) return true; p.up = false; leave(p.el); return false; });
      pts = list; byId = keep;
      spread(pts);
      if (!byId[selected]) selected = null;
      laid.z = -1;
      whenSized(function () { layout(); touched(); });
    };
    this.setMe = function (pos) {
      me = norm(geo.toWgs(pos[0], pos[1]));
      if (!meEl) { meEl = document.createElement('span'); meEl.className = 'smap-me'; meEl.innerHTML = '<span class="me"></span>'; marksEl.appendChild(meEl); }
      if (mz >= 0) spotMe();
      touched();
    };
    this.select = function (id) { was = selected; selected = id; layout(); schedule(); };
    this.setPad = function (p) { pad = p; };
    this.view = function () { var c = unnorm(cx, cy), g = geo.toGcj(c[0], c[1]); return { lat: +g[0].toFixed(6), lng: +g[1].toFixed(6), z: +z.toFixed(2) }; };
    this.jump = function (v) { whenSized(function () { home = null; var c = norm(geo.toWgs(v.lat, v.lng)); moveTo(c[0], c[1], v.z, 0); }); };
    this.fly = function (lat, lng, nz) { whenSized(function () { home = null; var w = norm(geo.toWgs(lat, lng)), q = clampZ(nz || z), c = centre(w[0], w[1], q); moveTo(c[0], c[1], q, 420); }); };
    this.fit = function (list, maxZ, smooth) {
      if (!list.length) return;
      whenSized(function () { aim(smooth); home = function () { aim(false); }; });
      function aim(smooth) {
        var x0 = 1, x1 = 0, y0 = 1, y1 = 0;
        list.forEach(function (p) { var w = p.w || norm(geo.toWgs(p.lat, p.lng)); x0 = Math.min(x0, w[0]); x1 = Math.max(x1, w[0]); y0 = Math.min(y0, w[1]); y1 = Math.max(y1, w[1]); });
        var w = Math.max(60, W - pad.left - pad.right - 56), h = Math.max(60, H - pad.top - pad.bottom - 56);
        var nz = Math.min(maxZ || 16, Math.log2(Math.min(w / Math.max(x1 - x0, 1e-9), h / Math.max(y1 - y0, 1e-9)) / 256));
        var c = centre((x0 + x1) / 2, (y0 + y1) / 2, nz);
        moveTo(c[0], c[1], nz, smooth ? 420 : 0);
      }
    };
    this.reveal = function (id) { // 选中的店被挡住或在屏幕外，才把地图挪过去
      var p = byId[id], s = size(z);
      if (!p || !W) return;
      var a = px(p), l = pad.left + 56, r = W - pad.right - 56, t = pad.top + 34, b = H - pad.bottom - (a[0] > W - 125 ? 124 : 52); // 右下角还有“回到我的位置”按钮，要让开
      var dx = a[0] < l ? a[0] - l : a[0] > r ? a[0] - r : 0, dy = a[1] < t ? a[1] - t : a[1] > b ? a[1] - b : 0;
      if (dx || dy) { home = null; moveTo(cx + dx / s, cy + dy / s, z, 320); }
    };
    this.inView = function () {
      if (!W) return [];
      return pts.filter(function (p) { var a = px(p); return a[0] > pad.left && a[0] < W - pad.right && a[1] > pad.top && a[1] < H - pad.bottom; });
    };
  }

  /* ---------- 配置了高德 key：底图换成高德，标记、卡片和列表照旧 ---------- */
  var AMAP_KEY = document.documentElement.getAttribute('data-amap-key') || '';
  var AMAP_SEC = document.documentElement.getAttribute('data-amap-sec') || '';
  function loadAMap() {
    if (loadAMap.p) return loadAMap.p;
    if (AMAP_SEC) window._AMapSecurityConfig = { securityJsCode: AMAP_SEC };
    loadAMap.p = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(AMAP_KEY);
      s.async = true;
      s.onload = function () { window.AMap ? resolve(window.AMap) : reject(new Error('no AMap')); };
      s.onerror = function () { loadAMap.p = null; reject(new Error('load failed')); };
      document.head.appendChild(s);
    });
    return loadAMap.p;
  }
  function AMapMap(el, o, AMap) {
    var map = new AMap.Map(el, { zoom: 11, zooms: [3, 18], resizeEnable: true, features: ['bg', 'road', 'point'], mapStyle: DARK.matches ? 'amap://styles/dark' : 'amap://styles/whitesmoke' });
    var pts = [], byId = {}, selected = null, me = null, pad = { top: 0, right: 0, bottom: 0, left: 0 };
    function px(p) { var a = map.lngLatToContainer([p.lng, p.lat]), far = map.getZoom() >= CLOSE ? 1 : 0; return [a.x + p.dx * far, a.y + p.dy * far]; }
    function layout() {
      var s = map.getSize(), far = map.getZoom() >= CLOSE ? 1 : 0, list = [];
      pts.forEach(function (p) { var a = px(p); p.m = 0; if (a[0] > -170 && a[0] < s.width + 170 && a[1] > -170 && a[1] < s.height + 170) list.push({ p: p, x: a[0], y: a[1] }); });
      place(list, map.getZoom(), selected);
      pts.forEach(function (p) {
        if (!p.m) { if (p.mk) { map.remove(p.mk); p.mk = null; } return; }
        var html = '<span class="' + markClass(p, p.id === selected) + '">' + markHTML(p) + '</span>';
        if (!p.mk) {
          p.mk = new AMap.Marker({ position: [p.lng, p.lat], anchor: 'top-left', content: html });
          p.mk.on('click', function () { if (o.onTap) o.onTap(p.id); });
          map.add(p.mk);
        } else if (p.html !== html) p.mk.setContent(html);
        p.html = html;
        p.mk.setOffset(new AMap.Pixel(p.dx * far, p.dy * far));
        p.mk.setzIndex(p.id === selected ? 200 : 100 + p.m);
      });
    }
    function idle() { layout(); if (o.onIdle) o.onIdle(); }
    map.on('click', function () { if (o.onTap) o.onTap(null); });
    map.on('moveend', idle);
    map.on('zoomend', idle);
    map.on('complete', idle);
    this.setPoints = function (list) {
      pts.forEach(function (p) { if (p.mk && list.indexOf(p) === -1) { map.remove(p.mk); p.mk = null; } });
      pts = list; byId = {};
      pts.forEach(function (p) { byId[p.id] = p; });
      spread(pts);
      if (!byId[selected]) selected = null;
      idle();
    };
    this.setMe = function (pos) {
      if (me) map.remove(me);
      me = new AMap.Marker({ position: [pos[1], pos[0]], anchor: 'center', content: '<span class="me"></span>', zIndex: 90 });
      map.add(me);
    };
    this.select = function (id) { selected = id; layout(); };
    this.setPad = function (p) { pad = p; };
    this.sized = function () { return true; };
    this.view = function () { var c = map.getCenter(); return { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), z: +map.getZoom().toFixed(2) }; };
    this.jump = function (v) { map.setZoomAndCenter(v.z, [v.lng, v.lat], true); };
    this.fly = function (lat, lng, z) { map.setZoomAndCenter(z || map.getZoom(), [lng, lat]); };
    this.fit = function (list, maxZ, smooth) {
      if (!list.length) return;
      var x = list.map(function (p) { return p.lng; }), y = list.map(function (p) { return p.lat; });
      map.setBounds(new AMap.Bounds([Math.min.apply(null, x), Math.min.apply(null, y)], [Math.max.apply(null, x), Math.max.apply(null, y)]), !smooth, [pad.top + 28, pad.bottom + 28, pad.left + 28, pad.right + 28], maxZ || 16);
    };
    this.reveal = function (id) {
      var p = byId[id], s = map.getSize();
      if (!p) return;
      var a = px(p), l = pad.left + 56, r = s.width - pad.right - 56, t = pad.top + 34, b = s.height - pad.bottom - (a[0] > s.width - 125 ? 124 : 52);
      var dx = a[0] < l ? a[0] - l : a[0] > r ? a[0] - r : 0, dy = a[1] < t ? a[1] - t : a[1] > b ? a[1] - b : 0;
      if (dx || dy) map.panBy(-dx, -dy);
    };
    this.inView = function () {
      var s = map.getSize();
      return pts.filter(function (p) { var a = px(p); return a[0] > pad.left && a[0] < s.width - pad.right && a[1] > pad.top && a[1] < s.height - pad.bottom; });
    };
  }

  // 建一张地图，拿到后交给 ready。高德加载不了就用自己画的
  function make(el, o, ready) {
    function own() { el.innerHTML = ''; ready(new TileMap(el, o)); }
    if (!AMAP_KEY) { own(); return; }
    loadAMap().then(function (AMap) {
      var map;
      try { map = new AMapMap(el, o, AMap); } catch (err) { own(); return; }
      ready(map);
    }, own);
  }

  /* ---------- 定位：只在用户点了按钮后调用 ---------- */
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

  /* ---------- 餐厅页：小地图。滚到眼前才创建，省流量 ---------- */
  function whenVisible(el, fn) {
    if (!window.IntersectionObserver) { fn(); return; }
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); fn(); }
    }, { rootMargin: '200px' });
    io.observe(el);
  }
  var small = $('[data-rmap]');
  if (small) whenVisible(small, function () {
    var self = { id: '_self', lat: parseFloat(small.getAttribute('data-lat')), lng: parseFloat(small.getAttribute('data-lng')), tags: (small.getAttribute('data-tags') || '').split('|').filter(Boolean).map(function (t) { return t.split(','); }), n: small.getAttribute('data-name') || '' };
    dress(self);
    make(small, { small: true }, function (map) { map.setPoints([self]); map.select('_self'); map.fit([self], 15); });
  });

  return { geo: geo, make: make, place: place, pickNames: pickNames, core: core, dress: dress, litePoint: litePoint, rowPoint: rowPoint, locate: locate, locateError: locateError };
})();
