"use strict";
// Ambil sampel kecil untuk analisis. Fotografi dan ekspor tetap memakai citra penuh.
const detectionCanvas=document.createElement("canvas");
const detectionContext=detectionCanvas.getContext("2d",{willReadFrequently:true});
function findDocument(image){
  const w=image.videoWidth||image.naturalWidth||image.width;
  const h=image.videoHeight||image.naturalHeight||image.height;
  if(!w||!h)return null;
  const scale=Math.min(1,224/Math.max(w,h));
  detectionCanvas.width=Math.max(2,Math.round(w*scale));
  detectionCanvas.height=Math.max(2,Math.round(h*scale));
  detectionContext.drawImage(image,0,0,detectionCanvas.width,detectionCanvas.height);
  return detectQuad(detectionContext.getImageData(0,0,detectionCanvas.width,detectionCanvas.height));
}
function hullOf(points){
  points.sort((a,b)=>a.x-b.x||a.y-b.y);
  function half(seq){
    const chain=[];
    for(const p of seq){
      while(chain.length>=2){
        const a=chain[chain.length-2],b=chain[chain.length-1];
        if((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>0)break;
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop();return chain;
  }
  return half(points).concat(half(points.reverse()));
}
function toFour(hull){
  while(hull.length>4){
    let least=Infinity,remove=0;
    for(let i=0;i<hull.length;i++){
      const a=hull[(i+hull.length-1)%hull.length],b=hull[i],c=hull[(i+1)%hull.length];
      const loss=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
      if(loss<least){least=loss;remove=i;}
    }
    hull.splice(remove,1);
  }
  return hull;
}
function otsuLevel(hist,n){
  let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
  let count=0,left=0,best=0,level=127;
  for(let i=0;i<255;i++){
    count+=hist[i];left+=i*hist[i];
    if(!count||count===n)continue;
    const diff=left/count-(sum-left)/(n-count);
    const separation=count*(n-count)*diff*diff;
    if(separation>best){level=i;best=separation;}
  }
  return level;
}
function detectQuad(image){
  const {width:w,height:h,data}=image,n=w*h;
  if(w<12||h<12)return null;
  const gray=new Uint8Array(n),hist=new Uint32Array(256),edge=new Uint16Array(n);
  let min=255,max=0;
  for(let i=0;i<n;i++){
    const k=i*4,v=(data[k]*77+data[k+1]*150+data[k+2]*29)>>8;
    gray[i]=v;hist[v]++;min=Math.min(min,v);max=Math.max(max,v);
  }
  if(max-min<24)return null;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x;
    const dx=(gray[i-w+1]+2*gray[i+1]+gray[i+w+1])-(gray[i-w-1]+2*gray[i-1]+gray[i+w-1]);
    const dy=(gray[i+w-1]+2*gray[i+w]+gray[i+w+1])-(gray[i-w-1]+2*gray[i-w]+gray[i-w+1]);
    edge[i]=(Math.abs(dx)+Math.abs(dy))>>2;
  }
  const threshold=otsuLevel(hist,n),queue=new Int32Array(n);
  let best=null,bestScore=0;
  function candidate(boundary){
    const hull=hullOf(boundary);
    if(hull.length<4)return;
    const quad=toFour(hull);
    let area=0,edgeSupport=0,contrast=0;
    const sample=(arr,x,y)=>arr[Math.max(0,Math.min(h-1,Math.round(y)))*w+Math.max(0,Math.min(w-1,Math.round(x)))];
    for(let k=0;k<4;k++){
      const a=quad[k],b=quad[(k+1)%4],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      if(len<Math.min(w,h)*.095)return;
      area+=a.x*b.y-b.x*a.y;
      const nx=-dy/len,ny=dx/len;
      let hits=0,gap=0;
      for(let j=1;j<=18;j++){
        const x=a.x+dx*j/19,y=a.y+dy*j/19;
        let peak=0;
        for(let t=-3;t<=3;t++)peak=Math.max(peak,sample(edge,x+nx*t,y+ny*t));
        if(peak>=15)hits++;
        gap+=Math.abs(sample(gray,x+nx*4,y+ny*4)-sample(gray,x-nx*4,y-ny*4));
      }
      if(hits<8)return;
      edgeSupport+=hits/18;contrast+=gap/18;
    }
    area/=2*n;
    if(area<.075||area>.97||edgeSupport/4<.69||contrast/4<13)return;
    const score=Math.sqrt(area)*(edgeSupport/4)*Math.min(1,contrast/120);
    if(score<=bestScore)return;
    const normalized=quad.map(p=>({x:p.x/(w-1),y:p.y/(h-1)}));
    const start=normalized.reduce((best,p,i)=>p.x+p.y<normalized[best].x+normalized[best].y?i:best,0);
    const ordered=normalized.slice(start).concat(normalized.slice(0,start));
    if(validQuad(ordered)){best=ordered;bestScore=score;}
  }
  function components(mask){
    for(let seed=0;seed<n;seed++){
      if(mask[seed]!==1)continue;
      let head=0,tail=1;queue[0]=seed;mask[seed]=0;
      const boundary=[];let xmin=w,xmax=0,ymin=h,ymax=0;
      while(head<tail){
        const i=queue[head++],x=i%w,y=(i/w)|0;
        if(x<xmin)xmin=x;if(x>xmax)xmax=x;if(y<ymin)ymin=y;if(y>ymax)ymax=y;
        let neighbors=0;
        for(const j of [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1]){
          if(j<0||mask[j]===2)continue;
          neighbors++;
          if(mask[j]===1){queue[tail++]=j;mask[j]=0;}
        }
        if(neighbors<4)boundary.push({x,y});
      }
      if(tail>25&&boundary.length>=8&&(xmax-xmin)*(ymax-ymin)>.075*n)candidate(boundary);
    }
  }
  // Status mask: 1 anggota baru, 0 sudah dikunjungi, 2 latar.
  const bright=new Uint8Array(n),dark=new Uint8Array(n),edges=new Uint8Array(n);
  for(let i=0;i<n;i++){
    bright[i]=gray[i]>threshold?1:2;dark[i]=bright[i]===1?2:1;
    edges[i]=edge[i]>24?1:2;
  }
  components(bright);components(dark);components(edges);return best;
}
// Penyempurnaan sudut pada resolusi penuh. Deteksi kasar berjalan pada 224 piksel,
// sehingga sudutnya bisa meleset beberapa puluh piksel pada foto asli.
// Untuk setiap sisi, cari tepi kertas di sepanjang garis normal (kontras terbesar antara
// sisi dalam dan luar), cocokkan garis lurus dengan kuadrat terkecil, lalu potongkan
// garis-garis yang bertetangga untuk mendapatkan sudut baru.
function refineQuad(image, quad){
  const {width:w,height:h,data}=image;
  if(!quad||w<16||h<16)return quad;
  const lum=(x,y)=>{
    x=Math.max(0,Math.min(w-1.001,x));y=Math.max(0,Math.min(h-1.001,y));
    const x0=x|0,y0=y|0,fx=x-x0,fy=y-y0,k=4*(y0*w+x0),r=4*w;
    const v=i=>77*data[i]+150*data[i+1]+29*data[i+2];
    return ((1-fy)*((1-fx)*v(k)+fx*v(k+4))+fy*((1-fx)*v(k+r)+fx*v(k+r+4)))/256;
  };
  const P=quad.map(p=>({x:p.x*(w-1),y:p.y*(h-1)}));
  const cx=P.reduce((s,p)=>s+p.x,0)/4,cy=P.reduce((s,p)=>s+p.y,0)/4;
  const R=Math.max(6,Math.round(Math.max(w,h)*.035)),m=Math.max(4,Math.round(R/8)),S=48,lines=[];
  for(let k=0;k<4;k++){
    const a=P[k],b=P[(k+1)%4],len=Math.hypot(b.x-a.x,b.y-a.y);
    if(len<4*R)return quad;
    const tx=(b.x-a.x)/len,ty=(b.y-a.y)/len;
    let nx=-ty,ny=tx;
    if(nx*((a.x+b.x)/2-cx)+ny*((a.y+b.y)/2-cy)<0){nx=-nx;ny=-ny;}
    const found=[];
    for(let j=0;j<S;j++){
      const t=.12+.76*j/(S-1),px=a.x+(b.x-a.x)*t,py=a.y+(b.y-a.y)*t;
      const profile=[];
      for(let d=-R-m;d<=R+m;d++){
        let v=0;for(const s of [-2,0,2])v+=lum(px+nx*d+tx*s,py+ny*d+ty*s);
        profile.push(v/3);
      }
      // Kontras rata-rata jendela dalam (menuju pusat) dan luar. Jendela lebar meredam
      // garis tipis seperti bingkai tabel atau tulisan di dekat tepi kertas.
      const scores=[];let peak=0;
      for(let d=-R;d<=R;d++){
        const i=d+R+m;let inner=0,outer=0;
        for(let s=1;s<=m;s++){inner+=profile[i-s];outer+=profile[i+s];}
        const score=Math.abs(inner-outer)/m;scores.push(score);if(score>peak)peak=score;
      }
      // Tepi kertas adalah transisi kuat yang paling luar; di luarnya hanya latar.
      let best=0,bestD=0;
      for(let d=R;d>=-R;d--){
        const sc=scores[d+R];
        if(sc>=.6*peak&&sc>=(scores[d+R-1]??0)&&sc>=(scores[d+R+1]??0)){best=sc;bestD=d;break;}
      }
      if(best>=10)found.push({x:px+nx*bestD,y:py+ny*bestD});
    }
    if(found.length<S*.4)return quad;
    // Pencocokan tahan pencilan (mirip RANSAC deterministik): uji garis melalui pasangan titik,
    // ambil yang paling banyak didukung, lalu cocokkan ulang dengan kuadrat terkecil.
    const near=(line,tol)=>found.filter(p=>Math.abs((p.x-line.x)*line.nx+(p.y-line.y)*line.ny)<=tol);
    let kept=[];
    for(let i=0;i<found.length;i++)for(const j of [i+(found.length>>1),i+(found.length>>2),i+3]){
      if(j>=found.length)continue;
      const support=near(fitLine([found[i],found[j]]),2.5);
      if(support.length>kept.length)kept=support;
    }
    if(kept.length<S*.35)return quad;
    let line=fitLine(kept);
    kept=near(line,2);
    if(kept.length<S*.35)return quad;
    line=fitLine(kept);
    lines.push(line);
  }
  const refined=[];
  for(let k=0;k<4;k++){
    const A=lines[(k+3)%4],B=lines[k];
    // Titik potong garis A (melalui A.x,A.y dengan normal A.nx,A.ny) dan B.
    const det=A.nx*B.ny-A.ny*B.nx;
    if(Math.abs(det)<1e-6)return quad;
    const ca=A.nx*A.x+A.ny*A.y,cb=B.nx*B.x+B.ny*B.y;
    const x=(ca*B.ny-cb*A.ny)/det,y=(A.nx*cb-B.nx*ca)/det;
    if(Math.hypot(x-P[k].x,y-P[k].y)>1.6*R)return quad;
    refined.push({x:Math.max(0,Math.min(1,x/(w-1))),y:Math.max(0,Math.min(1,y/(h-1)))});
  }
  return validQuad(refined)?refined:quad;
}
// Garis kuadrat terkecil total: arah utama sebaran titik (analisis komponen utama).
function fitLine(pts){
  const n=pts.length,mx=pts.reduce((s,p)=>s+p.x,0)/n,my=pts.reduce((s,p)=>s+p.y,0)/n;
  let sxx=0,sxy=0,syy=0;
  for(const p of pts){const dx=p.x-mx,dy=p.y-my;sxx+=dx*dx;sxy+=dx*dy;syy+=dy*dy;}
  const angle=.5*Math.atan2(2*sxy,sxx-syy);
  return {x:mx,y:my,nx:-Math.sin(angle),ny:Math.cos(angle)};
}
