/* 食单前端的公共部分：读数据、收藏与打卡、分享、纠错、返回、餐厅行。无依赖；不开 JS 也能看全部内容。
   其他脚本：search.js 搜索，hours.js 营业状态，lists.js 城市页筛选和附近，map.js 地图，basemap.js 画底图，mapview.js 全屏地图，visits.js 打卡统计，archive.js 美食档案。
   它们都从 window.Shidan 取用这里的函数。 */
(function () {
  'use strict';

  var BASE = document.documentElement.getAttribute('data-base') || '/';
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  /* ---------- 数据：assets/restaurants.json，字段说明在 shidan/search.py。用到才读，同一页只读一次 ---------- */
  var VERSION = document.documentElement.getAttribute('data-v') || '';
  var loading = null;
  function getData() {
    if (!loading) {
      loading = fetch(BASE + 'assets/restaurants.json?v=' + VERSION).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      });
      loading.catch(function () { loading = null; }); // 断网后再试一次能恢复
    }
    return loading;
  }

  /* ---------- 由数据生成一行餐厅，和 templates/_macros.html 的 row 一致 ---------- */
  function url(r) { return BASE + 'r/' + r.id + '/'; }
  function meta(r, extra) { return [r.k, r.c, r.s, extra].filter(Boolean).join(' · '); }
  function priceText(r) { return r.p ? '人均 ¥' + r.p.toLocaleString('en-US') : r.l ? '米其林价位 ' + r.l : ''; }
  function openHTML(r) { return r.on ? '<span class="row-h" data-h="' + esc(r.h || '') + '"></span>' : ''; }
  function priceHTML(r) { return '<span' + (priceText(r) ? '' : ' class="none"') + '>' + esc(priceText(r) || '暂无价格') + '</span>' + openHTML(r); }
  function tagsHTML(r) {
    return (r.t || []).map(function (t) { return '<span class="tag ' + esc(t.s) + '">' + esc(t.x) + '</span>'; }).join('');
  }
  function thumbHTML(r) {
    return '<span class="thumb' + (r.ph ? '' : ' none') + '" aria-hidden="true">' +
      (r.ph ? '<img src="' + esc(BASE + r.ph) + '" alt="" loading="lazy" decoding="async" data-photo>' : '') + '<i>暂无<br>照片</i></span>';
  }
  function rowHTML(r, extra) {
    return '<a class="row" href="' + esc(url(r)) + '">' + thumbHTML(r) +
      '<span class="row-b"><span class="row-n">' + esc(r.n) + '</span><span class="row-m">' + esc(meta(r, extra)) + '</span>' +
      '<span class="row-p">' + priceHTML(r) + '</span>' + (r.t ? '<span class="tags">' + tagsHTML(r) + '</span>' : '') + '</span>' + CHEV + '</a>';
  }

  /* 营业中 / 休息中：页面上所有带 data-h 的地方。餐厅页的写得更全（data-more） */
  function paintHours(root) {
    $$('[data-h]', root).forEach(function (el) {
      var s = window.ShidanHours.status(el.getAttribute('data-h'));
      el.classList.toggle('on', s.open === true);
      el.textContent = el.hasAttribute('data-more') ? s.text + (s.next ? ' · ' + s.next : '') : s.text;
    });
  }

  /* ---------- 返回：回到上一页，保留筛选、排序和滚动位置 ---------- */
  function setHash(s) { history.replaceState(history.state, '', location.pathname + location.search + (s ? '#' + s : '')); }
  function remember(patch) { history.replaceState(Object.assign({}, history.state, patch), ''); }
  function recall(key) { return (history.state || {})[key]; }
  /* 列表要等数据读完才画出来的页面，浏览器自己记的位置会落空，画完再滚回去（只做一次） */
  function restoreScroll() {
    var y = recall('y');
    if (y) { remember({ y: 0 }); window.scrollTo(0, y); }
  }
  function initBack() {
    var ref = null;
    try { ref = new URL(document.referrer); } catch (e) { ref = null; }
    if (ref && (ref.origin !== location.origin || history.length < 2)) ref = null;
    $$('a.back').forEach(function (a) {
      // 餐厅页从哪里点进来就回哪里；其他页面只有上一页正好是链接指的那一页时才用后退
      var same = ref && ref.pathname === a.pathname;
      if (!ref || a.getAttribute('href').charAt(0) === '#' || !(same || a.hasAttribute('data-any'))) return;
      if (!same) a.lastChild.textContent = '返回';
      a.addEventListener('click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        history.back();
      });
    });
    document.addEventListener('click', function (e) { if (e.target.closest('a[href]')) remember({ y: window.pageYOffset }); }, true);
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

  function initSaveButtons() { // 地图卡片上的收藏按钮是后来才画出来的，所以统一在这里接
    paintSaveButtons();
    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-save]');
      if (!btn) return;
      var id = btn.getAttribute('data-save');
      if (btn.getAttribute('data-kind') === 'visited') { openVisit(id, btn.getAttribute('data-name'), paintSaveButtons); return; }
      var added = store.toggleSaved(id);
      if (added === null) { toast(CANT_SAVE); return; }
      paintSaveButtons();
      toast(added ? '已加入心愿清单' : '已从心愿清单移除');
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

  /* ---------- 纠错：选问题、写说明，然后发邮件或打开表单（地址在 config/site.json 的 feedback_url） ---------- */
  var PROBLEMS = ['已经闭店或搬走', '地址或地图位置不对', '营业时间或电话不对', '人均不对', '荣誉不对', '照片不对', '其他'];
  function openReport(btn) {
    var to = btn.getAttribute('data-report'), name = btn.getAttribute('data-name'), mail = /^mailto:/.test(to);
    var box = openSheet(
      '<div class="sheet-h"><h2>' + esc(name) + '</h2><button type="button" class="sheet-x" data-close aria-label="关闭">×</button></div>' +
      '<label class="f-row"><span>哪里不对</span><select data-r-kind>' + PROBLEMS.map(function (p) { return '<option>' + p + '</option>'; }).join('') + '</select></label>' +
      '<label class="f-lab" for="r-text">正确的情况（选填）</label><textarea id="r-text" rows="3"></textarea>' +
      '<button type="button" class="btn full" data-r-ok>' + (mail ? '用邮件发送' : '复制内容并打开表单') + '</button>', '信息纠错');
    $('[data-r-ok]', box).addEventListener('click', function () {
      var text = '餐厅：' + name + '\n问题：' + $('[data-r-kind]', box).value + '\n说明：' + $('#r-text', box).value.trim() + '\n页面：' + location.href.split('#')[0];
      closeSheet();
      if (mail) { location.href = to + '?subject=' + encodeURIComponent('食单纠错：' + name) + '&body=' + encodeURIComponent(text); return; }
      copy(text).then(function () { toast('内容已复制，粘贴到表单里提交'); }, function () {});
      window.open(to, '_blank', 'noopener');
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

  /* ---------- 给其他脚本用 ---------- */
  window.Shidan = {
    BASE: BASE, $: $, $$: $$, esc: esc, CHEV: CHEV, aliases: aliases, getData: getData, toast: toast, store: store, CANT_SAVE: CANT_SAVE, share: share, copy: copy,
    openVisit: openVisit, openSheet: openSheet, closeSheet: closeSheet, starsHTML: starsHTML,
    url: url, meta: meta, priceHTML: priceHTML, tagsHTML: tagsHTML, thumbHTML: thumbHTML, rowHTML: rowHTML, paintHours: paintHours, paintSaveButtons: paintSaveButtons,
    setHash: setHash, remember: remember, recall: recall, restoreScroll: restoreScroll
  };

  /* ---------- 启动（脚本都带 defer，这时页面已经读完） ---------- */
  initPhotoFallback();
  initSaveButtons();
  initBack();
  paintHours();
  $$('[data-share]').forEach(function (btn) {
    btn.addEventListener('click', function () { share((btn.getAttribute('data-title') || document.title) + ' · 食单', location.href.split('#')[0]); });
  });
  $$('[data-report]').forEach(function (btn) { btn.addEventListener('click', function () { openReport(btn); }); });
  document.addEventListener('click', function (e) { // 导航菜单：点外面收起
    $$('details.navmenu[open]').forEach(function (d) { if (!d.contains(e.target)) d.removeAttribute('open'); });
  });
  $$('[data-end]').forEach(function (box) { box.scrollLeft = box.scrollWidth; }); // 历年荣誉表先停在最近几年
  // 从餐厅页返回时，浏览器会直接拿出之前的页面；别的标签页也可能刚改过，按钮和营业状态要重新对一遍
  window.addEventListener('pageshow', function (e) { if (e.persisted) { paintSaveButtons(); paintHours(); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) paintHours(); });
  window.addEventListener('storage', paintSaveButtons);
})();
