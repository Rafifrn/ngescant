"use strict";
function createCameraGuide(video,overlay,status){
  const c=overlay.getContext("2d"),reduce=matchMedia("(prefers-reduced-motion: reduce)");
  let job=0,target=null,drawn=null,candidate=null,lastCheck=-Infinity,lastSeen=-Infinity,hits=0;
  function putStatus(text){if(status.textContent!==text)status.textContent=text;}
  function clear(){
    cancelAnimationFrame(job);job=0;target=drawn=candidate=null;
    lastCheck=lastSeen=-Infinity;hits=0;
    c.clearRect(0,0,overlay.width,overlay.height);status.hidden=true;
  }
  const delta=(a,b)=>Math.max(...a.map((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y)));
  function tick(now){
    if(video.readyState>=2 && video.videoWidth){
      if(now-lastCheck>=165){
        lastCheck=now;
        const quad=findDocument(video);
        if(quad){
          hits=candidate&&delta(quad,candidate)<.11?hits+1:1;candidate=quad;
          if(hits>=2){target=quad;lastSeen=now;}
        }else{hits=0;candidate=null;}
        if(now-lastSeen>340){target=drawn=null;}
        putStatus(target?"Tepi terdeteksi":"Arahkan kamera ke seluruh dokumen");
      }
      const scaleToDisplay=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
      const w=Math.round(video.videoWidth*scaleToDisplay),h=Math.round(video.videoHeight*scaleToDisplay);
      if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;}
      c.clearRect(0,0,w,h);
      if(target){
        drawn=!drawn||delta(drawn,target)>.16?target:drawn.map((p,i)=>({x:p.x+.28*(target[i].x-p.x),y:p.y+.28*(target[i].y-p.y)}));
        const coords=drawn.map(p=>({x:p.x*w,y:p.y*h}));
        const H=inverseMap(coords);
        function project(u,v){const d=H[6]*u+H[7]*v+1;return [(H[0]*u+H[1]*v+H[2])/d,(H[3]*u+H[4]*v+H[5])/d];}
        function line(a,b){c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();}
        const scale=Math.max(w/video.clientWidth,h/video.clientHeight,0.75);
        c.beginPath();coords.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));c.closePath();
        c.fillStyle="rgba(245,177,38,.20)";c.fill();c.strokeStyle="#593a20";c.lineWidth=3.2*scale;c.stroke();
        c.strokeStyle="#ffcc5c";c.lineWidth=2*scale;c.stroke();
        c.strokeStyle="rgba(181,116,20,.76)";c.lineWidth=1.15*scale;
        for(const f of [1/3,2/3]){line(project(f,0),project(f,1));line(project(0,f),project(1,f));}
        if(!reduce.matches){const v=(1-Math.cos(now/620))/2;c.strokeStyle="rgba(255,237,190,.90)";c.lineWidth=1.5*scale;line(project(0,v),project(1,v));}
      }
    }
    job=requestAnimationFrame(tick);
  }
  return {start(){clear();status.hidden=false;putStatus("Arahkan kamera ke seluruh dokumen");job=requestAnimationFrame(tick);},stop:clear};
}
