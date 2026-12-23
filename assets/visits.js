/* 我的美食档案：打卡记录的整理、统计、备份。只做计算，不碰页面和浏览器存储，方便单独测试（tests/test_visits.py）。
   一条打卡记录：{ id: 餐厅编号, d: 'YYYY-MM-DD'（不记得就是空）, r: 0–5 星（0 是没评） }。一家店一条。 */
var ShidanVisits = (function () {
  'use strict';

  var ID = /^[a-z0-9][a-z0-9-]*$/;
  var GUIDES = [
    { f: 'michelin-star', n: '米其林星级' },
    { f: 'blackpearl', n: '黑珍珠' },
    { f: 'w50b', n: '世界50佳' },
    { f: 'a50b', n: '亚洲50佳' }
  ];
  var TOP_CUISINES = 4; // 菜系偏好最多列几种，其余并进“其他”

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function day(date) { return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }

  function validDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m || Number(m[1]) < 1900) return false;
    var t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return t.getMonth() === Number(m[2]) - 1 && t.getDate() === Number(m[3]);
  }
  function monthText(d) { return d ? Number(d.slice(0, 4)) + '年' + Number(d.slice(5, 7)) + '月' : '日期未填'; }
  function dayText(d) { return d ? monthText(d) + Number(d.slice(8, 10)) + '日' : '日期未填'; }

  function realId(id, aliases) {
    return aliases && Object.prototype.hasOwnProperty.call(aliases, id) ? aliases[id] : id;
  }

  /* 整理成规范的记录：旧格式只有编号，也认；格式不对的丢掉；同一家店只留一条，缺的日期和评分互相补 */
  function clean(list, aliases) {
    var out = [], at = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var v = typeof x === 'string' ? { id: x } : x;
      if (!v || typeof v.id !== 'string' || !ID.test(v.id)) return;
      var id = realId(v.id, aliases);
      var rec = { id: id, d: validDate(v.d) ? v.d : '', r: v.r >= 1 && v.r <= 5 ? Math.round(v.r) : 0 };
      if (Object.prototype.hasOwnProperty.call(at, id)) {
        var old = out[at[id]];
        if (!old.d) old.d = rec.d;
        if (!old.r) old.r = rec.r;
        return;
      }
      at[id] = out.length;
      out.push(rec);
    });
    return out;
  }
  function cleanIds(list, aliases) { return clean(list, aliases).map(function (v) { return v.id; }); }

  /* 最近的在前；没填日期的排在最后；同一天的按打卡先后 */
  function recent(visits) {
    return visits.map(function (v, i) { return { v: v, i: i }; }).sort(function (a, b) {
      return a.v.d === b.v.d ? a.i - b.i : a.v.d < b.v.d ? 1 : -1;
    }).map(function (x) { return x.v; });
  }

  function tally(items, keyOf) {
    var n = {}, order = [];
    items.forEach(function (x) {
      var k = keyOf(x);
      if (!k) return;
      if (!Object.prototype.hasOwnProperty.call(n, k)) { n[k] = 0; order.push(k); }
      n[k]++;
    });
    return order.map(function (k, i) { return { k: k, n: n[k], i: i }; }).sort(function (a, b) { return b.n - a.n || a.i - b.i; });
  }
  function isCurrent(r) { return !!(r.t && r.t.length); }

  /* 菜系偏好：最多四种加“其他”，各项相加正好是打卡总数。没标菜系的店也算进“其他” */
  function cuisines(rows) {
    var named = tally(rows, function (r) { return r.cu; });
    var blank = rows.length - named.reduce(function (s, x) { return s + x.n; }, 0);
    var keep = blank || named.length > TOP_CUISINES + 1 ? TOP_CUISINES : named.length;
    var out = named.slice(0, keep).map(function (x) { return { n: x.k, count: x.n }; });
    var rest = named.slice(keep).reduce(function (s, x) { return s + x.n; }, 0) + blank;
    if (rest) out.push({ n: '其他', count: rest });
    return out;
  }

  /* 主页要用的全部数字。byId：餐厅编号 → restaurants.json 里的一行；已经不在网站上的店不计 */
  function stats(visits, byId) {
    var known = recent(visits.filter(function (v) { return byId[v.id]; }));
    var rows = known.map(function (v) { return byId[v.id]; });
    var cities = {};
    rows.forEach(function (r) {
      var c = cities[r.ci] || (cities[r.ci] = { id: r.ci, n: r.c, now: 0, old: 0 });
      if (isCurrent(r)) c.now++; else c.old++; // 进度只算现在还在榜的，才能和城市总数相除
    });
    return {
      visits: known,
      total: known.length,
      cities: Object.keys(cities).map(function (k) { return cities[k]; }).sort(function (a, b) { return b.now - a.now || b.old - a.old; }),
      guides: GUIDES.map(function (g) {
        return { f: g.f, n: g.n, count: rows.filter(function (r) { return (r.f || []).indexOf(g.f) !== -1; }).length };
      }),
      cuisines: cuisines(rows)
    };
  }

  /* 有哪几年的记录，新的在前 */
  function years(visits) {
    var seen = {};
    visits.forEach(function (v) { if (v.d) seen[v.d.slice(0, 4)] = 1; });
    return Object.keys(seen).sort().reverse();
  }

  /* 并列时都写上，太多就写前三个 */
  function leaders(list) {
    var top = list.filter(function (x) { return x.n === list[0].n; });
    return { names: top.slice(0, 3).map(function (x) { return x.k; }), more: Math.max(0, top.length - 3), n: list.length ? list[0].n : 0 };
  }

  function report(visits, byId, year) {
    var dated = visits.filter(function (v) { return v.d && v.d.slice(0, 4) === String(year); });
    var s = stats(dated, byId);
    var months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    s.visits.forEach(function (v) { months[Number(v.d.slice(5, 7)) - 1]++; });
    var rows = s.visits.map(function (v) { return { v: v, r: byId[v.id] }; });
    var rated = rows.filter(function (x) { return x.v.r; });
    var best = rated.reduce(function (m, x) { return Math.max(m, x.v.r); }, 0);
    var dear = rows.filter(function (x) { return x.r.cents; }).sort(function (a, b) { return b.r.cents - a.r.cents; })[0];
    return {
      year: String(year), total: s.total, cities: s.cities, guides: s.guides, months: months,
      kinds: tally(rows, function (x) { return x.r.cu; }).length,
      topCity: s.total ? leaders(tally(rows, function (x) { return x.r.c; })) : null,
      topCuisine: tally(rows, function (x) { return x.r.cu; }).length ? leaders(tally(rows, function (x) { return x.r.cu; })) : null,
      best: best ? { r: best, rows: rated.filter(function (x) { return x.v.r === best; }).map(function (x) { return x.r; }) } : null,
      dear: dear ? dear.r : null,
      first: rows.length ? rows[rows.length - 1] : null,
      last: rows.length ? rows[0] : null
    };
  }

  /* ---------- 备份 ---------- */
  function backup(visits, saved, today) {
    return JSON.stringify({ app: 'shidan', version: 1, exported: today, visits: visits, saved: saved }, null, 1);
  }
  function parseBackup(text, aliases) {
    var x;
    try { x = JSON.parse(String(text).replace(/^\uFEFF/, '').trim()); } catch (e) { return null; }
    if (!x || x.app !== 'shidan' || !Array.isArray(x.visits) || !Array.isArray(x.saved)) return null;
    return { exported: validDate(x.exported) ? x.exported : '', visits: clean(x.visits, aliases), saved: cleanIds(x.saved, aliases) };
  }
  /* 合并：现有的一条不删、不改，只补上没有的店和空着的日期、评分 */
  function merge(mine, theirs) {
    var had = {}, before = {};
    mine.visits.forEach(function (v) { had[v.id] = v; });
    mine.saved.forEach(function (id) { before[id] = 1; });
    var visits = clean(mine.visits.concat(theirs.visits));
    return {
      visits: visits,
      saved: cleanIds(mine.saved.concat(theirs.saved)),
      addedVisits: visits.filter(function (v) { return !had[v.id]; }).length,
      filled: visits.filter(function (v) { return had[v.id] && (had[v.id].d !== v.d || had[v.id].r !== v.r); }).length,
      addedSaved: theirs.saved.filter(function (id) { return !before[id]; }).length
    };
  }

  function csvCell(s) { s = String(s == null ? '' : s); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  /* 表格：打卡在前，心愿在后。开头的 BOM 让 Excel 认出中文 */
  function csv(visits, saved, byId, urlOf) {
    var lines = [['类型', '餐厅', '城市', '菜系', '打卡日期', '评分', '现行荣誉', '参考人均', '网址']];
    function add(kind, id, d, r) {
      var x = byId[id];
      if (!x) return;
      lines.push([kind, x.n, x.c, x.cu || '', d, r || '', (x.t || []).map(function (t) { return t.x; }).join('；'),
        x.cents ? (x.cents / 100).toFixed(0) : '', urlOf(x)]);
    }
    recent(visits).forEach(function (v) { add('已打卡', v.id, v.d, v.r); });
    saved.forEach(function (id) { add('想去', id, '', ''); });
    return '\uFEFF' + lines.map(function (l) { return l.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  return {
    GUIDES: GUIDES, ID: ID, day: day, validDate: validDate, monthText: monthText, dayText: dayText, clean: clean, cleanIds: cleanIds,
    recent: recent, stats: stats, years: years, report: report, backup: backup, parseBackup: parseBackup, merge: merge, csv: csv
  };
})();
