// رسوم لوحة التحكم: تقرأ نفس الأرقام الظاهرة في «توزيع العمل الحالي» (ما تحسب شي جديد، ولا تغيّر البيانات)
(function(){
  const COLORS = ["#1F9D5C","#2F6FB0","#E0872E","#7D5FB0","#DC3545","#8EA0C4"];
  let lastKey = null;
  function esc2(s){ return String(s).replace(/[&<>"]/g, ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[ch]); }
  // ألوان المراحل ثابتة حسب المرحلة (تم التسليم أخضر)
  const STAGE_COLORS = {"تحت القيد الجديد":"#DC3545","تم القص":"#E0872E","تم التفصيل":"#F2C200","جاهز للتسليم":"#7BC96F","تم التسليم":"#1F7A46"};
  function stageColor(label, i){ return STAGE_COLORS[label] || COLORS[i%COLORS.length]; }
  function readStages(){
    return Array.from(document.querySelectorAll("#dashboardWorkDistribution .report-card")).map(c=>({
      label: (c.querySelector(".badge")||{}).textContent || "",
      value: parseInt((c.querySelector(".amt")||{}).textContent, 10) || 0
    }));
  }
  function draw(){
    const bars = document.getElementById("dcBars"), donut = document.getElementById("dcDonut");
    if(!bars || !donut) return;
    const data = readStages();
    const key = JSON.stringify(data);
    if(key === lastKey) return;
    lastKey = key;
    if(!data.length){ bars.innerHTML = '<p class="sub">ما فيه بيانات بعد</p>'; donut.innerHTML = ""; return; }
    const total = data.reduce((a,d)=>a+d.value, 0);
    const max = Math.max(1, ...data.map(d=>d.value));
    bars.innerHTML = data.map((d,i)=>`<div class="dc-bar-row"><span class="dc-bar-lbl">${esc2(d.label)}</span><div class="dc-bar-track"><i style="width:${(d.value/max*100).toFixed(1)}%;background:${stageColor(d.label,i)}"></i></div><b>${d.value}</b></div>`).join("");
    const R = 52, C = 2*Math.PI*R; let off = 0;
    const segs = total ? data.map((d,i)=>{
      const len = d.value/total*C;
      const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${COLORS[i%COLORS.length]}" stroke-width="18" stroke-dasharray="${len} ${C-len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
      off += len; return s;
    }).join("") : "";
    donut.innerHTML = `<div class="dc-donut-wrap"><svg viewBox="0 0 140 140" width="160" height="160" role="img" aria-label="توزيع الثياب حسب المرحلة"><circle r="${R}" cx="70" cy="70" fill="none" stroke="#E3E5E8" stroke-width="18"/>${segs}</svg><div class="dc-center"><b>${total}</b><span>ثوب</span></div></div>
      <ul class="dc-legend">${data.map((d,i)=>`<li><i style="background:${COLORS[i%COLORS.length]}"></i>${esc2(d.label)}<b>${d.value}</b></li>`).join("")}</ul>`;
  }

  // الإحصائيات المالية: نفس شكل الرسوم، تقرأ البطاقات الظاهرة (المبيعات والتكاليف والربح)
  let lastFin = null;
  function numFrom(el){ const t = ((el||{}).textContent||"").replace(/,/g,""); const m = t.match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : 0; }
  function readMoney(){
    const cards = Array.from(document.querySelectorAll("#sensitiveStatsGrid .stat-card"));
    const pick = pre => { const c = cards.find(c=> ((c.querySelector(".lbl")||{}).textContent||"").startsWith(pre)); return c ? numFrom(c.querySelector(".val")) : 0; };
    return { sales: pick("إجمالي المبيعات"), cost: pick("إجمالي التكاليف"), profit: pick("صافي الأرباح") };
  }
  function drawFin(){
    const bars = document.getElementById("finBars"), donut = document.getElementById("finDonut");
    if(!bars || !donut) return;
    const m = readMoney();
    const key = JSON.stringify(m);
    if(key === lastFin) return;
    lastFin = key;
    const rows = [["إجمالي المبيعات", m.sales, COLORS[0]], ["إجمالي التكاليف", m.cost, COLORS[2]], ["صافي الأرباح", m.profit, COLORS[1]]];
    const max = Math.max(1, ...rows.map(r=>Math.abs(r[1])));
    bars.innerHTML = rows.map(r=>`<div class="dc-bar-row"><span class="dc-bar-lbl">${esc2(r[0])}</span><div class="dc-bar-track"><i style="width:${(Math.abs(r[1])/max*100).toFixed(1)}%;background:${r[2]}"></i></div><b>${Math.round(r[1])} ﷼</b></div>`).join("");
    const cost = Math.max(0, m.cost), profit = Math.max(0, m.profit);
    const total = m.sales > 0 ? m.sales : (cost + profit);
    const parts = [["التكاليف", cost, COLORS[2]], ["الربح", profit, COLORS[1]], ["الباقي", Math.max(0, total - cost - profit), "#E3E5E8"]];
    const R = 52, C = 2*Math.PI*R; let off = 0;
    const segs = total > 0 ? parts.map(p=>{ const len = p[1]/total*C; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${p[2]}" stroke-width="18" stroke-dasharray="${len} ${C-len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return s; }).join("") : "";
    donut.innerHTML = `<div class="dc-donut-wrap"><svg viewBox="0 0 140 140" width="160" height="160" role="img" aria-label="حصة التكاليف والربح من المبيعات"><circle r="${R}" cx="70" cy="70" fill="none" stroke="#E3E5E8" stroke-width="18"/>${segs}</svg><div class="dc-center"><b>${Math.round(total)}</b><span>﷼ مبيعات</span></div></div>
      <ul class="dc-legend">${parts.map(p=>`<li><i style="background:${p[2]}"></i>${esc2(p[0])}<b>${Math.round(p[1])} ﷼</b></li>`).join("")}</ul>`;
  }

  // تقرير النمو: بطاقات الأرقام الكبيرة فوق (من آخر شهر مقفل، للقراءة بس)
  let lastGrowth = null;
  function growthKpis(){
    const el = document.getElementById("growthKpis");
    if(!el || !state || !Array.isArray(state.closingReports) || !state.closingReports.length) return;
    const rs = state.closingReports.slice().sort((a,b)=> String(a.monthLabel).localeCompare(String(b.monthLabel)));
    const last = rs[rs.length-1], prev = rs[rs.length-2];
    const key = JSON.stringify([last.monthLabel, last.invoicedTotal, last.garmentCount, last.profitCollected, prev && prev.invoicedTotal]);
    if(key === lastGrowth) return;
    lastGrowth = key;
    const growth = prev && prev.invoicedTotal ? ((last.invoicedTotal - prev.invoicedTotal) / prev.invoicedTotal * 100) : null;
    const card = (cls, icon, lbl, val, sub) => `<div class="kpi-card ${cls}"><div class="kpi-top"><div class="kpi-icon"><i>${icon}</i></div><div class="kpi-lbl">${esc2(lbl)}</div></div><div class="kpi-val">${val}</div>${sub?`<div class="kpi-sub">${esc2(sub)}</div>`:""}</div>`;
    el.innerHTML =
      card("c-sales","﷼","مبيعات آخر شهر مقفل", Math.round(last.invoicedTotal)+" ﷼", last.monthLabel) +
      card("c-count","ث","ثياب آخر شهر مقفل", (last.garmentCount||0)+" ثوب", last.monthLabel) +
      card("c-ready","﷼","صافي آخر شهر مقفل", Math.round(last.profitCollected)+" ﷼", last.monthLabel) +
      card("c-progress","%","نمو المبيعات عن الشهر اللي قبله", growth===null ? "—" : (growth>=0?"+":"")+growth.toFixed(1)+"%", prev ? prev.monthLabel+" ← "+last.monthLabel : "ما فيه شهر قبله");
  }

  // تقرير النمو: رسوم أعمدة شهرية وربعية وسنوية، تجمع أرقام الأشهر المقفلة الموجودة (للقراءة بس)
  let lastGC = null;
  function barsHtml(data){
    const max = Math.max(1, ...data.map(d=>d.value));
    return data.map((d,i)=>`<div class="dc-bar-row"><span class="dc-bar-lbl">${esc2(d.label)}</span><div class="dc-bar-track"><i style="width:${(d.value/max*100).toFixed(1)}%;background:${COLORS[i%COLORS.length]}"></i></div><b>${Math.round(d.value)} ﷼</b></div>`).join("");
  }
  // أعمدة عمودية بحواف مدورة (شكل المعاينة)
  function vertBars(data){
    const W = Math.max(320, data.length*78), H = 260, pad = 34, n = data.length;
    const max = Math.max(1, ...data.map(d=>d.value));
    const bw = Math.min(56, (W-2*pad)/n*0.62), step = (W-2*pad)/n;
    const bars = data.map((d,i)=>{
      const h = (H-2*pad)*Math.max(0,d.value)/max, x = pad + i*step + (step-bw)/2, y = H-pad-h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="14" ry="14" fill="${COLORS[i%COLORS.length]}"/>`+
        `<text x="${(x+bw/2).toFixed(1)}" y="${(y-8).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="800" fill="#1B1F1E">${Math.round(d.value).toLocaleString("en-US")}</text>`+
        `<text x="${(x+bw/2).toFixed(1)}" y="${H-pad+18}" text-anchor="middle" font-size="11" fill="#5B625F">${esc2(d.label)}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="أعمدة"><line x1="${pad}" x2="${W-pad}" y1="${H-pad}" y2="${H-pad}" stroke="#E6E9EE"/>${bars}</svg>`;
  }
  function growthCharts(){
    const mEl=document.getElementById("gcMonthly"), qEl=document.getElementById("gcQuarterly"), yEl=document.getElementById("gcYearly");
    if(!mEl||!qEl||!yEl||!state||!Array.isArray(state.closingReports)||!state.closingReports.length) return;
    const rs = state.closingReports.slice().sort((a,b)=> String(a.monthLabel).localeCompare(String(b.monthLabel)));
    const key = JSON.stringify(rs.map(r=>[r.monthLabel,r.invoicedTotal]));
    if(key === lastGC) return;
    lastGC = key;
    const monthly = rs.slice(-6).map(r=>({label:r.monthLabel, value:Number(r.invoicedTotal)||0}));
    const q = {}, y = {};
    rs.forEach(r=>{
      const m = /^(\d{4})-(\d{2})$/.exec(r.monthLabel); if(!m) return;
      const yr = +m[1], qq = Math.ceil(+m[2]/3), qk = yr+" ربع "+qq;
      q[qk] = q[qk] || {value:0, n:0}; q[qk].value += Number(r.invoicedTotal)||0; q[qk].n++;
      y[yr] = y[yr] || {value:0, n:0}; y[yr].value += Number(r.invoicedTotal)||0; y[yr].n++;
    });
    const quarterly = Object.keys(q).sort().map(k=>({label:k + (q[k].n<3?" (ناقص)":""), value:q[k].value}));
    const yearly = Object.keys(y).sort().map(k=>({label:k + (y[k].n<12?" ("+y[k].n+" من 12)":""), value:y[k].value}));
    mEl.innerHTML = vertBars(monthly);
    qEl.innerHTML = quarterly.length ? vertBars(quarterly) : '<p class="sub">ما فيه أرباع مكتملة بعد</p>';
    yEl.innerHTML = yearly.length ? vertBars(yearly) : '<p class="sub">ما فيه سنوات بعد</p>';
  }
  setInterval(function(){ draw(); drawFin(); growthKpis(); growthCharts(); }, 1000);
})();
