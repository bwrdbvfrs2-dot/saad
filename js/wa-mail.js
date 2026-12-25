// بريد الواتساب: رسائل العملاء اللي تنتظر رد موظف. العدد الأحمر على زره يظهر في كل الصفحات،
// والرد من هنا يروح للعميل بواتساب، ويطلع الرسالة من القائمة (والعدد ينقص).
let waMailUnsub = null;
let waMailRows = [];
function startWaMail(){
  if(waMailUnsub) return;
  waMailUnsub = db.collection("bot_contacts").where("needsHuman", "==", true).onSnapshot(snap=>{
    waMailRows = snap.docs.map(d=>({ mobile:d.id, ...d.data() }))
      .sort((a,b)=> String(a.needsHumanAt||"").localeCompare(String(b.needsHumanAt||"")));
    applyWaBadge();
    renderWaMail();
  }, err=> console.error("بريد الواتساب:", err));
}
// the red count on every "بريد الواتساب" button (top bar, side menu, bottom bar); redrawn menus get it back
function applyWaBadge(){
  const n = waMailRows.length;
  document.querySelectorAll('[data-tab="waMail"]').forEach(el=>{
    let b = el.querySelector(".wa-count");
    if(!b){ b = document.createElement("b"); b.className = "wa-count"; el.appendChild(b); }
    b.textContent = String(n); b.style.display = n ? "" : "none";
  });
}
setInterval(applyWaBadge, 1000);
// the list only says who is waiting and why; the reply is typed in the WhatsApp Business app on the shop's phone
function renderWaMail(){
  const el = $("waMailList");
  if(!el) return;
  if(!waMailRows.length){ el.innerHTML = `<div class="wam-empty">ما فيه رسائل واتساب تنتظر موظف.</div>`; return; }
  el.innerHTML = `<div class="wam-head"><span class="wam-total">${waMailRows.length}</span><span class="sub">عميل ينتظر رد</span></div>
    <div class="wam-list">${waMailRows.map(r=>`<div class="wam-item">
      <div class="wam-top"><span class="wam-name">${esc(r.waName || r.mobile)}</span><span class="wam-num">${esc(r.mobile)}</span></div>
      <span class="wam-reason">${esc(r.needsHumanReason || "تنتظر موظف")}</span>
    </div>`).join("")}</div>`;
}
// start once someone is signed in
const waMailBoot = setInterval(()=>{ if(typeof currentUser !== "undefined" && currentUser){ clearInterval(waMailBoot); startWaMail(); } }, 1000);
