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
  if(!waMailRows.length){ el.innerHTML = `<p class="sub">ما فيه رسائل واتساب تنتظر موظف.</p>`; return; }
  el.innerHTML = waMailRows.map(r=>`<div class="garment-card" style="margin-bottom:8px;border-color:var(--loss);">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;"><b>${esc(r.waName || r.mobile)}</b><span class="sub">${esc(r.mobile)}</span></div>
      <p class="sub" style="margin:4px 0;color:var(--loss);">${esc(r.needsHumanReason || "تنتظر موظف")}</p>
    </div>`).join("");
}
// start once someone is signed in
const waMailBoot = setInterval(()=>{ if(typeof currentUser !== "undefined" && currentUser){ clearInterval(waMailBoot); startWaMail(); } }, 1000);
