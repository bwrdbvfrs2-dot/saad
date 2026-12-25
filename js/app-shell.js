function ensureUserBoxes(username){
  if(!state.cashBoxes.some(b=>b.owner===username && b.type==="cash" && b.isMain)){
    state.cashBoxes.push({id:"main-"+username+"-cash-"+Date.now(), name:"الصندوق الرئيسي", owner:username, type:"cash", isMain:true, balance:0, openingBalance:0});
  }
  if(!state.cashBoxes.some(b=>b.owner===username && b.type==="network" && b.isMain)){
    state.cashBoxes.push({id:"main-"+username+"-network-"+Date.now(), name:"صندوق الشبكة", owner:username, type:"network", isMain:true, balance:0, openingBalance:0});
  }
}
let typeLibrariesReseeded = false;
let addonSnapshotsBackfilled = false;
function normalizeState(){
  if(!state.customMeasurementFields) state.customMeasurementFields=[];
  if(!state.openingBalanceAdjustments) state.openingBalanceAdjustments=[];
  if(!state.openingBalanceEditRequests) state.openingBalanceEditRequests=[];
  // MEASUREMENT_FIELDS is a shared array read across the app — keep it in sync with admin-added custom fields on every state load
  for(let i=MEASUREMENT_FIELDS.length-1;i>=0;i--){ if(MEASUREMENT_FIELDS[i].custom) MEASUREMENT_FIELDS.splice(i,1); }
  state.customMeasurementFields.forEach(f=> MEASUREMENT_FIELDS.push({...f, custom:true}));
  if(!state.settings.fixedItems) state.settings.fixedItems=[];
  if(!state.settings.embroideryWage) state.settings.embroideryWage=15;
  if(state.settings.allowDiscount===undefined) state.settings.allowDiscount=false;
  if(state.settings.bankFeePercent===undefined) state.settings.bankFeePercent=0.92;
  if(state.settings.waWelcomeEnabled===undefined) state.settings.waWelcomeEnabled=false;
  if(state.settings.waPromoMessage===undefined) state.settings.waPromoMessage="مستفيدنا العزيز، بمناسبة عودتك لنا نقدّم لك عرضاً خاصاً على تفصيل ثوبك القادم! زورونا لمعرفة التفاصيل 🌹";
  if(state.settings.nextVoucherNumber===undefined) state.settings.nextVoucherNumber=1;
  if(!state.closingReports) state.closingReports=[];
  if(!state.legacyItems) state.legacyItems=[];
  state.legacyItems.forEach(x=>{ if(x.deliveredCount===undefined) x.deliveredCount = x.status==="تم التسليم" ? x.count : 0; });
  if(!state.users || state.users.length===0) state.users=[{username:"admin",password:"admin123",role:"مدير"}];
  if(!state.cashBoxes) state.cashBoxes=[];
  // migrate any legacy shop-wide single box/bank model
  state.cashBoxes = state.cashBoxes.filter(b=>b.id!=="main" || b.owner);
  state.cashBoxes.forEach(b=>{ if(b.openingBalance===undefined) b.openingBalance=0; });
  state.users.forEach(u=> ensureUserBoxes(u.username));
  if(!state.advisory) state.advisory={fabric:0, padding:0, wages:0, embroidery:0};
  // thobes already sewn before the wages guideline followed each tailor's own rate
  (state.invoices||[]).forEach(inv=> (inv.garments||[]).forEach(g=>{ if(g.tailor) syncGarmentWageAdvisory(g); }));
  if(!state.expenseCategories) state.expenseCategories=[
    {id:"c1", label:"أجور خياطين", advisoryKey:"wages"},
    {id:"c2", label:"شراء قماش", advisoryKey:"fabric"},
    {id:"c3", label:"شراء حشوات وخيوط", advisoryKey:"padding"},
    {id:"c4", label:"أجور تطريز", advisoryKey:"embroidery"},
  ];
  // unlinked categories for expenses that don't belong to any advisory balance — without these, a
  // maintenance/general expense had nowhere to go except being wrongly charged against a linked category
  if(!state.expenseCategories.some(c=>c.label==="صيانة")) state.expenseCategories.push({id:"c5", label:"صيانة"});
  if(!state.expenseCategories.some(c=>c.label==="مصاريف عامة")) state.expenseCategories.push({id:"c6", label:"مصاريف عامة"});
  // paying the rent / power bill out of a box is an expense, but its cost already reaches the month through
  // the fixed costs in the settings (shared out over the thobes cut) — this category keeps it from counting twice
  if(!state.expenseCategories.some(c=>c.fixedCost)) state.expenseCategories.push({id:"c7", label:"تكاليف ثابتة (إيجار، كهرباء، ماء)", fixedCost:true, subItems:[{id:"c7-rent",label:"إيجار"},{id:"c7-power",label:"كهرباء"},{id:"c7-water",label:"ماء"}]});
  state.expenseCategories.forEach(c=>{ if(!c.subItems) c.subItems=[]; });
  if(!state.expenses) state.expenses=[];
  if(!state.transferRequests) state.transferRequests=[];
  if(!state.itemCards) state.itemCards=[];
  if(!state.suppliers) state.suppliers=[];
  if(!state.purchases) state.purchases=[];
  if(!state.purchaseReturns) state.purchaseReturns=[];
  if(!state.customers) state.customers=[];
  if(!state.salesInvoices) state.salesInvoices=[];
  if(!state.salesReturns) state.salesReturns=[];
  if(!state.boxTransfers) state.boxTransfers=[];
  // records created in the same millisecond used to share an id; find-by-id then always hit the
  // first one, leaving the other stuck for good (a transfer that could never be accepted/rejected).
  // Nothing else references these ids, so a duplicate can safely get a fresh one.
  ["transferRequests","mailRequests"].forEach(k=>{
    const seen = new Set();
    (state[k]||[]).forEach(r=>{ if(seen.has(r.id)) r.id = newId(); seen.add(r.id); });
  });
  if(!state.addonDefs) state.addonDefs=[];
  if(!state.tailorScans) state.tailorScans=[];
  state.invoices.forEach(inv=> inv.garments.forEach(g=>{
    if(!g.addons) g.addons=[];
    // freeze what was actually charged for addons at the moment of invoice save (same principle
    // as g.price/g.embroideryPrice) — without this, garmentAddonsTotal() re-reads live addonDefs/
    // itemCard costs every time it's called, so editing an addon's price or deleting it later
    // silently changes the sale total of every past invoice that used it, even closed ones.
    // invoices saved before this fix never got a snapshot, so back-fill one here using today's
    // prices as the best available freeze point — it stops further drift even if it can't recover
    // the exact historical figure.
    if(g.addonsSaleSnapshot===undefined){
      g.addonsSaleSnapshot = garmentAddonsInfo(g).reduce((sum,a)=> sum+addonUnitPrice(a), 0);
      addonSnapshotsBackfilled = true;
    }
  }));
  if(state.settings.measureUnit===undefined) state.settings.measureUnit="meter";
  if(state.settings.nextSalesInvoiceNumber===undefined) state.settings.nextSalesInvoiceNumber=1;
  if(state.settings.nextPurchaseInvoiceNumber===undefined) state.settings.nextPurchaseInvoiceNumber=1;
  if(!state.settings.cuttingCardImages) state.settings.cuttingCardImages={front:null, back:null};
  if(!state.settings.minDepositType) state.settings.minDepositType="none";
  if(!state.settings.thermalPaperWidth) state.settings.thermalPaperWidth=58;
  if(state.settings.sensitivePin===undefined) state.settings.sensitivePin="";
  if(!state.settings.defaultFabricQty) state.settings.defaultFabricQty = {"رجال":3.25, "ولادي":2.25, "طفل":1.75};
  // consumption per thobe for each fabric width — the shop's defaults so far were all for عرضين
  if(!state.settings.fabricQtyByWidth) state.settings.fabricQtyByWidth = {"عرضين": {...state.settings.defaultFabricQty}, "عرض": {"رجال":5, "ولادي":3.5, "طفل":2.5}};
  if(state.settings.printOriginOnLabel===undefined) state.settings.printOriginOnLabel = true;
  if(state.settings.nextAlterationNumber===undefined) state.settings.nextAlterationNumber = 1;
  if(state.settings.commissionBasis===undefined) state.settings.commissionBasis = "تسليم";
  if(state.settings.pricesIncludeVat===undefined) state.settings.pricesIncludeVat = true;
  if(state.settings.themeMode===undefined) state.settings.themeMode = "dark";
  if(state.settings.fabricQtyBuffer===undefined) state.settings.fabricQtyBuffer = 0.25;
  if(state.settings.minDepositValue===undefined) state.settings.minDepositValue=0;
  if(!state.settings.cuttingCardLabelPositions) state.settings.cuttingCardLabelPositions={};
  if(state.settings.cuttingCardTemplate===undefined) state.settings.cuttingCardTemplate="default";
  if(state.settings.takhaleesIcon===undefined) state.settings.takhaleesIcon="";
  if(state.settings.loyaltyEarnRate===undefined) state.settings.loyaltyEarnRate=10;
  if(state.settings.loyaltyRedeemRate===undefined) state.settings.loyaltyRedeemRate=1;
  if(state.settings.loyaltyMinRedeem===undefined) state.settings.loyaltyMinRedeem=0;
  if(state.settings.loyaltySilverThreshold===undefined) state.settings.loyaltySilverThreshold=5000;
  if(state.settings.loyaltyGoldThreshold===undefined) state.settings.loyaltyGoldThreshold=15000;
  if(state.settings.loyaltySilverMultiplier===undefined) state.settings.loyaltySilverMultiplier=1;
  if(state.settings.loyaltySilverDiscountPercent===undefined) state.settings.loyaltySilverDiscountPercent=0;
  if(state.settings.loyaltyGoldMultiplier===undefined) state.settings.loyaltyGoldMultiplier=1;
  if(state.settings.loyaltyGoldDiscountPercent===undefined) state.settings.loyaltyGoldDiscountPercent=0;
  if(state.settings.einvoiceEnabled===undefined) state.settings.einvoiceEnabled=false;
  if(state.settings.vatNumber===undefined) state.settings.vatNumber="";
  if(state.settings.shopLegalName===undefined) state.settings.shopLegalName="";
  if(state.settings.vatRate===undefined) state.settings.vatRate=15;
  if(state.settings.vatEnabled===undefined) state.settings.vatEnabled=false;
  if(state.settings.shopName===undefined) state.settings.shopName="";
  if(state.settings.shopLogo===undefined) state.settings.shopLogo="";
  if(state.settings.commercialRegistration===undefined) state.settings.commercialRegistration="";
  if(state.settings.municipalLicense===undefined) state.settings.municipalLicense="";
  if(state.settings.shopNumber===undefined) state.settings.shopNumber="";
  if(state.settings.shopAddress===undefined) state.settings.shopAddress="";
  if(state.settings.shopPhone===undefined) state.settings.shopPhone="";
  if(!state.settings.customShopFields) state.settings.customShopFields=[];
  if(state.settings.invoiceFooterText===undefined) state.settings.invoiceFooterText="";
  if(state.settings.invoiceSaveReminderMinutes===undefined) state.settings.invoiceSaveReminderMinutes=3;
  if(state.settings.defaultDeliveryDays===undefined) state.settings.defaultDeliveryDays=3;
  if(state.settings.cuttingOverdueDays===undefined) state.settings.cuttingOverdueDays=3;
  if(state.settings.receiptTerms===undefined) state.settings.receiptTerms="";
  // seed (or re-seed) the type-picker libraries with the built-in defaults — this covers a fresh
  // install, a cloud doc saved before a given library existed, and a library that got stuck at []
  // from an older version of this same fallback. garmentTypes only re-seeds below its full count
  // (6) since a shop may have legitimately trimmed the list down, just not to almost nothing.
  const defLibs = defaultTypeLibraries();
  if(!state.garmentTypes || state.garmentTypes.length < 4){ state.garmentTypes = defLibs.garmentTypes; typeLibrariesReseeded = true; }
  if(!state.collarTypes || !state.collarTypes.length){ state.collarTypes = defLibs.collarTypes; typeLibrariesReseeded = true; }
  if(!state.cufflinkTypes || !state.cufflinkTypes.length){ state.cufflinkTypes = defLibs.cufflinkTypes; typeLibrariesReseeded = true; }
  if(!state.pocketSewTypes || !state.pocketSewTypes.length){ state.pocketSewTypes = defLibs.pocketSewTypes; typeLibrariesReseeded = true; }
  if(!state.fillingTypes || !state.fillingTypes.length){ state.fillingTypes = defLibs.fillingTypes; typeLibrariesReseeded = true; }
  if(!state.jabzourTypes || !state.jabzourTypes.length){ state.jabzourTypes = defLibs.jabzourTypes; typeLibrariesReseeded = true; }
  if(!state.chestPocketTypes || !state.chestPocketTypes.length){ state.chestPocketTypes = defLibs.chestPocketTypes; typeLibrariesReseeded = true; }
  if(!state.modelTypes || !state.modelTypes.length){ state.modelTypes = defLibs.modelTypes; typeLibrariesReseeded = true; }
  state.invoices.forEach(inv=>{
    if(inv.expectedDeliveryDate===undefined) inv.expectedDeliveryDate=null;
    inv.garments.forEach(g=>{
      if(g.measurements===undefined) g.measurements={};
      if(g.urgent===undefined) g.urgent=false;
      if(g.sample===undefined) g.sample=false;
    });
  });
  state.invoices.forEach(inv=>{ if(inv.notes===undefined) inv.notes=""; if(!inv.appliedOffers) inv.appliedOffers=[]; if(!inv.freeGifts) inv.freeGifts=[]; });
  if(!state.fabricOrigins || !state.fabricOrigins.length) state.fabricOrigins=["ياباني","كوري","تايلاندي","صيني"];
  if(!state.offers) state.offers=[];
  if(!state.shiftClosings) state.shiftClosings=[];
  if(!state.invoiceReturns) state.invoiceReturns=[];
  if(!state.deletedInvoicesLog) state.deletedInvoicesLog=[];
  if(!state.vouchers) state.vouchers=[];
  if(state.settings.nextReceiptVoucherNumber===undefined) state.settings.nextReceiptVoucherNumber=1;
  if(state.settings.nextPaymentVoucherNumber===undefined) state.settings.nextPaymentVoucherNumber=1;
  if(!state.quickMenus) state.quickMenus={"مدير":["invoice","distribution","report-daily","balances"],"محاسب":["invoice","distribution","balances"],"كاشير":["invoice","distribution","salesInvoice"]};
  const QUICK_MENU_DEFAULTS = {"مدير":["invoice","distribution","report-daily","balances"],"محاسب":["invoice","distribution","balances"],"كاشير":["invoice","distribution","salesInvoice"]};
  if(!state.settings.quickMenusSeeded){
    ["مدير","محاسب","كاشير"].forEach(r=>{ if(!state.quickMenus[r] || state.quickMenus[r].length===0) state.quickMenus[r]=[...(QUICK_MENU_DEFAULTS[r]||[])]; });
    state.settings.quickMenusSeeded = true;
  } else {
    ["مدير","محاسب","كاشير"].forEach(r=>{ if(!state.quickMenus[r]) state.quickMenus[r]=[]; });
  }
  // migrate stale quick-menu picks left over from the inventory/settings tab splits
  const QUICK_MENU_TAB_REPLACEMENTS = { "inventory":"itemCards", "settings":"settingsShop" };
  Object.keys(state.quickMenus).forEach(r=>{
    state.quickMenus[r] = state.quickMenus[r].map(t=> QUICK_MENU_TAB_REPLACEMENTS[t] || t).filter((t,i,arr)=> arr.indexOf(t)===i);
  });
  state.itemCards.forEach(c=>{
    if(c.minSalePrice===undefined) c.minSalePrice=0;
  if(!c.minPrices) c.minPrices = c.type==="fabric" ? {"رجال": c.minSalePrice||0, "ولادي":0, "طفل":0} : {};
    if(c.type==="fabric" && c.salePrice===undefined) c.salePrice=0;
    if(c.type==="fabric"){
      if(c.origin===undefined) c.origin="";
      if(c.season===undefined) c.season="";
    }
  });
  if(!state.lastInvoiceHash) state.lastInvoiceHash="0".repeat(64);
  state.customers.forEach(c=>{ if(c.loyaltyPoints===undefined) c.loyaltyPoints=0; if(c.vip===undefined) c.vip=false; });
  state.customers.forEach(c=>{ c.individuals.forEach((ind,i)=>{ if(!ind.subCode) ind.subCode = `${c.code}-${i+1}`; }); });
  state.itemCards.forEach(c=>{
    if(c.openingBalance===undefined) c.openingBalance=0;
    if(c.stockQty===undefined) c.stockQty=0;
    if(c.reservedQty===undefined) c.reservedQty=0;
    if(c.currentCost===undefined) c.currentCost=0;
    if(c.active===undefined) c.active=true;
    if(c.type==="fabric"){
      if(!c.prices) c.prices={"رجال":0,"ولادي":0,"طفل":0};
      if(!c.qty) c.qty={"رجال":0,"ولادي":0,"طفل":0};
    }
  });
  state.suppliers.forEach(s=>{ if(s.balance===undefined) s.balance=0; });
  if(!state.payrollLedger) state.payrollLedger=[];
  if(!state.vatPayments) state.vatPayments=[];
  if(!state.legacyPayments) state.legacyPayments=[];
  if(!state.openingDebtPayments) state.openingDebtPayments=[];
  if(!state.mailRequests) state.mailRequests=[];
  if(!state.decisions) state.decisions=[];
  if(!state.seasons) state.seasons=[];
  if(!state.broadcastCampaign) state.broadcastCampaign={sentMobiles:[]};
  if(!state.writtenOffLosses) state.writtenOffLosses=[];
  if(!state.operationalLosses) state.operationalLosses=[];
  if(!state.promoCodes) state.promoCodes=[];
  if(state.settings.nextDecisionNumber===undefined) state.settings.nextDecisionNumber=1;
  if(state.settings.nextMailRequestNumber===undefined) state.settings.nextMailRequestNumber=1;
  if(!state.alterations) state.alterations=[];
  if(!state.repairs) state.repairs=[];
  if(state.alterations.some(a=>a.alterationNumber===undefined)){
    state.alterations.sort((a,b)=>(a.dateReceived||"").localeCompare(b.dateReceived||""));
    let n = 1;
    state.alterations.forEach(a=>{ if(a.alterationNumber===undefined) a.alterationNumber = n; n++; });
    state.settings.nextAlterationNumber = Math.max(state.settings.nextAlterationNumber||1, n);
  }
  if(!state.stockWriteOffs) state.stockWriteOffs=[];
  if(!state.loyaltyLedger) state.loyaltyLedger=[];
  if(state.settings.nextCustomerCode===undefined) state.settings.nextCustomerCode=1;
  if(state.settings.nextItemCode===undefined) state.settings.nextItemCode=1;
  state.customers.filter(c=>c.code===undefined).sort((a,b)=>a.id.localeCompare(b.id)).forEach(c=>{ c.code=nextCustomerCode(); });
  state.itemCards.filter(c=>c.code===undefined).sort((a,b)=>a.id.localeCompare(b.id)).forEach(c=>{ c.code=nextItemCode(); });
  if(!state.alterationReasons) state.alterationReasons=[];
  if(!state.alterationResponsibles || !state.alterationResponsibles.length) state.alterationResponsibles=["الخياط","القصاص","ماخذ المقاسات","الزبون نفسه"];
  if(!state.permissions){
    const allTabs = ["invoice","dashboard","advisoryBalances","sensitiveFinancials","shiftClose","vouchers","production","mail","salesInvoice","invoicesList","distribution","scan","alteration","repairs","debts","customerDebts","legacy","itemCards","suppliers","purchases","purchaseReturns","balances","expenses","payroll","report-broadcastCampaign","report-tailorMonthly","report-fullLog","report-search","report-undelivered","report-garmentInventory","report-noFabricWage","report-salesRanking","report-vatCalc","report-returns","report-customers","report-daily","report-myDaily","report-missingReceipt","report-topExpenses","report-expenseSubItems","report-auditLog","report-shopDebts","growth","archive","settingsShop","settingsFinance","settingsUsers","settingsProducts","settingsMarketing"];
    const allSections = ["fullLog","search","undelivered","garmentInventory","salesRanking","vatCalc","returns","customers","daily","missingReceipt"];
    state.permissions = {
      "مدير": { tabs: [...allTabs], reportSections: [...allSections] },
      "محاسب": { tabs: allTabs.filter(t=>!["settingsShop","settingsFinance","settingsUsers","settingsProducts","settingsMarketing","payroll","sensitiveFinancials"].includes(t)), reportSections: [...allSections] },
      "كاشير": { tabs: ["invoice","salesInvoice","invoicesList","distribution","scan","alteration","repairs","debts","customerDebts","report-search","report-daily","report-customers","shiftClose","mail"], reportSections: [...allSections] },
    };
  }
  // migration: ensure newly-added report sections appear for existing installs
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("fullLog")) p.reportSections.push("fullLog"); });
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("dashboard")) state.permissions["مدير"].tabs.push("dashboard");
  // tabs added in earlier versions, handed to the staff roles once per role — they used to be pushed back
  // on every load, so the manager couldn't take any of them away from a role
  const ONE_TIME_ROLE_TABS = {
    "*": ["shiftClose","vouchers","production","mail","waMail"],
    "محاسب": ["dashboard","report-noFabricWage","report-topExpenses","report-expenseSubItems","expenses","customerDebts"],
    "كاشير": ["customerDebts"],
  };
  Object.entries(state.permissions).forEach(([role,p])=>{
    if(!p.tabs || p.baseTabsGranted) return;
    [...ONE_TIME_ROLE_TABS["*"], ...(ONE_TIME_ROLE_TABS[role]||[])].forEach(t=>{ if(!p.tabs.includes(t)) p.tabs.push(t); });
    p.baseTabsGranted = true;
  });
  if(!state.settings.qcTabGranted){ // one-time: hand the new quality-check tab to every employee role
    Object.values(state.permissions).forEach(p=>{ if(p.tabs && !p.tabs.includes("qc")) p.tabs.push("qc"); });
    state.settings.qcTabGranted = true;
  }
  if(!state.qcLog) state.qcLog=[];
  if(!state.heldInvoices) state.heldInvoices=[];
  // payments from the quick-pay screen used to be saved without an id — an edit request needs one to point
  // at. Derived from the invoice and the payment's place, so it's the same on every device and every load.
  // thobes that went past cutting without a cut date (taken by the tailor straight from "جديد") get the cut
  // recorded once — on the day the tailor finished it — so their fabric leaves the reserve and their costs count
  (state.invoices||[]).forEach(inv=>{
    if((state.closingReports||[]).some(r=>r.monthLabel===inv.originMonth)) return;
    (inv.garments||[]).forEach(g=>{
      if(!g || g.cutDate || !["تفصيل","جاهز","تسليم","معلقة"].includes(g.status)) return;
      if(g.status==="معلقة" && !g.tailorCompletedDate) return;
      if(g.itemCardId && g.stockApplied==="reserved" && typeof consumeFabricForGarment==="function") consumeFabricForGarment(g, g.qtyUsed||0);
      g.cutDate = g.tailorCompletedDate || g.readyDate || g.deliveredDate || inv.date; g.cutAuto = true;
    });
  });
  (state.invoices||[]).forEach(inv=> (inv.payments||[]).forEach((p,i)=>{
    if(!p) return;
    if(!p.id) p.id = `${inv.id}-p${i}`;
    // quick-delivery payments kept the card slip number as receiptNo, where no report looked
    if(p.receiptNo && !p.networkReceiptNo && p.network>0) p.networkReceiptNo = p.receiptNo;
  }));
  if(!state.heldSales) state.heldSales=[];
  // one-time: hand the new external-repairs tab to every employee role. The "done" mark lives on each role
  // itself, not in settings — only a manager's save can change permissions, so a mark in settings saved
  // by a cashier first would have skipped the grant for good.
  Object.values(state.permissions).forEach(p=>{
    if(!p.tabs || p.repairsTabGranted) return;
    if(!p.tabs.includes("repairs")) p.tabs.push("repairs");
    p.repairsTabGranted = true;
  });
  // one-time: every role gets its own daily report (same per-role mark as the repairs grant above)
  Object.values(state.permissions).forEach(p=>{
    if(!p.tabs || p.myDailyTabGranted) return;
    if(!p.tabs.includes("report-myDaily")) p.tabs.push("report-myDaily");
    p.myDailyTabGranted = true;
  });
  // وطني بوت: the manager's alone for now — staff get their handed-off conversations in a later phase
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("bot")) state.permissions["مدير"].tabs.push("bot");
  // the "أجرة تفصيل (بدون قماش)" line (customer brings their own fabric) has its own price card:
  // a default sale price and a minimum price per body category, like a fabric card
  if(!state.settings.tailoringOnly) state.settings.tailoringOnly = {prices:{"رجال":0,"ولادي":0,"طفل":0}, minPrices:{"رجال":0,"ولادي":0,"طفل":0}};
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("sensitiveFinancials")) state.permissions["مدير"].tabs.push("sensitiveFinancials");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("advisoryBalances")) state.permissions["مدير"].tabs.push("advisoryBalances");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("customerDebts")) state.permissions["مدير"].tabs.push("customerDebts");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("expenses")) state.permissions["مدير"].tabs.push("expenses");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("report-topExpenses")) state.permissions["مدير"].tabs.push("report-topExpenses");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("report-auditLog")) state.permissions["مدير"].tabs.push("report-auditLog");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("report-noFabricWage")) state.permissions["مدير"].tabs.push("report-noFabricWage");
  if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes("report-expenseSubItems")) state.permissions["مدير"].tabs.push("report-expenseSubItems");
  // migrate old reportSections sub-permissions into full standalone report tabs
  const REPORT_TAB_KEYS = ["broadcastCampaign","tailorMonthly","fullLog","search","undelivered","garmentInventory","salesRanking","vatCalc","returns","customers","daily","missingReceipt"];
  // one-time per role (the mark lives on the role, like the repairs grant): running it on every load put back
  // every report tab the manager had taken away, since the old section list still listed it
  Object.values(state.permissions).forEach(p=>{
    if(!p.tabs || p.reportTabsMigrated) return;
    p.reportTabsMigrated = true;
    const oldSections = p.reportSections || REPORT_TAB_KEYS; // if no old data, grant all (matches previous default-open behavior)
    REPORT_TAB_KEYS.forEach(key=>{
      const tabName = "report-"+key;
      if(oldSections.includes(key) && !p.tabs.includes(tabName)) p.tabs.push(tabName);
    });
  });
  Object.values(state.permissions).forEach(p=>{
    if(!p.tabs) return;
    const hadOldInventory = p.tabs.includes("inventory");
    p.tabs = p.tabs.filter(t=>t!=="inventory");
    if(hadOldInventory){
      ["itemCards","suppliers","purchases","purchaseReturns"].forEach(t=>{ if(!p.tabs.includes(t)) p.tabs.push(t); });
    }
  });
  Object.values(state.permissions).forEach(p=>{
    if(!p.tabs) return;
    const hadOldSettings = p.tabs.includes("settings");
    p.tabs = p.tabs.filter(t=>t!=="settings");
    if(hadOldSettings){
      SETTINGS_TABS.forEach(t=>{ if(!p.tabs.includes(t)) p.tabs.push(t); });
    }
  });
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("salesRanking")) p.reportSections.push("salesRanking"); });
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("vatCalc")) p.reportSections.push("vatCalc"); });
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("returns")) p.reportSections.push("returns"); });
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("tailorMonthly")) p.reportSections.push("tailorMonthly"); });
  // the new «الدين على المحل» screen: the manager gets it on existing shops too (other roles don't, unless granted)
  if(state.permissions["مدير"] && state.permissions["مدير"].tabs && !state.permissions["مدير"].tabs.includes("report-shopDebts")) state.permissions["مدير"].tabs.push("report-shopDebts");
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("broadcastCampaign")) p.reportSections.push("broadcastCampaign"); });
  Object.values(state.permissions).forEach(p=>{ if(p.reportSections && !p.reportSections.includes("stuckInvoices")) p.reportSections.push("stuckInvoices"); });
  // safety: مدير must always keep settings access to avoid self-lockout
  SETTINGS_TABS.forEach(t=>{
    if(state.permissions["مدير"] && !state.permissions["مدير"].tabs.includes(t)) state.permissions["مدير"].tabs.push(t);
  });
  state.users.forEach(u=>{
    if(u.baseSalary===undefined) u.baseSalary=0;
    if(u.commissionEnabled===undefined) u.commissionEnabled=false;
    if(u.commissionThreshold===undefined) u.commissionThreshold=0;
    if(u.commissionRate===undefined) u.commissionRate=0;
    if(u.discountEnabled===undefined) u.discountEnabled=false;
    if(u.discountType===undefined) u.discountType="amount";
    if(u.discountValue===undefined) u.discountValue=0;
    if(u.dailyCapacity===undefined) u.dailyCapacity=0;
    if(u.wageMen===undefined) u.wageMen=0;
    if(u.wageChild===undefined) u.wageChild=0;
    if(u.wageChildSmall===undefined) u.wageChildSmall=0;
  });
  // every rent line («إيجار …») in the fixed costs has its landlord card (صاحب عقار): older lines get theirs here
  if(typeof ensureRentCard==="function") (state.settings.fixedItems||[]).forEach(item=>ensureRentCard(item));
  assignVoucherNumbers();
}
// every riyal in or out of a box carries a serial: cash taken (an invoice / sales / repair payment, a debt
// settled, an old piece collected, a manual receipt) a سند قبض number, and money paid out (an expense, a
// refund, a supplier / salary / advance payment, a paid purchase, a manual payment voucher) a سند صرف number.
// Run on every load and before every save, so no screen can leave one out; records from before this get
// theirs in date order. Manual receipt vouchers used their own counter — they now share the cash one.
function assignVoucherNumbers(){
  if(!state || !state.settings) return;
  const st = state.settings;
  if((st.nextReceiptVoucherNumber||1) > (st.nextVoucherNumber||1)) st.nextVoucherNumber = st.nextReceiptVoucherNumber;
  st.nextReceiptVoucherNumber = st.nextVoucherNumber||1;
  const ins = [], outs = [];
  const cashIn = (p, date)=>{ if(p && (p.cash||0)>0 && !p.cashReceiptNo) ins.push({date:date||p.date||"", set:n=>{ p.cashReceiptNo = n; }}); };
  const out = (rec, date)=>{ if(rec && !rec.voucherNo) outs.push({date:date||rec.date||"", set:n=>{ rec.voucherNo = n; }}); };
  (state.invoices||[]).forEach(inv=> (inv.payments||[]).forEach(p=> cashIn(p)));
  (state.salesInvoices||[]).forEach(x=> cashIn(x.payment, x.payment && (x.payment.date||x.date)));
  (state.openingDebtPayments||[]).forEach(p=> cashIn(p));
  (state.repairs||[]).forEach(r=>{ (r.payments||[]).forEach(p=> cashIn(p)); (r.refunds||[]).forEach(f=>{ if((f.cash||0)+(f.network||0)>0) out(f); }); });
  (state.legacyPayments||[]).forEach(l=>{ if(legacyCashOf(l)>0 && !l.voucherNo && !l.cashReceiptNo) ins.push({date:l.date||"", set:n=>{ l.voucherNo = n; }}); });
  (state.expenses||[]).forEach(e=> out(e));
  (state.invoiceReturns||[]).forEach(r=>{ if((r.refundAmount||0)>0) out(r); });
  (state.salesReturns||[]).forEach(r=>{ if((r.refundAmount||0)>0) out(r); });
  (state.suppliers||[]).forEach(s=> (s.payments||[]).forEach(sp=> out(sp)));
  (state.payrollLedger||[]).forEach(e=>{ if(e.type==="payment"||e.type==="advance") out(e); });
  // a purchase invoice with several items is paid with one voucher: its first paid item gets the
  // number, the others share it (set right after numbering, below)
  const purchFirstPaid = {};
  (state.purchases||[]).forEach(p=>{ if(p.payStatus!=="paid") return; const k = String(p.invoiceNo);
    if(!purchFirstPaid[k]){ purchFirstPaid[k] = p; out(p); } });
  const byDate = (a,b)=> a.date<b.date ? -1 : a.date>b.date ? 1 : 0; // stable: same-day records keep their order
  ins.sort(byDate).forEach(x=> x.set(nextVoucherNo()));
  outs.sort(byDate).forEach(x=> x.set(nextPaymentVoucherNo()));
  (state.purchases||[]).forEach(p=>{ if(p.payStatus!=="paid") return; const f = purchFirstPaid[String(p.invoiceNo)];
    if(f && f!==p && f.voucherNo && p.voucherNo!==f.voucherNo) p.voucherNo = f.voucherNo; });
  st.nextReceiptVoucherNumber = st.nextVoucherNumber;
}
// Every save writes the WHOLE shop document, so two devices saving around the same moment used to
// be last-writer-wins: the second save silently erased whatever the first one had just added
// (an invoice, a payment, an expense...) even though both screens said "saved". Each save now
// carries a revision number and commits in a transaction only if the server copy is still the
// exact revision this device last loaded; otherwise nothing is written, the latest data is pulled
// in, and the person is told to redo that one step.
let stateSaveConflict = false; // true when the most recent failed save was rejected for this reason
const ownCommittedRevs = new Map(); // base revision -> revision this device's own save moved it to
let saveQueue = Promise.resolve();
// While this device has saves in flight, server snapshots are held back (see the listener below):
// applying one mid-flight replaced `state` with a copy that lacked the still-pending change, and the
// next save — chained onto that pending one — then wrote that older copy over it (a lost update on
// a single device). Local state therefore always = last server copy + every change of our own.
let pendingSaves = 0;
let deferredSnapshot = null;
// while a confirm / password box is open, a newer copy of the data from the server waits: the action
// behind the box holds references into the current data, and swapping it underneath would make the
// confirmed change land on a stale copy and be lost. Applied once the box closes (and its save starts).
let serverUpdateHolds = 0;
function holdServerUpdates(){ serverUpdateHolds++; }
function releaseServerUpdates(){
  // released on the next turn, after the confirmed action has made its change and started its save
  setTimeout(()=>{
    serverUpdateHolds = Math.max(0, serverUpdateHolds-1);
    if(serverUpdateHolds===0 && pendingSaves===0 && deferredSnapshot){ const snap = deferredSnapshot; deferredSnapshot = null; applyServerSnapshot(snap, false); }
  }, 0);
}
let latestOwnRev = 0;
// ---- catalog (type libraries) kept outside shop/state — see CATALOG_COL ----
let catalogKeysCache = null;
function catalogKeys(){ return catalogKeysCache || (catalogKeysCache = Object.keys(defaultTypeLibraries())); }
const catalogSaved = {}; // key -> {json, items}: the version stored in catalog/{key}
let catalogDenied = false; // the rules for catalog/ aren't published yet — keep everything in shop/state
let catalogUnsubscribe = null;
// resolves once the catalog has loaded (or failed to), so the first shop/state snapshot can use it
// a stuck connection: Firestore keeps answering from its empty local cache. Dropping and reopening the
// connection (what a page refresh did) usually gets the server's answer through
let firstLoadReconnects = [];
function scheduleFirstLoadReconnects(){
  if(firstLoadReconnects.length) return;
  firstLoadReconnects = [8000, 20000, 32000].map(ms=> setTimeout(()=>{
    db.disableNetwork().then(()=>db.enableNetwork()).catch(e=>console.error("reconnect failed", e));
  }, ms));
}
function cancelFirstLoadReconnects(){ firstLoadReconnects.forEach(clearTimeout); firstLoadReconnects = []; }
function startListeningToCatalog(){
  return new Promise(resolve=>{
    let first = true;
    if(catalogUnsubscribe){ catalogUnsubscribe(); catalogUnsubscribe = null; } // never two listeners at once
    const giveUp = setTimeout(()=>{ if(first){ first=false; stateLoadFailed=true; resolve(); } }, 45000);
    catalogUnsubscribe = CATALOG_COL.onSnapshot(snap=>{
      // an empty answer from the local cache is not the catalog: opening on it would look like the type
      // libraries were lost and re-seed them over the real ones — wait for the server's answer
      if(first && snap.metadata && snap.metadata.fromCache){ scheduleFirstLoadReconnects(); return; }
      let changedHere = false;
      snap.docs.forEach(d=>{
        const k = d.id, items = d.data().items;
        if(k===SETTINGS_IMAGES_DOC && Array.isArray(items)){
          const json = stableJson(items);
          if(catalogSaved[k] && catalogSaved[k].json===json) return;
          catalogSaved[k] = {json, items};
          if(!first && state && state.settings && pendingSaves===0){ items.forEach(it=> setPath(state.settings, it.path.split("."), it.value)); changedHere = true; }
          return;
        }
        if(isShardDocId(k) && Array.isArray(items)){
          const json = stableJson(items);
          if(shardSaved[k] && shardSaved[k].json===json) return;
          shardSaved[k] = {json, items};
          // another device changed customers/invoices: take its version (not a union, so a removal sticks)
          if(!first && state && pendingSaves===0 && serverUpdateHolds===0){ state = mergeCatalogInto(state, {leftovers:false}); changedHere = true; }
          return;
        }
        if((isArchiveDocId(k) || isNotifArchiveDocId(k)) && Array.isArray(items)){
          const json = stableJson(items);
          if(archiveSaved[k] && archiveSaved[k].json===json) return;
          archiveSaved[k] = {json, items};
          rebuildArchiveIndex();
          if(!first && state && pendingSaves===0){ state = mergeCatalogInto(state); changedHere = true; }
          return;
        }
        if(!catalogKeys().includes(k) || !Array.isArray(items)) return;
        const json = stableJson(items);
        if(catalogSaved[k] && catalogSaved[k].json===json) return;
        catalogSaved[k] = {json, items};
        // another device changed it — take it, unless this device is mid-save
        if(!first && state && pendingSaves===0){ state[k] = JSON.parse(JSON.stringify(items)); changedHere = true; }
      });
      if(changedHere && currentUser) renderAll();
      if(first){ first = false; clearTimeout(giveUp); resolve(); }
    }, err=>{
      console.error("catalog listen error", err);
      if(err && err.code==="permission-denied") catalogDenied = true;
      else if(first){ stateLoadFailed = true; stateLoadError = err && err.code; }
      if(first){ first = false; clearTimeout(giveUp); resolve(); }
    });
  });
}
function stopListeningToCatalog(){ if(catalogUnsubscribe){ catalogUnsubscribe(); catalogUnsubscribe = null; } }
// ---- more of shop/state kept in catalog/ so the one document stays under Firestore's 1 MiB ----
// · catalog/settingsImages: the shop logo, the takhalees icon and the cutting-card photos
// · catalog/archive-YYYY-MM: the finished invoices of a closed month (all delivered or cancelled,
//   nothing left to pay), moved there by the manager. They are merged back into state.invoices on load,
//   so every screen and report sees them as before; only the document they are saved in changes.
const SETTINGS_IMAGES_DOC = "settingsImages";
const SETTINGS_IMAGE_PATHS = [["shopLogo"],["takhaleesIcon"],["cuttingCardImages","front"],["cuttingCardImages","back"]];
const archiveSaved = {};   // docId -> {json, items}: the version stored in catalog/{docId}
let archiveIndex = {};     // invoiceId -> docId, for every archived invoice
let notifArchiveIndex = {}; // notification (state.decisions) id -> docId, for every archived notification
function isArchiveDocId(k){ return /^archive-\d{4}-\d{2}(-\d+)?$/.test(k); }
// ---- shards: the customers and the live (not archived) invoices are kept in their own documents
// instead of shop/state, so no single document comes near Firestore's 1 MiB. Customers spread over 8
// documents (cust-0…cust-7); live invoices over two documents per month (inv-YYYY-MM-0/1) ----
function hashStr(t){ let h = 0; t = String(t||""); for(let i=0;i<t.length;i++){ h = (h*31 + t.charCodeAt(i)) | 0; } return Math.abs(h); }
const SHARD_SPECS = [
  {key:"customers", re:/^cust-\d+$/, docOf: c=> "cust-" + (hashStr(c.id || c.mobile) % 8)},
  {key:"invoices",  re:/^inv-(\d{4}-\d{2}|x)-\d+$/, docOf: i=> archiveIndex[i.id] ? null : "inv-" + (/^\d{4}-\d{2}$/.test(i.originMonth||"") ? i.originMonth : "x") + "-" + (hashStr(i.id) % 2)},
];
const shardSaved = {};      // docId -> {json, items}: the version stored in catalog/{docId}
// after a refused save: the shard documents as they are on the server now
async function refreshShardsFromServer(){
  const ids = Object.keys(shardSaved);
  await Promise.all(ids.map(async d=>{
    try{ const sn = await CATALOG_COL.doc(d).get({source:"server"}); const items = sn.exists ? (sn.data().items||[]) : [];
      shardSaved[d] = {json: stableJson(items), items}; }catch(e){ console.error("shard refresh failed", d, e); }
  }));
}
function shardSpecOf(k){ return SHARD_SPECS.find(sp=> sp.re.test(k)) || null; }
function isShardDocId(k){ return !!shardSpecOf(k); }
function shardDocsOf(spec){ return Object.keys(shardSaved).filter(d=> spec.re.test(d)).sort(); }
// what the payload's items look like split into their documents — every document the spec already has
// is included (one that ends up empty is written empty, so a moved/removed item leaves it)
function shardItemsOf(spec, list){
  const out = {}; shardDocsOf(spec).forEach(d=> out[d] = []);
  (list||[]).forEach(x=>{ const d = spec.docOf(x); if(d){ (out[d] = out[d] || []).push(x); } });
  return out;
}
// old notifications live in their own archive documents (narchive-YYYY-MM), the same way invoices do
function isNotifArchiveDocId(k){ return /^narchive-\d{4}-\d{2}(-\d+)?$/.test(k); }
function getPath(o, path){ return path.reduce((a,k)=> a==null ? undefined : a[k], o); }
function setPath(o, path, v){ let t = o; path.slice(0,-1).forEach(k=>{ if(!t[k] || typeof t[k]!=="object") t[k] = {}; t = t[k]; }); t[path[path.length-1]] = v; }
function settingsImagesOf(settings){ return SETTINGS_IMAGE_PATHS.map(path=>({path:path.join("."), value: getPath(settings||{}, path) || ""})); }
function rebuildArchiveIndex(){
  archiveIndex = {}; notifArchiveIndex = {};
  Object.keys(archiveSaved).forEach(d=>{ const idx = isNotifArchiveDocId(d) ? notifArchiveIndex : archiveIndex; (archiveSaved[d].items||[]).forEach(x=>{ idx[x.id] = d; }); });
}
// the catalog version wins over a copy still sitting inside shop/state (from before the move, or
// written back by a device still running an older version of the app)
const numPart = v=>{ const m = String(v==null?"":v).match(/\d+/); return m ? +m[0] : Infinity; };
function compareInvoicesByAge(a, b){
  return String(a.date||"").localeCompare(String(b.date||"")) || numPart(a.number)-numPart(b.number) || String(a.number).localeCompare(String(b.number));
}
function compareCustomersByCode(a, b){ return numPart(a.code)-numPart(b.code) || String(a.code||"").localeCompare(String(b.code||"")); }
function mergeCatalogInto(data, opts){
  catalogKeys().forEach(k=>{ if(catalogSaved[k]) data[k] = JSON.parse(JSON.stringify(catalogSaved[k].items)); });
  // customers and live invoices from their shard documents. Items still sitting in the main document
  // (written by a device on an older version) are kept too — `leftovers:false` when re-merging the
  // in-memory state after another device changed a shard, so an item it removed doesn't come back
  const withLeftovers = !(opts && opts.leftovers===false);
  if(!(opts && opts.shards===false)) SHARD_SPECS.forEach(spec=>{
    const docs = shardDocsOf(spec); if(!docs.length) return;
    const items = docs.flatMap(d=> JSON.parse(JSON.stringify(shardSaved[d].items||[])));
    const ids = new Set(items.map(x=>x.id));
    let left = withLeftovers ? (data[spec.key]||[]).filter(x=> x && !ids.has(x.id) && !(spec.key==="invoices" && archiveIndex[x.id])) : [];
    if(spec.key==="customers" && left.length){
      // the same customer added again on an older device: fold its names into the stored one
      left = left.filter(c=>{ const twin = items.find(x=> x.mobile && x.mobile===c.mobile); if(!twin) return true;
        (c.individuals||[]).forEach(ind=>{ if(!(twin.individuals||[]).some(t=>t.name===ind.name)) (twin.individuals = twin.individuals||[]).push(ind); }); return false; });
    }
    // shard documents are read one after another, so their items came back grouped by document, not
    // in the order they were made — today's invoices showed up in the middle of «كل الثياب غير المسلّمة».
    // Back in creation order: invoices by date then number, customers by their code
    data[spec.key] = items.concat(left).sort(spec.key==="invoices" ? compareInvoicesByAge : compareCustomersByCode);
  });
  if(catalogSaved[SETTINGS_IMAGES_DOC] && data.settings){
    catalogSaved[SETTINGS_IMAGES_DOC].items.forEach(it=> setPath(data.settings, it.path.split("."), it.value));
  }
  const archived = Object.keys(archiveSaved).filter(isArchiveDocId).sort().flatMap(d=> JSON.parse(JSON.stringify(archiveSaved[d].items||[])));
  const archivedNotifs = Object.keys(archiveSaved).filter(isNotifArchiveDocId).sort().flatMap(d=> JSON.parse(JSON.stringify(archiveSaved[d].items||[])));
  if(archivedNotifs.length && Array.isArray(data.decisions)){
    const ids = new Set(archivedNotifs.map(x=>x.id));
    data.decisions = archivedNotifs.concat(data.decisions.filter(x=> !ids.has(x.id)));
  }
  if(archived.length && Array.isArray(data.invoices)){
    const ids = new Set(archived.map(i=>i.id));
    // archived (older) first, then the live ones — an old copy of an archived invoice (a backup) is dropped
    data.invoices = archived.concat(data.invoices.filter(i=> !ids.has(i.id)));
  }
  return data;
}
// what goes into shop/state itself (the size meter, the daily backup)
function mainDocOf(src){
  const o = {...src};
  if(!catalogDenied){
    catalogKeys().forEach(k=>{ if(catalogSaved[k]) delete o[k]; });
    if(catalogSaved[SETTINGS_IMAGES_DOC] && o.settings){ o.settings = JSON.parse(JSON.stringify(o.settings)); SETTINGS_IMAGE_PATHS.forEach(path=>{ if(getPath(o.settings, path)) setPath(o.settings, path, ""); }); }
    if(Array.isArray(o.invoices)) o.invoices = o.invoices.filter(i=> !archiveIndex[i.id]);
    if(Array.isArray(o.decisions)) o.decisions = o.decisions.filter(x=> !notifArchiveIndex[x.id]);
    // left as an empty list (not removed) so a device on an older version still opens — and shows its update banner
    SHARD_SPECS.forEach(spec=>{ if(shardDocsOf(spec).length) o[spec.key] = []; });
  }
  return o;
}
// ---- no internet: a banner on top, and a save fails at once with a clear message instead of hanging on
// a transaction that can't reach the server (the screen keeps what was typed; drafts keep the invoices) ----
function isOffline(){ return typeof navigator!=="undefined" && navigator.onLine===false; }
function updateOfflineBanner(){
  const b = document.getElementById("offlineBanner"); if(!b) return;
  b.style.display = isOffline() ? "" : "none";
  document.body.style.paddingTop = isOffline() ? (b.offsetHeight||36)+"px" : "";
}
if(typeof window!=="undefined"){
  window.addEventListener("offline", ()=>{ updateOfflineBanner(); });
  window.addEventListener("online", ()=>{ updateOfflineBanner(); if(typeof showToast==="function") showToast("رجع الاتصال بالإنترنت — تقدر تحفظ الحين"); });
  window.addEventListener("load", updateOfflineBanner);
}
const OFFLINE_SAVE_MSG = "ما انحفظ — ما فيه اتصال بالإنترنت. اللي كتبته باقي بالشاشة، احفظ أول ما يرجع النت";
// a save uploads the whole shop document — on a slow connection that's seconds with no sign of life,
// so the top bar says «جاري الحفظ…» while any save is running and «✓ انحفظ» when they're done
let lastSaveOk = true, saveIndicatorTimer = null;
// the floating badge: «جاري الحفظ…» stays up at least a moment (a fast save would flash past unseen),
// then «تم الحفظ ✓» — or «ما انحفظ» in red, which stays longer
let savePillShownAt = 0, savePillTimer = null;
function updateSavePill(){
  const pill = typeof document!=="undefined" && document.getElementById("saveStatusPill"); if(!pill) return;
  clearTimeout(savePillTimer);
  if(pendingSaves>0){
    if(!pill.classList.contains("saving") || !pill.classList.contains("show")) savePillShownAt = Date.now();
    pill.className = "save-pill saving show"; pill.textContent = "جاري الحفظ…"; return;
  }
  const wait = Math.max(0, 600 - (Date.now() - savePillShownAt));
  savePillTimer = setTimeout(()=>{
    if(pendingSaves>0) return;
    pill.className = "save-pill show " + (lastSaveOk ? "ok" : "fail");
    pill.textContent = lastSaveOk ? "✓ تم الحفظ" : "✗ ما انحفظ — حاول مرة ثانية";
    savePillTimer = setTimeout(()=>{ pill.classList.remove("show"); }, lastSaveOk ? 1800 : 6000);
  }, wait);
}
function updateSaveIndicator(){
  updateSavePill();
  const el = typeof document!=="undefined" && document.getElementById("saveIndicator"); if(!el) return;
  clearTimeout(saveIndicatorTimer);
  if(pendingSaves>0){ el.style.display=""; el.style.color="var(--gold-soft)"; el.textContent = "⏳ جاري الحفظ…"; return; }
  if(!lastSaveOk){ el.style.display=""; el.style.color="var(--loss)"; el.textContent = "✗ ما انحفظ"; saveIndicatorTimer = setTimeout(()=>{ el.style.display="none"; }, 6000); return; }
  el.style.display=""; el.style.color="var(--profit)"; el.textContent = "✓ انحفظ";
  saveIndicatorTimer = setTimeout(()=>{ el.style.display="none"; }, 2500);
}
// ---- app version: a change to how the data is stored raises state.settings.minAppVersion; a device still
// running an older copy of the app then can't save (it would write the data the old way) until it reloads ----
const APP_VERSION = 3;
function appOutdated(){ return !!(state && state.settings && (state.settings.minAppVersion||0) > APP_VERSION); }
function updateAppVersionBanner(){
  const b = typeof document!=="undefined" && document.getElementById("updateBanner"); if(!b) return;
  b.style.display = appOutdated() ? "" : "none";
}
function saveState(){
  if(appOutdated()){ updateAppVersionBanner(); if(typeof showToast==="function") showToast("ما انحفظ — فيه تحديث للبرنامج، حدّث الصفحة (F5) وأعد الخطوة"); return Promise.resolve(false); }
  if(!fbAuth.currentUser) return Promise.resolve(false); // signed out — a write would only be refused
  if(isOffline()){ updateOfflineBanner(); if(typeof showToast==="function") showToast(OFFLINE_SAVE_MSG); return Promise.resolve(false); }
  // captured now, so a later in-memory change can't leak into this save; queued so this device's
  // own back-to-back saves never race (and reject) each other
  assignVoucherNumbers();
  if(typeof computeAdvisory==="function") state.advisory = computeAdvisory().totals;
  const payload = JSON.parse(JSON.stringify(state));
  pendingSaves++; updateSaveIndicator();
  const run = saveQueue.then(()=> commitStatePayload(payload)).then(ok=>{ lastSaveOk = ok; return ok; }).finally(()=>{
    pendingSaves--; updateSaveIndicator();
    if(pendingSaves===0 && serverUpdateHolds===0 && deferredSnapshot){ const snap = deferredSnapshot; deferredSnapshot = null; applyServerSnapshot(snap, false); }
  });
  saveQueue = run.catch(()=>{});
  return run;
}
// what a save did, in words, for the write log — e.g. "فاتورة جديدة #12", "تعديل مستفيد C0003". Items are
// matched by their id, and compared with key order ignored (Firestore hands maps back with their keys
// sorted, so a plain JSON comparison saw nearly everything as changed).
function stableJson(v){
  if(Array.isArray(v)) return "["+v.map(stableJson).join(",")+"]";
  if(v && typeof v==="object") return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+stableJson(v[k])).join(",")+"}";
  return JSON.stringify(v===undefined ? null : v);
}
const WRITE_LOG_ITEMS = {
  invoices:{one:"فاتورة", many:"فواتير", name:x=>"#"+x.number},
  salesInvoices:{one:"فاتورة مبيعات", many:"فواتير مبيعات", name:x=>"#"+x.number},
  customers:{one:"مستفيد", many:"مستفيدين", name:x=>x.code||x.mobile||""},
  itemCards:{one:"صنف", many:"أصناف", name:x=>x.name||x.code||""},
  heldInvoices:{one:"فاتورة معلّقة", many:"فواتير معلّقة", name:x=>x.customerName||""},
  heldSales:{one:"فاتورة مبيعات معلّقة", many:"فواتير مبيعات معلّقة", name:x=>x.customerName||""},
  suppliers:{one:"مورد", many:"موردين", name:x=>x.name||""},
  purchases:{one:"فاتورة مشتريات", many:"فواتير مشتريات", name:x=>"#"+(x.invoiceNo||"")},
  purchaseReturns:{one:"مرتجع مشتريات", many:"مرتجعات مشتريات", name:x=>(x.value||0)+" ﷼"},
  expenses:{one:"مصروف", many:"مصاريف", name:x=>(x.amount||0)+" ﷼"},
  deletedExpensesLog:{one:"مصروف محذوف", many:"مصاريف محذوفة", name:x=>(x.amount||0)+" ﷼"},
  vouchers:{one:"سند", many:"سندات", name:x=>x.voucherNo||""},
  invoiceReturns:{one:"مرتجع فاتورة", many:"مرتجعات فواتير", name:x=>"#"+(x.invoiceNumber||"")},
  salesReturns:{one:"مرتجع مبيعات", many:"مرتجعات مبيعات", name:x=>"#"+(x.saleInvoiceNumber||"")},
  payrollLedger:{one:"حركة رواتب", many:"حركات رواتب", name:x=>(x.username||"")+" "+(x.amount||0)+" ﷼"},
  transferRequests:{one:"تحويل أموال", many:"تحويلات أموال", name:x=>(x.amount||0)+" ﷼"},
  alterations:{one:"تعديل ثوب", many:"تعديلات ثياب", name:x=>""},
  offers:{one:"عرض", many:"عروض", name:x=>x.name||""},
  promoCodes:{one:"كود خصم", many:"أكواد خصم", name:x=>x.code||""},
  users:{one:"مستخدم", many:"مستخدمين", name:x=>x.username||"", key:x=>x.username},
  closingReports:{one:"إقفال شهر", many:"إقفالات", name:x=>x.monthLabel||"", key:x=>x.monthLabel},
  legacyPayments:{one:"تحصيل قطعة قديمة", many:"تحصيلات قديمة", name:x=>(x.amount||0)+" ﷼"},
  openingDebtPayments:{one:"تحصيل دين سابق", many:"تحصيلات ديون سابقة", name:x=>(x.amount||0)+" ﷼"},
  stockWriteOffs:{one:"إتلاف مخزون", many:"إتلافات مخزون", name:x=>""},
  shiftClosings:{one:"إقفال وردية", many:"إقفالات ورديات", name:x=>x.date||""},
  repairs:{one:"صيانة خارجية", many:"صيانات خارجية", name:x=>"ص-"+x.number},
};
// parts that only move along with something else (a payment updates a box balance…) — named briefly
const WRITE_LOG_SIDE = {cashBoxes:"الصناديق", advisory:"الأرصدة الإرشادية", loyaltyLedger:"نقاط الولاء", tailorScans:"مسح الخياطين",
  permissions:"الصلاحيات", quickMenus:"القوائم السريعة", deletedInvoicesLog:"سجل الفواتير المحذوفة", mailRequests:"طلبات البريد"};
function describeStateChange(before, after){
  const main = [], side = [];
  const keys = new Set([...Object.keys(before||{}), ...Object.keys(after||{})]);
  keys.delete("_rev");
  keys.forEach(k=>{
    const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
    if(stableJson(a)===stableJson(b)) return;
    const d = WRITE_LOG_ITEMS[k];
    if(d && (Array.isArray(a)||a===undefined) && Array.isArray(b)){
      const keyOf = d.key || (x=> x && (x.id ?? x.number ?? x.code));
      const old = new Map((a||[]).map(x=>[String(keyOf(x)), x]));
      const now = new Map(b.map(x=>[String(keyOf(x)), x]));
      const added=[], changed=[], removed=[];
      now.forEach((x,id)=>{ if(!old.has(id)) added.push(x); else if(stableJson(old.get(id))!==stableJson(x)) changed.push(x); });
      old.forEach((x,id)=>{ if(!now.has(id)) removed.push(x); });
      const say = (verb, list)=>{
        if(!list.length) return;
        if(list.length<=3) list.forEach(x=>{ const n=d.name(x); main.push(`${verb} ${d.one}${n?" "+n:""}`); });
        else main.push(`${verb} ${list.length} ${d.many}`);
      };
      say("إضافة", added); say("تعديل", changed); say("حذف", removed);
      return;
    }
    if(k==="settings"){
      const sk = new Set([...Object.keys(a||{}), ...Object.keys(b||{})]);
      const real = [...sk].filter(x=> !/^next[A-Z]/.test(x) && stableJson((a||{})[x])!==stableJson((b||{})[x]));
      if(real.length) main.push("تعديل الإعدادات");
      return;
    }
    if(WRITE_LOG_SIDE[k]){ side.push(WRITE_LOG_SIDE[k]); return; }
    main.push(k.endsWith("Types") ? "تعديل أنواع التفصيل" : "تعديل "+k);
  });
  return {changed: [...new Set(main)].slice(0,30), side: [...new Set(side)]};
}
async function commitStatePayload(payload){
  stateSaveConflict = false;
  // a save captured before this device's own previous save landed was built on top of that save's
  // changes too, so it continues from the revision that save produced
  let baseRev = payload._rev||0;
  while(ownCommittedRevs.has(baseRev)) baseRev = ownCommittedRevs.get(baseRev);
  payload._rev = baseRev + 1;
  // the write-log entry rides in the same transaction. Until the rules that allow (and require) it
  // are published, that write is refused — so a save refused WITH its entry is retried once without
  // it. Once the new rules are live the retry is refused too, so this never lets a save skip the log.
  // libraries that differ from their catalog/ document are written there in the same transaction;
  // every library that lives in catalog/ (or moves there now) is left out of shop/state
  const catalogWrites = catalogKeys().filter(k=> Array.isArray(payload[k]) && (!catalogSaved[k] || catalogSaved[k].json!==stableJson(payload[k])));
  // the settings pictures: moved out the first time anyone saves, rewritten when one changes
  const imgItems = payload.settings ? settingsImagesOf(payload.settings) : null;
  const imgJson = imgItems ? stableJson(imgItems) : null;
  const imgWrite = !!imgItems && (imgItems.some(it=>it.value) || !!catalogSaved[SETTINGS_IMAGES_DOC]) && (!catalogSaved[SETTINGS_IMAGES_DOC] || catalogSaved[SETTINGS_IMAGES_DOC].json!==imgJson);
  // each archive document holds what state.invoices has for it (an archived invoice can still get a return)
  const invArchiveDocs = [...new Set(Object.values(archiveIndex))], notifArchiveDocs = [...new Set(Object.values(notifArchiveIndex))];
  const archiveDocs = invArchiveDocs.concat(notifArchiveDocs);
  const archiveItems = {};
  invArchiveDocs.forEach(d=>{ archiveItems[d] = (payload.invoices||[]).filter(i=> archiveIndex[i.id]===d); });
  notifArchiveDocs.forEach(d=>{ archiveItems[d] = (payload.decisions||[]).filter(x=> notifArchiveIndex[x.id]===d); });
  const archiveWrites = archiveDocs.filter(d=> !archiveSaved[d] || archiveSaved[d].json!==stableJson(archiveItems[d]));
  // customers and live invoices go to their shard documents (the first save of the new version moves them)
  const shardItems = {};
  SHARD_SPECS.forEach(spec=>{ if(Array.isArray(payload[spec.key])) Object.assign(shardItems, shardItemsOf(spec, payload[spec.key])); });
  const shardWrites = Object.keys(shardItems).filter(d=> !shardSaved[d] || shardSaved[d].json!==stableJson(shardItems[d]));
  // a device on the old way of storing must not save over this — it's told to reload
  if(Object.keys(shardItems).length && payload.settings) payload.settings.minAppVersion = Math.max(payload.settings.minAppVersion||0, APP_VERSION);
  const sideWrites = catalogWrites.length + (imgWrite?1:0) + archiveWrites.length + shardWrites.length;
  const runSave = (withLog, withCatalog) => db.runTransaction(async tx=>{
      const cur = await tx.get(STATE_DOC);
      // a shard about to be overwritten must still be the version this device built on — another
      // device may have changed it (its own main-document revision can't show that ordering reliably)
      if(withCatalog && shardWrites.length){
        const snaps = await Promise.all(shardWrites.map(d=> tx.get(CATALOG_COL.doc(d))));
        snaps.forEach((sn, i)=>{
          const d = shardWrites[i], base = shardSaved[d] ? shardSaved[d].json : null;
          const now = sn.exists ? stableJson(sn.data().items||[]) : null;
          if(now!==base){ const err = new Error("shard "+d+" changed since it was loaded"); err.code = "state-conflict"; throw err; }
        });
      }
      const curRev = (cur.exists && cur.data()._rev) || 0;
      if(curRev !== baseRev){ const err = new Error("shop/state changed since it was loaded"); err.code = "state-conflict"; throw err; }
      // only a manager may change users/permissions (the rules enforce it). Anyone else's copy can still
      // differ from the server's — a new app version tops up a role's tab list or a user's defaults the
      // moment it loads — and that difference alone got every save of theirs refused. They never edit
      // these legitimately, so their saves carry the server's current values untouched.
      if(cur.exists && !(currentUser && currentUser.role==="مدير")){
        const server = cur.data();
        payload.users = server.users;
        payload.permissions = server.permissions;
      }
      const mainDoc = {...payload};
      if(withCatalog){
        const side = items=> ({items, updatedAt: firebase.firestore.FieldValue.serverTimestamp(), by: fbAuth.currentUser ? fbAuth.currentUser.uid : null});
        catalogKeys().forEach(k=>{ if(catalogSaved[k] || catalogWrites.includes(k)) delete mainDoc[k]; });
        catalogWrites.forEach(k=> tx.set(CATALOG_COL.doc(k), side(payload[k])));
        if(imgWrite) tx.set(CATALOG_COL.doc(SETTINGS_IMAGES_DOC), side(imgItems));
        if((imgWrite || catalogSaved[SETTINGS_IMAGES_DOC]) && mainDoc.settings){
          mainDoc.settings = JSON.parse(JSON.stringify(mainDoc.settings));
          SETTINGS_IMAGE_PATHS.forEach(path=>{ if(getPath(mainDoc.settings, path)) setPath(mainDoc.settings, path, ""); });
        }
        archiveWrites.forEach(d=> tx.set(CATALOG_COL.doc(d), side(archiveItems[d])));
        if(invArchiveDocs.length && Array.isArray(mainDoc.invoices)) mainDoc.invoices = mainDoc.invoices.filter(i=> !archiveIndex[i.id]);
        if(notifArchiveDocs.length && Array.isArray(mainDoc.decisions)) mainDoc.decisions = mainDoc.decisions.filter(x=> !notifArchiveIndex[x.id]);
        shardWrites.forEach(d=> tx.set(CATALOG_COL.doc(d), side(shardItems[d])));
        SHARD_SPECS.forEach(spec=>{ if(Object.keys(shardItems).some(d=> spec.re.test(d))) mainDoc[spec.key] = []; });
      }
      tx.set(STATE_DOC, mainDoc);
      if(withLog) tx.set(WRITE_LOG_COL.doc(String(payload._rev)), {
        rev: payload._rev,
        uid: fbAuth.currentUser ? fbAuth.currentUser.uid : null,
        username: currentUser ? currentUser.username : "—",
        at: firebase.firestore.FieldValue.serverTimestamp(),
        // compared with the libraries as they were, wherever they were stored, so moving them isn't "a change"
        ...(cur.exists ? describeStateChange(mergeCatalogInto(cur.data()), payload) : {changed:["إنشاء بيانات المحل"], side:[]}),
      });
    });
  try{
    const attempt = async withLog=>{
      if(!catalogDenied){
        try{ await runSave(withLog, true); return true; }
        catch(e){
          if(!(e && e.code==="permission-denied") || !sideWrites) throw e;
          // the catalog/ rules may not be published yet: retry once keeping the libraries in shop/state
          await runSave(withLog, false); catalogDenied = true; return false;
        }
      }
      await runSave(withLog, false); return false;
    };
    let catalogWritten;
    try{ catalogWritten = await attempt(true); }
    catch(e){
      if(!(e && e.code==="permission-denied")) throw e;
      catalogWritten = await attempt(false);
    }
    if(catalogWritten){
      catalogWrites.forEach(k=>{ catalogSaved[k] = {json: stableJson(payload[k]), items: JSON.parse(JSON.stringify(payload[k]))}; });
      if(imgWrite) catalogSaved[SETTINGS_IMAGES_DOC] = {json: imgJson, items: JSON.parse(JSON.stringify(imgItems))};
      archiveWrites.forEach(d=>{ archiveSaved[d] = {json: stableJson(archiveItems[d]), items: JSON.parse(JSON.stringify(archiveItems[d]))}; });
      shardWrites.forEach(d=>{ shardSaved[d] = {json: stableJson(shardItems[d]), items: JSON.parse(JSON.stringify(shardItems[d]))}; });
    }
    ownCommittedRevs.set(baseRev, payload._rev);
    latestOwnRev = Math.max(latestOwnRev, payload._rev);
    return true;
  }
  catch(e){
    if(e && e.code==="state-conflict"){
      stateSaveConflict = true;
      console.warn("save rejected — another device saved first; reloading latest data", e);
      try{
        const snap = await STATE_DOC.get({source:"server"});
        await refreshShardsFromServer();
        if(snap.exists){ state = mergeCatalogInto(snap.data()); normalizeState(); }
      }catch(fetchErr){ console.error("reloading latest state after a save conflict failed", fetchErr); }
      if(currentUser) renderAll();
      alert("ما انحفظ آخر إجراء — مستخدم ثاني حفظ تعديلات بنفس اللحظة.\nتم تحديث البيانات لآخر نسخة، أعد الخطوة الأخيرة مرة ثانية.");
      return false;
    }
    console.error("Firestore save failed", e);
    let msg = "تعذّر الحفظ — تحقق من الاتصال بالإنترنت";
    if(e && e.code==="permission-denied"){
      alert("تعذّر الحفظ (permission-denied) — معرف حسابك:\n" + (fbAuth.currentUser ? fbAuth.currentUser.uid : "غير معروف"));
      return false;
    }
    else if(e && e.code==="unauthenticated") msg = "تعذّر الحفظ — الدخول المجهول (Anonymous Auth) مو شغّال، فعّله من لوحة Firebase ← Authentication";
    else if(e && e.code==="unavailable") msg = OFFLINE_SAVE_MSG;
    showToast(msg);
    return false;
  }
}
// Snapshot state before a local mutation that moves money or stock, then call this to persist
// it. saveState() already surfaces a toast on failure; this additionally rolls the in-memory
// state back to the pre-mutation snapshot so a failed cloud write doesn't leave a "ghost" change
// that only lives in this tab until the next real sync silently erases it.
async function saveStateWithRollback(snapshot){
  const saved = await saveState();
  // after a conflict `state` already holds the freshly reloaded server copy — rolling back to the
  // older snapshot would throw that away and make the retry conflict all over again
  if(!saved && !stateSaveConflict){ state = snapshot; }
  renderAll();
  return saved;
}
// Only ever called AFTER a real, successful sign-in — security rules reject reads of this
// document from anyone else, so there is no "document missing, silently create a blank one"
// branch here anymore: the only way shop/state is ever created is the explicit first-time-setup
// flow below, and the only way it's ever written afterward is an authenticated, rule-checked
// update. That structurally removes the failure mode that previously let a transient error cause
// a blank state to be written over real data.
let stateUnsubscribe = null;
async function applyServerSnapshot(snap, isFirstLoad){
  // an older copy than this device's own latest save (its snapshot is on the way) is skipped
  if(!isFirstLoad && ((snap.data()._rev||0) < latestOwnRev)) return;
  state = mergeCatalogInto(snap.data());
  updateAppVersionBanner(); // an outdated copy still shows the data; its saves are refused in saveState
  typeLibrariesReseeded = false;
  addonSnapshotsBackfilled = false;
  normalizeState();
  // awaited so this self-triggered write always lands before any write a caller makes
  // right after login — otherwise the two could race, both reading the same pre-reseed
  // `state`, with the later one seeing a server document its own local copy has already
  // drifted from.
  if(typeLibrariesReseeded || addonSnapshotsBackfilled) await saveState();
  if(!isFirstLoad && currentUser) renderAll();
}
// a listener stopped at logout can still deliver one last error (signing out revokes its access) —
// each listener carries its own number so a stale one never shows an error or applies data
let stateListenerGen = 0;
// true when the last sign-in never got the shop data from the server (no connection, or it timed out) —
// the login then says so instead of "no matching account", which is all an empty copy can say
let stateLoadFailed = false, stateLoadError = "";
async function startListeningToState(catalogReady){
  return new Promise((resolve)=>{
    let firstLoad = true;
    const gen = ++stateListenerGen;
    if(stateUnsubscribe){ stateUnsubscribe(); stateUnsubscribe = null; } // never two listeners at once
    // a weak connection can keep the first download from ever arriving — give up after a while
    const giveUp = setTimeout(()=>{ if(firstLoad && gen===stateListenerGen){ firstLoad=false; stateLoadFailed=true; resolve(); } }, 45000);
    stateUnsubscribe = STATE_DOC.onSnapshot(async snap=>{
      if(gen!==stateListenerGen){ if(firstLoad){ firstLoad=false; clearTimeout(giveUp); resolve(); } return; }
      // with no connection Firestore answers from its (empty) local cache with "no document" — that is
      // not the shop's data; wait for the server's own answer instead of opening on an empty copy
      if(firstLoad && !snap.exists && snap.metadata && snap.metadata.fromCache){ scheduleFirstLoadReconnects(); return; }
      // both downloads run side by side, but the shop data is applied only once the catalog is in —
      // without it the type libraries would look missing and be re-seeded with the defaults
      if(firstLoad && catalogReady) await catalogReady;
      if(gen!==stateListenerGen){ if(firstLoad){ firstLoad=false; resolve(); } return; }
      // the catalog never came from the server: don't apply the shop data without it (it would re-seed
      // the type libraries and save them over the real ones) — the login stops and says so
      if(firstLoad && stateLoadFailed){ firstLoad=false; clearTimeout(giveUp); resolve(); return; }
      if(snap.exists){
        if(!firstLoad && (pendingSaves>0 || serverUpdateHolds>0)){ deferredSnapshot = snap; return; } // applied once our saves land / the open box closes
        const wasFirst = firstLoad;
        await applyServerSnapshot(snap, wasFirst);
      }
      if(firstLoad){ firstLoad=false; clearTimeout(giveUp); resolve(); }
    }, err=>{
      console.error("Firestore listen error", err);
      // after logout (or a newer listener) this is just the old connection closing — nothing to tell anyone
      if(gen===stateListenerGen && currentUser) showToast("تعذّر الاتصال بقاعدة البيانات السحابية — تحقق من الإنترنت");
      if(firstLoad){ firstLoad=false; clearTimeout(giveUp); if(gen===stateListenerGen){ stateLoadFailed=true; stateLoadError = err && err.code; } resolve(); }
    });
  });
}
function stopListeningToState(){
  stateListenerGen++; // whatever the old listener still delivers is ignored
  serverUpdateHolds = 0; deferredSnapshot = null;
  if(stateUnsubscribe){ stateUnsubscribe(); stateUnsubscribe=null; }
}
// runs once, right after a real sign-in succeeds (fresh login or first-time setup) — everything
// that used to run unconditionally at boot but actually needs real shop data loaded first
async function afterSignedIn(){
  stateLoadFailed = false; stateLoadError = "";
  // the catalog (type pictures, settings pictures, archive) and the shop data download together
  const catalogReady = startListeningToCatalog();
  await startListeningToState(catalogReady);
  await catalogReady;
  cancelFirstLoadReconnects();
  if(stateLoadFailed) return; // the caller signs out and says so — nothing below may run on an empty copy
  applyThemeMode();
  applyShopBranding();
  checkAgedUndeliveredLoyalty();
  checkReadyForSaleConversions();
  checkAllLoyaltyPointsExpiry();
  checkAutoCloseMonth();
  renderUsers();
  // the daily backup uploads a full copy of the shop data — it runs in the background a few seconds
  // after the app opens instead of holding up the login screen (the first login of each day was slow)
  setTimeout(maybeBackupStateToday, 5000);
  setTimeout(warnStateSizeIfNeeded, 3000);
  setTimeout(()=>{ autoArchiveIfNeeded().catch(e=>console.error("auto archive failed", e)); }, 8000);
}

// ---------------- daily backups (disaster recovery — keeps the last 14 days) ----------------
const BACKUPS_COL = db.collection("backups");
async function maybeBackupStateToday(){
  // no internet: try again once it's back instead of failing in the background
  if(isOffline()){ window.addEventListener("online", ()=> setTimeout(maybeBackupStateToday, 3000), {once:true}); return; }
  try{
    const today = todayStr();
    const ref = BACKUPS_COL.doc(today);
    const snap = await ref.get();
    if(snap.exists) return; // already have today's snapshot
    // shop/state, plus one part per shard (customers, live invoices) — each its own document, since
    // together they'd outgrow a document's 1 MiB. The parts go first; the main copy marks it complete.
    const by = fbAuth.currentUser ? fbAuth.currentUser.uid : null;
    for(const spec of SHARD_SPECS){
      if(!shardDocsOf(spec).length) continue;
      const parts = shardItemsOf(spec, state[spec.key]||[]);
      for(const d of Object.keys(parts)){
        if(!parts[d].length) continue;
        await BACKUPS_COL.doc(today+"__"+d).set({snapshot:{key:spec.key, items: JSON.parse(JSON.stringify(parts[d]))}, backedUpAt: firebase.firestore.FieldValue.serverTimestamp(), by});
      }
    }
    await ref.set({snapshot: JSON.parse(JSON.stringify(mainDocOf(state))), backedUpAt: firebase.firestore.FieldValue.serverTimestamp(), by});
    // removing old backups is the manager's (the rules allow no one else to delete one)
    if(currentUser && currentUser.role==="مدير") await pruneOldBackups();
  }catch(e){ console.error("automatic backup failed", e); } // never block normal app use over this
}
async function pruneOldBackups(){
  try{
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate()-14);
    const cutoffStr = cutoff.toISOString().slice(0,10);
    // only the old ones are fetched — downloading every backup (each a full copy of the shop data) was slow
    const snap = await BACKUPS_COL.where(firebase.firestore.FieldPath.documentId(), "<", cutoffStr).get();
    const deletions = [];
    snap.forEach(doc=>{ if(doc.id < cutoffStr) deletions.push(doc.ref.delete()); });
    await Promise.all(deletions);
  }catch(e){ console.error("backup pruning failed", e); }
}
// wipes every piece of shop data except the people who log in (users, their permissions, the role
// menus) so a shop that trained on fake data starts clean. A full backup is taken first.
async function resetForGoLive(){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("هذا الإجراء للمدير فقط"); return; }
  if(state.goLive){ showToast("تم تجهيز البرنامج للتشغيل الفعلي من قبل — هذا الإجراء يُستخدم مرة وحدة فقط"); return; }
  const keepSettings = !!($("resetKeepSettings")||{}).checked;
  if(!await showConfirm(`تأكيد: بيتم مسح كل بيانات المحل${keepSettings?" ما عدا الإعدادات":""} — الفواتير والمستفيدين والأصناف والصناديق وكل الحركات. يبقى المستخدمين وصلاحياتهم فقط. متأكد؟`)) return;
  if(!await confirmWithPassword("هذا إجراء نهائي على بيانات المحل (تنحفظ نسخة احتياطية قبله). أدخل كلمة مرورك للتأكيد.")) return;
  const backupId = "before-reset-" + new Date().toISOString().replace(/[:.]/g,"-");
  try{
    await BACKUPS_COL.doc(backupId).set({snapshot: JSON.parse(JSON.stringify(state)), backedUpAt: firebase.firestore.FieldValue.serverTimestamp(), by: fbAuth.currentUser ? fbAuth.currentUser.uid : null});
  }catch(e){ console.error("pre-reset backup failed", e); showToast("تعذّر حفظ النسخة الاحتياطية — ما تم المسح"); return; }
  const fresh = JSON.parse(PRISTINE_STATE_JSON);
  fresh.users = state.users;
  fresh.permissions = state.permissions;
  fresh.quickMenus = state.quickMenus;
  fresh.cashBoxes = [];            // normalizeState gives every user fresh main boxes at zero
  if(keepSettings){
    const s = {...state.settings};
    // every document counter restarts at 1: drop them all, then take the starting values back from the pristine state
    Object.keys(s).forEach(k=>{ if(/^next[A-Z]/.test(k)) delete s[k]; });
    Object.keys(fresh.settings).forEach(k=>{ if(/^next[A-Z]/.test(k)) s[k] = fresh.settings[k]; });
    s.currentMonth = fresh.settings.currentMonth;
    fresh.settings = s;
    ["fabricOrigins","expenseCategories","alterationReasons","alterationResponsibles","customMeasurementFields", ...Object.keys(defaultTypeLibraries())]
      .forEach(k=>{ if(state[k]!==undefined) fresh[k] = state[k]; });
  }
  // one-time only: once live, the wipe is gone for good (a restored pre-reset backup predates this mark)
  fresh.goLive = {at:serverNowIso(), by:currentUser.username};
  fresh._rev = state._rev;          // saved through the normal conflict-checked path
  const previous = state;
  state = fresh;
  normalizeState();
  if(!await saveState()){ state = previous; showToast("تعذّر المسح — ما تغيّر شي"); return; }
  // the bot's lead list is shop data too (it may not be reachable yet if its rules aren't published)
  try{
    const leads = await db.collection("leads").get();
    for(let i=0;i<leads.docs.length;i+=400){ const b=db.batch(); leads.docs.slice(i,i+400).forEach(d=>b.delete(d.ref)); await b.commit(); }
  }catch(e){ /* bot collections not in use yet */ }
  logAudit("shop_reset_for_go_live", {keepSettings, backupId});
  showToast("تم مسح بيانات التجربة — البرنامج جاهز للتشغيل الفعلي");
  setTimeout(()=> location.reload(), 1500);
}
async function restoreBackup(dateId){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("استرجاع نسخة احتياطية متاح للمدير فقط"); return; }
  if(!await confirmWithPassword(`متأكد تبي تسترجع نسخة يوم ${dateId}؟ بيتم استبدال كل البيانات الحالية (الفواتير، المستفيدين، الإعدادات...) ببيانات تلك النسخة. المستخدمين وصلاحياتهم يبقون كما هم الحين. أدخل كلمة مرورك للتأكيد.`)) return;
  try{
    const snap = await BACKUPS_COL.doc(dateId).get();
    if(!snap.exists){ showToast("النسخة غير موجودة"); return; }
    const restoredState = snap.data().snapshot;
    // the backup's parts (customers, live invoices) — a backup from before the split has none
    const partsSnap = await BACKUPS_COL.where(firebase.firestore.FieldPath.documentId(), ">=", dateId+"__").where(firebase.firestore.FieldPath.documentId(), "<", dateId+"__\uf8ff").get();
    const fromParts = {};
    partsSnap.forEach(d=>{ const sn = d.data().snapshot||{}; if(sn.key) (fromParts[sn.key] = fromParts[sn.key]||[]).push(...(sn.items||[])); });
    Object.keys(fromParts).forEach(k=>{ restoredState[k] = fromParts[k]; });
    // keep the CURRENT login-linked user records — restoring an old backup's users could lock
    // out whoever is doing the restore, or reinstate someone removed since then
    restoredState.users = state.users;
    // continue from the live revision, not the backup's old one, so the restore goes through the
    // same conflict-checked save as everything else
    restoredState._rev = state._rev;
    // the backup's own customers/invoices replace the current ones (shards:false), the pictures and archives come from catalog/
    state = mergeCatalogInto(restoredState, {shards:false});
    normalizeState();
    if(!await saveState()) return;
    showToast("تم الاسترجاع بنجاح"); renderAll();
  }catch(e){ console.error("restore failed", e); showToast("تعذّر الاسترجاع — حاول مرة ثانية"); }
}

async function repairLoginLink(username, email){
  const rec = state.users.find(x=>x.username===username);
  if(!rec || !fbAuth.currentUser || fbAuth.currentUser.email!==email || rec.authEmail===email) return null;
  if(rec.role!=="مدير") return null;       // a staff member's record is the manager's to fix (reset their password again)
  const prev = {authUid:rec.authUid, authEmail:rec.authEmail};
  rec.authUid = fbAuth.currentUser.uid; rec.authEmail = email;
  currentUser = rec;
  if(!await saveState()){ Object.assign(rec, prev); currentUser = null; return null; }
  logAudit("login_account_relinked", {username, reason:"password change save had not landed"});
  return rec;
}
// one login at a time, and the button says what it's doing: with no sign of life on a slow connection
// it got pressed again, and two logins running together tripped over each other
let loginInProgress = false;
function setLoginBusy(busy, msg){
  const b = $("loginBtn"); if(!b) return;
  b.disabled = busy; b.textContent = busy ? (msg||"جاري الدخول…") : "دخول";
  b.style.opacity = busy ? "0.75" : "";
}
async function tryLogin(){
  if(loginInProgress) return;
  loginInProgress = true;
  try{ await tryLoginOnce(); }
  finally{ loginInProgress = false; setLoginBusy(false); }
}
// a connection that drops for a moment failed the login outright and the button had to be pressed
// again (and again) — retry by itself a couple of times, only for connection errors
const NETWORK_ERR_CODES = ["auth/network-request-failed","unavailable","deadline-exceeded","auth/timeout","auth/internal-error"];
async function withNetworkRetry(fn){
  const waits = [1500, 3000];
  for(let i=0;;i++){
    try{ return await fn(); }
    catch(e){
      if(i>=waits.length || !(e && NETWORK_ERR_CODES.includes(e.code))) throw e;
      setLoginBusy(true, "الاتصال ضعيف — جاري إعادة المحاولة…");
      await new Promise(r=>setTimeout(r, waits[i]));
    }
  }
}
async function tryLoginOnce(){
  let u=$("loginUser").value.trim(), p=$("loginPass").value;
  // a password the browser filled in by itself can read as empty until the first click has landed —
  // so the first press said «enter your password» and only the second one worked. Read again first.
  if(!u || !p){ await new Promise(r=>setTimeout(r, 200)); u=$("loginUser").value.trim(); p=$("loginPass").value; }
  if(!u || !p){ $("loginErr").textContent="أدخل اسم المستخدم وكلمة المرور"; return; }
  $("loginErr").textContent = "";
  setLoginBusy(true, "جاري التحقق…");
  let email;
  try{
    const doc = await withNetworkRetry(()=> USERNAMES_COL.doc(u).get());
    if(!doc.exists){ $("loginErr").textContent="اسم المستخدم أو كلمة المرور غير صحيحة"; return; }
    email = doc.data().authEmail;
  }catch(e){ console.error("username lookup failed", e); $("loginErr").textContent = authErrorMessage(e); return; }
  try{
    await withNetworkRetry(()=> fbAuth.signInWithEmailAndPassword(email, p));
  }catch(e){
    const wrongCreds = e && ["auth/wrong-password","auth/user-not-found","auth/invalid-credential","auth/invalid-login-credentials"].includes(e.code);
    $("loginErr").textContent = wrongCreds ? "اسم المستخدم أو كلمة المرور غير صحيحة" : authErrorMessage(e);
    return;
  }
  await completeSignIn(u, email);
}
// after Firebase has the signed-in user (typed now, or restored from the last visit): load the shop data and find this person's account
async function completeSignIn(u, email){
  setLoginBusy(true, "جاري تحميل بيانات المحل…");
  await afterSignedIn();
  if(stateLoadFailed){
    stopListeningToState(); stopListeningToCatalog();
    await fbAuth.signOut().catch(()=>{});
    $("loginErr").textContent = `تعذّر تحميل بيانات المحل من السيرفر — تأكد من الإنترنت، حدّث الصفحة (F5) وادخل مرة ثانية${stateLoadError?` (${stateLoadError})`:""}`;
    return false;
  }
  let found = state.users.find(x=>x.authUid===fbAuth.currentUser.uid);
  // a password change whose shop-data save never landed leaves the username pointing at the new login
  // account while the user record still holds the old one. The username record (only a manager can
  // repoint it) says which account is this person's, so a manager's record is re-linked to it here.
  if(!found && u) found = await repairLoginLink(u, email); // only a typed sign-in knows the username
  if(!found){
    console.error("signed in but no matching state.users entry for uid", fbAuth.currentUser.uid);
    stopListeningToState(); stopListeningToCatalog();
    await fbAuth.signOut().catch(()=>{});
    const rec = state.users.find(x=>x.username===u);
    $("loginErr").textContent = rec && rec.role!=="مدير"
      ? "بيانات دخولك تحتاج تحديث — اطلب من المدير يعيد تعيين كلمة مرورك من إعدادات المستخدمين"
      : "تعذّر العثور على حساب مطابق داخل بيانات المحل — تواصل مع الدعم الفني";
    return false;
  }
  currentUser=found;
  $("loginScreen").classList.add("hidden"); $("app").classList.remove("hidden");
  $("curUserLbl").textContent = currentUser.username+" ("+currentUser.role+")";
  applyRolePermissions(); resetForm(); resetSaleForm(); renderAll();
  return true;
}
// a page opened or reloaded while Firebase still holds the signed-in user: carry on with it, no password typed
async function restoreSignedInSession(){
  const user = await new Promise(resolve=>{ const off = fbAuth.onAuthStateChanged(x=>{ off(); resolve(x); }); });
  if(!user || currentUser) return;
  $("loginFormState").classList.add("hidden"); $("loginLoadingState").classList.remove("hidden");
  setLoginBusy(true, "جاري استعادة الجلسة…");
  let ok = false;
  try{ ok = await completeSignIn(null, ""); }
  finally{ setLoginBusy(false); }
  if(!ok){ $("loginLoadingState").classList.add("hidden"); $("loginFormState").classList.remove("hidden"); }
}
async function trySetupFirstAccount(){
  const u = $("setupUser").value.trim(), p = $("setupPass").value, pc = $("setupPassConfirm").value;
  if(!u || !p){ $("firstSetupErr").textContent="أدخل اسم المستخدم وكلمة المرور"; return; }
  if(p.length < 6){ $("firstSetupErr").textContent="كلمة المرور لازم تكون ٦ أحرف على الأقل"; return; }
  if(p !== pc){ $("firstSetupErr").textContent="كلمتا المرور غير متطابقتين"; return; }
  $("firstSetupErr").textContent = "";
  const email = synthEmailForNewAccount();
  let cred;
  try{
    cred = await fbAuth.createUserWithEmailAndPassword(email, p);
  }catch(e){
    console.error("first-account creation failed", e);
    $("firstSetupErr").textContent = (e && e.code==="auth/weak-password") ? "كلمة المرور ضعيفة جداً" : authErrorMessage(e);
    return;
  }
  const uid = cred.user.uid;
  try{
    // order matters: roles/{uid} can only be self-created for "مدير" while shop/state doesn't
    // exist yet, so it must be written before shop/state itself
    await USERNAMES_COL.doc(u).set({authEmail: email});
    await ROLES_COL.doc(uid).set({role:"مدير"});
    state.users = [{username:u, role:"مدير", authUid:uid, authEmail:email, joinedDate:todayStr(), baseSalary:0, commissionEnabled:false, commissionRate:0, commissionThreshold:0, discountEnabled:false, discountType:"amount", discountValue:0, dailyCapacity:0, productionCapacity:0, wageMen:0, wageChild:0, wageChildSmall:0}];
    normalizeState(); // state.users is already non-empty, so this only fills in everything else
    await STATE_DOC.set(JSON.parse(JSON.stringify(state)));
  }catch(e){
    console.error("first-time setup failed after the auth account was already created", e);
    $("firstSetupErr").textContent = "تعذّر إكمال الإعداد — حاول مرة ثانية";
    return;
  }
  await afterSignedIn();
  currentUser = state.users.find(x=>x.authUid===uid);
  $("loginScreen").classList.add("hidden"); $("app").classList.remove("hidden");
  $("curUserLbl").textContent = currentUser.username+" ("+currentUser.role+")";
  applyRolePermissions(); resetForm(); resetSaleForm(); renderAll();
  showToast("تم إعداد الحساب بنجاح — أهلاً بك");
}
// after «خروج» the shop's records must not stay in this page's memory: keep the settings (shop name, look),
// empty every list and record, and drop the caches. The next sign-in loads the shop data again from the server.
function wipeInMemoryShopData(){
  if(state && typeof state==="object"){
    Object.keys(state).forEach(k=>{
      if(k==="settings") return;
      if(Array.isArray(state[k])) state[k].length = 0;
      else if(state[k] && typeof state[k]==="object") state[k] = {};
    });
  }
  [catalogSaved, shardSaved, archiveSaved].forEach(o=>Object.keys(o).forEach(k=>delete o[k]));
  archiveIndex = {}; notifArchiveIndex = {};
}
async function logout(){
  // an admin-approved opening-balance edit is only good for the session it was granted in —
  // expire any of this user's unused approvals now so logging back in doesn't silently re-grant them
  if(currentUser){
    const myUnused = (state.openingBalanceEditRequests||[]).filter(r=>r.requestedBy===currentUser.username && r.status==="approved");
    if(myUnused.length){ myUnused.forEach(r=> r.status="expired"); await saveState(); }
  }
  openingBalanceSessionGrants.clear();
  currentUser=null; sensitiveUnlocked=false; $("loginUser").value=""; $("loginPass").value=""; $("loginErr").textContent="";
  $("app").classList.add("hidden"); $("loginScreen").classList.remove("hidden");
  stopListeningToState(); stopListeningToCatalog();
  wipeInMemoryShopData();
  try{ await fbAuth.signOut(); }catch(e){ console.error("sign-out failed", e); }
}
function applyRolePermissions(){
  const isAdmin = currentUser.role==="مدير";
  const isTailor = currentUser.role==="خياط";
  const isQc = currentUser.role==="فاحص جودة";
  $("payrollToggleBtn").style.display = isAdmin ? "" : "none";
  $("itemImportWrap").style.display = isAdmin ? "" : "none";
  // buttons marked adminOnly (like month close) are shown to the manager only
  document.querySelectorAll(".adminOnly").forEach(el=>{ el.style.display = isAdmin ? "" : "none"; });
  SETTINGS_TABS.forEach(t=>{
    const el = $("adminOnly_"+t); if(el) el.style.display = isAdmin?"":"none";
  });
  let allowedTabs = isTailor ? ["scan","mail"] : isQc ? ["qc","mail"] : (state.permissions[currentUser.role]?.tabs || []);
  if(!state.settings.qcEnabled && !isQc) allowedTabs = allowedTabs.filter(t=>t!=="qc");
  document.querySelectorAll(".tab-btn").forEach(btn=>{
    btn.style.display = allowedTabs.includes(btn.dataset.tab) ? "" : "none";
  });
  $("hamburgerBtn").style.display = (isTailor||isQc) ? "none" : "";
  $("quickLabelBtn").style.display = (isTailor||isQc) ? "none" : "";
  renderNavDrawer();
  renderSidebar();
  renderBottomNav();
  const activeTab = document.querySelector(".tab-panel.active")?.id?.replace("tab-","");
  if(activeTab && !allowedTabs.includes(activeTab)){
    switchTab(allowedTabs[0] || (isTailor?"scan":isQc?"qc":"invoice"));
  }
}
const NAV_GROUPS = [
  {title:"الرئيسية", color:"#b8863a", items:[
    {tab:"dashboard", label:"لوحة التحكم"},
  ]},
  {title:"المبيعات", color:"#2f6fb0", items:[
    {tab:"invoice", label:"فاتورة تفصيل جديدة"},
    {tab:"salesInvoice", label:"فاتورة مبيعات"},
    {tab:"report-returns", label:"المرتجعات"},
    {tab:"report-missingReceipt", label:"فواتير بدون رقم سند"},
    {tab:"invoicesList", label:"سجل الفواتير"},
  ]},
  {title:"الخياطة", color:"#b08a4e", items:[
    {tab:"distribution", label:"التوزيع"},
    {tab:"production", label:"متابعة الإنتاج"},
    {tab:"scan", label:"مسح الباركود"},
    {tab:"alteration", label:"ثوب معاد للتعديل"},
    {tab:"repairs", label:"صيانة خارجية"},
    {tab:"qc", label:"فحص الجودة"},
    {tab:"debts", label:"مديونية الثياب"},
    {tab:"report-undelivered", label:"الثياب غير المسلّمة"},
    {tab:"report-garmentInventory", label:"جرد الثياب حسب الحالة"},
  ]},
  {title:"المستفيدين", color:"#1f9d5c", items:[
    {tab:"customerDebts", label:"مديونيات المستفيدين"},
    {tab:"report-customers", label:"تقرير المستفيدين"},
    {tab:"report-broadcastCampaign", label:"قوائم البث والعروض الخاصة"},
    {tab:"bot", label:"وطني بوت"},
    {tab:"waMail", label:"بريد الواتساب"},
  ]},
  {title:"المخزون", color:"#8a6d3b", items:[
    {tab:"itemCards", label:"كروت الأصناف"},
    {tab:"purchases", label:"فاتورة مشتريات جديدة"},
    {tab:"purchaseReturns", label:"مرتجع مشتريات"},
    {tab:"legacy", label:"الجرد الافتتاحي"},
  ]},
  {title:"الحسابات", color:"#e0872e", items:[
    {tab:"balances", label:"صناديقي (وتحويل الأموال)"},
    {tab:"suppliers", label:"الموردين والدائنين"},
    {tab:"expenses", label:"المصروفات"},
    {tab:"vouchers", label:"سندات قبض وصرف"},
    {tab:"shiftClose", label:"إقفال الوردية"},
    {tab:"payroll", label:"الرواتب — استحقاق ورواتب الموظفين"},
    {tab:"archive", label:"الإقفال الشهري"},
    {tab:"advisoryBalances", label:"الأرصدة الإرشادية"},
    {tab:"sensitiveFinancials", label:"الإحصائيات المالية الحساسة"},
    {tab:"report-vatCalc", label:"حاسبة الضريبة"},
    {tab:"report-topExpenses", label:"أعلى المصاريف"},
  ]},
  {title:"التقارير", color:"#7d5fb0", items:[
    {tab:"report-fullLog", label:"السجل الشامل"},
    {tab:"report-search", label:"البحث بحالة الفواتير والتطريز"},
    {tab:"report-salesRanking", label:"الأكثر والأقل مبيعاً"},
    {tab:"report-myDaily", label:"التقرير اليومي"},
    {tab:"report-daily", label:"التقرير اليومي الشامل"},
    {tab:"report-tailorMonthly", label:"تقرير الخياط الشهري"},
    {tab:"report-noFabricWage", label:"أجرة تفصيل بدون قماش"},
    {tab:"report-expenseSubItems", label:"تقرير المصروفات حسب البند"},
    {tab:"report-auditLog", label:"سجل التدقيق"},
    {tab:"report-shopDebts", label:"الدين على المحل (خياطين وموردين)"},
    {tab:"growth", label:"النمو"},
  ]},
  {title:"الإعدادات", color:"#dc3545", items:[
    {tab:"settingsShop", label:"بيانات المحل والفاتورة"},
    {tab:"settingsFinance", label:"المالية والتكاليف"},
    {tab:"settingsUsers", label:"المستخدمين والصلاحيات"},
    {tab:"settingsProducts", label:"التفصيل والمنتجات"},
    {tab:"settingsMarketing", label:"التسويق والولاء"},
  ]},
];
function allNavItemsFlat(){ return NAV_GROUPS.flatMap(g=>g.items); }
const TAB_ICONS = {
  dashboard:"layout-dashboard", invoice:"file-text", salesInvoice:"shopping-bag", "report-returns":"rotate-ccw",
  "report-missingReceipt":"receipt", invoicesList:"list", distribution:"scissors", production:"shirt",
  scan:"scan-line", alteration:"refresh-cw", qc:"badge-check", debts:"credit-card", "report-undelivered":"package",
  "report-garmentInventory":"clipboard-list", "report-noFabricWage":"scissors", customerDebts:"wallet", "report-customers":"users",
  "report-broadcastCampaign":"megaphone", itemCards:"layers", suppliers:"factory", purchases:"shopping-cart",
  purchaseReturns:"corner-up-left", legacy:"archive", balances:"wallet", expenses:"receipt", vouchers:"file-text",
  shiftClose:"calculator", payroll:"banknote", archive:"lock", advisoryBalances:"clipboard",
  sensitiveFinancials:"shield", "report-vatCalc":"percent", "report-topExpenses":"trending-down", "report-expenseSubItems":"receipt",
  "report-fullLog":"scroll-text", "report-search":"search", "report-salesRanking":"trophy",
  "report-daily":"calendar", "report-myDaily":"calendar-check", "report-tailorMonthly":"hard-hat", "report-auditLog":"history", "report-shopDebts":"landmark", growth:"trending-up",
  settingsShop:"store", settingsFinance:"circle-dollar-sign", settingsUsers:"user-cog",
  settingsProducts:"shirt", settingsMarketing:"gift", mail:"mail-open", bot:"bot", repairs:"wrench",
};
const GROUP_ICONS = { "الرئيسية":"home", "المبيعات":"shopping-bag", "الخياطة":"scissors", "المستفيدين":"users",
  "المخزون":"warehouse", "الحسابات":"wallet", "التقارير":"bar-chart-3", "الإعدادات":"settings" };
function navIcon(tab){ return TAB_ICONS[tab] || "circle"; }
// only icons not drawn yet: lucide.createIcons() redraws every icon on the page (hundreds, across all the
// hidden tabs too), and it runs several times per screen refresh — that alone was ~2s per save on an older PC
function refreshLucideIcons(){
  if(!window.lucide) return;
  const fresh = document.querySelectorAll("i[data-lucide]");
  if(!fresh.length) return;
  fresh.forEach(el=> el.setAttribute("data-lucide-new", el.getAttribute("data-lucide")));
  window.lucide.createIcons({icons: window.lucide.icons, nameAttr: "data-lucide-new"});
  document.querySelectorAll("[data-lucide-new]").forEach(el=> el.removeAttribute("data-lucide-new"));
}
function emptyStateHtml(icon, message){
  return `<div class="empty"><div class="big"><i data-lucide="${icon}"></i></div><div>${message}</div></div>`;
}
let sidebarOpenGroup = null;
let sidebarLastActiveTab = null;
function renderSidebar(){
  const nav = $("sidebarNav");
  if(!nav || !currentUser) return;
  const activeTab = document.querySelector(".tab-panel.active")?.id?.replace("tab-","");
  // the open screen's group opens when the screen changes — not on every redraw, or a group the user just
  // closed (the one holding the open screen) sprang straight back open
  if(activeTab!==sidebarLastActiveTab){
    sidebarLastActiveTab = activeTab;
    const g = NAV_GROUPS.find(g=>g.items.some(it=>it.tab===activeTab));
    if(g) sidebarOpenGroup = g.title;
  }
  nav.innerHTML = NAV_GROUPS.map(group=>{
    const items = group.items.filter(it=>{
      const src = document.querySelector(`.tab-btn[data-tab="${it.tab}"]`);
      return src && src.style.display!=="none";
    });
    if(!items.length) return "";
    const isOpen = sidebarOpenGroup===group.title;
    const itemsHtml = items.map(it=>{
      const isActive = it.tab===activeTab;
      return `<button type="button" class="sidebar-link${isActive?" active":""}" data-tab="${it.tab}"><i data-lucide="${navIcon(it.tab)}"></i><span>${esc(it.label)}</span></button>`;
    }).join("");
    return `<div class="sidebar-group${isOpen?" open":""}" data-group="${esc(group.title)}">
      <button type="button" class="sidebar-group-title"><i data-lucide="${GROUP_ICONS[group.title]||"folder"}"></i><span>${esc(group.title)}</span><i data-lucide="chevron-down" class="chev"></i></button>
      <div class="sidebar-group-items">${itemsHtml}</div>
    </div>`;
  }).join("");
  nav.querySelectorAll(".sidebar-group-title").forEach(btn=> btn.addEventListener("click", ()=>{
    const g = btn.closest(".sidebar-group").dataset.group;
    sidebarOpenGroup = sidebarOpenGroup===g ? null : g;
    renderSidebar();
  }));
  nav.querySelectorAll(".sidebar-link").forEach(btn=> btn.addEventListener("click", async ()=>{
    if(btn.dataset.tab==="invoice" && editingId){
      const wantsLeave = await showConfirm("عندك فاتورة قيد التعديل. تبي تطلع منها وتبدأ فاتورة جديدة؟ أي تغيير لسا ما حفظته بينحذف.");
      if(!wantsLeave) return;
    }
    switchTab(btn.dataset.tab);
  }));
  refreshLucideIcons();
}
const BOTTOM_NAV_TABS = ["invoice","invoicesList","distribution"];
const BOTTOM_NAV_SHORT = {invoice:"فاتورة", invoicesList:"السجل", distribution:"التوزيع"};
// «التقارير»: opens the menu straight on the reports group — only the reports this user may open
function renderBottomNav(){
  const nav = $("bottomNav");
  if(!nav || !currentUser) return;
  const activeTab = document.querySelector(".tab-panel.active")?.id?.replace("tab-","");
  const flat = allNavItemsFlat();
  const isTailor = currentUser.role==="خياط";
  const candidateTabs = isTailor ? ["scan","mail"] : currentUser.role==="فاحص جودة" ? ["qc","mail"] : BOTTOM_NAV_TABS;
  const items = candidateTabs.map(t=>{
    if(t==="mail") return {tab:"mail", label:"البريد"};
    const src = document.querySelector(`.tab-btn[data-tab="${t}"]`);
    if(!src || src.style.display==="none") return null;
    return flat.find(i=>i.tab===t) || null;
  }).filter(Boolean);
  const itemsHtml = items.map(it=>{
    const isActive = it.tab===activeTab;
    return `<button type="button" class="bottom-nav-item${isActive?" active":""}" data-tab="${it.tab}"><i data-lucide="${navIcon(it.tab)}"></i><span>${esc(BOTTOM_NAV_SHORT[it.tab]||it.label)}</span></button>`;
  }).join("");
  const reportsGroup = NAV_GROUPS.find(g=>g.title==="التقارير");
  const reportTabs = (isTailor || currentUser.role==="فاحص جودة" || !reportsGroup) ? [] : reportsGroup.items.filter(it=>{ const b = document.querySelector(`.tab-btn[data-tab="${it.tab}"]`); return b && b.style.display!=="none"; });
  const reportsActive = reportTabs.some(it=> it.tab===activeTab);
  const reportsBtn = reportTabs.length ? `<button type="button" class="bottom-nav-item${reportsActive?" active":""}" id="bottomNavReportsBtn"><i data-lucide="bar-chart-3"></i><span>التقارير</span></button>` : "";
  nav.innerHTML = itemsHtml + reportsBtn + `<button type="button" class="bottom-nav-item more-btn" id="bottomNavMoreBtn"><i data-lucide="menu"></i><span>المزيد</span></button>`;
  if($("bottomNavReportsBtn")) $("bottomNavReportsBtn").addEventListener("click", ()=>{ navDrawerActiveGroup = "التقارير"; renderNavDrawer(); $("navDrawerOverlay").classList.remove("hidden"); });
  nav.querySelectorAll(".bottom-nav-item[data-tab]").forEach(btn=> btn.addEventListener("click", ()=> switchTab(btn.dataset.tab)));
  $("bottomNavMoreBtn").addEventListener("click", openNavDrawer);
  refreshLucideIcons();
}
// the quick menu stays pinned under the top bar while scrolling, and open unless the user closed it
function pinQuickMenuBar(){
  const bar = $("quickMenuBar"), top = document.querySelector(".topbar"); if(!bar) return;
  if(window.innerWidth <= 700){ bar.style.position = ""; bar.style.top = ""; return; } // phone: scrolls with the page
  bar.style.position = "sticky"; bar.style.zIndex = "59";
  bar.style.top = (top ? top.offsetHeight : 0) + "px";
}
if(typeof window!=="undefined") window.addEventListener("resize", ()=>{ try{ pinQuickMenuBar(); }catch(e){} });
function renderQuickMenuBar(){
  const bar = $("quickMenuBar");
  if(!bar || !currentUser) return;
  if(currentUser.role==="خياط"){ bar.innerHTML=""; bar.style.display="none"; return; }
  let pref = null; try{ pref = localStorage.getItem("quickMenuOpen"); }catch(e){}
  bar.style.display = pref==="0" ? "none" : "";   // open by default, closed only if the user closed it
  pinQuickMenuBar();
  const allowedTabs = (state.permissions[currentUser.role]?.tabs)||[];
  const picks = (state.quickMenus[currentUser.role]||[]).filter(t=>allowedTabs.includes(t));
  const flat = allNavItemsFlat();
  if(!picks.length){
    bar.style.whiteSpace = "normal";
    bar.innerHTML = `<span class="sub" style="padding:6px;display:block;">ما فيه اختصارات محددة لدورك — المدير يضيفها من الإعدادات ← القائمة السريعة.</span>`;
    return;
  }
  bar.style.whiteSpace = "nowrap";
  bar.innerHTML = picks.map(t=>{
    const item = flat.find(i=>i.tab===t);
    if(!item) return "";
    return `<button class="btn btn-ghost btn-sm" style="display:inline-flex;flex-direction:column;align-items:center;gap:2px;margin-left:8px;min-width:64px;" onclick="switchTab('${t}')"><i data-lucide="${navIcon(item.tab)}" style="width:20px;height:20px;"></i><span style="font-size:11px;">${item.label}</span></button>`;
  }).join("");
  refreshLucideIcons();
}
// the quick menu editor, laid out like the permissions editor: one role at a time (buttons on top), the
// screens that role may open grouped in boxes like the menu, a search box, and the chosen shortcuts in order
let qmEditorRole = "", qmEditorQuery = "";
const QUICK_MENU_MAX = 8;
function renderQuickMenuEditor(){
  const el = $("quickMenuEditor");
  if(!el || !currentUser || currentUser.role!=="مدير") return;
  if(!EDITABLE_ROLES.includes(qmEditorRole)) qmEditorRole = EDITABLE_ROLES[0];
  const role = qmEditorRole, allowed = (state.permissions[role]?.tabs)||[];
  const picks = (state.quickMenus[role]||[]).filter(t=> allowed.includes(t));
  const flat = allNavItemsFlat(), full = picks.length >= QUICK_MENU_MAX, q = qmEditorQuery.trim();
  const roleBtns = EDITABLE_ROLES.map(r=>{ const n = ((state.quickMenus[r]||[]).filter(t=> ((state.permissions[r]?.tabs)||[]).includes(t))).length;
    return `<button class="btn btn-sm ${r===role?"btn-gold":"btn-ghost"}" onclick="qmEditorRole='${r}'; renderQuickMenuEditor();">${r} <span style="opacity:.75;font-size:11px;">(${n}/${QUICK_MENU_MAX})</span></button>`; }).join(" ");
  const chosen = picks.map((t,i)=>{ const it = flat.find(x=>x.tab===t); return it ? `<span class="payroll-chip" style="cursor:default;padding:4px 10px;"><b style="font-size:11px;opacity:.6;">${i+1}</b> <i data-lucide="${navIcon(t)}" style="width:14px;height:14px;"></i> ${esc(it.label)} <button type="button" class="icon-btn" title="شيل" style="padding:0 4px;" onclick="toggleQuickPick('${role}','${t}',false)">✕</button></span>` : ""; }).join("");
  const groupsHtml = NAV_GROUPS.map(group=>{
    const items = group.items.filter(it=> allowed.includes(it.tab) && (!q || it.label.includes(q)));
    if(!items.length) return "";
    const on = items.filter(it=> picks.includes(it.tab)).length;
    return `<div class="garment-card" style="margin:0;padding:10px 12px;">
      <div style="margin-bottom:6px;"><b style="font-size:13px;">${group.title} <span class="sub" style="font-size:11px;font-weight:400;">${on}/${items.length}</span></b></div>
      ${items.map(it=>{ const checked = picks.includes(it.tab), off = !checked && full;
        return `<label style="display:flex;align-items:center;gap:6px;margin:4px 0;font-size:13px;cursor:${off?"not-allowed":"pointer"};opacity:${off?.5:1};"><input type="checkbox" class="qm-pick" data-role="${role}" data-tab="${it.tab}" ${checked?"checked":""} ${off?"disabled":""} style="width:16px;height:16px;flex:0 0 auto;margin:0;padding:0;"><i data-lucide="${navIcon(it.tab)}" style="width:14px;height:14px;flex:0 0 auto;"></i> <span style="flex:1;">${it.label}</span></label>`; }).join("")}
    </div>`; }).join("");
  el.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px;">${roleBtns}
      <input type="text" id="qmEditorSearch" placeholder="ابحث عن شاشة…" value="${esc(qmEditorQuery)}" style="flex:1;min-width:140px;max-width:260px;margin-inline-start:auto;"></div>
    <p class="sub" style="margin:0 0 6px;">اختصارات <b>${role}</b> بالترتيب (${picks.length}/${QUICK_MENU_MAX})${full?` — <b style="color:var(--loss);">وصلت الحد، شيل واحد عشان تضيف غيره</b>`:""}:</p>
    <div class="payroll-chips" style="margin-bottom:10px;">${chosen || `<span class="sub">ما فيه اختصارات — اختر من تحت.</span>`}</div>
    <p class="sub" style="margin:0 0 8px;">الشاشات المتاحة لدور <b>${role}</b> حسب صلاحياته:</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;">${groupsHtml || `<p class="sub">${q?"ما فيه شاشة بهذا الاسم.":"هذا الدور ما عنده أي شاشات مفعّلة بالصلاحيات."}</p>`}</div>`;
  refreshLucideIcons();
  const search = $("qmEditorSearch");
  search.addEventListener("input", ()=>{ qmEditorQuery = search.value; const pos = search.selectionStart; renderQuickMenuEditor(); const s2 = $("qmEditorSearch"); s2.focus(); s2.setSelectionRange(pos,pos); });
  document.querySelectorAll(".qm-pick").forEach(cb=> cb.addEventListener("change", ()=> toggleQuickPick(cb.dataset.role, cb.dataset.tab, cb.checked)));
}
function toggleQuickPick(role, tab, on){
  const allowed = (state.permissions[role]?.tabs)||[];
  const list = (state.quickMenus[role]||[]).filter(t=> allowed.includes(t));
  if(on){
    if(list.length >= QUICK_MENU_MAX){ showToast(`أقصى ${QUICK_MENU_MAX} اختصارات بالقائمة السريعة`); renderQuickMenuEditor(); return; }
    if(!list.includes(tab)) list.push(tab);
  }
  state.quickMenus[role] = on ? list : list.filter(t=> t!==tab);
  saveState(); renderAll(); renderQuickMenuEditor();
}
let navDrawerActiveGroup = null;
function renderNavDrawer(){
  const container = $("navDrawerContent");
  if(!container) return;
  const activeTab = document.querySelector(".tab-btn.active")?.dataset.tab;

  // level 2: showing one group's tabs, with a back button
  if(navDrawerActiveGroup){
    const group = NAV_GROUPS.find(g=>g.title===navDrawerActiveGroup);
    if(!group){ navDrawerActiveGroup=null; return renderNavDrawer(); }
    const items = group.items.map(it=>{
      const srcBtn = document.querySelector(`.tab-btn[data-tab="${it.tab}"]`);
      if(!srcBtn || srcBtn.style.display==="none") return "";
      const isActive = it.tab===activeTab;
      return `<button type="button" class="drawer-item" data-tab="${it.tab}" style="display:flex;align-items:center;gap:10px;width:100%;text-align:right;padding:11px 12px;border-radius:10px;border-right:3px solid ${group.color};border-top:1px solid ${isActive?"var(--gold)":"transparent"};border-bottom:1px solid ${isActive?"var(--gold)":"transparent"};border-left:1px solid ${isActive?"var(--gold)":"transparent"};background:${isActive?"var(--surface2)":"transparent"};color:${isActive?"var(--gold-soft)":"var(--ivory)"};font-family:inherit;font-size:14px;cursor:pointer;margin-bottom:4px;"><i data-lucide="${navIcon(it.tab)}" style="width:16px;height:16px;"></i> ${it.label}</button>`;
    }).join("");
    container.innerHTML = `<button type="button" id="navDrawerBackBtn" style="display:flex;align-items:center;gap:6px;background:none;border:none;color:var(--gold-soft);font-family:inherit;font-size:14px;cursor:pointer;margin-bottom:14px;padding:4px 0;">رجوع لكل الأقسام</button>
      <div style="font-size:13px;color:${group.color};margin-bottom:8px;font-weight:700;padding:6px 10px;background:${group.color}22;border-radius:8px;">${group.title}</div>
      ${items || `<p class="sub">ما فيه شاشات متاحة بهذا القسم.</p>`}`;
    refreshLucideIcons();
    $("navDrawerBackBtn").addEventListener("click", ()=>{ navDrawerActiveGroup=null; renderNavDrawer(); });
    container.querySelectorAll(".drawer-item").forEach(btn=> btn.addEventListener("click", async ()=>{
      if(btn.dataset.tab==="invoice" && editingId){
        closeNavDrawer();
        const wantsLeave = await showConfirm("عندك فاتورة قيد التعديل. تبي تطلع منها وتبدأ فاتورة جديدة؟ أي تغيير لسا ما حفظته بينحذف.");
        if(!wantsLeave) return;
        switchTab(btn.dataset.tab);
        return;
      }
      switchTab(btn.dataset.tab); closeNavDrawer();
    }));
    return;
  }

  // level 1: just the group names (trees) — tapping one opens its own screen (level 2 above)
  const groupsHtml = NAV_GROUPS.map(group=>{
    const visibleCount = group.items.filter(it=>{
      const srcBtn = document.querySelector(`.tab-btn[data-tab="${it.tab}"]`);
      return srcBtn && srcBtn.style.display!=="none";
    }).length;
    if(!visibleCount) return "";
    return `<button type="button" class="drawer-group-btn" data-group="${group.title}" style="display:flex;align-items:center;justify-content:space-between;width:100%;text-align:right;padding:14px 14px;border-radius:12px;border:1px solid ${group.color}55;border-right:4px solid ${group.color};background:${group.color}18;color:var(--ivory);font-family:inherit;font-size:15px;font-weight:700;cursor:pointer;margin-bottom:10px;">
      <span>${group.title}</span><span style="color:${group.color};font-size:18px;">‹</span>
    </button>`;
  }).join("");
  container.innerHTML = groupsHtml || `<p class="sub">ما فيه عناصر متاحة.</p>`;
  container.querySelectorAll(".drawer-group-btn").forEach(btn=> btn.addEventListener("click", ()=>{
    navDrawerActiveGroup = btn.dataset.group; renderNavDrawer();
  }));
}
function openNavDrawer(){ navDrawerActiveGroup=null; renderNavDrawer(); $("navDrawerOverlay").classList.remove("hidden"); }
function closeNavDrawer(){ $("navDrawerOverlay").classList.add("hidden"); }
// all the shop's data lives in one Firestore document, and Firestore refuses a document over 1 MiB —
// past that every save fails. The manager sees how full it is, what takes the room, and a warning early
const STATE_DOC_LIMIT_BYTES = 1048576;
function stateSizeBytes(obj){ try{ return new TextEncoder().encode(JSON.stringify(obj||state)).length; }catch(e){ return 0; } }
// what goes into shop/state itself: the type libraries (with their pictures) live in catalog/ once it's in use
function mainDocCopy(){ return mainDocOf(state); }
// the fullest shard document (customers / live invoices), as {doc, bytes}
function largestShard(){
  let best = {doc:"", bytes:0};
  SHARD_SPECS.forEach(spec=>{ if(!shardDocsOf(spec).length) return;
    const parts = shardItemsOf(spec, state[spec.key]||[]);
    Object.keys(parts).forEach(d=>{ const b = stateSizeBytes(parts[d]); if(b > best.bytes) best = {doc:d, bytes:b}; }); });
  return best;
}
// how full the fullest document is (main or shard), in % of the limit
function dataFullPct(){ return Math.max(stateSizeBytes(mainDocCopy()), largestShard().bytes) / STATE_DOC_LIMIT_BYTES * 100; }
function renderStateSizeMeter(){
  const el = $("stateSizeMeter"); if(!el || !currentUser || currentUser.role!=="مدير") return;
  const doc = mainDocCopy(), mainUsed = stateSizeBytes(doc), shard = largestShard();
  const split = Object.keys(shardSaved).length > 0;
  const used = Math.max(mainUsed, shard.bytes), pct = used/STATE_DOC_LIMIT_BYTES*100;
  const color = pct>=85 ? "var(--loss)" : pct>=70 ? "var(--warn)" : "var(--profit)";
  const parts = Object.keys(doc).map(k=>[k, stateSizeBytes(doc[k])]).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const LABELS = {invoices:"فواتير التفصيل", customers:"المستفيدين والمقاسات", salesInvoices:"فواتير المبيعات", purchases:"المشتريات (مع صورها)", auditLog:"سجل التدقيق", itemCards:"الأصناف", settings:"الإعدادات (مع الشعار والصور)", payrollLedger:"الرواتب", expenses:"المصروفات", decisions:"الإشعارات", mailRequests:"طلبات البريد", deletedInvoicesLog:"الفواتير المحذوفة", garmentTypes:"أنواع الثياب (مع صورها)", collarTypes:"أنواع الياقة (مع صورها)", cufflinkTypes:"أنواع الكبك (مع صورها)"};
  el.innerHTML = `<p style="margin:0 0 6px;">${split ? `أكبر سجل مستخدم <b style="color:${color};">${(used/1024).toFixed(0)} كيلوبايت</b> من ${(STATE_DOC_LIMIT_BYTES/1024).toFixed(0)} (${pct.toFixed(0)}%)` : `مستخدم <b style="color:${color};">${(used/1024).toFixed(0)} كيلوبايت</b> من ${(STATE_DOC_LIMIT_BYTES/1024).toFixed(0)} (${pct.toFixed(0)}%)`}</p>
    ${split ? `<p class="sub" style="margin:0 0 6px;">البيانات مقسّمة على أكثر من سجل، وكل سجل له حده: السجل الرئيسي ${(mainUsed/1024).toFixed(0)} ك.ب، وأكبر سجل للمستفيدين أو الفواتير ${(shard.bytes/1024).toFixed(0)} ك.ب. المستفيدين على ${shardDocsOf(SHARD_SPECS[0]).length} سجلات، والفواتير الشغالة سجلين لكل شهر.</p>` : ""}
    <div style="height:10px;background:var(--surface3);border-radius:6px;overflow:hidden;"><div style="height:100%;width:${Math.min(100,pct).toFixed(1)}%;background:${color};"></div></div>
    <p class="sub" style="margin:6px 0 2px;">أكبر الأجزاء: ${parts.map(([k,b])=>`${LABELS[k]||k} ${(b/1024).toFixed(0)} ك.ب`).join("، ")}</p>
    <p class="sub" style="margin:2px 0;">${pct>=70 ? `<b style="color:${color};">قربت البيانات من الحد — لما توصل 100% يوقف الحفظ. انقل الفواتير المنتهية للأرشيف من الزر تحت.</b>` : (split ? "كل سجل حده 1 ميجابايت تقريباً — تنبيه يطلع لك إذا وصل أي سجل 70%." : "كل بيانات المحل محفوظة بسجل واحد حده 1 ميجابايت تقريباً — تنبيه يطلع لك إذا وصلت 70%.")}</p>
    <p class="sub" style="margin:8px 0 4px;">الأرشيف: <b>${Object.keys(archiveIndex).length}</b> فاتورة و<b>${Object.keys(notifArchiveIndex).length}</b> إشعار محفوظة بسجلات منفصلة — تظهر بكل الشاشات والتقارير عادي، وتنتقل للأرشيف تلقائياً لما يفتح المدير البرنامج (الفواتير المنتهية بالأشهر المقفلة، والإشعارات الأقدم من ${NOTIF_ARCHIVE_DAYS} يوم). جاهز للأرشفة الحين: <b>${archivableInvoices().length}</b> فاتورة (أشهر مقفلة، كل ثيابها مسلّمة أو ملغية، وما عليها مبلغ).</p>
    <button class="btn btn-ghost btn-sm" onclick="archiveFinishedInvoices()" ${archivableInvoices().length?"":"disabled"}>نقل الفواتير المنتهية للأرشيف</button>`;
}
// invoices that can move to the archive: their month is closed and they are finished — every thobe
// delivered or cancelled, nothing left to pay, no customer debt riding on them
function archivableInvoices(){
  return state.invoices.filter(inv=> !archiveIndex[inv.id] && isMonthClosed(inv.originMonth)
    && inv.garments.every(g=> g.status==="تسليم" || g.status==="ملغي")
    && invoiceRemaining(inv) <= 0.01
    && !inv.garments.some(g=> g.creditDelivered && (g.creditAmount||0)-(g.creditPaid||0) > 0.01));
}
async function archiveFinishedInvoices(){
  if(!currentUser || currentUser.role!=="مدير"){ showToast("الأرشفة للمدير فقط"); return; }
  if(catalogDenied){ showToast("الأرشفة تحتاج قواعد Firestore المحدّثة (مجموعة catalog) — انشرها أول"); return; }
  const list = archivableInvoices();
  if(!list.length){ showToast("ما فيه فواتير منتهية بالأشهر المقفلة تنقل للأرشيف"); return; }
  const months = [...new Set(list.map(i=>i.originMonth))].sort();
  if(!await showConfirm(`نقل ${list.length} فاتورة منتهية (${months.map(monthDisplay).join("، ")}) للأرشيف؟ تبقى ظاهرة بكل الشاشات والتقارير والبحث مثل ما هي — بس تنحفظ بسجل منفصل عشان تفضى مساحة.`)) return;
  const prevIndex = {...archiveIndex};
  assignToArchive(list, archiveIndex, state.invoices, "archive-", i=>i.originMonth);
  if(await saveState()){
    logAudit("invoices_archived", {count:list.length, months});
    showToast(`انتقلت ${list.length} فاتورة للأرشيف`);
  } else { archiveIndex = prevIndex; }
  renderStateSizeMeter();
}
// one archive document per month, split if a month is too big for one (Firestore's 1 MiB)
function assignToArchive(items, index, all, prefix, monthOf){
  const months = [...new Set(items.map(monthOf))].sort();
  months.forEach(m=>{
    const base = prefix+m; let part = 0, doc = base, size = stateSizeBytes(all.filter(x=>index[x.id]===doc));
    items.filter(x=>monthOf(x)===m).forEach(x=>{
      const sz = stateSizeBytes(x);
      if(size + sz > 800*1024){ part++; doc = base+"-"+part; size = stateSizeBytes(all.filter(y=>index[y.id]===doc)); }
      index[x.id] = doc; size += sz;
    });
  });
}
// notifications older than this many days move to the archive (they still show in the mail box)
const NOTIF_ARCHIVE_DAYS = 45;
function archivableNotifications(){
  const cut = new Date(serverNowMs ? serverNowMs() : Date.now()); cut.setDate(cut.getDate()-NOTIF_ARCHIVE_DAYS);
  const cutStr = cut.toISOString().slice(0,10);
  return (state.decisions||[]).filter(x=> x.id && !notifArchiveIndex[x.id] && /^\d{4}-\d{2}-\d{2}/.test(x.date||"") && x.date < cutStr);
}
// runs by itself when a manager opens the app: finished invoices of closed months and old notifications
// move to their archive documents, so the shop document keeps room without anyone remembering to do it
async function autoArchiveIfNeeded(){
  if(!currentUser || currentUser.role!=="مدير" || catalogDenied || pendingSaves>0) return;
  const invs = archivableInvoices(), notifs = archivableNotifications();
  if(!invs.length && !notifs.length) return;
  const prevInv = {...archiveIndex}, prevNotif = {...notifArchiveIndex};
  if(invs.length) assignToArchive(invs, archiveIndex, state.invoices, "archive-", i=>i.originMonth);
  if(notifs.length) assignToArchive(notifs, notifArchiveIndex, state.decisions, "narchive-", x=>x.date.slice(0,7));
  if(await saveState()){
    logAudit("auto_archived", {invoices:invs.length, notifications:notifs.length});
    renderStateSizeMeter();
  } else { archiveIndex = prevInv; notifArchiveIndex = prevNotif; }
}
// once a day, a manager is told when the data is getting near the limit
function warnStateSizeIfNeeded(){
  if(!currentUser || currentUser.role!=="مدير") return;
  const pct = dataFullPct();
  if(pct < 70) return;
  const key = "stateSizeWarned:"+todayStr();
  try{ if(localStorage.getItem(key)) return; localStorage.setItem(key,"1"); }catch(e){}
  showToast(`تنبيه: بيانات المحل وصلت ${pct.toFixed(0)}% من الحد المسموح — انقل الفواتير المنتهية للأرشيف من «حجم بيانات المحل» بالإعدادات`);
}
function isMonthClosed(m){ return state.closingReports.some(r=>r.monthLabel===m); }


// ---------------- employee pickers as name buttons ----------------
// Every place that picks an employee (a <select>, or a search box with a list of names) is shown as a row
// of name buttons instead of a drop-down. The original control stays in the page, hidden, and keeps
// working as before: a button sets its value and fires the same input/change events typing would.
const NAME_PICKER_SELECTOR = [
  "#tailorReportSelect", "#myDailyUser", "#auditFilterUser", "#rpTailor", 'select[id^="rpt-"]', "select.qc-responsible",
  "#returnResponsibleSearch", "#mailReturnResponsibleSearch", "#mailAdvanceEmployeeSearch", "#bonusEmployeeSearch",
  "#newSubBoxOwnerSearch", "#transferToUserSearch",
].join(",");
function namePickerOptions(el){
  if(el.tagName==="SELECT") return [...el.options].map(o=>({v:o.value, t:o.textContent.trim()}));
  const dl = el.list || (el.getAttribute("list") && document.getElementById(el.getAttribute("list")));
  return dl ? [...dl.options].map(o=>({v:o.value, t:o.value})) : [];
}
function renderNamePicker(el){
  const opts = namePickerOptions(el);
  const sig = el.value + "\u0001" + el.disabled + "\u0001" + opts.map(o=>o.v+"\u0002"+o.t).join("\u0003");
  if(el._namePickerSig===sig && el._namePickerBar && el._namePickerBar.isConnected) return;
  el._namePickerSig = sig;
  let bar = el._namePickerBar;
  if(!bar || !bar.isConnected){
    bar = document.createElement("div"); bar.className = "name-chips";
    el.insertAdjacentElement("afterend", bar); el._namePickerBar = bar;
    el.style.display = "none";
    bar.addEventListener("click", ev=>{
      const btn = ev.target.closest("button[data-v]"); if(!btn || el.disabled) return;
      // a search box (no empty choice of its own): pressing the picked name again clears it
      el.value = (el.tagName!=="SELECT" && el.value===btn.dataset.v) ? "" : btn.dataset.v;
      el.dispatchEvent(new Event("input", {bubbles:true}));
      el.dispatchEvent(new Event("change", {bubbles:true}));
      renderNamePicker(el);
    });
  }
  if(!opts.length){ bar.innerHTML = `<span class="sub" style="font-size:12px;">ما فيه أسماء</span>`; return; }
  bar.innerHTML = opts.map(o=>{
    const u = state && state.users ? state.users.find(x=>x.username===o.v) : null;
    const label = o.v==="" ? o.t.replace(/^-+\s*|\s*-+$/g,"") : (u ? u.username : o.t);
    return `<button type="button" class="name-chip${o.v===el.value?" active":""}" data-v="${esc(o.v)}"${el.disabled?" disabled":""}>${esc(label)}${u?`<small>${esc(u.role)}</small>`:""}</button>`;
  }).join("");
}
function enhanceNamePickers(){
  if(typeof document==="undefined") return;
  document.querySelectorAll(NAME_PICKER_SELECTOR).forEach(el=>{ try{ renderNamePicker(el); }catch(e){ console.error("name picker", e); } });
}
if(typeof document!=="undefined" && typeof MutationObserver!=="undefined"){
  let namePickerQueued = false;
  new MutationObserver(()=>{
    if(namePickerQueued) return; namePickerQueued = true;
    requestAnimationFrame(()=>{ namePickerQueued = false; enhanceNamePickers(); });
  }).observe(document.body, {childList:true, subtree:true});
  // a value set from code (not by a click) still shows on the buttons
  document.addEventListener("change", ev=>{ if(ev.target && ev.target.matches && ev.target.matches(NAME_PICKER_SELECTOR)) renderNamePicker(ev.target); }, true);
}
// a button that opens/closes one part of a page (the button stays highlighted while it's open)
function toggleSection(btn, id){
  const el = document.getElementById(id); if(!el) return;
  const open = el.style.display==="none";
  el.style.display = open ? "" : "none";
  if(btn) btn.classList.toggle("active", open);
}

// ---- design (A) everywhere: a «كاش + شبكة» pair of fields becomes «كاش / شبكة» buttons and one amount.
// The original two fields stay (hidden) and are filled from it, so every screen's own code reads them as before.
const PAY_PAIR_SPECS = [
  {cash:"#saleCash", net:()=>$("saleNetwork"), netOnly:()=>[$("saleCardType")]},
  {cash:"#rpPayCash", net:()=>$("rpPayNet"), netOnly:()=>[$("rpPayRec"), $("rpPayCard")]},
  {cash:"#legDeliverAmountInput", net:()=>$("legDeliverNetworkInput"), netOnly:()=>[]},
  {cash:"#distPayCash", net:()=>$("distPayNetwork"), netOnly:()=>[$("distPayReceipt"), $("distPayCard")]},
  {cash:"#quickPayCash", net:()=>$("quickPayNetwork"), netOnly:()=>[$("quickPayReceipt"), $("quickPayCard")]},
  {cash:'input[id^="rpp-"][id$="-Cash"]', net:c=>$(c.id.replace(/-Cash$/,"-Net")), netOnly:c=>[$(c.id.replace(/-Cash$/,"-Rec")), $(c.id.replace(/-Cash$/,"-Card"))]},
  {cash:"input.debt-cash", net:c=>{ const b = c.closest(".row-3"); return b && b.querySelector(".debt-network"); }, netOnly:c=>{ const b = c.closest(".row-3"); return b ? [b.querySelector(".debt-card"), b.querySelector(".debt-receipt")] : []; }},
];
const enhancedPayPairs = [];
function enhancePayPairs(){
  PAY_PAIR_SPECS.forEach(spec=>{
    document.querySelectorAll(spec.cash).forEach(cash=>{
      if(cash.dataset.paySeg) return;
      const net = spec.net(cash); if(!net) return;
      const cf = cash.closest(".field"), nf = net.closest(".field"); if(!cf || !nf) return;
      cash.dataset.paySeg = "1";
      const netOnly = (spec.netOnly(cash)||[]).filter(Boolean).map(x=> x.closest(".field") || x);
      const num = v=> parseFloat(v)||0;
      let mode = num(net.value)>0 && num(cash.value)>0 ? "both" : num(net.value)>0 ? "network" : "cash";
      const segF = document.createElement("div"); segF.className = "field pay-seg-field";
      // «كاش + شبكة»: a customer paying part cash and part card in one go — both fields shown as before
      segF.innerHTML = `<label>طريقة الدفع</label><div class="pay-seg"><button type="button" data-m="cash">كاش</button><button type="button" data-m="network">شبكة</button><button type="button" data-m="both">كاش + شبكة</button></div>`;
      const amtF = document.createElement("div"); amtF.className = "field";
      amtF.innerHTML = `<label>المبلغ (ريال)</label><input type="number" min="0" step="0.01" placeholder="0" class="pay-amount">`;
      const amt = amtF.querySelector("input");
      amt.value = mode==="network" ? (num(net.value)||"") : (num(cash.value)||"");
      cf.parentNode.insertBefore(segF, cf); cf.parentNode.insertBefore(amtF, cf);
      cf.style.display = "none"; nf.style.display = "none";
      const fire = el=>{ el.dispatchEvent(new Event("input", {bubbles:true})); el.dispatchEvent(new Event("change", {bubbles:true})); };
      const push = ()=>{ if(mode==="both") return; const v = amt.value; cash.value = mode==="cash" ? v : ""; net.value = mode==="network" ? v : (net.defaultValue==="0" ? "0" : ""); fire(cash); fire(net); };
      const paint = ()=>{
        segF.querySelectorAll("button").forEach(b=> b.classList.toggle("on", b.dataset.m===mode));
        amtF.style.display = mode==="both" ? "none" : "";
        cf.style.display = mode==="both" ? "" : "none"; nf.style.display = mode==="both" ? "" : "none";
        netOnly.forEach(el=>{ if(el) el.style.display = mode==="cash" ? "none" : ""; });
      };
      segF.querySelectorAll("button").forEach(b=> b.addEventListener("click", ()=>{
        const was = mode; mode = b.dataset.m;
        // carry what was typed into the new choice
        if(mode==="both" && was!=="both"){ /* the two fields already hold it */ }
        else if(was==="both"){ amt.value = (num(cash.value)+num(net.value)) || ""; }
        paint(); push(); }));
      amt.addEventListener("input", push);
      paint();
      enhancedPayPairs.push({cash, net, amt, isBoth:()=>mode==="both"});
    });
  });
}
// a «طريقة السداد» drop-down (كاش / شبكة) shown as the same two buttons; the drop-down keeps the value
function enhancePayMethodSelects(){
  document.querySelectorAll("select.od-settle-method").forEach(sel=>{
    if(sel.dataset.paySeg) return; sel.dataset.paySeg = "1";
    const seg = document.createElement("div"); seg.className = "pay-seg";
    seg.innerHTML = [...sel.options].map(o=>`<button type="button" data-v="${o.value}">${o.textContent}</button>`).join("");
    const paint = ()=> seg.querySelectorAll("button").forEach(b=> b.classList.toggle("on", b.dataset.v===sel.value));
    seg.querySelectorAll("button").forEach(b=> b.addEventListener("click", ()=>{ sel.value = b.dataset.v; sel.dispatchEvent(new Event("change", {bubbles:true})); paint(); }));
    sel.style.display = "none"; sel.parentNode.insertBefore(seg, sel); paint();
  });
}
// search in the debts screens: by the person's name, mobile or invoice number. A card that does not match is
// hidden; the cards are not redrawn, so what the search showed is the same as what was there
function applyDebtSearch(input){
  const list = document.getElementById(input.dataset.target); if(!list) return;
  const q = normArabic(input.value);
  const digits = input.value.replace(/\s+/g,"");
  list.querySelectorAll(":scope > .garment-card, .debt-group").forEach(card=>{
    const text = normArabic(card.innerText);
    const hit = !q || text.includes(q) || (digits && /^\d+$/.test(digits) && card.innerText.replace(/\s+/g,"").includes(digits));
    card.style.display = hit ? "" : "none";
  });
}
if(typeof window!=="undefined") window.addEventListener("DOMContentLoaded", ()=>{
  document.querySelectorAll(".debt-search").forEach(inp=>{
    inp.addEventListener("input", ()=> applyDebtSearch(inp));
    // the list is redrawn after each save or payment, so the search is applied again to what is shown
    const list = document.getElementById(inp.dataset.target);
    if(list) new MutationObserver(()=>{ if(inp.value) applyDebtSearch(inp); }).observe(list, {childList:true});
  });
});
// the boxes and transfer screen: a row of icons at the top; each icon opens only its own part
const BAL_TAB_KEY = "balTab";
function setBalTab(t){
  const tabs = document.querySelectorAll("#balTabs .bal-ic");
  if(!tabs.length) return;
  tabs.forEach(b=> b.classList.toggle("on", b.dataset.t===t));
  document.querySelectorAll("#tab-balances .bal-sec").forEach(sec=>{ sec.style.display = sec.dataset.sec===t ? "" : "none"; });
  ["balPanelBoxes","balPanelTransfer"].forEach(id=>{
    const panel = document.getElementById(id); if(!panel) return;
    const any = [...panel.querySelectorAll(".bal-sec")].some(sec=> sec.style.display!=="none");
    panel.style.display = any ? "" : "none";
  });
  try{ localStorage.setItem(BAL_TAB_KEY, t); }catch(e){}
}
if(typeof window!=="undefined") window.addEventListener("DOMContentLoaded", ()=>{
  document.querySelectorAll("#balTabs .bal-ic").forEach(b=> b.addEventListener("click", ()=> setBalTab(b.dataset.t)));
  let start = "boxes";
  try{ const v = localStorage.getItem(BAL_TAB_KEY); if(v) start = v; }catch(e){}
  setBalTab(start);
});
// the boxes and transfer screen: the drop-downs for choosing a box or a transfer target become buttons with
// icons (💵 cash, 💳 network, 👤 a person); the select stays in the page, hidden, and keeps the same value
const BOX_BUTTON_SELECTS = ["boxStmtBox","transferFromBox","transferToMyBox","transferToKind"];
function boxButtonIcon(label, value){
  if(value==="mine") return "🗂";
  if(value==="other") return "👤";
  if(/شبكة/.test(label)) return "💳";
  if(/كاش/.test(label)) return "💵";
  return "🏦";
}
// boxes hidden from the statement picker: owner no longer on the team, or no movement recorded at all
function statementHiddenBoxIds(){
  const out = new Set();
  const used = new Set();
  try{ collectBoxMovements().forEach(m=>{ if(m.boxId) used.add(m.boxId); }); }catch(e){}
  (state.cashBoxes||[]).forEach(b=>{
    const gone = b.owner && b.owner!=="shop" && !(state.users||[]).some(u=>u.username===b.owner);
    if(gone || !used.has(b.id)) out.add(b.id);
  });
  return out;
}
function enhanceBoxButtons(){
  BOX_BUTTON_SELECTS.forEach(id=>{
    const sel = document.getElementById(id); if(!sel) return;
    const opts = [...sel.options];
    const sig = opts.map(o=>o.value+"\u0001"+o.textContent).join("\u0002");
    let seg = sel._boxSeg;
    if(!seg || !seg.isConnected){
      seg = document.createElement("div"); seg.className = "box-seg";
      sel.parentNode.insertBefore(seg, sel); sel._boxSeg = seg; sel.style.display = "none";
    }
    if(seg.dataset.sig !== sig){
      seg.dataset.sig = sig;
      // the statement picker hides boxes of people no longer on the team and boxes with no movement;
      // they gather behind one "صناديق أخرى" button
      const hideSet = sel.id==="boxStmtBox" ? statementHiddenBoxIds() : new Set();
      // in the statement picker each box shows the amount it holds (the same figure as the boxes page)
      const boxLabel = o=>{ if(sel.id!=="boxStmtBox") return esc(o.textContent); const b = findCashBox(o.value); return esc(o.textContent) + (b ? ` — ${fmtSar(boxTotal(b))} ﷼` : ""); };
      const chip = o=>`<button type="button" data-v="${esc(o.value)}"${hideSet.has(o.value)?" hidden class=\"box-hid\"":""}><i>${boxButtonIcon(o.textContent, o.value)}</i><span>${boxLabel(o)}</span></button>`;
      const nHid = opts.filter(o=>hideSet.has(o.value)).length;
      seg.innerHTML = opts.map(chip).join("") + (nHid ? `<button type="button" class="box-more-btn"><i>🗂</i><span>صناديق أخرى (${nHid})</span></button>` : "");
      const more = seg.querySelector(".box-more-btn");
      if(more) more.addEventListener("click", ()=>{ seg.querySelectorAll(".box-hid").forEach(h=> h.hidden = !h.hidden); });
      seg.querySelectorAll("button[data-v]").forEach(b=> b.addEventListener("click", ()=>{
        sel.value = b.dataset.v; sel.dispatchEvent(new Event("change", {bubbles:true}));
        paintBoxSeg(sel);
      }));
    }
    paintBoxSeg(sel);
  });
}
function paintBoxSeg(sel){
  const seg = sel._boxSeg; if(!seg) return;
  seg.querySelectorAll("button").forEach(b=> b.classList.toggle("on", b.dataset.v===sel.value));
}
// a screen that empties its fields after a payment (without re-drawing them) empties the amount too
setInterval(()=>{
  for(let i=enhancedPayPairs.length-1;i>=0;i--){
    const p = enhancedPayPairs[i];
    if(!p.cash.isConnected){ enhancedPayPairs.splice(i,1); continue; }
    if(p.isBoth() || document.activeElement===p.amt || p.amt.value==="") continue;
    if(!(parseFloat(p.cash.value)>0) && !(parseFloat(p.net.value)>0)) p.amt.value = "";
  }
}, 700);
if(typeof window!=="undefined" && window.MutationObserver){
  let payScan = 0;
  new MutationObserver(()=>{ if(payScan) return; payScan = requestAnimationFrame(()=>{ payScan = 0; enhancePayPairs(); enhancePayMethodSelects(); enhanceBoxButtons(); }); }).observe(document.documentElement, {childList:true, subtree:true});
  window.addEventListener("DOMContentLoaded", ()=>{ enhancePayPairs(); enhancePayMethodSelects(); enhanceBoxButtons(); });
}
