/* 营业状态：由紧凑的每周时段（shidan/hours.py 的 hours_code）算出“营业中 / 休息中”和今天有没有午市、晚市。
   只做计算，按北京时间，不受访客所在时区影响（tests/test_hours_js.py）。 */
var ShidanHours = (function () {
  'use strict';

  var DAY = 1440, WEEK = '一二三四五六日';
  var MEALS = { lunch: [11 * 60, 14 * 60], dinner: [17 * 60, 21 * 60] };
  var ENOUGH = 60; // 和饭点至少重叠一小时，才算有这一市

  function minutes(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(2)); }
  /* 七天各一项：null 是来源没写，[] 是休息，否则是 [[开始, 结束], …]，过零点的结束时间大于 1440 */
  function parse(code) {
    if (!code) return null;
    var days = code.split('|').map(function (d) {
      if (d === '?') return null;
      return d === '-' ? [] : d.split(',').map(function (s) {
        var a = minutes(s.slice(0, 4)), b = minutes(s.slice(5));
        return [a, b <= a ? b + DAY : b];
      });
    });
    return days.length === 7 ? days : [0, 1, 2, 3, 4, 5, 6].map(function () { return days[0]; });
  }
  function china(date) {
    var d = new Date(date.getTime() + 8 * 3600000);
    return { day: (d.getUTCDay() + 6) % 7, min: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  function clock(m) { m %= DAY; return (m < 600 ? '0' : '') + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + m % 60; }

  /* → { open: true / false / null（不明）, text: 列表用的短句, next: 餐厅页用的补充 } */
  function status(code, date) {
    var days = parse(code), now = china(date || new Date());
    var unknown = { open: null, text: '时间请致电确认', next: '' };
    if (!days) return unknown;
    var today = days[now.day], last = days[(now.day + 6) % 7];
    var slot = (last || []).map(function (s) { return [s[0] - DAY, s[1] - DAY]; }).concat(today || []).filter(function (s) {
      return s[0] <= now.min && now.min < s[1];
    })[0];
    if (slot) return { open: true, text: '营业中', next: slot[1] - slot[0] >= DAY ? '全天' : '到 ' + clock(slot[1]) };
    if (!today) return unknown;
    for (var i = 0; i < 7; i++) {
      var d = (now.day + i) % 7;
      if (!days[d]) break; // 那天来源没写，不往后猜
      var s = days[d].filter(function (x) { return i || x[0] > now.min; })[0];
      if (s) return { open: false, text: '休息中', next: (i ? i === 1 ? '明天 ' : '周' + WEEK[d] + ' ' : '') + clock(s[0]) + ' 开门' };
    }
    return { open: false, text: '休息中', next: '' };
  }

  /* 筛选：now 现在营业，lunch 今天午市，dinner 今天晚市 */
  function match(code, want, date) {
    if (want === 'now') return status(code, date).open === true;
    var days = parse(code), meal = MEALS[want];
    var today = days && days[china(date || new Date()).day];
    return !!today && today.some(function (s) { return Math.min(s[1], meal[1]) - Math.max(s[0], meal[0]) >= ENOUGH; });
  }

  return { status: status, match: match };
})();
