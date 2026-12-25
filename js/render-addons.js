// ---------------- render ----------------
function renderAll(){
  if($("goLiveResetWrap")){
    $("goLiveResetWrap").style.display = state.goLive ? "none" : "";
    $("goLiveDoneNote").style.display = state.goLive ? "" : "none";
    if(state.goLive) $("goLiveDoneNote").textContent = `بدأ التشغيل الفعلي بتاريخ ${state.goLive.at.slice(0,10)} (مسح بيانات التجربة بواسطة ${state.goLive.by}).`;
  }
  $("curMonthLbl").textContent = monthDisplay(state.settings.currentMonth);
  if($("auditFilterUser")){
    const curAuditUserFilter = $("auditFilterUser").value;
    $("auditFilterUser").innerHTML = `<option value="">الكل</option>` + state.users.map(u=>`<option value="${esc(u.username)}" ${u.username===curAuditUserFilter?"selected":""}>${esc(u.username)}</option>`).join("");
  }
  $("setPadding").value=state.settings.padding;
  $("setEmbroWage").value=state.settings.embroideryWage; $("setNextInv").value=state.settings.nextInvoiceNumber;
  $("setNextSaleInv").value=state.settings.nextSalesInvoiceNumber;
  $("setThermalWidth").value=state.settings.thermalPaperWidth;
  $("setSensitivePin").value=state.settings.sensitivePin;
  $("setMinDepositType").value = state.settings.minDepositType||"none";
  $("setMinDepositValue").value = state.settings.minDepositValue||"";
  $("minDepositValueWrap").style.display = state.settings.minDepositType==="none" ? "none" : "";
  $("depositBypassRow").style.display = state.settings.minDepositType==="none" ? "none" : "";
  $("depositBypassStatus").textContent = depositBypassStatusText();
  $("minDepositValueLabel").textContent = state.settings.minDepositType==="percent" ? "النسبة (%)"
    : state.settings.minDepositType==="cost" ? "الزيادة على تكلفة كل ثوب (ريال) — التكلفة: القماش + الحشوات + التطريز + أجرة الخياط + الملحقات" : "المبلغ (ريال)";
  $("setBankFee").value = state.settings.bankFeePercent;
  if($("setVisaFee") && document.activeElement!==$("setVisaFee")) $("setVisaFee").value = (state.settings.bankFeeVisaPercent===null || state.settings.bankFeeVisaPercent===undefined) ? "" : state.settings.bankFeeVisaPercent;
  if(typeof refreshCardTypeSelects==="function") refreshCardTypeSelects();
  $("setWaWelcome").checked = !!state.settings.waWelcomeEnabled;
  if($("setWaInvoiceMode")) $("setWaInvoiceMode").value = state.settings.waInvoiceMode==="text" ? "text" : "image";
  $("setWaPromo").value = state.settings.waPromoMessage;
  renderExpenseCategories();
  if(typeof renderHeldInvoices==="function") renderHeldInvoices();
  if(typeof renderInvoiceDraftBanner==="function") renderInvoiceDraftBanner();
  if(typeof renderSaleDraftBanner==="function") renderSaleDraftBanner();
  // an approval that arrives while the cashier has the invoice open turns «طلب تعديل» into «تعديل» right away
  if(editingId && editingPaymentIdx===null && typeof renderPaymentsList==="function") renderPaymentsList();
  if(typeof renderHeldSales==="function") renderHeldSales();
  renderFabricWidthQtyTable();
  $("setMeasureUnit").value = state.settings.measureUnit;
  $("setCommissionBasis").value = state.settings.commissionBasis||"تسليم";
  if($("setRepairWagePercent")) $("setRepairWagePercent").value = state.settings.repairWagePercent||0;
  if($("tab-repairs") && $("tab-repairs").classList.contains("active") && typeof renderRepairsList==="function") renderRepairsList();
  if($("setQcEnabled")) $("setQcEnabled").checked = !!state.settings.qcEnabled;
  if($("setPartialDeliveryApproval")) $("setPartialDeliveryApproval").checked = state.settings.partialDeliveryApproval!==false;
  if($("setCuttingCardTemplate")) $("setCuttingCardTemplate").value = state.settings.cuttingCardTemplate||"default";
  $("setLoyEarnRate").value = state.settings.loyaltyEarnRate;
  $("setLoyEarnPoints").value = state.settings.loyaltyEarnPoints>0 ? state.settings.loyaltyEarnPoints : 1;
  $("setLoyRedeemRate").value = state.settings.loyaltyRedeemRate;
  $("setLoyMinRedeem").value = state.settings.loyaltyMinRedeem;
  $("setLoySilverThreshold").value = state.settings.loyaltySilverThreshold;
  $("setLoyGoldThreshold").value = state.settings.loyaltyGoldThreshold;
  $("setLoySilverMultiplier").value = state.settings.loyaltySilverMultiplier;
  $("setLoySilverDiscount").value = state.settings.loyaltySilverDiscountPercent;
  $("setLoyGoldMultiplier").value = state.settings.loyaltyGoldMultiplier;
  $("setLoyGoldDiscount").value = state.settings.loyaltyGoldDiscountPercent;
  $("setShopName").value = state.settings.shopName;
  applyThemeMode(); renderThemeColorSettings(); // a colour changed on another device reaches this one too
  $("setShopNumber").value = state.settings.shopNumber;
  $("setCommercialReg").value = state.settings.commercialRegistration;
  $("setMunicipalLicense").value = state.settings.municipalLicense;
  $("setShopAddress").value = state.settings.shopAddress;
  $("setShopPhone").value = state.settings.shopPhone;
  $("setShopLogoPreview").innerHTML = state.settings.shopLogo ? `<img src="${state.settings.shopLogo}" style="max-width:120px;max-height:120px;border-radius:8px;border:1px solid var(--border);">` : `<p class="sub">ما فيه شعار مرفوع بعد.</p>`;
  $("setInvoiceFooter").value = state.settings.invoiceFooterText;
  $("setSaveReminderMinutes").value = state.settings.invoiceSaveReminderMinutes;
  $("setDefaultDeliveryDays").value = state.settings.defaultDeliveryDays;
  $("setCuttingOverdueDays").value = state.settings.cuttingOverdueDays;
  $("setReadyToSaleDays").value = readyToSaleDays();
  $("setReceiptTerms").value = state.settings.receiptTerms;
  $("setVatEnabled").checked = !!state.settings.vatEnabled;
  $("setEinvoiceEnabled").checked = !!state.settings.einvoiceEnabled;
  $("setVatNumber").value = state.settings.vatNumber;
  $("setShopLegalName").value = state.settings.shopLegalName;
  $("setVatRate").value = state.settings.vatRate;
  $("setPricesIncludeVat").value = state.settings.pricesIncludeVat===false ? "no" : "yes";
  if(!$("dailyDate").value) $("dailyDate").value = todayStr();

  const curInvoices = state.invoices.filter(i=>i.originMonth===state.settings.currentMonth);
  let garCount=0;
  curInvoices.forEach(inv=>{ garCount+=inv.garments.filter(g=>g.status!=="ملغي").length; });
  $("statsGrid").innerHTML = `
    <div class="stat-card count"><div class="lbl">عدد الفواتير (الشهر الحالي)</div><div class="val">${curInvoices.length}</div></div>
    <div class="stat-card count"><div class="lbl">عدد الثياب (الشهر الحالي)</div><div class="val">${garCount}</div></div>`;
  $("statsEmptyHint").style.display = curInvoices.length ? "none" : "";

  renderFixedItems();
  renderWhenVisible("tab-invoicesList", ()=> renderInvoiceLog(curInvoices), "renderInvoiceLog");
  renderClosedReports(); renderWhenVisible("tab-growth", renderGrowthReport, "renderGrowthReport"); renderWhenVisible("tab-report-search", renderSearch, "renderSearch"); renderReturnResponsibleSelect(); renderTailorReportSelector(); renderBroadcastList(); renderWhenVisible("tab-sensitiveFinancials", renderSensitiveGate, "renderSensitiveGate"); renderWhenVisible("tab-report-customers", renderCustomers, "renderCustomers"); renderWhenVisible("tab-distribution", renderPendingList, "renderPendingList"); updateFixedShareNote(); renderLegacyItems(); renderBalancesTab(); renderDebtsTab(); renderWhenVisible("tab-customerDebts", renderCustomerDebts, "renderCustomerDebts"); renderInventoryTab(); renderInventoryValuation(); renderSalesInvoicesList(); refreshSaleLineOptions(); renderAddonsList(); refreshAddonForm(); renderScanTab(); renderPayrollTab(); renderEntitlementPreview(); renderAlterationSettings(); renderAlterationsLog(); renderQcTab(); updateManualCardLabels(); renderCustomShopFields(); renderFabricOrigins(); if($("setPrintOriginOnLabel")) $("setPrintOriginOnLabel").checked = state.settings.printOriginOnLabel; renderOffers(); renderOptionLists(); renderCustomMeasurementFields(); renderOverdueDashboard(); renderOverdueDashboard("dashboardOverdue", true); renderDashboardKPIs(); renderDashboardWorkDistribution(); renderGarmentBalance(); renderShiftClosingsLog(); renderQuickMenuBar(); renderWhenVisible("tab-settingsUsers", renderQuickMenuEditor, "renderQuickMenuEditor"); renderReturnsLog(); renderPromoCodesAdmin(); renderAppliedPromoBanner(); renderVouchersTab(); renderTopExpensesReport(); renderVatLedger(); renderProductionTracking(); renderSeasonsList(); renderCustomerNameDatalist("custNameDatalist"); renderCuttingImageEditor(); applyShopBranding(); renderMailTab(); if(currentUser && currentUser.role==="مدير"){ renderUsers(); renderWhenVisible("tab-settingsUsers", renderPermissionsEditor, "renderPermissionsEditor"); }
  applyRolePermissions();
  refreshLucideIcons();
}

// the invoice log of the current month (its own function so it can wait until its tab is opened)
// the search box on top: an invoice number, a customer's name or mobile, or a voucher/receipt number —
// in this month or in every month (the archive included). Each result row has the same buttons as the log,
// plus «فتح» (the distribution screen: stages, payments, delivery)
function invoiceLogMatches(inv, q){
  if(!q) return true;
  const qd = q.replace(/\s+/g,"");
  if(String(inv.number)===q) return true;
  if((inv.customerName||"").includes(q)) return true;
  if(qd.length>=3 && /^\d+$/.test(qd) && (inv.customerMobile||"").includes(qd)) return true;
  if(/^\d+$/.test(qd) && (inv.payments||[]).some(p=> [p.voucherNo,p.cashReceiptNo,p.networkReceiptNo].some(v=> v!=null && String(v)===qd))) return true;
  return false;
}
function renderInvoiceLog(curInvoices){
  const q = (($("invLogSearch")||{}).value||"").trim(), scope = (($("invLogScope")||{}).value)||"month";
  const searching = !!q || scope==="all";
  if(searching){
    const pool = scope==="all" ? state.invoices : state.invoices.filter(i=>i.originMonth===state.settings.currentMonth);
    // the exact invoice number first, then the newest
    const found = pool.filter(i=> invoiceLogMatches(i, q)).sort((a,b)=> (String(b.number)===q) - (String(a.number)===q) || (b.date||"").localeCompare(a.date||"") || String(b.number).localeCompare(String(a.number), undefined, {numeric:true}));
    curInvoices = found.slice(0, 100);
    if($("invLogHint")) $("invLogHint").innerHTML = q ? `نتيجة البحث: <b>${found.length}</b> فاتورة${found.length>100?" — يعرض أول 100، دقّق البحث":""}${scope==="all"?" (كل الأشهر)":" (الشهر الحالي)"}` : `كل الأشهر: ${found.length} فاتورة${found.length>100?" — يعرض أحدث 100، ابحث عشان تلقى غيرها":""}`;
  } else {
    curInvoices = curInvoices || state.invoices.filter(i=>i.originMonth===state.settings.currentMonth);
    if($("invLogHint")) $("invLogHint").textContent = `فواتير الشهر الحالي (${monthDisplay(state.settings.currentMonth)}): ${curInvoices.length}`;
  }
  const body=$("invoicesBody"); body.innerHTML="";
  $("emptyState").style.display = curInvoices.length?"none":"block";
  $("emptyState").querySelector("div:last-child").textContent = searching ? "ما فيه فاتورة تطابق البحث." : "ما فيه فواتير بهذا الشهر بعد.";
  const isAdmin = currentUser && currentUser.role==="مدير";
  // an invoice's profit is for the manager and the accountant — the cashier doesn't see it
  const showProfit = !!currentUser && (currentUser.role==="مدير" || currentUser.role==="محاسب");
  if($("invProfitTh")) $("invProfitTh").style.display = showProfit ? "" : "none";
  curInvoices.forEach(inv=>{
    // the total after the invoice's discounts, so total − paid = remaining (it showed the full price)
    const gross=invoiceSaleTotal(inv), disc=invoiceDiscountTotal(inv), s=gross-disc, paid=invoicePaid(inv), rem=invoiceRemaining(inv);
    const profitData = invoiceProfitColumnData(inv);
    const tr=document.createElement("tr"); tr.className="invoice-row";
    const profitCell = !profitData ? `<span class="sub">—</span>`
      : profitData.mode==="none" ? `<span class="sub">—</span><br><span class="sub" style="font-size:10px;">لسا ما انقص — المتوقع بعد التسليم: <b class="${profitData.expected>=0?'profit-pos':'profit-neg'}">${fmtSar(profitData.expected)} ﷼</b></span>`
      : `<span class="${profitData.value>=0?'profit-pos':'profit-neg'}">${fmtSar(profitData.value)} ﷼</span><br><span class="sub" style="font-size:10px;">${profitData.mode==="expected"?"الربح المتوقع (بعد التسليم)":"الربح والخسارة (قبل التسليم)"}</span>`
        // before delivery the figure follows the payments, so a price edit doesn't move it — the expected one does
        + (profitData.mode!=="expected" && profitData.expected!==undefined ? `<br><span class="sub" style="font-size:10px;">المتوقع بعد التسليم: <b class="${profitData.expected>=0?'profit-pos':'profit-neg'}">${fmtSar(profitData.expected)} ﷼</b></span>` : "");
    const byLine = `<br><span class="sub" style="font-size:10px;">سجّلها: ${esc(inv.createdBy||"—")}${inv.lastEditedBy?` — آخر تعديل: ${esc(inv.lastEditedBy)}${inv.lastEditedAt?" "+inv.lastEditedAt.slice(0,10):""}`:""}</span>`;
    const otherMonth = inv.originMonth!==state.settings.currentMonth ? `<br><span class="sub" style="font-size:10px;">${monthDisplay(inv.originMonth)}${isMonthClosed(inv.originMonth)?" (مقفل)":""}</span>` : "";
    tr.innerHTML = `<td><b>${esc(inv.number)}</b>${otherMonth}</td><td>${esc(inv.customerName||"—")}${inv.customerMobile?`<br><span class="sub" style="font-size:10.5px;">${esc(inv.customerMobile)}</span>`:""}${byLine}</td><td>${inv.date}</td>
      <td>${fmtSar(s)} ﷼${disc>0.004?`<br><span class="sub" style="font-size:10px;">قبل الخصم ${fmtSar(gross)} — خصم ${fmtSar(disc)}</span>`:""}</td><td>${fmtSar(paid)} ﷼</td><td>${fmtSar(rem)} ﷼</td>
      ${showProfit ? `<td>${profitCell}</td>` : ""}
      <td style="white-space:nowrap;"><button class="btn btn-gold btn-sm" onclick="openInvoiceFromLog('${inv.id}')" title="فتح الفاتورة: المراحل والدفعات والتسليم">فتح</button> ${isAdmin?`<button class="btn btn-ghost btn-sm" style="color:var(--gold-soft);border-color:var(--gold-soft);" onclick="editInvoice('${inv.id}')" title="تعديل الفاتورة">تعديل</button> <button class="btn btn-ghost btn-sm" onclick="createInvoiceReturn('${inv.id}')" title="تسجيل مرتجع">مرتجع</button>`:returnRequestButtonHtml(inv)}<button class="icon-btn" onclick="editInvoiceMeasurements('${inv.id}')" title="تعديل المقاس"><i data-lucide="ruler"></i></button><button class="icon-btn" onclick="printCustomerReceipt('${inv.id}')" title="طباعة فاتورة المستفيد"><i data-lucide="printer"></i></button><button class="icon-btn" onclick="shareReceiptViaWhatsApp('${inv.id}')" title="إرسال الفاتورة واتساب"><i data-lucide="send"></i></button>${inv.einvoice?`<button class="icon-btn" onclick="showEinvoiceDetails('${inv.id}')" title="بيانات الفوترة الإلكترونية"><i data-lucide="receipt"></i></button>`:""}</td>`;
    // one row per invoice like the debts page: the line shows the number, customer, remaining and an arrow;
    // the rest (date, totals, profit, the actions and the item statuses) opens under it
    const group=document.createElement("tbody"); group.className="debt-group";
    const cells=[...tr.children]; const actionsCell=cells.pop();
    // the actions move under the line (both screens); the profit cell keeps its number, its explanation goes under the line
    const profitTd = showProfit ? cells[6] : null;
    const profitHtml = profitTd ? profitTd.innerHTML : "";
    const pNum = profitTd ? (profitTd.querySelector(":scope > span")||{outerHTML:"—"}).outerHTML : "";
    const pNote = profitTd ? profitHtml.replace(/^\s*<span[^>]*>[\s\S]*?<\/span>/, "").trim() : "";
    if(profitTd) profitTd.innerHTML = pNum;
    [2,3,4].forEach(i=>cells[i]&&cells[i].classList.add("inv-desk"));
    if(profitTd) profitTd.classList.add("inv-desk");
    actionsCell.remove();
    tr.classList.add("debt-line"); tr.setAttribute("onclick","toggleDebtRow(this)");
    tr.appendChild(Object.assign(document.createElement("td"),{className:"debt-arrow", textContent:"›"}));
    group.appendChild(tr);
    const badges = inv.garments.map(g=>{const st=STATUSES.find(x=>x.v===g.status);return `<span class="badge ${st.cls}">${st.label}${esc(g.tailor?" — "+g.tailor:"")}</span>`;}).join(" ");
    const det=document.createElement("tr"); det.className="debt-detail"; det.style.display="none";
    const phoneFacts = `<div class="debt-phone-only inv-facts">
        <div><span class="sub">التاريخ</span> ${esc(inv.date||"—")}</div>
        <div><span class="sub">إجمالي</span> ${cells[3]?cells[3].innerHTML:"—"}</div>
        <div><span class="sub">مقبوض</span> ${cells[4]?cells[4].innerHTML:"—"}</div>
        ${showProfit ? `<div><span class="sub">الربح</span> ${pNum}</div>` : ""}</div>`;
    const profitNote = showProfit && pNote ? `<div class="inv-profit-note sub" style="font-size:11.5px;margin:4px 0;">${pNote}</div>` : "";
    det.innerHTML = `<td colspan="${(showProfit?8:7)}"><div>${phoneFacts}${profitNote}<div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0;">${actionsCell.innerHTML}</div><div>${badges}</div></div></td>`;
    group.appendChild(det);
    // the rows go straight into the table body: a tbody inside the table body breaks the column alignment
    [...group.children].forEach(r=>body.appendChild(r));
  });

  refreshLucideIcons();
}
function openInvoiceFromLog(id){
  const inv = state.invoices.find(i=>i.id===id); if(!inv) return;
  switchTab("distribution");
  setTimeout(()=>{ const cur = state.invoices.find(i=>i.id===id) || inv; openDistributionInvoice(cur); showInvoiceOnly(true); }, 150);
}
// opened from the invoice log: the screen shows that invoice alone (the lists under it are hidden) and a button goes back to the log
function showInvoiceOnly(on, label, onBack){
  const tab = $("tab-distribution"); if(!tab) return;
  tab.classList.toggle("dist-focus", !!on);
  let back = $("distBackToLog");
  if(on){
    if(!back){
      back = document.createElement("button"); back.id = "distBackToLog"; back.type = "button";
      back.className = "btn btn-ghost btn-sm"; back.style.marginBottom = "10px";
      back.addEventListener("click", ()=>{ const fn = back.__onBack; if(fn) fn(); });
      $("distArea").parentNode.insertBefore(back, $("distArea"));
    }
    back.textContent = label || "رجوع إلى سجل الفواتير";
    back.__onBack = onBack || (()=> switchTab("invoicesList"));
  } else if(back) back.remove();
}
// an invoice opened from the distribution search: it shows alone, and «رجوع» brings the search results back
function openInvoiceAlone(inv){
  openDistributionInvoice(inv);
  showInvoiceOnly(true, "رجوع إلى نتائج البحث", ()=>{ showInvoiceOnly(false); searchInvoiceForDistribution({live:true}); });
}
// a screen nobody is looking at isn't redrawn on every renderAll (on an older shop computer one full
// pass took 1.5 s, and it runs after every save): it is marked and drawn when its tab is opened
const lazyRenders = new Map(); // panel id -> Map(key -> fn), the latest call per screen
function renderWhenVisible(panelId, fn, key){
  const el = $(panelId);
  if(!el || el.classList.contains("active")){ fn(); const m = lazyRenders.get(panelId); if(m) m.delete(key||"main"); return; }
  if(!lazyRenders.has(panelId)) lazyRenders.set(panelId, new Map());
  lazyRenders.get(panelId).set(key||"main", fn);
}
function flushLazyRenders(tabName){
  const id = "tab-"+tabName, m = lazyRenders.get(id);
  if(!m || !m.size) return;
  lazyRenders.delete(id);
  m.forEach(fn=>{ try{ fn(); }catch(e){ console.error("deferred render failed", e); } });
  refreshLucideIcons();
}
function renderFixedItems(){
  $("fixedItemsList").innerHTML = state.settings.fixedItems.map((it,i)=>`
    <div class="item-row" style="flex-wrap:wrap;gap:6px;">
      <input type="text" class="edit-fixed-label" data-idx="${i}" value="${esc(it.label)}" style="flex:2;min-width:100px;">
      <input type="number" class="edit-fixed-amount" data-idx="${i}" value="${it.amount}" style="flex:1;min-width:80px;">
      <button class="icon-btn" onclick="saveFixedItemEdit(${i})" title="حفظ التعديل">حفظ</button>
      <button class="icon-btn" onclick="removeFixedItem(${i})" title="حذف">حذف</button>
    </div>`).join("") ||
    `<p class="sub">ما فيه بنود بعد.</p>`;
}
function saveFixedItemEdit(i){
  const label = document.querySelector(`.edit-fixed-label[data-idx="${i}"]`).value.trim();
  const amount = parseFloat(document.querySelector(`.edit-fixed-amount[data-idx="${i}"]`).value)||0;
  if(!label){ showToast("أدخل اسم البند"); return; }
  state.settings.fixedItems[i] = {...state.settings.fixedItems[i], label, amount};
  saveState(); showToast("تم حفظ التعديل");
}
// a rent line («إيجار …») in the fixed costs gets its own landlord card (صاحب عقار) in الموردين والدائنين
function ensureRentCard(item){
  if(!item || !/[إأا]يجار/.test(item.label||"")) return;
  state.suppliers = state.suppliers||[];
  if(state.suppliers.some(s=>s.linkedFixedId===item.id)) return;
  state.suppliers.push({id:newId(), name:item.label, kind:"إيجار", balance:0, openingDebts:[], payments:[], writeOffs:[], linkedFixedId:item.id});
}
function addFixedItem(){
  const label=$("newItemLabel").value.trim(), amount=parseFloat($("newItemAmount").value)||0;
  if(!label){ showToast("أدخل اسم البند"); return; }
  const item = {id:newId(), label, amount};
  state.settings.fixedItems.push(item);
  ensureRentCard(item);
  $("newItemLabel").value=""; $("newItemAmount").value="";
  saveState(); renderAll();
}
function removeFixedItem(i){ state.settings.fixedItems.splice(i,1); saveState(); renderAll(); }
function renderCustomShopFields(){
  const el = $("customShopFieldsList");
  if(!el) return;
  el.innerHTML = state.settings.customShopFields.map((f,i)=>`<div class="item-row">
      <span>${esc(f.label)}: ${esc(f.value)}</span>
      <label style="display:flex;align-items:center;gap:4px;font-size:12px;"><input type="checkbox" class="custom-field-show" data-idx="${i}" ${f.showOnInvoice?"checked":""}> يظهر بالفاتورة</label>
      <button class="icon-btn" onclick="removeCustomShopField(${i})">حذف</button>
    </div>`).join("") || `<p class="sub">ما فيه بنود مضافة بعد.</p>`;
  document.querySelectorAll(".custom-field-show").forEach(cb=> cb.addEventListener("change", ()=>{
    state.settings.customShopFields[cb.dataset.idx].showOnInvoice = cb.checked;
    saveState(); showToast("تم التحديث");
  }));
}
function addCustomShopField(){
  const label = $("newCustomFieldLabel").value.trim();
  const value = $("newCustomFieldValue").value.trim();
  if(!label || !value){ showToast("أدخل اسم البند والقيمة"); return; }
  state.settings.customShopFields.push({id:newId(), label, value, showOnInvoice:false});
  $("newCustomFieldLabel").value=""; $("newCustomFieldValue").value="";
  saveState(); renderAll();
  showToast("تمت إضافة البند");
}
function removeCustomShopField(i){ state.settings.customShopFields.splice(i,1); saveState(); renderAll(); }

const ADVISORY_LABELS = {fabric:"الأقمشة", padding:"الحشوات", wages:"أجور الخياطين", embroidery:"التطريز"};
function renderExpenseCategories(){
  const el = $("expenseCategoriesList");
  if(!el) return;
  el.innerHTML = state.expenseCategories.map((c,i)=>{
    const subItemsHtml = (c.subItems||[]).map((s,si)=>`<div class="item-row">
        <span style="flex:1;">${esc(s.label)}</span>
        <button class="icon-btn" onclick="removeExpenseSubItem('${c.id}', ${si})">حذف</button>
      </div>`).join("") || `<p class="sub" style="margin:4px 0;">ما فيه بنود فرعية بعد.</p>`;
    return `<div class="garment-card">
      <div class="item-row"><span>${esc(c.label)}${c.advisoryKey?` — مرتبط بـ${ADVISORY_LABELS[c.advisoryKey]}`:""}${c.fixedCost?` — <b>تكلفة ثابتة</b> (محسوبة من التكاليف الثابتة بالإعدادات، ما تتكرر في التكاليف)`:""}</span>
        <span style="display:flex;gap:6px;">${c.advisoryKey?"":`<button class="icon-btn" onclick="toggleExpenseCategoryFixed(${i})">${c.fixedCost?"إلغاء: تكلفة ثابتة":"اجعله تكلفة ثابتة"}</button>`}
        <button class="icon-btn" onclick="removeExpenseCategory(${i})">حذف التصنيف</button></span></div>
      <p class="sub" style="margin:8px 0 4px;">البنود الفرعية (اختياري — لتفصيل أكثر بتقارير المصروفات)</p>
      ${subItemsHtml}
      <div class="row-2" style="margin-top:4px;">
        <div class="field" style="margin-bottom:0;"><input type="text" class="new-subitem-input" data-cat="${c.id}" placeholder="مثلاً: صيانة مكيفات"></div>
        <div class="field" style="margin-bottom:0;"><button class="btn btn-ghost btn-sm" onclick="addExpenseSubItem('${c.id}')" style="width:100%;">إضافة بند</button></div>
      </div>
    </div>`;
  }).join("") || `<p class="sub">ما فيه تصنيفات بعد.</p>`;
}
async function toggleExpenseCategoryFixed(i){
  const c = state.expenseCategories[i]; if(!c || c.advisoryKey) return;
  const turnOn = !c.fixedCost;
  if(!await showConfirm(turnOn
    ? `«${c.label}» يصير تكلفة ثابتة: مصروفاته (الماضية والجاية) ما تنحسب مرة ثانية في التكاليف، لأن الإيجار والكهرباء محسوبة من التكاليف الثابتة بالإعدادات. متأكد؟`
    : `«${c.label}» يرجع مصروف عادي: مصروفاته تنحسب في التكاليف مع التكاليف الثابتة. متأكد؟`)) return;
  c.fixedCost = turnOn;
  if(await saveState()) logAudit("expense_category_fixed_toggled", {label:c.label, fixedCost:turnOn});
  renderAll();
}
function addExpenseCategory(){
  const label=$("newCatLabel").value.trim(), pick=$("newCatAdvisory").value||null;
  if(!label){ showToast("أدخل اسم التصنيف"); return; }
  const fixedCost = pick==="__fixed__";
  state.expenseCategories.push({id:newId(), label, advisoryKey: fixedCost ? null : pick, fixedCost, subItems:[]});
  $("newCatLabel").value=""; $("newCatAdvisory").value="";
  saveState(); renderAll();
}
function removeExpenseCategory(i){ state.expenseCategories.splice(i,1); saveState(); renderAll(); }
function addExpenseSubItem(catId){
  const cat = state.expenseCategories.find(c=>c.id===catId);
  if(!cat) return;
  const inp = document.querySelector(`.new-subitem-input[data-cat="${catId}"]`);
  const label = inp.value.trim();
  if(!label){ showToast("أدخل اسم البند"); return; }
  if(!cat.subItems) cat.subItems=[];
  cat.subItems.push({id:newId(), label});
  saveState(); renderAll();
  showToast("تمت إضافة البند");
}
function removeExpenseSubItem(catId, subIdx){
  const cat = state.expenseCategories.find(c=>c.id===catId);
  if(!cat || !cat.subItems) return;
  cat.subItems.splice(subIdx,1);
  saveState(); renderAll();
}

// ---------------- addons/services ----------------
function renderAddonsList(){
  const el = $("addonsList");
  if(!el) return;
  if(!state.addonDefs.length){ el.innerHTML = `<p class="sub">ما فيه ملحقات أو خدمات مضافة بعد.</p>`; return; }
  el.innerHTML = state.addonDefs.map((a,i)=>{
    const priceTxt = a.kind==="service" ? `${(a.servicePrice||0).toFixed(0)} ريال` : (()=>{ const c=findItemCard(a.itemCardId); if(!c) return "—"; const unitPrice = c.currentCost*(1+(a.markupPercent||0)/100); return `${unitPrice.toFixed(0)} ريال (${a.qtyPerGarment||1} قطعة/ثوب)${a.markupPercent?` — هامش ${a.markupPercent}%`:""}`; })();
    return `<div class="item-row"><span>${esc(a.name)} — ${a.kind==="service"?"خدمة":"ملحق فعلي"} — ${priceTxt}</span>
      <button class="icon-btn" onclick="removeAddonDef(${i})">حذف</button></div>`;
  }).join("");
}
function refreshAddonForm(){
  $("newAddonCard").innerHTML = state.itemCards.filter(c=>c.type==="addon").map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("") || `<option value="">-- أضف ملحق فعلي من المشتريات أول --</option>`;
}
function addAddonDef(){
  const kind = $("newAddonKind").value;
  const name = $("newAddonName").value.trim();
  if(!name){ showToast("أدخل اسم الملحق أو الخدمة"); return; }
  if(kind==="service"){
    const servicePrice = parseFloat($("newAddonServicePrice").value)||0;
    state.addonDefs.push({id:newId(), name, kind:"service", servicePrice, active:true});
  } else {
    const itemCardId = $("newAddonCard").value;
    if(!itemCardId){ showToast("اختر صنف من المخزون (أضف ملحق فعلي من المشتريات أول)"); return; }
    const qtyPerGarment = parseFloat($("newAddonQty").value)||1;
    const markupPercent = parseFloat($("newAddonMarkup").value)||0;
    state.addonDefs.push({id:newId(), name, kind:"physical", itemCardId, qtyPerGarment, markupPercent, active:true});
  }
  $("newAddonName").value=""; $("newAddonServicePrice").value=""; $("newAddonMarkup").value="0";
  saveState(); renderAll();
  showToast("تمت إضافة الملحق/الخدمة");
}
function removeAddonDef(i){ state.addonDefs.splice(i,1); saveState(); renderAll(); }

// ---------------- alterations (garments returned for adjustment) ----------------
function renderSimpleStringList(containerId, stateKey, removeFnName, emptyMsg){
  const el = $(containerId);
  if(!el) return;
  const list = state[stateKey];
  el.innerHTML = list.map((v,i)=>`<div class="item-row" style="gap:6px;">
    <input type="text" class="edit-simple-str" data-key="${stateKey}" data-idx="${i}" value="${esc(v)}" style="flex:1;">
    <button class="icon-btn" onclick="saveSimpleStringEdit('${stateKey}', ${i})" title="حفظ التعديل">حفظ</button>
    <button class="icon-btn" onclick="${removeFnName}(${i})" title="حذف">حذف</button>
  </div>`).join("") || `<p class="sub">${emptyMsg}</p>`;
}
function saveSimpleStringEdit(stateKey, i){
  const inp = document.querySelector(`.edit-simple-str[data-key="${stateKey}"][data-idx="${i}"]`);
  const val = inp.value.trim();
  if(!val){ showToast("القيمة ما تقدر تكون فاضية"); return; }
  state[stateKey][i] = val;
  saveState(); showToast("تم حفظ التعديل");
}
function renderAlterationSettings(){
  const rEl = $("alterReasonsList"), pEl = $("alterResponsiblesList");
  if(!rEl) return;
  renderSimpleStringList("alterReasonsList", "alterationReasons", "removeAlterReason", "ما فيه أسباب مضافة بعد.");
  renderSimpleStringList("alterResponsiblesList", "alterationResponsibles", "removeAlterResponsible", "ما فيه خيارات مضافة بعد.");
}
function addAlterReason(){
  const v = $("newAlterReason").value.trim();
  if(!v){ showToast("أدخل سبب التعديل"); return; }
  state.alterationReasons.push(v); $("newAlterReason").value="";
  saveState(); renderAll();
}
function removeAlterReason(i){ state.alterationReasons.splice(i,1); saveState(); renderAll(); }
function addAlterResponsible(){
  const v = $("newAlterResponsible").value.trim();
  if(!v){ showToast("أدخل اسم المتسبب"); return; }
  state.alterationResponsibles.push(v); $("newAlterResponsible").value="";
  saveState(); renderAll();
}
function removeAlterResponsible(i){ state.alterationResponsibles.splice(i,1); saveState(); renderAll(); }
function renderFabricOrigins(){
  renderSimpleStringList("fabricOriginsList", "fabricOrigins", "removeFabricOrigin", "ما فيه بلدان مضافة بعد.");
}
function addFabricOrigin(){
  const v = $("newFabricOrigin").value.trim();
  if(!v){ showToast("أدخل اسم البلد"); return; }
  if(state.fabricOrigins.includes(v)){ showToast("هذا البلد مضاف مسبقاً"); return; }
  state.fabricOrigins.push(v); $("newFabricOrigin").value="";
  saveState(); renderAll();
}
function removeFabricOrigin(i){ state.fabricOrigins.splice(i,1); saveState(); renderAll(); }

// ---------------- measurement option lists (with images) ----------------
const OPTION_LISTS = [
  {key:"garmentTypes", label:"أنواع الثوب (سعودي/قطري/كويتي...)"},
  {key:"collarTypes", label:"أنواع الياقة"},
  {key:"cufflinkTypes", label:"أنواع الكبك"},
  {key:"pocketSewTypes", label:"أنواع خياطة الجيب الجانبي"},
  {key:"chestPocketTypes", label:"أنواع جيب الصدر"},
  {key:"fillingTypes", label:"أنواع الحشوة"},
  {key:"jabzourTypes", label:"أنواع الجبزور"},
  {key:"modelTypes", label:"أنواع الموديل"},
];
function renderOptionLists(){
  const el = $("optionListsContainer");
  if(!el) return;
  el.innerHTML = OPTION_LISTS.map(ol=>{
    const items = state[ol.key]||[];
    // every option's picture can be replaced in place; a thobe type also has the back view the
    // mannequin and the printed cutting card use
    const imgSlot = (it, i, field, title)=> `<label title="${title}" style="cursor:pointer;display:inline-flex;flex-direction:column;align-items:center;margin-left:6px;font-size:9px;color:var(--muted);">
        ${it[field]?`<img src="${it[field]}" style="width:32px;height:40px;object-fit:contain;border-radius:6px;border:1px solid var(--border);background:#fff;">`:`<span style="width:32px;height:40px;border:1px dashed var(--border);border-radius:6px;display:flex;align-items:center;justify-content:center;">+</span>`}
        ${title}<input type="file" accept="image/*" style="display:none;" onchange="replaceOptionImage('${ol.key}', ${i}, '${field}', this)"></label>`;
    const itemsHtml = items.map((it,i)=>`<div class="item-row">
        ${ol.key==="garmentTypes" ? imgSlot(it,i,"image","أمام")+imgSlot(it,i,"imageBack","خلف") : imgSlot(it,i,"image","الصورة")}
        <span style="flex-shrink:0;">${esc(it.code)} -</span>
        <input type="text" class="opt-rename-input" data-list="${ol.key}" data-idx="${i}" value="${esc(it.label)}" style="flex:1;min-width:0;">
        <button class="icon-btn" onclick="removeOptionListItem('${ol.key}', ${i})">حذف</button>
      </div>`).join("") || `<p class="sub">ما فيه خيارات مضافة بعد.</p>`;
    return `<div class="garment-card">
      <span class="tag">${ol.label}</span>
      <div style="margin-top:8px;">${itemsHtml}</div>
      <div class="row-3" style="margin-top:8px;">
        <div class="field"><label>الكود</label><input type="text" class="opt-code" data-list="${ol.key}" placeholder="مثلاً: 008"></div>
        <div class="field"><label>الاسم</label><input type="text" class="opt-label" data-list="${ol.key}" placeholder="اسم الخيار"></div>
        <div class="field"><label>صورة (اختياري)</label><input type="file" class="opt-image" data-list="${ol.key}" accept="image/*"></div>
      </div>
      <button class="btn btn-ghost btn-sm" onclick="addOptionListItem('${ol.key}')">إضافة خيار</button>
    </div>`;
  }).join("");
  document.querySelectorAll(".opt-rename-input").forEach(inp=> inp.addEventListener("change", ()=>{
    const list = state[inp.dataset.list];
    const item = list && list[parseInt(inp.dataset.idx)];
    if(!item) return;
    const newLabel = inp.value.trim();
    if(!newLabel){ inp.value = item.label; showToast("الاسم ما يصير فاضي"); return; }
    item.label = newLabel;
    saveState();
    showToast("تم تحديث الاسم");
  }));
}
function addOptionListItem(listKey){
  const codeInp = document.querySelector(`.opt-code[data-list="${listKey}"]`);
  const labelInp = document.querySelector(`.opt-label[data-list="${listKey}"]`);
  const imageInp = document.querySelector(`.opt-image[data-list="${listKey}"]`);
  const code = codeInp.value.trim(), label = labelInp.value.trim();
  if(!code || !label){ showToast("أدخل الكود والاسم"); return; }
  if(!state[listKey]) state[listKey]=[];
  if(state[listKey].some(o=>o.code===code)){ showToast("هذا الكود مستخدم مسبقاً بنفس القائمة"); return; }
  const file = imageInp.files[0];
  function finish(imageDataUrl){
    state[listKey].push({code, label, image: imageDataUrl||""});
    codeInp.value=""; labelInp.value=""; imageInp.value="";
    saveState(); renderAll();
    showToast("تمت إضافة الخيار");
  }
  if(file){
    if(file.size > 1024*1024){ showToast("حجم الصورة كبير — اختر أقل من 1 ميجابايت"); return; }
    const reader = new FileReader();
    reader.onload = ()=> finish(reader.result);
    reader.readAsDataURL(file);
  } else finish(null);
}
// images live inside the shop document, so an upload is scaled down first (longest side 900px) to keep
// that document well under its size limit; line drawings stay sharp at that size
function shrinkImageFile(file, maxSide){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onerror = ()=> reject(new Error("read"));
    reader.onload = ()=>{
      const img = new Image();
      img.onerror = ()=> reject(new Error("decode"));
      img.onload = ()=>{
        const scale = Math.min(1, maxSide/Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width*scale); c.height = Math.round(img.height*scale);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0,0,c.width,c.height);   // transparent PNGs print as white, not black
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
async function replaceOptionImage(listKey, idx, field, input){
  const file = input.files && input.files[0];
  const item = (state[listKey]||[])[idx];
  if(!file || !item) return;
  if(!currentUser || currentUser.role!=="مدير"){ showToast("تغيير الصور للمدير فقط"); input.value=""; return; }
  if(file.size > 8*1024*1024){ showToast("حجم الصورة أكبر من 8 ميجا"); input.value=""; return; }
  let dataUrl;
  try{ dataUrl = await shrinkImageFile(file, 900); }
  catch(e){ showToast("تعذّرت قراءة الصورة — جرّب صورة ثانية"); input.value=""; return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  item[field] = dataUrl;
  if(await saveStateWithRollback(snapshot)){
    logAudit("option_image_changed", {list:listKey, code:item.code, label:item.label, view: field==="imageBack"?"back":"front"});
    showToast(`تم تحديث ${field==="imageBack"?"صورة الخلف":"الصورة"} — ${item.label}`);
    renderAll();
  }
  input.value = "";
}
function removeOptionListItem(listKey, i){ state[listKey].splice(i,1); saveState(); renderAll(); }

// ---------------- custom flat measurement fields (extend the built-in MEASUREMENT_FIELDS list) ----------------
function renderCustomMeasurementFields(){
  const el = $("customMeasurementFieldsList");
  if(!el) return;
  el.innerHTML = (state.customMeasurementFields||[]).map((f,i)=>`<div class="item-row">
      <span style="flex:1;">${esc(f.label)}</span>
      <button class="icon-btn" onclick="removeCustomMeasurementField(${i})">حذف</button>
    </div>`).join("") || `<p class="sub">ما فيه مقاسات إضافية بعد.</p>`;
}
function addCustomMeasurementField(){
  const inp = $("newCustomMeasField");
  const label = inp.value.trim();
  if(!label){ showToast("أدخل اسم المقاس"); return; }
  if(!state.customMeasurementFields) state.customMeasurementFields=[];
  const key = "custom_"+Date.now();
  state.customMeasurementFields.push({key, label});
  inp.value="";
  saveState(); renderAll();
  showToast("تمت إضافة المقاس");
}
function removeCustomMeasurementField(i){ state.customMeasurementFields.splice(i,1); saveState(); renderAll(); }

// ---------------- promotional offers/bundles ----------------
function renderOffers(){
  const el = $("offersList");
  if(!el) return;
  el.innerHTML = state.offers.map((o,i)=>{
    const detail = o.type==="quantity_discount"
      ? `${o.requiredQty} ثياب (${o.matchBy==="origin"?"صناعة: "+esc(o.matchValue):"صنف: "+esc(findItemCard(o.matchValue)?.name||"—")}) — أقلهم سعراً بخصم ${o.discountPercent}%`
      : `عند ${o.minGarments}+ ثوب بالفاتورة — هدية: ${o.giftQty} × ${esc(findItemCard(o.giftItemCard)?.name||"—")}`;
    return `<div class="item-row"><span>${o.active?"مفعّل":"متوقف"} <b>${esc(o.name)}</b> — ${detail}</span>
      <button class="icon-btn" onclick="toggleOfferActive(${i})">${o.active?"⏸":"▶"}</button>
      <button class="icon-btn" onclick="removeOffer(${i})">حذف</button></div>`;
  }).join("") || `<p class="sub">ما فيه باقات مضافة بعد.</p>`;
  // populate dependent dropdowns
  const matchBy = $("offerMatchBy")?.value;
  if($("offerMatchValue")){
    if(matchBy==="origin") $("offerMatchValue").innerHTML = state.fabricOrigins.map(o=>`<option value="${esc(o)}">${esc(o)}</option>`).join("");
    else $("offerMatchValue").innerHTML = state.itemCards.filter(c=>(c.type==="fabric"||c.type==="product") && c.active).map(c=>`<option value="${c.id}">${esc(c.name)}${c.type==="product"?" (منتج — لفاتورة المبيعات)":""}</option>`).join("") || `<option value="">-- ما فيه أصناف --</option>`;
  }
  if($("offerGiftItem")) $("offerGiftItem").innerHTML = state.itemCards.filter(c=>c.active).map(c=>`<option value="${c.id}">${esc(c.name)} (${c.type==="fabric"?"قماش":c.type==="product"?"منتج":"ملحق"})</option>`).join("") || `<option value="">-- ما فيه أصناف --</option>`;
}
function addOffer(){
  const name = $("newOfferName").value.trim();
  const type = $("newOfferType").value;
  if(!name){ showToast("أدخل اسم الباقة"); return; }
  if(type==="quantity_discount"){
    const matchBy = $("offerMatchBy").value;
    const matchValue = $("offerMatchValue").value;
    const requiredQty = parseInt($("offerRequiredQty").value)||0;
    const discountPercent = parseFloat($("offerDiscountPercent").value)||0;
    if(!matchValue){ showToast("اختر القيمة (الصناعة أو الصنف)"); return; }
    if(requiredQty<2){ showToast("العدد المطلوب لازم يكون 2 أو أكثر"); return; }
    if(discountPercent<=0 || discountPercent>100){ showToast("أدخل نسبة خصم صحيحة"); return; }
    state.offers.push({id:newId(), name, type, matchBy, matchValue, requiredQty, discountPercent, active:true});
  } else {
    const minGarments = parseInt($("offerMinGarments").value)||1;
    const giftItemCard = $("offerGiftItem").value;
    const giftQty = parseInt($("offerGiftQty").value)||1;
    if(!giftItemCard){ showToast("اختر الصنف الهدية"); return; }
    state.offers.push({id:newId(), name, type, minGarments, giftItemCard, giftQty, active:true});
  }
  $("newOfferName").value="";
  saveState(); renderAll();
  showToast("تم إنشاء الباقة");
}
function toggleOfferActive(i){ state.offers[i].active = !state.offers[i].active; saveState(); renderAll(); }
function removeOffer(i){ state.offers.splice(i,1); saveState(); renderAll(); }
// find, among garments matching an offer's condition, the id of the cheapest one
function findCheapestMatchingGarment(garments, offer){
  const matching = garments.map((g,idx)=>({g,idx})).filter(({g})=>{
    if(g.status==="ملغي" || !g.itemCardId) return false;
    const card = findItemCard(g.itemCardId);
    if(!card) return false;
    if(offer.matchBy==="origin") return card.origin===offer.matchValue;
    return card.id===offer.matchValue;
  });
  if(matching.length < offer.requiredQty) return null;
  matching.sort((a,b)=> garmentSalePrice(a.g)-garmentSalePrice(b.g));
  return matching[0].idx;
}

function searchInvoiceForAlteration(){
  const num = $("alterInvNumber").value.trim();
  const area = $("alterArea");
  if(!num){ area.innerHTML=""; return; }
  const inv = state.invoices.find(i=>i.number===num);
  if(!inv){ area.innerHTML = `<p class="sub">ما فيه فاتورة بهذا الرقم.</p>`; return; }
  area.innerHTML = `<div class="stitch"></div><h3 style="font-size:14px;margin:0 0 10px;">فاتورة ${esc(inv.number)} — ${esc(inv.customerName||"")}</h3>` +
    inv.garments.map((g,i)=>{
      const pending = state.alterations.find(a=>a.invoiceId===inv.id && a.garmentIndex===i && a.status==="pending");
      const notDelivered = g.status!=="تسليم";
      return `<div class="garment-card">
        <span class="tag">ثوب ${i+1} — ${esc(g.fabricType)}</span>
        <p class="sub" style="margin:6px 0;">الخياط: ${esc(g.tailor||"—")} — الحالة: ${STATUSES.find(s=>s.v===g.status)?.label||g.status}</p>
        ${notDelivered ? `<p class="locked-note">هذا الثوب لسا ما انسلّم للمستفيد — التعديل يخص الثياب المُسلَّمة بس.</p>` : pending ? `<p style="color:var(--gold-soft);font-weight:700;">معاد للتعديل حالياً — بانتظار الخياط (${esc(pending.reason)}) — رقم التعديل: ${pending.alterationNumber}</p>
          <div class="actions-row" style="margin-top:0;"><button class="btn btn-gold btn-sm" onclick="printAlterationInvoice('${pending.id}')">طباعة فاتورة التعديل #${pending.alterationNumber}</button>
          <button class="btn btn-ghost btn-sm" onclick="document.getElementById('altMeas_p${i}').style.display=''">تعديل المقاسات</button>
          <button class="btn btn-ghost btn-sm" onclick="printCuttingCard('${inv.id}', ${i})">عرض كرت المقاسات</button></div>
          <div id="altMeas_p${i}" style="display:none;">${altMeasEditorHtml(g, "p"+i)}<button class="btn btn-gold btn-sm" onclick="saveAlterationMeasurements('${pending.id}', 'p${i}')">حفظ تعديل المقاسات</button></div>` : `
        <button class="btn btn-ghost btn-sm" onclick="printCuttingCard('${inv.id}', ${i})" style="margin-bottom:8px;">عرض كرت المقاسات الأصلي</button>
        <div class="row-2">
          <div class="field"><label>سبب التعديل</label><select class="alter-reason" data-idx="${i}">${state.alterationReasons.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join("")||`<option value="">-- أضف أسباب من الإعدادات --</option>`}</select></div>
          <div class="field"><label>المتسبب</label><select class="alter-responsible" data-idx="${i}">${state.alterationResponsibles.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join("")}</select></div>
        </div>
        <div class="field"><label>ملاحظات التعديل / المقاسات المطلوب تغييرها</label><input type="text" class="alter-notes" data-idx="${i}" placeholder="مثلاً: تقصير الطول 2 سم"></div>
        <div id="altMeas_n${i}">${altMeasEditorHtml(g, "n"+i)}</div>
        <button class="btn btn-gold btn-sm" onclick="submitAlteration('${inv.id}', ${i})">تسجيل الاستلام للتعديل وطباعة فاتورته</button>`}
      </div>`;
    }).join("");
}
async function submitAlteration(invId, idx){
  const inv = state.invoices.find(i=>i.id===invId); if(!inv) return;
  const g = inv.garments[idx];
  if(!g || g.status!=="تسليم"){ showToast("هذا الثوب لسا ما انسلّم — التعديل يخص الثياب المُسلَّمة بس"); return; }
  if(state.alterations.some(a=>a.invoiceId===invId && a.garmentIndex===idx && a.status==="pending")){ showToast("هذا الثوب معاد للتعديل حالياً — ما يمكن تسجيله مرة ثانية قبل ما يخلص"); return; }
  const reasonSel = document.querySelector(`.alter-reason[data-idx="${idx}"]`);
  const respSel = document.querySelector(`.alter-responsible[data-idx="${idx}"]`);
  const notesInp = document.querySelector(`.alter-notes[data-idx="${idx}"]`);
  const reason = reasonSel ? reasonSel.value : "";
  const responsible = respSel ? respSel.value : "";
  if(!reason){ showToast("اختر سبب التعديل (أضف أسباب من الإعدادات لو القائمة فاضية)"); return; }
  if(!responsible){ showToast("اختر المتسبب"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  const changes = applyAltMeasEditor(g, "n"+idx);
  const alt = {
    id: newId(), alterationNumber: state.settings.nextAlterationNumber, invoiceId: invId, invoiceNumber: inv.number, garmentIndex: idx,
    reason, responsible, notes: notesInp?notesInp.value.trim():"", measurementChanges: changes,
    status:"pending", dateReceived: todayStr(), recordedBy: currentUser.username, dateCompleted: null,
  };
  state.alterations.push(alt);
  state.settings.nextAlterationNumber++;
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("alteration_received", {alterationNumber:alt.alterationNumber, invoiceNumber:inv.number, garmentIdx:idx, reason, responsible, measurementChanges:changes.length});
  showToast(`تم تسجيل التعديل رقم ${alt.alterationNumber}${changes.length?` — وتحديث ${changes.length} مقاس بكرت الثوب`:""}`);
  searchInvoiceForAlteration();
  printAlterationInvoice(alt.id);
}
// ---- the garment's measurement card, editable right inside the alteration flow ----
// Saving writes the new values onto the garment itself (so its cutting card, and the customer's
// measurements offered on their next order, are the corrected ones) and keeps old → new on the
// alteration record for its printed invoice.
function altMeasEditorHtml(g, key){
  const m = g.measurements || {};
  const val = k=> (m[k]!==undefined && m[k]!==null) ? m[k] : "";
  return `<div class="alt-meas" data-key="${key}" style="background:var(--surface2);border:1px solid var(--border);border-radius:10px;padding:10px;margin:8px 0;">
    <b style="font-size:13px;">كرت المقاسات — عدّل المقاس المطلوب مباشرة</b>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px;margin-top:8px;">
      ${MEASUREMENT_FIELDS.map(f=>`<div class="field" style="margin-bottom:0;"><label style="font-size:11px;">${esc(f.label)}</label><input type="text" inputmode="decimal" class="am-field" data-key="${f.key}" value="${val(f.key)}" placeholder="—"></div>`).join("")}
      ${MEASUREMENT_CHOICE_FIELDS.map(f=>{ const list = state[f.listKey]||[]; const cur = m[f.key]||"";
        return `<div class="field" style="margin-bottom:0;"><label style="font-size:11px;">${esc(f.label)}</label><select class="am-choice" data-key="${f.key}"><option value="">—</option>${list.map(o=>`<option value="${esc(o.code)}" ${o.code===cur?"selected":""}>${esc(o.code)} - ${esc(o.label)}</option>`).join("")}</select></div>`; }).join("")}
    </div>
    <div class="field" style="margin:8px 0 0;"><label style="font-size:11px;">ملاحظات المقاس</label><input type="text" class="am-notes" value="${esc(g.measurementNotes||"")}"></div>
  </div>`;
}
function applyAltMeasEditor(g, key){
  const box = document.querySelector(`.alt-meas[data-key="${key}"]`);
  if(!box) return [];
  const m = Object.assign({}, g.measurements||{});
  const changes = [];
  const labelOf = k=> (MEASUREMENT_FIELDS.find(f=>f.key===k)||MEASUREMENT_CHOICE_FIELDS.find(f=>f.key===k)||{label:k}).label;
  box.querySelectorAll(".am-field").forEach(inp=>{
    const k = inp.dataset.key, oldV = parseMeasureValue(m[k]), newV = parseMeasureValue(inp.value); // 17.51.1 stays text
    if(String(oldV)!==String(newV)){ changes.push({key:k, label:labelOf(k), from:oldV, to:newV}); if(newV===null) delete m[k]; else m[k]=newV; }
  });
  box.querySelectorAll(".am-choice").forEach(sel=>{
    const k = sel.dataset.key, oldV = m[k]||"", newV = sel.value;
    if(oldV!==newV){ changes.push({key:k, label:labelOf(k), from:oldV||null, to:newV||null}); if(newV) m[k]=newV; else delete m[k]; }
  });
  const notesInp = box.querySelector(".am-notes");
  if(notesInp && notesInp.value.trim()!==(g.measurementNotes||"")){ changes.push({key:"measurementNotes", label:"ملاحظات المقاس", from:g.measurementNotes||null, to:notesInp.value.trim()||null}); g.measurementNotes = notesInp.value.trim(); }
  g.measurements = m;
  return changes;
}
async function saveAlterationMeasurements(altId, key){
  const a = state.alterations.find(x=>x.id===altId); if(!a || a.status!=="pending"){ showToast("هذا التعديل ما عاد مفتوح"); return; }
  const inv = state.invoices.find(i=>i.id===a.invoiceId); const g = inv && inv.garments[a.garmentIndex];
  if(!g) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  const changes = applyAltMeasEditor(g, key);
  if(!changes.length){ showToast("ما فيه أي تغيير بالمقاسات"); return; }
  a.measurementChanges = (a.measurementChanges||[]).concat(changes);
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("alteration_measurements_changed", {alterationNumber:a.alterationNumber, invoiceNumber:a.invoiceNumber, changes:changes.length});
  showToast(`تم تحديث ${changes.length} مقاس — اطبع فاتورة التعديل من جديد لو تبيها بالمقاسات الجديدة`);
  searchInvoiceForAlteration();
}
// ---- alteration invoice: its own sequential number, printed for the tailor with what to change ----
async function printAlterationInvoice(altId){
  const a = state.alterations.find(x=>x.id===altId); if(!a) return;
  const inv = state.invoices.find(i=>i.id===a.invoiceId); const g = inv && inv.garments[a.garmentIndex];
  const s = state.settings;
  const fmt = v=> v===null || v===undefined || v==="" ? "—" : esc(String(v));
  const changes = a.measurementChanges||[];
  const m = (g && g.measurements) || {};
  const allMeas = MEASUREMENT_FIELDS.filter(f=>m[f.key]!==undefined && m[f.key]!==null && m[f.key]!=="");
  const html = `<div style="font-family:inherit;direction:rtl;padding:6px;max-width:190mm;margin:auto;">
    <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;">
      <h3 style="margin:0;">${esc(s.shopName||"—")}</h3>
      <h2 style="margin:4px 0;">فاتورة تعديل رقم ${a.alterationNumber}</h2>
      <div style="font-size:12px;">مرتبطة بفاتورة التفصيل رقم ${esc(a.invoiceNumber)} — تاريخ الاستلام ${a.dateReceived}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:8px;">
      <tr><td style="padding:3px;"><b>المستفيد:</b> ${fmt(inv&&inv.customerName)}</td><td style="padding:3px;"><b>الجوال:</b> ${fmt(inv&&inv.customerMobile)}</td></tr>
      <tr><td style="padding:3px;"><b>الثوب:</b> ${a.garmentIndex+1} — ${fmt(g&&g.fabricType)} (${fmt(g&&g.category)})</td><td style="padding:3px;"><b>الخياط الأصلي:</b> ${fmt(g&&g.tailor)}</td></tr>
      <tr><td style="padding:3px;"><b>سبب التعديل:</b> ${fmt(a.reason)}</td><td style="padding:3px;"><b>المتسبب:</b> ${fmt(a.responsible)}</td></tr>
      <tr><td colspan="2" style="padding:3px;"><b>ملاحظات:</b> ${fmt(a.notes)}</td></tr>
    </table>
    <h4 style="margin:8px 0 4px;">المقاسات المطلوب تعديلها</h4>
    ${changes.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;" border="1"><thead><tr><th style="padding:3px;">المقاس</th><th style="padding:3px;">كان</th><th style="padding:3px;">يصير</th></tr></thead><tbody>
      ${changes.map(c=>`<tr><td style="padding:3px;">${esc(c.label)}</td><td style="padding:3px;text-align:center;">${fmt(c.from)}</td><td style="padding:3px;text-align:center;font-weight:800;">${fmt(c.to)}</td></tr>`).join("")}</tbody></table>`
      : `<p style="font-size:12px;">ما فيه تغيير بالمقاسات — راجع الملاحظات أعلاه.</p>`}
    ${allMeas.length ? `<h4 style="margin:10px 0 4px;">كرت المقاسات الحالي</h4><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:2px 10px;font-size:11px;">${allMeas.map(f=>`<div>${esc(f.label)}: <b>${esc(String(m[f.key]))}</b></div>`).join("")}</div>` : ""}
    <div style="text-align:center;margin-top:12px;"><svg id="alterationBarcodeHolder"></svg><div style="font-size:10px;">امسح رقم الفاتورة بعد إنهاء التعديل</div></div>
    <div style="display:flex;justify-content:space-between;margin-top:14px;font-size:12px;"><span>استلم: ${fmt(a.recordedBy)}</span><span>توقيع الخياط: ..................</span></div>
  </div>`;
  $("dynamicPageSize").textContent = "@media print{ @page{ size:A4; margin:10mm; } }";
  $("printArea").innerHTML = html;
  try{ await loadBarcodeLib(); if(window.JsBarcode) window.JsBarcode("#alterationBarcodeHolder", a.invoiceNumber, {format:"CODE128", width:1.6, height:36, fontSize:11, margin:2}); }catch(e){ console.error(e); }
  setTimeout(()=> safePrint(), 250);
}
function renderAlterationsLog(){
  const el = $("alterationsLog");
  if(!el) return;
  const query = ($("alterLogSearch")?.value||"").trim().toLowerCase();
  let rows = state.alterations.slice().reverse();
  if(query){
    rows = rows.filter(a=>{
      const inv = state.invoices.find(i=>i.id===a.invoiceId);
      const garmentTailor = inv && inv.garments[a.garmentIndex] ? (inv.garments[a.garmentIndex].tailor||"") : "";
      return a.responsible.toLowerCase().includes(query) || garmentTailor.toLowerCase().includes(query);
    });
  }
  if(!rows.length){ el.innerHTML = `<p class="sub">${query?"ما فيه نتائج مطابقة.":"ما فيه ثياب معادة للتعديل مسجّلة بعد."}</p>`; return; }
  const cols = [
    {h:"التعديل", vis:true}, {h:"الحالة", vis:true}, {h:"السبب", vis:false}, {h:"المتسبب", vis:false},
    {h:"الخياط الأصلي", vis:false}, {h:"تاريخ الاستلام", vis:false}, {h:"ملاحظات / المقاسات", vis:false}, {h:"طباعة", vis:false}
  ];
  el.innerHTML = qcLineTable(cols, rows.map(a=>{
    const inv = state.invoices.find(i=>i.id===a.invoiceId);
    const garmentTailor = inv && inv.garments[a.garmentIndex] ? (inv.garments[a.garmentIndex].tailor||"—") : "—";
    const statusTxt = a.status==="pending" ? `<span style="color:var(--gold-soft);">بانتظار الخياط</span>` : `<span style="color:var(--profit);white-space:nowrap;">تم — <span dir="ltr" style="unicode-bidi:isolate;">${a.dateCompleted||"—"}</span></span>`;
    const notesTxt = [a.notes?`ملاحظات: ${esc(a.notes)}`:"", (a.measurementChanges||[]).length ? `تعديل المقاسات: ${a.measurementChanges.map(c=>`${esc(c.label)} ${c.from??"—"} ← ${c.to??"—"}`).join("، ")}` : ""].filter(Boolean).join(" — ") || "—";
    const btns = `<div class="actions-row" style="margin-top:0;"><button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); printAlterationInvoice('${a.id}')">طباعة فاتورة التعديل</button>${inv ? `<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); printCuttingCard('${inv.id}', ${a.garmentIndex})">عرض كرت المقاسات</button>` : ""}</div>`;
    return {
      cells:[`<span style="white-space:nowrap;">#${a.alterationNumber||"—"} — ${esc(a.invoiceNumber)} — ثوب ${a.garmentIndex+1}</span>`, statusTxt,
        esc(a.reason), esc(a.responsible), esc(garmentTailor), `<span style="white-space:nowrap;">${ltrDates(a.dateReceived||"—")}</span>`, notesTxt, btns],
      detail:[`السبب: ${esc(a.reason)}`, `المتسبب: ${esc(a.responsible)}`, `الخياط الأصلي: ${esc(garmentTailor)}`, `استُلم بتاريخ: ${a.dateReceived||"—"}`, notesTxt!=="—"?notesTxt:"", btns]
    };
  }), "alter-log-table");
}

function addLegacyItem(){
  const name = $("legName").value.trim();
  const mobile = $("legMobile").value.trim();
  const desc = $("legDesc").value.trim();
  const count = parseInt($("legCount").value)||1;
  const remaining = parseFloat($("legRemaining").value)||0;
  const notes = $("legNotes").value.trim();
  if(!name){ showToast("أدخل اسم المستفيد"); return; }
  if(!mobile || !/^[0-9]{10}$/.test(mobile)){ showToast("رقم الجوال لازم يكون 10 أرقام بالضبط"); return; }
  if(!desc){ showToast("أدخل وصف القطعة"); return; }
  state.legacyItems.push({id:newId(), name, mobile, desc, count, deliveredCount:0, remaining, notes, status:"جاهز", addedDate:todayStr(), deliveredDate:null});
  saveState(); renderAll();
  $("legName").value=""; $("legMobile").value=""; $("legDesc").value=""; $("legCount").value=""; $("legRemaining").value=""; $("legNotes").value="";
  showToast("تمت الإضافة للجرد الافتتاحي");
}
let legacyDeliverTargetId = null;
function openLegacyDeliverModal(id){
  const item = state.legacyItems.find(x=>x.id===id);
  if(!item) return;
  const remainingCount = item.count - (item.deliveredCount||0);
  if(remainingCount<=0) return;
  legacyDeliverTargetId = id;
  $("legDeliverItemLabel").textContent = `${item.name} — ${item.desc} (متبقي ${remainingCount} من ${item.count})`;
  $("legDeliverQtyInput").value = remainingCount;
  $("legDeliverQtyInput").max = remainingCount;
  // the amounts are typed by the user — a pre-filled remaining got saved as cash without anyone counting it
  $("legDeliverAmountInput").value = ""; $("legDeliverAmountInput").placeholder = item.remaining>0 ? `المتبقي ${fmtSar(item.remaining)}` : "0";
  $("legDeliverNetworkInput").value = ""; $("legDeliverReceipt").value = "";
  $("legDeliverCardType").innerHTML = cardTypeOptionsHtml();
  $("legDeliverNetworkWrap").style.display = "none";
  $("legacyDeliverModalOverlay").classList.remove("hidden");
}
function closeLegacyDeliverModal(){ $("legacyDeliverModalOverlay").classList.add("hidden"); legacyDeliverTargetId=null; }
async function confirmLegacyDeliver(){
  const item = state.legacyItems.find(x=>x.id===legacyDeliverTargetId);
  if(!item) return;
  const remainingCount = item.count - (item.deliveredCount||0);
  const qty = parseInt($("legDeliverQtyInput").value)||0;
  // the amount is split cash / network like every other payment — it was one amount, always put in the cash box
  const cashReceived = Math.max(0, parseFloat($("legDeliverAmountInput").value)||0);
  const networkReceived = Math.max(0, parseFloat($("legDeliverNetworkInput").value)||0);
  const networkReceiptNo = $("legDeliverReceipt").value.trim();
  const amountReceived = Math.round((cashReceived + networkReceived)*100)/100;
  if(networkReceived>0 && !networkReceiptNo){ showToast("أدخل رقم إيصال الشبكة"); return; }
  if(qty<=0 || qty>remainingCount){ showToast(`أدخل كمية صحيحة (1 إلى ${remainingCount})`); return; }
  if(amountReceived>item.remaining+0.01){ showToast(`المبلغ أكبر من المتبقي (${fmtSar(item.remaining)} ريال)`); return; }
  const newRemaining = Math.max(0, item.remaining - amountReceived);
  const isAdmin = currentUser.role==="مدير";
  if(newRemaining>0.01){
    if(!isAdmin){ showToast(`لازم تحصّل كامل المبلغ المتبقي (${fmtSar(item.remaining)} ريال) قبل التسليم`); return; }
    closeLegacyDeliverModal(); // close first — two modal-overlay elements stacking at once makes the nested confirm unclickable
    if(!await showConfirm(`بعد استلام ${amountReceived.toFixed(0)} ريال، بيفضل متبقي ${newRemaining.toFixed(0)} ريال. تسليم بدين كمدير؟`)) return;
  }
  const snapshot = JSON.parse(JSON.stringify(state));
  item.remaining = newRemaining;
  item.deliveredCount = (item.deliveredCount||0) + qty;
  item.lastDeliveryDate = todayStr();
  if(amountReceived>0.01){
    const payment = {id:newId(), itemId:item.id, amount:amountReceived, cash:cashReceived, network:networkReceived,
      networkReceiptNo: networkReceived>0 ? networkReceiptNo : "", cardType: networkReceived>0 ? readCardType("legDeliverCardType") : undefined,
      cashReceiptNo: cashReceived>0 ? nextVoucherNo() : null, date:todayStr(), recordedBy:currentUser.username};
    state.legacyPayments.push(payment);
    applyPaymentToBalances(payment); // cash to the cash box, network (less the card fee) to the network box
  }
  if(item.deliveredCount>=item.count){ item.status="تم التسليم"; item.deliveredDate=todayStr(); }
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("legacy_item_delivered", {itemName:item.name, qty, amountReceived, cash:cashReceived, network:networkReceived});
  closeLegacyDeliverModal();
  showToast(item.status==="تم التسليم" ? "تم تسليم كامل القطع" : `تم تسليم ${qty} — متبقي ${item.count-item.deliveredCount}`);
}
function renderLegacyItems(){
  const tbody=$("legacyBody");
  // amounts as "1,250 ريال"
  const money = v => Number(v||0).toLocaleString("en-US",{maximumFractionDigits:2}) + " ريال";
  // one line per item (name, count, status, arrow); the mobile, description and remaining amount show under it on the phone,
  // the notes show on both screens, and the delivery button shows under a line that is not delivered yet
  tbody.innerHTML = state.legacyItems.slice().reverse().map(x=>{
    const done = x.status==="تم التسليم";
    const hasNotes = !!(x.notes && String(x.notes).trim());
    // a delivered item with no notes has nothing to open on the computer: no arrow and no empty space
    const emptyOnDesk = done && !hasNotes;
    const remainingTxt = x.remaining ? money(x.remaining) : "—";
    const phoneFacts = `<div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`الجوال: ${esc(x.mobile)}`, `الوصف: ${esc(x.desc)}`, `متبقٍ: ${remainingTxt}`])}</div>`;
    const notesLine = hasNotes ? `<div style="font-size:12px;color:var(--muted);margin-bottom:6px;">ملاحظات: ${esc(x.notes)}</div>` : "";
    const btn = !done ? `<button class="btn btn-ghost btn-sm" onclick="openLegacyDeliverModal('${x.id}')">تسليم</button>` : "";
    return `<tr class="debt-line${emptyOnDesk?" leg-empty-desk":""}" onclick="toggleDebtRow(this)">
    <td>${esc(x.name)}</td><td class="debt-desk">${esc(x.mobile)}</td><td class="debt-desk">${esc(x.desc)}</td><td>${x.deliveredCount||0} / ${x.count}</td><td class="debt-desk amt-cell">${remainingTxt}</td>
    <td><span class="badge ${done?"b-done":"b-new"}">${x.status}</span></td><td class="debt-arrow">›</td>
  </tr>
  <tr class="debt-detail${emptyOnDesk?" leg-empty-desk":""}" style="display:none;"><td colspan="7">${phoneFacts}${notesLine}${btn}</td></tr>`;}).join("");
  $("legacyEmptyState").style.display = state.legacyItems.length?"none":"block";
}
function typeLabel(t){ return t==="cash"?"كاش":"شبكة"; }

// ---------------- quality check (optional, settings → finance) ----------------
// When enabled, a garment the tailor marked "تم التفصيل" only becomes "جاهز" after passing the check.
// A failed check sends it back to the SAME tailor (status back to قص) with the reason and who's
// responsible recorded; the tailor re-scans it as "تم التفصيل" once fixed and it's checked again.
function qcAwaitingGarments(){
  const rows = [];
  state.invoices.forEach(inv=> inv.garments.forEach((g,idx)=>{ if(g.status==="تفصيل") rows.push({inv, g, idx}); }));
  return rows;
}
function loadQcInvoice(num){
  const wrap = $("qcGarments");
  if(!num){ showToast("أدخل رقم الفاتورة"); return; }
  const inv = state.invoices.find(i=>i.number===num);
  if(!inv){ wrap.innerHTML = ""; showToast("ما فيه فاتورة بهذا الرقم"); return; }
  const reasons = state.alterationReasons||[];
  const people = state.users.map(u=>u.username);
  const rows = inv.garments.map((g,idx)=>{
    const st = STATUSES.find(s=>s.v===g.status)?.label || g.status;
    const head = `<span class="tag">ثوب ${idx+1} — ${esc(g.fabricType||"—")} (${esc(g.category||"")}) — الخياط: ${esc(g.tailor||"—")}</span>`;
    if(g.status!=="تفصيل") return `<div class="garment-card">${head}<p class="sub" style="margin:6px 0 0;">الحالة: ${st}${g.qcReturnedTo?` — راجع للخياط ${esc(g.qcReturnedTo)} للإصلاح`:""}${g.qcPassedDate?` — اجتاز الفحص ${g.qcPassedDate}`:""}</p></div>`;
    return `<div class="garment-card">${head}
      <p class="sub" style="margin:6px 0;">ينتظر الفحص${g.qcRejections?` — مرفوض سابقاً ${g.qcRejections} مرة وتم إصلاحه`:""}</p>
      <div class="actions-row" style="margin-top:0;"><button class="btn btn-gold btn-sm" onclick="qcPass('${inv.id}', ${idx})">✅ اجتاز الفحص — جاهز</button>
      <button class="btn btn-ghost btn-sm" onclick="document.getElementById('qcRejectForm${idx}').style.display=''">❌ رفض وإرجاع للخياط</button></div>
      <div id="qcRejectForm${idx}" style="display:none;margin-top:8px;">
        <div class="row-2">
          <div class="field"><label>سبب الرفض</label>${reasons.length ? `<select class="qc-reason" data-idx="${idx}"><option value="">-- اختر --</option>${reasons.map(r=>`<option value="${esc(r)}">${esc(r)}</option>`).join("")}</select>` : `<input type="text" class="qc-reason" data-idx="${idx}" placeholder="مثلاً: خياطة الكم غير مستوية">`}</div>
          <div class="field"><label>المتسبّب</label><select class="qc-responsible" data-idx="${idx}">${people.map(u=>`<option value="${esc(u)}" ${u===g.tailor?"selected":""}>${esc(u)}</option>`).join("")}</select></div>
        </div>
        <div class="field"><label>ملاحظة للخياط (اختياري)</label><input type="text" class="qc-notes" data-idx="${idx}"></div>
        <button class="btn btn-danger btn-sm" onclick="qcReject('${inv.id}', ${idx})">تأكيد الرفض — يرجع للخياط ${esc(g.tailor||"")}</button>
      </div></div>`;
  }).join("");
  wrap.innerHTML = `<p class="sub" style="margin:0 0 8px;">فاتورة ${esc(inv.number)} — ${esc(inv.customerName||"—")}</p>` + rows;
}
async function qcPass(invId, idx){
  if(!state.settings.qcEnabled){ showToast("فحص الجودة غير مفعّل"); return; }
  const inv = state.invoices.find(i=>i.id===invId); const g = inv && inv.garments[idx];
  if(!g || g.status!=="تفصيل"){ showToast("هذا الثوب ما عاد ينتظر الفحص"); loadQcInvoice(inv?inv.number:""); return; }
  const waPopup = openReadyWaPopup(inv);
  const snapshot = JSON.parse(JSON.stringify(state));
  g.status = "جاهز";
  if(!g.readyDate) g.readyDate = todayStr();
  if(!g.qcPassedDate) g.qcPassedDate = todayStr(); // first pass only — a garment's wage date never moves again
  g.qcBy = currentUser.username;
  state.qcLog.push({id:newId(), date:todayStr(), invoiceId:inv.id, invoiceNumber:inv.number, garmentIndex:idx, tailor:g.tailor||"", result:"pass", by:currentUser.username, afterRepair:!!g.qcRejections});
  if(!await saveStateWithRollback(snapshot)){ if(waPopup) waPopup.close(); return; }
  logAudit("qc_passed", {invoiceNumber:inv.number, garmentIdx:idx, tailor:g.tailor||""});
  showToast(`ثوب ${idx+1} اجتاز الفحص وصار جاهز`);
  finishReadyWaPopup(waPopup, "qcWaReadyBanner", inv);
  loadQcInvoice(inv.number);
}
async function qcReject(invId, idx){
  if(!state.settings.qcEnabled){ showToast("فحص الجودة غير مفعّل"); return; }
  const inv = state.invoices.find(i=>i.id===invId); const g = inv && inv.garments[idx];
  if(!g || g.status!=="تفصيل"){ showToast("هذا الثوب ما عاد ينتظر الفحص"); loadQcInvoice(inv?inv.number:""); return; }
  const reason = (document.querySelector(`.qc-reason[data-idx="${idx}"]`)?.value||"").trim();
  const responsible = document.querySelector(`.qc-responsible[data-idx="${idx}"]`)?.value||"";
  const notes = (document.querySelector(`.qc-notes[data-idx="${idx}"]`)?.value||"").trim();
  if(!reason){ showToast("اختر أو اكتب سبب الرفض"); return; }
  if(!g.tailor){ showToast("هذا الثوب ما عليه خياط مسجّل — ما يمكن إرجاعه"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  g.status = "قص";                     // back on the tailor's bench
  g.qcReturnedTo = g.tailor;           // only this tailor can re-scan it as "تم التفصيل"
  g.qcRejections = (g.qcRejections||0) + 1;
  if(g.wagePaidOut && !g.wagePaidMonth) g.wagePaidMonth = "سابق"; // already paid before this check existed — never pay again
  state.qcLog.push({id:newId(), date:todayStr(), invoiceId:inv.id, invoiceNumber:inv.number, garmentIndex:idx, tailor:g.tailor, result:"reject", reason, responsible, notes, by:currentUser.username});
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("qc_rejected", {invoiceNumber:inv.number, garmentIdx:idx, tailor:g.tailor, reason, responsible});
  showToast(`تم رفض ثوب ${idx+1} وإرجاعه للخياط ${g.tailor}`);
  loadQcInvoice(inv.number);
}
// one line per row: the visible columns stay on the line, the rest (and the actions) open under it on the phone
function qcLineTable(cols, rows, cls){
  const head = cols.map(c=>`<th class="${c.vis?"":"debt-desk"}">${c.h}</th>`).join("");
  const body = rows.map(r=>`<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)">${
      cols.map((c,i)=>`<td class="${c.vis?"":"debt-desk"}">${r.cells[i]}</td>`).join("")
    }<td class="debt-arrow">›</td></tr>
    <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="${cols.length+1}"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack(r.detail)}</div></td></tr>`).join("");
  return `<div class="table-wrap"><table class="${cls} lin-table"><thead><tr>${head}<th></th></tr></thead><tbody>${body}</tbody></table></div>`;
}
function renderQcTab(){
  if(!$("qcQueue") || !currentUser) return;
  const on = !!state.settings.qcEnabled;
  $("qcDisabledNote").style.display = on ? "none" : "";
  $("qcWorkArea").style.display = on ? "" : "none";
  if(!on) return;
  const waiting = qcAwaitingGarments();
  $("qcQueue").innerHTML = waiting.length ? qcLineTable([
      {h:"الفاتورة", vis:true}, {h:"الثوب", vis:true}, {h:"الخياط", vis:false}, {h:"تم التفصيل", vis:false}, {h:"", vis:true}
    ], waiting.map(({inv,g,idx})=>({
      cells:[`<span style="white-space:nowrap;">${esc(inv.number)}</span>`, `${idx+1} — ${esc(g.fabricType||"")}${g.qcRejections?` <span style="color:var(--gold-soft);">(بعد إصلاح)</span>`:""}`, esc(g.tailor||"—"), esc(g.tailorCompletedDate||"—"), `<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); document.getElementById('qcInvNumber').value='${esc(inv.number)}'; loadQcInvoice('${esc(inv.number)}');">فحص</button>`],
      detail:[`الخياط: ${esc(g.tailor||"—")}`, `تم التفصيل: ${g.tailorCompletedDate||"—"}`]
    })), "qc-queue-table") : `<p class="sub">ما فيه ثياب تنتظر الفحص.</p>`;
  // per-tailor quality for the current month: garments checked, passed first time, rejections and top reason
  const month = todayStr().slice(0,7);
  const monthLog = state.qcLog.filter(l=>(l.date||"").slice(0,7)===month);
  const byTailor = {};
  monthLog.forEach(l=>{
    const t = byTailor[l.tailor||"—"] || (byTailor[l.tailor||"—"] = {passFirst:0, passAfterRepair:0, rejects:0, reasons:{}});
    if(l.result==="pass"){ if(l.afterRepair) t.passAfterRepair++; else t.passFirst++; }
    else { t.rejects++; t.reasons[l.reason] = (t.reasons[l.reason]||0)+1; }
  });
  const tailors = Object.entries(byTailor);
  $("qcTailorStats").innerHTML = tailors.length ? qcLineTable([
      {h:"الخياط", vis:true}, {h:"نسبة الجودة", vis:true}, {h:"اجتاز من أول مرة", vis:false}, {h:"اجتاز بعد إصلاح", vis:false}, {h:"مرات الرفض", vis:false}, {h:"أكثر سبب رفض", vis:false}
    ], tailors.map(([name,t])=>{
      const passed = t.passFirst + t.passAfterRepair;
      const rate = passed ? Math.round(t.passFirst/passed*100) : 0;
      const top = Object.entries(t.reasons).sort((a,b)=>b[1]-a[1])[0];
      return {
        cells:[esc(name), passed?rate+"%":"—", t.passFirst, t.passAfterRepair, t.rejects, top?`${esc(top[0])} (${top[1]})`:"—"],
        detail:[`اجتاز من أول مرة: ${t.passFirst}`, `اجتاز بعد إصلاح: ${t.passAfterRepair}`, `مرات الرفض: ${t.rejects}`, `أكثر سبب رفض: ${top?`${esc(top[0])} (${top[1]})`:"—"}`]
      };
    }), "qc-tailor-table") + `<p class="sub" style="margin:6px 0 0;">نسبة الجودة = الثياب اللي اجتازت من أول مرة ÷ كل الثياب اللي اجتازت هذا الشهر.</p>` : `<p class="sub">ما فيه عمليات فحص هذا الشهر بعد.</p>`;
  const recent = state.qcLog.slice().reverse().slice(0,20);
  $("qcLogView").innerHTML = recent.length ? qcLineTable([
      {h:"التاريخ", vis:true}, {h:"الفاتورة", vis:true}, {h:"النتيجة", vis:true}, {h:"الخياط", vis:false}, {h:"السبب / المتسبّب", vis:false}, {h:"الفاحص", vis:false}
    ], recent.map(l=>{
      const res = l.result==="pass" ? `<span style="color:var(--profit);font-weight:700;">اجتاز</span>` : `<span style="color:var(--loss);font-weight:700;">مرفوض</span>`;
      const why = l.result==="reject" ? `${esc(l.reason)} — ${esc(l.responsible||"")}${l.notes?` (${esc(l.notes)})`:""}` : "—";
      return {
        cells:[l.date, `<span style="white-space:nowrap;">${esc(l.invoiceNumber)} (ثوب ${l.garmentIndex+1})</span>`, res, esc(l.tailor||"—"), why, esc(l.by)],
        detail:[`الخياط: ${esc(l.tailor||"—")}`, `السبب / المتسبّب: ${why}`, `الفاحص: ${esc(l.by)}`]
      };
    }), "qc-log-table") : `<p class="sub">ما فيه عمليات فحص بعد.</p>`;
}
// the tailor's own list of garments sent back to them for repair
function renderTailorQcReturns(){
  const el = $("tailorQcReturns");
  if(!el || !currentUser) return;
  const mine = [];
  state.invoices.forEach(inv=> inv.garments.forEach((g,idx)=>{ if(g.qcReturnedTo===currentUser.username && g.status!=="ملغي") mine.push({inv,g,idx}); }));
  if(!mine.length){ el.innerHTML = ""; return; }
  el.innerHTML = `<div class="remaining-box" style="border-color:var(--loss);flex-direction:column;align-items:stretch;margin-top:10px;">
    <b style="color:var(--loss);">🔁 ثياب راجعة لك من فحص الجودة للإصلاح (${mine.length})</b>
    ${mine.map(({inv,g,idx})=>{ const last = state.qcLog.slice().reverse().find(l=>l.invoiceId===inv.id && l.garmentIndex===idx && l.result==="reject");
      return `<p class="sub" style="margin:6px 0 0;">فاتورة ${esc(inv.number)} — ثوب ${idx+1}${last?`: ${esc(last.reason)}${last.notes?` (${esc(last.notes)})`:""}`:""} — بعد الإصلاح امسحها "تم التفصيل" مرة ثانية</p>`; }).join("")}
  </div>`;
}

function renderFabricWidthQtyTable(){
  const el = $("fabricWidthQtyTable"); if(!el) return;
  if(el.contains(document.activeElement)) return; // don't wipe a number being typed
  el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>العرض</th>${BODY_CATEGORIES.map(c=>`<th>${c} (${unitLabel()})</th>`).join("")}</tr></thead><tbody>
    ${FABRIC_WIDTHS.map(w=>`<tr><td>${w}</td>${BODY_CATEGORIES.map(c=>`<td><input type="number" class="fw-qty" data-w="${w}" data-cat="${c}" min="0" step="0.05" value="${widthFabricQty(w)[c]||""}" style="max-width:90px;"></td>`).join("")}</tr>`).join("")}
  </tbody></table></div>`;
  el.querySelectorAll(".fw-qty").forEach(inp=> inp.addEventListener("change", async ()=>{
    const v = parseFloat(inp.value)||0;
    if(v<=0){ showToast("الكمية لازم تكون أكبر من صفر"); inp.value = widthFabricQty(inp.dataset.w)[inp.dataset.cat]||""; return; }
    const snapshot = JSON.parse(JSON.stringify(state));
    const byW = state.settings.fabricQtyByWidth = state.settings.fabricQtyByWidth||{};
    byW[inp.dataset.w] = {...(byW[inp.dataset.w]||{}), [inp.dataset.cat]: v};
    if(inp.dataset.w==="عرضين") state.settings.defaultFabricQty[inp.dataset.cat] = v;
    if(await saveStateWithRollback(snapshot)) showToast(`استهلاك ${inp.dataset.cat} للقماش ${inp.dataset.w}: ${v}`);
  }));
}
