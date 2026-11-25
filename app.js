/* ============ 林语图谱 · 中国树木志 · 应用层 ============ */
(function(){
'use strict';
var $=function(s){return document.querySelector(s);};
var REDUCE=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
var MOBILE=function(){return matchMedia('(max-width:900px)').matches;};
var learned={};
function saveLearned(){try{localStorage.setItem(ACCOUNTS&&ACCOUNTS.cur?('flora-learned:'+ACCOUNTS.cur):'flora-learned',JSON.stringify(learned));}catch(e){}}
function isLearned(id){return !!learned[id];}
function lsGet(k,d){try{var v=localStorage.getItem(k);return v==null?d:JSON.parse(v);}catch(e){return d;}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}}
/* HTML 转义：任何进入 innerHTML 的用户输入都必须经过它 */
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

/* ---------- 覆盖面积数据层 ----------
   COVERAGE    区划 × 树种的真实分布与覆盖面积估算（iPlant 植物智物种县级分布 + 标本/图库记录）
   AREA        公开文献记载的覆盖面积（每条带出处链接、年份与原文引用）
   SPECIES_EXT 按各地覆盖面积补录的树种条目，形态/分布/用途取自《中国植物志》原文，
               图片来自 PPBC 外链，不占用本站图片空间 */
var COV=window.COVERAGE||null;
var EXT=window.SPECIES_EXT||{};
var AREA=window.AREA||{prov:{},city:{}};
var dataScripts={},coveragePending=null,catalogPending=null;
function loadDataScript(src){
  if(dataScripts[src])return dataScripts[src];
  dataScripts[src]=new Promise(function(resolve,reject){
    var script=document.createElement('script');script.src=src;
    script.onload=function(){resolve();};
    script.onerror=function(){script.remove();delete dataScripts[src];reject(new Error('加载失败：'+src));};
    document.head.appendChild(script);
  });
  return dataScripts[src];
}
function ensureCoverage(){
  if(coveragePending)return coveragePending;
  coveragePending=Promise.all([
    loadDataScript('assets/coverage.js?v=20261162'),
    loadDataScript('assets/species-ext.js?v=20261186'),
    loadDataScript('assets/area.js?v=20261162')
  ]).then(function(){
    COV=window.COVERAGE;EXT=window.SPECIES_EXT;AREA=window.AREA;
    _reg=null;
    window.kbAfterSync(0,0);
  }).catch(function(error){coveragePending=null;throw error;});
  return coveragePending;
}
function loadKnowledgeData(){
  kbActivated=true;renderKb();
  $('#kbDataStatus').textContent='正在按需加载完整树种与分布数据…';
  ensureCoverage().then(function(){$('#kbDataStatus').textContent='';}).catch(function(){
    var status=$('#kbDataStatus');status.textContent='完整数据加载失败，当前仅显示内置精选树种。';
    var retry=document.createElement('button');retry.type='button';retry.className='btn ghost sm';retry.textContent='重试';retry.onclick=loadKnowledgeData;status.appendChild(retry);
  });
}
function ensureCatalog(){
  if(catalogPending)return catalogPending;
  $('#catCount').textContent='正在按需加载 2026 全库名录…';
  $('#catMore').hidden=true;
  $('#kbPaneCat').setAttribute('aria-busy','true');
  catalogPending=loadDataScript('assets/cat2026.js?v=20261148').then(function(){
    return loadDataScript('catalog.js?v=20261186');
  }).then(function(){
    window.catApplyQuery(kbSearch.value);
    $('#kbPaneCat').removeAttribute('aria-busy');
  }).catch(function(){
    catalogPending=null;
    $('#kbPaneCat').removeAttribute('aria-busy');
    $('#catCount').textContent='名录加载失败，请检查网络后重试。';
    var retry=document.createElement('button');retry.type='button';retry.className='btn ghost sm';retry.textContent='重试加载名录';retry.onclick=ensureCatalog;$('#catCount').appendChild(retry);
  });
  return catalogPending;
}
var KIND_ZH={forest_area:'森林面积',stand_area:'有林地面积',planted_area:'营造（种植）面积',
  distribution_area:'分布（资源）面积',stock_volume:'蓄积量折算',other:'面积'};
function regNameOf(code){var m=COV&&COV.nm&&COV.nm[code];return m?m[0]:'';}
function regLevelOf(code){var m=COV&&COV.nm&&COV.nm[code];return m?m[1]:'';}
function provCodeOf(code){
  if(!COV||!COV.nm)return null;
  var m=COV.nm[code],cur=code;
  while(m&&m[1]!=='province'&&m[2]){cur=m[2];m=COV.nm[cur];}
  return m&&m[1]==='province'?cur:null;
}
/* 某树种在国内出现过的省级区划名 */
function provsOf(id){
  var out=[],seen={};
  if(!COV)return out;
  for(var code in COV.reg){
    var row=COV.reg[code];if(!row||!row[id])continue;
    var pc=provCodeOf(code);if(!pc||seen[pc])continue;seen[pc]=1;
    out.push(regNameOf(pc));
  }
  return out;
}
var _reg=null;
/* 树种总册：站内精选 60 种 + 按各地覆盖面积补录的树种 */
function registry(){
  if(_reg)return _reg;
  var list=SPECIES.slice(),seen={};
  list.forEach(function(s){seen[s.id]=1;});
  for(var k in EXT){
    var e=EXT[k];
    if(!e||seen[e.id])continue;
    if(!e.pv||!e.pv.length)e.pv=provsOf(e.id);
    list.push(e);seen[e.id]=1;
  }
  _reg=list;return _reg;
}
function spById(id){
  var r=registry();
  for(var i=0;i<r.length;i++)if(r[i].id===id)return r[i];
  return null;
}
/* 文献覆盖面积：城市/县按本地条目，省级回落到省级条目 */
function litFor(code,id){
  var m=COV&&COV.nm&&COV.nm[code];
  if(!m)return null;
  var name=m[0],list=null,scope='';
  if(AREA.city&&AREA.city[name]){list=AREA.city[name];scope='city';}
  if(!list&&AREA.city&&AREA.city[normProv(name)]){list=AREA.city[normProv(name)];scope='city';}
  if(!list){
    var pc=provCodeOf(code),pn=pc?normProv(regNameOf(pc)):'';
    if(AREA.prov&&pn&&AREA.prov[pn]){list=AREA.prov[pn];scope='province';}
  }
  if(!list)return null;
  for(var i=0;i<list.length;i++)if(list[i].id===id)return {item:list[i],scope:scope};
  return null;
}
/* 该区划内某树种的分布与面积信息 */
function covInfo(code,id){
  var row=COV&&COV.reg&&COV.reg[code];
  var e=row&&row[id];
  return {a:(e&&e.a)||0,c:(e&&e.c)||0,rec:(e&&e.r)||0,lit:litFor(code,id)};
}
/* 该域面积最大的林型／类群（文献口径为多树种合计，不能与单树种面积直接比） */
function groupTopFor(region,lvl){
  var out=[];
  if(lvl==='province'){
    var g=AREA&&AREA.groups&&AREA.groups[normProv(curProvName)];
    out=g||[];
  }else{
    var nm=regNameOf(String(region.a));
    var g2=AREA&&AREA.city&&AREA.city[nm];
    if(!g2&&lvl==='district'&&COV&&COV.nm&&COV.nm[String(region.a)]&&COV.nm[String(region.a)][2]){
      var pn=regNameOf(String(COV.nm[String(region.a)][2]));
      g2=AREA&&AREA.city&&AREA.city[pn];
    }
    out=(g2||[]).filter(function(i){return !i.id;});
  }
  return out.slice(0,3);
}
/* 排序：文献记载的覆盖面积优先，其次按分布面积估算
   分档：本级区划自身文献 > 本区划分布记录估算 > 省域（或别市）文献；
   省级视图中省域口径与本市口径同档，按卡片上显示的数值从大到小，
   保证「看到的数字」和「排出来的顺序」一致 */
function cmpCov(a,b,lvl){
  var tier=function(info){
    if(!info||!info.lit)return 2;
    if(lvl==='province')return 3;
    return info.lit.scope==='city'?3:1;
  };
  var ta=tier(a),tb=tier(b);
  if(ta!==tb)return tb-ta;
  if(ta===3){
    var d=(b.lit.item.wan||0)-(a.lit.item.wan||0);
    if(d)return d;
  }
  /* 县级：面积口径优先——有面积估算的树种排在只有标本/图库记录的树种之前，
     面积相同（多为本县满铺）时再比记录条数 */
  if(lvl==='district'){
    var ha=a.a>0?1:0,hb=b.a>0?1:0;
    if(ha!==hb)return hb-ha;
    if(ha)return (b.a-a.a)||(b.rec-a.rec)||(b.c-a.c);
    return (b.rec-a.rec)||(b.c-a.c);
  }
  return (b.a-a.a)||(b.c-a.c)||(b.rec-a.rec);
}

/* ---------- 声音 ----------
   环境风声整条下线（原来是一段 loop 的白噪声 + 带通 + LFO，一直嗡嗡响）；
   只留交互音效：点击、选择、切换，声音短、干净、音量低。 */
var Sound=(function(){
  var ac=null,master=null,muted=false;
  try{muted=localStorage.getItem('flora-muted')==='1';}catch(e){}
  function ensure(){
    if(ac)return;
    var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    ac=new AC();
    master=ac.createGain();master.gain.value=muted?0:0.34;master.connect(ac.destination);
  }
  function resume(){ensure();if(ac&&ac.state==='suspended')ac.resume();}
  /* 一个音符：正弦/三角波 + 极短延迟的自身副本，做出一点木质感，不刺耳 */
  function tone(f,dur,type,vol,delay,glide){
    if(!ac||muted)return;
    var t0=ac.currentTime+(delay||0);
    var o=ac.createOscillator(),g=ac.createGain(),lp=ac.createBiquadFilter();
    o.type=type||'sine';o.frequency.setValueAtTime(f,t0);
    if(glide)o.frequency.exponentialRampToValueAtTime(Math.max(40,glide),t0+dur);
    lp.type='lowpass';lp.frequency.value=2600;
    g.gain.setValueAtTime(0,t0);
    g.gain.linearRampToValueAtTime(vol||0.1,t0+0.008);
    g.gain.exponentialRampToValueAtTime(0.0008,t0+dur);
    o.connect(lp);lp.connect(g);g.connect(master);
    o.start(t0);o.stop(t0+dur+0.04);
  }
  /* 一点点噪声，只在"点"的起手上给个瞬态，比纯正弦更像真实的按键声 */
  function click2(vol){
    if(!ac||muted)return;
    var n=Math.floor(ac.sampleRate*0.012),buf=ac.createBuffer(1,n,ac.sampleRate),d=buf.getChannelData(0);
    for(var i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n);
    var src=ac.createBufferSource();src.buffer=buf;
    var hp=ac.createBiquadFilter();hp.type='highpass';hp.frequency.value=1400;
    var g=ac.createGain();g.gain.value=vol||0.05;
    src.connect(hp);hp.connect(g);g.connect(master);src.start();
  }
  return {
    resume:resume,
    /* 普通点击：木头"哒"一下，0.05 s */
    click:function(){resume();click2(0.045);tone(1046,0.045,'triangle',0.045,0,880);},
    /* 选中/确认：两音上行，短促但明确 */
    select:function(){resume();click2(0.04);tone(587,0.10,'triangle',0.09);tone(880,0.16,'sine',0.075,0.075);},
    /* 打开详情 / 面板：一声柔和的起音 + 泛音 */
    open:function(){resume();tone(440,0.16,'sine',0.09);tone(660,0.26,'sine',0.07,0.09);},
    good:function(){resume();tone(659,0.12,'triangle',0.09);tone(784,0.12,'triangle',0.085,0.08);tone(1046,0.26,'sine',0.075,0.16);},
    bad:function(){resume();tone(196,0.2,'triangle',0.07,0,146);},
    tick:function(){resume();tone(1244,0.035,'square',0.028);},
    plant:function(){resume();tone(392,0.14,'sine',0.09);tone(523,0.16,'sine',0.075,0.09);tone(784,0.28,'sine',0.06,0.18);},
    /* 施用道具：一滴水落下的下滑音 */
    drop:function(){resume();click2(0.03);tone(920,0.13,'sine',0.075,0,430);},
    /* 收藏：一颗小星星落袋 */
    star:function(){resume();tone(880,0.09,'triangle',0.07);tone(1174,0.1,'triangle',0.06,0.07);tone(1567,0.2,'sine',0.045,0.14);},
    isMuted:function(){return muted;},
    toggle:function(){muted=!muted;try{localStorage.setItem('flora-muted',muted?'1':'0');}catch(e){}
      if(master)master.gain.value=muted?0:0.34;if(!muted){resume();Sound.select();}return muted;}
  };
})();

/* ---------- 提示气泡 ---------- */
var toastTimer=null;
function toast(msg){var el=$('#toast');el.textContent=msg;el.classList.add('show');
  clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.classList.remove('show');},2600);}

/* ---------- 进度 ---------- */
/* ---------- 保护级别徽章 ---------- */
function protBadge(sp,small){
  if(!sp.prot)return '';
  var cls=sp.pc==='p1'?'p1':sp.pc==='p2'?'p2':'iucn';
  var txt=sp.prot.replace('（野生）','').replace('保护','');
  if(small)return '<span class="sp-prot '+cls+'">'+txt+'</span>';
  return '<span class="badge '+(cls==='p1'?'red':cls==='p2'?'gold':'blue')+'">'+sp.prot+'</span>';
}

/* ---------- 真实摄影 ---------- */
function photosOf(sp){
  var rights=window.PHOTO_RIGHTS;
  return ((rights&&rights.photos[sp.id])||[]).filter(function(p){
    return p.verified&&p.author&&p.licenseEvidence&&p.src&&/^(cc0|cc-by|cc-by-sa)$/.test(p.licenseCode);
  });
}
function photoCredit(p){
  return '<span class="photo-credit">摄影：'+esc(p.author)+' · '+
    '<a href="'+esc(p.src)+'" target="_blank" rel="noopener">'+esc(p.source)+' 原页</a> · '+
    '<a href="'+esc(p.licenseUrl||p.licenseEvidence)+'" target="_blank" rel="noopener">'+esc(p.license)+(p.licenseVersion?' '+esc(p.licenseVersion):'（来源未标版本）')+'</a> · '+
    esc(p.modifications)+' · 核验 '+esc(window.PHOTO_RIGHTS.checkedAt)+'</span>';
}
function photoSourceLink(sp){
  var p=((window.PHOTOS&&PHOTOS[sp.id])||[])[0];
  var source=sp.pic||(p&&p.src)||srcFor(sp)[0].u;
  return '<p class="photo-credit">暂无已核验开放许可影像，本站暂不展示。<a href="'+esc(source)+'" target="_blank" rel="noopener">到来源网站查阅 ↗</a></p>';
}
function mainPhoto(sp){var l=photosOf(sp);for(var i=0;i<l.length;i++)if(l[i].part==='whole')return l[i];return l[0];}
function partZh(p){return {photo:'实拍',whole:'全株',leaf:'叶',flower:'花',fruit:'果',bark:'树皮',autumn:'秋色',spring:'春景',winter:'冬态',seed:'种子'}[p.part]||p.part;}
function photoFig(p,cls){
  return '<figure class="'+(cls||'ph-fig')+'"><img loading="lazy" src="'+esc(p.f)+'" alt="'+esc(p.cap)+'" onerror="this.hidden=true">'+
    '<figcaption><span class="ph-part">'+esc(partZh(p))+'</span>'+esc(p.cap)+photoCredit(p)+'</figcaption></figure>';
}

$('#photoRightsPanel').addEventListener('toggle',function(){
  if(!this.open)return;
  var list=$('#photoRightsList');list.textContent='正在整理逐图记录…';
  loadDataScript('assets/species-ext.js?v=20261186').then(function(){
    var html=[],rights=window.PHOTO_RIGHTS;
    Object.keys((rights&&rights.photos)||{}).forEach(function(id){
      rights.photos[id].forEach(function(p){html.push('<p><b>'+esc(p.cap)+'</b>'+photoCredit(p)+'</p>');});
    });
    function retired(id,photos){
      photos.forEach(function(p){html.push('<p class="photo-credit"><b>停用 · '+esc(p.cap||id)+'</b><br>历史文件：'+esc(p.f)+'<br>原署名：'+esc(p.credit||'未知')+' · 原图已移出网站备份，未纳入许可核验，不展示、不随作品分发。<a href="'+esc(p.src)+'" target="_blank" rel="noopener">原来源记录</a></p>');});
    }
    Object.keys(window.PHOTOS||{}).forEach(function(id){
      if(id==='_cat')Object.keys(PHOTOS._cat).forEach(function(cat){retired(cat,PHOTOS._cat[cat]);});
      else retired(id,PHOTOS[id]);
    });
    Object.keys(window.SPECIES_EXT||{}).forEach(function(id){
      var sp=window.SPECIES_EXT[id];
      if(sp.img)html.push('<p class="photo-credit"><b>停用外链 · '+esc(sp.zh)+'</b> · 作者与转载许可未核实。<a href="'+esc(sp.pic||sp.u)+'" target="_blank" rel="noopener">查阅来源原页</a></p>');
    });
    list.innerHTML=html.join('');
  }).catch(function(){list.textContent='清单加载失败，请收起后重新展开重试。';});
});

/* ---------- 官方出处体系（链接格式均经实地核验） ---------- */
var XTSZ={
 '四川':'/lyj/1/xtsz/20230424/368880.html','贵州':'/lyj/1/xtsz/20230424/365640.html',
 '重庆':'/lyj/1/xtsz/20230413/366425.html','湖北':'/lyj/1/xtsz/20230413/366424.html',
 '湖南':'/lyj/1/xtsz/20230413/365860.html','广西':'/lyj/1/xtsz/20230413/362732.html',
 '河南':'/lyj/1/xtsz/20230412/362744.html','福建':'/lyj/1/xtsz/20230412/365825.html',
 '山西':'/lyj/1/xtsz/20230412/365250.html','安徽':'/lyj/1/xtsz/20230412/363223.html',
 '山东':'/lyj/1/xtsz/20230412/362825.html','江西':'/lyj/1/xtsz/20230412/362824.html',
 '北京':'/lyj/1/xtsz/20230411/367437.html','黑龙江':'/lyj/1/xtsz/20230411/365144.html',
 '河北':'/lyj/1/xtsz/20230411/360843.html','广东':'/lyj/1/xtsz/20230322/362731.html'
};
var FORESTRY='https://www.forestry.gov.cn';
function srcFor(sp){
  var la=encodeURIComponent(sp.latin);
  var list=[
    {t:'植物智 · 物种百科',u:'https://www.iplant.cn/info/'+la},
    {t:sp.frps?('FRPS 第 '+sp.frps+' 卷'):'FRPS 志书原文',u:'https://www.iplant.cn/info/'+la+'?t=z'},
    {t:'植物智 · 物种分布',u:'https://www.iplant.cn/info/'+la+'?t=f'},
    {t:'植物科学数据中心 · 标本',u:'https://www.plantplus.cn/cn/sp/'+la+'?t=b'},
    {t:'植物科学数据中心 · 精准分布',u:'https://www.plantplus.cn/cn/sp/'+la+'?t=f'},
    {t:'国家林草种质资源库',u:'https://www.nfgrp.cn/static/web/r/database.jsp'},
    {t:'乡土树种名录汇总',u:FORESTRY+'/c/www/xtsz.jhtml'}
  ];
  if(sp.ext){
    if(sp.pic)list.splice(2,0,{t:'PPBC 图库 · 摄影原页',u:sp.pic});
    if(sp.img)list.splice(3,0,{t:'PPBC 图库 · 原图外链',u:sp.img});
  }
  return list;
}
function srcChips(list,cls){
  return list.map(function(s){return '<a class="'+(cls||'src-chip')+'" href="'+s.u+'" target="_blank" rel="noopener">'+s.t+' ↗</a>';}).join('');
}
function protSrc(){return {t:'国家重点保护野生植物名录',u:'https://www.iplant.cn/bhzw'};}

/* ---------- 2026 名录核对：学名 → 物种2000 官网条目 ---------- */
var CAT_IX=null;
function catFind(latin){
  var C=window.CATALOG2026;if(!C)return null;
  if(!CAT_IX){
    CAT_IX={};
    for(var i=0;i<C.rows.length;i++){CAT_IX[C.rows[i][1].toLowerCase()]=C.rows[i];}
  }
  return CAT_IX[String(latin||'').trim().toLowerCase()]||null;
}
function catBadge(sp){
  var r=catFind(sp.latin);if(!r)return '';
  return '<a class="badge blue" href="http://www.sp2000.org.cn/species/show_species_details/'+r[4]+'" target="_blank" rel="noopener" title="《中国生物物种名录》2026 版 · 名录审核 2026-05-22">2026 名录 · 接受名 ↗</a>';
}
function catLine(sp){
  var C=window.CATALOG2026,r=catFind(sp.latin);
  if(!r)return '';
  var g=sp.gen&&sp.gen!==C.gen[r[3]]?sp.gen+'（'+C.gen[r[3]]+'）':C.gen[r[3]];
  return '2026 名录归置：'+C.fam[r[2]]+' · '+g+' · 编号 '+r[4]+
    '　<a href="http://www.sp2000.org.cn/species/show_species_details/'+r[4]+'" target="_blank" rel="noopener">物种2000 详情 ↗</a>';
}

/* ---------- 地图 ---------- */
var tip=$('#mapTip'),hintFaded=false;
var curRegion=null;
/* 换一级版图时给画布一个短过渡：抬升块退场、新一级版图浮上来，不留硬切 */
function swapPlate(){
  var cv=$('#map');if(!cv)return;
  cv.classList.remove('swap');void cv.offsetWidth;cv.classList.add('swap');
}
/* 返回上级统一走这里，上下换版图都带同一段过渡 */
function backOne(){
  if(!CN3D.back())return false;
  swapPlate();
  return true;
}
var CN_HOOKS={
  /* 版图可用区：桌面左下控制台那一列（320+边距）留空，其余全部给板块 */
  insetL:function(){return MOBILE()?0:342;},
  onHover:function(f,x,y){
    if(!f){tip.classList.remove('show');return;}
    var lv={province:'省 · 点击进入',city:'市 · 点击进入',district:'县 · 点击查看树种'}[f.l]||'点击进入';
    var geo='';
    /* 读数跟参考站一样给到米与经纬：光标落在版图上就能看出这里是高原还是盆地 */
    if(CN3D.probe){
      var p=CN3D.probe(x,y);
      if(p){
        var e=Math.round(p.elev);
        geo=(p.land?('海拔 '+(e>=1000?e.toLocaleString():e)+' m'):'海域')+' · '+
          Math.abs(p.lon).toFixed(1)+'°E '+Math.abs(p.lat).toFixed(1)+'°N';
      }
    }
    tip.innerHTML='<b>'+f.n+'</b><small><span class="tip-n">'+lv+'</span></small>'+
      (geo?'<small class="tip-e">'+geo+'</small>':'');
    tip.style.left=x+'px';tip.style.top=y+'px';tip.classList.add('show');
  },
  onInteract:function(){if(!hintFaded){hintFaded=true;$('#mapHint').classList.add('fade');}if(drawer.classList.contains('open'))closeDrawer();collapseConsoleIfOpen();},
  onLoad:function(on){$('#adminChip').hidden=!on;},
  onNav:function(stack){renderCrumbs(stack);syncHash();},
  onLift:function(f){
    tip.classList.remove('show');
    Sound.open();
    /* 单击直达：抬升这一下只是过场，抽屉等真正进入下一级时再开，免得开两次 */
    if(CN3D.drillPending&&CN3D.drillPending()){
      toast(f.n+' 抬升中 · 即将进入下级');
      return;
    }
    toast(f.n+(f.l==='district'?' 已抬升 · 点空白落回':' 已抬升 · 点空白落回'));
    if(!MOBILE()||f.l==='district')openRegion(f);
  },
  onSettle:function(){syncHash();},
  onPromote:function(f){
    Sound.open();
    /* 等这一帧把新一级版图画完再起过渡，慢机器上也不会先淡出一块空画布 */
    requestAnimationFrame(function(){requestAnimationFrame(swapPlate);});
    toast('已进入 '+f.n+' · 点击下级单元继续钻取');
    if(!MOBILE()||cFlags.forest)openRegion(CN3D.region(),true);
  },
  onLeaf:function(f){
    Sound.open();
    if(f&&f.l!=='district')toast(f.n+' 暂无下级区划数据 · 已展示本级树种');
    openRegion(f);
  },
  onReady:function(st){
    var b=$('#boot');
    if(b){b.classList.add('done');setTimeout(function(){if(b.parentNode)b.parentNode.removeChild(b);},700);}
    applyHash();
  },
  onCityProgress:function(done,total){
    if(done>=total)return;
    $('#adminChip').hidden=false;
    $('#adminChip').textContent='市界图层加载中 '+done+' / '+total;
  },
  onCityReady:function(){
    cFlags.cities=true;syncCTogs();
    $('#adminChip').hidden=true;
    toast('市界图层已就绪 · 475 个地级单元边界');
  },
  onFail:function(){
    var b=$('#boot');if(b)b.classList.add('done');
    toast('区划数据加载失败 · 请检查网络后刷新');
  }
};
$('#zoomIn').onclick=function(){Sound.click();CN3D.wheel(1.15);};
$('#zoomOut').onclick=function(){Sound.click();CN3D.wheel(1/1.15);};
$('#resetView').onclick=function(){Sound.click();CN3D.resetView();toast('视角已复位');};

/* ---------- 面包屑 ---------- */
function renderCrumbs(stack){
  var el=$('#crumbs');el.innerHTML='';
  stack.forEach(function(s,i){
    var b=document.createElement('button');
    b.className='crumb'+(i===stack.length-1?' cur':'');
    b.textContent=s.n;
    b.onclick=function(){
      Sound.click();
      if(i===stack.length-1){openRegion(s,true);return;}
      CN3D.gotoPath(stack.slice(0,i+1).map(function(x){return x.a;}));
    };
    el.appendChild(b);
    if(i<stack.length-1){var sep=document.createElement('i');sep.className='crumb-sep';sep.textContent='›';el.appendChild(sep);}
  });
  if(stack.length>1){
    var bk=document.createElement('button');bk.className='crumb back';bk.textContent='↰ 返回上级';
    bk.onclick=function(){Sound.click();backOne();};
    el.appendChild(bk);
  }
}

/* ---------- 控制台：左下角默认收成按钮，点开才铺开 ---------- */
var cnConsole=document.getElementById('cnConsole'),cnToggle=document.getElementById('cnToggle');
function setConsoleOpen(on){
  if(!cnConsole||!cnToggle)return;
  cnConsole.classList.toggle('on',!!on);
  document.body.classList.toggle('cn-open',!!on);
  cnToggle.setAttribute('aria-expanded',on?'true':'false');
  var lab=cnToggle.querySelector('.ct-label');
  if(lab)lab.textContent=on?'收起控制台':'地图控制台';
}
function collapseConsoleIfOpen(){if(cnConsole&&cnConsole.classList.contains('on'))setConsoleOpen(false);}
if(cnToggle)cnToggle.onclick=function(){Sound.click();setConsoleOpen(!cnConsole.classList.contains('on'));};
var cnCloseBtn=document.getElementById('cnClose');
if(cnCloseBtn)cnCloseBtn.onclick=function(){Sound.click();setConsoleOpen(false);cnToggle.focus();};

/* ---------- 控制台：常驻 live 工具 ---------- */
var cFlags={labels:true,strata:true,outline:true,cities:false,rivers:true,terr:true,forest:false};
var cTogs=[['cLabels','labels'],['cStrata','strata'],['cOutline','outline'],['cCities','cities'],
  ['cRivers','rivers'],['cTerrain','terr'],['cForest','forest']];
function syncCTogs(){
  cTogs.forEach(function(t){var b=$('#'+t[0]);
    b.classList.toggle('on',cFlags[t[1]]);b.setAttribute('aria-pressed',cFlags[t[1]]?'true':'false');});
}
cTogs.forEach(function(t){
  if(t[1]==='cities'){
    $('#'+t[0]).onclick=function(){
      Sound.click();
      var on=!cFlags.cities;
      if(!on){cFlags.cities=false;CN3D.setCities(false);syncCTogs();return;}
      if(CN3D.citiesState&&CN3D.citiesState().on){cFlags.cities=true;syncCTogs();return;}
      cFlags.cities=false;syncCTogs();
      toast('市界图层加载中 · 33 个省级分块，请稍候');
      CN3D.setCities(true);
    };
    return;
  }
  $('#'+t[0]).onclick=function(){Sound.click();cFlags[t[1]]=!cFlags[t[1]];CN3D.setFlags(cFlags);syncCTogs();};
});
/* 森林类型图层：给省级单元按主导类型上色，同时拉开图例 */
function syncForestLegend(){var lg=$('#forestLegend');if(lg)lg.hidden=!cFlags.forest;cnConsole.classList.toggle('forest-on',cFlags.forest);}
if(window.FOREST_UI)FOREST_UI.mount(openForestBelt);
$('#cForest').onclick=function(){
  Sound.click();cFlags.forest=!cFlags.forest;
  if(!cFlags.forest&&drawer.classList.contains('belt-mode'))closeDrawer();
  CN3D.setFlags(cFlags);syncCTogs();syncForestLegend();
  toast(cFlags.forest?'森林类型图层已开：省份按主导类型上色':'森林类型图层已关');
};
$('#cEnter').onclick=function(){Sound.click();CN3D.promote();};
$('#cBack').onclick=function(){Sound.click();if(!backOne())toast('已在全国视图');};
$('#cReset').onclick=function(){Sound.click();CN3D.resetView();CN3D.setThk(1);
  cFlags={labels:true,strata:true,outline:true,cities:cFlags.cities,rivers:true,terr:true,forest:false};CN3D.setFlags(cFlags);syncCTogs();syncForestLegend();
  if(drawer.classList.contains('belt-mode'))closeDrawer();
  toast('视角与图层已复位');};
$('#cShare').onclick=function(){Sound.click();shareLink();};
$('#drawerShare').onclick=function(){Sound.click();shareLink();};
$('#cExport').onclick=function(){Sound.good();
  var a=document.createElement('a');a.href=CN3D.exportPNG();a.download='林语图谱-中国地图快照.png';
  document.body.appendChild(a);a.click();a.remove();toast('地图快照已导出');};
syncCTogs();

/* ---------- 画布键盘可达 ---------- */
$('#map').addEventListener('keydown',function(e){
  var k=e.key,sh=e.shiftKey,step=sh?52:26;
  if(k==='ArrowLeft')CN3D.panBy(step,0);
  else if(k==='ArrowRight')CN3D.panBy(-step,0);
  else if(k==='ArrowUp')CN3D.panBy(0,step);
  else if(k==='ArrowDown')CN3D.panBy(0,-step);
  else if(k==='+'||k==='=')CN3D.wheel(1.12);
  else if(k==='-'||k==='_')CN3D.wheel(1/1.12);
  else if(k==='Enter'){CN3D.keyEnter();Sound.open();}
  else return;
  e.preventDefault();
});

/* ---------- 深链与分享 ---------- */
function syncHash(){
  var stack=CN3D.stack(),h='';
  if(stack.length){h='#cn='+stack.map(function(s){return s.a;}).join('/');}
  var base=location.pathname+location.search;
  if(h)history.replaceState(null,'',base+h);
  else if(location.hash)history.replaceState(null,'',base);
}
function shareLink(){
  var url=location.href;
  function ok(){toast('链接已复制 · 打开即达当前视图');}
  function fb(){
    var ta=document.createElement('textarea');ta.value=url;ta.style.position='fixed';ta.style.opacity='0';
    document.body.appendChild(ta);ta.select();
    try{document.execCommand('copy');ok();}catch(e){toast('复制失败 · 请手动复制地址栏链接');}
    document.body.removeChild(ta);
  }
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(ok,fb);else fb();
}
function applyHash(){
  var m=/[#&]cn=([\d/]+)/.exec(location.hash);
  if(m){
    var arr=m[1].split('/').filter(Boolean);
    if(arr.length&&arr[0]!=='100000')arr.unshift('100000');
    if(arr.length>1)CN3D.gotoPath(arr);
  }
  var sm=/[#&]sp=([a-z0-9-]+)/i.exec(location.hash);
  if(sm&&SP_BY_ID[sm[1]])setTimeout(function(){openDetail(SP_BY_ID[sm[1]],SPECIES);},600);
}
window.addEventListener('hashchange',function(){if(/[#&]cn=/.test(location.hash))applyHash();});

/* ---------- 标题区渐隐 ---------- */
var atlasHead=$('.atlas-head'),mapCanvas=$('#map');
/* 检索框不跟着标题渐隐：它是个要一直能用的入口 */
var headKids=Array.prototype.slice.call(atlasHead.children).filter(function(el){return !el.classList.contains('sp-search');});
var headCur=headKids.map(function(){return 0;});
var headOn=true;
setTimeout(function(){headOn=false;},1800);
mapCanvas.addEventListener('pointermove',function(e){
  var r=atlasHead.getBoundingClientRect();
  headOn=e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
});
mapCanvas.addEventListener('pointerleave',function(){headOn=false;});
setInterval(function(){
  if(window.scrollY>window.innerHeight*1.2)return;
  /* 不用的时候几乎全透明（90%），把画面让给地图；鼠标进到这块文字区域再复位 */
  var target=MOBILE()||headOn?1:0.1,mx=0,i;
  for(i=0;i<headKids.length;i++){
    headCur[i]+=(target-headCur[i])*(0.10+i*0.03);
    headKids[i].style.opacity=headCur[i].toFixed(3);
    if(headCur[i]>mx)mx=headCur[i];
  }
  /* 文字后面那层压暗的径向渐变跟着一起淡，不然文字没了还剩一块黑斑 */
  atlasHead.style.setProperty('--head-fade',mx.toFixed(3));
},16);

/* ---------- 区域抽屉 ---------- */
var drawer=$('#drawer'),drawerList=$('#drawerList'),currentList=[],curCov={},curLevel='province',curProvName='',regionRequest=0;
function normProv(s){return String(s||'').replace(/(壮族|回族|维吾尔)?自治区$/,'').replace(/(省|市)$/,'');}
function fmtWan(wan){return (Math.round(Number(wan||0)*100)/100).toLocaleString('zh-CN')+' 万公顷';}
function fmtKm(km2){return (Math.round((Number(km2||0)/10000)*100)/100)+' 万 km²';}
/* 卡片上的覆盖面积一行：文献记载优先，否则给分布面积估算 */
function covLine(sp,info){
  if(!info)return '';
  if(info.lit){
    var it=info.lit.item;
    var scopeTxt;
    if(it.scope)scopeTxt=it.scope;
    else if(info.lit.scope==='city')scopeTxt='市级';
    else scopeTxt=(curProvName?curProvName:'')+'省级';
    var tag=info.lit.scope==='city'?'文献':(it.scope?'文献·'+it.scope:(curLevel==='province'?'文献':'文献·省级'));
    return '<p class="sp-cov"><span class="cov-tag cov-lit">'+tag+'</span>'+
      '覆盖面积 <b>'+fmtWan(it.wan)+'</b><em>'+(it.kindZh||KIND_ZH[it.kind]||'面积')+
      ' · '+scopeTxt+(it.year?' · '+it.year:'')+'</em>'+
      (it.caveat?'<em class="cov-caveat">'+esc(it.caveat)+'</em>':'')+
      '<a href="'+it.url+'" target="_blank" rel="noopener" title="'+esc(it.quote||it.title)+'">'+esc(it.title)+' ↗</a></p>';
  }
  if(info.a>0||info.c>0||info.rec>0){
    if(curLevel==='district'){
      var est=info.a>0?(' · 覆盖本县面积 <b>'+fmtKm(info.a)+'</b>（上限估算）'):' · <em>本县暂无公开面积口径</em>';
      return '<p class="sp-cov"><span class="cov-tag cov-est">分布</span>'+
        '本县有分布记录'+(info.rec>0?(' · 标本/图库记录 <b>'+info.rec+'</b> 条'):'')+est+
        '<a href="https://www.iplant.cn/info/'+encodeURIComponent(sp.latin)+'?t=f" target="_blank" rel="noopener">植物智 · 物种分布 ↗</a></p>';
    }
    return '<p class="sp-cov"><span class="cov-tag cov-est">分布</span>'+
      '有分布记录 <b>'+info.c+'</b> 个乡镇/县 · '+
      (info.a>0?('估算覆盖 <b>'+fmtKm(info.a)+'</b>'):'<em>暂无面积口径</em>')+
      '<a href="https://www.iplant.cn/info/'+encodeURIComponent(sp.latin)+'?t=f" target="_blank" rel="noopener">植物智 · 物种分布 ↗</a></p>';
  }
  return '';
}
function spCard(sp,rank){
  var d=document.createElement('div');d.className='sp-card';d.tabIndex=0;d.setAttribute('role','button');
  d.setAttribute('aria-label',sp.zh+'，查看完整介绍');
  var ph=mainPhoto(sp);
  var brief=(sp.desc||'').split('。')[0];
  if(brief.length>46)brief=brief.slice(0,46)+'…';
  brief+='。';
  var S=srcFor(sp),vol=S[1],wiki=S[0];
  var pv=(sp.pv||[]).map(function(p){return normProv(p);});
  var pvTxt=pv.length?pv.slice(0,7).join('、')+(pv.length>7?' 等 '+pv.length+' 省域':'') : '产地记载待补';
  var info=curCov[sp.id];
  d.innerHTML=(ph?'<img class="sp-photo" loading="lazy" decoding="async" src="'+esc(ph.t||ph.f)+'" alt="'+esc(sp.zh)+'真实摄影" onerror="this.remove()">':'')+
    (rank?'<span class="sp-rank">'+(rank<10?'0'+rank:rank)+'</span>':'')+
    '<div class="sp-meta"><b>'+sp.zh+'</b><i>'+sp.latin+'</i><small>'+sp.fam+' · '+sp.gen+'</small>'+
    covLine(sp,info)+
    '<p class="sp-brief">'+brief+'</p>'+
    '<p class="sp-dist">产地：'+pvTxt+'</p>'+(ph?photoCredit(ph):photoSourceLink(sp))+
    '<span class="sp-foot">'+(isLearned(sp.id)?'<span class="sp-prot learned">已学</span>':protBadge(sp,true))+
    '<a class="sp-ref" href="'+vol.u+'" target="_blank" rel="noopener" title="FRPS 原文页码">'+vol.t+' ↗</a>'+
    '<a class="sp-ref sp-ref-wiki" href="'+wiki.u+'" target="_blank" rel="noopener" title="植物智物种百科（含县级分布）">植物智 · 物种百科 ↗</a>'+
    (sp.ext?'<span class="sp-ext">'+(ph?'按覆盖面积补录':'影像查阅原站')+'</span>':'')+'</span></div>';
  d.querySelectorAll('.sp-ref,.sp-cov a,.photo-credit a').forEach(function(a){a.addEventListener('click',function(e){e.stopPropagation();Sound.click();});});
  d.onclick=function(){Sound.open();openDetail(sp,currentList,d);};
  d.onkeydown=function(e){if(e.target!==d)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();Sound.open();openDetail(sp,currentList,d);}};
  return d;
}
function syncDrawerFade(){
  var over=drawerList.scrollHeight>drawerList.clientHeight+4;
  drawer.classList.toggle('no-scroll',!over);
  drawer.classList.toggle('at-end',!over||drawerList.scrollTop+drawerList.clientHeight>=drawerList.scrollHeight-8);
}
drawerList.addEventListener('scroll',syncDrawerFade,{passive:true});
window.addEventListener('resize',function(){syncDrawerFade();refit();});
function regionProvName(region){
  var stack=CN3D.stack();
  for(var i=stack.length-1;i>=0;i--){if(stack[i].l==='province')return stack[i].n;}
  return region&&region.l==='province'?region.n:null;
}
function clearBeltMode(){
  drawer.classList.remove('belt-mode');
  FOREST_UI.select(null);CN3D.setForestBelt(null);
}
function openForestBelt(id){
  var belt=FOREST_UI.beltOf(id);if(!belt)return;
  regionRequest++;curSpecies=null;
  CN3D.setDist(null);cFlags.forest=true;CN3D.setFlags(cFlags);
  CN3D.setForestBelt(id);FOREST_UI.select(id);syncCTogs();syncForestLegend();
  collapseConsoleIfOpen();
  if(CN3D.stack().length>1)CN3D.gotoPath(['100000']);
  $('#drawerTitle').textContent=belt.short;
  $('#drawerEn').textContent=belt.en;
  $('#drawerRealm').textContent='图谱 · 八条林带';
  $('#drawerBack').hidden=true;
  $('#drawerNote').textContent='地图按省级主导类型着色，亮边标出卡片涉及的代表省域，不代表全省都属于此林带。';
  drawerList.innerHTML='<div class="belt-drawer-nav" role="group" aria-label="切换林带">'+FOREST_BELTS.map(function(b){return '<button type="button" data-belt="'+esc(b.id)+'" aria-pressed="'+(b.id===id)+'">'+esc(b.short)+'</button>';}).join('')+'</div>'+FOREST_UI.card(id);
  drawer.classList.add('belt-mode','open');document.body.classList.add('drawer-open');
  drawerList.scrollTop=0;refit();syncDrawerFade();
}
drawer.addEventListener('click',function(e){
  var belt=e.target.closest('[data-open-belt],[data-belt]');
  if(belt){Sound.click();openForestBelt(belt.dataset.openBelt||belt.dataset.belt);return;}
  var province=e.target.closest('[data-belt-province]');
  if(!province)return;
  Sound.click();clearBeltMode();var request=++regionRequest;
  if(province.dataset.beltProvince==='710000'){
    CN3D.gotoPath(['100000']);
    openRegion(CN3D.region().f.find(function(f){return String(f.a)==='710000';}),true);
    return;
  }
  CN3D.gotoPath(['100000',province.dataset.beltProvince],function(ok){
    if(request!==regionRequest)return;
    if(ok)openRegion(CN3D.region(),true);else toast('该省区划暂未加载，请稍后重试');
  });
});
function openRegion(region,fromNav){
  if(!region)return;
  clearBeltMode();
  var request=++regionRequest;
  if(!COV){
    curRegion=region;curSpecies=null;
    $('#drawerTitle').textContent=region.n;
    $('#drawerEn').textContent='区划代码 '+region.a;
    $('#drawerNote').textContent='正在按需加载树种分布与覆盖面积…';
    drawerList.innerHTML='';drawer.classList.add('open');document.body.classList.add('drawer-open');
    ensureCoverage().then(function(){
      if(request===regionRequest&&drawer.classList.contains('open'))openRegion(region,fromNav);
    }).catch(function(){
      if(request!==regionRequest)return;
      $('#drawerNote').textContent='分布数据加载失败，请检查网络后重试。';
      var retry=document.createElement('button');retry.type='button';retry.className='btn ghost';retry.textContent='重试';retry.onclick=function(){openRegion(region,fromNav);};drawerList.appendChild(retry);
    });
    return;
  }
  curRegion=region;curSpecies=null;
  if(CN3D.setDist)CN3D.setDist(null);   /* 换成在研究区划，就收掉树种分布高亮 */
  var stack=CN3D.stack();
  var path=stack.map(function(s){return s.n;}).join(' · ');
  var lvZh={country:'全国',province:'省级',city:'地级',district:'县级'}[region.l]||'';
  $('#drawerTitle').textContent=region.n;
  $('#drawerEn').textContent='区划代码 '+region.a+' · '+lvZh+'单元';
  $('#drawerRealm').textContent=path;
  $('#drawerBack').hidden=stack.length<2;
  var pn=regionProvName(region),key=normProv(pn||region.n);
  var off=(window.PROV_OFFICIAL||{})[key];
  /* 栈里的区划只有 {a,n,l,f}，没有中心点；按 adcode 在整棵导航栈的要素里找回 */
  if(!region.c||!region.c.length){
    try{
      var arr=CN3D.stack();
      for(var si=0;si<arr.length&&!region.c;si++){
        var fs=arr[si].f||[];
        for(var fi=0;fi<fs.length;fi++){
          if(String(fs[fi].a)===String(region.a)&&fs[fi].c){region.c=fs[fi].c;break;}
        }
      }
    }catch(e){}
  }
  var lat=region.c?region.c[1]:0,lon=region.c?region.c[0]:0;
  var elev=Math.round(CN3D.sampleElev(lon,lat));
  var zone=off?off.zone:(Math.abs(lat)<23.5?'热带—南亚热带季风气候':Math.abs(lat)<35?'亚热带季风气候':Math.abs(lat)<50?'温带季风气候':'寒温带大陆性气候');
  var wet=off?off.wet:'依纬度与地势推算 · 供学习参考';
  var xtsz=XTSZ[key];
  var fBlock=window.FOREST_UI?FOREST_UI.provBlock(region.a):'';
  var html='<div class="prov-climate">'+
    '<div><dt>气候带</dt><dd>'+zone+'</dd></div>'+
    '<div><dt>水热特征</dt><dd>'+wet+'</dd></div>'+
    '<div><dt>中心坐标</dt><dd>'+Math.abs(lat).toFixed(2)+'°N · '+Math.abs(lon).toFixed(2)+'°E</dd></div>'+
    '<div><dt>中心海拔</dt><dd>约 '+elev+' m</dd></div>'+
    '<p class="prov-src">'+(off?'气候带与水热依国家气候 / 植被区划；坐标为官方公布区划中心；海拔依公开高程数据采样':'气候依纬度推算；坐标为官方区划中心；海拔依公开高程数据采样')+'</p></div>'+
    fBlock+
    '<div class="kb-chips">'+srcChips([
      {t:'植物智 · 物种县级分布',u:'https://www.iplant.cn/'},
      {t:'植被图（1:100万）',u:'https://www.plantplus.cn/doi/10.12282/plantdata.0155'},
      xtsz?{t:key+'乡土树种名录',u:FORESTRY+xtsz}:{t:'各省乡土树种名录',u:FORESTRY+'/c/www/xtsz.jhtml'}
    ])+'</div>';
  var code=String(region.a);
  var cov=COV&&COV.reg&&COV.reg[code];
  var ids={},fallback=false;
  if(cov)for(var cid in cov)ids[cid]=1;
  if(region.l==='province'){
    registry().forEach(function(sp){
      if(sp.pv&&sp.pv.some(function(p){return normProv(p)===key;}))ids[sp.id]=1;
    });
  }
  if(!Object.keys(ids).length&&region.l!=='province'){
    var pc=provCodeOf(code),prow=pc&&COV&&COV.reg&&COV.reg[pc];
    if(prow){for(var pid in prow)ids[pid]=1;fallback=true;}
  }
  /* 文献里明确记载了本域面积的树种，即便 iPlant 县级分布没收录，也要出现在本域名单里 */
  if(region.l==='province'){
    (AREA.prov&&AREA.prov[key]||[]).forEach(function(it){if(it.id)ids[it.id]=1;});
  }else{
    (AREA.city&&AREA.city[regNameOf(code)]||[]).forEach(function(it){if(it.id)ids[it.id]=1;});
  }
  var list=[];
  for(var id2 in ids){var s2=spById(id2);if(s2)list.push(s2);}
  curCov={};
  list.forEach(function(sp){curCov[sp.id]=covInfo(code,sp.id);});
  curLevel=region.l;curProvName=key;
  list.sort(function(a,b){return cmpCov(curCov[a.id],curCov[b.id],region.l);});
  var scopeNote;
  if(region.l==='province'){
    scopeNote='本域编录 <b>'+list.length+'</b> 种有分布记录的树种，按覆盖面积从大到小排列（有记录不等于这里只有这些树）。';
  } else if(list.length){
    scopeNote=(fallback?'本区划暂无县级分布记载，先呈现所属省域（'+key+'）的 ':'本区划依 iPlant 物种县级分布记录到 ')+
      '<b>'+list.length+'</b> 种有记录树种，按覆盖面积从大到小排列（有记录不等于这里只有这些树）。';
  }
  if(list.length){
    var types={};list.forEach(function(sp){types[sp.type]=(types[sp.type]||0)+1;});
    var tstr=Object.keys(types).map(function(k){return TYPES[k]+' '+types[k]+' 种';}).join(' · ');
    html+='<p class="prov-sum">'+scopeNote+' '+tstr+'。'+
      (list.some(function(sp){return sp.pc==='p1';})?'含国家一级保护野生植物。':'')+
      ' 卡片出处芯片直达官方原文，可逐条核对。</p>';
    var top=list[0],ti=top?curCov[top.id]:null,topTxt='';
    var gItems=groupTopFor(region,region.l);
    var gLead=gItems.filter(function(i){return !i.suspect;})[0];
    var topWan=(ti&&ti.lit)?(ti.lit.item.wan||0):0;
    if(gLead&&gLead.wan>topWan){
      topTxt=' 本域面积最大的其他条目：<b>'+esc(gLead.zh)+' '+fmtWan(gLead.wan)+'</b>（'+(gLead.kindZh||KIND_ZH[gLead.kind]||'面积')+
        (gLead.year?' · '+gLead.year:'')+'）· <a href="'+gLead.url+'" target="_blank" rel="noopener">'+esc(gLead.title)+' ↗</a>'+
        (gLead.caveat?'<em class="cov-caveat">'+esc(gLead.caveat)+'</em>':'');
    } else if(ti&&ti.lit&&(region.l==='province'||ti.lit.scope==='city')){
      var it=ti.lit.item;
      topTxt=' 本域覆盖面积首位：<b>'+esc(top.zh)+' '+fmtWan(it.wan)+'</b>（'+(KIND_ZH[it.kind]||'面积')+
        (it.year?' · '+it.year:'')+(it.scope?'，口径为'+esc(it.scope):'')+'）· <a href="'+it.url+'" target="_blank" rel="noopener">'+esc(it.title)+' ↗</a>';
    } else if(ti&&ti.lit&&ti.lit.scope==='province'){
      var pit=ti.lit.item;
      topTxt=' 本区划暂无自身面积文献，省域参考：<b>'+esc(top.zh)+' '+fmtWan(pit.wan)+'</b>（'+(KIND_ZH[pit.kind]||'面积')+
        (pit.year?' · '+pit.year:'')+'，口径为'+esc(pit.scope||'省级')+'）· <a href="'+pit.url+'" target="_blank" rel="noopener">'+esc(pit.title)+' ↗</a>';
    } else if(ti){
      topTxt= region.l==='district'
        ? (ti.a>0
            ? ' 本域覆盖面积首位：<b>'+esc(top.zh)+'</b>（估算覆盖本县 <b>'+fmtKm(ti.a)+'</b>，上限估算）'
            : ' 本域分布记录最多：<b>'+esc(top.zh)+'</b>（标本/图库记录 '+ti.rec+' 条 · 本县暂无公开面积口径，按记录条数排列）')
        : ' 本域分布最广：<b>'+esc(top.zh)+'</b>（有分布记录 '+ti.c+' 个乡镇/县，估算覆盖 '+fmtKm(ti.a)+'）';
    }
    html+='<p class="prov-cite">排序口径：<b>'+(region.l==='district'?'有面积口径的按覆盖面积从大到小':'覆盖面积由大到小')+'</b>。有公开文献面积记载的树种排在最前（卡片标注口径、年份与出处，可点开核对原文）；'+(region.l==='district'?'其余有面积估算的按估算覆盖面积从大到小，只有标本/图库记录、暂无面积口径的排在最后。':'其余按 iPlant 植物智「物种县级分布」记录的乡镇/县面积估算排序。')+topTxt+'</p>';
    if(gItems.length){
      var gs=gItems.map(function(i){
        return '<b>'+esc(i.zh)+' '+fmtWan(i.wan)+'</b>（'+(i.kindZh||KIND_ZH[i.kind]||'面积')+(i.year?' · '+i.year:'')+'）'+
          (i.url?' · <a href="'+i.url+'" target="_blank" rel="noopener">'+esc(i.title)+' ↗</a>':'')+
          (i.caveat?'<em class="cov-caveat">'+esc(i.caveat)+'</em>':'');
      }).join('　');
      html+='<p class="prov-cite">该域面积最大的其他条目（多树种合计口径或本站未单列的树种，与单树种面积不可直接比较）：'+gs+'</p>';
    }
    var vols=[];
    list.forEach(function(sp){
      if(!sp.frps)return;
      String(sp.frps).split(/[,，、;；]/).forEach(function(v){
        v=v.replace(/[^0-9a-zA-Z\-]/g,'');
        if(v&&vols.indexOf(v)<0)vols.push(v);
      });
    });
    var lat=encodeURIComponent(list[0].latin);
    html+='<p class="prov-cite">分布依据：FRPS 第 '+vols.slice(0,8).join('、')+(vols.length>8?' 等 ':' ')+
      '<b>'+vols.length+'</b> 卷产地记载 · 逐种对照 植物智 物种分布页 '+
      '<a href="https://www.iplant.cn/info/'+lat+'?t=f" target="_blank" rel="noopener">（示例：'+list[0].zh+'）↗</a>'+
      (COV?'　·　分布数据抓取日 '+COV.fetched:'')+'</p>';
  } else {
    html+='<p class="prov-sum">本域暂无专属编录——不是这里没有树，而是树种名录仍在扩充。先为你呈现全国范围内有分布记录的树种：</p>';
    list=registry().slice(0,12);
    curCov={};
  }
  $('#drawerNote').innerHTML=html;
  currentList=list;
  drawerList.innerHTML='';
  list.forEach(function(sp,i){drawerList.appendChild(spCard(sp,i+1));});
  drawer.classList.add('open');
  document.body.classList.add('drawer-open');
  refit();
  drawerList.scrollTop=0;syncDrawerFade();
}
function refit(){
  var cv=$('#map');
  if(!MOBILE()&&document.body.classList.contains('drawer-open')){
    cv.style.width=Math.max(320,document.getElementById('atlas').clientWidth-drawer.getBoundingClientRect().width-14)+'px';
  }else cv.style.width='';
  CN3D.resize();requestAnimationFrame(function(){CN3D.resize();});setTimeout(function(){CN3D.resize();},90);
}
function closeDrawer(){regionRequest++;clearBeltMode();setDrawerSize('normal');drawer.classList.remove('open');document.body.classList.remove('drawer-open');refit();
  curSpecies=null;if(CN3D.setDist)CN3D.setDist(null);}
$('#drawerClose').onclick=function(){Sound.click();closeDrawer();CN3D.clearSel();};
$('#drawerBack').onclick=function(){Sound.click();backOne();};
var drawerGrip=$('#drawerGrip');
function syncDrawerGrip(){
  var expanded=drawer.classList.contains('drawer-expanded');
  drawerGrip.textContent=MOBILE()?'上下拖动调节高度':expanded?'下拉还原':'上拉展开';
  drawerGrip.setAttribute('aria-label',MOBILE()?'上下拖动调节面板高度；点击展开或还原':expanded?'下拉或点击还原树种面板':'上拉或点击展开树种面板');
  drawerGrip.setAttribute('aria-pressed',String(expanded));
}
function setDrawerSize(mode){
  var parent=mode==='normal'&&(!MOBILE()||!drawer.classList.contains('drawer-mobile-sized'))?$('#atlas'):document.body;
  if(drawer.parentNode!==parent)parent.appendChild(drawer);
  drawer.classList.toggle('drawer-expanded',mode==='expanded');
  drawer.classList.toggle('drawer-fullscreen',mode==='fullscreen');
  syncDrawerGrip();
  [['drawerExpand','expanded','放大窗口'],['drawerFullscreen','fullscreen','全屏窗口']].forEach(function(item){
    var active=mode===item[1],button=$('#'+item[0]);
    button.setAttribute('aria-pressed',String(active));
    button.title=active?'还原窗口':item[2];
    button.setAttribute('aria-label',button.title);
  });
  syncDrawerFade();
}
function toggleDrawerExpanded(){setDrawerSize(drawer.classList.contains('drawer-expanded')?'normal':'expanded');}
$('#drawerExpand').onclick=toggleDrawerExpanded;
var gripStart=null,gripDragged=false;
syncDrawerGrip();
window.addEventListener('resize',function(){
  syncDrawerGrip();
  if(drawer.classList.contains('drawer-mobile-sized')&&!drawer.classList.contains('drawer-expanded')&&!drawer.classList.contains('drawer-fullscreen'))setDrawerSize('normal');
});
function resizeMobileDrawer(height,bottom){
  var maxHeight=Math.max(0,bottom-12),minHeight=Math.min(320,maxHeight);
  drawer.classList.add('drawer-mobile-sized');
  if(drawer.parentNode!==document.body||drawer.classList.contains('drawer-expanded'))setDrawerSize('normal');
  drawer.style.setProperty('--drawer-mobile-height',Math.min(maxHeight,Math.max(minHeight,height))+'px');
  syncDrawerFade();
}
drawerGrip.addEventListener('pointerdown',function(e){
  if(e.button!==0||gripStart)return;
  var rect=drawer.getBoundingClientRect();
  gripStart={id:e.pointerId,y:e.clientY,h:rect.height,bottom:rect.bottom,mobile:MOBILE()};gripDragged=false;
  drawerGrip.setPointerCapture(e.pointerId);
});
drawerGrip.addEventListener('pointermove',function(e){
  if(!gripStart||gripStart.id!==e.pointerId||!gripStart.mobile)return;
  var start=gripStart,dy=e.clientY-start.y;
  if(!gripDragged&&Math.abs(dy)<4)return;
  gripDragged=true;
  resizeMobileDrawer(start.h-dy,start.bottom);
  drawerGrip.setPointerCapture(e.pointerId);
});
drawerGrip.addEventListener('pointerup',function(e){
  if(!gripStart||gripStart.id!==e.pointerId)return;
  var start=gripStart,dy=e.clientY-start.y;
  gripStart=null;
  if(start.mobile)return;
  gripDragged=Math.abs(dy)>=24;
  if(!gripDragged)return;
  var expanded=drawer.classList.contains('drawer-expanded');
  if((dy<0&&!expanded)||(dy>0&&expanded))toggleDrawerExpanded();
});
drawerGrip.addEventListener('pointercancel',function(){gripStart=null;gripDragged=true;});
drawerGrip.addEventListener('lostpointercapture',function(e){if(!drawerGrip.hasPointerCapture(e.pointerId))gripStart=null;});
drawerGrip.addEventListener('keydown',function(e){
  if(!MOBILE()||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;
  e.preventDefault();
  var rect=drawer.getBoundingClientRect();
  resizeMobileDrawer(rect.height+(e.key==='ArrowUp'?48:-48),rect.bottom);
  drawerGrip.focus();
});
drawerGrip.onclick=function(e){
  if(!gripDragged||e.detail===0){toggleDrawerExpanded();if(e.detail===0)drawerGrip.focus();}
  gripDragged=false;
};
$('#drawerFullscreen').onclick=function(){setDrawerSize(drawer.classList.contains('drawer-fullscreen')?'normal':'fullscreen');};
var drawerResize=$('#drawerResize'),drawerDrag=null;
drawerResize.addEventListener('pointerdown',function(e){
  if(e.button!==0)return;
  var rect=drawer.getBoundingClientRect();
  drawerDrag={x:e.clientX,y:e.clientY,w:rect.width,h:rect.height,right:rect.right,bottom:rect.bottom};
  drawerResize.setPointerCapture(e.pointerId);e.preventDefault();
});
drawerResize.addEventListener('pointermove',function(e){
  if(!drawerDrag)return;
  drawer.classList.add('drawer-custom');
  drawer.style.width=Math.min(drawerDrag.right-8,Math.max(300,drawerDrag.w+drawerDrag.x-e.clientX))+'px';
  drawer.style.height=Math.min(drawerDrag.bottom-8,Math.max(240,drawerDrag.h+drawerDrag.y-e.clientY))+'px';
  syncDrawerFade();
});
drawerResize.addEventListener('lostpointercapture',function(){drawerDrag=null;refit();});
drawerResize.addEventListener('pointerup',function(e){drawerResize.releasePointerCapture(e.pointerId);});

/* ---------- 详情标本卡 ---------- */
var detail=$('#detail'),detailList=[],detailIdx=0,detailFocus=null;
function openDetail(sp,list,trigger){
  detailList=list&&list.length?list:SPECIES;
  detailIdx=Math.max(0,detailList.indexOf(sp));
  renderDetail(sp);
  detailFocus=trigger||document.activeElement;
  detail.hidden=false;document.body.style.overflow='hidden';
  var c=$('#detailClose');if(c&&c.focus)c.focus();
}
function phenRow(sp){
  var P=sp.phen;
  if(!P){
    P=sp.type==='gym'?{spr:'春梢萌发 · 球花开放',flo:'春季球花授粉',fru:'球果秋季成熟',aut:'常绿或冬季落叶'}
      :sp.type==='palm'||sp.type==='bamboo'||sp.type==='fern'?{spr:'全年抽新叶',flo:'花期依种而异',fru:'果熟期依种而异',aut:'常绿 · 老叶更新'}
      :{spr:'早春萌叶',flo:'春夏开花',fru:'秋季果熟',aut:'秋叶变色脱落'};
  }
  var cells=[['春',P.spr,'#7fd8a4'],['花',P.flo,'#f27ba9'],['果',P.fru,'#f5b942'],['秋',P.aut,'#ff8a65']];
  return cells.map(function(c){return '<div class="phen-cell"><i style="color:'+c[2]+'">'+c[0]+'</i><span>'+c[1]+'</span></div>';}).join('')+
    (sp.phen?'':'<p class="phen-note">物候依类群通性推算</p>');
}
function renderDetail(sp){
  var reg=registry(),ix=reg.indexOf(sp);
  $('#specNo').textContent='SPECIMEN No.'+String(ix<0?0:ix+1).padStart(3,'0');
  $('#specRealm').textContent='中国树木志 · '+sp.fam;
  $('#dFam').textContent=sp.fam+' · '+sp.gen;
  $('#dName').textContent=sp.zh;
  $('#dLatin').textContent=sp.latin;
  var badges=protBadge(sp,false)+'<span class="badge">'+TYPES[sp.type]+'</span><span class="badge gold">'+sp.h+'</span>';
  if(sp.frps)badges+='<span class="badge green">FRPS 第 '+sp.frps+' 卷</span>';
  if(sp.ext)badges+='<span class="badge blue">按覆盖面积补录</span>';
  badges+=catBadge(sp);
  $('#dBadges').innerHTML=badges;
  var dc=$('#dCat'),dct=catLine(sp);
  if(dc){dc.hidden=!dct;dc.innerHTML=dct;}
  $('#dStats').innerHTML='<div><dt>类群</dt><dd>'+TYPES[sp.type]+'</dd></div><div><dt>树高</dt><dd>'+sp.h+'</dd></div><div><dt>分布省域</dt><dd>'+(sp.pv?sp.pv.length+' 个':'全国栽培')+'</dd></div>';
  $('#dMorph').textContent=sp.morph;
  $('#dDist').textContent=sp.dist;
  $('#dUse').textContent=sp.use;
  $('#dFun').textContent=sp.fun;
  var gal=$('#dGallery'),ph=photosOf(sp);
  if(ph.length){gal.hidden=false;gal.innerHTML=ph.slice(0,4).map(function(p){return photoFig(p);}).join('');
    Array.prototype.forEach.call(gal.querySelectorAll('figure'),function(fig,i){
      fig.classList.add('pick');fig.title='设为主图';
      fig.onclick=function(){Sound.click();setDetailPhoto(ph[i],sp);};});
  }
  else {gal.hidden=true;gal.innerHTML='';}
  $('#dPhen').innerHTML=phenRow(sp);
  var S=srcFor(sp);
  $('#dLit').innerHTML='<p class="lit-title">官方出处 · 逐条可核对</p>'+
    '<div class="kb-chips">'+srcChips(S)+'</div>'+
    '<div class="kb-chips">'+srcChips([protSrc()])+'</div>'+
    '<p class="lit-note">形态 / 分布 / 用途表述整理自志书文献与植物智物种百科；保护级别依《国家重点保护野生植物名录》(2021)；造林与乡土推荐依各省林草局名录。点击芯片直达官方页面。</p>';
  var frps=$('#dFrps'),note=$('#dFrpsNote');
  frps.hidden=false;frps.href=S[1].u;
  note.hidden=false;note.textContent=sp.frps?('本种收录于 FRPS 第 '+sp.frps+' 卷。中文名、学名与科属归置依 FRPS 体系。'):'中文名与学名依 FRPS 体系，点击可查阅在线原文。';
  var lb=$('#dLearn');
  lb.textContent=isLearned(sp.id)?'✓ 已学习':'标记为已学习';
  lb.classList.toggle('done',isLearned(sp.id));
  lb.onclick=function(){
    learned[sp.id]=!learned[sp.id];saveLearned();
    lb.textContent=learned[sp.id]?'✓ 已学习':'标记为已学习';lb.classList.toggle('done',learned[sp.id]);
    Sound.click();toast(learned[sp.id]?('已学会「'+sp.zh+'」'):'已取消标记');
    refreshLearnedBadges();
  };
  setDetailPhoto(mainPhoto(sp),sp);
  syncFavBtn();
}
var photoToken=0;
function setDetailPhoto(p,sp){
  var img=$('#detailPhoto'),cap=$('#detailCap'),token=++photoToken;
  img.hidden=true;img.removeAttribute('src');cap.hidden=false;
  if(!p){cap.innerHTML=photoSourceLink(sp);return;}
  cap.innerHTML='<span class="ph-part">'+esc(partZh(p))+'</span>'+esc(p.cap)+photoCredit(p);
  var pre=new Image();
  pre.onload=function(){
    if(token!==photoToken)return;
    img.hidden=false;img.src=p.f;img.alt=sp.zh+' · '+p.cap;
    img.style.animation='none';void img.offsetWidth;img.style.animation='';
  };
  pre.onerror=function(){
    if(token!==photoToken)return;
    img.hidden=true;
    cap.insertAdjacentHTML('afterbegin','<span class="photo-credit">影像暂时无法加载，请到来源原页查看。</span>');
  };
  pre.src=p.f;
}
function closeDetail(){
  if(detail.hidden)return;
  detail.hidden=true;document.body.style.overflow='';
  var back=detailFocus;detailFocus=null;
  if(back&&back.focus){try{back.focus();}catch(e){}}
}
/* 弹窗内 Tab 循环，避免焦点跑回背景页面 */
detail.addEventListener('keydown',function(e){
  if(e.key!=='Tab')return;
  var f=Array.prototype.filter.call(detail.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])'),function(el){return !el.hidden&&el.offsetParent!==null;});
  if(!f.length)return;
  var first=f[0],last=f[f.length-1];
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
});
$('#detailClose').onclick=function(){Sound.click();closeDetail();};
$('#detailScrim').onclick=closeDetail;
$('#specPrev').onclick=function(){Sound.click();detailIdx=(detailIdx-1+detailList.length)%detailList.length;renderDetail(detailList[detailIdx]);};
$('#specNext').onclick=function(){Sound.click();detailIdx=(detailIdx+1)%detailList.length;renderDetail(detailList[detailIdx]);};
document.addEventListener('keydown',function(e){
  if(!$('#gardenInfoModal').hidden||!$('#shopModal').hidden)return;
  if(!detail.hidden){
    if(e.key==='Escape')closeDetail();
    if(e.key==='ArrowLeft')$('#specPrev').click();
    if(e.key==='ArrowRight')$('#specNext').click();
    return;
  }
  if(e.key==='Escape'){
    if(drawer.classList.contains('drawer-fullscreen')||drawer.classList.contains('drawer-expanded')){setDrawerSize('normal');return;}
    if(drawer.classList.contains('open'))closeDrawer();
    else backOne();
  }
});

/* ---------- 图谱页 · 树种检索（搜一个树种，看它长在哪些地区） ---------- */
function setActive(row,b){Array.prototype.forEach.call(row.children,function(c){c.classList.remove('active');});b.classList.add('active');}
var spInput=$('#spSearch'),spResults=$('#spResults'),spClear=$('#spClear'),spDock=$('#searchDock');
var SP_HIST_KEY='flora.sp.hist',SP_HIST_MAX=6;
var SP_HOT=['胡杨','银杏','珙桐','毛竹','红松','望天树','水杉','木棉'];
var spCur=-1,curSpecies=null,_pcm=null,_spIx=null;
var spState={q:'',state:'all',fam:'all',prov:'all'};
var spRaw=[],spRows=[];
function provCodeMap(){
  if(_pcm)return _pcm;
  _pcm={};
  try{CN3D.regions().forEach(function(r){if(r.l==='province')_pcm[normProv(r.n)]=String(r.a);});}catch(e){}
  return _pcm;
}
function provNames(sp){return (sp.pv||[]).map(function(p){return normProv(p);});}
function spDistText(sp,limit){
  var pv=provNames(sp);
  if(pv.length)return pv.slice(0,limit||5).join(' · ')+(pv.length>(limit||5)?' 等 '+pv.length+' 省域':'');
  var cn=(sp.cc||[]).map(function(c){return (COUNTRIES[c]||{}).zh||'';}).filter(Boolean);
  return cn.length?'境外：'+cn.slice(0,3).join('、'):'分布记载待补';
}
/* 归一化：小写、去多余空白、全角空格 */
function spNorm(s){return String(s||'').toLowerCase().replace(/\u3000|\u00a0/g,' ').replace(/\s+/g,' ').trim();}
function famOf(sp){return String(sp.fam||'').replace(/[（(][^）)]*[）)]/g,'').trim();}
function spIndex(){
  if(_spIx)return _spIx;
  _spIx=registry().map(function(sp){
    var al=((typeof SP_ALIAS!=='undefined'&&SP_ALIAS[sp.zh])||[]);
    return {sp:sp,
      zh:sp.zh,nzh:spNorm(sp.zh),
      lat:sp.latin||'',nlat:spNorm(sp.latin),
      fam:famOf(sp),nfam:spNorm(famOf(sp)),
      gen:sp.gen||'',ngen:spNorm(sp.gen||''),
      al:al,nal:al.map(spNorm),
      prov:(sp.pv||[]).map(function(p){return spNorm(normProv(p));})};
  });
  return _spIx;
}
/* 单条匹配打分：中文名 100 > 别名 86 > 学名 72 > 科 54 > 属 46；完全相等 / 前缀额外加分 */
function spMatch(it,q){
  var best=null;
  function test(n,base,tag){
    if(!n)return;
    var i=n.indexOf(q);
    if(i<0)return;
    var sc=base+(n===q?14:(i===0?6:0));
    if(!best||sc>best.score)best={score:sc,tag:tag,key:n};
  }
  test(it.nzh,100,'中文名');
  for(var a=0;a<it.nal.length;a++)test(it.nal[a],86,'别名');
  test(it.nlat,72,'学名');
  test(it.nfam,54,'科');
  test(it.ngen,46,'属');
  it.prov.forEach(function(p){test(p,38,'分布省份');});
  if(q.indexOf(' ')>0){
    var ws=q.split(' '),all=true;
    for(var w=0;w<ws.length;w++){
      var ok=it.nlat.indexOf(ws[w])>=0||it.nzh.indexOf(ws[w])>=0;
      for(var k=0;k<it.nal.length&&!ok;k++)if(it.nal[k].indexOf(ws[w])>=0)ok=true;
      if(!ok){all=false;break;}
    }
    if(all&&(!best||best.score<66))best={score:66,tag:'学名',key:it.lat};
  }
  return best;
}
function lev(a,b){
  a=String(a);b=String(b);
  if(a===b)return 0;
  var la=a.length,lb=b.length;
  if(Math.abs(la-lb)>2)return 9;
  var pd=[],i,j,prev,cost;
  for(j=0;j<=lb;j++)pd[j]=j;
  for(i=1;i<=la;i++){
    prev=pd[0];pd[0]=i;
    for(j=1;j<=lb;j++){
      cost=a.charAt(i-1)===b.charAt(j-1)?0:1;
      var t=Math.min(pd[j]+1,pd[j-1]+1,prev+cost);
      prev=pd[j];pd[j]=t;
    }
  }
  return pd[lb];
}
/* 拼写容错：按词算编辑距离（长词 ≤2，短词 ≤1），整串前缀也直接认 */
function spNear(q,limit){
  var qn=q.split(' '),out=[];
  function tol(s){return s.length>=10?3:(s.length>=6?2:(s.length>=3?1:0));}
  spIndex().forEach(function(it){
    var cands=[{n:it.nzh,tag:'中文名'}].concat(it.nal.map(function(a){return {n:a,tag:'别名'};}));
    cands.push({n:it.nlat,tag:'学名'});
    var best=null;
    for(var i=0;i<cands.length;i++){
      var c=cands[i];
      if(!c.n)continue;
      if(c.n===q||(q.length>=2&&c.n.indexOf(q)===0)){best={d:0,tag:c.tag};break;}
      var ct=c.n.split(' '),total=0,okAll=true;
      for(var a=0;a<qn.length;a++){
        var md=9;
        for(var j=0;j<ct.length;j++){var d=lev(qn[a],ct[j]);if(d<md)md=d;}
        if(md>tol(qn[a])){okAll=false;break;}
        total+=md;
      }
      if(okAll&&total>0&&(!best||total<best.d))best={d:total,tag:c.tag};
    }
    if(best)out.push({it:it,d:best.d,tag:best.tag});
  });
  out.sort(function(a,b){return a.d-b.d||a.it.nzh.length-b.it.nzh.length;});
  return out.slice(0,limit||5);
}
function spSearch(q){
  q=spNorm(q);
  if(!q)return [];
  var out=[];
  spIndex().forEach(function(it){
    var m=spMatch(it,q);
    if(m)out.push({it:it,score:m.score,tag:m.tag,key:m.key});
  });
  out.sort(function(a,b){return b.score-a.score||a.it.nzh.length-b.it.nzh.length;});
  return out;
}
/* ---------- 本地历史（仅存浏览器，不参与学习进度） ---------- */
function spHistGet(){
  try{var r=JSON.parse(localStorage.getItem(SP_HIST_KEY)||'[]');return Array.isArray(r)?r.slice(0,SP_HIST_MAX):[];}catch(e){return [];}
}
function spHistPush(w){
  w=String(w||'').trim();if(!w)return;
  var h=spHistGet().filter(function(x){return x!==w;});h.unshift(w);
  try{localStorage.setItem(SP_HIST_KEY,JSON.stringify(h.slice(0,SP_HIST_MAX)));}catch(e){}
}
/* ---------- 渲染 ---------- */
function spHi(t,q){
  t=String(t==null?'':t);
  if(!q)return esc(t);
  try{
    var rx=new RegExp('('+q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig');
    return t.split(rx).map(function(seg,i){return i%2?'<mark class="sp-mark">'+esc(seg)+'</mark>':esc(seg);}).join('');
  }catch(e){return esc(t);}
}
function spThumb(sp){
  var p=mainPhoto(sp);
  if(p&&p.t)return '<img class="sp-thumb" src="'+esc(p.t)+'" alt="" title="'+esc(p.author+' · '+p.license+' · 许可详情见标本卡')+'" loading="lazy" onerror="this.style.display=\'none\'">';
  return '<span class="sp-thumb sp-thumb-ph">'+esc(sp.zh.charAt(0))+'</span>';
}
function spFiltered(){
  return spRaw.filter(function(r){
    var sp=r.it.sp;
    if(spState.state==='prot'&&!sp.prot)return false;
    if(spState.state==='learned'&&!isLearned(sp.id))return false;
    if(spState.state==='new'&&isLearned(sp.id))return false;
    if(spState.fam!=='all'&&r.it.fam!==spState.fam)return false;
    if(spState.prov!=='all'&&r.it.prov.indexOf(spNorm(spState.prov))<0)return false;
    return true;
  });
}
function spOpen(){spResults.hidden=false;spInput.setAttribute('aria-expanded','true');}
function hideSpHits(){spResults.hidden=true;spCur=-1;spInput.setAttribute('aria-expanded','false');}
function spRowHtml(sp,q,i,tag,key){
  var learnt=isLearned(sp.id);
  return '<button type="button" class="sp-hit" role="option" id="spHit'+i+'" data-i="'+i+'" aria-selected="false">'+
    spThumb(sp)+
    '<span class="sp-main"><span class="sp-hit-top"><b>'+spHi(sp.zh,q)+'</b>'+
    (isFav(sp.id)?'<span class="sp-hit-fav" title="已收藏">★</span>':'')+
    '<i>'+spHi(sp.latin,q)+'</i>'+
    (sp.prot?'<em class="sp-hit-learned" style="color:#e0b76a;border-color:rgba(224,183,106,.4)">'+esc(sp.prot)+'</em>':'')+
    (learnt?'<em class="sp-hit-learned">已学</em>':'<em class="sp-hit-new">新种</em>')+'</span>'+
    '<span class="sp-hit-meta">'+spHi(sp.fam,q)+' · '+esc(TYPES[sp.type]||'')+
      (tag==='别名'?' · <span class="sp-hit-alias">俗称「'+esc(key)+'」</span>':'')+'</span>'+
    '<span class="sp-hit-dist">分布：'+esc(spDistText(sp))+'</span></span></button>';
}
function spIdleHtml(){
  var hist=spHistGet();
  var fams={};SPECIES.forEach(function(s){var f=famOf(s);fams[f]=(fams[f]||0)+1;});
  var topFams=Object.keys(fams).sort(function(a,b){return fams[b]-fams[a];}).slice(0,7);
  var h='';
  if(hist.length){
    h+='<p class="sp-sec">最近搜索<button type="button" data-clr="1">清空</button></p>'+
      '<div class="sp-chips">'+hist.map(function(w){return '<button type="button" class="sp-word" data-w="'+esc(w)+'">'+esc(w)+'</button>';}).join('')+'</div>';
  }
  h+='<p class="sp-sec">常用树种</p><div class="sp-chips">'+
    SP_HOT.filter(function(w){return hist.indexOf(w)<0;}).map(function(w){return '<button type="button" class="sp-word" data-w="'+w+'">'+w+'</button>';}).join('')+'</div>';
  h+='<p class="sp-sec">按科浏览</p><div class="sp-chips">'+
    topFams.map(function(f){return '<button type="button" class="sp-word" data-w="'+esc(f)+'">'+esc(f)+'<span style="opacity:.5;margin-left:4px">'+fams[f]+'</span></button>';}).join('')+'</div>';
  return h;
}
function renderSpPanel(){
  var q=String(spInput.value||'').trim();
  spState.q=q;spCur=-1;
  if(!q){
    spRaw=[];spRows=[];
    spResults.innerHTML=spIdleHtml();
    spOpen();
    return;
  }
  spRaw=spSearch(q);
  var list=spFiltered();
  var nq=spNorm(q);
  var kbLink='<div class="sp-chips"><button type="button" class="sp-word" data-kb-search>在知识库与名录中搜索 →</button></div>';
  if(!spRaw.length){
    var near=spNear(nq,5);
    var nearHtml=near.length?('<div class="sp-chips">'+near.map(function(x){
      return '<button type="button" class="sp-word" data-w="'+esc(x.it.sp.zh)+'">'+esc(x.it.sp.zh)+'<span style="opacity:.55;margin-left:4px">'+(x.tag==='别名'?esc(x.name):esc(x.it.sp.latin.split(' ')[0]))+'</span></button>';
    }).join('')+'</div>'):'';
    spResults.innerHTML='<p class="sp-none"><b>没有匹配「'+esc(q)+'」的树种</b>换个写法试试：中文名、拉丁学名、科名或俗名（如「白果」「马褂木」）</p>'+
      (nearHtml?'<p class="sp-sec">相近名称</p>'+nearHtml:'')+
      '<p class="sp-sec">按科浏览</p><div class="sp-chips">'+
      ['松科','柏科','杨柳科','壳斗科','木兰科','樟科','豆科','禾本科'].map(function(f){return '<button type="button" class="sp-word" data-w="'+f+'">'+f+'</button>';}).join('')+'</div>'+kbLink;
    spRows=[];spOpen();spClear.hidden=false;
    return;
  }
  if(!list.length){
    spResults.innerHTML='<p class="sp-none"><b>有 '+spRaw.length+' 种命中，但都被当前筛选挡住了</b>放宽「科 / 省域 / 学习状态」再试</p>'+
      '<div class="sp-chips"><button type="button" class="sp-word" data-reset="1">清除筛选</button></div>'+kbLink;
    spRows=[];spOpen();return;
  }
  /* 筛选条：候选科、省域只取当前命中集合里出现过的；命中很少时收起，选过一次筛选就保留 */
  var famSet={},provSet={};
  spRaw.forEach(function(r){famSet[r.it.fam]=1;r.it.prov.forEach(function(p){provSet[p]=1;});});
  var famList=Object.keys(famSet).sort();
  var provList=Object.keys(provSet).sort();
  var hasFilter=spState.state!=='all'||spState.fam!=='all'||spState.prov!=='all';
  var filters='';
  if(spRaw.length>5||hasFilter){
    var chips=[['all','全部'],['prot','保护'],['learned','已学'],['new','未学']].map(function(t){
      return '<button type="button" class="sp-chip'+(spState.state===t[0]?' on':'')+'" data-st="'+t[0]+'">'+t[1]+'</button>';
    }).join('');
    filters='<div class="sp-filters">'+chips+
      (famList.length>1?'<select class="sp-sel" id="spFam" aria-label="按科筛选"><option value="all">全部科</option>'+famList.map(function(f){return '<option'+(spState.fam===f?' selected':'')+'>'+esc(f)+'</option>';}).join('')+'</select>':'')+
      (provList.length>1?'<select class="sp-sel" id="spProv" aria-label="按分布省域筛选"><option value="all">全部省域</option>'+provList.map(function(p){return '<option'+(spState.prov===p?' selected':'')+'>'+esc(p)+'</option>';}).join('')+'</select>':'')+
      '</div>';
  }
  var cap=48,shown=list.slice(0,cap),html='',idx=0;
  spRows=[];
  if(list.length>5){
    var byFam={};
    shown.forEach(function(r){(byFam[r.it.fam]=byFam[r.it.fam]||[]).push(r);});
    Object.keys(byFam).sort(function(a,b){return byFam[b].length-byFam[a].length||a.localeCompare(b,'zh');}).forEach(function(f){
      html+='<p class="sp-group">'+esc(f)+'<span>'+byFam[f].length+' 种</span></p>';
      byFam[f].forEach(function(r){spRows.push(r.it.sp);html+=spRowHtml(r.it.sp,q,idx++,r.tag,r.key);});
    });
  } else {
    shown.forEach(function(r){spRows.push(r.it.sp);html+=spRowHtml(r.it.sp,q,idx++,r.tag,r.key);});
  }
  html+='<p class="sp-res-head">共 '+list.length+' 种'+(list.length!==spRaw.length?'（筛自 '+spRaw.length+' 种）':'')+' · 点一项：地图标出分布，详情页列出处芯片</p>'+
    (list.length>cap?'<p class="sp-more">还有 '+(list.length-cap)+' 种，继续输入或选筛选可缩小范围</p>':'');
  spResults.innerHTML=filters+html+kbLink;
  spClear.hidden=false;
  spOpen();
}
function markSpCur(){
  Array.prototype.forEach.call(spResults.querySelectorAll('.sp-hit'),function(b){
    var on=+b.dataset.i===spCur;
    b.classList.toggle('cur',on);
    b.setAttribute('aria-selected',on?'true':'false');
  });
  var b=spResults.querySelector('.sp-hit.cur');
  if(b){spInput.setAttribute('aria-activedescendant',b.id);if(b.scrollIntoView)b.scrollIntoView({block:'nearest'});}
  else spInput.removeAttribute('aria-activedescendant');
}
function pickSpecies(sp){
  if(!sp)return;
  clearBeltMode();
  regionRequest++;
  hideSpHits();
  spInput.value=sp.zh;
  spClear.hidden=false;
  if(spDock.contains(document.activeElement))document.activeElement.blur();
  spHistPush(sp.zh);
  curSpecies=sp;
  Sound.open();
  var names=provNames(sp),codes=[];
  names.forEach(function(k){var a=provCodeMap()[k];if(a)codes.push(a);});
  CN3D.setDist(codes);
  /* 先把地图退回国级，分布高亮才落在国级版图上 */
  if(CN3D.stack&&CN3D.stack().length>1){
    CN3D.gotoPath(['100000'],function(){ paintSpecies(sp,names,codes); });
  } else paintSpecies(sp,names,codes);
}
function paintSpecies(sp,names,codes){
    $('#drawerRealm').textContent='中国树木志 · 树种检索';
  $('#drawerTitle').textContent=sp.zh;
  $('#drawerEn').textContent=sp.latin+' · '+sp.fam+' · '+TYPES[sp.type];
  $('#drawerBack').hidden=true;
  var pcm=provCodeMap();
  var chips=names.map(function(k){
    var a=pcm[k];
    return '<button type="button" class="sp-prov'+(a?'':' off')+'" data-a="'+(a||'')+'" data-n="'+esc(k)+'"'+(a?'':' title="该省暂无可下钻的区划数据"')+'>'+esc(k)+'</button>';
  }).join('');
  var vol=sp.frps?'FRPS 第 '+sp.frps+' 卷':'植物智物种百科';
  var html='<div class="prov-climate sp-focus">'+
    '<div><dt>分布地区</dt><dd>'+(names.length?names.length+' 个省级单元':'境外分布')+'</dd></div>'+
    '<div><dt>地图高亮</dt><dd>'+(codes.length?codes.length+' 块已点亮':'暂无国级分块')+'</dd></div>'+
    '<div><dt>保护级别</dt><dd>'+(sp.prot||'未列入国家级保护名录')+'</dd></div>'+
    '<div><dt>成树高度</dt><dd>'+sp.h+'</dd></div>'+
    '<p class="prov-src">分布地区依志书产地记载与植物智物种分布页整理；点省份可跳转到该省树种名录。</p></div>'+
    (names.length?'<div class="sp-prov-row">'+chips+'</div>':'')+
    '<p class="prov-sum"><b>'+esc(sp.zh)+'</b>（'+esc(sp.latin)+'）分布：'+esc(sp.dist||spDistText(sp,99))+
      ' · 产地依据 '+vol+'。</p>'+
    '<div class="kb-chips">'+srcChips([{t:'植物智 · 物种分布页',u:'https://www.iplant.cn/info/'+encodeURIComponent(sp.latin)+'?t=f'},{t:'FRPS 志书原文',u:srcFor(sp)[1].u}])+'</div>'+
    '<div class="sp-fav-row"><button type="button" class="btn ghost sm" id="spFavBtn">☆ 收藏</button>'+
      '<small>收进个人中心的「收藏库」，随时翻回来对照</small></div>';
  $('#drawerNote').innerHTML=html;
  $('#spFavBtn').onclick=function(){toggleFav(sp.id);};
  syncFavBtn();
  /* 同域树种：与它共享分布省域最多的几种 */
  var rel=SPECIES.filter(function(s){return s!==sp&&s.pv&&s.pv.length;}).map(function(s){
    var ov=0;names.forEach(function(k){if(provNames(s).indexOf(k)>=0)ov++;});
    return {sp:s,ov:ov};
  }).filter(function(x){return x.ov>0;}).sort(function(a,b){return b.ov-a.ov||a.sp.zh.length-b.sp.zh.length;}).slice(0,10).map(function(x){return x.sp;});
  currentList=rel;
  drawerList.innerHTML=rel.length?'<p class="sp-rel-head">同域树种 · 与它共享分布省域的 '+rel.length+' 种</p>':'';
  rel.forEach(function(s){drawerList.appendChild(spCard(s));});
  drawer.classList.add('open');
  document.body.classList.add('drawer-open');
  refit();
  drawerList.scrollTop=0;syncDrawerFade();
  Array.prototype.forEach.call($('#drawerNote').querySelectorAll('.sp-prov'),function(b){
    b.addEventListener('click',function(){
      var a=b.dataset.a,n=b.dataset.n,full=n;
      if(!a){toast(n+' 暂无下级区划数据');return;}
      try{CN3D.regions().forEach(function(r){if(r.l==='province'&&String(r.a)===a)full=r.n;});}catch(e){}
      Sound.click();
      var atlas=$('#atlas');
      var top=atlas.getBoundingClientRect().top;
      if(top<-40||top>120)atlas.scrollIntoView({behavior:'smooth',block:'start'});
      CN3D.gotoPath(['100000',a],function(ok){
        if(!ok){toast(n+' 暂无下级区划数据 · 先看省级树种');return;}
        openRegion({a:a,n:full,l:'province'});
      });
    });
  });
}
var searchDataPending=false;
function loadSearchData(){
  if(COV||searchDataPending)return;
  searchDataPending=true;
  var status=document.createElement('p');status.className='sp-sec';status.setAttribute('role','status');status.textContent='正在补充完整树种与分布索引…';spResults.appendChild(status);
  ensureCoverage().then(function(){
    searchDataPending=false;
    if(!spResults.hidden)renderSpPanel();
  }).catch(function(){
    searchDataPending=false;
    status.textContent='完整索引加载失败，当前仅搜索内置精选；重新点击搜索框可重试。';
  });
}
spInput.addEventListener('input',function(){
  spState.state='all';spState.fam='all';spState.prov='all';
  spClear.hidden=!this.value;
  renderSpPanel();loadSearchData();
});
spInput.addEventListener('focus',function(){
  spState.state='all';spState.fam='all';spState.prov='all';
  renderSpPanel();loadSearchData();
});
spInput.addEventListener('click',function(){if(spResults.hidden)renderSpPanel();loadSearchData();});
spInput.addEventListener('keydown',function(e){
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    if(spResults.hidden){renderSpPanel();return;}
    if(!spRows.length)return;
    e.preventDefault();e.stopPropagation();
    spCur=(spCur+(e.key==='ArrowDown'?1:-1)+spRows.length)%spRows.length;
    markSpCur();
  } else if(e.key==='Enter'){
    if(spResults.hidden||!spRows.length)return;
    var pick=spRows[spCur>=0?spCur:0];
    if(pick){e.preventDefault();Sound.open();pickSpecies(pick);}
  } else if(e.key==='Escape'){
    if(!spResults.hidden){hideSpHits();e.stopPropagation();}
  }
});
spClear.addEventListener('click',function(e){
  e.preventDefault();e.stopPropagation();
  spInput.value='';spClear.hidden=true;
  spState.state='all';spState.fam='all';spState.prov='all';
  renderSpPanel();spInput.focus();
});
spResults.addEventListener('click',function(e){
  if(e.target.closest('[data-kb-search]')){
    kbSearch.value=spState.q;
    setKbMode(spRaw.length?'kb':'cat');
    kbSearch.dispatchEvent(new Event('input'));
    hideSpHits();
    $('#kb').scrollIntoView({block:'start'});
    kbSearch.focus({preventScroll:true});
    return;
  }
  var hit=e.target.closest('.sp-hit');
  if(hit){Sound.click();pickSpecies(spRows[+hit.dataset.i]);return;}
  var st=e.target.closest('.sp-chip[data-st]');
  if(st){Sound.click();spState.state=st.dataset.st;renderSpPanel();return;}
  var w=e.target.closest('.sp-word');
  if(w){
    if(w.dataset.reset){spState.state='all';spState.fam='all';spState.prov='all';renderSpPanel();return;}
    if(w.dataset.clr){Sound.click();try{localStorage.removeItem(SP_HIST_KEY);}catch(err){}renderSpPanel();return;}
    if(w.dataset.w){
      Sound.click();spInput.value=w.dataset.w;spClear.hidden=false;
      spState.state='all';spState.fam='all';spState.prov='all';
      renderSpPanel();spInput.focus();return;
    }
  }
});
spResults.addEventListener('change',function(e){
  if(e.target.id==='spFam'){spState.fam=e.target.value;Sound.click();renderSpPanel();}
  else if(e.target.id==='spProv'){spState.prov=e.target.value;Sound.click();renderSpPanel();}
});
spResults.addEventListener('mousedown',function(e){
  /* 点下拉/按钮时不要让输入框先失焦把面板收起 */
  if(e.target.closest('.sp-sel,.sp-chip,.sp-word,.sp-sec button'))e.preventDefault();
});
spDock.addEventListener('focusout',function(e){
  if(!spDock.contains(e.relatedTarget))hideSpHits();
});
document.addEventListener('click',function(e){
  if(!spDock.contains(e.target))hideSpHits();
});
document.addEventListener('keydown',function(e){
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
    var t=e.target.tagName;
    if(t==='INPUT'||t==='TEXTAREA'||t==='SELECT')return;
    var box=spDock.getBoundingClientRect();
    if(box.bottom<=0||box.top>=window.innerHeight)return;
    e.preventDefault();spInput.focus();spInput.select();
  }
});
function refreshLearnedBadges(){renderKb();
  if(drawer.classList.contains('open')&&curRegion&&curSpecies===null)openRegion(curRegion);}

/* ---------- 知识库 ---------- */
var kbGrid=$('#kbGrid'),kbSearch=$('#kbSearch'),kbProv=$('#kbProv'),kbFam=$('#kbFam'),kbProt=$('#kbProt');
var kbProtFilter='all',kbActivated=false;
function buildKbControls(){
  var provs={};registry().forEach(function(s){(s.pv||[]).forEach(function(p){provs[normProv(p)]=1;});});
  var pk=Object.keys(provs).sort();
  kbProv.innerHTML='<option value="all">全部分布省份</option>'+pk.map(function(p){return '<option>'+p+'</option>';}).join('');
  var fams={};registry().forEach(function(s){fams[s.fam]=1;});
  kbFam.innerHTML='<option value="all">全部科</option>'+Object.keys(fams).sort().map(function(f){return '<option>'+f+'</option>';}).join('');
  [['all','全部'],['p1','国家一级'],['p2','国家二级']].forEach(function(t){
    var b=document.createElement('button');b.className='chip'+(kbProtFilter===t[0]?' active':'');b.textContent=t[1];b.dataset.t=t[0];
    b.onclick=function(){Sound.click();kbProtFilter=t[0];setActive(kbProt,b);renderKb();};
    kbProt.appendChild(b);
  });
  if(buildKbControls.bound)return;
  buildKbControls.bound=1;
  kbSearch.addEventListener('input',function(){
    if(kbClear)kbClear.hidden=!kbSearch.value;
    renderKb();
    clearTimeout(kbCatTimer);
    kbCatTimer=setTimeout(function(){if(window.catApplyQuery)window.catApplyQuery(kbSearch.value);},140);
  });
  kbProv.onchange=function(){Sound.click();renderKb();};
  kbFam.onchange=function(){Sound.click();renderKb();};
}
/* 知识库数据热更新后重铺筛选器：选择项、搜索词、保护级别都保住，只换掉数据源 */
function rebuildKbControls(){
  var q=kbSearch.value,pv=kbProv.value,fm=kbFam.value;
  kbProv.innerHTML='';kbFam.innerHTML='';kbProt.innerHTML='';
  buildKbControls();
  function pick(sel,val){for(var i=0;i<sel.options.length;i++)if(sel.options[i].value===val){sel.value=val;return;}}
  pick(kbProv,pv);pick(kbFam,fm);kbSearch.value=q;
  if(kbClear)kbClear.hidden=!q;
}
/* 供 kb-live.js 调用：SPECIES 已被就地改写，把索引和界面同步过来 */
window.kbAfterSync=function(touched,added){
  _reg=null;
  SP_BY_ID={};SPECIES.forEach(function(s){SP_BY_ID[s.id]=s;});
  SP_BY_COUNTRY={};
  SPECIES.forEach(function(s){(s.cc||['156']).forEach(function(c){(SP_BY_COUNTRY[c]=SP_BY_COUNTRY[c]||[]).push(s);});});
  _spIx=null;spRaw=[];
  rebuildKbControls();renderKb();
  if(spInput&&spInput.value&&!spResults.hidden)renderSpPanel();
  return {n:registry().length,touched:touched,added:added};
};
function kbFiltered(){
  var q=spNorm(kbSearch.value),pv=kbProv.value,fm=kbFam.value;
  var hits=q?new Set(spSearch(q).map(function(r){return r.it.sp.id;})):null;
  return registry().filter(function(sp){
    if(kbProtFilter!=='all'&&sp.pc!==kbProtFilter)return false;
    if(fm!=='all'&&sp.fam!==fm)return false;
    if(pv!=='all'&&!(sp.pv||[]).some(function(p){return normProv(p)===pv;}))return false;
    return !hits||hits.has(sp.id);
  });
}
function renderKb(){
  if(!kbActivated){$('#kbCount').textContent='进入本节后按需加载知识卡与影像。';return;}
  var list=kbFiltered();
  $('#kbCount').textContent='共 '+list.length+' 种 · 每条表述附官方出处芯片';
  kbGrid.innerHTML='';
  if(!list.length){kbGrid.innerHTML='<p class="lib-none">没有匹配的树种，换个关键词或筛选条件试试。</p>';return;}
  list.forEach(function(sp){
    var S=srcFor(sp);
    var ph=mainPhoto(sp);
    var card=document.createElement('article');card.className='kb-card';
    card.innerHTML=
      '<header class="kb-head">'+(ph?'<img loading="lazy" src="'+(ph.t||ph.f)+'" alt="'+sp.zh+'真实摄影" onerror="this.remove()">':'')+
      '<div><b>'+sp.zh+'</b><i>'+sp.latin+'</i><small>'+sp.fam+' · '+sp.gen+' · '+TYPES[sp.type]+'</small></div>'+
      protBadge(sp,true)+'</header>'+(ph?photoCredit(ph):photoSourceLink(sp))+
      '<div class="kb-row"><h4>形态特征</h4><p>'+sp.morph+'</p><div class="kb-chips">'+srcChips([S[0],S[1]])+'</div></div>'+
      '<div class="kb-row"><h4>分布与生境</h4><p>'+sp.dist+'</p><div class="kb-chips">'+srcChips([S[2],S[4]])+'</div></div>'+
      '<div class="kb-row"><h4>价值与用途</h4><p>'+sp.use+'</p><div class="kb-chips">'+srcChips([S[0],S[5],S[6]])+'</div></div>'+
      (sp.prot?'<div class="kb-row"><h4>保护级别</h4><p>'+sp.prot+'</p><div class="kb-chips">'+srcChips([protSrc()])+'</div></div>':'')+
      '<footer class="kb-foot"><button class="btn ghost kb-open">标本卡 →</button>'+
      (sp.pv?'<small>分布：'+sp.pv.slice(0,6).join('、')+(sp.pv.length>6?' 等 '+sp.pv.length+' 省':'')+'</small>':'')+'</footer>';
    card.querySelector('.kb-open').onclick=function(){Sound.open();openDetail(sp,list,this);};
    kbGrid.appendChild(card);
  });
}

/* ---------- 知识库 × 名录：同节双视图，检索同库 ---------- */
var kbClear=$('#kbClear'),kbCatTimer=null;
function setKbMode(m){
  var sec=$('#kb');if(!sec)return;
  var isK=m==='kb';
  sec.dataset.mode=m;
  var bk=$('#modeKb'),bc=$('#modeCat');
  bk.classList.toggle('is-on',isK);bc.classList.toggle('is-on',!isK);
  bk.setAttribute('aria-selected',isK?'true':'false');
  bc.setAttribute('aria-selected',isK?'false':'true');
  $('#kbPaneKb').hidden=!isK;
  $('#kbPaneCat').hidden=isK;
  if(isK)loadKnowledgeData();else ensureCatalog();
}
$('#modeKb').onclick=function(){Sound.click();setKbMode('kb');};
$('#modeCat').onclick=function(){Sound.click();setKbMode('cat');};
if(kbClear)kbClear.onclick=function(){
  kbSearch.value='';kbClear.hidden=true;
  renderKb();
  if(window.catApplyQuery)window.catApplyQuery('');
  kbSearch.focus();
};
/* 旧版 #catalog 深链：落到融合节的名录视图 */
if(location.hash==='#catalog'){
  try{history.replaceState(null,'','#kb');}catch(e){location.hash='#kb';}
  setKbMode('cat');
}

/* ---------- 账号底座（必须先于玩家存档初始化） ---------- */
var STORAGE_OK=(function(){try{var k='__flora_probe__';localStorage.setItem(k,'1');localStorage.removeItem(k);return true;}catch(e){return false;}})();
var ACCOUNTS=lsGet('flora-accounts',null)||{users:[],cur:null};
function saveAccounts(){lsSet('flora-accounts',ACCOUNTS);}
/* 多标签 / 重新打开时，把内存账号表对齐到 localStorage，免得拿着陈旧名单报"没有这个账号" */
function syncAccounts(){
  var fresh=lsGet('flora-accounts',null);
  if(fresh&&Array.isArray(fresh.users)){ACCOUNTS.users=fresh.users;ACCOUNTS.cur=fresh.cur||null;}
}
function acctHash(s){                       /* djb2 数值散列，仅作"不存明文"用，非加密强度 */
  var h=5381,i;
  for(i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))|0;
  return 'h'+(h>>>0).toString(36);
}
function acctHashLegacy(s){                 /* 旧版误把字符码转字符串拼接，保留以兼容已注册账号 */
  var h=5381,i;
  for(i=0;i<s.length;i++)h=((h<<5)+h+String(s.charCodeAt(i)))|0;
  return 'h'+(h>>>0).toString(36);
}
function acctVerify(acc,pw){
  var h=acctHash(pw);
  if(acc.p===h)return true;
  if(acc.p===acctHashLegacy(pw)){acc.p=h;saveAccounts();return true;}   /* 命中旧散列就地升级 */
  return false;
}
function acctNorm(u){return String(u||'').replace(/\s+/g,'').toLowerCase();}
function acctFind(u){
  u=acctNorm(u);
  if(!u)return null;
  for(var i=0;i<ACCOUNTS.users.length;i++)if(acctNorm(ACCOUNTS.users[i].u)===u)return ACCOUNTS.users[i];
  return null;
}

/* ---------- 玩家存档 / 排行榜 ---------- */
/* 存档按账号分柜：登录后写 flora-player:<用户名>，未登录写原来的 flora-player（游客位） */
function playerKey(){return ACCOUNTS.cur?'flora-player:'+ACCOUNTS.cur:'flora-player';}
function learnedKey(){return ACCOUNTS.cur?'flora-learned:'+ACCOUNTS.cur:'flora-learned';}
/* 已学存根随账号走，要等账号底座起来后再加载 */
try{learned=JSON.parse(localStorage.getItem(learnedKey())||'{}');}catch(e){}
function blankPlayer(){return {name:'',points:0,earned:0,speedSum:0,speedN:0,passes:{},seeds:[],trees:[],fav:[],wrongBook:[],items:{},study:0,best:{}};}
/* ---- 小世界生长模型：真实发育阶段 + 道具催长 + 蓄积量 + 树龄 ---- */
/* 树种真实发育：种子 → 萌芽(子叶出土) → 幼苗(真叶初展) → 幼树(木质化速生) → 冠木(满冠结实) */
var STAGES=[{n:'种子',cap:0.04},{n:'萌芽',cap:0.12},{n:'幼苗',cap:0.30},{n:'幼树',cap:0.62},{n:'冠木',cap:1}];
var STAGE_DESC=[
  '一枚沉睡的种子，胚根待水而动——只有水分能唤醒它。',
  '胚根突破种皮，子叶顶土展开，第一抹绿意在呼吸。',
  '真叶初展，苗茎细弱，根系正在扩张，需光需肥。',
  '主干木质化立起，侧枝层层分展，树冠雏形初现，进入速生期。',
  '冠木参天：满冠叶幕、随风摇曳、开花结实，蓄积量达峰值。'
];
var GROW_PER_STAGE=100;
/* 各阶段起始树龄（年）与阶段内树龄跨度：树龄＝阶段基准＋生长值占比×跨度 */
var STAGE_AGE=[0,0.5,2,6,15], STAGE_SPAN=[0.5,1.5,4,9,10];
/* 续养：冠木之后仍可继续养大，每级积分 ×5，树高与树龄同步增长 */
var BOOST_BASE=10, BOOST_FACTOR=5, BOOST_AGE=10, BOOST_HEIGHT=0.16, BOOST_VOL=0.35;
/* 道具＝树木生长的必需物质：越珍贵单价越高、单位积分催长越多；min 为可使用的最低阶段 */
var ITEMS=[
  {id:'water',n:'水',icon:'💧',cost:2,grow:20,min:0,desc:'生命之源 · 萌发唯一所需'},
  {id:'sun',n:'阳光',icon:'☀️',cost:3,grow:32,min:1,desc:'光合能量 · 萌芽后必需'},
  {id:'fert',n:'肥料',icon:'🌿',cost:5,grow:55,min:2,desc:'氮磷钾 · 幼苗拔高'},
  {id:'humus',n:'腐殖土',icon:'🍂',cost:8,grow:90,min:2,desc:'改良根际 · 幼树壮干'},
  {id:'auxin',n:'生长素',icon:'🧪',cost:14,grow:160,min:3,desc:'稀有催长 · 冲刺冠木'}
];
var ITEM_BY={};ITEMS.forEach(function(it){ITEM_BY[it.id]=it;});
function speciesHeight(sp){var m=String(sp.h||'').match(/(\d+(?:\.\d+)?)/);if(m)return parseFloat(m[1]);return {gym:30,palm:15,fern:6,bamboo:12}[sp.type]||20;}
/* 成熟蓄积量估算：形数 × 断面积 × 树高 的简化式（m³），随树高非线性增大 */
function matureVolume(sp){var H=speciesHeight(sp);return 0.00007*Math.pow(H,2.8);}
function treeVolume(tr){
  var sp=SP_BY_ID[tr.sp];if(!sp)return 0;
  var L=Math.max(0,Math.min(1,((tr.stage||0)+(tr.g||0)/GROW_PER_STAGE)/STAGES.length));
  var v=matureVolume(sp)*Math.pow(L,2.6);
  var ex=tr.ex||0;
  if(ex)v*=1+BOOST_VOL*ex;   /* 续养后树更高更粗，蓄积量同步上升 */
  return v;
}
/* 树龄（年）：阶段基准 + 阶段内进度 + 续养级数 */
function treeAge(tr){
  var st=Math.max(0,Math.min(STAGES.length-1,tr.stage||0));
  var g=Math.max(0,Math.min(1,(tr.g||0)/GROW_PER_STAGE));
  var age=STAGE_AGE[st]+STAGE_SPAN[st]*g;
  if(st>=STAGES.length-1)age+=(tr.ex||0)*BOOST_AGE;
  return age;
}
function manorVolume(p){var v=0;(p.trees||[]).forEach(function(t){v+=treeVolume(t);});return v;}
function manorAge(p){var a=0;(p.trees||[]).forEach(function(t){a+=treeAge(t);});return a;}
/* 续养一级要多少积分：10 → 50 → 250 → 1250 …… 每级 ×5 */
function boostCost(tr){return Math.round(BOOST_BASE*Math.pow(BOOST_FACTOR,tr.ex||0));}
var player=lsGet(playerKey(),null)||blankPlayer();
function savePlayer(){lsSet(playerKey(),player);boardPush();}
function normalizePlayer(p){
  if(p.plots&&!p.trees){
    var PRESET=[[18,12],[-24,30],[52,-6],[-58,-18],[8,42],[-30,-38]];
    p.trees=p.plots.map(function(pl,i){return pl?{sp:pl.sp,stage:pl.stage,lon:PRESET[i][0],lat:PRESET[i][1]}:null;}).filter(Boolean);
    delete p.plots;
  }
  if(!p.trees)p.trees=[];
  if(!p.fav)p.fav=[];
  if(!Array.isArray(p.wrongBook))p.wrongBook=[];
  if(!p.items||typeof p.items!=='object')p.items={};
  if(!p.best||typeof p.best!=='object')p.best={};
  p.trees=p.trees.filter(function(t){return SP_BY_ID[t.sp];});
  p.trees.forEach(function(t){
    if(typeof t.stage!=='number')t.stage=0;
    t.stage=Math.max(0,Math.min(STAGES.length-1,t.stage));
    if(typeof t.g!=='number')t.g=0;
    t.g=Math.max(0,Math.min(GROW_PER_STAGE,t.g));
    if(typeof t.ex!=='number')t.ex=0;
    t.ex=Math.max(0,Math.min(12,Math.floor(t.ex)));
  });
  p.seeds=(p.seeds||[]).filter(function(id){return SP_BY_ID[id];});
  p.fav=p.fav.filter(function(id){return SP_BY_ID[id];});
  return p;
}
normalizePlayer(player);savePlayer();

/* ---------- 排行榜：按账号聚合，多标签实时 ---------- */
/* 纯静态站没有服务端，"后台用户数据"就是本机各账号的存档：
   登录用户在 flora-player:<用户名> 下各有一份，榜单直接按账号聚合（不再有预置机器人）。
   任何一次 savePlayer 都会用 BroadcastChannel + storage 事件通知别的标签页重画。 */
var BC=null;try{BC=new BroadcastChannel('flora-board');}catch(e){}
var BOARD={dur:60};
function boardRows(){
  var rows=[],users=(typeof ACCOUNTS!=='undefined'&&ACCOUNTS.users)||[];
  users.forEach(function(u){
    var p=null;
    try{p=JSON.parse(localStorage.getItem('flora-player:'+u.u)||'null');}catch(e){}
    if(!p)return;
    rows.push({u:u.u,pts:p.points||0,best:p.best||{},seeds:(p.seeds||[]).length,
      trees:(p.trees||[]).length,me:!!ACCOUNTS.cur&&ACCOUNTS.cur===u.u});
  });
  rows.sort(function(a,b){return (b.best[BOARD.dur]||0)-(a.best[BOARD.dur]||0)||b.pts-a.pts||a.u.localeCompare(b.u);});
  return rows;
}
function renderBoard(){
  var head=$('#boardHead'),tb=$('#boardBody'),rows=boardRows();
  head.innerHTML='<tr><th>#</th><th>护林员</th><th>答对</th><th>立木</th></tr>';
  tb.innerHTML='';
  if(!rows.length){
    tb.innerHTML='<tr class="bd-empty"><td colspan="4">还没有账号上榜 —— 登录后在「林间挑战」答题，成绩自动记入</td></tr>';
  }
  rows.slice(0,12).forEach(function(r,i){
    var tr=document.createElement('tr');
    if(r.me)tr.className='me';
    var name=esc(r.u)+(r.me?' <i class="bd-me">我</i>':'');
    tr.innerHTML='<td>'+(i+1)+'</td><td>'+name+'</td><td><b>'+(r.best[BOARD.dur]||0)+'</b></td><td>'+r.trees+'</td>';
    tb.appendChild(tr);
  });
  $('#boardMode').textContent='限时答对榜 · '+Math.round(BOARD.dur/60)+' 分钟';
  $('#boardNote').textContent='固定 '+Math.round(BOARD.dur/60)+' 分钟内答对最多者在前 · 按各账号该时长的最好成绩';
}
function boardPush(){if(BC)BC.postMessage({t:'save'});}
if(BC)BC.onmessage=function(){renderBoard();renderManorBoard();};
window.addEventListener('storage',function(e){
  if(!e.key)return;
  if(e.key==='flora-accounts'){syncAccounts();adoptState();refreshUserViews();return;}
  if(e.key.indexOf('flora-')===0){renderBoard();renderManorBoard();}
});
$('#boardDurs').addEventListener('click',function(e){
  var b=e.target.closest('.bdur');if(!b)return;
  Sound.click();BOARD.dur=+b.dataset.dur;
  Array.prototype.forEach.call(this.children,function(x){x.classList.toggle('on',x===b);});
  renderBoard();
});
/* 榜单跟着存档走：可见时每 2.5 秒对一次，别让"实时"只靠事件 */
setInterval(function(){if(!document.hidden){renderBoard();renderManorBoard();}},2500);

/* ---------- 知识挑战：固定时长、连续出题 ---------- */
var Q={mode:60,left:0,correct:0,wrong:0,answered:0,qs:[],idx:0,locked:false,paused:false,timer:null,endAt:0,lastTick:0,ended:false};
var QT_C=2*Math.PI*16;
var QMODES=[{s:60,n:'1 分钟',sub:'速答热身',hue:'#f5b942'},
  {s:300,n:'5 分钟',sub:'稳定输出',hue:'#7fd8a4'},
  {s:600,n:'10 分钟',sub:'长局耐力',hue:'#b3e5fc'}];
function curMode(){var m=QMODES.filter(function(x){return x.s===Q.mode;})[0];return m||QMODES[0];}
/* 三档时长卡（原关卡卡位换成它）：每张显示该时长自己的最好成绩 */
function buildQuizModes(){
  var g=$('#modeGrid');if(!g)return;g.innerHTML='';
  QMODES.forEach(function(M){
    var b=document.createElement('button');b.type='button';
    b.className='mode-card'+(Q.mode===M.s?' sel':'');
    b.style.setProperty('--lv',M.hue);
    var best=(player.best&&player.best[M.s])||0;
    b.innerHTML='<b>'+M.n+'</b><small>'+M.sub+'</small>'+
      '<span class="mode-best">'+(best?'最好 '+best+' 题':'尚未挑战')+'</span>';
    b.onclick=function(){Sound.click();Q.mode=M.s;buildQuizModes();};
    g.appendChild(b);
  });
}
function showQuizCard(which){
  $('#quizStartCard').hidden=which!=='start';
  $('#quizPlay').hidden=which!=='play';
  $('#quizResult').hidden=which!=='result';
  $('#quizWrongBook').hidden=which!=='wrong';
  syncQuizBook();
}
var wrongBack='start', currentQuestion=null, bookView='wrong';
function quizKey(q){return JSON.stringify([q.kind,q.q,q.o[q.a]]);}
function quizOption(q,id){return q.text?id:SP_BY_ID[id].zh;}
function bookEntry(q){
  var key=quizKey(q), book=player.wrongBook;
  var item=book.find(function(entry){return entry.key===key;});
  if(item)return item;
  item={key:key,q:q.q,o:q.o.map(function(id){return quizOption(q,id);}),a:q.a,why:q.why,src:q.src,misses:0,saved:false};
  book.unshift(item);
  return item;
}
function syncQuizBook(){
  var book=player.wrongBook.filter(function(item){return !/林场|八步沙/.test(item.src&&item.src.t||'');}), wrong=book.filter(function(item){return item.misses>0;}).length;
  ['Start','Play','Result'].forEach(function(place){$('#quizWrong'+place).textContent='错题本（'+wrong+'）';});
  var saved=currentQuestion&&book.some(function(item){return item.key===quizKey(currentQuestion)&&item.saved!==false;});
  $('#quizSaveQuestion').textContent=saved?'已收藏本题':'收藏本题';
  $('#quizSaveQuestion').setAttribute('aria-pressed',String(!!saved));
}
function setQuestionSaved(item,saved){
  item.saved=saved;
  if(!saved&&!item.misses)player.wrongBook=player.wrongBook.filter(function(entry){return entry!==item;});
  savePlayer();syncQuizBook();
}
function recordWrong(q){
  var item=bookEntry(q);
  item.misses++;setQuestionSaved(item,true);
}
function addQuizSource(parent,src){
  if(!src||typeof src.u!=='string'||!/^https:\/\//i.test(src.u))return;
  var link=document.createElement('a');link.href=src.u;link.target='_blank';link.rel='noopener';
  link.className='src-chip';link.textContent=src.t||'查看出处';parent.append(' ',link);
}
function renderWrongBook(){
  var all=player.wrongBook.filter(function(item){return !/林场|八步沙/.test(item.src&&item.src.t||'');}), list=$('#quizWrongList');
  var wrong=all.filter(function(item){return item.misses>0;}), saved=all.filter(function(item){return item.saved!==false;});
  var book=bookView==='wrong'?wrong:saved;
  $('#quizBookWrong').textContent='待复习（'+wrong.length+'）';
  $('#quizBookSaved').textContent='收藏题目（'+saved.length+'）';
  $('#quizBookWrong').setAttribute('aria-pressed',String(bookView==='wrong'));
  $('#quizBookSaved').setAttribute('aria-pressed',String(bookView==='saved'));
  $('#quizWrongSummary').textContent=wrongBack==='play'?'本局继续计时，结束后可在这里重答。':bookView==='wrong'?'答错自动收藏；重答正确后移出待复习，收藏保留。':'收藏的题目可反复练习，不计积分。';
  list.replaceChildren();
  if(!book.length){list.textContent=bookView==='wrong'?'暂无待复习错题。':'还没有收藏题目。';return;}
  book.forEach(function(item){
    var card=document.createElement('details'),title=document.createElement('summary');
    title.textContent=item.q+(item.misses?' · 错 '+item.misses+' 次':'');
    var toggle=document.createElement('button');toggle.type='button';toggle.className='btn ghost sm';
    toggle.textContent=item.saved===false?'收藏本题':'取消收藏';
    toggle.onclick=function(){
      setQuestionSaved(item,item.saved===false);renderWrongBook();
      $(bookView==='wrong'?'#quizBookWrong':'#quizBookSaved').focus();
    };
    card.append(title,toggle);
    if(wrongBack==='play'){list.appendChild(card);return;}
    var options=document.createElement('div'), feedback=document.createElement('p');
    options.className='quiz-options';feedback.className='quiz-feedback';feedback.setAttribute('role','status');
    item.o.forEach(function(text,i){
      var button=document.createElement('button');button.type='button';button.className='q-opt';button.textContent=text;
      button.onclick=function(){
        if(i!==item.a){feedback.className='quiz-feedback bad';feedback.textContent='这次还没答对，再试一次。';return;}
        if(item.misses){item.misses=0;setQuestionSaved(item,item.saved!==false);}
        renderWrongBook();
        feedback.className='quiz-feedback good';feedback.textContent='答对了。'+(item.why||'');addQuizSource(feedback,item.src);
        list.prepend(feedback);feedback.tabIndex=-1;feedback.focus();
      };
      options.appendChild(button);
    });
    card.append(options,feedback);list.appendChild(card);
  });
}
function openWrongBook(from){
  wrongBack=from;bookView='wrong';renderWrongBook();showQuizCard('wrong');$('#quizWrongTitle').focus();
}
['Start','Play','Result'].forEach(function(place){$('#quizWrong'+place).onclick=function(){openWrongBook(place.toLowerCase());};});
$('#quizBookWrong').onclick=function(){bookView='wrong';renderWrongBook();};
$('#quizBookSaved').onclick=function(){bookView='saved';renderWrongBook();};
$('#quizSaveQuestion').onclick=function(){
  if(!currentQuestion)return;
  var item=bookEntry(currentQuestion);setQuestionSaved(item,item.saved===false);
};
$('#quizWrongBack').onclick=function(){showQuizCard(wrongBack);$('#quizWrong'+wrongBack[0].toUpperCase()+wrongBack.slice(1)).focus();};
/* 挑战代号：登录即用账号名；未登录则自动分配「学者+四位不重复数字」，与所有已有账号名不重号 */
function acctNames(){
  var set={},users=ACCOUNTS.users||[];
  for(var i=0;i<users.length;i++)if(users[i]&&users[i].u)set[users[i].u]=1;
  return set;
}
function guestName(){
  var used=acctNames(),i,j,t;
  for(var attempt=0;attempt<500;attempt++){
    var d=[0,1,2,3,4,5,6,7,8,9];
    for(i=d.length-1;i>0;i--){j=Math.floor(Math.random()*(i+1));t=d[i];d[i]=d[j];d[j]=t;}
    var ds=d.slice(0,4);
    if(ds[0]===0)ds[0]=1+Math.floor(Math.random()*9);
    var nm='学者'+ds.join('');
    if(!used[nm])return nm;
  }
  for(var q=1000;q<10000;q++){var nm2='学者'+q;if(!used[nm2])return nm2;}
  return '学者'+String(Date.now()).slice(-4);
}
function ensurePlayerName(){
  var acc=typeof curAcct==='function'?curAcct():null;
  if(acc){if(player.name!==acc.u){player.name=acc.u;lsSet(playerKey(),player);}return player.name;}
  var own=player.name||'';
  if(!/^学者\d{4}$/.test(own)||acctNames()[own]){
    player.name=guestName();
    lsSet(playerKey(),player);
  }
  return player.name;
}
/* 与登录系统对齐：登录后代号锁定为账号名，成绩直接记进该账号的柜子 */
function syncQuizAccount(){
  var acc=typeof curAcct==='function'?curAcct():null,el=$('#playerName'),note=$('#qsAcct');
  if(!el||!note)return;
  el.textContent=ensurePlayerName();
  if(acc)note.textContent='已登录 · 成绩记入「'+acc.u+'」';
  else note.textContent='未登录 · 自动分配学者编号，成绩只存本机';
}
function shuffleBank(){
  var a=QUIZ.BANK.slice(),i,j,t;
  for(i=a.length-1;i>0;i--){j=Math.floor(Math.random()*(i+1));t=a[i];a[i]=a[j];a[j]=t;}
  return a;
}
function startRound(){
  clearTimeout(Q.nextTimer);
  player.name=ensurePlayerName();
  savePlayer();
  Q.ended=false;Q.left=Q.mode;Q.correct=0;Q.wrong=0;Q.answered=0;Q.idx=0;
  Q.qs=shuffleBank();Q.locked=false;Q.paused=false;
  $('#qRound').textContent='0';$('#qWrong').textContent='0';
  $('#qPoints').textContent=player.points;$('#myPoints').textContent=player.points;
  $('#qLevelName').textContent=curMode().n+' · 不限题数';
  showQuizCard('play');
  Sound.open();
  setTimeout(function(){
    var el=$('#quizPlay');
    if(el&&el.scrollIntoView)el.scrollIntoView({behavior:REDUCE?'auto':'smooth',block:'start'});
  },60);
  startClock();
  nextQuestion();
}
function stopTimer(){if(Q.timer){clearInterval(Q.timer);Q.timer=null;}}
function fmtClock(s){s=Math.max(0,Math.ceil(s));var m=Math.floor(s/60),r=s%60;return m+':'+(r<10?'0':'')+r;}
/* 整局倒计时：切后台把剩余时间冻结，切回来接着走 */
function startClock(){
  stopTimer();
  Q.endAt=performance.now()+Math.max(0,Q.left)*1000;
  Q.timer=setInterval(tickClock,100);
  tickClock();
}
function tickClock(){
  Q.left=(Q.endAt-performance.now())/1000;
  if(Q.left<=10&&Q.left>0){
    $('#qTimerBox').classList.add('urgent');
    if(Math.ceil(Q.left)!==Q.lastTick){Q.lastTick=Math.ceil(Q.left);Sound.tick();}
  }
  if(Q.left<=0){Q.left=0;endSession();return;}
  $('#qTimer').textContent=fmtClock(Q.left);
  $('#qTimerRing').style.strokeDashoffset=QT_C*(1-Q.left/Q.mode);
  $('#qProgBar').style.width=((1-Q.left/Q.mode)*100)+'%';
}
document.addEventListener('visibilitychange',function(){
  if(document.hidden){if(Q.timer){stopTimer();Q.left=(Q.endAt-performance.now())/1000;Q.paused=true;}}
  else if(Q.paused){Q.paused=false;if(!Q.ended&&Q.left>0)startClock();}
});
function nextQuestion(){
  if(Q.left<=0){endSession();return;}
  if(Q.idx>=Q.qs.length){Q.qs=shuffleBank();Q.idx=0;}
  var q=currentQuestion=Q.qs[Q.idx];Q.locked=false;syncQuizBook();
  $('#qIndex').textContent='第 '+(Q.answered+1)+' 题';
  $('#qRound').textContent=Q.correct;$('#qWrong').textContent=Q.wrong;
  $('#qPoints').textContent=player.points;
  $('#qClueTag').textContent=q.tag||(q.kind==='morph'?'形态描述 · '+TYPES[SP_BY_ID[q.sp].type]
    :q.kind==='phen'?'物候线索'
    :q.kind==='diff'?'易混辨析 · 近缘种'
    :q.kind==='rev'?'反向查种 · 多线索'
    :'林学常识');
  $('#qClue').textContent=q.q;
  $('#qFeedback').textContent='';$('#qFeedback').className='quiz-feedback';
  $('#qTimerBox').classList.remove('urgent');
  var box=$('#qOptions');box.innerHTML='';
  q.o.forEach(function(id,i){
    var b=document.createElement('button');b.type='button';b.className='q-opt';b.dataset.i=i;
    var name=document.createElement('b');name.textContent=quizOption(q,id);b.appendChild(name);
    if(!q.text){var latin=document.createElement('i');latin.textContent=SP_BY_ID[id].latin;b.appendChild(latin);}
    b.onclick=function(){answer(i,b);};
    box.appendChild(b);
  });
}
function answer(i,btn){
  if(Q.locked||Q.left<=0)return;Q.locked=true;
  var q=Q.qs[Q.idx];
  var box=$('#qOptions');
  Array.prototype.forEach.call(box.children,function(c){c.disabled=true;});
  var fb=$('#qFeedback');
  Q.answered++;
  if(i===q.a){
    if(btn)btn.classList.add('right');
    Q.correct++;player.points++;player.earned++;
    savePlayer();
    fb.className='quiz-feedback good';
    fb.textContent='✓ 答对 +1 积分。'+q.why;
    Sound.good();
  } else {
    if(btn)btn.classList.add('wrong');
    Array.prototype.forEach.call(box.children,function(c){if(+c.dataset.i===q.a)c.classList.add('right');});
    Q.wrong++;
    recordWrong(q);
    fb.className='quiz-feedback bad';
    fb.textContent='✗ 不对，已加入错题本和收藏。正确答案：'+quizOption(q,q.o[q.a])+'。'+q.why;
    Sound.bad();
  }
  addQuizSource(fb,q.src);
  $('#qRound').textContent=Q.correct;$('#qWrong').textContent=Q.wrong;
  $('#qPoints').textContent=player.points;$('#myPoints').textContent=player.points;
  Q.idx++;
  Q.nextTimer=setTimeout(function(){if(Q.left>0&&!Q.ended)nextQuestion();},Q.left<=0?0:1100);
}
/* 一局结束：记该时长最好成绩、按 每答对 5 题 1 枚发朴素种子、榜单立刻刷新 */
function endSession(){
  if(Q.ended)return;Q.ended=true;
  stopTimer();Q.left=0;
  var dur=Q.mode,correct=Q.correct;
  player.best=player.best||{};
  var prev=player.best[dur]||0;
  if(correct>prev)player.best[dur]=correct;
  var nSeeds=Math.floor(correct/5),pool=SPECIES.filter(function(s){return s.type!=='other';});
  for(var i=0;i<nSeeds;i++)player.seeds.push(pool[Math.floor(Math.random()*pool.length)].id);
  savePlayer();
  $('#qrTitle').textContent=nSeeds?'时间到 · 收 '+nSeeds+' 枚种子':'时间到 · 本局没凑够 5 题';
  $('#qrSeed').hidden=!nSeeds;
  if(nSeeds)$('#qrSeed').innerHTML='<span class="seed-chip big plain"><i class="seed-dot"></i><b>种子 ×'+nSeeds+'</b></span><p>已放入种子袋 · 去小世界播种吧</p>';
  var rate=Q.answered?Math.round(correct/Q.answered*100):0;
  $('#qrSummary').textContent='「'+curMode().n+'」答 '+Q.answered+' 题 · 答对 '+correct+' · 答错 '+Q.wrong+
    ' · 正确率 '+rate+'% · 积分 +'+correct+' · 该时长最好 '+(player.best[dur]||0)+' 题'+
    (prev&&correct>prev?'（刷新纪录）':'');
  renderBoard();renderSeeds();syncGardenHud();buildQuizModes();
  showQuizCard('result');
}
$('#quizStart').onclick=function(){Sound.click();Q.ended=false;startRound();};
$('#qrAgain').onclick=function(){Sound.click();Q.ended=false;startRound();};
$('#qrLevels').onclick=function(){Sound.click();showQuizCard('start');Q.ended=false;buildQuizModes();syncQuizAccount();$('#myPoints').textContent=player.points;};

/* ---------- 我的小世界 ---------- */
var selTree=-1,selSeed=-1,gardenInfoKind=null,gardenInfoTrigger=null,shopTrigger=null;
function renderGardenInfo(){
  if(!gardenInfoKind)return;
  var titles={points:'积分记录',seeds:'种子袋',volume:'蓄积量记录',age:'树龄记录',help:'玩法说明'};
  $('#gardenInfoTitle').textContent=titles[gardenInfoKind];
  var body=$('#gardenInfoBody');
  $('#seedRow').hidden=gardenInfoKind!=='seeds';
  if(gardenInfoKind==='seeds'){
    body.innerHTML='<p class="garden-info-lede">待播种子 <b>'+player.seeds.length+'</b> 枚。选中一枚后窗口会收起，再点击星球表面播种。</p>';
    renderSeeds();return;
  }
  if(gardenInfoKind==='help'){
    body.innerHTML='<ol class="garden-help-steps"><li>在「知识挑战」答题：答对一题得1积分，每局每答对5题获得1枚种子。</li><li>打开「种子袋」选择种子，关闭窗口后点击星球表面播种。</li><li>在「上帝商店」用积分兑换水、阳光、肥料等道具；选中立木，在档案中施用。</li><li>生长值满100即进阶：种子 → 萌芽 → 幼苗 → 幼树 → 冠木；种子阶段只能用水。</li><li>满冠冠木可续养，每级所需积分为上一级的5倍（10 → 50 → 250…），树龄和蓄积量随之增加。</li><li>蓄积量越过1.2、4、10、22、45 m³，陆续出现小鸟、蝴蝶、小鹿、松鼠和萤火虫；树龄榜按总树龄排名。</li></ol><p class="garden-info-note">进度保存在当前浏览器；登录后按本机账号分别保存。</p>';
    return;
  }
  if(gardenInfoKind==='points'){
    body.innerHTML='<div class="garden-info-totals"><div><span>可用积分</span><b>'+esc(player.points)+'</b></div><div><span>累计答题所得</span><b>'+esc(player.earned||0)+'</b></div></div><h4>已兑换道具 · 当前库存</h4><ul class="garden-records">'+ITEMS.map(function(it){return '<li><span>'+esc(it.n)+'</span><b>'+esc((player.items&&player.items[it.id])||0)+' 份</b></li>';}).join('')+'</ul><p class="garden-info-note">积分用于兑换道具与续养。这里显示当前存档汇总，旧存档未记录逐笔收支。</p>';
    return;
  }
  var volume=gardenInfoKind==='volume',unit=volume?'m³':'年';
  var total=volume?manorVolume(player).toFixed(2):manorAge(player).toFixed(0);
  body.innerHTML='<p class="garden-info-total">合计 <b>'+total+'</b> '+unit+' <small>· '+player.trees.length+' 株</small></p>'+
    (player.trees.length?'<ul class="garden-records">'+player.trees.map(function(tr,i){
      return '<li><span><b>'+esc(SP_BY_ID[tr.sp].zh)+'</b><small>第 '+(i+1)+' 株 · '+esc(STAGES[tr.stage].n)+(tr.ex?' · 续养 '+tr.ex+' 次':'')+'</small></span><strong>'+(volume?treeVolume(tr).toFixed(3):treeAge(tr).toFixed(1))+' '+unit+'</strong></li>';
    }).join('')+'</ul>':'<p class="garden-info-empty">还没有立木，先从种子袋选一枚种子播种吧。</p>')+
    '<p class="garden-info-note">'+(volume?'按树种、生长阶段与续养级数估算。':'按生长阶段、阶段进度与续养级数计算；总数与逐株数值独立取整。')+'这是养成模型数值，不是现实林木测量记录。</p>';
}
function openGardenInfo(kind,trigger){
  closeShop();
  gardenInfoKind=kind;gardenInfoTrigger=trigger;
  renderGardenInfo();$('#gardenInfoModal').hidden=false;
  document.body.classList.add('garden-dialog-open');
  $('#gardenInfoClose').focus();Sound.open();
}
function closeGardenInfo(){
  if($('#gardenInfoModal').hidden)return;
  $('#gardenInfoModal').hidden=true;gardenInfoKind=null;
  document.body.classList.remove('garden-dialog-open');
  if(gardenInfoTrigger&&gardenInfoTrigger.isConnected)gardenInfoTrigger.focus({preventScroll:true});
}
Array.prototype.forEach.call(document.querySelectorAll('[data-garden-info]'),function(button){
  button.onclick=function(){openGardenInfo(button.dataset.gardenInfo,button);};
});
$('#gardenInfoClose').onclick=function(){Sound.click();closeGardenInfo();};
[$('#gardenInfoModal'),$('#shopModal')].forEach(function(modal){
  modal.addEventListener('keydown',function(e){
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(modal.id==='shopModal')closeShop();else closeGardenInfo();
      return;
    }
    if(e.key!=='Tab')return;
    var buttons=Array.prototype.filter.call(modal.querySelectorAll('button:not([disabled]),a[href],[tabindex="0"]'),function(el){return el.getClientRects().length;});
    var first=buttons[0],last=buttons[buttons.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  });
});
function syncGardenHud(){
  $('#gPoints').textContent=player.points;
  $('#gSeedCount').textContent=player.seeds.length;
  var cover=0;player.trees.forEach(function(t){cover+=STAGES[t.stage].cap;});
  $('#gCover').textContent=Math.min(100,Math.round(cover*2.5))+'%';
  $('#gTrees').textContent=player.trees.length;
  if($('#gVol'))$('#gVol').textContent=manorVolume(player).toFixed(2);
  if($('#gAge'))$('#gAge').textContent=manorAge(player).toFixed(0);
  if(!$('#gardenInfoModal').hidden)renderGardenInfo();
  /* 彩蛋：蓄积量越高，小世界里出现的小生物越多 */
  var note=Grove.setBio(manorVolume(player));
  if(note){toast('彩蛋 · '+note);Sound.plant();}
}
function renderSeeds(){
  var row=$('#seedRow');row.innerHTML='';
  if(!player.seeds.length){row.innerHTML='<p class="seed-empty">种子袋空空如也——去「林间挑战」答题攒种子（每答对 5 题 1 枚）。</p>';return;}
  player.seeds.forEach(function(id,i){
    var sp=SP_BY_ID[id];if(!sp)return;
    var b=document.createElement('button');
    b.className='seed-chip plain'+(selSeed===i?' sel':'');
    /* 种子不搞花样：不挂照片、不标树种，长成什么树到播种那一步才揭晓 */
    b.innerHTML='<i class="seed-dot"></i><b>种子</b>';
    b.title='第 '+(i+1)+' 枚';
    b.type='button';b.setAttribute('aria-pressed',String(selSeed===i));
    b.onclick=function(){Sound.click();selSeed=selSeed===i?-1:i;renderSeeds();
      $('#gardenHint').textContent=selSeed>=0?'已选一枚种子：点击星球表面播种。':'打开种子袋选择种子，再点击星球表面播种。';
      if(selSeed>=0){closeGardenInfo();$('#groveMap').focus({preventScroll:true});}
    };
    row.appendChild(b);
  });
}
Grove.init($('#groveMap'),{
  onPlant:function(lon,lat){
    if(selSeed<0||!player.seeds[selSeed]){toast('先在种子袋里选一枚种子');Sound.bad();return;}
    var id=player.seeds.splice(selSeed,1)[0];selSeed=-1;
    player.trees.push({sp:id,stage:0,g:0,lon:lon,lat:lat});savePlayer();
    selTree=player.trees.length-1;
    Grove.select(selTree);Grove.pulse(selTree);
    Sound.plant();
    toast('「'+SP_BY_ID[id].zh+'」已播种 · 去「上帝商店」兑换道具催它长大');
    renderSeeds();Grove.setTrees(player.trees);renderPanel();renderShop();syncGardenHud();renderManorBoard();
    $('#gardenHint').textContent='打开种子袋选择种子，再点击星球表面播种。';
  },
  onSelect:function(i){Sound.click();selTree=i;Grove.select(i);renderPanel();}
});
Grove.setTrees(player.trees);

/* ---- 上帝商店：积分兑换生长道具 ---- */
function renderShop(){
  var box=$('#shopList');if(!box)return;box.innerHTML='';
  ITEMS.forEach(function(it){
    var own=(player.items&&player.items[it.id])||0;
    var row=document.createElement('div');row.className='shop-item';
    row.innerHTML='<span class="si-icon" aria-hidden="true">'+it.icon+'</span>'+
      '<div class="si-meta"><b>'+it.n+' <i class="si-grow">+'+it.grow+' 生长</i></b><small>'+it.desc+'</small></div>'+
      '<div class="si-side"><span class="si-own" title="库存">×'+own+'</span>'+
      '<button type="button" class="btn primary sm si-buy"'+(player.points<it.cost?' disabled':'')+'>'+it.cost+' 分</button></div>';
    row.querySelector('.si-buy').dataset.item=it.id;
    row.querySelector('.si-buy').onclick=function(){buyItem(it.id);};
    box.appendChild(row);
  });
}
function openShop(){
  closeGardenInfo();
  shopTrigger=document.activeElement;
  renderShop();$('#shopModal').hidden=false;
  document.body.classList.add('garden-dialog-open');
  $('#shopClose').focus();Sound.open();
}
function closeShop(){
  var m=$('#shopModal');if(m.hidden)return;
  m.hidden=true;
  document.body.classList.remove('garden-dialog-open');
  if(shopTrigger&&shopTrigger.isConnected)shopTrigger.focus({preventScroll:true});
  Sound.click();
}
function buyItem(id){
  var it=ITEM_BY[id];if(!it)return;
  if(player.points<it.cost){toast('积分不足 · 去「林间挑战」答题赚取');Sound.bad();return;}
  player.points-=it.cost;player.items=player.items||{};player.items[id]=(player.items[id]||0)+1;
  savePlayer();Sound.select();toast('已兑换「'+it.n+'」×1 · 库存 '+player.items[id]);
  renderShop();renderPanel();syncGardenHud();
  var nextBuy=$('#shopList .si-buy[data-item="'+id+'"]');
  (nextBuy&&!nextBuy.disabled?nextBuy:$('#shopClose')).focus({preventScroll:true});
  if(!$('#centerModal').hidden)renderCenter();
}

/* ---- 小世界档案：选中树的生长进度与道具施用 ---- */
function renderPanel(){
  var tr=selTree>=0?player.trees[selTree]:null;
  var rm=$('#gRemove'),grow=$('#gpGrow'),items=$('#gpItems'),boost=$('#gpBoost');
  if(!tr){
    $('#gpTitle').textContent='小世界档案';
    $('#gpSub').textContent='点击星球上已种植的立木，查看它的生长档案。';
    $('#gpStage').innerHTML='';$('#gpDesc').textContent='';$('#gpCost').textContent='';
    if(grow)grow.hidden=true;if(items)items.innerHTML='';if(rm)rm.disabled=true;
    if(boost)boost.hidden=true;
    return;
  }
  var sp=SP_BY_ID[tr.sp],st=tr.stage,g=tr.g||0,ex=tr.ex||0;
  var mature=(st>=STAGES.length-1&&g>=GROW_PER_STAGE);
  $('#gpTitle').textContent=sp.zh;
  $('#gpSub').textContent=sp.latin+' · '+sp.fam;
  $('#gpStage').innerHTML=STAGES.map(function(s,i){
    return '<span class="gp-dot'+(i<st?' done':i===st?' cur':'')+'"><i></i>'+s.n+'</span>';}).join('<em class="gp-arrow">→</em>')+
    (ex?'<em class="gp-arrow">→</em><span class="gp-dot cur"><i></i>续养 ×'+ex+'</span>':'');
  $('#gpDesc').textContent=STAGE_DESC[st]+' '+sp.morph;
  if(grow){
    grow.hidden=false;
    $('#gpGrowLabel').textContent=mature?('冠木 · 生长圆满'+(ex?'（续养 ×'+ex+'）':'')):(STAGES[st].n+' · 生长值');
    $('#gpGrowVal').textContent=Math.round(g)+' / '+GROW_PER_STAGE;
    $('#gpBarFill').style.width=Math.min(100,g/GROW_PER_STAGE*100)+'%';
    $('#gpBarFill').classList.toggle('full',mature);
  }
  if(items){
    items.innerHTML='';
    ITEMS.forEach(function(it){
      var own=(player.items&&player.items[it.id])||0;
      var usable=st>=it.min&&!mature;
      var b=document.createElement('button');
      b.type='button';b.className='gp-item'+(own>0&&usable?' can':'');
      b.disabled=!usable||own<=0;
      b.innerHTML='<span class="gi-icon" aria-hidden="true">'+it.icon+'</span><span class="gi-n">'+it.n+'</span>'+
        '<span class="gi-own">×'+own+'</span><span class="gi-grow">+'+it.grow+'</span>';
      b.title=st<it.min?('「'+it.n+'」需在「'+STAGES[it.min].n+'」阶段后使用'):(own<=0?'库存不足 · 去「上帝商店」兑换':('施用 1 份'+it.n+' · 生长 +'+it.grow));
      b.onclick=function(){useItem(selTree,it.id);};
      items.appendChild(b);
    });
  }
  /* 续养：冠木之后还能继续养大，每级积分 ×5 */
  if(boost){
    if(mature){
      var cost=boostCost(tr);
      boost.hidden=false;
      boost.disabled=player.points<cost;
      boost.innerHTML='续养升级 ×'+(ex+1)+' · '+cost+' 分';
      boost.title='树龄 +'+BOOST_AGE+' 年、树更高一截 · 本级 '+cost+' 积分，下一级 '+(cost*BOOST_FACTOR)+' 积分';
    } else {
      boost.hidden=true;
    }
  }
  $('#gpCost').textContent=(mature
    ? '这株已长成满冠冠木，蓄积量 '+treeVolume(tr).toFixed(2)+' m³ · 树龄 '+treeAge(tr).toFixed(0)+' 年'
    : '本株蓄积量 '+treeVolume(tr).toFixed(3)+' m³ · 树龄 '+treeAge(tr).toFixed(0)+' 年 · 施用道具填满生长值即进阶下一阶段')+
    ' · 可移回种子袋重新培育。';
  if(rm)rm.disabled=false;
}
/* 续养升级：积分消耗逐级 ×5，树更高、树龄更老、蓄积量更高 */
function boostTree(idx){
  var tr=idx>=0?player.trees[idx]:null;if(!tr)return;
  if(!(tr.stage>=STAGES.length-1&&(tr.g||0)>=GROW_PER_STAGE)){toast('先把这株养成满冠冠木');Sound.bad();return;}
  var cost=boostCost(tr);
  if(player.points<cost){toast('积分不足 · 续养 '+tr.sp+' 需要 '+cost+' 分');Sound.bad();return;}
  player.points-=cost;
  tr.ex=(tr.ex||0)+1;
  savePlayer();
  Grove.setTrees(player.trees);Grove.pulse(idx);
  Sound.plant();
  toast('「'+SP_BY_ID[tr.sp].zh+'」续养至 ×'+tr.ex+' · 树龄 '+treeAge(tr).toFixed(0)+' 年 · 蓄积量 '+treeVolume(tr).toFixed(2)+' m³');
  syncGardenHud();renderPanel();renderShop();renderManorBoard();
  if(!$('#centerModal').hidden)renderCenter();
}
function useItem(idx,id){
  var tr=idx>=0?player.trees[idx]:null;if(!tr)return;
  var it=ITEM_BY[id];if(!it)return;
  var st=tr.stage,g=tr.g||0;
  if(st>=STAGES.length-1&&g>=GROW_PER_STAGE){toast('这株已长成满冠冠木');Sound.bad();return;}
  if(st<it.min){toast('「'+it.n+'」要在「'+STAGES[it.min].n+'」阶段后才能用');Sound.bad();return;}
  if(!player.items||!player.items[id]){toast('「'+it.n+'」库存不足 · 去「上帝商店」兑换');Sound.bad();return;}
  player.items[id]--;
  var before=tr.stage;
  tr.g=(tr.g||0)+it.grow;
  while(tr.g>=GROW_PER_STAGE&&tr.stage<STAGES.length-1){tr.g-=GROW_PER_STAGE;tr.stage++;}
  if(tr.stage>=STAGES.length-1)tr.g=Math.min(tr.g,GROW_PER_STAGE);
  savePlayer();
  Grove.setTrees(player.trees);Grove.pulse(idx);
  if(tr.stage>before){Sound.plant();toast('「'+SP_BY_ID[tr.sp].zh+'」进阶到「'+STAGES[tr.stage].n+'」！');}
  else{Sound.drop();toast('施用「'+it.n+'」· 生长 +'+it.grow+'（'+Math.round(tr.g)+'/100）');}
  syncGardenHud();renderPanel();renderShop();renderManorBoard();
  if(!$('#centerModal').hidden)renderCenter();
}
$('#gRemove').onclick=function(){
  var tr=selTree>=0?player.trees[selTree]:null;if(!tr)return;
  player.seeds.push(tr.sp);player.trees.splice(selTree,1);savePlayer();
  Sound.click();toast('已移回种子袋（生长重置）');
  selTree=-1;Grove.select(-1);Grove.setTrees(player.trees);
  syncGardenHud();renderSeeds();renderPanel();renderManorBoard();
};
$('#gpBoost').onclick=function(){Sound.click();boostTree(selTree);};
$('#gShop').onclick=function(){openShop();};

/* ---- 树龄排行榜：名字＝注册用户名，按小世界全部立木树龄之和排，蓄积量作次要列 ---- */
function manorRows(){
  var rows=[],users=(ACCOUNTS&&ACCOUNTS.users)||[];
  users.forEach(function(u){
    var p=null;try{p=JSON.parse(localStorage.getItem('flora-player:'+u.u)||'null');}catch(e){}
    var trees=(p&&p.trees)||[],vol=0,age=0;
    trees.forEach(function(t){vol+=treeVolume(t);age+=treeAge(t);});
    rows.push({u:u.u,vol:vol,age:age,trees:trees.length,me:!!ACCOUNTS.cur&&ACCOUNTS.cur===u.u});
  });
  rows.sort(function(a,b){return b.age-a.age||b.vol-a.vol||a.u.localeCompare(b.u);});
  return rows;
}
function renderManorBoard(){
  var tb=$('#manorBody');if(!tb)return;
  var rows=manorRows();tb.innerHTML='';
  if(!rows.length){
    tb.innerHTML='<tr class="bd-empty"><td colspan="5">还没有账号上榜 —— 注册登录后在小世界里种树，树龄与蓄积量自动计入</td></tr>';
  }
  rows.slice(0,12).forEach(function(r,i){
    var tr=document.createElement('tr');if(r.me)tr.className='me';
    var rank=i===0?'🥇':i===1?'🥈':i===2?'🥉':String(i+1);
    tr.innerHTML='<td class="mb-rank">'+rank+'</td><td>'+esc(r.u)+(r.me?' <i class="bd-me">我</i>':'')+'</td>'+
      '<td><b>'+r.age.toFixed(0)+'</b></td><td>'+r.vol.toFixed(2)+'</td><td>'+r.trees+'</td>';
    tb.appendChild(tr);
  });
  if($('#manorMy'))$('#manorMy').textContent='我的小世界：总树龄 '+manorAge(player).toFixed(0)+' 年 · 蓄积量 '+manorVolume(player).toFixed(2)+' m³ · 立木 '+player.trees.length+' 株';
}

/* ---------- 滚动显现 / 导航 ---------- */
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}});},{threshold:0.12});
document.querySelectorAll('.reveal').forEach(function(el){io.observe(el);});
document.querySelectorAll('#atlas .reveal').forEach(function(el){el.classList.add('in');});
var spy=new IntersectionObserver(function(es){es.forEach(function(e){
  if(e.isIntersecting){var id=e.target.id;
    document.querySelectorAll('.nav-link').forEach(function(a){a.classList.toggle('is-active',a.dataset.spy===id);});}
});},{rootMargin:'-40% 0px -55% 0px'});
['atlas','kb','quiz','garden','about'].forEach(function(id){var s=document.getElementById(id);if(s)spy.observe(s);});
window.addEventListener('scroll',function(){$('#nav').classList.toggle('scrolled',window.scrollY>20);},{passive:true});
var navLinksEl=document.querySelector('.nav-links'),navEl=$('#nav'),navRightEl=document.querySelector('.nav-right');
var mqMobile=matchMedia('(max-width:720px)');
function placeNav(){
  if(mqMobile.matches){if(navLinksEl.parentElement!==document.body)document.body.appendChild(navLinksEl);}
  else if(navLinksEl.parentElement!==navEl){navEl.insertBefore(navLinksEl,navRightEl);}
}
placeNav();
if(mqMobile.addEventListener)mqMobile.addEventListener('change',placeNav);else mqMobile.addListener(placeNav);

/* ---------- 声音按钮 ---------- */
var soundBtn=$('#soundBtn');
function syncSound(){soundBtn.classList.toggle('muted',Sound.isMuted());soundBtn.title=Sound.isMuted()?'声音：关':'声音：开';}
soundBtn.onclick=function(){Sound.toggle();syncSound();if(!Sound.isMuted())Sound.click();};
document.addEventListener('pointerdown',function once(){Sound.resume();document.removeEventListener('pointerdown',once);},{once:true});

/* ---------- 账号系统（本机账号，localStorage） ---------- */
var AVATARS=[
  {g:'🌿',bg:'linear-gradient(140deg,#0e3a24,#2e8b57)'},
  {g:'🍃',bg:'linear-gradient(140deg,#123a2c,#4fae7a)'},
  {g:'🌲',bg:'linear-gradient(140deg,#0b2a1c,#1d5c38)'},
  {g:'🌳',bg:'linear-gradient(140deg,#132f1a,#6fae3f)'},
  {g:'🌱',bg:'linear-gradient(140deg,#243a12,#9ccc65)'},
  {g:'🏔',bg:'linear-gradient(140deg,#12303a,#2dd4bf)'},
  {g:'🪵',bg:'linear-gradient(140deg,#3a2a12,#c9a86a)'},
  {g:'🌸',bg:'linear-gradient(140deg,#3a1226,#f27ba9)'}
];
function avatarInner(av){
  av=av||'p0';
  if(av.indexOf('img:')===0)return '<img src="'+av.slice(4)+'" alt="头像">';
  var i=parseInt(String(av).replace('p',''),10);
  var p=AVATARS[i]||AVATARS[0];
  return '<span style="display:grid;place-items:center;width:100%;height:100%;background:'+p.bg+'">'+p.g+'</span>';
}
function paintAvatar(el,av){if(el)el.innerHTML=avatarInner(av);}
function curAcct(){return ACCOUNTS.cur?acctFind(ACCOUNTS.cur):null;}

function renderAuthState(){
  var acc=curAcct();
  $('#ucName').textContent=acc?acc.u:'登录';
  $('#userBtn').title=acc?acc.u+' · 个人中心':'登录 / 注册';
  paintAvatar($('#ucAv'),acc?acc.av:null);
  $('#userBtn').classList.toggle('on',!!acc);
}

/* 切号：把 player / learned 换成该账号柜子里的那份（就地改写，闭包里的引用都还有效） */
function adoptState(){
  var p=normalizePlayer(lsGet(playerKey(),null)||blankPlayer());
  Object.keys(player).forEach(function(k){delete player[k];});
  Object.keys(p).forEach(function(k){player[k]=p[k];});
  var l=lsGet(learnedKey(),null)||{};
  Object.keys(learned).forEach(function(k){delete learned[k];});
  Object.keys(l).forEach(function(k){learned[k]=l[k];});
  savePlayer();
}
function refreshUserViews(){
  renderAuthState();
  ensurePlayerName();
  $('#playerName').textContent=player.name||'';
  $('#myPoints').textContent=player.points;
  $('#qPoints').textContent=player.points;
  stopTimer();clearTimeout(Q.nextTimer);Q.ended=true;Q.paused=false;
  showQuizCard('start');
  buildQuizModes();renderBoard();syncQuizAccount();
  if(window.Grove&&Grove.setTrees)Grove.setTrees(player.trees);
  syncGardenHud();renderSeeds();renderShop();renderPanel();renderManorBoard();
  refreshLearnedBadges();
  if(!$('#centerModal').hidden)renderCenter();
  syncFavBtn();
}
function setAccount(acc){
  ACCOUNTS.cur=acc?acc.u:null;saveAccounts();
  adoptState();refreshUserViews();
}

/* ---- 登录 / 注册弹窗 ---- */
var authMode='login',avPick='p0';
function setAuthMode(m){
  authMode=m;
  var reg=m==='reg';
  $('#authTitle').textContent=reg?'注册新账号':'登录';
  $('#authSubmit').textContent=reg?'创建账号':'登录';
  $('#tabLogin').classList.toggle('on',!reg);$('#tabLogin').setAttribute('aria-selected',String(!reg));
  $('#tabReg').classList.toggle('on',reg);$('#tabReg').setAttribute('aria-selected',String(reg));
  $('#authPass2Wrap').hidden=!reg;$('#authAvWrap').hidden=!reg;
  $('#authPass').setAttribute('autocomplete',reg?'new-password':'current-password');
  $('#authMsg').textContent='';$('#authMsg').className='auth-msg';
  $('#authUser').value='';$('#authPass').value='';$('#authPass2').value='';
  if(reg)buildAvPicker();
}
function buildAvPicker(){
  var box=$('#avPicker');box.innerHTML='';
  AVATARS.forEach(function(p,i){
    var b=document.createElement('button');b.type='button';b.className='av-opt'+(avPick===('p'+i)?' on':'');
    b.dataset.v='p'+i;b.title='头像 '+(i+1);
    b.innerHTML='<span style="display:grid;place-items:center;width:100%;height:100%;border-radius:50%;background:'+p.bg+';font-size:17px">'+p.g+'</span>';
    b.onclick=function(){Sound.click();avPick='p'+i;
      Array.prototype.forEach.call(box.children,function(c){c.classList.remove('on');});
      b.classList.add('on');$('#avHint').textContent='已选默认头像';};
    box.appendChild(b);
  });
}
function authMsg(msg,ok){var el=$('#authMsg');el.textContent=msg;el.className='auth-msg'+(ok?' ok':'');}
function openAuth(mode){
  syncAccounts();
  setAuthMode(mode||'login');
  if(!STORAGE_OK)authMsg('浏览器禁用了本地存储（隐私 / 无痕模式？），账号无法保存，重开后会丢失。');
  $('#authModal').hidden=false;$('#userBtn').setAttribute('aria-expanded','true');
  setTimeout(function(){$('#authUser').focus();},80);
}
function closeAuth(){$('#authModal').hidden=true;$('#userBtn').setAttribute('aria-expanded','false');}
function submitAuth(){
  syncAccounts();
  var u=$('#authUser').value.trim(),pw=$('#authPass').value;
  if(u.length<2||u.length>14){authMsg('用户名需要 2–14 个字符');return;}
  if(pw.length<4){authMsg('密码至少 4 位');return;}
  if(authMode==='reg'){
    if(pw!==$('#authPass2').value){authMsg('两次输入的密码不一致');return;}
    if(acctFind(u)){authMsg('用户名「'+u+'」已被占用，换一个');return;}
    /* 新账号继承本机当前进度，免得一注册就归零 */
    var seedP=lsGet(playerKey(),null)||player,seedL=lsGet(learnedKey(),null)||learned;
    var acc={u:u,p:acctHash(pw),av:avPick,ts:Date.now()};
    ACCOUNTS.users.push(acc);
    ACCOUNTS.cur=acc.u;saveAccounts();
    lsSet('flora-player:'+acc.u,seedP);lsSet('flora-learned:'+acc.u,seedL);
    adoptState();refreshUserViews();
    closeAuth();Sound.select();
    toast('账号「'+u+'」已创建 · 已带入本机进度');
    return;
  }
  var acc2=acctFind(u);
  if(!acc2){authMsg('没有这个账号，先去右侧「注册新账号」');return;}
  if(!acctVerify(acc2,pw)){authMsg('密码不正确');return;}
  setAccount(acc2);
  closeAuth();Sound.select();toast('欢迎回来，'+acc2.u);
}

/* ---- 个人中心 ---- */
function fmtDur(sec){
  sec=Math.max(0,Math.floor(sec||0));
  var h=Math.floor(sec/3600),m=Math.floor(sec%3600/60);
  if(h>=1)return h+' 小时 '+m+' 分';
  if(m>=1)return m+' 分 '+(sec%60)+' 秒';
  return sec+' 秒';
}
function learnedCount(){return Object.keys(learned).filter(function(k){return learned[k];}).length;}
function openCenter(){
  if(!ACCOUNTS.cur){openAuth('login');return;}
  renderCenter();
  $('#centerModal').hidden=false;$('#userBtn').setAttribute('aria-expanded','true');
}
function closeCenter(){$('#centerModal').hidden=true;$('#userBtn').setAttribute('aria-expanded','false');}
function renderCenter(){
  var acc=curAcct();if(!acc)return;
  paintAvatar($('#pcAv'),acc.av);
  $('#pcName').textContent=acc.u;
  var cnt=learnedCount();
  $('#pcMeta').textContent='已学树种 '+cnt+' / '+registry().length+' · '+(player.name?('巡林名 '+player.name):'未设巡林名');
  var seeds=player.seeds||[],fav=player.fav||[];
  var itemN=0;ITEMS.forEach(function(it){itemN+=(player.items&&player.items[it.id])||0;});
  $('#pcStats').innerHTML=
    '<div class="pc-stat"><b>'+fmtDur(player.study)+'</b><span>学习时长</span><i>每次进门自动计时</i></div>'+
    '<div class="pc-stat"><b>'+(player.points||0)+'</b><span>积分</span><i>答题赚取 · 兑换道具</i></div>'+
    '<div class="pc-stat"><b>'+manorAge(player).toFixed(0)+'</b><span>小世界树龄</span><i>年 · 立木 '+player.trees.length+' 株</i></div>'+
    '<div class="pc-stat"><b>'+manorVolume(player).toFixed(2)+'</b><span>小世界蓄积量</span><i>m³ · 立木 '+player.trees.length+' 株</i></div>'+
    '<div class="pc-stat"><b>'+seeds.length+'</b><span>种子背包</span><i>枚待播种子</i></div>'+
    '<div class="pc-stat"><b>'+itemN+'</b><span>道具库存</span><i>水 · 阳光 · 肥料等</i></div>'+
    '<div class="pc-stat"><b>'+fav.length+'</b><span>收藏库</span><i>个树种</i></div>';
  $('#pcSeedN').textContent='（'+seeds.length+'）';
  $('#pcFavN').textContent='（'+fav.length+'）';

  var g=$('#pcSeeds');g.innerHTML='';
  if(!seeds.length)g.innerHTML='<div class="pc-empty">种子背包还是空的 —— 去「知识挑战」答对题目，或在图谱里集齐一片林区就能拿到种子。</div>';
  seeds.forEach(function(id,i){
    var sp=SP_BY_ID[id];if(!sp)return;
    var ph=photosOf(sp)[0];
    var b=document.createElement('button');b.type='button';b.className='pc-seed';b.title='点击跳到种子袋'+(ph?' · 摄影 '+ph.author+' · '+ph.license+' · 逐图许可见关于页面':'');
    b.innerHTML=(ph?'<img class="ps-dot" src="'+(ph.t||ph.f)+'" alt="" onerror="this.remove()">':'<span class="ps-dot"></span>')+'<b>'+esc(sp.zh)+'</b>';
    b.onclick=function(){Sound.click();closeCenter();
      var gi=$('#garden');if(gi)gi.scrollIntoView({behavior:'smooth',block:'center'});
      openGardenInfo('seeds',$('[data-garden-info="seeds"]'));};
    g.appendChild(b);
  });

  renderFavorites($('#pcFavs'),closeCenter,renderCenter);
  $('#pcSince').textContent='注册于 '+new Date(acc.ts||Date.now()).toLocaleDateString('zh-CN');
}
function renderFavorites(list,close,refresh){
  var fav=player.fav.map(function(id){return spById(id);}).filter(Boolean);
  list.replaceChildren();
  if(!fav.length){
    var empty=document.createElement('p');empty.className='pc-empty';
    empty.textContent=ACCOUNTS.cur?'还没有收藏。在树种详情里点「收藏」，就能在这里查看。':'登录后可以查看并管理收藏的树种。';
    list.appendChild(empty);
  }
  fav.forEach(function(sp){
    var ph=photosOf(sp)[0];
    var row=document.createElement('div');row.className='pc-fav';
    row.innerHTML='<div class="pf-th">'+(ph?'<img src="'+(ph.t||ph.f)+'" alt="" onerror="this.remove()">':'')+'</div>'+
      '<div class="pf-meta"><b>'+esc(sp.zh)+'</b><small>'+esc(sp.latin)+' · '+esc(sp.fam)+'</small>'+(ph?photoCredit(ph):'')+'</div>'+
      '<div class="pf-act"><button type="button" class="btn ghost sm pf-open">查看</button>'+
      '<button type="button" class="btn ghost sm pf-del">移除</button></div>';
    row.querySelector('.pf-open').onclick=function(){Sound.click();close();openDetail(sp,fav,$(list.id==='homeFavList'?'#homeFavorites':'#userBtn'));};
    row.querySelector('.pf-del').onclick=function(){Sound.click();player.fav=player.fav.filter(function(x){return x!==sp.id;});
      savePlayer();refresh();toast('已移出收藏库');};
    list.appendChild(row);
  });
}
function refreshHomeFavorites(){
  renderFavorites($('#homeFavList'),closeHomeFavorites,refreshHomeFavorites);
  $('#favoritesLogin').hidden=!!ACCOUNTS.cur;
  $('#favoritesClose').focus();
}
function closeHomeFavorites(){
  $('#favoritesModal').hidden=true;$('#homeFavorites').focus({preventScroll:true});
}
$('#homeFavorites').onclick=function(){
  Sound.click();$('#favoritesModal').hidden=false;refreshHomeFavorites();
};
$('#favoritesClose').onclick=closeHomeFavorites;
$('#favoritesLogin').onclick=function(){closeHomeFavorites();openAuth('login');};

/* ---- 收藏 ---- */
function isFav(id){return (player.fav||[]).indexOf(id)>=0;}
function toggleFav(id){
  if(!ACCOUNTS.cur){toast('先登录，收藏才会存进你的收藏库');Sound.bad();openAuth('login');return false;}
  var sp=SP_BY_ID[id];if(!sp)return false;
  if(!player.fav)player.fav=[];
  var on=player.fav.indexOf(id)>=0;
  if(on)player.fav=player.fav.filter(function(x){return x!==id;});
  else{player.fav.push(id);Sound.star();}
  savePlayer();
  if(on){toast('已取消收藏「'+sp.zh+'」');Sound.click();}else{toast('已收藏「'+sp.zh+'」');}
  syncFavBtn();
  if(!$('#centerModal').hidden)renderCenter();
  return !on;
}
function syncFavBtn(){
  var b=$('#dFav');if(!b)return;
  var sp=detailList[detailIdx];if(!sp){b.hidden=true;return;}
  b.hidden=false;
  var on=isFav(sp.id);
  b.classList.toggle('fav-on',on);
  b.innerHTML=(on?'★ ':'☆ ')+'收藏';
  var sf=$('#spFavBtn');
  if(sf){var sid=curSpecies&&curSpecies.id;sf.classList.toggle('fav-on',!!sid&&isFav(sid));
    sf.innerHTML=(sid&&isFav(sid)?'★ 已收藏':'☆ 收藏');}
}

/* ---- 账号模块的 DOM 绑定与计时 ---- */
function initAccount(){
  syncAccounts();
  if(ACCOUNTS.cur&&!acctFind(ACCOUNTS.cur)){ACCOUNTS.cur=null;saveAccounts();}
  buildAvPicker();renderAuthState();
  var sec=0,lastAct=Date.now();
  ['pointerdown','pointermove','keydown','wheel','scroll','touchstart'].forEach(function(t){
    window.addEventListener(t,function(){lastAct=Date.now();},{passive:true});
  });
  setInterval(function(){
    if(document.hidden)return;
    /* 挂机超过 3 分钟不再计入学习时长，免得开着网页凑时数 */
    if(Date.now()-lastAct>180000)return;
    player.study=(player.study||0)+3;sec+=3;
    if(sec>=30){sec=0;savePlayer();}
  },3000);
  window.addEventListener('beforeunload',function(){savePlayer();});
}
$('#userBtn').onclick=function(){
  Sound.click();
  if(ACCOUNTS.cur)openCenter();else openAuth('login');
};
$('#tabLogin').onclick=function(){Sound.click();setAuthMode('login');};
$('#tabReg').onclick=function(){Sound.click();setAuthMode('reg');};
$('#authClose').onclick=function(){Sound.click();closeAuth();};
$('#authForm').onsubmit=function(e){e.preventDefault();submitAuth();};
$('#authUser').onkeydown=function(e){if(e.key==='Enter'){$('#authPass').focus();e.preventDefault();}};
$('#avUploadBtn').onclick=function(){Sound.click();$('#avFile').click();};
$('#avFile').onchange=function(){
  var f=this.files&&this.files[0];
  if(!f)return;
  var rd=new FileReader();
  rd.onload=function(){
    var im=new Image();
    im.onload=function(){
      var c=document.createElement('canvas');c.width=c.height=96;
      var g2=c.getContext('2d');
      var s=Math.min(im.width,im.height),sx=(im.width-s)/2,sy=(im.height-s)/2;
      g2.drawImage(im,sx,sy,s,s,0,0,96,96);
      var durl=c.toDataURL('image/jpeg',0.82);
      avPick='img:'+durl;
      Array.prototype.forEach.call($('#avPicker').children,function(x){x.classList.remove('on');});
      var pv=document.createElement('button');
      pv.type='button';pv.className='av-opt on';pv.disabled=true;
      pv.innerHTML='<img src="'+durl+'" alt="自定义头像" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
      $('#avPicker').appendChild(pv);
      $('#avHint').textContent='已使用上传图片（96×96 裁切）';
      Sound.click();
    };
    im.onerror=function(){$('#avHint').textContent='图片读取失败，换一张 jpg / png';};
    im.src=rd.result;
  };
  rd.readAsDataURL(f);
  this.value='';
};
$('#centerClose').onclick=function(){Sound.click();closeCenter();};
$('#shopClose').onclick=function(){closeShop();};
$('#pcLogout').onclick=function(){Sound.click();savePlayer();setAccount(null);closeCenter();toast('已退出登录');};
$('#pcSwitch').onclick=function(){Sound.click();closeCenter();openAuth('login');};
Array.prototype.forEach.call(document.querySelectorAll('.modal-scrim'),function(sc){
  sc.onclick=function(){var k=sc.dataset.close;if(k==='auth')closeAuth();else if(k==='shop')closeShop();else if(k==='garden-info')closeGardenInfo();else if(k==='favorites')closeHomeFavorites();else closeCenter();};
});
document.addEventListener('keydown',function(e){
  if(e.key!=='Escape')return;
  if(!$('#authModal').hidden)closeAuth();
  else if(!$('#shopModal').hidden)closeShop();
  else if(!$('#gardenInfoModal').hidden)closeGardenInfo();
  else if(!$('#centerModal').hidden)closeCenter();
  else if(!$('#favoritesModal').hidden)closeHomeFavorites();
});
$('#dFav').onclick=function(){
  var sp=detailList[detailIdx];if(!sp)return;
  toggleFav(sp.id);
};
/* 尽早刷新登录态：即便 startApp 因后台标签 rAF 节流而延迟，顶栏也先显示已登录账号 */
syncAccounts();renderAuthState();

function startApp(){
  CN3D.init($('#map'),CN_HOOKS);
  buildKbControls();renderKb();syncSound();
  ensurePlayerName();
  $('#playerName').textContent=player.name||'';
  $('#myPoints').textContent=player.points;
  buildQuizModes();renderBoard();syncQuizAccount();showQuizCard('start');
  syncGardenHud();renderSeeds();renderShop();renderPanel();renderManorBoard();initAccount();
}
function boot(){
  $('#bootBar').style.width='40%';
  $('#bootStage').textContent='正在加载中国板块…';
  startApp();
  var observer=new IntersectionObserver(function(entries){
    if(!entries.some(function(entry){return entry.isIntersecting&&entry.intersectionRatio>=0.01;}))return;
    observer.disconnect();
    if($('#kb').dataset.mode==='cat')ensureCatalog();else loadKnowledgeData();
  },{threshold:0.01});
  observer.observe($('#kb .section-head'));
}
window.openDetail=openDetail;
boot();
})();

