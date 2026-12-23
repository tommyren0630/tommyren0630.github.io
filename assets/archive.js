/* 我的美食档案：主页和六个子页面（打卡记录、城市进度、地图、心愿清单、年度报告、备份），都在 /saved/ 这一个页面里，按网址里的 # 切换。
   记录只在浏览器里。统计和备份的算法在 visits.js，存储、打卡弹窗、地图在 app.js。 */
(function () {
  'use strict';

  function start() {
    var S = window.Shidan, V = window.ShidanVisits;
    var page = document.querySelector('[data-archive]');
    if (!page || !S || !V) return;
    var $ = S.$, $$ = S.$$, esc = S.esc, store = S.store, toast = S.toast;
    var byId = null, view = '', opt = {}, sharedIds = null, scrolls = {};
    var map = null, mapKind = 'visited', mapDrawn = '';
    var cityRows = $$('[data-city]', page);
    var WECHAT = /MicroMessenger/i.test(navigator.userAgent);
    var VIEWS = ['home', 'records', 'cities', 'map', 'wish', 'report', 'backup'];

    function put(sel, text) { $(sel, page).textContent = text; }
    function show(sel, on) { $$(sel, page).forEach(function (el) { el.hidden = !on; }); }
    function known(ids) { return ids.filter(function (id) { return byId[id]; }); }
    function pct(n, all) { return all ? Math.min(100, n / all * 100) : 0; }

    /* ---------- 切换页面 ---------- */
    function readHash() {
      var h = new URLSearchParams(location.hash.slice(1));
      opt = { g: h.get('g') || '' };
      sharedIds = null;
      if (h.get('ids')) {  // 分享链接：#ids=编号,编号
        sharedIds = V.cleanIds(h.get('ids').split(',').slice(0, 500), aliasesOf());
        return 'wish';
      }
      var v = VIEWS.filter(function (k) { return h.has(k); })[0];
      return v || 'home';
    }
    function aliasesOf() { return JSON.parse(document.documentElement.getAttribute('data-aliases') || '{}'); }

    function go(first) {
      var next = readHash();
      var changed = next !== view;
      view = next;
      $$('[data-view]', page).forEach(function (el) { el.hidden = el.getAttribute('data-view') !== view; });
      render();
      if (first || !changed) return;
      window.scrollTo(0, view === 'home' ? scrolls.home || 0 : 0);
      var h1 = $('[data-view="' + view + '"] h1', page);
      if (h1) h1.focus({ preventScroll: true });
    }
    page.addEventListener('click', function (e) {
      if (view === 'home' && e.target.closest('a[href^="#"]')) scrolls.home = window.pageYOffset;
    });

    function render() {
      if (!byId) return;
      ({ home: home, records: records, cities: cities, map: drawMap, wish: wish, report: report, backup: backupView })[view]();
    }

    /* ---------- 一条打卡：整行点进餐厅页，点星星改日期和评分 ---------- */
    function recHTML(v) {
      var r = byId[v.id];
      return '<div class="rec">' + S.thumbHTML(r) + '<div class="rec-b"><a href="' + esc(S.link(r.u)) + '">' + esc(r.n) + '</a>' +
        '<span>' + esc(r.c) + ' · ' + V.monthText(v.d) + '</span>' +
        '<button type="button" class="stars" data-edit="' + esc(v.id) + '" aria-label="' + (v.r ? v.r + ' 星' : '还没评分') + '，点按修改评分和日期">' + S.starsHTML(v.r) + '</button></div>' + S.CHEV + '</div>';
    }
    page.addEventListener('click', function (e) {
      var b = e.target.closest('[data-edit]');
      if (b) { var id = b.getAttribute('data-edit'); S.openVisit(id, byId[id].n, render); }
    });

    /* ---------- 主页 ---------- */
    function paintCity(el, c) {
      var total = Number(el.getAttribute('data-total'));
      $('[data-n]', el).textContent = c.now + '/' + total + ' 家' + (c.old ? '，另有 ' + c.old + ' 家已掉榜' : '');
      $('[data-fill]', el).style.width = pct(c.now, total).toFixed(1) + '%';
      el.classList.toggle('some', c.now > 0);
    }
    function home() {
      var s = V.stats(store.visits(), byId);
      put('[data-a-visited]', s.total);
      put('[data-a-saved]', known(store.saved()).length);
      put('[data-a-cities]', s.cities.length);
      s.guides.forEach(function (g) { put('[data-a-guide="' + g.f + '"]', g.count); });
      show('[data-a-some]', s.total > 0);
      show('[data-a-empty]', !s.total);
      if (!s.total) return;

      var box = $('[data-a-top-cities]', page);
      box.textContent = '';
      s.cities.slice(0, 3).forEach(function (c) {
        var src = cityRows.filter(function (el) { return el.getAttribute('data-city') === c.id; })[0];
        if (!src) return;
        var el = src.cloneNode(true);
        paintCity(el, c);
        box.appendChild(el);
      });
      $('[data-a-tastes]', page).innerHTML = tastesHTML(s.cuisines);
      $('[data-a-recent]', page).innerHTML = s.visits.slice(0, 3).map(recHTML).join('');
    }
    function tastesHTML(list) {
      var max = list.reduce(function (m, x) { return Math.max(m, x.count); }, 0);
      return list.map(function (x) {
        return '<b>' + esc(x.n) + '</b><i class="bar" aria-hidden="true"><i style="width:' + pct(x.count, max).toFixed(1) + '%"></i></i><span>' + x.count + ' 家</span>';
      }).join('');
    }

    /* ---------- 全部记录 ---------- */
    function records() {
      var g = V.GUIDES.filter(function (x) { return x.f === opt.g; })[0];
      var all = V.stats(store.visits(), byId).visits;
      var list = g ? all.filter(function (v) { return (byId[v.id].f || []).indexOf(g.f) !== -1; }) : all;
      $$('[data-rec-g]', page).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-rec-g') === (g ? g.f : '') ? 'true' : 'false'); });
      var html = '', year = null;
      list.forEach(function (v) {
        var y = v.d.slice(0, 4);
        if (y !== year) {
          var n = list.filter(function (x) { return x.d.slice(0, 4) === y; }).length;
          html += '<div class="sec-h"><h2>' + (y ? y + ' 年' : '日期未填') + '</h2><span class="count">' + n + ' 家</span></div>';
          year = y;
        }
        html += recHTML(v);
      });
      $('[data-rec-list]', page).innerHTML = html;
      show('[data-rec-empty]', !list.length);
      put('[data-rec-empty]', all.length ? '还没有打卡过' + (g ? g.n : '') + '餐厅。' : '还没有打卡记录。在餐厅页点“去过”就会记下来。');
      show('[data-share-visits]', all.length > 0);
    }
    $$('[data-rec-g]', page).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-rec-g');
        history.replaceState(null, '', '#records' + (g ? '&g=' + g : ''));
        opt.g = g;
        records();
      });
    });

    /* ---------- 全部城市：去过的按家数排前面，没去过的保持网站的城市顺序 ---------- */
    function cities() {
      var s = V.stats(store.visits(), byId), at = {};
      s.cities.forEach(function (c, i) { at[c.id] = { c: c, i: i }; });
      var done = $('[data-city-done]', page), todo = $('[data-city-todo]', page);
      cityRows.forEach(function (el) {
        var hit = at[el.getAttribute('data-city')];
        paintCity(el, hit ? hit.c : { now: 0, old: 0 });
      });
      var gone = cityRows.filter(function (el) { return at[el.getAttribute('data-city')]; }).sort(function (a, b) {
        return at[a.getAttribute('data-city')].i - at[b.getAttribute('data-city')].i;
      });
      gone.forEach(function (el) { done.appendChild(el); });
      var rest = cityRows.filter(function (el) { return gone.indexOf(el) === -1; });
      rest.forEach(function (el) { todo.appendChild(el); });
      show('[data-city-done-box]', gone.length > 0);
      show('[data-city-todo-box]', rest.length > 0);
      put('[data-city-done-n]', gone.length + ' 座');
      put('[data-city-todo-n]', rest.length + ' 座');
    }

    /* ---------- 地图 ---------- */
    function drawMap() {
      var visits = V.stats(store.visits(), byId).visits;
      var saved = known(store.saved()).map(function (id) { return { id: id }; });
      var list = mapKind === 'visited' ? visits : saved;
      $$('[data-map-k]', page).forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-map-k') === mapKind ? 'true' : 'false'); });
      var pts = list.filter(function (v) { return byId[v.id].lat != null; }).map(function (v) {
        var p = S.litePoint(byId[v.id]);
        if (mapKind === 'visited') {
          p.html = p.html.replace('<span class="tags">', '<span class="pop-v">' + V.monthText(v.d) + (v.r ? ' <span class="stars" role="img" aria-label="' + v.r + ' 星">' + S.starsHTML(v.r) + '</span>' : '') + '</span><span class="tags">');
        }
        return p;
      });
      var word = mapKind === 'visited' ? '打卡' : '想去', off = list.length - pts.length, seen = {};
      list.forEach(function (v) { seen[byId[v.id].ci] = 1; });
      put('[data-map-sum]', !list.length ? (mapKind === 'visited' ? '还没有打卡记录。' : '心愿清单还是空的。')
        : word + ' ' + list.length + ' 家，分布在 ' + Object.keys(seen).length + ' 座城市' + (off ? '。其中 ' + off + ' 家没有坐标，不在图上' : ''));
      show('[data-map-box]', pts.length > 0);
      if (!pts.length) return;
      if (!map) map = S.makeMap($('[data-map-canvas]', page));
      var key = mapKind + JSON.stringify(list);
      if (key !== mapDrawn) { mapDrawn = key; map.set(pts, { maxZoom: 15 }); }
      map.refresh();
    }
    $$('[data-map-k]', page).forEach(function (b) {
      b.addEventListener('click', function () { mapKind = b.getAttribute('data-map-k'); drawMap(); });
    });

    /* ---------- 心愿清单 ---------- */
    var CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.500l2.700 2.700L16 9.800"/></svg>';
    var MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v16l-5-3.500L7 20z"/></svg>';
    function wishHTML(id) {
      var r = byId[id], tags = S.tagsHTML(r), seen = store.has('visited', id), kept = store.has('saved', id);
      return '<div class="row rec">' + S.thumbHTML(r) + '<div class="row-b"><a class="row-n" href="' + esc(S.link(r.u)) + '">' + esc(r.n) + '</a>' +
        '<span class="row-m">' + esc(r.m) + '</span><span class="row-p' + (r.p ? '' : ' none') + '">' + (r.p ? esc(r.p) : '暂无价格') + '</span>' +
        (tags ? '<span class="tags">' + tags + '</span>' : '') + '</div>' +
        (sharedIds ? S.CHEV : '<span class="acts"><button type="button" data-w-visit="' + esc(id) + '" aria-pressed="' + seen + '" aria-label="' + (seen ? '已去过，点按修改' : '去过了，打卡') + '">' + CHECK + '</button>' +
          '<button type="button" data-w-keep="' + esc(id) + '" aria-pressed="' + kept + '" aria-label="' + (kept ? '从心愿清单移除' : '重新加入心愿清单') + '">' + MARK + '</button></span>') + '</div>';
    }
    var wishShown = [];   // 刚移除的先留在原处，点错了可以马上点回来；离开这一页再回来就没有了
    var citySel = $('[data-wish-city]', page);
    function wish() { wishShown = known(sharedIds || store.saved()); citySel.value = ''; paintWish(); }
    function paintWish() {
      var count = {}, order = [];
      wishShown.forEach(function (id) { var r = byId[id]; if (!count[r.ci]) { count[r.ci] = { n: 0, c: r.c }; order.push(r.ci); } count[r.ci].n++; });
      order.sort(function (a, b) { return count[b].n - count[a].n; });
      var pick = citySel.value;
      citySel.innerHTML = '<option value="">全部城市（' + wishShown.length + '）</option>' + order.map(function (k) {
        return '<option value="' + esc(k) + '">' + esc(count[k].c) + '（' + count[k].n + '）</option>';
      }).join('');
      citySel.value = count[pick] ? pick : '';
      show('[data-wish-bar]', order.length > 1);
      var list = wishShown.filter(function (id) { return !citySel.value || byId[id].ci === citySel.value; });
      $('[data-wish-list]', page).innerHTML = list.map(wishHTML).join('');
      $('[data-view="wish"] h1', page).textContent = sharedIds ? '朋友的清单' : '我的心愿清单';
      show('[data-shared]', !!sharedIds && wishShown.length > 0);
      show('[data-wish-empty]', !wishShown.length);
      put('[data-wish-empty]', sharedIds ? '这份清单里的餐厅暂时都找不到了。' : '心愿清单还是空的。在餐厅页点“收藏”就会加进来。');
      show('[data-share-saved]', !sharedIds && known(store.saved()).length > 0);
    }
    citySel.addEventListener('change', paintWish);
    $('[data-wish-list]', page).addEventListener('click', function (e) {
      var v = e.target.closest('[data-w-visit]'), k = e.target.closest('[data-w-keep]');
      if (v) { var id = v.getAttribute('data-w-visit'); S.openVisit(id, byId[id].n, paintWish); }
      if (k) {
        var added = store.toggleSaved(k.getAttribute('data-w-keep'));
        if (added === null) { toast(S.CANT_SAVE); return; }
        paintWish();
        toast(added ? '已加入心愿清单' : '已从心愿清单移除');
      }
    });
    $('[data-import]', page).addEventListener('click', function () {
      var mine = store.saved(), fresh = known(sharedIds).filter(function (id) { return mine.indexOf(id) === -1; });
      if (!store.setSaved(mine.concat(fresh))) { toast(S.CANT_SAVE); return; }
      history.replaceState(null, '', '#wish');
      go();
      toast(fresh.length ? '已加入 ' + fresh.length + ' 家' : '这些餐厅都已经在你的清单里了');
    });
    function shareList(title, ids) { S.share(title, location.href.split('#')[0] + '#ids=' + known(ids).slice(0, 500).join(',')); }
    $('[data-share-saved]', page).addEventListener('click', function () { shareList('我想去的餐厅', store.saved()); });
    $('[data-share-visits]', page).addEventListener('click', function () {
      shareList('我去过的餐厅', V.recent(store.visits()).map(function (v) { return v.id; }));
    });

    /* ---------- 年度报告 ---------- */
    var yearSel = $('[data-rep-year]', page), rep = null;
    function names(x) { return x.names.join('、') + (x.more ? ' 等 ' + (x.names.length + x.more) + ' 个' : ''); }
    function each(x) { return '（' + (x.names.length > 1 ? '各 ' : '') + x.n + ' 家）'; }
    function yuan(cents) { return '¥' + Math.round(cents / 100).toLocaleString('en-US'); }
    function facts(rp) {
      var out = [];
      if (rp.topCity) out.push(['去得最多的城市', names(rp.topCity) + each(rp.topCity)]);
      if (rp.topCuisine) out.push(['吃得最多的菜系', names(rp.topCuisine) + each(rp.topCuisine)]);
      if (rp.best) out.push(['评分最高', rp.best.rows.slice(0, 3).map(function (r) { return r.n; }).join('、') + (rp.best.rows.length > 3 ? ' 等 ' + rp.best.rows.length + ' 家' : '') + '（' + rp.best.r + ' 星）']);
      if (rp.dear) out.push(['人均最高的一家', rp.dear.n + '（' + yuan(rp.dear.cents) + '）']);
      if (rp.first) out.push(['第一次打卡', rp.first.r.n + '（' + Number(rp.first.v.d.slice(5, 7)) + '月' + Number(rp.first.v.d.slice(8, 10)) + '日）']);
      return out;
    }
    function report() {
      var visits = V.stats(store.visits(), byId).visits, ys = V.years(visits), blank = visits.filter(function (v) { return !v.d; }).length;
      var pick = ys.indexOf(yearSel.value) !== -1 ? yearSel.value : ys[0];
      yearSel.innerHTML = ys.map(function (y) { return '<option value="' + y + '">' + y + ' 年</option>'; }).join('');
      yearSel.value = pick || '';
      show('[data-rep-bar]', ys.length > 0);
      show('[data-rep-image]', ys.length > 0);
      show('[data-rep-empty]', !ys.length);
      put('[data-rep-empty]', visits.length ? '打卡记录都还没填日期。在“打卡记录”里点星星补上日期，就能生成报告。' : '还没有打卡记录，打卡之后这里会按年生成报告。');
      show('[data-rep-note]', ys.length > 0 && blank > 0);
      put('[data-rep-note]', '另有 ' + blank + ' 家没填日期，没有算进来。');
      rep = pick ? V.report(visits, byId, pick) : null;
      $('[data-rep-body]', page).innerHTML = rep ? reportHTML(rep) : '';
    }
    function reportHTML(rp) {
      var max = Math.max.apply(null, rp.months);
      var said = rp.months.map(function (n, i) { return n ? (i + 1) + ' 月 ' + n + ' 家' : ''; }).filter(Boolean).join('，');
      return '<div class="a-nums plain"><div><b>' + rp.total + '</b><span>打卡餐厅</span></div><div><b>' + rp.cities.length + '</b><span>城市</span></div><div><b>' + rp.kinds + '</b><span>菜系</span></div></div>' +
        '<section><h2>每月打卡</h2><div class="months" role="img" aria-label="' + said + '">' + rp.months.map(function (n, i) {
          return '<div><b>' + (n || '') + '</b><i style="height:' + (n ? Math.max(4, n / max * 96).toFixed(0) : 2) + 'px"' + (n ? ' class="on"' : '') + '></i><span>' + (i + 1) + '</span></div>';
        }).join('') + '</div></section>' +
        '<section><h2>上榜餐厅</h2>' + rp.guides.map(function (g) { return '<div class="cell"><span>' + esc(g.n) + '</span><b>' + g.count + ' 家</b></div>'; }).join('') + '</section>' +
        '<section><h2>这一年</h2>' + facts(rp).map(function (f) { return '<div class="cell"><span>' + f[0] + '</span><b>' + esc(f[1]) + '</b></div>'; }).join('') + '</section>';
    }
    yearSel.addEventListener('change', report);

    /* 分享图：画成一张图片。微信里不能直接下载，长按图片保存 */
    function drawReport(rp) {
      var W = 1080, P = 88, rows = facts(rp), H = 1290 + rows.length * 132;
      var cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var c = cv.getContext('2d'), F = '-apple-system, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';
      var INK = '#1d1d1f', SOFT = '#6e6e73', LINE = '#e5e5ea', GOLD = '#a88b4c', y;
      function text(s, x, yy, size, weight, color, align) { c.font = weight + ' ' + size + 'px ' + F; c.fillStyle = color; c.textAlign = align || 'left'; c.fillText(s, x, yy); }
      function fitText(s, x, yy, size, weight, color, width) {
        c.font = weight + ' ' + size + 'px ' + F;
        if (c.measureText(s).width > width) { while (s && c.measureText(s + '…').width > width) s = s.slice(0, -1); s += '…'; }
        text(s, x, yy, size, weight, color);
      }
      function rule(yy) { c.fillStyle = LINE; c.fillRect(P, yy, W - 2 * P, 2); }
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
      text(rp.year, P, 210, 120, '700', INK);
      text('年度美食报告', P, 290, 52, '600', INK);
      rule(350);
      [[rp.total, '打卡餐厅'], [rp.cities.length, '城市'], [rp.kinds, '菜系']].forEach(function (n, i) {
        var x = P + (W - 2 * P) * (i + 0.5) / 3;
        text(String(n[0]), x, 480, 88, '700', INK, 'center');
        text(n[1], x, 540, 34, '400', SOFT, 'center');
      });
      rule(600);
      var max = Math.max.apply(null, rp.months), bw = (W - 2 * P) / 12;
      rp.months.forEach(function (n, i) {
        var h = n ? Math.max(8, n / max * 170) : 4, x = P + bw * i + bw * 0.22;
        c.fillStyle = n ? GOLD : LINE;
        c.fillRect(x, 860 - h, bw * 0.56, h);
        if (n) text(String(n), P + bw * (i + 0.5), 860 - h - 14, 28, '600', INK, 'center');
        text(String(i + 1), P + bw * (i + 0.5), 904, 28, '400', SOFT, 'center');
      });
      rule(960);
      rp.guides.forEach(function (g, i) {
        var x = P + (W - 2 * P) * (i + 0.5) / 4;
        text(String(g.count), x, 1050, 56, '700', INK, 'center');
        text(g.n, x, 1098, 30, '400', SOFT, 'center');
      });
      rule(1150);
      y = 1212;
      rows.forEach(function (f) {
        text(f[0], P, y, 30, '400', SOFT);
        fitText(f[1], P, y + 52, 40, '600', INK, W - 2 * P);
        y += 132;
      });
      text('食单' + (location.protocol === 'https:' ? ' · ' + location.host : ''), W / 2, H - 44, 28, '400', SOFT, 'center');
      return cv;
    }
    $('[data-rep-image]', page).addEventListener('click', function () {
      if (!rep) return;
      var cv = drawReport(rep), name = '年度美食报告-' + rep.year + '.png';
      var phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      var box = S.openSheet('<div class="sheet-h"><h2>' + rep.year + ' 年度美食报告</h2><button type="button" class="sheet-x" data-close aria-label="关闭">×</button></div>' +
        '<img class="rep-img" alt="' + rep.year + ' 年度美食报告" src="' + cv.toDataURL('image/png') + '">' +
        (phone ? '<p class="sheet-tip">长按图片可以保存或转发</p>' : '') + (WECHAT ? '' : '<button type="button" class="btn full" data-save-img>保存图片</button>'), '分享图片');
      var btn = $('[data-save-img]', box);
      if (btn) btn.addEventListener('click', function () { cv.toBlob(function (blob) { saveFile(blob, name); }, 'image/png'); });
    });

    /* ---------- 备份、导出、恢复 ---------- */
    function saveFile(blob, name) {
      var file = null;
      try { file = new File([blob], name, { type: blob.type }); } catch (e) { file = null; }
      // 手机上用系统的分享面板，可以存到“文件”或相册；电脑直接下载
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && window.matchMedia('(pointer: coarse)').matches) {
        navigator.share({ files: [file] }).catch(function (e) { if (e && e.name !== 'AbortError') download(blob, name); });
        return;
      }
      download(blob, name);
    }
    function download(blob, name) {
      var a = document.createElement('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }
    function today() { return V.day(new Date()); }
    function backupText() { return V.backup(store.visits(), store.saved(), today()); }
    function canFile() {
      if (WECHAT) toast('微信里不能存文件，请用“复制备份内容”');
      return !WECHAT;
    }
    var picked = null, area = $('[data-b-text]', page), err = $('[data-b-err]', page);
    function backupView() { put('[data-b-sum]', store.visits().length + ' 条打卡 · ' + store.saved().length + ' 家想去'); }
    $('[data-b-file]', page).addEventListener('click', function () {
      if (canFile()) saveFile(new Blob([backupText()], { type: 'application/json' }), '食单美食档案-' + today() + '.json');
    });
    $('[data-b-copy]', page).addEventListener('click', function () {
      S.copy(backupText()).then(function () { toast('已复制，粘贴到备忘录或发给自己保存'); }, function () { toast('复制没有成功，请改用“保存备份文件”'); });
    });
    $('[data-b-csv]', page).addEventListener('click', function () {
      if (!canFile() || !byId) return;
      var text = V.csv(store.visits(), store.saved(), byId, function (r) { return new URL(S.link(r.u), location.href).href; });
      saveFile(new Blob([text], { type: 'text/csv' }), '食单美食档案-' + today() + '.csv');
    });
    function check(text) {
      picked = String(text).trim() ? V.parseBackup(text, aliasesOf()) : null;
      err.textContent = String(text).trim() && !picked ? '这不是食单的备份内容，或者内容不完整。' : '';
      show('[data-b-ready]', !!picked);
      if (picked) put('[data-b-found]', (picked.exported ? V.dayText(picked.exported) + '的备份：' : '备份里有 ') + picked.visits.length + ' 条打卡、' + picked.saved.length + ' 家想去。现有记录不会被删掉或改掉。');
    }
    area.addEventListener('input', function () { check(area.value); });
    $('[data-b-pick]', page).addEventListener('change', function (e) {
      var f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 5e6) { err.textContent = '这个文件太大，不像是食单的备份。'; return; }
      var rd = new FileReader();
      rd.onload = function () { area.value = ''; check(rd.result); };
      rd.onerror = function () { err.textContent = '文件读不出来，请重新选择。'; };
      rd.readAsText(f);
    });
    $('[data-b-merge]', page).addEventListener('click', function () {
      if (!picked) return;
      var before = store.visits(), m = V.merge({ visits: before, saved: store.saved() }, picked);
      if (!store.setVisits(m.visits)) { err.textContent = S.CANT_SAVE; return; }
      if (!store.setSaved(m.saved)) { store.setVisits(before); err.textContent = S.CANT_SAVE; return; }
      picked = null;
      area.value = '';
      show('[data-b-ready]', false);
      backupView();
      var n = [m.addedVisits ? m.addedVisits + ' 条打卡' : '', m.filled ? '补全 ' + m.filled + ' 条' : '', m.addedSaved ? m.addedSaved + ' 家想去' : ''].filter(Boolean);
      toast(n.length ? '已恢复：' + n.join('、') : '这些记录都已经有了');
    });

    /* ---------- 启动 ---------- */
    window.addEventListener('hashchange', function () { S.closeSheet(); go(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) render(); });  // 从餐厅页返回，记录可能刚改过
    window.addEventListener('storage', render);
    go(true);
    S.getJSON('restaurants.json').then(function (all) {
      byId = {};
      all.forEach(function (r) { byId[r.id] = r; });
      render();
    }, function () { show('[data-a-error]', true); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
