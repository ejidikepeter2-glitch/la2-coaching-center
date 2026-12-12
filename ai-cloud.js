import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const style = document.createElement("style");
style.textContent = `
  body.ai-cloud-ready { padding-left:270px !important; }
  .ai-cloud-sidebar { position:fixed;z-index:30;left:0;top:0;bottom:0;width:255px;background:#171717;border-right:1px solid #303030;padding:14px;display:flex;flex-direction:column;gap:12px;color:#eee;font-family:system-ui,sans-serif; }
  .ai-cloud-brand {display:flex;align-items:center;gap:9px;font-weight:800;padding:7px 4px;}
  .ai-cloud-logo {width:34px;height:34px;border-radius:10px;background:#10a37f;display:grid;place-items:center;color:#fff;font-size:12px;}
  .ai-cloud-btn {width:100%;padding:10px 12px;border-radius:10px;border:1px solid #424242;background:#252525;color:#eee;text-align:left;cursor:pointer;font-weight:650;}
  .ai-cloud-btn:hover,.ai-cloud-chat:hover {background:#303030;}
  .ai-cloud-label {font-size:11px;color:#999;text-transform:uppercase;letter-spacing:.08em;font-weight:800;padding:5px 3px;}
  .ai-cloud-list {overflow:auto;max-height:36vh;display:flex;flex-direction:column;gap:4px;}
  .ai-cloud-chat {border:0;background:transparent;color:#ddd;text-align:left;padding:9px;border-radius:8px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px;}
  .ai-cloud-chat.active {background:#303030;}
  .ai-cloud-memory {border-top:1px solid #333;padding-top:10px;margin-top:auto;max-height:32vh;overflow:auto;}
  .ai-cloud-memory-row {font-size:12px;color:#ccc;padding:6px 2px;display:grid;grid-template-columns:1fr auto auto;gap:5px;align-items:center;}
  .ai-cloud-memory-row span {overflow-wrap:anywhere;}
  .ai-cloud-memory-row button {border:0;border-radius:5px;background:#333;color:#ddd;padding:4px 6px;}
  .ai-cloud-status {font-size:11px;color:#999;line-height:1.4;padding:4px;}
  .ai-cloud-mobile {display:none;position:fixed;z-index:31;left:10px;top:10px;background:#303030;color:#fff;border:1px solid #555;border-radius:9px;padding:8px 10px;}
  html[data-theme="light"] .ai-cloud-sidebar{background:#fff;color:#17231e;border-right-color:#dce6e0;box-shadow:8px 0 28px #17231e12}\n  html[data-theme="light"] .ai-cloud-btn{background:#f5f8f6;color:#17231e;border-color:#dce6e0}\n  html[data-theme="light"] .ai-cloud-btn:hover,html[data-theme="light"] .ai-cloud-chat:hover{background:#eaf2ed}\n  html[data-theme="light"] .ai-cloud-chat{color:#33463b}\n  html[data-theme="light"] .ai-cloud-chat.active{background:#e7f4ed;color:#145c3e}\n  html[data-theme="light"] .ai-cloud-memory{border-top-color:#dce6e0}\n  html[data-theme="light"] .ai-cloud-memory-row{color:#33463b}\n  html[data-theme="light"] .ai-cloud-memory-row button{background:#edf2ef;color:#26392e}\n  html[data-theme="light"] .ai-cloud-status{color:#64756b}\n  html[data-theme="light"] .ai-cloud-mobile{background:#fff;color:#17231e;border-color:#dce6e0}\n  @media(max-width:760px) {
    body.ai-cloud-ready {padding-left:0 !important;padding-top:48px !important;}
    .ai-cloud-sidebar {transform:translateX(-105%);transition:transform .2s ease;box-shadow:15px 0 40px #0008;}
    .ai-cloud-sidebar.open {transform:translateX(0);}
    .ai-cloud-mobile {display:block;}
  }`;
document.head.appendChild(style);
const sidebar = document.createElement("aside");
sidebar.className = "ai-cloud-sidebar";
sidebar.id = "aiCloudSidebar";
sidebar.innerHTML = `
  <div class="ai-cloud-brand"><span class="ai-cloud-logo">LA2</span><span>LA2 AI Tutor</span></div>
  <button class="ai-cloud-btn" id="la2NewChat"><span class="ai-cloud-icon" aria-hidden="true">＋</span> New chat</button>
  <div class="ai-cloud-label">Saved conversations</div>
  <div class="ai-cloud-list" id="la2ChatList"><div class="ai-cloud-status">Loading…</div></div>
  <section class="ai-cloud-memory">
    <div class="ai-cloud-label">Saved memory</div>
    <button class="ai-cloud-btn" id="la2AddMemory">＋ Add memory</button>
    <div id="la2MemoryList"></div>
    <div class="ai-cloud-status" id="la2CloudStatus">Chats and memories sync to your account.</div>
  </section>
  <div class="ai-cloud-status"><a href="index.html" style="color:#aaa">Home</a> · <a href="home.html" style="color:#aaa">CBT</a></div>`;
document.body.prepend(sidebar);
document.body.classList.add("ai-cloud-ready");
const mobile = document.createElement("button");
mobile.className = "ai-cloud-mobile";
mobile.innerHTML = '<span aria-hidden="true">☰</span> Chats';
mobile.type = "button";
mobile.addEventListener("click", () => sidebar.classList.toggle("open"));
document.body.appendChild(mobile);

let uid = "";
let chats = [];
let memories = [];
let activeChatId = "";
const profile = () => doc(db, "students", uid);
const status = (s, bad=false) => {
  const el=document.getElementById("la2CloudStatus");
  if(el){el.textContent=s;el.style.color=bad?"#fca5a5":"#999";}
};
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : "chat-"+Date.now()+"-"+Math.random().toString(36).slice(2,8));
const titleFor = text => String(text || "New chat").replace(/\s+/g," ").slice(0,52);
function renderChats(){
 const el=document.getElementById("la2ChatList");
 if(!el)return;
 el.innerHTML=chats.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)).map(c=>
  '<button class="ai-cloud-chat '+(c.id===activeChatId?'active':'')+'" data-chat="'+c.id.replace(/"/g,"")+'">'+String(c.title||"New chat").replace(/</g,"&lt;").replace(/>/g,"&gt;")+'</button>'
 ).join("") || '<div class="ai-cloud-status">Your saved chats appear here.</div>';
}
function renderMemories(){
 const el=document.getElementById("la2MemoryList");
 if(!el)return;
 el.innerHTML=memories.map(m=>
  '<div class="ai-cloud-memory-row"><span>'+String(m.text||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+'</span><button data-edit="'+m.id+'">Edit</button><button data-del="'+m.id+'">×</button></div>'
 ).join("") || '<div class="ai-cloud-status">No memories saved yet.</div>';
 window.__la2MemoryText = memories.map(m=>m.text).join("\n").slice(0,5000);
}
async function saveCloud(){
 if(!uid)return;
 try{
  chats=chats.slice(0,8).map(c=>({...c,messages:(c.messages||[]).slice(-20).map(m=>({role:m.role,text:String(m.text||"").slice(0,2500)}))}));
  memories=memories.slice(0,20).map(m=>({...m,text:String(m.text||"").slice(0,400)}));
  await setDoc(profile(),{aiChats:chats,aiMemories:memories,aiUpdatedAt:serverTimestamp()},{merge:true});
  status("Saved to your LA2 account");
  renderChats();renderMemories();
 }catch(e){status("Cloud save failed: "+e.message,true);}
}
window.__la2SaveMessage = async (role,text,subject) => {
 if(!uid)return;
 if(!activeChatId)activeChatId=newId();
 let chat=chats.find(c=>c.id===activeChatId);
 if(!chat){chat={id:activeChatId,title:titleFor(text),subject:subject||"General",messages:[],updatedAt:Date.now()};chats.unshift(chat);}
 if(!chat.messages.length && role==="user")chat.title=titleFor(text);
 chat.subject=subject||chat.subject||"General";
 chat.messages.push({role,text:String(text||"").slice(0,3000)});
 chat.updatedAt=Date.now();
 await saveCloud();
};
window.__la2StartNewChat = () => { activeChatId=newId(); renderChats(); sidebar.classList.remove("open"); };
function restoreChat(id){
 const c=chats.find(x=>x.id===id);if(!c)return;
 activeChatId=id;renderChats();
 window.dispatchEvent(new CustomEvent("la2-ai-restore",{detail:c}));
 const select=document.getElementById("subjectSelect");if(select&&c.subject)select.value=c.subject;
 sidebar.classList.remove("open");
}
document.getElementById("la2NewChat").addEventListener("click",()=>{
 window.__la2StartNewChat?.();
 const clear=document.getElementById("clearBtn");if(clear)clear.click();
});
document.getElementById("la2ChatList").addEventListener("click",e=>{
 const b=e.target.closest("[data-chat]");if(b)restoreChat(b.dataset.chat);
});
document.getElementById("la2AddMemory").addEventListener("click",async()=>{
 const value=prompt("What should your AI Tutor remember about your goals, learning style, or preferences?");
 if(value&&value.trim()){memories.unshift({id:newId(),text:value.trim()});await saveCloud();}
});
document.getElementById("la2MemoryList").addEventListener("click",async e=>{
 const edit=e.target.closest("[data-edit]"),del=e.target.closest("[data-del]");
 if(edit){const m=memories.find(x=>x.id===edit.dataset.edit);if(m){const v=prompt("Update saved memory:",m.text);if(v!==null&&v.trim())m.text=v.trim();await saveCloud();}}
 if(del){memories=memories.filter(x=>x.id!==del.dataset.del);await saveCloud();}
});
onAuthStateChanged(auth,async user=>{
 if(!user)return;uid=user.uid;
 try{
  const snap=await getDoc(profile());
  const data=snap.exists()?snap.data():{};
  chats=Array.isArray(data.aiChats)?data.aiChats:[];
  memories=Array.isArray(data.aiMemories)?data.aiMemories:[];
  renderMemories();renderChats();
  const latest=chats.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];
  if(latest)restoreChat(latest.id);else window.__la2StartNewChat();
  status("Synced with your LA2 account");
 }catch(e){status("Could not load saved data: "+e.message,true);}
});
