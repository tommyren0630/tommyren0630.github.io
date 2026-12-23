/* 地图：坐标换算、标记和卡片、OpenStreetMap 底图（自己画瓦片，不依赖别的库）；在 config/site.json 填了高德 key 就改用高德地图。
   城市、附近、餐厅、美食档案页用。对外只用 ShidanMap 里的几个函数。 */
window.ShidanMap = (function () {
  'use strict';
  var S = window.Shidan, $ = S.$, esc = S.esc;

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

  function pinHTML(p) { return '<span class="pin ' + esc(p.s || '') + (p.hl ? ' hl' : '') + '"></span>'; }

  // 地图上的一个点：{ id, lat, lng（GCJ-02）, s（颜色：michelin/bib/blackpearl/fifty/selected）, n（店名）, u（链接）, html（点开后的卡片）, hl（当前这家） }
  function litePoint(r) {
    return { id: r.id, lat: r.lat, lng: r.lng, s: (r.t && r.t[0] && r.t[0].s) || '', n: r.n, u: S.url(r), html: popupHTML(r) };
  }
  function popupHTML(r) {
    return '<div class="pop"><b>' + esc(r.n) + '</b><span>' + esc(S.meta(r)) + '</span><span>' + S.priceHTML(r) + '</span>' +
      '<span class="tags">' + S.tagsHTML(r) + '</span><a href="' + esc(S.url(r)) + '">查看详情' + S.CHEV + '</a></div>';
  }
  // 城市页：直接用页面上的餐厅行生成点
  function rowPoint(a) {
    var tags = $('.tags', a), first = tags && tags.firstElementChild;
    var n = $('.row-n', a).textContent;
    return {
      id: a.getAttribute('data-id'), lat: parseFloat(a.getAttribute('data-lat')), lng: parseFloat(a.getAttribute('data-lng')),
      s: first ? first.className.replace(/\btag\b/, '').trim() : '', n: n, u: a.getAttribute('href'),
      html: '<div class="pop"><b>' + esc(n) + '</b><span>' + esc($('.row-m', a).textContent.trim()) + '</span><span>' + $('.row-p', a).innerHTML + '</span>' +
        (tags ? '<span class="tags">' + tags.innerHTML + '</span>' : '') +
        '<a href="' + esc(a.getAttribute('href')) + '">查看详情' + S.CHEV + '</a></div>',
    };
  }

  /* 离大家太远的少数几家（例如上海的崇明）不参与定镜头，免得整张图被拉得很小。点还在图上，缩小就能看到 */
  function focus(pts) {
    if (pts.length < 8) return pts;
    function middle(list) { return list.sort(function (a, b) { return a - b; })[list.length >> 1]; }
    var lat = middle(pts.map(function (p) { return p.lat; })), lng = middle(pts.map(function (p) { return p.lng; }));
    var far = pts.map(function (p) { return geo.meters(lat, lng, p.lat, p.lng); });
    var limit = Math.max(8000, 2.5 * far.slice().sort(function (a, b) { return a - b; })[Math.floor(far.length * 0.85)]);
    var near = pts.filter(function (p, i) { return far[i] <= limit; });
    return near.length >= pts.length * 0.88 ? near : pts;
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
      pts.forEach(function (p) { p.w = geo.toWgs(p.lat, p.lng); });
      here = o.here ? geo.toWgs(o.here[0], o.here[1]) : null;
      closePop();
      var frame = (o.focus || pts).map(function (p) { return p.w; });
      if (here) frame.push(here);
      if (frame.length) pendingFit = { list: frame, maxZ: o.maxZoom || 16 };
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
      var all = (o.focus || pts).map(function (p) { return [p.lng, p.lat]; });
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
  function initRestaurantMap(el) {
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
  var small = $('[data-rmap]');
  if (small) initRestaurantMap(small);

  return { geo: geo, make: makeMap, focus: focus, litePoint: litePoint, rowPoint: rowPoint };
})();
