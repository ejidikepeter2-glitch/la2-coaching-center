/* LA2 viewport detector and opt-in layout diagnostics */
(function(){
"use strict";
const root=document.documentElement;let frame=0,panel=null,issues=[];
const px=n=>Math.round(Number(n)||0);
function audit(){
 const vw=root.clientWidth,vh=window.visualViewport?visualViewport.height:innerHeight,found=[],seen=new Set();
 document.querySelectorAll(".la2-layout-overflow-warning").forEach(e=>e.classList.remove("la2-layout-overflow-warning"));
 document.querySelectorAll("body *").forEach(el=>{
  if(el===panel||panel&&panel.contains(el))return;
  const cs=getComputedStyle(el),r=el.getBoundingClientRect();
  if(cs.display==="none"||cs.visibility==="hidden"||r.width<1||r.height<1)return;
  const add=msg=>{const s=(el.tagName.toLowerCase()+(el.id?"#"+el.id:"")+(typeof el.className==="string"&&el.className.trim()?"."+el.className.trim().split(/\s+/).slice(0,2).join("."):"")+" — "+msg).slice(0,170);if(!seen.has(s)){seen.add(s);found.push(s);el.classList.add("la2-layout-overflow-warning")}};
  if(el.scrollWidth>el.clientWidth+3&&!/auto|scroll/.test(cs.overflowX+" "+cs.overflow))add("child content exceeds box width");
  if(r.left < -3||r.right>vw+3)add("element extends outside viewport");
  if(cs.position==="fixed"&&(r.top < -3||r.bottom>vh+3))add("fixed element outside visible height");
  let p=el.parentElement;while(p&&p!==document.body){const ps=getComputedStyle(p),pr=p.getBoundingClientRect();if(/hidden|clip/.test(ps.overflowX)&&(r.left<pr.left-2||r.right>pr.right+2)){add("may be clipped by "+(p.id?"#"+p.id:p.tagName.toLowerCase()));break}p=p.parentElement}
 });
 issues=found;
 if(panel){panel.querySelector("strong").textContent="LA2 layout check · "+root.dataset.layout+" · "+vw+"×"+px(vh);const out=panel.querySelector("[data-results]");out.innerHTML=found.length?found.slice(0,35).map(s=>'<div class="issue">⚠ '+s.replace(/&/g,"&amp;").replace(/</g,"&lt;")+'</div>').join(""):'<div class="ok">✓ No overflow or clipping detected in this view.</div>'}
}
function measure(){
 const w=px(root.clientWidth||innerWidth),h=px(window.visualViewport?visualViewport.height:innerHeight);
 root.style.setProperty("--la2-vw",w+"px");root.style.setProperty("--la2-vh",h+"px");
 root.dataset.layout=w<=760?"mobile":w<=1100?"tablet":w<=1440?"desktop":"wide";
 root.dataset.viewportWidth=w;root.dataset.viewportHeight=h;root.dataset.orientation=w>=h?"landscape":"portrait";
 if(panel)audit();
}
function schedule(){if(frame)return;frame=requestAnimationFrame(()=>{frame=0;measure()})}
function enable(){if(panel)return;panel=document.createElement("aside");panel.id="la2-layout-audit";panel.innerHTML='<button type="button">Close</button><strong>LA2 layout check</strong><div data-results></div>';document.body.appendChild(panel);panel.querySelector("button").onclick=()=>{panel.remove();panel=null;document.querySelectorAll(".la2-layout-overflow-warning").forEach(e=>e.classList.remove("la2-layout-overflow-warning"))};audit()}
measure();addEventListener("resize",schedule,{passive:true});addEventListener("orientationchange",schedule,{passive:true});
if(window.visualViewport){visualViewport.addEventListener("resize",schedule,{passive:true});visualViewport.addEventListener("scroll",schedule,{passive:true})}
if(window.ResizeObserver)new ResizeObserver(schedule).observe(document.body);
if(new URLSearchParams(location.search).get("layoutDebug")==="1"){if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",enable,{once:true});else enable()}
window.LA2Layout={refresh:schedule,check:audit,get issues(){return issues.slice()},get viewport(){return {width:root.clientWidth,height:px(window.visualViewport?visualViewport.height:innerHeight),layout:root.dataset.layout}}};
})();