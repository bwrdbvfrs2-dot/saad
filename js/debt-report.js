// ---------------- تقرير الدين على المحل: الخياطين والموردين (مع الدين السابق للموردين) ----------------
// للمدير فقط. الفترة: كل الفترات، أو الشهر الحالي، أو من تاريخ إلى تاريخ.
// «أول الفترة» رصيد قبل بداية الفترة، «أضيف» و«سُدّد» حركات داخل الفترة، و«المستحق الآن» الرصيد الفعلي.
// كل الفترات: المستحق الآن هو الرصيد المحفوظ، ونقارنه بالحركات المسجّلة؛ أي فرق يطلع بعلامة ⚠ للمراجعة.

function sdebtBounds(){
  const mode = $("sdebtPeriodMode").value;
  if(mode==="all") return {from:null, to:null};
  if(mode==="month"){
    const m = state.settings.currentMonth;
    const [y,mo] = m.split("-").map(Number);
    const last = new Date(y, mo, 0).getDate();
    return {from:`${m}-01`, to:`${m}-${String(last).padStart(2,"0")}`};
  }
  return {from: $("sdebtFrom").value || null, to: $("sdebtTo").value || null};
}
const sdebtIn = (d, b)=> (!b.from || (d||"") >= b.from) && (!b.to || (d||"") <= b.to);
const sdebtBefore = (d, b)=> !!b.from && (d||"") < b.from;

// يرجع {opening, added, paid, prev, closing, check} لكل طرف
function sdebtSummarize(moves, b, stored){
  const opening = moves.filter(m=> sdebtBefore(m.date, b)).reduce((a,m)=> a + (m.add ? m.amt : -m.amt), 0);
  const inP = moves.filter(m=> sdebtIn(m.date, b));
  const added = inP.filter(m=>m.add).reduce((a,m)=>a+m.amt, 0);
  const paid = inP.filter(m=>!m.add).reduce((a,m)=>a+m.amt, 0);
  const prev = inP.filter(m=>m.prev).reduce((a,m)=>a+m.amt, 0);
  if(stored===undefined){
    return {opening, added, paid, prev, closing: opening + added - paid, check: null};
  }
  // كل الفترات: الرصيد المحفوظ هو المستحق الآن، والفرق عن الحركات يعلّم للمراجعة
  const diff = (opening + added - paid) - stored;
  return {opening:0, added, paid, prev, closing: stored, check: Math.abs(diff) > 0.01 ? diff : null};
}

function sdebtTailorRows(b){
  const all = !b.from && !b.to;
  return state.users.filter(u=> u.role==="خياط").map(u=>{
    const es = state.payrollLedger.filter(e=> e.username===u.username);
    const moves = es.map(e=>({date:e.date, amt:e.amount, add:(e.type==="entitlement"||e.type==="bonus")}));
    const s = sdebtSummarize(moves, b, all ? employeeBalance(u.username) : undefined);
    return {name:u.username, kind:"خياط", ...s};
  });
}

function sdebtSupplierRows(b){
  const all = !b.from && !b.to;
  return state.suppliers.map(sup=>{
    const moves = [];
    (sup.openingDebts||[]).forEach(d=> moves.push({date:d.date, amt:d.amount, add:true, prev:true}));
    state.purchases.filter(p=> p.supplierId===sup.id && p.payStatus==="deferred")
      .forEach(p=> moves.push({date:p.date, amt:p.total, add:true}));
    (sup.payments||[]).forEach(p=> moves.push({date:p.date, amt:p.amount, add:false}));
    (sup.writeOffs||[]).forEach(w=> moves.push({date:w.date, amt:w.amount, add:false}));
    const s = sdebtSummarize(moves, b, all ? (sup.balance||0) : undefined);
    return {name:sup.name, kind:sup.kind||"مورد", ...s};
  });
}

function renderShopDebtsReport(){
  const b = sdebtBounds();
  const rows = [...sdebtTailorRows(b), ...sdebtSupplierRows(b)]
    .filter(r=> Math.abs(r.opening)>0.01 || Math.abs(r.added)>0.01 || Math.abs(r.paid)>0.01 || Math.abs(r.closing)>0.01);
  const owedTotal = rows.reduce((a,r)=> a + (r.closing>0.01 ? r.closing : 0), 0);
  const flagged = rows.filter(r=> r.check!==null).length;
  const head = `<h2>الدين على المحل — ${periodLabel("sdebt")}</h2>`;
  const cols = `<th>الاسم</th><th>النوع</th><th>أول الفترة</th><th>أضيف</th><th>منه دين سابق</th><th>سُدّد</th><th>المستحق الآن</th>`;
  const dash = `<span class="sub">—</span>`;
  const body = rows.map(r=>{
    const isTailor = r.kind==="خياط";
    const warn = r.check!==null ? ` <span title="الرصيد المحفوظ يختلف عن الحركات المسجّلة بمقدار ${fmtSar(r.check)} ﷼ — يحتاج مراجعة" style="color:var(--loss);">⚠</span>` : "";
    return `<tr><td>${esc(r.name)}${warn}</td><td>${esc(r.kind)}</td>
      <td>${fmtSar(r.opening)} ﷼</td><td>${fmtSar(r.added)} ﷼</td>
      <td>${isTailor ? dash : fmtSar(r.prev)+" ﷼"}</td><td>${fmtSar(r.paid)} ﷼</td>
      <td style="font-weight:700;color:${r.closing>0.01?"var(--loss)":"inherit"};">${fmtSar(r.closing)} ﷼</td></tr>`;
  }).join("");
  const table = `<div class="table-wrap"><table><thead><tr>${cols}</tr></thead><tbody>${body || `<tr><td colspan="7">لا يوجد</td></tr>`}</tbody></table></div>`;
  const summary = `<p style="font-weight:800;margin:10px 0;">إجمالي المستحق على المحل: ${fmtSar(owedTotal)} ﷼ (${rows.filter(r=>r.closing>0.01).length} طرف)</p>`;
  const note = flagged ? `<p class="sub" style="color:var(--loss);">⚠ ${flagged} طرف رصيده المحفوظ يختلف عن الحركات المسجّلة (مثلاً مرتجع مورد). راجعه قبل الاعتماد على التقرير.</p>` : "";
  $("shopDebtsReportView").innerHTML = head + table + summary + note +
    `<button class="btn btn-ghost btn-sm" id="printShopDebtsNowBtn" style="margin-top:10px;">طباعة</button>`;
  refreshLucideIcons();
  $("printShopDebtsNowBtn").addEventListener("click", ()=> printHtml(head + table + summary + note));
}

$("sdebtPeriodWrap").innerHTML = periodPickerHtml("sdebt");
bindPeriodPicker("sdebt");
$("sdebtBtn").addEventListener("click", renderShopDebtsReport);
