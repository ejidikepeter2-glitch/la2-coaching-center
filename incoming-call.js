import {
  collection, query, where, onSnapshot, doc, getDoc, updateDoc, limit
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const RING_WINDOW_MS = 45000;

export function startIncomingCallAlerts({ db, user, isSuppressed = () => false }) {
  const page = (location.pathname.split("/").pop() || "").toLowerCase();
  const isInboxPage = page === "inbox.html";
  if (!user?.uid) return () => {};

  let activeId = "";
  let activeInviteId = "";
  let stopped = false;
  let ringContext = null;
  let ringTimer = null;
  let ringtonePreference = "classic";
  let customRingtoneAudio = null;
  let customRingtoneUrl = "";
  const stopRinging = () => { if (ringTimer) clearInterval(ringTimer); ringTimer = null; if (customRingtoneAudio) { customRingtoneAudio.pause(); customRingtoneAudio.currentTime = 0; } try { if (navigator.vibrate) navigator.vibrate(0); } catch {} };
  const loadRingtonePreference = async () => {
    try { const profile = await getDoc(doc(db, "users", user.uid)); const value = profile.exists() ? profile.data()?.callRingtone : ""; if (["classic","gentle","pulse","digital","bell","marimba","chime","custom","silent"].includes(value)) ringtonePreference = value; } catch (error) { console.debug("LA2 ringtone preference unavailable:", error?.message || error); }
  };
  const getCustomRingtoneBlob = () => new Promise((resolve, reject) => {
    const request = indexedDB.open("la2-call-ringtones-v1", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("files")) request.result.createObjectStore("files", { keyPath: "uid" }); };
    request.onsuccess = () => { const dbHandle = request.result; const read = dbHandle.transaction("files", "readonly").objectStore("files").get(user.uid); read.onsuccess = () => resolve(read.result?.blob || null); read.onerror = () => reject(read.error); };
    request.onerror = () => reject(request.error);
  });
  const playCustomRingtone = async () => {
    if (customRingtoneAudio && !customRingtoneAudio.paused) return;
    try { const blob = await getCustomRingtoneBlob(); if (!blob) { ringtonePreference = "classic"; return; }
      if (customRingtoneUrl) URL.revokeObjectURL(customRingtoneUrl);
      customRingtoneUrl = URL.createObjectURL(blob); customRingtoneAudio = new Audio(customRingtoneUrl); customRingtoneAudio.loop = true; customRingtoneAudio.volume = 0.95;
      await customRingtoneAudio.play();
    } catch (error) { console.debug("LA2 custom ringtone could not play:", error?.message || error); }
  };
  const ringOnce = () => {
    if (document.visibilityState !== "visible" || !(activeId || activeInviteId) || isSuppressed() || remoteExamActive) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ringContext) ringContext = new AudioCtx();
      if (ringContext.state === "suspended") ringContext.resume().catch(() => {});
      if (ringtonePreference === "silent") return;
      if (ringtonePreference === "custom") { playCustomRingtone(); }
      else {
        const patterns = { classic:[660,520], gentle:[523,659], pulse:[740,0,587], digital:[880,660,880], bell:[784,659,523], marimba:[523,659,784], chime:[659,784,988] };
        const now = ringContext.currentTime;
        (patterns[ringtonePreference] || patterns.classic).forEach((hz, index) => {
          if (!hz) return;
          const oscillator = ringContext.createOscillator();
          const gain = ringContext.createGain();
          const start = now + index * 0.22;
          oscillator.frequency.value = hz; oscillator.type = ringtonePreference === "bell" ? "triangle" : "sine";
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.075, start + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
          oscillator.connect(gain); gain.connect(ringContext.destination);
          oscillator.start(start); oscillator.stop(start + 0.2);
        });
      }
      if (navigator.vibrate) navigator.vibrate([250, 120, 250]);
    } catch (error) { console.debug("LA2 incoming call tone unavailable:", error); }
  };
  const startRinging = () => { stopRinging(); ringOnce(); ringTimer = setInterval(ringOnce, 2200); };
  const unlockRingAudio = () => { try { const AudioCtx = window.AudioContext || window.webkitAudioContext; if (!AudioCtx) return; if (!ringContext) ringContext = new AudioCtx(); if (ringContext.state === "suspended") ringContext.resume().catch(() => {}); } catch {} };
  document.addEventListener("pointerdown", unlockRingAudio, { once: true, capture: true });
  document.addEventListener("touchstart", unlockRingAudio, { once: true, passive: true, capture: true });
  document.addEventListener("keydown", unlockRingAudio, { once: true, capture: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && activeId) startRinging(); else stopRinging(); });
  let remoteExamActive = false;
  const ignored = new Set();
  const ignoredInvites = new Set();

  const style = document.createElement("style");
  style.textContent = `
    #la2-global-call{position:fixed;z-index:99999;left:50%;top:14px;transform:translateX(-50%);width:min(440px,calc(100vw - 24px));padding:17px;border-radius:18px;background:#142b24;color:#fff;box-shadow:0 18px 55px #0005;font:14px system-ui,sans-serif}
    #la2-global-call[hidden]{display:none}
    #la2-global-call .la2-call-row{display:flex;align-items:center;gap:12px}
    #la2-global-call .la2-call-avatar{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;background:#2d795b;font-weight:800;font-size:18px;flex:none}
    #la2-global-call .la2-call-copy{min-width:0;flex:1}
    #la2-global-call .la2-call-copy strong{display:block;font-size:16px}
    #la2-global-call .la2-call-copy small{display:block;color:#c5d8ce;margin-top:3px}
    #la2-global-call .la2-call-actions{display:flex;gap:9px;margin-top:14px}
    #la2-global-call button{border:0;border-radius:999px;padding:11px 17px;font-weight:800;cursor:pointer}
    #la2-global-call .la2-call-answer{background:#19a56a;color:#fff;flex:1}
    #la2-global-call .la2-call-decline{background:#e34b4b;color:#fff}
  `;
  document.head.appendChild(style);

  const card = document.createElement("section");
  card.id = "la2-global-call";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-live", "assertive");
  card.innerHTML = `
    <div class="la2-call-row">
      <div class="la2-call-avatar" id="la2-call-avatar">LA</div>
      <div class="la2-call-copy"><strong id="la2-call-name">Incoming call</strong><small id="la2-call-type">Voice call · LA2 Inbox</small></div>
    </div>
    <div class="la2-call-actions">
      <button type="button" class="la2-call-decline" id="la2-call-decline">Decline</button>
      <button type="button" class="la2-call-answer" id="la2-call-answer">Answer call</button>
    </div>`;
  document.body.appendChild(card);

  const hide = () => { stopRinging(); card.hidden = true; activeId = ""; activeInviteId = ""; };
  const suppressForExam = () => {
    if (!isSuppressed()) return;
    if (activeId) ignored.add(activeId);
    if (activeInviteId) ignoredInvites.add(activeInviteId);
    hide();
  };
  window.addEventListener("la2:exam-started", suppressForExam);
  loadRingtonePreference();
  const stopExamStatus = onSnapshot(doc(db, "users", user.uid), snapshot => {
    remoteExamActive = snapshot.exists() && snapshot.data()?.isTakingExam === true;
    if (remoteExamActive) {
      if (activeId) ignored.add(activeId);
      if (activeInviteId) ignoredInvites.add(activeInviteId);
      hide();
    }
  }, error => console.warn("LA2 CBT status listener:", error.message));

  const stop = isInboxPage ? () => {} : onSnapshot(
    query(collection(db, "callSessions"), where("calleeUid", "==", user.uid), limit(30)),
    snapshot => {
      if (stopped) return;
      const now = Date.now();
      const calls = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
        .filter(call => {
          const created = call.createdAt?.toMillis?.() || call.createdAt?.toDate?.().getTime?.() || 0;
          if (call.status !== "ringing" || call.calleeUid !== user.uid || !created ||
              now - created < 0 || now - created > RING_WINDOW_MS) return false;
          if (isSuppressed() || remoteExamActive) { ignored.add(call.id); return false; }
          return !ignored.has(call.id);
        })
        .sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

      const call = calls[0];
      if (!call) { if (!activeInviteId) hide(); return; }
      if (activeId === call.id) return;
      activeInviteId = "";
      activeId = call.id;
      card.querySelector("#la2-call-answer").textContent = "Answer call";
      const caller = String(call.callerName || "LA2 member");
      card.querySelector("#la2-call-name").textContent = caller;
      card.querySelector("#la2-call-avatar").textContent = caller.slice(0,2).toUpperCase();
      card.querySelector("#la2-call-type").textContent = (call.type === "video" ? "Video call" : "Voice call") + " · LA2 Inbox";
      card.hidden = false;
      startRinging();
    },
    error => console.warn("LA2 incoming call listener:", error.message)
  );

  const stopInvites = onSnapshot(
    query(collection(db, "liveClassInvites"), where("recipientUid", "==", user.uid)),
    snapshot => {
      if (stopped || isSuppressed() || remoteExamActive || activeId) return;
      const invite = snapshot.docs.map(item => ({ id:item.id, ...item.data() }))
        .filter(item => item.status === "pending" && !ignoredInvites.has(item.id))
        .sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))[0];
      if (!invite) { if (activeInviteId) hide(); return; }
      if (activeInviteId === invite.id) return;
      activeId = ""; activeInviteId = invite.id;
      const host = String(invite.hostName || "LA2 tutor");
      card.querySelector("#la2-call-name").textContent = host;
      card.querySelector("#la2-call-avatar").textContent = host.slice(0,2).toUpperCase();
      card.querySelector("#la2-call-type").textContent = `Invited you to ${invite.classTitle || "a live class"} · LA2 Classroom`;
      card.querySelector("#la2-call-answer").textContent = "Open live class";
      card.hidden = false;
      startRinging();
    },
    error => console.warn("LA2 live-class invitation listener:", error.message)
  );

  card.querySelector("#la2-call-answer").addEventListener("click", () => {
    if (activeInviteId) { location.href = "./classroom.html?liveInvite=" + encodeURIComponent(activeInviteId); return; }
    if (!activeId) return;
    location.href = "./inbox.html?call=" + encodeURIComponent(activeId);
  });
  card.querySelector("#la2-call-decline").addEventListener("click", async () => {
    if (activeInviteId) {
      const id = activeInviteId; ignoredInvites.add(id); hide();
      try { await updateDoc(doc(db, "liveClassInvites", id), { status:"declined" }); }
      catch (error) { console.warn("Could not decline LA2 live invitation:", error.message); }
      return;
    }
    const id = activeId;
    if (!id) return;
    ignored.add(id); hide();
    try { await updateDoc(doc(db, "callSessions", id), { status: "declined" }); }
    catch (error) { console.warn("Could not decline LA2 call:", error.message); }
  });

  const cleanup = () => {
    stopped = true;
    stop();
    stopInvites();
    stopExamStatus();
    window.removeEventListener("la2:exam-started", suppressForExam);
    card.remove();
    style.remove();
    stopRinging();
    try { ringContext?.close(); } catch {}
  };
  window.addEventListener("pagehide", cleanup, { once: true });
  return cleanup;
}
