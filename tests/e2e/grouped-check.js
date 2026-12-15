// one invoice with three ready thobes (9 days) and one more invoice with a thobe still in cutting:
// each list shows one row per invoice, and the cutting thobe is not in the stuck lists
const {open, login} = require('./harness');
(async()=>{
  const s = await open(); const p = s.p; await login(p,'admin','admin123');
  const r = await p.evaluate(()=>{
    const ago = n=>{ const d=serverDate(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
    const m = todayStr().slice(0,7);
    const gar = (st,rd,cut)=>({status:st, price:100, readyDate:rd, cutDate:cut, fabricType:'قماش', hasEmbroidery:false, itemCardId:null, cancelledDate:null, tailorCompletedDate:null});
    state.invoices=[
      {id:newId(), number:'G-A', date:ago(12), originMonth:m, customerName:'عميل أ', customerMobile:'0500000011', garments:[gar('جاهز',ago(9),ago(12)), gar('جاهز',ago(9),ago(12)), gar('جاهز',ago(9),ago(12))], payments:[]},
      {id:newId(), number:'G-B', date:ago(3), originMonth:m, customerName:'عميل ب', customerMobile:'0500000012', garments:[gar('قص',null,ago(2))], payments:[]}
    ];
    const out = {};
    renderPendingList();
    out.stuckListRows = [...document.querySelectorAll('#pendingBody tr')].map(tr=>tr.innerText.replace(/\s+/g,' ').trim());
    renderOverdueDashboard('overdueDashboard', false);
    out.overdueText = ($('overdueDashboard')||{}).innerText ? $('overdueDashboard').innerText.replace(/\s+/g,' ').slice(0,400) : 'no element';
    renderStuckInvoicesReportInto('sensitiveStuckInvoicesView');
    out.stuckReportText = ($('sensitiveStuckInvoicesView')||{}).innerText ? $('sensitiveStuckInvoicesView').innerText.replace(/\s+/g,' ').slice(0,300) : 'no element';
    return out;
  });
  console.log(JSON.stringify(r,null,1));
  await s.b.close();
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
