// A signed-in employee presses «خروج». For each role: is Firebase signed out, does a reload keep the login screen,
// what does the browser «back» button show, and does the next employee on the same device see the previous one's access.
const {open, login} = require('./harness');
const ROLES = [['admin','admin123','مدير'],['acc1','acc1pass1','محاسب'],['cash1','cash1pass1','كاشير'],['tail1','tail1pass1','خياط']];
const state = (p)=> p.evaluate(()=>({
  fbUser: fbAuth.currentUser ? fbAuth.currentUser.email : null,
  appVisible: !document.querySelector('#app')?.classList.contains('hidden'),
  formVisible: (()=>{ const el=document.querySelector('#loginUser'); return !!el && el.offsetParent!==null; })(),
  who: (document.querySelector('#curUserLbl')||{}).textContent || ''
}));
(async()=>{
  const rows = [];
  for(const [u,pw,roleAr] of ROLES){
    const s = await open(); const p = s.p;
    await login(p, u, pw);
    const signedIn = await state(p);
    await p.click('#logoutBtn'); await p.waitForTimeout(2500);
    const afterOut = await state(p);
    await p.reload({waitUntil:'load'}); await p.waitForTimeout(8000);
    const afterReload = await state(p);
    let back = 'no previous page';
    try{ const r = await p.goBack({waitUntil:'load', timeout:8000}); if(r){ await p.waitForTimeout(3000); const st = await state(p); back = `page changed; app visible=${st.appVisible}, firebase user=${st.fbUser}`; } }catch(e){ back = 'no previous page'; }
    rows.push({role: roleAr, signedIn: signedIn.who, fbAfterLogout: afterOut.fbUser, appAfterLogout: afterOut.appVisible, afterReload: `form=${afterReload.formVisible}, app=${afterReload.appVisible}, fb=${afterReload.fbUser}`, back});
    await s.b.close();
  }
  // the next employee on the same device: admin signs out, then the cashier signs in on the same page
  const s = await open(); const p = s.p;
  await login(p, 'admin', 'admin123'); await p.click('#logoutBtn'); await p.waitForTimeout(2500);
  await login(p, 'cash1', 'cash1pass1');
  const second = await p.evaluate(()=>({who:(document.querySelector('#curUserLbl')||{}).textContent||'', adminTabVisible: (()=>{ const el=document.querySelector('.tab-btn[data-tab="report-shopDebts"]'); return !!el && el.style.display!=='none' && el.offsetParent!==null; })(), payrollBtnVisible: (()=>{ const el=document.getElementById('payrollToggleBtn'); return !!el && el.style.display!=='none'; })()}));
  await s.b.close();
  console.log('ROLE_CHECKS', JSON.stringify(rows, null, 1));
  console.log('SECOND_EMPLOYEE', JSON.stringify(second));
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
