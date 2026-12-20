"use strict";
// Semua titik diurutkan searah jarum jam mulai dari kiri atas.
function validQuad(points) {
  if (points.length !== 4) return false;
  let twiceArea = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    const turn = (b.x-a.x)*(c.y-b.y) - (b.y-a.y)*(c.x-b.x);
    if (turn < 0.0002) return false;
    twiceArea += a.x*b.y - b.x*a.y;
  }
  return twiceArea > 0.012;
}
// Selesaikan delapan koefisien homografi dengan eliminasi Gauss berpivot.
// (u,v) adalah koordinat hasil. (x,y) adalah koordinat pada foto sumber.
function inverseMap(points) {
  const square = [[0,0],[1,0],[1,1],[0,1]];
  const rows = [];
  square.forEach(([u,v],i) => {
    const {x,y} = points[i];
    rows.push([u,v,1,0,0,0,-x*u,-x*v,x], [0,0,0,u,v,1,-y*u,-y*v,y]);
  });
  for (let k=0; k<8; k++) {
    let best=k;
    for (let j=k+1; j<8; j++) if (Math.abs(rows[j][k]) > Math.abs(rows[best][k])) best=j;
    [rows[k],rows[best]]=[rows[best],rows[k]];
    const pivot=rows[k][k];
    if (Math.abs(pivot)<1e-10) throw new Error("Sudut terlalu berdekatan.");
    for (let c=k;c<9;c++) rows[k][c]/=pivot;
    for(let r=0;r<8;r++) {
      if(r===k) continue;
      const factor=rows[r][k];
      for(let c=k;c<9;c++) rows[r][c]-=factor*rows[k][c];
    }
  }
  return rows.map(row=>row[8]);
}
function warp(image, points, width, height) {
  const h=inverseMap(points);
  const source=image.data, sw=image.width, sh=image.height;
  const result=new ImageData(width,height), out=result.data;
  for(let row=0;row<height;row++){
    const v=row/(height-1);
    for(let col=0;col<width;col++){
      const u=col/(width-1), divisor=h[6]*u+h[7]*v+1;
      const x=Math.max(0,Math.min(sw-1,(h[0]*u+h[1]*v+h[2])/divisor*(sw-1)));
      const y=Math.max(0,Math.min(sh-1,(h[3]*u+h[4]*v+h[5])/divisor*(sh-1)));
      const left=Math.floor(x),top=Math.floor(y),fx=x-left,fy=y-top;
      const a=4*(top*sw+left),b=4*(top*sw+Math.min(sw-1,left+1));
      const c=4*(Math.min(sh-1,top+1)*sw+left),d=c+b-a;
      const dest=4*(row*width+col);
      for(let ch=0;ch<3;ch++){
        out[dest+ch]=Math.round((1-fy)*((1-fx)*source[a+ch]+fx*source[b+ch])+fy*((1-fx)*source[c+ch]+fx*source[d+ch]));
      }
      out[dest+3]=255;
    }
  }
  return result;
}
// PDF satu halaman: masukkan byte JPEG ke XObject dan hitung offset xref dalam byte.
function imagePDF(bytes, pixelsW, pixelsH, widthMM, heightMM) {
  const w=(widthMM*72/25.4).toFixed(4), h=(heightMM*72/25.4).toFixed(4);
  const encoder=new TextEncoder(),blocks=[],offsets=[0];
  let size=0;
  function put(value){const data=typeof value==="string"?encoder.encode(value):value;blocks.push(data);size+=data.byteLength;}
  function obj(id,parts){offsets[id]=size;put(id+" 0 obj\n");parts.forEach(put);put("\nendobj\n");}
  put("%PDF-1.4\n");
  obj(1,["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2,["<< /Type /Pages /Count 1 /Kids [3 0 R] >>"]);
  obj(3,["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>"]);
  obj(4,["<< /Type /XObject /Subtype /Image /Width "+pixelsW+" /Height "+pixelsH+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+bytes.length+" >>\nstream\n",bytes,"\nendstream"]);
  const draw="q\n"+w+" 0 0 "+h+" 0 0 cm\n/Scan Do\nQ\n";
  obj(5,["<< /Length "+draw.length+" >>\nstream\n"+draw+"endstream"]);
  const start=size;
  put("xref\n0 6\n0000000000 65535 f \n");
  offsets.slice(1).forEach(x=>put(String(x).padStart(10,"0")+" 00000 n \n"));
  put("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
  return new Blob(blocks,{type:"application/pdf"});
}
// Rasio lebar/tinggi kertas asli dari empat sudut (Zhang & He, 2007).
// Sudut dalam piksel, urutan kiri atas, kanan atas, kanan bawah, kiri bawah.
// Panjang fokus diperkirakan dari dua titik hilang; bila tidak dapat ditentukan
// (misalnya hanya satu pasang sisi yang miring), dipakai fokus kamera HP yang umum.
function estimateAspect(corners, imageWidth, imageHeight){
  const cx=imageWidth/2,cy=imageHeight/2,longest=Math.max(imageWidth,imageHeight);
  const [m1,m2,m4,m3]=corners.map(p=>[p.x-cx,p.y-cy,1]);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const k2=dot(cross(m1,m4),m3)/dot(cross(m2,m4),m3);
  const k3=dot(cross(m1,m4),m2)/dot(cross(m3,m4),m2);
  if(!Number.isFinite(k2)||!Number.isFinite(k3))return null;
  const n2=m2.map((v,i)=>k2*v-m1[i]),n3=m3.map((v,i)=>k3*v-m1[i]);
  let f2=-(n2[0]*n3[0]+n2[1]*n3[1])/(n2[2]*n3[2]);
  const f=Math.sqrt(f2);
  if(!(f>=.3*longest&&f<=4*longest))f2=(.75*longest)**2;
  const ratio=Math.sqrt((n2[0]**2+n2[1]**2+f2*n2[2]**2)/(n3[0]**2+n3[1]**2+f2*n3[2]**2));
  return Number.isFinite(ratio)&&ratio>.05&&ratio<20?ratio:null;
}
