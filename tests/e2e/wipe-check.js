// after «خروج» the page's memory holds no records; the next employee gets the shop data from the server again
const {open, login} = require('./harness');
(async()=>{
  const s = await open(); const p = s.p;
  await login(p, 'admin', 'admin123');
  await p.evaluate(()=>{ state.customers.push({id:newId(), code:'C1', name:'عميل', mobile:'0500000001', openingDebt:0, loyaltyPoints:0, vip:false, individuals:[{name:'فرد', code:'C1-1', subCode:'C1-1'}]}); state.invoices.push({id:newId(), number:'W-1', date:todayStr(), originMonth:todayStr().slice(0,7), customerName:'عميل', customerMobile:'0500000001', garments:[{status:'قص', price:100, cutDate:todayStr(), fabricType:'x', hasEmbroidery:false, itemCardId:null}], payments:[]}); });
  const before = await p.evaluate(()=>({inv: state.invoices.length, cust: state.customers.length}));
  await p.click('#logoutBtn'); await p.waitForTimeout(2500);
  const after = await p.evaluate(()=>({inv: state.invoices.length, cust: state.customers.length, shopNameKept: !!state.settings, catalogKeys: Object.keys(catalogSaved).length}));
  await login(p, 'cash1', 'cash1pass1');
  const next = await p.evaluate(()=>({who: document.querySelector('#curUserLbl').textContent, inv: state.invoices.length, cust: state.customers.length}));
  console.log('WIPE', JSON.stringify({before, after, next}));
  await s.b.close();
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
