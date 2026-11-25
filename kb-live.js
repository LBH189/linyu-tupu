/* 知识库实时同步：站点是纯静态的，所以"实时"用版本戳轮询来实现——
   页面上那份 SPECIES 先当离线兜底，随后每 15 秒问一次 assets/kb/kb.version.json；
   版本号变了就拉 kb.json，把内容就地写回 SPECIES，重铺筛选器、重画卡片，
   整个过程不刷新页面、不动滚动位置。

   后端那半截在 _work/kb_export.js：改 data.js → 重导 kb.json + 版本戳（--watch 可常驻监听）。 */
(function () {
  var POLL = 15000;                 /* 轮询间隔 */
  var BASE = 'assets/kb/';
  var applied = null;               /* 当前页面用的版本号 */
  var timer = null, busy = false, offline = false;

  function el() { return document.getElementById('kbSync'); }

  function paint(text, state) {
    var n = el(); if (!n) return;
    n.textContent = text;
    n.className = 'kb-sync' + (state ? ' ' + state : '');
  }

  function hhmm(d) {
    d = d ? new Date(d) : new Date();
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'kb-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('on'); });
    setTimeout(function () {
      t.classList.remove('on');
      setTimeout(function () { t.remove(); }, 320);
    }, 2600);
  }

  function getJSON(url) {
    return fetch(url + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  /* 只就地改字段：详情弹窗、收藏、地图那边拿着的还是同一批对象引用 */
  function merge(items) {
    var byId = {}, touched = 0, added = 0, i;
    for (i = 0; i < SPECIES.length; i++) byId[SPECIES[i].id] = SPECIES[i];
    for (i = 0; i < items.length; i++) {
      var it = items[i], old = byId[it.id];
      if (!old) { SPECIES.push(it); added++; touched++; continue; }
      if (JSON.stringify(old) === JSON.stringify(it)) continue;
      Object.keys(old).forEach(function (k) { if (k in it === false) delete old[k]; });
      Object.keys(it).forEach(function (k) { old[k] = it[k]; });
      touched++;
    }
    return { touched: touched, added: added };
  }

  function poll() {
    if (busy || document.hidden) return;
    busy = true;
    getJSON(BASE + 'kb.version.json').then(function (meta) {
      offline = false;
      if (!meta || !meta.v) throw new Error('bad version');
      if (applied === null) {          /* 首轮：只记版本，页面已用内嵌数据渲染过 */
        applied = meta.v;
        paint('自动同步 · ' + hhmm(meta.t) + ' 已是最新（' + meta.n + ' 条）', 'live');
        busy = false; return;
      }
      if (meta.v === applied) { busy = false; return; }
      return getJSON(BASE + 'kb.json').then(function (data) {
        var res = merge((data && data.items) || []);
        applied = meta.v;
        var hook = window.kbAfterSync ? window.kbAfterSync(res.touched, res.added) : null;
        paint('刚刚更新 · ' + hhmm(meta.t) + (res.added ? ' 新增 ' + res.added + ' 条' : ' 修订 ' + res.touched + ' 条'), 'live');
        if (res.touched) toast('知识库已更新 · ' + (res.added ? '新增 ' + res.added + ' 条' : '修订 ' + res.touched + ' 条'));
        busy = false;
      });
    }).catch(function () {
      offline = true;
      paint('离线 · 正在用内置数据', 'off');
      busy = false;
    });
  }

  function start() {
    /* 首轮稍等，让 startApp 先把内嵌数据画出来 */
    setTimeout(poll, 1200);
    timer = setInterval(poll, POLL);
    window.addEventListener('focus', poll);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
    window.addEventListener('online', poll);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') start();
  else document.addEventListener('DOMContentLoaded', start);
})();
