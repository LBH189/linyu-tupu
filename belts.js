(function(){
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function typeOf(k){return (window.FOREST_TYPES||{})[k]||null;}
  function beltOf(id){return (window.FOREST_BELTS||[]).find(function(b){return b.id===id;});}
  function provinceOf(code){return (window.FOREST_PROV||{})[String(code).slice(0,2)+'0000']||null;}
  function legendHTML(){
    return '<p class="elev-title">森林类型 · 省级主导 <span>FOREST TYPE</span></p><ul class="ft-list">'+
      Object.keys(FOREST_TYPES).map(function(k){var t=FOREST_TYPES[k];return '<li><button type="button" data-belt="'+esc(t.belt)+'"><i style="background:'+esc(t.color)+'"></i><span>'+esc(t.short||t.zh)+'</span></button></li>';}).join('')+
      '</ul><p class="ft-note">按省级主导类型着色，不是精确林带边界。大兴安岭、滇南等省内类型见林带卡片；市县沿用所属省参考。</p>';
  }
  function select(id){
    document.querySelectorAll('#beltStrip [data-belt],#forestLegend [data-belt]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.belt===id));});
  }
  function mount(onSelect){
    var box=document.getElementById('forestLegend'),strip=document.getElementById('beltStrip');
    box.innerHTML=legendHTML();
    strip.innerHTML=FOREST_BELTS.map(function(b){return '<button type="button" class="bs-seg btn ghost" data-belt="'+esc(b.id)+'" aria-pressed="false" aria-controls="drawer" style="--c:'+esc(b.color)+'"><span>'+esc(b.short)+'</span></button>';}).join('');
    [box,strip].forEach(function(el){el.addEventListener('click',function(e){var b=e.target.closest('[data-belt]');if(b)onSelect(b.dataset.belt);});});
  }
  function provBlock(code){
    var p=provinceOf(code),t=p&&typeOf(p.t);if(!t)return '';
    var local=String(code).slice(2)!=='0000';
    return '<div class="prov-forest"><div class="pf-head"><i class="pf-dot" style="background:'+esc(t.color)+'"></i><div><b>'+esc(t.zh)+'</b><small>'+esc(t.en)+'</small></div></div>'+
      (local?'<p class="pf-line">所属省域参考 · 不代表本市县全部林分</p>':'')+
      '<p class="pf-line">'+esc(t.line)+'</p><dl class="pf-dl"><div><dt>常见优势种</dt><dd>'+esc(p.dom)+'</dd></div><div><dt>代表树种</dt><dd>'+esc(p.rep)+'</dd></div><div><dt>本省情形</dt><dd>'+esc(p.note)+'</dd></div></dl>'+
      '<button type="button" class="btn ghost sm" data-open-belt="'+esc(t.belt)+'">查看所属林带</button>'+
      '<p class="pf-src">依《中国植被》(1980) 植被区划与 1:100 万中国植被图整理；优势种为常见成分，具体林分以现地调查为准。</p></div>';
  }
  function chips(arr,cls){return arr.map(function(t){return '<span class="belt-chip '+(cls||'')+'">'+esc(t)+'</span>';}).join('');}
  function card(id){
    var b=beltOf(id);if(!b)return '';
    return '<article class="belt-card" data-belt-card="'+esc(b.id)+'" style="--c:'+esc(b.color)+'"><header class="belt-head"><div><h3>'+esc(b.name)+'</h3><p class="belt-en">'+esc(b.en)+'</p></div></header>'+
      '<dl class="belt-meta"><div><dt>分布范围</dt><dd>'+esc(b.range)+'</dd></div><div><dt>气候</dt><dd>'+esc(b.climate)+'</dd></div><div><dt>植被型</dt><dd>'+esc(b.types.map(function(k){return typeOf(k).zh;}).join('、'))+'</dd></div></dl>'+
      '<div class="belt-species"><p class="bs-t">常见优势种</p><div class="bs-chips">'+chips(b.dom,'on')+'</div><p class="bs-t">代表树种</p><div class="bs-chips">'+chips(b.rep)+'</div></div><p class="belt-note">'+esc(b.note)+'</p><p class="belt-key"><b>这一带最要紧的是什么</b><br>'+esc(b.key)+'</p>'+
      '<div class="belt-provinces"><p class="bs-t">到地图查看涉及省域 · 非全省均属此带</p>'+b.provinces.map(function(p){return '<button type="button" class="belt-province btn ghost sm" data-belt-province="'+esc(p[0])+'">'+esc(p[1])+' ↗</button>';}).join('')+'</div>'+
      '<p class="pf-src">依《中国植被》(1980) 植被区划与 1:100 万中国植被图整理；气候为区域概况，优势种为常见成分，具体林分以现地调查为准。<a href="https://www.plantplus.cn/doi/10.12282/plantdata.0155" target="_blank" rel="noopener">植被图来源 ↗</a></p></article>';
  }
  window.FOREST_UI={mount:mount,select:select,provBlock:provBlock,card:card,beltOf:beltOf,provinceOf:provinceOf};
})();
