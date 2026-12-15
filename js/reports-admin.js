// ---------------- broadcast campaign (marketing lists) ----------------
const BROADCAST_PAGE_SIZE = 50;
let broadcastPage = 0;
function customerDisplayName(cust){ return cust.individuals.map(i=>i.name).join(" / ") || "—"; }
function customerLastInvoiceDate(mobile){
  let last = null;
  state.invoices.forEach(inv=>{ if(inv.customerMobile===mobile && (!last || inv.date>last)) last = inv.date; });
  return last;
}
function customerIsOverdue(mobile){
  const alert = getCustomerStandingAlert(mobile);
  return !!alert;
}
// ---- an imported list of numbers (Excel/CSV), kept on this device only ----
const BC_IMPORT_KEY = "bcImportedContacts";
function bcImported(){ try{ return JSON.parse(localStorage.getItem(BC_IMPORT_KEY)||"[]"); }catch(e){ return []; } }
function bcSaveImported(list){ try{ localStorage.setItem(BC_IMPORT_KEY, JSON.stringify(list)); return true; }catch(e){ showToast("تعذّر حفظ القائمة على هذا الجهاز"); return false; } }
// «مرحبا محمد» / «مرحبا أبو خالد» / «مرحبا» — a kunya (أبو/أم …) keeps its second word
function campaignGreeting(name){
  const w = String(name||"").trim().split(/\s+/).filter(Boolean);
  if(!w.length) return "مرحبا";
  const kunya = /^(أبو|ابو|أبا|ابا|أم|ام|بو)$/.test(w[0]) && w[1];
  return `مرحبا ${kunya ? w[0]+" "+w[1] : w[0]}`;
}
function campaignMessage(name, template){ return `${campaignGreeting(name)}، ${template}`; }
function bcSourceIsImported(){ return ($("bcSource")||{}).value==="imported"; }
async function importBroadcastFile(file){
  if(!file) return;
  if(file.size > 5*1024*1024){ showToast("حجم الملف أكبر من 5 ميجا"); return; }
  try{ await loadXlsxLib(); }catch(e){ showToast("تعذّر تحميل مكتبة الإكسل"); return; }
  let aoa;
  try{
    const wb = XLSX.read(await file.arrayBuffer(), {type:"array"});
    aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, defval:"", raw:true});
  }catch(e){ showToast("تعذّرت قراءة الملف — تأكد إنه إكسل أو CSV"); return; }
  const cols = detectLeadColumns(aoa);
  if(!cols){ showToast("ما لقيت عمود فيه أرقام جوالات سعودية في الملف"); return; }
  const body = (cols.headerRow ? aoa.slice(1) : aoa).filter(r=> r.some(v=>String(v??"").trim()!==""));
  const list = bcImported(), have = new Set(list.map(x=>x.mobile));
  let added = 0, bad = 0, dup = 0;
  body.forEach(r=>{
    const mobile = normalizeSaudiMobile(r[cols.phone]);
    if(!mobile){ bad++; return; }
    if(have.has(mobile)){ dup++; return; }
    have.add(mobile); added++;
    list.push({mobile, name: cols.name>=0 ? String(r[cols.name]??"").trim().slice(0,60) : ""});
  });
  if(!bcSaveImported(list)) return;
  $("bcImportFile").value = "";
  logAudit("broadcast_list_imported", {fileName:file.name, added, invalid:bad, duplicates:dup});
  showToast(`انضاف ${added} رقم${bad?` — ${bad} رقم غلط ما انضاف`:""}${dup?` — ${dup} مكرر`:""}`);
  broadcastPage = 0; renderBroadcastList();
}
async function downloadBroadcastTemplate(){
  try{ await loadXlsxLib(); }catch(e){ showToast("تعذّر تحميل مكتبة الإكسل"); return; }
  const ws = XLSX.utils.aoa_to_sheet([["الجوال","الاسم"],["0551234567","محمد"],["0559876543","أبو خالد"],["0501112233",""]]);
  ws["!cols"] = [{wch:16},{wch:22}];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "الأرقام");
  const blob = new Blob([XLSX.write(wb, {type:"array", bookType:"xlsx"})], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "broadcast-numbers-template.xlsx"; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 30000);
}
async function clearBroadcastImported(){
  if(!bcImported().length){ showToast("القائمة فاضية"); return; }
  if(!await showConfirm("مسح قائمة الأرقام المستوردة من هذا الجهاز؟")) return;
  bcSaveImported([]); renderBroadcastList();
}
function buildBroadcastList(){
  const q0 = ($("bcSearchInput").value||"").trim();
  if(bcSourceIsImported()){
    let list = bcImported().map(x=>({mobile:x.mobile, name:x.name, label:x.name||"—"}));
    if(q0) list = list.filter(x=> x.mobile.includes(q0) || (x.name||"").includes(q0));
    return list;
  }
  return buildCustomerBroadcastList().map(c=>({mobile:c.mobile, name:c.individuals[0]?.name || "", label:`${c.code} — ${customerDisplayName(c)}`, code:c.code}));
}
function buildCustomerBroadcastList(){
  const tierFilter = $("bcTierFilter").value;
  const activityFilter = $("bcActivityFilter").value;
  const debtFilter = $("bcDebtFilter").value;
  const q = ($("bcSearchInput").value||"").trim();
  let list = state.customers.slice();
  if(q) list = list.filter(c=> c.mobile.includes(q) || customerDisplayName(c).includes(q));
  if(tierFilter!=="all") list = list.filter(c=> customerTier(c.mobile)===tierFilter);
  if(activityFilter!=="all"){
    list = list.filter(c=>{
      const lastDate = customerLastInvoiceDate(c.mobile);
      const dormant = isDormant(lastDate);
      return activityFilter==="dormant" ? dormant : !dormant;
    });
  }
  if(debtFilter==="overdue") list = list.filter(c=> customerIsOverdue(c.mobile));
  if(debtFilter==="clean") list = list.filter(c=> !customerIsOverdue(c.mobile));
  list.sort((a,b)=> (a.code||0)-(b.code||0));
  return list;
}
function renderBroadcastList(){
  const wrap = $("broadcastListView");
  if(!wrap) return;
  const list = buildBroadcastList();
  $("broadcastCountLabel").textContent = `عدد النتائج: ${list.length}`;
  const totalPages = Math.max(1, Math.ceil(list.length/BROADCAST_PAGE_SIZE));
  if(broadcastPage >= totalPages) broadcastPage = totalPages-1;
  if(broadcastPage < 0) broadcastPage = 0;
  const pageItems = list.slice(broadcastPage*BROADCAST_PAGE_SIZE, (broadcastPage+1)*BROADCAST_PAGE_SIZE);
  const template = $("bcMessageInput").value || state.settings.waPromoMessage;
  const imported = bcSourceIsImported();
  $("bcImportWrap").style.display = imported ? "" : "none";
  $("bcCustomerFilters").style.display = imported ? "none" : "";
  if(imported){ const all = bcImported(); $("bcImportInfo").textContent = all.length ? `في القائمة ${all.length} رقم — ${all.filter(x=>x.name).length} منها بأسماء.` : "القائمة فاضية — ارفع ملف."; }
  wrap.innerHTML = pageItems.length ? pageItems.map(c=>{
    const sent = state.broadcastCampaign.sentMobiles.includes(c.mobile);
    const personalizedMsg = campaignMessage(c.name, template);
    return `<div class="item-row" style="justify-content:space-between;">
      <span>${esc(c.label)} — ${esc(c.mobile)} <span class="sub">(${esc(campaignGreeting(c.name))})</span></span>
      <span style="display:flex;align-items:center;gap:8px;">
        ${sent ? `<span style="color:var(--profit);font-weight:700;">أُرسلت</span>` : ""}
        <a href="${waLink(c.mobile, personalizedMsg)}" target="_blank" class="icon-btn" style="${sent?'opacity:0.5;':''}" onclick="markBroadcastSent('${c.mobile}')" title="إرسال واتساب"><i data-lucide="message-circle"></i></a>
      </span>
    </div>`;
  }).join("") : `<p class="sub">${imported ? "ما فيه أرقام — ارفع ملف إكسل." : "ما فيه مستفيدين مطابقين لهذا الفلتر."}</p>`;
  $("broadcastPageLabel").textContent = `صفحة ${broadcastPage+1} من ${totalPages}`;
}
function markBroadcastSent(mobile){
  if(!state.broadcastCampaign.sentMobiles.includes(mobile)) state.broadcastCampaign.sentMobiles.push(mobile);
  saveState(); renderBroadcastList();
}
function exportBroadcastToExcel(){
  const list = buildBroadcastList();
  if(!list.length){ showToast("ما فيه مستفيدين بالقائمة الحالية للتصدير"); return; }
  const template = $("bcMessageInput").value || state.settings.waPromoMessage;
  const rows = [["الكود","الاسم","رقم الجوال","نص الرسالة"]];
  list.forEach(c=> rows.push([c.code||"", c.name||"", c.mobile, campaignMessage(c.name, template)]));
  const csvContent = rows.map(r=> r.map(cell=> `"${String(cell).replace(/"/g,'""')}"`).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF"+csvContent], {type:"text/csv;charset=utf-8;"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `broadcast-campaign-${todayStr()}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`تم تصدير ${list.length} مستفيد لملف إكسل`);
}
async function resetBroadcastCampaign(){
  if(!await showConfirm("متأكد تبي تبدأ حملة جديدة؟ بيتصفر مؤشر (تم الإرسال) لكل المستفيدين.")) return;
  state.broadcastCampaign.sentMobiles = [];
  saveState(); renderBroadcastList();
  showToast("بدأت حملة جديدة");
}
function renderCustomers(){
  $("totalCustomersCount").textContent = `إجمالي عدد المستفيدين المسجّلين: ${state.customers.length}`;
  const q=($("customerSearch").value||"").trim(); const filter=$("customerFilter").value;
  let customers = getCustomers().filter(c=>customerMatchesFilter(c, filter));
  if(q) customers = customers.filter(c=>c.mobile.includes(q));
  const tbody=$("customersBody"); tbody.innerHTML="";
  if(customers.length===0){ tbody.innerHTML=`<tr><td colspan="7">${emptyStateHtml("users","لا نتائج")}</td></tr>`; refreshLucideIcons(); return; }
  const isAdmin = currentUser && currentUser.role==="مدير";
  const html = []; // one string, set once (appending row by row re-parsed the whole table each time)
  customers.forEach(c=>{
    const waBtn = filter==="dormant" ? `<a href="${waLink(c.mobile, state.settings.waPromoMessage)}" target="_blank" class="icon-btn" title="إرسال عرض واتساب"><i data-lucide="message-circle"></i></a>` : "";
    const cust = findCustomerByMobile(c.mobile);
    const individual = cust ? cust.individuals.find(i=>i.name===c.name) : null;
    const displayCode = individual ? individual.subCode : (cust ? cust.code : "—");
    // the column shows the tier (or VIP) only; the points and the VIP switch open under the line
    let tierCell, loyaltyDetail;
    if(cust && cust.vip){
      tierCell = "VIP";
      loyaltyDetail = isAdmin ? `<label style="display:flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap;">VIP <input type="checkbox" class="cust-vip-toggle" data-mobile="${c.mobile}" checked></label>` : `VIP`;
    } else {
      const tier = customerTier(c.mobile);
      const pts = cust ? (cust.loyaltyPoints||0) : 0;
      tierCell = tierLabel(tier);
      loyaltyDetail = `${pts} نقطة${isAdmin?` <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap;margin-inline-start:8px;"><input type="checkbox" class="cust-vip-toggle" data-mobile="${c.mobile}"> اجعله VIP</label>`:""}`;
    }
    // one line per customer (code, name, invoices, arrow); the mobile, last invoice and loyalty show under the line on the phone,
    // and the report / WhatsApp buttons show under it on both screens
    const reportBtn = `<button class="btn btn-ghost btn-sm" onclick="showCustomerReport('${c.mobile}','${esc(c.name).replace(/'/g,"\\'")}', this)">تقرير المستفيد</button>`;
    const waIcon = c.mobile ? `<a href="${waLink(c.mobile)}" target="_blank" class="icon-btn" title="فتح واتساب"><i data-lucide="message-circle"></i></a>` : "";
    html.push(`<tr class="debt-line" onclick="toggleDebtRow(this)"><td class="cust-code">${esc(displayCode)}</td><td>${esc(c.name)}</td><td class="debt-desk">${esc(c.mobile)}</td><td class="debt-desk">${c.lastDate||"—"}</td><td>${c.count}</td><td class="debt-desk">${tierCell}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="7"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`الجوال: ${esc(c.mobile)}`, `آخر فاتورة: ${c.lastDate||"—"}`, `الولاء: ${tierCell}`])}</div><div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([loyaltyDetail])}</div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${reportBtn}${waIcon}${waBtn}</div></td></tr>`);
  });
  tbody.innerHTML = html.join("");
  document.querySelectorAll(".cust-vip-toggle").forEach(cb=> cb.addEventListener("change", ()=>{
    const mobile = cb.dataset.mobile;
    let cust = findCustomerByMobile(mobile);
    if(!cust){ cust = {id:newId(), code:nextCustomerCode(), mobile, individuals:[], loyaltyPoints:0, vip:false}; state.customers.push(cust); }
    cust.vip = cb.checked;
    if(cust.vip) cust.loyaltyPoints = 0;
    saveState(); renderAll();
    showToast(cust.vip ? "تم تفعيل VIP لهذا المستفيد" : "تم إلغاء VIP لهذا المستفيد");
  }));
  refreshLucideIcons();
}
function saveCustomerNotes(mobile){
  let cust = findCustomerByMobile(mobile);
  if(!cust){ cust = {id:newId(), code:nextCustomerCode(), mobile, individuals:[], loyaltyPoints:0, vip:false}; state.customers.push(cust); }
  cust.notes = $("customerNotesInput").value;
  saveState();
  showToast("تم حفظ الملاحظات");
}
// the report opens inside the customer's own open details (same way the debts page opens its payment panel)
function customerReportTarget(btn){
  const detail = btn && btn.closest ? btn.closest("tr.debt-detail") : null;
  if(!detail) return $("customerReportView");
  const line = detail.previousElementSibling;
  detail.style.display = "";
  if(line && line.classList.contains("debt-line")) line.classList.add("open");
  let box = detail.querySelector(".cust-report-box");
  if(!box){
    box = document.createElement("div");
    box.className = "cust-report-box";
    box.style.cssText = "margin-top:10px;border-top:1px dashed var(--border);padding-top:10px;";
    detail.querySelector("td").appendChild(box);
  }
  return box;
}
function showCustomerReport(mobile, filterName, btn){
  const invs = state.invoices.filter(i=>(i.customerMobile||"").trim()===mobile && (!filterName || i.customerName===filterName));
  const target = customerReportTarget(btn);
  if(!invs.length){ target.innerHTML=`<p class="sub">ما فيه فواتير لهذا المستفيد.</p>`; target.scrollIntoView({behavior:"smooth", block:"nearest"}); return; }
  const name = filterName || invs.find(i=>i.customerName)?.customerName || "—";
  let totalSale=0, totalPaid=0, totalDiscount=0, totalRemaining=0;
  const cust = findCustomerByMobile(mobile);
  const lastInvDate = invs.reduce((max,i)=> (i.date||"")>max ? i.date : max, "");
  const lastGarment = findLastGarmentDataForCustomer(mobile, filterName);
  const measurementsHtml = lastGarment ? `<div class="order-summary-card" style="margin-top:12px;">
      <div class="order-summary-head"><span class="order-summary-number" style="font-size:14px;">آخر قياسات مسجّلة</span></div>
      <div class="order-summary-grid" style="grid-template-columns:repeat(4,1fr);">
        ${MEASUREMENT_FIELDS.filter(f=> lastGarment.measurements[f.key]!==undefined && lastGarment.measurements[f.key]!==null && lastGarment.measurements[f.key]!=="")
          .map(f=> `<div><div class="order-summary-lbl">${esc(f.label)}</div><div class="order-summary-val">${esc(lastGarment.measurements[f.key])}</div></div>`).join("")}
      </div>
    </div>` : "";
  const notesHtml = `<div class="order-summary-card" style="margin-top:12px;">
      <div class="order-summary-head"><span class="order-summary-number" style="font-size:14px;">ملاحظات عن المستفيد</span></div>
      <textarea id="customerNotesInput" rows="3" style="width:100%;background:var(--surface2);border:1px solid var(--border);border-radius:9px;padding:9px 12px;color:var(--ivory);font-family:inherit;font-size:13px;">${esc(cust?.notes||"")}</textarea>
      <button class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="saveCustomerNotes('${mobile}')">حفظ الملاحظات</button>
    </div>`;
  const profileHtml = `<div class="order-summary-card">
      <div class="order-summary-head"><span class="order-summary-number">${esc(name)}</span>${mobile?`<a href="${waLink(mobile)}" target="_blank" class="icon-btn" title="فتح واتساب" style="margin-right:8px;"><i data-lucide="message-circle"></i></a>`:""}</div>
      <div class="order-summary-grid">
        <div><div class="order-summary-lbl">رقم الجوال</div><div class="order-summary-val">${esc(mobile)}</div></div>
        <div><div class="order-summary-lbl">عدد الطلبات</div><div class="order-summary-val">${invs.length}</div></div>
        <div><div class="order-summary-lbl">آخر طلب</div><div class="order-summary-val">${lastInvDate||"—"}</div></div>
        <div><div class="order-summary-lbl">المستوى</div><div class="order-summary-val">${cust&&cust.vip?"VIP":tierLabel(customerTier(mobile))}</div></div>
      </div>
    </div>`;
  let html = profileHtml + measurementsHtml;
  html += `<div class="stitch"></div><h3 style="font-size:14px;margin:0 0 10px;">الطلبات السابقة</h3>`;
  invs.slice().sort((a,b)=> (a.date||"").localeCompare(b.date||"")).forEach(inv=>{
    const s=invoiceSaleTotal(inv), paid=invoicePaid(inv), disc=invoiceDiscountTotal(inv);
    // a returned invoice: what was refunded isn't "paid", and what it still owes is settled (invoiceRemaining)
    totalSale+=s; totalPaid+=paid-invoiceRefunded(inv); totalDiscount+=disc; totalRemaining+=Math.max(0, invoiceRemaining(inv));
    html += `<div class="garment-card"><span class="tag">فاتورة ${esc(inv.number)} — ${inv.date||"—"} (${monthDisplay(inv.originMonth)})</span>
      <table style="margin-top:8px;"><thead><tr><th>نوع القماش</th><th>السعر</th><th>الحالة</th></tr></thead><tbody>
      ${inv.garments.map(g=>`<tr><td>${esc(g.fabricType)}</td><td>${netPriceCell(g, inv)}</td><td>${STATUSES.find(x=>x.v===g.status)?.label||g.status}</td></tr>`).join("")}
      </tbody></table>
      <p class="sub" style="margin:8px 0 4px;">الدفعات:</p>
      ${(inv.payments&&inv.payments.length) ? `<table><thead><tr><th>التاريخ</th><th>كاش</th><th>سند الكاش</th><th>شبكة</th><th>سند الشبكة</th><th>خصم</th></tr></thead><tbody>
        ${inv.payments.map(p=>`<tr><td>${p.date||"—"}</td><td>${(p.cash||0).toFixed(0)} ﷼</td><td>${p.cashReceiptNo||"—"}</td><td>${(p.network||0).toFixed(0)} ﷼</td><td>${p.networkReceiptNo||p.receipt||"—"}</td><td>${p.discount?p.discount.toFixed(0)+" ﷼":"—"}</td></tr>`).join("")}
        </tbody></table>` : `<p class="sub">ما فيه دفعات مسجّلة.</p>`}
      <p class="sub" style="margin-top:6px;">إجمالي الفاتورة: ${s.toFixed(0)} ﷼ — المدفوع: ${paid.toFixed(0)} ﷼${disc?` — خصم: ${disc.toFixed(0)} ﷼`:""} — المتبقي: ${invoiceRemaining(inv).toFixed(0)} ﷼</p>
    </div>`;
  });
  html += `<div class="remaining-box"><span>إجمالي كل الفواتير: ${totalSale.toFixed(0)} ﷼ — إجمالي المدفوع: ${totalPaid.toFixed(0)} ﷼${totalDiscount?` — إجمالي الخصم: ${totalDiscount.toFixed(0)} ﷼`:""}</span><span class="amt">إجمالي المتبقي: ${totalRemaining.toFixed(0)} ﷼</span></div>`;
  html += notesHtml;
  target.innerHTML = html;
  refreshLucideIcons();
  // bring the customer's own line into view, with the report right under it
  const anchor = target.closest("tr.debt-detail") ? target.closest("tr.debt-detail").previousElementSibling : target;
  (anchor || target).scrollIntoView({block:"start"});
  window.scrollBy(0, -150); // room for the sticky header so the line stays visible
}

// ---------------- daily report ----------------
// username given: only what that person did that day (their invoices, deliveries, payments taken, their
// boxes' movements…); without it, the whole shop's day
function buildDailyReport(day, username, toDay){
  // one day, or a period from `day` to `toDay` (a week, a month…) — everything below counts what falls in it
  const to = toDay && toDay>day ? toDay : day;
  const inR = d=> !!d && d>=day && d<=to;
  const mine = who=> !username || who===username;
  const newInvoices = state.invoices.filter(i=>inR(i.date) && mine(i.createdBy));
  const deliveredThisMonth = [];
  const deliveredOverdue = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(inR(g.deliveredDate) && mine(g.deliveredBy)){
      if(inv.originMonth===state.settings.currentMonth) deliveredThisMonth.push({inv,g});
      else deliveredOverdue.push({inv,g});
    }
  }));
  const legacyDelivered = username ? [] : state.legacyItems.filter(x=>inR(x.lastDeliveryDate) || inR(x.deliveredDate));
  const vouchersToday = state.vouchers.filter(v=>inR(v.date) && mine(v.recordedBy));
  const expensesToday = state.expenses.filter(e=>inR(e.date) && mine(e.recordedBy));
  const expensesTotal = expensesToday.reduce((a,e)=>a+e.amount,0);
  const openingAdjustmentsToday = (state.openingBalanceAdjustments||[]).filter(a=>inR(a.date) && mine(a.username));
  let cash=0, network=0, discount=0; const paymentRows=[];
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=>{
    if(inR(p.date) && mine(p.recordedBy)){ cash+=p.cash||0; network+=p.network||0; discount+=p.discount||0; paymentRows.push({inv,p}); }
  }));
  // ready-made sales, their returns and tailoring refunds of the day — none of these were in the report
  const salesToday = state.salesInvoices.filter(s=>inR(s.payment&&s.payment.date||s.date) && mine(s.recordedBy));
  // external repairs: new ones taken in today, and every repair payment received today
  const repairsToday = (state.repairs||[]).filter(r=>inR(r.date) && mine(r.createdBy));
  const repairPaymentsToday = [];
  (state.repairs||[]).forEach(r=> (r.payments||[]).forEach(p=>{ if(inR(p.date) && mine(p.recordedBy)) repairPaymentsToday.push({r,p}); }));
  const saleReturnsToday = (state.salesReturns||[]).filter(r=>inR(r.date) && mine(r.recordedBy));
  const refundsToday = state.invoiceReturns.filter(r=>inR(r.date) && r.refundAmount && mine(r.recordedBy));
  // every box movement of the day, split by box type — the real in/out of cash and of network
  const boxType = id=> (findCashBox(id)||{}).type;
  const moves = collectBoxMovements().filter(m=>inR(m.date) && (!username || (findCashBox(m.boxId)||{}).owner===username));
  const sumType = (t, sign)=> moves.filter(m=>boxType(m.boxId)===t && Math.sign(m.amount)===sign).reduce((a,m)=>a+m.amount,0);
  const flows = {cashIn:sumType("cash",1), cashOut:-sumType("cash",-1), netIn:sumType("network",1), netOut:-sumType("network",-1)};
  const cardDay = (typeof allCardPayments==="function" ? allCardPayments() : []).filter(p=> inR(p.date) && mine(p.recordedBy));
  const cardGross = cardDay.reduce((a,p)=>a+(p.network||0),0), cardFees = cardDay.reduce((a,p)=>a+networkFeeOf(p),0);
  return {from:day, to, inR, cardGross, cardFees, newInvoices, deliveredThisMonth, deliveredOverdue, legacyDelivered, vouchersToday, expensesToday, expensesTotal, openingAdjustmentsToday, cash, network, discount, paymentRows, salesToday, saleReturnsToday, refundsToday, flows, moves, repairsToday, repairPaymentsToday};
}
function renderDailyPreview(){
  const day = $("dailyDate").value || todayStr();
  const r = buildDailyReport(day, null, ($("dailyDateTo")||{}).value);
  $("dailyPreview").innerHTML = `
    <div class="report-grid" style="grid-template-columns:repeat(4,1fr);">
      <div class="report-card"><div class="st">فواتير جديدة</div><div class="amt">${r.newInvoices.length}</div></div>
      <div class="report-card"><div class="st">تسليم هذا الشهر</div><div class="amt">${r.deliveredThisMonth.length}</div></div>
      <div class="report-card"><div class="st">تسليم متعثر سابق</div><div class="amt">${r.deliveredOverdue.length}</div></div>
      <div class="report-card"><div class="st">كاش / شبكة / خصم اليوم</div><div class="amt" style="font-size:13px;">${r.cash.toFixed(0)} / ${r.network.toFixed(0)} / ${r.discount.toFixed(0)} ﷼</div></div>
    </div>`;
  $("dailyReportView").innerHTML = buildDailyReportHtml(day, r);
  linifyDailyTables($("dailyReportView"));
  if($("dailyWaTo")){ const cur=$("dailyWaTo").value; $("dailyWaTo").innerHTML = reportRecipientOptions(); $("dailyWaTo").value = cur; }
  const searchInp = $("dailyReceiptSearchInput");
  if(searchInp) searchInp.addEventListener("input", ()=>{
    const q = searchInp.value.trim();
    document.querySelectorAll("#dailyPaymentsTable tbody tr").forEach(tr=>{
      tr.style.display = (!q || (tr.dataset.receipt||"").includes(q)) ? "" : "none";
    });
  });
}
// a section only appears when it has something in it — an empty day isn't a page of "لا يوجد" tables
// the delivery's receipt: the one typed at delivery, else the receipt of the payment taken that same day
// (no screen asks for a separate delivery receipt any more — the payment's voucher / card slip is the receipt)
function deliveryReceiptOf(inv, g){
  if(g.deliveryReceipt) return String(g.deliveryReceipt);
  if(g.status!=="تسليم") return "—";
  const paid = (inv.payments||[]).filter(x=> ((x.cash||0)+(x.network||0))>0);
  // a thobe delivered before the delivery date was recorded: the last payment taken stands for it
  const p = g.deliveredDate ? paid.filter(x=> x.date===g.deliveredDate).pop() : paid[paid.length-1];
  if(!p) return g.creditDelivered ? "مسلّم بالدين" : "مسدد قبل التسليم";
  return paymentReceiptText(p);
}
// a payment's voucher / card slip — an old cash payment taken before vouchers were numbered says so with its amount
function paymentReceiptText(p){
  const parts = [];
  if((p.cash||0)>0) parts.push(p.cashReceiptNo ? `كاش ${p.cashReceiptNo}` : `كاش ${fmtSar(p.cash)} ﷼ (بدون رقم سند)`);
  if((p.network||0)>0) parts.push((p.networkReceiptNo||p.receipt) ? `شبكة ${p.networkReceiptNo||p.receipt}` : `شبكة ${fmtSar(p.network)} ﷼ (بدون رقم إيصال)`);
  return parts.join(" / ") || "—";
}
// the whole invoice in one window, opened from the status search: customer, totals, every payment with its kind,
// voucher / slip and who took it, and per thobe its fabric, price, tailor and the date of every stage it reached
function showInvoiceDetails(invId){
  const inv = state.invoices.find(i=>i.id===invId); if(!inv) return;
  const d = v=> v ? esc(String(v).slice(0,10)) : "—";
  const usr = v=> v ? esc(v) : "—";
  const remaining = invoiceRemaining(inv);
  const pays = (inv.payments||[]).map((p,i)=>{
    const amt = (p.cash||0)+(p.network||0);
    const type = [(p.cash||0)>0?`كاش ${fmtSar(p.cash)}`:"", (p.network||0)>0?`شبكة ${fmtSar(p.network)}${p.cardType==="visa"?" (فيزا)":""}`:"", p.discount?`خصم ${fmtSar(p.discount)}`:""].filter(Boolean).join(" + ");
    return `<tr><td>${i+1}</td><td>${d(p.date)}</td><td>${esc(paymentKindLabel(inv,p)||"—")}</td><td>${amt?fmtSar(amt)+" ﷼":"—"}</td><td>${esc(type||"—")}</td><td>${amt?esc(paymentReceiptText(p)):"—"}</td><td>${usr(p.recordedBy)}${p.correction?' <span class="badge b-pending">معدّلة</span>':""}</td></tr>`;
  }).join("") || `<tr><td colspan="7">لا توجد دفعات</td></tr>`;
  const thobes = inv.garments.map((g,i)=>{
    const st = STATUSES.find(x=>x.v===g.status) || {label:g.status, cls:""};
    return `<tr><td>${i+1}</td><td>${esc(g.fabricType||"—")}${g.category?`<br><span class="sub">${esc(g.category)}</span>`:""}</td><td>${netPriceCell(g, inv)}</td><td>${usr(g.tailor)}</td><td><span class="badge ${st.cls}">${esc(st.label)}</span>${g.creditDelivered?'<br><span class="sub">مسلّم بالدين</span>':""}</td>
      <td>${d(inv.date)}</td><td>${d(g.cutDate)}${g.cutAuto?'<br><span class="sub">تقديري</span>':""}</td><td>${d(g.tailorCompletedDate)}</td><td>${d(g.qcPassedDate)}</td><td>${d(g.readyDate)}</td><td>${d(g.deliveredDate)}${g.deliveredBy?`<br><span class="sub">${esc(g.deliveredBy)}</span>`:""}</td><td>${g.status==="ملغي"?d(g.cancelledDate):"—"}</td><td>${esc(deliveryReceiptOf(inv,g))}</td></tr>`;
  }).join("");
  $("invoiceDetailsBody").innerHTML = `<h3 style="margin:0 0 6px;text-align:center;">تفاصيل الفاتورة #${esc(inv.number)}</h3>
    <div class="table-wrap"><table><tbody>
      <tr><td>المستفيد</td><td>${esc(inv.customerName||"—")}</td><td>الجوال</td><td>${esc(inv.customerMobile||"—")}</td></tr>
      <tr><td>تاريخ الفاتورة</td><td>${d(inv.date)}</td><td>موعد التسليم</td><td>${d(inv.expectedDeliveryDate)}</td></tr>
      <tr><td>أنشأها</td><td>${usr(inv.createdBy)}</td><td>آخر تعديل</td><td>${inv.lastEditedBy?`${esc(inv.lastEditedBy)} — ${d(inv.lastEditedAt)}`:"—"}</td></tr>
      <tr><td>إجمالي البيع</td><td>${fmtSar(invoiceSaleTotal(inv))} ﷼</td><td>المدفوع</td><td>${fmtSar(invoicePaid(inv))} ﷼${invoiceDiscountTotal(inv)?` + خصم ${fmtSar(invoiceDiscountTotal(inv))}`:""}</td></tr>
      <tr><td>المتبقي</td><td style="font-weight:800;color:${remaining>0.004?"var(--loss)":"inherit"};">${fmtSar(remaining)} ﷼</td><td>ملاحظات</td><td>${esc(inv.notes||"—")}</td></tr>
    </tbody></table></div>
    <h4 style="margin:12px 0 4px;">الدفعات</h4>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>الطريقة</th><th>السند / الإيصال</th><th>سجّلها</th></tr></thead><tbody>${pays}</tbody></table></div>
    <h4 style="margin:12px 0 4px;">الثياب ومراحلها</h4>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>القماش</th><th>السعر</th><th>الخياط</th><th>الحالة</th><th>الفاتورة</th><th>القص</th><th>انتهاء التفصيل</th><th>فحص الجودة</th><th>جاهز</th><th>التسليم</th><th>الإلغاء</th><th>إيصال التسليم</th></tr></thead><tbody>${thobes}</tbody></table></div>`;
  $("invoiceDetailsModalOverlay").classList.remove("hidden");
}
// what a tailoring payment was for: the deposit taken with the invoice, the balance paid at delivery,
// a payment in between, or a discount
function paymentKind(inv, p){
  if(!((p.cash||0)+(p.network||0)) && p.discount) return "discount";
  const deliveredThatDay = (inv.garments||[]).some(g=> g.deliveredDate===p.date);
  // collected and delivered the same day as the invoice: the last payment of that day is the delivery one
  const paidThatDay = (inv.payments||[]).filter(x=> x.date===p.date && ((x.cash||0)+(x.network||0))>0);
  if(deliveredThatDay && paidThatDay.length && paidThatDay[paidThatDay.length-1]===p && (p.date!==inv.date || paidThatDay.length>1)) return "delivery";
  if(p.date===inv.date) return "deposit";
  if(deliveredThatDay) return "delivery";
  return "installment";
}
function paymentKindLabel(inv, p){ return {deposit:"عربون", delivery:"تسليم", installment:"سداد", discount:"خصم"}[paymentKind(inv,p)]; }
// what money leaving a box was for, from the kind every box movement carries
const BOX_OUT_KINDS = {transfer:"تحويل", internal:"تحويل بين صناديقه", expense:"مصروف", voucher:"سند صرف", refund:"مرتجع / استرداد",
  purchase:"مشتريات", supplier:"سداد مورد / دائن", payroll:"رواتب وسلف"};
function boxOutKind(m){ return BOX_OUT_KINDS[m.kind] || "أخرى"; }
function dailyOutMoves(r){ return (r.moves||[]).filter(m=> m.amount < -0.001); }
function dailySection(title, headers, rows, opts={}){
  if(!rows.length) return "";
  return `<section class="dr-section">
    <h3 class="dr-title">${title}<span class="dr-count">${rows.length}</span></h3>
    <table class="dr-table"${opts.id?` id="${opts.id}"`:""}><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${opts.foot?`<tfoot><tr>${opts.foot}</tr></tfoot>`:""}</table>
  </section>`;
}
// on the screen, each section's table shows its key columns and the rest opens under the line.
// the key columns are the first, the second and the column that carries the section's total (so the total always shows
// under its own column on the phone); a total that sits under a hidden column opens under the footer.
// the printed report, the picture sent to WhatsApp and the text keep the full tables
function linifyDailyTables(root){
  if(!root) return;
  root.querySelectorAll("section.dr-section table.dr-table").forEach(linifyTable);
}
// one table turned into lines (the same rules for any screen table)
function linifyTable(table){
  if(!table) return;
  const phone = window.matchMedia("(max-width:600px)").matches;
  (function(table){
    const head = table.querySelector("thead tr"); if(!head) return;
    const heads = [...head.children].map(th=>th.textContent.trim());
    const n = heads.length; if(n<=3 || table.dataset.linified) return;
    const tf = table.querySelector("tfoot tr");
    // footer cells mapped to their real columns (a cell with colspan covers several)
    const foot = [];
    if(tf){ let col=0; [...tf.children].forEach(td=>{ const span=parseInt(td.getAttribute("colspan")||"1",10); foot.push({col, html: td.innerHTML.trim(), cls: td.className}); col+=span; }); }
    const footAt = i => { const f = foot.find(x=>x.col===i); return f && f.html && f.html.replace(/<[^>]*>/g,"").trim() ? f : null; };
    const amtRe = /الإجمالي|المبلغ|الصافي|كاش|شبكة|خصم|المتبقي|المسترد|سعر الثوب|السعر|الأجرة/;
    const withTotal = [...Array(n).keys()].filter(i=> i>1 && footAt(i));
    let amt = withTotal.find(i=> amtRe.test(heads[i]));
    if(amt===undefined) amt = withTotal[0];
    if(amt===undefined) amt = [...Array(n).keys()].find(i=> i>1 && amtRe.test(heads[i]));
    const visible = [0, 1, amt].filter((v,i,a)=> v!==undefined && v>=0 && v<n && a.indexOf(v)===i).slice(0,3);
    const hiddenIdx = [...Array(n).keys()].filter(i=>!visible.includes(i));
    [...head.children].forEach((th,i)=>{ if(!visible.includes(i)) th.classList.add("debt-desk"); });
    head.insertAdjacentHTML("beforeend", "<th></th>");
    const tb = table.querySelector("tbody");
    const rows = [...tb.querySelectorAll(":scope > tr")].filter(tr=>tr.children.length===n);
    rows.forEach(tr=>{
      const cells = [...tr.children];
      const detail = hiddenIdx.map(i=>`${heads[i]}: ${ltrDates(cells[i].innerHTML.trim()||"—")}`);
      cells.forEach((td,i)=>{ if(!visible.includes(i)) td.classList.add("debt-desk"); });
      tr.classList.add("debt-line", "line-desk-none");
      tr.setAttribute("onclick","toggleDebtRow(this)");
      tr.insertAdjacentHTML("beforeend", '<td class="debt-arrow">›</td>');
      const d = document.createElement("tr");
      d.className = "debt-detail line-desk-none"; d.style.display = "none";
      d.innerHTML = `<td colspan="${n+1}"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack(detail)}</div></td>`;
      tr.after(d);
    });
    if(tf){
      const newCells = [...Array(n).keys()].map(i=>{ const f = foot.find(x=>x.col===i); return `<td class="${f&&f.cls?f.cls:""}${visible.includes(i)?"":" debt-desk"}">${f?f.html:""}</td>`; });
      tf.innerHTML = newCells.join("") + '<td class="debt-arrow"></td>';
      tf.classList.add("line-desk-none");
      // the totals on the phone stay on one line
      [...tf.children].forEach((td,i)=>{ if(visible.includes(i)) td.style.whiteSpace="nowrap"; });
      // a total under a hidden column shows under the footer on the phone
      const hiddenTotals = hiddenIdx.map(i=>({i, f:footAt(i)})).filter(x=>x.f).map(x=>`${heads[x.i]}: ${x.f.html}`);
      if(hiddenTotals.length){
        const fd = document.createElement("tr");
        fd.className = "debt-detail line-desk-none";
        fd.innerHTML = `<td colspan="${n+1}"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack(hiddenTotals)}</div></td>`;
        tf.after(fd);
      }
    }
    table.dataset.linified = "1";
    table.classList.add("lin-table");
    if(phone){
      const amtW = visible.length>2 ? 20 : 0, firstW = visible.length>2 ? 28 : 40, midW = visible.length>2 ? 42 : 60;
      [...head.children].forEach((th,i)=>{ if(i===n) th.style.width="10%"; else if(i===0) th.style.width=firstW+"%"; else if(i===amt) th.style.width=amtW+"%"; else if(visible.includes(i)) th.style.width=midW+"%"; });
      // a visible amount never breaks onto two lines
      if(amt!==undefined && amt>=0) [...tb.querySelectorAll(":scope > tr")].forEach(tr=>{ const td=tr.children[amt]; if(td) td.style.whiteSpace="nowrap"; });
      table.style.tableLayout = "fixed"; table.style.width = "100%";
    }
  })(table);
}
function buildDailyReportHtml(day, r, username){
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const shop = state.settings.shopName || "";
  let html = `<div class="daily-report">
    <div class="dr-head"><div class="dr-shop">${esc(shop)}</div>
      <div class="dr-name">${username ? `التقرير اليومي — ${esc(username)}` : "التقرير اليومي الشامل"}</div>
      <div class="dr-date">${r.to && r.to!==day ? `من ${day} إلى ${r.to}` : day}</div></div>`;
  // متوسط الثوب: إجمالي الفواتير الجديدة ÷ عدد الثياب فيها (الملغاة ما تدخل)
  const avgNewThobes = r.newInvoices.flatMap(i=> i.garments.filter(g=> g.status!=="ملغي"));
  const avgNewTotal = avgNewThobes.reduce((a,g)=> a + garmentSalePrice(g), 0);
  html += `<div class="dr-avg" style="text-align:right;margin:8px 0 10px;"><span>متوسط الثوب:</span> <b>${avgNewThobes.length ? sar(avgNewTotal/avgNewThobes.length) : "—"}</b> <span class="sub">(${sar(avgNewTotal)} ÷ ${avgNewThobes.length} ثوب)</span></div>`;
  const parts = [];
  // new invoices in two tables that never repeat a thobe: the shop's fabric, and the customer's own fabric
  // (no fabric card). One row per invoice, with the thobe price(s) between the count and the total;
  // an invoice with both kinds shows up in each table with its own thobes only
  const groupNew = own=> r.newInvoices.map(inv=>{
    const gs = inv.garments.filter(g=> g.status!=="ملغي" && (!g.itemCardId)===own);
    const kinds = {}; gs.forEach(g=>{ const k = g.category||"رجال"; kinds[k]=(kinds[k]||0)+1; });
    const kind = Object.keys(kinds).length===1 ? Object.keys(kinds)[0] : Object.entries(kinds).map(([k,c])=>`${k} ${c}`).join("، ");
    return gs.length ? {inv, n:gs.length, kind, prices:[...new Set(gs.map(g=>garmentSalePrice(g)))], total:gs.reduce((a,g)=>a+garmentSalePrice(g),0)} : null;
  }).filter(Boolean);
  const newTable = (title, rows)=> dailySection(title, ["رقم","المستفيد","عدد الثياب","النوع","سعر الثوب","الإجمالي"],
    rows.map(x=>`<tr><td>${esc(x.inv.number)}</td><td>${esc(x.inv.customerName||"—")}</td><td>${x.n}</td><td>${esc(x.kind)}</td><td>${x.prices.map(v=>fmtSar(v)).join(" / ")} ﷼</td><td>${sar(x.total)}</td></tr>`),
    {foot:`<td colspan="2">الإجمالي</td><td>${rows.reduce((a,x)=>a+x.n,0)} ثوب</td><td></td><td></td><td>${sar(rows.reduce((a,x)=>a+x.total,0))}</td>`});
  const shopRows = groupNew(false), ownRows = groupNew(true);
  parts.push(newTable("فواتير جديدة — قماش المحل", shopRows));
  parts.push(newTable("فواتير جديدة — قماش من خارج المحل", ownRows));
  if(shopRows.length && ownRows.length){
    const all = shopRows.concat(ownRows);
    parts.push(`<p class="dr-grand">مجموع الفواتير الجديدة: <b>${r.newInvoices.length}</b> فاتورة — <b>${all.reduce((a,x)=>a+x.n,0)}</b> ثوب — <b>${sar(all.reduce((a,x)=>a+x.total,0))}</b></p>`);
  }
  parts.push(dailySection("تسليمات — من الشهر الحالي", ["رقم الفاتورة","نوع القماش","السعر","رقم الإيصال"],
    r.deliveredThisMonth.map(({inv,g})=>`<tr><td>${esc(inv.number)}</td><td>${esc(g.fabricType)}</td><td>${sar(garmentNetSalePrice(g, inv))}</td><td>${esc(deliveryReceiptOf(inv,g))}</td></tr>`)));
  parts.push(dailySection("تسليمات — متعثرة من أشهر سابقة", ["رقم الفاتورة","الشهر الأصلي","نوع القماش","السعر","رقم الإيصال"],
    r.deliveredOverdue.map(({inv,g})=>`<tr><td>${esc(inv.number)}</td><td>${monthDisplay(inv.originMonth)}</td><td>${esc(g.fabricType)}</td><td>${sar(garmentNetSalePrice(g, inv))}</td><td>${esc(deliveryReceiptOf(inv,g))}</td></tr>`)));
  // what was collected for each piece that day, cash and network apart, with the voucher / slip
  const legacyPaidThatDay = x=>{ const ps = (state.legacyPayments||[]).filter(l=>l.itemId===x.id && (r.inR ? r.inR(l.date) : l.date===day));
    const c = ps.reduce((a,l)=>a+legacyCashOf(l),0), n = ps.reduce((a,l)=>a+legacyNetworkOf(l),0);
    const nos = ps.map(l=>[ (l.cashReceiptNo||l.voucherNo) ? `قبض ${l.cashReceiptNo||l.voucherNo}` : "", l.networkReceiptNo ? `شبكة ${l.networkReceiptNo}` : "" ].filter(Boolean).join(" / ")).filter(Boolean).join("، ");
    return {c, n, nos}; };
  if(!username) parts.push(dailySection("تسليمات الجرد الافتتاحي", ["اسم المستفيد","الجوال","الوصف","كاش","شبكة","السند / الإيصال","المتبقي"],
    r.legacyDelivered.map(x=>{ const d = legacyPaidThatDay(x); return `<tr><td>${esc(x.name)}</td><td>${esc(x.mobile)}</td><td>${esc(x.desc)}</td><td>${d.c?sar(d.c):"—"}</td><td>${d.n?sar(d.n):"—"}</td><td>${esc(d.nos||"—")}</td><td>${x.remaining?sar(x.remaining):"—"}</td></tr>`; })));
  // every amount received, tailoring payments and ready-made sales together, each with what it was for
  const payRows = r.paymentRows.map(({inv,p})=>`<tr data-receipt="${esc((p.cashReceiptNo||"")+" "+(p.networkReceiptNo||p.receipt||""))}"><td>${esc(inv.number)}</td><td>${paymentKindLabel(inv,p)}</td><td>${sar(p.cash)}</td><td>${p.cashReceiptNo||"—"}</td><td>${sar(p.network)}</td><td>${p.networkReceiptNo||p.receipt||"—"}</td><td>${p.discount?sar(p.discount):"—"}</td></tr>`)
    .concat(r.salesToday.map(x=>{ const pay = x.payment||{}; return `<tr data-receipt="${esc(pay.receipt||"")}"><td>م-${esc(x.number)}</td><td>مبيعات</td><td>${sar(pay.cash)}</td><td>—</td><td>${sar(pay.network)}</td><td>${esc(pay.receipt||"—")}</td><td>${x.discountTotal?sar(x.discountTotal):"—"}</td></tr>`; }));
  const salesCash = r.salesToday.reduce((a,x)=>a+((x.payment||{}).cash||0),0), salesNet = r.salesToday.reduce((a,x)=>a+((x.payment||{}).network||0),0);
  const salesDisc = r.salesToday.reduce((a,x)=>a+(x.discountTotal||0),0);
  if(payRows.length) parts.push(`<div id="dailyReceiptSearchWrap" class="no-print"><div class="field"><label>بحث برقم الإيصال (كاش أو شبكة)</label><input type="text" id="dailyReceiptSearchInput" placeholder="اكتب رقم الإيصال..."></div></div>`);
  parts.push(dailySection("المقبوضات (تفصيل ومبيعات)", ["رقم الفاتورة","نوع الدفعة","كاش","سند الكاش","شبكة","سند الشبكة","خصم"], payRows,
    {id:"dailyPaymentsTable", foot:`<td colspan="2">الإجمالي</td><td>${sar(r.cash+salesCash)}</td><td></td><td>${sar(r.network+salesNet)}</td><td></td><td>${(r.discount+salesDisc)?sar(r.discount+salesDisc):"—"}</td>`}));
  const repairRows = r.repairPaymentsToday.map(({r:rp,p})=>`<tr><td>ص-${rp.number}</td><td>${esc(rp.customerName||"—")}</td><td>${esc(rp.description||"")}</td><td>${sar(p.cash)}</td><td>${sar(p.network)}</td></tr>`)
    .concat(r.repairsToday.filter(rp=>!r.repairPaymentsToday.some(x=>x.r===rp)).map(rp=>`<tr><td>ص-${rp.number}</td><td>${esc(rp.customerName||"—")}</td><td>${esc(rp.description||"")}</td><td>—</td><td>—</td></tr>`));
  parts.push(dailySection("الصيانة الخارجية", ["الرقم","المستفيد","المطلوب","كاش","شبكة"], repairRows));
  parts.push(dailySection("سندات القبض والصرف", ["رقم السند","النوع","المبلغ","الطرف","السبب"],
    r.vouchersToday.map(v=>`<tr><td>${v.voucherNo}</td><td>${v.type==="receipt"?"قبض":"صرف"}</td><td>${sar(v.amount)}</td><td>${esc(v.party)}</td><td>${esc(v.reason)}</td></tr>`)));
  parts.push(dailySection("المصروفات", ["البند","المبلغ","صُرف لـ","البيان"],
    r.expensesToday.map(e=>{ const cat = state.expenseCategories.find(c=>c.id===e.categoryId); return `<tr><td>${cat?esc(cat.label):"—"}${e.subItemLabel?" — "+esc(e.subItemLabel):""}</td><td>${sar(e.amount)}</td><td>${esc(e.paidTo||"—")}</td><td>${esc(e.notes||"—")}</td></tr>`; }),
    {foot:`<td>الإجمالي</td><td>${sar(r.expensesTotal)}</td><td colspan="2"></td>`}));
  parts.push(dailySection("المرتجعات والمبالغ المستردة", ["النوع","الفاتورة","المبلغ المسترد","السبب"],
    r.refundsToday.map(x=>`<tr><td>مرتجع فاتورة تفصيل</td><td>${esc(x.invoiceNumber)}</td><td>${sar(x.refundAmount)}</td><td>${esc(x.reason||"—")}</td></tr>`)
    .concat(r.saleReturnsToday.map(x=>`<tr><td>مرتجع مبيعات</td><td>${esc(x.saleInvoiceNumber)}</td><td>${sar(x.refundAmount)}</td><td>${esc(x.reason||"—")}</td></tr>`))));
  parts.push(dailySection("تعديلات رصيد أول المدة", ["الصنف","من","إلى","بواسطة"],
    r.openingAdjustmentsToday.map(a=>`<tr><td>${esc(a.cardName)}</td><td>${a.oldValue.toFixed(1)}</td><td>${a.newValue.toFixed(1)}</td><td>${esc(a.username)}</td></tr>`)));
  const body = parts.filter(Boolean).join("");
  html += body || `<p class="dr-empty">ما فيه أي حركة في هذا اليوم${username?` لـ${esc(username)}`:""}.</p>`;
  // real movement of every box (all sources: payments, sales, vouchers, expenses, refunds, purchases,
  // suppliers, salaries, transfers) — always shown, it's the day's bottom line
  const f = r.flows;
  // one row per box, in / out / net in their own columns (they used to share one cell as "in / out")
  const amt = (v, cls)=> `<td class="${cls}"><bdi>${fmtSar(v)}</bdi> ﷼</td>`;
  const netCell = v=> amt(v, v < -0.001 ? "dr-out" : "");
  const boxRow = (label, i, o)=> `<tr><td class="dr-boxname">${label}</td>${amt(i,"dr-in")}${amt(o,"dr-out")}${netCell(i-o)}</tr>`;
  html += `<section class="dr-section dr-flows">
    <h3 class="dr-title">حركة الصناديق${username?` — ${esc(username)}`:""}</h3>
    <table class="dr-table"><thead><tr><th>الصندوق</th><th>⬇ داخل</th><th>⬆ خارج</th><th>الصافي</th></tr></thead>
    <tbody>${boxRow("الكاش", f.cashIn, f.cashOut)}${boxRow(`الشبكة <span class="dr-sub">(بعد عمولة البنك)</span>`, f.netIn, f.netOut)}</tbody>
    <tfoot>${boxRow("الإجمالي", f.cashIn+f.netIn, f.cashOut+f.netOut)}</tfoot></table>
  </section>
  ${(()=>{ const outs = dailyOutMoves(r); if(!outs.length) return "";
    const boxName = id=>{ const b = findCashBox(id); return b ? (b.type==="network" ? "شبكة" : "كاش") : "—"; };
    return dailySection("الخارج من الصناديق — نوعه", ["النوع","التفاصيل","الصندوق","المبلغ"],
      outs.map(m=>`<tr><td>${boxOutKind(m)}</td><td>${esc(m.label||"")}</td><td>${boxName(m.boxId)}</td><td class="dr-out">${sar(-m.amount)}</td></tr>`),
      {foot:`<td colspan="3">الإجمالي</td><td class="dr-out">${sar(outs.reduce((a,m)=>a-m.amount,0))}</td>`}); })()}
  ${r.cardFees ? `<p class="dr-note">الشبكة كاملة (مثل جهاز الشبكة): <b>${fmtSar(r.cardGross)} ﷼</b> — عمولة البنك: <b>${fmtSar(r.cardFees)} ﷼</b> — الصافي: <b>${fmtSar(r.cardGross-r.cardFees)} ﷼</b></p>` : ""}
  <p class="dr-note">يشمل كل الحركات المسجّلة — الخارج: التحويلات للمدير/المحاسب، المصروفات، المرتجعات، المشتريات، الموردين، الرواتب.</p>
  ${dailyExpenseAppendix(day, r, username)}
  </div>`;
  return html;
}
// the appendix printed under the daily report, on a page of its own: every expense of the report's
// day(s) (the same ones its «المصروفات» section counts) in full, then a total per category
function dailyExpenseAppendix(day, r, username){
  const list = (r.expensesToday||[]).slice().sort((a,b)=> (a.date||"").localeCompare(b.date||"") || (a.voucherNo||0)-(b.voucherNo||0));
  if(!list.length) return "";
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const range = r.to && r.to!==day;
  const catOf = e=>{ const c = state.expenseCategories.find(x=>x.id===e.categoryId); return c ? c.label : "بدون تصنيف"; };
  const boxOf = e=>{ const b = e.sourceBoxId ? findCashBox(e.sourceBoxId) : null; return b ? `${b.owner} — ${b.type==="network"?"شبكة":"كاش"}` : "—"; };
  const rows = list.map(e=>`<tr>${range?`<td>${e.date||"—"}</td>`:""}<td>${e.voucherNo||"—"}</td><td>${esc(catOf(e))}</td><td>${esc(e.subItemLabel||"—")}</td><td>${esc([e.paidTo, e.storeName].filter(Boolean).join(" — ")||"—")}</td><td>${esc(e.notes||"—")}</td><td>${esc(boxOf(e))}</td><td>${esc(e.recordedBy||"—")}</td><td>${sar(e.amount)}</td></tr>`);
  const total = list.reduce((a,e)=>a+(e.amount||0),0);
  const byCat = {}; list.forEach(e=>{ const c = catOf(e); (byCat[c] = byCat[c]||{n:0,t:0}).n++; byCat[c].t += e.amount||0; });
  const head = (range?["التاريخ"]:[]).concat(["سند الصرف","التصنيف","البند","دفع لمن","البيان","الصندوق","سجّله","المبلغ"]);
  return `<div class="dr-appendix">
    <div class="dr-head"><div class="dr-name">ملحق — تفصيل المصروفات${username?` — ${esc(username)}`:""}</div><div class="dr-date">${range ? `من ${day} إلى ${r.to}` : day}</div></div>
    ${dailySection("المصروفات بالتفصيل", head, rows, {foot:`<td colspan="${head.length-1}">الإجمالي</td><td>${sar(total)}</td>`})}
    ${dailySection("المجموع حسب التصنيف", ["التصنيف","العدد","المبلغ"],
      Object.entries(byCat).sort((a,b)=>b[1].t-a[1].t).map(([c,v])=>`<tr><td>${esc(c)}</td><td>${v.n}</td><td>${sar(v.t)}</td></tr>`),
      {foot:`<td>الإجمالي</td><td>${list.length}</td><td>${sar(total)}</td>`})}
  </div>`;
}
// ---- sending a daily report by WhatsApp: to a manager or an accountant, picked from a list ----
function reportRecipients(){ return state.users.filter(u=> u.role==="مدير" || u.role==="محاسب"); }
function reportRecipientOptions(){
  const list = reportRecipients();
  if(!list.length) return `<option value="">— ما فيه مدير أو محاسب —</option>`;
  return `<option value="">— اختر المستلم —</option>` + list.map(u=> u.mobile
    ? `<option value="${esc(u.username)}">${esc(u.username)} (${esc(u.role)}) — ${esc(u.mobile)}</option>`
    : `<option value="${esc(u.username)}" disabled>${esc(u.username)} (${esc(u.role)}) — ما له جوال، أضفه من إعدادات المستخدمين</option>`).join("");
}
function dailyReportText(day, r, username){
  // halalas shown where there are any (148.62 after the bank fee), whole riyals otherwise
  const n = v=> fmtSar(v);
  const L = [];
  if(state.settings.shopName) L.push(`*${state.settings.shopName}*`);
  L.push(username ? `التقرير اليومي — ${username}` : "التقرير اليومي الشامل");
  L.push(r.to && r.to!==day ? `الفترة: من ${day} إلى ${r.to}` : `التاريخ: ${day}`);
  L.push("");
  const add = (label, count, extra)=>{ if(count) L.push(`• ${label}: ${count}${extra?` — ${extra}`:""}`); };
  add("فواتير جديدة", r.newInvoices.length, `${n(r.newInvoices.reduce((a,i)=>a+invoiceSaleTotal(i),0))} ﷼`);
  add("تسليمات", r.deliveredThisMonth.length + r.deliveredOverdue.length);
  add("تسليمات الجرد الافتتاحي", r.legacyDelivered.length);
  add("دفعات فواتير التفصيل", r.paymentRows.length, `كاش ${n(r.cash)} / شبكة ${n(r.network)}${r.discount?` / خصم ${n(r.discount)}`:""}`);
  if(r.paymentRows.length){
    const byKind = {};
    r.paymentRows.forEach(({inv,p})=>{ const k = paymentKind(inv,p); if(k==="discount") return; byKind[k] = (byKind[k]||0) + (p.cash||0) + (p.network||0); });
    const kinds = [["deposit","عربون"],["delivery","تسليم"],["installment","سداد"]].filter(([k])=>byKind[k]).map(([k,l])=>`${l} ${n(byKind[k])}`);
    if(kinds.length) L.push(`   (${kinds.join(" — ")})`);
  }
  add("فواتير مبيعات", r.salesToday.length, `${n(r.salesToday.reduce((a,x)=>a+saleNetTotal(x),0))} ﷼`);
  add("صيانة خارجية (استلام)", r.repairsToday.length);
  add("سندات قبض وصرف", r.vouchersToday.length);
  add("مصروفات", r.expensesToday.length, `${n(r.expensesTotal)} ﷼`);
  add("مرتجعات", r.refundsToday.length + r.saleReturnsToday.length, `${n(r.refundsToday.reduce((a,x)=>a+(x.refundAmount||0),0) + r.saleReturnsToday.reduce((a,x)=>a+(x.refundAmount||0),0))} ﷼`);
  add("تعديلات رصيد أول المدة", r.openingAdjustmentsToday.length);
  if(!L.some(x=>x.startsWith("• "))) L.push("ما فيه أي حركة في هذا اليوم.");
  const f = r.flows;
  L.push("");
  L.push("*حركة الصناديق*");
  L.push(`الكاش: داخل ${n(f.cashIn)} — خارج ${n(f.cashOut)} — الصافي ${n(f.cashIn-f.cashOut)}`);
  L.push(`الشبكة: داخل ${n(f.netIn)} — خارج ${n(f.netOut)} — الصافي ${n(f.netIn-f.netOut)}`);
  if(r.cardFees) L.push(`(الشبكة كاملة ${n(r.cardGross)} — عمولة البنك ${n(r.cardFees)})`);
  const outs = dailyOutMoves(r);
  if(outs.length){
    const byKind = {}; outs.forEach(m=>{ const k = boxOutKind(m); byKind[k] = (byKind[k]||0) - m.amount; });
    L.push(`الخارج: ${Object.entries(byKind).map(([k,v])=>`${k} ${n(v)}`).join(" — ")}`);
  }
  L.push(`*الإجمالي: داخل ${n(f.cashIn+f.netIn)} — خارج ${n(f.cashOut+f.netOut)} — الصافي ${n(f.cashIn-f.cashOut+f.netIn-f.netOut)} ﷼*`);
  L.push("");
  L.push(`أرسله: ${currentUser ? currentUser.username : ""}`);
  return L.join("\n");
}
// the report goes as a picture of the full report, with the text summary as its message
async function sendDailyReportWhatsApp(selId, day, username, toDay){
  const to = ($(selId)||{}).value;
  if(!to){ showToast("اختر المستلم من القائمة"); return; }
  const u = state.users.find(x=>x.username===to);
  if(!u || !u.mobile){ showToast("المستلم ما له جوال — أضفه من إعدادات المستخدمين"); return; }
  const chat = canShareImageFiles() ? null : window.open("", "_blank");
  const r = buildDailyReport(day, username, toDay);
  const text = dailyReportText(day, r, username);
  showToast("جاري تجهيز صورة التقرير…");
  try{
    const blob = await htmlToPngBlob(buildDailyReportHtml(day, r, username), 820);
    await deliverImageToWhatsApp(blob, `daily-report-${day}.png`, u.mobile, text, chat);
  }catch(e){
    console.error("report image failed", e);
    const url = waLink(u.mobile, text);
    if(chat && !chat.closed) chat.location.href = url; else window.open(url, "_blank");
    showToast("تعذّر تجهيز الصورة — انرسل التقرير نص");
  }
  logAudit("daily_report_sent_whatsapp", {to, day, ofUser: username||"shop"});
}
// ---- the signed-in user's own day (the manager can look at anyone's) ----
function myDailyTarget(){
  const sel = $("myDailyUser");
  return (currentUser && currentUser.role==="مدير" && sel && sel.value) ? sel.value : (currentUser ? currentUser.username : "");
}
function renderMyDaily(){
  if(!currentUser || !$("myDailyView")) return;
  const isAdmin = currentUser.role==="مدير";
  const sel = $("myDailyUser");
  if(sel){
    $("myDailyUserWrap").style.display = isAdmin ? "" : "none";
    if(isAdmin){ const cur = sel.value || currentUser.username; sel.innerHTML = state.users.map(u=>`<option value="${esc(u.username)}" ${u.username===cur?"selected":""}>${esc(u.username)} (${esc(u.role)})</option>`).join(""); }
  }
  if(!$("myDailyDate").value) $("myDailyDate").value = todayStr();
  const day = $("myDailyDate").value, who = myDailyTarget();
  const r = buildDailyReport(day, who, ($("myDailyDateTo")||{}).value);
  $("myDailyPreview").innerHTML = `
    <div class="report-grid" style="grid-template-columns:repeat(4,1fr);">
      <div class="report-card"><div class="st">فواتير سجّلها</div><div class="amt">${r.newInvoices.length}</div></div>
      <div class="report-card"><div class="st">ثياب سلّمها</div><div class="amt">${r.deliveredThisMonth.length + r.deliveredOverdue.length}</div></div>
      <div class="report-card"><div class="st">فواتير مبيعات</div><div class="amt">${r.salesToday.length}</div></div>
      <div class="report-card"><div class="st">استلم كاش / شبكة</div><div class="amt" style="font-size:13px;">${r.cash.toFixed(0)} / ${r.network.toFixed(0)} ﷼</div></div>
    </div>`;
  $("myDailyView").innerHTML = buildDailyReportHtml(day, r, who);
  linifyDailyTables($("myDailyView"));
  if($("myDailyWaTo")){ const cur=$("myDailyWaTo").value; $("myDailyWaTo").innerHTML = reportRecipientOptions(); $("myDailyWaTo").value = cur; }
}
function printMyDaily(){
  renderMyDaily();
  printHtml($("myDailyView").innerHTML, {noBrowserHeaders:true});
}
function printDaily(){
  const day = $("dailyDate").value || todayStr();
  const r = buildDailyReport(day, null, ($("dailyDateTo")||{}).value);
  const html = buildDailyReportHtml(day, r);
  $("dailyReportView").innerHTML = html;
  printHtml(html, {noBrowserHeaders:true});
  linifyDailyTables($("dailyReportView"));
}
function findMissingReceiptInvoices(){
  const rows=[];
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=>{
    const missingCash = (p.cash||0)>0 && !p.cashReceiptNo;
    const missingNetwork = (p.network||0)>0 && !((p.networkReceiptNo||p.receipt)+"").trim();
    if(missingCash || missingNetwork) rows.push({inv,p});
  }));
  let html;
  if(!rows.length){
    html = `<p class="sub" style="margin-top:10px;">ما فيه دفعات ناقصة رقم سند.</p>`;
  } else {
    // one line per payment: invoice and customer on the line; date and amounts in the details on the phone
    html = `<div class="table-wrap" style="margin-top:10px;"><table class="msr-table lin-table"><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th class="debt-desk">تاريخ الدفعة</th><th class="debt-desk">كاش</th><th class="debt-desk">شبكة</th><th></th></tr></thead><tbody>`;
    rows.forEach(({inv,p})=> html+=`<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td class="debt-desk">${ltrDates(p.date||"—")}</td><td class="debt-desk amt-cell">${(p.cash||0).toFixed(0)} ﷼</td><td class="debt-desk amt-cell">${(p.network||0).toFixed(0)} ﷼</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="6"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`تاريخ الدفعة: ${p.date||"—"}`, `كاش: ${(p.cash||0).toFixed(0)} ﷼`, `شبكة: ${(p.network||0).toFixed(0)} ﷼`])}</div></td></tr>`);
    html += `</tbody></table></div>`;
  }
  $("missingReceiptView").innerHTML = html;
}

function isStandalone(){ return window.navigator.standalone===true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); }
function safePrint(){ try{ window.print(); }catch(e){} }
function printHtml(html, opt={}){
  if(opt.noBrowserHeaders){
    // the browser prints its date/URL/page number inside the page margin — with no top/bottom margin it
    // has nowhere to put them; the frame's repeated head/foot rows give every page its space back
    $("dynamicPageSize").textContent = "@page{ margin:0 10mm; }";
    $("printArea").innerHTML = `<table class="print-frame"><thead><tr><td class="pf-space"></td></tr></thead><tbody><tr><td>${html}</td></tr></tbody><tfoot><tr><td class="pf-space"></td></tr></tfoot></table>`;
  } else { $("dynamicPageSize").textContent = ""; $("printArea").innerHTML = html; }
  safePrint();
}
// ---------------- reusable period filter (this month / all / custom range) ----------------
// ---------------- comprehensive activity log (all sections, extended periods) ----------------
function extendedPeriodPickerHtml(prefix){
  return `<div class="row-2">
    <div class="field"><label>الفترة</label><select id="${prefix}Mode">
      <option value="all" selected>كل الفترات</option>
      <option value="day">يوم محدد</option>
      <option value="month">هذا الشهر</option>
      <option value="quarter">ربعي (آخر 3 أشهر)</option>
      <option value="half">نصفي (آخر 6 أشهر)</option>
      <option value="year">سنوي (آخر 12 شهر)</option>
      <option value="custom">فترة محددة (من - إلى)</option>
    </select></div>
    <div class="field" id="${prefix}DayWrap" style="display:none;"><label>اليوم</label><input type="date" id="${prefix}Day"></div>
  </div>
  <div class="row-2" id="${prefix}RangeWrap" style="display:none;">
    <div class="field"><label>من تاريخ</label><input type="date" id="${prefix}From"></div>
    <div class="field"><label>إلى تاريخ</label><input type="date" id="${prefix}To"></div>
  </div>`;
}
function bindExtendedPeriodPicker(prefix){
  $(`${prefix}Mode`).addEventListener("change", ()=>{
    const mode = $(`${prefix}Mode`).value;
    $(`${prefix}DayWrap`).style.display = mode==="day" ? "" : "none";
    $(`${prefix}RangeWrap`).style.display = mode==="custom" ? "" : "none";
  });
  $(`${prefix}Day`).value = todayStr();
}
function extendedPeriodRange(prefix){
  const mode = $(`${prefix}Mode`).value;
  const fmt = d=> d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  const today = serverDate();
  if(mode==="day"){ const d = $(`${prefix}Day`).value || todayStr(); return {from:d, to:d, label:`يوم ${d}`}; }
  if(mode==="month"){
    const [y,m] = state.settings.currentMonth.split("-").map(Number);
    const from = `${y}-${String(m).padStart(2,"0")}-01`;
    const lastDay = new Date(y, m, 0).getDate();
    const to = `${y}-${String(m).padStart(2,"0")}-${String(lastDay).padStart(2,"0")}`;
    return {from, to, label:`الشهر الحالي (${monthDisplay(state.settings.currentMonth)})`};
  }
  if(mode==="quarter"){ const from=new Date(today); from.setMonth(from.getMonth()-3); return {from:fmt(from), to:fmt(today), label:"ربعي — آخر 3 أشهر"}; }
  if(mode==="half"){ const from=new Date(today); from.setMonth(from.getMonth()-6); return {from:fmt(from), to:fmt(today), label:"نصفي — آخر 6 أشهر"}; }
  if(mode==="year"){ const from=new Date(today); from.setFullYear(from.getFullYear()-1); return {from:fmt(from), to:fmt(today), label:"سنوي — آخر 12 شهر"}; }
  if(mode==="all") return {from:null, to:null, label:"كل الفترات"};
  const from = $(`${prefix}From`).value || null, to = $(`${prefix}To`).value || null;
  return {from, to, label:`من ${from||"البداية"} إلى ${to||"اليوم"}`};
}
function inDateRange(dateStr, from, to){
  if(!dateStr) return false;
  if(from && dateStr < from) return false;
  if(to && dateStr > to) return false;
  return true;
}
function buildFullActivityLog(from, to){
  const rows = [];
  state.invoices.forEach(inv=>{
    const cust = inv.customerMobile ? findCustomerByMobile(inv.customerMobile) : null;
    const custTag = cust ? ` [كود ${cust.code} — ${inv.customerMobile}]` : (inv.customerMobile ? ` [${inv.customerMobile}]` : "");
    if(inDateRange(inv.date, from, to)) rows.push({date:inv.date, section:"فواتير تفصيل", desc:`فاتورة جديدة #${esc(inv.number)} — ${esc(inv.customerName||"—")}${custTag}`, amount: invoiceSaleTotal(inv)});
    (inv.payments||[]).forEach(p=>{
      if(inDateRange(p.date, from, to)){
        const amt = (p.cash||0)+(p.network||0)+(p.discount||0);
        if(amt>0.001) rows.push({date:p.date, section:"دفعات", desc:`دفعة على فاتورة #${esc(inv.number)} — ${esc(inv.customerName||"—")}${custTag}${p.note?" — "+p.note:""} (كاش ${(p.cash||0).toFixed(0)}${p.cashReceiptNo?` سند ${p.cashReceiptNo}`:""} / شبكة ${(p.network||0).toFixed(0)}${p.discount?` / خصم ${p.discount.toFixed(0)}`:""})`, amount:amt});
      }
    });
    inv.garments.forEach(g=>{
      if(g.tailorCompletedDate && inDateRange(g.tailorCompletedDate, from, to)) rows.push({date:g.tailorCompletedDate, section:"التوزيع", desc:`فاتورة #${esc(inv.number)} — ثوب تحول لـ"تم التفصيل" (${esc(g.tailor||"—")})`, amount:0});
      if(g.readyDate && inDateRange(g.readyDate, from, to)) rows.push({date:g.readyDate, section:"التوزيع", desc:`فاتورة #${esc(inv.number)} — ثوب صار "جاهز للتسليم"`, amount:0});
      if(g.deliveredDate && inDateRange(g.deliveredDate, from, to)) rows.push({date:g.deliveredDate, section:"التوزيع", desc:`فاتورة #${esc(inv.number)} — ثوب "تم التسليم"`, amount:0});
    });
  });
  state.salesInvoices.forEach(inv=>{
    if(inDateRange(inv.date, from, to)){
      const total = saleNetTotal(inv);
      rows.push({date:inv.date, section:"فواتير مبيعات", desc:`فاتورة مبيعات #${esc(inv.number)} — ${esc(inv.customerName||"—")}`, amount: total});
    }
  });
  (state.salesReturns||[]).forEach(r=>{
    if(inDateRange(r.date, from, to)) rows.push({date:r.date, section:"مرتجعات مبيعات", desc:`مرتجع فاتورة مبيعات #${esc(r.saleInvoiceNumber)} — ${r.lines.map(l=>`${esc(l.name)} ×${l.qty}`).join("، ")}`, amount:-(r.refundAmount||0)});
  });
  state.purchases.forEach(p=>{
    if(inDateRange(p.date, from, to)){
      const card = findItemCard(p.itemCardId); const sup = state.suppliers.find(s=>s.id===p.supplierId);
      rows.push({date:p.date, section:"مشتريات", desc:`شراء ${p.quantity} ${card?card.name:"—"} من ${sup?sup.name:"—"} (${p.payStatus==="paid"?"مدفوعة":"آجلة"})`, amount:p.total});
    }
  });
  state.purchaseReturns.forEach(r=>{
    if(inDateRange(r.date, from, to)){
      const card = findItemCard(r.itemCardId);
      rows.push({date:r.date, section:"مرتجع مشتريات", desc:`مرتجع ${r.quantity} ${card?card.name:"—"}`, amount:r.value});
    }
  });
  state.expenses.forEach(e=>{
    if(inDateRange(e.date, from, to)){
      const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
      rows.push({date:e.date, section:"مصروفات", desc:`مصروف ${cat?cat.label:"—"}${e.paidTo?" — "+e.paidTo:""}`, amount:e.amount});
    }
  });
  state.transferRequests.forEach(t=>{
    if(inDateRange(t.createdAt, from, to)){
      const statusTxt = t.status==="pending"?"بانتظار القبول":t.status==="accepted"?"مقبول":"مرفوض";
      rows.push({date:t.createdAt, section:"تحويلات", desc:`تحويل ${t.amount.toFixed(0)} ريال من ${t.fromOwner} إلى ${t.toOwner} (${statusTxt})`, amount:t.amount});
    }
  });
  state.payrollLedger.forEach(e=>{
    if(inDateRange(e.date, from, to)){
      const typeLbl = e.type==="entitlement"?"استحقاق":e.type==="payment"?"دفعة راتب":e.type==="advance"?"سلفة":"خصم";
      rows.push({date:e.date, section:"الرواتب", desc:`${typeLbl} — ${e.username}${e.note?" — "+e.note:""}`, amount:e.amount});
    }
  });
  state.alterations.forEach(a=>{
    if(inDateRange(a.dateReceived, from, to)) rows.push({date:a.dateReceived, section:"تعديلات", desc:`استلام تعديل — فاتورة ${a.invoiceNumber} — ${a.reason}`, amount:0});
    if(a.dateCompleted && inDateRange(a.dateCompleted, from, to)) rows.push({date:a.dateCompleted, section:"تعديلات", desc:`إكمال تعديل — فاتورة ${a.invoiceNumber}`, amount:0});
  });
  (state.repairs||[]).forEach(r=>{
    if(inDateRange(r.date, from, to)) rows.push({date:r.date, section:"صيانة خارجية", desc:`استلام صيانة ص-${r.number} — ${esc(r.customerName||"—")} — ${esc(r.description||"")}`, amount:r.price||0});
    (r.payments||[]).forEach(p=>{ const amt=(p.cash||0)+(p.network||0); if(amt>0.001 && inDateRange(p.date, from, to)) rows.push({date:p.date, section:"صيانة خارجية", desc:`دفعة صيانة ص-${r.number} (كاش ${(p.cash||0).toFixed(0)} / شبكة ${(p.network||0).toFixed(0)})`, amount:amt}); });
    if(r.readyDate && inDateRange(r.readyDate, from, to)) rows.push({date:r.readyDate, section:"صيانة خارجية", desc:`صيانة ص-${r.number} جاهزة (${esc(r.tailor||"—")})`, amount:0});
    if(r.deliveredDate && inDateRange(r.deliveredDate, from, to)) rows.push({date:r.deliveredDate, section:"صيانة خارجية", desc:`تسليم صيانة ص-${r.number}`, amount:0});
    if(r.cancelledDate && inDateRange(r.cancelledDate, from, to)) rows.push({date:r.cancelledDate, section:"صيانة خارجية", desc:`إلغاء صيانة ص-${r.number}`, amount:-(r.refunds||[]).reduce((a,f)=>a+(f.cash||0)+(f.network||0),0)});
  });
  (state.openingBalanceAdjustments||[]).forEach(a=>{
    if(inDateRange(a.date, from, to)) rows.push({date:a.date, section:"تعديل المخزون", desc:`تعديل رصيد أول المدة لصنف "${esc(a.cardName)}" من ${a.oldValue.toFixed(1)} إلى ${a.newValue.toFixed(1)} — بواسطة ${esc(a.username)}`, amount:0});
  });
  state.stockWriteOffs.forEach(w=>{
    if(inDateRange(w.date, from, to)){
      const card = findItemCard(w.itemCardId);
      rows.push({date:w.date, section:"إتلاف", desc:`إتلاف ${w.qty.toFixed(1)} من ${card?card.name:"—"}`, amount: card ? w.qty*(card.currentCost||0) : 0});
    }
  });
  state.loyaltyLedger.forEach(l=>{
    if(inDateRange(l.date, from, to)) rows.push({date:l.date, section:"نقاط الولاء", desc:`${l.type==="earn"?"كسب":"استبدال"} ${l.points} نقطة — فاتورة ${l.invoiceNumber||"—"}`, amount:0});
  });
  state.vouchers.forEach(v=>{
    if(inDateRange(v.date, from, to)) rows.push({date:v.date, section: v.type==="receipt"?"سندات قبض":"سندات صرف", desc:`سند ${v.type==="receipt"?"قبض":"صرف"} #${v.voucherNo} — ${esc(v.party)} — ${esc(v.reason)}`, amount:v.amount});
  });
  rows.sort((a,b)=> (a.date||"").localeCompare(b.date||""));
  return rows;
}
function showFullActivityLog(){
  const {from, to, label} = extendedPeriodRange("fullLog");
  let rows = buildFullActivityLog(from, to);
  const sectionFilter = $("fullLogSectionFilter").value;
  if(sectionFilter) rows = rows.filter(r=>r.section===sectionFilter);
  const bySection = {};
  rows.forEach(r=>{ bySection[r.section] = (bySection[r.section]||0)+1; });
  let html = `<h2>السجل الشامل لكل الحركات — ${label}${sectionFilter?` — قسم: ${esc(sectionFilter)}`:""}</h2>`;
  html += `<p>إجمالي الحركات: <b>${rows.length}</b> — ${Object.entries(bySection).map(([k,v])=>`${k}: ${v}`).join(" | ")}</p>`;
  html += `<table><thead><tr><th>التاريخ</th><th>القسم</th><th>التفاصيل</th><th>المبلغ</th></tr></thead><tbody>`;
  rows.forEach(r=> html += `<tr><td>${r.date||"—"}</td><td>${esc(r.section)}</td><td>${esc(r.desc)}</td><td>${r.amount?r.amount.toFixed(2)+" ريال":"—"}</td></tr>`);
  if(!rows.length) html += `<tr><td colspan="4" style="text-align:center;">ما فيه حركات بهذي الفترة</td></tr>`;
  html += `</tbody></table>`;
  $("fullActivityLogView").innerHTML = html + `<div class="actions-row" style="margin-top:10px;">
    <button class="btn btn-ghost btn-sm" id="printFullLogBtn">طباعة / حفظ PDF</button>
    <button class="btn btn-ghost btn-sm" id="exportFullLogExcelBtn">تصدير إكسل</button>
  </div>`;
  $("printFullLogBtn").addEventListener("click", ()=>{ printHtml(html); });
  $("exportFullLogExcelBtn").addEventListener("click", ()=> exportActivityLogExcel(rows, label));
}
function exportActivityLogExcel(rows, label){
  let html = `<html><head><meta charset="UTF-8"></head><body dir="rtl"><table border="1"><tr><th>التاريخ</th><th>القسم</th><th>التفاصيل</th><th>المبلغ (ريال)</th></tr>`;
  rows.forEach(r=> html += `<tr><td>${r.date||""}</td><td>${esc(r.section)}</td><td>${esc(r.desc)}</td><td>${r.amount?r.amount.toFixed(2):""}</td></tr>`);
  html += `</table></body></html>`;
  const blob = new Blob([html], {type:"application/vnd.ms-excel"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `السجل-الشامل-${todayStr()}.xls`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
function periodPickerHtml(prefix){
  return `<div class="row-3">
    <div class="field"><label>الفترة</label><select id="${prefix}PeriodMode">
      <option value="month">هذا الشهر</option>
      <option value="all">كل الفترات</option>
      <option value="custom">فترة مخصصة</option>
    </select></div>
    <div class="field" id="${prefix}FromWrap" style="display:none;"><label>من تاريخ</label><input type="date" id="${prefix}From"></div>
    <div class="field" id="${prefix}ToWrap" style="display:none;"><label>إلى تاريخ</label><input type="date" id="${prefix}To"></div>
  </div>`;
}
function bindPeriodPicker(prefix){
  $(`${prefix}PeriodMode`).addEventListener("change", ()=>{
    const isCustom = $(`${prefix}PeriodMode`).value==="custom";
    $(`${prefix}FromWrap`).style.display = isCustom?"":"none";
    $(`${prefix}ToWrap`).style.display = isCustom?"":"none";
  });
}
function periodLabel(prefix){
  const mode = $(`${prefix}PeriodMode`).value;
  if(mode==="month") return `الشهر الحالي (${monthDisplay(state.settings.currentMonth)})`;
  if(mode==="all") return "كل الفترات";
  const from=$(`${prefix}From`).value, to=$(`${prefix}To`).value;
  return `من ${from||"البداية"} إلى ${to||"اليوم"}`;
}
function dateMatchesPeriod(prefix, dateStr, originMonth){
  const mode = $(`${prefix}PeriodMode`).value;
  if(mode==="all") return true;
  if(mode==="month") return originMonth ? originMonth===state.settings.currentMonth : (dateStr||"").slice(0,7)===state.settings.currentMonth;
  const from=$(`${prefix}From`).value, to=$(`${prefix}To`).value;
  return (!from || (dateStr||"") >= from) && (!to || (dateStr||"") <= to);
}

// a thobe that's ready and not picked up yet — this month's «جاهز» or an earlier month's «معلقة» — and
// not already turned into a for-sale thobe
function isReadyUndelivered(g){ return (g.status==="جاهز" || g.status==="معلقة") && !g.convertedToSale; }
// from the dashboard card: the ready-not-delivered list of every month, with the WhatsApp reminders
function openReadyUndeliveredList(){
  switchTab("report-garmentInventory");
  setTimeout(()=>{
    if($("garmInvPeriodMode")){ $("garmInvPeriodMode").value = "all"; $("garmInvPeriodMode").dispatchEvent(new Event("change")); }
    $("garmentInventoryStatus").value = "readyAll";
    showGarmentInventory();
  }, 60);
}
function showGarmentInventory(){
  const statusFilter = $("garmentInventoryStatus").value;
  const rows = [];
  state.invoices.forEach(inv=>{
    if(!dateMatchesPeriod("garmInv", inv.date, inv.originMonth)) return;
    inv.garments.forEach(g=>{
      if(statusFilter==="readyAll"){ if(!isReadyUndelivered(g)) return; }
      else if(statusFilter && g.status!==statusFilter) return;
      rows.push({inv,g});
    });
  });
  const statusTxt = statusFilter==="readyAll" ? "جاهزة ما انسلّمت (كل الأشهر)" : statusFilter ? `الحالة: ${STATUSES.find(s=>s.v===statusFilter)?.label||statusFilter}` : "كل الحالات";
  const title = `جرد الثياب — ${statusTxt} — ${periodLabel("garmInv")}`;
  const statusLabel = st=> STATUSES.find(s=>s.v===st)?.label||st;
  const byStatus = {};
  let grandAmount = 0;
  rows.forEach(r=>{ r.amount = garmentNetSalePrice(r.g, r.inv); grandAmount += r.amount;
    const b = byStatus[r.g.status] || (byStatus[r.g.status] = {count:0, amount:0}); b.count++; b.amount += r.amount; });
  const order = ["جديد","قص","تفصيل","جاهز","معلقة","تسليم","ملغي"];
  const statusKeys = Object.keys(byStatus).sort((a,b)=> (order.indexOf(a)+99*(order.indexOf(a)<0)) - (order.indexOf(b)+99*(order.indexOf(b)<0)));
  let html = `<h2>${title}</h2>`;
  html += `<p>إجمالي العدد: <b>${rows.length}</b> ثوب — إجمالي المبلغ: <b>${fmtSar(grandAmount)} ﷼</b></p>`;
  html += `<h3 style="margin:10px 0 6px;font-size:13px;">الملخص حسب الحالة</h3>`;
  html += `<table class="garm-inv-summary" style="max-width:520px;"><thead><tr><th>الحالة</th><th>عدد الثياب</th><th>المبلغ</th></tr></thead><tbody>`;
  statusKeys.forEach(st=> html += `<tr><td>${statusLabel(st)}</td><td>${byStatus[st].count}</td><td>${fmtSar(byStatus[st].amount)} ﷼</td></tr>`);
  if(!statusKeys.length) html += `<tr><td colspan="3" style="text-align:center;">لا يوجد</td></tr>`;
  html += `</tbody><tfoot><tr style="font-weight:700;"><td>الإجمالي</td><td>${rows.length}</td><td>${fmtSar(grandAmount)} ﷼</td></tr></tfoot></table>`;
  html += `<h3 style="margin:14px 0 6px;font-size:13px;">التفاصيل</h3>`;
  const readyCols = statusFilter==="readyAll" || statusFilter==="جاهز" || statusFilter==="معلقة";
  if(readyCols) rows.sort((a,b)=> (a.g.readyDate||"").localeCompare(b.g.readyDate||""));
  const readyCells = g=>{ if(!readyCols) return ""; const d = g.readyDate ? daysSinceDate(g.readyDate) : null; const left = d===null ? null : readyToSaleDays() - d;
    return `<td>${g.readyDate||"—"}${d!==null?`<br><span style="font-size:11px;">${d} يوم</span>`:""}</td><td style="${left!==null&&left<=7?"color:var(--loss);font-weight:700;":""}">${left===null?"—":left>0?`${left} يوم`:"اليوم"}</td>`; };
  const cols = 8 + (readyCols?2:0);
  html += `<table><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th>الجوال</th><th>نوع القماش</th><th>الخياط</th><th>السعر</th><th>الحالة</th><th>شهر الإصدار</th>${readyCols?"<th>جاهز من</th><th>يتحول للبيع بعد</th>":""}</tr></thead><tbody>`;
  rows.forEach(({inv,g,amount},i)=> html+=`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(inv.customerMobile||"—")}<!--wa:${i}--></td><td>${esc(g.fabricType)}</td><td>${esc(g.tailor||"—")}</td><td>${fmtSar(amount)} ﷼</td><td>${statusLabel(g.status)}</td><td>${monthDisplay(inv.originMonth)}</td>${readyCells(g)}</tr>`);
  if(!rows.length) html+=`<tr><td colspan="${cols}" style="text-align:center;">لا يوجد</td></tr>`;
  html += `</tbody>${rows.length?`<tfoot><tr style="font-weight:700;"><td colspan="5">الإجمالي (${rows.length} ثوب)</td><td>${fmtSar(grandAmount)} ﷼</td><td colspan="${cols-6}"></td></tr></tfoot>`:""}</table>`;
  // on screen each thobe not yet delivered/cancelled gets a WhatsApp reminder icon; the printed copy doesn't
  const screenHtml = html.replace(/<!--wa:(\d+)-->/g, (m,i)=>{ const {inv,g} = rows[+i];
    return inv.customerMobile && g.status!=="تسليم" && g.status!=="ملغي" ? ` <a href="${waLink(inv.customerMobile, undeliveredWaMessage(inv, g))}" target="_blank" class="icon-btn" title="إرسال تذكير واتساب"><i data-lucide="message-circle"></i></a>` : ""; });
  // the screen: the title and headings sit on the page, each table in its own card; the period never splits
  const periodText = periodLabel("garmInv");
  let screenOut = screenHtml.split(periodText).join(`<span style="white-space:nowrap;">${periodText}</span>`);
  screenOut = screenOut.replace(/<h2>/, '<h2 style="display:block;font-size:15px;line-height:1.6;">').replace('<table class="garm-inv-summary" style="max-width:520px;">', '<table class="garm-inv-summary" style="width:100%;">');
  screenOut = screenOut.replace(/<table[\s\S]*?<\/table>/g, t=>`<div class="table-wrap">${t}</div>`);
  $("garmentInventoryView").innerHTML = `${screenOut}<button class="btn btn-ghost btn-sm" id="printGarmentInventoryBtn" style="margin-top:10px;">طباعة الجرد</button>`;
  // the screen's detail table: one line per thobe; the print keeps the full table (html above)
  linifyTable($("garmentInventoryView").querySelector("table:not(.garm-inv-summary)"));
  refreshLucideIcons();
  $("printGarmentInventoryBtn").addEventListener("click", ()=>{ printHtml(html.replace(/<!--wa:\d+-->/g, "")); });
}
function showNoFabricWageReport(){
  const rows = [];
  state.invoices.forEach(inv=>{
    if(!dateMatchesPeriod("noFabricWage", inv.date, inv.originMonth)) return;
    inv.garments.forEach(g=>{ if(!g.itemCardId && g.status!=="ملغي") rows.push({inv,g}); });
  });
  const title = `تقرير أجرة تفصيل بدون قماش — ${periodLabel("noFabricWage")}`;
  let html = `<h2>${title}</h2>`;
  html += `<p>إجمالي عدد الثياب: <b>${rows.length}</b> — إجمالي الأجرة: <b>${fmtSar(rows.reduce((a,{inv,g})=>a+garmentNetSalePrice(g, inv),0))} ﷼</b></p>`;
  html += `<table><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th>الجوال</th><th>الخياط</th><th>الأجرة</th><th>الحالة</th><th>شهر الإصدار</th></tr></thead><tbody>`;
  rows.forEach(({inv,g})=> html+=`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(inv.customerMobile||"—")}</td><td>${esc(g.tailor||"—")}</td><td>${fmtSar(garmentNetSalePrice(g, inv))} ﷼</td><td>${STATUSES.find(s=>s.v===g.status)?.label||g.status}</td><td>${monthDisplay(inv.originMonth)}</td></tr>`);
  if(!rows.length) html+=`<tr><td colspan="7" style="text-align:center;">لا يوجد</td></tr>`;
  html += `</tbody></table>`;
  // the screen: the title and totals on the page, the table in its own card with one line per thobe; the print keeps the full table
  const periodText = periodLabel("noFabricWage");
  let screenOut = html.split(periodText).join(`<span style="white-space:nowrap;">${periodText}</span>`);
  screenOut = screenOut.replace(/<h2>/, '<h2 style="display:block;font-size:15px;line-height:1.6;">').replace(/<table[\s\S]*?<\/table>/, t=>`<div class="table-wrap">${t}</div>`);
  $("noFabricWageView").innerHTML = screenOut + `<button class="btn btn-ghost btn-sm" id="printNoFabricWageBtn" style="margin-top:10px;">طباعة التقرير</button>`;
  linifyTable($("noFabricWageView").querySelector("table"));
  refreshLucideIcons();
  $("printNoFabricWageBtn").addEventListener("click", ()=>{ printHtml(html); });
}
// every money-out that counts as an expense, as {cat, sub, amount, date}: recorded expenses, plus (optional)
// the bank fee on card payments and payment vouchers — those two never showed here before
function expenseReportEntries(includeOther){
  const out = [];
  state.expenses.forEach(e=>{
    const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
    const box = e.sourceBoxId ? findCashBox(e.sourceBoxId) : null;
    out.push({cat: cat ? cat.label : "بدون تصنيف", sub: e.subItemLabel || "بدون بند فرعي", amount: e.amount||0, date: e.date, no: e.voucherNo,
      party: [e.paidTo, e.storeName].filter(Boolean).join(" — "), notes: e.notes||"", by: e.recordedBy||"", box: box ? `${box.owner} — ${box.name}` : "", invNo: e.invoiceNumber||""});
  });
  if(includeOther){
    (typeof allCardPayments==="function" ? allCardPayments() : []).forEach(p=>{
      const fee = networkFeeOf(p); if(fee>0.001) out.push({cat:"عمولة الشبكة", sub: p.cardType==="visa" ? "فيزا / ماستر" : "مدى", amount: fee, date: p.date, party:"البنك", notes: p.networkReceiptNo ? `سند شبكة ${p.networkReceiptNo}` : "", by: p.recordedBy||""});
    });
    (state.vouchers||[]).filter(v=>v.type==="payment").forEach(v=>{ const box = v.boxId ? findCashBox(v.boxId) : null;
      out.push({cat:"سندات صرف", sub: v.reason || v.party || "بدون بيان", amount: v.amount||0, date: v.date, no: v.voucherNo, party: v.party||"", notes: v.reason||"", by: v.recordedBy||"", box: box ? `${box.owner} — ${box.name}` : ""}); });
  }
  return out;
}
function refreshExpenseSubFilters(){
  const catSel = $("expSubCatFilter"), subSel = $("expSubItemFilter"); if(!catSel || !subSel) return;
  const entries = expenseReportEntries($("expSubIncludeOther") ? $("expSubIncludeOther").checked : true);
  const cats = [...new Set(state.expenseCategories.map(c=>c.label).concat(entries.map(e=>e.cat)))];
  const curCat = catSel.value, curSub = subSel.value;
  catSel.innerHTML = `<option value="">كل التصنيفات</option>` + cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("");
  catSel.value = cats.includes(curCat) ? curCat : "";
  const subs = [...new Set(entries.filter(e=> !catSel.value || e.cat===catSel.value).map(e=>e.sub)
    .concat(catSel.value ? ((state.expenseCategories.find(c=>c.label===catSel.value)||{}).subItems||[]).map(s=>s.label) : []))];
  subSel.innerHTML = `<option value="">كل البنود</option>` + subs.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join("");
  subSel.value = subs.includes(curSub) ? curSub : "";
}
function showExpenseSubItemsReport(){
  refreshExpenseSubFilters();
  const fCat = ($("expSubCatFilter")||{}).value || "", fSub = ($("expSubItemFilter")||{}).value || "";
  const includeOther = $("expSubIncludeOther") ? $("expSubIncludeOther").checked : true;
  if(($("expSubMode")||{}).value==="detail") return showExpenseDetailReport(fCat, fSub, includeOther);
  const groups = {};
  expenseReportEntries(includeOther).forEach(e=>{
    if(!dateMatchesPeriod("expSub", e.date)) return;
    if(fCat && e.cat!==fCat) return;
    if(fSub && e.sub!==fSub) return;
    const key = e.cat+"|"+e.sub;
    if(!groups[key]) groups[key] = {catLabel:e.cat, subLabel:e.sub, count:0, total:0, nos:[]};
    groups[key].count++; groups[key].total += e.amount; if(e.no) groups[key].nos.push(e.no);
  });
  const list = Object.values(groups).sort((a,b)=> a.catLabel.localeCompare(b.catLabel) || b.total-a.total);
  const grandTotal = list.reduce((a,g)=>a+g.total,0), grandCount = list.reduce((a,g)=>a+g.count,0);
  const title = `تقرير المصروفات حسب البند الفرعي — ${periodLabel("expSub")}${fCat?` — ${esc(fCat)}`:""}${fSub?` / ${esc(fSub)}`:""}`;
  let html = `<h2>${title}</h2>`;
  html += `<p>إجمالي المصروفات: <b>${fmtSar(grandTotal)} ﷼</b> — عددها: <b>${grandCount}</b></p>`;
  html += `<table><thead><tr><th>التصنيف</th><th>البند الفرعي</th><th>عدد المصروفات</th><th>الإجمالي</th><th>أرقام سندات الصرف</th></tr></thead><tbody>`;
  // a subtotal line under each category when it has more than one sub-item
  const cats = [...new Set(list.map(g=>g.catLabel))];
  cats.forEach(c=>{
    const lines = list.filter(g=>g.catLabel===c);
    lines.forEach(g=> html+=`<tr><td>${esc(g.catLabel)}</td><td>${esc(g.subLabel)}</td><td>${g.count}</td><td>${fmtSar(g.total)} ﷼</td><td style="font-size:11.5px;">${g.nos.length ? g.nos.slice().sort((a,b)=>a-b).join("، ") : "—"}</td></tr>`);
    if(lines.length>1) html+=`<tr style="font-weight:700;background:var(--surface2);"><td colspan="2">مجموع ${esc(c)}</td><td>${lines.reduce((a,g)=>a+g.count,0)}</td><td>${fmtSar(lines.reduce((a,g)=>a+g.total,0))} ﷼</td><td></td></tr>`;
  });
  if(!list.length) html+=`<tr><td colspan="5" style="text-align:center;">لا يوجد</td></tr>`;
  else html+=`<tr style="font-weight:800;border-top:2px solid var(--border);"><td colspan="2">الإجمالي</td><td>${grandCount}</td><td>${fmtSar(grandTotal)} ﷼</td><td></td></tr>`;
  html += `</tbody></table>`;
  html += `<p class="sub" style="margin-top:6px;">لا يدخل في هذا التقرير: الرواتب والسلف، والمشتريات، وسداد الموردين والدائنين، والتحويلات بين الصناديق — لها تقاريرها الخاصة.</p>`;
  // the screen: one line per sub-item (category, sub-item, total, arrow); the count and the voucher numbers open under the line;
  // the print keeps the full table
  const nosOf = g=> g.nos.length ? g.nos.slice().sort((a,b)=>a-b).join("، ") : "—";
  let body = "";
  cats.forEach(c=>{
    const lines = list.filter(g=>g.catLabel===c);
    lines.forEach(g=> body += `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${esc(g.catLabel)}</td><td>${esc(g.subLabel)}</td><td class="debt-desk">${g.count}</td><td class="amt-cell">${fmtSar(g.total)} ﷼</td><td class="debt-desk" style="text-align:right;"><span dir="ltr">${nosOf(g)}</span></td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="6"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`عدد المصروفات: ${g.count}`, `أرقام سندات الصرف: ${nosOf(g)}`])}</div></td></tr>`);
    if(lines.length>1) body += `<tr class="line-desk-none" style="font-weight:700;background:var(--surface2);"><td colspan="2">مجموع ${esc(c)}</td><td class="debt-desk">${lines.reduce((a,g)=>a+g.count,0)}</td><td class="amt-cell">${fmtSar(lines.reduce((a,g)=>a+g.total,0))} ﷼</td><td class="debt-desk"></td><td class="debt-arrow"></td></tr>`;
  });
  if(!list.length) body += `<tr><td colspan="6" style="text-align:center;">لا يوجد</td></tr>`;
  else body += `<tr class="line-desk-none" style="font-weight:800;border-top:2px solid var(--border);"><td colspan="2">الإجمالي</td><td class="debt-desk">${grandCount}</td><td class="amt-cell">${fmtSar(grandTotal)} ﷼</td><td class="debt-desk"></td><td class="debt-arrow"></td></tr>`;
  const screenTable = `<table class="exs-table"><thead><tr><th>التصنيف</th><th>البند الفرعي</th><th class="debt-desk">عدد المصروفات</th><th>الإجمالي</th><th class="debt-desk">أرقام سندات الصرف</th><th></th></tr></thead><tbody>${body}</tbody></table>`;
  const screenHtml = html.replace(/<table>[\s\S]*?<\/table>/, `<div class="table-wrap">${screenTable}</div>`);
  $("expenseSubItemsReportView").innerHTML = screenHtml + `<button class="btn btn-ghost btn-sm" id="printExpenseSubItemsBtn" style="margin-top:10px;">طباعة التقرير</button>`;
  $("printExpenseSubItemsBtn").addEventListener("click", ()=>{ printHtml(html); });
}
// every expense on its own line, in date order, with who/where/why — then a per-category total
function showExpenseDetailReport(fCat, fSub, includeOther){
  const rows = expenseReportEntries(includeOther).filter(e=> dateMatchesPeriod("expSub", e.date) && (!fCat || e.cat===fCat) && (!fSub || e.sub===fSub))
    .sort((a,b)=> (a.date||"").localeCompare(b.date||"") || (a.no||0)-(b.no||0));
  const total = rows.reduce((a,e)=>a+e.amount,0);
  const byCat = {};
  rows.forEach(e=>{ const c = byCat[e.cat] || (byCat[e.cat] = {count:0, total:0}); c.count++; c.total += e.amount; });
  const title = `تقرير المصروفات التفصيلي — ${periodLabel("expSub")}${fCat?` — ${esc(fCat)}`:""}${fSub?` / ${esc(fSub)}`:""}`;
  let html = `<h2>${title}</h2>`;
  html += `<p>إجمالي المصروفات: <b>${fmtSar(total)} ﷼</b> — عددها: <b>${rows.length}</b></p>`;
  html += `<table><thead><tr><th>التاريخ</th><th>سند صرف</th><th>التصنيف</th><th>البند</th><th>دفع لمن</th><th>البيان</th><th>الصندوق</th><th>سجّله</th><th>المبلغ</th></tr></thead><tbody>`;
  rows.forEach(e=> html += `<tr><td style="white-space:nowrap;">${e.date||"—"}</td><td>${e.no||"—"}</td><td>${esc(e.cat)}</td><td>${esc(e.sub)}</td><td>${esc(e.party||"—")}${e.invNo?`<br><span style="font-size:10.5px;">فاتورة ${esc(e.invNo)}</span>`:""}</td><td style="font-size:11.5px;">${esc(e.notes||"—")}</td><td style="font-size:11.5px;">${esc(e.box||"—")}</td><td>${esc(e.by||"—")}</td><td style="white-space:nowrap;">${fmtSar(e.amount)} ﷼</td></tr>`);
  if(!rows.length) html += `<tr><td colspan="9" style="text-align:center;">لا يوجد</td></tr>`;
  html += `</tbody>${rows.length?`<tfoot><tr style="font-weight:800;"><td colspan="8">الإجمالي (${rows.length})</td><td style="white-space:nowrap;">${fmtSar(total)} ﷼</td></tr></tfoot>`:""}</table>`;
  if(rows.length){
    html += `<h3 style="margin:14px 0 6px;font-size:13px;">المجموع حسب التصنيف</h3><table style="max-width:520px;"><thead><tr><th>التصنيف</th><th>العدد</th><th>المبلغ</th></tr></thead><tbody>` +
      Object.entries(byCat).sort((a,b)=>b[1].total-a[1].total).map(([c,v])=>`<tr><td>${esc(c)}</td><td>${v.count}</td><td>${fmtSar(v.total)} ﷼</td></tr>`).join("") +
      `</tbody><tfoot><tr style="font-weight:700;"><td>الإجمالي</td><td>${rows.length}</td><td>${fmtSar(total)} ﷼</td></tr></tfoot></table>`;
  }
  html += `<p class="sub" style="margin-top:6px;">لا يدخل في هذا التقرير: الرواتب والسلف، والمشتريات، وسداد الموردين والدائنين، والتحويلات بين الصناديق — لها تقاريرها الخاصة.</p>`;
  // the screen: the title and totals sit on the page, each table in its own card; the period never splits
  const periodText = periodLabel("expSub");
  let screenOut = html.split(periodText).join(`<span style="white-space:nowrap;">${periodText}</span>`);
  screenOut = screenOut.replace(/<h2>/, '<h2 style="display:block;font-size:15px;line-height:1.6;">').split('<table style="max-width:520px;">').join('<table style="width:100%;">');
  screenOut = screenOut.replace(/<table[\s\S]*?<\/table>/g, t=>`<div class="table-wrap">${t}</div>`);
  $("expenseSubItemsReportView").innerHTML = screenOut + `<button class="btn btn-ghost btn-sm" id="printExpenseSubItemsBtn" style="margin-top:10px;">طباعة التقرير</button>`;
  // the screen's detail table: one line per expense (date, voucher, amount, arrow); the print keeps the full table
  linifyTable($("expenseSubItemsReportView").querySelector("table"));
  $("printExpenseSubItemsBtn").addEventListener("click", ()=>{ printHtml(html); });
}
// a ready (or stuck) thobe gets the pick-up reminder; one still in production gets where it stands
function undeliveredWaMessage(inv, g){
  if(g.status==="جاهز" || g.status==="معلقة") return buildReminderMessage(inv, g);
  const stage = STATUSES.find(s=>s.v===g.status)?.label || g.status;
  return `مرحباً ${inv.customerName||""}،\nنطمّنك إن ثوبك (فاتورة رقم ${inv.number} — ${g.fabricType}) حالياً بمرحلة «${stage}»${inv.expectedDeliveryDate?`، وموعد التسليم المتوقع ${inv.expectedDeliveryDate}`:""}، ونبلغك أول ما يصير جاهز.\n\n${state.settings.shopName||"محلنا"}`;
}
function printUndelivered(){
  const rows=[];
  state.invoices.forEach(inv=>{
    if(!dateMatchesPeriod("undel", inv.date, inv.originMonth)) return;
    inv.garments.forEach(g=>{ if(g.status!=="تسليم"&&g.status!=="ملغي") rows.push({inv,g}); });
  });
  const head = `<h2>تقرير الثياب غير المسلّمة — ${periodLabel("undel")}</h2>`;
  const cols = `<th>رقم الفاتورة</th><th>المستفيد</th><th>الجوال</th><th>نوع القماش</th><th>الخياط</th><th>السعر</th><th>الحالة</th><th>شهر الإصدار</th>`;
  const rowHtml = ({inv,g}, withWa)=> `<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(inv.customerMobile||"—")}${withWa && inv.customerMobile ? ` <a href="${waLink(inv.customerMobile, undeliveredWaMessage(inv, g))}" target="_blank" class="icon-btn" title="إرسال تذكير واتساب"><i data-lucide="message-circle"></i></a>` : ""}</td><td>${esc(g.fabricType)}</td><td>${esc(g.tailor||"—")}</td><td>${fmtSar(garmentNetSalePrice(g, inv))} ﷼</td><td>${STATUSES.find(s=>s.v===g.status)?.label||g.status}</td><td>${monthDisplay(inv.originMonth)}</td></tr>`;
  // on screen: 25 garments a page; the printed copy has all of them
  const PER_PAGE = 25;
  const pages = Math.max(1, Math.ceil(rows.length/PER_PAGE));
  window.undelPageIdx = Math.min(Math.max(0, window.undelPageIdx||0), pages-1);
  const pageStart = window.undelPageIdx*PER_PAGE;
  // a garment row repeats the invoice number, customer and mobile only on the first row of its invoice
  const rowsHtml = (list, withWa, offset)=> list.map((r,k)=>{
    const i = offset+k; let h = rowHtml(r, withWa);
    if(i>0 && rows[i-1].inv.id===r.inv.id) h = h.replace(/^<tr>(?:<td[^>]*>[\s\S]*?<\/td>){3}/, '<tr><td></td><td></td><td></td>');
    return h;
  }).join("");
  const table = withWa => `<table><thead><tr>${cols}</tr></thead><tbody>${withWa ? rowsHtml(rows.slice(pageStart, pageStart+PER_PAGE), true, pageStart) : rowsHtml(rows, false, 0)}${rows.length ? "" : `<tr><td colspan="8">لا يوجد</td></tr>`}</tbody></table><p>إجمالي: ${rows.length}</p>`;
  window.undelPageGo = d=>{ window.undelPageIdx = (window.undelPageIdx||0)+d; printUndelivered(); };
  const pager = pages>1 ? `<div style="display:flex;gap:8px;align-items:center;margin-top:8px;"><button class="btn btn-ghost btn-sm" ${window.undelPageIdx<=0?"disabled":""} onclick="undelPageGo(-1)">السابق</button><span class="sub">صفحة ${window.undelPageIdx+1} من ${pages}</span><button class="btn btn-ghost btn-sm" ${window.undelPageIdx>=pages-1?"disabled":""} onclick="undelPageGo(1)">التالي</button></div>` : "";
  const html = head + table(false); // the printed copy has no WhatsApp icons
  // the screen: every garment on its own line (the invoice number is repeated on each line); the print keeps the full table
  const screenRows = list=> list.map(r=> rowHtml(r, true)).join("");
  // the title sits above the card; the period never splits onto two lines
  const screenHead = `<h2 style="display:block;font-size:15px;line-height:1.6;">تقرير الثياب غير المسلّمة — <span style="white-space:nowrap;">${periodLabel("undel")}</span></h2>`;
  const screenTable2 = `<table class="und-table"><thead><tr>${cols}</tr></thead><tbody>${rows.length ? screenRows(rows.slice(pageStart, pageStart+PER_PAGE)) : `<tr><td colspan="8">لا يوجد</td></tr>`}</tbody></table>`;
  $("undeliveredReportView").innerHTML = `${screenHead}<div class="table-wrap">${screenTable2}</div><p>إجمالي: ${rows.length}</p>${pager}<button class="btn btn-ghost btn-sm" id="printUndeliveredNowBtn" style="margin-top:10px;">طباعة</button>`;
  linifyTable($("undeliveredReportView").querySelector(".und-table"));
  refreshLucideIcons();
  $("printUndeliveredNowBtn").addEventListener("click", ()=>{ printHtml(html); });
}
function printCustomers(){
  const filter=$("customerFilter").value;
  const customers = getCustomers().filter(c=>customerMatchesFilter(c, filter));
  let html = `<h2>قائمة المستفيدين — ${CUSTOMER_FILTER_LABELS[filter]||filter}</h2><table><thead><tr><th>اسم المستفيد</th><th>رقم الجوال</th><th>آخر فاتورة</th><th>عدد الفواتير</th></tr></thead><tbody>`;
  customers.forEach(c=> html+=`<tr><td>${esc(c.name)}</td><td>${c.mobile}</td><td>${c.lastDate||"—"}</td><td>${c.count}</td></tr>`);
  if(!customers.length) html+=`<tr><td colspan="4">لا يوجد</td></tr>`;
  html += `</tbody></table>`; printHtml(html);
}
function exportCustomersCsv(){
  const filter=$("customerFilter").value;
  const customers = getCustomers().filter(c=>customerMatchesFilter(c, filter));
  const rows=[["اسم المستفيد","رقم الجوال","آخر فاتورة","عدد الفواتير"]];
  customers.forEach(c=> rows.push([c.name,c.mobile,c.lastDate||"",c.count]));
  const csv="\uFEFF"+rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8;"}); const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download="customers-"+filter+".csv"; a.click();
}
function buildCsvString(){
  const rows=[["رقم الفاتورة","المستفيد","الجوال","التاريخ","شهر الإصدار","نوع القماش","تطريز","سعر البيع","تكلفة الثوب","الحالة","الخياط","رقم إيصال التسليم"]];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    rows.push([inv.number, inv.customerName||"", inv.customerMobile||"", inv.date, inv.originMonth, g.fabricType, g.hasEmbroidery?("نعم - "+g.embroideryPrice):"لا", garmentNetSalePrice(g, inv), garmentCostFor(g,inv).toFixed(2), g.status, g.tailor||"", deliveryReceiptOf(inv,g)==="—" ? "" : deliveryReceiptOf(inv,g)]);
  }));
  return "\uFEFF"+rows.map(r=>r.map(c=>`"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
}
function exportCsv(){
  const blob=new Blob([buildCsvString()],{type:"text/csv;charset=utf-8;"}); const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download="khayyat-alwatani-invoices.csv"; a.click();
  showToast("تم تصدير ملف CSV");
}
function showToast(msg){ const t=$("toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.remove("show"),2200); }
function showConfirm(message){
  holdServerUpdates();
  return new Promise(resolve=>{
    $("confirmModalText").textContent = message;
    $("confirmModalOverlay").classList.remove("hidden");
    const yesBtn=$("confirmModalYes"), noBtn=$("confirmModalNo");
    function cleanup(v){
      $("confirmModalOverlay").classList.add("hidden");
      yesBtn.removeEventListener("click", onYes); noBtn.removeEventListener("click", onNo);
      resolve(v); releaseServerUpdates();
    }
    function onYes(){ cleanup(true); }
    function onNo(){ cleanup(false); }
    yesBtn.addEventListener("click", onYes); noBtn.addEventListener("click", onNo);
  });
}
// sha256Hex() comes from print-einvoice.js
// the deposit bypass code counts only while it has a hash and (for a timed code) its end time hasn't passed
function depositBypassActive(){
  const s = state.settings;
  if(!s.depositBypassHash) return false;
  if(s.depositBypassMode==="hours" && (!s.depositBypassExpiresAt || new Date(s.depositBypassExpiresAt).getTime() <= serverNowMs())) return false;
  return true;
}
function depositBypassStatusText(){
  const s = state.settings;
  if(!depositBypassActive()) return s.depositBypassHash ? "انتهت مدة الكود — اكتب كود جديد" : "ما فيه كود — ما يقدر أحد يتجاوز العربون";
  if(s.depositBypassMode==="hours"){
    const end = new Date(s.depositBypassExpiresAt);
    return `✓ كود مفعّل لين ${end.toLocaleString("ar-SA-u-ca-gregory-nu-latn",{dateStyle:"short",timeStyle:"short"})}`;
  }
  return "✓ كود مفعّل — لمرة وحدة";
}
// asks for a code in the password modal; resolves true only when check(code) passes
function askForCode(message, placeholder, errorText, check){
  holdServerUpdates();
  return new Promise(resolve=>{
    const input=$("passwordModalInput"), err=$("passwordModalError"), yesBtn=$("passwordModalYes"), noBtn=$("passwordModalNo");
    const oldPh = input.placeholder, oldErr = err.textContent;
    $("passwordModalText").textContent = message;
    input.value = ""; input.placeholder = placeholder; err.textContent = errorText; err.style.display = "none";
    $("passwordModalOverlay").classList.remove("hidden"); input.focus();
    function cleanup(v){
      $("passwordModalOverlay").classList.add("hidden"); input.placeholder = oldPh; err.textContent = oldErr; input.value = "";
      yesBtn.removeEventListener("click", onYes); noBtn.removeEventListener("click", onNo); input.removeEventListener("keydown", onKey);
      resolve(v); releaseServerUpdates();
    }
    async function onYes(){ if(await check(input.value.trim())) cleanup(true); else { err.style.display = ""; input.value=""; input.focus(); } }
    function onNo(){ cleanup(false); }
    function onKey(e){ if(e.key==="Enter") onYes(); }
    yesBtn.addEventListener("click", onYes); noBtn.addEventListener("click", onNo); input.addEventListener("keydown", onKey);
  });
}
function confirmWithPassword(message){
  holdServerUpdates();
  return new Promise(resolve=>{
    $("passwordModalText").textContent = message;
    $("passwordModalInput").value = "";
    $("passwordModalError").style.display = "none";
    $("passwordModalOverlay").classList.remove("hidden");
    $("passwordModalInput").focus();
    const yesBtn=$("passwordModalYes"), noBtn=$("passwordModalNo"), input=$("passwordModalInput");
    function cleanup(v){
      $("passwordModalOverlay").classList.add("hidden");
      yesBtn.removeEventListener("click", onYes); noBtn.removeEventListener("click", onNo); input.removeEventListener("keydown", onKey);
      resolve(v); releaseServerUpdates();
    }
    async function onYes(){
      try{
        const cred = firebase.auth.EmailAuthProvider.credential(currentUser.authEmail, input.value);
        await fbAuth.currentUser.reauthenticateWithCredential(cred);
        cleanup(true);
      }catch(e){ $("passwordModalError").style.display = ""; input.value=""; input.focus(); }
    }
    function onNo(){ cleanup(false); }
    function onKey(e){ if(e.key==="Enter") onYes(); }
    yesBtn.addEventListener("click", onYes); noBtn.addEventListener("click", onNo); input.addEventListener("keydown", onKey);
  });
}

// ---------------- users ----------------
// the users as name buttons (like the payroll page); picking one opens only his settings
let usersSelected = "";
function selectUserEdit(username){ usersSelected = username; renderUsers(); }
function renderUsers(){
  const managerCount = state.users.filter(u=>u.role==="مدير").length;
  if(usersSelected && !state.users.some(u=>u.username===usersSelected)) usersSelected = "";
  const chips = `<div class="payroll-chips">${state.users.map(u=>`<button type="button" class="payroll-chip${u.username===usersSelected?" active":""}" onclick="selectUserEdit('${u.username.replace(/\\/g,"\\\\").replace(/'/g,"\\'")}')">
      <span class="pc-avatar">${esc((u.username||"?").trim().charAt(0).toUpperCase())}</span>
      <span class="pc-text"><b>${esc(u.username)}</b><small>${esc(u.role)}</small></span></button>`).join("")}</div>`;
  if(!usersSelected){ $("usersList").innerHTML = chips + `<p class="sub">اختر مستخدم عشان تفتح بياناته: الاسم وكلمة المرور والدور والراتب أو الأجور والصلاحيات.</p>`; return; }
  $("usersList").innerHTML = chips + state.users.map((u,i)=>{
    if(u.username!==usersSelected) return "";
    const isLastManager = u.role==="مدير" && managerCount<=1;
    return `<div class="user-row"><div class="row-3" style="margin-bottom:0;align-items:end;">
        <div class="field" style="margin-bottom:0;"><label>اسم المستخدم</label><input type="text" class="edit-username" data-idx="${i}" value="${u.username}"></div>
        <div class="field" style="margin-bottom:0;"><label>كلمة مرور جديدة</label><input type="text" class="edit-password" data-idx="${i}" value="" placeholder="اتركه فارغاً لعدم تغيير كلمة المرور"></div>
        <div class="field" style="margin-bottom:0;"><label>الدور</label><select class="edit-role" data-idx="${i}"><option value="محاسب" ${u.role==="محاسب"?"selected":""}>محاسب</option><option value="كاشير" ${u.role==="كاشير"?"selected":""}>كاشير</option><option value="خياط" ${u.role==="خياط"?"selected":""}>خياط</option><option value="فاحص جودة" ${u.role==="فاحص جودة"?"selected":""}>فاحص جودة</option><option value="مدير" ${u.role==="مدير"?"selected":""}>مدير</option></select></div>
      </div>
      ${u.role==="خياط" ? `<div class="row-2" style="margin-top:8px;">
        <div class="field" style="margin-bottom:0;"><label>القدرة الإنتاجية اليومية (ثوب/يوم)</label><input type="number" class="edit-capacity" data-idx="${i}" min="0" value="${u.dailyCapacity||""}" placeholder="مثلاً: 5"></div>
        <div class="field" style="margin-bottom:0;"><label>القدرة الإنتاجية الموسمية (قطعة) — تُضاف تلقائياً لطاقة أي موسم نشط</label><input type="number" class="edit-season-capacity" data-idx="${i}" min="0" value="${u.productionCapacity||""}" placeholder="مثلاً: 100"></div>
      </div>
      <div class="row-3" style="margin-top:8px;">
        <div class="field" style="margin-bottom:0;"><label>أجرة تفصيل رجال (ريال/ثوب)</label><input type="number" class="edit-wage-men" data-idx="${i}" min="0" value="${u.wageMen||""}" placeholder="0"></div>
        <div class="field" style="margin-bottom:0;"><label>أجرة تفصيل ولادي (ريال/ثوب)</label><input type="number" class="edit-wage-child" data-idx="${i}" min="0" value="${u.wageChild||""}" placeholder="0"></div>
        <div class="field" style="margin-bottom:0;"><label>أجرة تفصيل طفل (ريال/ثوب)</label><input type="number" class="edit-wage-childsmall" data-idx="${i}" min="0" value="${u.wageChildSmall||""}" placeholder="0"></div>
      </div>
      <div class="note-box" style="margin-top:8px;">أجرة الخياط تُحسب تلقائياً حسب فئة كل ثوب أكمله هذا الشهر × السعر المحدد له أعلاه — كل خياط له أسعاره الخاصة. لو ما حددت له سعر فئة معيّنة، يُستخدم مؤقتاً "السعر الافتراضي" من إعدادات التكلفة أعلاه.</div>` : `
      <div class="row-3" style="margin-top:8px;">
        <div class="field" style="margin-bottom:0;"><label>الراتب الأساسي (ريال)</label><input type="number" class="edit-basesalary" data-idx="${i}" min="0" value="${u.baseSalary||""}" placeholder="0"></div>
        <div class="field" style="margin-bottom:0;"><label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" class="edit-commission" data-idx="${i}" ${u.commissionEnabled?"checked":""}> تفعيل عمولة</label></div>
        <div class="field" style="margin-bottom:0;"><label>قيمة العمولة لكل ثوب (ريال)</label><input type="number" class="edit-commrate" data-idx="${i}" min="0" value="${u.commissionRate||""}" placeholder="0"></div>
      </div>`}
      <div class="row-2" style="margin-top:8px;">
        <div class="field" style="margin-bottom:0;"><label>تاريخ بداية العمل (تُمنع السلف قبل إقفال أول شهر عمل)</label><input type="date" class="edit-joined" data-idx="${i}" value="${u.joinedDate||""}"></div>
        <div class="field" style="margin-bottom:0;"><label>جوال الموظف (لإرسال التقارير واتساب)</label><input type="tel" class="edit-mobile" data-idx="${i}" value="${esc(u.mobile||"")}" placeholder="05xxxxxxxx" maxlength="10" inputmode="numeric"></div>
      </div>
      <div class="row-3" style="margin-top:8px;">
        <div class="field" style="margin-bottom:0;"><label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" class="edit-discount-enabled" data-idx="${i}" ${u.discountEnabled?"checked":""}> تفعيل صلاحية الخصم</label></div>
        <div class="field" style="margin-bottom:0;"><label>نوع الحد</label><select class="edit-discount-type" data-idx="${i}"><option value="amount" ${u.discountType==="amount"?"selected":""}>مبلغ ثابت</option><option value="percent" ${u.discountType==="percent"?"selected":""}>نسبة %</option></select></div>
        <div class="field" style="margin-bottom:0;"><label>قيمة الحد</label><input type="number" class="edit-discount-value" data-idx="${i}" min="0" value="${u.discountValue||""}" placeholder="0"></div>
      </div>
      ${u.role==="محاسب" ? `<div class="field" style="margin:8px 0 0;"><label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" class="edit-approve-payedits" data-idx="${i}" ${u.approvePaymentEdits?"checked":""}> يوافق على طلبات تعديل دفعات الفواتير (تجيه في البريد مع المدير)</label></div>` : ""}
      <div class="actions-row" style="margin-top:8px;">
        <button class="btn btn-ghost btn-sm" onclick="saveUserEdit(${i})">حفظ</button>
        ${isLastManager?`<span class="sub">لازم يبقى مدير واحد على الأقل</span>`:`<button class="btn btn-danger btn-sm" onclick="removeUser(${i})">حذف</button>`}
      </div></div>`;
  }).join("");
}
const REPORT_SECTION_DEFS = [
  {key:"fullLog", label:"السجل الشامل لكل الحركات"},
  {key:"search", label:"البحث والحالات + التطريز"},
  {key:"undelivered", label:"تقرير الثياب غير المسلّمة"},
  {key:"garmentInventory", label:"جرد الثياب حسب الحالة"},
  {key:"salesRanking", label:"الأكثر والأقل مبيعاً"},
  {key:"vatCalc", label:"حاسبة الضريبة"},
  {key:"returns", label:"المرتجعات والفواتير المحذوفة"},
  {key:"customers", label:"تقرير المستفيدين"},
  {key:"daily", label:"التقرير اليومي"},
  {key:"missingReceipt", label:"فواتير بدون رقم سند"},
  {key:"tailorMonthly", label:"تقرير الخياط الشهري"},
  {key:"broadcastCampaign", label:"قوائم البث والعروض الخاصة"},
  {key:"stuckInvoices", label:"الثياب المتعثرة (7 أيام من الجاهزية)"},
];
const EDITABLE_ROLES = ["مدير","محاسب","كاشير"];
const SETTINGS_TABS = ["settingsShop","settingsFinance","settingsUsers","settingsProducts","settingsMarketing"];
// one role at a time (buttons on top), each menu group a box with its count and «all / none», and a
// search box — it was every role × every screen in one long column
let permEditorRole = null, permEditorQuery = "";
function renderPermissionsEditor(){
  const el = $("permissionsEditor");
  if(!el || !currentUser || currentUser.role!=="مدير") return;
  if(!EDITABLE_ROLES.includes(permEditorRole)) permEditorRole = EDITABLE_ROLES[0];
  const role = permEditorRole, perm = state.permissions[role] || {tabs:[],reportSections:[]};
  const locked = tab=> role==="مدير" && SETTINGS_TABS.includes(tab);
  const q = permEditorQuery.trim();
  const roleBtns = EDITABLE_ROLES.map(r=>{ const n = (state.permissions[r]||{tabs:[]}).tabs.length;
    return `<button class="btn btn-sm ${r===role?"btn-gold":"btn-ghost"}" onclick="permEditorRole='${r}'; renderPermissionsEditor();">${r} <span style="opacity:.75;font-size:11px;">(${n})</span></button>`; }).join(" ");
  const groupsHtml = NAV_GROUPS.map((group,gi)=>{
    const items = group.items.filter(it=> !q || it.label.includes(q));
    if(!items.length) return "";
    const on = group.items.filter(it=> perm.tabs.includes(it.tab)).length;
    return `<div class="garment-card" style="margin:0;padding:10px 12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
        <b style="font-size:13px;">${group.title} <span class="sub" style="font-size:11px;font-weight:400;">${on}/${group.items.length}</span></b>
        <span style="white-space:nowrap;"><button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px;" onclick="setPermGroup(${gi}, true)">الكل</button> <button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px;" onclick="setPermGroup(${gi}, false)">لا شي</button></span>
      </div>
      ${items.map(it=>{ const checked = perm.tabs.includes(it.tab), lk = locked(it.tab);
        return `<label style="display:flex;align-items:center;gap:6px;margin:4px 0;font-size:13px;cursor:${lk?"default":"pointer"};"><input type="checkbox" class="perm-tab" data-role="${role}" data-tab="${it.tab}" ${checked?"checked":""} ${lk?"disabled":""} style="width:16px;height:16px;flex:0 0 auto;margin:0;padding:0;"><i data-lucide="${navIcon(it.tab)}" style="width:14px;height:14px;flex:0 0 auto;"></i> <span style="flex:1;">${it.label}</span>${lk?` <span style="color:var(--muted);font-size:10.5px;">(ثابت للمدير)</span>`:""}</label>`; }).join("")}
    </div>`; }).join("");
  el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px;">${roleBtns}
      <input type="text" id="permEditorSearch" placeholder="ابحث عن شاشة…" value="${esc(permEditorQuery)}" style="flex:1;min-width:140px;max-width:260px;margin-inline-start:auto;"></div>
    <p class="sub" style="margin:0 0 8px;">الصلاحيات المعروضة لدور <b>${role}</b> — اختر الشاشات اللي تظهر له.</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;">${groupsHtml || `<p class="sub">ما فيه شاشة بهذا الاسم.</p>`}</div>`;
  refreshLucideIcons();
  const search = $("permEditorSearch");
  search.addEventListener("input", ()=>{ permEditorQuery = search.value; const pos = search.selectionStart; renderPermissionsEditor(); const s2=$("permEditorSearch"); s2.focus(); s2.setSelectionRange(pos,pos); });
  document.querySelectorAll(".perm-tab").forEach(cb=> cb.addEventListener("change", ()=>{
    const role=cb.dataset.role, tab=cb.dataset.tab;
    const perm = state.permissions[role];
    if(cb.checked){ if(!perm.tabs.includes(tab)) perm.tabs.push(tab); }
    else { if(role==="مدير" && SETTINGS_TABS.includes(tab)) return; perm.tabs = perm.tabs.filter(t=>t!==tab); }
    saveState(); renderPermissionsEditor(); applyRolePermissions();
    logAudit("permission_changed", {role, tab, granted:cb.checked});
    showToast("تم تحديث الصلاحيات");
  }));
}
// a whole menu group on or off for the role being edited (the manager's settings screens stay on)
function setPermGroup(gi, on){
  const role = permEditorRole, perm = state.permissions[role], group = NAV_GROUPS[gi];
  if(!perm || !group) return;
  group.items.forEach(it=>{
    if(on){ if(!perm.tabs.includes(it.tab)) perm.tabs.push(it.tab); }
    else if(!(role==="مدير" && SETTINGS_TABS.includes(it.tab))) perm.tabs = perm.tabs.filter(t=>t!==it.tab);
  });
  saveState(); renderPermissionsEditor(); applyRolePermissions();
  logAudit("permission_changed", {role, group:group.title, granted:on});
  showToast(on ? `تم تفعيل كل «${group.title}» لـ${role}` : `تم إلغاء كل «${group.title}» لـ${role}`);
}
async function saveUserEdit(i){
  const username=document.querySelector(`.edit-username[data-idx="${i}"]`).value.trim();
  const newPassword=document.querySelector(`.edit-password[data-idx="${i}"]`).value; // blank = keep the existing password
  const role=document.querySelector(`.edit-role[data-idx="${i}"]`).value;
  if(!username){ showToast("أدخل اسم المستخدم"); return; }
  if(state.users.some((u,idx)=>idx!==i&&u.username===username)){ showToast("اسم المستخدم مستخدم من قبل"); return; }
  const managerCount = state.users.filter((u,idx)=>idx!==i&&u.role==="مدير").length + (role==="مدير"?1:0);
  if(managerCount<1){ showToast("لازم يبقى مدير واحد على الأقل"); return; }
  const oldUsername=state.users[i].username;
  const baseInp = document.querySelector(`.edit-basesalary[data-idx="${i}"]`);
  const baseSalary = baseInp ? (parseFloat(baseInp.value)||0) : 0;
  const commInp = document.querySelector(`.edit-commission[data-idx="${i}"]`);
  const commissionEnabled = commInp ? commInp.checked : false;
  const commRateInp = document.querySelector(`.edit-commrate[data-idx="${i}"]`);
  const commissionRate = commRateInp ? (parseFloat(commRateInp.value)||0) : 0;
  const discountEnabled = document.querySelector(`.edit-discount-enabled[data-idx="${i}"]`).checked;
  const discountType = document.querySelector(`.edit-discount-type[data-idx="${i}"]`).value;
  const discountValue = parseFloat(document.querySelector(`.edit-discount-value[data-idx="${i}"]`).value)||0;
  const capInp = document.querySelector(`.edit-capacity[data-idx="${i}"]`);
  const dailyCapacity = capInp ? (parseFloat(capInp.value)||0) : 0;
  const seasonCapInp = document.querySelector(`.edit-season-capacity[data-idx="${i}"]`);
  const productionCapacity = seasonCapInp ? (parseFloat(seasonCapInp.value)||0) : 0;
  const wageMenInp = document.querySelector(`.edit-wage-men[data-idx="${i}"]`);
  const wageMen = wageMenInp ? (parseFloat(wageMenInp.value)||0) : 0;
  const wageChildInp = document.querySelector(`.edit-wage-child[data-idx="${i}"]`);
  const wageChild = wageChildInp ? (parseFloat(wageChildInp.value)||0) : 0;
  const wageChildSmallInp = document.querySelector(`.edit-wage-childsmall[data-idx="${i}"]`);
  const wageChildSmall = wageChildSmallInp ? (parseFloat(wageChildSmallInp.value)||0) : 0;
  if(newPassword && newPassword.length<6){ showToast("كلمة المرور لازم تكون ٦ أحرف على الأقل"); return; }
  const prevUser = state.users[i];
  const joinedInp = document.querySelector(`.edit-joined[data-idx="${i}"]`);
  const joinedDate = joinedInp && joinedInp.value ? joinedInp.value : (prevUser.joinedDate||undefined);
  const mobileInp = document.querySelector(`.edit-mobile[data-idx="${i}"]`);
  const mobile = mobileInp ? mobileInp.value.trim() : (prevUser.mobile||"");
  if(mobile && !/^05\d{8}$/.test(mobile)){ showToast("جوال الموظف لازم يكون بصيغة 05XXXXXXXX"); return; }
  const apInp = document.querySelector(`.edit-approve-payedits[data-idx="${i}"]`);
  const approvePaymentEdits = role==="محاسب" && (apInp ? apInp.checked : !!prevUser.approvePaymentEdits);
  const updatedUser = {...prevUser, approvePaymentEdits, mobile, username,role,joinedDate,baseSalary,commissionEnabled,commissionRate,discountEnabled,discountType,discountValue,dailyCapacity,productionCapacity,wageMen,wageChild,wageChildSmall};
  if(newPassword){
    // client-side Firebase Auth can't set another account's password directly — create a fresh
    // login account carrying the new password and retire the old one
    const email = synthEmailForNewAccount();
    let uid;
    try{
      const cred = await secondaryAuth().createUserWithEmailAndPassword(email, newPassword);
      uid = cred.user.uid;
      await secondaryAuth().signOut();
    }catch(e){
      console.error("password reset — new auth account creation failed", e);
      showToast(e && e.code==="auth/weak-password" ? "كلمة المرور ضعيفة جداً" : "تعذّر تحديث كلمة المرور (" + (e && e.code || "بدون رمز") + ") — حاول مرة ثانية");
      return;
    }
    try{
      await ROLES_COL.doc(uid).set({role});
    }catch(e){
      console.error("role registration after password reset failed", e);
      if(e && e.code==="permission-denied"){
        alert("تعذّر تحديث كلمة المرور (permission-denied) — معرف حسابك:\n" + (fbAuth.currentUser ? fbAuth.currentUser.uid : "غير معروف"));
        return;
      }
      showToast("تعذّر تحديث كلمة المرور (" + (e && e.code || "بدون رمز") + ") — حاول مرة ثانية");
      return;
    }
    updatedUser.authUid = uid; updatedUser.authEmail = email;
  } else if(prevUser.authUid && role!==prevUser.role){
    try{ await ROLES_COL.doc(prevUser.authUid).set({role}); }
    catch(e){ console.error("role update failed", e); showToast("تعذّر تحديث الصلاحية — حاول مرة ثانية"); return; }
  }
  // the shop data is saved FIRST; the login name is repointed only once that has landed. The other way
  // round, a failed save left the username on the new login account while the user record still held
  // the old one — and nobody could log in with either password.
  const wasCurrent = currentUser && currentUser.username===oldUsername;
  state.users[i]=updatedUser;
  if(usersSelected===oldUsername) usersSelected = updatedUser.username; // a rename keeps his page open
  if(wasCurrent){ currentUser=state.users[i]; }
  normalizeState();
  const saved = await saveState();
  if(!saved){
    if(state.users[i] && state.users[i].username===updatedUser.username) state.users[i] = prevUser;
    if(wasCurrent) currentUser = state.users.find(u=>u.username===oldUsername) || currentUser;
    if(newPassword) await ROLES_COL.doc(updatedUser.authUid).delete().catch(()=>{});
    showToast("ما انحفظ التعديل — كلمة المرور والبيانات ما تغيّرت. حاول مرة ثانية");
    return;
  }
  if(wasCurrent){ $("curUserLbl").textContent=currentUser.username+" ("+currentUser.role+")"; applyRolePermissions(); }
  if(username!==oldUsername || newPassword){
    // a password change points the username at a brand-new synthetic email (new auth account) —
    // the login lookup has to be repointed even when the username itself didn't change, or the
    // new password silently can't be logged in with (it still resolves to the OLD account's email)
    try{
      await USERNAMES_COL.doc(username).set({authEmail: updatedUser.authEmail});
      if(username!==oldUsername) await USERNAMES_COL.doc(oldUsername).delete();
    }catch(e){ console.error("username/login-email update failed", e); showToast("انحفظ التعديل بس تعذّر تحديث بيانات الدخول — أعد حفظ كلمة المرور مرة ثانية"); return; }
  }
  // retire the OLD login account only after everything landed — deleting its roles/{uid} doc any
  // earlier can make the CURRENTLY signed-in admin fail isAdmin() mid-function (their own session is
  // still on the old uid until they log back in), rejecting that very saveState() call.
  if(newPassword && prevUser.authUid) await ROLES_COL.doc(prevUser.authUid).delete().catch(()=>{});
  showToast("تم حفظ التعديل"); // no renderAll() here on purpose — re-rendering the whole list would wipe unsaved edits typed into OTHER users' rows
}
async function removeUser(i){
  const managerCount = state.users.filter(u=>u.role==="مدير").length;
  if(state.users[i].role==="مدير" && managerCount<=1){ showToast("لازم يبقى مدير واحد على الأقل"); return; }
  if(!await showConfirm("متأكد تبي تحذف هذا المستخدم؟")) return;
  const removedUser = state.users[i];
  const removedUsername = removedUser.username, removedRole = removedUser.role;
  const wasCapacity = removedUser.productionCapacity||0;
  try{
    await USERNAMES_COL.doc(removedUsername).delete();
    if(removedUser.authUid) await ROLES_COL.doc(removedUser.authUid).delete();
  }catch(e){ console.error("failed to revoke removed user's login access", e); showToast("تعذّر إلغاء دخول المستخدم — حاول مرة ثانية"); return; }
  state.users.splice(i,1);
  saveState(); renderAll();
  logAudit("user_removed", {removedUsername, removedRole});
  showToast(wasCapacity>0 ? `تم حذف المستخدم — انخفضت الطاقة الإنتاجية للمواسم بمقدار ${wasCapacity} قطعة تلقائياً` : "تم حذف المستخدم");
}
async function addUser(){
  const username=$("newUserName").value.trim(), password=$("newUserPass").value, role=$("newUserRole").value;
  if(!username||!password){ showToast("أدخل اسم المستخدم وكلمة المرور"); return; }
  if(password.length<6){ showToast("كلمة المرور لازم تكون ٦ أحرف على الأقل"); return; }
  if(state.users.some(u=>u.username===username)){ showToast("اسم المستخدم موجود مسبقاً"); return; }
  const email = synthEmailForNewAccount();
  let uid;
  try{
    const cred = await secondaryAuth().createUserWithEmailAndPassword(email, password);
    uid = cred.user.uid;
    await secondaryAuth().signOut();
  }catch(e){
    console.error("new-user auth account creation failed", e);
    showToast(e && e.code==="auth/weak-password" ? "كلمة المرور ضعيفة جداً" : "تعذّر إنشاء حساب الدخول — حاول مرة ثانية");
    return;
  }
  try{
    await USERNAMES_COL.doc(username).set({authEmail: email});
    await ROLES_COL.doc(uid).set({role});
  }catch(e){
    console.error("failed to register username/role for new user", e);
    showToast("تعذّر تسجيل المستخدم الجديد — حاول مرة ثانية");
    return;
  }
  const newUser = {username,role,authUid:uid,authEmail:email,joinedDate:todayStr(),baseSalary:0,commissionEnabled:false,commissionRate:0,commissionThreshold:0,discountEnabled:false,discountType:"amount",discountValue:0,dailyCapacity:0,productionCapacity:0,wageMen:0,wageChild:0,wageChildSmall:0};
  state.users.push(newUser); ensureUserBoxes(username); usersSelected = username; // opens the new user's page
  // fully normalize before saving so the server copy already has every per-user default field —
  // otherwise the new user's OWN client would backfill a missing field locally on first login,
  // and every one of their writes afterward would be rejected by the rules' "users must be
  // unchanged for non-admins" check (they'd never be able to save anything, ever).
  normalizeState();
  // the message waits for the save — it said «added» while the save was still on its way
  const saved = await saveState(); renderAll();
  if(!saved){ showToast("ما انحفظ المستخدم الجديد — تأكد من الاتصال وحاول مرة ثانية"); return; }
  logAudit("user_added", {newUsername:username, role});
  $("newUserName").value=""; $("newUserPass").value=""; showToast("تم إضافة المستخدم");
}

// ---------------- backups ----------------
async function renderBackupsList(){
  const el = $("backupsList");
  if(!el) return;
  el.innerHTML = `<p class="sub">جاري التحميل...</p>`;
  try{
    const snap = await BACKUPS_COL.get();
    const dates = snap.docs.map(d=>d.id).filter(id=> !id.includes("__")).sort().reverse(); // "__" = a part of a backup
    if(!dates.length){ el.innerHTML = `<p class="sub">ما فيه نسخ محفوظة بعد.</p>`; return; }
    el.innerHTML = dates.map(d=>`<div class="garment-card" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <span>${d}</span>
      <button class="btn btn-ghost btn-sm restore-backup-btn" data-date="${d}">استرجاع هذي النسخة</button>
    </div>`).join("");
    el.querySelectorAll(".restore-backup-btn").forEach(btn=> btn.addEventListener("click", ()=> restoreBackup(btn.dataset.date)));
  }catch(e){ console.error("failed to list backups", e); el.innerHTML = `<p class="sub">تعذّر تحميل قائمة النسخ.</p>`; }
}

// ---------------- events ----------------
$("loginBtn").addEventListener("click", tryLogin);
$("loginPass").addEventListener("keydown", e=>{ if(e.key==="Enter") tryLogin(); });
$("firstSetupBtn").addEventListener("click", trySetupFirstAccount);
$("setupPassConfirm").addEventListener("keydown", e=>{ if(e.key==="Enter") trySetupFirstAccount(); });
$("logoutBtn").addEventListener("click", logout);
$("resetForGoLiveBtn").addEventListener("click", resetForGoLive);
$("hamburgerBtn").addEventListener("click", openNavDrawer);
$("globalSearchInput").addEventListener("input", renderGlobalSearchResults);
$("globalSearchInput").addEventListener("focus", renderGlobalSearchResults);
$("globalSearchInput").addEventListener("keydown", e=>{ if(e.key==="Escape"){ $("globalSearchResults").classList.remove("show"); e.target.blur(); } });
document.addEventListener("click", e=>{
  if(!e.target.closest(".global-search")) $("globalSearchResults").classList.remove("show");
});
$("quickMenuToggleBtn").addEventListener("click", ()=>{
  const bar = $("quickMenuBar");
  const open = bar.style.display==="none";
  bar.style.display = open ? "" : "none";
  // remembered on this device: once opened it stays open (after refresh and the next login too)
  try{ localStorage.setItem("quickMenuOpen", open ? "1" : "0"); }catch(e){}
  if(open) pinQuickMenuBar();
});
$("closeDrawerBtn").addEventListener("click", closeNavDrawer);
$("navDrawerOverlay").addEventListener("click", e=>{ if(e.target.id==="navDrawerOverlay") closeNavDrawer(); });
$("measModalBackdrop").addEventListener("click", closeMeasPanel);
$("invCount").addEventListener("input", ()=>{
  const n = parseInt($("invCount").value);
  if(!(n>=1)) return; // mid-typing (empty field) — wait for a real number
  setGarmentCount(Math.min(n, 50));
  if(!editingId) $("invDeliveryDate").value = formatDateInput(computeExpectedDeliveryDate(parseInt($("invCount").value)||1));
});
function renderCustomerAlert(mobile){ renderCustomerStandingAlerts(mobile, "customerAlertWrap"); }
$("custMobile").addEventListener("input", ()=>{
  renderCustomerPicker("custMobile","custName","custPickerWrap"); renderLoyaltyInfo();
  const mobile = $("custMobile").value.trim();
  $("custNewBadge").style.display = (/^[0-9]{10}$/.test(mobile) && !findCustomerByMobile(mobile)) ? "" : "none";
  if(!editingId) renderCustomerAlert(mobile); else { $("customerAlertWrap").style.display="none"; $("customerAlertWrap").innerHTML=""; }
});
$("custName").addEventListener("input", ()=>{
  const mobile = $("custMobile").value.trim();
  if(mobile){ refreshMeasurementsForCustomer(mobile, $("custName").value.trim()); return; } // don't override a mobile the user already typed themselves
  const match = findCustomerByIndividualName($("custName").value.trim());
  if(match){ $("custMobile").value = match.mobile; $("custMobile").dispatchEvent(new Event("input")); }
});
// confirm adding a new individual to an already-registered mobile right when the name is typed,
// instead of silently registering it later as a side effect of saving the whole invoice — that used
// to mean a typo could add a bogus "individual" with nobody noticing until it was too late to undo easily
$("custName").addEventListener("blur", ()=>{
  const mobile = $("custMobile").value.trim();
  const name = $("custName").value.trim();
  if(!/^[0-9]{10}$/.test(mobile) || !name || editingId) return;
  const cust = findCustomerByMobile(mobile);
  if(!cust || cust.individuals.some(i=>i.name===name)) return;
  showConfirm(`الرقم ${mobile} مسجل عليه اسم آخر (${cust.individuals.map(i=>i.name).join("، ")}).\nهل ترغب بإضافة "${name}" كفرد جديد على نفس الرقم؟`).then(ok=>{
    if($("custName").value.trim()!==name) return; // the field changed again while the dialog was open — stale, ignore
    if(ok){
      ensureCustomerIndividual(mobile, name);
      showToast(`تمت إضافة "${name}" كفرد جديد على هذا الرقم`);
      renderCustomerPicker("custMobile","custName","custPickerWrap");
    } else {
      $("custName").value = "";
      showToast("تم إلغاء الإضافة — اختر اسم من القائمة أو أعد كتابته للتأكيد");
    }
  });
});
$("saleCustMobile").addEventListener("input", ()=>{
  renderCustomerPicker("saleCustMobile","saleCustName","salePickerWrap");
  const mobile = $("saleCustMobile").value.trim();
  $("saleCustNewBadge").style.display = (/^[0-9]{10}$/.test(mobile) && !findCustomerByMobile(mobile)) ? "" : "none";
  renderCustomerStandingAlerts(mobile, "saleCustomerAlertWrap");
  updateSaleTotal();
});
$("saleApplyPromoBtn").addEventListener("click", applySalePromo);
$("odSaveBtn").addEventListener("click", addOpeningDebtCustomer);
$("saleDirectDiscount").addEventListener("input", ()=>{
  if((parseFloat($("saleDirectDiscount").value)||0) > 0) resetSaleLinePricesToBase();
  updateSaleTotal();
});
$("saleCustName").addEventListener("input", ()=>{
  if($("saleCustMobile").value.trim()) return;
  const match = findCustomerByIndividualName($("saleCustName").value.trim());
  if(match){ $("saleCustMobile").value = match.mobile; $("saleCustMobile").dispatchEvent(new Event("input")); }
});
$("addSaleLineBtn").addEventListener("click", ()=>{ renderSaleLine(); updateSaleTotal(); });
$("saveSaleBtn").addEventListener("click", saveSaleInvoice);
$("saleReturnLoadBtn").addEventListener("click", loadSaleReturnLines);
$("quickLabelBtn").addEventListener("click", openQuickLabelModal);
$("quickLabelCancelBtn").addEventListener("click", closeQuickLabelModal);
$("quickLabelPrintBtn").addEventListener("click", printQuickLabel);
$("quickLabelSearch").addEventListener("input", updateQuickLabelPreview);
$("quickLabelSearch").addEventListener("keydown", e=>{ if(e.key==="Enter"){ e.preventDefault(); if(quickLabelFind($("quickLabelSearch").value)) printQuickLabel(); } });
$("saleScanInput").addEventListener("keydown", e=>{ if(e.key==="Enter"){ e.preventDefault(); addSaleLineByBarcode($("saleScanInput").value); } });
$("saleCash").addEventListener("input", ()=>{ saleCashTouched = true; });
$("saleNetwork").addEventListener("input", updateSaleTotal);
$("saveInvoiceBtn").addEventListener("click", saveInvoice);
$("saveAndPrintBtn").addEventListener("click", saveInvoiceAndPrint);
$("saveAndSendBtn").addEventListener("click", saveInvoiceAndSend);
$("holdInvoiceBtn").addEventListener("click", holdCurrentInvoice);
$("holdSaleBtn").addEventListener("click", holdCurrentSale);
$("resetFormBtn").addEventListener("click", async ()=>{
  if(isInvoiceFormDirty()){
    const wantsSave = await showConfirm("عندك فاتورة لسا ما انحفظت. تبي تحفظها قبل ما تفرّغ النموذج؟");
    if(wantsSave){ await saveInvoice(); return; } // saveInvoice() itself calls resetForm() on success
  }
  resetForm();
});
$("addPaymentBtn").addEventListener("click", addPaymentTemp);
$("exportCsvBtn").addEventListener("click", exportCsv);
$("closeMonthBtn").addEventListener("click", performCloseMonth);
$("searchBox").addEventListener("input", renderSearch);
$("searchScope").addEventListener("change", renderSearch);
["weekdayGrowthMonth","weekdayGrowthMetric"].forEach(id=> $(id).addEventListener("change", renderWeekdayGrowth));
["searchFrom","searchTo"].forEach(id=> $(id).addEventListener("change", renderSearch));
["searchTailor","searchStatus"].forEach(id=> $(id).addEventListener("change", renderSearch));
["searchPriceMin","searchPriceMax"].forEach(id=> $(id).addEventListener("input", renderSearch));
$("customerSearch").addEventListener("input", renderCustomers);
$("customerFilter").addEventListener("change", renderCustomers);
$("printUndeliveredBtn").addEventListener("click", printUndelivered);
$("showGarmentInventoryBtn").addEventListener("click", showGarmentInventory);
$("showNoFabricWageBtn").addEventListener("click", showNoFabricWageReport);
$("showExpenseSubItemsBtn").addEventListener("click", showExpenseSubItemsReport);
["expSubCatFilter","expSubItemFilter","expSubIncludeOther"].forEach(id=> $(id).addEventListener("change", ()=>{ if(id==="expSubCatFilter") $("expSubItemFilter").value=""; showExpenseSubItemsReport(); }));
$("showSalesRankingBtn").addEventListener("click", showSalesRankingReport);
$("printCustomersBtn").addEventListener("click", printCustomers);
$("exportCustomersBtn").addEventListener("click", exportCustomersCsv);
$("dailyDate").addEventListener("change", renderDailyPreview);
$("dailyDateTo").addEventListener("change", renderDailyPreview);
$("myDailyDateTo").addEventListener("change", renderMyDaily);
$("printDailyBtn").addEventListener("click", printDaily);
$("myDailyDate").addEventListener("change", renderMyDaily);
$("myDailyUser").addEventListener("change", renderMyDaily);
$("printMyDailyBtn").addEventListener("click", printMyDaily);
$("myDailyWaBtn").addEventListener("click", ()=> sendDailyReportWhatsApp("myDailyWaTo", $("myDailyDate").value || todayStr(), myDailyTarget(), $("myDailyDateTo").value));
$("dailyWaBtn").addEventListener("click", ()=> sendDailyReportWhatsApp("dailyWaTo", $("dailyDate").value || todayStr(), null, $("dailyDateTo").value));
$("findMissingReceiptBtn").addEventListener("click", findMissingReceiptInvoices);
$("addLegacyBtn").addEventListener("click", addLegacyItem);
function isInvoiceFormDirty(){
  if(editingId || !currentUser) return false;
  const name = $("custName").value.trim();
  const mobile = $("custMobile").value.trim();
  if(name || mobile) return true;
  const cards = Array.from($("garmentsHolder").children);
  return cards.some(card => card.querySelector(".g-price") && parseFloat(card.querySelector(".g-price").value)>0);
}
async function handleUnsavedInvoiceGuard(targetTab){
  const wantsSave = await showConfirm("عندك فاتورة جديدة لسا ما انحفظت. تبي تحفظها قبل ما تطلع؟");
  if(wantsSave){
    await saveInvoice();
    if(!isInvoiceFormDirty()) performTabSwitch(targetTab);
    // if still dirty, saveInvoice() already showed a validation error toast — stay put so they can fix it
  } else {
    resetForm();
    performTabSwitch(targetTab);
  }
}
function switchTab(name){
  if(currentUser && currentUser.role==="خياط" && name!=="scan" && name!=="mail"){ showToast("حساب الخياط يقدر يدخل شاشة المسح والبريد بس"); return; }
  if(currentUser && currentUser.role==="فاحص جودة" && name!=="qc" && name!=="mail"){ showToast("حساب فاحص الجودة يقدر يدخل شاشة الفحص والبريد بس"); return; }
  if(currentUser && currentUser.role!=="خياط" && currentUser.role!=="فاحص جودة" && !(state.permissions[currentUser.role]?.tabs||[]).includes(name)){ showToast("هذا القسم غير متاح لدورك — راجع المدير"); return; }
  if(typeof showInvoiceOnly==="function") showInvoiceOnly(false); // a normal visit to any screen shows its full list again
  const invoiceTabActive = $("tab-invoice").classList.contains("active");
  if(invoiceTabActive && name!=="invoice" && isInvoiceFormDirty()){
    handleUnsavedInvoiceGuard(name);
    return;
  }
  performTabSwitch(name);
}
function performTabSwitch(name){
  if(name==="invoice" && editingId) resetForm(); // safety net: any external navigation to "فاتورة تفصيل جديدة" always starts fully fresh — editInvoice() re-populates its own fields right after this call, so it is unaffected
  document.querySelectorAll(".tab-btn").forEach(b=>b.classList.toggle("active", b.dataset.tab===name));
  document.querySelectorAll(".tab-panel").forEach(p=>p.classList.toggle("active", p.id==="tab-"+name));
  flushLazyRenders(name); // a screen that changed while hidden is drawn now
  window.scrollTo({top:0,behavior:"instant"});
  renderNavDrawer();
  renderSidebar();
  renderBottomNav();
  if(name==="sensitiveFinancials") renderSensitiveGate();
  if(name==="bot") renderBotTab();
  if(name==="repairs") renderRepairsTab();
  if(name==="report-myDaily") renderMyDaily();
  if(name==="report-daily") renderDailyPreview();
  if(name==="report-expenseSubItems") refreshExpenseSubFilters();
  if(name==="settingsUsers") renderStateSizeMeter(); // measured when opened, not on every re-render
  if(name==="mail") renderMailTab(); // opening the mail clears its unread count
  if(name==="invoice" && !editingId){
    // refresh dropdowns (e.g. newly-added measurement options) without discarding data already entered
    renderGarmentFields(garmentsFromForm()); // keeps the "بدون قماش" pick
    // only recompute the auto-estimated delivery date if the form is still fresh (untouched) — don't clobber a manual edit in progress
    if(!isInvoiceFormDirty()) $("invDeliveryDate").value = formatDateInput(computeExpectedDeliveryDate(parseInt($("invCount").value)||1));
  }
}
// idle reminder: periodically check if the invoice form has unsaved data sitting untouched
let invoiceDirtySince = null;
let idleReminderShownAt = null;
function checkAgedUndeliveredLoyalty(){
  const now = Date.now();
  const thirtyDaysMs = 30*24*60*60*1000;
  let changed = false;
  state.invoices.forEach(inv=>{
    if(!inv.loyaltyPointsEarned || inv.loyaltyReversed) return;
    const invDate = new Date(inv.date).getTime();
    if(isNaN(invDate) || now - invDate < thirtyDaysMs) return;
    const hasUndelivered = inv.garments.some(g=> g.status!=="تسليم" && g.status!=="ملغي");
    if(hasUndelivered){ reverseInvoiceLoyaltyIfNeeded(inv, "مضى أكثر من شهر بدون تسليم"); changed = true; }
  });
  if(changed){ saveState(); renderAll(); }
}
// a ready thobe never picked up becomes a ready-made thobe for sale after the configured number of days
// (default 67: 7 days overdue + 2 months). A thobe carried over as "معلقة" at the month close still counts
// — it was being skipped — and the days follow the server's date, not the device clock.
function checkReadyForSaleConversions(){
  if(!currentUser) return;
  const limit = readyToSaleDays();
  let changed = false;
  state.invoices.forEach(inv=>{
    inv.garments.forEach(g=>{
      if(!isStuckReadyGarment(g) || !g.readyDate || g.convertedToSale) return;
      if(daysSinceDate(g.readyDate) < limit) return;
      convertGarmentToSaleItem(g, inv);
      changed = true;
    });
  });
  if(changed){ saveState(); renderAll(); }
}
function convertGarmentToSaleItem(g, inv){
  const card = {id:Date.now()+"-cv"+Math.random().toString(36).slice(2,6), code:nextItemCode(), name:`ثوب جاهز — فاتورة #${inv.number} (${inv.customerName||"—"})`,
    type:"product", unit:"piece", currentCost: garmentFabricCost(g)+tailorWageFor(g)+(state.settings.padding||0),
    openingBalance:0, stockQty:1, reservedQty:0, active:true, minSalePrice:0, salePrice: garmentSalePrice(g)};
  state.itemCards.push(card);
  g.convertedToSale = true;
  g.saleConversionDate = todayStr();
  g.linkedSaleCardId = card.id;
}
setInterval(checkReadyForSaleConversions, 60000);
setInterval(()=>{
  if(!currentUser) return;
  const dirty = isInvoiceFormDirty();
  if(!dirty){ invoiceDirtySince = null; idleReminderShownAt = null; return; }
  if(!invoiceDirtySince){ invoiceDirtySince = Date.now(); return; }
  const thresholdMs = (state.settings.invoiceSaveReminderMinutes||3)*60*1000;
  if(Date.now()-invoiceDirtySince >= thresholdMs && Date.now()-(idleReminderShownAt||0) >= thresholdMs){
    idleReminderShownAt = Date.now();
    showToast("عندك فاتورة لسا ما انحفظت — لا تنسى تضغط حفظ الفاتورة");
  }
}, 15000);
document.querySelectorAll(".tab-btn").forEach(btn=>{
  btn.addEventListener("click", async ()=>{
    if(btn.dataset.tab==="invoice" && editingId){
      const wantsLeave = await showConfirm("عندك فاتورة قيد التعديل. تبي تطلع منها وتبدأ فاتورة جديدة؟ أي تغيير لسا ما حفظته بينحذف.");
      if(!wantsLeave) return;
    }
    switchTab(btn.dataset.tab);
  });
});
$("addUserBtn").addEventListener("click", addUser);
$("refreshBackupsBtn").addEventListener("click", renderBackupsList);
$("addSubBoxBtn").addEventListener("click", ()=>{
  const name = $("newSubBoxName").value.trim();
  if(!name){ showToast("أدخل اسم الصندوق الفرعي"); return; }
  const owner = (currentUser.role==="مدير") ? ($("newSubBoxOwner").value||currentUser.username) : currentUser.username;
  state.cashBoxes.push({id:"sub-"+owner+"-"+Date.now(), name, owner, type:"cash", isMain:false, balance:0, openingBalance:0});
  saveState(); renderAll(); $("newSubBoxName").value=""; showToast(`تم إنشاء الصندوق الفرعي لـ${owner}`);
});
$("transferToKind").addEventListener("change", ()=>{
  const kind = $("transferToKind").value;
  $("transferToMineWrap").style.display = kind==="mine" ? "" : "none";
  $("transferToUserWrap").style.display = kind==="other" ? "" : "none";
});
$("doTransferBtn").addEventListener("click", ()=>{
  const fromBoxId = $("transferFromBox").value;
  const kind = $("transferToKind").value;
  const amount = parseFloat($("transferAmount").value)||0;
  const purpose = $("transferPurpose").value.trim();
  if(amount<=0){ showToast("أدخل مبلغ صحيح"); return; }
  let toOwner, toBoxId;
  if(kind==="mine"){
    toBoxId = $("transferToMyBox").value; const toBox=findCashBox(toBoxId);
    if(!toBox){ showToast("اختر الصندوق المستلم"); return; }
    toOwner = toBox.owner;
    if(toBoxId===fromBoxId){ showToast("اختر صندوق مختلف عن صندوق المصدر"); return; }
  } else {
    toOwner = $("transferToUser").value;
    if(!toOwner){ showToast("اختر المستخدم المستلم"); return; }
    toBoxId = null;
  }
  const transferSnapshot = JSON.parse(JSON.stringify(state));
  const result = transferFunds(fromBoxId, toOwner, toBoxId, amount, purpose);
  if(!result.ok){ showToast(result.msg); return; }
  saveStateWithRollback(transferSnapshot).then(saved=>{
    if(!saved) return;
    $("transferAmount").value=""; $("transferPurpose").value="";
    showToast(result.instant ? "تم التحويل بنجاح" : "تم إرسال طلب التحويل، بانتظار تأكيد الاستلام");
  });
});
$("expCategory").addEventListener("change", updateExpSubItemOptions);
$("addExpenseBtn").addEventListener("click", ()=>{
  const invoiceNumber = $("expInvNumber").value.trim();
  const taxNumber = $("expTaxNumber").value.trim();
  const date = $("expDate").value || todayStr();
  const categoryId = $("expCategory").value;
  const subItemId = $("expSubItem").value;
  const amount = parseFloat($("expAmount").value)||0;
  const paidTo = $("expPaidTo").value.trim();
  const storeName = ""; // «اسم المحل» was the same as «دفع لمن» — one field now (older expenses keep theirs)
  const notes = $("expNotes").value.trim();
  const sourceBoxId = $("expSourceBox").value;
  const vatStatus = $("expVatStatus").value;
  if(amount<=0){ showToast("أدخل مبلغ صحيح"); return; }
  if(!sourceBoxId){ showToast("اختر مصدر الدفع"); return; }
  const expenseSnapshot = JSON.parse(JSON.stringify(state));
  const result = addExpense({invoiceNumber, taxNumber, date, categoryId, subItemId, amount, paidTo, storeName, notes, sourceBoxId, vatStatus});
  if(!result.ok){ showToast(result.msg); return; }
  saveStateWithRollback(expenseSnapshot).then(saved=>{
    if(!saved) return;
    $("expInvNumber").value=""; $("expTaxNumber").value=""; $("expAmount").value=""; $("expPaidTo").value=""; $("expNotes").value=""; $("expSubItem").value="";
    showToast(`تم حفظ المصروف — سند صرف رقم ${result.voucherNo}`);
  });
});

$("addSupplierBtn").addEventListener("click", addSupplier);
$("addManualCardBtn").addEventListener("click", addManualItemCard);
$("showStockReportBtn").addEventListener("click", showStockReport);
$("manualCardType").addEventListener("change", updateManualCardLabels);
$("itemImportTemplateBtn").addEventListener("click", downloadItemImportTemplate);
$("itemImportFile").addEventListener("change", ()=>{ const f=$("itemImportFile").files[0]; if(f) previewItemImport(f); });
$("purchType").addEventListener("change", refreshPurchaseForm);
// phones (Samsung / iPhone keyboards) report a tapped datalist suggestion as "change" — or only on blur —
// without the "input" every search box here listens to, so the pick looked typed but never took. Any
// box with a list gets its "input" replayed when the value moved without one.
// every keystroke in the new-invoice form keeps the device draft up to date
["input","change","click","keyup"].forEach(ev=> $("tab-invoice").addEventListener(ev, ()=>{ if(typeof saveInvoiceDraftSoon==="function") saveInvoiceDraftSoon(); }));
["input","change","click","keyup"].forEach(ev=> $("tab-salesInvoice").addEventListener(ev, ()=>{ if(typeof saveSaleDraftSoon==="function") saveSaleDraftSoon(); }));
(function replayDatalistPicks(){
  const isListBox = t=> t && t.tagName==="INPUT" && t.hasAttribute("list");
  document.addEventListener("input", e=>{ if(isListBox(e.target)) e.target.dataset.lastInputValue = e.target.value; }, true);
  const replay = e=>{
    const t = e.target;
    if(!isListBox(t) || t.dataset.lastInputValue===t.value) return;
    t.dataset.lastInputValue = t.value;
    t.dispatchEvent(new Event("input", {bubbles:true}));
  };
  document.addEventListener("change", replay, true);
  document.addEventListener("focusout", replay, true);
})();
$("purchItemName").addEventListener("input", updatePurchItemStatus);
$("purchSupplierSearch").addEventListener("input", ()=>{
  const val = $("purchSupplierSearch").value.trim();
  const match = state.suppliers.find(s=>s.name===val);
  $("purchSupplier").value = match ? match.id : "";
});
$("returnResponsibleSearch").addEventListener("input", ()=>{
  const val = $("returnResponsibleSearch").value.trim();
  const match = state.users.find(u=>u.username===val && u.role!=="مدير");
  $("returnResponsible").value = match ? match.username : "";
});
$("mailReturnResponsibleSearch").addEventListener("input", ()=>{
  const val = $("mailReturnResponsibleSearch").value.trim();
  const match = state.users.find(u=>u.username===val && u.role!=="مدير");
  $("mailReturnResponsible").value = match ? match.username : "";
});
$("mailAdvanceEmployeeSearch").addEventListener("input", ()=>{
  const val = $("mailAdvanceEmployeeSearch").value.trim();
  const match = state.users.find(u=>u.username===val);
  $("mailAdvanceEmployee").value = match ? match.username : "";
});
$("bonusEmployeeSearch").addEventListener("input", ()=>{
  const val = $("bonusEmployeeSearch").value.trim();
  const match = state.users.find(u=>u.username===val && u.role!=="مدير");
  $("bonusEmployee").value = match ? match.username : "";
});
$("newSubBoxOwnerSearch").addEventListener("input", ()=>{
  const val = $("newSubBoxOwnerSearch").value.trim();
  const match = state.users.find(u=>u.username===val);
  $("newSubBoxOwner").value = match ? match.username : "";
});
$("transferToUserSearch").addEventListener("input", ()=>{
  const val = $("transferToUserSearch").value.trim();
  const match = state.users.find(u=>u.username===val && u.username!==currentUser.username);
  $("transferToUser").value = match ? match.username : "";
});
$("purchQty").addEventListener("input", updatePurchTotal);
$("purchUnitPrice").addEventListener("input", updatePurchTotal);
if($("purchEntryUnit")) $("purchEntryUnit").addEventListener("change", updatePurchTotal);
$("purchPayStatus").addEventListener("change", ()=>{
  $("purchSourceBoxWrap").style.display = $("purchPayStatus").value==="paid" ? "" : "none";
});
$("addPurchaseBtn").addEventListener("click", addPurchase);
$("invLogSearch").addEventListener("input", ()=> renderInvoiceLog());
$("invLogScope").addEventListener("change", ()=> renderInvoiceLog());
$("addPurchLineBtn").addEventListener("click", addPurchLine);
$("cancelPurchEditBtn").addEventListener("click", cancelPurchaseEdit);
$("returnCard").addEventListener("change", refreshReturnForm);
$("returnPayStatus").addEventListener("change", refreshReturnForm);
$("addReturnBtn").addEventListener("click", addPurchaseReturn);
$("addItemBtn").addEventListener("click", addFixedItem);
$("addCatBtn").addEventListener("click", addExpenseCategory);
$("newAddonKind").addEventListener("change", ()=>{
  const isService = $("newAddonKind").value==="service";
  $("newAddonServicePriceWrap").style.display = isService ? "" : "none";
  $("newAddonCardWrap").style.display = isService ? "none" : "";
  $("newAddonQtyWrap").style.display = isService ? "none" : "";
  $("newAddonMarkupWrap").style.display = isService ? "none" : "";
});
$("addAddonBtn").addEventListener("click", addAddonDef);
$("addAlterReasonBtn").addEventListener("click", addAlterReason);
$("addAlterResponsibleBtn").addEventListener("click", addAlterResponsible);
$("alterSearchBtn").addEventListener("click", searchInvoiceForAlteration);
$("alterInvNumber").addEventListener("keydown", e=>{ if(e.key==="Enter") searchInvoiceForAlteration(); });
$("alterLogSearch").addEventListener("input", renderAlterationsLog);
$("tailorScanBtn").addEventListener("click", handleTailorScan);
$("tailorScanInput").addEventListener("keydown", e=>{ if(e.key==="Enter") handleTailorScan(); });
$("tailorCameraBtn").addEventListener("click", ()=> openCameraScan("tailorCameraVideo","tailorCameraWrap","tailorScanInput"));
$("tailorCameraCloseBtn").addEventListener("click", ()=> closeCameraScan("tailorCameraVideo","tailorCameraWrap"));
$("quickScanBtn").addEventListener("click", handleQuickScan);
$("quickScanInput").addEventListener("keydown", e=>{ if(e.key==="Enter") handleQuickScan(); });
$("quickCameraBtn").addEventListener("click", ()=> openCameraScan("quickCameraVideo","quickCameraWrap","quickScanInput"));
$("quickCameraCloseBtn").addEventListener("click", ()=> closeCameraScan("quickCameraVideo","quickCameraWrap"));
$("distSearchBtn").addEventListener("click", searchInvoiceForDistribution);
$("distInvNumber").addEventListener("keydown", e=>{ if(e.key==="Enter") searchInvoiceForDistribution(); });
$("distInvNumber").addEventListener("input", ()=> searchInvoiceForDistribution({live:true}));
["setPadding","setEmbroWage"].forEach(id=>{
  $(id).addEventListener("input", ()=>{
    state.settings.padding=parseFloat($("setPadding").value)||0;
    state.settings.embroideryWage=parseFloat($("setEmbroWage").value)||0;
    saveState(); renderAll();
  });
});
$("setMinDepositType").addEventListener("change", ()=>{
  state.settings.minDepositType = $("setMinDepositType").value;
  saveState(); renderAll();
});
$("setQcEnabled").addEventListener("change", ()=>{
  state.settings.qcEnabled = $("setQcEnabled").checked;
  saveState(); applyRolePermissions(); renderAll();
  logAudit("qc_setting_changed", {enabled: state.settings.qcEnabled});
});
if($("setPartialDeliveryApproval")) $("setPartialDeliveryApproval").addEventListener("change", ()=>{
  state.settings.partialDeliveryApproval = $("setPartialDeliveryApproval").checked;
  saveState(); renderAll();
  logAudit("partial_delivery_setting_changed", {enabled: state.settings.partialDeliveryApproval});
});
$("qcLoadBtn").addEventListener("click", ()=> loadQcInvoice($("qcInvNumber").value.trim()));
$("qcInvNumber").addEventListener("keydown", e=>{ if(e.key==="Enter") loadQcInvoice($("qcInvNumber").value.trim()); });
$("setCommissionBasis").addEventListener("change", ()=>{
  state.settings.commissionBasis = $("setCommissionBasis").value;
  saveState(); renderAll();
});
$("setCuttingCardTemplate").addEventListener("change", ()=>{
  state.settings.cuttingCardTemplate = $("setCuttingCardTemplate").value;
  saveState(); renderAll();
});
$("setDepositBypassMode").addEventListener("change", ()=>{ $("setDepositBypassHours").style.display = $("setDepositBypassMode").value==="hours" ? "" : "none"; });
$("saveDepositBypassBtn").addEventListener("click", async ()=>{
  const code = $("setDepositBypassCode").value.trim();
  if(code.length < 4){ showToast("الكود لازم يكون 4 خانات أو أكثر"); return; }
  const mode = $("setDepositBypassMode").value, hours = parseInt($("setDepositBypassHours").value,10)||0;
  if(mode==="hours" && hours<1){ showToast("اكتب عدد الساعات"); return; }
  state.settings.depositBypassHash = await sha256Hex(code);
  state.settings.depositBypassMode = mode;
  state.settings.depositBypassExpiresAt = mode==="hours" ? new Date(serverNowMs() + hours*3600000).toISOString() : "";
  $("setDepositBypassCode").value = "";
  if(await saveState()){ logAudit("deposit_bypass_code_set", {mode, hours: mode==="hours" ? hours : null}); showToast(mode==="once" ? "تم حفظ الكود — صالح لفاتورة وحدة بس" : `تم حفظ الكود — صالح ${hours} ساعة`); }
  renderAll();
});
$("clearDepositBypassBtn").addEventListener("click", async ()=>{
  if(!state.settings.depositBypassHash) return;
  state.settings.depositBypassHash = ""; state.settings.depositBypassExpiresAt = "";
  if(await saveState()){ logAudit("deposit_bypass_code_cleared", {}); showToast("تم إلغاء كود تجاوز العربون"); }
  renderAll();
});
$("setMinDepositValue").addEventListener("input", ()=>{
  state.settings.minDepositValue = parseFloat($("setMinDepositValue").value)||0;
  saveState();
});
$("setMeasureUnit").addEventListener("change", ()=>{
  const newUnit = $("setMeasureUnit").value;
  if(newUnit===state.settings.measureUnit) return;
  const factor = newUnit==="yard" ? (1/0.9144) : 0.9144; // meter->yard or yard->meter
  state.itemCards.forEach(c=>{
    if(c.type!=="fabric") return;
    c.currentCost = c.currentCost / factor;
    c.stockQty = c.stockQty * factor;
    c.reservedQty = c.reservedQty * factor;
    c.openingBalance = c.openingBalance * factor;
    if(c.qty) BODY_CATEGORIES.forEach(cat=> c.qty[cat] = (c.qty[cat]||0) * factor);
  });
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{ if(g.qtyUsed) g.qtyUsed = g.qtyUsed * factor; }));
  // purchase history too — otherwise a linked supplier return compares the converted stock against
  // quantities still in the old unit (and values it at a per-old-unit price)
  const isFabric = id=> (findItemCard(id)||{}).type==="fabric";
  state.purchases.forEach(p=>{ if(isFabric(p.itemCardId)){ p.quantity = p.quantity * factor; p.unitPrice = p.unitPrice / factor; } });
  state.purchaseReturns.forEach(r=>{ if(isFabric(r.itemCardId)) r.quantity = r.quantity * factor; });
  (state.stockWriteOffs||[]).forEach(w=>{ if(isFabric(w.itemCardId)) w.qty = w.qty * factor; });
  state.salesInvoices.forEach(s=> s.items.forEach(it=>{ if(isFabric(it.itemCardId)){ it.qty = it.qty * factor; it.price = it.price / factor; it.costAtSale = (it.costAtSale||0) / factor; } }));
  (state.salesReturns||[]).forEach(r=> r.lines.forEach(l=>{ if(isFabric(l.itemCardId)){ l.qty = l.qty * factor; l.price = l.price / factor; l.costAtSale = (l.costAtSale||0) / factor; } }));
  BODY_CATEGORIES.forEach(cat=> state.settings.defaultFabricQty[cat] = (state.settings.defaultFabricQty[cat]||0) * factor);
  Object.values(state.settings.fabricQtyByWidth||{}).forEach(q=> BODY_CATEGORIES.forEach(cat=> q[cat] = (q[cat]||0) * factor));
  state.settings.fabricQtyBuffer = state.settings.fabricQtyBuffer * factor;
  state.settings.measureUnit = newUnit;
  saveState(); renderAll();
  showToast(`تم تحويل كل الكميات إلى ${newUnit==="yard"?"اليارده":"المتر"}`);
});
$("setLoyEarnRate").addEventListener("input", ()=>{ state.settings.loyaltyEarnRate=parseFloat($("setLoyEarnRate").value)||1; saveState(); });
$("setLoyEarnPoints").addEventListener("input", ()=>{ const v=parseFloat($("setLoyEarnPoints").value); state.settings.loyaltyEarnPoints = v>0 ? v : 1; saveState(); });
$("setLoyRedeemRate").addEventListener("input", ()=>{ state.settings.loyaltyRedeemRate=parseFloat($("setLoyRedeemRate").value)||0; saveState(); });
$("setLoyMinRedeem").addEventListener("input", ()=>{ state.settings.loyaltyMinRedeem=parseFloat($("setLoyMinRedeem").value)||0; saveState(); });
$("setLoySilverThreshold").addEventListener("input", ()=>{ state.settings.loyaltySilverThreshold=parseFloat($("setLoySilverThreshold").value)||0; saveState(); });
$("setLoyGoldThreshold").addEventListener("input", ()=>{ state.settings.loyaltyGoldThreshold=parseFloat($("setLoyGoldThreshold").value)||0; saveState(); });
$("setLoySilverMultiplier").addEventListener("input", ()=>{ state.settings.loyaltySilverMultiplier=parseFloat($("setLoySilverMultiplier").value)||1; saveState(); });
$("setLoySilverDiscount").addEventListener("input", ()=>{ state.settings.loyaltySilverDiscountPercent=parseFloat($("setLoySilverDiscount").value)||0; saveState(); });
$("setLoyGoldMultiplier").addEventListener("input", ()=>{ state.settings.loyaltyGoldMultiplier=parseFloat($("setLoyGoldMultiplier").value)||1; saveState(); });
$("setLoyGoldDiscount").addEventListener("input", ()=>{ state.settings.loyaltyGoldDiscountPercent=parseFloat($("setLoyGoldDiscount").value)||0; saveState(); });
$("setShopName").addEventListener("input", ()=>{ state.settings.shopName=$("setShopName").value.trim(); saveState(); applyShopBranding(); });
$("setShopNumber").addEventListener("input", ()=>{ state.settings.shopNumber=$("setShopNumber").value.trim(); saveState(); });
$("setCommercialReg").addEventListener("input", ()=>{ state.settings.commercialRegistration=$("setCommercialReg").value.trim(); saveState(); });
$("setMunicipalLicense").addEventListener("input", ()=>{ state.settings.municipalLicense=$("setMunicipalLicense").value.trim(); saveState(); });
$("setShopAddress").addEventListener("input", ()=>{ state.settings.shopAddress=$("setShopAddress").value.trim(); saveState(); });
$("setShopPhone").addEventListener("input", ()=>{ state.settings.shopPhone=$("setShopPhone").value.trim(); saveState(); });
$("setShopLogoInput").addEventListener("change", ()=>{
  const file = $("setShopLogoInput").files[0];
  if(!file) return;
  if(file.size > 1024*1024){ showToast("حجم الصورة كبير — اختر صورة أقل من 1 ميجابايت"); return; }
  const reader = new FileReader();
  reader.onload = ()=>{ state.settings.shopLogo = reader.result; saveState(); renderAll(); showToast("تم رفع الشعار"); };
  reader.readAsDataURL(file);
});
$("setTakhaleesIconInput").addEventListener("change", ()=>{
  const file = $("setTakhaleesIconInput").files[0];
  if(!file) return;
  if(file.size > 512*1024){ showToast("حجم الصورة كبير — اختر صورة أقل من 512 كيلوبايت"); return; }
  const reader = new FileReader();
  reader.onload = ()=>{ state.settings.takhaleesIcon = reader.result; saveState(); showToast("تم رفع أيقونة التخاليص"); };
  reader.readAsDataURL(file);
});
$("setThemeColor").addEventListener("change", ()=> setThemeColor($("setThemeColor").value));
$("themeModeBtn").addEventListener("click", cycleThemeMode);
$("addCustomFieldBtn").addEventListener("click", addCustomShopField);
$("addFabricOriginBtn").addEventListener("click", addFabricOrigin);
$("addCustomMeasFieldBtn").addEventListener("click", addCustomMeasurementField);
$("setPrintOriginOnLabel").addEventListener("change", ()=>{
  state.settings.printOriginOnLabel = $("setPrintOriginOnLabel").checked; saveState();
});
$("newOfferType").addEventListener("change", ()=>{
  const isQty = $("newOfferType").value==="quantity_discount";
  $("offerQtyFields").style.display = isQty?"":"none";
  $("offerGiftFields").style.display = isQty?"none":"";
});
$("offerMatchBy").addEventListener("change", renderOffers);
$("addOfferBtn").addEventListener("click", addOffer);
$("addPromoCodeBtn").addEventListener("click", savePromoCodeForm);
$("applyPromoCodeBtn").addEventListener("click", applyPromoCodeInput);
$("directDiscountInput").addEventListener("input", ()=>{
  // a direct discount comes on top of the full sale price, never on top of a price already lowered
  updateLiveTotals();   // caps the discount to the user's limit first
  // a saved invoice keeps the prices it was sold at — only a new one goes back to the list price
  if(!editingId && !isManagerUser(currentUser) && (parseFloat($("directDiscountInput").value)||0) > 0) resetGarmentPricesToBase();
  updatePriceFieldsLockState();
  updateLiveTotals();
});
$("promoNewType").addEventListener("change", ()=>{
  const t = $("promoNewType").value;
  $("promoNewGiftWrap").style.display = t==="gift" ? "" : "none";
  $("promoNewValueWrap").style.display = t==="gift" ? "none" : "";
  $("promoNewValueLabel").textContent = t==="percentage" ? "النسبة % (1-100)" : "قيمة القسيمة (ريال)";
});
$("purchType").addEventListener("change", ()=>{ $("purchOrigin").value=""; $("purchSeason").value=""; });
$("setInvoiceFooter").addEventListener("input", ()=>{ state.settings.invoiceFooterText=$("setInvoiceFooter").value; saveState(); });
$("setSaveReminderMinutes").addEventListener("input", ()=>{ state.settings.invoiceSaveReminderMinutes=parseFloat($("setSaveReminderMinutes").value)||3; saveState(); });
$("setDefaultDeliveryDays").addEventListener("input", ()=>{ state.settings.defaultDeliveryDays=parseInt($("setDefaultDeliveryDays").value)||3; saveState(); });
$("setReadyToSaleDays").addEventListener("change", ()=>{
  const v = parseInt($("setReadyToSaleDays").value);
  if(!(v>=8 && v<=365)){ showToast("المدة بين 8 و365 يوم"); $("setReadyToSaleDays").value = readyToSaleDays(); return; }
  const old = readyToSaleDays(); state.settings.readyToSaleDays = v; saveState();
  logAudit("ready_to_sale_days_changed", {from:old, to:v});
  showToast(`الثوب الجاهز غير المستلم يتحوّل للبيع بعد ${v} يوم`);
});
$("setCuttingOverdueDays").addEventListener("input", ()=>{ state.settings.cuttingOverdueDays=parseInt($("setCuttingOverdueDays").value)||3; saveState(); renderAll(); });
$("setReceiptTerms").addEventListener("input", ()=>{ state.settings.receiptTerms=$("setReceiptTerms").value; saveState(); });
$("setVatEnabled").addEventListener("change", ()=>{ state.settings.vatEnabled=$("setVatEnabled").checked; saveState(); showToast(state.settings.vatEnabled?"تم تفعيل ضريبة القيمة المضافة":"تم إيقاف ضريبة القيمة المضافة"); });
$("setEinvoiceEnabled").addEventListener("change", ()=>{ state.settings.einvoiceEnabled=$("setEinvoiceEnabled").checked; saveState(); showToast(state.settings.einvoiceEnabled?"تم تفعيل الفوترة الإلكترونية على الفواتير الجديدة":"تم إيقاف الفوترة الإلكترونية"); });
$("setVatNumber").addEventListener("input", ()=>{ state.settings.vatNumber=$("setVatNumber").value.trim(); saveState(); });
$("setShopLegalName").addEventListener("input", ()=>{ state.settings.shopLegalName=$("setShopLegalName").value.trim(); saveState(); });
$("setVatRate").addEventListener("input", ()=>{ state.settings.vatRate=parseFloat($("setVatRate").value)||0; saveState(); });
$("setPricesIncludeVat").addEventListener("change", ()=>{ state.settings.pricesIncludeVat = $("setPricesIncludeVat").value==="yes"; saveState(); renderAll(); });
$("setNextInv").addEventListener("input", ()=>{
  state.settings.nextInvoiceNumber=parseInt($("setNextInv").value)||1; saveState();
  if(!editingId) $("invNumber").value=state.settings.nextInvoiceNumber;
});
$("setNextSaleInv").addEventListener("input", ()=>{
  state.settings.nextSalesInvoiceNumber=parseInt($("setNextSaleInv").value)||1; saveState();
  $("saleNumber").value=state.settings.nextSalesInvoiceNumber;
});
$("setThermalWidth").addEventListener("change", ()=>{
  state.settings.thermalPaperWidth = parseInt($("setThermalWidth").value)||58; saveState();
});
$("setSensitivePin").addEventListener("input", ()=>{
  state.settings.sensitivePin = $("setSensitivePin").value.trim(); saveState();
  sensitiveUnlocked = false; renderSensitiveGate();
});
$("sensitivePinSubmitBtn").addEventListener("click", submitSensitivePin);
$("setBankFee").addEventListener("input", ()=>{
  state.settings.bankFeePercent = parseFloat($("setBankFee").value)||0; saveState(); refreshCardTypeSelects();
});
$("setVisaFee").addEventListener("change", ()=>{
  const v = $("setVisaFee").value.trim();
  state.settings.bankFeeVisaPercent = v==="" || isNaN(parseFloat(v)) ? null : parseFloat(v);
  saveState(); refreshCardTypeSelects();
  showToast(state.settings.bankFeeVisaPercent===null ? "انشالت نسبة الفيزا — ما يقدر أحد يختار فيزا" : `نسبة خصم الفيزا: ${state.settings.bankFeeVisaPercent}%`);
});
$("setWaInvoiceMode").addEventListener("change", ()=>{
  state.settings.waInvoiceMode = $("setWaInvoiceMode").value==="text" ? "text" : "image"; saveState();
  showToast(state.settings.waInvoiceMode==="text" ? "الفاتورة تنرسل رسالة نصية" : "الفاتورة تنرسل صورة");
});
$("setWaWelcome").addEventListener("change", ()=>{
  state.settings.waWelcomeEnabled = $("setWaWelcome").checked; saveState();
});
$("setWaPromo").addEventListener("input", ()=>{
  state.settings.waPromoMessage = $("setWaPromo").value; saveState();
});

(async function init(){
  await syncServerTime();
  applyThemeMode(); // shop-specific theme isn't known before sign-in; falls back to the default dark theme
  const shopExists = await checkShopExists();
  $("loginLoadingState").classList.add("hidden");
  if(shopExists) $("loginFormState").classList.remove("hidden");
  else $("firstSetupFormState").classList.remove("hidden");
  if(shopExists) restoreSignedInSession(); // Firebase may still hold the last signed-in user
  $("dailyDate").value = todayStr();
  $("expDate").value = todayStr();
  $("distStatusFilter").innerHTML += STATUSES.map(s=>`<option value="${s.v}">${s.label}</option>`).join("");
  $("shiftAuditDate").value = todayStr();
  $("productionDate").value = todayStr();
  $("productionDate").addEventListener("change", renderProductionTracking);
  $("runShiftAuditBtn").addEventListener("click", runShiftAudit);
  $("voucherType").addEventListener("change", ()=>{
    $("voucherPartyLabel").textContent = $("voucherType").value==="receipt" ? "استلمنا من (الاسم)" : "صرفنا إلى (الاسم)";
  });
  $("submitVoucherBtn").addEventListener("click", submitVoucher);
  $("legDeliverConfirmBtn").addEventListener("click", confirmLegacyDeliver);
  $("mailComposeReturnBtn").addEventListener("click", ()=> switchMailComposeForm("Return"));
  $("mailComposeAdvanceBtn").addEventListener("click", ()=> switchMailComposeForm("Advance"));
  $("mailComposeLeaveBtn").addEventListener("click", ()=> switchMailComposeForm("Leave"));
  $("mailSubmitReturnBtn").addEventListener("click", submitMailReturnRequest);
  $("mailSubmitAdvanceBtn").addEventListener("click", submitMailAdvanceRequest);
  $("mailSubmitLeaveBtn").addEventListener("click", submitMailLeaveRequest);
  $("mailDecisionConfirmBtn").addEventListener("click", confirmMailDecision);
  $("mailDecisionChoice").addEventListener("change", ()=>{
    const choice = $("mailDecisionChoice").value;
    $("mailDecisionPartialWrap").style.display = choice==="partial" ? "" : "none";
    $("mailDecisionBoxWrap").style.display = choice==="reject" ? "none" : "";
  });
  $("mailDecisionCancelBtn").addEventListener("click", closeMailDecisionModal);
  $("printLabelConfirmBtn").addEventListener("click", confirmPrintLabel);
  $("printLabelCancelBtn").addEventListener("click", closePrintLabelModal);
  $("mailToggleBtn").addEventListener("click", ()=> switchTab("mail"));
  $("payrollToggleBtn").addEventListener("click", ()=> switchTab("payroll"));
  $("itemCardSearchInput").addEventListener("input", renderItemCards);
  $("submitBonusBtn").addEventListener("click", submitBonusOrDeduction);
  $("addSeasonBtn").addEventListener("click", addSeason);
  // the screen: one line per invoice (number, customer, wage, arrow) with the dates and count under it; the print keeps the full table
  const showTailorReport = ()=>{ $("tailorReportView").innerHTML = buildTailorMonthlyReport($("tailorReportSelect").value, $("tailorReportMonth").value || todayStr().slice(0,7)); linifyTable($("tailorReportView").querySelector("table")); };
  $("tailorReportSelect").addEventListener("change", showTailorReport);
  $("tailorReportMonth").addEventListener("change", showTailorReport);
  $("printTailorReportBtn").addEventListener("click", ()=>{ printHtml(`<div style="direction:rtl;">${buildTailorMonthlyReport($("tailorReportSelect").value, $("tailorReportMonth").value || todayStr().slice(0,7))}</div>`); });
  $("alterReportMonth").addEventListener("change", renderAlterationsMonthlyReport);
  $("rpSaveBtn").addEventListener("click", saveNewRepair);
  $("repairsSearch").addEventListener("input", renderRepairsList);
  document.querySelectorAll(".repairs-filter-btn").forEach(b=> b.addEventListener("click", ()=>{ repairsFilter = b.dataset.f; renderRepairsList(); }));
  $("setRepairWagePercent").addEventListener("change", ()=>{
    const v = parseFloat($("setRepairWagePercent").value);
    if(!(v>=0 && v<=100)){ showToast("النسبة بين 0 و100"); $("setRepairWagePercent").value = state.settings.repairWagePercent||0; return; }
    const old = state.settings.repairWagePercent||0; state.settings.repairWagePercent = v; saveState();
    logAudit("repair_wage_percent_changed", {from:old, to:v});
    showToast(`أجر الخياط من الصيانة الخارجية: ${v}% من سعرها`);
  });
  ["bcTierFilter","bcActivityFilter","bcDebtFilter"].forEach(id=> $(id).addEventListener("change", ()=>{ broadcastPage=0; renderBroadcastList(); }));
  $("bcSearchInput").addEventListener("input", ()=>{ broadcastPage=0; renderBroadcastList(); });
  $("bcSource").addEventListener("change", ()=>{ broadcastPage=0; renderBroadcastList(); });
  $("bcImportFile").addEventListener("change", e=> importBroadcastFile(e.target.files[0]));
  $("bcImportTemplateBtn").addEventListener("click", downloadBroadcastTemplate);
  $("bcImportClearBtn").addEventListener("click", clearBroadcastImported);
  $("bcMessageInput").addEventListener("input", renderBroadcastList);
  $("resetBroadcastBtn").addEventListener("click", resetBroadcastCampaign);
  $("exportBroadcastExcelBtn").addEventListener("click", exportBroadcastToExcel);
  $("bcPrevPageBtn").addEventListener("click", ()=>{ broadcastPage--; renderBroadcastList(); });
  $("bcNextPageBtn").addEventListener("click", ()=>{ broadcastPage++; renderBroadcastList(); });
  $("cuttingImgFrontInput").addEventListener("change", (e)=> handleCuttingImageUpload("front", e.target.files[0]));
  $("cuttingImgBackInput").addEventListener("change", (e)=> handleCuttingImageUpload("back", e.target.files[0]));
  $("cuttingImgViewFront").addEventListener("click", ()=>{ cuttingImgCurrentView="front"; cuttingImgArmedField=null; renderCuttingImageEditor(); });
  $("cuttingImgViewBack").addEventListener("click", ()=>{ cuttingImgCurrentView="back"; cuttingImgArmedField=null; renderCuttingImageEditor(); });
  $("cuttingImgCanvas").addEventListener("click", handleCuttingImageClick);
  $("legDeliverCancelBtn").addEventListener("click", closeLegacyDeliverModal);
  $("legDeliverNetworkInput").addEventListener("input", ()=>{ $("legDeliverNetworkWrap").style.display = (parseFloat($("legDeliverNetworkInput").value)||0)>0 ? "" : "none"; });
  $("searchVouchersBtn").addEventListener("click", renderVouchersLog);
  $("voucherSearch").addEventListener("input", renderVouchersLog);
  $("voucherLookupNo").addEventListener("input", renderVoucherLookup);
  $("voucherLookupType").addEventListener("change", renderVoucherLookup);
  $("voucherFilterType").addEventListener("change", renderVouchersLog);
  $("returnPeriodWrap").innerHTML = periodPickerHtml("return"); bindPeriodPicker("return");
  $("searchReturnsBtn").addEventListener("click", renderReturns);
  $("returnSearch").addEventListener("input", renderReturns);
  $("garmInvPeriodWrap").innerHTML = periodPickerHtml("garmInv"); bindPeriodPicker("garmInv");
  $("noFabricWagePeriodWrap").innerHTML = periodPickerHtml("noFabricWage"); bindPeriodPicker("noFabricWage");
  $("expenseSubItemsPeriodWrap").innerHTML = periodPickerHtml("expSub"); bindPeriodPicker("expSub");
  $("undelPeriodWrap").innerHTML = periodPickerHtml("undel"); bindPeriodPicker("undel");
  $("fullLogPeriodWrap").innerHTML = extendedPeriodPickerHtml("fullLog"); bindExtendedPeriodPicker("fullLog");
  $("showFullLogBtn").addEventListener("click", showFullActivityLog);
  $("vatCalcPeriodWrap").innerHTML = extendedPeriodPickerHtml("vatCalc"); bindExtendedPeriodPicker("vatCalc");
  $("showVatCalcBtn").addEventListener("click", showVatCalculator);
  $("addVatPaymentBtn").addEventListener("click", ()=>{
    const date = $("vatPaymentDate").value || todayStr();
    const amount = parseFloat($("vatPaymentAmount").value)||0;
    const note = $("vatPaymentNote").value.trim();
    if(amount<=0){ showToast("أدخل مبلغ صحيح"); return; }
    state.vatPayments.push({id:newId(), date, amount, note, recordedBy:currentUser.username});
    saveState(); renderVatLedger();
    $("vatPaymentAmount").value=""; $("vatPaymentNote").value="";
    showToast("تم تسجيل دفعة الضريبة");
  });
  $("loadAuditLogBtn").addEventListener("click", loadAndRenderAuditLog);
  $("loadWriteLogBtn").addEventListener("click", loadAndRenderWriteLog);
  $("runIntegrityCheckBtn").addEventListener("click", renderIntegrityCheck);
  $("submitReturnBtn").addEventListener("click", submitInvoiceReturn);
})();
