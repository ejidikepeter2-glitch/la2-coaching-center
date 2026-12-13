(function(){
  "use strict";
  const key="la2-color-mode";
  const icons={
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
    moon:'<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/>',
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
    book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
    bot:'<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M12 3v4m-4 6h.01M16 13h.01M8 17h8"/>',
    file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
    users:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5m5 5H9"/>',
    refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/>',
    send:'<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    trash:'<path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6"/>',
    plus:'<path d="M12 5v14m-7-7h14"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    camera:'<path d="M14 4h-4l-2 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    play:'<path d="m7 4 14 8-14 8z"/>',
    arrow:'<path d="M5 12h14m-7-7 7 7-7 7"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.8L6.1 12l1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.1 1.9Z"/>'
  };
  function svg(name){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+(icons[name]||icons.arrow)+'</svg>'}
  function setMode(mode){document.documentElement.dataset.theme=mode;const themeMeta=document.querySelector('meta[name="theme-color"]');if(themeMeta)themeMeta.setAttribute("content",mode==="dark"?"#101715":"#f3f6f4");try{localStorage.setItem(key,mode)}catch(e){};document.querySelectorAll(".la2-theme-toggle").forEach(b=>{const next=mode==="dark"?"light":"dark";b.innerHTML=svg(next==="dark"?"moon":"sun");b.title="Switch to "+next+" mode";b.setAttribute("aria-label",b.title);});}
  let initial="light";try{initial=localStorage.getItem(key)|| (matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}setMode(initial);
  function addThemeControl(){
    const host=document.querySelector(".menu-theme-host, header nav, header .nav-links, .top, header, .wrap");
    if(!host||document.querySelector(".la2-theme-toggle"))return;
    const b=document.createElement("button");b.type="button";b.className="la2-theme-toggle";if(host.classList.contains("wrap"))b.classList.add("la2-floating-theme");b.addEventListener("click",()=>setMode(document.documentElement.dataset.theme==="dark"?"light":"dark"));
    host.appendChild(b);setMode(document.documentElement.dataset.theme);
  }
  function addButtonIcons(){
    const rules=[
      [/sign out|log out/i,"logout"],[/refresh|reload/i,"refresh"],[/send/i,"send"],[/clear|delete|remove/i,"trash"],[/new chat|new lesson|add/i,"plus"],[/photo|attach|upload/i,"camera"],[/search|filter/i,"search"],[/mark .*complete|save|publish|submit/i,"check"],[/start|enter|open|launch|preview|take cbt/i,"play"],[/home/i,"home"],[/online class|classroom|lesson/i,"book"],[/study room|peer|student/i,"users"],[/ai tutor|assistant/i,"bot"],[/cbt|exam|assessment/i,"file"]
    ];
    document.querySelectorAll("button,.btn,.nav-link,.card-link").forEach(el=>{
      if(el.classList.contains("la2-theme-toggle")||el.querySelector(".la2-icon")||el.querySelector("svg"))return;
      const label=(el.getAttribute("aria-label")||el.getAttribute("title")||el.textContent||"").trim();
      if(!label)return;
      const match=rules.find(([re])=>re.test(label));if(!match)return;
      const name=match[1];const icon=document.createElement("span");icon.className="la2-icon";icon.innerHTML=svg(name);el.prepend(icon);
      if(/^(sign out|log out|refresh|reload|send|clear chat|remove|delete|photo|attach|upload)$/i.test(label)){
        el.classList.add("la2-icon-only");el.title=label;el.setAttribute("aria-label",label);
        const textNodes=[...el.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim());
        textNodes.forEach(n=>{const span=document.createElement("span");span.className="la2-button-label";span.textContent=n.textContent;el.replaceChild(span,n)});
      }
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>{addThemeControl();addButtonIcons()});else{addThemeControl();addButtonIcons()}
})();