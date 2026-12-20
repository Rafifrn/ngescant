"use strict";
function createCornerEditor(src, frame, stage, lens){
  const lensContext=lens.getContext("2d");
  const scaleReadout=document.getElementById("scaleReadout");
  const minus=document.getElementById("scaleDown"),plus=document.getElementById("scaleUp");
  const pointers=new Map();
  let zoom=1,panX=0,panY=0,gesture=null;
  function fit(){
    const availW=Math.max(1,stage.clientWidth-32),availH=Math.max(1,stage.clientHeight-32);
    const ratio=Math.min(availW/src.width,availH/src.height);
    const w=src.width*ratio*zoom,h=src.height*ratio*zoom;
    const limitX=Math.max(0,(w-availW)/2),limitY=Math.max(0,(h-availH)/2);
    panX=Math.max(-limitX,Math.min(limitX,panX));panY=Math.max(-limitY,Math.min(limitY,panY));
    frame.style.width=w+"px";frame.style.height=h+"px";
    frame.style.left=(stage.clientWidth/2+panX-w/2)+"px";
    frame.style.top=(stage.clientHeight/2+panY-h/2)+"px";
    scaleReadout.textContent=Number(zoom.toFixed(1)).toLocaleString("id-ID")+"×";
    minus.disabled=zoom<=1;plus.disabled=zoom>=4;
    stage.classList.toggle("pannable",zoom>1);
  }
  function center(){const r=stage.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};}
  function zoomAt(value,anchor,target=anchor){
    const c=center(),before=zoom;
    zoom=Math.max(1,Math.min(4,value));
    panX=(target.x-c.x)-(anchor.x-c.x-panX)*zoom/before;
    panY=(target.y-c.y)-(anchor.y-c.y-panY)*zoom/before;
    fit();
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  function geometry(){
    const [a,b]=pointers.values();
    return b?{anchor:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},spread:distance(a,b)}:{anchor:a,spread:0};
  }
  stage.addEventListener("pointerdown",e=>{
    if(e.target.closest(".handle,.inputZoom")||stage.querySelector(".handle:active")||e.button!==0)return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    stage.setPointerCapture(e.pointerId);gesture=geometry();
  });
  stage.addEventListener("pointermove",e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const next=geometry();
    zoomAt(gesture.spread>1?zoom*next.spread/gesture.spread:zoom,gesture.anchor,next.anchor);
    gesture=next;
  });
  function release(e){if(pointers.delete(e.pointerId))gesture=pointers.size?geometry():null;}
  for(const ev of ["pointerup","pointercancel","lostpointercapture"])stage.addEventListener(ev,release);
  minus.onclick=()=>zoomAt(zoom-.5,center());plus.onclick=()=>zoomAt(zoom+.5,center());
  function reset(){zoom=1;panX=panY=0;pointers.clear();gesture=null;lens.hidden=true;fit();}
  document.getElementById("scaleReset").onclick=reset;
  new ResizeObserver(fit).observe(stage);
  function magnify(p){
    const display=src.getBoundingClientRect(),r=stage.getBoundingClientRect();
    const pointerX=display.left+p.x*display.width;
    lens.style.left=pointerX>r.left+r.width/2?"10px":"auto";
    lens.style.right=pointerX>r.left+r.width/2?"auto":"10px";
    lens.hidden=false;
    const size=lens.width, half=size/2;
    const span=src.width/display.width*lens.clientWidth/2.7;
    const k=size/span;
    lensContext.fillStyle="#35202b";lensContext.fillRect(0,0,size,size);
    lensContext.drawImage(src,half-p.x*src.width*k,half-p.y*src.height*k,src.width*k,src.height*k);
    for(const [color,width] of [["#ffffff",6],["#761f40",3]]){
      lensContext.strokeStyle=color;lensContext.lineWidth=width;lensContext.beginPath();
      for(const direction of [-1,1]){
        lensContext.moveTo(half+direction*6,half);lensContext.lineTo(half+direction*22,half);
        lensContext.moveTo(half,half+direction*6);lensContext.lineTo(half,half+direction*22);
      }
      lensContext.stroke();
    }
  }
  return {fit,reset,magnify,hideLens:()=>{lens.hidden=true;}};
}
