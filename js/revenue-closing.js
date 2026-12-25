// ---------------- stage-based revenue & cost recognition ----------------
function garmentPriceShare(g, inv){
  const totalPrice = inv.garments.reduce((a,gg)=>a+(gg.status==="ملغي"?0:garmentSalePrice(gg)),0);
  return totalPrice>0 ? garmentSalePrice(g)/totalPrice : 0;
}
// a cancelled garment's share of the payments as it stood when it was cancelled — among the
// garments still active at that moment (itself and anything cancelled together with or after it).
// garmentPriceShare() leaves every cancelled garment out, so for a cancelled garment it gave 0 (or,
// on a partial return, the wrong share) and the revenue it had earned was never reversed.
function garmentShareAtCancellation(g, inv){
  const at = g.cancelledDate || "";
  const totalPrice = inv.garments.reduce((a,gg)=> a + ((gg.status!=="ملغي" || (gg.cancelledDate||"") >= at) ? garmentSalePrice(gg) : 0), 0);
  return totalPrice>0 ? garmentSalePrice(g)/totalPrice : 0;
}
function garmentRevenueEvents(g, inv, shareOverride){
  // returns [{month, amount}] — deposits collected pre-cut accumulate and release at cutDate's month;
  // anything paid on/after cutDate is recognized in its own payment month.
  const share = shareOverride!==undefined ? shareOverride : garmentPriceShare(g, inv);
  const events = [];
  let preCutAccumulated = 0;
  (inv.payments||[]).forEach(p=>{
    const portion = ((p.cash||0)+(p.network||0)) * share;
    if(g.cutDate && p.date >= g.cutDate){ events.push({month:p.date.slice(0,7), amount:portion}); }
    else { preCutAccumulated += portion; }
  });
  if(g.cutDate && preCutAccumulated>0.001) events.push({month:g.cutDate.slice(0,7), amount:preCutAccumulated});
  return events;
}
function garmentRevenueForMonth(g, inv, monthLabel){
  return garmentRevenueEvents(g, inv).filter(e=>e.month===monthLabel).reduce((a,e)=>a+e.amount,0);
}
// VAT basis: a registered shop's collected money (cash + network) includes VAT, so it is taken out;
// the invoiced total is taken out only when the prices were entered with VAT included
function vatFactor(){ return state.settings.vatEnabled && (state.settings.vatRate||0)>0 ? 1+state.settings.vatRate/100 : 1; }
function netCollected(amount){ return amount / vatFactor(); }
function netInvoiced(amount){ return state.settings.pricesIncludeVat!==false ? amount / vatFactor() : amount; }
// what happens to a deposit collected on a garment that gets cancelled. Each rule is a named option, so a shop can
// pick its own later (setting: state.settings.cancelDepositRule). Default: refund if the garment was not cut yet.
const CANCEL_DEPOSIT_RULES = {
  refund_if_not_cut: g => !(g.cutDate && g.cutDate <= (g.cancelledDate || "9999-12-31")),
  always_refund: ()=> true,
  never_refund: ()=> false
};
function cancelledDepositRefunded(g){
  const rule = CANCEL_DEPOSIT_RULES[state.settings.cancelDepositRule] || CANCEL_DEPOSIT_RULES.refund_if_not_cut;
  return rule(g);
}
// one line per reason the profit went down this month (used on the closing screen and in the monthly report)
function profitReasonText(r){
  const v = Math.round(r.amount*100)/100;
  return `انخفض الربح ${v} ريال بسبب ${r.text}`;
}
// collected profit basis: the money that came in during the month (cash + network), whatever stage the garment is in
function garmentCollectedForMonth(g, inv, monthLabel, shareOverride){
  const share = shareOverride!==undefined ? shareOverride : garmentPriceShare(g, inv);
  return (inv.payments||[]).filter(p=>(p.date||"").slice(0,7)===monthLabel).reduce((a,p)=>a+((p.cash||0)+(p.network||0))*share,0);
}
function garmentPendingCustody(g, inv){
  // amount collected so far but NOT yet recognized as revenue (still جديد, not cut)
  if(g.cutDate) return 0;
  const share = garmentPriceShare(g, inv);
  return (inv.payments||[]).reduce((a,p)=>a+((p.cash||0)+(p.network||0))*share, 0);
}
function garmentCostForMonth(g, inv, monthLabel){
  let cost = 0;
  if(g.cutDate && g.cutDate.slice(0,7)===monthLabel){ cost += garmentFabricCost(g) + currentFixedShare(0, monthLabel); }
  if(g.tailorCompletedDate && g.tailorCompletedDate.slice(0,7)===monthLabel){
    cost += tailorWageFor(g) + (state.settings.padding||0) + (g.hasEmbroidery?(state.settings.embroideryWage||0):0) + garmentAddonsCost(g);
  }
  return cost;
}
function totalOperationalLossesForMonth(monthLabel){
  return (state.operationalLosses||[]).filter(l=>l.date.slice(0,7)===monthLabel).reduce((a,l)=>a+l.amount,0);
}
function generalExpensesForMonth(monthLabel){
  return state.expenses
    .filter(e=>{
      const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
      // not linked to an advisory balance (fabric/wages/padding/embroidery), and not a fixed cost (rent, power…)
      // already counted through the settings' fixed costs
      return !cat || (!cat.advisoryKey && !cat.fixedCost);
    })
    .filter(e=>(e.date||"").slice(0,7)===monthLabel)
    .reduce((sum,e)=>sum+(e.amount||0),0);
}
// the audit log in plain sentences: what was done, to what (name + code), from what to what, by whom
const AUDIT_ACTION_LABELS = {
  expense_recorded:"مصروف", expense_deleted:"حذف مصروف", month_closed:"إقفال شهر", price_changed:"تعديل سعر", funds_transferred:"تحويل أموال",
  transfer_accepted:"استلام تحويل", transfer_rejected:"رفض تحويل", invoice_returned:"مرتجع فاتورة", invoice_return_requested:"طلب مرتجع فاتورة",
  invoice_return_decided:"قرار طلب مرتجع", sale_invoice_returned:"مرتجع فاتورة مبيعات", sale_invoice_recorded:"فاتورة مبيعات",
  user_added:"إضافة مستخدم", user_removed:"حذف مستخدم", permission_changed:"تغيير صلاحية", opening_balance_changed:"تعديل رصيد أول المدة",
  fabric_width_changed:"تعديل عرض القماش", item_written_off:"إتلاف صنف", item_card_deleted:"حذف صنف", items_imported:"استيراد أصناف",
  purchase_recorded:"فاتورة شراء", purchase_edited:"تعديل فاتورة شراء", purchase_return_recorded:"مرتجع مشتريات",
  supplier_paid:"تسديد مورد", supplier_opening_debt:"رصيد افتتاحي لمورد", supplier_opening_debt_deleted:"حذف رصيد افتتاحي لمورد", supplier_debt_written_off:"إسقاط مستحق مورد",
  shift_closing_saved:"إقفال وردية", voucher_recorded:"سند", payment_edit_requested:"طلب تعديل دفعة", payment_edit_decided:"قرار تعديل دفعة",
  payment_edited:"تعديل دفعة", payment_removed:"حذف دفعة", deposit_bypassed:"تجاوز العربون", deposit_bypass_code_set:"كود تجاوز العربون", deposit_bypass_code_cleared:"إلغاء كود تجاوز العربون",
  invoice_measurements_edited:"تعديل مقاسات فاتورة", invoice_held:"تعليق فاتورة", held_invoice_deleted:"حذف فاتورة معلقة", sale_held:"تعليق فاتورة مبيعات", held_sale_deleted:"حذف فاتورة مبيعات معلقة",
  mail_request_decided:"قرار طلب بريد", mail_decision_resolved:"قرار مرتجع خلل", bonus_or_deduction:"مكافأة/خصم", garment_credit_delivered:"تسليم بدين",
  customer_debt_settled:"سداد دين مستفيد", credit_debt_settled:"سداد دين تسليم", credit_debt_written_off:"إسقاط دين تسليم",
  opening_debt_added:"دين افتتاحي لمستفيد", opening_debt_edited:"تعديل دين افتتاحي", opening_debt_written_off:"إسقاط دين افتتاحي", opening_debt_deleted:"حذف دين افتتاحي", opening_debt_settled:"سداد دين افتتاحي",
  sewn_date_approved:"اعتماد تاريخ تفصيل", qc_passed:"اجتياز فحص الجودة", qc_rejected:"رفض فحص الجودة", qc_setting_changed:"إعداد فحص الجودة",
  alteration_received:"استلام تعديل", alteration_measurements_changed:"تعديل مقاسات (تعديلات)", legacy_item_delivered:"تسليم بضاعة قديمة",
  repair_received:"استلام تصليح", repair_payment:"دفعة تصليح", repair_ready:"تصليح جاهز", repair_delivered:"تسليم تصليح", repair_cancelled:"إلغاء تصليح", repair_wage_percent_changed:"نسبة أجرة التصليح",
  ready_to_sale_days_changed:"أيام تحويل الجاهز للبيع", expense_category_fixed_toggled:"تصنيف مصروف ثابت", option_image_changed:"تغيير صورة خيار",
  invoices_archived:"أرشفة فواتير", auto_archived:"أرشفة تلقائية", shop_reset_for_go_live:"تصفير للتشغيل", login_account_relinked:"إعادة ربط حساب",
  daily_report_sent_whatsapp:"إرسال التقرير اليومي", broadcast_list_imported:"استيراد قائمة بث", leads_imported:"استيراد مستفيدين محتملين",
  bot_settings_changed:"إعدادات البوت", bot_run_now:"تشغيل البوت", bot_conversation_handled:"محادثة بوت", reserved_fixed:"تصحيح المحجوز", theme_color_changed:"لون البرنامج",
};
const AUDIT_KEY_LABELS = {
  amount:"المبلغ", refundAmount:"المبلغ المرتجع", reason:"السبب", invoiceNumber:"فاتورة", number:"رقم", invoiceNo:"رقم الفاتورة", seq:"رقم الطلب",
  cash:"كاش", network:"شبكة", total:"الإجمالي", paidTo:"دفع لمن", date:"التاريخ", voucherNo:"رقم السند", voucherNumber:"رقم السند", category:"الفئة",
  customerName:"المستفيد", customerMobile:"الجوال", mobile:"الجوال", customerCode:"كود المستفيد", supplierName:"المورد", username:"الموظف", employeeUsername:"الموظف",
  requestedBy:"طلبه", recordedBy:"سجّله", responsibleUsername:"المسؤول", responsible:"المسؤول", tailor:"الخياط", approved:"القرار", garmentIdx:"ثوب",
  qty:"الكمية", value:"القيمة", items:"الأصناف", count:"العدد", months:"الأشهر", monthLabel:"الشهر", profit:"الربح", from:"من", to:"إلى",
  role:"الدور", tab:"الشاشة", group:"المجموعة", granted:"الحالة", newUsername:"المستخدم", removedUsername:"المستخدم", removedRole:"الدور",
  fromOwner:"من", toOwner:"إلى", purpose:"الغرض", method:"الطريقة", oldAmount:"من", newAmount:"إلى", lostCost:"تكلفة ضائعة", payStatus:"الدفع",
  type:"النوع", party:"الطرف", boxName:"الصندوق", note:"ملاحظة", kind:"النوع", price:"السعر", paid:"المدفوع", refunded:"المسترد", wage:"الأجرة",
  label:"البند", code:"الكود", enabled:"مفعّل", fileName:"الملف", subItemLabel:"البند الفرعي", systemTotal:"حسب النظام", physicalTotal:"الفعلي", diff:"الفرق",
};
function auditFmtVal(k, v){
  if(v===null || v===undefined || v==="") return "";
  if(typeof v==="boolean") return k==="approved" ? (v?"موافقة":"رفض") : k==="granted" ? (v?"منح":"سحب") : (v?"نعم":"لا");
  if(k==="garmentIdx" && typeof v==="number") return String(v+1);
  if(k==="payStatus") return v==="paid" ? "مدفوع" : v==="deferred" ? "آجل" : String(v);
  if(Array.isArray(v)) return v.map(x=> typeof x==="object" ? auditFmtObj(x) : String(x)).join("، ");
  if(typeof v==="object") return auditFmtObj(v);
  if(typeof v==="number") return /amount|Amount|cash|network|total|price|paid|refund|profit|Cost|wage|value|Total|diff/.test(k) ? `${fmtSar(v)} ﷼` : String(+v.toFixed(3));
  return String(v);
}
function auditFmtObj(o){
  return Object.keys(o||{}).filter(k=> !/Id$|^id$|^userId$/.test(k)).map(k=>{ const v = auditFmtVal(k, o[k]); return v ? `${AUDIT_KEY_LABELS[k]||k}: ${v}` : ""; }).filter(Boolean).join(" — ");
}
function auditCardRef(d){
  const c = d.cardId ? findItemCard(d.cardId) : null;
  const name = d.cardName || (c && c.name) || "صنف";
  const code = d.code || (c && c.code);
  const unit = c ? (c.type==="fabric" ? unitLabel() : "قطعة") : "";
  return {label: `${name}${code?` (كود #${code})`:""}`, unit};
}
function describeAuditEntry(r){
  const d = r.details || {};
  const n = v=> (typeof v==="number" ? String(+v.toFixed(3)) : String(v==null?"—":v));
  switch(r.action){
    case "opening_balance_changed": { const c = auditCardRef(d); return `تعديل رصيد أول المدة — ${c.label}: من ${n(d.oldValue)} إلى ${n(d.newValue)}${c.unit?" "+c.unit:""}`; }
    case "price_changed": { const c = auditCardRef(d); return `تعديل سعر ${c.label}${d.category?` (${d.category})`:""}${d.field?` — ${d.field}`:""}: من ${n(d.oldPrice)} إلى ${n(d.newPrice)} ﷼`; }
    case "fabric_width_changed": { const c = auditCardRef(d); return `تعديل عرض القماش — ${c.label}: من ${n(d.from)} إلى ${n(d.to)}${d.qty!==undefined?` (الكمية ${n(d.qty)})`:""}`; }
    case "item_written_off": { const c = auditCardRef(d); return `إتلاف/شطب ${n(d.qty)}${c.unit?" "+c.unit:""} من ${c.label}`; }
    case "item_card_deleted": { const c = auditCardRef(d); return `حذف الصنف ${c.label}${d.openingBalance?` — رصيد أول المدة كان ${n(d.openingBalance)}`:""}`; }
    case "purchase_return_recorded": { const c = auditCardRef(d); return `مرتجع مشتريات — ${c.label}: ${n(d.qty)} بقيمة ${fmtSar(d.value||0)} ﷼`; }
    case "reserved_fixed": return `تصحيح المحجوز — ${(d.items||[]).join("، ")||"—"}${d.consumed?` — ثياب بعد القص صُرف قماشها: ${d.consumed}`:""}`;
    case "invoice_returned": return `مرتجع فاتورة #${n(d.invoiceNumber)} — المبلغ المرتجع ${fmtSar(d.refundAmount||0)} ﷼${d.reason?` — السبب: ${d.reason}`:""}`;
    case "funds_transferred": return `تحويل ${fmtSar(d.amount||0)} ﷼ من ${n(d.fromOwner)} إلى ${n(d.toOwner)}${d.purpose?` — ${d.purpose}`:""}`;
    case "expense_recorded": return `مصروف ${fmtSar(d.amount||0)} ﷼${d.paidTo?` — دفع لـ ${d.paidTo}`:""}${d.subItemLabel?` — ${d.subItemLabel}`:""}${d.date?` — ${d.date}`:""}`;
    case "payment_edited": return `تعديل دفعة فاتورة #${n(d.invoiceNumber)}: من كاش ${fmtSar(d.fromCash||0)} / شبكة ${fmtSar(d.fromNetwork||0)} إلى كاش ${fmtSar(d.toCash||0)} / شبكة ${fmtSar(d.toNetwork||0)} ﷼`;
    case "opening_debt_edited": return `تعديل دين افتتاحي للمستفيد #${n(d.customerCode)}: من ${fmtSar(d.oldAmount||0)} إلى ${fmtSar(d.newAmount||0)} ﷼${d.reason?` — ${d.reason}`:""}`;
    case "month_closed": return `إقفال شهر ${n(d.monthLabel)} — ${n(d.invoiceCount)} فاتورة، ${n(d.garmentCount)} ثوب، الربح ${fmtSar(d.profit||0)} ﷼`;
  }
  const rest = auditFmtObj(d);
  return `${AUDIT_ACTION_LABELS[r.action]||r.action}${rest?` — ${rest}`:""}`;
}
async function loadAndRenderAuditLog(){
  const el = $("auditLogView");
  if(!el) return;
  el.innerHTML = `<p class="sub">جاري التحميل...</p>`;
  const userFilter = $("auditFilterUser").value;
  const actionFilter = $("auditFilterAction").value;
  const fromFilter = $("auditFilterFrom").value;
  try{
    let query = AUDIT_LOG_COL.orderBy("timestamp", "desc").limit(200);
    if(actionFilter) query = AUDIT_LOG_COL.where("action","==",actionFilter).orderBy("timestamp","desc").limit(200);
    const snap = await query.get();
    let rows = snap.docs.map(d=>({id:d.id, ...d.data()}));
    if(userFilter) rows = rows.filter(r=>r.username===userFilter);
    if(fromFilter) rows = rows.filter(r=>(r.clientDate||"")>=fromFilter);
    if(!rows.length){ el.innerHTML = `<p class="sub">ما فيه سجلات مطابقة.</p>`; return; }
    el.innerHTML = `<div class="table-wrap"><table class="aud-table lin-table"><thead><tr><th>الوقت</th><th>الحساب</th><th>العملية</th><th class="debt-desk">التفاصيل</th><th></th></tr></thead><tbody>${
      rows.map(r=>{
      const when = r.timestamp && r.timestamp.toDate ? dateTimeLabel(r.timestamp.toDate().toISOString()) : (r.clientDate||"—");
      const desc = describeAuditEntry(r);
      return `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)">
        <td style="white-space:nowrap;font-size:12px;padding-inline-end:10px;">${ltrDates(when)}</td>
        <td>${esc(r.username||"—")}</td>
        <td style="white-space:nowrap;"><span class="badge" style="background:var(--surface3);border-color:var(--border);color:inherit;">${esc(AUDIT_ACTION_LABELS[r.action]||r.action)}</span></td>
        <td class="debt-desk" style="font-size:12px;">${esc(desc)}</td>
        <td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([esc(desc)])}</div></td></tr>`;
      }).join("")
    }</tbody></table></div>`;
  }catch(e){
    el.innerHTML = `<p class="sub">تعذّر تحميل السجل: ${esc(e.message||"خطأ غير معروف")}</p>`;
  }
}
// the mandatory write log — one line per save of shop/state (who, when, which parts changed)
const WRITE_LOG_PART_LABELS = {invoices:"الفواتير", salesInvoices:"فواتير المبيعات", cashBoxes:"الصناديق", customers:"المستفيدين", itemCards:"الأصناف",
  expenses:"المصاريف", vouchers:"السندات", payrollLedger:"الرواتب", purchases:"المشتريات", purchaseReturns:"مرتجع المشتريات", suppliers:"الموردين",
  settings:"الإعدادات", users:"المستخدمين", permissions:"الصلاحيات", invoiceReturns:"مرتجع الفواتير", salesReturns:"مرتجع المبيعات",
  transfers:"التحويلات", advisory:"الأرصدة الإرشادية", offers:"العروض", promoCodes:"أكواد الخصم", alterations:"التعديلات", closingReports:"إقفال الشهر"};
async function loadAndRenderWriteLog(){
  const el = $("writeLogView");
  if(!el) return;
  el.innerHTML = `<p class="sub">جاري التحميل...</p>`;
  try{
    const snap = await WRITE_LOG_COL.orderBy("at","desc").limit(150).get();
    if(snap.empty){ el.innerHTML = `<p class="sub">ما فيه سجلات بعد — يبدأ التسجيل بعد نشر قواعد الحماية الجديدة.</p>`; return; }
    const part = p=>{ const m = /^(\w+)(.*)$/.exec(p); return m ? (WRITE_LOG_PART_LABELS[m[1]]||m[1]) + m[2] : p; };
    el.innerHTML = `<div class="table-wrap"><table class="wlog-table lin-table"><thead><tr><th class="debt-desk">#</th><th>الوقت</th><th>الحساب</th><th class="debt-desk">وش سوّى</th><th></th></tr></thead><tbody>${
      snap.docs.map(d=>{ const r=d.data(); const when = r.at && r.at.toDate ? r.at.toDate().toLocaleString("ar-SA-u-ca-gregory-nu-latn",{timeZone:"Asia/Riyadh", dateStyle:"short", timeStyle:"short"}) : "—";
        // entries from the first version listed raw part names; newer ones say what was done
        const what = r.side ? (r.changed||[]).join("، ") : (r.changed||[]).map(part).join("، ");
        const alongside = r.side && r.side.length ? `ومعها: ${r.side.join("، ")}` : "";
        const detail = [`#: ${String(r.rev)}`, `وش سوّى: ${what||"—"}`].concat(alongside?[alongside]:[]);
        return `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td class="debt-desk">${esc(String(r.rev))}</td><td style="white-space:nowrap;">${when}</td><td>${esc(r.username||"—")}</td><td class="debt-desk" style="font-size:12px;"><b>${esc(what||"—")}</b>${alongside?`<div class="sub" style="font-size:10.5px;margin-top:2px;">${esc(alongside)}</div>`:""}</td><td class="debt-arrow">›</td></tr>
        <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack(detail.map(x=>esc(x)))}</div></td></tr>`; }).join("")
    }</tbody></table></div>`;
  }catch(e){
    el.innerHTML = `<p class="sub">تعذّر تحميل السجل: ${esc(e.message||"خطأ غير معروف")}</p>`;
  }
}
// ---------------- accounts & inventory integrity check ----------------
// Rebuilds every box balance, supplier balance and stock figure purely from the recorded movements
// and compares them with the stored figures. Read-only. A difference means money/stock moved
// without a record (or a record without the movement) — exactly what an audit has to surface.
// every recorded movement of money into or out of a box, with its date — the single source both
// the integrity check (all dates) and the daily report (one day) are built from
function collectBoxMovements(){
  const fee = state.settings.bankFeePercent||0;
  const out = [];
  const mainId = (u,t)=>{ const b=mainBoxOf(u,t); return b ? b.id : null; };
  const add = (boxId, amount, label, date, kind)=> out.push({boxId, amount, label, date, kind});
  const vno = (r, kind)=> r && r.voucherNo ? ` — سند ${kind} ${r.voucherNo}` : "";
  const pay = (p, label, date)=>{
    if((p.cash||0)+(p.network||0)<=0) return;
    if(p.cashReceiptNo) label += ` — سند قبض ${p.cashReceiptNo}`;
    if(!p.recordedBy){ out.push({boxId:null, amount:(p.cash||0)+(p.network||0), label, date}); return; }
    if(p.cash) add(mainId(p.recordedBy,"cash"), p.cash, label, date);
    if(p.network) add(mainId(p.recordedBy,"network"), networkNetOf(p), label, date);
  };
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=> pay(p, `دفعة فاتورة ${inv.number}`, p.date)));
  state.salesInvoices.forEach(s=>{ if(s.payment) pay(s.payment, `فاتورة مبيعات ${s.number}`, s.payment.date||s.date); });
  (state.legacyPayments||[]).forEach(l=>{
    if(!l.recordedBy){ out.push({boxId:null, amount:l.amount, label:"تحصيل قطعة قديمة (سجل قديم بدون مستخدم)", date:l.date}); return; }
    const c = legacyCashOf(l), n = legacyNetworkOf(l);
    if(c) add(mainId(l.recordedBy,"cash"), c, "تحصيل قطعة قديمة"+((l.cashReceiptNo||l.voucherNo)?` — سند قبض ${l.cashReceiptNo||l.voucherNo}`:""), l.date);
    if(n) add(mainId(l.recordedBy,"network"), networkNetOf(l), "تحصيل قطعة قديمة — شبكة"+(l.networkReceiptNo?` ${l.networkReceiptNo}`:""), l.date);
  });
  (state.openingDebtPayments||[]).forEach(p=> pay(p, `تحصيل دين سابق — مستفيد ${p.customerCode}`, p.date));
  (state.repairs||[]).forEach(r=>{
    (r.payments||[]).forEach(p=> pay(p, `دفعة صيانة ص-${r.number}`, p.date));
    (r.refunds||[]).forEach(f=>{
      if(f.cash) add(mainId(f.owner,"cash"), -f.cash, `استرداد صيانة ملغاة ص-${r.number}`+vno(f,"صرف"), f.date, "refund");
      if(f.network) add(mainId(f.owner,"network"), -(f.network - (f.bankFee!==undefined ? f.bankFee : f.network*fee/100)), `استرداد صيانة ملغاة ص-${r.number}`+vno(f,"صرف"), f.date, "refund");
    });
  });
  state.vouchers.forEach(v=> add(v.boxId, v.type==="receipt" ? v.amount : -v.amount, `سند ${v.type==="receipt"?"قبض":"صرف"} ${v.voucherNo}${v.party?" — "+v.party:""}`, v.date, "voucher"));
  state.expenses.forEach(e=>{ const cat = state.expenseCategories.find(c=>c.id===e.categoryId); add(e.sourceBoxId, -e.amount, `مصروف${cat?" — "+cat.label:""}${e.subItemLabel?" — "+e.subItemLabel:""}`+vno(e,"صرف"), e.date, "expense"); });
  state.invoiceReturns.forEach(r=>{ if(r.refundAmount) add(r.boxId, -r.refundAmount, `استرداد مرتجع فاتورة ${r.invoiceNumber}`+vno(r,"صرف"), r.date, "refund"); });
  (state.salesReturns||[]).forEach(r=> add(r.boxId, -r.refundAmount, `استرداد مرتجع مبيعات ${r.saleInvoiceNumber}`+vno(r,"صرف"), r.date, "refund"));
  state.purchases.forEach(p=>{ if(p.payStatus==="paid") add(p.sourceBoxId, -p.total, `فاتورة شراء ${p.invoiceNo}`+vno(p,"صرف"), p.date, "purchase"); });
  state.purchaseReturns.forEach(r=>{ if(r.payStatus==="paid") add(r.boxId, r.value, "مرتجع مشتريات", r.date, "purchase"); });
  state.suppliers.forEach(s=> (s.payments||[]).forEach(sp=> add(sp.boxId, -sp.amount, `تسديد ${(s.kind||"مورد")==="مورد"?"مورد ":""}${s.name}`+vno(sp,"صرف"), sp.date, "supplier")));
  state.payrollLedger.forEach(e=>{ if(e.type==="payment"||e.type==="advance") add(e.boxId, -e.amount, `${e.type==="advance"?"سلفة":"راتب"} ${e.username}`+vno(e,"صرف"), e.date, "payroll"); });
  state.transferRequests.forEach(t=>{
    add(t.fromBoxId, -t.amount, `تحويل مرسل إلى ${t.toOwner||""}`, t.createdAt, "transfer");
    if(t.status==="accepted") add(mainId(t.toOwner, transferBoxType(t)), t.amount, `تحويل مستلم من ${t.fromOwner||""}`, t.resolvedAt, "transfer");
    if(t.status==="rejected") add(t.fromBoxId, t.amount, "تحويل مرفوض راجع", t.resolvedAt, "transfer");
  });
  (state.boxTransfers||[]).forEach(t=>{ add(t.fromBoxId, -t.amount, "تحويل بين صناديقك", t.date, "internal"); add(t.toBoxId, t.amount, "تحويل بين صناديقك", t.date, "internal"); });
  return out;
}
const GARMENT_CUT_STAGES = ["قص","تفصيل","جاهز","تسليم","معلقة"];
function computeIntegrityCheck(){
  const exp = {}; state.cashBoxes.forEach(b=> exp[b.id]=0);
  const untraceable = [];
  collectBoxMovements().forEach(m=>{
    if(!m.boxId || exp[m.boxId]===undefined){ untraceable.push({why:m.label, amount:m.amount}); return; }
    exp[m.boxId] += m.amount;
  });
  const boxes = state.cashBoxes.map(b=>({name:`${b.owner} — ${b.name} (${typeLabel(b.type)})`, actual:b.balance, rebuilt:exp[b.id], diff:b.balance-exp[b.id]}));
  const suppliers = state.suppliers.map(s=>{
    let e = 0;
    state.purchases.forEach(p=>{ if(p.supplierId===s.id && p.payStatus==="deferred") e += p.total; });
    state.purchaseReturns.forEach(r=>{ if(r.supplierId===s.id && r.payStatus==="deferred") e -= r.value; });
    (s.openingDebts||[]).forEach(d=> e += d.amount);
    (s.writeOffs||[]).forEach(w=> e -= w.amount);
    (s.payments||[]).forEach(sp=> e -= sp.amount);
    return {name:s.name, actual:s.balance, rebuilt:e, diff:s.balance-e};
  });
  const st = {}, rs = {};
  state.itemCards.forEach(c=>{ st[c.id]=0; rs[c.id]=0; });
  const bump = (m,id,q)=>{ if(m[id]!==undefined) m[id]+=q; };
  state.purchases.forEach(p=> bump(st, p.itemCardId, p.quantity));
  state.purchaseReturns.forEach(r=> bump(st, r.itemCardId, -r.quantity));
  state.salesInvoices.forEach(s=>{ s.items.forEach(it=> bump(st, it.itemCardId, -it.qty)); (s.freeGifts||[]).forEach(f=> bump(st, f.itemCardId, -f.qty)); });
  (state.salesReturns||[]).forEach(r=> r.lines.forEach(l=> bump(st, l.itemCardId, l.qty)));
  (state.stockWriteOffs||[]).forEach(w=> bump(st, w.itemCardId, -w.qty));
  state.invoices.forEach(inv=>{
    (inv.freeGifts||[]).forEach(f=> bump(st, f.itemCardId, -f.qty));
    inv.garments.forEach(g=>{
      if(g.itemCardId && (g.stockApplied==="consumed" || (g.status==="ملغي" && g.cutDate && !g.stockApplied))) bump(st, g.itemCardId, -(g.qtyUsed||0));
      if(g.itemCardId && g.stockApplied==="reserved") bump(rs, g.itemCardId, g.qtyUsed||0);
      if(g.addonsStockApplied) garmentAddonsInfo(g).filter(a=>a.kind==="physical").forEach(a=> bump(st, a.itemCardId, -(a.qtyPerGarment||1)));
    });
  });
  const stock = state.itemCards.map(c=>({name:c.name, actual:c.stockQty||0, rebuilt:st[c.id], diff:(c.stockQty||0)-st[c.id], reserved:c.reservedQty||0, reservedRebuilt:rs[c.id], reservedDiff:(c.reservedQty||0)-rs[c.id], available:cardAvailableQty(c)}));
  const seenPay = {}, dupPayroll = [];
  state.payrollLedger.filter(e=>e.type==="entitlement").forEach(e=>{ const k=e.username+" — "+e.monthLabel; if(seenPay[k]) dupPayroll.push(k); seenPay[k]=1; });
  const seenNum = {}, dupNumbers = [];
  state.invoices.forEach(i=>{ if(seenNum[i.number]) dupNumbers.push(i.number); seenNum[i.number]=1; });
  const twins = [];
  state.invoices.forEach((a,ai)=> state.invoices.slice(ai+1).forEach(b=>{
    // several family members share one mobile (a father and his sons, each with his own invoice the same
    // day at the same price) — that is not a duplicate, so the customer's name must match as well
    if(a.customerMobile && a.customerMobile===b.customerMobile && a.date===b.date &&
       String(a.customerName||"").trim()===String(b.customerName||"").trim() &&
       a.garments.map(g=>g.price||0).sort().join()===b.garments.map(g=>g.price||0).sort().join()) twins.push(`${a.number} و ${b.number}`);
  }));
  const deliveredUnpaid = [];
  state.invoices.forEach(inv=> inv.garments.forEach((g,i)=>{
    if(g.status==="تسليم" && !g.creditDelivered && garmentRemaining(g, inv) > 0.5) deliveredUnpaid.push(`فاتورة ${inv.number} ثوب ${i+1}: ${garmentRemaining(g, inv).toFixed(0)} ﷼`);
  }));
  const pendingTransfers = state.transferRequests.filter(t=>t.status==="pending");
  const pendingRequests = state.mailRequests.filter(r=>r.status==="pending");
  const negativeBoxes = state.cashBoxes.filter(b=>boxTotal(b) < -0.01);
  const negativeStock = state.itemCards.filter(c=>cardAvailableQty(c) < -0.001);
  return {boxes, suppliers, stock, untraceable, dupPayroll, dupNumbers, twins, deliveredUnpaid, pendingTransfers, pendingRequests, negativeBoxes, negativeStock,
    openingAdjustments:(state.openingBalanceAdjustments||[]).length};
}
// «تصحيح المحجوز»: a thobe that already went past cutting while its fabric was still only reserved has its fabric
// consumed now (available stays the same — the fabric just moves from "reserved" to "used"), then every card's
// reserve is rebuilt from the thobes still waiting to be cut, so reserves left behind by older versions are released
async function fixReservedStock(){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("تصحيح المحجوز للمدير فقط"); return; }
  const stuck = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.itemCardId && g.stockApplied==="reserved" && GARMENT_CUT_STAGES.includes(g.status) && findItemCard(g.itemCardId)) stuck.push(g);
  }));
  const preview = JSON.parse(JSON.stringify(state.itemCards.map(c=>({id:c.id, name:c.name, code:c.code, reservedQty:c.reservedQty||0}))));
  const rs = {}; preview.forEach(c=> rs[c.id]=0);
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.itemCardId && g.stockApplied==="reserved" && !GARMENT_CUT_STAGES.includes(g.status) && rs[g.itemCardId]!==undefined) rs[g.itemCardId] += g.qtyUsed||0;
  }));
  const changes = preview.filter(c=> Math.abs(c.reservedQty - rs[c.id]) > 0.001)
    .map(c=>({id:c.id, line:`${c.name}${c.code?` (كود #${c.code})`:""}: من ${+c.reservedQty.toFixed(3)} إلى ${+rs[c.id].toFixed(3)}`}));
  if(!changes.length && !stuck.length){ showToast("المحجوز مطابق للفواتير — ما فيه شي يتصحح"); return; }
  const msg = `تصحيح المحجوز:\n${changes.map(c=>"- "+c.line).join("\n")||"- (أرقام المحجوز ما تتغير)"}`
    + (stuck.length ? `\n\n${stuck.length} ثوب تعدى القص وقماشه لسا محجوز — ينصرف قماشه من المخزون (المتاح ما يتغير).` : "")
    + `\n\nأدخل كلمة مرورك للتأكيد.`;
  if(!await confirmWithPassword(msg)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  stuck.forEach(g=>{ if(g.stockApplied==="reserved") consumeFabricForGarment(g, g.qtyUsed||0); });
  const fresh = {}; state.itemCards.forEach(c=> fresh[c.id]=0);
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{ if(g.itemCardId && g.stockApplied==="reserved" && fresh[g.itemCardId]!==undefined) fresh[g.itemCardId] += g.qtyUsed||0; }));
  state.itemCards.forEach(c=>{ c.reservedQty = +fresh[c.id].toFixed(3); });
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("reserved_fixed", {items: changes.map(c=>c.line), consumed: stuck.length});
  showToast("تم تصحيح المحجوز");
  renderIntegrityCheck();
}
function renderIntegrityCheck(){
  const el = $("integrityCheckView");
  if(!el) return;
  const r = computeIntegrityCheck();
  const ok = v=> Math.abs(v) < 0.01;
  const mark = good=> good ? `<span style="color:var(--profit);font-weight:800;">✓</span>` : `<span style="color:var(--loss);font-weight:800;">✗</span>`;
  const table = (head, rows)=> `<div class="table-wrap"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")||`<tr><td colspan="${head.length}">—</td></tr>`}</tbody></table></div>`;
  const list = (title, items, goodText, reviewOnly)=> `<p style="margin:10px 0 4px;font-weight:700;">${items.length && reviewOnly ? `<span style="color:var(--gold);font-weight:800;">⚠</span>` : mark(!items.length)} ${title}</p>` + (items.length ? `<p class="sub" style="margin:0;">${items.map(esc).join("<br>")}</p>` : `<p class="sub" style="margin:0;">${goodText}</p>`);
  const badBoxes = r.boxes.filter(b=>!ok(b.diff)).length, badSup = r.suppliers.filter(s=>!ok(s.diff)).length, badStock = r.stock.filter(s=>!ok(s.diff)||!ok(s.reservedDiff)).length;
  const issues = badBoxes + badSup + badStock + r.dupPayroll.length + r.dupNumbers.length + r.negativeBoxes.length + r.negativeStock.length;
  let html = `<div class="remaining-box" style="border-color:${issues?"var(--loss)":"var(--profit)"};"><span><b>${issues ? `يوجد ${issues} ملاحظة تحتاج مراجعة` : "كل الأرصدة مطابقة للحركات المسجّلة"}</b></span><span class="amt">${todayStr()}</span></div>`;
  html += `<h4 style="margin:14px 0 6px;">1) الصناديق — الرصيد الفعلي مقابل المعاد بناؤه من الحركات</h4>` +
    table(["","الصندوق","الفعلي","من الحركات","الفرق"], r.boxes.map(b=>`<tr><td>${mark(ok(b.diff))}</td><td>${esc(b.name)}</td><td>${fmtSar(b.actual)}</td><td>${fmtSar(b.rebuilt)}</td><td style="color:${ok(b.diff)?"inherit":"var(--loss)"};">${fmtSar(b.diff)}</td></tr>`));
  if(r.untraceable.length){
    const total = r.untraceable.reduce((a,u)=>a+u.amount,0);
    html += `<p class="sub" style="margin:6px 0;">ℹ حركات قديمة بدون صندوق محدد (سُجّلت قبل تحديث التتبع — تفسّر جزءاً من أي فرق أعلاه): ${r.untraceable.length} حركة بصافي ${fmtSar(total)} ﷼.</p>`;
  }
  html += `<h4 style="margin:14px 0 6px;">2) مستحقات الموردين</h4>` +
    table(["","المورد","الفعلي","من الحركات","الفرق"], r.suppliers.map(s=>`<tr><td>${mark(ok(s.diff))}</td><td>${esc(s.name)}</td><td>${fmtSar(s.actual)}</td><td>${fmtSar(s.rebuilt)}</td><td>${fmtSar(s.diff)}</td></tr>`));
  html += `<h4 style="margin:14px 0 6px;">3) المخزون — الرصيد والمحجوز مقابل الحركات</h4>` +
    table(["","الصنف","الرصيد","من الحركات","المحجوز","المحجوز من الفواتير","المتاح"], r.stock.map(s=>`<tr><td>${mark(ok(s.diff)&&ok(s.reservedDiff))}</td><td>${esc(s.name)}</td><td>${fmtSar(s.actual)}</td><td>${fmtSar(s.rebuilt)}</td><td>${fmtSar(s.reserved)}</td><td>${fmtSar(s.reservedRebuilt)}</td><td>${fmtSar(s.available)}</td></tr>`));
  if(r.stock.some(s=>!ok(s.reservedDiff)) && currentUser && currentUser.role==="مدير")
    html += `<p class="sub" style="margin:6px 0;">المحجوز المسجّل لبعض الأصناف ما يطابق الثياب اللي لسا تنتظر القص. <button class="btn btn-ghost btn-sm" onclick="fixReservedStock()">تصحيح المحجوز</button></p>`;
  html += list("أرصدة صناديق بالسالب", r.negativeBoxes.map(b=>`${b.owner} — ${b.name}: ${fmtSar(boxTotal(b))} ﷼`), "ما فيه صندوق بالسالب");
  html += list("أصناف رصيدها المتاح بالسالب", r.negativeStock.map(c=>`${c.name}: ${fmtSar(cardAvailableQty(c))}`), "ما فيه صنف بالسالب");
  html += list("استحقاق راتب مكرر لنفس الموظف ونفس الشهر", r.dupPayroll, "ما فيه تكرار");
  html += list("أرقام فواتير مكررة", r.dupNumbers, "ما فيه تكرار");
  html += `<h4 style="margin:14px 0 6px;">للمراجعة (ليست بالضرورة أخطاء)</h4>`;
  html += list("فواتير محتملة الازدواجية (نفس الاسم ونفس الجوال ونفس اليوم ونفس الأسعار)", r.twins, "ما فيه", true);
  html += list("ثياب مسلّمة وعليها مبلغ غير مسدد بدون تسجيلها كتسليم بدين", r.deliveredUnpaid, "ما فيه", true);
  html += list("مبالغ قيد التحويل (خصمت من المرسل ولم يستلمها أحد بعد)", r.pendingTransfers.map(t=>`${t.fromOwner} ← ${t.toOwner}: ${fmtSar(t.amount)} ﷼ منذ ${t.createdAt}`), "ما فيه", true);
  html += list("طلبات بريد معلقة بانتظار قرار", r.pendingRequests.map(q=>`طلب #${q.seq} (${q.type==="advance"?"سلفة":q.type==="leave"?"إجازة":"مرتجع خلل"})${q.amount?` — ${fmtSar(q.amount)} ﷼`:""}`), "ما فيه", true);
  html += `<p class="sub" style="margin-top:10px;">تعديلات يدوية مسجلة على أرصدة أول المدة للأصناف: ${r.openingAdjustments} (تفاصيلها بسجل التدقيق أدناه).</p>`;
  el.innerHTML = html;
}
function renderTopExpensesReport(){
  const el = $("topExpensesView");
  if(!el) return;
  const mInp = $("topExpensesMonth");
  if(mInp && !mInp.value) mInp.value = state.settings.currentMonth;
  const monthLabel = (mInp && mInp.value) || state.settings.currentMonth;
  const monthExpenses = state.expenses.filter(e=>(e.date||"").slice(0,7)===monthLabel);
  if(!monthExpenses.length){ el.innerHTML = `<p class="sub">ما فيه مصاريف مسجّلة في ${monthDisplay(monthLabel)}.</p>`; return; }
  const byCategory = {};
  monthExpenses.forEach(e=>{
    const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
    const key = cat ? cat.id : "__none__";
    const label = cat ? cat.label : "بدون تصنيف";
    if(!byCategory[key]) byCategory[key] = {label, total:0};
    byCategory[key].total += (e.amount||0);
  });
  const rows = Object.values(byCategory).sort((a,b)=>b.total-a.total);
  const grandTotal = rows.reduce((a,r)=>a+r.total,0);
  el.innerHTML = `<p style="font-weight:700;font-size:16px;margin-bottom:12px;">إجمالي المصاريف (${monthDisplay(monthLabel)}): ${grandTotal.toFixed(0)} ﷼</p>` +
    rows.map(r=>{
      const pct = grandTotal>0 ? (r.total/grandTotal*100) : 0;
      return `<div class="garment-card" style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-weight:700;"><span>${esc(r.label)}</span><span>${r.total.toFixed(0)} ﷼ (${pct.toFixed(1)}%)</span></div>
        <div style="background:var(--surface2);border-radius:6px;height:8px;margin-top:6px;overflow:hidden;"><div style="background:var(--gold-soft);height:100%;width:${pct.toFixed(1)}%;"></div></div>
      </div>`;
    }).join("") + `<button class="btn btn-ghost btn-sm" id="printTopExpensesBtn" style="margin-top:6px;">طباعة</button>`;
  const printable = `<h2>أعلى المصاريف — ${monthDisplay(monthLabel)}</h2><table><thead><tr><th>التصنيف</th><th>المبلغ</th><th>النسبة</th></tr></thead><tbody>` +
    rows.map(r=>`<tr><td>${esc(r.label)}</td><td>${fmtSar(r.total)} ﷼</td><td>${(grandTotal>0?r.total/grandTotal*100:0).toFixed(1)}%</td></tr>`).join("") +
    `</tbody><tfoot><tr style="font-weight:700;"><td>الإجمالي</td><td>${fmtSar(grandTotal)} ﷼</td><td>100%</td></tr></tfoot></table>`;
  $("printTopExpensesBtn").addEventListener("click", ()=> printHtml(printable));
}
// every card payment's bank fee, by the day it was taken — an expense («عمولة الشبكة») of that month
function allCardPayments(){
  const out = [];
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=>{ if(p.network) out.push(p); }));
  state.salesInvoices.forEach(s=>{ if(s.payment && s.payment.network) out.push({...s.payment, date: s.payment.date||s.date, recordedBy: s.payment.recordedBy||s.recordedBy}); });
  (state.openingDebtPayments||[]).forEach(p=>{ if(p.network) out.push(p); });
  (state.repairs||[]).forEach(r=> (r.payments||[]).forEach(p=>{ if(p.network) out.push(p); }));
  (state.legacyPayments||[]).forEach(l=>{ if(legacyNetworkOf(l)) out.push(l); });
  return out;
}
function networkFeesForMonth(monthLabel){
  return allCardPayments().filter(p=>(p.date||"").slice(0,7)===monthLabel).reduce((a,p)=>a+networkFeeOf(p),0);
}
function computeMonthlyFinancials(monthLabel, opts={}){
  let revenue=0, cost=0, garmentsCut=0;
  const profitReasons=[]; let cancelReversalOld=0;
  state.invoices.forEach(inv=>{
    inv.garments.forEach(g=>{
      if(g.status==="ملغي"){
        // clean reversal if never cut; permanent fabric+fixed-share loss if it WAS cut before cancellation
        if(g.cutDate && g.cutDate.slice(0,7)===monthLabel) cost += garmentFabricCost(g) + currentFixedShare(0, monthLabel);
        if(g.cancelledDate && g.cancelledDate.slice(0,7)===monthLabel && cancelledDepositRefunded(g)){
          // revenue that had been recognized in EARLIER months is reversed as a return/loss THIS month
          // (a cancelled garment is skipped entirely in its own and later months, so anything dated
          // from this month on was never counted and must not be taken off again)
          const alreadyRecognized = (inv.payments||[]).filter(p=>(p.date||"").slice(0,7) < monthLabel)
            .reduce((a,p)=>a+((p.cash||0)+(p.network||0))*garmentShareAtCancellation(g, inv), 0);
          revenue -= netCollected(alreadyRecognized);
          if(alreadyRecognized){
            profitReasons.push({amount:netCollected(alreadyRecognized), text:`ترجيع عربون فاتورة رقم ${inv.number}`});
            if(inv.originMonth!==monthLabel) cancelReversalOld += netCollected(alreadyRecognized);
          }
        }
        return;
      }
      revenue += netCollected(garmentCollectedForMonth(g, inv, monthLabel));
      cost += garmentCostForMonth(g, inv, monthLabel);
      if(g.cutDate && g.cutDate.slice(0,7)===monthLabel) garmentsCut++;
    });
  });
  // tailoring-offer gifts leave stock the day the invoice is issued — their cost lands in that month
  const giftsCost = state.invoices.filter(inv=>(inv.date||"").slice(0,7)===monthLabel).reduce((a,inv)=>a+freeGiftsCost(inv),0);
  // external repairs: price and the tailor's wage, in the month each one is delivered
  const repairs = typeof repairsFinancialsForMonth==="function" ? repairsFinancialsForMonth(monthLabel) : {revenue:0, cost:0, count:0};
  revenue += repairs.revenue; cost += repairs.cost;
  const operationalLosses = totalOperationalLossesForMonth(monthLabel);
  const generalExpenses = generalExpensesForMonth(monthLabel);
  const networkFees = networkFeesForMonth(monthLabel);
  cost += operationalLosses + generalExpenses + giftsCost + networkFees;
  const rawFixed = totalFixed();
  const salesProfit = totalSalesProfitForMonth(monthLabel);
  // fixed costs normally ride on the garments cut this month; with none cut they still have to be
  // paid — charge them (net of ready-made sales profit) as a lump instead of letting them vanish
  if(garmentsCutInMonth(monthLabel)===0) cost += Math.max(0, rawFixed - salesProfit);
  const excessSalesProfit = Math.max(0, salesProfit - rawFixed); // ready-made sales profit beyond what's needed to fully cover fixed costs adds straight to net profit
  cost -= excessSalesProfit;
  // dashboard only: the open current month shows fixed costs pro rata to the days gone so far (an estimate);
  // closing always uses the full month
  // the ready-made sales profit is real money, so it is not prorated: only the fixed costs are
  let estimate = false, estimateFactor = 1;
  if(opts && opts.estimateToday && monthLabel===todayStr().slice(0,7) && !isMonthClosed(monthLabel)){
    const [yy,mm] = monthLabel.split("-").map(Number); const dim = new Date(yy,mm,0).getDate();
    const elapsed = Math.min(dim, serverDate().getDate());
    estimateFactor = elapsed/dim;
    cost += Math.max(0, rawFixed*estimateFactor - salesProfit) - Math.max(0, rawFixed - salesProfit);
    estimate = true;
  }
  // returns are taken from the month they are recorded in (refund money leaves that month)
  const returnsThisMonth = (state.invoiceReturns||[]).filter(r=>(r.date||"").slice(0,7)===monthLabel);
  returnsThisMonth.forEach(r=>{
    revenue -= netCollected(r.refundAmount||0);
    if(r.refundAmount) profitReasons.push({amount:netCollected(r.refundAmount), text:`مرتجع فاتورة رقم ${r.invoiceNumber||""}`});
  });
  // invoiced basis: this month's invoices at their totals, minus discounts, minus their returns recorded this month
  let invoicedRevenue = 0;
  state.invoices.filter(i=>i.originMonth===monthLabel).forEach(inv=>{
    invoicedRevenue += netInvoiced(invoiceSaleTotal(inv) - invoiceDiscountTotal(inv));
  });
  returnsThisMonth.forEach(r=>{
    const inv = state.invoices.find(i=>i.id===r.invoiceId);
    if(inv && inv.originMonth===monthLabel) invoicedRevenue -= netCollected(r.refundAmount||0);
  });
  const profit = revenue - cost;
  const profitInvoiced = invoicedRevenue - cost;
  // check: the gap between the two profits = what is still owed on this month's invoices,
  // minus what was collected from older invoices this month, plus refunds of older invoices this month
  // both sides on the same basis: invoice total (after discounts) minus what was collected on it, each net of VAT
  const remainingThisMonth = state.invoices.filter(i=>i.originMonth===monthLabel).reduce((a,inv)=>
    a + netInvoiced(invoiceSaleTotal(inv) - invoiceDiscountTotal(inv)) - netCollected(invoicePaid(inv)), 0);
  const collectedFromOlder = state.invoices.filter(i=>i.originMonth!==monthLabel).reduce((a,inv)=>
    a + (inv.payments||[]).filter(p=>(p.date||"").slice(0,7)===monthLabel).reduce((s,p)=>s+netCollected((p.cash||0)+(p.network||0)),0), 0);
  const refundsOfOlder = returnsThisMonth.filter(r=>{ const inv=state.invoices.find(i=>i.id===r.invoiceId); return inv && inv.originMonth!==monthLabel; })
    .reduce((a,r)=>a+netCollected(r.refundAmount||0),0);
  const profitGapExpected = remainingThisMonth - collectedFromOlder + refundsOfOlder + cancelReversalOld;
  const profitGapActual = profitInvoiced - profit; // invoiced is the larger one: the gap is what is still owed
  return {estimate, estimateFactor, revenue, invoicedRevenue, cost, profit, profitInvoiced, profitReasons, profitGapExpected, profitGapActual, profitCheckOk: Math.abs(profitGapActual-profitGapExpected)<1,
    garmentsCut, generalExpenses, operationalLosses, giftsCost, networkFees, salesProfit, excessSalesProfit, repairsRevenue:repairs.revenue, repairsCount:repairs.count};
}
function totalPendingCustody(){
  let total = 0;
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.status!=="جديد") return;
    total += garmentPendingCustody(g, inv);
  }));
  return total;
}
function invoiceRecognizedRevenueToDate(inv){
  return inv.garments.reduce((a,g)=>{
    if(g.status==="ملغي") return a;
    return a + garmentRevenueEvents(g, inv).reduce((s,e)=>s+e.amount,0);
  },0);
}
function invoiceRecognizedCostToDate(inv){
  return inv.garments.reduce((a,g)=>{
    if(g.status==="ملغي" && !g.cutDate) return a; // clean reversal, nothing recognized
    let c=0;
    if(g.cutDate) c += garmentFabricCost(g) + currentFixedShare(0, g.cutDate.slice(0,7));
    if(g.tailorCompletedDate) c += tailorWageFor(g) + (state.settings.padding||0) + (g.hasEmbroidery?(state.settings.embroideryWage||0):0) + garmentAddonsCost(g);
    return a+c;
  },0);
}
// ---------------- invoice-list profit column: direct-cost-only, full cost recognized immediately at cutting, no fixed-share ----------------
function garmentDirectCostOnly(g){
  return garmentFabricCost(g) + tailorWageFor(g) + (state.settings.padding||0) + (g.hasEmbroidery?(state.settings.embroideryWage||0):0) + garmentAddonsCost(g);
}
function invoiceProfitColumnData(inv){
  const activeGarments = inv.garments.filter(g=>g.status!=="ملغي");
  if(!activeGarments.length) return null;
  const cutGarments = activeGarments.filter(g=>g.cutDate);
  // what it comes to once everything is delivered: the price after discounts less the full direct cost
  const expected = activeGarments.reduce((a,g)=>a+garmentSalePrice(g),0) - invoiceDiscountTotal(inv)
    - activeGarments.reduce((a,g)=>a+garmentDirectCostOnly(g),0) - freeGiftsCost(inv);
  // before cutting the deposit is still a trust — no profit yet, only what it is expected to be
  if(!cutGarments.length) return {mode:"none", value:null, expected};
  const totalDirectCost = cutGarments.reduce((a,g)=>a+garmentDirectCostOnly(g),0) + freeGiftsCost(inv);
  const allDelivered = activeGarments.every(g=>g.status==="تسليم");
  if(allDelivered){
    // what the customer actually pays: the price less the invoice's discounts (it took the full price)
    const totalPrice = activeGarments.reduce((a,g)=>a+garmentSalePrice(g),0) - invoiceDiscountTotal(inv);
    return {mode:"expected", value: totalPrice - totalDirectCost};
  }
  const recognizedRevenue = invoiceRecognizedRevenueToDate(inv);
  return {mode:"actual", value: recognizedRevenue - totalDirectCost, expected};
}
function OVERDUE_READY_DAYS(){ return 7; }
function totalReadyGarmentsCount(){
  let n = 0;
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{ if(g.status==="جاهز") n++; }));
  return n;
}
function overdueReadyGarments(){
  const today = serverDate();
  const rows = [];
  state.invoices.forEach(inv=>{
    inv.garments.forEach((g,idx)=>{
      if(g.status!=="جاهز" || !g.readyDate) return;
      const deadline = new Date(g.readyDate); deadline.setDate(deadline.getDate()+OVERDUE_READY_DAYS());
      if(today < deadline) return;
      const daysOverdue = Math.floor((today - deadline) / (1000*60*60*24));
      rows.push({inv, g, idx, deadline, daysOverdue, remaining: garmentRemaining(g, inv)});
    });
  });
  return rows.sort((a,b)=> b.daysOverdue - a.daysOverdue);
}
let sensitiveUnlocked = false;
function renderSensitiveGate(){
  const gate = $("sensitivePinGate"), content = $("sensitiveContent");
  if(!gate || !content) return;
  const pin = state.settings.sensitivePin;
  if(!pin || sensitiveUnlocked){ gate.style.display="none"; content.style.display=""; renderSensitiveFinancials(); return; }
  gate.style.display=""; content.style.display="none";
}
function submitSensitivePin(){
  if($("sensitivePinInput").value === state.settings.sensitivePin){
    sensitiveUnlocked = true; $("sensitivePinInput").value="";
    renderSensitiveGate();
  } else {
    showToast("رقم سري غلط");
  }
}
function readyForSaleReport(){
  const today = todayStr().slice(0,7);
  const all = state.writtenOffLosses||[];
  const thisMonth = all.filter(w=>w.date.slice(0,7)===today);
  return { all, thisMonth, allTotal: all.reduce((a,w)=>a+w.amount,0), thisMonthTotal: thisMonth.reduce((a,w)=>a+w.amount,0) };
}
function computeIssuedInvoicesStats(monthLabel){
  // remaining = what customers still actually owe, invoice by invoice (discounts and returns included):
  // it was total − paid, so a returned invoice's payment (its total drops to 0) and every discount
  // made the month's remaining look smaller than the real debt
  let total=0, paid=0, remaining=0, discount=0;
  state.invoices.filter(i=>i.originMonth===monthLabel).forEach(inv=>{
    total += invoiceSaleTotal(inv);
    discount += invoiceDiscountTotal(inv);
    paid += invoicePaid(inv) - invoiceRefunded(inv);
    remaining += Math.max(0, invoiceRemaining(inv));
  });
  return {total, paid, remaining, discount};
}
// where a month's cost figure comes from, item by item — the same pieces computeMonthlyFinancials adds up
function monthlyCostBreakdown(monthLabel, opts={}){
  const m = monthLabel;
  const inM = d=> !!d && d.slice(0,7)===m;
  let fabric=0, fabricN=0, wages=0, wagesN=0, cancelledLoss=0;
  // the labour figure is the sum of four pieces; they are shown apart, the total stays the same
  let wTailor=0, wPadding=0, wEmbro=0, wAddons=0;
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.status==="ملغي"){ if(inM(g.cutDate)) cancelledLoss += garmentFabricCost(g); return; }
    if(inM(g.cutDate)){ fabric += garmentFabricCost(g); fabricN++; }
    if(inM(g.tailorCompletedDate)){
      const t = tailorWageFor(g), pad = (state.settings.padding||0), em = (g.hasEmbroidery?(state.settings.embroideryWage||0):0), ad = garmentAddonsCost(g);
      wTailor += t; wPadding += pad; wEmbro += em; wAddons += ad;
      wages += t + pad + em + ad; wagesN++;
    }
  }));
  const fin = computeMonthlyFinancials(m, opts);
  const fx = fin.estimate ? fin.estimateFactor : 1; // fixed lines pro rata while the month is open
  const fixedItems = (state.settings.fixedItems||[]).filter(i=>(parseFloat(i.amount)||0)>0).map(i=>({label:(i.label||i.name||"بند ثابت")+(fin.estimate?" — تقديري حتى اليوم":""), amount:(parseFloat(i.amount)||0)*fx}));
  const salaries = state.users.filter(u=>u.role!=="خياط" && (u.baseSalary||0)>0).map(u=>({label:`راتب ${u.username} (${u.role})`+(fin.estimate?" — تقديري حتى اليوم":""), amount:u.baseSalary*fx}));
  const repairs = typeof repairsFinancialsForMonth==="function" ? repairsFinancialsForMonth(m) : {cost:0, count:0};
  const lines = [
    ...fixedItems.map(x=>({...x, group:"ثابت"})),
    ...salaries.map(x=>({...x, group:"ثابت"})),
    {label:"ربح مبيعات الجاهز (دخل، يخفّض التكاليف الثابتة)", amount:-(fin.salesProfit||0), income:true},
    {label:`قماش الثياب اللي انقصّت هذا الشهر (${fabricN} ثوب)`, amount:fabric},
    {label:`أجور التفصيل (${wagesN} ثوب)`, amount:wTailor},
    {label:"الحشوة", amount:wPadding},
    {label:"التطريز", amount:wEmbro},
    {label:"الإضافات", amount:wAddons},
    {label:"قماش ثياب انقصّت وانلغت", amount:cancelledLoss},
    {label:"مصاريف عامة", amount:fin.generalExpenses||0},
    {label:"عمولة الشبكة", amount:fin.networkFees||0},
    {label:"خسائر تشغيلية (إتلاف / مرتجعات)", amount:fin.operationalLosses||0},
    {label:"هدايا العروض", amount:fin.giftsCost||0},
    {label:`تكلفة الصيانة الخارجية (${repairs.count||0})`, amount:repairs.cost||0},
  ].filter(x=>Math.abs(x.amount)>0.005);
  const sum = lines.reduce((a,x)=>a+x.amount,0);
  if(Math.abs(fin.cost-sum)>0.5) lines.push({label:"أخرى", amount:fin.cost-sum});
  return {lines, total:fin.cost};
}
function renderCostBreakdownCard(){
  const b = monthlyCostBreakdown(state.settings.currentMonth, {estimateToday:true});
  return `<div class="stat-card cost" style="grid-column:1/-1;"><div class="lbl">من وين جا إجمالي التكاليف (الشهر الحالي)</div>
    <table style="width:100%;margin-top:6px;font-size:13px;"><tbody>${b.lines.map(x=>`<tr><td>${esc(x.label)}${x.group==="ثابت"?` <span class="sub" style="font-size:11px;">— تكلفة ثابتة شهرية</span>`:""}</td><td style="text-align:left;white-space:nowrap;${x.income?'color:var(--profit);font-weight:700;':''}">${x.income?"+":""}${fmtSar(x.income?-x.amount:x.amount)} ﷼</td></tr>`).join("") || `<tr><td>ما فيه تكاليف</td><td></td></tr>`}</tbody>
    <tfoot><tr style="font-weight:700;"><td>الإجمالي</td><td style="text-align:left;white-space:nowrap;">${fmtSar(b.total)} ﷼</td></tr></tfoot></table>
    <p class="sub" style="margin:6px 0 0;font-size:11.5px;">التكاليف الثابتة (البنود الثابتة من الإعدادات + الراتب الأساسي لكل مستخدم غير خياط) تنحسب على الشهر كامل من أوله. الرواتب تتعدل من إعدادات المستخدمين، والبنود الثابتة من الإعدادات المالية.</p></div>`;
}
// what the shop owes, what it is owed, and the wages due — each on its own card
function shopBalancesSummary(){
  // owed TO the shop: delivered invoices still unpaid, thobes handed over on credit, and pre-system debts
  let customers = 0, credit = 0, inProgress = 0;
  state.invoices.forEach(inv=>{
    const active = inv.garments.filter(g=>g.status!=="ملغي"); if(!active.length) return;
    const rem = Math.max(0, invoiceRemaining(inv));
    if(active.every(g=>g.status==="تسليم")) customers += rem;
    else {
      const c = inv.garments.reduce((a,g)=> a + (g.creditDelivered && g.status!=="ملغي" ? creditGarmentOwed(g, inv) : 0), 0);
      credit += c; inProgress += Math.max(0, rem - c);
    }
  });
  const opening = totalOpeningDebtRemaining();
  // owed BY the shop: suppliers (deferred purchases) and other creditors (pre-system debts)
  let suppliers = 0, creditors = 0;
  state.suppliers.forEach(sp=>{ if((sp.balance||0)>0.01){ if((sp.kind||"مورد")==="مورد") suppliers += sp.balance; else creditors += sp.balance; } });
  // wages: what's recorded as owed to staff (closed months), and the open month's live entitlement
  let wagesDue = 0, wagesAdvanced = 0;
  state.users.forEach(u=>{ const b = employeeBalance(u.username); if(b>0.01) wagesDue += b; else if(b<-0.01) wagesAdvanced += -b; });
  const cur = state.settings.currentMonth;
  const wagesThisMonth = state.users.reduce((a,u)=> a + computeEmployeeEntitlement(u, cur).total, 0);
  return {customers, credit, opening, owedToShop: customers+credit+opening, inProgress, suppliers, creditors, owedByShop: suppliers+creditors, wagesDue, wagesAdvanced, wagesThisMonth};
}
function renderSensitiveBalanceCards(){
  const b = shopBalancesSummary();
  const sewn = sewnCountText(state.settings.currentMonth);
  const line = (k,v)=> `<div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-top:3px;"><span>${k}</span><span>${fmtSar(v)} ﷼</span></div>`;
  const click = k=> ` style="cursor:pointer;" onclick="showSensitiveDetail('${k}')" title="اضغط عشان تشوف من وين جا الرقم"`;
  const hint = `<div style="font-size:10.5px;color:var(--gold-soft);margin-top:6px;">اضغط للتفاصيل ↓</div>`;
  return `
    <div class="stat-card cost"${click("owedByShop")}><div class="lbl">الديون اللي على المحل</div><div class="val">${fmtSar(b.owedByShop)} ﷼</div>
      ${line("للموردين", b.suppliers)}${line("للدائنين", b.creditors)}${hint}</div>
    <div class="stat-card sales"${click("owedToShop")}><div class="lbl">الديون اللي للمحل (على المستفيدين)</div><div class="val">${fmtSar(b.owedToShop)} ﷼</div>
      ${line("مسلّم وما تسدد — داخل", b.customers+b.credit)}${line("ديون سابقة — داخل", b.opening)}${line("تحت التفصيل — مو داخل", b.inProgress)}
      <div style="font-size:11px;color:var(--muted);margin-top:4px;">داخلة: المسلّم وما تسدد + الديون السابقة. مو داخلة: تحت التفصيل. الفرق عن بطاقة المستحق: ${fmtSar(b.opening-b.inProgress)} ﷼</div>${hint}</div>
    <div class="stat-card" style="border-color:var(--gold-soft);cursor:pointer;" onclick="showSensitiveDetail('wages')" title="اضغط عشان تشوف من وين جا الرقم"><div class="lbl">الأجور المستحقة للموظفين</div><div class="val" style="color:var(--gold-soft);">${fmtSar(b.wagesDue)} ﷼</div>
      ${line("من أشهر مقفلة", b.wagesDue)}${line(`متوقعة لـ${monthDisplay(state.settings.currentMonth)}`, b.wagesThisMonth)}
      ${b.wagesAdvanced>0.01?line("سلف زيادة (على الموظفين)", b.wagesAdvanced):""}${hint}</div>
    <div class="stat-card count"><div class="lbl">ثياب تم تفصيلها (الشهر الحالي)</div><div class="val">${sewn.total} ثوب</div>
      ${sewn.detail?`<div style="font-size:12px;color:var(--muted);margin-top:3px;">${esc(sewn.detail)}</div>`:""}</div>`;
}
// the names and amounts behind a balance card, shown under the cards (press the same card again to close)
let sensitiveDetailOpen = "";
function showSensitiveDetail(kind){
  const el = $("sensitiveDetailView"); if(!el) return;
  if(sensitiveDetailOpen===kind){ sensitiveDetailOpen = ""; el.innerHTML = ""; return; }
  sensitiveDetailOpen = kind;
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const table = (title, head, rows, total)=> `<h3 style="margin:12px 0 6px;font-size:13px;">${title} (${rows.length})</h3>` + (rows.length
    ? `<table><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${total!==undefined?`<tfoot><tr style="font-weight:800;"><td colspan="${head.length-1}">الإجمالي</td><td>${sar(total)}</td></tr></tfoot>`:""}</table>`
    : `<p class="sub">لا يوجد</p>`);
  let title = "", html = "";
  if(kind==="owedByShop"){
    title = "الديون اللي على المحل — من وين جا الرقم";
    html = `<p class="sub">لو فيه دين مكرر أو مدخل بالغلط: صفحة «الموردين والدائنين» ← بطاقة الاسم ← «قيود الدين السابق» ← حذف القيد، أو «إتلاف دين» للمتبقي.</p>`;
    const list = state.suppliers.filter(sp=>(sp.balance||0)>0.01).sort((a,b)=>b.balance-a.balance);
    const rowOf = sp=>{ const opening = supplierOpeningDebt(sp), paid = (sp.payments||[]).reduce((a,x)=>a+x.amount,0);
      const deferred = state.purchases.filter(x=>x.supplierId===sp.id && x.payStatus==="deferred").reduce((a,x)=>a+(x.total||0),0);
      return `<tr><td>${esc(sp.name)}</td><td>${esc(sp.kind||"مورد")}</td><td>${sar(deferred)}</td><td>${sar(opening)}</td><td>${sar(paid)}</td><td>${sar(supplierWrittenOff(sp))}</td><td><b>${sar(sp.balance)}</b></td></tr>`; };
    const sup = list.filter(sp=>(sp.kind||"مورد")==="مورد"), cred = list.filter(sp=>(sp.kind||"مورد")!=="مورد");
    const head = ["الاسم","النوع","مشتريات آجلة","دين سابق","المسدّد","متلف","المتبقي له على المحل"];
    html += table("للموردين", head, sup.map(rowOf), sup.reduce((a,x)=>a+x.balance,0)) + table("للدائنين", head, cred.map(rowOf), cred.reduce((a,x)=>a+x.balance,0));
  } else if(kind==="owedToShop"){
    title = "الديون اللي للمحل — من وين جا الرقم";
    const delivered = [], credit = [], progress = [];
    state.invoices.forEach(inv=>{
      const active = inv.garments.filter(g=>g.status!=="ملغي"); if(!active.length) return;
      const rem = Math.max(0, invoiceRemaining(inv));
      if(active.every(g=>g.status==="تسليم")){ if(rem>0.01) delivered.push({inv, rem}); return; }
      let c = 0;
      inv.garments.forEach((g,i)=>{ if(g.creditDelivered && g.status!=="ملغي"){ const o = creditGarmentOwed(g, inv); if(o>0.01){ c += o; credit.push({inv, g, i, o}); } } });
      if(rem - c > 0.01) progress.push({inv, rem: rem - c});
    });
    const openings = state.customers.filter(c=>openingDebtRemaining(c)>0.01);
    html = table("فواتير مسلّمة وما تسددت", ["الفاتورة","المستفيد","الجوال","التاريخ","المتبقي"],
        delivered.sort((a,b)=>b.rem-a.rem).map(({inv,rem})=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(inv.customerMobile||"—")}</td><td>${inv.date}</td><td><b>${sar(rem)}</b></td></tr>`), delivered.reduce((a,x)=>a+x.rem,0))
      + table("ثياب مسلّمة بالآجل", ["الفاتورة","المستفيد","الثوب","تاريخ التسليم","المتبقي"],
        credit.map(({inv,g,i,o})=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${i+1} — ${esc(g.fabricType||"")}</td><td>${g.deliveredDate||"—"}</td><td><b>${sar(o)}</b></td></tr>`), credit.reduce((a,x)=>a+x.o,0))
      + table("ديون سابقة (قبل النظام)", ["المستفيد","الكود","الجوال","تاريخ التسجيل","المتبقي"],
        openings.map(c=>`<tr><td>${esc(customerDisplayName(c))}</td><td>${esc(c.code||"")}</td><td>${esc(c.mobile)}</td><td>${c.openingDebtDate||"—"}</td><td><b>${sar(openingDebtRemaining(c))}</b></td></tr>`), openings.reduce((a,c)=>a+openingDebtRemaining(c),0))
      + `<p class="sub" style="margin-top:10px;">مو داخلة في الرقم: ${progress.length} فاتورة لسا ما انسلّمت، باقيها ${sar(progress.reduce((a,x)=>a+x.rem,0))} — المستفيد ما استلم ثوبه بعد.</p>`;
  } else if(kind==="wages"){
    title = "الأجور المستحقة للموظفين — من وين جا الرقم";
    const cur = state.settings.currentMonth;
    const rows = state.users.map(u=>{
      const entries = state.payrollLedger.filter(e=>e.username===u.username);
      const entitled = entries.filter(e=>e.type==="entitlement"||e.type==="bonus").reduce((a,e)=>a+e.amount,0);
      const paid = entries.filter(e=>e.type==="payment"||e.type==="advance").reduce((a,e)=>a+e.amount,0);
      const ded = entries.filter(e=>e.type==="deduction").reduce((a,e)=>a+e.amount,0);
      return {u, entitled, paid, ded, bal: entitled-paid-ded, live: computeEmployeeEntitlement(u, cur).total};
    }).filter(r=> Math.abs(r.bal)>0.01 || r.live>0.01);
    html = `<table><thead><tr><th>الموظف</th><th>الدور</th><th>استحقاقات ومكافآت (أشهر مقفلة)</th><th>المصروف له (رواتب وسلف)</th><th>خصومات</th><th>الباقي له</th><th>متوقع لـ${monthDisplay(cur)}</th></tr></thead><tbody>${
      rows.map(r=>`<tr><td>${esc(r.u.username)}</td><td>${esc(r.u.role)}</td><td>${sar(r.entitled)}</td><td>${sar(r.paid)}</td><td>${sar(r.ded)}</td><td style="color:${r.bal<0?"var(--loss)":""};"><b>${sar(r.bal)}</b>${r.bal<0?" (سلفة زيادة)":""}</td><td>${sar(r.live)}</td></tr>`).join("") || `<tr><td colspan="7" style="text-align:center;">لا يوجد</td></tr>`
    }</tbody><tfoot><tr style="font-weight:800;"><td colspan="5">الإجمالي</td><td>${sar(rows.reduce((a,r)=>a+Math.max(0,r.bal),0))}</td><td>${sar(rows.reduce((a,r)=>a+r.live,0))}</td></tr></tfoot></table>
      <p class="sub" style="margin-top:6px;">«الباقي له» = الاستحقاقات المسجّلة عند إقفال كل شهر − اللي انصرف له − الخصومات. «المتوقع» ينضاف رسمياً لما ينقفل الشهر.</p>`;
  }
  const full = `<h2>${title}</h2>${html}`;
  el.innerHTML = `<div class="garment-card" style="margin-top:12px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
      <b>${title}</b><span><button class="btn btn-ghost btn-sm" id="printSensDetailBtn">طباعة</button> <button class="btn btn-ghost btn-sm" onclick="showSensitiveDetail('${kind}')">إغلاق</button></span></div>
    <div class="table-wrap">${html}</div></div>`;
  $("printSensDetailBtn").addEventListener("click", ()=> printHtml(full));
  el.scrollIntoView({behavior:"smooth", block:"start"});
}
function renderSensitiveFinancials(){
  const monthlyFin = computeMonthlyFinancials(state.settings.currentMonth, {estimateToday:true});
  const pendingCustody = totalPendingCustody();
  const curInvoicesCount = state.invoices.filter(i=>i.originMonth===state.settings.currentMonth).length;
  const curGarmentsCount = state.invoices.filter(i=>i.originMonth===state.settings.currentMonth).reduce((a,inv)=>a+inv.garments.filter(g=>g.status!=="ملغي").length,0);
  const issued = computeIssuedInvoicesStats(state.settings.currentMonth);
  const rfs = readyForSaleReport();
  const fixedCosts = totalFixed();
  // break-even = the month's revenue covers its direct costs AND all fixed costs, i.e. profit ≥ 0
  // (it compared revenue alone with fixed costs, ignoring fabric, wages and every other direct cost)
  const remainingToBreakEven = -monthlyFin.profit;
  $("sensitiveStatsGrid").innerHTML = `
    <div class="stat-card sales"><div class="lbl">إجمالي المبيعات المحقّقة (الشهر الحالي)</div><div class="val">${monthlyFin.revenue.toFixed(0)} ﷼</div></div>
    <div class="stat-card cost"><div class="lbl">إجمالي التكاليف المحقّقة (الشهر الحالي)${monthlyFin.estimate?' — تقديري حتى اليوم':''}</div><div class="val">${monthlyFin.cost.toFixed(0)} ﷼</div></div>
    <div class="stat-card cost"><div class="lbl">منها: مصاريف عامة (غير مرتبطة برصيد إرشادي)</div><div class="val">${monthlyFin.generalExpenses.toFixed(0)} ﷼</div></div>
    <div class="stat-card cost"><div class="lbl">منها: عمولة الشبكة (خصم البنك)</div><div class="val">${(monthlyFin.networkFees||0).toFixed(2)} ﷼</div></div>
    <div class="stat-card profit"><div class="lbl">صافي الأرباح المحقّقة (الشهر الحالي)${monthlyFin.estimate?' — تقديري حتى اليوم':''}</div><div class="val" style="color:${monthlyFin.profit>=0?'var(--profit)':'var(--loss)'}">${monthlyFin.profit.toFixed(0)} ﷼</div></div>
    <div class="stat-card profit"><div class="lbl">ربح الفواتير المفوترة (الشهر الحالي)</div><div class="val">${monthlyFin.profitInvoiced.toFixed(0)} ﷼</div><div class="sub" style="font-size:12px;color:${monthlyFin.profitCheckOk?'var(--profit)':'var(--loss)'};">فحص الفرق بين الربحين: ${monthlyFin.profitCheckOk?'مطابق ✓':`غير مطابق (الفرق ${monthlyFin.profitGapActual.toFixed(0)} والمتوقع ${monthlyFin.profitGapExpected.toFixed(0)})`}</div>${monthlyFin.profitReasons.map(r=>`<p class="sub" style="font-size:12px;margin:2px 0;">${esc(profitReasonText(r))}</p>`).join("")}</div>
    <div class="stat-card count"><div class="lbl">عدد الفواتير (الشهر الحالي)</div><div class="val">${curInvoicesCount} فاتورة / ${curGarmentsCount} ثوب</div></div>
    <div class="stat-card" style="border-color:var(--gold-soft);"><div class="lbl">أمانات معلّقة (عربونات لم تتحرر بعد)</div><div class="val" style="color:var(--gold-soft);">${pendingCustody.toFixed(0)} ﷼</div></div>
    <div class="stat-card sales"><div class="lbl">إجمالي قيمة الفواتير الصادرة (هذا الشهر)</div><div class="val">${issued.total.toFixed(0)} ﷼</div><div class="sub" style="font-size:12px;">منها خصومات ${issued.discount.toFixed(0)} ﷼، صافي بعد الخصم ${(issued.total-issued.discount).toFixed(0)} ﷼</div></div>
    <div class="stat-card" style="border-color:var(--gold-soft);"><div class="lbl">عربون الفواتير الصادرة (هذا الشهر)</div><div class="val" style="color:var(--gold-soft);">${issued.paid.toFixed(0)} ﷼</div></div>
    <div class="stat-card cost"><div class="lbl">باقي الفواتير الصادرة (هذا الشهر)</div><div class="val">${fmtSar(issued.remaining)} ﷼</div></div>
    <div class="stat-card"><div class="lbl">جاهزة للبيع (لكل الفترات)</div><div class="val" style="font-size:16px;">${rfs.all.length} ثوب<br><span style="font-size:12px;color:var(--muted);">${rfs.allTotal.toFixed(0)} ﷼ مشطوبة</span></div></div>
    <div class="stat-card"><div class="lbl">جاهزة للبيع (هذا الشهر)</div><div class="val" style="font-size:16px;">${rfs.thisMonth.length} ثوب<br><span style="font-size:12px;color:var(--muted);">${rfs.thisMonthTotal.toFixed(0)} ﷼</span></div></div>
    <div class="stat-card" style="grid-column:span 2;"><div class="lbl">نقطة التعادل (الشهر الحالي)</div><div class="val" style="font-size:15px;color:${remainingToBreakEven>0?'var(--loss)':'var(--profit)'};">${remainingToBreakEven>0?`لسا محتاج ${remainingToBreakEven.toFixed(0)} ﷼`:`تجاوزتها بـ${Math.abs(remainingToBreakEven).toFixed(0)} ﷼`}</div></div>` + renderSensitiveBalanceCards() + renderCostBreakdownCard();
  renderStuckInvoicesReportInto("sensitiveStuckInvoicesView");
  if(sensitiveDetailOpen){ const k = sensitiveDetailOpen; sensitiveDetailOpen = ""; const y = window.scrollY; showSensitiveDetail(k); window.scrollTo(0, y); }
}
function renderStuckInvoicesReportInto(targetId){
  const el = $(targetId);
  if(!el) return;
  const all = overdueReadyGarments();
  const thisMonth = todayStr().slice(0,7);
  const thisMonthRows = all.filter(r=> r.deadline.toISOString().slice(0,7)===thisMonth);
  const table = (rows, emptyMsg)=>{
    if(!rows.length) return `<p class="sub">${emptyMsg}</p>`;
    const total = rows.reduce((a,r)=>a+r.remaining,0);
    // one row per invoice: its earliest ready thobe sets the dates, the remaining money is the invoice's total
    const invRows = groupRowsByInvoice(rows).map(({inv,items})=>({
      inv, count: items.length,
      g: items.map(x=>x.g).sort((a,b)=>(a.readyDate||"").localeCompare(b.readyDate||""))[0],
      remaining: items.reduce((a,x)=>a+x.remaining,0)
    }));
    return `<div class="table-wrap"><table><thead><tr><th>فاتورة</th><th>المستفيد</th><th>تاريخ الجاهزية</th><th>أيام من الجاهزية</th><th>يتحوّل للبيع بعد</th><th>المتبقي</th><th></th></tr></thead><tbody>
      ${invRows.map(({inv,g,remaining,count})=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}${count>1?` <span class="sub">(${count} ثياب)</span>`:""} ${inv.customerMobile?`<a href="${waLink(inv.customerMobile)}" target="_blank" class="icon-btn" title="فتح واتساب"><i data-lucide="message-circle"></i></a>`:""}</td><td>${g.readyDate}</td><td style="color:var(--loss);font-weight:700;">${daysSinceDate(g.readyDate)} يوم</td><td>${Math.max(0, readyToSaleDays()-daysSinceDate(g.readyDate))} يوم</td><td>${fmtSar(remaining)} ﷼</td><td><button class="btn btn-ghost btn-sm" onclick="switchTab('distribution'); setTimeout(()=>openDistributionInvoiceByNumber('${inv.number.replace(/'/g,"\\'")}'),150);">↩ فتح للتسوية</button></td></tr>`).join("")}
    </tbody></table></div>
    <p style="margin-top:8px;font-weight:700;">إجمالي: ${rows.length} ثوب متعثر — ${total.toFixed(0)} ﷼ متبقي</p>`;
  };
  // garments that an older close had turned into "معلقة": not counted as ready, listed for review
  const legacyReview = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{ if(g.status==="معلقة") legacyReview.push({inv, g}); }));
  const reviewHtml = legacyReview.length ? `<div style="margin-top:12px;"><h4 style="margin:0 0 8px;font-size:13px;">تحتاج مراجعة (معلّقة من إقفال سابق — مو جاهزة)</h4>
    <p class="sub" style="margin:0 0 6px;">${legacyReview.length} ثوب</p>
    <div class="table-wrap"><table><thead><tr><th>فاتورة</th><th>المستفيد</th><th>نوع القماش</th><th>تاريخ الجاهزية</th></tr></thead><tbody>
    ${legacyReview.map(({inv,g})=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(g.fabricType||"—")}</td><td>${esc(g.readyDate||"—")}</td></tr>`).join("")}
    </tbody></table></div></div>` : "";
  el.innerHTML = `
    <h4 style="margin:0 0 8px;font-size:13px;">لكل الفترات</h4>
    ${table(all, "ما فيه ثياب متعثرة حالياً (7 أيام فأكثر من الجاهزية بدون استلام).")}
    <div class="stitch" style="margin:12px 0;"></div>
    <h4 style="margin:0 0 8px;font-size:13px;">لهذا الشهر</h4>
    ${table(thisMonthRows, "ما فيه ثياب دخلت حالة التعثر هذا الشهر.")}
    ${reviewHtml}
  `;
  refreshLucideIcons();
}
// the thobes sewn in an earlier month whose wage is paid in this month (the earlier month was closed without it)
function carriedIntoMonthFor(username, monthLabel){
  let n = 0, amt = 0; const days = {}, invs = new Set();
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.tailor!==username || g.status==="ملغي") return;
    const sd = garmentSewnDate(g); if(!sd || sd.slice(0,7)===monthLabel) return;
    if(!tailorWageCountsIn(g, monthLabel) || garmentWagePaidElsewhere(g, monthLabel)) return;
    n++; amt += tailorWageFor(g); days[sd] = (days[sd]||0)+1; invs.add(inv.number);
  }));
  return {n, amt, days, invs: [...invs]};
}
// the same carried thobes one by one: invoice, the month they were sewn in, and their wage
function carriedGarmentsFor(username, monthLabel){
  const out = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.tailor!==username || g.status==="ملغي") return;
    const sd = garmentSewnDate(g); if(!sd || sd.slice(0,7)===monthLabel) return;
    if(!tailorWageCountsIn(g, monthLabel) || garmentWagePaidElsewhere(g, monthLabel)) return;
    out.push({ inv, g, from: sd.slice(0,7), day: sd, wage: tailorWageFor(g) });
  }));
  return out;
}
// one line of details for carried thobes: count, wage, the days they were sewn and the invoices they belong to
function carriedDetailTxt(c){
  const dayList = Object.keys(c.days).sort().map(d=>`${d}${c.days[d]>1?` ×${c.days[d]}`:""}`).join("، ");
  return `منتقلة من شهر سابق: <b>${c.n} ثياب</b> — ${fmtSar(c.amt)} ﷼ — عدد أيام التفصيل: ${Object.keys(c.days).length} (${dayList}) — فواتير: ${c.invs.map(n=>"#"+esc(String(n))).join("، ")}`;
}
function buildTailorMonthlyReport(username, monthLabel){
  if(!username) return `<p class="sub">اختر خياط.</p>`;
  const rows = [];
  let totalGarments = 0;
  const cancelled = [];
  state.invoices.forEach(inv=>{
    const sewn = inv.garments.filter(g=> g.tailor===username && g.tailorCompletedDate && g.tailorCompletedDate.slice(0,7)===monthLabel && g.status!=="قص" && g.status!=="جديد");
    // a garment cancelled before the month closes earns no wage, even though it was sewn — listed
    // apart so the tailor isn't led to expect pay for it
    const matching = sewn.filter(g=>g.status!=="ملغي");
    sewn.filter(g=>g.status==="ملغي").forEach(()=> cancelled.push(inv.number));
    if(matching.length){ rows.push({inv, count:matching.length}); totalGarments += matching.length; }
  });
  const cancelledNote = cancelled.length ? `<p class="sub" style="margin-top:6px;color:var(--loss);">ثياب ملغاة بدون أجر: ${cancelled.length} (فاتورة ${[...new Set(cancelled)].map(n=>"#"+esc(n)).join("، ")}) — أي شي تسلّم فيه أجرة، ما ينحسب.</p>` : "";
  // thobes carried from an earlier month: one row per invoice and month they came from, marked as carried
  const carried = carriedGarmentsFor(username, monthLabel);
  const carriedRows = [];
  carried.forEach(x=>{
    let r = carriedRows.find(c=> c.inv===x.inv && c.from===x.from);
    if(!r){ r = { inv:x.inv, from:x.from, count:0, wage:0, days:new Set() }; carriedRows.push(r); }
    r.count++; r.wage += x.wage; r.days.add(x.day);
  });
  const carriedCount = carried.length, carriedWage = carried.reduce((a,x)=>a+x.wage,0);
  if(!rows.length && !carriedRows.length) return `<p class="sub">ما فيه ثياب فصّلها ${esc(username)} في ${monthDisplay(monthLabel)}.</p>` + cancelledNote;
  // the wage per invoice at the tailor's own rate (what the payroll pays), and its total
  const wageOf = inv=> inv.garments.filter(g=> g.tailor===username && g.tailorCompletedDate && g.tailorCompletedDate.slice(0,7)===monthLabel && g.status!=="ملغي" && g.status!=="قص" && g.status!=="جديد").reduce((a,g)=>a+tailorWageFor(g),0);
  const totalWage = rows.reduce((a,{inv})=>a+wageOf(inv),0) + carriedWage;
  totalGarments += carriedCount;
  // the day(s) the tailor scanned «تم التفصيل» for this invoice's thobes, next to the invoice date
  const sewnDays = inv=> [...new Set(inv.garments.filter(g=> g.tailor===username && g.tailorCompletedDate && g.tailorCompletedDate.slice(0,7)===monthLabel && g.status!=="ملغي").map(g=>g.tailorCompletedDate))].sort().join("، ");
  const badge = from=> `<div style="margin-top:3px;display:inline-block;background:#f3d98b;color:#241c07;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;white-space:nowrap;">منقول من ${monthDisplay(from)}</div>`;
  const tableRows = rows.map(({inv,count})=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${inv.date}</td><td>${sewnDays(inv)}</td><td>${count}</td><td>${fmtSar(wageOf(inv))} ﷼</td></tr>`).join("")
    + carriedRows.map(r=>`<tr style="background:var(--surface2);"><td style="white-space:nowrap;">${esc(r.inv.number)}${badge(r.from)}</td><td>${esc(r.inv.customerName||"—")}</td><td>${r.inv.date}</td><td>${[...r.days].sort().join("، ")}</td><td>${r.count}</td><td>${fmtSar(r.wage)} ﷼</td></tr>`).join("");
  const invoiceCount = rows.length + carriedRows.length;
  const fromMonths = [...new Set(carried.map(x=>x.from))].sort().map(m=>monthDisplay(m)).join("، ");
  const carryTxt = carriedCount ? `<p class="sub" style="margin-top:6px;">منقول من شهر سابق: <b>${carriedCount} ثياب</b> — ${fmtSar(carriedWage)} ﷼ — من ${fromMonths}</p>` : "";
  return `<h3 style="margin:0 0 6px;font-size:15px;">تقرير الخياط ${esc(username)} — ${monthDisplay(monthLabel)}${isMonthClosed(monthLabel)?" (مقفل)":""}</h3>
    <div class="table-wrap"><table><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th>تاريخ الفاتورة</th><th>تاريخ «تم التفصيل»</th><th>عدد الثياب</th><th>الأجرة</th></tr></thead><tbody>${tableRows}</tbody>
    <tfoot><tr style="font-weight:800;"><td colspan="4">الإجمالي — ${invoiceCount} فاتورة</td><td>${totalGarments}</td><td>${fmtSar(totalWage)} ﷼</td></tr></tfoot></table></div>` + carryTxt + cancelledNote;
}
function buildInvoiceStatusReport(inv){
  const rows = inv.garments.map((g,idx)=>{
    const statusLabel = STATUSES.find(s=>s.v===g.status)?.label || g.status;
    const tailorNote = (g.status==="تفصيل"||g.status==="جاهز"||g.status==="تسليم"||g.status==="معلقة") && g.tailor ? ` — الخياط: ${esc(g.tailor)}${g.tailorCompletedDate?` (فصّله ${g.tailorCompletedDate})`:` <span style="color:var(--loss);">(بدون تسجيل الخياط)</span>`}` : "";
    return `<div style="padding:4px 0;border-bottom:1px solid var(--border);"><div style="display:flex;justify-content:space-between;"><span>ثوب ${idx+1} — ${esc(g.fabricType||"—")}</span><span><b>${statusLabel}</b>${tailorNote}</span></div>${readyCounterHtml(g)}</div>`;
  }).join("");
  const remaining = invoiceRemaining(inv);
  return `<div class="garment-card" style="margin-bottom:10px;">
    <div style="display:flex;justify-content:space-between;"><b>فاتورة ${esc(inv.number)}</b><span class="sub">${esc(inv.customerName||"—")}</span></div>
    <div style="margin-top:6px;">${rows}</div>
    ${Math.abs(remaining)>0.01 ? `<p style="margin:6px 0 0;color:var(--loss);font-size:12px;">متبقي عليها: ${fmtSar(remaining)} ريال</p>` : `<p style="margin:6px 0 0;color:var(--profit);font-size:12px;">مسددة بالكامل</p>`}
  </div>`;
}
function handleQuickScan(){
  const number = $("quickScanInput").value.trim();
  if(!number){ showToast("أدخل رقم الفاتورة"); return; }
  const inv = state.invoices.find(i=>i.number===number);
  if(!inv){ showToast("ما فيه فاتورة بهذا الرقم"); return; }
  if($("quickScanWaReadyBanner")) $("quickScanWaReadyBanner").style.display = "none";
  const report = buildInvoiceStatusReport(inv);
  const eligible = inv.garments.map((g,idx)=>({g,idx})).filter(({g})=> g.status!=="تسليم" && g.status!=="ملغي");
  if(!eligible.length){ $("quickScanPicker").innerHTML = report; return; }
  if(eligible.length===1){
    $("quickScanPicker").innerHTML = report;
    advanceGarmentStatus(inv, eligible[0].idx);
    $("quickScanInput").value="";
    return;
  }
  $("quickScanPicker").innerHTML = report + bulkAdvanceButtonsHtml(inv) + `<p class="sub" style="margin-bottom:8px;">أو اختر ثوب واحد ترحّله:</p>` +
    eligible.map(({g,idx})=>`<button class="btn btn-ghost btn-sm" style="margin:4px;" onclick="advanceGarmentStatus(state.invoices.find(i=>i.number==='${number}'), ${idx});">ثوب ${idx+1} — ${esc(g.fabricType)} (${STATUSES.find(s=>s.v===g.status)?.label})</button>`).join("");
}
// ---- move every garment of an invoice that sits at the same stage in one go (e.g. 3 thobes sewn → ready,
// or 3 ready thobes → delivered, collecting the invoice's remaining once). Same rules as one-by-one:
// "تم التفصيل" stays the tailor's own scan, and with quality check on, "جاهز" comes from the QC screen.
function bulkAdvanceGroups(inv){
  const groups = {};
  inv.garments.forEach((g,idx)=>{
    if(g.status==="تسليم" || g.status==="ملغي") return;
    const next = nextStatusOf(g.status);
    if(!next || next==="تفصيل") return;
    if(next==="جاهز" && state.settings.qcEnabled) return;
    (groups[g.status] = groups[g.status] || []).push(idx);
  });
  return Object.entries(groups).filter(([,idxs])=>idxs.length>1).map(([from,idxs])=>({from, to:nextStatusOf(from), idxs}));
}
function bulkAdvanceButtonsHtml(inv, targetId){
  const groups = bulkAdvanceGroups(inv);
  if(!groups.length) return "";
  const lbl = v=> STATUSES.find(s=>s.v===v)?.label || v;
  return `<div style="margin:8px 0;">` + groups.map(gr=>`<button class="btn btn-gold btn-sm" style="margin:4px;" onclick="bulkAdvanceGarments('${inv.id}', '${gr.from}', '${targetId||"quickScanPicker"}')">${gr.to==="تسليم"?`تسليم كل الثياب الجاهزة (${gr.idxs.length})`:`ترحيل كل الثياب (${gr.idxs.length}) من "${lbl(gr.from)}" إلى "${lbl(gr.to)}"`}</button>`).join("") + `</div>`;
}
async function bulkAdvanceGarments(invId, from, targetId){
  const inv = state.invoices.find(i=>i.id===invId);
  if(!inv) return;
  const group = bulkAdvanceGroups(inv).find(gr=>gr.from===from);
  if(!group){ showToast("ما فيه ثياب بهذي المرحلة للترحيل"); return; }
  const lbl = v=> STATUSES.find(s=>s.v===v)?.label || v;
  if(group.to==="تسليم" && partialDeliveryPending(inv, group.idxs)){
    queuePartialDeliveryRequests(inv, group.idxs); saveState(); renderAll(); return;
  }
  if(group.to==="تسليم"){
    const remaining = invoiceRemaining(inv);
    if(Math.abs(remaining)>0.01){ showQuickDeliveryPayment(inv, group.idxs, remaining, targetId); return; }
    if(!await showConfirm(`تأكيد تسليم ${group.idxs.length} ثياب — فاتورة رقم ${esc(inv.number)} (الفاتورة مسددة بالكامل). متابعة؟`)) return;
  } else if(!await showConfirm(`ترحيل ${group.idxs.length} ثياب من "${lbl(group.from)}" إلى "${lbl(group.to)}" — فاتورة رقم ${esc(inv.number)}؟`)) return;
  await completeGarmentAdvance(inv, group.idxs, group.to);
}
async function advanceGarmentStatus(inv, idx){
  const g = inv.garments[idx];
  const next = nextStatusOf(g.status);
  if(!next){ showToast("هذا الثوب وصل آخر مرحلة أصلاً"); return; }
  if(next==="تفصيل"){ showToast("هذي الخطوة تخص حساب الخياط بس — يمسحها من شاشته الخاصة"); return; }
  if(next==="جاهز" && state.settings.qcEnabled){ showToast("هذا الثوب ينتظر فحص الجودة — يصير \"جاهز\" من شاشة فحص الجودة بعد اجتيازه"); return; }
  if(next==="تسليم" && partialDeliveryPending(inv, [idx])){
    queuePartialDeliveryRequests(inv, [idx]); saveState(); renderAll(); return;
  }
  if(next==="تسليم"){
    const remaining = invoiceRemaining(inv);
    if(Math.abs(remaining)>0.01){ showQuickDeliveryPayment(inv, idx, remaining); return; }
    // invoice is already fully paid, so nothing stops this from completing instantly — still require
    // an explicit confirm before finalizing the delivery, so a duplicate scan (scanner double-fires,
    // or the same barcode gets scanned twice by mistake) can never silently deliver a garment unattended
    if(!await showConfirm(`تأكيد تسليم الثوب "${esc(g.fabricType)}" — فاتورة رقم ${esc(inv.number)} (الفاتورة مسددة بالكامل، ما فيه مبلغ متبقي). متابعة؟`)) return;
  }
  completeGarmentAdvance(inv, idx, next);
}
async function completeGarmentAdvance(inv, idx, next, snapshot){
  const idxs = Array.isArray(idx) ? idx : [idx];
  const old = inv.garments[idxs[0]].status;
  // open now, still inside the synchronous click/keydown chain that led here, before any await below
  const waPopup = (next==="جاهز") ? openReadyWaPopup(inv) : null;
  if(!snapshot) snapshot = JSON.parse(JSON.stringify(state)); // no snapshot passed in => nothing prior to protect, snapshot fresh here
  idxs.forEach(i=>{
    const g = inv.garments[i];
    if(next==="قص" && g.itemCardId && g.stockApplied==="reserved") consumeFabricForGarment(g, g.qtyUsed||0);
    g.status = next;
    if(g.status==="قص" && !g.cutDate) g.cutDate = todayStr();
    if(g.status==="جاهز" && !g.readyDate) g.readyDate = todayStr();
    if(g.status==="تسليم" && !g.deliveredDate){ g.deliveredDate = todayStr(); g.deliveredBy = currentUser.username; }
  });
  if(!await saveStateWithRollback(snapshot)){ if(waPopup) waPopup.close(); return false; }
  $("quickScanInput").value=""; $("quickScanPicker").innerHTML="";
  showToast(`تم تحويل ${idxs.length>1?idxs.length+" ثياب ":""}من "${STATUSES.find(s=>s.v===old)?.label}" إلى "${STATUSES.find(s=>s.v===next)?.label}"`);
  // the distribution screen shows this invoice's stages — refresh it if that's where this came from
  if($("tab-distribution") && $("tab-distribution").classList.contains("active") && $("distArea") && $("distArea").innerHTML) renderDistributionArea(inv);
  if(next==="جاهز") finishReadyWaPopup(waPopup, "quickScanWaReadyBanner", inv);
  else if($("quickScanWaReadyBanner")) $("quickScanWaReadyBanner").style.display = "none";
  return true;
}
function showQuickDeliveryPayment(inv, idx, remaining, targetId){
  const target = targetId || "quickScanPicker";
  const idxArg = Array.isArray(idx) ? `[${idx.join(",")}]` : idx;
  $(target).innerHTML = `<div class="garment-card">
    <p style="margin:0 0 10px;color:var(--loss);font-weight:700;">متبقي على الفاتورة ${fmtSar(remaining)} ريال — حصّل المبلغ عشان تكمل التسليم</p>
    <div class="row-2">
      <div class="field"><label>كاش (ريال)</label><input type="number" id="quickPayCash" min="0" placeholder="0"></div>
      <div class="field"><label>شبكة (ريال)</label><input type="number" id="quickPayNetwork" min="0" placeholder="0"></div>
    </div>
    <div class="field"><label>نوع البطاقة</label><select id="quickPayCard" class="card-type-select">${cardTypeOptionsHtml()}</select></div>
    <div class="field"><label>رقم سند الشبكة (إلزامي لو فيه شبكة)</label><input type="text" id="quickPayReceipt"></div>
    <button class="btn btn-gold btn-sm" onclick="confirmQuickDeliveryPayment('${inv.id}', ${idxArg})">تحصيل وتسليم${Array.isArray(idx)?` (${idx.length} ثياب)`:""}</button>
    <button class="btn btn-ghost btn-sm" onclick="document.getElementById('${target}').innerHTML='';">إلغاء</button>
  </div>`;
}
function confirmQuickDeliveryPayment(invId, idx){
  const inv = state.invoices.find(i=>i.id===invId);
  if(!inv) return;
  const cash = parseFloat($("quickPayCash").value)||0;
  const network = parseFloat($("quickPayNetwork").value)||0;
  const receipt = $("quickPayReceipt").value.trim();
  if(network>0 && !receipt){ showToast("أدخل رقم سند الشبكة"); return; }
  const remaining = invoiceRemaining(inv);
  if(Math.round((cash+network)*100) !== Math.round(remaining*100)){ showToast(`المبلغ لازم يساوي المتبقي بالضبط (${fmtSar(remaining)} ريال)`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  // the card slip number goes where every report and the receipt search read it (it was saved as receiptNo,
  // which nothing reads), and cash gets its voucher number like any other payment
  const payment = {id:newId(), cash, network, discount:0, networkReceiptNo: network>0 ? receipt : "", cashReceiptNo: cash>0 ? nextVoucherNo() : null, date:todayStr(), cardType: network>0 ? readCardType("quickPayCard") : undefined};
  inv.payments = inv.payments||[]; inv.payments.push(payment);
  applyPaymentToBalances(payment);
  completeGarmentAdvance(inv, idx, "تسليم", snapshot);
}
// best-effort camera QR scanning (needs live device testing — cannot verify camera in sandbox)
let scanCameraStream = null;
async function openCameraScan(videoId, wrapId, inputId){
  try{
    if(!window.jsQR){
      await new Promise((resolve,reject)=>{
        const s=document.createElement("script"); s.src="https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.js";
        s.onload=resolve; s.onerror=reject; document.head.appendChild(s);
      });
    }
    const video = $(videoId);
    scanCameraStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});
    video.srcObject = scanCameraStream; await video.play();
    $(wrapId).style.display = "";
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    function tick(){
      if(!scanCameraStream) return;
      if(video.readyState===video.HAVE_ENOUGH_DATA){
        canvas.width=video.videoWidth; canvas.height=video.videoHeight;
        ctx.drawImage(video,0,0,canvas.width,canvas.height);
        const img = ctx.getImageData(0,0,canvas.width,canvas.height);
        const code = window.jsQR(img.data, img.width, img.height);
        if(code && code.data){ $(inputId).value = code.data.trim(); closeCameraScan(videoId, wrapId); showToast("تم قراءة الباركود"); return; }
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }catch(e){
    console.error("Camera access failed", e);
    let msg = "تعذّر الوصول للكاميرا — تأكد من صلاحية الكاميرا بالمتصفح";
    if(location.protocol!=="https:" && location.hostname!=="localhost") msg = "تعذّر الوصول للكاميرا — الموقع لازم يفتح بصيغة https:// (وليس http://) عشان الكاميرا تشتغل";
    else if(e && e.name==="NotAllowedError") msg = "رفضت صلاحية الكاميرا — روح إعدادات المتصفح/الجوال وفعّل صلاحية الكاميرا لهذا الموقع يدوياً";
    else if(e && e.name==="NotFoundError") msg = "ما فيه كاميرا متاحة على هذا الجهاز";
    else if(e && e.name==="NotReadableError") msg = "الكاميرا مستخدمة حالياً من تطبيق ثاني — أغلق أي تطبيق ثاني يستخدمها وحاول مرة ثانية";
    else if(e && e.name==="OverconstrainedError") msg = "تعذّر فتح الكاميرا الخلفية تحديداً — جرّب جهاز ثاني";
    showToast(msg);
  }
}
function closeCameraScan(videoId, wrapId){
  if(scanCameraStream){ scanCameraStream.getTracks().forEach(t=>t.stop()); scanCameraStream=null; }
  $(wrapId).style.display = "none";
}

function renderDebtsTab(){
  const el = $("debtsList");
  const debts = [];
  state.invoices.forEach(inv=> inv.garments.forEach((g,i)=>{
    if(g.creditDelivered && creditGarmentOwed(g, inv) > 0.01) debts.push({inv, g, idx:i});
  }));
  if(!debts.length){ el.innerHTML = emptyStateHtml("credit-card","ما فيه ديون مسجّلة حالياً."); return; }
  el.innerHTML = debts.map(({inv,g,idx})=>{
    const owed = creditGarmentOwed(g, inv);
    return `<div class="garment-card">
      <span class="tag">فاتورة ${esc(inv.number)} — ${esc(inv.customerName||"—")} (${esc(g.fabricType)})</span>
      <p class="sub" style="margin:6px 0;">القيمة الأصلية: ${g.creditAmount.toFixed(0)} ﷼ — المسدد: ${g.creditPaid.toFixed(0)} ﷼</p>
      <p style="margin:4px 0 10px;font-weight:700;color:var(--loss);">المتبقي عليه: ${fmtSar(owed)} ﷼</p>
      <div class="row-3">
        <div class="field"><label>كاش (ريال)</label><input type="number" class="debt-cash" data-inv="${inv.id}" data-idx="${idx}" min="0" placeholder="0"></div>
        <div class="field"><label>شبكة (ريال)</label><input type="number" class="debt-network" data-inv="${inv.id}" data-idx="${idx}" min="0" placeholder="0"></div>
        <div class="field"><label>نوع البطاقة</label><select class="debt-card card-type-select" data-inv="${inv.id}" data-idx="${idx}">${cardTypeOptionsHtml()}</select></div>
        <div class="field"><label>رقم السند</label><input type="text" class="debt-receipt" data-inv="${inv.id}" data-idx="${idx}"></div>
      </div>
      <button class="btn btn-gold btn-sm" onclick="payCreditDebt('${inv.id}', ${idx})">تسديد الدين</button>
      ${currentUser && currentUser.role==="مدير" ? `<div class="row-3" style="margin-top:10px;align-items:end;">
        <div class="field" style="grid-column:span 2;"><label>سبب الإتلاف (للمدير)</label><input type="text" class="debt-writeoff-reason" data-inv="${inv.id}" data-idx="${idx}" placeholder="مثلاً: المستفيد ما رجع / دين ميؤوس منه"></div>
        <div class="field"><button class="btn btn-danger btn-sm" onclick="writeOffCreditDebt('${inv.id}', ${idx})">إتلاف الدين</button></div>
      </div>` : ""}
    </div>`;
  }).join("");
}
function customerDebtInvoices(){
  return state.invoices.filter(inv=>{
    const activeGarments = inv.garments.filter(g=>g.status!=="ملغي");
    if(!activeGarments.length) return false;
    const allDelivered = activeGarments.every(g=>g.status==="تسليم");
    return allDelivered && invoiceRemaining(inv) > 0.01;
  }).sort((a,b)=> invoiceRemaining(b)-invoiceRemaining(a));
}
function buildDebtReminderMessage(inv){
  return `مرحباً ${esc(inv.customerName||"")} 👋\nتذكير بخصوص فاتورتك رقم ${esc(inv.number)} بمحل ${state.settings.shopName||"محلنا"}.\nالمبلغ المتبقي عليك: ${invoiceRemaining(inv).toFixed(0)} ريال.\nنكون شاكرين لو تفضلت بسداده بأقرب فرصة 🌹`;
}
function openingDebtCustomers(){
  return state.customers.filter(c=>openingDebtRemaining(c)>0.01).sort((a,b)=>openingDebtRemaining(b)-openingDebtRemaining(a));
}
// one line per debt; its details (payments, the settle form, actions) open under the line and close again
window.toggleDebtRow = row=>{ const detail = row.nextElementSibling; if(!detail) return; const open = detail.style.display==='none'; detail.style.display = open ? '' : 'none'; row.classList.toggle('open', open); const a = row.querySelector('.debt-arrow'); if(a) a.textContent = open ? '⌄' : '›'; };
// the opening debt's block (inside a mobile's details): the old debt, its payments and its settle form
function openingDebtBlockHtml(c, isAdmin){
  const remaining = openingDebtRemaining(c);
  return `<div class="debt-body">
        <p class="sub" style="margin:6px 0;">الجوال: ${esc(c.mobile)}</p>
        <p class="sub" style="margin:6px 0;">سُجّل بتاريخ ${c.openingDebtDate||"—"} بمبلغ ${(c.openingDebt||0).toFixed(0)} ﷼${c.openingDebtNote?` — ${esc(c.openingDebtNote)}`:""}</p>
        <p style="font-weight:700;color:var(--loss);margin:6px 0;">المبلغ المتبقي: ${fmtSar(remaining)} ﷼</p>
        ${openingDebtPaymentsOf(c).length ? `<details style="margin:6px 0;"><summary class="sub" style="cursor:pointer;">سدادات سابقة (${openingDebtPaymentsOf(c).length}) — اضغط للطباعة</summary>
          <div style="margin-top:6px;">${openingDebtPaymentsOf(c).map(p=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--row-line);">
            <span class="sub">${esc(p.date||"—")} — ${fmtSar((p.cash||0)+(p.network||0))} ﷼ ${p.cash>0&&!(p.network>0)?"(كاش)":p.network>0&&!(p.cash>0)?"(شبكة)":"(كاش + شبكة)"}${p.cashReceiptNo?` — سند ${p.cashReceiptNo}`:" — بدون رقم سند"}</span>
            <button class="btn btn-ghost btn-sm" onclick="reprintOpeningDebtReceipt('${c.id}','${p.id}')">طباعة السند</button>
          </div>`).join("")}</div>
        </details>` : ""}
        <div class="row-2">
          <div class="field" style="margin-bottom:0;"><label>مبلغ السداد (ريال)</label><input type="number" class="od-settle-amount" data-cust="${c.id}" min="0" max="${remaining}" placeholder="${fmtSar(remaining)}"></div>
          <div class="field" style="margin-bottom:0;"><label>طريقة السداد</label><select class="od-settle-method" data-cust="${c.id}"><option value="cash">كاش</option><option value="network">شبكة — مدى</option><option value="network_visa" ${cardFeeRate("visa")===null?"disabled":""}>شبكة — فيزا / ماستر</option></select></div>
        </div>
        <div class="actions-row" style="margin-top:8px;">
          <button class="btn btn-gold btn-sm" onclick="settleOpeningDebt('${c.id}')">سداد</button>
          <a class="btn btn-ghost btn-sm" target="_blank" href="${waLink(c.mobile, buildOpeningDebtReminderMessage(c))}">تذكير</a>
        </div>
        ${isAdmin ? `<div class="stitch"></div>
        <p class="sub" style="margin:0 0 6px;font-weight:700;">إجراءات المدير</p>
        <div class="row-2">
          <div class="field" style="margin-bottom:0;"><label>المبلغ الأصلي الصحيح (ريال)</label><input type="number" class="od-edit-amount" data-cust="${c.id}" min="0" value="${c.openingDebt}"></div>
          <div class="field" style="margin-bottom:0;"><label>السبب</label><input type="text" class="od-admin-reason" data-cust="${c.id}" placeholder="مثلاً: غلط بالإدخال / المستفيد متوفى"></div>
        </div>
        <div class="actions-row" style="margin-top:8px;">
          <button class="btn btn-ghost btn-sm" onclick="editOpeningDebt('${c.id}')">تعديل المبلغ</button>
          <button class="btn btn-ghost btn-sm" onclick="writeOffOpeningDebt('${c.id}')">إتلاف الدين</button>
          <button class="btn btn-danger btn-sm" onclick="deleteOpeningDebt('${c.id}')">حذف الدين</button>
        </div>` : ""}
        </div>`;
}
// an invoice's block (inside a mobile's details): the invoice, its remaining and its settle form
function invoiceDebtBlockHtml(inv, isAdmin){
  const remaining = invoiceRemaining(inv);
  return `<div class="debt-body">
        <p class="sub" style="margin:6px 0;">الجوال: ${esc(inv.customerMobile||"—")} — التاريخ: ${inv.date}</p>
        <p style="font-weight:700;color:var(--loss);margin:6px 0;">المبلغ المتبقي: ${fmtSar(remaining)} ﷼</p>
        <div class="row-2">
          <div class="field" style="margin-bottom:0;"><label>مبلغ السداد (ريال)</label><input type="number" class="debt-settle-amount" data-inv="${inv.id}" min="0" max="${remaining}" placeholder="${fmtSar(remaining)}"></div>
          <div class="field" style="margin-bottom:0;"><label>طريقة السداد</label><select class="debt-settle-method" data-inv="${inv.id}"><option value="cash">كاش</option><option value="network">شبكة — مدى</option><option value="network_visa" ${cardFeeRate("visa")===null?"disabled":""}>شبكة — فيزا / ماستر</option></select></div>
        </div>
        <div class="actions-row" style="margin-top:8px;">
          <button class="btn btn-gold btn-sm" onclick="settleCustomerDebt('${inv.id}')">سداد</button>
          ${inv.customerMobile?`<a class="btn btn-ghost btn-sm" target="_blank" href="${waLink(inv.customerMobile, buildDebtReminderMessage(inv))}">تذكير</a>`:""}
        </div>
        ${isAdmin ? `<div class="stitch"></div>
        <p class="sub" style="margin:0 0 6px;font-weight:700;">إجراءات المدير</p>
        <div class="field" style="margin-bottom:0;"><label>سبب الإتلاف</label><input type="text" class="debt-inv-writeoff-reason" data-inv="${inv.id}" placeholder="مثلاً: المستفيد ما رجع / دين ميؤوس منه"></div>
        <div class="actions-row" style="margin-top:8px;"><button class="btn btn-danger btn-sm" onclick="writeOffInvoiceDebt('${inv.id}')">إتلاف الدين</button></div>` : ""}
        </div>`;
}
// one line per mobile number: all the names on it, the total owed on it, and its debts in the details
function renderCustomerDebts(){
  const el = $("customerDebtsList");
  const debts = customerDebtInvoices();
  const openings = openingDebtCustomers();
  const isAdmin = currentUser && currentUser.role==="مدير";
  if(!debts.length && !openings.length){ el.innerHTML = emptyStateHtml("wallet","ما فيه مديونيات حالياً."); return; }
  const totalOwed = debts.reduce((a,inv)=>a+invoiceRemaining(inv),0) + openings.reduce((a,c)=>a+openingDebtRemaining(c),0);
  const money = n=> n.toLocaleString("en-US",{minimumFractionDigits:2, maximumFractionDigits:2});
  // group by mobile: an opening debt and invoices of the same number are one line
  const groups = new Map();
  const groupOf = (key, mobile)=>{ if(!groups.has(key)) groups.set(key, { mobile:mobile||"", names:[], openings:[], invs:[], total:0 }); return groups.get(key); };
  openings.forEach(c=>{
    const g = groupOf(c.mobile ? "m:"+c.mobile : "c:"+c.id, c.mobile);
    const nm = customerDisplayName(c); if(nm && nm !== "—" && !g.names.includes(nm)) g.names.push(nm);
    g.openings.push(c); g.total += openingDebtRemaining(c);
  });
  debts.forEach(inv=>{
    const g = groupOf(inv.customerMobile ? "m:"+inv.customerMobile : "i:"+inv.id, inv.customerMobile);
    const nm = inv.customerName || ""; if(nm && !g.names.includes(nm)) g.names.push(nm);
    g.invs.push(inv); g.total += invoiceRemaining(inv);
  });
  const count = groups.size;
  el.innerHTML = `<div class="debt-summary"><div class="stat-card"><div class="lbl">إجمالي المتبقي</div><div class="val" style="color:var(--loss);">${money(totalOwed)} ﷼</div></div><div class="stat-card"><div class="lbl">عدد المديونيات (أرقام الجوال)</div><div class="val">${count}</div></div></div>` +
    `<div class="table-wrap"><table class="debt-table"><thead><tr><th>المستفيد</th><th>الجوال</th><th>المتبقي</th><th></th></tr></thead>` +
    [...groups.values()].map(g=>{
      const names = g.names.length ? g.names.map(esc).join(" / ") : "—";
      const items = g.openings.map(c=>`<div style="border-top:1px solid var(--row-line);padding-top:8px;margin-top:8px;"><p style="font-weight:700;margin:0;">دين سابق — سُجّل بتاريخ ${c.openingDebtDate||"—"} بمبلغ ${(c.openingDebt||0).toFixed(0)} ﷼</p>${openingDebtBlockHtml(c, isAdmin)}</div>`)
        .concat(g.invs.map(inv=>`<div style="border-top:1px solid var(--row-line);padding-top:8px;margin-top:8px;"><p style="font-weight:700;margin:0;">فاتورة ${esc(inv.number)} — ${inv.date} — المتبقي ${fmtSar(invoiceRemaining(inv))} ﷼</p>${invoiceDebtBlockHtml(inv, isAdmin)}</div>`)).join("");
      return `<tbody class="debt-group">
        <tr class="debt-line" onclick="toggleDebtRow(this)"><td>${names}</td><td>${esc(g.mobile||"—")}</td><td style="color:var(--loss);font-weight:700;">${fmtSar(g.total)} ﷼</td><td class="debt-arrow">›</td></tr>
        <tr class="debt-detail" style="display:none;"><td colspan="4">${items}</td></tr>
      </tbody>`;
    }).join("") + `</table></div>`;
  window.printCustomerDebts = ()=>{
    const html = `<h2>مديونيات المستفيدين — ${todayStr()}</h2><p>عدد المديونيات: ${debts.length+openings.length} — إجمالي المتبقي: ${fmtSar(totalOwed)} ريال</p>
      <table style="width:100%;border-collapse:collapse;"><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th>الجوال</th><th>التاريخ</th><th>المبلغ المتبقي</th></tr></thead><tbody>` +
      openings.map(c=>`<tr><td>دين سابق (مستفيد ${c.code})</td><td>${esc(customerDisplayName(c))}</td><td>${esc(c.mobile)}</td><td>${c.openingDebtDate||"—"}</td><td>${fmtSar(openingDebtRemaining(c))} ريال</td></tr>`).join("") +
      debts.map(inv=>`<tr><td>${esc(inv.number)}</td><td>${esc(inv.customerName||"—")}</td><td>${esc(inv.customerMobile||"—")}</td><td>${inv.date}</td><td>${fmtSar(invoiceRemaining(inv))} ريال</td></tr>`).join("") +
      `</tbody></table>`;
    const printable = document.createElement("div"); printable.innerHTML = html; decorateRiyalIn(printable); // same symbol on paper
    printHtml(printable.innerHTML);
  };
}
// a printed receipt (سند قبض) for a debt payment: who paid, for what, the debt before, this amount and
// what's left — handed to the customer, with room for both signatures
function printDebtReceipt(r){
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const row = (k,v,b)=> `<tr${b?' style="font-weight:800;"':""}><td>${k}</td><td>${v}</td></tr>`;
  const how = [r.cash>0?`كاش ${sar(r.cash)}`:"", r.network>0?`شبكة ${sar(r.network)}${r.networkNo?` (سند شبكة ${esc(r.networkNo)})`:""}`:""].filter(Boolean).join(" + ");
  printHtml(`<h2>سند قبض — سداد مديونية${r.voucherNo?` — رقم ${r.voucherNo}`:""}</h2>
    <p style="font-size:12px;">${state.settings.shopName?esc(state.settings.shopName)+" — ":""}التاريخ: ${r.date}</p>
    <table><tbody>
      ${row("المستفيد", `${esc(r.customerName||"—")}${r.mobile?` — ${esc(r.mobile)}`:""}`)}
      ${row("عن", esc(r.ref))}
      ${row("المديونية قبل السداد", sar(r.before))}
      ${row("المبلغ المستلم", sar(r.amount), true)}
      ${row("طريقة الدفع", how||"—")}
      ${row("المتبقي بعد السداد", sar(r.after), true)}
      ${row("استلمه", esc(r.by||"—"))}
    </tbody></table>
    <p style="margin-top:26px;">توقيع المستفيد: ____________ &nbsp;&nbsp;&nbsp; توقيع المستلم: ____________</p>`);
}
async function settleCustomerDebt(invId){
  const inv = state.invoices.find(i=>i.id===invId);
  if(!inv) return;
  const amountInp = document.querySelector(`.debt-settle-amount[data-inv="${invId}"]`);
  const methodSel = document.querySelector(`.debt-settle-method[data-inv="${invId}"]`);
  const remaining = invoiceRemaining(inv);
  const amount = parseFloat(amountInp.value) || remaining;
  if(amount<=0){ showToast("أدخل مبلغ سداد صحيح"); return; }
  if(amount - remaining > 0.01){ showToast(`المبلغ أكبر من المتبقي (${fmtSar(remaining)} ريال)`); return; }
  const method = methodSel.value;
  if(!inv.payments) inv.payments=[];
  const snapshot = JSON.parse(JSON.stringify(state));
  const payment = {id:Date.now()+"-settle", date:todayStr(), cash: method==="cash"?amount:0, network: isNetworkMethod(method)?amount:0, receipt:"", recordedBy: currentUser.username, note:"سداد من شاشة مديونيات المستفيدين", cardType: isNetworkMethod(method) ? readMethodCard(method) : undefined};
  inv.payments.push(payment);
  applyPaymentToBalances(payment); // this was missing entirely before — the cash/network was never credited to any box
  if(await saveStateWithRollback(snapshot)){
    logAudit("customer_debt_settled", {invoiceNumber:inv.number, amount, method});
    showToast(`تم تسجيل سداد ${amount.toFixed(0)} ريال لفاتورة ${inv.number} — جاري فتح سند القبض`);
    printDebtReceipt({date:payment.date, voucherNo:payment.cashReceiptNo, customerName:inv.customerName, mobile:inv.customerMobile, ref:`فاتورة رقم ${inv.number}`,
      before:remaining, amount, cash:payment.cash, network:payment.network, after:Math.max(0, invoiceRemaining(inv)), by:currentUser.username});
  }
}
function buildOpeningDebtReminderMessage(c){
  const name = (c.individuals[0]||{}).name || "";
  return `مرحباً ${name} 👋\nتذكير بخصوص المبلغ السابق المسجّل عليك بمحل ${state.settings.shopName||"محلنا"}.\nالمبلغ المتبقي: ${openingDebtRemaining(c).toFixed(0)} ريال.\nنكون شاكرين لو تفضلت بسداده بأقرب فرصة 🌹`;
}
async function addOpeningDebtCustomer(){
  const name = $("odName").value.trim();
  const mobile = $("odMobile").value.trim();
  const amount = parseFloat($("odAmount").value)||0;
  const note = $("odNote").value.trim();
  if(!name){ showToast("أدخل اسم المستفيد"); return; }
  if(!/^[0-9]{10}$/.test(mobile)){ showToast("رقم الجوال لازم يكون 10 أرقام"); return; }
  if(amount<=0){ showToast("أدخل مبلغ الدين السابق"); return; }
  const existing = findCustomerByMobile(mobile);
  // one opening debt per customer — it's the balance carried in from before the system, not a running account
  if(existing && existing.openingDebt>0){ showToast(`هذا الجوال مسجّل مسبقاً (كود ${existing.code}) وعليه دين سابق ${existing.openingDebt.toFixed(0)} ريال`); return; }
  if(existing && !await showConfirm(`هذا الجوال مسجّل مسبقاً باسم ${customerDisplayName(existing)} (كود ${existing.code}). تسجّل عليه دين سابق ${amount.toFixed(0)} ريال؟`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  ensureCustomerIndividual(mobile, name);
  const cust = findCustomerByMobile(mobile);
  cust.openingDebt = amount; cust.openingDebtDate = todayStr(); cust.openingDebtBy = currentUser.username; cust.openingDebtNote = note;
  if(await saveStateWithRollback(snapshot)){
    logAudit("opening_debt_added", {customerCode:cust.code, mobile, amount});
    ["odName","odMobile","odAmount","odNote"].forEach(id=> $(id).value="");
    showToast(`تم حفظ المستفيد — كوده ${cust.code} — وعليه دين سابق ${amount.toFixed(0)} ريال`);
  }
}
// ---- admin-only corrections of an opening debt. Each one is audited with the old and new figures.
function openingDebtAdminCheck(custId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("هذا الإجراء للمدير فقط"); return null; }
  const cust = state.customers.find(c=>c.id===custId);
  if(!cust || !(cust.openingDebt>0)) return null;
  return cust;
}
function openingDebtAdminReason(custId){ return (document.querySelector(`.od-admin-reason[data-cust="${custId}"]`)||{}).value?.trim() || ""; }
async function editOpeningDebt(custId){
  const cust = openingDebtAdminCheck(custId); if(!cust) return;
  const newAmount = parseFloat(document.querySelector(`.od-edit-amount[data-cust="${custId}"]`).value);
  const paid = openingDebtPaymentsOf(cust).reduce((a,p)=>a+(p.cash||0)+(p.network||0),0);
  const floor = paid + (cust.openingDebtWrittenOff||0);
  if(!(newAmount>0)){ showToast("أدخل مبلغ صحيح — ولو تبي تلغيه استخدم الحذف"); return; }
  if(newAmount - floor < -0.01){ showToast(`المبلغ ما يقل عن المسدد منه (${floor.toFixed(0)} ريال)`); return; }
  if(Math.abs(newAmount - cust.openingDebt) < 0.01){ showToast("نفس المبلغ الحالي"); return; }
  const reason = openingDebtAdminReason(custId);
  if(!reason){ showToast("اكتب سبب التعديل"); return; }
  if(!await confirmWithPassword(`تعديل الدين السابق للمستفيد ${cust.code} من ${cust.openingDebt.toFixed(0)} إلى ${newAmount.toFixed(0)} ريال\nالسبب: ${reason}\nأدخل كلمة مرورك للتأكيد.`)) return;
  const oldAmount = cust.openingDebt;
  const snapshot = JSON.parse(JSON.stringify(state));
  cust.openingDebt = newAmount;
  if(await saveStateWithRollback(snapshot)){
    logAudit("opening_debt_edited", {customerCode:cust.code, oldAmount, newAmount, reason});
    showToast(`تم تعديل الدين السابق للمستفيد ${cust.code} من ${oldAmount.toFixed(0)} إلى ${newAmount.toFixed(0)} ريال`);
  }
}
async function writeOffOpeningDebt(custId){
  const cust = openingDebtAdminCheck(custId); if(!cust) return;
  const remaining = openingDebtRemaining(cust);
  if(remaining<=0.01){ showToast("ما عليه متبقي"); return; }
  const reason = openingDebtAdminReason(custId);
  if(!reason){ showToast("اكتب سبب الإتلاف"); return; }
  if(!await confirmWithPassword(`إتلاف المتبقي من الدين السابق على المستفيد ${cust.code} (${fmtSar(remaining)} ريال)؟ يختفي من المديونيات والتنبيهات ويبقى مسجّلاً في سجل التدقيق.\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  // the debt was never booked as revenue, so writing it off moves no money and touches no P&L figure
  cust.openingDebtWrittenOff = (cust.openingDebtWrittenOff||0) + remaining;
  cust.openingDebtWriteOffs = (cust.openingDebtWriteOffs||[]).concat([{date:todayStr(), amount:remaining, reason, by:currentUser.username}]);
  if(await saveStateWithRollback(snapshot)){
    logAudit("opening_debt_written_off", {customerCode:cust.code, amount:remaining, reason});
    showToast(`تم إتلاف ${fmtSar(remaining)} ريال من الدين السابق للمستفيد ${cust.code}`);
  }
}
async function deleteOpeningDebt(custId){
  const cust = openingDebtAdminCheck(custId); if(!cust) return;
  // collected payments are real money already in the boxes — deleting the debt under them would orphan them
  if(openingDebtPaymentsOf(cust).length){ showToast("انسدد جزء من هذا الدين — ما ينحذف. عدّل المبلغ أو أتلف المتبقي"); return; }
  const reason = openingDebtAdminReason(custId);
  if(!reason){ showToast("اكتب سبب الحذف"); return; }
  if(!await confirmWithPassword(`حذف الدين السابق (${cust.openingDebt.toFixed(0)} ريال) عن المستفيد ${cust.code} نهائياً؟ المستفيد نفسه يبقى مسجّلاً.\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  const amount = cust.openingDebt;
  ["openingDebt","openingDebtDate","openingDebtBy","openingDebtNote","openingDebtWrittenOff","openingDebtWriteOffs"].forEach(k=> delete cust[k]);
  if(await saveStateWithRollback(snapshot)){
    logAudit("opening_debt_deleted", {customerCode:cust.code, amount, reason});
    showToast(`تم حذف الدين السابق عن المستفيد ${cust.code}`);
  }
}
async function settleOpeningDebt(custId){
  const cust = state.customers.find(c=>c.id===custId);
  if(!cust) return;
  const remaining = openingDebtRemaining(cust);
  const amount = parseFloat(document.querySelector(`.od-settle-amount[data-cust="${custId}"]`).value) || remaining;
  const method = document.querySelector(`.od-settle-method[data-cust="${custId}"]`).value;
  if(amount<=0){ showToast("أدخل مبلغ سداد صحيح"); return; }
  if(amount - remaining > 0.01){ showToast(`المبلغ أكبر من المتبقي (${fmtSar(remaining)} ريال)`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  const payment = {id:newId(), customerId:cust.id, customerCode:cust.code, mobile:cust.mobile, date:todayStr(), cash: method==="cash"?amount:0, network: isNetworkMethod(method)?amount:0, recordedBy: currentUser.username, cardType: isNetworkMethod(method) ? readMethodCard(method) : undefined,
    // a cash payment gets its سند قبض number from the same counter as every other receipt (the snapshot above restores it if the save fails)
    cashReceiptNo: method==="cash" ? nextVoucherNo() : null};
  state.openingDebtPayments.push(payment);
  applyPaymentToBalances(payment);
  if(await saveStateWithRollback(snapshot)){
    logAudit("opening_debt_settled", {customerCode:cust.code, amount, method});
    showToast(`تم تسجيل سداد ${amount.toFixed(0)} ريال من الدين السابق — المتبقي ${openingDebtRemaining(cust).toFixed(0)} ريال`);
    printDebtReceipt({date:payment.date, voucherNo:payment.cashReceiptNo, customerName:(cust.individuals&&cust.individuals[0]||{}).name||customerDisplayName(cust), mobile:cust.mobile,
      ref:`دين سابق (قبل النظام) — مستفيد ${cust.code}`, before:remaining, amount, cash:payment.cash, network:payment.network, after:openingDebtRemaining(cust), by:currentUser.username});
  }
}
// reprint the receipt of an opening-debt payment already made (older payments may have no receipt number)
function reprintOpeningDebtReceipt(custId, payId){
  const cust = state.customers.find(c=>c.id===custId); if(!cust) return;
  const list = openingDebtPaymentsOf(cust);
  const idx = list.findIndex(p=>p.id===payId); if(idx<0) return;
  const p = list[idx];
  const start = (cust.openingDebt||0) - (cust.openingDebtWrittenOff||0);
  const before = start - list.slice(0, idx).reduce((a,x)=>a+(x.cash||0)+(x.network||0),0);
  const amount = (p.cash||0)+(p.network||0);
  printDebtReceipt({date:p.date, voucherNo:p.cashReceiptNo||undefined, networkNo:p.networkReceiptNo,
    customerName:(cust.individuals&&cust.individuals[0]||{}).name||customerDisplayName(cust), mobile:cust.mobile,
    ref:`دين سابق (قبل النظام) — مستفيد ${cust.code} — إعادة طباعة`, before:Math.max(0,before), amount, cash:p.cash||0, network:p.network||0,
    after:Math.max(0, before-amount), by:p.recordedBy||"—"});
}
async function payCreditDebt(invId, idx){
  const inv = state.invoices.find(i=>i.id===invId); if(!inv) return;
  const g = inv.garments[idx]; if(!g || !g.creditDelivered) return;
  const cashInp = document.querySelector(`.debt-cash[data-inv="${invId}"][data-idx="${idx}"]`);
  const networkInp = document.querySelector(`.debt-network[data-inv="${invId}"][data-idx="${idx}"]`);
  const receiptInp = document.querySelector(`.debt-receipt[data-inv="${invId}"][data-idx="${idx}"]`);
  const cash = parseFloat(cashInp.value)||0;
  const network = parseFloat(networkInp.value)||0;
  const receipt = receiptInp.value.trim();
  if(cash<=0 && network<=0){ showToast("أدخل مبلغ كاش أو شبكة"); return; }
  if(network>0 && !receipt){ showToast("أدخل رقم السند لدفعة الشبكة"); return; }
  const owed = creditGarmentOwed(g, inv);
  if((cash+network) - owed > 0.01){ showToast(`المبلغ أكبر من المتبقي على هذا الثوب (${fmtSar(owed)} ريال)`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  const cardSel = document.querySelector(`.debt-card[data-inv="${invId}"][data-idx="${idx}"]`);
  const payment = {id:newId(), date:todayStr(), cash, network, receipt, networkReceiptNo: network>0 ? receipt : "", cashReceiptNo: cash>0 ? nextVoucherNo() : null, discount:0, cardType: network>0 ? readCardType(cardSel) : undefined};
  inv.payments = inv.payments || [];
  inv.payments.push(payment);
  applyPaymentToBalances(payment);
  g.creditPaid += (cash+network);
  if(await saveStateWithRollback(snapshot)){
    logAudit("credit_debt_settled", {invoiceNumber:inv.number, garmentIdx:idx, cash, network});
    showToast("تم تسجيل السداد — جاري فتح سند القبض");
    printDebtReceipt({date:payment.date, voucherNo:payment.cashReceiptNo, networkNo:payment.networkReceiptNo, customerName:inv.customerName, mobile:inv.customerMobile,
      ref:`ثوب مسلّم بالآجل — فاتورة ${inv.number} ثوب ${idx+1} (${g.fabricType||""})`, before:owed, amount:cash+network, cash, network, after:creditGarmentOwed(g, inv), by:currentUser.username});
  }
}
// manager only: drop a credit-delivered garment's unpaid balance for good (bad debt). Recorded as a
// discount on the invoice so the invoice closes, the boxes don't move, and the loss shows in reports.
// a fully delivered invoice's remaining debt: written off as a discount, same as a credit garment's debt
async function writeOffInvoiceDebt(invId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("إتلاف الدين متاح للمدير فقط"); return; }
  const inv = state.invoices.find(i=>i.id===invId); if(!inv) return;
  const owed = invoiceRemaining(inv);
  if(owed<=0.01){ showToast("ما فيه مبلغ متبقي على هذي الفاتورة"); return; }
  const reasonInp = document.querySelector(`.debt-inv-writeoff-reason[data-inv="${invId}"]`);
  const reason = reasonInp ? reasonInp.value.trim() : "";
  if(!reason){ showToast("اكتب سبب الإتلاف أول"); return; }
  if(!await confirmWithPassword(`إتلاف دين فاتورة ${inv.number} — ${inv.customerName||"—"}\nالمبلغ: ${fmtSar(owed)} ريال\nالسبب: ${reason}\n\nالمبلغ يُسجَّل كخصم (خسارة) ويختفي من المديونيات نهائياً. متابعة؟\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  inv.payments = inv.payments || [];
  inv.payments.push({id:newId(), date:todayStr(), cash:0, network:0, receipt:"", discount:owed, writeOff:true, note:`إتلاف دين: ${reason}`, by:currentUser.username});
  if(await saveStateWithRollback(snapshot)){
    logAudit("invoice_debt_written_off", {invoiceNumber:inv.number, amount:owed, reason});
    showToast(`تم إتلاف الدين (${fmtSar(owed)} ريال)`);
  }
}
async function writeOffCreditDebt(invId, idx){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("إتلاف الدين متاح للمدير فقط"); return; }
  const inv = state.invoices.find(i=>i.id===invId); if(!inv) return;
  const g = inv.garments[idx]; if(!g || !g.creditDelivered) return;
  const owed = creditGarmentOwed(g, inv);
  if(owed<=0.01){ showToast("ما فيه مبلغ متبقي على هذا الثوب"); return; }
  const reasonInp = document.querySelector(`.debt-writeoff-reason[data-inv="${invId}"][data-idx="${idx}"]`);
  const reason = reasonInp ? reasonInp.value.trim() : "";
  if(!reason){ showToast("اكتب سبب الإتلاف أول"); return; }
  if(!await confirmWithPassword(`إتلاف دين فاتورة ${inv.number} — ${inv.customerName||"—"}\nالمبلغ: ${fmtSar(owed)} ريال\nالسبب: ${reason}\n\nالمبلغ يُسجَّل كخصم (خسارة) ويختفي من المديونيات نهائياً. متابعة؟\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  inv.payments = inv.payments || [];
  inv.payments.push({id:newId(), date:todayStr(), cash:0, network:0, receipt:"", discount:owed, writeOff:true, note:`إتلاف دين: ${reason}`, by:currentUser.username});
  g.creditPaid = (g.creditPaid||0) + owed;
  g.creditWrittenOff = (g.creditWrittenOff||0) + owed;
  g.creditWriteOffReason = reason;
  g.creditWriteOffDate = todayStr();
  if(await saveStateWithRollback(snapshot)){
    logAudit("credit_debt_written_off", {invoiceNumber:inv.number, garmentIdx:idx, amount:owed, reason});
    showToast(`تم إتلاف الدين (${fmtSar(owed)} ريال)`);
  }
}
async function saveDistribution(inv){
  const isAdmin = currentUser.role==="مدير";
  const intents = inv.garments.map((g,i)=>{
    const sSel=document.querySelector(`.dist-status[data-idx="${i}"]`), tInp=document.querySelector(`.dist-tailor[data-idx="${i}"]`);
    return { newStatus: sSel&&!sSel.disabled?sSel.value:g.status, newTailor: tInp&&!tInp.disabled?tInp.value.trim():g.tailor };
  });
  const prospectiveSale = inv.garments.reduce((a,g,i)=> a+(intents[i].newStatus==="ملغي"?0:garmentSalePrice(g)),0);
  const remaining = prospectiveSale - invoicePaid(inv) - invoiceDiscountTotal(inv);
  for(let i=0;i<inv.garments.length;i++){
    const g=inv.garments[i], intent=intents[i];
    if(intent.newStatus===g.status) continue;
    if((g.status==="تسليم"||g.status==="ملغي") && !isAdmin){ showToast("لا يمكن للمحاسب تغيير حالة ثوب مُسلَّم أو ملغي"); return; }
    if(g.status==="تفصيل"){ showToast("لا يمكن تغيير حالة ثوب \"تم التفصيل\" من هنا — يخص حساب الخياط فقط"); return; }
    if(intent.newStatus==="ملغي" && !isAdmin){ showToast("إلغاء الثوب متاح للمدير فقط"); return; }
    if(intent.newStatus==="تفصيل"){ showToast("الانتقال لـ\"تم التفصيل\" يخص حساب الخياط بس — يمسحها من شاشته الخاصة"); return; }
    if(intent.newStatus==="جاهز" && g.status!=="جاهز"){ showToast(`لا يمكن تحويل ثوب ${i+1} إلى "جاهز" مباشرة — لازم يخلص "تم التفصيل" من شاشة الخياط أولاً`); return; }
    if(intent.newStatus==="جاهز" && state.settings.qcEnabled && !g.qcPassedDate){ showToast(`ثوب ${i+1} لازم يجتاز فحص الجودة (من شاشة فحص الجودة) قبل ما يصير "جاهز"`); return; }
    if(intent.newStatus==="تسليم"){
      if(g.status!=="جاهز" && g.status!=="معلقة"){ showToast(`لا يمكن تسليم ثوب ${i+1} قبل اكتمال التفصيل فعلياً ووصوله لمرحلة "جاهز"`); return; }
      if(Math.abs(remaining)>0.01){ showToast(`لا يمكن التسليم قبل سداد كامل الفاتورة (المتبقي ${fmtSar(remaining)} ريال)`); return; }
    }
  }
  // a partial delivery (other thobes of this invoice still open) waits for the manager: those thobes stay as they are
  const deferredDeliver = inv.garments.map((g,i)=>i).filter(i=> intents[i].newStatus==="تسليم" && inv.garments[i].status!=="تسليم");
  const deferredPartial = deferredDeliver.length>0 && partialDeliveryPending(inv, deferredDeliver);
  if(deferredPartial) deferredDeliver.forEach(i=>{ intents[i].newStatus = inv.garments[i].status; });
  const changes = inv.garments.map((g,i)=>({g, i, newStatus: intents[i].newStatus})).filter(c=>c.newStatus!==c.g.status);
  if(!changes.length){
    if(deferredPartial){
      const snapPartial = JSON.parse(JSON.stringify(state));
      queuePartialDeliveryRequests(inv, deferredDeliver);
      if(await saveStateWithRollback(snapPartial)) searchInvoiceForDistribution();
      return;
    }
    showToast("ما فيه أي تغيير بالحالة لتسجيله"); return;
  }
  const changeLines = changes.map(c=>{
    const oldLabel = STATUSES.find(s=>s.v===c.g.status)?.label||c.g.status;
    const newLabel = STATUSES.find(s=>s.v===c.newStatus)?.label||c.newStatus;
    const tailorNote = c.newStatus==="تفصيل" ? ` (تُنسب لحساب الخياط ${esc(intents[c.i].newTailor||"—")})` : "";
    return `ثوب ${c.i+1}: ${oldLabel} ← ${newLabel}${tailorNote}`;
  }).join("\n");
  if(!await showConfirm(`تأكيد تحويل حالة فاتورة رقم ${esc(inv.number)}:\n\n${changeLines}\n\nمتابعة؟`)) return;
  if(deferredPartial) queuePartialDeliveryRequests(inv, deferredDeliver);
  const becameReady = changes.some(c=>c.newStatus==="جاهز");
  // open the tab NOW — right off the confirm-dialog click, our last fresh user gesture — before the
  // async save below, so it isn't popup-blocked; we navigate it to the real link once save succeeds
  const waPopup = becameReady ? openReadyWaPopup(inv) : null;
  const snapshot = JSON.parse(JSON.stringify(state));
  inv.garments.forEach((g,i)=>{
    const newStatus = intents[i].newStatus;
    if(newStatus!==g.status){
      if(newStatus==="ملغي"){ reverseGarmentAdvisory(g); returnFabricForGarment(g); reverseAddonsStock(g); g.cancelledDate = todayStr(); }
      else if(g.status==="ملغي") {
        applyGarmentAdvisory(g); applyAddonsStock(g);
        // fabric cut before the cancel stayed out of stock (never credited back) — it is in use again, not re-reserved
        if(g.itemCardId){ if(g.cutDate && !g.stockApplied) g.stockApplied = "consumed"; else reserveFabricForGarment(g); }
      }
      // any stage from cutting on means the fabric is cut: it leaves the reserve and the stock, never stays reserved
      if(GARMENT_CUT_STAGES.includes(newStatus) && g.itemCardId && g.stockApplied==="reserved") consumeFabricForGarment(g, g.qtyUsed||0);
    }
    g.status=newStatus; g.tailor=intents[i].newTailor;
    if(g.status==="قص" && !g.cutDate) g.cutDate = todayStr();
    if(g.status==="جاهز" && !g.readyDate) g.readyDate = todayStr();
    if(g.status==="تسليم" && !g.deliveredDate){ g.deliveredDate = todayStr(); g.deliveredBy = currentUser.username; }
  });
  if(!await saveStateWithRollback(snapshot)){ if(waPopup) waPopup.close(); return; }
  showToast("تم حفظ التوزيع");
  if(becameReady) finishReadyWaPopup(waPopup, "distWaReadyBanner", inv);
  else $("distWaReadyBanner").style.display = "none";
  // the saved invoice stays on screen alone; «رجوع» goes back to the search it came from
  const savedInv = state.invoices.find(i=>i.number===inv.number);
  if(savedInv){
    const banner = $("distWaReadyBanner"), keep = {html: banner.innerHTML, display: banner.style.display};
    $("distResultsList").innerHTML = ""; openInvoiceAlone(savedInv);
    banner.innerHTML = keep.html; banner.style.display = keep.display; // opening the invoice hides the banner; keep it as the save left it
  }
  else { $("distInvNumber").value=""; $("distArea").innerHTML=""; $("distInvNumber").focus(); }
}

// ---------------- monthly closing ----------------
// Shared close logic used by both the manual button (after password confirmation) and the
// automatic end-of-month close (no prompt, runs silently on login — see checkAutoCloseMonth).
// Never mutates state.users/state.permissions, so it's safe to save from any signed-in user,
// not just an admin.
// each month's rent lines («إيجار …») are owed to their landlord card when the month closes (once per month)
function accrueRentForMonth(m){
  (state.settings.fixedItems||[]).forEach(item=>{
    if(!/[إأا]يجار/.test(item.label||"") || !(item.amount>0)) return;
    if(typeof ensureRentCard==="function") ensureRentCard(item);
    const sup = (state.suppliers||[]).find(s=>s.linkedFixedId===item.id);
    if(!sup) return;
    const note = `إيجار شهر ${m}`;
    sup.openingDebts = sup.openingDebts||[];
    if(sup.openingDebts.some(d=>d.note===note)) return;
    sup.openingDebts.push({id:newId(), date:todayStr(), amount:item.amount, note, recordedBy:"إقفال الشهر"});
    sup.balance = (sup.balance||0) + item.amount;
  });
}
async function closeMonthNow(m){
  if(isMonthClosed(m)) return false;
  const stateSnapshot = JSON.parse(JSON.stringify(state));
  accrueRentForMonth(m);
  const invs = state.invoices.filter(i=>i.originMonth===m);
  const monthlyFin = computeMonthlyFinancials(m);
  const readyCount = totalReadyGarmentsCount(); // snapshot BEFORE status mutation below turns undelivered "جاهز" garments into "معلقة"
  const overdueCount = overdueReadyGarments().length;
  let garmentCount=0, embroCount=0, embroRevenue=0;
  invs.forEach(inv=>{
    inv.garments.forEach(g=>{ if(g.status!=="ملغي") g.costSnapshot = liveGarmentCost(g); });
    inv.garments.forEach(g=>{
      if(g.status==="ملغي") return;
      garmentCount++;
      if(g.hasEmbroidery){ embroCount++; embroRevenue += (g.embroideryPrice||0); }
      // a READY garment that was not picked up keeps its "جاهز" status across the close: it carries into the next
      // month and stays in the stuck list until the customer picks it up or the ready-for-sale rule moves it.
      // (older closings already turned such garments into "معلقة" — those are listed for review, not as ready)
    });
  });
  const pendingCustodyCarried = totalPendingCustody();
  // money actually received in the month (tailoring payments + ready-made sales + old-stock
  // collections, minus refunds) — this field just repeated the recognized revenue before
  const inMonth = d=> (d||"").slice(0,7)===m;
  const collectedTotal = state.invoices.reduce((a,inv)=> a + (inv.payments||[]).filter(p=>inMonth(p.date)).reduce((s,p)=>s+(p.cash||0)+(p.network||0),0), 0)
    + state.salesInvoices.filter(s=>inMonth(s.date) && s.payment).reduce((a,s)=>a+(s.payment.cash||0)+(s.payment.network||0),0)
    + (state.legacyPayments||[]).filter(l=>inMonth(l.date)).reduce((a,l)=>a+l.amount,0)
    + (state.openingDebtPayments||[]).filter(p=>inMonth(p.date)).reduce((a,p)=>a+(p.cash||0)+(p.network||0),0)
    + (state.repairs||[]).reduce((a,r)=> a + (r.payments||[]).filter(p=>inMonth(p.date)).reduce((s,p)=>s+(p.cash||0)+(p.network||0),0)
        - (r.refunds||[]).filter(f=>inMonth(f.date)).reduce((s,f)=>s+(f.cash||0)+(f.network||0),0), 0)
    - state.invoiceReturns.filter(r=>inMonth(r.date)).reduce((a,r)=>a+(r.refundAmount||0),0)
    - (state.salesReturns||[]).filter(r=>inMonth(r.date)).reduce((a,r)=>a+(r.refundAmount||0),0);
  state.closingReports.push({
    monthLabel:m, closedAt:serverDate().toISOString(), invoicedTotal:monthlyFin.invoicedRevenue, costTotal:monthlyFin.cost, collectedTotal,
    profitInvoiced: monthlyFin.profitInvoiced, profitCollected: monthlyFin.profit, profitReasons: monthlyFin.profitReasons.map(r=>profitReasonText(r)),
    garmentCount, embroCount, embroRevenue, invoiceCount: invs.length, pendingCustodyCarried,
    readyCount, overdueCount, sewnCount: sewnCountForMonth(m).total,
  });
  runPayrollForMonth(m);
  state.settings.currentMonth = nextMonthLabel(m);
  const saved = await saveState();
  if(!saved){
    if(!stateSaveConflict) state = stateSnapshot; // roll back the in-memory close/payroll so a retry starts clean (a conflict already reloaded the latest data)
    renderAll();
    return false;
  }
  logAudit("month_closed", {monthLabel:m, profit:monthlyFin.profit, garmentCount, invoiceCount:invs.length});
  return true;
}
async function performCloseMonth(){
  const m = state.settings.currentMonth;
  if(isMonthClosed(m)){ showToast("هذا الشهر مقفول أصلاً — ما يمكن إقفاله مرة ثانية"); return; }
  const isAdmin = currentUser.role==="مدير";
  if(!isAdmin){
    const [y,mo] = m.split("-").map(Number);
    const lastDayOfMonth = new Date(y, mo, 0, 23, 59, 59, 999); // the month ends at 11:59:59 pm of its last day
    if(serverDate() <= lastDayOfMonth){ showToast("ما يمكن إقفال الشهر قبل انتهائه فعلياً — هذا متاح للمدير بس قبل نهاية الشهر"); return; }
  }
  const late = thobesStillWithTailors();
  const lateTxt = late.length ? `\n- ثياب لسا عند الخياط (إذا انتهى تفصيلها بعد الإقفال، أجرتها تنضاف للشهر الجاي) — ${late.length}:\n${late.slice(0,15).join("\n")}${late.length>15?"\n...":""}` : "";
  if(!await confirmWithPassword(`بيتم إقفال شهر ${monthDisplay(m)}:\n- يتجمّد تقرير أرباح/خسائر نهائي لهذا الشهر.\n- أي ثوب جاهز ما انسلّم يبقى بحالة "جاهز" وينتقل للشهر الجاي وينتقل لقائمة المتعثرة (الثياب اللي لسا بالإنتاج تكمل مرحلتها).${lateTxt}\nأدخل كلمة مرورك للتأكيد.`)) return;
  // guard against a double-click (or a retry after a silent save failure) re-closing the same
  // month and re-running payroll a second time while the first close is still in flight
  const btn = $("closeMonthBtn");
  if(btn) btn.disabled = true;
  try{
    const ok = await closeMonthNow(m);
    if(!ok){
      if(isMonthClosed(m)){ showToast("هذا الشهر مقفول أصلاً — ما يمكن إقفاله مرة ثانية"); return; }
      showToast("تعذّر حفظ إقفال الشهر بالسحابة — لم يُقفل الشهر، تأكد من الاتصال بالإنترنت وحاول مرة ثانية");
      return;
    }
    renderAll();
    showToast("تم إقفال الشهر وتجميد التقرير");
  } finally {
    if(btn) btn.disabled = false;
  }
}
// Runs on every login (any role) — closes any month(s) whose last calendar day has already
// passed, with no prompt. Safe to run from a non-admin session: closeMonthNow() never touches
// state.users/permissions, so the write isn't admin-gated. Loops in case the app wasn't opened
// for more than one month.
let autoCloseInFlight = false;
async function checkAutoCloseMonth(){
  if(autoCloseInFlight) return;
  autoCloseInFlight = true;
  try{
    let closedAny = false;
    for(let guard=0; guard<24; guard++){ // hard cap so a bug can't loop forever
      const m = state.settings.currentMonth;
      if(isMonthClosed(m)) break;
      const [y,mo] = m.split("-").map(Number);
      const lastDayOfMonth = new Date(y, mo, 0, 23, 59, 59, 999); // the month ends at 11:59:59 pm of its last day
      if(serverDate() <= lastDayOfMonth) break; // month hasn't ended yet
      const label = monthDisplay(m);
      const ok = await closeMonthNow(m);
      if(!ok) break; // save failed (offline, etc.) — try again next login
      closedAny = true;
      showToast(`تم إقفال شهر ${label} تلقائياً`);
    }
    if(closedAny) renderAll();
  } finally {
    autoCloseInFlight = false;
  }
}
// when the sewing counts as done: the moment the tailor scans "تم التفصيل" — even while it waits for
// the quality check. A garment sent back for repair (back at قص) doesn't count until it's re-sewn.
// thobes sewn («تم التفصيل») in a month — all tailors, and per tailor; cancelled ones aren't counted
function sewnCountForMonth(monthLabel){
  const byTailor = {}; let total = 0;
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.status==="ملغي") return;
    const d = garmentSewnDate(g); if(!d || d.slice(0,7)!==monthLabel) return;
    total++; const t = g.tailor||"—"; byTailor[t] = (byTailor[t]||0)+1;
  }));
  return {total, byTailor};
}
function sewnCountText(monthLabel){
  const c = sewnCountForMonth(monthLabel);
  const parts = Object.entries(c.byTailor).sort((a,b)=>b[1]-a[1]).map(([t,n])=>`${t}: ${n}`);
  return {total:c.total, detail: parts.join("، ")};
}
function garmentSewnDate(g){
  if(g.status==="جديد" || g.status==="قص") return null;
  return g.tailorCompletedDate || g.qcPassedDate || null;
}
// the "commission basis" setting is for the other staff's commission only — a tailor's wage is
// earned by the sewing itself, so it always counts from "تم التفصيل", never waits for delivery
function garmentQualifiesForCommission(g, forTailor){
  const basis = forTailor ? "تفصيل" : (state.settings.commissionBasis||"تسليم");
  return basis==="تفصيل" ? !!garmentSewnDate(g) : g.status==="تسليم";
}
function commissionQualifyingDate(g, forTailor){
  const basis = forTailor ? "تفصيل" : (state.settings.commissionBasis||"تسليم");
  return basis==="تفصيل" ? garmentSewnDate(g) : g.deliveredDate;
}
// the month a tailor's wage for this garment is paid in: the month it was sewn — or, if that month
// was already closed without paying it (sewn under the old "after delivery" rule), the month now being paid
function tailorWageCountsIn(g, monthLabel){
  const qd = commissionQualifyingDate(g, true);
  if(!qd) return false;
  const m = qd.slice(0,7);
  if(m===monthLabel) return true;
  if(g.wagePaidOut) return g.wagePaidMonth===monthLabel;   // carried over and already paid in this month
  return m < monthLabel && isMonthClosed(m);
}
// a garment's wage is paid in exactly one month: once payroll has run for it, a later date change
// (re-sewn after a failed check, then passed in a later month) must not pay it a second time
// the thobes a tailor sewed in a month that is already closed without their wage: they count in the open month
function carriedWagesFor(username){
  const c = carriedIntoMonthFor(username, state.settings.currentMonth);
  return {n: c.n, amt: c.amt, days: c.days, invs: c.invs};
}
// the thobes still with a tailor at the moment of closing: if they are sewn after the close, their wage goes to the next month
function thobesStillWithTailors(){
  const out = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.status==="قص" && g.tailor) out.push(`فاتورة ${inv.number} ثوب ${inv.garments.indexOf(g)+1} — ${g.tailor}`);
  }));
  return out;
}
function garmentWagePaidElsewhere(g, monthLabel){
  return !!(g.wagePaidOut && g.wagePaidMonth && g.wagePaidMonth!==monthLabel);
}
function computeEmployeeEntitlement(user, monthLabel){
  let garmentCount = 0, commission = 0, base = 0, repairCount = 0, repairWages = 0;
  if(user.role==="خياط"){
    // external repairs: their wage (a share of the price) counts from the day they're marked جاهز
    if(typeof tailorRepairsForMonth==="function") tailorRepairsForMonth(user.username, monthLabel).forEach(r=>{ repairCount++; repairWages += repairWage(r); });
    commission += repairWages;
    state.invoices.forEach(inv=> inv.garments.forEach(g=>{
      // policy: a garment cancelled before the month is closed earns no wage — even if cutting or
      // sewing had already started. Payroll runs only at month close, so its status then decides.
      if(g.tailor!==user.username || g.status==="ملغي") return;
      if(!garmentQualifiesForCommission(g, true) || garmentWagePaidElsewhere(g, monthLabel)) return;
      if(tailorWageCountsIn(g, monthLabel)){
        garmentCount++;
        commission += tailorWageFor(g);
      }
    }));
  } else {
    state.invoices.forEach(inv=>{
      if(inv.createdBy!==user.username) return;
      inv.garments.forEach(g=>{
        if(g.status==="ملغي") return;
        if(!garmentQualifiesForCommission(g)) return;
        const qd = commissionQualifyingDate(g);
        if(qd && qd.slice(0,7)===monthLabel) garmentCount++;
      });
    });
    state.salesInvoices.forEach(inv=>{
      if(inv.recordedBy===user.username && (inv.date||"").slice(0,7)===monthLabel) garmentCount += inv.items.reduce((a,it)=>a+it.qty,0);
    });
    (state.salesReturns||[]).forEach(r=>{
      if(r.saleRecordedBy===user.username && (r.date||"").slice(0,7)===monthLabel) garmentCount -= r.lines.reduce((a,l)=>a+l.qty,0);
    });
    base = user.baseSalary||0;
    if(user.commissionEnabled) commission = garmentCount * (user.commissionRate||0);
  }
  return { base, commission, garmentCount, repairCount, repairWages, total: base+commission };
}
function runPayrollForMonth(monthLabel){
  state.users.forEach(u=>{
    const ent = computeEmployeeEntitlement(u, monthLabel);
    if(ent.total>0.001){
      let detail;
      if(u.role==="خياط") detail = ` (${ent.garmentCount} ثوب${ent.repairCount?` + ${ent.repairCount} صيانة خارجية (${ent.repairWages.toFixed(0)} ريال)`:""} — إجمالي ${ent.commission.toFixed(0)} ريال)`;
      else if(ent.commission) detail = ` (أساسي ${ent.base.toFixed(0)} + عمولة ${ent.commission.toFixed(0)} عن ${ent.garmentCount} ثوب)`;
      else detail = "";
      state.payrollLedger.push({id:Date.now()+"-"+u.username, username:u.username, type:"entitlement", amount:ent.total, date:todayStr(), monthLabel, garmentCount:ent.garmentCount, note:`استحقاق ${monthDisplay(monthLabel)}${detail}`});
      if(u.role==="خياط"){
        state.invoices.forEach(inv=> inv.garments.forEach(g=>{
          if(g.tailor===u.username && g.status!=="ملغي" && garmentQualifiesForCommission(g, true)){
            if(tailorWageCountsIn(g, monthLabel) && !garmentWagePaidElsewhere(g, monthLabel)){ g.wagePaidOut = true; g.wagePaidMonth = monthLabel; }
          }
        }));
        if(typeof tailorRepairsForMonth==="function") tailorRepairsForMonth(u.username, monthLabel).forEach(r=>{ r.wagePaidOut = true; r.wagePaidMonth = monthLabel; });
      }
    }
  });
}
function employeeBalance(username){
  return state.payrollLedger.filter(e=>e.username===username).reduce((sum,e)=> (e.type==="entitlement"||e.type==="bonus") ? sum+e.amount : sum-e.amount, 0);
}
// Advance policy: no advance until the employee's first month of work has been fully completed
// AND closed (payroll run), and only against a balance actually due to them.
// Employees added before the start date was recorded qualify once any month has been closed with
// an entitlement for them (their first month is by then necessarily behind them).
function advanceEligibility(username){
  const u = state.users.find(x=>x.username===username);
  if(!u) return {ok:false, msg:"الموظف غير موجود"};
  if(u.joinedDate){
    const firstMonth = u.joinedDate.slice(0,7);
    if(!isMonthClosed(firstMonth)) return {ok:false, msg:`ما يمكن صرف سلفة لـ${username} قبل إتمام وإقفال أول شهر عمل له (${monthDisplay(firstMonth)})`};
  } else if(!state.payrollLedger.some(e=>e.username===username && e.type==="entitlement")){
    return {ok:false, msg:`ما يمكن صرف سلفة لـ${username} قبل إقفال أول شهر له وتسجيل استحقاق (حدّد تاريخ بداية عمله من إعدادات المستخدمين)`};
  }
  const balance = employeeBalance(username);
  if(balance <= 0.01) return {ok:false, msg:`ما يمكن صرف سلفة لـ${username} — ما له رصيد مستحق حالياً`};
  return {ok:true, balance};
}
function addPayrollEntry(username, type, amount, boxId, note){
  if(amount<=0) return {ok:false,msg:"أدخل مبلغ صحيح"};
  if(type==="advance"){ const el = advanceEligibility(username); if(!el.ok) return el; }
  if(type==="deduction" && !note.trim()) return {ok:false,msg:"أدخل ملاحظة توضح سبب الخصم"};
  const balance = employeeBalance(username);
  if((type==="payment"||type==="advance") && amount - balance > 0.01) return {ok:false,msg:`المبلغ أكبر من المستحق (${balance.toFixed(0)} ريال)`};
  if(type==="payment"||type==="advance"){
    const box = findCashBox(boxId);
    if(!box) return {ok:false,msg:"اختر صندوق الدفع"};
    if(boxTotal(box) < amount) return {ok:false,msg:`الرصيد غير كافٍ بالصندوق (المتاح ${boxTotal(box).toFixed(0)} ريال)`};
    box.balance -= amount;
  }
  state.payrollLedger.push({id:newId(), username, type, amount, date:todayStr(), note, recordedBy:currentUser.username, boxId:(type==="payment"||type==="advance") ? boxId : null});
  // tailors are paid through payroll, not the expenses screen — so their pay has to draw the
  // "wages" guideline balance down here, or it only ever grew
  const payee = state.users.find(u=>u.username===username);
  if(payee && payee.role==="خياط" && (type==="payment"||type==="advance")) state.advisory.wages -= amount;
  return {ok:true};
}

