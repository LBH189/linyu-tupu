/* 名录 · 2026 官方索引（索引卡 / 详情卡双态）
 * 数据：assets/cat2026.js（window.CATALOG2026，抓取自物种2000中国节点）
 *       保护级别：《国家重点保护野生植物名录》2021（iPlant 野保平台逐条核对）
 * 本站不存图、不转述形态：索引卡只给名录字段 + 官方入口；精选种才进站内详情卡。
 */
(function(){
  var C = window.CATALOG2026;
  if(!C) return;
  var $ = function(s){ return document.querySelector(s); };
  var CAT = $('#kb');
  if(!CAT) return;

  var rows = C.rows, fams = C.fam, gens = C.gen;
  var famL = C.famL || [], famT = C.famT || [], genN = C.genN || [];
  var prot = C.prot || {};
  var PAGE = 80;
  var TYPE = {g:'裸子植物', a:'被子植物', f:'蕨类与石松类'};
  var state = { q:'', fam:-1, type:'', prot:'', sort:'latin', shown:PAGE };

  function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function num(n){ return n.toLocaleString('en-US'); }
  function famOf(r){ return fams[r[2]] || ''; }
  function famLOf(r){ return famL[r[2]] || ''; }
  function genOf(r){ return gens[r[3]] || ''; }
  function genCNOf(r){ return genN[r[3]] || ''; }
  function typeOf(r){ return famT[r[2]] || ''; }
  function protOf(r){ return prot[r[4]] || 0; }

  // 站内精选种（60 种）索引：中文名 / 学名 → 条目
  var CUR = {};
  (window.SPECIES || []).forEach(function(sp){
    if(!sp || !sp.cc || sp.cc.indexOf('156') < 0) return;
    if(sp.cn) CUR['cn:' + sp.cn] = sp;
    if(sp.latin) CUR['la:' + String(sp.latin).toLowerCase()] = sp;
  });
  function curatedOf(r){ return CUR['la:' + r[1].toLowerCase()] || CUR['cn:' + (r[0] || '')] || null; }

  // 科下拉
  var famOpts = fams.map(function(name,i){ return [name,i,C.famN[i]||0]; })
    .sort(function(a,b){ return a[0].localeCompare(b[0],'zh'); });
  if($('#catFam')){
    $('#catFam').innerHTML = '<option value="-1">全部科（'+fams.length+'）</option>' +
      famOpts.map(function(f){ return '<option value="'+f[1]+'">'+esc(f[0])+' · '+num(f[2])+' 种</option>'; }).join('');
  }
  // 保护下拉：只列实际有编号的级别
  var p1 = 0, p2 = 0;
  for (var k in prot){ if(prot[k] === 1) p1++; else if(prot[k] === 2) p2++; }
  if($('#catProt')){
    $('#catProt').innerHTML = '<option value="">全部保护级别</option>' +
      '<option value="1">国家一级 · '+num(p1)+' 种</option>' +
      '<option value="2">国家二级 · '+num(p2)+' 种</option>';
  }
  var typeN = {g:0, a:0, f:0};
  rows.forEach(function(r){ var t = famT[r[2]]; if(typeN[t] != null) typeN[t]++; });
  var typeFamN = {g:0, a:0, f:0};
  famT.forEach(function(t){ if(typeFamN[t] != null) typeFamN[t]++; });
  if($('#catType')){
    $('#catType').innerHTML = '<option value="">全部类群（'+num(C.total)+' 种）</option>' +
      ['g','a','f'].map(function(t){
        return '<option value="'+t+'">'+TYPE[t]+' · '+num(typeN[t])+' 种 / '+num(typeFamN[t])+' 科</option>';
      }).join('');
  }
  if($('#catTotalInline')) $('#catTotalInline').textContent = num(C.total);
  if($('#modeCatN')) $('#modeCatN').textContent = num(C.total) + ' 种 · 2026 版接受名 · 逐条可核';
  if($('#catSync')) $('#catSync').textContent = '版本 '+C.ver+' · 名录审核 '+C.rev+' · 抓取 '+C.got+' · 保护种 '+num(C.protN || Object.keys(prot).length);

  rows.forEach(function(r){ r._z = ((r[0]||'') + ' ' + (r[1]||'').toLowerCase()).toLowerCase(); });

  function matches(r, q){
    if(!q) return true;
    if(r._q == null) r._q = (r[0] + ' ' + r[1] + ' ' + famOf(r) + ' ' + genOf(r) + ' ' + genCNOf(r)).toLowerCase();
    return r._q.indexOf(q) >= 0;
  }

  var current = [];
  function rebuild(){
    var q = state.q.trim().toLowerCase();
    current = rows.filter(function(r){
      if(state.fam >= 0 && r[2] !== state.fam) return false;
      if(state.type && typeOf(r) !== state.type) return false;
      if(state.prot && String(protOf(r)) !== state.prot) return false;
      return matches(r, q);
    });
    if(state.sort === 'fam'){
      current.sort(function(a,b){ return (a[2]-b[2]) || a[1].localeCompare(b[1]); });
    } else if(state.sort === 'zh'){
      current.sort(function(a,b){ return (a[0]||'').localeCompare(b[0]||'','zh') || a[1].localeCompare(b[1]); });
    } else if(state.sort === 'prot'){
      current.sort(function(a,b){ return (protOf(b) - protOf(a)) || a[1].localeCompare(b[1]); });
    }
    state.shown = PAGE;
    render();
  }

  function rowHTML(r){
    var zh = r[0] || '（名录未拟中文名）';
    var lv = protOf(r), t = typeOf(r);
    var cur = curatedOf(r);
    var tags = '';
    if(lv) tags += '<span class="ct-tag p'+lv+'">'+(lv===1?'国家一级':'国家二级')+'</span>';
    if(t) tags += '<span class="ct-tag t">'+TYPE[t]+'</span>';
    if(cur) tags += '<span class="ct-tag cur">站内精选</span>';
    return '<article class="cat-row" role="button" tabindex="0" data-code="'+esc(r[4])+'">'+
      '<div class="ct-main"><h3>'+esc(zh)+' <i>'+esc(r[1])+'</i></h3>'+
      '<p class="ct-tax">'+esc(famOf(r))+(famLOf(r)?' <i>'+esc(famLOf(r))+'</i>':'')+' · '+esc(genOf(r))+(genCNOf(r)?'（'+esc(genCNOf(r))+'）':'')+' · 接受名</p></div>'+
      '<div class="ct-side">'+tags+'<span class="ct-open">索引卡 ↗</span></div>'+
      '</article>';
  }

  function render(){
    var list = $('#catList'); if(!list) return;
    if(!current.length){ list.innerHTML = '<p class="cat-empty">没有命中的名录条目。试试只输入学名的前几个字母，或把科 / 类群 / 保护级别筛选切回“全部”。</p>'; }
    else list.innerHTML = current.slice(0, state.shown).map(rowHTML).join('');
    if($('#catCount')){
      $('#catCount').textContent = '命中 '+num(current.length)+' 条 · 全库 '+num(C.total)+' 种 · '+num(fams.length)+' 科 / '+num(gens.length)+' 属 · 保护种 '+num(C.protN || Object.keys(prot).length);
    }
    var more = $('#catMore');
    if(more){
      var left = current.length - state.shown;
      more.hidden = left <= 0;
      more.textContent = '加载更多（还有 '+num(Math.max(0,left))+' 条）';
    }
  }

  /* ---------- 索引卡 ---------- */
  var card = $('#catIndex'), focusBack = null;
  function linkList(r){
    var zh = r[0] || '', la = r[1] || '', code = r[4] || '';
    var cn = encodeURIComponent(zh), ln = encodeURIComponent(la);
    var a = [];
    if(code) a.push(['名录详情','物种2000 · 编号 '+code,'http://www.sp2000.org.cn/species/show_species_details/'+code]);
    if(zh) a.push(['植物智','名称、分布与形态','https://www.iplant.cn/info/'+cn]);
    if(zh) a.push(['PPBC 图像','实拍影像（本站不存图）','https://ppbc.iplant.cn/list21?keyword='+cn]);
    a.push(['CVH 标本','腊叶标本记录','https://www.cvh.ac.cn/spms/list.php?taxonName='+ln]);
    if(zh) a.push(['FRPS 志书','志书原文','https://www.iplant.cn/info/'+cn+'?t=f']);
    return a;
  }

  function openCard(r){
    if(!card) return;
    focusBack = document.activeElement;
    var zh = r[0] || '（名录未拟中文名）', lv = protOf(r), t = typeOf(r), cur = curatedOf(r);
    var tags = '';
    tags += lv ? '<span class="badge p'+lv+'">'+(lv===1?'国家一级保护':'国家二级保护')+'</span>'
               : '<span class="badge">2021 名录未见匹配条目</span>';
    if(t) tags += '<span class="badge">'+TYPE[t]+'</span>';
    tags += '<span class="badge blue">2026 名录 · 接受名</span>';

    var links = linkList(r).map(function(x){
      return '<a class="cat-lk" href="'+x[2]+'" target="_blank" rel="noopener"><b>'+esc(x[0])+'</b><small>'+esc(x[1])+'</small></a>';
    }).join('');

    var act = cur
      ? '<button class="btn primary" id="catJump" type="button">看站内精选详情 →</button>'
      : '<p class="cat-only">本站对该种只做索引：不存图、不转述形态。形态、生境与用途请看植物智或志书原文。</p>';

    var note = lv
      ? '保护级别按《国家重点保护野生植物名录》（2021 年调整）核到种；名录中的“属（所有种）”条目已逐种展开。'
      : '《国家重点保护野生植物名录》（2021 年调整）中未匹配到该种（可能已并入异名，或本就未列入），本行不作保护级别断言，以官方名录为准。';

    $('#catIndexBody').innerHTML =
      '<p class="detail-fam">'+esc(famOf(r))+(famLOf(r)?' · '+esc(famLOf(r)):'')+'</p>'+
      '<h2 class="detail-name">'+esc(zh)+'</h2>'+
      '<p class="detail-latin">'+esc(r[1])+'</p>'+
      '<div class="detail-badges">'+tags+'</div>'+
      '<div class="cat-ph" aria-hidden="true"><span>INDEX</span><b>'+(t?TYPE[t]:'维管植物')+'</b><small>本站不存该种影像 · 实拍请走 PPBC</small></div>'+
      '<dl class="detail-stats">'+
        '<div><dt>科</dt><dd>'+esc(famOf(r))+(famLOf(r)?' <i>'+esc(famLOf(r))+'</i>':'')+'</dd></div>'+
        '<div><dt>属</dt><dd>'+esc(genOf(r))+(genCNOf(r)?'（'+esc(genCNOf(r))+'）':'')+'</dd></div>'+
        '<div><dt>类群</dt><dd>'+(t?TYPE[t]:'—')+'</dd></div>'+
        '<div><dt>保护级别</dt><dd>'+(lv?(lv===1?'国家一级':'国家二级'):'未匹配')+'</dd></div>'+
        '<div><dt>名录编号</dt><dd class="mono">'+esc(r[4])+'</dd></div>'+
        '<div><dt>名称状态</dt><dd>接受名</dd></div>'+
      '</dl>'+
      '<div class="cat-lks">'+links+'</div>'+
      '<p class="cat-prot-note">'+esc(note)+'</p>'+
      '<div class="detail-actions">'+act+'<button class="btn ghost" id="catCloseBtn" type="button">关闭</button></div>';

    card.hidden = false;
    var body = $('#catIndexBody'); if(body) body.scrollTop = 0;
    var cc = card.querySelector('.cat-card'); if(cc) cc.scrollTop = 0;
    document.body.classList.add('lock');
    var cb = $('#catCloseBtn'); if(cb) cb.onclick = closeCard;
    var jp = $('#catJump');
    if(jp && cur) jp.onclick = function(){
      closeCard();
      if(typeof window.openDetail === 'function') window.openDetail(cur, (window.SPECIES||[]).filter(function(s){ return s.cc && s.cc.indexOf('156') >= 0; }), jp);
    };
    var close = $('#catIndexClose'); if(close) close.focus();
  }
  function closeCard(){
    if(!card || card.hidden) return;
    card.hidden = true;
    document.body.classList.remove('lock');
    if(focusBack && focusBack.focus) focusBack.focus();
  }
  if($('#catIndexScrim')) $('#catIndexScrim').onclick = closeCard;
  if($('#catIndexClose')) $('#catIndexClose').onclick = closeCard;
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') closeCard(); });

  if($('#catList')){
    $('#catList').addEventListener('click', function(e){
      var row = e.target.closest ? e.target.closest('.cat-row') : null;
      if(!row) return;
      var code = row.getAttribute('data-code');
      var r = rows.find(function(x){ return x[4] === code; });
      if(r) openCard(r);
    });
    $('#catList').addEventListener('keydown', function(e){
      if(e.key !== 'Enter' && e.key !== ' ') return;
      var row = e.target.closest ? e.target.closest('.cat-row') : null;
      if(!row) return;
      e.preventDefault();
      var code = row.getAttribute('data-code');
      var r = rows.find(function(x){ return x[4] === code; });
      if(r) openCard(r);
    });
  }

  /* 融合节共用一个检索框（#kbSearch 由 app.js 驱动），这里只暴露查询入口 */
  window.catApplyQuery = function(q){ state.q = String(q == null ? '' : q); rebuild(); };
  if($('#catFam')) $('#catFam').addEventListener('change', function(){ state.fam = parseInt(this.value,10); rebuild(); });
  if($('#catType')) $('#catType').addEventListener('change', function(){ state.type = this.value; rebuild(); });
  if($('#catProt')) $('#catProt').addEventListener('change', function(){ state.prot = this.value; rebuild(); });
  if($('#catOrder')) $('#catOrder').addEventListener('change', function(){ state.sort = this.value; rebuild(); });
  if($('#catMore')) $('#catMore').addEventListener('click', function(){ state.shown += PAGE * 2; render(); });

  rebuild();
})();
