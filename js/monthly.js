/* WealthMan — Monthly Investment stats (Dec 9 2026): how much invested per month, by class / type / security */
DL.register('monthly', function () {
  const el = document.getElementById('panel-monthly'), money = DL.money, fmt = DL.fmt;
  const K = 'wm_mon_opt'; let O = {}; try { O = JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch (e) {}
  O = Object.assign({ by: 'cls', years: null, cls: '', type: '', view: 'm' }, O);
  const save = () => localStorage.setItem(K, JSON.stringify(O));
  const T = DL.allTrades().filter(t => DL.isBuy(t) && t.iso_date && !/^(SWI)$/i.test(t.type || '')).map(t => {
    const v = (+t.total_thb) || (DL.usdToThb(+t.total_usd || 0, t.iso_date) || 0);
    return { d: String(t.iso_date).slice(0, 10), v, cls: DL.clsLabel(t.asset_class) || 'Other', type: DL.typeOf(t.security) || 'ไม่ระบุ', sec: t.security || '-' };
  }).filter(x => x.v > 0);
  const allY = [...new Set(T.map(x => x.d.slice(0, 4)))].sort();
  if (!Array.isArray(O.years)) O.years = allY.slice(-1);
  const years = O.years.filter(y => allY.includes(y));
  const clsL = [...new Set(T.map(x => x.cls))].sort(), typeL = [...new Set(T.filter(x => !O.cls || x.cls === O.cls).map(x => x.type))].sort();
  const F = T.filter(x => years.includes(x.d.slice(0, 4)) && (!O.cls || x.cls === O.cls) && (!O.type || x.type === O.type));
  const keyOf = x => O.by === 'cls' ? x.cls : O.by === 'type' ? x.type : x.sec;
  const per = x => O.view === 'y' ? x.d.slice(0, 4) : x.d.slice(0, 7);
  // periods: every month of selected years (incl. zero months) up to today
  const now = new Date().toISOString().slice(0, 7);
  const P = O.view === 'y' ? years.slice().sort() : [].concat(...years.slice().sort().map(y => Array.from({ length: 12 }, (_, i) => y + '-' + String(i + 1).padStart(2, '0')))).filter(p => p <= now);
  const G = {}, tot = {}; F.forEach(x => { const g = keyOf(x), p = per(x); (G[g] = G[g] || {})[p] = (G[g][p] || 0) + x.v; tot[p] = (tot[p] || 0) + x.v; });
  const groups = Object.keys(G).sort((a, b) => Object.values(G[b]).reduce((s, v) => s + v, 0) - Object.values(G[a]).reduce((s, v) => s + v, 0));
  const sum = F.reduce((s, x) => s + x.v, 0), act = P.filter(p => tot[p]).length, best = P.reduce((m, p) => (tot[p] || 0) > (tot[m] || 0) ? p : m, P[0]);
  const lbl = p => O.view === 'y' ? p : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+p.slice(5) - 1] + ' ' + p.slice(2, 4);
  const pill = (on, attr, txt) => `<button ${attr} style="height:28px;padding:0 12px;border-radius:14px;font-size:12px;cursor:pointer;border:1px solid var(--primary);${on ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)'}">${txt}</button>`;
  const sel = (id, list, v, all) => `<select id="${id}" style="height:30px;border:1px solid var(--border);border-radius:8px;padding:0 8px;background:var(--surface);color:var(--text);font:inherit;font-size:12px"><option value="">${all}</option>${list.map(x => `<option${x === v ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
  const kp = (l, v, u, n) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}${u ? ` <span class="unit">${u}</span>` : ''}</div>${n ? `<div class="kpi-note" style="font-size:11px;color:var(--muted)">${n}</div>` : ''}</div>`;
  el.innerHTML = `<div class="top"><div><h1>Monthly Investment</h1><div class="sub">เงินลงทุนที่ซื้อเพิ่มในแต่ละเดือน (THB · USD แปลงตามเรทวันซื้อ · ไม่รวมโอนเข้า/ขาย)</div></div></div>
    <div class="card" style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="font-size:12px;color:var(--muted);width:56px">มุมมอง</span>${pill(O.view === 'm', 'data-view="m"', 'รายเดือน')}${pill(O.view === 'y', 'data-view="y"', 'รายปี')}
        <span style="width:1px;height:18px;background:var(--border);margin:0 6px"></span><span style="font-size:12px;color:var(--muted)">แยกตาม</span>${pill(O.by === 'cls', 'data-by="cls"', 'ชนิดสินทรัพย์')}${pill(O.by === 'type', 'data-by="type"', 'Type')}${pill(O.by === 'sec', 'data-by="sec"', 'หลักทรัพย์')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="font-size:12px;color:var(--muted);width:56px">ปี</span>${['All:all', '3Y:3', '5Y:5'].map(s => { const [l, v] = s.split(':'); return `<button data-yq="${v}" style="height:26px;padding:0 10px;border-radius:13px;font-size:11px;cursor:pointer;border:1px solid var(--border);background:var(--surface);color:var(--text2)">${l}</button>`; }).join('')}
        <span style="width:1px;height:18px;background:var(--border);margin:0 4px"></span>${allY.map(y => pill(years.includes(y), `data-y="${y}"`, y)).join('')}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="font-size:12px;color:var(--muted);width:56px">กรอง</span>${sel('monCls', clsL, O.cls, 'All classes')}${sel('monType', typeL, O.type, 'All types')}</div></div>
    <div class="kpis" style="margin-top:12px">${kp('ลงทุนรวม', money(sum, 0), 'THB', years.join(', ') || '—')}${kp(O.view === 'y' ? 'เฉลี่ย/ปี' : 'เฉลี่ย/เดือน', money(P.length ? sum / P.length : 0, 0), 'THB', 'นับทุก' + (O.view === 'y' ? 'ปี' : 'เดือน') + 'ที่เลือก')}${kp(O.view === 'y' ? 'ปีที่ลงทุน' : 'เดือนที่ลงทุน', act + ' / ' + P.length, '', '')}${kp('สูงสุด', best && tot[best] ? money(tot[best], 0) : '—', best && tot[best] ? 'THB' : '', best && tot[best] ? lbl(best) : '')}</div>
    <div class="card" style="margin-top:12px"><div id="monChart" style="height:340px"></div></div>
    <div class="card" style="margin-top:12px"><h2>ตาราง${O.view === 'y' ? 'รายปี' : 'รายเดือน'}</h2><div style="overflow-x:auto"><table class="rpt" id="monTbl"><thead><tr><th style="text-align:left;position:sticky;left:0;background:var(--surface)">${O.by === 'cls' ? 'ชนิด' : O.by === 'type' ? 'Type' : 'หลักทรัพย์'}</th>${P.map(p => `<th style="text-align:right;white-space:nowrap">${lbl(p)}</th>`).join('')}<th style="text-align:right">รวม</th><th style="text-align:right">%</th></tr></thead><tbody>` +
      groups.map(g => { const s = Object.values(G[g]).reduce((a, b) => a + b, 0); return `<tr><td style="text-align:left;white-space:nowrap;position:sticky;left:0;background:var(--surface)">${g}</td>${P.map(p => `<td style="text-align:right">${G[g][p] ? money(G[g][p], 0) : '<span style="color:var(--muted)">-</span>'}</td>`).join('')}<td style="text-align:right;font-weight:600">${money(s, 0)}</td><td style="text-align:right">${sum ? fmt(s / sum * 100, 1) : 0}%</td></tr>`; }).join('') +
      `<tr style="font-weight:700"><td style="text-align:left;position:sticky;left:0;background:var(--surface)">รวม</td>${P.map(p => `<td style="text-align:right">${tot[p] ? money(tot[p], 0) : '-'}</td>`).join('')}<td style="text-align:right">${money(sum, 0)}</td><td style="text-align:right">100%</td></tr></tbody></table></div></div>`;
  const C = DL.C, priv = DL.isPrivate(), top = groups.slice(0, 12), rest = groups.slice(12);
  const series = top.map(g => ({ name: g, data: P.map(p => +(G[g][p] || 0).toFixed(0)) }));
  if (rest.length) series.push({ name: 'อื่นๆ (' + rest.length + ')', data: P.map(p => rest.reduce((s, g) => s + (G[g][p] || 0), 0)) });
  const avg = P.length ? sum / P.length : 0;
  Highcharts.chart('monChart', { chart: { type: 'column', backgroundColor: 'transparent', style: { fontFamily: C('--font') } }, title: { text: null }, credits: { enabled: false },
    xAxis: { categories: P.map(lbl), labels: { style: { color: C('--text2'), fontSize: '11px' } } },
    yAxis: { title: { text: null }, labels: { enabled: !priv, style: { color: C('--text2') } }, gridLineColor: C('--border-light'), stackLabels: { enabled: !priv && P.length <= 24, format: '{total:,.0f}', style: { fontSize: '10px', color: C('--text2'), textOutline: 'none' } },
      plotLines: avg ? [{ value: avg, color: '#f59e0b', dashStyle: 'ShortDash', width: 1.5, zIndex: 5, label: { text: priv ? 'เฉลี่ย' : 'เฉลี่ย ' + fmt(avg, 0), style: { color: '#f59e0b', fontSize: '11px' } } }] : [] },
    tooltip: { shared: true, enabled: !priv, valueDecimals: 0, valueSuffix: ' ฿', footerFormat: '<b>รวม {point.total:,.0f} ฿</b>' },
    plotOptions: { column: { stacking: 'normal', borderWidth: 0, borderRadius: 2 } },
    colors: ['#9333ea', '#3b82f6', '#f59e0b', '#22c55e', '#ef4444', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#8b5cf6', '#14b8a6', '#64748b', '#a3a3a3'], series });
  const rerun = () => { save(); panelsRerun(); };
  function panelsRerun() { const m = document.querySelector('.main'), sm = m ? m.scrollTop : 0, sw = window.scrollY; DL.refreshAll ? DL.refreshAll() : 0; const b = () => { if (m) m.scrollTop = sm; window.scrollTo(0, sw); }; b(); requestAnimationFrame(b); }
  el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { O.view = b.dataset.view; rerun(); });
  el.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { O.by = b.dataset.by; rerun(); });
  el.querySelectorAll('[data-y]').forEach(b => b.onclick = () => { const y = b.dataset.y; O.years = years.includes(y) ? years.filter(x => x !== y) : years.concat(y); rerun(); });
  el.querySelectorAll('[data-yq]').forEach(b => b.onclick = () => { const q = b.dataset.yq; O.years = q === 'all' ? allY : allY.slice(-(+q)); rerun(); });
  el.querySelector('#monCls').onchange = e => { O.cls = e.target.value; O.type = ''; rerun(); };
  el.querySelector('#monType').onchange = e => { O.type = e.target.value; rerun(); };
});
