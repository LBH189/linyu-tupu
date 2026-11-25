/* ============ 我的小世界：3D 绿色星球引擎 ============ */
(function(){
'use strict';
var D2R=Math.PI/180, R2D=180/Math.PI;
function clamp(v,a,b){return v<a?a:v>b?b:v;}

/* ---- 无缝值噪声（x 方向按周期回绕） ---- */
function hash2(x,y){var h=(x*374761393+y*668265263)|0;h=(h^(h>>13))*1274126177|0;return ((h^(h>>16))>>>0)/4294967295;}
function vnoise(x,y,per){
  var xi=Math.floor(x), yi=Math.floor(y), fx=x-xi, fy=y-yi;
  var sx=fx*fx*(3-2*fx), sy=fy*fy*(3-2*fy);
  function g(ix,iy){return hash2(((ix%per)+per)%per,iy);}
  var a=g(xi,yi), b=g(xi+1,yi), c=g(xi,yi+1), d=g(xi+1,yi+1);
  return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy;
}
function fbm(u,v){
  return vnoise(u*6,v*3,6)*0.55+vnoise(u*12+3,v*6+1,12)*0.30+vnoise(u*24+7,v*12+5,24)*0.15;
}

/* ---- 绿色星球陆地表（512×256，一次性烘焙） ---- */
var LW=512, LH=256, land=null;
function bakeLand(){
  land=new Uint8ClampedArray(LW*LH*3);
  for(var y=0;y<LH;y++){
    var lat=90-(y+0.5)/LH*180, al=Math.abs(lat);
    for(var x=0;x<LW;x++){
      var u=x/LW, v=y/LH;
      var h=fbm(u,v), mo=fbm(u+0.37,v+0.61);
      var r,g,b;
      if(mo<0.34){var dp=0.34-mo;r=26+dp*40;g=104+dp*60;b=116+dp*50;}
      else if(mo>0.74){r=122;g=152;b=86;}
      else if(h<0.42){r=24;g=74;b=44;}
      else if(h<0.60){r=47;g=122;b=68;}
      else {r=96;g=154;b=88;}
      if(al>70){var t=clamp((al-70)/12,0,1);r+=(214-r)*t;g+=(232-g)*t;b+=(226-b)*t;}
      var i=(y*LW+x)*3;land[i]=r;land[i+1]=g;land[i+2]=b;
    }
  }
}

var canvas=null, ctx=null, hooks={};
var vw=0, vh=0, R0=150, dpr=1;
var cam={lam:20,phi:18}, tgt={lam:20,phi:18}, zoom=1, zoomT=1;
var drag=null, moved=false, hover=-1, sel=-1, pulseI=-1, pulseT=0;
var PHI_LIM=60, spinL=0, spinP=0;
var trees=[], running=true, rafId=null, lastUser=0, visTick=0, visible=true;
var buf=document.createElement('canvas'), bctx=buf.getContext('2d'), bImg=null, bSize=0, surfKey='';
var BASE=[7,14,24,36,50];
/* 尺寸随阶段＋阶段内生长值 g 平滑增大：施用道具后肉眼可见地长高；续养等级再叠高度系数 */
function treeSize(t,r,persp){
  var st=clamp(t.stage||0,0,4), g=clamp((t.g||0)/100,0,1);
  var b=BASE[st], n=st<4?BASE[st+1]:BASE[4]*1.08;
  var sz=(b+(n-b)*g)*(r/300)*persp;
  var ex=t.ex||0;
  if(ex)sz*=1+0.16*ex;
  if(isShrub(spOf(t)))sz*=0.72;
  return sz;
}
function spOf(t){
  var id=t&&t.sp;
  if(!id)return null;
  if(window.SP_BY_ID&&window.SP_BY_ID[id])return window.SP_BY_ID[id];
  var all=window.SPECIES||[];
  for(var i=0;i<all.length;i++){if(all[i]&&all[i].id===id)return all[i];}
  var ext=window.SPECIES_EXT||{};
  return ext[id]||null;
}
/* 树的视觉包围（相对地面高度 cy / 半径 cr）：选中圈按它贴合树形 */
function treeGeo(t,sz){
  var st=clamp(t.stage||0,0,4);
  if(st===0)return {cy:0,cr:sz*0.55};
  if(st===1)return {cy:sz*0.34,cr:sz*0.55};
  if(st===2)return {cy:sz*0.45,cr:sz*0.58};
  if(st===3)return {cy:sz*0.64,cr:sz*0.52};
  return {cy:sz*0.60,cr:sz*0.58};
}

/* ================= 形态：把树种映射到真实树形 =================
   顺序敏感：先匹配更具体的属名，再落到大类。
   匹配键用「属」全名（如 松属 / 栎属），避免「杏属」误伤「银杏属」这类串味 */
var FORM_RULES=[
  /* 银杏必须最先判：杏属会误伤银杏属 */
  ['银杏属','ginkgo'],
  /* 高大乔木 / 热带雨林 */
  ['鹅掌楸属','euca'],['望天树属','euca'],['柳安属','euca'],['珙桐属','euca'],
  ['桉属','euca'],['木棉属','euca'],['木麻黄属','euca'],['橡胶树属','euca'],['油桐属','euca'],
  /* 针叶：落叶松类 */
  ['落叶松属','spruce'],['云杉属','spruce'],['冷杉属','spruce'],['银杉属','spruce'],['油杉属','spruce'],['铁杉属','spruce'],
  /* 针叶：杉类 / 柏类 */
  ['水杉属','cedar'],['杉木属','cedar'],['柳杉属','cedar'],['台湾杉属','cedar'],['水松属','cedar'],['柏木属','cedar'],
  ['侧柏属','cypress'],['刺柏属','cypress'],['杜松属','cypress'],
  /* 裸子植物杂形 */
  ['苏铁属','cycad'],['红豆杉属','yew'],['榧属','yew'],['三尖杉属','conifer'],['罗汉松属','conifer'],
  /* 松类 */
  ['松属','pine'],['雪松属','pine'],['金钱松属','pine'],
  /* 竹 */
  ['刚竹属','bamboo'],['簕竹属','bamboo'],['箬竹属','bamboo'],['淡竹属','bamboo'],['苦竹属','bamboo'],
  /* 棕榈 / 桫椤 */
  ['椰子属','palm'],['槟榔属','palm'],['蒲葵属','palm'],['棕榈属','palm'],['海枣属','palm'],
  ['桫椤属','fern'],['观音座莲属','fern'],
  /* 杨柳 */
  ['枫杨属','oak'],['杨属','poplar'],['钻天杨属','poplar'],['胡杨属','poplar'],['柽柳属','shrub'],['柳属','willow'],
  /* 壳斗科等常规阔叶乔木 */
  ['栎属','oak'],['栗属','oak'],['锥属','oak'],['榆属','oak'],['青檀属','oak'],['朴属','oak'],['榉属','oak'],
  ['椴属','oak'],['枫杨属','oak'],['梣属','oak'],['樟属','oak'],['楠属','oak'],['润楠属','oak'],['青冈属','oak'],
  ['石栎属','oak'],['冬青属','oak'],['女贞属','oak'],['胡桃属','oak'],['桑属','oak'],['构属','oak'],['榕属','oak'],
  /* 泡桐类 */
  ['楸树属','paulownia'],['泡桐属','paulownia'],['梓属','paulownia'],
  /* 槭 / 枫 / 漆类 */
  ['槭属','maple'],['枫香树属','maple'],['栾树属','maple'],['黄栌属','maple'],['漆树属','maple'],
  ['无患子属','maple'],['七叶树属','maple'],['黄连木属','maple'],
  /* 山茶科等常绿密冠 */
  ['山茶属','camellia'],['厚皮香属','camellia'],['木荷属','camellia'],['木犀属','camellia'],
  /* 果树 */
  ['沙拐枣属','shrub'],
  ['苹果属','orchard'],['梨属','orchard'],['李属','orchard'],['樱桃属','orchard'],['柑橘属','orchard'],['枳属','orchard'],
  ['枇杷属','orchard'],['柿属','orchard'],['枣属','orchard'],['石榴属','orchard'],['龙眼属','orchard'],['荔枝属','orchard'],
  ['番石榴属','orchard'],['黄皮属','orchard'],['山楂属','orchard'],
  /* 豆科等 */
  ['刺槐属','legume'],['槐属','legume'],['合欢属','legume'],['黄檀属','legume'],['锦鸡儿属','legume'],
  ['紫穗槐属','legume'],['羊蹄甲属','legume'],['相思树属','legume'],['胡颓子属','legume'],['沙棘属','legume'],
  /* 藤本 */
  ['葡萄属','vine'],['猕猴桃属','vine'],['爬山虎属','vine'],
  /* 悬铃木 */
  ['悬铃木属','plane'],
  /* 灌木 */
  ['蔷薇属','shrub'],['芍药属','shrub'],['连翘属','shrub'],['忍冬属','shrub'],['枸杞属','shrub'],['柽柳属','shrub'],
  ['沙柳属','shrub'],['白刺属','shrub'],['梭梭属','shrub'],['栀子属','shrub'],['龙舌兰属','shrub'],['咖啡属','shrub'],
  /* 一般阔叶 */
  ['玉兰属','broad'],['杜仲属','broad'],['沉香属','broad'],['山茱萸属','broad'],['蜡梅属','broad'],['蚬木属','broad'],['桦木属','broad']
];
function formOf(sp){
  if(!sp)return 'broad';
  var g=String(sp.gen||''), f=String(sp.fam||''), leaf=String(sp.leaf||'');
  for(var i=0;i<FORM_RULES.length;i++){
    if(g.indexOf(FORM_RULES[i][0])>=0)return FORM_RULES[i][1];
  }
  if(/松科/.test(f))return 'pine';
  if(/杉科/.test(f))return 'cedar';
  if(/柏科/.test(f))return 'cypress';
  if(/红豆杉科|三尖杉科/.test(f))return 'conifer';
  if(/棕榈科/.test(f))return 'palm';
  if(/禾本科/.test(f)&&/竹/.test(g))return 'bamboo';
  if(/杨柳科/.test(f))return /柳属/.test(g)?'willow':'poplar';
  if(/蔷薇科/.test(f))return 'orchard';
  if(/豆科/.test(f))return 'legume';
  if(/山茶科/.test(f))return 'camellia';
  if(/木犀科/.test(f))return 'camellia';
  if(/槭树科|无患子科/.test(f))return 'maple';
  if(/壳斗科|榆科|樟科|桑科|胡桃科|木兰科/.test(f))return 'oak';
  if(leaf==='fan')return 'ginkgo';
  if(leaf==='needle')return 'pine';
  if(leaf==='scale')return 'cypress';
  if(leaf==='palm')return 'palm';
  if(leaf==='compound')return 'legume';
  if(leaf==='lobed')return 'maple';
  if(leaf==='fern')return 'fern';
  if(leaf==='bamboo')return 'bamboo';
  if(sp.type==='gym')return 'conifer';
  if(sp.type==='palm')return 'palm';
  if(sp.type==='bamboo')return 'bamboo';
  if(sp.type==='fern')return 'fern';
  return 'broad';
}
/* 灌木：形态描述里只写「灌木」而没有「乔木」 */
function isShrub(sp){
  if(!sp)return false;
  var m=String(sp.morph||sp.desc||'');
  if(m.indexOf('灌木')<0)return false;
  if(m.indexOf('乔木')>=0)return false;
  return true;
}
function hashId(s){var h=0;for(var i=0;i<String(s).length;i++)h=(h*31+String(s).charCodeAt(i))|0;return Math.abs(h);}
function rnd(seed){var x=Math.sin(seed*12.9898+78.233)*43758.5453;return x-Math.floor(x);}

/* ---- 色彩 ---- */
function hex2rgb(h){h=String(h||'#7fd8a4').replace('#','');if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];var n=parseInt(h,16);return [(n>>16)&255,(n>>8)&255,n&255];}
function shade(h,f){var c=hex2rgb(h);return 'rgb('+Math.round(clamp(c[0]*f,0,255))+','+Math.round(clamp(c[1]*f,0,255))+','+Math.round(clamp(c[2]*f,0,255))+')';}
function tint(h,t){var c=hex2rgb(h);return 'rgb('+Math.round(c[0]+(255-c[0])*t)+','+Math.round(c[1]+(255-c[1])*t)+','+Math.round(c[2]+(255-c[2])*t)+')';}
function blob(g2,x,y,rx,ry,fill,alpha){
  if(alpha!=null){g2.globalAlpha*=alpha;}
  g2.fillStyle=fill;g2.beginPath();g2.ellipse(x,y,Math.max(0.4,rx),Math.max(0.4,ry),0,0,7);g2.fill();
  if(alpha!=null)g2.globalAlpha/=alpha;
}
/* 一枚扇形叶（银杏） */
function fanLeaf(g2,x,y,s,dir,col){
  g2.save();g2.translate(x,y);g2.rotate(dir);
  g2.fillStyle=col||'#f3d45c';
  g2.beginPath();g2.moveTo(0,0);g2.arc(0,0,Math.max(0.6,s),-0.62,0.62,false);g2.closePath();g2.fill();
  g2.strokeStyle='rgba(150,110,30,.55)';g2.lineWidth=Math.max(0.4,s*0.07);
  g2.beginPath();g2.moveTo(0,0);g2.lineTo(s*0.92,0);g2.stroke();
  g2.restore();
}
/* 一枚掌状叶（槭） */
function palmateLeaf(g2,x,y,s,dir,col){
  g2.save();g2.translate(x,y);g2.rotate(dir);
  g2.fillStyle=col||'#c96a2c';
  g2.beginPath();
  for(var i=-2;i<=2;i++){var a=i*0.36;g2.moveTo(0,0);g2.lineTo(Math.cos(a)*s,Math.sin(a)*s);}
  g2.closePath();g2.fill();
  g2.restore();
}
/* 一枚心形大叶（泡桐） */
function heartLeaf(g2,x,y,s,dir,col){
  g2.save();g2.translate(x,y);g2.rotate(dir);
  g2.fillStyle=col||'#4f9a45';
  g2.beginPath();
  g2.moveTo(0,s*0.5);
  g2.bezierCurveTo(-s*0.75,s*0.15,-s*0.6,-s*0.6,0,-s*0.28);
  g2.bezierCurveTo(s*0.6,-s*0.6,s*0.75,s*0.15,0,s*0.5);
  g2.closePath();g2.fill();
  g2.restore();
}
/* 针叶簇（松/云杉枝端） */
function needleTuft(g2,x,y,s,hue,seed){
  for(var i=0;i<8;i++){
    var a=-Math.PI*0.92+i*0.29+rnd(seed+i)*0.12, L=s*(0.75+rnd(seed+i*2.1)*0.55);
    g2.strokeStyle=shade(hue,0.86+0.26*rnd(seed+i*3));
    g2.lineWidth=Math.max(0.5,s*0.17);g2.lineCap='round';
    g2.beginPath();g2.moveTo(x,y);g2.lineTo(x+Math.cos(a)*L,y+Math.sin(a)*L);g2.stroke();
  }
}

/* ================= 各种树冠 ================= */
function crownBlobs(g2,sp,x,y,r,kind){
  var hue=(sp&&sp.hue)||'#7fd8a4', sd=hashId((sp&&sp.id)||'broad');
  var n=kind==='camellia'?8:kind==='orchard'?5:6;
  for(var i=0;i<n;i++){
    var a=i/n*6.283+sd%1, rr=r*(0.5+0.28*rnd(sd+i*3.7));
    blob(g2,x+Math.cos(a)*r*0.44,y+Math.sin(a)*r*0.34,rr,rr*0.88,shade(hue,0.9),0.95);
  }
  blob(g2,x,y-r*0.06,r*0.62,r*0.54,shade(hue,1.04),1);
  if(kind==='camellia'){
    g2.fillStyle=shade(hue,0.62);
    for(var j=0;j<16;j++){var aa=rnd(sd+j*2.3)*6.283, rr2=r*(0.2+0.5*rnd(sd+j*5.1));
      g2.beginPath();g2.arc(x+Math.cos(aa)*rr2,y+Math.sin(aa)*rr2*0.8,Math.max(0.5,r*0.05),0,7);g2.fill();}
  }
  if(kind==='orchard'){
    g2.strokeStyle=shade(hue,0.62);g2.lineWidth=Math.max(0.5,r*0.05);
    for(var m=0;m<5;m++){var a2=rnd(sd+m*7.7)*6.283, rr3=r*(0.35+0.4*rnd(sd+m*3.3));
      g2.beginPath();g2.moveTo(x,y);g2.lineTo(x+Math.cos(a2)*rr3*0.8,y+Math.sin(a2)*rr3*0.6);g2.stroke();}
  }
  blob(g2,x-r*0.28,y-r*0.34,r*0.34,r*0.28,tint(hue,0.4),0.32);
}
function crownGinkgo(g2,sp,x,y,r){
  var hue=(sp&&sp.hue)||'#f0cf52', sd=hashId((sp&&sp.id)||'ginkgo'), i, a, rr;
  /* 主枝先画，藏在冠里 */
  g2.strokeStyle='rgba(120,88,30,.55)';g2.lineWidth=Math.max(0.6,r*0.08);g2.lineCap='round';
  for(i=0;i<3;i++){
    a=(i-1)*0.6+(rnd(sd+i*9.1)-0.5)*0.3;
    g2.beginPath();g2.moveTo(x,y+r*0.45);
    g2.quadraticCurveTo(x+Math.cos(a)*r*0.2,y+r*0.1,x+Math.cos(a)*r*0.45,y-r*0.1);g2.stroke();
  }
  /* 冠体：层层叠出的实心卵形金冠，不再是零散叶片 */
  for(i=0;i<8;i++){
    a=i/8*6.283+(sd%1)*0.5;
    rr=r*(0.42+0.12*rnd(sd+i*3.7));
    blob(g2,x+Math.cos(a)*r*0.34,y+Math.sin(a)*r*0.30-r*0.08,rr,rr*0.92,shade(hue,0.78+0.14*rnd(sd+i*2.1)),1);
  }
  blob(g2,x,y-r*0.18,r*0.5,r*0.46,shade(hue,0.96),1);
  blob(g2,x-r*0.02,y-r*0.34,r*0.34,r*0.28,shade(hue,1.06),1);
  /* 叶缘：一圈扇形叶把轮廓咬成银杏的扇面感 */
  for(i=0;i<12;i++){
    a=i/12*6.283+rnd(sd+i)*0.36;
    rr=r*(0.68+0.10*rnd(sd+i*2.7));
    fanLeaf(g2,x+Math.cos(a)*rr*0.88,y+Math.sin(a)*rr*0.8-r*0.1,r*0.2,a+Math.PI/2,shade(hue,0.9+0.22*rnd(sd+i*3.3)));
  }
  blob(g2,x-r*0.22,y-r*0.48,r*0.2,r*0.15,tint(hue,0.5),0.5);
}
function crownConifer(g2,sp,x,y,r,kind){
  var hue=sp.hue||'#2f6b46';
  var tiers=kind==='spruce'?4:kind==='cypress'?5:4;
  var w0=kind==='spruce'?r*0.40:kind==='cypress'?r*0.5:r*0.62;
  var h=kind==='cypress'?r*1.95:kind==='spruce'?r*1.7:r*1.5;
  for(var i=0;i<tiers;i++){
    var t=i/tiers, ww=w0*(1-t*0.76), yy=y-r*0.05-i*(h*0.62/tiers);
    g2.fillStyle=shade(hue,1.08-t*0.18);
    g2.beginPath();g2.moveTo(x,yy-h*0.62/tiers);
    g2.lineTo(x-ww,yy);g2.quadraticCurveTo(x,yy+ww*0.14,x+ww,yy);g2.closePath();g2.fill();
    g2.fillStyle='rgba(255,255,255,.08)';
    g2.beginPath();g2.moveTo(x,yy-h*0.62/tiers);g2.lineTo(x-ww*0.28,yy-h*0.05);g2.lineTo(x-ww*0.05,yy);g2.closePath();g2.fill();
  }
  g2.fillStyle=shade(hue,1.14);
  g2.beginPath();g2.moveTo(x,y-h);g2.lineTo(x-w0*0.15,y-r*0.42);g2.lineTo(x+w0*0.15,y-r*0.42);g2.closePath();g2.fill();
  if(kind==='cedar'){
    g2.strokeStyle=shade(hue,0.78);g2.lineWidth=Math.max(0.6,r*0.055);g2.lineCap='round';
    for(var j=0;j<6;j++){var a=j/6*6.283+0.4;
      g2.beginPath();g2.moveTo(x,y-r*0.18);
      g2.quadraticCurveTo(x+Math.cos(a)*r*0.5,y+Math.sin(a)*r*0.3,x+Math.cos(a)*r*0.72,y+Math.sin(a)*r*0.58);g2.stroke();}
  }
}
function crownPine(g2,sp,x,y,r){
  var hue=sp.hue||'#2e5f3a', sd=hashId(sp.id);
  var n=4;
  for(var i=0;i<n;i++){
    var a=Math.PI*(0.2+0.6*(i/(n-1)));
    var bx=x+Math.cos(a)*r*0.55, by=y-r*0.42+Math.sin(a)*r*0.3;
    needleTuft(g2,bx,by,r*0.46,hue,sd+i*11);
  }
  needleTuft(g2,x,y-r*0.66,r*0.4,hue,sd+3);
}
function crownBamboo(g2,sp,x,y,r){
  var hue=sp.hue||'#5aa04a', sd=hashId(sp.id);
  var h=r*2.15;
  g2.strokeStyle=shade(hue,0.92);g2.lineWidth=Math.max(1,r*0.17);g2.lineCap='round';
  g2.beginPath();g2.moveTo(x,y);g2.quadraticCurveTo(x+r*0.05,y-h*0.5,x,y-h);g2.stroke();
  g2.strokeStyle=shade(hue,0.66);g2.lineWidth=Math.max(0.6,r*0.05);
  for(var i=1;i<=5;i++){var yy=y-h*i/5;g2.beginPath();g2.moveTo(x-r*0.12,yy);g2.lineTo(x+r*0.12,yy);g2.stroke();}
  for(var j=0;j<8;j++){
    var t=0.4+0.55*rnd(sd+j*3.3), yy2=y-h*t, dir=(j%2?1:-1);
    g2.strokeStyle=shade(hue,1.05);g2.lineWidth=Math.max(0.7,r*0.075);g2.lineCap='round';
    for(var k=0;k<3;k++){
      var a=dir*(0.18+k*0.34), L=r*0.62*(0.7+0.45*rnd(sd+j*5+k*1.7));
      g2.beginPath();g2.moveTo(x,yy2);
      g2.quadraticCurveTo(x+Math.cos(a)*L*0.6,yy2+Math.sin(a)*L*0.35,x+Math.cos(a)*L,yy2+Math.sin(a)*L*0.5);
      g2.stroke();
    }
  }
}
function crownPalm(g2,sp,x,y,r){
  var hue=sp.hue||'#3f9d5a';
  for(var i=0;i<8;i++){
    var a=-Math.PI/2+(i-3.5)*0.44, L=r*(1.0+0.18*Math.cos(a));
    g2.strokeStyle=shade(hue,0.92+0.16*(i%2));g2.lineWidth=Math.max(1,r*0.13);g2.lineCap='round';
    g2.beginPath();g2.moveTo(x,y);
    g2.quadraticCurveTo(x+Math.cos(a)*L*0.55,y+Math.sin(a)*L*0.8,x+Math.cos(a)*L,y+Math.sin(a)*L*0.3);g2.stroke();
    g2.lineWidth=Math.max(0.4,r*0.045);
    for(var j=1;j<=5;j++){var t=j/6, px=x+Math.cos(a)*L*t*0.92, py=y+Math.sin(a)*L*(0.28+0.42*t);
      g2.beginPath();g2.moveTo(px,py);g2.lineTo(px+Math.cos(a+0.55)*r*0.2,py+Math.sin(a+0.55)*r*0.2);g2.stroke();
      g2.beginPath();g2.moveTo(px,py);g2.lineTo(px+Math.cos(a-0.55)*r*0.2,py+Math.sin(a-0.55)*r*0.2);g2.stroke();}
  }
}
function crownFern(g2,sp,x,y,r){
  var hue=sp.hue||'#3f9d5a';
  for(var i=0;i<7;i++){
    var a=-Math.PI/2+(i-3)*0.46, L=r*1.05;
    g2.strokeStyle=shade(hue,0.95);g2.lineWidth=Math.max(0.8,r*0.09);g2.lineCap='round';
    g2.beginPath();g2.moveTo(x,y+r*0.2);
    g2.quadraticCurveTo(x+Math.cos(a)*L*0.5,y+Math.sin(a)*L*0.95,x+Math.cos(a)*L*1.05,y+Math.sin(a)*L*0.55);g2.stroke();
    g2.lineWidth=Math.max(0.4,r*0.04);
    for(var j=1;j<=6;j++){var t=j/7, px=x+Math.cos(a)*L*t, py=y+Math.sin(a)*L*(0.55+0.42*t);
      g2.beginPath();g2.moveTo(px,py);g2.lineTo(px+Math.cos(a+0.9)*r*0.18,py+Math.sin(a+0.9)*r*0.18);g2.stroke();
      g2.beginPath();g2.moveTo(px,py);g2.lineTo(px+Math.cos(a-0.9)*r*0.18,py+Math.sin(a-0.9)*r*0.18);g2.stroke();}
  }
}
function crownWillow(g2,sp,x,y,r){
  var hue=sp.hue||'#8fbf5f';
  blob(g2,x,y-r*0.34,r*0.74,r*0.5,shade(hue,0.95),0.95);
  blob(g2,x-r*0.22,y-r*0.5,r*0.42,r*0.3,tint(hue,0.22),0.5);
  g2.strokeStyle=shade(hue,0.82);g2.lineWidth=Math.max(0.5,r*0.045);g2.lineCap='round';
  for(var i=0;i<14;i++){
    var a=-Math.PI*0.94+i*(Math.PI*0.88/13);
    var sx=x+Math.cos(a)*r*0.7, sy=y-r*0.3+Math.sin(a)*r*0.34;
    g2.beginPath();g2.moveTo(sx,sy);
    g2.quadraticCurveTo(sx+Math.cos(a)*r*0.08,sy+r*0.42,sx+Math.cos(a)*r*0.02,sy+r*0.82);g2.stroke();
  }
}
function crownColumn(g2,sp,x,y,r){
  var hue=sp.hue||'#7fb069';
  blob(g2,x,y-r*0.5,r*0.42,r*0.92,shade(hue,0.94),0.95);
  blob(g2,x,y-r*0.62,r*0.3,r*0.7,shade(hue,1.05),0.8);
  g2.strokeStyle=shade(hue,0.78);g2.lineWidth=Math.max(0.4,r*0.035);
  for(var i=0;i<6;i++){var a=rnd(i*7.7)*6.283;
    g2.beginPath();g2.moveTo(x+Math.cos(a)*r*0.1,y-r*0.9);
    g2.quadraticCurveTo(x+Math.cos(a)*r*0.3,y-r*0.5,x+Math.cos(a)*r*0.22,y-r*0.05);g2.stroke();}
}
function crownAiry(g2,sp,x,y,r){
  var hue=sp.hue||'#8cc06a', sd=hashId(sp.id);
  for(var i=0;i<9;i++){
    var a=i/9*6.283+sd%1, rr=r*(0.3+0.5*rnd(sd+i*4.3));
    g2.fillStyle=shade(hue,0.9+0.2*rnd(sd+i));
    g2.beginPath();g2.ellipse(x+Math.cos(a)*rr*0.8,y-r*0.3+Math.sin(a)*rr*0.6,r*0.26,r*0.16,a,0,7);g2.fill();
  }
  g2.strokeStyle=shade(hue,0.7);g2.lineWidth=Math.max(0.4,r*0.04);
  for(var k=0;k<6;k++){var a2=rnd(sd+k*8.3)*6.283;
    g2.beginPath();g2.moveTo(x,y);
    g2.quadraticCurveTo(x+Math.cos(a2)*r*0.4,y-r*0.3,x+Math.cos(a2)*r*0.62,y+r*0.02);g2.stroke();}
}
function crownTall(g2,sp,x,y,r){
  var hue=sp.hue||'#6aa86f';
  blob(g2,x,y-r*0.72,r*0.4,r*0.62,shade(hue,0.95),0.92);
  blob(g2,x,y-r*0.9,r*0.26,r*0.4,tint(hue,0.2),0.55);
  g2.strokeStyle=shade(hue,0.7);g2.lineWidth=Math.max(0.4,r*0.04);
  for(var i=0;i<4;i++){var a=rnd(i*5.3)*6.283;
    g2.beginPath();g2.moveTo(x,y-r*0.3);g2.quadraticCurveTo(x+Math.cos(a)*r*0.3,y-r*0.5,x+Math.cos(a)*r*0.45,y-r*0.8);g2.stroke();}
}
function crownOpen(g2,sp,x,y,r){
  var hue=sp.hue||'#4f9a45', sd=hashId(sp.id);
  g2.strokeStyle=shade(hue,0.7);g2.lineWidth=Math.max(0.5,r*0.055);g2.lineCap='round';
  for(var i=0;i<5;i++){var a=rnd(sd+i*6.1)*6.283;
    g2.beginPath();g2.moveTo(x,y-r*0.1);
    g2.quadraticCurveTo(x+Math.cos(a)*r*0.3,y-r*0.4,x+Math.cos(a)*r*0.55,y-r*0.6);g2.stroke();}
  for(var j=0;j<6;j++){var a2=rnd(sd+j*3.9)*6.283, rr=r*(0.3+0.4*rnd(sd+j*2.7));
    heartLeaf(g2,x+Math.cos(a2)*rr,y-r*0.4+Math.sin(a2)*rr*0.7,r*0.28,a2+Math.PI/2,shade(hue,0.95+0.2*rnd(sd+j)));
  }
}
function crownVine(g2,sp,x,y,r){
  var hue=sp.hue||'#6f9c3f', sd=hashId(sp.id);
  g2.strokeStyle=shade(hue,0.78);g2.lineWidth=Math.max(0.6,r*0.07);g2.lineCap='round';
  for(var i=0;i<4;i++){var a=-Math.PI*0.95+i*0.42;
    g2.beginPath();g2.moveTo(x,y);
    g2.quadraticCurveTo(x+Math.cos(a)*r*0.6,y+Math.sin(a)*r*0.7,x+Math.cos(a)*r*0.9,y+Math.sin(a)*r*0.45);g2.stroke();}
  for(var j=0;j<9;j++){var a2=rnd(sd+j*4.7)*6.283, rr=r*(0.25+0.55*rnd(sd+j*6.1));
    blob(g2,x+Math.cos(a2)*rr,y-r*0.35+Math.sin(a2)*rr*0.75,r*0.18,r*0.15,shade(hue,0.95),0.95);}
}
function crownShrub(g2,sp,x,y,r){
  var hue=sp.hue||'#4e8f43', sd=hashId(sp.id);
  g2.strokeStyle='#6b4a2f';g2.lineWidth=Math.max(0.8,r*0.09);g2.lineCap='round';
  for(var i=0;i<4;i++){var a=-Math.PI*0.85+i*0.55;
    g2.beginPath();g2.moveTo(x,y);g2.quadraticCurveTo(x+Math.cos(a)*r*0.2,y-r*0.3,x+Math.cos(a)*r*0.42,y-r*0.55);g2.stroke();}
  for(var j=0;j<6;j++){var a2=rnd(sd+j*5.3)*6.283, rr=r*(0.25+0.4*rnd(sd+j*2.9));
    blob(g2,x+Math.cos(a2)*rr*0.8,y-r*0.45+Math.sin(a2)*rr*0.55,r*0.3,r*0.24,shade(hue,0.92+0.16*rnd(sd+j)),0.95);}
}
function crownPlane(g2,sp,x,y,r){
  var hue=sp.hue||'#8ab55c';
  blob(g2,x,y-r*0.42,r*0.66,r*0.62,shade(hue,0.94),0.94);
  g2.strokeStyle=shade(hue,0.72);g2.lineWidth=Math.max(0.5,r*0.05);
  for(var i=0;i<7;i++){var a=-Math.PI*0.9+i*0.3;
    g2.beginPath();g2.moveTo(x,y-r*0.1);g2.lineTo(x+Math.cos(a)*r*0.6,y-r*0.35+Math.sin(a)*r*0.35);g2.stroke();}
}
function crownGym(g2,sp,x,y,r,kind){
  if(kind==='yew'){blob(g2,x,y-r*0.4,r*0.44,r*0.6,shade(sp.hue||'#2f6b46',0.95),0.95);}
  else if(kind==='cycad'){
    var hue=sp.hue||'#4f8f43';
    for(var i=0;i<10;i++){var a=-Math.PI/2+(i-4.5)*0.3;
      g2.strokeStyle=shade(hue,0.9+0.2*(i%2));g2.lineWidth=Math.max(0.7,r*0.1);g2.lineCap='round';
      g2.beginPath();g2.moveTo(x,y-r*0.1);
      g2.quadraticCurveTo(x+Math.cos(a)*r*0.5,y+Math.sin(a)*r*0.5,x+Math.cos(a)*r*0.95,y+Math.sin(a)*r*0.25);g2.stroke();}
  } else {
    crownConifer(g2,sp,x,y,r,'cypress');
  }
}
function drawCrown(g2,sp,x,y,r,form){
  switch(form){
    case 'ginkgo':return crownGinkgo(g2,sp,x,y,r);
    case 'spruce':return crownConifer(g2,sp,x,y,r,'spruce');
    case 'cedar':return crownConifer(g2,sp,x,y,r,'cedar');
    case 'cypress':return crownConifer(g2,sp,x,y,r,'cypress');
    case 'conifer':case 'yew':case 'cycad':return crownGym(g2,sp,x,y,r,form);
    case 'pine':return crownPine(g2,sp,x,y,r);
    case 'bamboo':return crownBamboo(g2,sp,x,y,r);
    case 'palm':return crownPalm(g2,sp,x,y,r);
    case 'fern':return crownFern(g2,sp,x,y,r);
    case 'willow':return crownWillow(g2,sp,x,y,r);
    case 'poplar':return crownColumn(g2,sp,x,y,r);
    case 'maple':return crownMaple(g2,sp,x,y,r);
    case 'camellia':return crownBlobs(g2,sp,x,y,r,'camellia');
    case 'orchard':return crownBlobs(g2,sp,x,y,r,'orchard');
    case 'oak':return crownBlobs(g2,sp,x,y,r,'oak');
    case 'legume':return crownAiry(g2,sp,x,y,r);
    case 'euca':return crownTall(g2,sp,x,y,r);
    case 'paulownia':return crownOpen(g2,sp,x,y,r);
    case 'vine':return crownVine(g2,sp,x,y,r);
    case 'shrub':return crownShrub(g2,sp,x,y,r);
    case 'plane':return crownPlane(g2,sp,x,y,r);
    default:return crownBlobs(g2,sp,x,y,r,'broad');
  }
}
/* 枫/槭：圆冠之上点缀掌状叶 */
function crownMaple(g2,sp,x,y,r){
  crownBlobs(g2,sp,x,y,r,'broad');
  var sd=hashId((sp&&sp.id)||'maple'), hue=(sp&&sp.hue)||'#c96a2c';
  for(var i=0;i<7;i++){
    var a=rnd(sd+i*4.9)*6.283, rr=r*(0.35+0.45*rnd(sd+i*2.3));
    palmateLeaf(g2,x+Math.cos(a)*rr,y-r*0.4+Math.sin(a)*rr*0.7,r*0.24,a,shade(hue,0.9+0.2*rnd(sd+i)));
  }
}

/* ---- 树干 ---- */
function drawTrunk(g2,form,x,y,h,w){
  var col=form==='bamboo'?'#8aa85e':(form==='pine'?'#8a6a4a':'#6b4a2f');
  g2.strokeStyle=col;g2.lineWidth=Math.max(1,w);g2.lineCap='round';
  g2.beginPath();
  if(form==='pine'){g2.moveTo(x,y);g2.quadraticCurveTo(x+w*0.9,y-h*0.55,x-w*0.5,y-h);}
  else if(form==='willow'||form==='bamboo'){g2.moveTo(x,y);g2.quadraticCurveTo(x+w*0.3,y-h*0.6,x,y-h);}
  else{g2.moveTo(x,y);g2.lineTo(x,y-h);}
  g2.stroke();
}

/* ---- 各发育阶段的真实形状 ---- */
function drawTree(g2,t,x,y,sz){
  var st=t.stage||0, sp=spOf(t)||{}, hue=sp.hue||'#7fd8a4', form=formOf(sp), sd=hashId(t.sp+'|'+st);
  if(st===0){
    g2.fillStyle='#4a3320';g2.beginPath();g2.ellipse(x,y+sz*0.12,sz*0.66,sz*0.4,0,0,7);g2.fill();
    g2.fillStyle='#6b4a2f';g2.beginPath();g2.arc(x,y-sz*0.04,sz*0.5,0,7);g2.fill();
    g2.fillStyle='#f5b942';g2.beginPath();g2.arc(x-sz*0.15,y-sz*0.2,sz*0.17,0,7);g2.fill();
    return;
  }
  if(st===1){
    /* 萌芽：子叶顶土 */
    var h=sz*0.9;
    g2.strokeStyle='#9ccc65';g2.lineWidth=Math.max(1,sz*0.13);g2.lineCap='round';
    g2.beginPath();g2.moveTo(x,y+sz*0.18);g2.lineTo(x,y-h*0.42);g2.stroke();
    if(form==='ginkgo'){fanLeaf(g2,x-sz*0.2,y-h*0.42,sz*0.34,-1.1,shade(hue,1));fanLeaf(g2,x+sz*0.2,y-h*0.42,sz*0.34,1.1,shade(hue,1));}
    else if(form==='spruce'||form==='cedar'||form==='cypress'||form==='pine'||form==='conifer'||form==='yew'){
      needleTuft(g2,x,y-h*0.5,sz*0.32,hue,sd);
      needleTuft(g2,x-sz*0.12,y-h*0.32,sz*0.2,hue,sd+4);
    }
    else if(form==='bamboo'){
      g2.strokeStyle=shade(hue,1);g2.lineWidth=Math.max(0.8,sz*0.07);
      for(var i=0;i<2;i++){var a=(i?1:-1)*0.9;
        g2.beginPath();g2.moveTo(x,y-h*0.42);g2.quadraticCurveTo(x+a*sz*0.3,y-h*0.6,x+a*sz*0.42,y-h*0.5);g2.stroke();}
    }
    else if(form==='palm'){
      g2.strokeStyle=shade(hue,1);g2.lineWidth=Math.max(0.7,sz*0.07);
      for(var p=0;p<2;p++){var ap=-Math.PI/2+(p?0.5:-0.5);
        g2.beginPath();g2.moveTo(x,y-h*0.42);g2.lineTo(x+Math.cos(ap)*sz*0.42,y-h*0.42+Math.sin(ap)*sz*0.42);g2.stroke();}
    }
    else if(form==='fern'){
      g2.strokeStyle=shade(hue,1);g2.lineWidth=Math.max(0.7,sz*0.07);
      for(var f=0;f<2;f++){var af=-Math.PI/2+(f?0.5:-0.5);
        g2.beginPath();g2.moveTo(x,y-h*0.4);g2.quadraticCurveTo(x+Math.cos(af)*sz*0.3,y-h*0.6,x+Math.cos(af)*sz*0.44,y-h*0.3);g2.stroke();}
    }
    else if(form==='maple'){palmateLeaf(g2,x-sz*0.2,y-h*0.42,sz*0.3,-1.2,shade(hue,1));palmateLeaf(g2,x+sz*0.2,y-h*0.42,sz*0.3,1.2,shade(hue,1));}
    else if(form==='paulownia'){heartLeaf(g2,x-sz*0.2,y-h*0.42,sz*0.3,-1.2,shade(hue,1));heartLeaf(g2,x+sz*0.2,y-h*0.42,sz*0.3,1.2,shade(hue,1));}
    else{
      g2.fillStyle=shade(hue,1);
      leaf(g2,x,y-h*0.42,-1,sz*0.44);leaf(g2,x,y-h*0.42,1,sz*0.44);
    }
    return;
  }
  if(st===2){
    /* 幼苗：真叶初展 */
    var h2=sz*1.05;
    g2.strokeStyle='#6fae3f';g2.lineWidth=Math.max(1,sz*0.1);g2.lineCap='round';
    g2.beginPath();g2.moveTo(x,y+sz*0.18);g2.lineTo(x,y-h2*0.62);g2.stroke();
    if(form==='ginkgo'){
      for(var i=0;i<4;i++)fanLeaf(g2,x+(i%2?sz*0.18:-sz*0.18),y-h2*0.28-i*h2*0.13,sz*0.24,(i%2?1:-1)*1.1,shade(hue,0.95+0.1*i));
    } else if(form==='spruce'||form==='cedar'||form==='cypress'||form==='conifer'||form==='yew'||form==='pine'){
      crownConifer(g2,sp,x,y-h2*0.28,sz*0.3,form==='pine'?'cedar':(form==='spruce'?'spruce':'cypress'));
      g2.strokeStyle='#6b4a2f';g2.lineWidth=Math.max(0.8,sz*0.06);
      g2.beginPath();g2.moveTo(x,y+sz*0.18);g2.lineTo(x,y-h2*0.3);g2.stroke();
    } else if(form==='bamboo'){
      crownBamboo(g2,sp,x,y,sz*0.42);
    } else if(form==='palm'){
      crownPalm(g2,sp,x,y-h2*0.3,sz*0.34);
    } else if(form==='fern'){
      crownFern(g2,sp,x,y-h2*0.25,sz*0.32);
    } else if(form==='maple'){
      for(var j=0;j<4;j++)palmateLeaf(g2,x+(j%2?sz*0.16:-sz*0.16),y-h2*0.25-j*h2*0.12,sz*0.22,(j%2?1:-1)*1.1,shade(hue,0.95+0.1*j));
    } else if(form==='paulownia'){
      for(var k=0;k<4;k++)heartLeaf(g2,x+(k%2?sz*0.16:-sz*0.16),y-h2*0.25-k*h2*0.12,sz*0.24,(k%2?1:-1)*1.1,shade(hue,0.95+0.1*k));
    } else {
      g2.fillStyle=hue;
      for(var l=0;l<4;l++)leaf(g2,x,y-h2*0.22-l*h2*0.14,(l%2?1:-1),sz*0.34);
      leaf(g2,x,y-h2*0.66,0,sz*0.28);
    }
    return;
  }
  /* 幼树 / 冠木：主干 + 真实树形树冠 */
  var shrub=isShrub(sp);
  var trunkH=st===3?sz*0.5:sz*0.42;
  var crownR=(st===3?sz*0.4:sz*0.5)*(shrub?0.86:1);
  drawTrunk(g2,form,x,y,trunkH,Math.max(1.1,sz*(st===3?0.095:0.13)));
  var cy=y-trunkH-crownR*0.35;
  if(form==='bamboo'){crownBamboo(g2,sp,x,y-trunkH*0.1,crownR*0.85);return;}
  if(form==='palm'){crownPalm(g2,sp,x,y-trunkH*0.55,crownR*0.9);return;}
  if(form==='fern'){crownFern(g2,sp,x,y-trunkH*0.6,crownR*0.8);return;}
  if(form==='maple'){crownMaple(g2,sp,x,cy,crownR);return;}
  drawCrown(g2,sp,x,cy,crownR,form);
}
/* 一片叶子：从 (x,y) 朝 dir 方向伸出的椭圆 */
function leaf(g2,x,y,dir,len){
  g2.save();g2.translate(x,y);g2.rotate(dir*0.6);
  g2.beginPath();g2.ellipse(dir*len*0.5,0,len*0.5,len*0.24,0,0,7);g2.fill();
  g2.restore();
}

/* ================= 彩蛋生物 ================= */
var BIO_TIERS=[
  {vol:1.2,n:'小鸟',k:'bird',cnt:2,note:'第一群小鸟落在了你的小世界'},
  {vol:4,n:'蝴蝶',k:'butterfly',cnt:3,note:'蝴蝶闻着花香飞来了'},
  {vol:10,n:'小鹿',k:'deer',cnt:1,note:'一头小鹿走进了林子'},
  {vol:22,n:'松鼠',k:'squirrel',cnt:2,note:'松鼠在树梢间蹦跳'},
  {vol:45,n:'萤火虫',k:'firefly',cnt:8,note:'夜里亮起了萤火'}
];
var bio=[], bioTier=0, bioVol=0, bioSpawned=0;
function setBio(vol){
  bioVol=vol||0;
  var t=0,i,j;
  for(i=0;i<BIO_TIERS.length;i++)if(bioVol>=BIO_TIERS[i].vol)t=i+1;
  if(t<=bioTier){if(t<bioTier)bioTier=t;return 0;}
  bioTier=t;
  /* 一次跨过多个门槛时，把错过的每一档都补上，不重复放 */
  for(i=bioSpawned;i<t;i++){
    var tier=BIO_TIERS[i];
    for(j=0;j<tier.cnt;j++){
      bio.push({k:tier.k,lon:rnd(i*7.3+j*1.7+1)*360-180,lat:rnd(i*3.1+j*2.3+2)*110-55,ph:rnd(i*5.7+j)*6.283,
        spd:0.25+rnd(i*2.9+j)*0.5,w:rnd(i*11.3+j)});
    }
    bioSpawned=i+1;
  }
  return BIO_TIERS[t-1].note;
}
function drawBird(g2,x,y,s,flap){
  g2.strokeStyle='#3b3b46';g2.lineWidth=Math.max(0.7,s*0.16);g2.lineCap='round';
  var w=Math.sin(flap)*s*0.55;
  g2.beginPath();g2.moveTo(x-s*0.5,y-w);g2.quadraticCurveTo(x-s*0.2,y+s*0.18,x,y);g2.stroke();
  g2.beginPath();g2.moveTo(x+s*0.5,y-w);g2.quadraticCurveTo(x+s*0.2,y+s*0.18,x,y);g2.stroke();
  g2.fillStyle='#3b3b46';g2.beginPath();g2.ellipse(x,y+s*0.1,s*0.16,s*0.26,0,0,7);g2.fill();
}
function drawButterfly(g2,x,y,s,flap){
  var w=Math.abs(Math.sin(flap))*s*0.5+0.15;
  g2.fillStyle='rgba(240,180,90,.92)';
  g2.beginPath();g2.ellipse(x-s*0.28,y,s*0.3,s*0.24,-0.5,0,7);g2.fill();
  g2.beginPath();g2.ellipse(x+s*0.28,y,s*0.3,s*0.24,0.5,0,7);g2.fill();
  g2.strokeStyle='#6b5a3a';g2.lineWidth=Math.max(0.5,s*0.08);
  g2.beginPath();g2.moveTo(x,y-s*0.1);g2.lineTo(x,y+s*0.3);g2.stroke();
}
function drawDeer(g2,x,y,s){
  g2.fillStyle='#a5713d';
  g2.beginPath();g2.ellipse(x,y-s*0.5,s*0.42,s*0.24,0,0,7);g2.fill();
  g2.beginPath();g2.ellipse(x+s*0.42,y-s*0.78,s*0.17,s*0.14,0,0,7);g2.fill();
  g2.strokeStyle='#a5713d';g2.lineWidth=Math.max(0.6,s*0.09);g2.lineCap='round';
  g2.beginPath();g2.moveTo(x+s*0.5,y-s*0.9);g2.lineTo(x+s*0.58,y-s*1.18);g2.stroke();
  g2.beginPath();g2.moveTo(x+s*0.34,y-s*0.88);g2.lineTo(x+s*0.26,y-s*1.14);g2.stroke();
  g2.beginPath();g2.moveTo(x-s*0.22,y-s*0.36);g2.lineTo(x-s*0.3,y);g2.stroke();
  g2.beginPath();g2.moveTo(x+s*0.2,y-s*0.36);g2.lineTo(x+s*0.3,y);g2.stroke();
}
function drawSquirrel(g2,x,y,s){
  g2.fillStyle='#9a6a3c';
  g2.beginPath();g2.ellipse(x,y-s*0.35,s*0.24,s*0.3,0,0,7);g2.fill();
  g2.strokeStyle='#9a6a3c';g2.lineWidth=Math.max(0.7,s*0.16);g2.lineCap='round';
  g2.beginPath();g2.moveTo(x+s*0.16,y-s*0.4);
  g2.quadraticCurveTo(x+s*0.6,y-s*0.5,x+s*0.42,y-s*1.0);g2.stroke();
  g2.beginPath();g2.arc(x+s*0.06,y-s*0.72,s*0.13,0,7);g2.fill();
}
function drawBio(g2,m,r,now){
  for(var i=0;i<bio.length;i++){
    var c=bio[i];
    var t=now/1000;
    /* 小生物在小世界里慢慢游走，不是一动不动钉在原处 */
    var lon=c.lon+Math.sin(t*0.13+c.ph)*9, lat=c.lat+Math.cos(t*0.11+c.ph)*5;
    var v=rot(m,vec(lon,lat));
    if(v[2]<=0.03)continue;
    var persp=0.72+0.38*v[2];
    var x=vw/2+v[0]*r, y=vh/2+v[1]*r;
    if(c.k==='bird'){
      var lift=Math.sin(t*1.6+c.ph)*r*0.035-r*0.05;
      drawBird(g2,x,y+lift,r*0.055*persp,t*7+c.ph);
    } else if(c.k==='butterfly'){
      var lf=Math.sin(t*4+c.ph)*r*0.02-r*0.03;
      drawButterfly(g2,x,y+lf,r*0.045*persp,t*9+c.ph);
    } else if(c.k==='deer'){
      drawDeer(g2,x,y,r*0.075*persp);
    } else if(c.k==='squirrel'){
      drawSquirrel(g2,x,y,r*0.055*persp);
    } else if(c.k==='firefly'){
      var a=0.55+0.45*Math.abs(Math.sin(t*2.2+c.ph));
      var rr=r*0.05;
      var gg=ctx.createRadialGradient(x,y,0,x,y,rr);
      gg.addColorStop(0,'rgba(255,250,205,'+(0.95*a).toFixed(3)+')');
      gg.addColorStop(0.45,'rgba(255,232,120,'+(0.5*a).toFixed(3)+')');
      gg.addColorStop(1,'rgba(255,220,90,0)');
      g2.fillStyle=gg;g2.beginPath();g2.arc(x,y,rr,0,7);g2.fill();
      g2.fillStyle='rgba(255,253,235,'+(0.9*a).toFixed(3)+')';
      g2.beginPath();g2.arc(x,y,Math.max(0.6,r*0.006),0,7);g2.fill();
    }
  }
}

function rotMat(){
  var l=cam.lam*D2R, p=cam.phi*D2R;
  var sl=Math.sin(l), cl=Math.cos(l), sp=Math.sin(p), cp=Math.cos(p);
  return [-sl,cl,0, sp*cl,sp*sl,-cp, cp*cl,cp*sl,sp];
}
function vec(lon,lat){var la=lat*D2R, lo=lon*D2R, cl=Math.cos(la);return [cl*Math.cos(lo),cl*Math.sin(lo),Math.sin(la)];}
function rot(m,p){return [m[0]*p[0]+m[1]*p[1]+m[2]*p[2], m[3]*p[0]+m[4]*p[1]+m[5]*p[2], m[6]*p[0]+m[7]*p[1]+m[8]*p[2]];}
function center(){return [vw/2, vh/2];}
function radius(){return R0*zoom;}
function inverse(sx,sy){
  var c=center(), r=radius();
  var wx=(sx-c[0])/r, wy=(sy-c[1])/r, rho2=wx*wx+wy*wy;
  if(rho2>1)return null;
  var wz=Math.sqrt(Math.max(0,1-rho2));
  var m=rotMat();
  var X=m[0]*wx+m[3]*wy+m[6]*wz, Y=m[1]*wx+m[4]*wy+m[7]*wz, Z=m[2]*wx+m[5]*wy+m[8]*wz;
  return [Math.atan2(Y,X)*R2D, Math.asin(clamp(Z,-1,1))*R2D];
}

var GREDUCE=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
function schedule(){if(running&&rafId==null)rafId=requestAnimationFrame(function(){rafId=null;draw();});}

function bakeSphere(m,r){
  var idle=performance.now()-lastUser>650;
  var cap=idle?420:300;
  var size=clamp(Math.round(r*dpr),140,cap)|0;
  var key=size+'|'+m[0].toFixed(3)+m[1].toFixed(3)+m[2].toFixed(3)+m[3].toFixed(3)+m[4].toFixed(3)+m[5].toFixed(3)+m[6].toFixed(3)+m[7].toFixed(3)+m[8].toFixed(3);
  if(key===surfKey)return;
  surfKey=key;
  if(size!==bSize){bSize=size;buf.width=size;buf.height=size;bImg=bctx.createImageData(size,size);}
  var d=bImg.data, half=size/2;
  var Lx=-0.45, Ly=-0.55, Lz=0.70, ll=Math.hypot(Lx,Ly,Lz);Lx/=ll;Ly/=ll;Lz/=ll;
  var p=0;
  for(var py=0;py<size;py++){
    var wy=(py+0.5-half)/half;
    for(var px=0;px<size;px++){
      var wx=(px+0.5-half)/half;
      var rho2=wx*wx+wy*wy;
      if(rho2>1){d[p+3]=0;p+=4;continue;}
      var wz=Math.sqrt(1-rho2);
      var X=m[0]*wx+m[3]*wy+m[6]*wz, Y=m[1]*wx+m[4]*wy+m[7]*wz, Z=m[2]*wx+m[5]*wy+m[8]*wz;
      var lon=Math.atan2(Y,X)*R2D, lat=Math.asin(clamp(Z,-1,1))*R2D;
      var u=(lon+180)/360*LW, v=(90-lat)/180*LH;
      var x0=u|0, y0=clamp(v|0,0,LH-1), fx=u-x0, fy=v-y0;
      var x1=(x0+1)%LW, y1=Math.min(y0+1,LH-1);
      var i00=(y0*LW+x0)*3, i10=(y0*LW+x1)*3, i01=(y1*LW+x0)*3, i11=(y1*LW+x1)*3;
      var df=Math.max(0,wx*Lx+wy*Ly+wz*Lz);
      var sh=(0.30+0.85*df)*(0.78+0.22*wz);
      var sheen=Math.pow(df,24)*16;
      for(var ch=0;ch<3;ch++){
        var cv=((land[i00+ch]*(1-fx)+land[i10+ch]*fx)*(1-fy)+(land[i01+ch]*(1-fx)+land[i11+ch]*fx)*fy)*sh+sheen;
        d[p+ch]=cv;
      }
      d[p+3]=255;p+=4;
    }
  }
  bctx.putImageData(bImg,0,0);
}

function draw(){
  schedule();
  if(!vw||!land)return;
  /* 离屏跳过重渲染：每 30 帧查一次位置，rAF 空转成本可忽略 */
  if(++visTick%30===1){
    var rc=canvas.getBoundingClientRect();
    visible=rc.bottom>0&&rc.top<window.innerHeight&&rc.right>0&&rc.left<window.innerWidth;
  }
  if(!visible)return;
  var now=performance.now();
  if(!drag&&now-lastUser>4000&&!GREDUCE)tgt.lam+=0.010;
  /* 松手惯性：逐帧衰减，俯仰到 ±60° 限位即停 */
  if(!drag&&!GREDUCE&&(spinL||spinP)){
    tgt.lam+=spinL;
    tgt.phi=clamp(tgt.phi+spinP,-PHI_LIM,PHI_LIM);
    if(tgt.phi<=-PHI_LIM||tgt.phi>=PHI_LIM)spinP=0;
    spinL*=0.93;spinP*=0.93;
    if(Math.abs(spinL)<0.002)spinL=0;
    if(Math.abs(spinP)<0.002)spinP=0;
  }
  cam.lam+=(((tgt.lam-cam.lam+540)%360)-180)*0.12;
  cam.phi+=(tgt.phi-cam.phi)*0.12;
  zoom+=(zoomT-zoom)*0.14;
  var c=center(), r=radius(), m=rotMat();
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,vw,vh);
  /* 大气辉光 */
  var ag=ctx.createRadialGradient(c[0],c[1],r*0.90,c[0],c[1],r*1.22);
  ag.addColorStop(0,'rgba(127,216,164,.20)');ag.addColorStop(0.55,'rgba(45,212,191,.07)');ag.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=ag;ctx.beginPath();ctx.arc(c[0],c[1],r*1.22,0,7);ctx.fill();
  bakeSphere(m,r);
  ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(buf,c[0]-r,c[1]-r,r*2,r*2);ctx.restore();
  /* 树木 billboard：远→近 */
  var order=[];
  for(var i=0;i<trees.length;i++){
    var v=rot(m,vec(trees[i].lon,trees[i].lat));
    if(v[2]>-0.02)order.push([i,v]);
  }
  order.sort(function(a,b){return a[1][2]-b[1][2];});
  for(var k=0;k<order.length;k++){
    var idx=order[k][0], vv=order[k][1], t=trees[idx];
    var x=c[0]+vv[0]*r, y=c[1]+vv[1]*r;
    var persp=0.72+0.38*vv[2];
    var sz=treeSize(t,r,persp);
    var alpha=clamp((vv[2]+0.02)/0.12,0,1);
    ctx.save();ctx.globalAlpha=alpha;
    /* 落影 */
    ctx.fillStyle='rgba(3,10,6,.38)';
    ctx.beginPath();ctx.ellipse(x,y+sz*0.2,sz*0.5,sz*0.16,0,0,7);ctx.fill();
    drawTree(ctx,t,x,y,sz);
    var geo=treeGeo(t,sz), ry=y-geo.cy, rr=geo.cr;
    if(idx===hover&&idx!==sel){ctx.strokeStyle='rgba(45,212,191,.85)';ctx.lineWidth=1.5;
      ctx.beginPath();ctx.arc(x,ry,rr+3,0,7);ctx.stroke();}
    if(idx===sel){ctx.strokeStyle='rgba(245,185,66,.95)';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(x,ry,rr+4,0,7);ctx.stroke();}
    if(idx===pulseI&&now-pulseT<700){
      var pp=(now-pulseT)/700;
      ctx.strokeStyle='rgba(245,185,66,'+(0.8*(1-pp)).toFixed(3)+')';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(x,ry,rr+4+pp*26,0,7);ctx.stroke();
    }
    ctx.restore();
  }
  /* 彩蛋生物：画在树之后，免得被树冠吃掉 */
  if(bio.length){
    ctx.save();
    drawBio(ctx,m,r,now);
    ctx.restore();
  }
  /*  limb 高光 */
  var lg=ctx.createRadialGradient(c[0]-r*0.35,c[1]-r*0.40,r*0.2,c[0],c[1],r);
  lg.addColorStop(0,'rgba(255,255,255,.05)');lg.addColorStop(0.75,'rgba(0,0,0,0)');lg.addColorStop(1,'rgba(2,8,5,.28)');
  ctx.fillStyle=lg;ctx.beginPath();ctx.arc(c[0],c[1],r,0,7);ctx.fill();
}

function treeAt(sx,sy){
  var ll=inverse(sx,sy);if(!ll)return -1;
  var m=rotMat(), r=radius(), best=-1, bestD=1e9;
  for(var i=0;i<trees.length;i++){
    var v=rot(m,vec(trees[i].lon,trees[i].lat));
    if(v[2]<=0)continue;
    var x=vw/2+v[0]*r, y=vh/2+v[1]*r;
    var sz=treeSize(trees[i],r,0.72+0.38*v[2]);
    var geo=treeGeo(trees[i],sz);
    var d=Math.hypot(sx-x,sy-(y-geo.cy));
    if(d<geo.cr+8&&d<bestD){bestD=d;best=i;}
  }
  return best;
}

function resize(){
  var rc=canvas.getBoundingClientRect();
  vw=rc.width;vh=rc.height;
  dpr=Math.min(window.devicePixelRatio||1,1.75);
  var nw=Math.round(vw*dpr), nh=Math.round(vh*dpr);
  if(canvas.width!==nw||canvas.height!==nh){canvas.width=nw;canvas.height=nh;}
  R0=Math.min(vw,vh)*0.40;
  surfKey='';schedule();
}

function init(cv,hk){
  canvas=cv;hooks=hk||{};ctx=canvas.getContext('2d');
  bakeLand();
  resize();
  window.addEventListener('resize',resize);
  canvas.addEventListener('pointerdown',function(e){
    try{canvas.setPointerCapture(e.pointerId);}catch(err){}
    drag={x:e.clientX,y:e.clientY,lam:tgt.lam,phi:tgt.phi,lt:performance.now()};moved=false;
    spinL=0;spinP=0;
    lastUser=performance.now();schedule();
  });
  canvas.addEventListener('pointermove',function(e){
    var rc=canvas.getBoundingClientRect(), sx=e.clientX-rc.left, sy=e.clientY-rc.top;
    if(drag){
      var dx=e.clientX-drag.x, dy=e.clientY-drag.y;
      if(Math.abs(dx)+Math.abs(dy)>5)moved=true;
      if(moved){
        var k=0.16/zoom;
        var nl=drag.lam-dx*k, np=clamp(drag.phi+dy*k,-PHI_LIM,PHI_LIM);
        var now=performance.now(), dt=Math.max(8,now-drag.lt);
        spinL=clamp((nl-tgt.lam)/dt*16.7,-1.1,1.1);
        spinP=clamp((np-drag.phi)/dt*16.7,-1.1,1.1);
        tgt.lam=nl;tgt.phi=np;drag.lt=now;
        lastUser=now;
      }
    } else {
      var h=treeAt(sx,sy);
      if(h!==hover){hover=h;canvas.classList.toggle('hovering',h>=0);schedule();}
    }
  });
  function up(e){
    if(drag&&!moved){
      var rc=canvas.getBoundingClientRect(), sx=e.clientX-rc.left, sy=e.clientY-rc.top;
      var hit=treeAt(sx,sy);
      if(hit>=0){sel=hit;if(hooks.onSelect)hooks.onSelect(hit);}
      else {var ll=inverse(sx,sy);if(ll&&hooks.onPlant)hooks.onPlant(ll[0],ll[1]);}
    }
    if(!moved||GREDUCE){spinL=0;spinP=0;}
    drag=null;lastUser=performance.now();schedule();
  }
  canvas.addEventListener('pointerup',up);
  canvas.addEventListener('pointercancel',function(){drag=null;spinL=0;spinP=0;});
  canvas.addEventListener('pointerleave',function(){if(hover!==-1){hover=-1;canvas.classList.remove('hovering');schedule();}});
  canvas.addEventListener('wheel',function(e){
    e.preventDefault();
    zoomT=clamp(zoomT*Math.exp(-e.deltaY*0.0012),0.75,1.6);
    lastUser=performance.now();schedule();
  },{passive:false});
  schedule();
}

window.Grove={
  init:init,
  setTrees:function(list){trees=list||[];surfKey='';schedule();},
  select:function(i){sel=i;schedule();},
  pulse:function(i){pulseI=i;pulseT=performance.now();schedule();},
  /* 蓄积量越高，小世界里出现的小生物越多；返回本次解锁的提示语 */
  setBio:function(vol){var note=setBio(vol);if(note)schedule();return note||'';}
};
})();
