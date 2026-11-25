/* ============ 知识挑战题库：考据题（quizfacts.js）· 形态/物候/辨析生成题 ============ */
(function(){
'use strict';

/* ---------- 生成题的工具 ---------- */
function distractors(sp,n){
  var pool=SPECIES.filter(function(s){return s!==sp&&s.type===sp.type;});
  if(pool.length<n)pool=SPECIES.filter(function(s){return s!==sp;});
  var out=[];
  while(out.length<n&&pool.length){out.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);}
  return out;
}
function fillOpts(sp,seed,n){
  var opts=seed.slice();
  var pool=SPECIES.filter(function(s){return s!==sp&&s.type!=='other'&&opts.indexOf(s)<0;});
  while(opts.length<n&&pool.length){
    var same=pool.filter(function(s){return s.type===sp.type;});
    var src=same.length?same:pool;
    var pick=src[Math.floor(Math.random()*src.length)];
    opts.push(pick);
    pool=pool.filter(function(s){return s!==pick;});
  }
  return opts;
}
function shuffleInPlace(a){
  for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}
  return a;
}
function hasName(text,sp){
  var t=String(text||'');
  return t.indexOf(sp.zh)>=0||t.indexOf(sp.latin)>=0;
}
function kinOf(sp){
  var pool=SPECIES.filter(function(s){return s!==sp&&s.type!=='other'&&s.gen&&s.gen===sp.gen;});
  if(!pool.length)pool=SPECIES.filter(function(s){return s!==sp&&s.type!=='other'&&s.fam&&s.fam===sp.fam;});
  return pool;
}
function pickKin(sp,n){
  var pool=kinOf(sp).slice(),out=[];
  while(out.length<n&&pool.length){out.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0]);}
  return out;
}
/* 每题的依据出处：指向该树种的志书原文页 */
function speciesSrc(id){
  var sp=SP_BY_ID[id];if(!sp)return null;
  var la=encodeURIComponent(sp.latin);
  return sp.frps?{t:'《中国植物志》第 '+sp.frps+' 卷',u:'https://www.iplant.cn/info/'+la+'?t=z'}
                :{t:'《中国植物志》· 植物智物种页',u:'https://www.iplant.cn/info/'+la};
}
var LEAFZH={fan:'扇形叶',needle:'针形叶',scale:'鳞形叶',broad:'阔叶',
  lobed:'裂叶',palm:'棕榈状叶',compound:'复叶',fern:'蕨叶',bottle:'瓶状干',bamboo:'竹状秆'};

var BANK=[];

/* ---------- 形态描述题 + 物候题（按站内树种数据生成） ---------- */
SPECIES.forEach(function(sp){
  if(sp.type==='other')return;
  var opts=[sp].concat(distractors(sp,3)).sort(function(){return Math.random()-0.5;});
  BANK.push({q:sp.morph,o:opts.map(function(s){return s.id;}),a:opts.indexOf(sp),
    kind:'morph',sp:sp.id,why:sp.desc,src:speciesSrc(sp.id)});
  if(sp.phen){
    var opts2=[sp].concat(distractors(sp,3)).sort(function(){return Math.random()-0.5;});
    BANK.push({q:'物候记录：'+sp.phen.flo+'；'+sp.phen.aut+'。这是哪种树？',
      o:opts2.map(function(s){return s.id;}),a:opts2.indexOf(sp),
      kind:'phen',sp:sp.id,why:sp.zh+'（'+sp.latin+'）的物候节律依其分布区气候与志书记载。',src:speciesSrc(sp.id)});
  }
});

/* ---------- 考据题：来自 quizfacts.js，全部单项选择 ---------- */
var FACTS=window.QUIZ_FACTS||[];
FACTS.forEach(function(q){
  if(q.text){
    /* 文字选项（形态学术语、林学实务）：打乱后重算正确项下标 */
    var opts=shuffleInPlace(q.o.slice());
    BANK.push({q:q.q,o:opts,a:opts.indexOf(q.o[q.a]),kind:'fact',text:1,tag:q.tag,why:q.why,src:q.src});
    return;
  }
  var ans=q.o[q.a];
  if(!ans||!SP_BY_ID[ans])return;            /* 答案必须是站内收录的树种 */
  var keep=[ans];
  q.o.forEach(function(id){if(id!==ans&&SP_BY_ID[id]&&keep.indexOf(id)<0)keep.push(id);});
  var pool=SPECIES.filter(function(s){return keep.indexOf(s.id)<0&&s.type===SP_BY_ID[ans].type;});
  if(pool.length<3)pool=SPECIES.filter(function(s){return keep.indexOf(s.id)<0;});
  while(keep.length<4&&pool.length){keep.push(pool.splice(Math.floor(Math.random()*pool.length),1)[0].id);}
  if(keep.length!==4)return;
  shuffleInPlace(keep);
  BANK.push({q:q.q,o:keep,a:keep.indexOf(ans),kind:'fact',sp:ans,why:q.why,
    src:q.src||speciesSrc(ans)});
});

/* ---------- 易混辨析：用该树种的通俗描述作线索，干扰项放同属/同科树种 ---------- */
SPECIES.forEach(function(sp){
  if(sp.type==='other')return;
  var kin=pickKin(sp,2);
  if(!kin.length)return;
  var clue='';
  ['desc','use','morph'].some(function(k){
    if(sp[k]&&!hasName(sp[k],sp)){clue=sp[k];return true;}
    return false;
  });
  if(!clue)return;
  var opts=fillOpts(sp,[sp].concat(kin),4);
  if(opts.length<4)return;
  shuffleInPlace(opts);
  var kinWord=kin[0].gen===sp.gen?'同属「'+sp.gen+'」的':'同科「'+sp.fam+'」的';
  BANK.push({
    q:'易混辨析：'+String(clue).replace(/。\s*$/,'')+'。——这是下面哪一种树？',
    o:opts.map(function(s){return s.id;}),a:opts.indexOf(sp),
    kind:'diff',sp:sp.id,
    why:'它是 '+sp.zh+'（'+sp.latin+'）。'+kinWord+kin[0].zh+' 最容易被认错，它的形态是：'+kin[0].morph,
    src:speciesSrc(sp.id)
  });
});

/* ---------- 反向查种：科/属/叶/保护/分布逐条加线索，必须收敛到唯一一种才出题 ---------- */
var REV_CLUES=[
  {text:function(sp){return '属「'+sp.gen+'」';},ok:function(sp){return !!sp.gen;},hit:function(sp,s){return s.gen===sp.gen;}},
  {text:function(sp){return '科「'+sp.fam+'」';},ok:function(sp){return !!sp.fam;},hit:function(sp,s){return s.fam===sp.fam;}},
  {text:function(sp){return '叶为'+LEAFZH[sp.leaf];},ok:function(sp){return !!LEAFZH[sp.leaf];},hit:function(sp,s){return s.leaf===sp.leaf;}},
  {text:function(sp){return '保护级别「'+sp.prot+'」';},ok:function(sp){return sp.prot==='国家一级保护';},hit:function(sp,s){return s.prot===sp.prot;}},
  {text:function(sp){return '分布于'+sp.pv[0];},ok:function(sp){return !!(sp.pv&&sp.pv.length);},hit:function(sp,s){return !!(s.pv&&s.pv.indexOf(sp.pv[0])>=0);}}
];
SPECIES.forEach(function(sp){
  if(sp.type==='other')return;
  var all=SPECIES.filter(function(s){return s.type!=='other';});
  var used=[],chosen=[],inter=all;
  for(var i=0;i<REV_CLUES.length;i++){
    var c=REV_CLUES[i];
    if(!c.ok(sp))continue;
    var txt=c.text(sp);
    /* 「银杏属」「水杉属」这类属名本身含树名，写出来等于报答案，直接不采用 */
    if(txt.indexOf(sp.zh)>=0)continue;
    var trial=chosen.concat([c]);
    var hit=all.filter(function(s){return trial.every(function(cc){return cc.hit(sp,s);});});
    /* 线索必须真的收窄；写成什么都筛不掉的（如"叶为针形叶"配松科）一律不要 */
    if(hit.length===inter.length)continue;
    used.push(txt);chosen=trial;inter=hit;
    if(inter.length===1&&used.length>=2)break;
  }
  /* 只认可"全部线索合起来唯一锁定"的题，宁缺毋滥 */
  if(inter.length!==1||used.length<2)return;
  var opts=fillOpts(sp,[sp].concat(distractors(sp,3)),4);
  if(opts.length<4)return;
  shuffleInPlace(opts);
  BANK.push({
    q:'反向查种：'+used.join('、')+'。——这是哪一种树？',
    o:opts.map(function(s){return s.id;}),a:opts.indexOf(sp),
    kind:'rev',sp:sp.id,
    why:sp.zh+'（'+sp.latin+'）：'+sp.morph,
    src:speciesSrc(sp.id)
  });
});

/* 事实题答案位均摊：随机打乱后总有几个位置扎堆，按 0/1/2/3 轮转把正确项挪到目标位 */
(function(){
  var n=0;
  BANK.forEach(function(b){
    if(b.kind!=='fact')return;
    var t=n%4;n++;
    if(b.a===t)return;
    var tmp=b.o[t];b.o[t]=b.o[b.a];b.o[b.a]=tmp;b.a=t;
  });
})();

window.QUIZ={BANK:BANK};
})();
