// ---------------- تقرير الدين على المحل: المستحق لكل طرف (للمدير فقط) ----------------
// يعرض الاسم والنوع والمستحق بس. النوع: شخص (الموظفين غير الخياطين)، مورد، خياط.
// من سدّد دينه بالكامل ما يظهر. الرصيد هو الرصيد الحالي المحفوظ.

const SDEBT_TYPES = [
  {v:"all", label:"الكل"},
  {v:"شخص", label:"شخص"},
  {v:"مورد", label:"مورد"},
  {v:"خياط", label:"خياط"},
];

function sdebtRows(){
  const rows = [];
  // الموظفين: الخياطين نوعهم «خياط»، والباقي «شخص»، ومستحقهم من الرواتب
  state.users.forEach(u=>{
    const type = u.role==="خياط" ? "خياط" : "شخص";
    rows.push({name:u.username, type, dues: employeeBalance(u.username) || 0});
  });
  // الموردين والدائنين: «مورد» أو «شخص» حسب نوع الجهة
  state.suppliers.forEach(sup=>{
    const type = (sup.kind||"مورد")==="مورد" ? "مورد" : "شخص";
    rows.push({name:sup.name, type, dues: sup.balance || 0});
  });
  return rows.filter(r=> r.dues > 0.01);
}

function renderShopDebtsReport(){
  const filter = $("sdebtType") ? $("sdebtType").value : "all";
  const rows = sdebtRows().filter(r=> filter==="all" || r.type===filter);
  const total = rows.reduce((a,r)=> a + r.dues, 0);
  const head = `<h2>الدين على المحل — المستحق الحالي${filter!=="all" ? ` (${esc(filter)})` : ""}</h2>`;
  // the printed table keeps all columns; the screen shows one line per party (type in the details on the phone)
  const table = `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>النوع</th><th>المستحق</th></tr></thead><tbody>${
    rows.map(r=> `<tr><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td style="font-weight:700;color:var(--loss);">${fmtSar(r.dues)} ﷼</td></tr>`).join("") ||
    `<tr><td colspan="3">لا يوجد مستحق</td></tr>`
  }</tbody></table></div>`;
  const screenTable = `<div class="table-wrap"><table class="sdebt-table lin-table"><thead><tr><th>الاسم</th><th class="debt-desk">النوع</th><th>المستحق</th><th></th></tr></thead><tbody>${
    rows.map(r=> `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${esc(r.name)}</td><td class="debt-desk">${esc(r.type)}</td><td class="amt-cell" style="font-weight:700;color:var(--loss);">${fmtSar(r.dues)} ﷼</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="4"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`النوع: ${esc(r.type)}`])}</div></td></tr>`).join("") ||
    `<tr><td colspan="4">لا يوجد مستحق</td></tr>`
  }</tbody></table></div>`;
  const summary = `<p style="font-weight:800;margin:10px 0;">إجمالي المستحق: ${fmtSar(total)} ﷼ (${rows.length} طرف)</p>`;
  $("shopDebtsReportView").innerHTML = head + screenTable + summary +
    `<button class="btn btn-ghost btn-sm" id="printShopDebtsNowBtn" style="margin-top:10px;">طباعة</button>`;
  refreshLucideIcons();
  $("printShopDebtsNowBtn").addEventListener("click", ()=> printHtml(head + table + summary));
}

// فلتر النوع بدل فلتر الفترة
$("sdebtPeriodWrap").innerHTML = `<div class="field" style="max-width:260px;"><label>النوع</label><select id="sdebtType">${
  SDEBT_TYPES.map(t=>`<option value="${t.v}">${t.label}</option>`).join("")
}</select></div>`;
$("sdebtType").addEventListener("change", renderShopDebtsReport);
$("sdebtBtn").addEventListener("click", renderShopDebtsReport);
