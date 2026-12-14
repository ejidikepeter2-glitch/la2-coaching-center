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
  let initial="light";try{initial=localStorage.getItem(key)|| (matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}if(!isAuthPage)setMode(initial);else document.documentElement.removeAttribute("data-theme");
  function addUniversalHeader(){
    if(isAuthPage||document.querySelector(".social-header")||document.querySelector(".la2-global-header")||!document.body)return;
    const header=document.createElement("header");header.className="la2-global-header";
    header.innerHTML='<button class="la2-global-menu" type="button" aria-label="Open LA2 navigation" aria-expanded="false">☰</button><a class="la2-global-brand" href="./index.html"><span class="la2-global-mark">L</span><span><strong>LA2</strong><small>COACHING CENTER</small></span></a><div class="la2-global-actions"><button class="la2-global-search" type="button" aria-label="Search LA2 pages" title="Search pages">⌕</button><button class="la2-theme-toggle" type="button" aria-label="Switch theme" title="Switch theme"></button></div>';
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
  function addButtonIcons(){
    const rules=[
      [/sign out|log out/i,"logout"],[/refresh|reload/i,"refresh"],[/send/i,"send"],[/clear|delete|remove/i,"trash"],[/new chat|new lesson|add/i,"plus"],[/photo|attach|upload/i,"camera"],[/search|filter/i,"search"],[/mark .*complete|save|publish|submit/i,"check"],[/start|enter|open|launch|preview|take cbt/i,"play"],[/home/i,"home"],[/online class|classroom|lesson/i,"book"],[/study room|peer|student/i,"users"],[/ai tutor|assistant/i,"bot"],[/cbt|exam|assessment/i,"file"]
    ];
    document.querySelectorAll("button,.btn,.nav-link,.card-link").forEach(el=>{
      if(el.classList.contains("la2-theme-toggle")||el.dataset.la2IconAdded==="yes"||el.querySelector(".la2-icon,svg,i,[data-lucide],[class*=\"icon\"],[class*=\"Icon\"]"))return;
      const visibleText=(el.textContent||"").trim();
      const label=(el.getAttribute("aria-label")||el.getAttribute("title")||visibleText).trim();
      // Do not add an SVG beside an existing glyph such as ⌕ or ☰.
      if(!label||/\p{Extended_Pictographic}/u.test(label)||/^[+＋←→⌂♧▤▣▥◉◇ⓘ⚙✦×✕✓⌕☰☀☾]/u.test(visibleText)||(/^[^\p{L}\p{N}]+$/u.test(visibleText)&&[...visibleText].length<=3)||/^[+＋←→⌂♧▤▣▥◉◇ⓘ⚙✦×✕✓⌕☰☀☾]/u.test(label))return;
      const match=rules.find(([re])=>re.test(label));if(!match)return;
      const name=match[1];const icon=document.createElement("span");icon.className="la2-icon";icon.setAttribute("aria-hidden","true");icon.innerHTML=svg(name);el.prepend(icon);el.dataset.la2IconAdded="yes";
      if(/^(sign out|log out|refresh|reload|send|clear chat|remove|delete|photo|attach|upload)$/i.test(label)){
        el.classList.add("la2-icon-only");el.title=label;el.setAttribute("aria-label",label);
        const textNodes=[...el.childNodes].filter(n=>n.nodeType===3&&n.textContent.trim());
        textNodes.forEach(n=>{const span=document.createElement("span");span.className="la2-button-label";span.textContent=n.textContent;el.replaceChild(span,n)});
      }
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>{if(!isAuthPage){addUniversalHeader();addThemeControl();bindThemeToggles();addButtonIcons()}});else if(!isAuthPage){addUniversalHeader();addThemeControl();bindThemeToggles();addButtonIcons()}
})();