// Profit-basis cases: each case builds its own small set of invoices in the emulator, then checks
// that collected profit, invoiced profit and the gap between them agree (gap = remaining owed + older collections/refunds).
const {open, login} = require('./harness');

(async()=>{
  const s = await open(); const p = s.p; await login(p, 'admin', 'admin123');
  const cases = [
    {name:'1. عربون قبل القص', month:'2026-10', build:`
      state.invoices.push(I({originMonth:'2026-10', date:'2026-10-05', garments:[G({price:300, status:'قص', cutDate:'2026-11-05'})], payments:[{date:'2026-10-05', cash:100, network:0, discount:0}]}));`},
    {name:'2. دفعة على فاتورة قديمة', month:'2026-10', build:`
      state.invoices.push(I({originMonth:'2026-09', date:'2026-09-03', garments:[G({price:300, status:'قص', cutDate:'2026-09-10'})], payments:[{date:'2026-09-03', cash:100, network:0, discount:0},{date:'2026-10-10', cash:200, network:0, discount:0}]}));`},
    {name:'3. مرتجع من شهر سابق', month:'2026-10', build:`
      const old = I({originMonth:'2026-09', date:'2026-09-03', garments:[G({price:300, status:'قص', cutDate:'2026-09-10'})], payments:[{date:'2026-09-03', cash:300, network:0, discount:0}]});
      state.invoices.push(old);
      state.invoiceReturns.push({id:newId(), invoiceId:old.id, invoiceNumber:old.number, reason:'t', refundAmount:100, boxId:null, lostCost:0, date:'2026-10-12', recordedBy:'admin'});`},
    {name:'4a. ضريبة، الأسعار شاملة', month:'2026-10', vat:true, incl:true, build:`
      state.invoices.push(I({originMonth:'2026-10', date:'2026-10-02', garments:[G({price:115, status:'قص', cutDate:'2026-10-03'})], payments:[{date:'2026-10-02', cash:115, network:0, discount:0}]}));`},
    {name:'4b. ضريبة، الأسعار غير شاملة', month:'2026-10', vat:true, incl:false, build:`
      state.invoices.push(I({originMonth:'2026-10', date:'2026-10-02', garments:[G({price:100, status:'قص', cutDate:'2026-10-03'})], payments:[{date:'2026-10-02', cash:115, network:0, discount:0}]}));`},
    {name:'5. خصم', month:'2026-10', build:`
      state.invoices.push(I({originMonth:'2026-10', date:'2026-10-02', garments:[G({price:300, status:'قص', cutDate:'2026-10-03'})], payments:[{date:'2026-10-02', cash:200, network:0, discount:50}]}));`},
    {name:'6. إلغاء ثوب بعد عربون في شهر سابق', month:'2026-10', build:`
      state.invoices.push(I({originMonth:'2026-09', date:'2026-09-03', garments:[G({price:200, status:'ملغي', cancelledDate:'2026-10-10'}), G({price:100, status:'جديد'})], payments:[{date:'2026-09-03', cash:150, network:0, discount:0}]}));`},
    {name:'6b. إلغاء ثوب انقص بعد عربون (العربون يبقى للمحل)', month:'2026-10', build:`
      state.invoices.push(I({originMonth:'2026-09', date:'2026-09-03', garments:[G({price:200, status:'ملغي', cutDate:'2026-09-20', cancelledDate:'2026-10-10'}), G({price:100, status:'جديد'})], payments:[{date:'2026-09-03', cash:150, network:0, discount:0}]}));`},
    {name:'7. تكاليف (بند ثابت)', month:'2026-10', fixed:[{id:'f1', label:'إيجار', amount:600}], build:`
      state.invoices.push(I({originMonth:'2026-10', date:'2026-10-02', garments:[G({price:300, status:'قص', cutDate:'2026-10-03'})], payments:[{date:'2026-10-02', cash:300, network:0, discount:0}]}));`},
  ];

  const header = `
    window.__reset = (c)=>{
      state.invoices=[]; state.invoiceReturns=[];
      state.settings.vatEnabled=!!c.vat; state.settings.vatRate=15; state.settings.pricesIncludeVat=c.incl!==false;
      state.settings.fixedItems=c.fixed||[];
    };
    window.G = (o)=>Object.assign({status:"جديد", price:0, hasEmbroidery:false, itemCardId:null, cutDate:null, cancelledDate:null, readyDate:null, tailorCompletedDate:null}, o);
    window.I = (o)=>Object.assign({id:newId(), number:"T"+Math.random().toString(36).slice(2,7), date:"2026-10-01", originMonth:"2026-10", customerName:"x", garments:[], payments:[]}, o);
  `;
  await p.evaluate(header);

  const rows = [];
  for(const c of cases){
    const r = await p.evaluate(({c})=>{
      window.__reset(c);
      try{ eval(c.build); } catch(e){ return {error: e.message}; }
      const f = computeMonthlyFinancials(c.month);
      return {profit:f.profit, invoiced:f.profitInvoiced, gap:f.profitGapActual, expected:f.profitGapExpected, ok:f.profitCheckOk, reasons:f.profitReasons.map(x=>x.text+' ('+(Math.round(x.amount*100)/100)+')')};
    }, {c:{month:c.month, vat:c.vat, incl:c.incl, fixed:c.fixed, build:c.build}});
    rows.push({name:c.name, ...r});
    if(r.reasons) console.log('   أسباب نقص الربح ('+c.name+'): '+(r.reasons.join(' | ')||'لا يوجد'));
  }

  console.log('\n| الحالة | ربح المقبوض | ربح المفوتر | الفرق | المتوقع | النتيجة |');
  console.log('|---|---|---|---|---|---|');
  let allOk = true;
  for(const r of rows){
    if(r.error){ console.log(`| ${r.name} | خطأ: ${r.error} | | | | ✗ |`); allOk=false; continue; }
    if(!r.ok) allOk=false;
    console.log(`| ${r.name} | ${r.profit.toFixed(2)} | ${r.invoiced.toFixed(2)} | ${r.gap.toFixed(2)} | ${r.expected.toFixed(2)} | ${r.ok?'✓ مطابق':'✗ غير مطابق'} |`);
  }
  console.log(allOk ? '\nكل الحالات مطابقة.' : '\nفيه حالات غير مطابقة.');
  await s.b.close();
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
