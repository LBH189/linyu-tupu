/* ============ 林语图谱 · 中国省市县三级 3D 板块引擎 ============ */
(function(){
'use strict';
var REDUCE=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
function clamp(v,a,b){return v<a?a:v>b?b:v;}
function css(c){return 'rgb('+Math.round(c[0])+','+Math.round(c[1])+','+Math.round(c[2])+')';}

/* ---------- 海拔 / 影像采样（全球 equirect 纹理，仅取中国域） ---------- */
var EW=2048,EH=1024,eData=null,earthImg=null,earthReady=false;
/* 独立二进制图片；错误或超时也收束一次，避免初始化永久等待。 */
function textureLoad(src,cb){
  var im=new Image(),done=false;
  var timer=setTimeout(function(){finish(null);},15000);
  function finish(image){
    if(done)return;done=true;
    clearTimeout(timer);im.onload=im.onerror=null;
    cb(image);
  }
  im.onload=function(){finish(im);};
  im.onerror=function(){finish(null);};
  im.src=src;
}
function elevDecode(cb){
  if(eData){cb();return;}
  textureLoad('assets/elevation.jpg',function(im){
    try{
      if(im){
        var c=document.createElement('canvas');c.width=EW;c.height=EH;
        var x=c.getContext('2d');x.drawImage(im,0,0,EW,EH);
        eData=x.getImageData(0,0,EW,EH).data;
      }
    }catch(e){eData=null;}
    /* 必须在像素解码之后通知，buildSlab 的首次采样才有起伏。 */
    cb();
  });
}
function elevAt(lon,lat){
  if(!eData)return Math.max(0,demAt(lon,lat)||0);
  var fx=clamp((lon+180)/360*EW,0,EW-1.001), fy=clamp((90-lat)/180*EH,0,EH-1.001);
  var x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0;
  var i00=(y0*EW+x0)*4,i10=i00+4,i01=i00+EW*4,i11=i01+4;
  var v=(eData[i00]*(1-dx)+eData[i10]*dx)*(1-dy)+(eData[i01]*(1-dx)+eData[i11]*dx)*dy;
  return v*34.7;
}
/* 晕渲专用的平滑高程：把 0.35°/px 的底图做三遍 [1 2 1] 可分离平滑（≈0.5° 高斯），
   双线性的折点被抹平，坡度场连续，山脊不会被底图格子切成"砂砾" */
var eSData=null;
function elevBuildSmooth(){
  if(eSData||!eData)return;
  var n=EW*EH,a=new Float32Array(n),b=new Float32Array(n),k;
  for(k=0;k<n;k++)a[k]=eData[k*4];
  for(var p=0;p<1;p++){
    for(var y=0;y<EH;y++){
      var row=y*EW;
      for(var x=0;x<EW;x++){
        var xm=x>0?x-1:0,xp=x<EW-1?x+1:EW-1;
        b[row+x]=(a[row+xm]+a[row+x]*2+a[row+xp])*0.25;
      }
    }
    for(var x2=0;x2<EW;x2++){
      for(var y2=0;y2<EH;y2++){
        var ym=y2>0?y2-1:0,yp=y2<EH-1?y2+1:EH-1;
        a[y2*EW+x2]=(b[ym*EW+x2]+b[y2*EW+x2]*2+b[yp*EW+x2])*0.25;
      }
    }
  }
  eSData=a;
}
function elevAtS(lon,lat){
  if(!eSData)elevBuildSmooth();
  if(!eSData)return elevAt(lon,lat);
  var fx=clamp((lon+180)/360*EW,0,EW-1.001), fy=clamp((90-lat)/180*EH,0,EH-1.001);
  var x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0;
  var i00=y0*EW+x0,i10=i00+1,i01=i00+EW,i11=i01+1;
  var v=(eSData[i00]*(1-dx)+eSData[i10]*dx)*(1-dy)+(eSData[i01]*(1-dx)+eSData[i11]*dx)*dy;
  return v*34.7;
}
/* ETOPO1 10′ 网格（assets/elev-grid.js）：真实高程只用来分色和报数，
   几何起伏继续走 elevation.png 的纹理场——那套已按 22× 立体调过，不动；图片失败才回退 DEM */
var demGrid=null;
function demBuild(){
  if(demGrid!==null)return;
  if(typeof GEODEM==='undefined'||!GEODEM||!GEODEM.data){demGrid=false;return;}
  var raw=atob(GEODEM.data),n=GEODEM.nx*GEODEM.ny,a=new Int16Array(n);
  for(var k=0,ci=0;k<n;k++,ci+=2)a[k]=raw.charCodeAt(ci)|(raw.charCodeAt(ci+1)<<8);
  demGrid={nx:GEODEM.nx,ny:GEODEM.ny,lon0:GEODEM.lon0,lon1:GEODEM.lon1,lat0:GEODEM.lat0,lat1:GEODEM.lat1,a:a};
}
function demAt(lon,lat){
  if(demGrid===null)demBuild();
  var g=demGrid;if(!g)return null;
  if(lon<g.lon0||lon>g.lon1||lat<g.lat0||lat>g.lat1)return null;
  var fx=(lon-g.lon0)/(g.lon1-g.lon0)*(g.nx-1);
  var fy=(lat-g.lat0)/(g.lat1-g.lat0)*(g.ny-1);
  var x0=clamp(fx|0,0,g.nx-2),y0=clamp(fy|0,0,g.ny-2),
      dx=fx-x0,dy=fy-y0,o=y0*g.nx+x0,a=g.a;
  return (a[o]*(1-dx)+a[o+1]*dx)*(1-dy)+(a[o+g.nx]*(1-dx)+a[o+g.nx+1]*dx)*dy;
}
/* 晕渲在 DEM 网格上算，再双线性放大到纹理：
   底图 0.35°/px，若逐纹理像素求梯度，双线性的折点会变成满屏分辨率级的"雪花"；
   在 1024×512 网格上用 ±1 像素求一次法线、再平滑放大，坡度才是连续的。
   高程放大 22 倍（与参考图同口径），坡度才够陡、山脊才立得起来 */
var shData=null;
function shadeBuild(){
  if(shData||!eData)return;
  elevBuildSmooth();
  if(!eSData)return;
  var s=new Float32Array(EW*EH),EX=22.0,K=1.45;
  for(var y=0;y<EH;y++){
    var lat=90-(y+0.5)/EH*180;
    var cos=Math.max(0.25,Math.cos(lat*0.0174533));
    var ym=y>0?y-1:0, yp=y<EH-1?y+1:EH-1;
    for(var x=0;x<EW;x++){
      var xm=x>0?x-1:EW-1, xp=x<EW-1?x+1:0;
      var gx=-((eSData[y*EW+xp]-eSData[y*EW+xm])*34.7*EX)/(2*39100*cos);
      var gy=-((eSData[ym*EW+x]-eSData[yp*EW+x])*34.7*EX)/(2*39100);
      var nl=Math.sqrt(gx*gx+gy*gy+1);
      var dt=(gx*L_X+gy*L_Y+L_Z)/nl;
      s[y*EW+x]=clamp(1.0+(dt-L_Z)*K,0.42,1.38);
    }
  }
  shData=s;
}
function shadeAt(lon,lat){
  if(!shData)shadeBuild();
  if(!shData)return 1;
  var fx=clamp((lon+180)/360*EW,0,EW-1.001), fy=clamp((90-lat)/180*EH,0,EH-1.001);
  var x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0;
  var i00=y0*EW+x0,i10=i00+1,i01=i00+EW,i11=i01+1;
  return (shData[i00]*(1-dx)+shData[i10]*dx)*(1-dy)+(shData[i01]*(1-dx)+shData[i11]*dx)*dy;
}
function earthLoad(cb){
  if(earthReady){cb();return;}
  textureLoad('assets/earth.webp',function(im){
    earthImg=im;earthReady=true;cb();
  });
}

/* ---------- 状态 ---------- */
var cv=null,ctx=null,vw=0,vh=0,dpr=1,hooks={};
var stack=[],st=null,ps=null,hover=null,drag=null,moved=0;
var view={rot:0,alt:41*Math.PI/180,zoom:1};
var flags={labels:true,strata:true,outline:true,cities:false,rivers:true,terr:true,forest:false};
var forestFocus=null;
var thkMul=1,reliefMul=1;
/* 统一的天光：西北 315° 斜上方 45°，地形面、侧壁、断崖都按这一盏灯走 */
var L_X=-0.5,L_Y=0.5,L_Z=0.7071;
/* 起伏定标：真实高程按线性比例换成版图里的高度，系数随版图跨度走（各级观感一致）。
   参考三维地势图的 22× 垂直夸张，压到 span×0.030——比早先的 0.092 收着，山脊靠 sharpening 立起来 */
var REL_K=0.030;
var pan={x:0,y:0},Scur=null;
/* 树种分布高亮：省份 adcode 集合，非空时在国级版图上把这些省染成暖金 */
var distSet=null;
var PIECE_LIFT=0.018;
/* 拖动可自由晃动：水平整圈 ±180°，俯仰限制在 20°–80°，不会翻到侧面或底面 */
var ROT_LIM=Math.PI;
var ALT_MIN=20*Math.PI/180,ALT_MAX=80*Math.PI/180;
/* 手感：拖动写入目标值，frame 里阻尼趋近；松手后带一小段惯性滑行 */
var viewT={rot:0,alt:41*Math.PI/180};
var spin={rot:0,alt:0};
var loading={},raf=0,lastT=0,running=false,lastSig='';

/* ---------- 板块构建 ---------- */
function buildSlab(feats,frame){
  var minLo=999,maxLo=-999,minLa=999,maxLa=-999;
  feats.forEach(function(f){
    if(f.r.length&&typeof f.r[0][0]==='number')f.r=[f.r];
    f.r.forEach(function(r){r.forEach(function(p){
    if(p[0]<minLo)minLo=p[0];if(p[0]>maxLo)maxLo=p[0];
    if(p[1]<minLa)minLa=p[1];if(p[1]>maxLa)maxLa=p[1];});});});
  var lon0=frame?frame.lon0:(minLo+maxLo)/2, lat0=frame?frame.lat0:(minLa+maxLa)/2;
  var cosL=frame?frame.cosL:Math.cos(lat0*Math.PI/180);
  var regions=[],maxE=0;
  feats.forEach(function(f){
    var rings=f.r.map(function(r){
      return r.map(function(p){
        var e=elevAt(p[0],p[1]);if(e>maxE)maxE=e;
        return {X:(p[0]-lon0)*cosL,Y:(lat0-p[1]),e:e,lo:p[0],la:p[1]};
      });
    });
    rings.forEach(smoothRing);
    var cx=(f.c[0]-lon0)*cosL, cy=lat0-f.c[1];
    var rMinX=999,rMaxX=-999,rMinY=999,rMaxY=-999;
    rings.forEach(function(r){r.forEach(function(p){
      if(p.X<rMinX)rMinX=p.X;if(p.X>rMaxX)rMaxX=p.X;
      if(p.Y<rMinY)rMinY=p.Y;if(p.Y>rMaxY)rMaxY=p.Y;});});
    regions.push({a:f.a,n:f.n,l:f.l,c:f.c,rings:rings,cx:cx,cy:cy,e:elevAt(f.c[0],f.c[1]),
      span:Math.max(rMaxX-rMinX,rMaxY-rMinY)});
  });
  var spanX=maxLo-minLo,spanY=maxLa-minLa;
  var slab={regions:regions,lon0:lon0,lat0:lat0,cosL:cosL,spanX:spanX,spanY:spanY,
    minX:(minLo-lon0)*cosL,maxX:(maxLo-lon0)*cosL,minY:lat0-maxLa,maxY:lat0-minLa,
    maxE:maxE,face:null,faceW:0,faceH:0};
  /* 绝对高度：真实高程线性换算，定标随版图跨度走（各级放大倍数不会差太多） */
  slab.H=Math.max(spanX,spanY)*REL_K;
  slab.relH=slab.H;
  slab.thk=Math.max(spanX,spanY)*(frame?0.011:0.013);
  bakeFace(slab);
  probeFace(slab);
  /* 掩膜外那圈原本是透明的：网格最外一列格子有一半落在轮廓外，
     画出来就透出背景，看上去像地形面和底板之间裂了一道缝。
     沿轮廓补一圈 6px 的岩色（把掩膜外扩后填色，只落在透明处），缝就没了。
     这一步放在 probeFace / bakeUnits 之后——它们靠 alpha 判海岸，不能被填实 */
  var fg=slab.face.getContext('2d'),mk0=slab.mask,W0=slab.faceW,H0=slab.faceH;
  if(mk0){
    var bd=document.createElement('canvas');bd.width=W0;bd.height=H0;
    var bgc=bd.getContext('2d'),d=6,k2,dx2,dy2;
    for(k2=0;k2<8;k2++){
      dx2=Math.cos(k2*Math.PI/4)*d;dy2=Math.sin(k2*Math.PI/4)*d;
      bgc.drawImage(mk0,dx2,dy2);
    }
    bgc.globalCompositeOperation='source-in';
    bgc.fillStyle='#4b3d2e';bgc.fillRect(0,0,W0,H0);
    fg.globalCompositeOperation='destination-over';
    fg.drawImage(bd,0,0);
    fg.globalCompositeOperation='source-over';
  }
  bakeUnits(slab);
  return slab;
}
/* 环上海拔做滑动平均：侧壁顶缘随地势平顺过渡，避免相邻顶点高差拉出竖针 */
function smoothRing(r){
  var n=r.length;if(n<6)return;
  var k=Math.min(5,Math.floor(n/8)),tmp=new Array(n);
  for(var i=0;i<n;i++){
    var s=0;
    for(var d=-k;d<=k;d++)s+=r[(i+d+n)%n].e;
    tmp[i]=s/(2*k+1);
  }
  for(var j=0;j<n;j++)r[j].eS=tmp[j];
}
/* 面像素探测：逐边判定"这条边是否临海"、小岛礁是否筑裙边，都靠这张面掩膜的 alpha */
function probeFace(slab){
  var fd=null;
  try{
    fd=slab.face.getContext('2d').getImageData(0,0,slab.faceW,slab.faceH).data;
  }catch(e){fd=null;}
  var sx=slab.faceW/Math.max(0.001,(slab.maxX-slab.minX));
  var sy=slab.faceH/Math.max(0.001,(slab.maxY-slab.minY));
  /* 面像素留给逐边判定"这条边是否临海"用 */
  slab.fd=fd;slab.fsx=sx;slab.fsy=sy;
  if(!fd)return;
  slab.regions.forEach(function(rg){rg.rings.forEach(function(r){
    var x0=999,x1=-999,y0=999,y1=-999;
    r.forEach(function(p){if(p.X<x0)x0=p.X;if(p.X>x1)x1=p.X;if(p.Y<y0)y0=p.Y;if(p.Y>y1)y1=p.Y;});
    var fx0=(x0-slab.minX)*sx,fx1=(x1-slab.minX)*sx,fy0=(y0-slab.minY)*sy,fy1=(y1-slab.minY)*sy;
    var bw=Math.max(1,Math.round(fx1-fx0)),bh=Math.max(1,Math.round(fy1-fy0));
    if(bw*bh<4000){
      /* 小岛礁环全像素统计：陆地不足40px不筑裙边 */
      var land=0;
      for(var py2=Math.max(0,Math.floor(fy0));py2<=Math.min(slab.faceH-1,Math.ceil(fy1));py2++)
        for(var px2=Math.max(0,Math.floor(fx0));px2<=Math.min(slab.faceW-1,Math.ceil(fx1));px2++)
          if(fd[(py2*slab.faceW+px2)*4+3]>8)land++;
      r.noWall=land<40;
    }else{
      var hit=0;
      for(var jj=0;jj<6;jj++)for(var ii=0;ii<6;ii++){
        var px=clamp(Math.round(fx0+(fx1-fx0)*ii/5),0,slab.faceW-1);
        var py=clamp(Math.round(fy0+(fy1-fy0)*jj/5),0,slab.faceH-1);
        if(fd[(py*slab.faceW+px)*4+3]>8)hit++;
      }
      r.noWall=hit/36<0.25;
    }
    /* 外环判定：沿环外法线探 0.9 个板块单位（约90公里），落在陆地说明是行政内界 */
    var cx2=0,cy2=0;
    r.forEach(function(p){cx2+=p.X;cy2+=p.Y;});
    cx2/=r.length;cy2/=r.length;
    var p0=r[0],ox=p0.X-cx2,oy=p0.Y-cy2,ol=Math.sqrt(ox*ox+oy*oy)||1;
    var qx=Math.round((p0.X-slab.minX+ox/ol*0.9)*sx),qy=Math.round((p0.Y-slab.minY+oy/ol*0.9)*sy);
    r.outer=(qx<0||qy<0||qx>=slab.faceW||qy>=slab.faceH)?true:fd[(qy*slab.faceW+qx)*4+3]<=8;
  });});
}
/* 逐单元建模：每个县一块模型，拼成市；每个市一块，拼成省；每个省一块，拼成国。
   每块用自己的环栅格化掩膜，只画自己的格子，所以拿走一块，上一级版图就真少一块 */
function bakeUnits(slab){
  var fd=slab.fd,fw=slab.faceW,fh=slab.faceH,sx=slab.fsx,sy=slab.fsy;
  function alphaAt(X,Y){
    if(!fd)return 255;
    var px=Math.round((X-slab.minX)*sx),py=Math.round((Y-slab.minY)*sy);
    if(px<0||py<0||px>=fw||py>=fh)return 0;
    return fd[(py*fw+px)*4+3];
  }
  var H0=Math.max(0.001,slab.H*reliefMul);
  /* 高程按本块统一的核半径做一次 9 点混合：同一层级的所有单元共用同一个半径，
     相邻单元在接缝处取到的是同一组采样值，边界不会被各自磨出锯齿尖刺；
     半径取块跨度的 1/150，刚好抹掉孤立格点的针状峰，又留住山脊走向 */
  var smR=Math.max(slab.spanX,slab.spanY)/115;
  function eBlur(lon,lat,r){
    r=r||smR;
    var cos=Math.max(0.25,Math.cos(lat*0.0174533));
    var dLo=r/cos,dLa=r,acc=0,wt=0;
    for(var b=-1;b<=1;b++)for(var a=-1;a<=1;a++){
      var w=(b===0&&a===0)?4:((b===0||a===0)?2:1);
      acc+=elevAt(lon+a*dLo,lat-b*dLa)*w;wt+=w;
    }
    return acc/wt;
  }
  /* 山脊锐化：再取一张"区域基准"高程（半径 4 倍），节点高度加上它与基准之差——
     高原面整体不动，其上的山脉就立了起来。基准只算 40×40 网格、节点上双线性取值 */
  var WGN=40,WGW=slab.maxX-slab.minX,WGH=slab.maxY-slab.minY,WGT=[],wj,wi;
  for(wj=0;wj<=WGN;wj++){
    var wrow=[];
    for(wi=0;wi<=WGN;wi++){
      wrow.push(eBlur(slab.lon0+(slab.minX+WGW*wi/WGN)/slab.cosL,
        slab.lat0-(slab.minY+WGH*wj/WGN),smR*4));
    }
    WGT.push(wrow);
  }
  function wideAt(X,Y){
    var fx=clamp((X-slab.minX)/(WGW||1)*WGN,0,WGN-0.001);
    var fy=clamp((Y-slab.minY)/(WGH||1)*WGN,0,WGN-0.001);
    var x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0;
    var a=WGT[y0][x0],b2=WGT[y0][x0+1],c2=WGT[y0+1][x0],d2=WGT[y0+1][x0+1];
    return (a*(1-dx)+b2*dx)*(1-dy)+(c2*(1-dx)+d2*dx)*dy;
  }
  var RIDGE=0.85;
  function shapedE(X,Y,e0){
    var eW=wideAt(X,Y);
    return clamp(e0+RIDGE*(e0-eW),0,8848);
  }
  function toH(e){return H0*clamp(e/8848,0,1);}
  function fromH(h){return h<=0?0:8848*Math.min(h/H0,1);}
  var units=[];
  slab.regions.forEach(function(rg){
    var x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    rg.rings.forEach(function(r){r.forEach(function(p){
      if(p.X<x0)x0=p.X;if(p.X>x1)x1=p.X;if(p.Y<y0)y0=p.Y;if(p.Y>y1)y1=p.Y;});});
    var bw=Math.max(x1-x0,0.02),bh=Math.max(y1-y0,0.02);
    var cols=clamp(Math.round(bw*sx/16),8,56),rows=clamp(Math.round(bh*sy/16),8,56);
    var nodes=[];
    for(var j=0;j<=rows;j++){
      var row=[];
      for(var i=0;i<=cols;i++){
        var X=x0+bw*i/cols,Y=y0+bh*j/rows;
        var baseE=eBlur(slab.lon0+X/slab.cosL,slab.lat0-Y);
        row.push({X:X,Y:Y,e:shapedE(X,Y,baseE),b:baseE});
      }
      nodes.push(row);
    }
    /* 锐化会把底图 0.35°/px 的细碎噪声一起放大，出一层"砂砾"。
       节点上过一遍 3×3 轻度平滑：山脊的走向还在，颗粒被抹掉 */
    for(j=1;j<rows;j++)for(i=1;i<cols;i++){
      var n0=nodes[j][i],sum8=nodes[j-1][i-1].e+nodes[j-1][i].e+nodes[j-1][i+1].e+
        nodes[j][i-1].e+nodes[j][i+1].e+
        nodes[j+1][i-1].e+nodes[j+1][i].e+nodes[j+1][i+1].e;
      n0.e=n0.e*0.34+(sum8/8)*0.66;
    }
    /* 再过一遍：底图 0.35°/px 的颗粒在锐化后仍会浮出来，两遍足够抹掉又不削峰 */
    for(j=1;j<rows;j++)for(i=1;i<cols;i++){
      var n1=nodes[j][i],s8b=nodes[j-1][i-1].e+nodes[j-1][i].e+nodes[j-1][i+1].e+
        nodes[j][i-1].e+nodes[j][i+1].e+
        nodes[j+1][i-1].e+nodes[j+1][i].e+nodes[j+1][i+1].e;
      n1.e=n1.e*0.5+(s8b/8)*0.5;
    }
    /* 本单元的掩膜：只按它自己的环栅格化。不能拿整块的面来判，
       否则邻省的陆地也会被算进来，两块模型就会叠在一起 */
    var on=new Uint8Array(cols*rows),al=null;
    try{
      var mw=cols*4,mh=rows*4,mc=document.createElement('canvas');mc.width=mw;mc.height=mh;
      var mg=mc.getContext('2d');
      mg.fillStyle='#fff';mg.beginPath();
      rg.rings.forEach(function(r){
        r.forEach(function(p,k){
          var fx=(p.X-x0)/bw*mw,fy=(p.Y-y0)/bh*mh;
          if(k===0)mg.moveTo(fx,fy);else mg.lineTo(fx,fy);
        });
        mg.closePath();
      });
      mg.fill('evenodd');
      /* 单元掩膜也向外描一圈：相邻两块各自多出半格，拼缝处就不会露出底下的背景 */
      mg.lineWidth=5;mg.lineJoin='round';mg.strokeStyle='#fff';
      mg.beginPath();
      rg.rings.forEach(function(r){
        r.forEach(function(p,k){
          var fx=(p.X-x0)/bw*mw,fy=(p.Y-y0)/bh*mh;
          if(k===0)mg.moveTo(fx,fy);else mg.lineTo(fx,fy);
        });
        mg.closePath();
      });
      mg.stroke();
      var md=mg.getImageData(0,0,mw,mh).data;
      al=[];
      for(var jj=0;jj<=rows;jj++){
        var ar=[];
        for(var ii=0;ii<=cols;ii++){
          var ax=clamp(Math.round(ii/cols*(mw-1)),0,mw-1),ay=clamp(Math.round(jj/rows*(mh-1)),0,mh-1);
          ar.push(md[(ay*mw+ax)*4+3]>40?1:0);
        }
        al.push(ar);
      }
      for(var jj=0;jj<rows;jj++)for(var ii=0;ii<cols;ii++)
        on[jj*cols+ii]=(al[jj][ii]||al[jj][ii+1]||al[jj+1][ii]||al[jj+1][ii+1])?1:0;
      /* 最外一圈不能剔：那是地形从陆地高度落到海平面的过渡格，
         剔掉之后地形面就悬在裙边上方，中间露出一道深色缝 */
    }catch(e){
      for(var t0=0;t0<cols*rows;t0++)on[t0]=1;
    }
    /* 边缘三圈：贴海的那一圈照旧落到海平面（否则是几百公里的悬崖墙），
       单元与单元之间的接缝只压出一点浅沟，拼起来才看得出"块"，又不至于成栅栏 */
    var b1=[],b2=[],b3=[];
    for(j=0;j<=rows;j++){
      b1.push([]);b2.push([]);b3.push([]);
      for(i=0;i<=cols;i++){b1[j].push(0);b2[j].push(0);b3[j].push(0);}
    }
    for(j=0;j<rows;j++)for(i=0;i<cols;i++){
      if(on[j*cols+i])continue;
      b1[j][i]=1;b1[j][i+1]=1;b1[j+1][i]=1;b1[j+1][i+1]=1;
    }
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      if(b1[j][i])continue;
      if((j>0&&b1[j-1][i])||(j<rows&&b1[j+1][i])||(i>0&&b1[j][i-1])||(i<cols&&b1[j][i+1]))b2[j][i]=1;
    }
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      if(b1[j][i]||b2[j][i])continue;
      if((j>0&&b2[j-1][i])||(j<rows&&b2[j+1][i])||(i>0&&b2[j][i-1])||(i<cols&&b2[j][i+1]))b3[j][i]=1;
    }
    /* 这个边界节点是不是贴海：往外一格半，任意方向是海就算 */
    var cellX=bw/cols,cellY=bh/rows,dd=Math.max(cellX,cellY)*1.35+0.05;
    function isShore(X,Y){
      var ks=[[dd,0],[-dd,0],[0,dd],[0,-dd],[dd*0.72,dd*0.72],[-dd*0.72,dd*0.72],[dd*0.72,-dd*0.72],[-dd*0.72,-dd*0.72]];
      var sea=0;
      for(var k=0;k<ks.length;k++)if(alphaAt(X+ks[k][0],Y+ks[k][1])<=8)sea++;
      /* 要多数方向都是海才算贴海：省界上偶有 1–2px 的缝，单点命中会把内陆接缝误判成海岸 */
      return sea>=4;
    }
    var s1=[],s2=[],s3=[];
    for(j=0;j<=rows;j++){
      s1.push([]);s2.push([]);s3.push([]);
      for(i=0;i<=cols;i++){s1[j].push(0);s2[j].push(0);s3[j].push(0);}
    }
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++) if(b1[j][i]) s1[j][i]=isShore(nodes[j][i].X,nodes[j][i].Y)?1:0;
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      if(b1[j][i])continue;
      if((j>0&&s1[j-1][i])||(j<rows&&s1[j+1][i])||(i>0&&s1[j][i-1])||(i<cols&&s1[j][i+1]))s2[j][i]=1;
    }
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      if(b1[j][i]||b2[j][i])continue;
      if((j>0&&s2[j-1][i])||(j<rows&&s2[j+1][i])||(i>0&&s2[j][i-1])||(i<cols&&s2[j][i+1]))s3[j][i]=1;
    }
    /* 单元栅格比区域轮廓大一圈：四角都在区域外的格子不画（它们采到的是境外地势），
       但贴着轮廓的那一圈必须画——地形就是靠它斜下来接到裙边的 */
    for(j=0;j<rows;j++)for(i=0;i<cols;i++){
      if(b1[j][i]&&b1[j][i+1]&&b1[j+1][i]&&b1[j+1][i+1]&&
         !(s1[j][i]||s1[j][i+1]||s1[j+1][i]||s1[j+1][i+1]))on[j*cols+i]=0;
    }
    /* 边缘三圈：贴海那一圈落回海平面，裙边顶缘就接得住；单元内部的接缝只留一道浅沟 */
    var seam=slab.H*0.03;
    for(j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      var nd=nodes[j][i];
      /* 贴边的三圈用未锐化的原始高程：锐化会把边界处的采样噪声放大成一圈"锯齿绒毛" */
      var h=toH((b1[j][i]||b2[j][i]||b3[j][i])?nd.b:nd.e);
      /* 贴海那一圈仍落回海平面：裙边顶缘在那儿接得住，整块就是一块薄板；
         内陆接缝只压一道浅沟。中间那条"越界带"必须保留，它就是把地形接到裙边的斜面 */
      if(b1[j][i]) h=s1[j][i]?0:Math.max(0,h-seam);
      else if(b2[j][i]) h=s2[j][i]?h*0.22:Math.max(0,h-seam*0.4);
      else if(b3[j][i]) h=s3[j][i]?h*0.5:h;
      nd.e=fromH(h);
    }
    units.push({regions:[rg],mesh:{cols:cols,rows:rows,nodes:nodes,on:on},
      face:slab.face,faceW:fw,faceH:fh,fd:fd,fsx:sx,fsy:sy,
      minX:slab.minX,maxX:slab.maxX,minY:slab.minY,maxY:slab.maxY,
      thk:slab.thk,H:slab.H,relH:slab.relH,maxE:slab.maxE,lon0:slab.lon0,lat0:slab.lat0,cosL:slab.cosL,
      bx0:x0,bx1:x1,by0:y0,by1:y1});
  });
  slab.units=units;
}
/* 高程色带照《中国三维地势图》的分层设色走：低地深绿、丘陵黄绿、山地土黄、
   高原赭褐、雪线以上灰白。按 stops 连续插值，山脊上不会出现分级色阶 */
var RAMP=[[0,44,84,56],[300,62,106,64],[800,92,124,66],[1200,128,138,74],
  [1800,168,158,96],[2400,190,166,110],[3000,178,142,106],[3600,168,130,100],
  [4400,156,124,102],[5000,154,132,116],[6000,176,164,150],[7000,214,212,206]];
function biome(e){
  var i=0;
  while(i<RAMP.length-2&&e>RAMP[i+1][0])i++;
  var a=RAMP[i],b=RAMP[i+1];
  var t=clamp((e-a[0])/Math.max(1,b[0]-a[0]),0,1);
  return [a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t,a[3]+(b[3]-a[3])*t];
}
function rockCol(e){
  var b=biome(e);
  return [b[0]*0.42+58,b[1]*0.38+46,b[2]*0.34+34];
}
function soilCol(depth,tS){
  var t=clamp(depth/120,0,1);
  return [ (62+28*t)*(1-tS*0.28), (52+20*t)*(1-tS*0.2), (42+16*t)*(1-tS*0.1) ];
}
function bakeFace(slab){
  var W=clamp(Math.round(slab.spanX*30),420,1500);
  var H=clamp(Math.round(W*slab.spanY/Math.max(slab.spanX,0.001)),240,1500);
  var c=document.createElement('canvas');c.width=W;c.height=H;
  var x=c.getContext('2d');
  var procW=clamp(1-slab.spanX/70,0.46,0.9);
  var img=null;
  if(earthImg&&earthReady){
    var iw=earthImg.width,ih=earthImg.height;
    var sx=(slab.lon0+slab.minX/slab.cosL+180)/360*iw;
    var sw=(slab.spanX/slab.cosL)/360*iw;
    var sy=(90-(slab.lat0-slab.minY))/180*ih;
    var sh=slab.spanY/180*ih;
    try{x.drawImage(earthImg,sx,sy,Math.max(sw,1),Math.max(sh,1),0,0,W,H);img=x.getImageData(0,0,W,H);}catch(e){img=null;}
  }
  var hasEarth=!!img;
  if(!img){x.fillStyle='#0d2417';x.fillRect(0,0,W,H);img=x.getImageData(0,0,W,H);}
  var d=img.data;
  var lo0=slab.lon0+slab.minX/slab.cosL, la1=slab.lat0-slab.minY;
  var dLo=slab.spanX/slab.cosL/W, dLa=slab.spanY/H;
  /* 卫星底图的亮度带纹理也带颗粒：高原那片雪白底图放大 8 倍后全是细砂，
     直接按像素取亮度就等于把砂纸糊在山脊上。先对亮度做一次大半径可分离盒式模糊，
     只留"大块明暗"，细颗粒丢掉——纹理还在，砂砾没了 */
  var lumB=null;
  var BR=Math.max(3,Math.round(W/160));
  lumB=new Float32Array(W*H);
  var tmp=new Float32Array(Math.max(W,H));
  for(var by=0;by<H;by++){
    var o=by*W,i2;
    for(i2=0;i2<W;i2++)tmp[i2]=d[(o+i2)*4]*0.299+d[(o+i2)*4+1]*0.587+d[(o+i2)*4+2]*0.114;
    var acc=0;
    for(i2=0;i2<=BR&&i2<W;i2++)acc+=tmp[i2];
    for(i2=0;i2<W;i2++){
      var lo2=i2-BR, hi2=i2+BR, w2=0;
      if(hi2<W)acc+=tmp[hi2];
      if(lo2>0&&lo2-1<W)acc-= (lo2-1>=0?tmp[lo2-1]:0);
      var n2=Math.min(W-1,hi2)-Math.max(0,lo2)+1;
      lumB[o+i2]=acc/n2;
    }
  }
  var col=new Float32Array(W*H);
  for(var bx=0;bx<W;bx++){
    for(var by2=0;by2<H;by2++)tmp[by2]=lumB[by2*W+bx];
    var acc2=0,m;
    for(m=0;m<=BR&&m<H;m++)acc2+=tmp[m];
    for(m=0;m<H;m++){
      var lo3=m-BR,hi3=m+BR;
      if(hi3<H)acc2+=tmp[hi3];
      if(lo3-1>=0)acc2-=tmp[lo3-1];
      var n3=Math.min(H-1,hi3)-Math.max(0,lo3)+1;
      col[m*W+bx]=acc2/n3;
    }
  }
  lumB=col;
  /* 晕渲 Stencil 走平滑高程场：底图 0.35°/像素，用原始格点做中心差分会把
     39km 的双线性折点放大成满屏雪花；0.8° 窗口叠在平滑场上，坡度连续 */
  var stX=Math.max(dLo*1.6,0.4), stY=Math.max(dLa*1.6,0.4);
  for(var py=0;py<H;py++){
    var la=la1-py*dLa;
    for(var px=0;px<W;px++){
      var lo=lo0+px*dLo, i=(py*W+px)*4;
      var es=elevAtS(lo,la);
      /* 分色用真高程（ETOPO1 10′）：纹理场的值在高原上整体偏高，直接拿它配色会把
         整个青藏高原刷成一片惨白；几何起伏仍按纹理场的 es 走 */
      var esC=demAt(lo,la);
      if(esC==null)esC=es;
      esC=Math.max(esC,0);
      /* 明暗取 DEM 网格上算好的晕渲值：纹理层面不再求梯度，砂砾无从产生 */
      var shade=shadeAt(lo,la);
      var dif=clamp((shade-0.34)/1.08,0,1);
      var spec=shade>1.18?Math.pow((shade-1.18)/0.24,2)*0.10:0;
      var b=biome(esC);
      /* 采样落在海面（蓝占优）时整格用生物群区色，避免板块内部透出海洋深蓝；
         高海拔同样加大群区色的权重：卫星底图里高原本来就是雪白，全靠它就糊成冰面 */
      var pw=hasEarth?procW:1;
      if(d[i+2]>d[i+1]*1.05&&d[i+2]>d[i]*1.45)pw=1;
      /* 高海拔整格用高程色带：卫星底图在高原上本来就是一片带颗粒的白，留着它只会成"砂纸"。
         低地仍保留底图的纹理，只把色相往群区色拉 */
      var hi=clamp((esC-2400)/1800,0,1);
      if(hi>pw)pw=hi;
      /* 群区色按"相对亮度"染色：整片换成群区色会把低地糊成一色平滩，
         按比例染色则保住卫星底图的纹理，只把色相拉到岩土色。
         高原（hi 接近 1）反过来——卫星底图在那里是一片带颗粒的亮灰，
         保留它的亮度就是把砂纸留在山上，所以高原改用纯色带，明暗只来自晕渲 */
      /* 亮度只取大块模糊版：卫星底图的细颗粒（雪面的砂砾）不再参与染色，
         高原面上剩下的明暗全部来自晕渲，山脊才立得干净 */
      var lum=lumB?lumB[py*W+px]:(d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114);
      var ref=b[0]*0.299+b[1]*0.587+b[2]*0.114;
      var kr=lum/Math.max(60,ref);
      var kMix=hasEarth?clamp(kr,0.72,1.16):1;
      var r=d[i]* (1-pw)+b[0]*kMix*pw, g=d[i+1]*(1-pw)+b[1]*kMix*pw, bl=d[i+2]*(1-pw)+b[2]*kMix*pw;
      var warm=dif*0.14,cool=(1-dif)*0.12;
      /* 高原底图本来就偏亮偏灰，先按高程压一点，再用 pivot=176 的对比把坡面明暗拉出来 */
      var dark=1-hi*0.16;
      var t1=(r*shade*(1+warm)+spec*252)*dark;
      var t2=(g*shade*(1+warm*0.45)+spec*240)*dark;
      var t3=(bl*shade*(1-cool)+spec*214)*dark;
      /* 雪线：只给 5700 m 以上的真峰尖留雪，高原面不整片刷白 */
      var sn=clamp((esC-5700)/1200,0,1)*0.55;
      if(sn>0){
        var sw2=sn;
        t1=t1*(1-sw2)+238*sw2;t2=t2*(1-sw2)+236*sw2;t3=t3*(1-sw2)+229*sw2;
      }
      var piv=176;
      var con=1.06+hi*0.20;
      d[i]  =clamp(piv+(t1-piv)*con,0,255);
      d[i+1]=clamp(piv+(t2-piv)*con,0,255);
      d[i+2]=clamp(piv+(t3-piv)*con,0,255);
      d[i+3]=255;
    }
  }
  x.putImageData(img,0,0);
  /* 掩膜先在一张空白画布上"填 + 描边"（描边补掉 DataV 省界之间 1–2px 的缝），
     再一次性 destination-in 合成回纹理——分两次合成会把没被描到的内部整片擦掉 */
  var mk=document.createElement('canvas');mk.width=W;mk.height=H;
  var mg2=mk.getContext('2d');
  mg2.fillStyle='#fff';
  var paths=function(g2,filling){
    g2.beginPath();
    slab.regions.forEach(function(rg){rg.rings.forEach(function(r){
      r.forEach(function(p,i){
        var fx=(p.X-slab.minX)/(slab.maxX-slab.minX)*W, fy=(p.Y-slab.minY)/(slab.maxY-slab.minY)*H;
        if(i===0)g2.moveTo(fx,fy);else g2.lineTo(fx,fy);
      });
      g2.closePath();
    });});
    if(filling)g2.fill('evenodd');
  };
  paths(mg2,true);
  mg2.lineWidth=3.2;mg2.lineJoin='round';mg2.strokeStyle='#fff';paths(mg2,false);mg2.stroke();
  x.globalCompositeOperation='destination-in';
  x.drawImage(mk,0,0);
  x.globalCompositeOperation='source-over';
  slab.face=c;slab.faceW=W;slab.faceH=H;slab.mask=mk;
}

/* ---------- 投影 ---------- */
/* 取景：右侧留给常驻控制台，顶部留出导航与标题区，其余交给板块 */
var cx0=0,cy0=0,ubCache={k:'',b:null};
/* 抬升量：按被抬起那一块自己的跨度取，而不是整个版图的跨度——
   按版图跨度算，国级抬一下就是几百像素，等于把整张图往下拽 */
function liftBase(){var rg=ps&&ps.regions[0];return rg?Math.max(2,rg.span||1):0;}
function liftOf(){return ps&&st?ps.lift*liftBase()*PIECE_LIFT:0;}
/* 投影外框（单位尺度，与 S 无关）：直接采样地形网格，比按经纬跨度估外接框准得多，
   旋转/抬高时不会把高原的投影高度漏掉。这里只框"留在原地的版图"，
   浮起的那块不算进来，否则一点击整张地图就往下掉 */
function unitBounds(){
  var L0=0;
  var k=view.rot.toFixed(4)+'|'+view.alt.toFixed(4)+'|'+thkMul+'|'+reliefMul+'|'+L0.toFixed(3)+'|'+(st?st.spanX.toFixed(2):'-');
  if(ubCache.k===k&&ubCache.b)return ubCache.b;
  var cR=Math.cos(view.rot),sR=Math.sin(view.rot);
  var gy=Math.sin(view.alt),hy=Math.cos(view.alt);
  var L=1e9,R=-1e9,T=1e9,B=-1e9;
  if(st&&st.units&&st.units.length){
    var skip=ps?String(ps.regions[0].a):null;
    st.units.forEach(function(un){
      if(skip!=null&&String(un.regions[0].a)===skip)return;
      var nodes=un.mesh.nodes,ny=nodes.length,nx=ny?nodes[0].length:0;
      var on=un.mesh.on,cols=un.mesh.cols,rows=un.mesh.rows;
      for(var j=0;j<ny;j+=2){
        var row=nodes[j];
        for(var i=0;i<nx;i+=2){
          /* 只认真正有陆地的格点：面图是带留白的矩形，空角落会把外接框撑大、把版图挤偏 */
          if(on){
            var ok=0;
            if(j<rows&&i<cols&&on[j*cols+i])ok=1;
            else if(j<rows&&i>0&&on[j*cols+i-1])ok=1;
            else if(j>0&&i<cols&&on[(j-1)*cols+i])ok=1;
            else if(j>0&&i>0&&on[(j-1)*cols+i-1])ok=1;
            if(!ok)continue;
          }
          var nd=row[i];
          var x1=nd.X*cR-nd.Y*sR,y1=nd.X*sR+nd.Y*cR;
          var py=y1*gy-(disp(nd.e,st)+L0)*hy;
          if(x1<L)L=x1;if(x1>R)R=x1;if(py<T)T=py;if(py>B)B=py;
        }
      }
    });
    B+=(st.thk||0)*thkMul*hy;   /* 裙边底板再低一个厚度 */
  }else{L=-1;R=1;T=-1;B=1;}
  if(R<L){L=-1;R=1;T=-1;B=1;}
  ubCache.k=k;ubCache.b={L:L,R:R,T:T,B:B,L0:L0};
  return ubCache.b;
}
/* 取景框：左侧让出控制台那一列，顶部避开导航，底部给面包屑/比例尺让位 */
var curPad=null;
function padBox(){
  var insL=0;
  try{insL=(hooks.insetL&&hooks.insetL())||0;}catch(e){insL=0;}
  var availW=Math.max(200,vw-insL);
  /* 呼吸位收窄：版图要尽量占满，把余量压到最小但仍不贴边 */
  var padX=Math.max(12,Math.min(36,availW*0.03));
  var padT=matchMedia('(max-width:900px)').matches?20:vw>=901?84:70,padB=vw>=901?46:34;
  var boxW=Math.max(80,availW-padX*2),boxH=Math.max(80,vh-padT-padB);
  curPad={L:insL+padX,R:insL+availW-padX,T:padT,B:vh-padB,
    cx:insL+availW/2,cy:padT+boxH/2,boxW:boxW,boxH:boxH,insL:insL};
  return curPad;
}
function scale(){
  var pb=padBox();
  if(!st){cx0=pb.cx;cy0=vh/2;Scur=10;return 10;}
  var ub=unitBounds();
  var raw=Math.min(pb.boxW/Math.max(0.001,ub.R-ub.L),pb.boxH/Math.max(1,ub.B-ub.T));
  /* 尺度平滑：旋转时外接框会变，直接把 S 跳变会像"呼吸"，改为逐帧逼近 */
  if(Scur==null)Scur=raw;
  else Scur+=(raw-Scur)*(Math.abs(raw-Scur)>raw*0.35?0.35:0.14);
  if(Math.abs(raw-Scur)<raw*0.0015)Scur=raw;
  cx0=pb.cx-(ub.L+ub.R)/2*Scur;
  cy0=pb.cy-(ub.T+ub.B)/2*Scur;
  return Scur*view.zoom;
}
function proj(X,Y,h,S,ca,sa,ct,at){
  var x1=X*ca-Y*sa, y1=X*sa+Y*ca;
  return [cx0+pan.x+x1*S, cy0+pan.y+(y1*sa2(at)-h*ca2(at))*S, y1*ca2(at)+h*sa2(at)];
}
/* 屏幕坐标反算回板块坐标（考虑平移与地势抬升），用于"抓着哪就从哪转" */
function worldAt(x,y,slab,off){
  if(!slab)return null;
  var S=scale(),ca_=Math.cos(view.rot),sa_=Math.sin(view.rot),at=view.alt;
  var h=0,X=0,Y=0;
  for(var i=0;i<3;i++){
    var u=(x-cx0-pan.x)/S, v=((y-cy0-pan.y)/S+(off+h)*Math.cos(at))/Math.sin(at);
    X=u*ca_+v*sa_; Y=-u*sa_+v*ca_;
    h=disp(elevAt(slab.lon0+X/slab.cosL,slab.lat0-Y),slab);
  }
  return [X,Y,h];
}
/* 把某个板块坐标点搬到屏幕指定位置（缩放/平移时保持指针对准） */
function anchorTo(wp,sx,sy,S){
  if(!wp)return;
  var ca_=Math.cos(view.rot),sa_=Math.sin(view.rot);
  var x1=wp[0]*ca_-wp[1]*sa_, y1=wp[0]*sa_+wp[1]*ca_;
  var px=cx0+x1*S, py=cy0+(y1*Math.cos(view.alt)-wp[2]*Math.sin(view.alt))*S;
  pan.x+=sx-px;pan.y+=sy-py;
}
function sa2(a){return Math.sin(a);} function ca2(a){return Math.cos(a);}
function disp(e,slab){return slab.H*reliefMul*clamp(e/8848,0,1);}

/* ---------- 侧壁 ---------- */
/* 沿边外法线探 0.9 个板块单位：落在面掩膜之外＝临海，才需要那面"岩壁" */
function isCoastEdge(slab,it){
  if(!slab||!slab.fd)return true;
  var mx=(it.A.X+it.B.X)/2,my=(it.A.Y+it.B.Y)/2,d=0.9;
  var px=(mx-slab.minX+it.nx*d)*slab.fsx, py=(my-slab.minY+it.ny*d)*slab.fsy;
  if(px<0||py<0||px>=slab.faceW||py>=slab.faceH)return true;
  return slab.fd[((py|0)*slab.faceW+(px|0))*4+3]<=8;
}
function wallItems(slab,S,ca,sa,at,liftOff,out){
  var thk=slab.thk*thkMul;
  var soilTop=0, bot=-thk;
  slab.regions.forEach(function(rg){
    rg.rings.forEach(function(ring){
      var n=ring.length;if(n<4)return;
      var rMinX=999,rMaxX=-999,rMinY=999,rMaxY=-999;
      ring.forEach(function(p){
        if(p.X<rMinX)rMinX=p.X;if(p.X>rMaxX)rMaxX=p.X;
        if(p.Y<rMinY)rMinY=p.Y;if(p.Y>rMaxY)rMaxY=p.Y;});
      /* 微小岛礁不筑裙边，避免细针状侧壁 */
      if(Math.max(rMaxX-rMinX,rMaxY-rMinY)<0.35||ring.noWall)return;
      var stride=Math.max(1,Math.ceil(n/clamp(Math.round(Math.max(rMaxX-rMinX,rMaxY-rMinY)*S/1.1),40,460)));
      var pts=[];
      for(var i=0;i<n;i+=stride){
        var p=ring[i];
        var pe=(p.eS!=null?p.eS:p.e);
        /* 顶缘贴海平面：网格最外一圈已削到 0，裙边从同一高度接下去，中间没有缝 */
        var h=liftOff;
        var a=proj(p.X,p.Y,h,S,ca,sa,0,at);
        var b=proj(p.X,p.Y,soilTop+liftOff,S,ca,sa,0,at);
        var c=proj(p.X,p.Y,bot+liftOff,S,ca,sa,0,at);
        pts.push({tx:a[0],ty:a[1],mx:b[0],my:b[1],bx:c[0],by:c[1],d:(a[2]+c[2])/2,ds:(b[2]+c[2])/2,e:pe,X:p.X,Y:p.Y});
      }
      var first=ring[0],hf=liftOff;
      var af=proj(first.X,first.Y,hf,S,ca,sa,0,at);
      var bf=proj(first.X,first.Y,soilTop+liftOff,S,ca,sa,0,at);
      var cf=proj(first.X,first.Y,bot+liftOff,S,ca,sa,0,at);
      pts.push({tx:af[0],ty:af[1],mx:bf[0],my:bf[1],bx:cf[0],by:cf[1],d:(af[2]+cf[2])/2,ds:(bf[2]+cf[2])/2,e:(first.eS!=null?first.eS:first.e),X:first.X,Y:first.Y});
      var rcx=0,rcy=0;
      pts.forEach(function(p){rcx+=p.X;rcy+=p.Y;});
      rcx/=pts.length;rcy/=pts.length;
      /* 先按边求外法线，再沿环做光照平滑：相邻窄四边形法线狂跳会把侧壁拉成竖条纹 */
      var edges=[],k;
      for(k=0;k<pts.length-1;k++){
        var A=pts[k],Bs=pts[k+1];
        var nx=(Bs.Y-A.Y),ny=-(Bs.X-A.X);
        var ox=(A.X+Bs.X)/2-rcx,oy=(A.Y+Bs.Y)/2-rcy;
        if(nx*ox+ny*oy<0){nx=-nx;ny=-ny;}
        var nl=Math.sqrt(nx*nx+ny*ny)||1;nx/=nl;ny/=nl;
        var ed={A:A,B:Bs,so:clamp(nx*sa+ny*ca,0,1),nx:nx,ny:ny,e:(A.e+Bs.e)/2};
        ed.co=isCoastEdge(slab,ed)?1:0;
        edges.push(ed);
      }
      var en=edges.length;
      for(k=0;k<en;k++){
        var accSo=0,accCo=0,accE=0,cnt=0;
        /* 窗口放大到 ±8 边：海岸线拐来拐去时，窄窗口会让相邻墙面明暗突变，低角度看成竖条纹 */
        for(var dW=-8;dW<=8;dW++){
          var q=edges[((k+dW)%en+en)%en];
          if(q){accSo+=q.so;accCo+=q.co;accE+=q.e;cnt++;}
        }
        edges[k].so=accSo/cnt;edges[k].coS=accCo/cnt;edges[k].eS2=accE/cnt;
      }
      /* 把连成串的"临海且朝向相机"的边合并成一条连续裙边，整段同色。
         逐边矩形各自着色时，海岸线一拐弯就成了木板栅栏。
         coS 门槛放到 0.06：只挑正对镜头的边，侧对着镜头的边会漏掉，
         那一段底下就直接透出背景，成了地形与底板之间的缝 */
      var runs=[],curR=[];
      for(k=0;k<en;k++){
        var it=edges[k];
        if(it.so>0.05&&it.coS>0.06)curR.push(it);
        else if(curR.length){runs.push(curR);curR=[];}
      }
      if(curR.length)runs.push(curR);
      runs.forEach(function(run){
        var eAcc=0,soAcc=0,dAcc=0,eMax=-1,anx=0,any=0;
        run.forEach(function(q){eAcc+=q.e;soAcc+=q.so;dAcc+=(q.A.d+q.B.d)/2;if(q.e>eMax)eMax=q.e;anx+=q.nx;any+=q.ny;});
        var n=run.length;
        eAcc/=n;soAcc/=n;dAcc/=n;anx/=n;any/=n;
        var nl=Math.sqrt(anx*anx+any*any)||1;anx/=nl;any/=nl;
        /* 侧壁也吃同一盏西北光：迎光那段亮、背光那段沉，才有"受光面/背光面" */
        var wd=anx*L_X+any*L_Y;
        var lit=0.62+0.52*clamp(wd,0,1)-0.10*(clamp(-wd,0,1)>0.72?1:0);
        /* 岩色跟着高程走，但封顶在 2600m：再往上取色会偏雪白，
           边缘那圈切面就成了挂着的白丝带 */
        var rcHi=rockCol(Math.min(eMax,eAcc*1.3+260,2600)),rcLo=rockCol(Math.min(Math.max(eAcc,0),1800));
        var poly=[];
        run.forEach(function(q){poly.push(q.A);});
        poly.push(run[run.length-1].B);
        var tS=clamp((slab.maxE||2500)/6000,0,1)*0.55;
        out.push({d:dAcc,kind:'rock',fn:function(poly,rcHi,rcLo,lit,tS){
          return function(g){
            /* 崖壁分两段画：上面的岩壁（地势→海平面，跟随该段岩色由高到低过渡），
               下面那道薄薄的土（海平面→板块底面）。整段一条折线闭合，所以没有竖条纹和断缝 */
            var topY=1e9,botY=-1e9,ax=poly[0].tx;
            poly.forEach(function(p){if(p.ty<topY)topY=p.ty;if(p.by>botY)botY=p.by;});
            /* 岩壁 */
            var gr=g.createLinearGradient(ax,topY,ax,botY+1);
            gr.addColorStop(0,css([rcHi[0]*lit,rcHi[1]*lit,rcHi[2]*lit]));
            gr.addColorStop(1,css([rcLo[0]*lit*0.86,rcLo[1]*lit*0.86,rcLo[2]*lit*0.86]));
            g.fillStyle=gr;
            g.beginPath();
            for(var j=0;j<poly.length;j++){var p=poly[j];if(j===0)g.moveTo(p.tx,p.ty);else g.lineTo(p.tx,p.ty);}
            for(var j2=poly.length-1;j2>=0;j2--){var q2=poly[j2];g.lineTo(q2.mx,q2.my);}
            g.closePath();g.fill();
            /* 土层 */
            g.fillStyle=css(soilCol(90,tS));
            g.beginPath();
            for(var j3=0;j3<poly.length;j3++){var p3=poly[j3];if(j3===0)g.moveTo(p3.mx,p3.my);else g.lineTo(p3.mx,p3.my);}
            for(var j4=poly.length-1;j4>=0;j4--){var q4=poly[j4];g.lineTo(q4.bx,q4.by);}
            g.closePath();g.fill();
            if(flags.strata){
              /* 只描一道顶缘倒角：原来的两道中缝在低角度会读成栅栏 */
              g.strokeStyle='rgba(12,20,14,0.26)';g.lineWidth=1;
              g.beginPath();
              for(var j5=0;j5<poly.length;j5++){var p5=poly[j5];if(j5===0)g.moveTo(p5.tx,p5.ty);else g.lineTo(p5.tx,p5.ty);}
              g.stroke();
            }
          };
        }(poly,rcHi,rcLo,lit,tS)});
      });
      var dSum=0;
      pts.forEach(function(p){dSum+=p.d;});
      var rd=dSum/pts.length;
      /* 金描边：只勾顶缘（随地势起伏的那条线），不再包整圈裙底 */
      if(flags.outline&&(liftOff>0.01||rg===hover)){
        out.push({d:rd+0.002,kind:'line',fn:function(pts){
          return function(g){
            g.strokeStyle=rg===hover?'rgba(245,185,66,0.98)':'rgba(245,185,66,0.88)';
            g.lineWidth=rg===hover?1.8:1.3;
            g.beginPath();
            pts.forEach(function(p,i){if(i===0)g.moveTo(p.tx,p.ty);else g.lineTo(p.tx,p.ty);});
            g.stroke();
          };
        }(pts)});
      }
    });
  });
}

/* ---------- 面 / 标签 ---------- */
/* 接缝：每片都向外多绘 SEAM 源像素，相邻片咬合，消除亚像素缝织成的暗网格 */
var SEAM=2.6;
function faceSrc(face,fx,fy,cw,ch){
  var sx0=Math.max(0,fx-SEAM),sy0=Math.max(0,fy-SEAM);
  var sx1=Math.min(face.width,fx+cw+SEAM),sy1=Math.min(face.height,fy+ch+SEAM);
  return [sx0,sy0,sx1-sx0,sy1-sy0,sx0-fx,sy0-fy];
}
function faceQuad(g,face,fx,fy,cw,ch,p00,p10,p01){
  var a=(p10[0]-p00[0])/cw,b=(p10[1]-p00[1])/cw,c=(p01[0]-p00[0])/ch,d=(p01[1]-p00[1])/ch;
  var s=faceSrc(face,fx,fy,cw,ch);
  g.save();
  g.transform(a,b,c,d,p00[0],p00[1]);
  g.drawImage(face,s[0],s[1],s[2],s[3],s[4],s[5],s[2],s[3]);
  g.restore();
}
function faceTri(g,face,fx,fy,cw,ch,A,B,C,u0,v0,u1,v1,u2,v2){
  var den=(u1-u0)*(v2-v0)-(u2-u0)*(v1-v0);
  if(!den)return false;
  var a=((B[0]-A[0])*(v2-v0)-(C[0]-A[0])*(v1-v0))/den;
  var c=((C[0]-A[0])*(u1-u0)-(B[0]-A[0])*(u2-u0))/den;
  var b=((B[1]-A[1])*(v2-v0)-(C[1]-A[1])*(v1-v0))/den;
  var d=((C[1]-A[1])*(u1-u0)-(B[1]-A[1])*(u2-u0))/den;
  var mx=(u0+u1+u2)/3,my=(v0+v1+v2)/3;
  function dv(u,v){
    var dx=u-mx,dy=v-my,l=Math.sqrt(dx*dx+dy*dy);
    if(l<0.001){dx=0;dy=0;l=1;}
    return [u+dx/l*SEAM,v+dy/l*SEAM];
  }
  var q0=dv(u0,v0),q1=dv(u1,v1),q2=dv(u2,v2);
  var s=faceSrc(face,fx,fy,cw,ch);
  g.save();
  g.transform(a,b,c,d,A[0]-a*u0-c*v0,A[1]-b*u0-d*v0);
  g.beginPath();g.moveTo(q0[0],q0[1]);g.lineTo(q1[0],q1[1]);g.lineTo(q2[0],q2[1]);g.closePath();g.clip();
  g.drawImage(face,s[0],s[1],s[2],s[3],s[4],s[5],s[2],s[3]);
  g.restore();
  return true;
}
function collectFace(slab,S,ca,sa,at,liftOff,alpha,out){
  if(!slab.face||!slab.mesh)return;
  var m=slab.mesh,cols=m.cols,rows=m.rows,nodes=m.nodes,on=m.on;
  /* 面图像素 ↔ 板块坐标是全局映射：单元网格只覆盖自己的外接框，所以每格要按节点实算 */
  var sx=slab.faceW/Math.max(0.001,(slab.maxX-slab.minX));
  var sy=slab.faceH/Math.max(0.001,(slab.maxY-slab.minY));
  var P=[],H=[],D=[];
  for(var j=0;j<=rows;j++){
    var pr=[],hr=[],dr=[];
    for(var i=0;i<=cols;i++){
      var nd=nodes[j][i],h=disp(nd.e,slab);
      var q=proj(nd.X,nd.Y,h+liftOff,S,ca,sa,0,at);
      hr.push(h);pr.push(q);dr.push(q[2]);
    }
    P.push(pr);H.push(hr);D.push(dr);
  }
  for(j=0;j<rows;j++){
    for(i=0;i<cols;i++){
      if(!on[j*cols+i])continue;
      var fx=(nodes[j][i].X-slab.minX)*sx,fy=(nodes[j][i].Y-slab.minY)*sy;
      var cw=(nodes[j][i+1].X-nodes[j][i].X)*sx,ch=(nodes[j+1][i].Y-nodes[j][i].Y)*sy;
      var p00=P[j][i],p10=P[j][i+1],p01=P[j+1][i],p11=P[j+1][i+1];
      var hmin=Math.min(H[j][i],H[j][i+1],H[j+1][i],H[j+1][i+1]);
      var hmax=Math.max(H[j][i],H[j][i+1],H[j+1][i],H[j+1][i+1]);
      var d=(D[j][i]+D[j][i+1]+D[j+1][i]+D[j+1][i+1])/4;
      /* 这一格的真实三维法线：X/Y 与高度同单位（度），直接用四点世界坐标叉乘。
         光照按它算，地形面就有迎光的亮面和背光的暗面，不再是一张平贴图 */
      var n00=nodes[j][i],n10=nodes[j][i+1],n11=nodes[j+1][i+1];
      var ux=n10.X-n00.X,uy=n10.Y-n00.Y,uz=H[j][i+1]-H[j][i];
      var vx=n11.X-n00.X,vy=n11.Y-n00.Y,vz=H[j+1][i+1]-H[j][i];
      var nnx=uy*vz-uz*vy,nny=uz*vx-ux*vz,nnz=ux*vy-uy*vx;
      var nln=Math.sqrt(nnx*nnx+nny*nny+nnz*nnz)||1;
      if(nnz<0){nnx=-nnx;nny=-nny;nnz=-nnz;}
      var sh=(nnx*L_X+nny*L_Y+nnz*L_Z)/nln;
      if((hmax-hmin)*S<0.7){
        out.push({d:d,kind:'face',fn:function(fx,fy,cw,ch,p00,p10,p01,p11,sh){return function(g){
          g.save();g.globalAlpha=alpha;faceQuad(g,slab.face,fx,fy,cw,ch,p00,p10,p01);
          if(sh<0.62||sh>0.84){
            var a=sh<0.62?Math.min(0.30,(0.62-sh)*0.55):Math.min(0.14,(sh-0.84)*0.40);
            g.fillStyle=sh<0.62?'rgba(9,17,13,'+a.toFixed(3)+')':'rgba(255,247,226,'+a.toFixed(3)+')';
            g.beginPath();g.moveTo(p00[0],p00[1]);g.lineTo(p10[0],p10[1]);
            g.lineTo(p11[0],p11[1]);g.lineTo(p01[0],p01[1]);g.closePath();g.fill();
          }
          g.restore();
        };}(fx,fy,cw,ch,p00,p10,p01,p11,sh)});
      }else{
        /* 陡坎：贴图会被拉成竖直条纹，只靠贴图读不出是崖面；同一盏灯再叠一层受光/背光 */
        out.push({d:d,kind:'face',fn:function(fx,fy,cw,ch,p00,p10,p01,p11,sh){return function(g){
          g.save();g.globalAlpha=alpha;
          var ok1=faceTri(g,slab.face,fx,fy,cw,ch,p00,p10,p11,0,0,cw,0,cw,ch);
          var ok2=faceTri(g,slab.face,fx,fy,cw,ch,p00,p11,p01,0,0,cw,ch,0,ch);
          if(!ok1||!ok2)faceQuad(g,slab.face,fx,fy,cw,ch,p00,p10,p01);
          if(sh<0.62||sh>0.84){
            var a=sh<0.62?Math.min(0.50,(0.62-sh)*0.85):Math.min(0.24,(sh-0.84)*0.50);
            g.fillStyle=sh<0.62?'rgba(9,17,13,'+a.toFixed(3)+')':'rgba(255,247,226,'+a.toFixed(3)+')';
            g.beginPath();g.moveTo(p00[0],p00[1]);g.lineTo(p10[0],p10[1]);
            g.lineTo(p11[0],p11[1]);g.lineTo(p01[0],p01[1]);g.closePath();g.fill();
          }
          g.restore();
        };}(fx,fy,cw,ch,p00,p10,p01,p11,sh)});
      }
    }
  }
}
function hexA(h,a){
  var m=/^#?([0-9a-f]{6})$/i.exec(h||'');
  if(!m)return 'rgba(245,185,66,'+a+')';
  var n=parseInt(m[1],16);
  return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';
}
function drawBorders(g,slab,S,ca,sa,at,liftOff,alpha,selRegion,skip){
  var sk=skip==null?null:String(skip);
  g.save();g.globalAlpha=alpha;
  slab.regions.forEach(function(rg){
    if(sk!=null&&String(rg.a)===sk)return;
    var province=String(rg.a).slice(0,2)+'0000';
    var focused=flags.forest&&forestFocus&&forestFocus.has(province);
    var isSel=rg===selRegion||rg===hover||focused;
    g.strokeStyle=isSel?'rgba(245,185,66,0.95)':'rgba(245,185,66,0.34)';
    g.lineWidth=isSel?1.8:1;
    g.beginPath();
    rg.rings.forEach(function(r){
      r.forEach(function(p,i){
        var q=proj(p.X,p.Y,disp(p.e,slab)+liftOff,S,ca,sa,0,at);
        if(i===0)g.moveTo(q[0],q[1]);else g.lineTo(q[0],q[1]);
      });
      g.closePath();
    });
    if(flags.forest){
      var fz=(window.FOREST_PROV||{})[province];
      var ft=fz&&(window.FOREST_TYPES||{})[fz.t];
      if(ft){g.fillStyle=hexA(ft.color,forestFocus&&!focused?0.16:0.5);g.fill('evenodd');}
    }
    g.stroke();
    if(isSel){
      g.fillStyle='rgba(245,185,66,0.10)';
      g.fill('evenodd');
    }
  });
  /* 树种分布高亮：把这些省染成暖金，让"它长在哪"一眼看见（只画在国级版图上） */
  if(distSet&&distSet.length&&slab===st&&!ps){
    g.fillStyle='rgba(245,185,66,0.20)';
    g.strokeStyle='rgba(245,185,66,0.9)';
    g.lineWidth=1.6;
    slab.regions.forEach(function(rg){
      if(distSet.indexOf(String(rg.a))<0)return;
      if(sk!=null&&String(rg.a)===sk)return;
      g.beginPath();
      rg.rings.forEach(function(r){
        r.forEach(function(p,i){
          var q=proj(p.X,p.Y,disp(p.e,slab)+liftOff,S,ca,sa,0,at);
          if(i===0)g.moveTo(q[0],q[1]);else g.lineTo(q[0],q[1]);
        });
        g.closePath();
      });
      g.fill('evenodd');
      g.stroke();
    });
  }
  g.restore();
}
function drawLabels(g,slab,S,ca,sa,at,liftOff,alpha,skip,placed){
  var sk=skip==null?null:String(skip);
  placed=placed||[];
  if(!flags.labels)return placed;
  g.save();g.globalAlpha=alpha;
  g.textAlign='center';g.textBaseline='middle';
  var fs=clamp(S*0.62,10,20);
  var order=slab.regions.slice().sort(function(a,b){
    var pa=(a===hover||(ps&&ps.regions[0]===a))?1:0;
    var pb=(b===hover||(ps&&ps.regions[0]===b))?1:0;
    if(pa!==pb)return pb-pa;
    return b.span-a.span;
  });
  order.forEach(function(rg){
    if(sk!=null&&String(rg.a)===sk)return;
    var q=proj(rg.cx,rg.cy,disp(rg.e,slab)+liftOff+0.02,S,ca,sa,0,at);
    if(q[0]<-60||q[0]>vw+60||q[1]<-40||q[1]>vh+40)return;
    var isSel=rg===hover||(ps&&ps.regions[0]===rg);
    g.font=(isSel?'700 ':'500 ')+(isSel?fs*1.15:fs)+'px "Times New Roman","SimSun","宋体",serif';
    var tw=g.measureText(rg.n).width, fh=(isSel?fs*1.15:fs)*1.3;
    var box=[q[0]-tw/2-3,q[1]-fh/2,tw+6,fh];
    if(!isSel){
      for(var i=0;i<placed.length;i++){
        var p=placed[i];
        if(box[0]<p[0]+p[2]&&p[0]<box[0]+box[2]&&box[1]<p[1]+p[3]&&p[1]<box[1]+box[3])return;
      }
    }
    placed.push(box);
    g.lineWidth=3;g.strokeStyle='rgba(5,12,8,0.78)';
    g.strokeText(rg.n,q[0],q[1]);
    g.fillStyle=isSel?'#f5b942':'rgba(238,244,238,0.92)';
    g.fillText(rg.n,q[0],q[1]);
  });
  g.restore();
  return placed;
}

/* ---------- 地形标注：地形区 / 山脉 / 主峰，只在国家级版图上叠 ---------- */
var TERR_LABELS=[
  /* 地形区 */
  {n:'青藏高原',lo:87.6,la:33.3,k:'reg'},
  {n:'塔里木盆地',lo:83.4,la:39.6,k:'reg'},
  {n:'准噶尔盆地',lo:86.4,la:45.2,k:'reg'},
  {n:'柴达木盆地',lo:93.6,la:37.4,k:'reg'},
  {n:'四川盆地',lo:105.6,la:30.6,k:'reg'},
  {n:'吐鲁番盆地',lo:89.3,la:42.6,k:'reg'},
  {n:'内蒙古高原',lo:112.6,la:43.4,k:'reg'},
  {n:'黄土高原',lo:108.6,la:36.4,k:'reg'},
  {n:'云贵高原',lo:104.6,la:25.8,k:'reg'},
  {n:'东北平原',lo:125.2,la:45.6,k:'reg'},
  {n:'华北平原',lo:116.4,la:35.6,k:'reg'},
  {n:'长江中下游平原',lo:116.8,la:30.1,k:'reg'},
  {n:'东南丘陵',lo:117.6,la:26.6,k:'reg'},
  {n:'山东丘陵',lo:119.0,la:36.4,k:'reg'},
  {n:'辽东丘陵',lo:123.2,la:40.5,k:'reg'},
  /* 山脉 */
  {n:'喜马拉雅山脉',lo:86.6,la:28.3,k:'mtn'},
  {n:'昆仑山脉',lo:85.5,la:35.9,k:'mtn'},
  {n:'天山山脉',lo:84.5,la:42.6,k:'mtn'},
  {n:'阿尔泰山',lo:88.3,la:47.4,k:'mtn'},
  {n:'祁连山',lo:99.2,la:38.6,k:'mtn'},
  {n:'唐古拉山',lo:91.2,la:33.0,k:'mtn'},
  {n:'冈底斯山',lo:85.2,la:30.6,k:'mtn'},
  {n:'喀喇昆仑山',lo:78.0,la:35.6,k:'mtn'},
  {n:'横断山脉',lo:99.2,la:27.8,k:'mtn'},
  {n:'秦岭',lo:107.2,la:33.7,k:'mtn'},
  {n:'大巴山',lo:107.8,la:32.0,k:'mtn'},
  {n:'大兴安岭',lo:122.2,la:49.2,k:'mtn'},
  {n:'小兴安岭',lo:128.2,la:47.6,k:'mtn'},
  {n:'长白山',lo:128.0,la:42.2,k:'mtn'},
  {n:'太行山',lo:113.6,la:37.4,k:'mtn'},
  {n:'巫山',lo:109.9,la:31.0,k:'mtn'},
  {n:'雪峰山',lo:110.6,la:27.4,k:'mtn'},
  {n:'武夷山',lo:117.6,la:27.3,k:'mtn'},
  {n:'南岭',lo:111.8,la:25.4,k:'mtn'},
  {n:'阴山',lo:111.2,la:41.4,k:'mtn'},
  {n:'贺兰山',lo:106.0,la:38.7,k:'mtn'},
  {n:'大别山',lo:116.2,la:31.3,k:'mtn'},
  {n:'台湾山脉',lo:121.0,la:23.7,k:'mtn'},
  /* 主峰（名字后面跟高程，跟参考站一样标到米） */
  {n:'珠穆朗玛峰',h:'8848.86',lo:86.93,la:27.99,k:'peak'},
  {n:'乔戈里峰',h:'8611',lo:76.52,la:35.88,k:'peak'},
  {n:'贡嘎山',h:'7556',lo:101.88,la:29.60,k:'peak'}
];
function drawTerrainLabels(g,slab,S,ca,sa,at,liftOff,alpha,placed){
  if(!flags.terr||stack.length!==1)return placed;
  placed=placed||[];
  g.save();g.globalAlpha=alpha;
  g.textAlign='center';g.textBaseline='middle';
  var base=clamp(S*0.44,10,15);
  TERR_LABELS.forEach(function(t){
    var fs=t.k==='mtn'?base*0.92:base;
    var txt=t.h?t.n+' '+t.h:t.n;
    g.font=(t.k==='mtn'?'italic 500 ':'600 ')+fs.toFixed(1)+'px "Times New Roman","SimSun","宋体",serif';
    var q=proj((t.lo-slab.lon0)*slab.cosL,slab.lat0-t.la,
      disp(elevAt(t.lo,t.la),slab)+liftOff+0.016,S,ca,sa,0,at);
    if(q[0]<-60||q[0]>vw+60||q[1]<-40||q[1]>vh+40)return;
    var tw=g.measureText(txt).width, fh=fs*1.3;
    var box=[q[0]-tw/2-3,q[1]-fh/2,tw+6,fh];
    for(var i=0;i<placed.length;i++){
      var p=placed[i];
      if(box[0]<p[0]+p[2]&&p[0]<box[0]+box[2]&&box[1]<p[1]+p[3]&&p[1]<box[1]+box[3])return;
    }
    placed.push(box);
    g.lineWidth=3;g.strokeStyle='rgba(6,13,9,0.7)';
    g.strokeText(txt,q[0],q[1]);
    g.fillStyle=t.k==='reg'?'rgba(244,240,224,0.92)':
      (t.k==='peak'?'rgba(250,244,228,0.94)':'rgba(222,213,192,0.80)');
    g.fillText(txt,q[0],q[1]);
  });
  g.restore();
  return placed;
}

/* ---------- 河流图层：Natural Earth 折线按板块掩膜裁到境内 ---------- */
var riverCache={};
function riverList(slab){
  if(typeof RIVERS==='undefined'||!slab)return null;
  if(riverCache.slab===slab)return riverCache.list;
  var W=slab.faceW,H=slab.faceH,maskData=null;
  try{maskData=slab.mask.getContext('2d').getImageData(0,0,W,H).data;}catch(e){maskData=null;}
  var list=[],tiers=['major','mid','minor'];
  for(var ti=0;ti<3;ti++){
    var arr=RIVERS[tiers[ti]]||[];
    for(var s=0;s<arr.length;s++){
      var a=arr[s],run=[];
      for(var i=0;i+1<a.length;i+=2){
        var lo=a[i],la=a[i+1];
        var X=(lo-slab.lon0)*slab.cosL,Y=slab.lat0-la,ok=true;
        if(maskData){
          var px=Math.round((X-slab.minX)/(slab.maxX-slab.minX)*W);
          var py=Math.round((Y-slab.minY)/(slab.maxY-slab.minY)*H);
          ok=(px>=0&&py>=0&&px<W&&py<H)&&maskData[(py*W+px)*4+3]>40;
        }
        if(ok){run.push(X,Y,elevAt(lo,la));}
        else{
          if(run.length>=9)list.push({a:new Float32Array(run),t:ti});
          run=[];
        }
      }
      if(run.length>=9)list.push({a:new Float32Array(run),t:ti});
    }
  }
  riverCache={slab:slab,list:list};
  return list;
}
function drawRivers(g,slab,S,ca,sa,at,off,alpha){
  var list=riverList(slab);
  if(!list||!list.length)return;
  g.save();
  g.globalAlpha=alpha;
  g.lineJoin='round';g.lineCap='round';
  var w0=clamp(S*0.010,1.2,2.4);
  var styles=[['rgba(122,198,232,0.88)',w0],
              ['rgba(106,180,222,0.66)',w0*0.72],
              ['rgba(94,166,210,0.46)',w0*0.5]];
  for(var ti=0;ti<3;ti++){
    g.strokeStyle=styles[ti][0];g.lineWidth=styles[ti][1];
    var any=false;
    for(var i=0;i<list.length;i++){
      var run=list[i];if(run.t!==ti)continue;
      var a=run.a,n=a.length/3;
      g.beginPath();
      for(var k=0;k<n;k++){
        var r=proj(a[k*3],a[k*3+1],disp(a[k*3+2],slab)+off+0.006,S,ca,sa,0,at);
        if(k===0)g.moveTo(r[0],r[1]);else g.lineTo(r[0],r[1]);
      }
      g.stroke();any=true;
    }
    if(any&&ti===0){
      /* 大江再压一道浅边，河线在暖色版面上才不糊 */
      g.strokeStyle='rgba(186,232,248,0.28)';g.lineWidth=w0*1.9;
      for(var j=0;j<list.length;j++){
        var rj=list[j];if(rj.t!==0)continue;
        var b=rj.a,m=b.length/3;
        g.beginPath();
        for(var k2=0;k2<m;k2++){
          var q=proj(b[k2*3],b[k2*3+1],disp(b[k2*3+2],slab)+off+0.006,S,ca,sa,0,at);
          if(k2===0)g.moveTo(q[0],q[1]);else g.lineTo(q[0],q[1]);
        }
        g.stroke();
      }
    }
  }
  g.restore();
}

/* ---------- 市界图层：国家级视图按需加载省级分块中的地级单元边界 ---------- */
var cityData={},cityDone=0,cityTotal=0,cityWant=false;
function cityIngest(a,feats){
  if(cityData[a]||!feats||!feats.length||!st)return;
  var lon0=st.lon0,lat0=st.lat0,cosL=st.cosL;
  var arr=[];
  try{
    feats.forEach(function(f){
      if(!f||f.l!=='city')return;              /* 只取地级单元，避免把县级也铺满 */
      var rs=f.r;if(!rs||!rs.length)return;
      if(typeof rs[0][0]==='number')rs=[rs];
      rs.forEach(function(r){
        if(!r||r.length<4)return;
        var step=r.length>90?2:1;              /* 顶点抽稀，控制每帧路径长度 */
        var n=Math.ceil(r.length/step),q=new Float32Array(n*3),k=0;
        for(var i=0;i<r.length;i+=step){
          q[k++]=(r[i][0]-lon0)*cosL;
          q[k++]=(lat0-r[i][1]);
          q[k++]=elevAt(r[i][0],r[i][1]);
        }
        if(k>=9)arr.push(q);
      });
    });
  }catch(e){return;}
  cityData[a]=arr;
}
function cityLoad(on){
  if(!st)return;
  var list=[];
  st.regions.forEach(function(r){if(r.l==='province')list.push(String(r.a));});
  cityTotal=list.length;cityDone=0;
  if(!list.length){flags.cities=false;return;}
  hooks.onCityProgress&&hooks.onCityProgress(0,list.length);
  list.forEach(function(a){
    if(cityData[a]){cityDone++;return;}
    ensureChunk(a,function(f){
      cityIngest(a,f);
      cityDone++;
      hooks.onCityProgress&&hooks.onCityProgress(cityDone,list.length);
      if(cityDone>=list.length){
        flags.cities=true;lastSig='';
        hooks.onCityReady&&hooks.onCityReady();
      }
    });
  });
}
function drawCityLines(g,slab,S,ca,sa,at,liftOff){
  var keys=[];for(var k in cityData)if(cityData[k]&&cityData[k].length)keys.push(k);
  if(!keys.length)return;
  if(stack.length!==1)return;                  /* 只在全国视图中叠加 */
  g.save();
  g.strokeStyle='rgba(245,190,90,0.30)';
  g.lineWidth=1;g.lineJoin='round';
  keys.forEach(function(kk){
    cityData[kk].forEach(function(q){
      var n=q.length/3;
      g.beginPath();
      for(var i=0;i<n;i++){
        var X=q[i*3],Y=q[i*3+1],h=disp(q[i*3+2],slab)+liftOff;
        var r=proj(X,Y,h,S,ca,sa,0,at);
        if(i===0)g.moveTo(r[0],r[1]);else g.lineTo(r[0],r[1]);
      }
      g.stroke();
    });
  });
  g.restore();
}

/* ---------- 主绘制 ---------- */
/* 背景虚化用的离屏画布：整块背景先画进去，再一次性模糊贴回主画布 */
var bgcv=null;
function bgLayer(){
  if(!bgcv)bgcv=document.createElement('canvas');
  var w=Math.round(vw*dpr),h=Math.round(vh*dpr);
  if(bgcv.width!==w||bgcv.height!==h){bgcv.width=w;bgcv.height=h;}
  return bgcv;
}
/* 缺口：被拿走的那块底下先铺一层暗面，再画一圈内壁与切边，读起来才像"挖走了一块" */
function drawSocket(g,slab,rg,S,ca,sa,at){
  if(!rg)return;
  var thk=(slab.thk||0)*thkMul;
  g.save();
  /* 1. 空腔底面 */
  g.fillStyle='rgba(3,9,6,0.55)';
  g.beginPath();
  rg.rings.forEach(function(r){
    if(r.length<4)return;
    var stride=Math.max(1,Math.ceil(r.length/240));
    var first=true;
    for(var i=0;i<r.length;i+=stride){
      var q=proj(r[i].X,r[i].Y,0,S,ca,sa,0,at);
      if(first){g.moveTo(q[0],q[1]);first=false;}else g.lineTo(q[0],q[1]);
    }
  });
  g.fill();
  /* 2. 内壁 + 3. 切边描一圈暖色，明暗与版图轮廓一致 */
  rg.rings.forEach(function(r){
    if(r.noWall)return;
    var n=r.length;if(n<4)return;
    var stride=Math.max(1,Math.ceil(n/260)),top=[],bot=[];
    for(var i=0;i<n;i+=stride){
      var p=r[i];
      top.push(proj(p.X,p.Y,0,S,ca,sa,0,at));
      bot.push(proj(p.X,p.Y,-thk,S,ca,sa,0,at));
    }
    g.fillStyle='rgba(5,12,8,0.5)';
    g.beginPath();
    top.forEach(function(q,i){if(i===0)g.moveTo(q[0],q[1]);else g.lineTo(q[0],q[1]);});
    for(var k=bot.length-1;k>=0;k--)g.lineTo(bot[k][0],bot[k][1]);
    g.closePath();g.fill();
    /* 切边：一圈暖色亮线，缺口才不会读成"这里本来就是海" */
    g.strokeStyle='rgba(226,199,140,0.42)';
    g.lineWidth=2;
    g.beginPath();
    top.forEach(function(q,i){if(i===0)g.moveTo(q[0],q[1]);else g.lineTo(q[0],q[1]);});
    g.stroke();
  });
  g.restore();
}
/* 浮起那块在屏幕上的落位：先把自己抬到缺口上方，再以自身中心略微放大
   返回屏幕锚点、位移与缩放，frame 用来画，hit 用它的逆变换取点 */
function pieceXf(rg,S,ca,sa,at){
  if(!rg)return null;
  var q=proj(rg.cx,rg.cy,0,S,ca,sa,0,at);
  var w=Math.max(56,rg.span*S*0.95),l=ps?ps.lift:0;
  var dy=-l*w*0.4;
  /* 浮起也要留在可视框里：抬到出画面就先少抬一点，别让省份飞出去 */
  var lift=l*liftBase()*PIECE_LIFT,pb=curPad||padBox();
  var t=1e9,b=-1e9;
  rg.rings.forEach(function(r){
    var n=r.length;if(n<4)return;
    var sp=Math.max(1,Math.ceil(n/600));
    for(var i=0;i<n;i+=sp){
      var yq=proj(r[i].X,r[i].Y,lift,S,ca,sa,0,at)[1];
      if(yq<t)t=yq; if(yq>b)b=yq;
    }
  });
  if(t<1e9){
    /* 北端/东端的省抬起来容易顶出画面：顶到框线上沿就往回收一点，
       但最多下移 0.2w，免得整块掉回版图里、看不出"拿出来了" */
    var topLimit=pb.T-10;
    if(t+dy<topLimit)dy=Math.min(topLimit-t,0.2*w);
    if(b+dy>pb.B-10&&b-t<pb.B-pb.T-30)dy=Math.max(dy,Math.min(pb.B-10-b,0.2*w));
  }
  return {ox:q[0],oy:q[1],w:w,dy:dy,k:1+(REDUCE?0:l*0.25)};
}
function drawPieceShadow(g,slab,rg,S,ca,sa,at){
  if(!rg)return;
  var xf=pieceXf(rg,S,ca,sa,at);
  var cx=xf.ox,cy=xf.oy+xf.dy+xf.w*0.55,rad=xf.w*0.95;
  var gr=g.createRadialGradient(cx,cy,rad*0.16,cx,cy,rad);
  gr.addColorStop(0,'rgba(3,9,6,0.40)');
  gr.addColorStop(0.5,'rgba(3,9,6,0.22)');
  gr.addColorStop(1,'rgba(3,9,6,0)');
  g.save();
  g.fillStyle=gr;
  g.beginPath();
  g.ellipse(cx,cy,rad,rad*0.58*Math.max(0.4,Math.sin(at)),0,0,Math.PI*2);
  g.fill();
  g.restore();
}
/* 浮块的轮廓：只用来垫一层软投影，让人看出它是"悬起来"的一块 */
function pieceSil(g,rg,S,ca,sa,at,h){
  if(!rg)return;
  g.beginPath();
  rg.rings.forEach(function(r){
    var n=r.length;if(n<4)return;
    var stride=Math.max(1,Math.ceil(n/240)),first=true;
    for(var i=0;i<n;i+=stride){
      var q=proj(r[i].X,r[i].Y,h,S,ca,sa,0,at);
      if(first){g.moveTo(q[0],q[1]);first=false;}else g.lineTo(q[0],q[1]);
    }
  });
}
/* 缺口切边：画在主画布上，不跟着背景一起虚化，才能一眼看出"这里被拿走了一块" */
function drawHoleRim(g,slab,rg,S,ca,sa,at){
  if(!rg)return;
  g.save();
  g.strokeStyle='rgba(232,203,140,0.55)';
  g.lineWidth=1.6;
  rg.rings.forEach(function(r){
    var n=r.length;if(n<4)return;
    var stride=Math.max(1,Math.ceil(n/240)),first=true;
    g.beginPath();
    for(var i=0;i<n;i+=stride){
      var q=proj(r[i].X,r[i].Y,0,S,ca,sa,0,at);
      if(first){g.moveTo(q[0],q[1]);first=false;}else g.lineTo(q[0],q[1]);
    }
    g.closePath();
    g.stroke();
  });
  g.restore();
}
function frame(t){
  raf=requestAnimationFrame(frame);
  lastT=t;
  if(!st||!ctx)return;
  if(ps){
    var tgt=ps.settling?0:1;
    ps.lift+=(tgt-ps.lift)*(REDUCE?1:0.12);
    if(ps.settling&&ps.lift<0.02){ps=null;hooks.onSettle&&hooks.onSettle();}
  }
  /* 松手惯性：速度逐帧衰减，碰到俯仰/水平限位即停 */
  if(!REDUCE&&!drag&&(spin.rot||spin.alt)){
    viewT.rot=clamp(viewT.rot+spin.rot,-ROT_LIM,ROT_LIM);
    viewT.alt=clamp(viewT.alt+spin.alt,ALT_MIN,ALT_MAX);
    if(viewT.rot<=-ROT_LIM||viewT.rot>=ROT_LIM)spin.rot=0;
    if(viewT.alt<=ALT_MIN||viewT.alt>=ALT_MAX)spin.alt=0;
    spin.rot*=0.92;spin.alt*=0.92;
    if(Math.abs(spin.rot)<2e-4)spin.rot=0;
    if(Math.abs(spin.alt)<2e-4)spin.alt=0;
  }
  var ke=REDUCE?1:0.16;
  view.rot+=(viewT.rot-view.rot)*ke;
  view.alt+=(viewT.alt-view.alt)*ke;
  if(Math.abs(viewT.rot-view.rot)<1e-5)view.rot=viewT.rot;
  if(Math.abs(viewT.alt-view.alt)<1e-5)view.alt=viewT.alt;
  var S=scale(),ca=Math.cos(view.rot),sa=Math.sin(view.rot),at=view.alt;
  /* 视图未变化时跳过重绘，空闲零开销 */
  var sig=view.rot.toFixed(4)+'|'+view.alt.toFixed(4)+'|'+view.zoom.toFixed(4)+'|'+thkMul+'|'+reliefMul+'|'
    +(ps?ps.lift.toFixed(3):'-')+'|'+(hover?hover.a:'-')+'|'+(stack.length?stack[stack.length-1].a:0)+'|'
    +flags.labels+flags.strata+flags.outline+flags.cities+flags.rivers+flags.terr+flags.forest+'|'+vw+'x'+vh
    +'|'+pan.x.toFixed(1)+','+pan.y.toFixed(1)+'|'+(Scur==null?0:Math.round(Scur*1000));
  if(sig===lastSig)return;
  lastSig=sig;
  /* 尺度平滑收敛后（或拖拽中）再收一次平移：Scur 落后于 raw 时，按当时的 S 判边界会偏松 */
  clampPan(S);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,vw,vh);
  /* 底光 */
  var gl=ctx.createRadialGradient(vw/2,vh*0.62,10,vw/2,vh*0.62,Math.max(vw,vh)*0.62);
  gl.addColorStop(0,'rgba(45,212,191,0.10)');
  gl.addColorStop(0.5,'rgba(245,185,66,0.05)');
  gl.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle=gl;ctx.fillRect(0,0,vw,vh);
  var liftOff=ps?ps.lift*liftBase()*PIECE_LIFT:0;
  /* 逐单元绘制：省由市拼成、市由县拼成、国由省拼成，拿走一块，上一级版图就真少一块 */
  function paint(slab,off,faceAlpha,borderAlpha,labelAlpha,selR,omit,g){
    g=g||ctx;
    var skip=omit==null?null:String(omit);
    var order=[];
    (slab.units||[]).forEach(function(un){
      var rg=un.regions[0];
      if(skip!=null&&String(rg.a)===skip)return;
      /* 单元之间按视深排：远的先画，近的盖上去 */
      var y1=rg.cx*sa+rg.cy*ca,h=disp(rg.e,slab)+off;
      order.push({un:un,d:y1*Math.cos(at)+h*Math.sin(at)});
    });
    order.sort(function(a,b){return a.d-b.d;});
    order.forEach(function(o){
      var items=[];
      wallItems(o.un,S,ca,sa,at,off,items);
      collectFace(o.un,S,ca,sa,at,off,faceAlpha,items);
      /* 单一深度排序：侧壁与地形面按视深交错，遮挡关系逐片正确 */
      items.sort(function(a,b){return a.d-b.d;});
      items.forEach(function(it){it.fn(g);});
    });
    if(flags.rivers&&slab===st)drawRivers(g,slab,S,ca,sa,at,off,faceAlpha);
    if(flags.cities&&slab===st)drawCityLines(g,slab,S,ca,sa,at,off);
    drawBorders(g,slab,S,ca,sa,at,off,borderAlpha,selR,skip);
    var placed=drawLabels(g,slab,S,ca,sa,at,off,labelAlpha,skip);
    drawTerrainLabels(g,slab,S,ca,sa,at,off,labelAlpha,placed);
  }
  if(ps){
    /* 点击后：底下的中国版图先虚化，再让选中的那块从缺口里冲出来 */
    var bg=bgLayer();
    var bgc=bg.getContext('2d');
    bgc.setTransform(dpr,0,0,dpr,0,0);
    bgc.clearRect(0,0,vw,vh);
    paint(st,0,1,0.85,1,null,ps.regions[0].a,bgc);
    drawSocket(bgc,st,ps.regions[0],S,ca,sa,at);
    ctx.save();
    ctx.filter='blur('+(vw>=901?2.6:2.2)+'px) saturate(0.92)';
    ctx.globalAlpha=0.97;
    ctx.drawImage(bg,0,0,vw,vh);
    ctx.restore();
    drawHoleRim(ctx,st,ps.regions[0],S,ca,sa,at);
  }else{
    paint(st,0,1,0.9,1,null,null);
  }
  if(ps){
    /* 浮起那块：整体抬到缺口上方，略微放大提亮，"离你更近"才立得住；缺口因此完整露出来 */
    var xf=pieceXf(ps.regions[0],S,ca,sa,at);
    ctx.save();
    ctx.translate(xf.ox,xf.oy+xf.dy);
    ctx.scale(xf.k,xf.k);
    ctx.translate(-xf.ox,-xf.oy);
    /* 先垫一层软投影，让这块与底下的版图在空间上分开 */
    ctx.shadowColor='rgba(2,7,5,0.55)';
    ctx.shadowBlur=16;
    ctx.shadowOffsetY=7;
    ctx.fillStyle='rgba(2,7,5,0.22)';
    pieceSil(ctx,ps.regions[0],S,ca,sa,at,liftOff);
    ctx.fill();
    ctx.shadowColor='transparent';
    ctx.shadowBlur=0;
    ctx.shadowOffsetY=0;
    if(!REDUCE)ctx.filter='brightness(1.14) saturate(1.14)';
    paint(ps,liftOff,1,1,1,ps.regions[0]);
    ctx.restore();
  }
  /* 比例尺 */
  var kmPerDeg=111.32;
  var targetPx=110, deg=targetPx/S, km=deg*kmPerDeg;
  var nice=[10,20,50,100,200,500,1000,2000,5000];
  var pick=nice[0];for(var i=0;i<nice.length;i++)if(nice[i]<=km)pick=nice[i];
  var px=pick/kmPerDeg*S;
  ctx.save();
  ctx.strokeStyle='rgba(238,244,238,0.65)';ctx.lineWidth=1.4;
  var bx=((curPad?curPad.L:18))+6,by=vh-20;
  ctx.beginPath();ctx.moveTo(bx,by);ctx.lineTo(bx+px,by);
  ctx.moveTo(bx,by-4);ctx.lineTo(bx,by+4);ctx.moveTo(bx+px,by-4);ctx.lineTo(bx+px,by+4);ctx.stroke();
  ctx.fillStyle='rgba(238,244,238,0.75)';ctx.font='11px "Times New Roman","SimSun",serif';
  ctx.textAlign='left';ctx.fillText(pick+' km',bx+px+8,by+3);
  ctx.restore();
  hooks.onView&&hooks.onView(getView());
}

/* ---------- 命中 ---------- */
function pip(rings,X,Y){
  var inside=false;
  for(var r=0;r<rings.length;r++){
    var ring=rings[r];
    for(var i=0,j=ring.length-1;i<ring.length;j=i++){
      var a=ring[i],b=ring[j];
      if((a.Y>Y)!==(b.Y>Y)&&X<(b.X-a.X)*(Y-a.Y)/(b.Y-a.Y)+a.X)inside=!inside;
    }
  }
  return inside;
}
function hit(x,y){
  if(!st)return null;
  var S=scale(),ca=Math.cos(view.rot),sa=Math.sin(view.rot),at=view.alt;
  function test(slab,off,hx,hy){
    if(hx==null)hx=x; if(hy==null)hy=y;
    var h=0,X=0,Y=0;
    for(var it=0;it<3;it++){
      var u=(hx-cx0-pan.x)/S, v=((hy-cy0-pan.y)/S+(off+h)*ca2(at))/sa2(at);
      X=u*ca+v*sa; Y=-u*sa+v*ca;
      h=disp(elevAt(slab.lon0+X/slab.cosL,slab.lat0-Y),slab);
    }
    for(var i=0;i<slab.regions.length;i++){
      if(pip(slab.regions[i].rings,X,Y))return slab.regions[i];
    }
    return null;
  }
  if(ps){
    var xf=pieceXf(ps.regions[0],S,ca,sa,at);
    var off=ps.lift*liftBase()*PIECE_LIFT;
    var hx=xf.ox+(x-xf.ox)/xf.k, hy=xf.oy+((y-xf.dy)-xf.oy)/xf.k;
    var r2=test(ps,off,hx,hy);
    if(r2)return {region:r2,layer:'ps'};
  }
  var r1=test(st,0);
  return r1?{region:r1,layer:'st'}:null;
}

/* ---------- 懒加载分块 ---------- */
function ensureChunk(a,cb){
  var reg=window.CN_REG||{};
  if(reg[a]){cb(reg[a].f);return;}
  if(loading[a]){loading[a].push(cb);return;}
  loading[a]=[cb];
  hooks.onLoad&&hooks.onLoad(true);
  var s=document.createElement('script');
  s.src='assets/cn/'+a+'.js';
  function done(ok){
    var cbs=loading[a]||[];delete loading[a];
    var r=(window.CN_REG||{})[a];
    var f=ok&&r?r.f:null;
    cbs.forEach(function(c){c(f);});
    hooks.onLoad&&hooks.onLoad(Object.keys(loading).length>0);
  }
  s.onload=function(){done(true);};
  s.onerror=function(){done(false);};
  document.head.appendChild(s);
}

/* ---------- 导航 ---------- */
function rebuild(){
  var top=stack[stack.length-1];
  st=buildSlab(top.f);
  ps=null;hover=null;
  if(cv)cv.classList.remove('hovering');
  hooks.onNav&&hooks.onNav(stack);
}
function lift(region){
  cancelDrill();
  if(ps&&String(ps.regions[0].a)===String(region.a))return;
  ps=buildSlab([{a:region.a,n:region.n,l:region.l,c:region.c,r:region.rings.map(function(r){return r.map(function(p){return [p.lo,p.la];});})}],
    {lon0:st.lon0,lat0:st.lat0,cosL:st.cosL});
  ps.lift=REDUCE?1:0;ps.settling=false;
  hooks.onLift&&hooks.onLift(region);
}
/* 单击直达：抬升动画走完就自动进入下一级，不用再点第二次 */
var DRILL_DELAY=640,drillTimer=null;
function cancelDrill(){if(drillTimer){clearTimeout(drillTimer);drillTimer=null;}}
function drillSoon(region){
  cancelDrill();
  if(!region||region.l==='district')return;
  drillTimer=setTimeout(function(){
    drillTimer=null;
    if(!ps||String(ps.regions[0].a)!==String(region.a))return;
    promote(region);
  },DRILL_DELAY);
}
function settle(){cancelDrill();if(ps){ps.settling=true;}}
function promote(region){
  cancelDrill();
  region=region||(ps&&ps.regions[0]);
  if(!region)return;
  if(region.l==='district'){hooks.onLeaf&&hooks.onLeaf(region);return;}
  ensureChunk(region.a,function(f){
    if(!f||!f.length){hooks.onLeaf&&hooks.onLeaf(region);return;}
    stack.push({a:region.a,n:region.n,l:region.l,f:f});
    rebuild();
    view.rot=0;view.alt=41*Math.PI/180;view.zoom=1;pan.x=0;pan.y=0;Scur=null;viewT.rot=0;viewT.alt=view.alt;spin.rot=0;spin.alt=0;
    hooks.onPromote&&hooks.onPromote(region);
  });
}
function back(){
  cancelDrill();
  if(stack.length<2)return false;
  stack.pop();rebuild();
  view.rot=0;view.alt=41*Math.PI/180;view.zoom=1;pan.x=0;pan.y=0;Scur=null;viewT.rot=0;viewT.alt=view.alt;spin.rot=0;spin.alt=0;
  return true;
}
function gotoPath(arr,cb){
  cancelDrill();
  stack=[stack[0]];rebuild();
  var i=1;
  function step(){
    if(i>=arr.length){cb&&cb(true);return;}
    var a=arr[i];
    var rg=null;
    st.regions.forEach(function(r){if(String(r.a)===String(a))rg=r;});
    if(!rg){cb&&cb(false);return;}
    if(rg.l==='district'){hooks.onLeaf&&hooks.onLeaf(rg);cb&&cb(true);return;}
    ensureChunk(rg.a,function(f){
      if(!f||!f.length){cb&&cb(false);return;}
      stack.push({a:rg.a,n:rg.n,l:rg.l,f:f});rebuild();i++;step();
    });
  }
  step();
}

/* ---------- 交互 ---------- */
function resize(){
  var r=cv.getBoundingClientRect();
  vw=Math.max(1,r.width);vh=Math.max(320,r.height);
  dpr=Math.min(window.devicePixelRatio||1,1.75);
  cv.width=Math.round(vw*dpr);cv.height=Math.round(vh*dpr);
  lastSig='';
}
/* 平移限幅：整块版图必须留在可视框内。
   装得下时锁在框内（四边都不许越界）；放大到装不下时改成"盖满"，不许出现空白边。 */
function clampPan(S){
  if(!st||!st.units||!st.units.length)return;
  if(S==null)S=scale();
  var pb=curPad||padBox();
  var ub=unitBounds();
  var w=(ub.R-ub.L)*S, h=(ub.B-ub.T)*S;
  var bl=cx0+ub.L*S, br=cx0+ub.R*S, bt=cy0+ub.T*S, bb=cy0+ub.B*S;   /* pan=0 时的四边 */
  var lo,hi;
  if(w<=pb.R-pb.L){lo=pb.L-bl;hi=pb.R-br;}else{lo=pb.R-br;hi=pb.L-bl;}
  pan.x=Math.min(hi,Math.max(lo,pan.x));
  if(h<=pb.B-pb.T){lo=pb.T-bt;hi=pb.B-bb;}else{lo=pb.B-bb;hi=pb.T-bt;}
  pan.y=Math.min(hi,Math.max(lo,pan.y));
}
function pointerDown(e){
  var r=cv.getBoundingClientRect();
  var lx=e.clientX-r.left, ly=e.clientY-r.top;
  /* 左键拖动 = 自由晃动（左右转 + 俯仰）；Shift / 右键 / 中键拖动仍是平移 */
  var panMode=!!(e.shiftKey||e.metaKey||e.button===1||e.button===2||e.buttons===4||e.buttons===2);
  drag={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y,sx:lx,sy:ly,mode:panMode?'pan':'rot',rot:viewT.rot,alt:viewT.alt,lt:performance.now()};
  moved=0;spin.rot=0;spin.alt=0;
  cv.setPointerCapture&&cv.setPointerCapture(e.pointerId);
}
function pointerMove(e){
  if(drag){
    var dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    moved=Math.max(moved,Math.abs(dx)+Math.abs(dy));
    if(drag.mode==='rot'){
      /* 拖动方向 = 版图转动方向；灵敏度收低，写目标值由 frame 阻尼趋近 */
      var nr=clamp(drag.rot-dx*0.0032,-ROT_LIM,ROT_LIM);
      var na=clamp(drag.alt-dy*0.0022,ALT_MIN,ALT_MAX);
      var now=performance.now(),dt=Math.max(8,now-drag.lt);
      spin.rot=clamp((nr-viewT.rot)/dt*16.7,-0.045,0.045);
      spin.alt=clamp((na-viewT.alt)/dt*16.7,-0.035,0.035);
      viewT.rot=nr;viewT.alt=na;drag.lt=now;
    }else{
      pan.x=drag.px+dx;pan.y=drag.py+dy;
    }
    clampPan();
    hooks.onInteract&&hooks.onInteract();
    return;
  }
  var r=cv.getBoundingClientRect();
  var h=hit(e.clientX-r.left,e.clientY-r.top);
  var rg=h?h.region:null;
  if(rg!==hover){hover=rg;cv.classList.toggle('hovering',!!rg);}
  hooks.onHover&&hooks.onHover(rg,e.clientX-r.left,e.clientY-r.top);
}
function pointerUp(e){
  var wasDrag=moved>6;drag=null;
  if(!wasDrag||REDUCE){spin.rot=0;spin.alt=0;}
  if(wasDrag)return;
  var r=cv.getBoundingClientRect();
  var h=hit(e.clientX-r.left,e.clientY-r.top);
  hooks.onInteract&&hooks.onInteract();
  if(!h){settle();return;}
  if(h.layer==='ps'){
    if(ps.regions[0].l==='district'){hooks.onLeaf&&hooks.onLeaf(ps.regions[0]);}
    else promote(ps.regions[0]);
  } else {
    lift(h.region);
    drillSoon(h.region);
  }
}
/* 缩放下限锁在 1.0×（恰好铺满取景框）：再往外滚，版图也不会缩到比默认取景更小 */
function wheel(f){view.zoom=clamp(view.zoom*f,1,3.2);}

/* ---------- 对外 API ---------- */
function getView(){return {rot:view.rot,tilt:view.alt,zoom:view.zoom,thk:thkMul,relief:reliefMul,px:pan.x,py:pan.y};}
window.CN3D={
  init:function(canvas,h){
    cv=canvas;hooks=h||{};ctx=cv.getContext('2d');
    resize();window.addEventListener('resize',resize);
    new ResizeObserver(resize).observe(cv);
    cv.addEventListener('pointerdown',pointerDown);
    cv.addEventListener('pointermove',pointerMove);
    cv.addEventListener('pointerup',pointerUp);
    cv.addEventListener('pointercancel',function(){drag=null;spin.rot=0;spin.alt=0;});
    cv.addEventListener('contextmenu',function(e){e.preventDefault();});
    cv.addEventListener('pointerleave',function(){if(!drag){hover=null;cv.classList.remove('hovering');hooks.onHover&&hooks.onHover(null,0,0);}});
    cv.addEventListener('wheel',function(e){
      e.preventDefault();
      var r=cv.getBoundingClientRect();
      var wp=worldAt(e.clientX-r.left,e.clientY-r.top,st,0);
      var old=Scur;
      wheel(e.deltaY<0?1.12:1/1.12);
      /* 对准引脚缩放：光标下的那块地不动 */
      if(wp){
        var S=scale();
        if(old&&Math.abs(S-old)>1e-6){pan.x*=S/old;pan.y*=S/old;}
        anchorTo(wp,e.clientX-r.left,e.clientY-r.top,S);
        clampPan();
      }
      hooks.onInteract&&hooks.onInteract();
    },{passive:false});
    /* 边界、高程、影像同时请求；高程完成解码（或明确失败）后才构建首屏。 */
    var pending=3,initialFeatures=null;
    function initialReady(){
      if(--pending)return;
      if(!initialFeatures||!initialFeatures.length){hooks.onFail&&hooks.onFail();return;}
      stack=[{a:100000,n:'中国',l:'country',f:initialFeatures}];
      rebuild();
      hooks.onReady&&hooks.onReady(stats());
      if(!running){running=true;lastT=performance.now();raf=requestAnimationFrame(frame);}
    }
    elevDecode(initialReady);
    earthLoad(initialReady);
    ensureChunk(100000,function(f){initialFeatures=f;initialReady();});
  },
  back:back,
  promote:function(){promote();},
  settle:settle,
  clearSel:function(){settle();},
  hasSel:function(){return !!ps;},
  selName:function(){return ps?ps.regions[0].n:null;},
  stack:function(){return stack.slice();},
  level:function(){return stack.length?stack[stack.length-1].l:'country';},
  region:function(){return stack.length?stack[stack.length-1]:null;},
  gotoPath:gotoPath,
  getView:getView,
  setView:function(v){
    if(v.rot!=null){view.rot=viewT.rot=clamp(v.rot,-ROT_LIM,ROT_LIM);}
    if(v.tilt!=null){view.alt=viewT.alt=clamp(v.tilt,ALT_MIN,ALT_MAX);}
    if(v.zoom!=null)view.zoom=clamp(v.zoom,1,3.2);
    spin.rot=0;spin.alt=0;
  },
  nudge:function(dr,da){viewT.rot=clamp(viewT.rot+dr,-ROT_LIM,ROT_LIM);viewT.alt=clamp(viewT.alt+da,ALT_MIN,ALT_MAX);},
  wheel:wheel,
  setThk:function(v){thkMul=v;},
  setRelief:function(){/* 起伏按真实高程固定换算，不再接受手动倍率 */},
  setFlags:function(f){for(var k in f)flags[k]=f[k];lastSig='';},
  setForestBelt:function(id){
    var belt=(window.FOREST_BELTS||[]).find(function(b){return b.id===id;});
    forestFocus=belt?new Set(belt.provinces.map(function(p){return p[0];})):null;
    lastSig='';
  },
  setCities:function(on){
    cityWant=!!on;
    if(!cityWant){flags.cities=false;lastSig='';return;}
    if(flags.cities){lastSig='';return;}
    cityLoad(on);
  },
  citiesState:function(){return {on:!!flags.cities,want:cityWant,done:cityDone,total:cityTotal};},
  flags:function(){return flags;},
  resetView:function(){view.rot=0;view.alt=41*Math.PI/180;view.zoom=1;pan.x=0;pan.y=0;Scur=null;viewT.rot=0;viewT.alt=view.alt;spin.rot=0;spin.alt=0;},
  panBy:function(dx,dy){pan.x+=dx;pan.y+=dy;clampPan();},
  setDist:function(list){distSet=list&&list.length?list.slice():null;},
  keyEnter:function(){
    if(ps){if(ps.regions[0].l==='district')hooks.onLeaf&&hooks.onLeaf(ps.regions[0]);else promote(ps.regions[0]);}
    else if(hover){lift(hover);drillSoon(hover);}
    else if(st&&st.regions.length){lift(st.regions[0]);drillSoon(st.regions[0]);}
  },
  stats:stats,
  /* 读某屏幕坐标的地面信息：经纬度与真实海拔（不依赖命中哪个多边形） */
  probe:function(x,y){
    if(!st)return null;
    var wp=worldAt(x,y,st,0);
    if(!wp)return null;
    var lo=st.lon0+wp[0]/st.cosL, la=st.lat0-wp[1];
    var px=Math.round((wp[0]-st.minX)/(st.maxX-st.minX)*st.faceW);
    var py=Math.round((wp[1]-st.minY)/(st.maxY-st.minY)*st.faceH);
    var inside=false;
    try{
      inside=st.mask.getContext('2d').getImageData(clamp(px,0,st.faceW-1),clamp(py,0,st.faceH-1),1,1).data[3]>40;
    }catch(e){}
    var e=demAt(lo,la);
    if(e==null)e=elevAtS(lo,la);
    return {lon:lo,lat:la,elev:Math.max(0,e),land:inside};
  },
  regions:function(){
    if(!st)return [];
    return st.regions.map(function(r){
      return {a:String(r.a),n:r.n,l:r.l,c:[r.c[0],r.c[1]],span:r.span};
    });
  },
  liftCode:function(a){
    if(!st)return false;
    var rg=null;
    st.regions.forEach(function(r){if(String(r.a)===String(a))rg=r;});
    if(!rg)return false;
    lift(rg);
    return true;
  },
  drillPending:function(){return !!drillTimer;},
  resize:resize,
  exportPNG:function(){return cv.toDataURL('image/png');},
  sampleElev:elevAt
};
function stats(){
  return {maxE:st?Math.round(st.maxE):0,count:st?st.regions.length:0,level:stack.length?stack[stack.length-1].l:'country',
    spanX:st?+st.spanX.toFixed(2):0,spanY:st?+st.spanY.toFixed(2):0,faceW:st?st.faceW:0,faceH:st?st.faceH:0,
    vw:vw,vh:vh,S:+scale().toFixed(2),earth:earthReady,elev:!!eData};
}
})();




















