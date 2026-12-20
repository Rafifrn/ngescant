"use strict";
const $=id=>document.getElementById(id);
const src=$("src"),dst=$("dst"),ctx=src.getContext("2d",{willReadFrequently:true});
let points=[],initial=[],fileStem="lembar",generation=0,ready=false,stream=null,cameraSession=0,flashOn=false;
let noticeTimer,zoomUrl,renderToken=0;
const handles=[],corners=["kiri atas","kanan atas","kanan bawah","kiri bawah"];
const standard=[{x:.10,y:.09},{x:.90,y:.09},{x:.90,y:.91},{x:.10,y:.91}];
const clone=pts=>pts.map(p=>({...p}));
function alertUser(message){
  $("notice").textContent=message;$("notice").hidden=false;
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$("notice").hidden=true,6000);
}
function invalidate(message){
  $("openExport").hidden=true;
  renderToken++;ready=false;dst.hidden=true;$("empty").hidden=false;
  $("empty").textContent=message;$("status").textContent=message;
  for(const id of ["png","pdf","zoom"]) $(id).disabled=true;
}
const editor=createCornerEditor(src,$("frame"),$("inputStage"),$("lens"));
const cameraGuide=createCameraGuide($("video"),$("camOverlay"),$("detectStatus"));
function paint(){
  const has=points.length===4;
  $("frame").hidden=!has;$("placeholder").hidden=has;
  $("polygon").setAttribute("points",points.map(p=>p.x+","+p.y).join(" "));
  $("polygon").style.stroke=validQuad(points)?"":"#ff8a78";
  if(has)handles.forEach((el,i)=>{el.style.left=(points[i].x*100)+"%";el.style.top=(points[i].y*100)+"%";});
  syncPaper();
}
// Pesan status setelah titik berubah. Titik 1 yang tidak di kiri atas membuat hasil terputar,
// yang memang diinginkan bila dokumen difoto terbalik, jadi cukup diberi peringatan.
function orderHint(){
  if(!validQuad(points))return "Periksa urutan sudut. Garis harus membentuk empat sisi tanpa bersilangan.";
  const first=points.reduce((best,p,i)=>p.x+p.y<points[best].x+points[best].y?i:best,0);
  return first===0?"Sudut berubah. Tekan Luruskan dokumen.":"Titik 1 tidak berada di kiri atas, jadi hasil akan terputar. Abaikan bila dokumen memang terbalik.";
}
function moved(index,x,y){
  points[index]={x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))};paint();
  invalidate(orderHint());
}
// Bila titik saling bersilangan setelah diseret, urutkan ulang searah jarum jam
// mengelilingi titik pusat. Titik 1 tetap menjadi titik awal agar arah dokumen tidak berubah.
function tidyOrder(){
  if(points.length!==4||validQuad(points))return;
  const cx=points.reduce((s,p)=>s+p.x,0)/4,cy=points.reduce((s,p)=>s+p.y,0)/4;
  const angle=i=>Math.atan2(points[i].y-cy,points[i].x-cx);
  const sorted=[0,1,2,3].sort((a,b)=>angle(a)-angle(b));
  const start=sorted.indexOf(0),next=sorted.slice(start).concat(sorted.slice(0,start)).map(i=>({...points[i]}));
  if(!validQuad(next))return;
  points=next;paint();
  invalidate("Urutan titik dirapikan otomatis. "+(orderHint().startsWith("Titik 1")?orderHint():"Tekan Luruskan dokumen."));
}
corners.forEach((name,index)=>{
  const el=document.createElement("button");el.className="handle";el.innerHTML="<span>"+(index+1)+"</span>";
  el.setAttribute("aria-label","Geser sudut "+(index+1)+", "+name);
  let dragPointer=null,dx=0,dy=0;
  el.onpointerdown=e=>{
    if(!points.length||dragPointer!==null||e.button!==0)return;
    const r=src.getBoundingClientRect();
    dx=points[index].x-(e.clientX-r.left)/r.width;
    dy=points[index].y-(e.clientY-r.top)/r.height;
    dragPointer=e.pointerId;el.setPointerCapture(e.pointerId);editor.magnify(points[index]);
  };
  el.onpointermove=e=>{
    if(e.pointerId!==dragPointer)return;const r=src.getBoundingClientRect();
    moved(index,dx+(e.clientX-r.left)/r.width,dy+(e.clientY-r.top)/r.height);editor.magnify(points[index]);
  };
  el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{if(e.pointerId===dragPointer){dragPointer=null;editor.hideLens();tidyOrder();}};
  el.onkeydown=e=>{
    const step=e.shiftKey?.01:.001;
    const offsets={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    if(!offsets[e.key]||!points.length)return;e.preventDefault();
    const [x,y]=offsets[e.key];moved(index,points[index].x+x,points[index].y+y);editor.magnify(points[index]);
  };
  el.onblur=editor.hideLens;
  handles.push(el);$("handles").append(el);
});
// Ukuran hasil mengikuti kotak empat titik: rasio lebar/tinggi diperkirakan dari geometri
// proyeksi (Zhang & He), luasnya setara dengan luas kotak pada foto. Orientasi Vertikal atau
// Horizontal memutar hasil 90° bila bentuk kotak berlawanan.
let renderedPage=null;
const mmText=new Intl.NumberFormat("id-ID",{maximumFractionDigits:1});
function paperSize(){
  if(!validQuad(points))return null;
  const px=points.map(p=>({x:p.x*(src.width-1),y:p.y*(src.height-1)}));
  const edge=(a,b)=>Math.hypot(px[a].x-px[b].x,px[a].y-px[b].y);
  const across=(edge(0,1)+edge(2,3))/2,down=(edge(1,2)+edge(3,0))/2;
  const ratio=estimateAspect(px,src.width,src.height)||across/down;
  const side=Math.sqrt(across*down);
  let width=side*Math.sqrt(ratio),height=side/Math.sqrt(ratio);
  const shrink=Math.min(1,2600/Math.max(width,height));
  width=Math.max(2,Math.round(width*shrink));height=Math.max(2,Math.round(height*shrink));
  const want=$("orient").value,rotate=(want==="p"&&width>height)||(want==="l"&&height>width);
  if(rotate)[width,height]=[height,width];
  // Skala cetak PDF 150 ppi, karena jarak kamera ke kertas tidak diketahui.
  return {pixelsW:width,pixelsH:height,width:width*25.4/150,height:height*25.4/150,rotate,
    label:width>=height?"Horizontal":"Vertikal"};
}
function syncPaper(){
  $("scan").disabled=!paperSize();
}
// Web Worker: proses berat berjalan di latar sehingga antarmuka tetap responsif di HP.
// Kode worker dirakit dari fungsi engine.js yang sama, jadi algoritmanya tidak disalin dua kali.
// Bila worker tidak tersedia, proses otomatis berjalan di thread utama.
let worker=null,jobCount=0;
const pendingJobs=new Map();
function failWorker(){
  if(worker)worker.terminate();
  worker=null;
  for(const job of pendingJobs.values())job.reject(Object.assign(new Error("Worker berhenti."),{retry:true}));
  pendingJobs.clear();
}
try{
  const source=[inverseMap,warp].map(String).join("\n")+
    "\nself.onmessage=e=>{const d=e.data;try{"+
    "const out=warp(new ImageData(new Uint8ClampedArray(d.buffer),d.sw,d.sh),d.points,d.width,d.height);"+
    "self.postMessage({id:d.id,buffer:out.data.buffer},[out.data.buffer]);"+
    "}catch(err){self.postMessage({id:d.id,error:err.message});}};";
  worker=new Worker(URL.createObjectURL(new Blob([source],{type:"text/javascript"})));
  worker.onmessage=e=>{
    const job=pendingJobs.get(e.data.id);if(!job)return;pendingJobs.delete(e.data.id);
    if(e.data.error)job.reject(new Error(e.data.error));else job.resolve(e.data.buffer);
  };
  worker.onerror=e=>{e.preventDefault();failWorker();};
}catch(e){worker=null;}
const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
async function renderJob(quad,width,height){
  if(worker){
    const image=ctx.getImageData(0,0,src.width,src.height);
    try{
      const buffer=await new Promise((resolve,reject)=>{
        const id=++jobCount;pendingJobs.set(id,{resolve,reject});
        worker.postMessage({id,buffer:image.data.buffer,sw:image.width,sh:image.height,points:quad,width,height},[image.data.buffer]);
      });
      return new ImageData(new Uint8ClampedArray(buffer),width,height);
    }catch(err){if(!err.retry)throw err;}
  }
  await nextPaint();
  return warp(ctx.getImageData(0,0,src.width,src.height),quad,width,height);
}
async function process(){
  const page=paperSize();
  if(!page)return;
  invalidate("Meluruskan dokumen…");
  const token=++renderToken;
  const width=page.pixelsW,height=page.pixelsH;
  // Memulai dari titik 4 (kiri bawah) memutar hasil 90° searah jarum jam.
  const quad=page.rotate?[points[3],points[0],points[1],points[2]]:points;
  try{
    const output=await renderJob(clone(quad),width,height);
    if(token!==renderToken)return;
    dst.width=width;dst.height=height;dst.getContext("2d").putImageData(output,0,0);
    renderedPage=page;ready=true;dst.hidden=false;$("empty").hidden=true;
    $("resultName").textContent=page.label+" · "+width+" × "+height+" piksel";
    $("status").textContent="Siap diunduh · PDF "+mmText.format(page.width)+" × "+mmText.format(page.height)+" mm (150 ppi)";
    ["png","pdf","zoom"].forEach(id=>$(id).disabled=false);
  }catch(err){
    if(token!==renderToken)return;
    invalidate("Belum berhasil. Periksa posisi empat sudut.");alertUser(err.message);
  }
}
function adopt(image,name){
  const w=image.naturalWidth||image.videoWidth,h=image.naturalHeight||image.videoHeight;
  if(!w||!h)throw new Error("Foto belum dapat dibaca.");
  const scale=Math.min(1,2400/Math.max(w,h));
  src.width=Math.max(1,Math.round(w*scale));src.height=Math.max(1,Math.round(h*scale));
  ctx.fillStyle="#fff";ctx.fillRect(0,0,src.width,src.height);ctx.drawImage(image,0,0,src.width,src.height);
  fileStem=name.replace(/\.[^.]+$/,"").replace(/[^\p{L}\p{N}_-]+/gu,"-").slice(0,60)||"dokumen";
  // Deteksi kasar pada 224 piksel, lalu sempurnakan sudut pada resolusi penuh.
  const rough=findDocument(src);
  const detected=rough&&refineQuad(ctx.getImageData(0,0,src.width,src.height),rough);
  initial=clone(detected||standard);points=clone(initial);
  $("srcSize").textContent=src.width+" × "+src.height;
  invalidate(detected?"Sudut kertas terdeteksi otomatis. Periksa titiknya, lalu tekan Luruskan dokumen.":"Tepi kertas tidak terdeteksi otomatis. Geser keempat titik ke sudut kertas secara manual.");
  paint();editor.reset();
  if(!detected)alertUser("Tepi kertas tidak terdeteksi. Atur empat sudut secara manual.");
}
async function loadInput(url,name){
  const version=++generation;
  const im=new Image();im.src=url;
  try{await im.decode();if(version===generation)adopt(im,name);}
  catch(e){if(version===generation)alertUser("Gagal membaca gambar. Coba JPG, PNG, atau WebP.");}
}
async function fromFile(e){
  const f=e.target.files[0];if(!f)return;e.target.value="";
  if(f.size>45*1024*1024){alertUser("Gunakan foto di bawah 45 MB.");return;}
  const u=URL.createObjectURL(f);
  try{await loadInput(u,f.name);}finally{URL.revokeObjectURL(u);}
}
$("file").onchange=$("native").onchange=fromFile;
$("upload").onclick=()=>$("file").click();
$("reset").onclick=()=>{if(!initial.length)return;points=clone(initial);paint();invalidate("Titik dikembalikan. Tekan Luruskan dokumen.");};
$("scan").onclick=process;
function formatChanged(){
  invalidate("Orientasi berubah. Meluruskan ulang…");
  syncPaper();
  if(!$("scan").disabled)process();
}
$("orient").onchange=formatChanged;
const blobFromCanvas=(canvas,type,quality)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Ekspor gagal. Silakan ulangi.")),type,quality));
function save(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement("a");
  const fallback=$("openExport"),previous=fallback.getAttribute("href");
  fallback.href=url;fallback.textContent="Buka "+name.split(".").pop().toUpperCase()+" di tab baru";fallback.hidden=false;
  if(previous)setTimeout(()=>URL.revokeObjectURL(previous),60000);
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
}
async function exportResult(format){
  if(!ready)return;const name=fileStem+"-pindai",width=dst.width,height=dst.height,page=renderedPage;
  try{
    if(format==="png"){save(await blobFromCanvas(dst,"image/png"),name+".png");return;}
    const jpeg=await blobFromCanvas(dst,"image/jpeg",.94);
    save(imagePDF(new Uint8Array(await jpeg.arrayBuffer()),width,height,page.width,page.height),name+".pdf");
  }catch(e){alertUser(e.message);}
}
$("png").onclick=()=>exportResult("png");$("pdf").onclick=()=>exportResult("pdf");
$("zoom").onclick=async()=>{
  if(!ready)return;
  try{const blob=await blobFromCanvas(dst,"image/png");zoomUrl=URL.createObjectURL(blob);
    $("zoomimg").src=zoomUrl;$("zoomimg").classList.remove("full");$("zoomdlg").showModal();}
  catch(e){alertUser("Pratinjau gagal dibuka.");}
};
$("zoomimg").onclick=()=>$("zoomimg").classList.toggle("full");
$("closeZoom").onclick=()=>$("zoomdlg").close();
$("zoomdlg").onclose=()=>{URL.revokeObjectURL(zoomUrl);$("zoomimg").removeAttribute("src");};
function stopCamera(){
  cameraSession++;cameraGuide.stop();
  if(stream)stream.getTracks().forEach(t=>t.stop());
  stream=null;$("video").srcObject=null;flashOn=false;
  $("flash").textContent="Flash mati";$("flash").setAttribute("aria-pressed","false");
  $("flash").disabled=true;$("snap").disabled=true;
}
async function startCamera(){
  stopCamera();const session=cameraSession;$("camdlg").showModal();$("camMsg").textContent="Menunggu izin kamera…";
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error();
    const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1440}}});
    if(session!==cameraSession){media.getTracks().forEach(t=>t.stop());return;}
    stream=media;$("video").srcObject=media;await $("video").play();
    if(session!==cameraSession)return;
    cameraGuide.start();
    const torch=media.getVideoTracks()[0].getCapabilities?.().torch;
    const supported=torch===true||(Array.isArray(torch)&&torch.includes(true));
    $("flash").disabled=!supported;$("snap").disabled=false;
    $("camMsg").textContent=supported?"Flash menyalakan lampu kamera selama membidik.":"Kamera siap. Perangkat atau browser ini tidak menawarkan kontrol flash.";
  }catch(err){
    if(session!==cameraSession)return;
    stopCamera();$("camMsg").textContent="Kamera belum dapat dibuka. Periksa izin kamera, gunakan Kamera perangkat di HP, atau unggah foto.";
  }
}
$("camera").onclick=startCamera;
$("closeCam").onclick=()=>$("camdlg").close();$("camdlg").onclose=stopCamera;
$("flash").onclick=async()=>{
  if(!stream)return;
  const session=cameraSession,track=stream.getVideoTracks()[0],next=!flashOn;$("flash").disabled=true;
  try{await track.applyConstraints({advanced:[{torch:next}]});if(session!==cameraSession)return;
    flashOn=track.getSettings?.().torch??next;$("flash").textContent=flashOn?"Flash menyala":"Flash mati";$("flash").setAttribute("aria-pressed",String(flashOn));}
  catch(e){if(session===cameraSession)$("camMsg").textContent="Lampu gagal diubah. Coba kamera bawaan perangkat.";}
  finally{if(session===cameraSession)$("flash").disabled=false;}
};
$("deviceCam").onclick=()=>{$("camdlg").close();$("native").click();};
$("snap").onclick=()=>{
  if(!stream||!$("video").videoWidth)return;
  ++generation;adopt($("video"),"kamera");$("camdlg").close();
};
document.addEventListener("visibilitychange",()=>{if(document.hidden&&$("camdlg").open)$("camdlg").close();});
window.addEventListener("pagehide",stopCamera);
paint();
