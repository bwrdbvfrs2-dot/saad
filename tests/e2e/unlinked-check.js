const {open, login} = require('./harness');
const EMAIL = 'ghost.test@example.com', PASS = 'ghostpass1';
(async()=>{
  // 1) a Firebase account that has no matching person in the shop data
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email:EMAIL, password:PASS, returnSecureToken:true})});
  console.log('AUTH_USER_CREATED', r.status);
  // 2) a username record for it, written by the manager's session on the emulator
  let s = await open(); let p = s.p; await login(p, 'admin', 'admin123');
  await p.evaluate(async(email)=>{ await db.collection('usernames').doc('ghost').set({authEmail: email}); }, EMAIL);
  await s.b.close();
  // 3) normal sign-in with the username and password
  s = await open(); p = s.p;
  await p.waitForSelector('#loginUser', {state:'visible', timeout:60000});
  await p.fill('#loginUser','ghost'); await p.fill('#loginPass', PASS);
  await p.click('#loginBtn');
  await p.waitForTimeout(12000);
  const a = await p.evaluate(()=>({app: !document.querySelector('#app')?.classList.contains('hidden'), formVisible: (()=>{const el=document.querySelector('#loginUser'); return !!el && el.offsetParent!==null;})(), err: (document.querySelector('#loginErr')||{}).textContent||'', fbUser: !!(fbAuth.currentUser)}));
  console.log('TYPED_LOGIN', JSON.stringify(a));
  // 4) reload after a Firebase sign-in that has no shop account: must show the form, not the app
  await p.evaluate(async(args)=>{ await fbAuth.signInWithEmailAndPassword(args.email, args.pass); }, {email:EMAIL, pass:PASS});
  await p.reload({waitUntil:'load'});
  await p.waitForTimeout(12000);
  const b = await p.evaluate(()=>({app: !document.querySelector('#app')?.classList.contains('hidden'), formVisible: (()=>{const el=document.querySelector('#loginUser'); return !!el && el.offsetParent!==null;})(), err: (document.querySelector('#loginErr')||{}).textContent||'', fbUser: !!(fbAuth.currentUser)}));
  console.log('AFTER_RELOAD', JSON.stringify(b));
  await s.b.close();
})().catch(e=>{ console.error('ERR', e.message); process.exit(1); });
