// ---------------- balances ledger (per-user cash boxes, advisory, transfers, expenses) ----------------
function findCashBox(id){ return state.cashBoxes.find(b=>b.id===id); }
function mainBoxOf(username, type){ return state.cashBoxes.find(b=>b.owner===username && b.type===type && b.isMain); }
function userBoxes(username){ return state.cashBoxes.filter(b=>b.owner===username); }
function boxTotal(box){ return (box.openingBalance||0) + (box.balance||0); }
function applyGarmentAdvisory(g){
  if(g.advisoryApplied) return;
  const s=state.settings;
  const credit = {
    fabric: garmentFabricCost(g),
    padding: s.padding||0,
    wages: tailorWageFor(g),   // the sewing tailor's own rate once known, the default wage until then
    embroidery: g.hasEmbroidery ? (s.embroideryWage||0) : 0,
  };
  state.advisory.fabric += credit.fabric;
  state.advisory.padding += credit.padding;
  state.advisory.wages += credit.wages;
  state.advisory.embroidery += credit.embroidery;
  g.advisoryCredit = credit;
  g.advisoryApplied = true;
}
// the guideline balances, rebuilt from what actually happened instead of a running total: a cost is owed
// once it is incurred — fabric and padding when the thobe is cut, the tailor's wage and the embroidery
// when the sewing is done (a cancelled thobe keeps what it had reached) — and comes off as it is paid:
// expenses under the linked category, fabric bought through purchases, salaries / advances paid to tailors.
// (They were credited for every thobe the moment its invoice was saved and never matched the payroll.)
function computeAdvisory(){
  const s = state.settings, det = {fabric:{cr:[],db:[]}, padding:{cr:[],db:[]}, wages:{cr:[],db:[]}, embroidery:{cr:[],db:[]}};
  const cr = (k, c, date, label)=>{ if(c>0.001) det[k].cr.push({c, date, label}); };
  const db = (k, amount, date, label)=>{ if(amount>0.001) det[k].db.push({amount, date, label}); };
  state.invoices.forEach(inv=> inv.garments.forEach((g,i)=>{
    const lbl = `فاتورة #${inv.number} — ثوب ${i+1}`;
    // older thobes can be past a stage without its date: the stage they reached still counts
    const pastCut = ["قص","تفصيل","جاهز","تسليم","معلقة"].includes(g.status), pastSewn = ["جاهز","تسليم","معلقة"].includes(g.status);
    const cutOn = g.cutDate || (pastCut ? (g.tailorCompletedDate||g.readyDate||g.deliveredDate||inv.date) : null);
    const sewnOn = g.tailorCompletedDate || (pastSewn ? (g.qcPassedDate||g.readyDate||g.deliveredDate||cutOn) : null);
    if(cutOn){ cr("fabric", garmentFabricCost(g), cutOn, lbl); cr("padding", s.padding||0, cutOn, lbl); }
    if(sewnOn){ cr("wages", tailorWageFor(g), sewnOn, lbl+(g.tailor?" — "+g.tailor:"")); if(g.hasEmbroidery) cr("embroidery", s.embroideryWage||0, sewnOn, lbl); }
  }));
  (state.repairs||[]).forEach(r=>{ if(r.status!=="ملغي" && (r.tailorWage||0)>0 && r.readyDate) cr("wages", r.tailorWage, r.readyDate, `صيانة ص-${r.number}${r.tailor?" — "+r.tailor:""}`); });
  state.expenseCategories.filter(c=>c.advisoryKey && det[c.advisoryKey]).forEach(c=>
    state.expenses.filter(e=>e.categoryId===c.id).forEach(e=> db(c.advisoryKey, e.amount||0, e.date, `مصروف${e.voucherNo?" — سند صرف "+e.voucherNo:""}${e.paidTo?" — "+e.paidTo:""}`)));
  const isFabric = id=>{ const c = findItemCard(id); return c && c.type==="fabric"; };
  state.purchases.filter(x=>isFabric(x.itemCardId)).forEach(x=> db("fabric", (x.quantity||0)*(x.unitPrice||0), x.date, `شراء قماش — فاتورة ${x.invoiceNo||""}`));
  state.purchaseReturns.filter(x=>isFabric(x.itemCardId)).forEach(x=> cr("fabric", x.value||0, x.date, "مرتجع مشتريات قماش"));
  const tailors = state.users.filter(u=>u.role==="خياط").map(u=>u.username);
  state.payrollLedger.filter(e=>(e.type==="payment"||e.type==="advance") && tailors.includes(e.username)).forEach(e=> db("wages", e.amount||0, e.date, `${e.type==="advance"?"سلفة":"راتب"} ${e.username}${e.voucherNo?" — سند صرف "+e.voucherNo:""}`));
  const totals = {};
  Object.keys(det).forEach(k=>{ const d = det[k]; d.crTotal = d.cr.reduce((a,x)=>a+x.c,0); d.dbTotal = d.db.reduce((a,x)=>a+x.amount,0); totals[k] = Math.round((d.crTotal - d.dbTotal)*100)/100; });
  return {totals, det};
}
// the wages guideline was credited with the default wage when the invoice was saved, but the tailor is
// paid his own rate for the category — so once the tailor is known the credit is trued up to that rate,
// otherwise the balance drifted negative by the difference on every thobe. A wage already paid stays as it was.
function syncGarmentWageAdvisory(g){
  if(!g.advisoryApplied || !g.advisoryCredit || g.wagePaidOut || g.status==="ملغي") return;
  const wage = tailorWageFor(g), diff = wage - (g.advisoryCredit.wages||0);
  if(Math.abs(diff) < 0.001) return;
  state.advisory.wages += diff;
  g.advisoryCredit.wages = wage;
}
function reverseGarmentAdvisory(g){
  if(!g.advisoryApplied || !g.advisoryCredit) return;
  state.advisory.fabric -= g.advisoryCredit.fabric;
  state.advisory.padding -= g.advisoryCredit.padding;
  state.advisory.wages -= g.advisoryCredit.wages;
  state.advisory.embroidery -= g.advisoryCredit.embroidery;
  g.advisoryApplied = false;
}
// ---- card payments: مدى or فيزا/ماستر, each with its own bank fee (incl. the VAT on it) ----
function cardFeeRate(type){
  if(type==="visa"){ const v = state.settings.bankFeeVisaPercent; return (v===null || v===undefined || v==="" || isNaN(parseFloat(v))) ? null : parseFloat(v); }
  return state.settings.bankFeePercent||0;
}
// the fee a payment cost — fixed on the payment when it was taken; older payments (before card types)
// fall back to the مدى rate, which is how they were always counted
function networkFeeOf(p){
  if(!p || !p.network) return 0;
  if(p.bankFee!==undefined && p.bankFee!==null) return p.bankFee;
  return p.network*(state.settings.bankFeePercent||0)/100;
}
function networkNetOf(p){ return (p && p.network) ? p.network - networkFeeOf(p) : 0; }
function cardTypeOptionsHtml(cur){
  const visaRate = cardFeeRate("visa");
  return `<option value="mada" ${cur!=="visa"?"selected":""}>مدى (${(state.settings.bankFeePercent||0)}%)</option>`
    + `<option value="visa" ${cur==="visa"?"selected":""} ${visaRate===null?"disabled":""}>فيزا / ماستر${visaRate===null?" — حدّد نسبتها من الإعدادات":` (${visaRate}%)`}</option>`;
}
function refreshCardTypeSelects(){ document.querySelectorAll(".card-type-select").forEach(s=>{ const cur = s.value; s.innerHTML = cardTypeOptionsHtml(cur); }); }
function readCardType(id){ const el = typeof id==="string" ? $(id) : id; const v = el && el.value; return v==="visa" && cardFeeRate("visa")!==null ? "visa" : "mada"; }
// a select's "شبكة — فيزا" option, for screens that pick the method from one list
function readMethodCard(method){ return method==="network_visa" ? "visa" : "mada"; }
function isNetworkMethod(method){ return method==="network" || method==="network_visa"; }
function applyPaymentToBalances(p, ownerUsername){
  if(p.appliedToBalances) return;
  const owner = ownerUsername || p.recordedBy || (currentUser&&currentUser.username);
  if(!owner) return;
  p.recordedBy = owner;
  if(p.cash){ const box=mainBoxOf(owner,"cash"); if(box) box.balance += p.cash; }
  if(p.network){
    if(p.bankFee===undefined || p.bankFee===null){
      p.cardType = p.cardType==="visa" ? "visa" : "mada";
      p.bankFee = Math.round(p.network*(cardFeeRate(p.cardType)||0))/100;
    }
    const box=mainBoxOf(owner,"network"); if(box) box.balance += p.network - p.bankFee;
  }
  p.appliedToBalances = true;
}
function reversePaymentFromBalances(p){
  if(!p.appliedToBalances) return;
  const owner = p.recordedBy;
  if(p.cash && owner){ const box=mainBoxOf(owner,"cash"); if(box) box.balance -= p.cash; }
  if(p.network && owner){ const box=mainBoxOf(owner,"network"); if(box) box.balance -= networkNetOf(p); }
  p.appliedToBalances = false;
}
function nextVoucherNo(){ const n=state.settings.nextVoucherNumber||1; state.settings.nextVoucherNumber=n+1; return n; }
function nextCustomerCode(){ const n=state.settings.nextCustomerCode||1; state.settings.nextCustomerCode=n+1; return n; }
function nextItemCode(){ const n=state.settings.nextItemCode||1; state.settings.nextItemCode=n+1; return n; }

// ---------------- shift closing: cash audit & smart assistant ----------------
function seasonGarmentCount(season){
  let count = 0;
  state.invoices.forEach(inv=>{
    if(inv.date < season.startDate || inv.date > season.endDate) return;
    count += inv.garments.filter(g=>g.status!=="ملغي").length;
  });
  return count;
}
function seasonEffectiveCapacity(season){
  const tailorTotal = state.users.filter(u=>u.role==="خياط").reduce((a,u)=>a+(u.productionCapacity||0),0);
  return (season.capacity||0) + tailorTotal;
}
function renderSeasonsList(){
  const el = $("seasonsListView");
  if(!el) return;
  if(!state.seasons.length){ el.innerHTML = `<p class="sub">ما فيه مواسم معرّفة بعد.</p>`; return; }
  el.innerHTML = state.seasons.slice().reverse().map(season=>{
    const idx = state.seasons.indexOf(season);
    const used = seasonGarmentCount(season);
    const effCapacity = seasonEffectiveCapacity(season);
    const remaining = effCapacity - used;
    const pct = Math.min(100, (used/effCapacity)*100);
    const overCapacity = remaining < 0;
    const tailorTotal = effCapacity - season.capacity;
    return `<div class="garment-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <b>${esc(season.name||"موسم بدون اسم")}</b>
        <button class="icon-btn" onclick="removeSeason(${idx})" title="حذف الموسم">حذف</button>
      </div>
      <p class="sub" style="margin:4px 0;">من ${season.startDate} إلى ${season.endDate}</p>
      <div style="background:var(--surface2);border-radius:8px;height:10px;overflow:hidden;margin:8px 0;">
        <div style="background:${overCapacity?'var(--loss)':'var(--gold)'};height:100%;width:${pct}%;"></div>
      </div>
      <p style="margin:0;font-size:13px;${overCapacity?'color:var(--loss);font-weight:700;':''}">
        ${used} / ${effCapacity} قطعة مستقبَلة ${overCapacity?`— تجاوزت طاقتك بـ${Math.abs(remaining)} قطعة`:`— المتبقي: ${remaining} قطعة`}
        <span class="sub" style="font-size:11px;">(محسوبة من قدرة ${state.users.filter(u=>u.role==="خياط" && (u.productionCapacity||0)>0).length} خياط نشط)</span>
      </p>
    </div>`;
  }).join("");
}
function addSeason(){
  const name = $("seasonName").value.trim();
  const startDate = $("seasonStart").value;
  const endDate = $("seasonEnd").value;
  if(!startDate || !endDate){ showToast("حدد تاريخ البداية والنهاية"); return; }
  if(endDate < startDate){ showToast("تاريخ النهاية قبل البداية؟"); return; }
  state.seasons.push({id:newId(), name, startDate, endDate, capacity:0});
  saveState(); renderAll();
  $("seasonName").value=""; $("seasonStart").value=""; $("seasonEnd").value="";
  showToast("تم إضافة الموسم — حدد قدرة كل خياط من شاشة المستخدمين عشان تحتسب الطاقة");
}
async function removeSeason(i){
  if(!await showConfirm("متأكد تبي تحذف هذا الموسم؟")) return;
  state.seasons.splice(i,1); saveState(); renderAll();
}
// what the tailors can still sew from `day` to the end of its month: each one's daily target × the days left
// (the selected day included) — the production screen's «القدرة المتبقية للمحل حتى نهاية الشهر»
function shopRemainingCapacity(day){
  day = day || todayStr();
  const [y,m] = day.split("-").map(Number);
  const remainingDays = new Date(y, m, 0).getDate() - new Date(day+"T00:00:00").getDate() + 1;
  return state.users.filter(u=>u.role==="خياط").reduce((a,t)=> a + (t.dailyCapacity||0)*remainingDays, 0);
}
function renderProductionTracking(){
  const el = $("productionTrackingView");
  if(!el) return;
  const day = $("productionDate").value || todayStr();
  const [y,m] = day.split("-").map(Number);
  const monthLabel = day.slice(0,7);
  const lastDayOfMonth = new Date(y, m, 0).getDate();
  const dayOfMonth = new Date(day+"T00:00:00").getDate();
  const remainingDaysInMonth = lastDayOfMonth - dayOfMonth + 1; // including the selected day itself

  const tailors = state.users.filter(u=>u.role==="خياط");
  if(!tailors.length){ el.innerHTML = `<p class="sub">ما فيه حسابات خياطين مضافة بعد.</p>`; return; }

  const rows = tailors.map(t=>{
    let todayCount=0, monthCount=0;
    state.invoices.forEach(inv=> inv.garments.forEach(g=>{
      if(g.tailor!==t.username || !g.tailorCompletedDate) return;
      if(g.tailorCompletedDate===day) todayCount++;
      if(g.tailorCompletedDate.slice(0,7)===monthLabel) monthCount++;
    }));
    const target = t.dailyCapacity||0;
    const diff = todayCount - target;
    const rawRemainingCapacity = target * remainingDaysInMonth;
    return {t, todayCount, monthCount, target, diff, rawRemainingCapacity};
  });
  const totalTodayTarget = rows.reduce((a,r)=>a+r.target,0);
  const totalTodayActual = rows.reduce((a,r)=>a+r.todayCount,0);
  const totalRemainingCapacity = rows.reduce((a,r)=>a+r.rawRemainingCapacity,0);

  el.innerHTML = `<div class="remaining-box"><span>إجمالي إنتاج اليوم مقابل الهدف</span><span class="amt">${totalTodayActual} / ${totalTodayTarget}</span></div>
    <div class="remaining-box" style="margin-top:8px;"><span>إجمالي القدرة المتبقية للمحل حتى نهاية الشهر</span><span class="amt">${totalRemainingCapacity} ثوب</span></div>
    <div class="table-wrap" style="margin-top:14px;"><table><thead><tr>
    <th>الخياط</th><th>الهدف اليومي</th><th>الإنتاج الفعلي اليوم</th><th>الحالة</th><th>الإنتاج الفعلي هذا الشهر</th><th>القدرة المتبقية لباقي الشهر</th>
    </tr></thead><tbody>` +
    rows.map(r=>{
      let statusHtml;
      if(r.target<=0) statusHtml = `<span class="sub">ما حُدّدت له قدرة إنتاجية</span>`;
      else if(r.diff>=0) statusHtml = `<span class="badge b-done">حقق الهدف${r.diff>0?" (+"+r.diff+")":""}</span>`;
      else statusHtml = `<span class="badge b-pending">ناقص ${Math.abs(r.diff)}</span>`;
      return `<tr><td>${esc(r.t.username)}</td><td>${r.target||"—"}</td><td>${r.todayCount}</td><td>${statusHtml}</td><td>${r.monthCount}</td><td>${r.target>0?r.rawRemainingCapacity+" ثوب":"—"}</td></tr>`;
    }).join("") +
    `</tbody></table></div>`;
}
function computeShiftExpected(username, date){
  let sysCash=0, sysNetwork=0;
  const payRefs = [];
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=>{
    if(p.recordedBy===username && p.date===date){
      sysCash+=p.cash||0; sysNetwork+=p.network||0;
      payRefs.push({source:"فاتورة تفصيل", invNumber:inv.number, cash:p.cash||0, network:p.network||0, cashReceiptNo:p.cashReceiptNo, networkReceiptNo:p.networkReceiptNo});
    }
  }));
  state.salesInvoices.forEach(inv=>{
    if(inv.recordedBy===username && inv.date===date && inv.payment){
      sysCash += inv.payment.cash||0; sysNetwork += inv.payment.network||0;
      payRefs.push({source:"فاتورة مبيعات", invNumber:inv.number, cash:inv.payment.cash||0, network:inv.payment.network||0, cashReceiptNo:null, networkReceiptNo:inv.payment.receipt});
    }
  });
  (state.openingDebtPayments||[]).forEach(p=>{
    if(p.recordedBy===username && p.date===date){
      sysCash += p.cash||0; sysNetwork += p.network||0;
      payRefs.push({source:"دين سابق", invNumber:"مستفيد "+p.customerCode, cash:p.cash||0, network:p.network||0, cashReceiptNo:null, networkReceiptNo:p.receipt||null});
    }
  });
  (state.repairs||[]).forEach(r=> (r.payments||[]).forEach(p=>{
    if(p.recordedBy===username && p.date===date){
      sysCash += p.cash||0; sysNetwork += p.network||0;
      payRefs.push({source:"صيانة خارجية", invNumber:"ص-"+r.number, cash:p.cash||0, network:p.network||0, cashReceiptNo:p.cashReceiptNo, networkReceiptNo:p.networkReceiptNo});
    }
  }));
  const sysTransfers = state.transferRequests.filter(r=>r.status==="accepted" && r.toOwner===username && r.resolvedAt===date).reduce((a,r)=>a+r.amount,0);
  // a cross-user transfer this user SENT is deducted from their box the instant it's sent (see
  // transferFunds()), not when it's accepted/rejected — so it must reduce today's expected cash too,
  // whatever happens to it afterwards. If it's later rejected and the money is returned, that return
  // is dated by resolvedAt, so it only offsets the expected total on the day it actually comes back.
  const sysTransfersOut = state.transferRequests.filter(r=>r.fromOwner===username && r.createdAt===date).reduce((a,r)=>a+r.amount,0);
  const sysTransfersReturned = state.transferRequests.filter(r=>r.status==="rejected" && r.fromOwner===username && r.resolvedAt===date).reduce((a,r)=>a+r.amount,0);
  // expenses already formally recorded (شاشة المصروفات) and paid out of this user's own box(es) on this
  // date — that cash/network amount legitimately left the box for a documented reason. Without this, the
  // shift audit falsely reports a shortage equal to every such expense, since it only ever summed money
  // coming IN (payments/transfers) and had no idea money could also legitimately go OUT via a real expense.
  let recordedCashExpenses = 0, recordedNetworkExpenses = 0;
  state.expenses.forEach(e=>{
    if(e.date!==date) return;
    const box = findCashBox(e.sourceBoxId);
    if(!box || box.owner!==username) return;
    if(box.type==="cash") recordedCashExpenses += e.amount;
    else if(box.type==="network") recordedNetworkExpenses += e.amount;
  });
  // every other documented movement in/out of this user's boxes today — vouchers, customer refunds,
  // paid purchases and supplier payments, salaries/advances, cash back from a supplier return.
  // These all move real money but were left out, so each one showed up as a false shortage/surplus.
  const ownBox = id=>{ const b=findCashBox(id); return !!b && b.owner===username; };
  const otherMoves = [];
  state.vouchers.forEach(v=>{ if(v.date===date && ownBox(v.boxId)) otherMoves.push({label:`سند ${v.type==="receipt"?"قبض":"صرف"} ${v.voucherNo}`, amount: v.type==="receipt" ? v.amount : -v.amount}); });
  state.invoiceReturns.forEach(r=>{ if(r.date===date && r.refundAmount && ownBox(r.boxId)) otherMoves.push({label:`استرداد مرتجع فاتورة ${r.invoiceNumber}`, amount:-r.refundAmount}); });
  (state.salesReturns||[]).forEach(r=>{ if(r.date===date && r.refundAmount && ownBox(r.boxId)) otherMoves.push({label:`استرداد مرتجع مبيعات ${r.saleInvoiceNumber}`, amount:-r.refundAmount}); });
  (state.legacyPayments||[]).forEach(l=>{ if(l.date===date && l.recordedBy===username && legacyCashOf(l)) otherMoves.push({label:"تحصيل قطعة قديمة (سجل سابق)", amount:legacyCashOf(l)}); });
  (state.repairs||[]).forEach(r=> (r.refunds||[]).forEach(f=>{ if(f.date===date && f.owner===username) otherMoves.push({label:`استرداد صيانة ملغاة ص-${r.number}`, amount:-((f.cash||0)+(f.network||0))}); }));
  state.purchases.forEach(p=>{ if(p.date===date && p.payStatus==="paid" && ownBox(p.sourceBoxId)) otherMoves.push({label:`فاتورة شراء ${p.invoiceNo}`, amount:-p.total}); });
  state.purchaseReturns.forEach(r=>{ if(r.date===date && r.payStatus==="paid" && ownBox(r.boxId)) otherMoves.push({label:"مرتجع مشتريات (مبلغ مسترد)", amount:r.value}); });
  state.suppliers.forEach(s=> (s.payments||[]).forEach(sp=>{ if(sp.date===date && ownBox(sp.boxId)) otherMoves.push({label:`تسديد ${(s.kind||"مورد")==="مورد"?"مورد ":""}${s.name}`, amount:-sp.amount}); }));
  state.payrollLedger.forEach(e=>{ if(e.date===date && (e.type==="payment"||e.type==="advance") && ownBox(e.boxId)) otherMoves.push({label:`${e.type==="advance"?"سلفة":"راتب"} ${e.username}`, amount:-e.amount}); });
  const sysOtherNet = otherMoves.reduce((a,m)=>a+m.amount,0);
  const total = sysCash+sysNetwork+sysTransfers-sysTransfersOut+sysTransfersReturned-recordedCashExpenses-recordedNetworkExpenses+sysOtherNet;
  return {sysCash, sysNetwork, sysTransfers, sysTransfersOut, sysTransfersReturned, recordedCashExpenses, recordedNetworkExpenses, sysOtherNet, otherMoves, total, payRefs};
}
function runShiftAudit(){
  const date = $("shiftAuditDate").value || todayStr();
  const actualCash = parseFloat($("shiftActualCash").value)||0;
  const networkActual = parseFloat($("shiftNetworkActual").value)||0;
  const transfersActual = parseFloat($("shiftTransfersActual").value)||0;
  const pettyExpenses = parseFloat($("shiftPettyExpenses").value)||0;
  const expected = computeShiftExpected(currentUser.username, date);
  const physicalTotal = actualCash + pettyExpenses + networkActual + transfersActual;
  const diff = physicalTotal - expected.total;
  window.__lastShiftAudit = {date, actualCash, networkActual, transfersActual, pettyExpenses, expected, physicalTotal, diff};
  const recordedExpTotal = expected.recordedCashExpenses + expected.recordedNetworkExpenses;
  const netTransfersOut = expected.sysTransfersOut - expected.sysTransfersReturned;
  let html = `<div class="remaining-box"><span>المتوقع من النظام (كاش ${expected.sysCash.toFixed(0)} + شبكة ${expected.sysNetwork.toFixed(0)} + تحويلات مستلمة ${expected.sysTransfers.toFixed(0)}${netTransfersOut>0?` − تحويلات مرسلة ${netTransfersOut.toFixed(0)}`:""}${recordedExpTotal>0?` − مصروفات مسجّلة ${recordedExpTotal.toFixed(0)}`:""}${Math.abs(expected.sysOtherNet)>0.001?` ${expected.sysOtherNet>0?"+":"−"} حركات صندوق أخرى ${Math.abs(expected.sysOtherNet).toFixed(0)}`:""})</span><span class="amt">${expected.total.toFixed(2)} ريال</span></div>`;
  const cardDay = typeof cardTakingsOf==="function" ? cardTakingsOf(currentUser.username, date) : null;
  if(cardDay && cardDay.gross){
    html += `<p class="sub" style="margin:4px 0;">ℹ الشبكة محسوبة بالمبلغ كامل مثل جهاز الشبكة (${fmtSar(cardDay.gross)} ﷼). خصم البنك عليها ${fmtSar(cardDay.fee)} ﷼، والصافي اللي يوصل البنك ${fmtSar(cardDay.gross-cardDay.fee)} ﷼ — الخصم مسجّل مصروف «عمولة الشبكة» وما يدخل في العجز والزيادة.</p>`;
  }
  if(netTransfersOut>0){
    html += `<p class="sub" style="margin:4px 0;">ℹ تم خصم ${netTransfersOut.toFixed(0)} ريال تحويلات أرسلتها من صندوقك اليوم لمستخدم آخر (ما رجعت لك حتى الآن).</p>`;
  }
  if(recordedExpTotal>0){
    html += `<p class="sub" style="margin:4px 0;">ℹ تم خصم ${recordedExpTotal.toFixed(0)} ريال مصروفات مسجّلة رسمياً من صندوقك اليوم تلقائياً — لا تكتبها مرة ثانية بخانة "المصروفات النثرية" تحت، إلا لو فيه مصروف ثاني ما سجّلته رسمياً بعد.</p>`;
  }
  if(expected.otherMoves.length){
    html += `<p class="sub" style="margin:4px 0;">ℹ حركات صندوق أخرى اليوم محسوبة تلقائياً: ${expected.otherMoves.map(m=>`${esc(m.label)} (${m.amount>0?"+":"−"}${Math.abs(m.amount).toFixed(0)})`).join("، ")}</p>`;
  }
  html += `<div class="remaining-box" style="margin-top:6px;"><span>الإجمالي الفعلي (من واقع الدرج)</span><span class="amt">${physicalTotal.toFixed(2)} ريال</span></div>`;
  if(Math.abs(diff)<0.5){
    html += `<div class="remaining-box" style="margin-top:6px;border-color:var(--profit);"><span><b>متوافق</b></span><span class="amt" style="color:var(--profit);">لا يوجد فرق</span></div>`;
  } else {
    const label = diff>0 ? "زيادة" : "عجز";
    html += `<div class="remaining-box" style="margin-top:6px;border-color:var(--loss);"><span><b>يوجد ${label} بمبلغ</b></span><span class="amt" style="color:var(--loss);">${Math.abs(diff).toFixed(2)} ريال</span></div>`;
    html += `<button class="btn btn-ghost btn-sm" id="startInvestigationBtn" style="margin-top:8px;">هل تريد المساعدة في البحث عن ${label==="عجز"?"العجز":"الزيادة"}؟</button>`;
    html += `<div id="investigationTool" style="display:none;margin-top:10px;"></div>`;
  }
  html += `<button class="btn btn-gold btn-sm" id="saveShiftClosingBtn" style="margin-top:10px;">حفظ سجل الإقفال</button>`;
  html += ` <button class="btn btn-ghost btn-sm" id="printShiftAuditBtn" style="margin-top:10px;">طباعة التقرير</button>`;
  $("shiftAuditResult").innerHTML = html;
  $("printShiftAuditBtn").addEventListener("click", ()=> printHtml(shiftClosingPrintHtml({username:currentUser.username, date, actualCash, networkActual, transfersActual, pettyExpenses,
    systemCash:expected.sysCash, systemNetwork:expected.sysNetwork, systemTransfers:expected.sysTransfers, systemTotal:expected.total, physicalTotal, diff}, expected)));
  if($("startInvestigationBtn")) $("startInvestigationBtn").addEventListener("click", showInvestigationTool);
  $("saveShiftClosingBtn").addEventListener("click", saveShiftClosing);
}
function showInvestigationTool(){
  const el = $("investigationTool");
  el.style.display = "";
  el.innerHTML = `<p class="sub">اكتب أرقام السندات أو الفواتير اللي عندك بالدفتر أو الدرج، وحدة بكل سطر أو مفصولة بفاصلة.</p>
    <textarea id="investigationInput" rows="3" style="width:100%;background:var(--surface2);border:1px solid var(--border);border-radius:9px;padding:9px 11px;color:var(--ivory);font-family:inherit;font-size:14px;" placeholder="مثلاً: 12, 13, NET-4021"></textarea>
    <button class="btn btn-ghost btn-sm" id="runInvestigationBtn" style="margin-top:8px;">تحقّق</button>
    <div id="investigationResults" style="margin-top:10px;"></div>`;
  $("runInvestigationBtn").addEventListener("click", runInvestigation);
}
function runInvestigation(){
  const raw = $("investigationInput").value.trim();
  if(!raw){ showToast("أدخل رقم واحد على الأقل"); return; }
  const tokens = raw.split(/[\n,،]/).map(t=>t.trim()).filter(Boolean);
  const audit = window.__lastShiftAudit;
  const results = tokens.map(tok=>{
    const match = audit.expected.payRefs.find(r=> String(r.cashReceiptNo)===tok || String(r.networkReceiptNo)===tok || r.invNumber===tok);
    if(match){
      return `<div class="item-row"><span>${tok} — موجود بالنظام (${match.source} #${match.invNumber} — كاش ${match.cash.toFixed(0)} / شبكة ${match.network.toFixed(0)})</span></div>`;
    }
    return `<div class="item-row" style="color:var(--loss);"><span>${tok} — غير مسجّل بالنظام لهذا اليوم — محتمل يكون هو سبب الفرق، تأكد منه يدوياً</span></div>`;
  }).join("");
  $("investigationResults").innerHTML = results + `<p class="sub" style="margin-top:8px;">ℹ هذي أداة إرشادية بس — ما تعدّل أي شي بحسابات النظام تلقائياً. أي تصحيح تسويه بنفسك يدوياً (مصروف، دفعة ناقصة، إلخ).</p>`;
}
async function saveShiftClosing(){
  const a = window.__lastShiftAudit;
  if(!a){ showToast("اضغط احسب أولاً"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  state.shiftClosings.push({
    id: newId(), username: currentUser.username, date: a.date,
    actualCash:a.actualCash, networkActual:a.networkActual, transfersActual:a.transfersActual, pettyExpenses:a.pettyExpenses,
    systemCash:a.expected.sysCash, systemNetwork:a.expected.sysNetwork, systemTransfers:a.expected.sysTransfers,
    systemTotal:a.expected.total, physicalTotal:a.physicalTotal, diff:a.diff, timestamp:serverDate().toISOString(),
  });
  if(!await saveStateWithRollback(snapshot)) return; // don't claim success below if the closing record never actually made it to the cloud
  logAudit("shift_closing_saved", {date:a.date, systemTotal:a.expected.total, physicalTotal:a.physicalTotal, diff:a.diff});
  showToast("تم حفظ سجل الإقفال");
}
function shiftClosingPrintHtml(c, expected){
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const row = (k,v)=> `<tr><td>${k}</td><td>${v}</td></tr>`;
  const ok = Math.abs(c.diff||0)<0.5;
  const result = ok ? "متوافق — لا يوجد فرق" : `${c.diff>0?"زيادة":"عجز"} بمبلغ ${sar(Math.abs(c.diff))}`;
  let extra = "";
  if(expected){
    const out = expected.sysTransfersOut - expected.sysTransfersReturned, exp = expected.recordedCashExpenses + expected.recordedNetworkExpenses;
    extra = (out>0.001?row("تحويلات مرسلة", "− "+sar(out)):"") + (exp>0.001?row("مصروفات مسجّلة", "− "+sar(exp)):"") +
      (Math.abs(expected.sysOtherNet)>0.001?row("حركات صندوق أخرى", (expected.sysOtherNet>0?"+ ":"− ")+sar(Math.abs(expected.sysOtherNet))):"");
  } else {
    // a saved closing keeps only the totals: show whatever else moved the expected figure as one net line
    const other = (c.systemTotal||0) - (c.systemCash||0) - (c.systemNetwork||0) - (c.systemTransfers||0);
    if(Math.abs(other)>0.001) extra = row("مصروفات وتحويلات وحركات أخرى (صافي)", (other>0?"+ ":"− ")+sar(Math.abs(other)));
  }
  return `<h2>تقرير إقفال الوردية — ${esc(c.username)} — ${c.date}</h2><p>${esc(state.settings.shopName||"")}</p>
    <table><thead><tr><th>البند</th><th>المبلغ</th></tr></thead><tbody>
      <tr><td colspan="2"><b>المتوقع من النظام</b></td></tr>
      ${row("كاش", sar(c.systemCash))}${row("شبكة", sar(c.systemNetwork))}${row("تحويلات مستلمة", sar(c.systemTransfers))}${extra}
      ${row("<b>إجمالي المتوقع</b>", `<b>${sar(c.systemTotal)}</b>`)}
      <tr><td colspan="2"><b>الفعلي من الدرج</b></td></tr>
      ${row("الكاش الفعلي", sar(c.actualCash))}${row("الشبكة", sar(c.networkActual))}${row("التحويلات البنكية", sar(c.transfersActual))}${row("مصروفات نثرية", sar(c.pettyExpenses))}
      ${row("<b>إجمالي الفعلي</b>", `<b>${sar(c.physicalTotal)}</b>`)}
      ${row("<b>النتيجة</b>", `<b>${result}</b>`)}
    </tbody></table>
    <p style="margin-top:30px;">توقيع الموظف: ____________ &nbsp;&nbsp;&nbsp; توقيع المدير: ____________</p>`;
}
function printShiftClosing(id){
  const c = state.shiftClosings.find(x=>x.id===id); if(c) printHtml(shiftClosingPrintHtml(c));
}
function renderShiftClosingsLog(){
  const el = $("shiftClosingsLog");
  if(!el) return;
  const mine = state.shiftClosings.filter(c=> currentUser.role==="مدير" || c.username===currentUser.username).slice(-20).reverse();
  el.innerHTML = mine.length ? `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المستخدم</th><th>المتوقع</th><th>الفعلي</th><th>الفرق</th><th></th></tr></thead><tbody>` +
    mine.map(c=>`<tr><td>${c.date}</td><td>${c.username}</td><td>${c.systemTotal.toFixed(0)} ﷼</td><td>${c.physicalTotal.toFixed(0)} ﷼</td><td style="color:${Math.abs(c.diff)<0.5?'var(--profit)':'var(--loss)'}">${c.diff>=0?"+":""}${c.diff.toFixed(0)} ﷼</td><td>${c.id?`<button class="btn btn-ghost btn-sm" onclick="printShiftClosing('${c.id}')">طباعة</button>`:""}</td></tr>`).join("") +
    `</tbody></table></div>` : `<p class="sub">ما فيه سجلات إقفال بعد.</p>`;
}
// receipts share the cash-payment counter, so a سند قبض number points at one document only
function nextReceiptVoucherNo(){ const n = nextVoucherNo(); state.settings.nextReceiptVoucherNumber = state.settings.nextVoucherNumber; return n; }
function nextPaymentVoucherNo(){ const n=state.settings.nextPaymentVoucherNumber||1; state.settings.nextPaymentVoucherNumber=n+1; return n; }
function renderVouchersTab(){
  const boxSel = $("voucherBox");
  if(!boxSel) return;
  boxSel.innerHTML = userBoxes(currentUser.username).map(b=>`<option value="${b.id}">${esc(b.name)} (${typeLabel(b.type)})</option>`).join("");
  if(!$("voucherPeriodWrap").innerHTML){ $("voucherPeriodWrap").innerHTML = periodPickerHtml("voucher"); bindPeriodPicker("voucher"); }
  renderVouchersLog();
}
async function submitVoucher(){
  const type = $("voucherType").value;
  const amount = parseFloat($("voucherAmount").value)||0;
  const party = $("voucherParty").value.trim();
  const boxId = $("voucherBox").value;
  const reason = $("voucherReason").value.trim();
  if(amount<=0){ showToast("أدخل مبلغ صحيح"); return; }
  if(!party){ showToast(type==="receipt" ? "أدخل اسم من استلمنا منه المبلغ" : "أدخل اسم من صرفنا له المبلغ"); return; }
  if(!reason){ showToast("أدخل سبب السند"); return; }
  const box = state.cashBoxes.find(b=>b.id===boxId);
  if(!box){ showToast("اختر الصندوق"); return; }
  if(type==="payment" && box.balance < amount){
    showToast(`رصيد الصندوق (${box.balance.toFixed(0)} ريال) أقل من المبلغ المطلوب صرفه`); return;
  }
  const snapshot = JSON.parse(JSON.stringify(state));
  box.balance += (type==="receipt" ? amount : -amount);
  const voucherNo = type==="receipt" ? nextReceiptVoucherNo() : nextPaymentVoucherNo();
  state.vouchers.push({id:newId(), voucherNo, type, amount, party, reason, boxId, boxName:box.name, date:todayStr(), recordedBy:currentUser.username});
  if(await saveStateWithRollback(snapshot)){
    logAudit("voucher_recorded", {voucherNo, type, amount, party, reason, boxName:box.name});
    $("voucherAmount").value=""; $("voucherParty").value=""; $("voucherReason").value="";
    showToast(`تم تسجيل سند ${type==="receipt"?"قبض":"صرف"} رقم ${voucherNo}`);
  }
}
// every numbered document in one list, for the lookup by number: سند قبض (cash taken anywhere, manual
// receipts, a transfer received), سند صرف (expenses, refunds, supplier / salary / advance payments, paid
// purchases, manual payment vouchers) and card slips
function allVoucherEntries(){
  const out = [];
  const boxName = id=>{ const b = findCashBox(id); return b ? `${b.owner} — ${b.name} (${typeLabel(b.type)})` : "—"; };
  const mainBox = (u,t)=>{ const b = u ? mainBoxOf(u,t) : null; return b ? boxName(b.id) : "—"; };
  const push = (kind, no, e)=>{ if(no!==null && no!==undefined && no!=="") out.push({kind, no:String(no), ...e}); };
  const pay = (p, title, extra)=>{
    if((p.cash||0)>0) push("قبض", p.cashReceiptNo, {date:p.date, amount:p.cash, title, by:p.recordedBy, box:mainBox(p.recordedBy,"cash"), ...extra});
    if((p.network||0)>0) push("شبكة", p.networkReceiptNo||p.receipt, {date:p.date, amount:p.network, title: title+(p.cardType==="visa"?" — فيزا":" — مدى"), by:p.recordedBy, box:mainBox(p.recordedBy,"network"), ...extra});
  };
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=> pay(p, `دفعة ${paymentKindLabel(inv,p)||""} — فاتورة تفصيل #${inv.number} — ${inv.customerName||"—"} ${inv.customerMobile||""}`, {invId:inv.id})));
  (state.salesInvoices||[]).forEach(x=>{ if(x.payment) pay({...x.payment, date:x.payment.date||x.date, recordedBy:x.payment.recordedBy||x.recordedBy}, `فاتورة مبيعات #${x.number} — ${x.customerName||"—"}`); });
  (state.openingDebtPayments||[]).forEach(p=> pay(p, `تحصيل دين سابق — مستفيد ${p.customerCode||""} ${p.mobile||""}`));
  (state.repairs||[]).forEach(r=>{
    (r.payments||[]).forEach(p=> pay(p, `دفعة صيانة ص-${r.number}${r.customerName?" — "+r.customerName:""}`));
    (r.refunds||[]).forEach(f=> push("صرف", f.voucherNo, {date:f.date, amount:(f.cash||0)+(f.network||0), title:`استرداد صيانة ملغاة ص-${r.number}`, by:f.owner, box:mainBox(f.owner, f.cash?"cash":"network")}));
  });
  (state.legacyPayments||[]).forEach(l=>{
    const item = (state.legacyItems||[]).find(x=>x.id===l.itemId), title = `تحصيل قطعة من الجرد الافتتاحي${item?" — "+item.name:""}`;
    if(legacyCashOf(l)) push("قبض", l.cashReceiptNo||l.voucherNo, {date:l.date, amount:legacyCashOf(l), title, by:l.recordedBy, box:mainBox(l.recordedBy,"cash")});
    if(legacyNetworkOf(l)) push("شبكة", l.networkReceiptNo, {date:l.date, amount:legacyNetworkOf(l), title: title+(l.cardType==="visa"?" — فيزا":" — مدى"), by:l.recordedBy, box:mainBox(l.recordedBy,"network")});
  });
  (state.vouchers||[]).forEach(v=> push(v.type==="receipt"?"قبض":"صرف", v.voucherNo, {date:v.date, amount:v.amount, title:`سند ${v.type==="receipt"?"قبض":"صرف"} يدوي — ${v.type==="receipt"?"استلمنا من":"صرفنا لـ"} ${v.party||"—"}`, note:v.reason, by:v.recordedBy, box:boxName(v.boxId), voucherId:v.id}));
  (state.transferRequests||[]).forEach(t=> push("قبض", t.voucherNumber, {date:t.resolvedAt, amount:t.amount, title:`تحويل مستلم من ${t.fromOwner||""} إلى ${t.toOwner||""}`, note:t.purpose, by:t.toOwner, box:mainBox(t.toOwner, transferBoxType(t))}));
  (state.expenses||[]).forEach(e=>{ const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
    push("صرف", e.voucherNo, {date:e.date, amount:e.amount, title:`مصروف — ${cat?cat.label:"بدون تصنيف"}${e.subItemLabel?" / "+e.subItemLabel:""}`, note:[e.paidTo&&("دفع لـ "+e.paidTo), e.storeName, e.invoiceNumber&&("فاتورة المورد "+e.invoiceNumber), e.notes&&("البيان: "+e.notes)].filter(Boolean).join(" — "), by:e.recordedBy, box:boxName(e.sourceBoxId)}); });
  (state.invoiceReturns||[]).forEach(r=> push("صرف", r.voucherNo, {date:r.date, amount:r.refundAmount, title:`استرداد مرتجع فاتورة #${r.invoiceNumber}`, note:r.reason, by:r.recordedBy, box:boxName(r.boxId), invId:r.invoiceId}));
  (state.salesReturns||[]).forEach(r=> push("صرف", r.voucherNo, {date:r.date, amount:r.refundAmount, title:`استرداد مرتجع مبيعات #${r.saleInvoiceNumber}`, note:r.reason, by:r.recordedBy, box:boxName(r.boxId)}));
  (state.suppliers||[]).forEach(su=> (su.payments||[]).forEach(sp=> push("صرف", sp.voucherNo, {date:sp.date, amount:sp.amount, title:`تسديد ${su.kind||"مورد"} — ${su.name}`, by:sp.recordedBy, box:boxName(sp.boxId)})));
  (state.payrollLedger||[]).forEach(e=>{ if(e.type==="payment"||e.type==="advance") push("صرف", e.voucherNo, {date:e.date, amount:e.amount, title:`${e.type==="advance"?"سلفة":"راتب"} — ${e.username}`, note:e.note, by:e.recordedBy, box:boxName(e.boxId)}); });
  const seenPurch = new Set();
  (state.purchases||[]).forEach(p=>{ if(p.payStatus!=="paid") return; const k = String(p.invoiceNo); if(seenPurch.has(k)) return; seenPurch.add(k);
    const lines = state.purchases.filter(x=>String(x.invoiceNo)===k && x.payStatus==="paid");
    const su = state.suppliers.find(x=>x.id===p.supplierId);
    push("صرف", p.voucherNo, {date:p.date, amount: lines.reduce((a,x)=>a+x.total,0), title:`فاتورة شراء ${p.invoiceNo||""}${lines.length>1?` (${lines.length} أصناف)`:""}${su?" — "+su.name:""}`, by:p.recordedBy, box:boxName(p.sourceBoxId)}); });
  return out;
}
function renderVoucherLookup(){
  const el = $("voucherLookupResults"); if(!el || !currentUser) return;
  const q = searchNorm($("voucherLookupNo").value), kind = $("voucherLookupType").value;
  if(!q){ el.innerHTML = ""; return; }
  // the manager and the accountant see every document; anyone else only the ones they recorded
  const seeAll = currentUser.role==="مدير" || currentUser.role==="محاسب";
  const hits = allVoucherEntries().filter(e=> searchNorm(e.no)===q && (!kind || e.kind===kind) && (seeAll || e.by===currentUser.username));
  if(!hits.length){ el.innerHTML = `<p class="sub">ما فيه سند بهذا الرقم${seeAll?"":" من السندات اللي سجلتها أنت"}.</p>`; return; }
  const color = k=> k==="صرف" ? "var(--loss)" : (k==="قبض" ? "var(--profit)" : "var(--info)");
  el.innerHTML = hits.map(e=>`<div class="garment-card" style="margin-bottom:8px;">
      <span class="tag" style="background:transparent;border:1px solid ${color(e.kind)};color:${color(e.kind)};">${e.kind==="شبكة"?"إيصال شبكة":"سند "+e.kind} رقم ${esc(e.no)}</span>
      <p style="margin:8px 0 4px;font-weight:700;">${esc(e.title)}</p>
      <p class="sub" style="margin:2px 0;">المبلغ: <b>${fmtSar(e.amount||0)} ﷼</b> — التاريخ: ${esc(e.date||"—")}</p>
      <p class="sub" style="margin:2px 0;">سجّله: ${esc(e.by||"—")} — الصندوق: ${esc(e.box||"—")}</p>
      ${e.note?`<p class="sub" style="margin:2px 0;">البيان: ${esc(e.note)}</p>`:""}
      <div class="actions-row" style="margin-top:6px;">
        ${e.invId && state.invoices.some(i=>i.id===e.invId) ? `<button class="btn btn-ghost btn-sm" onclick="showInvoiceDetails('${e.invId}')">تفاصيل الفاتورة</button>` : ""}
        ${e.voucherId ? `<button class="btn btn-ghost btn-sm" onclick="printVoucher('${e.voucherId}')">طباعة السند</button>` : ""}
      </div>
    </div>`).join("") + (hits.length>1 ? `<p class="sub">طلع أكثر من سند بنفس الرقم — اختر النوع (قبض / صرف / شبكة) من فوق عشان تحدد.</p>` : "");
}
function renderVouchersLog(){
  const el = $("vouchersLog");
  if(!el || !currentUser) return;
  const q = ($("voucherSearch")?.value||"").trim().toLowerCase();
  const typeFilter = $("voucherFilterType")?.value||"";
  const mine = state.vouchers.filter(v=>{
    if(currentUser.role!=="مدير" && v.recordedBy!==currentUser.username) return false;
    if(typeFilter && v.type!==typeFilter) return false;
    if($("voucherPeriodMode") && !dateMatchesPeriod("voucher", v.date)) return false;
    if(q && !(String(v.voucherNo).includes(q) || v.party.toLowerCase().includes(q) || v.reason.toLowerCase().includes(q))) return false;
    return true;
  }).slice().reverse();
  el.innerHTML = mine.length ? `<div class="table-wrap"><table><thead><tr><th>رقم السند</th><th>النوع</th><th>المبلغ</th><th>الطرف</th><th>السبب</th><th>التاريخ</th><th></th></tr></thead><tbody>` +
    mine.map(v=>`<tr><td>${v.voucherNo}</td><td>${v.type==="receipt"?"قبض":"صرف"}</td><td>${v.amount.toFixed(0)} ﷼</td><td>${esc(v.party)}</td><td>${esc(v.reason)}</td><td>${v.date}</td><td><button class="icon-btn" onclick="printVoucher('${v.id}')" title="طباعة السند"><i data-lucide="printer"></i></button></td></tr>`).join("") +
    `</tbody></table></div>` : `<p class="sub">ما فيه سندات مطابقة.</p>`;
}
function printVoucher(id){
  const v = state.vouchers.find(x=>x.id===id);
  if(!v) return;
  const s = state.settings;
  const title = v.type==="receipt" ? "سند قبض" : "سند صرف";
  const partyLabel = v.type==="receipt" ? "استلمنا من" : "صرفنا إلى";
  const rootWidth = (s.thermalPaperWidth||58)===80 ? 280 : 200;
  const html = `<div id="receiptShareRoot" style="width:100%;max-width:${rootWidth}px;font-family:var(--font-main);direction:rtl;text-align:right;font-size:12px;margin:0 auto;background:#fff;color:#000;padding:2px 8px 8px;">
    <div style="text-align:center;">
      ${s.shopLogo?`<img src="${s.shopLogo}" style="max-width:50px;max-height:50px;">`:""}
      <h3 style="margin:6px 0;">${esc(s.shopName)||"—"}</h3>
      <h3 style="margin:0 0 8px;border:2px solid #000;display:inline-block;padding:3px 12px;border-radius:6px;">${title}</h3>
    </div>
    <p style="margin:3px 0;">رقم السند: <b>${v.voucherNo}</b></p>
    <p style="margin:3px 0;">التاريخ: <b>${v.date}</b></p>
    <hr>
    <p style="margin:3px 0;">${partyLabel}: <b>${esc(v.party)}</b></p>
    <p style="margin:3px 0;">المبلغ: <b>${v.amount.toFixed(2)} ريال</b></p>
    <p style="margin:3px 0;">البيان / السبب: ${esc(v.reason)}</p>
    <p style="margin:3px 0;">الصندوق: ${esc(v.boxName)}</p>
    <hr>
    <div style="margin-top:20px;">
      <p style="margin:10px 0 3px;">توقيع المستلم: __________</p>
      <p style="margin:10px 0 3px;">توقيع المسؤول: __________</p>
    </div>
  </div>`;
  // "auto" for the page height silently makes some print/PDF engines (verified: Chromium's own
  // print-to-PDF) drop the whole @page size and fall back to a default Letter/A4-sized page —
  // which is what was actually causing thermal receipts/labels/vouchers to print at the wrong
  // size with clipped tables. An explicit, generous fixed height is reliably honored instead;
  // thermal printers just cut the roll once the content ends, so the extra unused length is harmless.
  $("dynamicPageSize").textContent = `@media print{ @page{ size:${state.settings.thermalPaperWidth||58}mm 2000mm; margin:0; } }`;
  $("printArea").innerHTML = html;
  safePrint();
}
function transferFunds(fromBoxId, toOwnerUsername, toBoxId, amount, purpose){
  const fromBox = findCashBox(fromBoxId);
  if(!fromBox) return {ok:false,msg:"صندوق المصدر غير موجود"};
  if(amount<=0) return {ok:false,msg:"أدخل مبلغ صحيح"};
  if(boxTotal(fromBox) < amount) return {ok:false,msg:`الرصيد غير كافٍ (المتاح ${boxTotal(fromBox).toFixed(0)} ريال)`};
  fromBox.balance -= amount;
  logAudit("funds_transferred", {amount, fromOwner:fromBox.owner, toOwner:toOwnerUsername, purpose:purpose||""});
  if(fromBox.owner===toOwnerUsername){
    // same-user transfer: instant, direct
    const toBox = findCashBox(toBoxId);
    if(!toBox){ fromBox.balance += amount; return {ok:false,msg:"صندوق الوجهة غير موجود"}; }
    toBox.balance += amount;
    // kept so each box's balance can be traced back to its movements (this used to leave no record
    // at all besides the audit log, so cash vs network per box couldn't be reconciled)
    if(!state.boxTransfers) state.boxTransfers = [];
    state.boxTransfers.push({id:newId(), date:todayStr(), owner:fromBox.owner, fromBoxId, toBoxId, amount, purpose:purpose||"", recordedBy:currentUser.username});
    return {ok:true, instant:true};
  } else {
    // cross-user transfer: pending request, amount already reserved (deducted) from sender
    state.transferRequests.push({
      id: newId(), seq: null,
      fromBoxId, fromOwner: fromBox.owner, toOwner: toOwnerUsername, boxType: fromBox.type==="network" ? "network" : "cash",
      amount, purpose: purpose||"", status:"pending",
      createdAt: todayStr(), resolvedAt: null, voucherNumber: null,
    });
    return {ok:true, instant:false};
  }
}
// a transfer lands in the receiver's box of the same kind it left: network money stays network money
// (older requests didn't record it — their sending box still says which kind it was)
function transferBoxType(t){ return t.boxType || ((findCashBox(t.fromBoxId)||{}).type==="network" ? "network" : "cash"); }
async function acceptTransferRequest(id){
  const req = state.transferRequests.find(r=>r.id===id); if(!req || req.status!=="pending") return;
  const snapshot = JSON.parse(JSON.stringify(state));
  const toBox = mainBoxOf(req.toOwner, transferBoxType(req));
  if(toBox) toBox.balance += req.amount;
  req.status="accepted"; req.resolvedAt=todayStr(); req.voucherNumber=nextVoucherNo();
  if(await saveStateWithRollback(snapshot)){
    logAudit("transfer_accepted", {amount:req.amount, fromOwner:req.fromOwner, toOwner:req.toOwner, voucherNumber:req.voucherNumber});
    showToast(`تم استلام المبلغ — سند رقم ${req.voucherNumber}`);
  }
}
async function rejectTransferRequest(id){
  const req = state.transferRequests.find(r=>r.id===id); if(!req || req.status!=="pending") return;
  if(!await showConfirm("متأكد ترفض هذا التحويل؟ المبلغ يرجع للمرسل.")) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  const fromBox = findCashBox(req.fromBoxId);
  if(fromBox) fromBox.balance += req.amount;
  req.status="rejected"; req.resolvedAt=todayStr();
  if(await saveStateWithRollback(snapshot)){
    logAudit("transfer_rejected", {amount:req.amount, fromOwner:req.fromOwner, toOwner:req.toOwner});
    showToast("تم رفض التحويل وإرجاع المبلغ للمرسل");
  }
}
function addExpense(data){
  const box = findCashBox(data.sourceBoxId);
  if(!box) return {ok:false,msg:"اختر مصدر الدفع"};
  if(boxTotal(box) < data.amount) return {ok:false,msg:`الرصيد غير كافٍ بمصدر الدفع (المتاح ${boxTotal(box).toFixed(0)} ريال)`};
  box.balance -= data.amount;
  const cat = state.expenseCategories.find(c=>c.id===data.categoryId);
  if(cat && cat.advisoryKey) state.advisory[cat.advisoryKey] -= data.amount;
  // snapshot the sub-item's label so this expense's history stays readable even if the sub-item is later renamed/deleted
  const subItem = cat && data.subItemId ? (cat.subItems||[]).find(s=>s.id===data.subItemId) : null;
  state.expenses.push({
    id: newId(), invoiceNumber:data.invoiceNumber, taxNumber:data.taxNumber, date:data.date,
    categoryId:data.categoryId, subItemId: subItem?subItem.id:"", subItemLabel: subItem?subItem.label:"",
    amount:data.amount, paidTo:data.paidTo, storeName:data.storeName,
    notes:data.notes, sourceBoxId:data.sourceBoxId, recordedBy: currentUser.username, vatStatus:data.vatStatus,
    voucherNo: nextPaymentVoucherNo(),
  });
  logAudit("expense_recorded", {amount:data.amount, paidTo:data.paidTo, categoryId:data.categoryId, subItemLabel: subItem?subItem.label:undefined, date:data.date});
  return {ok:true, voucherNo: state.expenses[state.expenses.length-1].voucherNo};
}

// ---------------- garment form ----------------
function defaultFabricQty(){ return state.settings.defaultFabricQty; }
const FABRIC_WIDTHS = ["عرضين","عرض"];
function fabricWidth(c){ return c && c.width==="عرض" ? "عرض" : "عرضين"; }
// the standard consumption for a width, from the settings (عرضين falls back to the older single default)
function widthFabricQty(width){
  const byW = state.settings.fabricQtyByWidth||{};
  return byW[width] || (width==="عرضين" ? defaultFabricQty() : {}) || {};
}
function fabricQtyBuffer(){ return state.settings.fabricQtyBuffer; }
// what the closed add-ons drop-down shows: the chosen ones by name, or that none is chosen
function addonsSummaryText(ids){
  const names = (ids||[]).map(id=> (state.addonDefs.find(a=>a.id===id)||{}).name).filter(Boolean);
  return names.length ? names.join("، ") : "— بدون ملحقات —";
}
// what's typed in the thobe cards now, ready to draw them again (the "بدون قماش" choice kept as is)
function garmentsFromForm(){
  const inv = editingId ? state.invoices.find(i=>i.id===editingId) : null;
  const list = readGarmentFields(inv ? inv.garments : null);
  Array.from($("garmentsHolder").children).forEach((card,i)=>{ const raw = card.querySelector(".g-itemCard").value; if(list[i] && raw==="__none__") list[i].itemCardId = "__none__"; });
  return list;
}
// changing the count keeps the thobes already filled in — it used to wipe them all
function setGarmentCount(n){
  const cur = garmentsFromForm();
  if(editingId && n < cur.length){ showToast("ما ينقص عدد ثياب فاتورة محفوظة من هنا — الثوب الزايد يتلغى من التوزيع"); $("invCount").value = cur.length; return; }
  $("invCount").value = n;
  renderGarmentFields(cur.slice(0, n));
  updateLiveTotals();
}
function removeGarmentFromForm(idx){
  if(editingId) return;
  const cur = garmentsFromForm();
  if(cur.length<=1){ showToast("لازم يبقى ثوب واحد على الأقل"); return; }
  cur.splice(idx, 1);
  $("invCount").value = cur.length;
  renderGarmentFields(cur);
  updateLiveTotals();
  if(typeof renderInvoiceOffersSelector==="function") renderInvoiceOffersSelector();
  showToast(`انشال الثوب ${idx+1} — صار عدد الثياب ${cur.length}`);
}
// what was typed or picked in a thobe's fabric box: "__none__" for tailoring only, a fabric card id, or ""
// — forgiving about hamza / taa marbuta / brackets / spaces, so "اجره تفصيل بدون قماش" still counts
function normArabic(t){ return String(t||"").replace(/[\u064B-\u0652\u0640]/g,"").replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[()\[\]\-–—_.،,]/g," ").replace(/\s+/g," ").trim(); }
function resolveFabricPick(text){
  const v = normArabic(text);
  if(!v) return "";
  if(v===normArabic("أجرة تفصيل (بدون قماش)") || v.includes("بدون قماش") || v==="اجره تفصيل") return "__none__";
  const cards = activeFabricCards();
  const exact = cards.find(c=> normArabic(c.name)===v);
  return exact ? exact.id : "";
}
function renderGarmentFields(prefill=null){
  closeMeasPanel();
  const holder=$("garmentsHolder"); holder.innerHTML="";
  const n = parseInt($("invCount").value)||1;
  const cards = activeFabricCards();
  const NO_FABRIC_LABEL = "أجرة تفصيل (بدون قماش)";
  for(let i=0;i<n;i++){
    const g=(prefill&&prefill[i])||{itemCardId:"", category:BODY_CATEGORIES[0], price:0, qtyUsed:0, hasEmbroidery:false, embroideryPrice:0, addons:[], measurements:{}, urgent:false, sample:false, cutter: currentUser?currentUser.username:""};
    const div=document.createElement("div"); div.className="garment-card";
    const currentCard = g.itemCardId ? findItemCard(g.itemCardId) : null;
    const currentFabricName = currentCard ? currentCard.name : ((g.itemCardId==="__none__" || (editingId && !g.itemCardId)) ? NO_FABRIC_LABEL : "");
    const addonsHtml = state.addonDefs.filter(a=>a.active!==false).map(a=>{
      const checked = (g.addons||[]).includes(a.id);
      return `<label class="dd-option"><input type="checkbox" class="g-addon" data-addon="${a.id}" data-name="${esc(a.name)}" ${checked?"checked":""}> <span>${esc(a.name)}</span><span class="dd-price">${addonUnitPrice(a).toFixed(0)} ريال</span></label>`;
    }).join("");
    div.innerHTML=`
      <div class="g-grid">
        <div class="g-no">ثوب ${i+1}</div>
        <div class="field g-fabric"><label>نوع القماش (من المشتريات)</label>
          <input type="text" class="g-itemCard-search" value="${esc(currentFabricName)}" placeholder="اختر القماش من المخزون (أو بدون قماش)..." autocomplete="off">
          <input type="hidden" class="g-itemCard" value="${g.itemCardId || (editingId ? "__none__" : "")}">
          <p class="g-avail-note sub" style="display:none;margin:4px 0 0;font-size:11px;"></p>
        </div>
        <div class="field"><label>الفئة</label>
          <select class="g-category">${BODY_CATEGORIES.map(c=>`<option value="${c}" ${c===g.category?"selected":""}>${c}</option>`).join("")}</select>
        </div>
        <div class="field"><label>سعر البيع (${sarSymbolSvg()})</label><input type="number" class="g-price" min="0" placeholder="0" value="${g.price?g.price:""}"></div>
        <div class="field"><label>الكمية المستهلكة (${unitLabel()})</label><input type="number" class="g-qty" min="0" step="0.1" value="${g.qtyUsed?g.qtyUsed:""}"></div>
        <div class="field g-embro-check"><label>&nbsp;</label><label class="embro-toggle"><input type="checkbox" class="g-hasEmbro" ${g.hasEmbroidery?"checked":""}><span>تطريز</span></label></div>
        <div class="g-embro-wrap" style="display:contents;">
          <div class="field"><label>سعر التطريز</label><input type="number" class="g-embroPrice" min="0" placeholder="0" value="${g.embroideryPrice?g.embroideryPrice:""}" ${g.hasEmbroidery?"":"disabled"}></div>
          <div class="field"><label>رقم التطريز</label><input type="text" class="g-embroNo" placeholder="—" value="${esc(g.embroideryNo||"")}" ${g.hasEmbroidery?"":"disabled"}></div>
        </div>
        <div class="field g-total-cell"><label>إجمالي الثوب</label><b class="g-line-total">0 ﷼</b></div>
      </div>
      <div class="g-actions">
        ${!editingId && n>1 ? `<button type="button" class="btn btn-ghost btn-sm g-remove-btn" onclick="removeGarmentFromForm(${i})" title="شيل هذا الثوب من الفاتورة" style="color:var(--loss);order:9;margin-inline-start:auto;">✕ حذف الثوب</button>` : ""}
      <button type="button" class="btn btn-ghost btn-sm meas-toggle-btn" data-idx="${i}">كرت المقاس (اضغط للفتح)</button>
      ${i>0 ? `<p class="sub" style="font-size:11px;margin:0;">نفس مقاس الثوب اللي قبله؟ اترك كرته فاضي — ينسخ تلقائياً عند الحفظ (من نفس الفئة فقط)</p>` : ""}
      </div>
      ${renderMeasurementPanelHtml(g, i)}
      ${addonsHtml ? `<div class="field g-addons-field"><label>الملحقات والخدمات الإضافية</label><details class="dd-select g-addons-dd"><summary class="g-addons-summary">${addonsSummaryText(g.addons)}</summary><div class="dd-menu">${addonsHtml}</div></details></div>` : ""}
    `;
    holder.appendChild(div);
    div.querySelector(".meas-toggle-btn").addEventListener("click", ()=> openMeasPanel(i));
    div.querySelectorAll(".meas-close-btn").forEach(btn=> btn.addEventListener("click", closeMeasPanel));
    div.querySelectorAll(".meas-save-btn").forEach(btn=> btn.addEventListener("click", ()=>{
      saveMeasurementSnapshotToHistory(i);
      closeMeasPanel();
    }));
    div.querySelectorAll(".meas-fetch-season-btn").forEach(btn=> btn.addEventListener("click", ()=>{
      loadMeasurementSnapshotIntoGarment(parseInt(btn.dataset.idx), btn.dataset.season);
    }));
    div.querySelectorAll(".meas-choice").forEach(sel=> sel.addEventListener("change", ()=>{
      const idx = parseInt(sel.dataset.idx);
      const wasOpen = openMeasPanelIdx === idx;
      // renderGarmentFields() below rebuilds the whole panel as a fresh DOM node (scrollTop resets to 0),
      // so picking a type near the bottom of a long panel used to jump you back to its top every time —
      // save the current scroll position and restore it on the rebuilt panel
      const oldPanel = wasOpen ? sel.closest(".meas-panel") : null;
      const savedScrollTop = oldPanel ? oldPanel.scrollTop : 0;
      const savedPageScrollY = window.scrollY;
      renderGarmentFields(garmentsFromForm()); // keeps the "بدون قماش" pick (readGarmentFields turns it into "")
      // re-open the same panel after re-render (rebuilds the DOM) so picking an option doesn't close it, and refreshes the mannequin preview
      if(wasOpen){
        openMeasPanel(idx);
        const newPanel = $("garmentsHolder").children[idx].querySelector(".meas-panel");
        if(newPanel) newPanel.scrollTop = savedScrollTop;
      }
      // replacing the changed <select> with a fresh DOM node makes some mobile browsers auto-scroll the
      // whole page back to the top (treating it like a newly-focused field) — put it back where it was
      if(window.scrollY !== savedPageScrollY) window.scrollTo(0, savedPageScrollY);
    }));
    const cb = div.querySelector(".g-hasEmbro"), wrap = div.querySelector(".g-embro-wrap");
    cb.addEventListener("change", ()=>{ wrap.querySelectorAll("input").forEach(x=> x.disabled = !cb.checked); updateLiveTotals(); });
    div.querySelector(".g-price").addEventListener("input", updateLiveTotals);
    div.querySelector(".g-embroPrice").addEventListener("input", updateLiveTotals);
    div.querySelectorAll(".g-addon").forEach(cbx=> cbx.addEventListener("change", ()=>{
      const sum = div.querySelector(".g-addons-summary");
      if(sum) sum.textContent = addonsSummaryText(Array.from(div.querySelectorAll(".g-addon:checked")).map(c=>c.dataset.addon));
      updateLiveTotals();
    }));
    const itemSel = div.querySelector(".g-itemCard"), catSel = div.querySelector(".g-category"), priceInp = div.querySelector(".g-price"), qtyInp = div.querySelector(".g-qty");
    function applyDefaults(forceUpdate){
      const c = findItemCard(itemSel.value);
      const availNote = div.querySelector(".g-avail-note");
      if(c && c.type==="fabric"){
        if(!priceInp.value || forceUpdate) priceInp.value = c.prices[catSel.value]||"";
        const standardQty = c.qty[catSel.value] || widthFabricQty(fabricWidth(c))[catSel.value] || 0;
        if(standardQty>0){
          qtyInp.dataset.standardQty = standardQty;
          qtyInp.max = (standardQty + fabricQtyBuffer()).toFixed(2);
        } else {
          delete qtyInp.dataset.standardQty; qtyInp.removeAttribute("max");
        }
        if(!qtyInp.value || forceUpdate) qtyInp.value = standardQty || "";
        if(availNote){
          const avail = cardAvailableQty(c); // the opening balance (manual or imported cards) counts too
          availNote.style.display = "";
          availNote.textContent = `الرصيد المتاح من "${c.name}": ${avail.toFixed(2)} ${unitLabel()}`;
          availNote.style.color = avail>0 ? "var(--profit)" : "var(--loss)";
        }
      } else {
        if(itemSel.value==="__none__"){
          const t = state.settings.tailoringOnly;
          if(t && (!priceInp.value || forceUpdate) && t.prices[catSel.value]) priceInp.value = t.prices[catSel.value];
        }
        if(availNote) availNote.style.display = "none";
      }
      renderInvoiceOffersSelector();
    }
    qtyInp.addEventListener("input", ()=>{
      const standard = parseFloat(qtyInp.dataset.standardQty);
      if(!standard) return;
      const maxAllowed = standard + fabricQtyBuffer();
      const val = parseFloat(qtyInp.value);
      if(val > maxAllowed){
        qtyInp.value = maxAllowed;
        showToast(`ما تقدر تتجاوز ${maxAllowed.toFixed(2)} ${unitLabel()} لهذي الفئة (الأساسي ${standard} + هامش ${fabricQtyBuffer().toFixed(2)})`);
      }
    });
    itemSel.addEventListener("change", ()=>applyDefaults(true));
    catSel.addEventListener("change", ()=>applyDefaults(true));
    const searchInp = div.querySelector(".g-itemCard-search");
    // phones fire only "change" when a datalist entry is tapped (some only on blur) — listen to all three,
    // or the pick never reached the hidden field and the save said "اختر القماش"
    const onFabricPick = ()=>{
      // a pick from the list carries the card's own id, so two cards with the same name never get mixed up
      const id = (searchInp.dataset.pickId && searchInp.value===searchInp.dataset.pickLabel) ? searchInp.dataset.pickId : resolveFabricPick(searchInp.value);
      if(id===itemSel.value) return;
      itemSel.value = id;
      if(id==="__none__") applyDefaults(true); else if(id) applyDefaults();
    };
    ["input","change","blur"].forEach(ev=> searchInp.addEventListener(ev, onFabricPick));
    attachPicker(searchInp, {title:"اختر القماش", items: fabricPickerItems, panelSearch:true, searchPlaceholder:"ابحث باسم القماش أو الكود", emptyText:"ما فيه قماش بهالاسم — القماش الجديد يدخل من فاتورة المشتريات",
      onPick: it=>{ searchInp.dataset.pickId = it.id; searchInp.dataset.pickLabel = it.label; searchInp.value = it.label; searchInp.dispatchEvent(new Event("change")); }});
    if(!prefill) applyDefaults();
  }
  updateFixedShareNote(); updateLiveTotals(); updatePriceFieldsLockState(); updateMeasStrips();
  refreshLucideIcons();
}
// several thobes for the same person: fill one measurement card and the rest follow. A garment whose
// card was left empty takes the card (and its notes) of the nearest garment before it in the same
// category — a child's thobe never inherits an adult's measurements
function inheritEmptyMeasurements(garments){
  const filled = g=> g.measurements && Object.keys(g.measurements).length>0;
  garments.forEach((g,i)=>{
    if(filled(g)) return;
    for(let j=i-1;j>=0;j--){
      const src = garments[j];
      if(src.category===g.category && filled(src)){
        g.measurements = JSON.parse(JSON.stringify(src.measurements));
        if(!g.measurementNotes) g.measurementNotes = src.measurementNotes||"";
        g.measurementsCopiedFrom = j+1;
        return;
      }
    }
  });
}
function readGarmentFields(existing){
  return Array.from($("garmentsHolder").children).map((card,i)=>{
    const itemCardIdRaw = card.querySelector(".g-itemCard").value;
    const itemCardId = itemCardIdRaw==="__none__" ? "" : itemCardIdRaw;
    const category = card.querySelector(".g-category").value;
    const itemCard = findItemCard(itemCardId);
    const fabricType = itemCard ? itemCard.name : "أجرة تفصيل";
    const price = parseFloat(card.querySelector(".g-price").value)||0;
    const qtyUsed = parseFloat(card.querySelector(".g-qty").value)||0;
    const hasEmbroidery = card.querySelector(".g-hasEmbro").checked;
    const embroideryPrice = parseFloat(card.querySelector(".g-embroPrice").value)||0;
    const embroideryNo = hasEmbroidery && card.querySelector(".g-embroNo") ? card.querySelector(".g-embroNo").value.trim() : "";
    const addons = Array.from(card.querySelectorAll(".g-addon:checked")).map(cbx=>cbx.dataset.addon);
    const measurementNotes = card.querySelector(".meas-notes") ? card.querySelector(".meas-notes").value.trim() : "";
    const urgent = card.querySelector(".meas-urgent") ? card.querySelector(".meas-urgent").checked : false;
    const sample = card.querySelector(".meas-sample") ? card.querySelector(".meas-sample").checked : false;
    const cutter = card.querySelector(".meas-cutter") ? card.querySelector(".meas-cutter").value.trim() : "";
    const measurements = {};
    card.querySelectorAll(".meas-field").forEach(inp=>{ const v = parseMeasureValue(inp.value); if(v!==null) measurements[inp.dataset.key] = v; });
    card.querySelectorAll(".meas-choice").forEach(sel=>{ if(sel.value) measurements[sel.dataset.key] = sel.value; });
    const old = existing && existing[i] ? existing[i] : {};
    // an edit keeps everything the thobe already carries (its stage dates, who delivered it, credit delivery…)
    // and only overwrites what the form edits — it used to drop cutDate / readyDate / deliveredBy and the rest
    return {
      ...old,
      fabricType, itemCardId, category, price, qtyUsed, hasEmbroidery, embroideryPrice, embroideryNo, addons, measurementNotes,
      measurements, urgent, sample, cutter,
      tailor: old.tailor||"", status: old.status||"جديد", deliveryReceipt: old.deliveryReceipt||"",
      deliveredDate: old.deliveredDate||null, costSnapshot: old.costSnapshot,
      advisoryApplied: false, advisoryCredit: null, stockApplied: old.stockApplied||null, addonsStockApplied: old.addonsStockApplied||false,
    };
  });
}
function updateFixedShareNote(){
  const extra = editingId? 0 : (parseInt($("invCount").value)||0);
  $("fixedShareNote").textContent = `حصة الثوب الواحد من التكاليف الثابتة (الشهر الحالي): ${currentFixedShare(extra).toFixed(2)} ريال (إجمالي التكاليف الثابتة الشهرية ${totalFixed().toFixed(0)} ريال ÷ ${garmentsCutInMonth(state.settings.currentMonth)+extra} ثوب مقطوع بالشهر الحالي).`;
}
// the summary beside the invoice form (wide screens) and each thobe's own line total — display only
function updateInvoiceSideSummary(prices, totalDiscount){
  const cards = Array.from($("garmentsHolder").children);
  cards.forEach(card=>{
    const t = card.querySelector(".g-line-total"); if(!t) return;
    const p = parseFloat(card.querySelector(".g-price").value)||0;
    const emb = card.querySelector(".g-hasEmbro").checked ? (parseFloat(card.querySelector(".g-embroPrice").value)||0) : 0;
    const add = Array.from(card.querySelectorAll(".g-addon:checked")).reduce((s,c)=>{ const d = state.addonDefs.find(x=>x.id===c.dataset.addon); return s + (d ? addonUnitPrice(d) : 0); },0);
    t.textContent = fmtSar(p+emb+add)+" ﷼";
  });
  if($("invNumPill")) $("invNumPill").textContent = $("invNumber").value || "—";
  syncInvoiceSideButtons();
  updateInvSteps();
  if(!$("issTotal")) return;
  const embro = cards.reduce((a,card)=> a + (card.querySelector(".g-hasEmbro").checked ? (parseFloat(card.querySelector(".g-embroPrice").value)||0) : 0), 0);
  const cash = paymentsListTemp.reduce((a,p)=>a+(p.cash||0),0), net = paymentsListTemp.reduce((a,p)=>a+(p.network||0),0);
  $("issCount").textContent = cards.length;
  $("issTotal").textContent = $("liveInvoiceTotal").textContent;
  $("issEmbro").textContent = fmtSar(embro)+" ﷼"; $("issEmbroRow").style.display = embro>0.01 ? "" : "none";
  $("issDisc").textContent = fmtSar(totalDiscount)+" ﷼"; $("issDiscRow").style.display = totalDiscount>0.01 ? "" : "none";
  $("issCash").textContent = fmtSar(cash)+" ﷼"; $("issNet").textContent = fmtSar(net)+" ﷼";
  $("issRemaining").textContent = $("liveRemaining").textContent;
}
// the bar over the invoice: jumps to each part, and ticks the parts already filled in
function updateInvSteps(){
  const bar = $("invSteps"); if(!bar) return;
  const cards = Array.from($("garmentsHolder").children);
  const done = {
    invSecCustomer: !!$("custName").value.trim() && /^[0-9]{10}$/.test($("custMobile").value.trim()),
    invSecThobes: cards.length>0 && cards.every(c=> (c.querySelector(".g-itemCard")||{}).value && (parseFloat((c.querySelector(".g-price")||{}).value)||0) > 0),
    invSecDisc: !!(($("invNotes")||{}).value||"").trim() || (parseFloat(($("directDiscountInput")||{}).value)||0) > 0 || !!appliedPromoCode,
    invSecPay: paymentsListTemp.length > 0,
  };
  let current = null;
  bar.querySelectorAll("button").forEach(b=>{
    const sec = b.dataset.sec, ok = done[sec];
    b.classList.toggle("done", ok);
    if(!ok && !current && sec!=="invSecDisc") current = sec;
    b.querySelector("i").textContent = ok ? "✓" : b.dataset.n || (b.dataset.n = b.querySelector("i").textContent);
  });
  bar.querySelectorAll("button").forEach(b=> b.classList.toggle("current", b.dataset.sec===current));
}
if(typeof window!=="undefined") window.addEventListener("DOMContentLoaded", ()=>{
  const bar = $("invSteps"); if(!bar) return;
  bar.querySelectorAll("button").forEach(b=> b.addEventListener("click", ()=>{
    const sec = $(b.dataset.sec); if(!sec) return;
    const top = sec.getBoundingClientRect().top + window.scrollY - 90;
    window.scrollTo({top, behavior:"smooth"});
  }));
  ["custName","custMobile","invNotes","directDiscountInput"].forEach(id=>{ const el = $(id); if(el) el.addEventListener("input", updateInvSteps); });
  updateInvSteps();
});
// the measurement card's main figures right on the thobe, so the cashier sees them without opening it
const MEAS_STRIP_KEYS = [["frontLength","الطول"],["shoulderWidth","الكتف"],["frontChestWidth","الصدر"],["sleeveLength","الكم"]];
function updateMeasStrips(){
  Array.from($("garmentsHolder").children).forEach(card=>{
    const btn = card.querySelector(".meas-toggle-btn"); if(!btn) return;
    const parts = MEAS_STRIP_KEYS.map(([k,l])=>{ const f = card.querySelector(`.meas-field[data-key="${k}"]`); const v = f && f.value.trim(); return v ? `${l} ${v}` : ""; }).filter(Boolean);
    btn.classList.toggle("meas-strip", parts.length>0);
    btn.innerHTML = parts.length ? `<span>كرت المقاس: ${esc(parts.join(" · "))}</span><b>تعديل المقاس</b>` : "كرت المقاس (اضغط للفتح)";
  });
}
if(typeof window!=="undefined") window.addEventListener("DOMContentLoaded", ()=>{
  const h = $("garmentsHolder"); if(h) h.addEventListener("input", e=>{ if(e.target.classList && e.target.classList.contains("meas-field")) updateMeasStrips(); });
  // keyboard: Ctrl+S saves the form on the screen (invoice, sales, purchase, expense, voucher); on the invoice
  // Ctrl+P saves and prints. Nothing happens while a window is open over the screen.
  const SAVE_KEYS = {invoice:{s:"saveInvoiceBtn", p:"saveAndPrintBtn"}, salesInvoice:{s:"saveSaleBtn"}, purchases:{s:"addPurchaseBtn"}, expenses:{s:"addExpenseBtn"}, vouchers:{s:"submitVoucherBtn"}};
  document.addEventListener("keydown", e=>{
    if(!(e.ctrlKey||e.metaKey) || e.altKey || e.shiftKey) return;
    const k = (e.key||"").toLowerCase();
    if(k!=="s" && k!=="p") return;
    const tab = document.querySelector(".tab-panel.active");
    const map = tab && SAVE_KEYS[tab.id.replace(/^tab-/,"")];
    if(!map || !map[k] || document.querySelector(".modal-overlay:not(.hidden)") || openMeasPanelIdx!==null) return;
    if(pickerOpen) pickerClose();
    const btn = $(map[k]);
    if(!btn || btn.disabled || btn.style.display==="none") return;
    e.preventDefault();
    btn.click();
  });
});
function syncInvoiceSideButtons(){
  document.querySelectorAll("#invSideSummary .iss-btn").forEach(b=>{
    const o = $(b.dataset.for); if(!o) return;
    if(!b.dataset.bound){ b.dataset.bound = "1"; b.addEventListener("click", ()=> $(b.dataset.for).click()); }
    b.style.display = (o.style.display==="none" || o.hidden) ? "none" : "";
    b.disabled = o.disabled; b.style.opacity = o.style.opacity;
    if(b.dataset.for==="saveInvoiceBtn") b.textContent = o.textContent==="حفظ" ? "حفظ الفاتورة" : o.textContent;
    else b.textContent = o.textContent;
  });
}
if(typeof window!=="undefined") window.addEventListener("DOMContentLoaded", ()=>{
  const row = document.querySelector("#tab-invoice .actions-row");
  if(row && window.MutationObserver) new MutationObserver(syncInvoiceSideButtons).observe(row, {subtree:true, childList:true, characterData:true, attributes:true});
  syncInvoiceSideButtons();
});
function stepInvCount(d){
  const inp = $("invCount"); if(!inp || inp.disabled || inp.readOnly) return;
  inp.value = Math.max(1, (parseInt(inp.value)||1) + d);
  inp.dispatchEvent(new Event("input", {bubbles:true})); inp.dispatchEvent(new Event("change", {bubbles:true}));
}
function updateLiveTotals(){
  const prices = Array.from($("garmentsHolder").children).reduce((a,card)=>{
    const p = parseFloat(card.querySelector(".g-price").value)||0;
    const emb = card.querySelector(".g-hasEmbro").checked ? (parseFloat(card.querySelector(".g-embroPrice").value)||0) : 0;
    const addonIds = Array.from(card.querySelectorAll(".g-addon:checked")).map(cbx=>cbx.dataset.addon);
    const addonsTotal = addonIds.reduce((s,id)=>{ const def = state.addonDefs.find(x=>x.id===id); return s + (def ? addonUnitPrice(def) : 0); },0);
    return a+p+emb+addonsTotal;
  },0);
  const paid = paymentsListTemp.reduce((a,p)=>a+p.cash+p.network+(p.discount||0),0);
  const redeemInp = $("loyaltyRedeemInput");
  const pointsToRedeem = (redeemInp && !editingId) ? (parseInt(redeemInp.value)||0) : 0;
  const loyaltyDiscount = pointsToRedeem * (state.settings.loyaltyRedeemRate||1);
  const promoDiscount = currentPromoDiscountAmount(prices);
  const directDiscountInp = $("directDiscountInput");
  let directDiscount = directDiscountInp ? (parseFloat(directDiscountInp.value)||0) : 0;
  const directDiscountVip = isCustomerVip(($("custMobile")?.value||"").trim());
  const remainingForDirectDiscount = Math.max(0, prices - loyaltyDiscount - promoDiscount);
  const directDiscountOpen = directDiscountVip || isManagerUser(currentUser);
  const maxDirectDiscount = directDiscountOpen ? remainingForDirectDiscount : Math.min(remainingForDirectDiscount, userMaxDiscountAmount(currentUser, prices));
  if($("directDiscountLabel")) $("directDiscountLabel").textContent = isManagerUser(currentUser)
    ? "خصم مباشر (ريال) — مدير: خصم مفتوح حتى لو فيه عرض أو كود خصم"
    : directDiscountVip
    ? "خصم مباشر (ريال) — مستفيد VIP: أي موظف يقدر يخصم بدون حد (حتى 100%)"
    : userDiscountEnabled(currentUser) ? `خصم مباشر (ريال) — حدّك الأقصى ${maxDirectDiscount.toFixed(0)} ريال` : "خصم مباشر (ريال) — ما عندك صلاحية خصم (إلا لمستفيد VIP)";
  if(directDiscount > maxDirectDiscount){ directDiscount = maxDirectDiscount; if(directDiscountInp) directDiscountInp.value = maxDirectDiscount.toFixed(0); }
  const totalDiscount = loyaltyDiscount + promoDiscount + directDiscount;
  $("liveInvoiceTotal").textContent = prices.toFixed(0)+" ﷼";
  $("livePaid").textContent = paid.toFixed(0)+" ﷼";
  $("liveRemaining").textContent = (prices-paid-totalDiscount).toFixed(0)+" ﷼";
  updateInvoiceSideSummary(prices, totalDiscount);
  if(totalDiscount>0.01){
    const parts = [];
    if(loyaltyDiscount>0.01) parts.push(`نقاط ولاء: ${loyaltyDiscount.toFixed(0)} ﷼`);
    if(promoDiscount>0.01) parts.push(`كود خصم: ${promoDiscount.toFixed(0)} ﷼`);
    if(directDiscount>0.01) parts.push(`خصم مباشر: ${directDiscount.toFixed(0)} ﷼`);
    $("liveDiscountNote").style.display = "";
    $("liveDiscountNote").textContent = `خصم مطبّق: ${parts.join(" + ")}`;
  } else if($("liveDiscountNote")) {
    $("liveDiscountNote").style.display = "none";
  }
  renderInvoiceOffersSelector();
}

// ---------------- promotional offers: invoice-form selector ----------------
let selectedOfferIds = [];
function checkOfferEligibility(garments, offer){
  if(offer.type==="quantity_discount") return findCheapestMatchingGarment(garments, offer)!==null;
  return garments.filter(g=>g.status!=="ملغي").length >= offer.minGarments;
}
function renderInvoiceOffersSelector(){
  const wrap = $("invoiceOffersWrap");
  if(!wrap || editingId) { if(wrap) wrap.innerHTML=""; return; }
  const activeOffers = state.offers.filter(o=>o.active);
  if(!activeOffers.length){ wrap.innerHTML=""; return; }
  const garments = readGarmentFields();
  // one drop-down: the offers this invoice qualifies for first, the rest listed but greyed out
  const withElig = activeOffers.map(o=>({o, eligible: checkOfferEligibility(garments, o)}));
  const sorted = [...withElig.filter(x=>x.eligible), ...withElig.filter(x=>!x.eligible)];
  const cur = selectedOfferIds[0] || "";
  const eligibleCount = withElig.filter(x=>x.eligible).length;
  wrap.innerHTML = `<div class="stitch"></div><div class="field"><label>باقة العرض (وحدة بس — ما تنجمع مع عرض ثاني)${eligibleCount?` — ينطبق ${eligibleCount}`:""}</label>
    <select id="invoiceOfferSelect"><option value="">— بدون عرض —</option>
      ${sorted.map(({o,eligible})=>`<option value="${o.id}" ${o.id===cur?"selected":""} ${!eligible && o.id!==cur?"disabled":""}>${esc(o.name)}${eligible?"":" — ما ينطبق حالياً"}</option>`).join("")}
    </select></div>`;
  $("invoiceOfferSelect").addEventListener("change", e=>{
    const v = e.target.value;
    selectedOfferIds = v ? [v] : [];
    if(v) resetGarmentPricesToBase();
    renderInvoiceOffersSelector(); updatePriceFieldsLockState(); updateLiveTotals();
  });
  updatePriceFieldsLockState();
}

// ---------------- payments (form-local list before save) ----------------
let paymentsListTemp = [];
// ---- a payment already saved with the invoice can't just be deleted: the cashier asks the manager or the
// accountant (mail inbox), and once approved can change its cash / card amounts (0 to any) one time ----
let editingPaymentIdx = null;
// the manager, or an accountant the manager picked in user settings, approves (and can edit directly)
function canApprovePaymentEdits(u){
  u = u || currentUser;
  if(!u) return false;
  const live = state.users.find(x=>x.username===u.username) || u;
  return live.role==="مدير" || (live.role==="محاسب" && !!live.approvePaymentEdits);
}
function canEditPaymentsDirectly(){ return canApprovePaymentEdits(); }
function paymentEditRequestFor(paymentId){
  return (state.mailRequests||[]).filter(r=> r.type==="payment_edit" && r.invoiceId===editingId && r.paymentId===paymentId).pop() || null;
}
function approvedPaymentEdit(paymentId){
  const r = paymentEditRequestFor(paymentId);
  return r && r.status==="decided" && r.approved && !r.usedAt ? r : null;
}
function paymentRowActions(p, i){
  if(!p.appliedToBalances && !p.correction) return `<button class="icon-btn" onclick="removePaymentTemp(${i})">حذف</button>`;
  if(p.auto) return "";
  if(canEditPaymentsDirectly() || (p.correction && !p.appliedToBalances) || approvedPaymentEdit(p.id)) return `<button class="icon-btn pay-edit-btn" onclick="startPaymentEdit(${i})">تعديل</button>`;
  const r = paymentEditRequestFor(p.id);
  if(r && r.status==="pending") return `<span class="badge b-pending">طلب التعديل بانتظار الموافقة</span>`;
  return `<button class="icon-btn pay-request-btn" onclick="requestPaymentEdit(${i})">طلب تعديل</button>`;
}
// an added payment as one line: كاش / شبكة, the amount, its voucher, the card type (a payment carrying
// both cash and network — older ones — shows both)
function paymentLineHtml(p, i){
  const seg = m=> `<div class="pay-seg pay-seg-ro"><span class="${m==="cash"?"on":""}">كاش</span><span class="${m==="network"?"on":""}">شبكة</span></div>`;
  const parts = [];
  if((p.cash||0)>0 || (!p.network && !p.discount)) parts.push(`<div class="pay-line pay-done">
      <div class="field"><label>طريقة الدفع</label>${seg("cash")}</div>
      <div class="field"><label>المبلغ</label><div class="pay-val">${fmtSar(p.cash)} ﷼</div></div>
      <div class="field"><label>رقم السند</label><div class="pay-val">${p.cashReceiptNo?esc(String(p.cashReceiptNo)):"—"}</div></div>
      <div class="field"><label>التاريخ</label><div class="pay-val pay-muted">${p.date}${p.correction?" — معدّلة":""}</div></div></div>`);
  if((p.network||0)>0) parts.push(`<div class="pay-line pay-done">
      <div class="field"><label>طريقة الدفع</label>${seg("network")}</div>
      <div class="field"><label>المبلغ</label><div class="pay-val">${fmtSar(p.network)} ﷼</div></div>
      <div class="field"><label>رقم سند الشبكة</label><div class="pay-val">${esc(p.networkReceiptNo||p.receipt||"—")}</div></div>
      <div class="field"><label>نوع البطاقة</label><div class="pay-val">${p.cardType==="visa"?"فيزا / ماستر":"مدى"}</div></div></div>`);
  if(p.discount) parts.push(`<div class="pay-line pay-done"><div class="field"><label>خصم</label><div class="pay-val">${fmtSar(p.discount)} ﷼</div></div><div class="field"><label>التاريخ</label><div class="pay-val pay-muted">${p.date}</div></div></div>`);
  return `<div class="payment-row pay-group">${parts.join("")}<div class="pay-actions">${paymentRowActions(p, i)}</div></div>`;
}
function renderPaymentsList(){
  const el = $("paymentsList");
  if(paymentsListTemp.length===0){ el.innerHTML = `<p class="sub">ما فيه دفعات مسجّلة بعد.</p>`; }
  else {
    el.innerHTML = paymentsListTemp.map((p,i)=> i===editingPaymentIdx ? `<div class="payment-row pay-edit-row" style="flex-wrap:wrap;gap:6px;">
      <label>كاش <input type="number" min="0" step="0.01" class="pe-cash" value="${p.cash||0}" style="width:90px;"></label>
      <label>شبكة <input type="number" min="0" step="0.01" class="pe-network" value="${p.network||0}" style="width:90px;"></label>
      <label>سند الشبكة <input type="text" class="pe-receipt" value="${esc(p.networkReceiptNo||"")}" style="width:100px;"></label>
      <select class="pe-card card-type-select">${cardTypeOptionsHtml(p.cardType)}</select>
      <button class="btn btn-gold btn-sm" onclick="applyPaymentEdit(${i})">تم</button>
      <button class="btn btn-ghost btn-sm" onclick="editingPaymentIdx=null;renderPaymentsList()">إلغاء</button></div>`
    : paymentLineHtml(p, i)).join("");
  }
  updateLiveTotals();
}
function removePaymentTemp(i){
  const p = paymentsListTemp[i];
  if(p && (p.appliedToBalances || p.correction) && !canEditPaymentsDirectly()){ showToast("الدفعة محفوظة — اطلب تعديلها من المدير"); return; }
  paymentsListTemp.splice(i,1); renderPaymentsList();
}
async function requestPaymentEdit(i){
  const p = paymentsListTemp[i]; if(!p || !editingId) return;
  const inv = state.invoices.find(x=>x.id===editingId); if(!inv) return;
  const reason = prompt("سبب تعديل الدفعة؟ (مثلاً: دخلتها كاش وهي شبكة)", "");
  if(reason===null) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  state.mailRequests.push({id:newId(), seq:nextMailRequestNo(), type:"payment_edit", invoiceId:inv.id, invoiceNumber:inv.number, paymentId:p.id,
    cash:p.cash||0, network:p.network||0, payDate:p.date, recordedBy:p.recordedBy||"", reason:reason.trim(), status:"pending", createdBy:currentUser.username, date:todayStr()});
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("payment_edit_requested", {invoiceNumber:inv.number, cash:p.cash||0, network:p.network||0});
  renderPaymentsList();
  showToast("انرسل طلب تعديل الدفعة للمدير عن طريق البريد — بعد الموافقة يطلع لك زر «تعديل»");
}
function startPaymentEdit(i){ editingPaymentIdx = i; renderPaymentsList(); }
async function applyPaymentEdit(i){
  const p = paymentsListTemp[i]; const row = document.querySelector("#paymentsList .pay-edit-row"); if(!p || !row) return;
  const cash = parseFloat(row.querySelector(".pe-cash").value)||0, network = parseFloat(row.querySelector(".pe-network").value)||0;
  const receipt = row.querySelector(".pe-receipt").value.trim();
  if(cash<0 || network<0){ showToast("المبلغ ما يكون بالسالب"); return; }
  if(network>0 && !receipt){ showToast("أدخل رقم سند الشبكة"); return; }
  const req = approvedPaymentEdit(p.id);
  if(!p.correction) p.correction = {fromCash:p.cash||0, fromNetwork:p.network||0, fromCardType:p.cardType||null, fromCashReceiptNo:p.cashReceiptNo||null, fromNetworkReceiptNo:p.networkReceiptNo||null};
  Object.assign(p.correction, {by:currentUser.username, at:serverNowIso(), requestId: req ? req.id : (p.correction.requestId||null)});
  p.cash = cash; p.network = network;
  p.cashReceiptNo = cash>0 ? (p.cashReceiptNo || nextVoucherNo()) : null;
  p.networkReceiptNo = network>0 ? receipt : "";
  p.cardType = network>0 ? readCardType(row.querySelector(".pe-card")) : undefined;
  delete p.bankFee;
  // goes back into the boxes with the new amounts when the invoice is saved (the old ones come out first)
  p.appliedToBalances = false;
  editingPaymentIdx = null;
  if(cash===0 && network===0 && !p.discount) paymentsListTemp.splice(i,1);
  renderPaymentsList();
  // saved straight away: the row used to change on screen while the totals, boxes and reports kept the
  // old amount until «حفظ الفاتورة» was pressed — easy to miss
  await saveInvoice();
}
let payEntryMethod = "cash";
function setPayMethod(m){
  payEntryMethod = m==="network" ? "network" : "cash";
  document.querySelectorAll("#payMethodSeg button").forEach(b=> b.classList.toggle("on", b.dataset.m===payEntryMethod));
  const row = $("payEntryRow"); if(row){ row.classList.toggle("pay-m-network", payEntryMethod==="network"); row.classList.toggle("pay-m-cash", payEntryMethod==="cash"); }
  syncPayAmount();
}
function syncPayAmount(){
  const amt = $("newPayAmount") ? $("newPayAmount").value : "";
  $("newPayCash").value = payEntryMethod==="cash" ? amt : "";
  $("newPayNetwork").value = payEntryMethod==="network" ? amt : "";
}
function addPaymentTemp(){
  const cash = parseFloat($("newPayCash").value)||0;
  const network = parseFloat($("newPayNetwork").value)||0;
  const networkReceiptNo = $("newPayReceipt").value.trim();
  if(cash<=0 && network<=0){ showToast("أدخل مبلغ كاش أو شبكة"); return; }
  if(network>0 && !networkReceiptNo){ showToast("أدخل رقم سند الشبكة"); return; }
  const cashReceiptNo = cash>0 ? nextVoucherNo() : null;
  paymentsListTemp.push({id:newId(), date:todayStr(), cash, network, cashReceiptNo, networkReceiptNo, cardType: network>0 ? readCardType("newPayCardType") : undefined});
  $("newPayCash").value=""; $("newPayNetwork").value=""; $("newPayReceipt").value=""; if($("newPayAmount")) $("newPayAmount").value="";
  renderPaymentsList();
  if(cashReceiptNo) showToast(`تم إصدار سند كاش رقم ${cashReceiptNo} تلقائياً`);
}

// ---------------- form actions ----------------
function formatDateInput(d){ return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
// expected delivery = 3 days for cutting + the days the tailors need to sew everything ahead of it and
// this invoice: (thobes not sewn yet + the new ones) ÷ the tailors' daily capacity. Without any capacity
// set, their actual output over the last 14 days is used; without either, «مدة الإنتاج الافتراضية».
// It is only a suggestion — the date stays editable, and nothing is ever refused because of capacity.
const CUTTING_DAYS = 3;
function tailorsDailyRate(){
  const cap = state.users.filter(u=>u.role==="خياط").reduce((a,t)=>a+(t.dailyCapacity||0),0);
  if(cap>0) return cap;
  const from = serverDate(); from.setDate(from.getDate()-14); const fromStr = formatDateInput(from);
  let sewn = 0;
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{ if(g.tailorCompletedDate && g.tailorCompletedDate>=fromStr) sewn++; }));
  return sewn/14;
}
function computeExpectedDeliveryDate(newGarmentsCount){
  const d = serverDate();
  const rate = tailorsDailyRate();
  let productionDays;
  if(rate<=0) productionDays = state.settings.defaultDeliveryDays||3;
  else {
    const notSewn = garmentsNotSewnCount(); // ready thobes waiting for pick-up don't count
    productionDays = Math.max(1, Math.ceil((notSewn + Math.max(1, newGarmentsCount||1)) / rate));
  }
  d.setDate(d.getDate() + CUTTING_DAYS + productionDays);
  return d;
}
function resetForm(){
  if(typeof setMeasOnlyEdit==="function" && measOnlyEdit) setMeasOnlyEdit(false);
  fetchedHeldId = null; autoFilledMeas = null;
  invoiceFormToken = newId(); // a fresh new-invoice form: its own token, so it can only ever be saved once
  editingId=null; paymentsListTemp=[]; editingPaymentIdx=null; selectedOfferIds=[]; appliedPromoCode=null;
  $("formTitle").textContent="فاتورة جديدة";
  $("invNumber").value = state.settings.nextInvoiceNumber;
  $("invDate").value = todayStr();
  $("invCount").value=1;
  $("invDeliveryDate").value = formatDateInput(computeExpectedDeliveryDate(1));
  $("custName").value=""; $("custMobile").value=""; $("custPickerWrap").style.display="none"; $("custPickerWrap").innerHTML=""; $("loyaltyInfoWrap").style.display="none"; $("loyaltyInfoWrap").innerHTML=""; $("customerAlertWrap").style.display="none"; $("customerAlertWrap").innerHTML=""; $("invNotes").value=""; $("promoCodeInput").value=""; $("directDiscountInput").value="";
  renderGarmentFields(); renderPaymentsList(); updateLiveTotals();
}
function editInvoice(id){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("تعديل الفواتير متاح للمدير فقط"); return; }
  const inv = state.invoices.find(i=>i.id===id); if(!inv) return;
  if(isMonthClosed(inv.originMonth)){ showToast("هذا الشهر مقفول — ما يمكن التعديل"); return; }
  setMeasOnlyEdit(false);
  loadInvoiceIntoForm(inv);
}
// ---- measurements-only edit (any employee): the invoice opens in the form, only the measurement cards
// can be changed, and saving touches nothing but each thobe's measurements and their notes ----
let measOnlyEdit = false;
function setMeasOnlyEdit(on){
  measOnlyEdit = !!on;
  $("tab-invoice").classList.toggle("meas-only", measOnlyEdit);
  if($("measOnlyNote")) $("measOnlyNote").style.display = measOnlyEdit ? "" : "none";
}
function editInvoiceMeasurements(id){
  const inv = state.invoices.find(i=>i.id===id); if(!inv) return;
  if(isMonthClosed(inv.originMonth)){ showToast("هذا الشهر مقفول — ما يمكن تعديل المقاسات"); return; }
  if(!inv.garments.some(g=>g.status!=="ملغي" && g.status!=="تسليم")){ showToast("كل ثياب هذي الفاتورة تسلّمت أو انلغت — ما فيه مقاس يتعدّل"); return; }
  loadInvoiceIntoForm(inv);
  setMeasOnlyEdit(true);
  $("formTitle").textContent = "تعديل المقاسات — فاتورة "+inv.number;
  showToast("افتح «كرت المقاس» لكل ثوب وعدّل، ثم اضغط حفظ");
}
async function saveInvoiceMeasurementsOnly(){
  const inv = state.invoices.find(i=>i.id===editingId); if(!inv){ setMeasOnlyEdit(false); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  const read = readGarmentFields(inv.garments);
  const changed = [], alreadyCut = [];
  inv.garments.forEach((g,i)=>{
    if(g.status==="ملغي" || g.status==="تسليم" || !read[i]) return;
    const before = stableJson([g.measurements||{}, g.measurementNotes||""]);
    const after = [read[i].measurements||{}, read[i].measurementNotes||""];
    if(stableJson(after)===before) return;
    g.measurements = after[0]; g.measurementNotes = after[1];
    g.measurementsEditedBy = currentUser.username; g.measurementsEditedAt = serverNowIso();
    recordMeasurementSnapshot(inv.customerMobile, inv.customerName, {date: todayStr(), measurements: {...g.measurements}, category: g.category}, measurementSeasonFor(g.itemCardId));
    changed.push(i+1);
    if(g.status!=="جديد") alreadyCut.push(i+1);
  });
  if(!changed.length){ showToast("ما تغيّر أي مقاس"); return; }
  inv.lastEditedBy = currentUser.username; inv.lastEditedAt = serverNowIso();
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("invoice_measurements_edited", {invoiceNumber:inv.number, garments:changed});
  setMeasOnlyEdit(false); resetForm();
  showToast(`تم حفظ مقاسات فاتورة ${inv.number} (ثوب ${changed.join("، ")})${alreadyCut.length?` — تنبيه: ثوب ${alreadyCut.join("، ")} انقص من قبل، بلّغ القصاص`:""}`);
}
// ---- parked invoices: a customer who'll come back with the deposit. Everything typed in the form is kept
// (customer, thobes, fabrics, prices, add-ons, measurements, notes) without taking an invoice number,
// for HELD_INVOICE_DAYS days; fetching it fills the form back exactly, and saving it removes it ----
const HELD_INVOICE_DAYS = 3;
let fetchedHeldId = null;
function heldInvoicesLive(){
  const cutoff = serverNowMs() - HELD_INVOICE_DAYS*86400000;
  return (state.heldInvoices||[]).filter(h=> new Date(h.heldAt).getTime() >= cutoff);
}
async function holdCurrentInvoice(){
  if(editingId){ showToast("التعليق للفاتورة الجديدة بس — هذي فاتورة محفوظة"); return; }
  const name = $("custName").value.trim(), mobile = $("custMobile").value.trim();
  if(!name || !/^05\d{8}$/.test(mobile)){ showToast("اكتب اسم المستفيد وجواله أول عشان تقدر تجيب الفاتورة لما يرجع"); return; }
  if(paymentsListTemp.length){ showToast("فيه دفعات مضافة — الفاتورة المعلّقة تكون بدون أي مبلغ. احذف الدفعات أو احفظ الفاتورة عادي"); return; }
  const garments = readGarmentFields();
  // keep the fabric choice exactly as picked — "أجرة تفصيل (بدون قماش)" included (it reads back as "")
  Array.from($("garmentsHolder").children).forEach((card,i)=>{ const raw = card.querySelector(".g-itemCard").value; if(garments[i] && raw==="__none__") garments[i].itemCardId = "__none__"; });
  const snapshot = JSON.parse(JSON.stringify(state));
  state.heldInvoices = heldInvoicesLive().filter(h=> h.id!==fetchedHeldId);
  const held = {
    id: fetchedHeldId || newId(), heldAt: serverNowIso(), heldBy: currentUser.username,
    customerName: name, customerMobile: mobile, notes: $("invNotes").value.trim(),
    expectedDeliveryDate: $("invDeliveryDate").value || null, garments,
    selectedOfferIds: [...selectedOfferIds],
  };
  state.heldInvoices.push(held);
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("invoice_held", {customerName:name, customerMobile:mobile, garments:garments.length});
  clearInvoiceDraft();
  fetchedHeldId = null;
  resetForm();
  showToast(`تم تعليق فاتورة ${name} — تبقى ${HELD_INVOICE_DAYS} أيام، وتجيبها من «الفواتير المعلّقة» فوق`);
}
function fetchHeldInvoice(id){
  const h = heldInvoicesLive().find(x=>x.id===id);
  if(!h){ showToast("هذي الفاتورة المعلّقة انتهت مدتها أو انحذفت"); renderHeldInvoices(); return; }
  if(isInvoiceFormDirty && isInvoiceFormDirty() && !confirm("فيه فاتورة قيد الإدخال — تبي تستبدلها بالفاتورة المعلّقة؟")) return;
  resetForm();
  fetchedHeldId = h.id;
  $("custName").value = h.customerName; $("custMobile").value = h.customerMobile;
  $("invNotes").value = h.notes||"";
  $("invCount").value = h.garments.length;
  if(h.expectedDeliveryDate) $("invDeliveryDate").value = h.expectedDeliveryDate;
  selectedOfferIds = [...(h.selectedOfferIds||[])];
  renderGarmentFields(h.garments);
  ["input","change"].forEach(ev=> $("custMobile").dispatchEvent(new Event(ev)));
  updateLiveTotals(); renderHeldInvoices();
  $("formTitle").textContent = `فاتورة جديدة — من المعلّقة (${h.customerName})`;
  showToast("رجعت الفاتورة بكل اختياراتها ومقاساتها — أضف العربون واحفظ");
}
async function deleteHeldInvoice(id){
  const h = (state.heldInvoices||[]).find(x=>x.id===id); if(!h) return;
  if(!await showConfirm(`حذف الفاتورة المعلّقة للمستفيد ${h.customerName}؟`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  state.heldInvoices = (state.heldInvoices||[]).filter(x=>x.id!==id);
  if(fetchedHeldId===id) fetchedHeldId = null;
  if(await saveStateWithRollback(snapshot)) logAudit("held_invoice_deleted", {customerName:h.customerName, customerMobile:h.customerMobile});
}
// called once the fetched invoice is saved for real
function clearFetchedHeld(){
  // expired ones are dropped too; fetchedHeldId stays until the form resets, so a failed save can be retried
  state.heldInvoices = heldInvoicesLive().filter(x=>x.id!==fetchedHeldId);
}
function renderHeldInvoices(){
  const el = $("heldInvoicesWrap"); if(!el) return;
  const list = heldInvoicesLive().sort((a,b)=> b.heldAt.localeCompare(a.heldAt));
  if(!list.length){ el.style.display = "none"; el.innerHTML = ""; return; }
  el.style.display = "";
  const left = h=> Math.max(0, Math.ceil((new Date(h.heldAt).getTime() + HELD_INVOICE_DAYS*86400000 - serverNowMs())/86400000));
  el.innerHTML = `<details class="garment-card" ${list.length<=3?"open":""}><summary style="cursor:pointer;font-weight:700;">الفواتير المعلّقة (${list.length}) — بانتظار العربون</summary>
    ${list.map(h=>`<div class="item-row" style="justify-content:space-between;flex-wrap:wrap;gap:6px;${h.id===fetchedHeldId?"border:1px solid var(--gold);border-radius:6px;":""}">
      <span><b>${esc(h.customerName)}</b> — ${esc(h.customerMobile)} — ${h.garments.length} ثوب — علّقها ${esc(h.heldBy)} ${h.heldAt.slice(0,10)} <span class="sub">(باقي ${left(h)} يوم)</span></span>
      <span style="display:flex;gap:6px;"><button class="btn btn-gold btn-sm" onclick="fetchHeldInvoice('${h.id}')">جلب</button><button class="btn btn-ghost btn-sm" onclick="deleteHeldInvoice('${h.id}')">حذف</button></span>
    </div>`).join("")}</details>`;
}
// ---- an unsaved new invoice is kept on this device as it's typed: closing the app, a dropped connection
// or a phone that reloads the page no longer loses the customer, the thobes and their measurements.
// Payments are not kept (a cash payment takes a voucher number), they're added again on return ----
function invoiceDraftKey(){ return "invoiceDraft:" + (currentUser ? currentUser.username : ""); }
let invoiceDraftTimer = null;
function saveInvoiceDraftSoon(){
  clearTimeout(invoiceDraftTimer);
  invoiceDraftTimer = setTimeout(saveInvoiceDraftNow, 800);
}
// identifies the new-invoice form on screen: saved with the invoice, and a second save of the same form
// (a second press while a slow save was still going, or a save whose answer got lost) is refused
let invoiceFormToken = "";
function saveInvoiceDraftNow(){
  if(!currentUser || editingId || measOnlyEdit || !$("tab-invoice")) return;
  if(!(typeof isInvoiceFormDirty==="function" && isInvoiceFormDirty())) return;
  const draft = { savedAt: serverNowIso(), customerName: $("custName").value.trim(), customerMobile: $("custMobile").value.trim(),
    notes: $("invNotes").value.trim(), expectedDeliveryDate: $("invDeliveryDate").value || null,
    garments: garmentsFromForm(), selectedOfferIds: [...selectedOfferIds], fetchedHeldId, formToken: invoiceFormToken };
  try{ localStorage.setItem(invoiceDraftKey(), JSON.stringify(draft)); }catch(e){}
  renderInvoiceDraftBanner();
}
function readInvoiceDraft(){
  try{ const d = JSON.parse(localStorage.getItem(invoiceDraftKey())||"null"); return d && d.garments && d.garments.length ? d : null; }catch(e){ return null; }
}
function clearInvoiceDraft(){ clearTimeout(invoiceDraftTimer); try{ localStorage.removeItem(invoiceDraftKey()); }catch(e){} renderInvoiceDraftBanner(); }
function renderInvoiceDraftBanner(){
  const el = $("invoiceDraftWrap"); if(!el) return;
  const d = readInvoiceDraft();
  // nothing to offer while that same invoice is on screen
  if(!d || editingId || (typeof isInvoiceFormDirty==="function" && isInvoiceFormDirty())){ el.style.display = "none"; el.innerHTML = ""; return; }
  el.style.display = "";
  el.innerHTML = `<div class="garment-card" style="border:1px solid var(--gold);">
    <b>فيه فاتورة ما انحفظت على هذا الجهاز</b> — ${esc(d.customerName||"بدون اسم")} ${d.customerMobile?`(${esc(d.customerMobile)})`:""} — ${d.garments.length} ثوب — ${esc((d.savedAt||"").slice(0,16).replace("T"," "))}
    <div style="display:flex;gap:6px;margin-top:8px;"><button class="btn btn-gold btn-sm" onclick="restoreInvoiceDraft()">استرجاعها</button><button class="btn btn-ghost btn-sm" onclick="clearInvoiceDraft()">تجاهل</button></div>
  </div>`;
}
function restoreInvoiceDraft(){
  const d = readInvoiceDraft(); if(!d) return;
  resetForm();
  $("custName").value = d.customerName||""; $("custMobile").value = d.customerMobile||"";
  $("invNotes").value = d.notes||"";
  $("invCount").value = d.garments.length;
  if(d.expectedDeliveryDate) $("invDeliveryDate").value = d.expectedDeliveryDate;
  selectedOfferIds = [...(d.selectedOfferIds||[])];
  if(d.fetchedHeldId && heldInvoicesLive().some(h=>h.id===d.fetchedHeldId)) fetchedHeldId = d.fetchedHeldId;
  if(d.formToken){
    // that draft was in fact saved (its save went through but the answer never came back) — don't bring it back
    const done = state.invoices.find(i=>i.formToken===d.formToken);
    if(done){ clearInvoiceDraft(); showToast(`هذي الفاتورة انحفظت قبل — رقم ${done.number}. ما رجّعتها عشان ما تتكرر`); return; }
    invoiceFormToken = d.formToken;
  }
  renderGarmentFields(d.garments);
  ["input","change"].forEach(ev=> $("custMobile").dispatchEvent(new Event(ev)));
  updateLiveTotals(); renderInvoiceDraftBanner();
  showToast("رجعت الفاتورة بالمستفيد والثياب والمقاسات — أضف الدفعة واحفظ");
}
function loadInvoiceIntoForm(inv){
  switchTab("invoice");
  editingId=inv.id; paymentsListTemp = JSON.parse(JSON.stringify(inv.payments||[])); editingPaymentIdx=null;
  $("formTitle").textContent="تعديل الفاتورة: "+inv.number;
  $("invNumber").value=inv.number; $("invDate").value=inv.date; $("invCount").value=inv.garments.length;
  $("invDeliveryDate").value = inv.expectedDeliveryDate || "";
  $("custName").value=inv.customerName||""; $("custMobile").value=inv.customerMobile||"";
  $("invNotes").value=inv.notes||"";
  renderGarmentFields(inv.garments); renderPaymentsList();
  window.scrollTo({top:$("formTitle").getBoundingClientRect().top+window.scrollY-20, behavior:"smooth"});
}
async function createInvoiceReturn(invId){
  const inv = state.invoices.find(i=>i.id===invId);
  if(!inv) return;
  if(currentUser.role!=="مدير"){ showToast("تسجيل المرتجعات متاح للمدير فقط"); return; }
  switchTab("report-returns");
  setTimeout(()=>{
    $("returnInvNumber").value = inv.number;
    $("returnReason").value=""; $("returnAmount").value="";
    $("returnInvNumber").scrollIntoView({behavior:"smooth", block:"center"});
  }, 150);
}
function renderReturnResponsibleSelect(){
  const hidden = $("returnResponsible");
  if(!hidden) return;
  const current = hidden.value;
  const employees = state.users.filter(u=>u.role!=="مدير");
  $("returnResponsibleDatalist").innerHTML = employees.map(u=>`<option value="${esc(u.username)}"></option>`).join("");
  if(current){ const u = employees.find(x=>x.username===current); if(u) $("returnResponsibleSearch").value = u.username; }
}
// cancels every not-yet-delivered garment on the invoice (reversing stock, fabric and advisory
// credits) and records the return — shared by the returns screen and a manager's decision on an
// employee-filed defect request, so both leave the invoice, stock and reports in the same state.
// Moving the refund out of a cash box is the caller's job.
function applyInvoiceReturn(inv, {reason, refundAmount, boxId, responsibleUsername, loyaltyNote}){
  // fabric already CUT (not just reserved) is a real loss, not a stock credit
  let lostCost = 0;
  const wasCut = [];
  const wageClawbacks = [];
  inv.garments.forEach(g=>{
    if(g.status==="تسليم" || g.status==="ملغي") return; // already handled / no inventory impact
    if(g.stockApplied==="consumed"){
      lostCost += computeCostSnapshot(g, currentFixedShare());
      wasCut.push(g.fabricType);
    }
    // avoid double-deduction: only auto-claw back an already-paid tailor wage when NO responsible party is being sent to the manager for a decision — a manager decision (any type) is considered to already handle this
    if(g.wagePaidOut && !responsibleUsername && g.tailor){
      const wage = tailorWageFor(g);
      if(wage>0.01){
        addPayrollEntry(g.tailor, "deduction", wage, null, `استرداد أجرة تفصيل ثوب — فاتورة #${inv.number} انترجعت بعد صرف الأجرة`);
        wageClawbacks.push(`${g.tailor}: ${wage.toFixed(0)} ﷼`);
      }
      g.wagePaidOut = false;
    }
    reverseGarmentAdvisory(g); returnFabricForGarment(g); reverseAddonsStock(g);
    g.status = "ملغي"; g.cancelledDate = todayStr();
  });
  state.invoiceReturns.push({id:newId(), invoiceId:inv.id, invoiceNumber:inv.number, reason, refundAmount, boxId, lostCost, date:todayStr(), recordedBy:currentUser.username});
  reverseInvoiceLoyaltyIfNeeded(inv, loyaltyNote);
  return {lostCost, wasCut, wageClawbacks};
}
async function submitInvoiceReturn(){
  const num = $("returnInvNumber").value.trim();
  const inv = state.invoices.find(i=>i.number===num);
  if(!inv){ showToast("ما فيه فاتورة بهذا الرقم"); return; }
  const reason = $("returnReason").value.trim();
  const refundAmount = parseFloat($("returnAmount").value)||0;
  const boxId = $("returnSourceBox").value;
  if(!reason){ showToast("أدخل سبب المرتجع"); return; }
  // a second return on the same invoice would refund the customer again
  if(state.invoiceReturns.some(r=>r.invoiceId===inv.id)){ showToast(`الفاتورة ${num} مسجّل لها مرتجع مسبقاً — ما يمكن ترجيعها مرة ثانية`); return; }
  const refundable = invoicePaid(inv) - invoiceRefunded(inv);
  if(refundAmount - refundable > 0.01){ showToast(`المبلغ المرتجع أكبر من اللي دفعه المستفيد فعلياً (${refundable.toFixed(0)} ريال)`); return; }
  const responsibleUsername = $("returnResponsible").value;
  const pendingRequest = responsibleUsername && state.mailRequests.find(m=>m.type==="invoice_return_defect" && m.invoiceId===inv.id && m.status==="pending");
  const preReturnSaleTotal = invoiceSaleTotal(inv);
  let refundBox = null;
  if(refundAmount>0){
    if(!boxId){ showToast("اختر الصندوق اللي يخصم منه المبلغ المرتجع"); return; }
    refundBox = state.cashBoxes.find(b=>b.id===boxId);
    if(!refundBox){ showToast("الصندوق المختار غير موجود"); return; }
    if(boxTotal(refundBox) < refundAmount){ showToast(`رصيد الصندوق (${boxTotal(refundBox).toFixed(0)} ريال) أقل من المبلغ المرتجع`); return; }
  }
  const returnSnapshot = JSON.parse(JSON.stringify(state));
  if(refundBox) refundBox.balance -= refundAmount;
  const {lostCost, wasCut, wageClawbacks} = applyInvoiceReturn(inv, {reason, refundAmount, boxId, responsibleUsername, loyaltyNote:"مرتجع فاتورة"});
  let requestMsg = "";
  if(pendingRequest){
    requestMsg = ` — فيه طلب قرار مسؤولية مفتوح مسبقاً لهذي الفاتورة (طلب #${pendingRequest.seq}) بشاشة البريد`;
  } else if(responsibleUsername){
    const amount = preReturnSaleTotal;
    // returnRecorded: the refund and cancellation are done right here, so the manager's decision
    // must only settle who bears it — never refund the customer a second time
    state.mailRequests.push({id:Date.now()+"-ret", seq:nextMailRequestNo(), type:"invoice_return_defect", invoiceId:inv.id, invoiceNumber:inv.number, amount, responsibleUsername, reason, status:"pending", createdBy:currentUser.username, date:todayStr(), returnRecorded:true});
    requestMsg = ` — تم فتح طلب قرار مسؤولية تلقائياً لـ${responsibleUsername} بشاشة البريد`;
  }
  if(wageClawbacks.length) requestMsg += ` — تم استرداد أجرة مصروفة مسبقاً: ${wageClawbacks.join("، ")}`;
  if(!await saveStateWithRollback(returnSnapshot)) return;
  logAudit("invoice_returned", {invoiceNumber:num, reason, refundAmount, lostCost, responsibleUsername: responsibleUsername||null});
  $("returnInvNumber").value=""; $("returnReason").value=""; $("returnAmount").value=""; $("returnResponsible").value=""; $("returnResponsibleSearch").value="";
  showToast((lostCost>0 ? `تم تسجيل المرتجع — خسارة قماش/تصنيع مقصوص فعلياً: ${lostCost.toFixed(0)} ريال (${wasCut.join("، ")})` : "تم تسجيل المرتجع") + requestMsg);
}
// an open add-ons drop-down closes when clicking anywhere outside it
document.addEventListener("click", e=>{
  document.querySelectorAll(".dd-select[open]").forEach(d=>{ if(!d.contains(e.target)) d.removeAttribute("open"); });
});
