// ---------------- inventory: item cards, suppliers, purchases, returns ----------------
// manual expand/collapse overrides, keyed by card id — falls back to isItemCardIncomplete() when a card has no override yet
let itemCardExpandOverrides = {};
// item-card ids this browser session is allowed to edit the opening balance of (admin-approved, one-time use) —
// lives only in memory so it's naturally gone on refresh, and is explicitly cleared on logout
let openingBalanceSessionGrants = new Set();
// pulls any admin-approved requests for the signed-in user into this session's live grants
function checkOpeningBalanceGrants(){
  if(!currentUser || currentUser.role==="مدير") return;
  (state.openingBalanceEditRequests||[]).forEach(r=>{
    if(r.status==="approved" && r.requestedBy===currentUser.username) openingBalanceSessionGrants.add(r.cardId);
  });
}
// every manual change to the store reaches the manager's mail (who, what, from → to); the stock that
// invoices and sales move on their own doesn't — that would bury the real changes
function notifyInventoryChange(what, cardName){
  if(!currentUser) return;
  const same = /: (.+) ← (.+)$/.exec(what); if(same && same[1]===same[2]) return; // the field was touched, not changed
  const recipients = state.users.filter(u=>u.role==="مدير" && u.username!==currentUser.username);
  if(!recipients.length) return;
  const seq = nextDecisionNo(), message = `تعديل بالمخزون من ${currentUser.username}: ${what}`;
  recipients.forEach(u=> state.decisions.push({id:newId(), seq, type:"inventory_change", recipientUsername:u.username, amount:0, reason:cardName||"", message, decidedBy:currentUser.username, date:todayStr()}));
}
const invVal = v=> (v===undefined || v===null || v==="") ? "—" : (typeof v==="number" ? fmtSar(v) : String(v));
function requestOpeningBalanceEdit(cardId){
  const card = findItemCard(cardId);
  if(!card) return;
  if(!state.openingBalanceEditRequests) state.openingBalanceEditRequests=[];
  if(state.openingBalanceEditRequests.some(r=>r.cardId===cardId && r.requestedBy===currentUser.username && r.status==="pending")){
    showToast("فيه طلب سابق لنفس الصنف بانتظار موافقة المدير");
    return;
  }
  state.openingBalanceEditRequests.push({id:newId(), cardId, cardName:card.name, requestedBy:currentUser.username, requestedAt:serverNowIso(), status:"pending"});
  saveState(); renderAll();
  showToast("تم إرسال طلب التعديل للمدير");
}
function renderOpeningBalanceRequestsPanel(){
  const el = $("adminOnly_openingBalanceRequests");
  if(!el) return;
  const pending = (state.openingBalanceEditRequests||[]).filter(r=>r.status==="pending");
  if(!pending.length){ el.innerHTML=""; return; }
  el.innerHTML = `<div class="garment-card" style="border-color:var(--gold-soft);">
    <span class="tag">طلبات تعديل رصيد أول المدة (${pending.length})</span>
    ${pending.map(r=>`<div class="item-row"><span>${esc(r.requestedBy)} — الصنف: ${esc(r.cardName)}</span>
      <button class="btn btn-ghost btn-sm" onclick="approveOpeningBalanceRequest('${r.id}')">قبول</button>
      <button class="btn btn-ghost btn-sm" onclick="denyOpeningBalanceRequest('${r.id}')">رفض</button></div>`).join("")}
  </div>`;
}
function approveOpeningBalanceRequest(reqId){
  const req = (state.openingBalanceEditRequests||[]).find(r=>r.id===reqId);
  if(!req) return;
  req.status="approved"; req.approvedBy=currentUser.username; req.approvedAt=serverNowIso();
  saveState(); renderAll();
  showToast(`تمت الموافقة — يقدر ${req.requestedBy} يعدّل رصيد "${req.cardName}" مرة وحدة قبل ما يسجّل خروج`);
}
function denyOpeningBalanceRequest(reqId){
  const req = (state.openingBalanceEditRequests||[]).find(r=>r.id===reqId);
  if(!req) return;
  req.status="denied"; req.approvedBy=currentUser.username; req.approvedAt=serverNowIso();
  saveState(); renderAll();
  showToast("تم رفض الطلب");
}
function isItemCardIncomplete(c){
  if(c.type==="fabric"){
    if(!c.origin || !c.season) return true;
    if(BODY_CATEGORIES.some(cat=> !(c.prices[cat]>0))) return true;
    if(BODY_CATEGORIES.some(cat=> !(c.qty[cat]>0))) return true;
    return false;
  }
  if(c.type==="product") return !(c.salePrice>0);
  return false;
}
function isItemCardExpanded(c){
  return itemCardExpandOverrides.hasOwnProperty(c.id) ? itemCardExpandOverrides[c.id] : isItemCardIncomplete(c);
}
function toggleItemCardExpand(cardId){
  itemCardExpandOverrides[cardId] = !isItemCardExpanded(findItemCard(cardId));
  renderItemCards();
}
// price card for "أجرة تفصيل (بدون قماش)": sale price + minimum price per category (no stock — the
// customer brings the fabric). The invoice form fills the price from here and enforces the minimum
// exactly like a fabric's, so a cashier can't go below it without discount permission.
function renderTailoringOnlyCard(){
  const el = $("tailoringOnlyCard");
  if(!el) return;
  const t = state.settings.tailoringOnly;
  el.innerHTML = `<div class="garment-card" style="border-color:var(--gold);">
    <span class="tag">كرت صنف: أجرة تفصيل (بدون قماش)</span>
    <p class="sub" style="margin:6px 0;">للثوب اللي يجيب المستفيد قماشه — سعر البيع يتعبّى تلقائياً بالفاتورة حسب الفئة، والحد الأدنى يمنع البيع بأقل منه إلا لمن عنده صلاحية خصم (وضمن حدّه). تعديل سعر الرجال يحسب الولادي والطفل تلقائياً.</p>
    <div class="row-3">${BODY_CATEGORIES.map(cat=>`<div class="field"><label>سعر ${cat} (ريال)</label><input type="number" class="to-price" data-cat="${cat}" min="0" value="${t.prices[cat]||""}" placeholder="0"></div>`).join("")}</div>
    <div class="row-3">${BODY_CATEGORIES.map(cat=>`<div class="field"><label>الحد الأدنى ${cat} (ريال)</label><input type="number" class="to-minprice" data-cat="${cat}" min="0" step="5" value="${t.minPrices[cat]||""}" placeholder="0"></div>`).join("")}</div>
  </div>`;
  const bind = (cls, field)=> el.querySelectorAll(cls).forEach(inp=> inp.addEventListener("change", ()=>{
    // read it fresh: any save reloads `state`, so an object captured at render time goes stale and
    // a second edit would be written to a copy that's no longer saved
    const t = state.settings.tailoringOnly;
    const old = t[field][inp.dataset.cat];
    t[field][inp.dataset.cat] = parseFloat(inp.value)||0;
    notifyInventoryChange(`أجرة تفصيل (بدون قماش) — ${field==="prices"?"سعر":"الحد الأدنى"} ${inp.dataset.cat}: ${invVal(old)} ← ${invVal(t[field][inp.dataset.cat])}`, "أجرة تفصيل");
    if(inp.dataset.cat==="رجال"){
      autoCalcCategoryPricing(t, field, true);
      el.querySelectorAll(cls).forEach(sib=>{ if(sib!==inp) sib.value = t[field][sib.dataset.cat]||""; });
    }
    saveState();
    logAudit("price_changed", {cardName:"أجرة تفصيل (بدون قماش)", field, category:inp.dataset.cat, oldPrice:old, newPrice:t[field][inp.dataset.cat]});
  }));
  bind(".to-price", "prices");
  bind(".to-minprice", "minPrices");
}
function renderItemCards(){
  renderTailoringOnlyCard();
  checkOpeningBalanceGrants();
  if(currentUser && currentUser.role==="مدير") renderOpeningBalanceRequestsPanel();
  const el = $("itemCardsList");
  if(!state.itemCards.length){ el.innerHTML = `<p class="sub">ما فيه أصناف بعد — تُنشأ تلقائياً أول ما تسجّل فاتورة شراء.</p>`; return; }
  const query = ($("itemCardSearchInput")?.value||"").trim().toLowerCase();
  // stopped / written-off cards stay out of the list unless searched for by name
  const filtered = query ? state.itemCards.filter(c=>c.name.toLowerCase().includes(query)) : state.itemCards.filter(c=>c.active!==false);
  const hiddenStopped = query ? 0 : state.itemCards.length - filtered.length;
  const stoppedNote = hiddenStopped ? `<p class="sub" style="margin-top:8px;">فيه ${hiddenStopped} ${hiddenStopped===1?"صنف متوقف":"أصناف متوقفة"} (موقوفة أو متلفة) — ابحث باسمها لعرضها.</p>` : "";
  if(!filtered.length){ el.innerHTML = (query ? `<p class="sub">ما فيه أصناف مطابقة لبحثك.</p>` : `<p class="sub">كل الأصناف متوقفة.</p>`) + stoppedNote; return; }
  // one line per item (code, name, available, arrow); the card's fields and buttons open under the line
  const rowsHtml = filtered.map(c=>{
    const avail = cardAvailableQty(c);
    const incomplete = isItemCardIncomplete(c);
    const expanded = isItemCardExpanded(c);
    const fabricExtraFields = c.type==="fabric" ? `
      <div class="row-2">
        <div class="field"><label>الصناعة (بلد المنشأ) ${!c.origin?"— إلزامي":""}</label><select class="card-origin" data-card="${c.id}">
          <option value="">-- اختر --</option>
          ${state.fabricOrigins.map(o=>`<option value="${esc(o)}" ${c.origin===o?"selected":""}>${esc(o)}</option>`).join("")}
        </select></div>
        <div class="field"><label>الموسم ${!c.season?"— إلزامي":""}</label><select class="card-season" data-card="${c.id}">
          <option value="">-- اختر --</option>
          <option value="صيفي" ${c.season==="صيفي"?"selected":""}>صيفي</option>
          <option value="شتوي" ${c.season==="شتوي"?"selected":""}>شتوي</option>
        </select></div>
      </div>
      <div class="field" style="max-width:260px;"><label>عرض القماش — يعبّي الكميات من الإعدادات</label><select class="card-width" data-card="${c.id}">
        ${FABRIC_WIDTHS.map(w=>`<option value="${w}" ${fabricWidth(c)===w?"selected":""}>${w}</option>`).join("")}
      </select></div>` : "";
    const priceFields = c.type==="fabric" ? `
      <div class="row-3" style="margin-top:8px;">
        ${BODY_CATEGORIES.map(cat=>`<div class="field"><label>سعر ${cat} (ريال)</label><input type="number" class="card-price" data-card="${c.id}" data-cat="${cat}" value="${c.prices[cat]||""}" placeholder="0"></div>`).join("")}
      </div>
      <div class="row-3">
        ${BODY_CATEGORIES.map(cat=>`<div class="field"><label>كمية ${cat} (${unitLabel()})</label><input type="number" class="card-qty" data-card="${c.id}" data-cat="${cat}" step="0.1" value="${c.qty[cat]||""}" placeholder="0"></div>`).join("")}
      </div>` : c.type==="product" ? `<div class="field"><label>سعر البيع (ريال)</label><input type="number" class="card-saleprice" data-card="${c.id}" value="${c.salePrice||""}" placeholder="0"></div>` : "";
    const typeLabelAr = c.type==="fabric"?"قماش":c.type==="product"?"منتج جاهز":"ملحق فعلي";
    const originSeasonBadge = c.type==="fabric" && (c.origin||c.season) ? ` — ${c.origin||""}${c.origin&&c.season?" / ":""}${c.season||""}` : "";
    const isAdmin = currentUser && currentUser.role==="مدير";
    const needsPermission = !isAdmin && c.openingBalance && !openingBalanceSessionGrants.has(c.id);
    const myPendingReq = needsPermission && (state.openingBalanceEditRequests||[]).find(r=>r.cardId===c.id && r.requestedBy===currentUser.username && r.status==="pending");
    const openingRequestHtml = needsPermission ? (myPendingReq
        ? `<p class="sub" style="color:var(--gold-soft);">بانتظار موافقة المدير على طلب التعديل</p>`
        : `<button class="btn btn-ghost btn-sm" onclick="requestOpeningBalanceEdit('${c.id}')">طلب إذن تعديل رصيد أول المدة من المدير</button>`) : "";
    const bodyHtml = expanded ? `
      ${fabricExtraFields}
      <div class="row-2">
        <div class="field"><label>رصيد أول المدة (${c.type==="fabric"?unitLabel():"قطعة"})</label><input type="number" class="card-opening" data-card="${c.id}" step="0.1" value="${c.openingBalance||""}" placeholder="0" ${needsPermission?"readonly":""}></div>
        <div class="field"><label>تكلفة الوحدة لرصيد أول المدة (ريال) — عدّلها يدوياً لو ما فيه فاتورة شراء</label><input type="number" class="card-cost" data-card="${c.id}" step="0.01" value="${c.currentCost||""}" placeholder="0"></div>
      </div>
      ${openingRequestHtml}
      <div class="field"><label>حد أدنى للمخزون (${c.type==="fabric"?unitLabel():"قطعة"}) — تنبيه لو نزل تحته</label><input type="number" class="card-minstock" data-card="${c.id}" min="0" step="0.1" value="${c.minStock||""}" placeholder="0 = بدون تنبيه"></div>
      ${c.type==="fabric" ? `<div class="row-3">
        ${BODY_CATEGORIES.map(cat=>`<div class="field"><label>الحد الأدنى ${cat} (ريال)</label><input type="number" class="card-minprice-cat" data-card="${c.id}" data-cat="${cat}" min="0" step="5" value="${(c.minPrices&&c.minPrices[cat])||""}" placeholder="0"></div>`).join("")}
      </div>` : ""}
      ${c.type==="fabric" ? `<div class="field"><label>سعر بيع القماش مباشرةً بالمتر (ريال) — يُستخدم بفاتورة "بيع قماش"، منفصل عن أسعار التفصيل أعلاه</label><input type="number" class="card-fabric-saleprice" data-card="${c.id}" min="0" step="0.5" value="${c.salePrice||""}" placeholder="0"></div>` : ""}
      ${priceFields}
      <div class="actions-row" style="margin-top:8px;">
        <button class="btn btn-ghost btn-sm" onclick="toggleItemCardActive('${c.id}')">${c.active?"⏸ إيقاف":"▶ تفعيل"}</button>
        <button class="btn btn-ghost btn-sm" onclick="showItemStatement('${c.id}')">كشف حساب الصنف</button>
        ${c.type==="fabric"||c.type==="product" ? `<button class="btn btn-ghost btn-sm" onclick="openPrintLabelModal('${c.id}')">طباعة ملصق السعر والباركود</button>` : ""}
        <button class="btn btn-danger btn-sm" onclick="writeOffItemCard('${c.id}')">إتلاف الصنف</button>
        ${isAdmin ? `<button class="btn btn-danger btn-sm" onclick="deleteItemCard('${c.id}')">حذف الصنف</button>` : ""}
      </div>` : "";
    const unitTxt = c.type==="fabric"?unitLabel():"قطعة";
    const stockWarn = avail<=0 ? `المخزون منتهٍ أو سالب` : (c.minStock>0 && avail<c.minStock) ? `تحت الحد الأدنى (${c.minStock} ${unitTxt})` : "";
    const statusTxt = [typeLabelAr+originSeasonBadge+(c.active?"":" (متوقف)"), incomplete?`<b style="color:var(--loss);">بيانات ناقصة</b>`:"", stockWarn?`<b style="color:var(--loss);">${stockWarn}</b>`:""].filter(Boolean).join(" — ");
    return `<tbody class="debt-group">
      <tr class="debt-line ic-header" data-card="${c.id}">
        <td>#${c.code!==undefined?c.code:"—"}</td>
        <td><b>${esc(c.name)}</b></td>
        <td class="debt-desk amt-cell">${c.currentCost.toFixed(2)} ريال / ${unitTxt}</td>
        <td class="ic-avail">${avail.toFixed(1)} ${unitTxt}</td>
        <td class="debt-desk amt-cell"><b>${(avail*(c.currentCost||0)).toFixed(2)} ريال</b></td>
        <td class="debt-arrow">${expanded?"⌄":"›"}</td>
      </tr>
      ${expanded ? `<tr class="debt-detail"><td colspan="6"><p class="debt-phone-only sub" style="margin:0 0 8px;">التكلفة الحالية: ${c.currentCost.toFixed(2)} ريال / ${unitTxt} — إجمالي القيمة: <b>${(avail*(c.currentCost||0)).toFixed(2)} ريال</b></p><p class="sub" style="margin:0 0 8px;">${statusTxt}</p>${c.reservedQty?`<p class="sub" style="margin:0 0 8px;">المحجوز: ${c.reservedQty.toFixed(1)} ${unitTxt}</p>`:""}<div class="ic-detail">${bodyHtml}</div></td></tr>` : ""}
    </tbody>`;
  }).join("");
  el.innerHTML = `<div class="table-wrap"><table class="ic-table"><thead><tr><th>#</th><th>الصنف</th><th class="debt-desk">التكلفة</th><th>المتاح</th><th class="debt-desk">إجمالي القيمة</th><th></th></tr></thead>${rowsHtml}</table></div>` + stoppedNote + `<div id="itemStatementView" style="margin-top:14px;"></div>`;
  document.querySelectorAll(".card-opening").forEach(inp=> inp.addEventListener("change", async ()=>{
    const card = findItemCard(inp.dataset.card);
    const oldVal = card.openingBalance||0;
    const newVal = parseFloat(inp.value)||0;
    const isFirstEntry = !oldVal; // any user can enter it the first time while setting up the card
    const isAdmin = currentUser && currentUser.role==="مدير";
    const hasSessionGrant = openingBalanceSessionGrants.has(card.id);
    if(!isFirstEntry && !isAdmin && !hasSessionGrant){
      showToast("تعديل رصيد أول المدة بعد إدخاله يحتاج إذن من المدير — اطلبه بالزر بجانب الحقل");
      inp.value = oldVal||"";
      return;
    }
    if(!isFirstEntry){
      const ok = await confirmWithPassword(`تأكيد تغيير رصيد أول المدة لصنف "${card.name}" من ${oldVal.toFixed(1)} إلى ${newVal.toFixed(1)}.\nأدخل كلمة مرورك للتأكيد.`);
      if(!ok){ inp.value = oldVal||""; return; }
    }
    card.openingBalance = newVal;
    notifyInventoryChange(`«${card.name}» — رصيد أول المدة: ${invVal(oldVal)} ← ${invVal(newVal)}`, card.name);
    if(!isFirstEntry){
      if(!state.openingBalanceAdjustments) state.openingBalanceAdjustments=[];
      state.openingBalanceAdjustments.push({id:newId(), date:todayStr(), cardId:card.id, cardName:card.name, oldValue:oldVal, newValue:newVal, username:currentUser.username});
      if(hasSessionGrant){
        openingBalanceSessionGrants.delete(card.id); // single use — the one-time admin approval is now spent
        const req = (state.openingBalanceEditRequests||[]).find(r=>r.cardId===card.id && r.requestedBy===currentUser.username && r.status==="approved");
        if(req) req.status="used";
      }
    }
    saveState(); renderAll();
    if(!isFirstEntry) logAudit("opening_balance_changed", {cardId:card.id, cardName:card.name, oldValue:oldVal, newValue:newVal});
    showToast("تم تحديث رصيد أول المدة");
  }));
  document.querySelectorAll(".card-cost").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card), old = c.currentCost;
    c.currentCost = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — التكلفة: ${invVal(old)} ← ${invVal(c.currentCost)}`, c.name);
    saveState(); renderAll();
  }));
  document.querySelectorAll(".card-minstock").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card), old = c.minStock;
    c.minStock = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — الحد الأدنى للمخزون: ${invVal(old)} ← ${invVal(c.minStock)}`, c.name);
    c.lowStockAlertedDate = null; // reset so a new threshold can re-trigger an alert
    saveState(); renderAll();
  }));
  document.querySelectorAll(".card-price").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card);
    const oldPrice = c.prices[inp.dataset.cat];
    c.prices[inp.dataset.cat] = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — سعر البيع ${inp.dataset.cat}: ${invVal(oldPrice)} ← ${invVal(c.prices[inp.dataset.cat])}`, c.name);
    if(inp.dataset.cat==="رجال"){
      autoCalcCategoryPricing(c, "prices");
      // patch sibling price fields in place instead of a full renderAll() — a re-render mid-entry steals focus
      // and misdirects the next keystrokes into the wrong field while tabbing through رجال/ولادي/طفل
      document.querySelectorAll(`.card-price[data-card="${c.id}"]`).forEach(sib=>{ if(sib!==inp) sib.value = c.prices[sib.dataset.cat]||""; });
    }
    saveState();
    logAudit("price_changed", {cardId:c.id, cardName:c.name, category:inp.dataset.cat, oldPrice, newPrice:c.prices[inp.dataset.cat]});
  }));
  document.querySelectorAll(".card-qty").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card), old = c.qty[inp.dataset.cat];
    c.qty[inp.dataset.cat] = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — الكمية لثوب ${inp.dataset.cat}: ${invVal(old)} ← ${invVal(c.qty[inp.dataset.cat])}`, c.name);
    if(inp.dataset.cat==="رجال"){
      autoCalcCategoryPricing(c, "qty", false);
      document.querySelectorAll(`.card-qty[data-card="${c.id}"]`).forEach(sib=>{ if(sib!==inp) sib.value = c.qty[sib.dataset.cat]||""; });
    }
    saveState();
  }));
  document.querySelectorAll(".card-width").forEach(sel=> sel.addEventListener("change", async ()=>{
    const c = findItemCard(sel.dataset.card); if(!c) return;
    const snapshot = JSON.parse(JSON.stringify(state));
    const oldWidth = fabricWidth(c);
    c.width = sel.value;
    const std = widthFabricQty(c.width);
    c.qty = c.qty||{};
    BODY_CATEGORIES.forEach(cat=>{ if(std[cat]>0) c.qty[cat] = std[cat]; });
    notifyInventoryChange(`«${c.name}» — العرض: ${oldWidth} ← ${c.width}`, c.name);
    if(await saveStateWithRollback(snapshot)){
      logAudit("fabric_width_changed", {cardId:c.id, cardName:c.name, from:oldWidth, to:c.width, qty:c.qty});
      showToast(`صار ${c.name} ${c.width} — الكميات: ${BODY_CATEGORIES.map(cat=>`${cat} ${c.qty[cat]||0}`).join("، ")}`);
    }
  }));
  document.querySelectorAll(".card-saleprice").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card), old = c.salePrice; c.salePrice = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — سعر البيع: ${invVal(old)} ← ${invVal(c.salePrice)}`, c.name); saveState();
  }));
  document.querySelectorAll(".card-origin").forEach(sel=> sel.addEventListener("change", ()=>{
    const c = findItemCard(sel.dataset.card), old = c.origin; c.origin = sel.value;
    notifyInventoryChange(`«${c.name}» — الصناعة: ${invVal(old)} ← ${invVal(c.origin)}`, c.name); saveState(); renderAll();
  }));
  document.querySelectorAll(".card-season").forEach(sel=> sel.addEventListener("change", ()=>{
    const c = findItemCard(sel.dataset.card), old = c.season; c.season = sel.value;
    notifyInventoryChange(`«${c.name}» — الموسم: ${invVal(old)} ← ${invVal(c.season)}`, c.name); saveState(); renderAll();
  }));
  document.querySelectorAll(".card-minprice-cat").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card);
    if(!c.minPrices) c.minPrices = {};
    const old = c.minPrices[inp.dataset.cat];
    c.minPrices[inp.dataset.cat] = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — الحد الأدنى للسعر ${inp.dataset.cat}: ${invVal(old)} ← ${invVal(c.minPrices[inp.dataset.cat])}`, c.name);
    if(inp.dataset.cat==="رجال") autoCalcCategoryPricing(c, "minPrices");
    saveState(); renderAll();
  }));
  document.querySelectorAll(".card-fabric-saleprice").forEach(inp=> inp.addEventListener("change", ()=>{
    const c = findItemCard(inp.dataset.card), old = c.salePrice; c.salePrice = parseFloat(inp.value)||0;
    notifyInventoryChange(`«${c.name}» — سعر بيع القماش: ${invVal(old)} ← ${invVal(c.salePrice)}`, c.name); saveState();
  }));
  document.querySelectorAll(".ic-header").forEach(h=> h.addEventListener("click", ()=> toggleItemCardExpand(h.dataset.card)));
  refreshLucideIcons();
}
const CATEGORY_PRICE_RATIOS = {"ولادي":0.80, "طفل":0.65};
function autoCalcCategoryPricing(c, field, roundToNearest5=true){
  const menPrice = c[field]["رجال"]||0;
  if(menPrice<=0) return;
  Object.entries(CATEGORY_PRICE_RATIOS).forEach(([cat, ratio])=>{
    const raw = menPrice*ratio;
    c[field][cat] = roundToNearest5 ? Math.round(raw/5)*5 : Math.round(raw*100)/100;
  });
}
let printLabelTargetId = null;
function openPrintLabelModal(cardId){
  const c = findItemCard(cardId);
  if(!c) return;
  printLabelTargetId = cardId;
  $("printLabelCardName").textContent = c.name;
  $("printLabelCopies").value = 6;
  $("printLabelModalOverlay").classList.remove("hidden");
}
function closePrintLabelModal(){ $("printLabelModalOverlay").classList.add("hidden"); printLabelTargetId=null; }
function confirmPrintLabel(){
  const copies = parseInt($("printLabelCopies").value)||1;
  if(copies<1){ showToast("أدخل عدد نسخ صحيح (1 على الأقل)"); return; }
  printItemCardLabel(printLabelTargetId, copies);
  closePrintLabelModal();
}
// what an item's barcode encodes: "P" + its unique item code — can't be mistaken for an invoice
// number (plain digits) when scanned into any of the scan fields
function itemBarcodeValue(c){ return "P" + (c.code!==undefined ? c.code : c.id); }
function findItemCardByBarcode(text){
  const t = String(text||"").trim().toUpperCase();
  const m = t.match(/^P?(\d+)$/);
  return m ? state.itemCards.find(c=>String(c.code)===m[1]) : null;
}
async function printItemCardLabel(cardId, copies){
  const c = findItemCard(cardId);
  if(!c) return;
  const rootWidth = (state.settings.thermalPaperWidth||58)===80 ? 280 : 200;
  const showOrigin = state.settings.printOriginOnLabel && c.origin;
  const priceRows = c.type==="fabric" && c.prices
    ? BODY_CATEGORIES.map(cat=>`<tr><td style="text-align:right;padding:2px;font-weight:700;">${cat}</td><td style="text-align:left;padding:2px;">${(c.prices[cat]||0).toFixed(0)} ﷼</td></tr>`).join("")
    : `<tr><td style="text-align:right;padding:2px;font-weight:700;">السعر</td><td style="text-align:left;padding:2px;font-size:14px;font-weight:800;">${(c.salePrice||0).toFixed(0)} ﷼</td></tr>`;
  const oneLabel = i=> `
    <div style="width:100%;max-width:${rootWidth}px;font-family:'Cairo',sans-serif;direction:rtl;text-align:center;font-size:12px;margin:0 auto;background:#fff;color:#000;padding:8px;border-bottom:1px dashed #999;">
      <h3 style="margin:0 0 4px;font-size:14px;">${esc(c.name)}</h3>
      <p style="margin:0 0 4px;font-size:11px;font-weight:700;">كود الصنف: #${c.code!==undefined?c.code:"—"}</p>
      ${showOrigin ? `<p style="margin:2px 0;font-size:11px;">الصناعة: ${esc(c.origin)}</p>` : ""}
      <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:6px;">${priceRows}</table>
      <div style="margin-top:6px;"><svg class="item-label-barcode" id="itemLabelBarcode${i}"></svg></div>
    </div>`;
  const fullHtml = `<div id="labelShareRoot">${Array.from({length:copies},(_,i)=>oneLabel(i)).join("")}</div>`;
  $("printArea").innerHTML = fullHtml;
  try{
    await loadBarcodeLib();
    if(window.JsBarcode) document.querySelectorAll("#labelShareRoot .item-label-barcode").forEach(svg=>
      window.JsBarcode(svg, itemBarcodeValue(c), {format:"CODE128", width:1.6, height:34, fontSize:11, margin:2}));
  }catch(e){ console.error("label barcode failed", e); }
  // "auto" for the page height silently makes some print/PDF engines (verified: Chromium's own
  // print-to-PDF) drop the whole @page size and fall back to a default Letter/A4-sized page —
  // which is what was actually causing thermal receipts/labels/vouchers to print at the wrong
  // size with clipped tables. An explicit, generous fixed height is reliably honored instead;
  // thermal printers just cut the roll once the content ends, so the extra unused length is harmless.
  $("dynamicPageSize").textContent = `@media print{ @page{ size:${state.settings.thermalPaperWidth||58}mm 2000mm; margin:0; } }`;
  setTimeout(()=> safePrint(), 300);
}
// ---- quick price-label printing from the top bar (accountant, cashier, manager) ----
function quickLabelCards(){ return state.itemCards.filter(c=>c.active!==false && (c.type==="product" || c.type==="fabric")); }
function quickLabelFind(text){
  const t = (text||"").trim();
  if(!t) return null;
  return findItemCardByBarcode(t) || quickLabelCards().find(c=>c.name===t || `${c.name} — #${c.code}`===t) || null;
}
function openQuickLabelModal(){
  $("quickLabelDatalist").innerHTML = quickLabelCards().map(c=>`<option value="${esc(c.name)} — #${c.code}"></option>`).join("");
  $("quickLabelSearch").value = ""; $("quickLabelCopies").value = 1; $("quickLabelPreview").textContent = "";
  $("quickLabelModalOverlay").classList.remove("hidden");
  setTimeout(()=> $("quickLabelSearch").focus(), 50);
}
function closeQuickLabelModal(){ $("quickLabelModalOverlay").classList.add("hidden"); }
function updateQuickLabelPreview(){
  const c = quickLabelFind($("quickLabelSearch").value);
  $("quickLabelPreview").innerHTML = c ? `${esc(c.name)} — كود #${c.code} — ${c.type==="fabric" ? BODY_CATEGORIES.map(cat=>`${cat} ${((c.prices||{})[cat]||0).toFixed(0)} ﷼`).join(" / ") : `السعر ${(c.salePrice||0).toFixed(0)} ﷼`}` : "";
}
function printQuickLabel(){
  const c = quickLabelFind($("quickLabelSearch").value);
  if(!c){ showToast("اختر صنف من القائمة أو امسح باركوده"); return; }
  const copies = parseInt($("quickLabelCopies").value)||1;
  if(copies<1){ showToast("أدخل عدد نسخ صحيح"); return; }
  closeQuickLabelModal();
  printItemCardLabel(c.id, copies);
}
function toggleItemCardActive(id){ const c=findItemCard(id); if(c){ c.active=!c.active; notifyInventoryChange(`«${c.name}» — ${c.active?"تفعيل الصنف":"إيقاف الصنف"}`, c.name); saveState(); renderAll(); } }
async function writeOffItemCard(id){
  const card = findItemCard(id);
  if(!card) return;
  const avail = cardAvailableQty(card);
  if(avail<=0){ showToast("ما فيه رصيد متبقٍ يحتاج إتلاف"); return; }
  const unitTxt = card.type==="fabric" ? unitLabel() : "قطعة";
  if(!await confirmWithPassword(`تأكيد إتلاف "${card.name}"؟ سيتم تصفير الرصيد المتاح (${avail.toFixed(1)} ${unitTxt}) وإيقاف الصنف عن الظهور بالمشتريات والفواتير الجديدة. الصنف يبقى بسجل التاريخ ولا ينحذف — أي فاتورة سابقة استخدمته يفضل اسمه ظاهر فيها بدون تغيير.\nهذا إجراء حساس — أدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  card.stockQty = (card.stockQty||0) - avail; // brings cardAvailableQty(card) to exactly 0
  card.active = false;
  state.stockWriteOffs.push({id:newId(), itemCardId:id, date:todayStr(), qty:avail, recordedBy:currentUser.username});
  notifyInventoryChange(`«${card.name}» — إتلاف ${fmtSar(avail)} ${unitTxt} وإيقاف الصنف`, card.name);
  if(await saveStateWithRollback(snapshot)){
    logAudit("item_written_off", {cardName:card.name, qty:avail});
    showToast("تم إتلاف الصنف وتصفير رصيده");
  }
}

// a card entered by mistake can be removed outright — but only while nothing in the shop's records
// points at it (a purchase, an invoice, a sale, a return, a write-off, an offer, an addon…). Once it
// has history it can only be stopped or written off, so no past record loses its item.
function itemCardUsage(id){
  const {itemCards, openingBalanceAdjustments, openingBalanceEditRequests, ...rest} = state;
  return JSON.stringify(rest).includes(JSON.stringify(id));
}
async function deleteItemCard(id){
  const card = findItemCard(id);
  if(!card) return;
  if(!currentUser || currentUser.role!=="مدير"){ showToast("حذف الصنف للمدير فقط"); return; }
  if(itemCardUsage(id) || (card.stockQty||0)!==0 || (card.reservedQty||0)!==0){
    showToast("ما يمدي تحذف هالصنف — انستخدم بمشتريات أو فواتير أو حركات. تقدر توقفه (⏸ إيقاف) أو تعدّل بياناته بدل الحذف");
    return;
  }
  const opening = card.openingBalance||0;
  if(!await confirmWithPassword(`حذف الصنف "${card.name}" نهائياً؟${opening?` رصيد أول المدة (${opening}) ينحذف معه.`:""} ما انستخدم بأي فاتورة أو حركة، فما راح يتأثر شي ثاني.\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  state.itemCards = state.itemCards.filter(c=>c.id!==id);
  notifyInventoryChange(`حذف الصنف «${card.name}»${opening?` (رصيد أول المدة ${opening})`:""}`, card.name);
  state.openingBalanceEditRequests = (state.openingBalanceEditRequests||[]).filter(r=>r.cardId!==id);
  if(await saveStateWithRollback(snapshot)){
    logAudit("item_card_deleted", {cardName:card.name, code:card.code, openingBalance:opening});
    showToast(`تم حذف الصنف "${card.name}"`);
  }
}

function supplierOpeningDebt(s){ return (s.openingDebts||[]).reduce((a,d)=>a+d.amount,0); }
function supplierWrittenOff(s){ return (s.writeOffs||[]).reduce((a,w)=>a+w.amount,0); }
// manager: an opening-debt entry typed twice or by mistake is taken out (only what hasn't been paid yet)
async function deleteSupplierOpeningDebt(supId, debtId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("للمدير فقط"); return; }
  const s = state.suppliers.find(x=>x.id===supId); if(!s) return;
  const d = (s.openingDebts||[]).find(x=>x.id===debtId); if(!d) return;
  if(d.amount - (s.balance||0) > 0.01){ showToast(`ما يصير تحذفه كامل — المتبقي له ${fmtSar(s.balance)} ريال بس (الباقي انسدد). استخدم «إتلاف دين» للمتبقي`); return; }
  const reason = (prompt(`سبب حذف قيد الدين السابق ${fmtSar(d.amount)} ريال عن ${s.name}؟ (مثلاً: مكرر، مدخل بالغلط)`)||"").trim();
  if(!reason){ showToast("اكتب السبب عشان يتم الحذف"); return; }
  if(!await confirmWithPassword(`حذف قيد دين سابق ${fmtSar(d.amount)} ريال عن ${s.name}\nالسبب: ${reason}\nأدخل كلمة مرورك للتأكيد.`)) return;
  // the data may have been refreshed from the server while the password box was open — work on the
  // current copy, or the change lands on a stale one and is lost
  const sNow = state.suppliers.find(x=>x.id===supId), dNow = sNow && (sNow.openingDebts||[]).find(x=>x.id===debtId);
  if(!dNow){ showToast("القيد تغيّر أو انحذف — حدّث وحاول مرة ثانية"); return; }
  if(dNow.amount - (sNow.balance||0) > 0.01){ showToast(`ما يصير تحذفه كامل — المتبقي له ${fmtSar(sNow.balance)} ريال بس`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  sNow.openingDebts = sNow.openingDebts.filter(x=>x.id!==debtId);
  sNow.balance -= dNow.amount;
  if(await saveStateWithRollback(snapshot)){
    logAudit("supplier_opening_debt_deleted", {supplierName:sNow.name, amount:dNow.amount, date:dNow.date, note:dNow.note, reason});
    showToast(`تم حذف القيد — المستحق له الحين ${fmtSar(sNow.balance)} ريال`);
  }
}
// manager: drop what's left of a debt the shop owes (forgiven, settled outside the system, or wrong) —
// recorded with its reason; no box moves
async function writeOffSupplierDebt(supId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("للمدير فقط"); return; }
  const s = state.suppliers.find(x=>x.id===supId); if(!s || !(s.balance>0.01)) return;
  const raw = prompt(`كم تبي تتلف من دين ${s.name}؟ (المتبقي له ${fmtSar(s.balance)} ريال)`, String(+s.balance.toFixed(2)));
  if(raw===null) return;
  const amount = parseFloat(raw)||0;
  if(!(amount>0)){ showToast("أدخل مبلغ صحيح"); return; }
  if(amount - s.balance > 0.01){ showToast(`المبلغ أكبر من المتبقي (${fmtSar(s.balance)} ريال)`); return; }
  const reason = (prompt("سبب الإتلاف؟ (مثلاً: مسامح، انسدد قبل النظام، مدخل بالغلط)")||"").trim();
  if(!reason){ showToast("اكتب السبب عشان يتم الإتلاف"); return; }
  if(!await confirmWithPassword(`إتلاف ${fmtSar(amount)} ريال من دين ${s.name}\nالسبب: ${reason}\nما يطلع من أي صندوق. أدخل كلمة مرورك للتأكيد.`)) return;
  const sNow = state.suppliers.find(x=>x.id===supId); // the current copy (see deleteSupplierOpeningDebt)
  if(!sNow || amount - sNow.balance > 0.01){ showToast("المتبقي تغيّر — حدّث وحاول مرة ثانية"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  sNow.writeOffs = sNow.writeOffs || [];
  sNow.writeOffs.push({id:newId(), date:todayStr(), amount, reason, by:currentUser.username});
  sNow.balance -= amount;
  if(await saveStateWithRollback(snapshot)){
    logAudit("supplier_debt_written_off", {supplierName:sNow.name, amount, reason});
    showToast(`تم إتلاف ${fmtSar(amount)} ريال — المتبقي له ${fmtSar(sNow.balance)} ريال`);
  }
}
function renderSuppliers(){
  const el = $("suppliersList");
  const isAdmin = currentUser && currentUser.role==="مدير";
  ["newSupplierDebtWrap","newSupplierDebtNoteWrap"].forEach(id=>{ if($(id)) $(id).style.display = isAdmin ? "" : "none"; });
  if(!state.suppliers.length){ el.innerHTML = `<p class="sub">ما فيه موردين أو دائنين بعد.</p>`; return; }
  // a card whose debt is fully paid (and had a debt or payments) goes under «المسددين», folded
  const settledOf = s=> s.balance<0.005 && (supplierOpeningDebt(s)>0 || (s.payments||[]).length>0);
  const cardOf = s=>{
    const opening = supplierOpeningDebt(s), paid = (s.payments||[]).reduce((a,p)=>a+p.amount,0);
    const settled = settledOf(s);
    return `<div class="garment-card">
    <span class="tag">${esc(s.name)} — ${esc(s.kind||"مورد")}${esc(s.phone?" — "+s.phone:"")}</span>${settled?` <span class="badge" style="background:var(--profit);color:#fff;margin-inline-start:6px;">مسدّد ✓</span>`:""}
    <p style="margin:6px 0;font-weight:700;color:${s.balance>0?'var(--loss)':'var(--profit)'};">المستحق له: ${s.balance.toFixed(0)} ريال</p>
    ${opening||paid ? `<p class="sub" style="margin:4px 0;">${opening?`دين سابق مسجّل: ${opening.toFixed(0)} ريال${(s.openingDebts||[]).filter(d=>d.note).map(d=>` (${esc(d.note)})`).join("")}`:""}${opening&&paid?" — ":""}${paid?`المسدّد حتى الآن: ${paid.toFixed(0)} ريال`:""}</p>` : ""}
    ${(s.balance>0 || s.kind==="إيجار") ? `
    <div class="row-3">
      <div class="field"><label>مبلغ التسديد</label><input type="number" class="supplier-pay-amount" data-sup="${s.id}" min="0" placeholder="0"></div>
      <div class="field"><label>من صندوقي</label><select class="supplier-pay-box" data-sup="${s.id}">${userBoxes(currentUser.username).map(b=>`<option value="${b.id}">${b.name} (${typeLabel(b.type)}) — ${boxTotal(b).toFixed(0)} ﷼</option>`).join("")}</select></div>
      <div class="field" style="display:flex;align-items:flex-end;"><button class="btn btn-gold btn-sm" style="width:100%;" onclick="paySupplier('${s.id}')">تسديد</button></div>
    </div>` : ``}
    ${(s.writeOffs||[]).length ? `<p class="sub" style="margin:4px 0;color:var(--gold-soft);">متلف: ${fmtSar(supplierWrittenOff(s))} ريال${s.writeOffs.map(w=>` (${esc(w.date)} — ${esc(w.reason)})`).join("")}</p>` : ""}
    ${(s.payments||[]).length ? `<details style="margin-top:6px;"><summary class="sub" style="cursor:pointer;">سدادات سابقة (${s.payments.length}) — اضغط للطباعة</summary>
      <div style="margin-top:6px;">${s.payments.map(p=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--row-line);">
        <span class="sub">${esc(p.date||"—")} — ${fmtSar(p.amount)} ﷼${p.voucherNo?` — سند ${p.voucherNo}`:" — بدون رقم سند"}</span>
        <button class="btn btn-ghost btn-sm" onclick="reprintSupplierReceipt('${s.id}','${p.id}')">طباعة السند</button>
        ${isAdmin ? `<button class="btn btn-danger btn-sm" onclick="reverseSupplierPayment('${s.id}','${p.id}')">إلغاء السند</button>` : ""}
      </div>`).join("")}</div>
    </details>` : ""}
    ${isAdmin && (s.openingDebts||[]).length ? `<details style="margin-top:6px;"><summary class="sub" style="cursor:pointer;">قيود الدين السابق (${s.openingDebts.length}) — للتصحيح لو فيه قيد مكرر أو غلط</summary>
      <div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>الملاحظة</th><th>سجّله</th><th></th></tr></thead><tbody>
      ${s.openingDebts.map(d=>`<tr><td>${esc(d.date||"—")}</td><td>${fmtSar(d.amount)} ﷼</td><td>${esc(d.note||"—")}</td><td>${esc(d.recordedBy||"—")}</td><td><button class="btn btn-danger btn-sm" onclick="deleteSupplierOpeningDebt('${s.id}','${d.id}')">حذف القيد</button></td></tr>`).join("")}
      </tbody></table></div></details>` : ""}
    ${isAdmin ? `<div class="actions-row" style="margin-top:6px;"><button class="btn btn-ghost btn-sm" onclick="addSupplierOpeningDebt('${s.id}')">إضافة دين سابق</button>${s.balance>0.01?` <button class="btn btn-danger btn-sm" onclick="writeOffSupplierDebt('${s.id}')">إتلاف دين</button>`:""}</div>` : ""}
  </div>`;
  };
  // layout: a column of buttons on the right, the chosen card on the left.
  // rent cards («إيجار») always get their own button; fully paid suppliers share one button «المسدّدين بالكامل»
  const isRent = s=>s.kind==="إيجار";
  const zeroOf = s=> s.balance<0.005;
  const owing = state.suppliers.filter(s=>isRent(s) || !zeroOf(s));
  const groupSettled = state.suppliers.filter(s=>!isRent(s) && zeroOf(s));
  const paidOf = s=>(s.payments||[]).reduce((a,p)=>a+p.amount,0);
  const keys = [...owing.map(s=>s.id), ...(groupSettled.length ? ["__settled__"] : [])];
  if(!keys.includes(supSelectedKey)) supSelectedKey = keys[0] || null;
  // one line per supplier (name, status, arrow); the card (payments, debts, forms) opens under the line
  const rowFor = s=>{
    const st = s.balance>0.005 ? `<span style="color:var(--loss);">● متبقي ${fmtSar(s.balance)} ﷼</span>` : `<span style="color:var(--profit);">✓ مسدّد</span>`;
    return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td><b>${esc(s.name)}</b></td><td>${esc(s.kind||"مورد")}</td><td class="debt-desk">${esc(s.phone||"—")}</td><td>${st}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="5"><div class="sup-open">${cardOf(s)}</div></td></tr>`;
  };
  const groupRow = groupSettled.length ? `<tr class="debt-line" onclick="toggleDebtRow(this)"><td><b>المسدّدين بالكامل</b></td><td>—</td><td class="debt-desk">—</td><td><span style="color:var(--profit);">✓ ${groupSettled.length} ${groupSettled.length===1?"مورد":"موردين"}</span></td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="5"><div class="sup-open">${groupSettled.map(s=>`<p class="sub" style="margin:6px 0;">${esc(s.name)} — ${esc(s.kind||"مورد")} — المسدّد: ${paidOf(s).toFixed(0)} ريال</p>`).join("")}</div></td></tr>` : "";
  const rows = owing.map(rowFor).join("") + groupRow;
  el.innerHTML = (owing.length || groupSettled.length)
    ? `<div class="table-wrap"><table class="sup-table"><thead><tr><th>الاسم</th><th>النوع</th><th class="debt-desk">الجوال</th><th>الحالة</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<p class="sub">ما فيه موردين أو دائنين بعد.</p>`;
}
let supSelectedKey = null;
function selectSupplierKey(key){ supSelectedKey = key; renderSuppliers(); }
function readOpeningDebtInputs(){
  const amount = parseFloat(($("newSupplierDebt")||{}).value)||0, note = (($("newSupplierDebtNote")||{}).value||"").trim();
  return {amount, note};
}
async function addSupplier(){
  const name = $("newSupplierName").value.trim(), phone = $("newSupplierPhone").value.trim(), kind = ($("newSupplierKind")||{}).value || "مورد";
  if(!name){ showToast("أدخل الاسم"); return; }
  if(state.suppliers.some(x=>x.name===name)){ showToast("الاسم موجود من قبل — أضف الدين السابق من بطاقته"); return; }
  const {amount, note} = readOpeningDebtInputs();
  if(amount<0){ showToast("المبلغ لازم يكون موجب"); return; }
  if(amount>0 && (!currentUser || currentUser.role!=="مدير")){ showToast("تسجيل دين سابق للمدير فقط"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  const s = {id:newId(), name, phone, kind, notes:"", balance:0, openingDebts:[]};
  if(amount>0){ s.openingDebts.push({id:newId(), date:todayStr(), amount, note, recordedBy:currentUser.username}); s.balance += amount; }
  state.suppliers.push(s);
  if(!await saveStateWithRollback(snapshot)) return;
  if(amount>0) logAudit("supplier_opening_debt", {supplierName:name, kind, amount, note});
  ["newSupplierName","newSupplierPhone","newSupplierDebt","newSupplierDebtNote"].forEach(id=>{ if($(id)) $(id).value=""; });
  showToast(amount>0 ? `تمت إضافة ${name} بدين سابق ${amount.toFixed(0)} ريال` : `تمت إضافة ${name}`);
}
// a debt from before the app, added to an existing supplier / landlord / person
async function addSupplierOpeningDebt(supId){
  const s = state.suppliers.find(x=>x.id===supId); if(!s) return;
  if(!currentUser || currentUser.role!=="مدير"){ showToast("تسجيل دين سابق للمدير فقط"); return; }
  const raw = prompt(`كم الدين السابق على المحل لـ${s.name} (ريال)؟`);
  if(raw===null) return;
  const amount = parseFloat(raw)||0;
  if(!(amount>0)){ showToast("أدخل مبلغ صحيح"); return; }
  const note = (prompt("ملاحظة (اختياري) — مثلاً: إيجار شهرين متأخر") || "").trim();
  if(!await confirmWithPassword(`تسجيل دين سابق ${amount.toFixed(0)} ريال لـ${s.name}؟ ينضاف على المستحق له ويتسدد من زر «تسديد».\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  s.openingDebts = s.openingDebts||[];
  s.openingDebts.push({id:newId(), date:todayStr(), amount, note, recordedBy:currentUser.username});
  s.balance += amount;
  if(await saveStateWithRollback(snapshot)){
    logAudit("supplier_opening_debt", {supplierName:s.name, kind:s.kind||"مورد", amount, note});
    showToast(`تم تسجيل دين سابق ${amount.toFixed(0)} ريال لـ${s.name}`);
  }
}
let supplierPayRunning = false; // a second click while a payment is being saved must not record it twice
async function paySupplier(supId){
  if(supplierPayRunning){ showToast("التسديد جاري حفظه — انتظر لين تطلع الرسالة"); return; }
  supplierPayRunning = true;
  try{ await paySupplierOnce(supId); } finally{ supplierPayRunning = false; }
}
async function paySupplierOnce(supId){
  const s = state.suppliers.find(x=>x.id===supId); if(!s) return;
  const amtInp = document.querySelector(`.supplier-pay-amount[data-sup="${supId}"]`);
  const boxSel = document.querySelector(`.supplier-pay-box[data-sup="${supId}"]`);
  const amount = parseFloat(amtInp.value)||0;
  if(amount<=0){ showToast("أدخل مبلغ صحيح"); return; }
  // more than is owed: the extra becomes a «رصيد مقدّم» (advance) with the supplier, used up by the next purchases/debts.
  // the manager confirms it with the password, because it leaves a credit on the card
  const advance = amount - s.balance > 0.01 ? amount - s.balance : 0;
  if(advance > 0.01){
    if(!currentUser || currentUser.role!=="مدير"){ showToast("الدفع أكبر من المستحق — للمدير فقط (رصيد مقدّم)"); return; }
    if(!await confirmWithPassword(`المبلغ أكبر من المستحق بـ${fmtSar(advance)} ريال.\nالزيادة تُسجّل «رصيد مقدّم» لـ${s.name} وتنخصم من الفواتير والدفعات الجاية.\nأدخل كلمة مرورك للتأكيد.`)) return;
  }
  const box = findCashBox(boxSel.value);
  if(!box){ showToast("اختر صندوق الدفع"); return; }
  if(boxTotal(box) < amount){ showToast(`الرصيد غير كافٍ بالصندوق (المتاح ${boxTotal(box).toFixed(0)} ريال)`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  box.balance -= amount; s.balance -= amount;
  s.payments = s.payments||[];
  // the سند صرف number comes from the payments counter, as every other payment voucher (the snapshot restores it on failure)
  const payment = {id:newId(), date:todayStr(), amount, boxId:box.id, recordedBy:currentUser.username, voucherNo:nextPaymentVoucherNo(), balanceAfter:s.balance, ...(advance>0.01 ? {advanceAmount:advance} : {})};
  s.payments.push(payment);
  if(await saveStateWithRollback(snapshot)){
    logAudit("supplier_paid", {supplierName:s.name, amount});
    showToast(`تم تسديد ${amount.toFixed(0)} ريال لـ${s.name} — المتبقي ${s.balance.toFixed(0)}`);
    printSupplierReceipt(s, payment);
  }
}
// manager: cancel a payment to a supplier that was recorded by mistake (e.g. twice) — the money goes back
// to the box it came from and the amount is owed again, and the cancellation is written to the audit log
async function reverseSupplierPayment(supId, payId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("إلغاء السند للمدير فقط"); return; }
  const s = state.suppliers.find(x=>x.id===supId); if(!s) return;
  const p = (s.payments||[]).find(x=>x.id===payId); if(!p) return;
  const box = p.boxId ? findCashBox(p.boxId) : null;
  if(!box){ showToast("ما لقينا الصندوق اللي انصرف منه السند"); return; }
  if(!await confirmWithPassword(`إلغاء سند صرف ${p.voucherNo||""} لـ${s.name} بمبلغ ${fmtSar(p.amount)} ﷼؟\nيرجع ${fmtSar(p.amount)} ﷼ للصندوق ${box.name}، ويرجع المستحق على المورد بنفس المبلغ.\nأدخل كلمة مرورك للتأكيد.`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  box.balance += p.amount; s.balance += p.amount;
  s.payments = s.payments.filter(x=>x.id!==payId);
  if(await saveStateWithRollback(snapshot)){
    logAudit("supplier_payment_reversed", {supplierName:s.name, voucherNo:p.voucherNo||null, amount:p.amount, date:p.date||null, box:box.name});
    showToast(`تم إلغاء السند — رجع ${fmtSar(p.amount)} ﷼ للصندوق والمستحق`);
    renderSuppliers();
  }
}
// سند صرف for a payment to a supplier / creditor (printHtml opens the print dialog itself)
function printSupplierReceipt(s, p){
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const row = (k,v,b)=> `<tr${b?' style="font-weight:800;"':""}><td>${k}</td><td>${v}</td></tr>`;
  const box = p.boxId ? findCashBox(p.boxId) : null;
  printHtml(`<h2>سند صرف — تسديد ${esc(s.kind||"مورد")}${p.voucherNo?` — رقم ${p.voucherNo}`:""}</h2>
    <p style="font-size:12px;">${state.settings.shopName?esc(state.settings.shopName)+" — ":""}التاريخ: ${esc(p.date||"—")}</p>
    <table><tbody>
      ${row("اسم الجهة", esc(s.name))}
      ${row("المبلغ المصروف", sar(p.amount), true)}
      ${box?row("صُرف من", `${esc(box.owner)} — ${esc(box.name)}`):""}
      ${p.balanceAfter!==undefined?row("المتبقي له بعد هذا السند", sar(p.balanceAfter), true):""}
      ${row("سجّله", esc(p.recordedBy||"—"))}
    </tbody></table>
    <p style="margin-top:26px;">استلمت المبلغ أعلاه — توقيع المستلم: ____________ &nbsp;&nbsp;&nbsp; توقيع المدير: ____________</p>`);
}
// reprint a payment already made (older payments may have no voucher number, and no remaining-after figure)
function reprintSupplierReceipt(supId, payId){
  const s = state.suppliers.find(x=>x.id===supId); if(!s) return;
  const p = (s.payments||[]).find(x=>x.id===payId); if(!p) return;
  printSupplierReceipt(s, p);
}

function refreshPurchaseForm(){
  const type = $("purchType").value;
  $("purchUnitLabel").textContent = type==="fabric" ? unitLabel() : "قطعة";
  if($("purchEntryUnitWrap")) $("purchEntryUnitWrap").style.display = type==="fabric" ? "" : "none";
  if(type!=="fabric" && $("purchEntryUnit")) $("purchEntryUnit").value = "meter";
  const cards = state.itemCards.filter(c=>c.type===type);
  const curSupplier = $("purchSupplier").value, curSourceBox = $("purchSourceBox").value, curOrigin = $("purchOrigin").value;
  $("purchItemDatalist").innerHTML = cards.map(c=>`<option value="${esc(c.name)}"></option>`).join("");
  $("purchSupplierDatalist").innerHTML = state.suppliers.filter(s=>(s.kind||"مورد")==="مورد").map(s=>`<option value="${esc(s.name)}"></option>`).join("");
  if(curSupplier){ const s = state.suppliers.find(x=>x.id===curSupplier); if(s) $("purchSupplierSearch").value = s.name; }
  $("purchSourceBox").innerHTML = userBoxes(currentUser.username).map(b=>`<option value="${b.id}" ${b.id===curSourceBox?"selected":""}>${b.name} (${typeLabel(b.type)}) — ${boxTotal(b).toFixed(0)} ﷼</option>`).join("");
  $("purchOrigin").innerHTML = `<option value="">-- اختر --</option>` + state.fabricOrigins.map(o=>`<option value="${esc(o)}" ${o===curOrigin?"selected":""}>${esc(o)}</option>`).join("");
  updatePurchItemStatus();
  updatePurchTotal();
}
function updatePurchItemStatus(){
  const type = $("purchType").value;
  const name = $("purchItemName").value.trim();
  const statusEl = $("purchItemStatus");
  const match = state.itemCards.find(c=>c.type===type && c.name===name);
  $("purchFabricExtraWrap").style.display = (type==="fabric" && name && !match) ? "" : "none";
  if(!name){ statusEl.textContent=""; return; }
  if(match){
    statusEl.innerHTML = `صنف موجود — التكلفة الحالية: ${match.currentCost.toFixed(2)} ريال، المتاح: ${cardAvailableQty(match).toFixed(1)} ${type==="fabric"?unitLabel():"قطعة"}`;
    statusEl.style.color = "var(--profit)";
  } else {
    statusEl.innerHTML = `صنف جديد — بيُنشأ تلقائياً كرت له عند الحفظ`;
    statusEl.style.color = "var(--gold-soft)";
  }
}
function updatePurchTotal(){
  const e = purchFabricEntry();
  $("purchTotal").value = (e.qty*e.unitPrice).toFixed(2);
  const note = $("purchYardNote");
  if(note) note.textContent = e.yardMode && (e.yardQty||e.yardPrice) ? `${e.yardQty} ياردة = ${e.qty} متر — سعر الياردة ${e.yardPrice} ﷼ = ${e.unitPrice.toFixed(2)} ﷼ للمتر` : "";
}
function updateManualCardLabels(){
  const type = $("manualCardType").value;
  const unitTxt = type==="fabric" ? unitLabel() : "قطعة";
  $("manualCardQtyLabel").textContent = `الكمية (رصيد أول المدة) — ${unitTxt}`;
  $("manualCardCostLabel").textContent = `تكلفة الوحدة (ريال لكل ${unitTxt})`;
  $("manualFabricExtraWrap").style.display = type==="fabric" ? "" : "none";
  const curOrigin = $("manualCardOrigin").value;
  $("manualCardOrigin").innerHTML = `<option value="">-- اختر --</option>` + state.fabricOrigins.map(o=>`<option value="${esc(o)}" ${o===curOrigin?"selected":""}>${esc(o)}</option>`).join("");
}
function addManualItemCard(){
  const type = $("manualCardType").value;
  const name = $("manualCardName").value.trim();
  const qty = parseFloat($("manualCardQty").value)||0;
  const cost = parseFloat($("manualCardCost").value)||0;
  if(!name){ showToast("أدخل اسم الصنف"); return; }
  if(state.itemCards.some(c=>c.type===type && c.name===name)){ showToast("فيه صنف بنفس الاسم والنوع موجود مسبقاً"); return; }
  let origin="", season="";
  if(type==="fabric"){
    origin = $("manualCardOrigin").value; season = $("manualCardSeason").value;
    if(!origin || !season){ showToast("صنف قماش جديد — لازم تحدد الصناعة والموسم قبل الحفظ"); return; }
  }
  const width = type==="fabric" ? (($("manualCardWidth")||{}).value || "عرضين") : undefined;
  const card = {id:newId(), code:nextItemCode(), name, type, unit: type==="fabric"?state.settings.measureUnit:"piece", width,
    currentCost:cost, openingBalance:qty, stockQty:0, reservedQty:0, active:true, minSalePrice:0, minPrices: type==="fabric"?{"رجال":0,"ولادي":0,"طفل":0}:{},
    origin: type==="fabric" ? origin : undefined, season: type==="fabric" ? season : undefined,
    prices: type==="fabric" ? {"رجال":0,"ولادي":0,"طفل":0} : undefined,
    qty: type==="fabric" ? {...widthFabricQty(width)} : undefined,
    salePrice: (type==="product"||type==="fabric") ? 0 : undefined };
  if(type!=="fabric") delete card.width;
  state.itemCards.push(card);
  notifyInventoryChange(`إضافة صنف «${name}» — الكمية ${invVal(qty)}، التكلفة ${invVal(cost)}`, name);
  $("manualCardName").value=""; $("manualCardQty").value=""; $("manualCardCost").value=""; $("manualCardOrigin").value=""; $("manualCardSeason").value="";
  saveState(); renderAll();
  showToast("تم إضافة الصنف");
}
// ---- bulk item import from an Excel/CSV file (admin only): template → preview with a verdict per row → confirm ----
const ITEM_IMPORT_COLS = ["النوع","اسم الصنف","الكمية","تكلفة الوحدة","سعر البيع","سعر رجال","سعر ولادي","سعر طفل","الصناعة","الموسم","العرض"];
const ITEM_IMPORT_MAX_ROWS = 2000;
let itemImportPending = null;
// SheetJS is only fetched when someone actually imports — nobody else pays for its size
function loadXlsxLib(){
  if(window.XLSX) return Promise.resolve();
  return new Promise((resolve, reject)=>{
    const s = document.createElement("script");
    s.src = "js/vendor/xlsx.mini.min.js"; s.onload = resolve; s.onerror = ()=> reject(new Error("xlsx"));
    document.head.appendChild(s);
  });
}
async function downloadItemImportTemplate(){
  try{ await loadXlsxLib(); } catch(e){ showToast("تعذّر تحميل مكتبة الإكسل — تأكد من الاتصال"); return; }
  const ws = XLSX.utils.aoa_to_sheet([
    ITEM_IMPORT_COLS,
    ["قماش","قماش ياباني أبيض",120,18,"",90,70,55,state.fabricOrigins[0]||"ياباني","صيفي","عرضين"],
    ["منتج","شماغ أحمر",30,45,95,"","","","",""],
    ["ملحق","أزرار صدف",500,0.3,"","","","","",""],
  ]);
  ws["!cols"] = ITEM_IMPORT_COLS.map(()=>({wch:16}));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "الأصناف");
  const blob = new Blob([XLSX.write(wb, {type:"array", bookType:"xlsx"})], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "items-import-template.xlsx";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=> URL.revokeObjectURL(a.href), 1000);
}
function importNum(v){
  if(v===null || v===undefined || v==="") return 0;
  if(typeof v==="number") return v;
  const s = String(v).trim().replace(/[٠-٩]/g, d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g,".").replace(/[,،\s]/g,"");
  return s==="" ? 0 : (isFinite(+s) ? +s : NaN);
}
function importType(v){
  const t = String(v||"").trim();
  if(["قماش","قماش (تفصيل)","fabric"].includes(t)) return "fabric";
  if(["منتج","منتج جاهز","منتج جاهز (بيع)","product"].includes(t)) return "product";
  if(["ملحق","ملحق فعلي","addon"].includes(t)) return "addon";
  return null;
}
// turns the sheet into rows with a verdict each; nothing touches state here
function buildItemImportRows(aoa){
  const header = (aoa[0]||[]).map(h=>String(h||"").trim());
  const col = {}; ITEM_IMPORT_COLS.forEach(c=>{ col[c] = header.indexOf(c); });
  if(col["النوع"]<0 || col["اسم الصنف"]<0) return {error:"الملف ما فيه عمودي \"النوع\" و\"اسم الصنف\" — استخدم القالب"};
  const get = (r,c)=> col[c]>=0 ? r[col[c]] : "";
  const dataRows = aoa.slice(1).map((r,i)=>({r, line:i+2})).filter(({r})=> r.some(v=>String(v??"").trim()!==""));
  if(dataRows.length > ITEM_IMPORT_MAX_ROWS) return {error:`الملف فيه ${dataRows.length} سطر — الحد ${ITEM_IMPORT_MAX_ROWS} في المرة الواحدة`};
  const seen = new Set();
  const rows = dataRows.map(({r,line})=>{
    const type = importType(get(r,"النوع"));
    const name = String(get(r,"اسم الصنف")||"").trim();
    const qty = importNum(get(r,"الكمية")), cost = importNum(get(r,"تكلفة الوحدة")), salePrice = importNum(get(r,"سعر البيع"));
    const prices = {"رجال":importNum(get(r,"سعر رجال")),"ولادي":importNum(get(r,"سعر ولادي")),"طفل":importNum(get(r,"سعر طفل"))};
    const origin = String(get(r,"الصناعة")||"").trim(), season = String(get(r,"الموسم")||"").trim();
    const widthRaw = String(get(r,"العرض")||"").trim(), width = widthRaw || "عرضين";
    let error = null;
    if(!name) error = "اسم الصنف فاضي";
    else if(!type) error = `النوع "${get(r,"النوع")}" غير معروف (قماش / منتج / ملحق)`;
    else if([qty,cost,salePrice,...Object.values(prices)].some(n=>isNaN(n))) error = "فيه رقم مكتوب غلط";
    else if([qty,cost,salePrice,...Object.values(prices)].some(n=>n<0)) error = "فيه رقم بالسالب";
    else if(type==="fabric" && !state.fabricOrigins.includes(origin)) error = origin ? `الصناعة "${origin}" غير معرّفة في الإعدادات` : "القماش لازم له صناعة";
    else if(type==="fabric" && !["صيفي","شتوي"].includes(season)) error = "القماش لازم له موسم (صيفي / شتوي)";
    else if(type==="fabric" && !FABRIC_WIDTHS.includes(width)) error = `العرض "${widthRaw}" غير معروف (عرض / عرضين)`;
    else if(state.itemCards.some(c=>c.type===type && c.name===name)) error = "فيه صنف بنفس الاسم والنوع موجود مسبقاً";
    else if(seen.has(type+"|"+name)) error = "مكرر داخل الملف";
    if(!error) seen.add(type+"|"+name);
    return {line, type, name, qty, cost, salePrice, prices, origin, season, width, error};
  });
  return {rows};
}
async function previewItemImport(file){
  const wrap = $("itemImportPreview");
  if(!currentUser || currentUser.role!=="مدير"){ showToast("الاستيراد للمدير فقط"); return; }
  if(file.size > 5*1024*1024){ showToast("حجم الملف أكبر من 5 ميجا"); return; }
  try{ await loadXlsxLib(); } catch(e){ showToast("تعذّر تحميل مكتبة الإكسل — تأكد من الاتصال"); return; }
  let aoa;
  try{
    const wb = XLSX.read(await file.arrayBuffer(), {type:"array"});
    aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, defval:"", raw:true});
  } catch(e){ showToast("تعذّرت قراءة الملف — تأكد إنه ملف إكسل أو CSV"); return; }
  const res = buildItemImportRows(aoa);
  if(res.error){ itemImportPending = null; wrap.innerHTML = `<p class="locked-note" style="color:var(--loss);">${esc(res.error)}</p>`; return; }
  const ok = res.rows.filter(r=>!r.error), bad = res.rows.filter(r=>r.error);
  itemImportPending = {fileName:file.name, rows:res.rows};
  const typeTxt = t=> t==="fabric"?"قماش":t==="product"?"منتج":t==="addon"?"ملحق":"—";
  wrap.innerHTML = `<p class="sub" style="margin:8px 0;">الملف: <b>${esc(file.name)}</b> — سليم: <b style="color:var(--profit);">${ok.length}</b> — مرفوض: <b style="color:var(--loss);">${bad.length}</b></p>
    <div style="max-height:320px;overflow:auto;"><table><thead><tr><th>سطر</th><th>النوع</th><th>الاسم</th><th>الكمية</th><th>التكلفة</th><th>الحالة</th></tr></thead><tbody>` +
    res.rows.map(r=>`<tr><td>${r.line}</td><td>${typeTxt(r.type)}</td><td>${esc(r.name)}</td><td>${isNaN(r.qty)?"—":r.qty}</td><td>${isNaN(r.cost)?"—":r.cost}</td><td style="color:${r.error?"var(--loss)":"var(--profit)"};">${r.error?esc(r.error):"✓ جاهز"}</td></tr>`).join("") +
    `</tbody></table></div>
    <div class="actions-row" style="margin-top:10px;">
      <button class="btn btn-gold btn-sm" id="itemImportConfirmBtn" ${ok.length?"":"disabled"}>استيراد ${ok.length} صنف</button>
      <button class="btn btn-ghost btn-sm" id="itemImportCancelBtn">إلغاء</button>
    </div>`;
  $("itemImportConfirmBtn").addEventListener("click", confirmItemImport);
  $("itemImportCancelBtn").addEventListener("click", cancelItemImport);
}
function cancelItemImport(){ itemImportPending = null; $("itemImportPreview").innerHTML = ""; $("itemImportFile").value = ""; }
async function confirmItemImport(){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("الاستيراد للمدير فقط"); return; }
  if(!itemImportPending) return;
  // re-checked against the state as it is now — someone may have added one of these names since the preview
  const rows = itemImportPending.rows.filter(r=>!r.error && !state.itemCards.some(c=>c.type===r.type && c.name===r.name));
  if(!rows.length){ showToast("ما فيه أصناف جديدة للاستيراد"); return; }
  if(!await showConfirm(`استيراد ${rows.length} صنف من الملف "${itemImportPending.fileName}"؟`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  const batchId = newId(), createdAt = serverNowIso();
  rows.forEach(r=>{
    state.itemCards.push({id:newId(), code:nextItemCode(), name:r.name, type:r.type, unit: r.type==="fabric"?state.settings.measureUnit:"piece",
      currentCost:r.cost, openingBalance:r.qty, stockQty:0, reservedQty:0, active:true, minSalePrice:0, minPrices: r.type==="fabric"?{"رجال":0,"ولادي":0,"طفل":0}:{},
      origin: r.type==="fabric" ? r.origin : undefined, season: r.type==="fabric" ? r.season : undefined,
      prices: r.type==="fabric" ? r.prices : undefined, width: r.type==="fabric" ? r.width : undefined,
      qty: r.type==="fabric" ? {...widthFabricQty(r.width)} : undefined,
      salePrice: r.type==="product" ? r.salePrice : (r.type==="fabric" ? 0 : undefined),
      createdAt, createdBy:currentUser.username, importBatchId:batchId});
  });
  notifyInventoryChange(`استيراد ${rows.length} صنف من ملف «${itemImportPending.fileName}»: ${rows.slice(0,10).map(r=>r.name).join("، ")}${rows.length>10?"…":""}`, "");
  if(await saveStateWithRollback(snapshot)){
    logAudit("items_imported", {batchId, fileName:itemImportPending.fileName, count:rows.length, items:rows.slice(0,100).map(r=>`${r.name} (${r.qty})`)});
    cancelItemImport(); renderAll();
    showToast(`تم استيراد ${rows.length} صنف`);
  }
}
// ---- purchase invoices: several items on one invoice, and editing a saved one ----
// Each item is still its own record in state.purchases (stock, supplier balance, boxes, VAT, returns and the
// item statement all read them that way); the items of one invoice share its number, supplier, payment
// and voucher. Editing reverses the invoice's old effects and applies the new ones in one save.
let purchLines = [];          // items added to the invoice on screen
let editingPurchaseNo = null; // the invoice number being edited, or null for a new invoice
function purchUnitTxt(type){ return type==="fabric" ? unitLabel() : "قطعة"; }
// Fabric can be typed in yards: the record always stores meters (stock, costs and statements use meters),
// and the yard figures are kept beside it so the invoice can be printed in yards. 1 yard = 0.9144 m.
const YARD_TO_M = 0.9144;
function purchFabricEntry(){
  const qty = parseFloat($("purchQty").value)||0, price = parseFloat($("purchUnitPrice").value)||0;
  const yardMode = $("purchType").value==="fabric" && !!$("purchEntryUnit") && $("purchEntryUnit").value==="yard";
  if(!yardMode) return {qty, unitPrice:price, yardQty:null, yardPrice:null, yardMode:false};
  // the meter price is not rounded, so the invoice total in meters equals the total in yards
  return {qty: Math.round(qty*YARD_TO_M*10000)/10000, unitPrice: price/YARD_TO_M, yardQty:qty, yardPrice:price, yardMode:true};
}
function readPurchLineFields(){
  const type = $("purchType").value, name = $("purchItemName").value.trim();
  const entry = purchFabricEntry();
  const qty = entry.qty, unitPrice = entry.unitPrice;
  if(!name && !qty && !unitPrice) return {empty:true};
  if(!name) return {error:"أدخل اسم الصنف"};
  if(qty<=0 || unitPrice<=0) return {error:`أدخل كمية وسعر صحيحين لـ«${name}»`};
  const exists = state.itemCards.some(c=>c.type===type && c.name===name) || purchLines.some(l=>l.type===type && l.name===name && l.origin);
  let origin = "", season = "";
  if(type==="fabric" && !exists){
    origin = $("purchOrigin").value; season = $("purchSeason").value;
    if(!origin || !season) return {error:`«${name}» صنف قماش جديد — لازم تحدد الصناعة والموسم`};
  }
  return {line:{id:null, type, name, qty, unitPrice, origin, season, yardQty:entry.yardQty, yardPrice:entry.yardPrice}};
}
function clearPurchLineFields(){
  $("purchQty").value=""; $("purchUnitPrice").value=""; $("purchItemName").value=""; $("purchTotal").value="";
  $("purchItemStatus").textContent=""; $("purchOrigin").value=""; $("purchSeason").value=""; $("purchFabricExtraWrap").style.display="none";
}
function addPurchLine(){
  const r = readPurchLineFields();
  if(r.empty){ showToast("عبّي الصنف والكمية والسعر أول"); return; }
  if(r.error){ showToast(r.error); return; }
  purchLines.push(r.line); clearPurchLineFields(); renderPurchLines();
  showToast(`انضاف «${r.line.name}» للفاتورة — ${purchLines.length} صنف`);
}
function removePurchLine(i){ purchLines.splice(i,1); renderPurchLines(); }
function editPurchLine(i){
  const l = purchLines[i]; if(!l) return;
  $("purchType").value = l.type; refreshPurchaseForm();
  const inYards = l.yardQty!=null && l.type==="fabric";
  if($("purchEntryUnit")) $("purchEntryUnit").value = inYards ? "yard" : "meter";
  $("purchItemName").value = l.name; $("purchQty").value = inYards ? l.yardQty : l.qty; $("purchUnitPrice").value = inYards ? l.yardPrice : l.unitPrice;
  updatePurchItemStatus(); if(l.origin) $("purchOrigin").value = l.origin; if(l.season) $("purchSeason").value = l.season; updatePurchTotal();
  // the line keeps its id (an edited invoice's item) when it goes back in
  window.__purchLineKeepId = l.id;
  purchLines.splice(i,1); renderPurchLines();
}
function renderPurchLines(){
  const el = $("purchLinesView"); if(!el) return;
  if(!purchLines.length){ el.innerHTML = ""; return; }
  const total = purchLines.reduce((a,l)=>a+l.qty*l.unitPrice,0);
  const typeTxt = t=> t==="fabric"?"قماش":t==="product"?"منتج":"ملحق";
  el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>#</th><th>الصنف</th><th>النوع</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th><th></th></tr></thead><tbody>
    ${purchLines.map((l,i)=>`<tr><td>${i+1}</td><td>${esc(l.name)}</td><td>${typeTxt(l.type)}</td><td>${l.yardQty!=null?`${l.yardQty} ياردة = ${l.qty} م`:`${l.qty} ${purchUnitTxt(l.type)}`}</td><td>${l.yardPrice!=null?`${fmtSar(l.yardPrice)} ﷼/ياردة = `:""}${fmtSar(l.unitPrice)} ﷼${l.yardPrice!=null?"/م":""}</td><td>${fmtSar(l.qty*l.unitPrice)} ﷼</td>
      <td style="white-space:nowrap;"><button type="button" class="btn btn-ghost btn-sm" onclick="editPurchLine(${i})">تعديل</button> <button type="button" class="btn btn-danger btn-sm" onclick="removePurchLine(${i})">حذف</button></td></tr>`).join("")}
    </tbody><tfoot><tr style="font-weight:800;"><td colspan="5">إجمالي الفاتورة (${purchLines.length} صنف)</td><td>${fmtSar(total)} ﷼</td><td></td></tr></tfoot></table></div>`;
}
function purchaseInvoiceLines(invoiceNo){ return state.purchases.filter(p=>String(p.invoiceNo)===String(invoiceNo)); }
function purchaseInvoiceLocked(lines){
  const ids = new Set(lines.map(l=>l.id));
  if((state.purchaseReturns||[]).some(r=> r.linkedPurchaseId && ids.has(r.linkedPurchaseId))) return "عليها مرتجع مشتريات مربوط — ما تتعدل";
  return "";
}
function startEditPurchase(invoiceNo){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("تعديل فواتير المشتريات للمدير فقط"); return; }
  const lines = purchaseInvoiceLines(invoiceNo); if(!lines.length) return;
  const lock = purchaseInvoiceLocked(lines); if(lock){ showToast(lock); return; }
  const first = lines[0];
  editingPurchaseNo = first.invoiceNo;
  purchLines = lines.map(p=>{ const c = findItemCard(p.itemCardId); return {id:p.id, type:c?c.type:"fabric", name:c?c.name:"—", qty:p.quantity, unitPrice:p.unitPrice, origin:"", season:"", yardQty:p.yardQty!=null?p.yardQty:null, yardPrice:p.yardPrice!=null?p.yardPrice:null}; });
  const sup = state.suppliers.find(x=>x.id===first.supplierId);
  $("purchSupplier").value = first.supplierId||""; $("purchSupplierSearch").value = sup ? sup.name : "";
  $("purchPayStatus").value = first.payStatus; $("purchSourceBoxWrap").style.display = first.payStatus==="paid" ? "" : "none";
  refreshPurchaseForm();
  if(first.payStatus==="paid" && first.sourceBoxId){
    if(![...$("purchSourceBox").options].some(o=>o.value===first.sourceBoxId)){ const b = findCashBox(first.sourceBoxId); if(b) $("purchSourceBox").insertAdjacentHTML("beforeend", `<option value="${b.id}">${esc(b.owner)} — ${esc(b.name)} (${typeLabel(b.type)})</option>`); }
    $("purchSourceBox").value = first.sourceBoxId;
  }
  $("purchVatStatus").value = first.vatStatus || "شاملة";
  $("purchSupplierInvNo").value = first.supplierInvoiceNo || "";
  clearPurchLineFields(); renderPurchLines();
  $("purchFormTitle").textContent = `تعديل فاتورة الشراء رقم ${first.invoiceNo}`;
  $("purchEditBanner").style.display = "";
  $("purchEditBanner").innerHTML = `<div class="note-box" style="margin-bottom:10px;">تعدّل فاتورة رقم <b>${esc(first.invoiceNo)}</b> بتاريخ ${esc(first.date)}. عدّل الأصناف أو احذف أو أضف، وغيّر المورد أو الدفع لو تبي، واضغط «حفظ التعديل». المخزون والصندوق وحساب المورد يتعدلون بالفرق.</div>`;
  $("addPurchaseBtn").textContent = "حفظ التعديل"; $("cancelPurchEditBtn").style.display = "";
  $("purchFormTitle").scrollIntoView({behavior:"smooth", block:"start"});
}
function cancelPurchaseEdit(){
  editingPurchaseNo = null; purchLines = []; clearPurchLineFields(); renderPurchLines();
  $("purchFormTitle").textContent = "فاتورة مشتريات جديدة";
  $("purchEditBanner").style.display = "none"; $("purchEditBanner").innerHTML = "";
  $("addPurchaseBtn").textContent = "حفظ فاتورة الشراء"; $("cancelPurchEditBtn").style.display = "none";
  $("purchSupplierInvNo").value = ""; $("purchImageFile").value = "";
}
async function addPurchase(){
  const supplierId = $("purchSupplier").value;
  if(!supplierId){ showToast("اختر مورد حقيقي من القائمة (اكتب اسمه واختره من الاقتراحات) — أو أضف مورد جديد أول من شاشة الموردين"); return; }
  // whatever is still typed in the item fields counts as one more item
  const pending = readPurchLineFields();
  if(pending.error){ showToast(pending.error); return; }
  const lines = purchLines.slice(); if(pending.line){ pending.line.id = window.__purchLineKeepId || null; lines.push(pending.line); }
  if(!lines.length){ showToast("أضف صنف واحد على الأقل للفاتورة"); return; }
  const payStatus = $("purchPayStatus").value;
  const sourceBoxId = $("purchSourceBox").value;
  const supplierInvoiceNo = $("purchSupplierInvNo").value.trim();
  const vatStatus = $("purchVatStatus").value;
  const editing = editingPurchaseNo!==null;
  if(editing && (!currentUser || currentUser.role!=="مدير")){ showToast("تعديل فواتير المشتريات للمدير فقط"); return; }
  const oldLines = editing ? purchaseInvoiceLines(editingPurchaseNo) : [];
  if(editing){ const lock = purchaseInvoiceLocked(oldLines); if(lock){ showToast(lock); return; } }
  const imageFile = $("purchImageFile").files[0];
  let imageData = null;
  if(imageFile){
    if(imageFile.size > 1024*1024){ showToast("حجم الصورة أكبر من 1 ميجا — اختر صورة أصغر"); return; }
    imageData = await new Promise(resolve=>{ const reader = new FileReader(); reader.onload = ()=> resolve(reader.result); reader.onerror = ()=> resolve(null); reader.readAsDataURL(imageFile); });
  }
  const total = lines.reduce((a,l)=>a+l.qty*l.unitPrice,0);
  if(editing){
    const oldTotal = oldLines.reduce((a,p)=>a+p.total,0);
    if(!await showConfirm(`حفظ تعديل فاتورة الشراء رقم ${editingPurchaseNo}؟\nقبل: ${oldLines.length} صنف — ${fmtSar(oldTotal)} ريال\nبعد: ${lines.length} صنف — ${fmtSar(total)} ريال\nالمخزون والصندوق وحساب المورد يتعدلون بالفرق.`)) return;
  }
  const snapshot = JSON.parse(JSON.stringify(state));
  const fail = msg=>{ state = snapshot; showToast(msg); return false; };
  const negBefore = new Set(state.itemCards.filter(c=>cardAvailableQty(c) < -0.001).map(c=>c.id));
  // 1. take the old invoice back out (edit)
  const oldFirst = oldLines[0] || null;
  if(editing){
    oldLines.forEach(p=>{
      const c = findItemCard(p.itemCardId);
      if(c){ c.stockQty = (c.stockQty||0) - p.quantity; if(c.type==="fabric") state.advisory.fabric += p.total; }
      if(p.payStatus==="paid"){ const b = findCashBox(p.sourceBoxId); if(b) b.balance += p.total; }
      else { const sp = state.suppliers.find(x=>x.id===p.supplierId); if(sp) sp.balance -= p.total; }
    });
    const oldIds = new Set(oldLines.map(p=>p.id));
    state.purchases = state.purchases.filter(p=>!oldIds.has(p.id));
  }
  // 2. the payment for the whole invoice
  if(payStatus==="paid"){
    const box = findCashBox(sourceBoxId);
    if(!box) return fail("اختر مصدر الدفع");
    if(boxTotal(box) < total - 0.001) return fail(`الرصيد غير كافٍ (المتاح ${boxTotal(box).toFixed(0)} ريال، والفاتورة ${fmtSar(total)} ريال)`);
    box.balance -= total;
  } else {
    const sup = state.suppliers.find(s=>s.id===supplierId);
    if(!sup) return fail("المورد غير موجود");
    sup.balance += total;
  }
  if(editing && oldFirst && oldFirst.payStatus==="deferred"){
    const oldSup = state.suppliers.find(x=>x.id===oldFirst.supplierId);
    if(oldSup && oldSup.balance < -0.01) return fail(`ما يصير — ${oldSup.name} مسدّد له أكثر من الفاتورة بعد التعديل (المتبقي له يصير ${fmtSar(oldSup.balance)}). عدّل تسديداته أول`);
  }
  // 3. the items
  const invoiceNo = editing ? editingPurchaseNo : nextPurchaseInvoiceNo();
  const date = editing ? oldFirst.date : todayStr();
  const notes = [];
  const freeOldIds = oldLines.map(p=>p.id);
  lines.forEach((l, i)=>{
    let card = state.itemCards.find(c=>c.type===l.type && c.name===l.name);
    if(!card){
      card = {id:newId(), code:nextItemCode(), name:l.name, type:l.type, unit: l.type==="fabric"?state.settings.measureUnit:"piece",
        currentCost:0, openingBalance:0, stockQty:0, reservedQty:0, active:true, minSalePrice:0, minPrices: l.type==="fabric"?{"رجال":0,"ولادي":0,"طفل":0}:{},
        origin: l.type==="fabric" ? l.origin : undefined, season: l.type==="fabric" ? l.season : undefined,
        prices: l.type==="fabric" ? {"رجال":0,"ولادي":0,"طفل":0} : undefined, width: l.type==="fabric" ? "عرضين" : undefined,
        qty: l.type==="fabric" ? {...widthFabricQty("عرضين")} : undefined, salePrice: (l.type==="product"||l.type==="fabric") ? 0 : undefined };
      state.itemCards.push(card);
    }
    const lineTotal = l.qty*l.unitPrice;
    card.stockQty = (card.stockQty||0) + l.qty;
    const oldCost = card.currentCost; card.currentCost = l.unitPrice;
    if(card.type==="fabric") state.advisory.fabric -= lineTotal;
    notes.push(`«${card.name}» ${invVal(l.qty)} × ${invVal(l.unitPrice)}${Math.abs((oldCost||0)-l.unitPrice)>0.001?` (التكلفة ${invVal(oldCost)} ← ${invVal(l.unitPrice)})`:""}`);
    // an edited invoice's items keep their ids (and the first keeps the voucher number)
    const id = (l.id && freeOldIds.includes(l.id)) ? l.id : newId();
    const rec = {id, invoiceNo, date, supplierId, itemCardId:card.id, quantity:l.qty, unitPrice:l.unitPrice, total:lineTotal, payStatus,
      sourceBoxId: payStatus==="paid"?sourceBoxId:null, recordedBy: editing ? (oldFirst.recordedBy||currentUser.username) : currentUser.username,
      supplierInvoiceNo, imageData: i===0 ? (imageData || (oldFirst && oldFirst.imageData) || null) : null, vatStatus,
      yardQty: l.yardQty!=null?l.yardQty:null, yardPrice: l.yardPrice!=null?l.yardPrice:null};
    if(i===0 && editing && oldFirst.voucherNo && payStatus==="paid" && oldFirst.payStatus==="paid") rec.voucherNo = oldFirst.voucherNo;
    if(editing){ rec.editedAt = todayStr(); rec.editedBy = currentUser.username; }
    state.purchases.push(rec);
  });
  // nothing may end up below what was already used/reserved from stock
  const neg = state.itemCards.find(c=> !negBefore.has(c.id) && cardAvailableQty(c) < -0.001);
  if(neg) return fail(`ما يصير — «${neg.name}» يصير رصيده بالسالب (${cardAvailableQty(neg).toFixed(1)}) لأن جزء منه انصرف أو محجوز. خفّف التعديل على هالصنف`);
  notifyInventoryChange(`${editing?`تعديل فاتورة شراء رقم ${invoiceNo}`:`فاتورة شراء رقم ${invoiceNo}`} — ${notes.join("، ")} (الإجمالي ${invVal(total)})`, lines.map(l=>l.name).join("، "));
  window.__purchLineKeepId = null;
  if(await saveStateWithRollback(snapshot)){
    if(editing) logAudit("purchase_edited", {invoiceNo, before: oldLines.map(p=>{ const c=findItemCard(p.itemCardId); return `${c?c.name:"—"} ${p.quantity}×${p.unitPrice}`; }), after: lines.map(l=>`${l.name} ${l.qty}×${l.unitPrice}`), oldTotal: oldLines.reduce((a,p)=>a+p.total,0), total, payStatus});
    else logAudit("purchase_recorded", {invoiceNo, items: lines.map(l=>`${l.name} ${l.qty}×${l.unitPrice}`), total, payStatus});
    cancelPurchaseEdit();
    showToast(editing ? `تم تعديل فاتورة الشراء رقم ${invoiceNo}` : `تم حفظ فاتورة الشراء رقم ${invoiceNo} — ${lines.length} صنف`);
  }
}
function nextPurchaseInvoiceNo(){ const n=state.settings.nextPurchaseInvoiceNumber||1; state.settings.nextPurchaseInvoiceNumber=n+1; return n; }
function renderPurchases(){
  const tbody = $("purchasesBody");
  renderPurchMergePanel();
  const groups = []; const byNo = {};
  state.purchases.forEach(p=>{ const k = String(p.invoiceNo); if(!byNo[k]){ byNo[k] = []; groups.push(byNo[k]); } byNo[k].push(p); });
  const isAdmin = currentUser && currentUser.role==="مدير";
  // one line per purchase invoice (number, supplier, total, arrow); the rest and the buttons open under it
  tbody.innerHTML = groups.length ? groups.slice().reverse().map(lines=>{
    const p = lines[0];
    const sup = state.suppliers.find(s=>s.id===p.supplierId);
    const names = lines.map(x=>{ const c = findItemCard(x.itemCardId); return c ? esc(c.name) : "—"; });
    const total = lines.reduce((a,x)=>a+x.total,0);
    const img = lines.find(x=>x.imageData);
    const locked = purchaseInvoiceLocked(lines);
    const qtyTxt = lines.length>1 ? lines.map(x=>x.quantity).join(" + ") : p.quantity;
    const statusTxt = p.payStatus==="paid" ? "مدفوعة" : "آجلة";
    const buttons = `<button class="icon-btn" onclick="printPurchaseInvoice('${p.id}')" title="طباعة"><i data-lucide="printer"></i></button>${img?`<button class="icon-btn" onclick="previewPurchaseImage('${img.id}')" title="معاينة صورة فاتورة المورد"><i data-lucide="eye"></i></button>`:""}${isAdmin?`<button class="icon-btn" onclick="startEditPurchase('${esc(String(p.invoiceNo))}')" title="${locked?esc(locked):"تعديل الفاتورة"}"${locked?' style="opacity:.4;"':""}><i data-lucide="pencil"></i></button>`:""}`;
    return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td>${p.invoiceNo||"—"}${p.editedAt?`<br><span class="sub" style="font-size:10.5px;">معدّلة ${esc(p.editedAt)}</span>`:""}</td><td class="debt-desk">${esc(p.supplierInvoiceNo||"—")}</td><td class="debt-desk">${p.date}</td><td>${sup?esc(sup.name):"—"}</td>
      <td class="debt-desk">${lines.length>1?`<b>${lines.length} أصناف:</b> `:""}${names.join("، ")}</td><td class="debt-desk">${qtyTxt}</td><td class="amt-cell">${fmtSar(total)} ﷼</td><td class="debt-desk">${statusTxt}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="9"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`رقم فاتورة المورد: ${esc(p.supplierInvoiceNo||"—")}`, `التاريخ: ${p.date}`, `الأصناف: ${names.join("، ")}`, `الكمية: ${qtyTxt}`, `الحالة: ${statusTxt}`])}</div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${buttons}</div></td></tr>`;
  }).join("") : `<tr><td colspan="9">${emptyStateHtml("shopping-cart","ما فيه مشتريات مسجّلة بعد.")}</td></tr>`;
  refreshLucideIcons();
}
// ONE-TIME repair (removed from the screen after it runs): several deferred purchase invoices from the same supplier on the same day, each entered
// on its own (before the form took more than one item), become ONE invoice under the oldest number.
// Only the invoice number of their lines changes: items, quantities, totals, stock and the supplier's
// balance stay exactly as they were. Manager only, confirmed with the password, written to the audit log.
async function mergePurchaseInvoicesForDay(){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("الدمج للمدير فقط"); return; }
  if(state.settings.oneTimePurchaseMergeDone){ showToast("هذا الدمج انعمل مرة وحدة قبل"); return; }
  const supId = ($("purchMergeSupplier")||{}).value, day = ($("purchMergeDate")||{}).value;
  if(!supId || !day){ showToast("اختر المورد والتاريخ"); return; }
  const lines = state.purchases.filter(p=> p.supplierId===supId && p.date===day);
  const byNo = {}; lines.forEach(p=>{ const k = String(p.invoiceNo); (byNo[k] = byNo[k]||[]).push(p); });
  const groups = Object.keys(byNo).map(k=> byNo[k]).sort((a,b)=> Number(a[0].invoiceNo)-Number(b[0].invoiceNo));
  if(groups.length < 2){ showToast("ما فيه أكثر من فاتورة لهذا المورد بهذا اليوم"); return; }
  if(lines.some(p=> p.payStatus!=="deferred")){ showToast("فيه فواتير مدفوعة بين هذي — الدمج للآجلة بس، ما ينعمل هنا"); return; }
  const locked = groups.map(g=> purchaseInvoiceLocked(g)).find(Boolean);
  if(locked){ showToast(locked); return; }
  const keep = groups[0], keepNo = keep[0].invoiceNo, others = groups.slice(1);
  const total = lines.reduce((a,p)=>a+p.total,0);
  const sup = state.suppliers.find(x=>x.id===supId);
  const msg = `دمج فواتير شراء ${sup?sup.name:""} بتاريخ ${day} (آجلة):\n`
    + groups.map(g=> `- فاتورة ${g[0].invoiceNo}: ${g.length} صنف`).join("\n")
    + `\n\nتنجمع كلها تحت فاتورة رقم ${keepNo} (${lines.length} صنف، ${total.toFixed(2)} ريال).\n`
    + `الأرقام الثانية تنلغي. المخزون والمستحق على المورد ما يتغيرون.\nأدخل كلمة مرورك للتأكيد.`;
  if(!await confirmWithPassword(msg)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  others.forEach(g=> g.forEach(p=>{ p.mergedFromInvoiceNo = p.invoiceNo; p.invoiceNo = keepNo; }));
  // a one-time repair: once it has run, the tool is never shown again
  state.settings.oneTimePurchaseMergeDone = true;
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("purchases_merged", {supplierName: sup?sup.name:"", date: day, keptInvoiceNo: keepNo, mergedInvoiceNos: others.map(g=>g[0].invoiceNo), lines: lines.length, total: +total.toFixed(2)});
  showToast(`تم دمج ${groups.length} فواتير تحت فاتورة رقم ${keepNo}`);
  renderPurchases();
}
function renderPurchMergePanel(){
  const panel = $("purchMergePanel"); if(!panel) return;
  const isAdmin = currentUser && currentUser.role==="مدير";
  // one-time tool: hidden for good once it has run
  const show = isAdmin && !(state.settings && state.settings.oneTimePurchaseMergeDone);
  panel.style.display = show ? "" : "none";
  if(!show) return;
  const sel = $("purchMergeSupplier"); const cur = sel.value;
  sel.innerHTML = `<option value="">— اختر المورد —</option>` + state.suppliers.filter(s=>(s.kind||"مورد")==="مورد").map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join("");
  if(cur) sel.value = cur;
}
function buildPurchaseInvoiceHtml(p){
  const sup = state.suppliers.find(s=>s.id===p.supplierId);
  const card = findItemCard(p.itemCardId);
  const s = state.settings;
  const rootWidth = (s.thermalPaperWidth||58)===80 ? 280 : 200;
  return `<div id="receiptShareRoot" style="width:100%;max-width:${rootWidth}px;font-family:'Cairo',sans-serif;direction:rtl;text-align:right;font-size:12px;margin:0 auto;background:#fff;color:#000;padding:2px 8px 8px;">
    <div style="text-align:center;">
      ${s.shopLogo?`<img src="${s.shopLogo}" style="max-width:50px;max-height:50px;">`:""}
      <h3 style="margin:6px 0;">${esc(s.shopName)||"—"}</h3>
      <h3 style="margin:0 0 8px;">فاتورة شراء</h3>
    </div>
    <p style="margin:3px 0;">رقم الفاتورة: <b>${p.invoiceNo||"—"}</b></p>
    <p style="margin:3px 0;">التاريخ: <b>${p.date}</b></p>
    ${p.supplierInvoiceNo?`<p style="margin:3px 0;">رقم فاتورة المورد: <b>${esc(p.supplierInvoiceNo)}</b></p>`:""}
    <hr>
    <p style="margin:3px 0;">المورد: <b>${sup?esc(sup.name):"—"}</b></p>
    ${purchaseInvoiceLines(p.invoiceNo).map((x,i,all)=>{ const c = findItemCard(x.itemCardId); const inYd = x.yardQty!=null && x.yardPrice!=null; return `<p style="margin:4px 0 0;">${all.length>1?`${i+1}. `:"الصنف: "}${c?esc(c.name):"—"}</p><p style="margin:0 0 3px;">${inYd?`${x.yardQty} ياردة × ${Number(x.yardPrice).toFixed(2)}`:`${x.quantity} × ${x.unitPrice.toFixed(2)}`} = ${x.total.toFixed(2)} ريال</p>`; }).join("")}
    <p style="font-weight:700;margin:3px 0;">الإجمالي: ${purchaseInvoiceLines(p.invoiceNo).reduce((a,x)=>a+x.total,0).toFixed(2)} ريال</p>
    <p style="margin:3px 0;">حالة الدفع: ${p.payStatus==="paid"?"مدفوعة":"آجلة"}</p>
    <hr>
    <p style="font-size:10px;color:#555;margin:3px 0;">سجّلها: ${esc(p.recordedBy||"—")}</p>
  </div>`;
}
function printPurchaseInvoice(id){
  const p = state.purchases.find(x=>x.id===id);
  if(!p) return;
  // "auto" for the page height silently makes some print/PDF engines (verified: Chromium's own
  // print-to-PDF) drop the whole @page size and fall back to a default Letter/A4-sized page —
  // which is what was actually causing thermal receipts/labels/vouchers to print at the wrong
  // size with clipped tables. An explicit, generous fixed height is reliably honored instead;
  // thermal printers just cut the roll once the content ends, so the extra unused length is harmless.
  $("dynamicPageSize").textContent = `@media print{ @page{ size:${state.settings.thermalPaperWidth||58}mm 2000mm; margin:0; } }`;
  $("printArea").innerHTML = buildPurchaseInvoiceHtml(p);
  safePrint();
}
function previewPurchaseImage(id){
  const p = state.purchases.find(x=>x.id===id);
  if(!p || !p.imageData) return;
  printHtml(`<div style="text-align:center;background:#fff;padding:10px;"><img src="${p.imageData}" style="max-width:100%;"></div>`);
}
function refreshReturnForm(){
  const curCard = $("returnCard").value, curSupplier = $("returnSupplier").value;
  $("returnCard").innerHTML = state.itemCards.map(c=>`<option value="${c.id}" ${c.id===curCard?"selected":""}>${esc(c.name)} (${c.type==="fabric"?"قماش":"منتج"})</option>`).join("");
  $("returnSupplier").innerHTML = state.suppliers.filter(s=>(s.kind||"مورد")==="مورد" || s.id===curSupplier).map(s=>`<option value="${s.id}" ${s.id===curSupplier?"selected":""}>${esc(s.name)}</option>`).join("");
  $("returnBox").innerHTML = userBoxes(currentUser.username).map(b=>`<option value="${b.id}">${b.name} (${typeLabel(b.type)})</option>`).join("");
  $("returnBoxWrap").style.display = $("returnPayStatus").value==="paid" ? "" : "none";
  const card = findItemCard($("returnCard").value);
  $("returnInfoNote").textContent = card ? `المتاح حالياً: ${cardAvailableQty(card).toFixed(1)} ${card.type==="fabric"?unitLabel():"قطعة"} — تكلفة الوحدة: ${card.currentCost.toFixed(2)} ريال` : "";
  const relevantPurchases = state.purchases.filter(p=> (!curSupplier || p.supplierId===curSupplier) && (!card || p.itemCardId===card.id)).slice(-15).reverse();
  $("returnLinkedPurchase").innerHTML = `<option value="">-- بدون ربط --</option>` + relevantPurchases.map(p=>`<option value="${p.id}">#${p.invoiceNo} — ${p.date}${p.supplierInvoiceNo?" (مورد: "+esc(p.supplierInvoiceNo)+")":""}</option>`).join("");
}
// ---------------- payroll ----------------
// ---- thobes that reached «جاهز»/«تسليم» with a tailor's name on them but without the tailor's own
// «تم التفصيل» scan (early days, or set by hand): no sewing date, so no wage was ever counted for them.
// The manager confirms the day it was sewn; the wage then counts — in the current month's entitlement
// when that day's month is already closed (the same carry-over the payroll already does)
function unscannedSewnGarments(){
  const out = [];
  state.invoices.forEach(inv=> inv.garments.forEach((g,idx)=>{
    if(!g.tailor || g.wagePaidOut || !["تفصيل","جاهز","تسليم","معلقة"].includes(g.status)) return;
    if(garmentSewnDate(g)) return;
    out.push({inv, g, idx, suggested: g.readyDate || g.deliveredDate || g.cutDate || inv.date});
  }));
  return out;
}
function renderUnscannedSewn(){
  const el = $("unscannedSewnWrap"); if(!el) return;
  const list = unscannedSewnGarments();
  if(!list.length){ el.innerHTML = ""; return; }
  const cur = state.settings.currentMonth;
  el.innerHTML = `<div class="garment-card" style="border-color:var(--loss);margin-bottom:14px;">
    <h3 style="margin:0 0 6px;font-size:14px;color:var(--loss);">ثياب مفصّلة بدون تسجيل الخياط (${list.length}) — ما انحسبت لها أجرة</h3>
    <p class="sub" style="margin:0 0 8px;">هذي الثياب عليها اسم خياط وتعدّت مرحلة التفصيل، بس الخياط ما سجّل لها «تم التفصيل». تأكد من التاريخ واضغط «اعتماد» — الأجرة تنحسب بشهر التاريخ، ولو شهره مقفل تنضاف على استحقاق ${monthDisplay(cur)}.</p>
    <div class="table-wrap"><table><thead><tr><th>فاتورة</th><th>ثوب</th><th>الخياط</th><th>الحالة</th><th>الأجرة</th><th>تاريخ التفصيل</th><th></th></tr></thead><tbody>
    ${list.map(({inv,g,idx,suggested})=>`<tr><td>${esc(inv.number)}</td><td>${idx+1} — ${esc(g.fabricType||"")}</td><td>${esc(g.tailor)}</td><td>${STATUSES.find(s=>s.v===g.status)?.label||g.status}</td><td>${fmtSar(tailorWageFor(g))} ﷼</td>
      <td><input type="date" class="unscanned-date" data-inv="${inv.id}" data-idx="${idx}" value="${esc(suggested)}" style="max-width:150px;"></td>
      <td><button class="btn btn-gold btn-sm" onclick="approveUnscannedSewn(['${inv.id}:${idx}'])">اعتماد</button></td></tr>`).join("")}
    </tbody></table></div>
    ${list.length>1?`<button class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="approveUnscannedSewn(${JSON.stringify(list.map(x=>x.inv.id+":"+x.idx)).replace(/"/g,"'")})">اعتماد الكل (${list.length})</button>`:""}
  </div>`;
}
async function approveUnscannedSewn(keys){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("الاعتماد للمدير فقط"); return; }
  const picks = keys.map(k=>{ const [invId, idx] = k.split(":"); const inv = state.invoices.find(i=>i.id===invId); const g = inv && inv.garments[+idx];
    const inp = document.querySelector(`.unscanned-date[data-inv="${invId}"][data-idx="${idx}"]`);
    return {inv, g, idx:+idx, date: inp ? inp.value : ""}; }).filter(x=>x.g && !garmentSewnDate(x.g) && !x.g.wagePaidOut);
  if(!picks.length){ showToast("ما فيه شي للاعتماد"); return; }
  if(picks.some(x=>!/^\d{4}-\d{2}-\d{2}$/.test(x.date))){ showToast("حدد تاريخ التفصيل"); return; }
  if(picks.some(x=>x.date>todayStr())){ showToast("تاريخ التفصيل ما يكون بعد اليوم"); return; }
  const total = picks.reduce((a,x)=>a+tailorWageFor(x.g),0);
  if(!await showConfirm(`اعتماد ${picks.length} ثوب كـ«تم التفصيل»:\n${picks.map(x=>`فاتورة ${x.inv.number} ثوب ${x.idx+1} — ${x.g.tailor} — ${x.date}`).join("\n")}\n\nإجمالي الأجرة: ${fmtSar(total)} ريال. متابعة؟`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  picks.forEach(({g, date})=>{
    g.tailorCompletedDate = date;
    if(!g.cutDate){ g.cutDate = date; g.cutAuto = true; }
    g.sewnApprovedBy = currentUser.username; g.sewnApprovedAt = todayStr();
    if(typeof syncGarmentWageAdvisory==="function") syncGarmentWageAdvisory(g);
  });
  if(await saveStateWithRollback(snapshot)){
    picks.forEach(({inv,g,idx,date})=> logAudit("sewn_date_approved", {invoiceNumber:inv.number, garmentIdx:idx, tailor:g.tailor, date}));
    showToast(`تم اعتماد ${picks.length} ثوب — الأجرة انضافت لاستحقاق الخياط`);
  }
}
// ---- wages reconciliation: per tailor, the thobes scanned «تم التفصيل» in the month vs the thobes the
// entitlement counted (live for the open month, the recorded one for a closed month), with the reasons
function wageReconciliationRows(monthLabel){
  const closed = isMonthClosed(monthLabel);
  return state.users.filter(u=>u.role==="خياط").map(u=>{
    let scanned=0, cancelled=0, zeroWage=0, expected=0, carried=0, carriedWage=0, paidElsewhere=0, pendingOut=0, pendingOutWage=0;
    const pendingDays = {}, carriedFrom = {}, carriedInvs = new Set();
    state.invoices.forEach(inv=> inv.garments.forEach(g=>{
      if(g.tailor!==u.username) return;
      const sd = garmentSewnDate(g);
      if(sd && sd.slice(0,7)===monthLabel){
        if(g.status==="ملغي"){ cancelled++; return; }
        scanned++;
        const w = tailorWageFor(g); if(w<=0) zeroWage++;
        expected += w;
        if(g.wagePaidOut && g.wagePaidMonth && g.wagePaidMonth!==monthLabel) paidElsewhere++;
        // a closed month: sewn in it but not paid with it (scanned after the close, or approved later) —
        // its wage goes with the current month's entitlement
        else if(closed && !g.wagePaidOut){ pendingOut++; pendingOutWage += w; pendingDays[sd] = (pendingDays[sd]||0)+1; }
      } else if(g.status!=="ملغي" && sd && (closed ? g.wagePaidMonth===monthLabel : (tailorWageCountsIn(g, monthLabel) && !garmentWagePaidElsewhere(g, monthLabel)))){
        carried++; carriedWage += tailorWageFor(g); carriedFrom[sd] = (carriedFrom[sd]||0)+1; carriedInvs.add(inv.number);
      }
    }));
    const unscanned = unscannedSewnGarments().filter(x=>x.g.tailor===u.username).length;
    let counted, wage, label;
    if(closed){
      const e = state.payrollLedger.find(x=>x.username===u.username && x.type==="entitlement" && x.monthLabel===monthLabel);
      counted = e ? (e.garmentCount||0) : 0; wage = e ? e.amount : 0; label = "المسجّل بالاستحقاق";
    } else {
      const ent = computeEmployeeEntitlement(u, monthLabel);
      counted = ent.garmentCount; wage = ent.commission - (ent.repairWages||0); label = "المحسوب لين الآن";
    }
    const carriedInvsArr = [...carriedInvs];
    const reasons = [];
    if(cancelled) reasons.push(`${cancelled} ملغي (بدون أجرة)`);
    if(zeroWage) reasons.push(`${zeroWage} أجرته صفر — حدّد أجرة الخياط من إعدادات المستخدمين`);
    const daysTxt = o=> Object.keys(o).sort().map(d=> `${d}${o[d]>1?` ×${o[d]}`:""}`).join("، ");
    if(paidElsewhere) reasons.push(`${paidElsewhere} انصرفت أجرته بشهر ثاني`);
    if(pendingOut) reasons.push(`${pendingOut} ما دخلت باستحقاق الشهر (سُجّلت بعد الإقفال أو اعتُمدت لاحقاً) — أجرتها ${fmtSar(pendingOutWage)} ﷼ تنضاف على استحقاق ${monthDisplay(state.settings.currentMonth)} — تواريخ تفصيلها: ${daysTxt(pendingDays)}`);
    if(carried) reasons.push(carriedDetailTxt({n:carried, amt:carriedWage, days:carriedFrom, invs:carriedInvsArr}));
    if(unscanned) reasons.push(`${unscanned} بدون تسجيل الخياط (فوق)`);
    // explained differences (pending carry-over) still show their reason, but don't count as a mismatch
    const ok = counted === scanned - paidElsewhere - pendingOut + carried && !zeroWage && !unscanned;
    return {u, scanned, counted, expected: expected + carriedWage, wage, label, reasons, ok, closed};
  });
}
function renderWageReconciliation(){
  const el = $("wageReconView"); if(!el) return;
  const mInp = $("wageReconMonth");
  if(mInp && !mInp.value) mInp.value = state.settings.currentMonth;
  const m = (mInp && mInp.value) || state.settings.currentMonth;
  const rows = wageReconciliationRows(m);
  if(!rows.length){ el.innerHTML = `<p class="sub">ما فيه حسابات خياطين.</p>`; return; }
  const closed = isMonthClosed(m);
  const html = `<h3 style="margin:0 0 6px;font-size:14px;">مطابقة الثياب مع الأجور — ${monthDisplay(m)}${closed?" (مقفل)":" (قبل الإقفال)"}</h3>
    <table><thead><tr><th>الخياط</th><th>سجّل «تم التفصيل»</th><th>انحسبت له أجرة</th><th>الأجرة المتوقعة</th><th>${closed?"الاستحقاق المسجّل":"الأجرة المحسوبة"}</th><th>النتيجة</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${esc(r.u.username)}</td><td>${r.scanned}</td><td>${r.counted}</td><td>${fmtSar(r.expected)} ﷼</td><td>${fmtSar(r.wage)} ﷼</td>
      <td style="color:${r.ok?"var(--profit)":"var(--loss)"};font-weight:700;">${r.ok?"✓ متطابق":"✗ فيه فرق"}${r.reasons.length?`<div class="sub" style="font-weight:400;font-size:11.5px;">${r.reasons.map(esc).join("<br>")}</div>`:""}</td></tr>`).join("")}
    </tbody></table>${closed?`<p class="sub" style="font-size:11.5px;">الاستحقاق المسجّل يشمل الراتب الأساسي والصيانة الخارجية لو موجودة.</p>`:""}`;
  el.innerHTML = `<div class="table-wrap">${html}</div><button class="btn btn-ghost btn-sm" id="printWageReconBtn" style="margin-top:6px;">طباعة المطابقة</button>`;
  $("printWageReconBtn").addEventListener("click", ()=> printHtml(html));
}
function renderEntitlementPreview(){
  const el = $("entitlementPreviewView");
  if(!el || !currentUser || currentUser.role!=="مدير") return;
  renderUnscannedSewn(); renderWageReconciliation();
  if($("payrollSewnSummary")){ const t = sewnCountText(state.settings.currentMonth);
    $("payrollSewnSummary").innerHTML = `<div class="remaining-box"><span>ثياب تم تفصيلها هذا الشهر (${monthDisplay(state.settings.currentMonth)})${t.detail?` — ${esc(t.detail)}`:""}</span><span class="amt">${t.total} ثوب</span></div>`; }
  const monthLabel = state.settings.currentMonth;
  const rows = state.users.map(u=>({u, ent: computeEmployeeEntitlement(u, monthLabel)})).filter(({ent})=>ent.total>0.001);
  if(!rows.length){ el.innerHTML = `<p class="sub">ما فيه استحقاقات محسوبة لهذا الشهر بعد.</p>`; return; }
  el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>الموظف</th><th>الدور</th><th>عدد الثياب</th><th>الاستحقاق المتوقع</th></tr></thead><tbody>
    ${rows.map(({u,ent})=>`<tr><td>${esc(u.username)}</td><td>${u.role}</td><td>${ent.garmentCount}</td><td style="font-weight:700;color:var(--profit);">${ent.total.toFixed(0)} ﷼</td></tr>`).join("")}
  </tbody></table></div>`;
}
// the employees as name buttons; picking one opens only his card and his statement below it
let payrollSelectedUser = "";
function selectPayrollUser(username){
  // tapping the open line again closes it
  payrollSelectedUser = payrollSelectedUser===username ? "" : username;
  renderPayrollTab();
  if(payrollSelectedUser && $("empStmtUser")){ $("empStmtUser").value = username; $("empStmtFrom").value = ""; $("empStmtTo").value = ""; showEmployeeStatement(); }
  const card = $("payrollList"); if(card && payrollSelectedUser) card.scrollIntoView({behavior:"smooth", block:"start"});
}
function renderPayrollTab(){
  const el = $("payrollList");
  if(!el || !currentUser || currentUser.role!=="مدير") return;
  renderEmployeeStatementSelect();
  if(payrollSelectedUser && !state.users.some(u=>u.username===payrollSelectedUser)) payrollSelectedUser = "";
  // one line per employee (name, role, balance, arrow); tapping a line opens that employee's card under it
  const userLine = u=>{
    const bal = employeeBalance(u.username);
    const open = u.username===payrollSelectedUser;
    const uname = u.username.replace(/\\/g,"\\\\").replace(/'/g,"\\'");
    const line = `<tr class="debt-line${open?" pay-open":""}" onclick="selectPayrollUser('${uname}')"><td><b>${esc(u.username)}</b></td><td>${esc(u.role)}</td><td class="amt-cell" style="color:${bal>0?'var(--loss)':'var(--profit)'};">${fmtSar(bal)} ﷼</td><td class="debt-arrow">${open?"⌄":"›"}</td></tr>`;
    if(!open) return line;
    return line + `<tr class="debt-detail"><td colspan="4" class="sup-open">${payrollCardHtml(u, bal)}</td></tr>`;
  };
  el.innerHTML = `<div class="table-wrap"><table class="pay-table"><thead><tr><th>الموظف</th><th>الدور</th><th>المستحق</th><th></th></tr></thead><tbody>${state.users.map(userLine).join("")}</tbody></table></div>`
    + (payrollSelectedUser ? "" : `<p class="sub" style="margin-top:10px;">اختر موظف عشان تفتح صفحته: المستحق، صرف راتب أو سلفة أو خصم، آخر الحركات، وكشف حسابه.</p>`);
  const stmtWrap = $("empStmtWrap"); if(stmtWrap) stmtWrap.style.display = payrollSelectedUser ? "" : "none";
  document.querySelectorAll(".pr-type").forEach(sel=> sel.addEventListener("change", ()=>{
    const wrap = document.querySelector(`.pr-box-wrap[data-user="${sel.dataset.user}"]`);
    wrap.style.display = sel.value==="deduction" ? "none" : "";
  }));
  document.querySelectorAll(".submit-payroll-btn").forEach(btn=> btn.addEventListener("click", ()=> submitPayrollEntry(btn.dataset.username)));
}
// the open employee's card: the amount due, the entry form and the movements (each one opens under its line)
function payrollCardHtml(u, balance){
  const history = state.payrollLedger.filter(e=>e.username===u.username).slice().reverse().slice(0,15);
  const historyHtml = history.length ? `<div class="table-wrap" style="margin-top:6px;"><table class="pay-table pay-hist"><thead><tr><th>الحركة</th><th>المبلغ</th><th class="debt-desk">التاريخ</th><th class="debt-desk">ملاحظة</th><th></th></tr></thead><tbody>${history.map(e=>{
      const credit = e.type==="entitlement" || e.type==="bonus";
      const lbl = e.type==="entitlement"?"استحقاق":e.type==="bonus"?"مكافأة":e.type==="payment"?"دفعة":e.type==="advance"?"سلفة":"خصم";
      const sign = credit ? "+" : "-";
      const color = credit ? "var(--profit)" : "var(--loss)";
      const printBtn = ["payment","advance","deduction"].includes(e.type) && e.id ? `<button class="btn btn-ghost btn-sm" style="padding:2px 8px;" onclick="printPayrollReceipt('${e.id}')">طباعة سند</button>` : "";
      return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td>${lbl}${e.voucherNo?` #${e.voucherNo}`:""}</td><td class="amt-cell" style="color:${color};">${sign}${fmtSar(e.amount)} ﷼</td><td class="debt-desk">${e.date}</td><td class="debt-desk">${e.note?esc(e.note):"—"}</td><td class="debt-arrow">›</td></tr>
        <tr class="debt-detail" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`التاريخ: ${e.date}`, e.note?`ملاحظة: ${esc(e.note)}`:""])}</div>${printBtn?`<div>${printBtn}</div>`:""}</td></tr>`;
    }).join("")}</tbody></table></div>` : `<p class="sub">ما فيه حركات بعد.</p>`;
  const adv = advanceEligibility(u.username);
  const carried = u.role==="خياط" ? carriedWagesFor(u.username) : {n:0, amt:0};
  const carriedHtml = carried.n ? `<p class="sub" style="margin:6px 0;">${carriedDetailTxt(carried)}</p>` : "";
  return `<div class="garment-card">
      <span class="tag">${esc(u.username)} — ${esc(u.role)}</span>
      <p style="margin:6px 0;font-weight:700;color:${balance>0?'var(--loss)':'var(--profit)'};">المستحق له: ${fmtSar(balance)} ﷼</p>
      ${carriedHtml}
      <p class="sub" style="margin:0 0 6px;color:${adv.ok?"var(--profit)":"var(--muted)"};">${adv.ok ? `السلفة متاحة (حتى ${fmtSar(adv.balance)} ﷼)` : `السلفة غير متاحة: ${esc(adv.msg)}`}${u.joinedDate?` — بداية العمل ${u.joinedDate}`:""}</p>
      <div class="row-3">
        <div class="field"><label>نوع الحركة</label><select class="pr-type" data-user="${u.username}"><option value="payment">دفعة راتب</option><option value="advance">سلفة</option><option value="deduction">خصم</option></select></div>
        <div class="field"><label>المبلغ</label><input type="number" class="pr-amount" data-user="${u.username}" min="0" placeholder="0"></div>
        <div class="field pr-box-wrap" data-user="${u.username}"><label>من صندوقي</label><select class="pr-box" data-user="${u.username}">${userBoxes(currentUser.username).map(b=>`<option value="${b.id}">${b.name} (${typeLabel(b.type)}) — ${fmtSar(boxTotal(b))} ﷼</option>`).join("")}</select></div>
      </div>
      <div class="field"><label>ملاحظة (إلزامية للخصم)</label><input type="text" class="pr-note" data-user="${u.username}"></div>
      <button class="btn btn-gold btn-sm submit-payroll-btn" data-username="${u.username.replace(/"/g,"&quot;")}">تسجيل</button>
      <div class="stitch"></div>
      <p class="sub" style="margin-bottom:6px;">آخر الحركات:</p>
      ${historyHtml}
    </div>`;
}
async function submitPayrollEntry(username){
  const type = document.querySelector(`.pr-type[data-user="${username}"]`).value;
  const amount = parseFloat(document.querySelector(`.pr-amount[data-user="${username}"]`).value)||0;
  const boxId = document.querySelector(`.pr-box[data-user="${username}"]`).value;
  const note = document.querySelector(`.pr-note[data-user="${username}"]`).value.trim();
  const snapshot = JSON.parse(JSON.stringify(state));
  const result = addPayrollEntry(username, type, amount, boxId, note);
  if(!result.ok){ showToast(result.msg); return; }
  const entry = state.payrollLedger[state.payrollLedger.length-1];
  if(await saveStateWithRollback(snapshot)){
    showToast("تم تسجيل الحركة — جاري فتح سند الاستلام للطباعة");
    printPayrollReceipt(entry.id); // the receipt the employee signs — voucher number is set by the save
    if(payrollSelectedUser===username && $("empStmtView") && $("empStmtView").innerHTML) showEmployeeStatement();
  }
}
const PAYROLL_TYPE_LABELS = {entitlement:"استحقاق", bonus:"مكافأة", payment:"صرف راتب", advance:"سلفة", deduction:"خصم"};
// a printed receipt for one payroll movement: what the employee was owed in total, what he'd already
// received, this amount, and what's left after it — for him to sign
function printPayrollReceipt(entryId){
  const all = state.payrollLedger;
  const pos = all.findIndex(e=>e.id===entryId); if(pos<0) return;
  const e = all[pos];
  const before = all.slice(0, pos).filter(x=>x.username===e.username);
  const entitled = before.filter(x=>x.type==="entitlement"||x.type==="bonus").reduce((a,x)=>a+x.amount,0);
  const paidBefore = before.filter(x=>x.type==="payment"||x.type==="advance").reduce((a,x)=>a+x.amount,0);
  const deductedBefore = before.filter(x=>x.type==="deduction").reduce((a,x)=>a+x.amount,0);
  const dueBefore = entitled - paidBefore - deductedBefore;
  const after = dueBefore - e.amount;
  const box = e.boxId ? findCashBox(e.boxId) : null;
  const u = state.users.find(x=>x.username===e.username);
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const row = (k,v,b)=> `<tr${b?' style="font-weight:800;"':""}><td>${k}</td><td>${v}</td></tr>`;
  const title = e.type==="deduction" ? "إشعار خصم" : "سند استلام";
  printHtml(`<h2>${title} — ${PAYROLL_TYPE_LABELS[e.type]||e.type}${e.voucherNo?` — سند صرف رقم ${e.voucherNo}`:""}</h2>
    <p style="font-size:12px;">${state.settings.shopName?esc(state.settings.shopName)+" — ":""}التاريخ: ${e.date}</p>
    <table><tbody>
      ${row("اسم الموظف", `${esc(e.username)}${u?` (${esc(u.role)})`:""}`)}
      ${row("إجمالي المستحق له (استحقاقات ومكافآت)", sar(entitled))}
      ${row("المصروف له سابقاً (رواتب وسلف)", sar(paidBefore))}
      ${deductedBefore?row("خصومات سابقة", sar(deductedBefore)):""}
      ${row("الباقي له قبل هذا السند", sar(dueBefore))}
      ${row(e.type==="deduction"?"مبلغ الخصم":"مبلغ الصرف المستلم", sar(e.amount), true)}
      ${row("الباقي له بعد هذا السند", sar(after), true)}
      ${box?row("صُرف من", `${esc(box.owner)} — ${esc(box.name)}`):""}
      ${e.note?row("ملاحظة", esc(e.note)):""}
      ${row("سجّله", esc(e.recordedBy||"—"))}
    </tbody></table>
    <p style="margin-top:26px;">${e.type==="deduction"?"اطلعت على الخصم":"استلمت المبلغ أعلاه"} — توقيع الموظف: ____________ &nbsp;&nbsp;&nbsp; توقيع المدير: ____________</p>`);
}
// ---- employee statement: every payroll movement in the period with a running balance, then one line per
// month (entitlement by the month it's for, the rest by date). The open month shows its live entitlement
function renderEmployeeStatementSelect(){
  const sel = $("empStmtUser"); if(!sel) return;
  const cur = sel.value;
  sel.innerHTML = state.users.map(u=>`<option value="${esc(u.username)}" ${u.username===cur?"selected":""}>${esc(u.username)} (${esc(u.role)})</option>`).join("");
}
function showEmployeeStatement(){
  const username = $("empStmtUser").value; const u = state.users.find(x=>x.username===username);
  if(!u){ showToast("اختر الموظف"); return; }
  const from = $("empStmtFrom").value, to = $("empStmtTo").value;
  if(from && to && from>to){ showToast("تاريخ البداية بعد تاريخ النهاية"); return; }
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const credit = e=> e.type==="entitlement"||e.type==="bonus";
  const entries = state.payrollLedger.filter(e=>e.username===username);
  let opening = 0; const rows = [];
  entries.forEach(e=>{
    const signed = credit(e) ? e.amount : -e.amount;
    if(from && (e.date||"") < from){ opening += signed; return; }
    if(to && (e.date||"") > to) return;
    rows.push({e, signed});
  });
  let run = opening;
  rows.forEach(r=>{ run += r.signed; r.balance = run; });
  const period = from||to ? `من ${from||"البداية"} إلى ${to||"اليوم"}` : "كل الفترات";
  let html = `<h2>كشف حساب موظف — ${esc(username)} (${esc(u.role)})</h2><p style="font-size:12px;">الفترة: ${period}</p>`;
  html += `<table><thead><tr><th>التاريخ</th><th>الحركة</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>`;
  html += `<tr style="font-weight:700;"><td>${from||"—"}</td><td colspan="4">${from?"رصيد ما قبل الفترة":"الرصيد الافتتاحي"}</td><td>${stmtRed(sar(opening), opening)}</td></tr>`;
  rows.forEach(({e,signed,balance})=> html += `<tr><td>${e.date||"—"}</td><td>${PAYROLL_TYPE_LABELS[e.type]||e.type}${e.voucherNo?` #${e.voucherNo}`:""}</td><td style="font-size:11.5px;">${esc(e.note||"")}</td><td>${signed>0?fmtSar(signed):""}</td><td>${signed<0?fmtSar(-signed):""}</td><td>${stmtRed(sar(balance), balance)}</td></tr>`);
  if(!rows.length) html += `<tr><td colspan="6" style="text-align:center;">ما فيه حركات بهذي الفترة</td></tr>`;
  const tIn = rows.filter(r=>r.signed>0).reduce((a,r)=>a+r.signed,0), tOut = rows.filter(r=>r.signed<0).reduce((a,r)=>a-r.signed,0);
  html += `</tbody><tfoot><tr style="font-weight:800;"><td colspan="3">الإجمالي (${rows.length} حركة)</td><td>${fmtSar(tIn)}</td><td>${fmtSar(tOut)}</td><td>${stmtRed(sar(run), run)}</td></tr></tfoot></table>`;
  // per month
  const months = {};
  const mk = m=> months[m] || (months[m] = {entitled:0, bonus:0, paid:0, deducted:0});
  rows.forEach(({e})=>{
    const m = e.type==="entitlement" && e.monthLabel ? e.monthLabel : (e.date||"").slice(0,7);
    const x = mk(m);
    if(e.type==="entitlement") x.entitled += e.amount; else if(e.type==="bonus") x.bonus += e.amount;
    else if(e.type==="deduction") x.deducted += e.amount; else x.paid += e.amount;
  });
  const cur = state.settings.currentMonth;
  const inPeriod = m=> (!from || m >= from.slice(0,7)) && (!to || m <= to.slice(0,7));
  const live = !isMonthClosed(cur) && inPeriod(cur) ? computeEmployeeEntitlement(u, cur).total : 0;
  if(live>0.001) mk(cur);
  let carry = opening;
  const mRows = Object.keys(months).sort().map(m=>{
    const x = months[m];
    carry += x.entitled + x.bonus - x.paid - x.deducted;
    const isLive = m===cur && live>0.001;
    return `<tr><td>${monthDisplay(m)}</td><td>${fmtSar(x.entitled)}${isLive?`<br><span style="font-size:10.5px;">+ متوقع ${fmtSar(live)} (ما انقفل)</span>`:""}</td><td>${fmtSar(x.bonus)}</td><td>${fmtSar(x.paid)}</td><td>${fmtSar(x.deducted)}</td><td>${sar(carry)}</td></tr>`;
  });
  const sum = k=> Object.values(months).reduce((a,x)=>a+x[k],0);
  const movesHtml = html; html = "";
  html += `<h3 style="margin:14px 0 6px;font-size:13px;">ملخص كل شهر</h3><table><thead><tr><th>الشهر</th><th>المستحق</th><th>مكافآت</th><th>المصروف (رواتب وسلف)</th><th>الخصومات</th><th>الباقي له آخر الشهر</th></tr></thead><tbody>${mRows.join("") || `<tr><td colspan="6" style="text-align:center;">لا يوجد</td></tr>`}</tbody>
    <tfoot><tr style="font-weight:800;"><td>الإجمالي</td><td>${fmtSar(sum("entitled"))}</td><td>${fmtSar(sum("bonus"))}</td><td>${fmtSar(sum("paid"))}</td><td>${fmtSar(sum("deducted"))}</td><td>${sar(carry)}</td></tr></tfoot></table>`;
  const summaryHtml = html;
  $("empStmtView").innerHTML = `<div class="section-btns">
      <button type="button" class="section-btn active" onclick="toggleSection(this,'empStmtMoves')">الحركات</button>
      <button type="button" class="section-btn" onclick="toggleSection(this,'empStmtMonths')">ملخص كل شهر</button>
    </div>
    <div id="empStmtMoves" class="table-wrap">${movesHtml}</div>
    <div id="empStmtMonths" class="table-wrap" style="display:none;">${summaryHtml}</div>
    <button class="btn btn-ghost btn-sm" id="printEmpStmtBtn" style="margin-top:10px;">طباعة الكشف</button>`;
  $("printEmpStmtBtn").addEventListener("click", ()=> printHtml(movesHtml + summaryHtml));
}

async function addPurchaseReturn(){
  const cardId = $("returnCard").value, qty = parseFloat($("returnQty").value)||0;
  const supplierId = $("returnSupplier").value, payStatus = $("returnPayStatus").value, boxId = $("returnBox").value;
  const linkedPurchaseId = $("returnLinkedPurchase").value;
  const card = findItemCard(cardId);
  if(!card){ showToast("اختر صنف"); return; }
  if(qty<=0){ showToast("أدخل كمية صحيحة"); return; }
  // every check runs before anything is touched — a failed check used to leave a half-applied return
  if(qty - cardAvailableQty(card) > 0.001){ showToast(`الكمية أكبر من المتاح بالمخزون (${cardAvailableQty(card).toFixed(1)})`); return; }
  const sup = state.suppliers.find(s=>s.id===supplierId);
  if(!sup){ showToast("اختر المورد"); return; }
  const linkedPurchase = linkedPurchaseId ? state.purchases.find(p=>p.id===linkedPurchaseId) : null;
  if(linkedPurchase){
    if(linkedPurchase.itemCardId!==card.id || linkedPurchase.supplierId!==supplierId){ showToast("فاتورة الشراء المرتبطة لصنف أو مورد مختلف"); return; }
    const alreadyReturned = state.purchaseReturns.filter(r=>r.linkedPurchaseId===linkedPurchase.id).reduce((a,r)=>a+r.quantity,0);
    if(qty - (linkedPurchase.quantity - alreadyReturned) > 0.001){ showToast(`الكمية أكبر من المتبقي بفاتورة الشراء #${linkedPurchase.invoiceNo} (${(linkedPurchase.quantity-alreadyReturned).toFixed(1)})`); return; }
  }
  // valued at what was actually paid for it when the purchase is known — the card's latest cost
  // (from a newer purchase at a different price) used to over/under-credit the refund
  const value = qty * (linkedPurchase ? linkedPurchase.unitPrice : card.currentCost);
  let box = null;
  if(payStatus==="deferred"){
    // the excess over what's owed used to be silently dropped (balance clamped at 0)
    if(value - sup.balance > 0.01){ showToast(`قيمة المرتجع (${value.toFixed(0)} ريال) أكبر من المستحق للمورد (${sup.balance.toFixed(0)} ريال) — لو كانت الفاتورة مدفوعة اختر "مدفوعة"`); return; }
  } else {
    box = findCashBox(boxId);
    if(!box){ showToast("اختر الصندوق المستلم للمبلغ"); return; }
  }
  const snapshot = JSON.parse(JSON.stringify(state));
  card.stockQty = (card.stockQty||0) - qty;
  if(box) box.balance += value; else sup.balance -= value;
  if(card.type==="fabric") state.advisory.fabric += value;
  notifyInventoryChange(`مرتجع مشتريات — «${card.name}» كمية ${invVal(qty)} بقيمة ${invVal(value)}`, card.name);
  state.purchaseReturns.push({id:newId(), date:todayStr(), itemCardId:cardId, quantity:qty, value, supplierId, payStatus, boxId: box ? box.id : null, recordedBy:currentUser.username,
    linkedPurchaseId: linkedPurchaseId||null, purchaseInvoiceNo: linkedPurchase?linkedPurchase.invoiceNo:null, supplierInvoiceNo: linkedPurchase?linkedPurchase.supplierInvoiceNo:null});
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("purchase_return_recorded", {cardName:card.name, qty, value});
  $("returnQty").value="";
  showToast("تم تسجيل المرتجع");
}
function renderReturns(){
  const tbody = $("returnsBody");
  const q = ($("returnSearch")?.value||"").trim().toLowerCase();
  const rows = state.purchaseReturns.slice().reverse().filter(r=>{
    if($("returnPeriodMode") && !dateMatchesPeriod("return", r.date)) return false;
    if(!q) return true;
    const sup = state.suppliers.find(s=>s.id===r.supplierId);
    return (sup&&sup.name.toLowerCase().includes(q)) || (r.purchaseInvoiceNo&&String(r.purchaseInvoiceNo).includes(q)) || (r.supplierInvoiceNo&&r.supplierInvoiceNo.toLowerCase().includes(q));
  });
  // one line per return (date, supplier, value, arrow); the item, quantity and invoice numbers open under the line on the phone
  tbody.innerHTML = rows.length ? rows.map(r=>{
    const card = findItemCard(r.itemCardId);
    const sup = state.suppliers.find(s=>s.id===r.supplierId);
    const supName = sup ? esc(sup.name) : "—";
    const cardName = card ? esc(card.name) : "—";
    const facts = factStack([`الصنف: ${cardName}`, `الكمية: ${r.quantity}`, `رقم فاتورتي: ${r.purchaseInvoiceNo||"—"}`, `رقم فاتورة المورد: ${esc(r.supplierInvoiceNo||"—")}`]);
    return `<tr class="debt-line pret-line" onclick="toggleDebtRow(this)"><td>${r.date}</td><td>${supName}</td><td class="debt-desk">${cardName}</td><td class="debt-desk">${r.quantity}</td><td class="amt-cell">${fmtSar(r.value)} ﷼</td><td class="debt-desk">${r.purchaseInvoiceNo||"—"}</td><td class="debt-desk">${esc(r.supplierInvoiceNo||"—")}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail pret-desk-none" style="display:none;"><td colspan="8"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${facts}</div></td></tr>`;
  }).join("") : `<tr><td colspan="8" class="sub" style="text-align:center;padding:16px;">ما فيه مرتجعات مطابقة.</td></tr>`;
}
// ---------------- sales invoices (ready-made products) ----------------
function renderSaleLine(prefill=null){
  const holder = $("saleItemsHolder");
  const cards = [...activeFabricCards(), ...activeProductCards()];
  const line = prefill || {itemCardId: cards[0]?cards[0].id:"", qty:1, price: cards[0]?cards[0].salePrice:0};
  const div = document.createElement("div"); div.className="garment-card";
  const opts = cards.length ? cards.map(c=>`<option value="${c.id}" ${c.id===line.itemCardId?"selected":""}>${esc(c.name)} (${c.type==="fabric"?"قماش":"منتج"} — متاح: ${cardAvailableQty(c).toFixed(c.type==="fabric"?1:0)} ${c.type==="fabric"?unitLabel():"قطعة"})</option>`).join("")
    : `<option value="">-- ما فيه أصناف مشتراة بعد --</option>`;
  div.innerHTML = `
    <div class="row-3">
      <div class="field"><label>الصنف</label><select class="sl-item">${opts}</select></div>
      <div class="field"><label>الكمية</label><input type="number" class="sl-qty" min="1" step="0.1" value="${line.qty}"></div>
      <div class="field"><label>سعر الوحدة (ريال)</label><input type="number" class="sl-price" min="0" value="${line.price||0}"></div>
    </div>
    <button class="icon-btn" onclick="this.closest('.garment-card').remove(); updateSaleTotal();">حذف الصنف</button>
  `;
  // the blank form's pre-filled first line is a placeholder until someone touches it — a scanned
  // item replaces it instead of being sold alongside an item nobody picked
  if(!prefill) div.dataset.untouched = "1";
  holder.appendChild(div);
  const itemSel = div.querySelector(".sl-item"), priceInp = div.querySelector(".sl-price"), qtyInp = div.querySelector(".sl-qty");
  [itemSel, priceInp, qtyInp].forEach(el=> el.addEventListener("input", ()=>{ delete div.dataset.untouched; }));
  itemSel.addEventListener("change", ()=>{ delete div.dataset.untouched; });
  itemSel.addEventListener("change", ()=>{
    const c=findItemCard(itemSel.value);
    priceInp.value = "";
    priceInp.placeholder = c ? `سعر البيع المرجعي: ${(c.salePrice||0).toFixed(0)} ﷼ — أدخل السعر يدوياً` : "أدخل السعر";
    updateSaleTotal();
  });
  priceInp.addEventListener("input", updateSaleTotal);
  qtyInp.addEventListener("input", updateSaleTotal);
}
// tracks whether the cashier has manually typed into "cash" this sale — while false, "cash" auto-fills
// as (total - network) (full cash-at-sale is the common case), so saving doesn't get silently blocked
// by the cash+network===total check just because nobody filled the payment fields
let saleCashTouched = false;
// ---- sales-invoice discounts: promo code, offer bundle, direct discount on the total ----
let salePromo = null;     // an active promo code applied to this sale
let saleOfferId = null;   // one offer bundle at most, as on the tailoring invoice
function saleFormLines(){
  return Array.from(document.querySelectorAll("#saleItemsHolder .garment-card")).map(div=>({
    card: findItemCard(div.querySelector(".sl-item").value),
    qty: parseFloat(div.querySelector(".sl-qty").value)||0,
    price: parseFloat(div.querySelector(".sl-price").value)||0,
  })).filter(l=>l.card && l.qty>0);
}
function saleOfferMatchesCard(offer, card){ return offer.matchBy==="origin" ? card.origin===offer.matchValue : card.id===offer.matchValue; }
// quantity offers count units of the matching item(s) and take their % off the cheapest matching
// unit; gift offers need a minimum number of units in the sale
function saleOfferEvaluation(offer, lines){
  if(offer.type==="quantity_discount"){
    const matching = lines.filter(l=>saleOfferMatchesCard(offer, l.card));
    const units = matching.reduce((a,l)=>a+l.qty,0);
    if(units < offer.requiredQty) return {eligible:false, discount:0};
    const cheapest = Math.min(...matching.map(l=>l.price));
    return {eligible:true, discount: Math.round(cheapest*(offer.discountPercent||0)/100)}; // whole riyals
  }
  const units = lines.reduce((a,l)=>a+l.qty,0);
  if(units < (offer.minGarments||1)) return {eligible:false, discount:0};
  const giftCard = findItemCard(offer.giftItemCard);
  return {eligible:!!giftCard, discount:0, gift: giftCard ? {itemCardId:giftCard.id, name:giftCard.name, qty:offer.giftQty||1} : null};
}
function computeSaleDiscounts(){
  const lines = saleFormLines();
  const subtotal = lines.reduce((a,l)=>a+l.qty*l.price,0);
  const offer = saleOfferId ? state.offers.find(o=>o.id===saleOfferId && o.active) : null;
  const ev = offer ? saleOfferEvaluation(offer, lines) : {eligible:false, discount:0};
  const offerDisc = ev.eligible ? Math.min(ev.discount, subtotal) : 0;
  let promoDisc = 0;
  if(salePromo){
    const base = subtotal - offerDisc;
    if(salePromo.type==="percentage") promoDisc = base*(salePromo.value/100);
    else if(salePromo.type==="fixed_voucher") promoDisc = Math.min(salePromo.value, base);
  }
  // direct discount: only for users with discount permission (within their limit) or a VIP customer
  const vip = isCustomerVip(($("saleCustMobile")?.value||"").trim());
  const remaining = Math.max(0, subtotal - offerDisc - promoDisc);
  const maxDirect = vip ? remaining : (userDiscountEnabled(currentUser) ? Math.min(remaining, userMaxDiscountAmount(currentUser, subtotal)) : 0);
  const inp = $("saleDirectDiscount");
  let direct = parseFloat(inp.value)||0;
  if(direct > maxDirect + 0.001){ direct = maxDirect; inp.value = maxDirect ? maxDirect.toFixed(0) : ""; }
  const discountTotal = offerDisc + promoDisc + direct;
  return {lines, subtotal, offer: ev.eligible ? offer : null, offerDisc, gift: ev.eligible ? ev.gift||null : null, promoDisc, direct, maxDirect, vip, discountTotal, total: Math.max(0, subtotal - discountTotal)};
}
function renderSaleOffers(){
  const wrap = $("saleOffersWrap");
  if(!wrap) return;
  const offers = state.offers.filter(o=>o.active);
  if(!offers.length){ wrap.innerHTML = ""; return; }
  const lines = saleFormLines();
  const evs = offers.map(o=>({o, ev: saleOfferEvaluation(o, lines)}));
  const sorted = [...evs.filter(x=>x.ev.eligible), ...evs.filter(x=>!x.ev.eligible)];
  wrap.innerHTML = `<div class="field"><label>باقة العرض (وحدة بس)</label><select id="saleOfferSelect"><option value="">— بدون عرض —</option>
    ${sorted.map(({o,ev})=>`<option value="${o.id}" ${saleOfferId===o.id?"selected":""} ${!ev.eligible && saleOfferId!==o.id?"disabled":""}>${esc(o.name)} ${ev.eligible ? (o.type==="quantity_discount" ? `— خصم ${fmtSar(ev.discount)} ﷼` : `— هدية: ${esc(ev.gift.name)} ×${ev.gift.qty}`) : "— ما ينطبق حالياً"}</option>`).join("")}
  </select></div>`;
  $("saleOfferSelect").addEventListener("change", e=>{ const v = e.target.value; saleOfferId = v || null; if(v) resetSaleLinePricesToBase(); updateSaleTotal(); });
}
function saleDealActive(){ return !!salePromo || !!(saleOfferId && state.offers.find(o=>o.id===saleOfferId && o.active)) || (parseFloat(($("saleDirectDiscount")||{}).value)||0) > 0; }
function resetSaleLinePricesToBase(){
  document.querySelectorAll("#saleItemsHolder .garment-card").forEach(div=>{
    const c = findItemCard(div.querySelector(".sl-item").value);
    if(c && (c.salePrice||0)>0) div.querySelector(".sl-price").value = c.salePrice;
  });
}
function applySalePromo(){
  const code = $("salePromoInput").value.trim();
  if(!code){ showToast("أدخل كود الخصم أولاً"); return; }
  const match = findActivePromoCode(code);
  if(!match){ showToast("الكود غير صحيح أو منتهي الصلاحية أو غير مفعّل"); return; }
  salePromo = match;
  resetSaleLinePricesToBase();
  updateSaleTotal();
  showToast(`تم تطبيق الكود ${match.code}`);
}
function removeSalePromo(){ salePromo = null; $("salePromoInput").value = ""; updateSaleTotal(); }
function updateSaleTotal(){
  const d = computeSaleDiscounts();
  $("saleLiveSubtotal").textContent = fmtSar(d.subtotal)+" ﷼";
  $("saleLiveDiscount").textContent = fmtSar(d.discountTotal)+" ﷼";
  $("saleLiveTotal").textContent = fmtSar(d.total)+" ﷼";
  const banner = $("salePromoBanner");
  if(banner){
    banner.style.display = salePromo ? "" : "none";
    banner.innerHTML = salePromo ? `<div class="item-row" style="border:1px solid var(--gold);border-radius:8px;padding:6px 10px;"><span>الكود <b>${esc(salePromo.code)}</b> — ${salePromo.type==="percentage"?`خصم ${salePromo.value}%`:salePromo.type==="fixed_voucher"?`قسيمة ${fmtSar(salePromo.value)} ﷼`:`هدية: ${esc(salePromo.giftDescription||"")}`}</span><button type="button" class="btn btn-ghost btn-sm" onclick="removeSalePromo()">إزالة</button></div>` : "";
  }
  const directInp = $("saleDirectDiscount");
  if(directInp){
    const allowed = d.vip || userDiscountEnabled(currentUser);
    directInp.disabled = !allowed;
    $("saleDirectDiscountLabel").textContent = allowed
      ? `خصم مباشر على الإجمالي (ريال) — ${d.vip ? "مستفيد VIP: أي موظف يقدر يخصم بدون حد (حتى 100%)" : `حدّك الأقصى ${fmtSar(d.maxDirect)} ريال`}`
      : "خصم مباشر على الإجمالي — ما عندك صلاحية خصم (إلا لمستفيد VIP)";
  }
  const parts = [];
  if(d.offerDisc>0.001) parts.push(`عرض "${d.offer.name}": ${fmtSar(d.offerDisc)} ﷼`);
  if(d.gift) parts.push(`هدية: ${d.gift.name} ×${d.gift.qty}`);
  if(d.promoDisc>0.001) parts.push(`كود ${salePromo.code}: ${fmtSar(d.promoDisc)} ﷼`);
  if(d.direct>0.001) parts.push(`خصم مباشر: ${fmtSar(d.direct)} ﷼`);
  $("saleDiscountNote").style.display = parts.length ? "" : "none";
  $("saleDiscountNote").textContent = parts.join(" — ");
  renderSaleOffers();
  if(!saleCashTouched){
    const network = parseFloat($("saleNetwork").value)||0;
    $("saleCash").value = Math.max(d.total-network, 0) || "";
  }
  return d.total;
}
// a scanner types the code and presses Enter: add that item as a line, or +1 on an existing line
function addSaleLineByBarcode(text){
  const c = findItemCardByBarcode(text);
  $("saleScanInput").value = "";
  if(!c){ showToast("ما فيه صنف بهذا الباركود"); return; }
  if(c.type!=="product" && c.type!=="fabric"){ showToast("هذا الصنف ما يُباع بفاتورة المبيعات"); return; }
  // the untouched placeholder line goes first, so a scan never adds onto an item nobody picked
  document.querySelectorAll('#saleItemsHolder .garment-card[data-untouched="1"]').forEach(d=>d.remove());
  const lines = Array.from(document.querySelectorAll("#saleItemsHolder .garment-card"));
  const existing = lines.find(d=>d.querySelector(".sl-item").value===c.id);
  if(existing){ const q=existing.querySelector(".sl-qty"); q.value = (parseFloat(q.value)||0) + 1; }
  else renderSaleLine({itemCardId:c.id, qty:1, price:c.salePrice||0});
  updateSaleTotal();
  showToast(`تمت إضافة ${c.name}`);
}
// ---- parked sales invoices: same as the tailoring ones — items kept without a number or any payment,
// for HELD_INVOICE_DAYS days, and جلب fills the form back ----
let fetchedHeldSaleId = null;
function heldSalesLive(){
  const cutoff = serverNowMs() - HELD_INVOICE_DAYS*86400000;
  return (state.heldSales||[]).filter(h=> new Date(h.heldAt).getTime() >= cutoff);
}
async function holdCurrentSale(){
  const name = $("saleCustName").value.trim(), mobile = $("saleCustMobile").value.trim();
  if(!name || !/^05\d{8}$/.test(mobile)){ showToast("اكتب اسم المستفيد وجواله أول عشان تقدر تجيب الفاتورة لما يرجع"); return; }
  if((saleCashTouched && (parseFloat($("saleCash").value)||0) > 0) || (parseFloat($("saleNetwork").value)||0) > 0){ showToast("فيه مبلغ مكتوب — الفاتورة المعلّقة تكون بدون أي مبلغ. امسح المبلغ أو احفظ الفاتورة عادي"); return; }
  const lines = Array.from(document.querySelectorAll("#saleItemsHolder .garment-card")).map(div=>({
    itemCardId: div.querySelector(".sl-item").value, qty: parseFloat(div.querySelector(".sl-qty").value)||0, price: parseFloat(div.querySelector(".sl-price").value)||0,
  })).filter(l=> l.itemCardId && l.qty>0);
  if(!lines.length){ showToast("أضف صنف واحد على الأقل"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  state.heldSales = heldSalesLive().filter(h=> h.id!==fetchedHeldSaleId);
  state.heldSales.push({id: fetchedHeldSaleId || newId(), heldAt: serverNowIso(), heldBy: currentUser.username, customerName:name, customerMobile:mobile, lines, offerId: saleOfferId||null, promoCode: salePromo ? salePromo.code : ""});
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("sale_held", {customerName:name, customerMobile:mobile, lines:lines.length});
  clearSaleDraft();
  fetchedHeldSaleId = null;
  resetSaleForm();
  showToast(`تم تعليق فاتورة مبيعات ${name} — تبقى ${HELD_INVOICE_DAYS} أيام، وتجيبها من «الفواتير المعلّقة» فوق`);
}
function fetchHeldSale(id){
  const h = heldSalesLive().find(x=>x.id===id);
  if(!h){ showToast("هذي الفاتورة المعلّقة انتهت مدتها أو انحذفت"); renderHeldSales(); return; }
  resetSaleForm();
  fetchedHeldSaleId = h.id;
  $("saleCustName").value = h.customerName; $("saleCustMobile").value = h.customerMobile;
  $("saleItemsHolder").innerHTML = "";
  h.lines.forEach(l=> renderSaleLine({itemCardId:l.itemCardId, qty:l.qty, price:l.price}));
  saleOfferId = h.offerId || null;
  if(h.promoCode){ $("salePromoInput").value = h.promoCode; applySalePromo(); }
  ["input","change"].forEach(ev=> $("saleCustMobile").dispatchEvent(new Event(ev)));
  updateSaleTotal(); renderHeldSales();
  showToast("رجعت الفاتورة بأصنافها — اكتب المبلغ واحفظ");
}
async function deleteHeldSale(id){
  const h = (state.heldSales||[]).find(x=>x.id===id); if(!h) return;
  if(!await showConfirm(`حذف فاتورة المبيعات المعلّقة للمستفيد ${h.customerName}؟`)) return;
  const snapshot = JSON.parse(JSON.stringify(state));
  state.heldSales = (state.heldSales||[]).filter(x=>x.id!==id);
  if(fetchedHeldSaleId===id) fetchedHeldSaleId = null;
  if(await saveStateWithRollback(snapshot)) logAudit("held_sale_deleted", {customerName:h.customerName, customerMobile:h.customerMobile});
}
// ---- an unsaved sales invoice is kept on this device too (customer, lines, offer, code) ----
function saleDraftKey(){ return "saleDraft:" + (currentUser ? currentUser.username : ""); }
let saleDraftTimer = null;
function saleDraftLines(){
  return Array.from(document.querySelectorAll("#saleItemsHolder .garment-card")).map(div=>({
    itemCardId: div.querySelector(".sl-item").value, qty: parseFloat(div.querySelector(".sl-qty").value)||0, price: parseFloat(div.querySelector(".sl-price").value)||0,
  })).filter(l=> l.itemCardId && l.qty>0);
}
function saveSaleDraftSoon(){ clearTimeout(saleDraftTimer); saleDraftTimer = setTimeout(saveSaleDraftNow, 800); }
function saveSaleDraftNow(){
  if(!currentUser) return;
  const name = $("saleCustName").value.trim(), mobile = $("saleCustMobile").value.trim(), lines = saleDraftLines();
  if(!name && !mobile) return;
  if(!lines.length && !name) return;
  const draft = {savedAt: serverNowIso(), customerName:name, customerMobile:mobile, lines, offerId: saleOfferId||null, promoCode: salePromo ? salePromo.code : "", fetchedHeldSaleId};
  try{ localStorage.setItem(saleDraftKey(), JSON.stringify(draft)); }catch(e){}
  renderSaleDraftBanner();
}
function readSaleDraft(){ try{ const d = JSON.parse(localStorage.getItem(saleDraftKey())||"null"); return d && (d.lines||[]).length ? d : null; }catch(e){ return null; } }
function clearSaleDraft(){ clearTimeout(saleDraftTimer); try{ localStorage.removeItem(saleDraftKey()); }catch(e){} renderSaleDraftBanner(); }
function saleFormDirty(){ return !!($("saleCustName").value.trim() || $("saleCustMobile").value.trim()); }
function renderSaleDraftBanner(){
  const el = $("saleDraftWrap"); if(!el) return;
  const d = readSaleDraft();
  if(!d || saleFormDirty()){ el.style.display = "none"; el.innerHTML = ""; return; }
  el.style.display = "";
  el.innerHTML = `<div class="garment-card" style="border:1px solid var(--gold);">
    <b>فيه فاتورة مبيعات ما انحفظت على هذا الجهاز</b> — ${esc(d.customerName||"بدون اسم")} ${d.customerMobile?`(${esc(d.customerMobile)})`:""} — ${d.lines.length} صنف — ${esc((d.savedAt||"").slice(0,16).replace("T"," "))}
    <div style="display:flex;gap:6px;margin-top:8px;"><button class="btn btn-gold btn-sm" onclick="restoreSaleDraft()">استرجاعها</button><button class="btn btn-ghost btn-sm" onclick="clearSaleDraft()">تجاهل</button></div>
  </div>`;
}
function restoreSaleDraft(){
  const d = readSaleDraft(); if(!d) return;
  resetSaleForm();
  $("saleCustName").value = d.customerName||""; $("saleCustMobile").value = d.customerMobile||"";
  $("saleItemsHolder").innerHTML = "";
  d.lines.filter(l=> findItemCard(l.itemCardId)).forEach(l=> renderSaleLine({itemCardId:l.itemCardId, qty:l.qty, price:l.price}));
  if(!$("saleItemsHolder").children.length) renderSaleLine();
  saleOfferId = d.offerId || null;
  if(d.fetchedHeldSaleId && heldSalesLive().some(h=>h.id===d.fetchedHeldSaleId)) fetchedHeldSaleId = d.fetchedHeldSaleId;
  if(d.promoCode){ $("salePromoInput").value = d.promoCode; applySalePromo(); }
  ["input","change"].forEach(ev=> $("saleCustMobile").dispatchEvent(new Event(ev)));
  updateSaleTotal(); renderSaleDraftBanner();
  showToast("رجعت فاتورة المبيعات بأصنافها — اكتب المبلغ واحفظ");
}
function renderHeldSales(){
  const el = $("heldSalesWrap"); if(!el) return;
  const list = heldSalesLive().sort((a,b)=> b.heldAt.localeCompare(a.heldAt));
  if(!list.length){ el.style.display = "none"; el.innerHTML = ""; return; }
  el.style.display = "";
  const left = h=> Math.max(0, Math.ceil((new Date(h.heldAt).getTime() + HELD_INVOICE_DAYS*86400000 - serverNowMs())/86400000));
  const total = h=> h.lines.reduce((a,l)=>a+l.qty*l.price,0);
  el.innerHTML = `<details class="garment-card" ${list.length<=3?"open":""}><summary style="cursor:pointer;font-weight:700;">فواتير المبيعات المعلّقة (${list.length})</summary>
    ${list.map(h=>`<div class="item-row" style="justify-content:space-between;flex-wrap:wrap;gap:6px;${h.id===fetchedHeldSaleId?"border:1px solid var(--gold);border-radius:6px;":""}">
      <span><b>${esc(h.customerName)}</b> — ${esc(h.customerMobile)} — ${h.lines.length} صنف (${fmtSar(total(h))} ﷼) — علّقها ${esc(h.heldBy)} ${h.heldAt.slice(0,10)} <span class="sub">(باقي ${left(h)} يوم)</span></span>
      <span style="display:flex;gap:6px;"><button class="btn btn-gold btn-sm" onclick="fetchHeldSale('${h.id}')">جلب</button><button class="btn btn-ghost btn-sm" onclick="deleteHeldSale('${h.id}')">حذف</button></span>
    </div>`).join("")}</details>`;
}
function resetSaleForm(){
  fetchedHeldSaleId = null;
  $("saleNumber").value = state.settings.nextSalesInvoiceNumber;
  $("saleDate").value = todayStr();
  $("saleCustName").value=""; $("saleCustMobile").value="";
  $("salePickerWrap").style.display="none"; $("salePickerWrap").innerHTML="";
  $("saleCustomerAlertWrap").style.display="none"; $("saleCustomerAlertWrap").innerHTML="";
  $("saleItemsHolder").innerHTML="";
  renderSaleLine();
  saleCashTouched = false;
  $("saleCash").value=""; $("saleNetwork").value=""; $("saleReceipt").value="";
  salePromo = null; saleOfferId = null; $("salePromoInput").value = ""; $("saleDirectDiscount").value = "";
  updateSaleTotal();
}
async function saveSaleInvoice(){
  const number = $("saleNumber").value.trim();
  if(!number){ showToast("أدخل رقم الفاتورة"); return; }
  if(state.salesInvoices.some(s=>s.number===number)){ showToast(`رقم الفاتورة ${number} مستخدم مسبقاً — اختر رقم ثاني`); return; }
  const date = todayStr(); // the date can't be chosen — always today's (server date)
  const custName = $("saleCustName").value.trim();
  const custMobile = $("saleCustMobile").value.trim();
  if(!custName){ showToast("أدخل اسم المستفيد"); return; }
  if(!custMobile || !/^[0-9]{10}$/.test(custMobile)){ showToast("رقم الجوال لازم يكون 10 أرقام"); return; }
  const lineDivs = Array.from(document.querySelectorAll("#saleItemsHolder .garment-card"));
  if(!lineDivs.length){ showToast("أضف صنف واحد على الأقل"); return; }
  const items = [];
  for(const div of lineDivs){
    const itemCardId = div.querySelector(".sl-item").value;
    const qty = parseFloat(div.querySelector(".sl-qty").value)||0;
    const price = parseFloat(div.querySelector(".sl-price").value)||0;
    const card = findItemCard(itemCardId);
    if(!card){ showToast("اختر صنف صحيح لكل سطر"); return; }
    if(qty<=0){ showToast("أدخل كمية صحيحة"); return; }
    // same rule as the tailoring invoice: a promo code or offer bundle comes on top of the full sale price
    if(saleDealActive() && !isCustomerVip(custMobile) && (card.salePrice||0)>0 && price < card.salePrice - 0.001){
      div.querySelector(".sl-price").value = card.salePrice;
      updateSaleTotal();
      showToast(`${card.name}: مع كود الخصم أو باقة العرض أو الخصم المباشر يكون السعر سعر البيع الكامل (${card.salePrice} ريال) — رجّعته، راجع الإجمالي واحفظ مرة ثانية`);
      return;
    }
    items.push({itemCardId, name:card.name, qty, price, costAtSale: card.currentCost||0});
  }
  const total = updateSaleTotal();
  const d = computeSaleDiscounts();
  const cash = parseFloat($("saleCash").value)||0;
  const network = parseFloat($("saleNetwork").value)||0;
  const receipt = $("saleReceipt").value.trim();
  if(network>0 && !receipt){ showToast("أدخل رقم السند لدفعة الشبكة"); return; }
  if(Math.abs((cash+network)-total) > 0.01){ showToast(`المبلغ المدخل (${(cash+network).toFixed(0)}) لازم يساوي الإجمالي (${total.toFixed(0)})`); return; }
  // check stock availability (warn only, don't block)
  const lowStock = items.filter(it=>{ const c=findItemCard(it.itemCardId); return c && cardAvailableQty(c) < it.qty; });
  const snapshot = JSON.parse(JSON.stringify(state));
  items.forEach(it=>{ const c=findItemCard(it.itemCardId); if(c) c.stockQty -= it.qty; });
  const freeGifts = [];
  if(d.gift){ const g = findItemCard(d.gift.itemCardId); if(g){ g.stockQty = (g.stockQty||0) - d.gift.qty; freeGifts.push({...d.gift, costAtSale: g.currentCost||0}); } }
  const discounts = {promoCode: salePromo ? salePromo.code : null, promoDiscount:+d.promoDisc.toFixed(2), offerName: d.offer ? d.offer.name : null, offerDiscount:+d.offerDisc.toFixed(2), direct:+d.direct.toFixed(2), gift: salePromo && salePromo.type==="gift" ? (salePromo.giftDescription||"") : null};
  const payment = {id:newId(), date, cash, network, receipt, cardType: network>0 ? readCardType("saleCardType") : undefined};
  applyPaymentToBalances(payment);
  ensureCustomerIndividual(custMobile, custName);
  state.salesInvoices.push({id:newId(), number, date, customerName:custName, customerMobile:custMobile, items, discounts, discountTotal:+d.discountTotal.toFixed(2), freeGifts, payment, recordedBy:currentUser.username});
  state.settings.nextSalesInvoiceNumber++;
  // a parked sale that has just been completed leaves the parked list in this same save
  state.heldSales = heldSalesLive().filter(h=> h.id!==fetchedHeldSaleId);
  if(!await saveStateWithRollback(snapshot)) return; // form stays filled in so the cashier can just retry
  fetchedHeldSaleId = null;
  clearSaleDraft();
  logAudit("sale_invoice_recorded", {number, total, cash, network, discountTotal:+d.discountTotal.toFixed(2), promoCode:discounts.promoCode, offer:discounts.offerName, direct:discounts.direct});
  resetSaleForm();
  showToast(lowStock.length? "تم الحفظ — تنبيه: بعض الأصناف تجاوزت المخزون المتاح" : "تم حفظ فاتورة المبيعات");
}
function renderSalesInvoicesList(){
  const tbody = $("salesInvoicesBody");
  const rows = state.salesInvoices.slice().reverse();
  // one line per sale (number, customer, total, arrow); the date opens under the line on the phone (the computer shows it in its column)
  tbody.innerHTML = rows.length ? rows.map(inv=>{
    const total = saleNetTotal(inv);
    return `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${esc(inv.number)}</td><td class="debt-desk">${inv.date}</td><td>${esc(inv.customerName)}</td><td class="amt-cell">${fmtSar(total)} ﷼</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`التاريخ: ${inv.date}`])}</div></td></tr>`;
  }).join("") : `<tr><td colspan="5">${emptyStateHtml("shopping-bag","ما فيه فواتير مبيعات بعد.")}</td></tr>`;
  renderSaleReturnsLog();
}
// ---------------- sales invoice returns ----------------
function renderSaleReturnsLog(){
  const panel = $("saleReturnPanel");
  if(!panel || !currentUser) return;
  panel.style.display = currentUser.role==="مدير" ? "" : "none";
  const rows = (state.salesReturns||[]).slice().reverse();
  // one line per return (date, invoice, refunded amount, arrow); items, reason and who recorded it open under the line on the phone
  $("saleReturnsBody").innerHTML = rows.length ? rows.map(r=>{
    const itemsTxt = r.lines.map(l=>`${esc(l.name)} ×${l.qty}`).join("، ");
    return `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${r.date}</td><td>${esc(r.saleInvoiceNumber)}</td><td class="debt-desk">${itemsTxt}</td><td class="amt-cell">${fmtSar(r.refundAmount||0)} ﷼</td><td class="debt-desk">${esc(r.reason||"—")}</td><td class="debt-desk">${esc(r.recordedBy)}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="7"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`الأصناف: ${itemsTxt}`, `السبب: ${esc(r.reason||"—")}`, `بواسطة: ${esc(r.recordedBy)}`])}</div></td></tr>`;
  }).join("")
    : `<tr><td colspan="7" class="sub" style="text-align:center;padding:12px;">ما فيه مرتجعات مبيعات بعد.</td></tr>`;
}
function loadSaleReturnLines(){
  const wrap = $("saleReturnLines");
  const num = $("saleReturnNumber").value.trim();
  const inv = state.salesInvoices.find(s=>s.number===num);
  if(!inv){ wrap.innerHTML = ""; showToast("ما فيه فاتورة مبيعات بهذا الرقم"); return; }
  const lines = inv.items.map((it,i)=>({it, i, left: it.qty - saleLineReturnedQty(inv, i)}));
  if(!lines.some(l=>l.left>0.0001)){ wrap.innerHTML = `<p class="sub">كل أصناف هذي الفاتورة مرتجعة بالكامل مسبقاً.</p>`; return; }
  wrap.innerHTML = `<p class="sub" style="margin:0 0 8px;">فاتورة ${esc(inv.number)} — ${inv.date} — ${esc(inv.customerName||"—")}</p>` +
    lines.map(({it,i,left})=>`<div class="garment-card"><div class="row-3" style="align-items:flex-end;">
      <div class="field" style="margin-bottom:0;"><label>${esc(it.name)} — ${fmtSar(it.price*saleNetFactor(inv))} ﷼ للوحدة${inv.discountTotal?" (بعد الخصم)":""}</label><p class="sub" style="margin:0;">المباع ${it.qty}${left<it.qty?` — المتبقي القابل للترجيع ${left}`:""}</p></div>
      <div class="field" style="margin-bottom:0;"><label>الكمية المرتجعة</label><input type="number" class="sr-qty" data-line="${i}" min="0" max="${left}" step="0.1" placeholder="0" ${left<=0.0001?"disabled":""}></div>
    </div></div>`).join("") +
    `<div class="row-2" style="margin-top:8px;">
      <div class="field"><label>الصندوق اللي يُرد منه المبلغ</label><select id="saleReturnBox">${userBoxes(currentUser.username).map(b=>`<option value="${b.id}">${esc(b.name)} (${typeLabel(b.type)}) — ${boxTotal(b).toFixed(0)} ﷼</option>`).join("")}</select></div>
      <div class="field"><label>سبب الترجيع</label><input type="text" id="saleReturnReason" placeholder="مثلاً: مقاس غير مناسب"></div>
    </div>
    <p class="sub" id="saleReturnTotalNote">المبلغ المسترد: 0 ﷼</p>
    <button class="btn btn-gold btn-sm" onclick="submitSaleReturn('${inv.id}')">تسجيل المرتجع</button>`;
  wrap.querySelectorAll(".sr-qty").forEach(inp=> inp.addEventListener("input", ()=>{
    const total = Array.from(wrap.querySelectorAll(".sr-qty")).reduce((a,x)=>a+(parseFloat(x.value)||0)*inv.items[+x.dataset.line].price*saleNetFactor(inv),0);
    $("saleReturnTotalNote").textContent = `المبلغ المسترد: ${fmtSar(total)} ﷼`;
  }));
}
async function submitSaleReturn(invId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("ترجيع فواتير المبيعات متاح للمدير فقط"); return; }
  const inv = state.salesInvoices.find(s=>s.id===invId);
  if(!inv){ showToast("الفاتورة غير موجودة"); return; }
  const reason = ($("saleReturnReason").value||"").trim();
  if(!reason){ showToast("أدخل سبب الترجيع"); return; }
  const lines = [];
  for(const inp of document.querySelectorAll("#saleReturnLines .sr-qty")){
    const qty = parseFloat(inp.value)||0;
    if(qty<=0) continue;
    const i = +inp.dataset.line, it = inv.items[i];
    const left = it.qty - saleLineReturnedQty(inv, i);
    if(qty - left > 0.0001){ showToast(`كمية "${it.name}" المرتجعة أكبر من المتبقي بالفاتورة (${left})`); return; }
    // refunded at what the customer actually paid for it: the list price less its share of the invoice discount
    lines.push({lineIdx:i, itemCardId:it.itemCardId, name:it.name, qty, price:+(it.price*saleNetFactor(inv)).toFixed(4), costAtSale:it.costAtSale||0});
  }
  if(!lines.length){ showToast("أدخل كمية مرتجعة لصنف واحد على الأقل"); return; }
  const refundAmount = lines.reduce((a,l)=>a+l.qty*l.price,0);
  const box = findCashBox($("saleReturnBox").value);
  if(!box){ showToast("اختر الصندوق"); return; }
  if(boxTotal(box) < refundAmount){ showToast(`رصيد الصندوق (${boxTotal(box).toFixed(0)} ريال) أقل من المبلغ المسترد`); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  lines.forEach(l=>{ const c=findItemCard(l.itemCardId); if(c) c.stockQty = (c.stockQty||0) + l.qty; });
  box.balance -= refundAmount;
  state.salesReturns.push({id:newId(), saleInvoiceId:inv.id, saleInvoiceNumber:inv.number, saleRecordedBy:inv.recordedBy, lines, refundAmount, boxId:box.id, reason, date:todayStr(), recordedBy:currentUser.username});
  if(!await saveStateWithRollback(snapshot)) return;
  logAudit("sale_invoice_returned", {number:inv.number, refundAmount, items:lines.map(l=>`${l.name} x${l.qty}`).join(", "), reason});
  $("saleReturnNumber").value=""; $("saleReturnLines").innerHTML="";
  showToast(`تم تسجيل مرتجع فاتورة المبيعات ${inv.number} — المبلغ المسترد ${fmtSar(refundAmount)} ﷼ ورجعت الكمية للمخزون`);
}

function computeItemSalesTotals(){
  const totals = {}; // itemCardId -> {qty, revenue}
  state.itemCards.forEach(c=> totals[c.id] = {qty:0, revenue:0});
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.status==="ملغي" || !g.itemCardId || g.stockApplied!=="consumed") return;
    if(!totals[g.itemCardId]) totals[g.itemCardId] = {qty:0, revenue:0};
    totals[g.itemCardId].qty += g.qtyUsed||0;
    totals[g.itemCardId].revenue += garmentNetSalePrice(g, inv);
  }));
  state.salesInvoices.forEach(inv=> inv.items.forEach(it=>{
    if(!totals[it.itemCardId]) totals[it.itemCardId] = {qty:0, revenue:0};
    totals[it.itemCardId].qty += it.qty||0;
    totals[it.itemCardId].revenue += (it.qty||0)*(it.price||0)*saleNetFactor(inv);
  }));
  (state.salesReturns||[]).forEach(r=> r.lines.forEach(l=>{
    if(!totals[l.itemCardId]) totals[l.itemCardId] = {qty:0, revenue:0};
    totals[l.itemCardId].qty -= l.qty;
    totals[l.itemCardId].revenue -= l.qty*l.price;
  }));
  return totals;
}
function computeVatSummary(from, to){
  const rate = state.settings.vatRate||0;
  const includeVat = state.settings.pricesIncludeVat!==false;
  const outputVatFromTotal = total => rate<=0 ? 0 : includeVat ? (total - (total/(1+rate/100))) : (total*rate/100);
  let outputVat = 0, inputVat = 0, salesTotal = 0, purchasesTotal = 0, expensesVatTotal = 0;
  state.invoices.forEach(inv=>{
    if(!inDateRange(inv.date, from, to)) return;
    const total = invoiceSaleTotal(inv);
    outputVat += outputVatFromTotal(total); salesTotal += total;
  });
  state.salesInvoices.forEach(inv=>{
    if(!inDateRange(inv.date, from, to)) return;
    const total = saleNetTotal(inv);
    outputVat += outputVatFromTotal(total); salesTotal += total;
  });
  // external repairs are sales too — by the day they were taken in, like tailoring invoices
  (state.repairs||[]).forEach(r=>{
    if(r.status==="ملغي" || !inDateRange(r.date, from, to)) return;
    outputVat += outputVatFromTotal(r.price||0); salesTotal += r.price||0;
  });
  // returned goods reverse their output VAT in the period the return happens
  salesReturnsInRange(from, to).forEach(r=>{
    const total = saleReturnValue(r);
    outputVat -= outputVatFromTotal(total); salesTotal -= total;
  });
  state.purchases.forEach(p=>{
    if(!inDateRange(p.date, from, to)) return;
    purchasesTotal += p.total;
    if(p.vatStatus==="شاملة") inputVat += p.total*rate/100; // supplier charged this on top, recoverable
  });
  state.expenses.forEach(e=>{
    if(!inDateRange(e.date, from, to)) return;
    if(e.vatStatus==="شاملة"){ const v = (e.amount||0)*rate/100; inputVat += v; expensesVatTotal += v; }
  });
  return {outputVat, inputVat, net: outputVat-inputVat, salesTotal, purchasesTotal, expensesVatTotal, rate};
}
function showVatCalculator(){
  if(!state.settings.vatEnabled){ $("vatCalcView").innerHTML = `<p class="sub">فعّل ضريبة القيمة المضافة أولاً من إعدادات "بيانات المحل" قبل استخدام هذي الحاسبة.</p>`; return; }
  const {from, to, label} = extendedPeriodRange("vatCalc");
  const s = computeVatSummary(from, to);
  const netAbs = Math.abs(s.net);
  const netLabel = s.net > 0.01 ? `عليك دفعه للهيئة` : s.net < -0.01 ? `لك استرداد منها` : `متعادل — لا شي عليك ولا لك`;
  const priceTypeNote = state.settings.pricesIncludeVat!==false ? "الأسعار المسجّلة بالفواتير شاملة الضريبة" : "الأسعار المسجّلة بالفواتير بدون ضريبة (تُضاف الضريبة فوقها بالحساب)";
  let html = `<h3 style="margin:0 0 10px;font-size:14px;">حاسبة الضريبة — ${label}</h3>`;
  html += `<p class="sub" style="margin-bottom:10px;">حساب تقديري مبني على أرقام النظام (${priceTypeNote}، بنسبة ${s.rate}%). يشمل ضريبة مدخلات المشتريات والمصاريف المؤشّرة "شاملة الضريبة" فقط. للفوترة الرسمية راجع محاسبك أو بوابة "فاتورة".</p>`;
  html += `<div class="remaining-box"><span>إجمالي ضريبة المبيعات (مخرجات)</span><span class="amt">${s.outputVat.toFixed(2)} ريال</span></div>`;
  html += `<div class="remaining-box" style="margin-top:6px;"><span>إجمالي ضريبة المشتريات والمصاريف (مدخلات)</span><span class="amt">${s.inputVat.toFixed(2)} ريال</span></div>`;
  html += `<div class="remaining-box" style="margin-top:6px;border-color:var(--gold);"><span><b>الصافي — ${netLabel}</b></span><span class="amt" style="font-size:16px;">${netAbs.toFixed(2)} ريال</span></div>`;
  $("vatCalcView").innerHTML = html + `<button class="btn btn-ghost btn-sm" id="printVatCalcBtn" style="margin-top:10px;">طباعة</button>`;
  $("printVatCalcBtn").addEventListener("click", ()=>{ printHtml(html); });
}
function renderVatLedger(){
  const el = $("vatLedgerSummary");
  if(!el) return;
  if(!state.settings.vatEnabled){ el.innerHTML = `<p class="sub">فعّل ضريبة القيمة المضافة أولاً.</p>`; $("vatPaymentsHistory").innerHTML=""; return; }
  const allTime = computeVatSummary("0000-01-01", "9999-12-31");
  const totalPaid = state.vatPayments.reduce((a,p)=>a+p.amount,0);
  const remaining = allTime.net - totalPaid;
  const statusLabel = remaining > 0.01 ? "متبقٍ عليك للهيئة" : remaining < -0.01 ? "دفعت أكثر من المستحق" : "مسدّد بالكامل";
  el.innerHTML = `
    <div class="remaining-box"><span>إجمالي الضريبة المستحقة (كل الفترات)</span><span class="amt">${allTime.net.toFixed(2)} ريال</span></div>
    <div class="remaining-box" style="margin-top:6px;"><span>إجمالي المدفوع فعلياً للهيئة</span><span class="amt">${totalPaid.toFixed(2)} ريال</span></div>
    <div class="remaining-box" style="margin-top:6px;border-color:var(--gold);"><span><b>${statusLabel}</b></span><span class="amt" style="font-size:16px;">${Math.abs(remaining).toFixed(2)} ريال</span></div>`;
  const rows = state.vatPayments.slice().reverse();
  $("vatPaymentsHistory").innerHTML = rows.length ? rows.map(p=>`<div class="garment-card"><span class="tag">${p.date}</span><p style="margin:6px 0;font-weight:700;">${p.amount.toFixed(2)} ريال</p>${p.note?`<p class="sub">${esc(p.note)}</p>`:""}</div>`).join("") : `<p class="sub">ما فيه دفعات مسجّلة بعد.</p>`;
}
function showSalesRankingReport(){
  const totals = computeItemSalesTotals();
  const rows = state.itemCards.map(c=>({card:c, qty: totals[c.id]?totals[c.id].qty:0, revenue: totals[c.id]?totals[c.id].revenue:0}));
  const sold = rows.filter(r=>r.qty>0).sort((a,b)=>b.qty-a.qty);
  const dormant = rows.filter(r=>r.qty<=0);
  const unitOf = c=> c.type==="fabric" ? unitLabel() : "قطعة";
  const typeLbl = t=> t==="fabric"?"قماش":t==="product"?"منتج جاهز":"ملحق فعلي";
  let html = `<h2>تقرير الأصناف الأكثر والأقل مبيعاً</h2>`;
  html += `<h3 style="margin:14px 0 8px;font-size:14px;">الأكثر مبيعاً (أعلى 10)</h3>`;
  html += `<table><thead><tr><th>الصنف</th><th>النوع</th><th>الكمية المباعة</th><th>الإيراد</th></tr></thead><tbody>`;
  sold.slice(0,10).forEach(r=> html+=`<tr><td>${r.card.name}</td><td>${typeLbl(r.card.type)}</td><td>${r.qty.toFixed(1)} ${unitOf(r.card)}</td><td>${r.revenue.toFixed(0)} ريال</td></tr>`);
  if(!sold.length) html+=`<tr><td colspan="4" style="text-align:center;">ما فيه مبيعات مسجّلة بعد</td></tr>`;
  html += `</tbody></table>`;
  html += `<h3 style="margin:18px 0 8px;font-size:14px;">الأقل مبيعاً (أدنى 10، ولها مبيعات فعلاً)</h3>`;
  html += `<table><thead><tr><th>الصنف</th><th>النوع</th><th>الكمية المباعة</th><th>الإيراد</th></tr></thead><tbody>`;
  sold.slice(-10).reverse().forEach(r=> html+=`<tr><td>${r.card.name}</td><td>${typeLbl(r.card.type)}</td><td>${r.qty.toFixed(1)} ${unitOf(r.card)}</td><td>${r.revenue.toFixed(0)} ريال</td></tr>`);
  if(!sold.length) html+=`<tr><td colspan="4" style="text-align:center;">لا يوجد</td></tr>`;
  html += `</tbody></table>`;
  html += `<h3 style="margin:18px 0 8px;font-size:14px;">الأصناف الخاملة (ما لها أي مبيعات إطلاقاً)</h3>`;
  html += `<table><thead><tr><th>الصنف</th><th>النوع</th><th>الحالة</th></tr></thead><tbody>`;
  dormant.forEach(r=> html+=`<tr><td>${r.card.name}</td><td>${typeLbl(r.card.type)}</td><td>${r.card.active?"نشط":"متوقف"}</td></tr>`);
  if(!dormant.length) html+=`<tr><td colspan="3" style="text-align:center;">ما فيه أصناف خاملة — كل الأصناف عليها مبيعات</td></tr>`;
  html += `</tbody></table>`;
  // the screen: one line per item (name, quantity, arrow); the type and the revenue open under the line on the phone.
  // the print keeps the full tables (html above)
  const rankLine = r=>`<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td>${esc(r.card.name)}</td><td class="debt-desk">${typeLbl(r.card.type)}</td><td>${r.qty.toFixed(1)} ${unitOf(r.card)}</td><td class="amt-cell">${fmtSar(r.revenue)} ﷼</td><td class="debt-arrow">›</td></tr>
    <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`النوع: ${typeLbl(r.card.type)}`])}</div></td></tr>`;
  const rankHead = `<thead><tr><th>الصنف</th><th class="debt-desk">النوع</th><th>الكمية المباعة</th><th>الإيراد</th><th></th></tr></thead>`;
  const topScreen = sold.slice(0,10).map(rankLine).join("") || `<tr><td colspan="5" style="text-align:center;">ما فيه مبيعات مسجّلة بعد</td></tr>`;
  const lowScreen = sold.slice(-10).reverse().map(rankLine).join("") || `<tr><td colspan="5" style="text-align:center;">لا يوجد</td></tr>`;
  const dormScreen = dormant.map(r=>`<tr><td>${esc(r.card.name)}</td><td>${typeLbl(r.card.type)}</td><td>${r.card.active?"نشط":"متوقف"}</td></tr>`).join("") || `<tr><td colspan="3" style="text-align:center;">ما فيه أصناف خاملة — كل الأصناف عليها مبيعات</td></tr>`;
  const screen = `<h2>تقرير الأصناف الأكثر والأقل مبيعاً</h2>`
    + `<h3 style="margin:14px 0 8px;font-size:14px;">الأكثر مبيعاً (أعلى 10)</h3><div class="table-wrap"><table class="rank-table">${rankHead}<tbody>${topScreen}</tbody></table></div>`
    + `<h3 style="margin:18px 0 8px;font-size:14px;">الأقل مبيعاً (أدنى 10، ولها مبيعات فعلاً)</h3><div class="table-wrap"><table class="rank-table">${rankHead}<tbody>${lowScreen}</tbody></table></div>`
    + `<h3 style="margin:18px 0 8px;font-size:14px;">الأصناف الخاملة (ما لها أي مبيعات إطلاقاً)</h3><div class="table-wrap"><table class="dorm-table"><thead><tr><th>الصنف</th><th>النوع</th><th>الحالة</th></tr></thead><tbody>${dormScreen}</tbody></table></div>`;
  $("salesRankingView").innerHTML = screen + `<button class="btn btn-ghost btn-sm" id="printSalesRankingBtn" style="margin-top:10px;">طباعة</button>`;
  $("printSalesRankingBtn").addEventListener("click", ()=>{ printHtml(html); });
}
function showStockReport(){
  const typeLabel = t=> t==="fabric"?"قماش":t==="product"?"منتج جاهز":"ملحق فعلي";
  const groups = {fabric:{qty:0,value:0,unit:unitLabel()}, product:{qty:0,value:0,unit:"قطعة"}, addon:{qty:0,value:0,unit:"قطعة"}};
  state.itemCards.forEach(c=>{
    const avail = cardAvailableQty(c);
    const val = avail*(c.currentCost||0);
    if(groups[c.type]){ groups[c.type].qty += avail; groups[c.type].value += val; }
  });
  let html = `<h2>تقرير رصيد المخزون الكامل — ${todayStr()}</h2>`;
  html += `<h3 style="margin:14px 0 8px;font-size:14px;">ملخص مختصر</h3>`;
  html += `<table><thead><tr><th>النوع</th><th>الكمية الإجمالية</th><th>القيمة الإجمالية</th></tr></thead><tbody>`;
  ["fabric","product","addon"].forEach(t=>{
    html += `<tr><td>${typeLabel(t)}</td><td>${groups[t].qty.toFixed(1)} ${groups[t].unit}</td><td>${groups[t].value.toFixed(2)} ريال</td></tr>`;
  });
  const grandTotal = groups.fabric.value+groups.product.value+groups.addon.value;
  html += `<tr style="font-weight:700;"><td>الإجمالي الكلي</td><td>—</td><td>${grandTotal.toFixed(2)} ريال</td></tr>`;
  html += `</tbody></table>`;
  html += `<h3 style="margin:18px 0 8px;font-size:14px;">التفصيل الكامل — كل صنف</h3>`;
  html += `<table><thead><tr><th>اسم الصنف</th><th>النوع</th><th>الكمية المتاحة</th><th>تكلفة الوحدة</th><th>القيمة الإجمالية</th><th>الحالة</th></tr></thead><tbody>`;
  state.itemCards.forEach(c=>{
    const avail = cardAvailableQty(c);
    const val = avail*(c.currentCost||0);
    html += `<tr><td>${esc(c.name)}</td><td>${typeLabel(c.type)}</td><td>${avail.toFixed(1)} ${c.type==="fabric"?unitLabel():"قطعة"}</td><td>${(c.currentCost||0).toFixed(2)} ريال</td><td>${val.toFixed(2)} ريال</td><td>${c.active?"نشط":"متوقف"}</td></tr>`;
  });
  if(!state.itemCards.length) html += `<tr><td colspan="6" style="text-align:center;">ما فيه أصناف بعد</td></tr>`;
  html += `</tbody></table>`;
  $("stockReportView").innerHTML = html + `<button class="btn btn-ghost btn-sm" id="printStockReportBtn" style="margin-top:10px;">طباعة / حفظ PDF</button>`;
  $("printStockReportBtn").addEventListener("click", ()=>{ printHtml(html); });
}
function showItemStatement(cardId){
  const card = findItemCard(cardId);
  if(!card) return;
  $("itemStatementView").innerHTML = `<div class="stitch"></div><h3 style="font-size:14px;margin:0 0 10px;">كشف حساب — ${card.name}</h3>${periodPickerHtml("itemStmt")}<button class="btn btn-ghost btn-sm" id="itemStmtShowBtn">عرض الكشف</button><div id="itemStmtBody" style="margin-top:12px;"></div>`;
  bindPeriodPicker("itemStmt");
  $("itemStmtShowBtn").addEventListener("click", ()=> renderItemStatementBody(cardId));
  renderItemStatementBody(cardId);
}
function renderItemStatementBody(cardId){
  const card = findItemCard(cardId);
  if(!card) return;
  const movements = [];
  state.purchases.filter(p=>p.itemCardId===cardId).forEach(p=>{
    const sup = state.suppliers.find(s=>s.id===p.supplierId);
    movements.push({date:p.date, type:"شراء", qty:p.quantity, credit:true, ref:`مورد: ${sup?sup.name:"—"}`});
  });
  state.purchaseReturns.filter(r=>r.itemCardId===cardId).forEach(r=>{
    movements.push({date:r.date, type:"مرتجع مشتريات", qty:r.quantity, credit:false, ref:""});
  });
  state.stockWriteOffs.filter(w=>w.itemCardId===cardId).forEach(w=>{
    movements.push({date:w.date, type:"إتلاف", qty:w.qty, credit:false, ref:w.recordedBy||""});
  });
  const garmentRows = [];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(g.itemCardId!==cardId) return;
    if(dateMatchesPeriod("itemStmt", inv.date, inv.originMonth)) garmentRows.push({invNumber:inv.number, customer:inv.customerName, date:inv.date, qty:g.qtyUsed||0, status:g.status});
    if(g.stockApplied==="consumed"){
      movements.push({date: g.tailorCompletedDate || inv.date, type:`استهلاك تفصيل — فاتورة ${esc(inv.number)}`, qty:g.qtyUsed||0, credit:false, ref:inv.customerName||""});
    }
  }));
  movements.sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  let running = card.openingBalance||0;
  const allLedgerRows = movements.map(m=>{ running += m.credit ? m.qty : -m.qty; return {...m, balance:running}; });
  const inPeriod = allLedgerRows.filter(m=> dateMatchesPeriod("itemStmt", m.date, null));
  const firstShownIdx = inPeriod.length ? allLedgerRows.indexOf(inPeriod[0]) : -1;
  const balanceBeforePeriod = firstShownIdx>0 ? allLedgerRows[firstShownIdx-1].balance : (card.openingBalance||0);
  const unitTxt = card.type==="fabric" ? unitLabel() : "قطعة";
  let body = `<div class="remaining-box"><span>المتاح حالياً: ${cardAvailableQty(card).toFixed(1)} ${unitTxt}</span><span class="amt">التكلفة الحالية: ${card.currentCost.toFixed(2)} ريال</span></div>`;
  body += `<h4 style="margin:14px 0 8px;font-size:13px;">حركة المخزون — ${periodLabel("itemStmt")} (مدين = وارد / دائن = صادر)</h4>`;
  body += `<div class="table-wrap"><table><thead><tr><th>التاريخ</th><th>الحركة</th><th>مدين (وارد)</th><th>دائن (صادر)</th><th>الرصيد بعدها</th><th>قيمة الرصيد</th></tr></thead><tbody>`;
  body += `<tr><td>—</td><td>الرصيد قبل هذي الفترة</td><td>—</td><td>—</td><td>${balanceBeforePeriod.toFixed(1)}</td><td>${(balanceBeforePeriod*(card.currentCost||0)).toFixed(2)} ريال</td></tr>`;
  inPeriod.forEach(m=> body += `<tr><td>${m.date||"—"}</td><td>${esc(m.type)}${m.ref?" — "+esc(m.ref):""}</td><td>${m.credit?m.qty.toFixed(1):"—"}</td><td>${!m.credit?m.qty.toFixed(1):"—"}</td><td>${stmtRed(m.balance.toFixed(1), m.balance)}</td><td>${(m.balance*(card.currentCost||0)).toFixed(2)} ريال</td></tr>`);
  if(!inPeriod.length) body += `<tr><td colspan="6" class="sub" style="text-align:center;padding:14px;">ما فيه حركات بهذي الفترة.</td></tr>`;
  body += `</tbody></table></div>`;
  body += `<p class="sub" style="margin-top:6px;">* عمود "قيمة الرصيد" محسوب بتكلفة الوحدة الحالية (${card.currentCost.toFixed(2)} ريال)، مو بالضرورة سعر الشراء وقت كل حركة تاريخياً.</p>`;
  body += `<h4 style="margin:14px 0 8px;font-size:13px;">الثياب المرتبطة بهذا الصنف — ${periodLabel("itemStmt")} (${garmentRows.length})</h4>`;
  body += `<div class="table-wrap"><table><thead><tr><th>رقم الفاتورة</th><th>المستفيد</th><th>التاريخ</th><th>الكمية</th><th>الحالة</th></tr></thead><tbody>`;
  garmentRows.forEach(g=> body += `<tr><td>${g.invNumber}</td><td>${g.customer||"—"}</td><td>${g.date||"—"}</td><td>${g.qty.toFixed(1)}</td><td>${STATUSES.find(s=>s.v===g.status)?.label||g.status}</td></tr>`);
  if(!garmentRows.length) body += `<tr><td colspan="5" class="sub" style="text-align:center;padding:14px;">ما فيه ثياب مرتبطة بهذا الصنف بهذي الفترة.</td></tr>`;
  body += `</tbody></table></div>`;
  $("itemStmtBody").innerHTML = body + `<button class="btn btn-ghost btn-sm" id="printItemStatementBtn" style="margin-top:10px;">طباعة كشف الحساب</button>`;
  $("printItemStatementBtn").addEventListener("click", ()=>{ printHtml(`<h2>كشف حساب صنف — ${esc(card.name)}</h2>`+body); });
}
function renderInventoryValuation(){
  const el = $("inventoryValuationView");
  if(!el) return;
  const fabricCards = activeFabricCards();
  const productCards = activeProductCards();
  const addonCards = state.itemCards.filter(c=>c.type==="addon" && c.active);
  const fabricValue = fabricCards.reduce((a,c)=>a+cardAvailableQty(c)*(c.currentCost||0),0);
  const productValue = productCards.reduce((a,c)=>a+cardAvailableQty(c)*(c.currentCost||0),0);
  const addonValue = addonCards.reduce((a,c)=>a+cardAvailableQty(c)*(c.currentCost||0),0);
  const totalValue = fabricValue+productValue+addonValue;
  const fabricMeters = fabricCards.reduce((a,c)=>a+cardAvailableQty(c),0);
  const equivGarments = Math.floor(fabricMeters / (defaultFabricQty()["رجال"]||3.25));
  const productCount = productCards.reduce((a,c)=>a+cardAvailableQty(c),0);
  const addonCount = addonCards.reduce((a,c)=>a+cardAvailableQty(c),0);
  el.innerHTML = `<div class="garment-card">
    <h3 style="margin:0 0 10px;font-size:15px;">قيمة المخزون الكلي: <span style="color:var(--gold-soft);">${totalValue.toFixed(0)} ريال</span></h3>
    <div class="row-3">
      <div><p class="sub" style="margin:0;">أقمشة</p><p style="margin:2px 0;font-weight:700;">${fabricValue.toFixed(0)} ريال</p><p class="sub" style="margin:0;font-size:11px;">يعادل ${equivGarments} ثوب (محسوبة على ثوب رجال)</p></div>
      <div><p class="sub" style="margin:0;">منتج جاهز</p><p style="margin:2px 0;font-weight:700;">${productValue.toFixed(0)} ريال</p><p class="sub" style="margin:0;font-size:11px;">${productCount} قطعة</p></div>
      <div><p class="sub" style="margin:0;">ملحقات</p><p style="margin:2px 0;font-weight:700;">${addonValue.toFixed(0)} ريال</p><p class="sub" style="margin:0;font-size:11px;">${addonCount} قطعة</p></div>
    </div>
  </div>`;
}
function checkLowStockAlerts(){
  const today = todayStr();
  const recipients = state.users.filter(u=>u.role==="مدير" || u.role==="محاسب");
  let addedAny = false;
  state.itemCards.forEach(c=>{
    if(!c.active || !c.minStock || c.minStock<=0) return;
    const avail = cardAvailableQty(c);
    if(avail >= c.minStock){ if(c.lowStockAlertedDate) c.lowStockAlertedDate = null; return; } // recovered above threshold — allow a fresh alert if it dips again later
    if(c.lowStockAlertedDate === today) return; // already alerted today, don't spam
    const seq = nextDecisionNo();
    const message = `تنبيه مخزون: صنف "${c.name}" نزل تحت الحد الأدنى — المتاح حالياً ${avail.toFixed(1)} ${c.type==="fabric"?unitLabel():"قطعة"}، والحد الأدنى المحدد ${c.minStock} ${c.type==="fabric"?unitLabel():"قطعة"}.`;
    recipients.forEach(u=>{
      state.decisions.push({id:Date.now()+"-"+u.username, seq, type:"low_stock", recipientUsername:u.username, amount:0, reason:c.name, message, decidedBy:"النظام", date:today});
    });
    c.lowStockAlertedDate = today;
    addedAny = true;
  });
  if(addedAny) saveState();
}
function renderInventoryTab(){
  if(!currentUser) return;
  renderItemCards(); renderSuppliers(); refreshPurchaseForm(); renderPurchases(); refreshReturnForm(); renderReturns();
  refreshGarmentItemCardOptions();
  checkLowStockAlerts();
}
function refreshGarmentItemCardOptions(){
  const cards = activeFabricCards();
  const dl = $("fabricDatalist");
  if(dl) dl.innerHTML = `<option value="أجرة تفصيل (بدون قماش)"></option>` + cards.map(c=>`<option value="${esc(c.name)}"></option>`).join("");
}
function refreshSaleLineOptions(){
  const cards = [...activeFabricCards(), ...activeProductCards()];
  document.querySelectorAll(".sl-item").forEach(sel=>{
    const current = sel.value;
    sel.innerHTML = cards.length ? cards.map(c=>`<option value="${c.id}" ${c.id===current?"selected":""}>${esc(c.name)} (${c.type==="fabric"?"قماش":"منتج"} — متاح: ${cardAvailableQty(c).toFixed(c.type==="fabric"?1:0)} ${c.type==="fabric"?unitLabel():"قطعة"})</option>`).join("")
      : `<option value="">-- ما فيه أصناف مشتراة بعد --</option>`;
  });
}

function updateExpSubItemOptions(){
  const sel = $("expSubItem");
  if(!sel) return;
  const cat = state.expenseCategories.find(c=>c.id===$("expCategory").value);
  const curSub = sel.value;
  const items = (cat && cat.subItems) || [];
  sel.innerHTML = `<option value="">-- بدون بند فرعي --</option>` + items.map(s=>`<option value="${s.id}" ${s.id===curSub?"selected":""}>${esc(s.label)}</option>`).join("");
}
// a user's card takings on a day: the amounts as charged (what the terminal shows) and the bank fees on them
function cardTakingsOf(username, day){
  const list = (typeof allCardPayments==="function" ? allCardPayments() : []).filter(p=> p.recordedBy===username && p.date===day);
  return {gross: list.reduce((a,p)=>a+(p.network||0),0), fee: list.reduce((a,p)=>a+networkFeeOf(p),0), count:list.length};
}
// ---- box statement: every recorded movement of one box (from collectBoxMovements, the same source as
// the integrity check), with the balance carried forward from before the period and a running balance
function boxStatementBoxes(){
  return currentUser.role==="مدير" ? state.cashBoxes : userBoxes(currentUser.username);
}
function renderBoxStatementSelect(){
  const sel = $("boxStmtBox"); if(!sel) return;
  const cur = sel.value;
  const isAdmin = currentUser.role==="مدير";
  sel.innerHTML = boxStatementBoxes().map(b=>`<option value="${b.id}" ${b.id===cur?"selected":""}>${isAdmin?esc(b.owner)+" — ":""}${esc(b.name)} (${typeLabel(b.type)})</option>`).join("");
}
function buildBoxStatement(boxId, from, to){
  const box = findCashBox(boxId); if(!box) return null;
  const moves = collectBoxMovements().filter(m=>m.boxId===boxId).map(m=>({...m, day:(m.date||"").slice(0,10)}))
    .sort((a,b)=> a.day.localeCompare(b.day));
  let opening = box.openingBalance||0;
  const rows = [];
  moves.forEach(m=>{
    if(from && m.day < from){ opening += m.amount; return; }
    if(to && m.day > to) return;
    rows.push(m);
  });
  let run = opening, totalIn = 0, totalOut = 0;
  rows.forEach(r=>{ run += r.amount; r.balance = run; if(r.amount>=0) totalIn += r.amount; else totalOut += -r.amount; });
  const rebuiltNow = (box.openingBalance||0) + moves.reduce((a,m)=>a+m.amount,0);
  return {box, from, to, opening, rows, totalIn, totalOut, closing: run, actualNow: boxTotal(box), driftNow: boxTotal(box) - rebuiltNow};
}
// a negative balance (or a debt owed by us) shows in red on every statement
const stmtRed = (txt, n)=> n < -0.005 ? `<span style="color:var(--loss);font-weight:800;">${txt}</span>` : txt;
function boxStatementHtml(st){
  const b = st.box;
  const period = st.from||st.to ? `من ${st.from||"البداية"} إلى ${st.to||"اليوم"}` : "كل الفترات";
  let html = `<h2>كشف حساب صندوق — ${esc(b.owner)} — ${esc(b.name)} (${typeLabel(b.type)})</h2><p>الفترة: ${period}</p>`;
  html += `<table><thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>`;
  html += `<tr style="font-weight:700;"><td>${st.from||"—"}</td><td>${st.from?"رصيد ما قبل الفترة":"الرصيد الافتتاحي"}</td><td></td><td></td><td>${stmtRed(fmtSar(st.opening)+" ﷼", st.opening)}</td></tr>`;
  st.rows.forEach(r=> html += `<tr><td>${r.day||"—"}</td><td>${esc(r.label)}</td><td>${r.amount>=0?fmtSar(r.amount):""}</td><td>${r.amount<0?fmtSar(-r.amount):""}</td><td>${stmtRed(fmtSar(r.balance)+" ﷼", r.balance)}</td></tr>`);
  if(!st.rows.length) html += `<tr><td colspan="5" style="text-align:center;">ما فيه حركات بهذي الفترة</td></tr>`;
  html += `</tbody><tfoot><tr style="font-weight:700;"><td colspan="2">الإجمالي (${st.rows.length} حركة)</td><td>${fmtSar(st.totalIn)}</td><td>${fmtSar(st.totalOut)}</td><td>${stmtRed(fmtSar(st.closing)+" ﷼", st.closing)}</td></tr></tfoot></table>`;
  if(Math.abs(st.driftNow)>0.01) html += `<p class="sub" style="color:var(--warn);">ملاحظة: رصيد الصندوق الحالي بالنظام ${fmtSar(st.actualNow)} ﷼ — يختلف بـ ${fmtSar(st.driftNow)} ﷼ عن مجموع الحركات المسجّلة (راجع «فحص سلامة الحسابات»).</p>`;
  return html;
}
function showBoxStatement(){
  const boxId = $("boxStmtBox").value;
  if(!boxId || !boxStatementBoxes().some(b=>b.id===boxId)){ showToast("اختر الصندوق"); return; }
  const from = $("boxStmtFrom").value, to = $("boxStmtTo").value;
  if(from && to && from>to){ showToast("تاريخ البداية بعد تاريخ النهاية"); return; }
  const html = boxStatementHtml(buildBoxStatement(boxId, from, to));
  $("boxStmtView").innerHTML = `<div class="table-wrap">${html}</div><button class="btn btn-ghost btn-sm" id="printBoxStmtBtn" style="margin-top:10px;">طباعة الكشف</button>`;
  $("printBoxStmtBtn").addEventListener("click", ()=> printHtml(html));
}
function renderBalancesTab(){
  if(!currentUser) return;
  renderBoxStatementSelect();
  const isAdmin = currentUser.role==="مدير";
  const myBoxes = userBoxes(currentUser.username);
  const el = $("myBoxesList");
  el.innerHTML = myBoxes.map(b=>{
    // the main network box: today's card takings as the terminal shows them, the bank's cut, and what's left
    const today = (b.type==="network" && b.isMain) ? cardTakingsOf(b.owner, todayStr()) : null;
    return `<div class="garment-card"><span class="tag">${b.name} — ${typeLabel(b.type)}${b.isMain?" (رئيسي)":""}</span>
      <p class="sub" style="margin:6px 0 0;font-size:16px;color:var(--ivory);font-weight:700;">${b.type==="network"?"الرصيد الصافي: ":""}${fmtSar(boxTotal(b))} ﷼</p>
      ${today && today.gross ? `<p class="sub" style="margin:4px 0 0;">شبكة اليوم (مثل جهاز الشبكة): <b>${fmtSar(today.gross)}</b> — خصم البنك: ${fmtSar(today.fee)} — الصافي: <b>${fmtSar(today.gross-today.fee)}</b> ﷼</p>` : ""}
    </div>`;
  }).join("");

  // sub-box owner picker (admin can create a sub-box for any user; others only for themselves)
  $("subBoxOwnerWrap").style.display = isAdmin ? "" : "none";
  if(isAdmin){
    $("newSubBoxOwnerDatalist").innerHTML = state.users.map(u=>`<option value="${esc(u.username)}"></option>`).join("");
    if(!$("newSubBoxOwner").value){ $("newSubBoxOwner").value = currentUser.username; $("newSubBoxOwnerSearch").value = currentUser.username; }
  }

  // admin: full cross-user boxes overview
  $("adminAllBoxesWrap").style.display = isAdmin ? "" : "none";
  if(isAdmin){
    // one line per box (box, balance, arrow); the user and the type open under the line on the phone
    $("allBoxesBody").innerHTML = state.cashBoxes.map(b=>
      `<tr class="debt-line line-desk-none" onclick="toggleDebtRow(this)"><td class="debt-desk">${b.owner}</td><td>${b.name}${b.isMain?" (رئيسي)":""}</td><td class="debt-desk">${typeLabel(b.type)}</td><td class="amt-cell">${fmtSar(boxTotal(b))} ﷼</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`المستخدم: ${esc(b.owner)}`, `النوع: ${typeLabel(b.type)}`])}</div></td></tr>`
    ).join("");
  }

  // transfer form selects
  const fromSel = $("transferFromBox"); const curFrom = fromSel.value;
  fromSel.innerHTML = myBoxes.map(b=>`<option value="${b.id}" ${b.id===curFrom?"selected":""}>${b.name} (${typeLabel(b.type)}) — ${boxTotal(b).toFixed(0)} ﷼</option>`).join("");
  const toMySel = $("transferToMyBox"); const curToMy = toMySel.value;
  toMySel.innerHTML = myBoxes.map(b=>`<option value="${b.id}" ${b.id===curToMy?"selected":""}>${b.name} (${typeLabel(b.type)})</option>`).join("");
  const toUserSel = $("transferToUser"); const curToUser = toUserSel.value;
  $("transferToUserDatalist").innerHTML = state.users.filter(u=>u.username!==currentUser.username).map(u=>`<option value="${esc(u.username)}"></option>`).join("");

  // incoming pending requests
  const incoming = state.transferRequests.filter(r=>r.status==="pending" && r.toOwner===currentUser.username);
  $("incomingTransfersList").innerHTML = incoming.length ? incoming.map(r=>`
    <div class="garment-card"><span class="tag">من ${r.fromOwner} — ${r.amount.toFixed(0)} ﷼</span> <span class="badge ${(r.boxType || (findCashBox(r.fromBoxId)||{}).type)==="network"?"b-pending":"b-done"}" style="margin-inline-start:4px;">${(r.boxType || (findCashBox(r.fromBoxId)||{}).type)==="network"?"من صندوق شبكة":"من صندوق كاش"}</span>
      <p class="sub" style="margin:6px 0;">${r.purpose? "الغرض: "+r.purpose : "بدون غرض محدد"} — بتاريخ ${r.createdAt}</p>
      <div class="actions-row" style="margin-top:0;">
        <button class="btn btn-gold btn-sm" onclick="acceptTransferRequest('${r.id}')">استلمت المبلغ</button>
        <button class="btn btn-danger btn-sm" onclick="rejectTransferRequest('${r.id}')">رفض</button>
      </div>
    </div>`).join("") : `<p class="sub">ما فيه طلبات معلّقة.</p>`;

  // transfer history (sent or received by me)
  const history = state.transferRequests.filter(r=>r.fromOwner===currentUser.username || r.toOwner===currentUser.username)
    .slice().sort((a,b)=> (b.createdAt||"").localeCompare(a.createdAt||""));
  $("transferHistoryList").innerHTML = history.length ? history.map(r=>{
    const statusLabel = r.status==="pending"?"بانتظار الرد":(r.status==="accepted"?"تم الاستلام":"مرفوض");
    const statusColor = r.status==="pending"?"var(--gold)":(r.status==="accepted"?"var(--profit)":"var(--loss)");
    return `<div class="garment-card"><span class="tag">${r.fromOwner} ← ${r.toOwner} — ${r.amount.toFixed(0)} ﷼</span>
      <p class="sub" style="margin:6px 0;">${r.purpose||"—"} — ${r.createdAt}${r.voucherNumber?` — سند رقم ${r.voucherNumber}`:""}</p>
      <span class="badge" style="background:transparent;border:1px solid ${statusColor};color:${statusColor};">${statusLabel}</span>
    </div>`;
  }).join("") : `<p class="sub">ما فيه تحويلات بعد.</p>`;

  // advisory balances
  const {totals:adv, det} = computeAdvisory();
  const advDetails = key=>{
    const d = det[key];
    const rows = [...d.cr.map(x=>({...x, sign:1})), ...d.db.map(x=>({c:x.amount, date:x.date, label:x.label, sign:-1}))]
      .sort((x,y)=> (y.date||"").localeCompare(x.date||"")).slice(0,80)
      .map(x=>`<tr><td>${esc(x.label)}</td><td>${esc(x.date||"—")}</td><td style="color:${x.sign>0?"var(--profit)":"var(--loss)"};">${x.sign>0?"+":"−"}${fmtSar(x.c)}</td></tr>`).join("");
    return `<details style="margin-top:6px;text-align:right;"><summary class="sub" style="cursor:pointer;">من وين جا الرصيد؟</summary>
      <p class="sub" style="margin:6px 0;">استُحق ${fmtSar(d.crTotal)} ﷼ (${d.cr.length}) − انصرف ${fmtSar(d.dbTotal)} ﷼ (${d.db.length})</p>
      ${rows?`<div class="table-wrap"><table style="font-size:12px;"><tbody>${rows}</tbody></table></div>`:""}</details>`;
  };
  $("advisoryBalancesGrid").innerHTML = `
    <div class="report-card"><div class="st">رصيد الأقمشة</div><div class="amt">${adv.fabric.toFixed(0)} ﷼</div><div class="sub" style="font-size:11px;">قماش الثياب المقصوصة − مشتريات القماش</div>${advDetails("fabric")}</div>
    <div class="report-card"><div class="st">رصيد الحشوات</div><div class="amt">${adv.padding.toFixed(0)} ﷼</div><div class="sub" style="font-size:11px;">${fmtSar(state.settings.padding||0)} ﷼ لكل ثوب انقص</div>${advDetails("padding")}</div>
    <div class="report-card"><div class="st">رصيد أجور الخياطين</div><div class="amt">${adv.wages.toFixed(0)} ﷼</div><div class="sub" style="font-size:11px;">أجرة كل ثوب خلص تفصيله − المدفوع للخياطين</div>${advDetails("wages")}</div>
    <div class="report-card"><div class="st">رصيد التطريز</div><div class="amt">${adv.embroidery.toFixed(0)} ﷼</div><div class="sub" style="font-size:11px;">${fmtSar(state.settings.embroideryWage||0)} ﷼ لكل ثوب مطرّز خلص تفصيله</div>${advDetails("embroidery")}</div>`;

  // expense form selects
  const curExpCat = $("expCategory").value, curExpBox = $("expSourceBox").value;
  $("expCategory").innerHTML = state.expenseCategories.map(c=>`<option value="${c.id}" ${c.id===curExpCat?"selected":""}>${c.label}</option>`).join("");
  $("expSourceBox").innerHTML = myBoxes.map(b=>`<option value="${b.id}" ${b.id===curExpBox?"selected":""}>${b.name} (${typeLabel(b.type)}) — ${boxTotal(b).toFixed(0)} ﷼</option>`).join("");
  updateExpSubItemOptions();

  // expenses log
  const expTbody = $("expensesBody");
  const visibleExpenses = state.expenses.slice().reverse();
  // one line per expense (number, category, amount, arrow); the rest and the delete button open under it
  expTbody.innerHTML = visibleExpenses.length ? visibleExpenses.map(e=>{
    const cat = state.expenseCategories.find(c=>c.id===e.categoryId);
    const box = findCashBox(e.sourceBoxId);
    const paidTo = esc([e.paidTo, e.storeName].filter(Boolean).join(" — ")||"—");
    const del = canDeleteExpense(e) ? `<button class="icon-btn" title="حذف المصروف (مسجّل بالخطأ)" aria-label="حذف المصروف" onclick="deleteExpense('${e.id}')"><i data-lucide="trash-2"></i></button>` : "";
    return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td>${e.voucherNo?`صرف ${e.voucherNo}`:"—"}</td><td class="debt-desk">${e.date}</td><td>${cat?esc(cat.label):"—"}</td><td class="debt-desk">${esc(e.subItemLabel||"—")}</td><td class="amt-cell">${e.amount.toFixed(0)} ﷼</td><td class="debt-desk">${paidTo}</td><td class="debt-desk">${esc(e.notes||"—")}</td><td class="debt-desk">${box?esc(box.name):"—"}</td><td class="debt-arrow">›</td></tr>`
      + `<tr class="debt-detail" style="display:none;"><td colspan="9"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`التاريخ: ${e.date}`, `البند: ${esc(e.subItemLabel||"—")}`, `دفع لمن: ${paidTo}`, `البيان: ${esc(e.notes||"—")}`, `مصدر الدفع: ${box?esc(box.name):"—"}`])}</div><div style="display:flex;gap:6px;flex-wrap:wrap;">${del}</div></td></tr>`;
  }).join("") : `<tr><td colspan="9">${emptyStateHtml("receipt","ما فيه مصروفات مسجّلة بعد.")}</td></tr>`;
  // deleted expenses: the manager and the accountant see all of them, anyone else the ones they deleted
  const delEl = $("deletedExpensesView");
  if(delEl){
    const seeAll = currentUser.role==="مدير" || currentUser.role==="محاسب";
    const dels = (state.deletedExpensesLog||[]).filter(d=> seeAll || d.deletedBy===currentUser.username).slice().reverse();
    delEl.innerHTML = dels.length ? `<div class="table-wrap"><table class="exp-table del-table"><thead><tr><th>رقم السند</th><th class="debt-desk">تاريخ المصروف</th><th>التصنيف</th><th>المبلغ</th><th class="debt-desk">دفع لمن</th><th class="debt-desk">سجّله</th><th class="debt-desk">حذفه</th><th class="debt-desk">وقت الحذف</th><th class="debt-desk">السبب</th><th></th></tr></thead><tbody>${
      dels.map(d=>{ const cat = state.expenseCategories.find(c=>c.id===d.categoryId); const box = findCashBox(d.sourceBoxId);
        const when = d.deletedAt ? new Date(d.deletedAt).toLocaleString("ar-SA-u-ca-gregory-nu-latn",{timeZone:"Asia/Riyadh",dateStyle:"short",timeStyle:"short"}) : "—";
        const refund = box ? `رجع لـ${esc(box.name)}` : "";
        return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td>${d.voucherNo?`صرف ${d.voucherNo}`:"—"}</td><td class="debt-desk">${esc(d.date||"—")}</td><td>${cat?esc(cat.label):"—"}${d.subItemLabel?` / ${esc(d.subItemLabel)}`:""}</td><td class="amt-cell">${fmtSar(d.amount||0)} ﷼</td><td class="debt-desk">${esc(d.paidTo||"—")}</td><td class="debt-desk">${esc(d.recordedBy||"—")}</td><td class="debt-desk">${esc(d.deletedBy||"—")}</td><td class="debt-desk" style="white-space:nowrap;">${when}</td><td class="debt-desk">${esc(d.deleteReason||"—")}</td><td class="debt-arrow">›</td></tr>`
          + `<tr class="debt-detail" style="display:none;"><td colspan="10"><div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`تاريخ المصروف: ${esc(d.date||"—")}`, `دفع لمن: ${esc(d.paidTo||"—")}`, `سجّله: ${esc(d.recordedBy||"—")}`, `حذفه: ${esc(d.deletedBy||"—")}`, `وقت الحذف: ${when}`, `السبب: ${esc(d.deleteReason||"—")}`, refund])}</div></td></tr>`; }).join("")
    }</tbody></table></div>` : `<p class="sub">ما فيه مصروفات محذوفة.</p>`;
  }
  refreshLucideIcons();
}
// an expense entered by mistake: whoever recorded it can delete it — nobody else's, and not once its
// month is closed. The money goes back to the box it was paid from, the voucher number stays spent, and
// the deleted record is kept (with who / when / why) and reaches the manager's mail
function canDeleteExpense(e){
  return !!currentUser && e.recordedBy===currentUser.username && !isMonthClosed((e.date||"").slice(0,7));
}
async function deleteExpense(id){
  const e = state.expenses.find(x=>x.id===id); if(!e) return;
  if(e.recordedBy!==currentUser.username){ showToast("تقدر تحذف المصروف اللي سجلته أنت بس"); return; }
  if(isMonthClosed((e.date||"").slice(0,7))){ showToast("شهر هذا المصروف مقفول — ما يمكن حذفه"); return; }
  const cat = state.expenseCategories.find(c=>c.id===e.categoryId), box = findCashBox(e.sourceBoxId);
  const label = `${fmtSar(e.amount)} ريال${cat?" — "+cat.label:""}${e.subItemLabel?" / "+e.subItemLabel:""}${e.paidTo?" — "+e.paidTo:""}${e.voucherNo?` (سند صرف ${e.voucherNo})`:""}`;
  if(!await showConfirm(`حذف المصروف ${label}؟ المبلغ يرجع لـ${box?box.name:"الصندوق"}.`)) return;
  const reason = (prompt("سبب الحذف (مثلاً: انسجل مرتين، مبلغ غلط):")||"").trim();
  if(!reason){ showToast("لازم تكتب سبب الحذف"); return; }
  const snapshot = JSON.parse(JSON.stringify(state));
  if(box) box.balance += e.amount||0;
  if(cat && cat.advisoryKey) state.advisory[cat.advisoryKey] += e.amount||0;
  state.expenses = state.expenses.filter(x=>x.id!==id);
  if(!state.deletedExpensesLog) state.deletedExpensesLog = [];
  state.deletedExpensesLog.push({...e, deletedBy:currentUser.username, deletedAt:serverNowIso(), deleteReason:reason});
  const seq = nextDecisionNo();
  state.users.filter(u=>u.role==="مدير" && u.username!==currentUser.username).forEach(u=> state.decisions.push({id:newId(), seq, type:"expense_deleted", recipientUsername:u.username, amount:e.amount||0, reason,
    message:`${currentUser.username} حذف مصروف ${label} — السبب: ${reason}`, decidedBy:currentUser.username, date:todayStr()}));
  if(await saveStateWithRollback(snapshot)){
    logAudit("expense_deleted", {amount:e.amount, voucherNo:e.voucherNo||null, category:cat?cat.label:null, date:e.date, reason});
    showToast(`انحذف المصروف ورجع ${fmtSar(e.amount)} ريال للصندوق`);
  }
}
function renderClosedReports(){
  const el=$("archiveList");
  if(state.closingReports.length===0){ el.innerHTML=`<p class="sub">ما فيه أشهر مقفلة بعد.</p>`; return; }
  // one line per closed month (month, invoiced, profit, arrow); the rest and the two print buttons open under the line
  const money = v => `${fmtSar(v||0)} ﷼`;
  const rows = state.closingReports.slice().reverse().map(r=>{
    const sewn = r.sewnCount!==undefined ? r.sewnCount : sewnCountForMonth(r.monthLabel).total;
    const custody = r.pendingCustodyCarried>0.01 ? factStack([`أمانات معلّقة مرحّلة لهذا الشهر: ${money(r.pendingCustodyCarried)}`]) : "";
    return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td><b>${monthDisplay(r.monthLabel)}</b></td><td class="debt-desk">${r.invoiceCount} فاتورة / ${r.garmentCount} ثوب</td><td class="amt-cell">${money(r.invoicedTotal)}</td><td class="debt-desk amt-cell">${money(r.costTotal)}</td><td class="amt-cell">${money(r.profitInvoiced)}</td><td class="debt-desk amt-cell">${money(r.collectedTotal)}</td><td class="debt-desk amt-cell">${money(r.profitCollected)}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="8"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`الفواتير والثياب: ${r.invoiceCount} فاتورة / ${r.garmentCount} ثوب`, `التكلفة: ${money(r.costTotal)}`, `مقبوض فعلياً: ${money(r.collectedTotal)}`, `ربح (مقبوض): ${money(r.profitCollected)}`])}</div><div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`تم تفصيل: ${sewn} ثوب`, `تطريز: ${r.embroCount||0} ثوب — ${money(r.embroRevenue)}`])}</div>${custody?`<div style="font-size:12px;color:var(--gold-soft);margin-bottom:6px;">${custody}</div>`:""}<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;"><button class="btn btn-ghost btn-sm" onclick="printClosingReport('${r.monthLabel}')">طباعة الملخص</button><button class="btn btn-ghost btn-sm" onclick="printClosingDetail('${r.monthLabel}')">التقرير التفصيلي</button></div></td></tr>`;
  }).join("");
  el.innerHTML = `<div class="table-wrap"><table class="arc-table"><thead><tr><th>الشهر</th><th class="debt-desk">الفواتير والثياب</th><th>المفوتر</th><th class="debt-desk">التكلفة</th><th>ربح (مفوتر)</th><th class="debt-desk">المقبوض</th><th class="debt-desk">ربح (مقبوض)</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function printClosingReport(monthLabel){ printHtml(closingSummaryHtml(monthLabel)); }
// the full picture of a closed month: the frozen summary on top, then every invoice, collection,
// sale, expense, payroll line, purchase and return dated in it
function printClosingDetail(monthLabel){
  const m = monthLabel;
  const inM = d=> (d||"").slice(0,7)===m;
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const section = (title, head, rows, foot)=> `<h3 style="margin:14px 0 6px;">${title} (${rows.length})</h3>` + (rows.length
    ? `<table><thead><tr>${head.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot?`<tfoot><tr style="font-weight:700;">${foot}</tr></tfoot>`:""}</table>`
    : `<p style="font-size:11px;margin:2px 0;">لا يوجد</p>`);
  let html = closingSummaryHtml(m);
  // cost breakdown, worked out from the month's records (garment costs are frozen at the close)
  const fin = computeMonthlyFinancials(m);
  html += `<h3 style="margin:14px 0 6px;">تفصيل الإيراد والتكلفة</h3><table><tbody>
    <tr><td>إيراد الشهر</td><td>${sar(fin.revenue)}</td></tr>
    ${fin.repairsCount?`<tr><td>منها صيانة خارجية (${fin.repairsCount})</td><td>${sar(fin.repairsRevenue)}</td></tr>`:""}
    <tr><td>مصاريف عامة</td><td>${sar(fin.generalExpenses)}</td></tr>
    <tr><td>عمولة الشبكة</td><td>${sar(fin.networkFees)}</td></tr>
    <tr><td>خسائر تشغيلية (إتلاف/مرتجعات)</td><td>${sar(fin.operationalLosses)}</td></tr>
    ${fin.giftsCost?`<tr><td>تكلفة الهدايا</td><td>${sar(fin.giftsCost)}</td></tr>`:""}
    <tr><td>ربح مبيعات الجاهز</td><td>${sar(fin.salesProfit)}</td></tr>
    <tr><td>إجمالي التكلفة</td><td>${sar(fin.cost)}</td></tr>
    <tr style="font-weight:700;"><td>صافي الربح</td><td>${sar(fin.profit)}</td></tr>
  </tbody></table>`;
  // invoices issued in the month
  const invs = state.invoices.filter(i=>i.originMonth===m).sort((a,b)=>(a.date||"").localeCompare(b.date||"") || String(a.number).localeCompare(String(b.number),undefined,{numeric:true}));
  let tT=0,tD=0,tP=0,tR=0;
  const invRows = invs.map(inv=>{
    const t=invoiceSaleTotal(inv), d=invoiceDiscountTotal(inv), pd=invoicePaid(inv), rem=Math.max(0, invoiceRemaining(inv));
    tT+=t; tD+=d; tP+=pd; tR+=rem;
    const st = {}; inv.garments.forEach(g=>{ const l=STATUSES.find(s=>s.v===g.status)?.label||g.status; st[l]=(st[l]||0)+1; });
    return `<tr><td>${esc(inv.number)}</td><td>${inv.date||"—"}</td><td>${esc(inv.customerName||"—")}</td><td>${inv.garments.length}</td><td style="font-size:11px;">${Object.entries(st).map(([k,v])=>`${k}: ${v}`).join("، ")}</td><td>${sar(t)}</td><td>${sar(d)}</td><td>${sar(pd)}</td><td>${sar(rem)}</td></tr>`;
  });
  html += section("فواتير التفصيل", ["رقم","التاريخ","المستفيد","الثياب","الحالات","الإجمالي","الخصم","المدفوع","المتبقي"], invRows,
    `<td colspan="5">الإجمالي</td><td>${sar(tT)}</td><td>${sar(tD)}</td><td>${sar(tP)}</td><td>${sar(tR)}</td>`);
  // collections dated in the month, per user
  const coll = {};
  const addC = (u, c, n)=>{ const k=u||"—"; const x = coll[k] || (coll[k]={cash:0, network:0, count:0}); x.cash+=c||0; x.network+=n||0; x.count++; };
  state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=>{ if(inM(p.date) && ((p.cash||0)+(p.network||0))>0) addC(p.recordedBy, p.cash, p.network); }));
  state.salesInvoices.forEach(x=>{ const p=x.payment; if(p && inM(p.date||x.date)) addC(p.recordedBy||x.recordedBy, p.cash, p.network); });
  (state.openingDebtPayments||[]).forEach(p=>{ if(inM(p.date)) addC(p.recordedBy, p.cash, p.network); });
  (state.legacyPayments||[]).forEach(l=>{ if(inM(l.date)) addC(l.recordedBy, legacyCashOf(l), legacyNetworkOf(l)); });
  const cRows = Object.entries(coll).map(([u,x])=>`<tr><td>${esc(u)}</td><td>${x.count}</td><td>${sar(x.cash)}</td><td>${sar(x.network)}</td><td>${sar(x.cash+x.network)}</td></tr>`);
  const cs = Object.values(coll).reduce((a,x)=>({cash:a.cash+x.cash, network:a.network+x.network, count:a.count+x.count}),{cash:0,network:0,count:0});
  html += section("المقبوضات حسب المستخدم", ["المستخدم","عدد الدفعات","كاش","شبكة","الإجمالي"], cRows,
    `<td>الإجمالي</td><td>${cs.count}</td><td>${sar(cs.cash)}</td><td>${sar(cs.network)}</td><td>${sar(cs.cash+cs.network)}</td>`);
  // ready-made sales
  const sales = state.salesInvoices.filter(x=>inM(x.date));
  html += section("فواتير المبيعات (الجاهز)", ["رقم","التاريخ","المستفيد","الأصناف","الصافي"],
    sales.map(x=>`<tr><td>${esc(x.number)}</td><td>${x.date}</td><td>${esc(x.customerName||"—")}</td><td>${x.items.length}</td><td>${sar(saleNetTotal(x))}</td></tr>`),
    `<td colspan="4">الإجمالي</td><td>${sar(sales.reduce((a,x)=>a+saleNetTotal(x),0))}</td>`);
  // expenses
  const exps = expenseReportEntries(true).filter(e=>inM(e.date)).sort((a,b)=>(a.date||"").localeCompare(b.date||""));
  html += section("المصروفات", ["التاريخ","سند","التصنيف","البند","المستفيد","المبلغ"],
    exps.map(e=>`<tr><td>${e.date}</td><td>${e.no||"—"}</td><td>${esc(e.cat)}</td><td>${esc(e.sub)}</td><td>${esc(e.party||"—")}</td><td>${sar(e.amount)}</td></tr>`),
    `<td colspan="5">الإجمالي</td><td>${sar(exps.reduce((a,e)=>a+e.amount,0))}</td>`);
  // payroll
  const typeLbl = {entitlement:"استحقاق", payment:"صرف راتب", advance:"سلفة"};
  const pay = state.payrollLedger.filter(e=> e.type==="entitlement" ? e.monthLabel===m : inM(e.date) && typeLbl[e.type]);
  html += section("الرواتب والسلف", ["التاريخ","الموظف","النوع","المبلغ","ملاحظة"],
    pay.map(e=>`<tr><td>${e.date||"—"}</td><td>${esc(e.username)}</td><td>${typeLbl[e.type]||e.type}</td><td>${sar(e.amount)}</td><td style="font-size:11px;">${esc(e.note||"")}</td></tr>`));
  // tailors: thobes sewn vs wages counted
  const recon = wageReconciliationRows(m);
  if(recon.length) html += section("مطابقة الثياب مع أجور الخياطين", ["الخياط","سجّل «تم التفصيل»","انحسبت له أجرة","الأجرة المتوقعة","الاستحقاق المسجّل","النتيجة"],
    recon.map(r=>`<tr><td>${esc(r.u.username)}</td><td>${r.scanned}</td><td>${r.counted}</td><td>${sar(r.expected)}</td><td>${sar(r.wage)}</td><td>${r.ok?"✓ متطابق":"✗ فيه فرق"}${r.reasons.length?`<br><span style="font-size:10.5px;">${r.reasons.map(esc).join(" — ")}</span>`:""}</td></tr>`));
  // purchases
  const purch = state.purchases.filter(x=>inM(x.date));
  html += section("المشتريات", ["التاريخ","رقم","الصنف","الكمية","الإجمالي","الدفع"],
    purch.map(x=>{ const c=findItemCard(x.itemCardId); const sp=state.suppliers.find(z=>z.id===x.supplierId); return `<tr><td>${x.date}</td><td>${esc(x.invoiceNo||"—")}</td><td>${esc(c?c.name:"—")}${sp?`<br><span style="font-size:10.5px;">${esc(sp.name)}</span>`:""}</td><td>${x.quantity}</td><td>${sar(x.total)}</td><td>${x.payStatus==="paid"?"مدفوع":"آجل"}</td></tr>`; }),
    `<td colspan="4">الإجمالي</td><td>${sar(purch.reduce((a,x)=>a+(x.total||0),0))}</td><td></td>`);
  // returns
  const rets = state.invoiceReturns.filter(r=>inM(r.date)).map(r=>`<tr><td>${r.date}</td><td>تفصيل — فاتورة ${esc(r.invoiceNumber)}</td><td>${esc(r.reason||"—")}</td><td>${sar(r.refundAmount)}</td></tr>`)
    .concat((state.salesReturns||[]).filter(r=>inM(r.date)).map(r=>`<tr><td>${r.date}</td><td>مبيعات — فاتورة ${esc(r.saleInvoiceNumber)}</td><td>${esc(r.reason||"—")}</td><td>${sar(r.refundAmount)}</td></tr>`));
  html += section("المرتجعات", ["التاريخ","الفاتورة","السبب","المسترد"], rets);
  printHtml(html);
}
function closingSummaryHtml(monthLabel){
  const r = state.closingReports.find(x=>x.monthLabel===monthLabel); if(!r) return "";
  const row = (k,v)=> `<tr><td>${k}</td><td>${v}</td></tr>`;
  const sar = n=> `${fmtSar(n||0)} ﷼`;
  const closedAt = r.closedAt ? new Date(r.closedAt).toLocaleString("ar-SA-u-ca-gregory-nu-latn",{timeZone:"Asia/Riyadh", dateStyle:"short", timeStyle:"short"}) : "—";
  return (`<h2>تقرير إقفال شهر ${monthDisplay(r.monthLabel)}</h2><p style="font-size:12px;">${state.settings.shopName?esc(state.settings.shopName)+" — ":""}تاريخ الإقفال: ${closedAt}</p>
    <table><tbody>
      ${row("عدد الفواتير", r.invoiceCount||0)}${row("عدد الثياب", r.garmentCount||0)}
      ${row("ثياب تم تفصيلها بالشهر", (()=>{ const t = sewnCountText(r.monthLabel); return `${r.sewnCount!==undefined?r.sewnCount:t.total} ثوب${t.detail?` (${esc(t.detail)})`:""}`; })())}
      ${row("المفوتر", sar(r.invoicedTotal))}${row("التكلفة", sar(r.costTotal))}${row("الربح (مفوتر)", sar(r.profitInvoiced))}
      ${row("المقبوض فعلياً", sar(r.collectedTotal))}${row("الربح (مقبوض)", sar(r.profitCollected))}
      ${(r.profitReasons||[]).length ? row("أسباب نقص الربح", (r.profitReasons||[]).map(x=>esc(x)).join(" — ")) : ""}
      ${row("التطريز", `${r.embroCount||0} ثوب — ${sar(r.embroRevenue)}`)}
      ${r.readyCount!==undefined?row("ثياب جاهزة ما انسلّمت وقت الإقفال", r.readyCount):""}${r.overdueCount!==undefined?row("ثياب متأخرة وقت الإقفال", r.overdueCount):""}
      ${r.pendingCustodyCarried>0.01?row("أمانات معلّقة مرحّلة", sar(r.pendingCustodyCarried)):""}
    </tbody></table>`);
}

// ---------------- growth report ----------------
function monthParts(label){ const [y,m]=label.split("-").map(Number); return {y,m}; }
function prevMonthLabel(label){ let {y,m}=monthParts(label); m--; if(m<1){m=12;y--;} return y+"-"+String(m).padStart(2,"0"); }
function sameMonthLastYear(label){ const {y,m}=monthParts(label); return (y-1)+"-"+String(m).padStart(2,"0"); }
function quarterLabelOf(label){ const {y,m}=monthParts(label); return y+"-Q"+Math.ceil(m/3); }
function prevQuarterLabel(qLabel){ let [y,q]=qLabel.split("-Q").map(Number); q--; if(q<1){q=4;y--;} return y+"-Q"+q; }
function sameQuarterLastYear(qLabel){ let [y,q]=qLabel.split("-Q").map(Number); return (y-1)+"-Q"+q; }
function quarterDisplay(qLabel){ const [y,q]=qLabel.split("-Q"); return `الربع ${q} — ${y}`; }
function pctGrowth(cur,prev){ if(prev===undefined||prev===null) return null; if(prev<=0) return null; return ((cur-prev)/prev)*100; } // no % from a zero or negative base
// one line of comparisons; a comparison without data is left out entirely
function growthLine(label, items){ const shown = items.filter(([,v])=>v!==null && v!==undefined); return shown.length ? `<br><span class="sub">${label} — ${shown.map(([k,v])=>`${k}: ${fmtGrowth(v)}`).join(" · ")}</span>` : ""; }
function fmtGrowth(v){ if(v===null||v===undefined) return ""; const sign=v>=0?"+":""; const cls=v>0?"var(--profit)":(v<0?"var(--loss)":"var(--muted)"); return `<span style="color:${cls};font-weight:700;">${sign}${v.toFixed(1)}%</span>`; }
// half-year and year totals built only from the frozen monthly closing reports — one closing
// report per month, so a month can never be counted twice or left out; incomplete periods say so
function periodRollups(reports){
  const acc = {};
  const addTo = (key, label, size, r)=>{
    const a = acc[key] || (acc[key] = {key, label, size, months:0, revenue:0, cost:0, profit:0, collected:0, garments:0, invoices:0});
    a.months++; a.revenue += r.invoicedTotal||0; a.cost += r.costTotal||0; a.profit += r.profitInvoiced||0;
    a.collected += r.collectedTotal||0; a.garments += r.garmentCount||0; a.invoices += r.invoiceCount||0;
  };
  reports.forEach(r=>{
    const {y,m} = monthParts(r.monthLabel);
    const h = m<=6 ? 1 : 2;
    addTo(`${y}-H${h}`, `${h===1?"النصف الأول":"النصف الثاني"} ${y}`, 6, r);
    addTo(`${y}`, `سنة ${y}`, 12, r);
  });
  return Object.values(acc).sort((a,b)=>b.key.localeCompare(a.key));
}
function renderPeriodRollups(reports){
  const el = $("periodRollupsView");
  if(!el) return;
  const rows = periodRollups(reports);
  if(!rows.length){ el.innerHTML = `<p class="sub">ما فيه أشهر مقفلة بعد.</p>`; return; }
  el.innerHTML = `<div class="table-wrap"><table class="rollup-table"><thead><tr><th>الفترة</th><th>الأشهر المقفلة</th><th>الإيرادات المحققة</th><th>التكاليف</th><th>صافي الربح</th><th>المقبوض فعلياً</th><th>فواتير / ثياب</th></tr></thead><tbody>${
    rows.map(p=>`<tr><td><b>${p.label}</b></td><td>${p.months} من ${p.size}${p.months<p.size?` <span style="color:var(--gold-soft);">(ناقصة)</span>`:""}</td><td>${p.revenue.toFixed(0)} ﷼</td><td>${p.cost.toFixed(0)} ﷼</td><td style="color:${p.profit>=0?"var(--profit)":"var(--loss)"};font-weight:700;">${p.profit.toFixed(0)} ﷼</td><td>${p.collected.toFixed(0)} ﷼</td><td>${p.invoices} / ${p.garments}</td></tr>`).join("")
  }</tbody></table></div>`;
}
// daily sales of one month laid out weekday × week of the month, so each Saturday (say) sits next to the
// month's other Saturdays: week 1 = days 1-7, week 2 = 8-14 … week 5 = 29-31. Works on live data, open months included.
// a small bar chart drawn as inline SVG (no library, works offline): groups along the x axis laid out right
// to left like the page, one bar per series in each group, negative values below the zero line, an optional
// coloured note above each group (a growth %) and a second label line under it; hovering a bar shows its value
const CHART_COLORS = ["#2f6fb0","#b8863a","#1f9d5c","#c23b3b","#7a4fb0"];
function svgBarChart({labels, sub, series, above, fmt}){
  fmt = fmt || (v=> fmtSar(v));
  const n = labels.length; if(!n) return `<p class="sub">ما فيه بيانات للرسم بعد.</p>`;
  const k = series.length;
  const all = series.flatMap(x=>x.values).filter(v=>typeof v==="number");
  const max = Math.max(0, ...all), min = Math.min(0, ...all), span = (max-min) || 1;
  const W = (window.innerWidth||800) < 600 ? 360 : 640, left = 56, right = 6, top = 34, plotH = 170, negPad = min<0 ? 14 : 0, bottom = (sub ? 44 : 30) + negPad;
  const H = top + plotH + bottom, slot = (W-left-right)/n;
  const barW = Math.min(k>1 ? 22 : 46, (slot-12)/k);
  const y = v=> top + (max - v)/span*plotH, zero = y(0);
  const cxOf = i=> W - right - slot*(i+0.5); // right to left, like the page
  // value axis: five numbers from the lowest to the highest value, with light gridlines
  let svg = [0,1,2,3,4].map(i=>{ const tv = min + span*i/4, yy = y(tv); return `<line x1="${left}" x2="${W-right}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="var(--border)" stroke-width="0.6" stroke-dasharray="2 3"/><text x="${left-6}" y="${(yy+3).toFixed(1)}" font-size="9.5" text-anchor="end" fill="var(--muted)">${esc(fmt(Math.round(tv)))}</text>`; }).join("");
  svg += `<line x1="${left}" x2="${W-right}" y1="${zero}" y2="${zero}" stroke="var(--border)" stroke-width="1.5"/>`;
  labels.forEach((lab, i)=>{
    const cx = cxOf(i), x0 = cx - k*barW/2;
    series.forEach((s, j)=>{
      const v = s.values[i]; if(typeof v!=="number") return;
      const x = x0 + (k-1-j)*barW, yy = Math.min(y(v), zero), h = Math.max(1, Math.abs(y(v)-zero));
      svg += `<rect x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${(barW-2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${v<0?"var(--loss)":(s.color||CHART_COLORS[j%CHART_COLORS.length])}"><title>${esc(lab)}${k>1?" — "+esc(s.name):""}: ${esc(fmt(v))}</title></rect>`;
      if(k===1 || barW>=20) svg += `<text x="${(x+(barW-2)/2).toFixed(1)}" y="${(v<0 ? yy+h+11 : yy-3).toFixed(1)}" font-size="${k>1?8.5:10}" text-anchor="middle" fill="var(--muted)">${esc(fmt(v))}</text>`;
    });
    if(above && above[i]) svg += `<text x="${cx.toFixed(1)}" y="${top-18}" font-size="11" font-weight="700" text-anchor="middle" fill="${above[i].color||"var(--muted)"}">${esc(above[i].text)}</text>`;
    svg += `<text x="${cx.toFixed(1)}" y="${top+plotH+negPad+15}" font-size="11" text-anchor="middle" fill="currentColor">${esc(lab)}</text>`;
    if(sub && sub[i]) svg += `<text x="${cx.toFixed(1)}" y="${top+plotH+negPad+29}" font-size="9.5" text-anchor="middle" fill="var(--muted)">${esc(sub[i])}</text>`;
  });
  const legend = k>1 ? `<div style="display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;margin:4px 0;">${series.map((s,j)=>`<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${s.color||CHART_COLORS[j%CHART_COLORS.length]};margin-inline-end:4px;"></span>${esc(s.name)}</span>`).join("")}</div>` : "";
  return `${legend}<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:760px;height:auto;display:block;direction:ltr;" role="img">${svg}</svg>`;
}
function chartMonthName(label){ return ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"][parseInt(label.slice(5,7),10)-1] || label; }
function chartQuarterName(q){ const m = /Q(\d)/.exec(q||""); return m ? "الربع "+m[1] : quarterDisplay(q); }
// a growth % as a coloured note over a bar
function growthNote(g){ return g===null||g===undefined ? null : {text:(g>=0?"+":"")+g.toFixed(0)+"%", color: g>0?"var(--profit)":(g<0?"var(--loss)":"var(--muted)")}; }
const WEEKDAY_ROWS = [[6,"السبت"],[0,"الأحد"],[1,"الاثنين"],[2,"الثلاثاء"],[3,"الأربعاء"],[4,"الخميس"],[5,"الجمعة"]];
function dailySalesByDate(month, metric){
  const days = {}; // "YYYY-MM-DD" → {amount, thobes}
  const add = (date, amount, thobes)=>{ if(!date || date.slice(0,7)!==month) return; const d = days[date] || (days[date] = {amount:0, thobes:0}); d.amount += amount||0; d.thobes += thobes||0; };
  if(metric==="collected"){
    const paid = p=> (p.cash||0)+(p.network||0);
    state.invoices.forEach(inv=> (inv.payments||[]).forEach(p=> add(p.date, paid(p))));
    (state.salesInvoices||[]).forEach(x=>{ if(x.payment) add(x.payment.date||x.date, paid(x.payment)); });
    (state.openingDebtPayments||[]).forEach(p=> add(p.date, paid(p)));
    (state.repairs||[]).forEach(r=> (r.payments||[]).forEach(p=> add(p.date, paid(p))));
    (state.legacyPayments||[]).forEach(l=> add(l.date, l.amount));
  } else {
    state.invoices.forEach(inv=>{ const live = inv.garments.filter(g=>g.status!=="ملغي"); add(inv.date, invoiceSaleTotal(inv) - invoiceDiscountTotal(inv), live.length); });
    (state.salesInvoices||[]).forEach(x=> add(x.date, saleNetTotal(x)));
  }
  return days;
}
function renderWeekdayGrowth(){
  const mSel = $("weekdayGrowthMonth"), view = $("weekdayGrowthView"); if(!mSel || !view) return;
  const metric = ($("weekdayGrowthMetric")||{}).value || "sales";
  const months = [...new Set([state.settings.currentMonth, ...state.invoices.map(i=>(i.date||"").slice(0,7)), ...(state.salesInvoices||[]).map(x=>(x.date||"").slice(0,7))].filter(m=>/^\d{4}-\d{2}$/.test(m||"")))].sort().reverse();
  const cur = mSel.value;
  mSel.innerHTML = months.map(m=>`<option value="${m}">${monthDisplay(m)}</option>`).join("");
  mSel.value = months.includes(cur) ? cur : (months.includes(state.settings.currentMonth) ? state.settings.currentMonth : months[0]);
  const month = mSel.value; if(!month){ view.innerHTML = `<p class="sub">ما فيه بيانات بعد.</p>`; return; }
  const [y, m] = month.split("-").map(Number), daysInMonth = new Date(y, m, 0).getDate(), weeks = Math.ceil(daysInMonth/7);
  const data = dailySalesByDate(month, metric), today = todayStr();
  // grid[weekday][week] = the date of that weekday falling in that week (or null)
  const grid = {}; WEEKDAY_ROWS.forEach(([wd])=> grid[wd] = Array(weeks).fill(null));
  for(let d=1; d<=daysInMonth; d++){ const wd = new Date(y, m-1, d).getDay(); grid[wd][Math.ceil(d/7)-1] = `${month}-${String(d).padStart(2,"0")}`; }
  const val = date=> date && date<today ? (data[date] || {amount:0, thobes:0}) : null; // today counts once it is over
  const weekDone = w=>{ const last = Math.min(daysInMonth, (w+1)*7); return `${month}-${String(last).padStart(2,"0")}` < today; };
  const weekTotals = Array(weeks).fill(0);
  const rows = WEEKDAY_ROWS.map(([wd, name])=>{
    let prev = null, sum = 0, n = 0;
    const cells = grid[wd].map((date, w)=>{
      const v = val(date);
      if(!date) return `<td class="sub">—</td>`;
      if(!v){ prev = null; return `<td class="sub">${date.slice(8)}<br>لم يأتِ بعد</td>`; }
      sum += v.amount; n++; weekTotals[w] += v.amount;
      const g = prev ? pctGrowth(v.amount, prev.amount) : null;
      const cell = `<td><span class="sub" style="font-size:10.5px;">${date.slice(8)}/${String(m).padStart(2,"0")}</span><br><b>${fmtSar(v.amount)} ﷼</b>${metric==="sales"?`<br><span class="sub">${v.thobes} ثوب</span>`:""}${prev?`<br><span style="font-size:11px;">${fmtGrowth(g).replace("لا توجد بيانات للمقارنة","—")}</span>`:""}</td>`;
      prev = v; return cell;
    }).join("");
    return `<tr><td><b>${name}</b></td>${cells}<td>${n?fmtSar(Math.round(sum/n*100)/100)+" ﷼":"—"}</td></tr>`;
  }).join("");
  const head = `<tr><th>اليوم</th>${Array.from({length:weeks},(_,i)=>`<th>الأسبوع ${["الأول","الثاني","الثالث","الرابع","الخامس"][i]}</th>`).join("")}<th>متوسط اليوم</th></tr>`;
  const foot = `<tr style="font-weight:800;"><td>إجمالي الأسبوع</td>${weekTotals.map((t,i)=>`<td>${fmtSar(t)} ﷼${i && weekDone(i) && weekDone(i-1) ? `<br><span style="font-size:11px;">${fmtGrowth(pctGrowth(t, weekTotals[i-1]))}</span>` : (i && !weekDone(i) ? `<br><span class="sub" style="font-size:11px;">لم يكتمل بعد</span>` : "")}</td>`).join("")}<td>الشهر: ${fmtSar(weekTotals.reduce((a,t)=>a+t,0))} ﷼</td></tr>`;
  view.innerHTML = `<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>`;
  const wkNames = ["الأسبوع الأول","الأسبوع الثاني","الأسبوع الثالث","الأسبوع الرابع","الأسبوع الخامس"];
  const monthHasSales = Object.values(data).some(d=>d.amount>0);
  if($("weekdayGrowthChart")) $("weekdayGrowthChart").innerHTML = !monthHasSales ? `<p class="sub">ما فيه بيانات لهذا الشهر</p>` : svgBarChart({
    labels: WEEKDAY_ROWS.map(([,name])=>name),
    series: Array.from({length:weeks}, (_,w)=>({name:wkNames[w], values: WEEKDAY_ROWS.map(([wd])=>{ const v = val(grid[wd][w]); return v ? Math.round(v.amount*100)/100 : null; })})),
  });
}
function renderGrowthReport(){
  renderWeekdayGrowth();
  const reports = state.closingReports.slice().sort((a,b)=>a.monthLabel.localeCompare(b.monthLabel));
  const monthlyEl = $("monthlyGrowthList"), qEl = $("quarterlyGrowthList");
  const profitMonthlyEl = $("monthlyProfitGrowthList"), profitQEl = $("quarterlyProfitGrowthList");
  const invEl = $("inventoryGrowthCard");
  if(!reports.length){
    monthlyEl.innerHTML=`<p class="sub">ما فيه أشهر مقفلة بعد.</p>`; qEl.innerHTML=`<p class="sub">ما فيه أرباع مكتملة بعد.</p>`;
    profitMonthlyEl.innerHTML=`<p class="sub">ما فيه أشهر مقفلة بعد.</p>`; profitQEl.innerHTML=`<p class="sub">ما فيه أرباع مكتملة بعد.</p>`;
    invEl.innerHTML=`<p class="sub">ما فيه أشهر مقفلة بعد — بطاقة المخزون الراكد تحتاج شهر مقفل واحد على الأقل.</p>`;
    ["monthlyGrowthChart","monthlyProfitGrowthChart","quarterlyGrowthChart","quarterlyProfitGrowthChart"].forEach(id=>{ if($(id)) $(id).innerHTML=""; });
    return;
  }
  const byMonth={}; reports.forEach(r=>byMonth[r.monthLabel]=r);
  renderPeriodRollups(reports);

  // ===== Card 1: work-volume growth (sales + garment count) =====
  monthlyEl.innerHTML = reports.slice().reverse().map(r=>{
    const prev = byMonth[prevMonthLabel(r.monthLabel)];
    const yoy = byMonth[sameMonthLastYear(r.monthLabel)];
    const gSalesM = prev?pctGrowth(r.invoicedTotal, prev.invoicedTotal):null;
    const gGarM = prev?pctGrowth(r.garmentCount, prev.garmentCount):null;
    const gSalesY = yoy?pctGrowth(r.invoicedTotal, yoy.invoicedTotal):null;
    const gGarY = yoy?pctGrowth(r.garmentCount, yoy.garmentCount):null;
    return `<div class="archive-item">
      <b>${monthDisplay(r.monthLabel)}</b> — مبيعات: ${r.invoicedTotal.toFixed(0)} ﷼ · ثياب: ${r.garmentCount}${growthLine("نمو عن الشهر السابق", [["مبيعات", gSalesM], ["ثياب", gGarM]])}${growthLine("نمو عن نفس الشهر بالسنة الماضية", [["مبيعات", gSalesY], ["ثياب", gGarY]])}
    </div>`;
  }).join("");

  const last12 = reports.slice(-12);
  $("monthlyGrowthChart").innerHTML = svgBarChart({
    labels: last12.map(r=>chartMonthName(r.monthLabel)), sub: last12.map(r=>`${r.garmentCount} ثوب`), // 12 months in a row never repeat a month name
    series: [{name:"المبيعات", values: last12.map(r=>Math.round(r.invoicedTotal))}],
    above: last12.map(r=>{ const pv = byMonth[prevMonthLabel(r.monthLabel)]; return pv ? growthNote(pctGrowth(r.invoicedTotal, pv.invoicedTotal)) : null; }),
  });
  $("monthlyProfitGrowthChart").innerHTML = svgBarChart({
    labels: last12.map(r=>chartMonthName(r.monthLabel)),
    series: [{name:"صافي المحل", color:"var(--profit)", values: last12.map(r=>Math.round(r.profitInvoiced))}],
    above: last12.map(r=>{ const pv = byMonth[prevMonthLabel(r.monthLabel)]; return pv ? growthNote(pctGrowth(r.profitInvoiced, pv.profitInvoiced)) : null; }),
  });
  // ===== Card 2: net-profit growth (same figure as closing report) =====
  profitMonthlyEl.innerHTML = reports.slice().reverse().map(r=>{
    const prev = byMonth[prevMonthLabel(r.monthLabel)];
    const yoy = byMonth[sameMonthLastYear(r.monthLabel)];
    const gProfitM = prev?pctGrowth(r.profitInvoiced, prev.profitInvoiced):null;
    const gProfitY = yoy?pctGrowth(r.profitInvoiced, yoy.profitInvoiced):null;
    return `<div class="archive-item">
      <b>${monthDisplay(r.monthLabel)}</b> — صافي المحل: ${r.profitInvoiced.toFixed(0)} ﷼${growthLine("نمو عن الشهر السابق", [["صافي", gProfitM]])}${growthLine("نمو عن نفس الشهر بالسنة الماضية", [["صافي", gProfitY]])}
    </div>`;
  }).join("");

  // ===== Card 3: stagnant inventory (independent, latest closed month vs previous, frozen snapshots only) =====
  const latest = reports[reports.length-1];
  if(latest.readyCount===undefined){
    invEl.innerHTML = `<div class="garment-card"><span class="tag">المخزون الراكد</span><p class="sub" style="margin-top:8px;">هذي البطاقة تبدأ تُحسب من أول إقفال شهر بعد تفعيل هذي الميزة — الأشهر المقفلة سابقاً ما فيها لقطة محفوظة.</p></div>`;
  } else {
    const prevInv = byMonth[prevMonthLabel(latest.monthLabel)];
    const total = latest.readyCount + latest.overdueCount;
    const prevTotal = prevInv && prevInv.readyCount!==undefined ? prevInv.readyCount + prevInv.overdueCount : null;
    let arrowHtml = `<span class="sub">لا توجد بيانات للمقارنة بالشهر السابق</span>`;
    if(prevTotal!==null){
      const increased = total > prevTotal;
      const decreased = total < prevTotal;
      const diff = total - prevTotal;
      if(increased) arrowHtml = `<span style="color:var(--loss);font-weight:700;">زاد بمقدار ${diff} (إنذار)</span>`;
      else if(decreased) arrowHtml = `<span style="color:var(--profit);font-weight:700;">نقص بمقدار ${Math.abs(diff)} (تحسّن)</span>`;
      else arrowHtml = `<span class="sub">بدون تغيير عن الشهر السابق</span>`;
    }
    invEl.innerHTML = `<div class="garment-card">
      <span class="tag">المخزون الراكد — ${monthDisplay(latest.monthLabel)}</span>
      <p style="font-weight:700;font-size:20px;margin:8px 0;">${total} ثوب ${arrowHtml}</p>
      <p class="sub">جاهز (أقل من 7 أيام): ${latest.readyCount} — متعثر (7 أيام فأكثر): ${latest.overdueCount}</p>
    </div>`;
  }

  // ===== Quarterly rollups =====
  const qMap={};
  reports.forEach(r=>{
    const q=quarterLabelOf(r.monthLabel);
    if(!qMap[q]) qMap[q]={quarter:q, invoicedTotal:0, profitInvoiced:0, garmentCount:0, monthsCount:0};
    qMap[q].invoicedTotal+=r.invoicedTotal; qMap[q].profitInvoiced+=r.profitInvoiced; qMap[q].garmentCount+=r.garmentCount; qMap[q].monthsCount++;
  });
  const quarters = Object.values(qMap).sort((a,b)=>a.quarter.localeCompare(b.quarter));
  const completeQuarters = quarters.filter(q=>q.monthsCount===3);
  if(!completeQuarters.length){
    qEl.innerHTML=`<p class="sub">ما فيه أرباع مكتملة (3 أشهر متتالية مقفلة) بعد.</p>`;
    profitQEl.innerHTML=`<p class="sub">ما فيه أرباع مكتملة (3 أشهر متتالية مقفلة) بعد.</p>`;
    $("quarterlyGrowthChart").innerHTML = $("quarterlyProfitGrowthChart").innerHTML = `<p class="sub">ما فيه أرباع مكتملة (3 أشهر متتالية مقفلة) بعد.</p>`;
    return;
  }
  const qPrev = q=>{ const pq = qMap[prevQuarterLabel(q.quarter)]; return pq && pq.monthsCount===3 ? pq : null; };
  const lastQ = completeQuarters.slice(-8);
  $("quarterlyGrowthChart").innerHTML = svgBarChart({
    labels: lastQ.map(q=>chartQuarterName(q.quarter)), sub: lastQ.map(q=>`${q.quarter.slice(0,4)} · ${q.garmentCount} ثوب`),
    series: [{name:"المبيعات", values: lastQ.map(q=>Math.round(q.invoicedTotal))}],
    above: lastQ.map(q=>{ const pq = qPrev(q); return pq ? growthNote(pctGrowth(q.invoicedTotal, pq.invoicedTotal)) : null; }),
  });
  $("quarterlyProfitGrowthChart").innerHTML = svgBarChart({
    labels: lastQ.map(q=>chartQuarterName(q.quarter)), sub: lastQ.map(q=>q.quarter.slice(0,4)),
    series: [{name:"صافي المحل", color:"var(--profit)", values: lastQ.map(q=>Math.round(q.profitInvoiced))}],
    above: lastQ.map(q=>{ const pq = qPrev(q); return pq ? growthNote(pctGrowth(q.profitInvoiced, pq.profitInvoiced)) : null; }),
  });
  qEl.innerHTML = completeQuarters.slice().reverse().map(q=>{
    const prev = qMap[prevQuarterLabel(q.quarter)];
    const yoy = qMap[sameQuarterLastYear(q.quarter)];
    const gSalesM = (prev&&prev.monthsCount===3)?pctGrowth(q.invoicedTotal, prev.invoicedTotal):null;
    const gGarM = (prev&&prev.monthsCount===3)?pctGrowth(q.garmentCount, prev.garmentCount):null;
    const gSalesY = (yoy&&yoy.monthsCount===3)?pctGrowth(q.invoicedTotal, yoy.invoicedTotal):null;
    const gGarY = (yoy&&yoy.monthsCount===3)?pctGrowth(q.garmentCount, yoy.garmentCount):null;
    return `<div class="archive-item">
      <b>${quarterDisplay(q.quarter)}</b> — مبيعات: ${q.invoicedTotal.toFixed(0)} ﷼ · ثياب: ${q.garmentCount}${growthLine("نمو عن الربع السابق", [["مبيعات", gSalesM], ["ثياب", gGarM]])}${growthLine("نمو عن نفس الربع بالسنة الماضية", [["مبيعات", gSalesY], ["ثياب", gGarY]])}
    </div>`;
  }).join("");
  profitQEl.innerHTML = completeQuarters.slice().reverse().map(q=>{
    const prev = qMap[prevQuarterLabel(q.quarter)];
    const yoy = qMap[sameQuarterLastYear(q.quarter)];
    const gProfitM = (prev&&prev.monthsCount===3)?pctGrowth(q.profitInvoiced, prev.profitInvoiced):null;
    const gProfitY = (yoy&&yoy.monthsCount===3)?pctGrowth(q.profitInvoiced, yoy.profitInvoiced):null;
    return `<div class="archive-item">
      <b>${quarterDisplay(q.quarter)}</b> — صافي المحل: ${q.profitInvoiced.toFixed(0)} ﷼${growthLine("نمو عن الربع السابق", [["صافي", gProfitM]])}${growthLine("نمو عن نفس الربع بالسنة الماضية", [["صافي", gProfitY]])}
    </div>`;
  }).join("");
}

function renderTailorReportSelector(){
  const sel = $("tailorReportSelect");
  if(!sel) return;
  const current = sel.value;
  const tailors = state.users.filter(u=>u.role==="خياط");
  sel.innerHTML = tailors.length ? tailors.map(u=>`<option value="${esc(u.username)}" ${u.username===current?"selected":""}>${esc(u.username)}</option>`).join("") : `<option value="">-- ما فيه خياطين --</option>`;
  const mInp = $("tailorReportMonth"); if(mInp && !mInp.value) mInp.value = todayStr().slice(0,7);
  $("tailorReportView").innerHTML = buildTailorMonthlyReport(sel.value, (mInp && mInp.value) || todayStr().slice(0,7));
  linifyTable($("tailorReportView").querySelector("table"));
  renderAlterationsMonthlyReport();
}
// every thobe that came back for an alteration in a month — who sewed it, why, and who was held
// responsible. Tracking only: alterations carry no deduction.
function renderAlterationsMonthlyReport(){
  const monthInp = $("alterReportMonth"), el = $("alterReportView");
  if(!monthInp || !el) return;
  if(!monthInp.value) monthInp.value = todayStr().slice(0,7);
  const month = monthInp.value;
  const rows = (state.alterations||[]).filter(a=> (a.dateReceived||"").slice(0,7)===month).map(a=>{
    const inv = state.invoices.find(i=>i.id===a.invoiceId);
    const g = inv ? inv.garments[a.garmentIndex] : null;
    return {a, tailor:(g && g.tailor) || "—"};
  }).sort((x,y)=> (y.a.dateReceived||"").localeCompare(x.a.dateReceived||""));
  if(!rows.length){ el.innerHTML = `<p class="sub">ما فيه تعديلات مسجّلة بهالشهر.</p>`; return; }
  const byTailor = {};
  rows.forEach(({a,tailor})=>{
    const t = byTailor[tailor] || (byTailor[tailor] = {count:0, reasons:{}});
    t.count++; t.reasons[a.reason||"—"] = (t.reasons[a.reason||"—"]||0) + 1;
  });
  const reasonTotals = {};
  rows.forEach(({a})=>{ reasonTotals[a.reason||"—"] = (reasonTotals[a.reason||"—"]||0) + 1; });
  const summary = Object.entries(byTailor).sort((x,y)=> y[1].count-x[1].count).map(([t,v])=>
    `<tr><td>${esc(t)}</td><td style="font-weight:700;">${v.count}</td><td>${Object.entries(v.reasons).sort((x,y)=>y[1]-x[1]).map(([r,c])=>`${esc(r)} (${c})`).join("، ")}</td></tr>`).join("");
  el.innerHTML = `<p class="sub" style="margin-bottom:6px;">إجمالي التعديلات: <b>${rows.length}</b> — أكثر الأسباب: ${Object.entries(reasonTotals).sort((x,y)=>y[1]-x[1]).slice(0,3).map(([r,c])=>`${esc(r)} (${c})`).join("، ")}</p>
    <div class="table-wrap"><table><thead><tr><th>الخياط</th><th>عدد التعديلات</th><th>الأسباب</th></tr></thead><tbody>${summary}</tbody></table></div>
    <div class="table-wrap" style="margin-top:10px;"><table><thead><tr><th>التاريخ</th><th>رقم التعديل</th><th>الفاتورة</th><th>الخياط</th><th>السبب</th><th>المتسبب</th><th>الحالة</th></tr></thead><tbody>${
      rows.map(({a,tailor})=>`<tr><td>${a.dateReceived}</td><td>${esc(String(a.alterationNumber||""))}</td><td>${esc(a.invoiceNumber||"")} (ثوب ${a.garmentIndex+1})</td><td>${esc(tailor)}</td><td>${esc(a.reason||"—")}</td><td>${esc(a.responsible||"—")}</td><td>${a.status==="completed"?"تم":"عند الخياط"}</td></tr>`).join("")
    }</tbody></table></div>`;
}
// search: an invoice number, customer mobile or voucher / card slip number must match exactly
// (3 doesn't bring up 13 or 30) and brings up that invoice only; text still finds a tailor or customer name
function searchNorm(v){ return String(v==null?"":v).trim().toLowerCase().replace(/[٠-٩]/g, d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)); }
function searchMobileNorm(v){ return searchNorm(v).replace(/[\s+-]/g,"").replace(/^00966|^966/,"").replace(/^0+/,""); }
// which invoices an exact search points at — invoice number first, then the customer's mobile, then a
// voucher / card slip number (voucher 3 and invoice 3 can both exist: typing 3 means the invoice);
// null when nothing matches exactly, so the text goes to the tailor / customer name instead
function searchExactInvoiceIds(invs, q){
  q = searchNorm(q); if(!q) return null;
  const pick = test=>{ const ids = invs.filter(test).map(i=>i.id); return ids.length ? new Set(ids) : null; };
  const qm = searchMobileNorm(q);
  return pick(inv=> searchNorm(inv.number)===q)
    || (qm.length>=7 ? pick(inv=> inv.customerMobile && searchMobileNorm(inv.customerMobile)===qm) : null)
    || pick(inv=> [...inv.garments.map(g=>g.deliveryReceipt), ...(inv.payments||[]).flatMap(p=>[p.cashReceiptNo, p.networkReceiptNo, p.receipt])].some(x=> x!=null && x!=="" && searchNorm(x)===q));
}
function searchTextMatches(inv, g, q){
  q = searchNorm(q);
  if(!q || /^[0-9\s+-]+$/.test(q)) return false; // a number that matched nothing exactly finds nothing
  return (g.tailor||"").toLowerCase().includes(q) || (inv.customerName||"").toLowerCase().includes(q);
}
function renderSearch(){
  const q=($("searchBox").value||"").trim().toLowerCase();
  const scope=$("searchScope").value;
  // a set period goes by the invoice date; an empty end is open on that side
  const from = ($("searchFrom")||{}).value || "", to = ($("searchTo")||{}).value || "";
  if($("searchRangeWrap")) $("searchRangeWrap").style.display = scope==="range" ? "" : "none";
  const invs = scope==="current" ? state.invoices.filter(i=>i.originMonth===state.settings.currentMonth)
    : scope==="range" ? state.invoices.filter(i=> (!from || (i.date||"")>=from) && (!to || (i.date||"")<=to))
    : state.invoices;
  const statusTotals={}; STATUSES.forEach(st=>statusTotals[st.v]={count:0,amount:0});
  const rows=[]; let embroCount=0, embroRevenue=0;
  // filters: tailor, status, sale price range — the dropdowns are filled from what exists, keeping the pick
  const tSel = $("searchTailor"), sSel = $("searchStatus");
  if(tSel){ const cur = tSel.value; const names = [...new Set([...state.users.filter(u=>u.role==="خياط").map(u=>u.username), ...invs.flatMap(i=>i.garments.map(g=>g.tailor)).filter(Boolean)])];
    tSel.innerHTML = `<option value="">كل الخياطين</option>` + names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join("") + `<option value="__none__">بدون خياط بعد</option>`; tSel.value = cur; }
  if(sSel && sSel.options.length<=1){ sSel.innerHTML = `<option value="">كل الحالات</option>` + STATUSES.map(st=>`<option value="${st.v}">${st.label}</option>`).join(""); }
  const fTailor = tSel ? tSel.value : "", fStatus = sSel ? sSel.value : "";
  const num = id=>{ const v = parseFloat(($(id)||{}).value); return isNaN(v) ? null : v; };
  const fMin = num("searchPriceMin"), fMax = num("searchPriceMax");
  const exactIds = q ? searchExactInvoiceIds(invs, q) : null;
  invs.forEach(inv=> inv.garments.forEach(g=>{
    statusTotals[g.status].count++; statusTotals[g.status].amount += garmentNetSalePrice(g, inv);
    if(g.hasEmbroidery){ embroCount++; embroRevenue += (g.embroideryPrice||0); }
    if(q && !(exactIds ? exactIds.has(inv.id) : searchTextMatches(inv, g, q))) return;
    const price = garmentNetSalePrice(g, inv); // after the invoice's discount
    if(fTailor && (fTailor==="__none__" ? !!g.tailor : g.tailor!==fTailor)) return;
    if(fStatus && g.status!==fStatus) return;
    if(fMin!==null && price < fMin - 0.001) return;
    if(fMax!==null && price > fMax + 0.001) return;
    rows.push({inv,g,price});
  }));
  $("statusReport").innerHTML = STATUSES.map(st=>`<div class="report-card"><div class="st">${st.label}</div>
    <div class="amt">${statusTotals[st.v].amount.toFixed(0)} ﷼</div><div class="cnt">${statusTotals[st.v].count} ثوب</div></div>`).join("");
  $("embroReport").innerHTML = `<div class="report-card"><div class="st">نشاط التطريز</div>
    <div class="amt">${embroRevenue.toFixed(0)} ﷼</div><div class="cnt">${embroCount} ثوب مطرّز</div></div>`;
  const tbody=$("searchResults"); tbody.innerHTML="";
  const foot=$("searchTotals"), avgBody=$("searchAverages");
  if(rows.length===0){ tbody.innerHTML=`<tr><td colspan="8">${emptyStateHtml("search-x","لا نتائج")}</td></tr>`; if(foot) foot.innerHTML=""; if(avgBody) avgBody.innerHTML=""; refreshLucideIcons(); return; }
  // same invoice + tailor + status + price + receipt → one line with its thobe count
  const groups = [];
  rows.forEach(r=>{
    const receipt = deliveryReceiptOf(r.inv, r.g), key = [r.inv.id, r.g.tailor||"", r.g.status, r.price.toFixed(2), receipt].join("|");
    let gr = groups.find(x=>x.key===key);
    if(!gr){ gr = {key, inv:r.inv, g:r.g, price:r.price, receipt, count:0}; groups.push(gr); }
    gr.count++;
  });
  // one line per invoice group (number, status, total, arrow); the tailor, price, count, receipt and the details button open under the line
  tbody.innerHTML = groups.map(gr=>{ const st=STATUSES.find(x=>x.v===gr.g.status);
    return `<tr class="debt-line" onclick="toggleDebtRow(this)"><td>${esc(gr.inv.number)}</td><td class="debt-desk">${esc(gr.g.tailor||"—")}</td><td><span class="badge ${st.cls}">${st.label}</span></td><td class="debt-desk amt-cell">${fmtSar(gr.price)} ﷼</td><td class="debt-desk">${gr.count}</td><td class="amt-cell">${fmtSar(gr.price*gr.count)} ﷼</td><td class="debt-desk">${esc(gr.receipt)}</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail" style="display:none;"><td colspan="8"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);margin-bottom:6px;">${factStack([`الخياط: ${esc(gr.g.tailor||"—")}`, `سعر البيع: ${fmtSar(gr.price)} ﷼`, `عدد الثياب: ${gr.count}`, `رقم إيصال التسليم: ${esc(gr.receipt)}`])}</div><button class="btn btn-ghost btn-sm" title="تفاصيل الفاتورة" aria-label="تفاصيل الفاتورة" onclick="showInvoiceDetails('${gr.inv.id}')"><i data-lucide="file-text"></i> تفاصيل الفاتورة</button></td></tr>`; }).join("");
  const live = rows.filter(r=> r.g.status!=="ملغي" || fStatus==="ملغي");
  const totalAmt = live.reduce((a,r)=>a+r.price,0);
  if(foot) foot.innerHTML = `<tr style="font-weight:800;"><td>الإجمالي${live.length!==rows.length?" (بدون الملغي)":""}</td><td class="debt-desk"></td><td></td><td class="debt-desk"></td><td class="debt-desk">${live.length}</td><td class="amt-cell">${fmtSar(totalAmt)} ﷼</td><td class="debt-desk"></td><td></td></tr>`;
  // average sale price per thobe: all thobes, then by category
  // one line per category (name, average, arrow); the thobe count and the total open under the line on the phone
  const avgRow = (label, list)=>{ const t = list.reduce((a,r)=>a+r.price,0); if(!list.length) return "";
    const bold = label==="كل الثياب" ? ' style="font-weight:800;"' : "";
    const avg = fmtSar(Math.round(t/list.length*100)/100);
    return `<tr class="debt-line line-desk-none"${bold} onclick="toggleDebtRow(this)"><td>${label}</td><td>${list.length}</td><td class="debt-desk amt-cell">${fmtSar(t)} ﷼</td><td class="amt-cell">${avg} ﷼</td><td class="debt-arrow">›</td></tr>
      <tr class="debt-detail line-desk-none" style="display:none;"><td colspan="5"><div class="debt-phone-only" style="font-size:12px;color:var(--muted);">${factStack([`إجمالي البيع: ${fmtSar(t)} ﷼`])}</div></td></tr>`; };
  if(avgBody) avgBody.innerHTML = avgRow("كل الثياب", live)
    + BODY_CATEGORIES.map(c=> avgRow(c, live.filter(r=>(r.g.category||"رجال")===c))).join("")
    + avgRow("أجرة تفصيل (بدون قماش)", live.filter(r=>!r.g.itemCardId))
    + avgRow("بقماش المحل", live.filter(r=>!!r.g.itemCardId));
  refreshLucideIcons();
}

function getCustomers(){
  const map={};
  state.invoices.forEach(inv=>{
    if(!inv.customerMobile) return;
    const mobile=inv.customerMobile.trim();
    const name=inv.customerName||"—";
    const key=mobile+"|"+name;
    if(!map[key]) map[key]={name, mobile, lastDate:inv.date, count:0};
    map[key].count++;
    if(inv.date && (!map[key].lastDate||inv.date>map[key].lastDate)) map[key].lastDate=inv.date;
  });
  return Object.values(map);
}
function isDormant(lastDate){
  if(!lastDate) return true;
  const last=new Date(lastDate), now=serverDate();
  const months=(now.getFullYear()-last.getFullYear())*12+(now.getMonth()-last.getMonth());
  return months>6;
}
function customerHasNoFabricOrder(mobile){
  return state.invoices.some(inv=> inv.customerMobile===mobile && inv.garments.some(g=>!g.itemCardId));
}
// "زبون العروض" — never bought outside a discount code or an offer package, across every invoice they've ever placed
function customerIsPromoOnly(mobile){
  const invs = state.invoices.filter(inv=>inv.customerMobile===mobile);
  if(!invs.length) return false;
  return invs.every(inv=> inv.promoCodeUsed || (inv.appliedOffers&&inv.appliedOffers.length));
}
const CUSTOMER_FILTER_LABELS = {active:"نشط", dormant:"خامل", noFabric:"أجرة تفصيل بدون قماش", promoOnly:"زبون العروض"};
function customerMatchesFilter(c, filter){
  if(filter==="dormant") return isDormant(c.lastDate);
  if(filter==="noFabric") return customerHasNoFabricOrder(c.mobile);
  if(filter==="promoOnly") return customerIsPromoOnly(c.mobile);
  return !isDormant(c.lastDate);
}
