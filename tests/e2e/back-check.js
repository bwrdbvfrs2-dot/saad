// after «خروج», open another page and come back with the browser's «back»: does the shop show without signing in?
const {open, login} = require('./harness');
(async()=>{
  for(const [u,pw] of [['admin','admin123'],['cash1','cash1pass1'],['tail1','tail1pass1']]){
    const s = await open(); const p = s.p;
    await login(p, u, pw);
    await p.click('#logoutBtn'); await p.waitForTimeout(2500);
    await p.goto('http://127.0.0.1:5555/index.html?visit=2', {waitUntil:'load'}); await p.waitForTimeout(3000);
    await p.goBack({waitUntil:'load', timeout:15000}).catch(()=>{});
    await p.waitForTimeout(6000);
    const st = await p.evaluate(()=>({fb: fbAuth.currentUser ? fbAuth.currentUser.email : null, appVisible: !document.querySelector('#app')?.classList.contains('hidden'), form: (()=>{ const el=document.querySelector('#loginUser'); return !!el && el.offsetParent!==null; })()}));
    console.log('BACK', u, JSON.stringify(st));
    await s.b.close();
  }
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
