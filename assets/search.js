/* 搜索：下拉建议和“全部结果”页（/search/#q=…）。
   匹配规则在 ShidanSearch 里，只做计算（tests/test_search.py）；数据和同义词由 shidan/search.py 生成。 */
var ShidanSearch = (function () {
  'use strict';

  // 句子里这些词不影响找店，和别的条件一起出现时忽略
  var LATIN = /[0-9a-z]/;
  var FILLER = /^(餐厅|餐馆|饭店|馆子|馆|店|菜|的|美食|好吃的|好吃|吃|推荐|有哪些|哪些|附近)$/;

  function maker(data) {
    var map = {}, longest = 0, terms = {};
    for (var i = 0; i < data.hant.length; i++) map[data.hant[i]] = data.hans[i];

    /* 统一写法：小写、去重音、繁体变简体、去掉空格和标点 */
    function norm(s) {
      return String(s || '').toLowerCase().normalize('NFKD').replace(/[^0-9a-z\u3400-\u9fff]/g, '').replace(/[\u3400-\u9fff]/g, function (c) { return map[c] || c; });
    }
    Object.keys(data.terms).forEach(function (t) { var k = norm(t); terms[k] = data.terms[t]; longest = Math.max(longest, k.length); });

    var places = data.places.map(function (p) { return { it: p, name: norm(p.n), words: p.q.split(' ').map(norm).concat(norm(p.n) + '市') }; });
    var placeWords = {};
    places.forEach(function (p) { placeWords[p.name] = p.words; });
    var rows = data.rows.map(function (r) {
      return {
        it: r, name: norm(r.n), latin: r.q ? norm(r.q) : '', heads: (r.q || '').split(' ').map(norm),
        kind: norm(r.k), city: norm(r.c), cityWords: placeWords[norm(r.c)] || [], addr: norm(r.a), codes: (r.f || []).concat('ci:' + r.ci)
      };
    });

    /* s 开头是不是一个认识的词，返回它的长度；英文要整个单词才算（thai 不会认成 thailand 的开头） */
    function termAt(s) {
      for (var n = Math.min(longest, s.length); n > 1; n--) {
        if (terms[s.slice(0, n)] && !(n < s.length && LATIN.test(s[n - 1]) && LATIN.test(s[n]))) return n;
      }
      return 0;
    }
    /* 还没打完的词：“米其林三”先按“米其林三星”算 */
    function starting(s) {
      if (s.length < 2 || terms[s]) return [];
      return [].concat.apply([], Object.keys(terms).filter(function (t) { return t.indexOf(s) === 0; }).map(function (t) { return terms[t]; }));
    }
    /* 一段话拆成条件：先认菜系、荣誉、城市这些词（长的优先），剩下的当店名或地址的一部分 */
    function parts(query) {
      var out = [];
      String(query).split(/[^0-9A-Za-z\u00c0-\u024f\u3400-\u9fff'’]+/).map(norm).filter(Boolean).forEach(function (s) {
        var free = '';
        function flush() { if (free) out.push({ text: free }); free = ''; }
        while (s) {
          var n = termAt(s), more = starting(s);
          if (more.length) { flush(); out.push({ text: s, codes: more }); s = ''; }
          else if (n) { flush(); out.push({ text: s.slice(0, n), codes: terms[s.slice(0, n)] }); s = s.slice(n); }
          else {
            var run = /^[0-9a-z]+/.exec(s), step = run ? run[0].length : 1; // 英文和数字不拆开
            free += s.slice(0, step);
            s = s.slice(step);
          }
        }
        flush();
      });
      var rest = out.filter(function (p) { return !FILLER.test(p.text); });
      return rest.length ? rest : out;
    }

    /* 英文和拼音：从词的开头对；三个字母以上才允许对中间 */
    function latinHas(r, t) {
      return r.heads.some(function (w) { return w.indexOf(t) === 0; }) || (t.length > 2 && r.latin.indexOf(t) !== -1);
    }
    /* 0 完全同名，1 店名开头，2 店名里有，3 英文或拼音开头，4 英文或拼音里有，5 符合全部条件，6 靠地址才对上；没对上返回 -1 */
    function score(r, q, conds) {
      if (r.name === q) return 0;
      if (r.name.indexOf(q) === 0) return 1;
      if (q.length > 1 && r.name.indexOf(q) > 0) return 2;
      if (/^[0-9a-z]+$/.test(q)) {
        if (r.latin.indexOf(q) === 0 || r.heads.some(function (w) { return w.indexOf(q) === 0; })) return 3;
        if (latinHas(r, q)) return 4;
        if (q.length < 3 && !terms[q]) return -1;
      }
      var worst = 5;
      for (var i = 0; i < conds.length; i++) {
        var c = conds[i], t = c.text;
        if (c.codes && c.codes.some(function (x) { return r.codes.indexOf(x) !== -1; })) continue;
        if (r.name.indexOf(t) !== -1 || latinHas(r, t) || r.kind.indexOf(t) !== -1 || r.city === t ||
          r.cityWords.some(function (w) { return w.indexOf(t) === 0; })) continue;
        if (r.addr.indexOf(t.length > 2 ? t.replace(/区$/, '') : t) === -1) return -1;
        worst = 6;
      }
      return worst;
    }

    /* → { places: 城市和地区, rows: 餐厅（好的在前）, exact: 只有一个完全同名的结果时就是它 } */
    return function find(query) {
      var q = norm(query);
      if (!q) return { places: [], rows: [], exact: null };
      var hitPlaces = places.filter(function (p) {
        return p.name.indexOf(q) === 0 || p.words.some(function (w) { return w && w.indexOf(q) === 0; });
      });
      var conds = parts(query), hits = [];
      rows.forEach(function (r, i) {
        var s = score(r, q, conds);
        if (s >= 0) hits.push({ r: r, s: s, i: i });
      });
      hits.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
      var same = hitPlaces.filter(function (p) { return p.name === q || p.name + '市' === q; }).concat(hits.filter(function (h) { return !h.s; }).map(function (h) { return h.r; }));
      return {
        places: hitPlaces.map(function (p) { return p.it; }), rows: hits.map(function (h) { return h.r.it; }),
        exact: same.length === 1 ? same[0].it : hitPlaces.length + hits.length === 1 ? (hitPlaces[0] || hits[0].r).it : null
      };
    };
  }
  return { maker: maker };
})();

(function () {
  'use strict';
  var S = window.Shidan, $ = S.$, esc = S.esc;
  var SHOWN = 8; // 下拉里最多列几条
  var ready = null;
  function load() { return ready || (ready = S.getData().then(ShidanSearch.maker, function (e) { ready = null; throw e; })); }
  function urlOf(it) { return it.id ? S.url(it) : S.BASE + it.u; }
  function allUrl(q) { return S.BASE + 'search/#q=' + encodeURIComponent(q.trim()); }
  function placeHTML(p) { return '<b>' + esc(p.n) + '</b><span>城市 · ' + esc(p.s) + '</span>'; }

  function initBox(box) {
    var input = $('input', box), list = $('[data-results]', box);
    var page = document.querySelector('[data-search-page]'), live = page && page.contains(box); // 结果页自己的搜索框：直接改下面的列表，不出下拉
    var active = -1, seq = 0;

    function close() { list.hidden = true; list.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); active = -1; }
    function open(html) { list.innerHTML = html; list.hidden = false; input.setAttribute('aria-expanded', 'true'); active = -1; }
    function suggest() {
      var q = input.value, n = ++seq;
      if (live) { page.dispatchEvent(new CustomEvent('query', { detail: q })); return; }
      if (!q.trim()) { close(); return; }
      load().then(function (find) {
        if (n !== seq) return;
        var got = find(q), total = got.places.length + got.rows.length;
        var html = got.places.map(function (p) { return [urlOf(p), placeHTML(p)]; }).concat(got.rows.slice(0, SHOWN).map(function (r) {
          return [urlOf(r), '<b>' + esc(r.n) + '</b><span>' + esc(S.meta(r)) + '</span>' + (r.t ? '<span>' + esc(r.t.map(function (t) { return t.x; }).join('\u3000')) + '</span>' : '')];
        })).slice(0, SHOWN);
        if (total > html.length) html.push([allUrl(q), '<b class="all">查看全部 ' + total + ' 个结果</b>']);
        open(html.length ? html.map(function (x, i) {
          return '<li role="option" id="' + list.id + '-' + i + '"><a href="' + esc(x[0]) + '" tabindex="-1">' + x[1] + '</a></li>';
        }).join('') : '<li class="none">没有找到“' + esc(q) + '”。可以换个写法，或试试拼音、英文名。</li>');
      }, function () { if (n === seq) open('<li class="none">搜索暂时不可用，请稍后再试。</li>'); });
    }
    function move(step) {
      var links = S.$$('a', list);
      if (!links.length) return;
      active = (active + step + links.length + (active < 0 && step < 0 ? 1 : 0)) % links.length;
      links.forEach(function (a, i) { a.setAttribute('aria-selected', i === active ? 'true' : 'false'); });
      links[active].scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', links[active].parentNode.id);
    }
    /* 回车：选中了哪条就去哪条；没选就按框里现在的字找，正好一家同名的直接打开，否则看全部结果 */
    function submit() {
      var q = input.value, picked = S.$$('a', list)[active];
      if (picked) { location.href = picked.href; return; }
      if (live) { input.blur(); return; }
      if (!q.trim()) return;
      load().then(function (find) {
        var one = find(q).exact;
        close();
        location.href = one ? urlOf(one) : allUrl(q);
      }, function () { open('<li class="none">搜索暂时不可用，请稍后再试。</li>'); });
    }

    input.addEventListener('focus', function () { load().catch(function () {}); if (!live && input.value) suggest(); });
    input.addEventListener('input', function (e) { if (!e.isComposing) suggest(); });
    input.addEventListener('compositionend', suggest);
    input.addEventListener('keydown', function (e) {
      if (e.isComposing || e.keyCode === 229) return; // 输入法正在选字，方向键和回车归输入法
      if (e.key === 'ArrowDown') { move(1); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { move(-1); e.preventDefault(); }
      else if (e.key === 'Enter') { submit(); e.preventDefault(); }
      else if (e.key === 'Escape') { close(); input.blur(); }
    });
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) close(); });
  }

  /* ---------- 全部结果页 ---------- */
  function initPage(page) {
    var input = $('[data-search] input', page), list = $('[data-found]', page), sum = $('[data-found-n]', page);
    function draw(q) {
      if (!q.trim()) { list.innerHTML = ''; sum.textContent = ''; return; }
      load().then(function (find) {
        if (input.value !== q) return;
        var got = find(q);
        sum.textContent = got.rows.length ? got.rows.length + ' 家餐厅' : got.places.length ? '' : '没有找到“' + q + '”。可以换个写法，或试试拼音、英文名。';
        list.innerHTML = got.places.map(function (p) { return '<a class="row place" href="' + esc(urlOf(p)) + '"><span class="row-b">' + placeHTML(p) + '</span>' + S.CHEV + '</a>'; }).join('') +
          got.rows.map(function (r) { return S.rowHTML(r); }).join('');
        S.paintHours(list);
        S.restoreScroll();
      }, function () { sum.textContent = '搜索暂时不可用，请稍后再试。'; });
    }
    function fromHash() { input.value = new URLSearchParams(location.hash.slice(1)).get('q') || ''; draw(input.value); }
    page.addEventListener('query', function (e) {
      S.setHash(e.detail.trim() ? 'q=' + encodeURIComponent(e.detail.trim()) : '');
      draw(e.detail);
    });
    window.addEventListener('hashchange', fromHash);
    fromHash();
  }

  S.$$('[data-search]').forEach(initBox);
  var page = document.querySelector('[data-search-page]');
  if (page) initPage(page);
})();
