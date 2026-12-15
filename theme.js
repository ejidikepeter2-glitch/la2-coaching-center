(function(){
  "use strict";
  const pageName=(location.pathname.split("/").pop()||"").toLowerCase();
  const isAuthPage=pageName==="login.html"||pageName==="signup.html"||pageName==="register.html";
  // LA2 uses app-style mobile navigation; prevent accidental pinch zoom on site pages.
  // Keep normal browser scrolling and text selection available.
  let viewportMeta=document.querySelector('meta[name="viewport"]');
  if(!viewportMeta){
    viewportMeta=document.createElement("meta");
    viewportMeta.name="viewport";
    document.head.appendChild(viewportMeta);
  }
  viewportMeta.setAttribute("content","width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no");
  const key="la2-color-mode";
  // Load shared theme tokens on pages that previously omitted the stylesheet.
  if(!document.querySelector('link[href*="theme.css"]')){
    const themeLink=document.createElement("link");
    themeLink.rel="stylesheet";themeLink.href="./theme.css";
    (document.head||document.documentElement).appendChild(themeLink);
  }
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
    copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    volume:'<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>',
    trash:'<path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6"/>',
    plus:'<path d="M12 5v14m-7-7h14"/>',
    search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    camera:'<path d="M14 4h-4l-2 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    play:'<path d="m7 4 14 8-14 8z"/>',
    arrow:'<path d="M5 12h14m-7-7 7 7-7 7"/>',
    
    edit:'<path d="m15 5 4 4M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"/>',
    message:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
    userPlus:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M19 8v6m-3-3h6"/>',
    userMinus:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M16 11h6"/>',
    user:'<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    flag:'<path d="M4 22V4m0 0c6-4 10 4 16 0v12c-6 4-10-4-16 0"/>',
    archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
    phone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.4 2.8a2 2 0 0 1-.6 1.7L7.2 9.9a16 16 0 0 0 6 6l1.7-1.7a2 2 0 0 1 1.7-.6l2.8.4a2 2 0 0 1 1.6 2.9Z"/>',
    video:'<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
    eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
    bookmark:'<path d="M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18l-6-4-6 4z"/>',
    upload:'<path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 16v4h16v-4"/>',
    external:'<path d="M14 3h7v7m0-7-11 11"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    x:'<path d="m18 6-12 12M6 6l12 12"/>',
    chevron:'<path d="m6 9 6 6 6-6"/>',
    filter:'<path d="M4 5h16M7 12h10m-7 7h4"/>',
    mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
    cameraOff:'<path d="m2 2 20 20M10 5h2m4 2h1l4-3v14l-4-3h-1"/><path d="M5 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h11"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    ban:'<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    arrowLeft:'<path d="M19 12H5m7 7-7-7 7-7"/>',
    save:'<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>'
,
    settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.8L6.1 12l1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.1 1.9Z"/>'
  };
  function svg(name){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+(icons[name]||icons.arrow)+'</svg>'}
  function setMode(mode){document.documentElement.dataset.theme=mode;const themeMeta=document.querySelector('meta[name="theme-color"]');if(themeMeta)themeMeta.setAttribute("content",mode==="dark"?"#101715":"#f3f6f4");try{localStorage.setItem(key,mode)}catch(e){};document.querySelectorAll(".la2-theme-toggle").forEach(b=>{const next=mode==="dark"?"light":"dark";b.innerHTML=svg(next==="dark"?"moon":"sun");b.removeAttribute("title");b.setAttribute("aria-label","Switch to "+next+" mode");});}
  let initial="light";try{initial=localStorage.getItem(key)|| (matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}if(!isAuthPage)setMode(initial);else document.documentElement.removeAttribute("data-theme");
  function addUniversalHeader(){
    if(isAuthPage||document.querySelector("header")||document.querySelector(".social-header")||document.querySelector(".la2-global-header")||!document.body)return;
    const header=document.createElement("header");header.className="la2-global-header";
    header.innerHTML='<button class="la2-global-menu" type="button" aria-label="Open LA2 navigation" aria-expanded="false">☰</button><a class="la2-global-brand" href="./index.html"><span class="la2-global-mark">L</span><span><strong>LA2</strong><small>COACHING CENTER</small></span></a><div class="la2-global-actions"><button class="la2-global-search" type="button" aria-label="Search LA2 pages">⌕</button><button class="la2-theme-toggle" type="button" aria-label="Switch theme"></button></div>';
    const backdrop=document.createElement("div");backdrop.className="la2-global-backdrop";backdrop.hidden=true;
    const panel=document.createElement("aside");panel.className="la2-global-panel";panel.setAttribute("aria-label","LA2 site navigation");panel.setAttribute("aria-hidden","true");
    panel.innerHTML='<div class="la2-global-panel-head"><strong>LA2 Coaching Center</strong><button type="button" class="la2-global-close" aria-label="Close navigation">×</button></div><input class="la2-global-filter" type="search" placeholder="Find a page…" aria-label="Find a page"><nav class="la2-global-links"><a href="./index.html">⌂ <span>Home dashboard</span></a><a href="./classroom.html">▣ <span>Online classes</span></a><a href="./inbox.html">✉ <span>Private Inbox & AI Tutor</span></a><a href="./community.html">♧ <span>Community & friends</span></a><a href="./library.html">▤ <span>Digital library</span></a><a href="./home.html">▦ <span>CBT examination</span></a><a href="./progress.html">▥ <span>My progress</span></a><a href="./profile.html">◎ <span>My profile</span></a><a href="./announcements.html">◇ <span>Announcements</span></a><a href="./tutor-class.html">▣ <span>Tutor studio</span></a><a href="./admin.html">⚙ <span>Admin dashboard</span></a><a href="./about.html">ⓘ <span>About LA2</span></a></nav><div class="la2-global-footer">LA2 COACHING CENTER · BUILT WITH EJIDTECH</div>';
    const menu=()=>{panel.classList.add("open");backdrop.hidden=false;header.querySelector(".la2-global-menu").setAttribute("aria-expanded","true");panel.setAttribute("aria-hidden","false");};
    const close=()=>{panel.classList.remove("open");backdrop.hidden=true;header.querySelector(".la2-global-menu").setAttribute("aria-expanded","false");panel.setAttribute("aria-hidden","true");};
    header.querySelector(".la2-global-menu").addEventListener("click",menu);
    header.querySelector(".la2-global-search").addEventListener("click",()=>{menu();panel.querySelector(".la2-global-filter").focus();});
    header.querySelector(".la2-theme-toggle").addEventListener("click",()=>setMode(document.documentElement.dataset.theme==="dark"?"light":"dark"));header.querySelector(".la2-theme-toggle").dataset.themeBound="yes";
    panel.querySelector(".la2-global-close").addEventListener("click",close);backdrop.addEventListener("click",close);
    panel.querySelector(".la2-global-filter").addEventListener("input",e=>{const q=e.target.value.toLowerCase();panel.querySelectorAll(".la2-global-links a").forEach(a=>a.hidden=!a.textContent.toLowerCase().includes(q));});
    document.body.insertBefore(header,document.body.firstChild);document.body.append(backdrop,panel);setMode(document.documentElement.dataset.theme);
  }
  function addThemeControl(){
    if(isAuthPage)return;
    const host=document.querySelector(".menu-theme-host, header nav, header .nav-links, .top, header, .wrap");
    if(!host||document.querySelector(".la2-theme-toggle"))return;
    const b=document.createElement("button");b.type="button";b.className="la2-theme-toggle";if(host.classList.contains("wrap"))b.classList.add("la2-floating-theme");b.addEventListener("click",()=>setMode(document.documentElement.dataset.theme==="dark"?"light":"dark"));b.dataset.themeBound="yes";
    host.appendChild(b);setMode(document.documentElement.dataset.theme);
  }
  function bindThemeToggles(){
    document.querySelectorAll(".la2-theme-toggle").forEach(b=>{
      if(b.dataset.themeBound==="yes")return;
      b.dataset.themeBound="yes";
      b.addEventListener("click",()=>setMode(document.documentElement.dataset.theme==="dark"?"light":"dark"));
    });
  }
  // Preserve each page's own button and navigation design. The previous
  // global icon enhancer changed links and buttons into fixed-size icon tiles,
  // hiding labels and breaking the inbox and mobile navigation layouts.
  function removeTooltips(root){
    (root||document).querySelectorAll("button[title],.la2-theme-toggle[title]").forEach(el=>el.removeAttribute("title"));
  }

  function addSharedSiteMenu(){
    if(isAuthPage||document.getElementById("appMenu")||document.querySelector(".la2-shared-menu")||document.querySelector(".la2-global-header"))return;
    const links=[
      ["index.html","⌂","Dashboard"],["inbox.html","✉","Inbox & AI Tutor"],
      ["community.html","♧","Community & friends"],["library.html","▤","Digital library"],
      ["announcements.html","♢","Announcements"],["classroom.html","▣","Online classes"],
      ["progress.html","▥","My progress"],["profile.html","◉","My profile"],
      ["home.html","▦","CBT examination"],["ai.html","✧","AI Tutor"],
      ["study-room.html","◉","Study room"],["about.html","ⓘ","About LA2"],
      ["report.html","⚑","Report a problem"]
    ];
    const current=(location.pathname.split("/").pop()||"index.html").toLowerCase();
    const drawer=document.createElement("aside");
    drawer.className="la2-shared-menu";
    drawer.id="la2SharedMenu";
    drawer.setAttribute("aria-label","LA2 navigation");
    drawer.setAttribute("aria-hidden","true");
    drawer.innerHTML='<div class="la2-shared-menu-head"><div class="la2-shared-brand"><span class="la2-shared-mark">L</span><span><strong>LA2 COACHING CENTER</strong><small>Digital Learning Ecosystem</small></span></div><button type="button" class="la2-shared-close" aria-label="Close menu">×</button></div><div class="la2-shared-menu-links">'+links.map(([url,icon,label])=>'<a href="./'+url+'"'+(current===url?' aria-current="page"':'')+'><span aria-hidden="true">'+icon+'</span>'+label+'</a>').join("")+'</div><div class="la2-shared-menu-appearance"><span>Appearance</span><button class="la2-theme-toggle" type="button" aria-label="Switch theme"></button></div><div class="la2-shared-menu-foot">LA2 COACHING CENTER · BUILT WITH EJIDTECH</div>';
    const backdrop=document.createElement("div");
    backdrop.className="la2-shared-menu-backdrop";
    backdrop.hidden=true;
    const trigger=document.createElement("button");
    trigger.type="button";
    trigger.className="la2-shared-menu-trigger";
    trigger.setAttribute("aria-label","Open navigation menu");
    trigger.setAttribute("aria-expanded","false");
    trigger.innerHTML='<span></span><span></span><span></span>';
    const header=document.querySelector("header, .social-header, .top, .brand-row");
    if(header){
      header.classList.add("la2-shared-menu-anchor");
      header.insertBefore(trigger,header.firstChild);
    }else{
      trigger.classList.add("la2-shared-menu-floating");
      document.body.appendChild(trigger);
    }
    const open=()=>{drawer.classList.add("open");backdrop.hidden=false;drawer.setAttribute("aria-hidden","false");trigger.setAttribute("aria-expanded","true");document.body.classList.add("la2-menu-open");};
    const close=()=>{drawer.classList.remove("open");backdrop.hidden=true;drawer.setAttribute("aria-hidden","true");trigger.setAttribute("aria-expanded","false");document.body.classList.remove("la2-menu-open");};
    trigger.addEventListener("click",open);
    drawer.querySelector(".la2-shared-close").addEventListener("click",close);
    backdrop.addEventListener("click",close);
    document.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
    document.body.append(backdrop,drawer);
    bindThemeToggles();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>{if(!isAuthPage){removeTooltips();addUniversalHeader();addThemeControl();bindThemeToggles();addSharedSiteMenu()}});else if(!isAuthPage){removeTooltips();addUniversalHeader();addThemeControl();bindThemeToggles();addSharedSiteMenu()}
})();