/* WealthMan — Dividends panel: บันทึกเงินปันผล (USD หุ้นต่างประเทศ + THB กองทุนไทย)
 * ข้อมูลหลักจาก window.INV_DIVIDENDS + รายการที่ import เพิ่มเก็บใน localStorage (dimelog_dividends_import)
 * รองรับ 2 สกุล (ccy = USD/THB) — ไม่แปลงข้ามสกุลตอนเก็บ · รวมยอดเป็นบาทด้วย FX สำหรับ KPI/เทียบ
 */
DL.register('dividends', function (payload) {
  const fmt = DL.fmt, money = DL.money, dmy = DL.dmy;
  const IMPORT_KEY = 'dimelog_dividends_import';
  const DELETED_KEY = 'dimelog_dividends_deleted';
  function loadDeleted() { try { return JSON.parse(localStorage.getItem(DELETED_KEY) || '[]') || []; } catch (e) { return []; } }
  function saveDeleted(a) { try { localStorage.setItem(DELETED_KEY, JSON.stringify(a || [])); } catch (e) {} }
  function keyOf(r) { return (r.security || '') + '|' + (r.pay_date || ''); }

  // schema (Excel template) — เพิ่ม ccy · amount เป็นตัวเลขสกุลตาม ccy
  const FIELDS = ['security', 'pay_date', 'ccy', 'gross', 'wht', 'fee', 'per_share', 'record_date', 'effective_date', 'note'];

  function baseRows() {
    const dd = (window.INV_DIVIDENDS && window.INV_DIVIDENDS.dividends) || [];
    return dd.slice();
  }
  function importedRows() {
    try { return JSON.parse(localStorage.getItem(IMPORT_KEY) || '[]') || []; } catch (e) { return []; }
  }
  function saveImported(rows) { try { localStorage.setItem(IMPORT_KEY, JSON.stringify(rows || [])); } catch (e) {} }

  function allRows() {
    const map = {};
    baseRows().forEach(d => { map[(d.security || '') + '|' + (d.pay_date || '')] = norm(d); });
    importedRows().forEach(d => { map[(d.security || '') + '|' + (d.pay_date || '')] = norm(d); });
    const del = loadDeleted();
    del.forEach(k => { delete map[k]; });
    return Object.values(map);
  }
  // รองรับทั้ง field ใหม่ (gross/wht/fee + ccy) และเก่า (gross_usd/wht_usd/fee_usd = USD)
  function pick(d, nw, old) { const v = d[nw] != null && d[nw] !== '' ? d[nw] : d[old]; return v; }
  function norm(d) {
    const ccy = (d.ccy || 'USD').toString().toUpperCase() === 'THB' ? 'THB' : 'USD';
    const gRaw = pick(d, 'gross', 'gross_usd'), wRaw = pick(d, 'wht', 'wht_usd'), fRaw = pick(d, 'fee', 'fee_usd');
    const g = +gRaw || 0;
    // THB (หุ้น/กองทุนไทย) ไม่ได้ใส่ WHT มา → ใช้ 10% อัตโนมัติ · ใส่ 0 เองได้ถ้ายกเว้นภาษี
    let w = (wRaw == null || wRaw === '') ? null : (+wRaw || 0);
    if (w == null && ccy === 'THB') w = +((+gRaw || 0) * 0.10).toFixed(2);
    const f = (fRaw == null || fRaw === '') ? null : (+fRaw || 0);
    const net = +(g - (w || 0) - (f || 0)).toFixed(4);
    return {
      security: d.security || '', pay_date: d.pay_date || '', ccy: ccy,
      gross: g, wht: w, fee: f, net: net,
      per_share: d.per_share == null || d.per_share === '' ? null : +d.per_share,
      record_date: d.record_date || '', effective_date: d.effective_date || '', note: d.note || '',
    };
  }
  // แปลงเป็นบาท (ตามวันจ่าย) — USD ใช้ FX, THB คงเดิม
  function toThb(v, r) { if (v == null) return null; return r.ccy === 'THB' ? v : DL.usdToThb(v, r.pay_date); }

  const DST = window.__divState || (window.__divState = { last: null, scroll: false, freeze: false, order: null });
  // fit table box to the visible screen (same as Transactions) — bottom scrollbar always visible
  function fitDivWrap() {
    const t = document.getElementById('divTable'); const w = t && t.parentElement; if (!w || !w.offsetParent) return;
    w.classList.add('div-wrap');
    w.style.height = Math.max(260, window.innerHeight - Math.max(w.getBoundingClientRect().top, 0) - 24) + 'px';
  }
  window.addEventListener('resize', fitDivWrap);
  let ROWS = allRows();
  let sortCol = 'pay_date', sortDir = -1;

  const kpiEl = document.getElementById('divKpis');
  const body = document.getElementById('divBody');
  const countEl = document.getElementById('divCount');
  const searchEl = document.getElementById('divSearch');
  const secEl = document.getElementById('divSec');
  const yearEl = document.getElementById('divYear');
  const ccyEl = document.getElementById('divCcy');
  const clsEl = document.getElementById('divClass');
  const typeEl = document.getElementById('divType');
  // security → asset_class map (ปันผลไม่มี asset_class ในตัว ต้อง lookup จาก trades)
  const SECCLS = {};
  (DL.allTrades ? DL.allTrades() : []).forEach(t => { if (t.security && !SECCLS[t.security]) SECCLS[t.security] = t.asset_class; });
  function secClass(sym) { return SECCLS[sym] || ''; }

  function divSecs() { return [...new Set(ROWS.map(r => r.security).filter(s => s && s !== '(TAF Fee)'))]; }
  function buildFilters() {
    if (clsEl) {
      const cur = clsEl.value;
      const classes = [...new Set(divSecs().map(secClass).filter(Boolean))].sort();
      clsEl.innerHTML = '<option value="">All classes</option>' + classes.map(c => `<option value="${c}">${DL.clsLabel(c)}</option>`).join('');
      if (cur && classes.includes(cur)) clsEl.value = cur;
    }
    if (typeEl) {
      const cur = typeEl.value, fc = clsEl ? clsEl.value : '';
      const types = [...new Set(divSecs().filter(s => !fc || secClass(s) === fc).map(s => DL.typeOf(s)).filter(Boolean))].sort();
      typeEl.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}">${t}</option>`).join('');
      if (cur && types.includes(cur)) typeEl.value = cur;
    }
    if (secEl) {
      const cur = secEl.value, fc = clsEl ? clsEl.value : '', ft = typeEl ? typeEl.value : '';
      const syms = divSecs().filter(s => (!fc || secClass(s) === fc) && (!ft || (DL.typeOf(s) || '') === ft)).sort();
      secEl.innerHTML = '<option value="">All securities</option>' + syms.map(s => `<option value="${s}">${s}</option>`).join('');
      if (cur && syms.includes(cur)) secEl.value = cur;
    }
    if (yearEl) {
      const cur = yearEl.value;
      yearEl.innerHTML = '<option value="">All years</option>' +
        [...new Set(ROWS.map(r => (r.pay_date || '').slice(0, 4)).filter(Boolean))].sort()
          .map(y => `<option value="${y}">${y}</option>`).join('');
      yearEl.value = cur;
    }
    if (ccyEl) {
      const cur = ccyEl.value;
      const ccys = [...new Set(ROWS.map(r => r.ccy).filter(Boolean))].sort();
      ccyEl.innerHTML = '<option value="">All currencies</option>' + ccys.map(c => `<option value="${c}">${c}</option>`).join('');
      ccyEl.value = cur;
    }
  }

  function current() {
    const q = (searchEl.value || '').trim().toLowerCase();
    const fs = secEl.value, fy = yearEl.value, fc = ccyEl ? ccyEl.value : '';
    const fcl = clsEl ? clsEl.value : '', ft = typeEl ? typeEl.value : '';
    let list = ROWS.filter(r => {
      if (r.security === '(TAF Fee)') return false;
      if (q && !DL.smatch(q, r.security)) return false;
      if (fcl && secClass(r.security) !== fcl) return false;
      if (ft && (DL.typeOf(r.security) || '') !== ft) return false;
      if (fs && r.security !== fs) return false;
      if (fy && (r.pay_date || '').slice(0, 4) !== fy) return false;
      if (fc && r.ccy !== fc) return false;
      return true;
    });
    const dir = sortDir;
    list.sort((a, b) => {
      let va = a[sortCol], vb = b[sortCol];
      if (sortCol === 'gross' || sortCol === 'wht' || sortCol === 'net' || sortCol === 'per_share')
        return ((va || 0) - (vb || 0)) * dir;
      va = (va || '').toString().toLowerCase(); vb = (vb || '').toString().toLowerCase();
      return va < vb ? -dir : va > vb ? dir : 0;
    });
    if (DST.freeze && DST.order) {
      const pos = {}; DST.order.forEach((k, i) => { pos[k] = i; });
      const P = r => (keyOf(r) in pos ? pos[keyOf(r)] : -1);
      list.sort((a, b) => P(a) - P(b));
    }
    DST.order = list.map(keyOf);
    return list;
  }

  function kpis(list) {
    // รวมแยกสกุล + รวมเป็นบาท
    let gUsd = 0, nUsd = 0, gThb = 0, nThb = 0, allNetThb = 0;
    list.forEach(r => {
      if (r.ccy === 'THB') { gThb += r.gross || 0; nThb += r.net || 0; }
      else { gUsd += r.gross || 0; nUsd += r.net || 0; }
      allNetThb += (toThb(r.net, r) || 0);
    });
    const nsym = new Set(list.map(r => r.security)).size;
    const card = (label, val, unit, note) => `<div class="kpi"><div class="label">${label}</div><div class="value">${val}${unit ? ` <span class="unit">${unit}</span>` : ''}</div>${note ? `<div class="kpi-note">${note}</div>` : ''}</div>`;
    const parts = [];
    if (gUsd) parts.push(card('ปันผลรวม (USD)', money(gUsd, 2), 'USD'));
    if (gThb) parts.push(card('ปันผลรวม (THB)', money(gThb, 2), 'THB'));
    parts.push(card('ปันผลสุทธิ รวมเป็นบาท', money(allNetThb, 0), 'THB', 'USD แปลงด้วย FX ตามวันจ่าย'));
    parts.push(card('หลักทรัพย์จ่ายปันผล', nsym, 'ตัว'));
    kpiEl.innerHTML = parts.join('');
  }

  // ---- monthly dividend chart: per-year columns + monthly average line ----
  const DCK = 'dimelog_div_chart_years';
  function renderDivChart() {
    if (typeof Highcharts === 'undefined' || !kpiEl) return;
    let card = document.getElementById('divChartCard');
    if (!card) {
      card = document.createElement('div'); card.className = 'card'; card.id = 'divChartCard';
      card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">ปันผลรายเดือน (THB สุทธิ)</h2><span id="divMode" style="display:inline-flex;gap:4px"></span></div><div id="divChartYears" style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:10px 0 4px"></div><div id="divChart" style="height:280px"></div>';
      kpiEl.parentNode.insertBefore(card, kpiEl.nextSibling);
    }
    const fcl = clsEl ? clsEl.value : '', ft = typeEl ? typeEl.value : '', fs = secEl.value;
    const src = anaFilter(current());   // same filters as the table + Dec 11 hide-closed option
    const M = {};  // year -> [12]
    src.forEach(r => { const y = (r.pay_date || '').slice(0, 4), m = +(r.pay_date || '').slice(5, 7) - 1; if (!y || m < 0) return;
      (M[y] = M[y] || Array(12).fill(0))[m] += (r.ccy === 'THB' ? r.net : (toThb(r.net, r) || 0)); });
    const years = Object.keys(M).sort();
    let sel; try { sel = JSON.parse(localStorage.getItem(DCK) || 'null'); } catch (e) {}
    if (!Array.isArray(sel)) sel = years.slice(-2);
    sel = sel.filter(y => years.includes(y));
    const box = document.getElementById('divChartYears');
    box.innerHTML = ['All:all','3Y:3','5Y:5','None:none'].map(s => { const [l, v] = s.split(':'); return `<button data-yq="${v}" style="height:26px;padding:0 10px;border-radius:13px;font-size:11px;cursor:pointer;border:1px solid var(--border);background:var(--surface);color:var(--text2)">${l}</button>`; }).join('') +
      '<span style="width:1px;height:18px;background:var(--border);margin:0 4px"></span>' +
      years.map(y => { const on = sel.includes(y); return `<label style="display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:13px;font-size:12px;cursor:pointer;border:1px solid var(--primary);${on ? 'background:var(--primary);color:#fff' : 'color:var(--primary)'}"><input type="checkbox" data-y="${y}"${on ? ' checked' : ''} style="display:none">${y}</label>`; }).join('');
    box.onclick = e => { const q = e.target.dataset.yq; if (!q) return;
      const s = q === 'all' ? years : q === 'none' ? [] : years.slice(-(+q));
      localStorage.setItem(DCK, JSON.stringify(s)); render(); };
    box.onchange = () => { const s = [...box.querySelectorAll('input:checked')].map(i => i.dataset.y); localStorage.setItem(DCK, JSON.stringify(s)); render(); };
    const MODE = localStorage.getItem('wm_div_chart_mode') || 'm', md = document.getElementById('divMode');
    md.innerHTML = [['m', 'รายเดือน'], ['y', 'รายปี']].map(([k, l]) => `<button data-md="${k}" style="height:28px;padding:0 12px;border-radius:14px;font-size:12px;cursor:pointer;border:1px solid var(--primary);${MODE === k ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)'}">${l}</button>`).join(' ');
    md.onclick = e => { const k = e.target.dataset.md; if (!k) return; localStorage.setItem('wm_div_chart_mode', k); render(); };
    card.querySelector('h2').textContent = MODE === 'y' ? 'ปันผลรายปี (THB สุทธิ)' : 'ปันผลรายเดือน (THB สุทธิ)';
    if (MODE === 'y') { const priv = DL.isPrivate(), ys = sel.slice().sort(), tot = ys.map(y => +M[y].reduce((a, b) => a + b, 0).toFixed(2));
      Highcharts.chart('divChart', { chart: { backgroundColor: 'transparent' }, title: { text: null }, credits: { enabled: false }, legend: { enabled: false },
        xAxis: { categories: ys }, yAxis: { title: { text: null }, labels: { enabled: !priv } }, tooltip: { valueDecimals: 2, valueSuffix: ' ฿', enabled: !priv },
        plotOptions: { column: { borderRadius: 3, dataLabels: { enabled: !priv, format: '{y:,.0f}' } } },
        series: [{ type: 'column', name: 'ปันผลสุทธิ', data: tot, color: 'var(--primary)' }] }); return; }
    const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const avg = mon.map((_, i) => sel.length ? +(sel.reduce((s, y) => s + M[y][i], 0) / sel.length).toFixed(2) : 0);
    const priv = DL.isPrivate();
    Highcharts.chart('divChart', {
      chart: { backgroundColor: 'transparent' }, title: { text: null }, credits: { enabled: false },
      xAxis: { categories: mon }, yAxis: { title: { text: null }, labels: { enabled: !priv } },
      tooltip: { shared: true, valueDecimals: 2, valueSuffix: ' ฿', enabled: !priv },
      plotOptions: { column: { borderRadius: 3, groupPadding: 0.12 } },
      series: sel.map(y => ({ type: 'column', name: y, data: M[y].map(v => +v.toFixed(2)) }))
        .concat(sel.length ? [{ type: 'spline', name: sel.length > 1 ? 'เฉลี่ยรายเดือน' : 'เดือนนี้', data: avg, color: '#f59e0b', dashStyle: sel.length > 1 ? 'ShortDash' : 'Solid', marker: { radius: 3 }, visible: sel.length > 1 }] : []),
    });
  }

  // Dec 9 2026: SEC auto dividends = PENDING list, user confirms each (✓ adds as normal record, ✕ dismisses)
  function keepScroll(fn) { const m = document.querySelector('.main'), sm = m ? m.scrollTop : 0, sw = window.scrollY; fn();
    const back = () => { if (m) m.scrollTop = sm; window.scrollTo(0, sw); }; back(); requestAnimationFrame(back); setTimeout(back, 80); }
  function renderPending() {
    let box = document.getElementById('divPending');
    let A = null; try { A = JSON.parse(localStorage.getItem('wm_div_auto') || 'null'); } catch (e) {}
    let X = []; try { X = JSON.parse(localStorage.getItem('wm_div_auto_dismiss') || '[]') || []; } catch (e) {}
    const K = 'dimelog_dividends_import', cur = JSON.parse(localStorage.getItem(K) || '[]') || [], base = ((window.INV_DIVIDENDS || {}).dividends || []);
    const recs = base.concat(cur), near = d => recs.some(x => x.security === d.security && Math.abs(Date.parse(String(x.pay_date).slice(0, 10)) - Date.parse(d.pay_date)) < 20 * 864e5);
    const P = ((A && A.items) || []).filter(d => !X.includes(d.security + '|' + d.pay_date) && !near(d)).sort((a, b) => a.pay_date < b.pay_date ? 1 : -1);
    if (!P.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.id = 'divPending'; box.className = 'card'; box.style.borderColor = 'var(--warning,#f59e0b)'; kpiEl.parentNode.insertBefore(box, kpiEl.nextSibling); }
    box.innerHTML = `<style>#divPending th:nth-child(-n+2),#divPending td:nth-child(-n+2){text-align:left!important}#divPending table{width:100%}#divPending th,#divPending td{padding:6px 8px}#divPending td:last-child{width:1%;white-space:nowrap}#divPending td:last-child .btn{height:28px;min-width:0;padding:0 8px;font-size:12px}</style><h2 style="margin:0 0 6px">🔔 ปันผลกองทุนที่ยังไม่ได้บันทึก (${P.length})</h2><div class="sub" style="margin-bottom:8px">จาก ก.ล.ต. · ยอด = ปันผล/หน่วย × หน่วยที่ถือ · WHT 10% ประมาณ — เช็กกับ statement แล้วกด ✓ เพื่อบันทึก<br>💡 ไม่ต้องรีบ: รายการค้างไว้ได้ ไม่หายจนกว่าจะกด ✓ / ✕ หรือบันทึกเองใกล้วันเดียวกัน (±20 วัน) · ⚠ ถ้าขายกองนั้นหมด รายการค้างของกองนั้นจะหายไป — บันทึกก่อนขาย</div>
      <div style="overflow-x:auto"><table class="rpt"><thead><tr><th style="text-align:left">วันจ่าย</th><th style="text-align:left">กองทุน</th><th style="text-align:right">ต่อหน่วย</th><th style="text-align:right">หน่วย</th><th style="text-align:right">Gross</th><th style="text-align:right">WHT</th><th style="text-align:right">Net</th><th>ปิดสมุด</th><th></th></tr></thead><tbody>` +
      P.map((d, i) => `<tr><td style="text-align:left">${dmy(d.pay_date)}</td><td style="text-align:left;white-space:nowrap">${d.security}</td><td style="text-align:right">${fmt(d.per_share, 4)}</td><td style="text-align:right">${fmt(d.units, 4)}</td><td style="text-align:right">${money(d.gross, 2)}</td><td style="text-align:right">−${money(d.wht, 2)}</td><td style="text-align:right"><b>${money(d.net, 2)}</b></td><td>${dmy(d.record_date)}</td><td style="white-space:nowrap;text-align:right"><button class="btn secondary" data-ed="${i}" title="แก้ยอดแล้วบันทึก">✏️</button> <button class="btn" data-ok="${i}" title="บันทึก">✓</button> <button class="btn secondary" data-no="${i}" title="ไม่ใช่ / ข้าม">✕</button></td></tr>`).join('') + `</tbody></table></div>`;
    box.querySelectorAll('[data-ok]').forEach(b => b.onclick = () => { const d = P[+b.dataset.ok], L = JSON.parse(localStorage.getItem(K) || '[]') || [];
      L.push({ security: d.security, pay_date: d.pay_date, record_date: d.record_date, per_share: d.per_share, ccy: 'THB', gross: d.gross, wht: d.wht, fee: 0, net: d.net, note: 'ยืนยันจาก ก.ล.ต. (' + d.units + ' หน่วย)', source: 'confirmed' });
      localStorage.setItem(K, JSON.stringify(L)); DL.toast('บันทึก ' + d.security + ' ' + dmy(d.pay_date) + ' แล้ว'); keepScroll(() => { DL.refreshAll ? DL.refreshAll() : render(); }); });
    box.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { const d = Object.assign({}, P[+b.dataset.ed]);
      const g = prompt('Gross (ก่อนหักภาษี) — ' + d.security + ' ' + dmy(d.pay_date), d.gross); if (g == null) return;
      const n = prompt('Net (เงินเข้าจริง)', d.net); if (n == null) return;
      d.gross = +String(g).replace(/,/g, '') || 0; d.net = +String(n).replace(/,/g, '') || 0; d.wht = Math.round((d.gross - d.net) * 100) / 100;
      const L = JSON.parse(localStorage.getItem(K) || '[]') || [];
      L.push({ security: d.security, pay_date: d.pay_date, record_date: d.record_date, per_share: d.per_share, ccy: 'THB', gross: d.gross, wht: d.wht, fee: 0, net: d.net, note: 'ยืนยันจาก ก.ล.ต. (แก้ยอดเอง)', source: 'confirmed' });
      localStorage.setItem(K, JSON.stringify(L)); DL.toast('บันทึก ' + d.security + ' ' + dmy(d.pay_date) + ' แล้ว'); keepScroll(() => { DL.refreshAll ? DL.refreshAll() : render(); }); });
    box.querySelectorAll('[data-no]').forEach(b => b.onclick = () => { const d = P[+b.dataset.no]; X.push(d.security + '|' + d.pay_date); localStorage.setItem('wm_div_auto_dismiss', JSON.stringify(X)); keepScroll(renderPending); });
  }
  // Dec 11 2026: dividend analysis (moved from Dashboard/Analysis) — follows table filters + chart year ticks
  function renderAnalysis(list) {
    let box = document.getElementById('divAna');
    const ch = document.getElementById('divChartCard');
    if (!box) { box = document.createElement('div'); box.id = 'divAna'; (ch || kpiEl).parentNode.insertBefore(box, (ch || kpiEl).nextSibling); }
    const C = DL.C, priv = DL.isPrivate(), nT = r => r.ccy === 'THB' ? (+r.net || 0) : (toThb(r.net, r) || 0);
    const bySec = {}, byYear = {}, byMon = Array(12).fill(0), yrs = new Set();
    list.forEach(r => { const v = nT(r), y = String(r.pay_date || '').slice(0, 4), m = +String(r.pay_date || '').slice(5, 7) - 1; if (!y) return;
      const s = bySec[r.security] || (bySec[r.security] = { s: r.security, v: 0, n: 0, last: '', ccy: r.ccy }); s.v += v; s.n++; if (r.pay_date > s.last) s.last = r.pay_date;
      byYear[y] = (byYear[y] || 0) + v; if (m >= 0) byMon[m] += v; yrs.add(y); });
    // cost basis (THB) for yield on cost, from Holdings-like aggregation
    const inv = {}; DL.allTrades().forEach(t => { const v = (+t.total_thb) || (DL.usdToThb(+t.total_usd || 0, t.iso_date) || 0);
      if (DL.isBuy(t)) inv[t.security] = (inv[t.security] || 0) + v; });   // Dec 11 2026: yield on cost = dividends ÷ TOTAL BOUGHT (buy − sell broke for closed/partly-sold funds)
    const S = Object.values(bySec).map(o => Object.assign(o, { cost: Math.max(inv[o.s] || 0, 0), yoc: inv[o.s] > 0 ? o.v / inv[o.s] * 100 : null, avg: o.v / Math.max(1, new Set(list.filter(r => r.security === o.s).map(r => String(r.pay_date).slice(0, 4))).size) })).sort((a, b) => b.v - a.v);
    const tot = S.reduce((a, o) => a + o.v, 0), Y = Object.keys(byYear).sort(), nY = Math.max(1, Y.length);
    const yoy = Y.length > 1 ? (byYear[Y[Y.length - 1]] / (byYear[Y[Y.length - 2]] || 1) - 1) * 100 : null;
    const best = S.filter(o => o.yoc != null).sort((a, b) => b.yoc - a.yoc)[0], top = S[0];
    const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], bm = byMon.indexOf(Math.max(...byMon));
    const kp = (l, v, n, col) => `<div class="kpi"><div class="label">${l}</div><div class="value"${col ? ` style="color:${col}"` : ''}>${v}</div>${n ? `<div class="kpi-note" style="font-size:11px;color:var(--muted)">${n}</div>` : ''}</div>`;
    box.innerHTML = `<div class="card" style="margin-top:12px"><h2 style="margin:0 0 8px">📊 วิเคราะห์ปันผล <span class="hint" style="font-weight:400">ตามตัวกรองด้านล่าง · THB สุทธิ (USD แปลงตามวันจ่าย)</span></h2>
      <div class="kpis">${kp('เฉลี่ย/ปี', money(tot / nY, 0) + ' <span class="unit">THB</span>', nY + ' ปี · ≈ ' + money(tot / nY / 12, 0) + ' ฿/เดือน')}${kp('โตจากปีก่อน', yoy == null ? '—' : (yoy >= 0 ? '+' : '') + fmt(yoy, 1) + '%', Y.length > 1 ? Y[Y.length - 2] + ' → ' + Y[Y.length - 1] : '', yoy == null ? '' : yoy >= 0 ? 'var(--success)' : 'var(--error,#d33)')}${kp('จ่ายมากสุด', top ? top.s : '—', top ? money(top.v, 0) + ' ฿ · ' + fmt(top.v / tot * 100, 1) + '%' : '')}${kp('Yield on cost ดีสุด', best ? best.s : '—', best ? fmt(best.yoc, 2) + '% ของเงินลงทุน' : '')}${kp('เดือนที่ได้มากสุด', tot ? mon[bm] : '—', tot ? '≈ ' + money(byMon[bm] / nY, 0) + ' ฿/ปี' : '')}</div>
      <div class="grid2" style="margin-top:10px"><div><h3 style="font-size:14px;margin:0 0 4px">สัดส่วนตามหลักทรัพย์</h3><div id="divPie" style="height:300px"></div></div>
        <div><h3 style="font-size:14px;margin:0 0 4px">Yield on cost ต่อตัว (%)</h3><div id="divYoc" style="height:300px"></div></div></div>
      <h3 style="font-size:14px;margin:12px 0 4px">ปฏิทินปันผล — เฉลี่ยต่อเดือน (ทุกปีที่เลือก)</h3><div id="divCal" style="height:220px"></div>
      <h3 style="font-size:14px;margin:12px 0 4px">ตารางต่อหลักทรัพย์</h3><div style="overflow-x:auto;max-height:420px"><table class="rpt"><thead><tr><th style="text-align:left">หลักทรัพย์</th><th>ครั้ง</th><th>รวม (฿)</th><th>%</th><th>เฉลี่ย/ปี (฿)</th><th>ยอดซื้อสะสม (฿)</th><th>Yield on cost</th><th>จ่ายล่าสุด</th></tr></thead><tbody>` +
      S.map(o => `<tr><td style="text-align:left">${o.s}</td><td>${o.n}</td><td style="font-weight:600">${money(o.v, 0)}</td><td>${tot ? fmt(o.v / tot * 100, 1) : 0}%</td><td>${money(o.avg, 0)}</td><td>${o.cost ? money(o.cost, 0) : '—'}</td><td>${o.yoc == null ? '—' : fmt(o.yoc, 2) + '%'}</td><td>${dmy(o.last)}</td></tr>`).join('') +
      `<tr style="font-weight:700"><td style="text-align:left">รวม</td><td>${S.reduce((a, o) => a + o.n, 0)}</td><td>${money(tot, 0)}</td><td>100%</td><td>${money(tot / nY, 0)}</td><td></td><td></td><td></td></tr></tbody></table></div>
      <div class="hint" style="margin-top:6px">Yield on cost = ปันผลรับรวม ÷ ยอดซื้อสะสมทั้งหมด (คิดทั้งตัวที่ถืออยู่และขายแล้ว)</div></div>`;
    const base = { chart: { backgroundColor: 'transparent', style: { fontFamily: C('--font') } }, title: { text: null }, credits: { enabled: false } };
    const top10 = S.slice(0, 10), rest = S.slice(10).reduce((a, o) => a + o.v, 0);
    Highcharts.chart('divPie', Object.assign({}, base, { chart: Object.assign({}, base.chart, { type: 'pie' }), tooltip: { enabled: !priv, pointFormat: '<b>{point.y:,.0f} ฿</b> ({point.percentage:.1f}%)' },
      plotOptions: { pie: { innerSize: '55%', dataLabels: { format: '{point.name} {point.percentage:.0f}%', style: { fontSize: '11px', color: C('--text2'), textOutline: 'none' } } } },
      series: [{ name: 'ปันผล', data: top10.map(o => ({ name: o.s, y: Math.round(o.v) })).concat(rest ? [{ name: 'อื่นๆ', y: Math.round(rest) }] : []) }] }));
    const yr = S.filter(o => o.yoc != null).sort((a, b) => b.yoc - a.yoc).slice(0, 15);
    Highcharts.chart('divYoc', Object.assign({}, base, { chart: Object.assign({}, base.chart, { type: 'bar' }), legend: { enabled: false }, xAxis: { categories: yr.map(o => o.s), labels: { style: { fontSize: '11px', color: C('--text2') } } },
      yAxis: { title: { text: null }, labels: { format: '{value}%', style: { color: C('--text2') } }, gridLineColor: C('--border-light') }, tooltip: { valueDecimals: 2, valueSuffix: '%' },
      plotOptions: { bar: { borderRadius: 3, color: C('--success') || '#22c55e', dataLabels: { enabled: true, format: '{y:.1f}%', style: { fontSize: '10px', textOutline: 'none' } } } }, series: [{ name: 'Yield on cost', data: yr.map(o => +o.yoc.toFixed(2)) }] }));
    Highcharts.chart('divCal', Object.assign({}, base, { chart: Object.assign({}, base.chart, { type: 'column' }), legend: { enabled: false }, xAxis: { categories: mon, labels: { style: { color: C('--text2') } } },
      yAxis: { title: { text: null }, labels: { enabled: !priv, style: { color: C('--text2') } }, gridLineColor: C('--border-light') }, tooltip: { enabled: !priv, valueDecimals: 0, valueSuffix: ' ฿/ปี' },
      plotOptions: { column: { borderRadius: 3, color: C('--primary'), dataLabels: { enabled: !priv, format: '{y:,.0f}', style: { fontSize: '10px', textOutline: 'none' } } } }, series: [{ name: 'เฉลี่ย', data: byMon.map(v => Math.round(v / nY)) }] }));
  }
  // Dec 11 2026: sub-tabs (รายการ / วิเคราะห์) + "show closed funds" option for all analysis
  const DTAB = 'wm_div_tab', DCL = 'wm_div_show_closed';
  const showClosed = () => localStorage.getItem(DCL) !== '0';
  function anaFilter(list) { if (showClosed()) return list; const u = {};
    DL.allTrades().forEach(t => { const n = +t.units || 0; if (DL.isBuy(t)) u[t.security] = (u[t.security] || 0) + n; else if (DL.isSell(t)) u[t.security] = (u[t.security] || 0) - n; });
    return list.filter(r => (u[r.security] || 0) > 1e-6); }
  function applyTab() {
    const tab = localStorage.getItem(DTAB) || 'list';
    let bar = document.getElementById('divTabs');
    if (!bar) { bar = document.createElement('div'); bar.id = 'divTabs'; bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px'; kpiEl.parentNode.insertBefore(bar, kpiEl); }
    const pill = (k, l) => `<button data-dt="${k}" style="height:32px;padding:0 14px;border-radius:16px;font-size:13px;cursor:pointer;border:1px solid var(--primary);${tab === k ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)'}">${l}</button>`;
    bar.innerHTML = pill('list', '📋 รายการ') + pill('ana', '📊 วิเคราะห์') + (tab === 'ana' ? `<label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;margin-left:10px;cursor:pointer"><input type="checkbox" id="divShowClosed" style="width:auto;margin:0"${showClosed() ? ' checked' : ''}> แสดงกองที่ปิดแล้ว</label>` : '');
    bar.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => { localStorage.setItem(DTAB, b.dataset.dt); render(); });
    if (tab === 'ana' && clsEl) {   // Dec 23 2026: class pills in analysis tab (table filters live in the hidden list tab)
      const cur = clsEl.value, opts = [...clsEl.options].map(o => [o.value, o.value ? o.textContent : 'ทุกประเภท']);
      const w = document.createElement('span'); w.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:4px;margin-left:10px;align-items:center';
      w.innerHTML = '<span class="hint" style="margin:0 4px 0 0">ชนิด:</span>' + opts.map(([v, l]) => `<button data-dc="${v}" style="height:28px;padding:0 10px;border-radius:14px;font-size:12px;cursor:pointer;border:1px solid var(--border);${cur === v ? 'background:var(--primary);color:#fff;border-color:var(--primary)' : 'background:var(--surface);color:var(--text2)'}">${l}</button>`).join('');
      bar.appendChild(w);
      w.querySelectorAll('[data-dc]').forEach(b => b.onclick = () => { clsEl.value = b.dataset.dc; clsEl.dispatchEvent(new Event('change', { bubbles: true })); render(); });
    }
    const sc = document.getElementById('divShowClosed'); if (sc) sc.onchange = () => { localStorage.setItem(DCL, sc.checked ? '1' : '0'); render(); };
    const tableCard = body && body.closest('.card'), show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };
    show(tableCard, tab === 'list'); show(document.getElementById('divPending'), tab === 'list');
    show(document.getElementById('divChartCard'), tab === 'ana'); show(document.getElementById('divAna'), tab === 'ana');
  }
  function render() {
    renderPending();
    const list = current();
    renderDivChart();
    let _sy; try { _sy = JSON.parse(localStorage.getItem(DCK) || 'null'); } catch (e) {}
    const _kl = Array.isArray(_sy) ? list.filter(r => _sy.includes(String(r.pay_date || '').slice(0, 4))) : list;
    kpis(_kl);
    try { renderAnalysis(anaFilter(_kl)); } catch (e) { console.warn('div analysis', e); }
    try { applyTab(); } catch (e) { console.warn('div tabs', e); }
    const _kn = document.getElementById('divKpiNote'); if (_kn) _kn.remove();
    if (Array.isArray(_sy)) { const n = document.createElement('div'); n.id = 'divKpiNote'; n.style.cssText = 'font-size:11px;color:var(--muted);margin:-4px 0 8px'; n.textContent = 'การ์ดคำนวณตามปีที่เลือกในกราฟ: ' + (_sy.length ? _sy.slice().sort().join(', ') : '— ไม่ได้เลือกปี'); kpiEl.after(n); }
    countEl.textContent = `${list.length} รายการ`;
    body.innerHTML = list.map(r => {
      const netThb = r.ccy === 'USD' ? toThb(r.net, r) : null;
      const sfx = (netThb != null) ? ` <span style="color:var(--muted);font-size:11px">${DL.isPrivate() ? '(≈฿•••)' : '(≈฿' + fmt(netThb, 0) + ')'}</span>` : '';
      return `<tr${keyOf(r) === DST.last ? ' class="row-hl"' : ''}>
      <td class="yr">${dmy(r.pay_date)}</td>
      <td style="text-align:left">${r.security}</td>
      <td><span class="chip" style="font-size:11px">${r.ccy}</span></td>
      <td>${r.per_share != null ? fmt(r.per_share, 6) : '—'}</td>
      <td style="color:var(--success)">${money(r.gross, 2)}</td>
      <td>${r.wht != null ? '−' + money(r.wht, 2) : '—'}</td>
      <td><b>${money(r.net, 2)}</b>${sfx}</td>
      <td style="font-family:var(--font)">${(r.record_date || r.effective_date) ? dmy(r.record_date || r.effective_date) : '—'}</td>
      <td style="white-space:nowrap"><button class="btn secondary" data-edit="${keyOf(r)}" style="padding:1px 7px;font-size:12px">✏️</button> <button class="btn secondary" data-del="${keyOf(r)}" style="padding:1px 7px;font-size:12px">🗑️</button></td>
    </tr>`;
    }).join('');
    // wire action buttons
    body.querySelectorAll('button[data-del]').forEach(btn => btn.addEventListener('click', () => onDelete(btn.dataset.del)));
    body.querySelectorAll('button[data-edit]').forEach(btn => btn.addEventListener('click', () => onEdit(btn.dataset.edit)));
    fitDivWrap();
    const hl = body.querySelector('tr.row-hl'); if (hl && DST.scroll) { hl.scrollIntoView({ block: 'center' }); DST.scroll = false; }
  }

  const headerMap = ['pay_date', 'security', 'ccy', 'per_share', 'gross', 'wht', 'net', 'record_date', 'effective_date'];
  const thead = document.querySelector('#divTable thead tr');
  if (thead && !thead.dataset.sortable) {
    thead.dataset.sortable = '1';
    [...thead.children].forEach((th, i) => {
      th.style.cursor = 'pointer'; th.title = 'คลิกเพื่อเรียง';
      th.addEventListener('click', () => {
        const col = headerMap[i]; if (!col) return;
        DST.freeze = false;
        if (sortCol === col) sortDir = -sortDir; else { sortCol = col; sortDir = col === 'security' ? 1 : -1; }
        render();
      });
    });
  }

  searchEl.oninput = render;
  secEl.onchange = render;
  yearEl.onchange = render;
  if (ccyEl) ccyEl.onchange = render;
  if (clsEl) clsEl.onchange = () => { buildFilters(); render(); };
  if (typeEl) typeEl.onchange = () => { buildFilters(); render(); };

  // ---- Export Excel (current view) ----
  document.getElementById('btnDivExport').onclick = function () {
    const rows = current().map(r => ({
      'วันที่จ่าย': dmy(r.pay_date), 'หลักทรัพย์': r.security, 'สกุล': r.ccy, 'ต่อหน่วย': r.per_share,
      'ปันผล': r.gross, 'ภาษีหัก': r.wht, 'สุทธิ': r.net,
      'สุทธิ(฿)': r.ccy === 'USD' ? toThb(r.net, r) : r.net,
      'Record date': r.record_date ? dmy(r.record_date) : '', 'วันมีผล': r.effective_date ? dmy(r.effective_date) : '', 'หมายเหตุ': r.note || '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Dividends');
    XLSX.writeFile(wb, `WealthMan_Dividends_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // ---- Download blank Import template ----
  document.getElementById('btnDivTemplate').onclick = function () {
    const sample = [
      { security: 'JEPQ', pay_date: '2026-10-05', ccy: 'USD', gross: 5.2, wht: 0.78, fee: '', per_share: 0.63, record_date: '2026-10-01', note: 'record_date = ปิดสมุด / XD' },
      { security: 'K-USA-A(D)', pay_date: '2026-10-15', ccy: 'THB', gross: 120, wht: '', fee: '', per_share: 0.25, record_date: '2026-09-30', note: 'ปันผลกองทุนไทย' },
    ];
    const HDR = {'security':'security (ชื่อหุ้น/กองทุน)','pay_date':'pay_date (วันจ่าย เงินเข้า yyyy-mm-dd)','ccy':'ccy (THB/USD)','gross':'gross (ปันผลก่อนหักภาษี)','wht':'wht (ภาษีหัก ณ ที่จ่าย)','fee':'fee (ค่าธรรมเนียม)','per_share':'per_share (ปันผลต่อหน่วย)','record_date':'record_date (วันปิดสมุด/XD yyyy-mm-dd)','note':'note (หมายเหตุ)'};   // Dec 9 2026: self-explaining headers (for other AIs / people); import maps them back
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sample.map(o => { const r = {}; Object.keys(HDR).forEach(k => r[HDR[k]] = o[k] == null ? '' : o[k]); return r; }), { header: Object.values(HDR) });
    XLSX.utils.sheet_add_aoa(ws, [[], ['คำอธิบาย: net = gross − wht − fee (ระบบคำนวณเอง) · วันที่ใช้ yyyy-mm-dd · ccy = THB หรือ USD · ลบแถวตัวอย่างก่อนใส่ข้อมูลจริง']], { origin: -1 });
    XLSX.utils.book_append_sheet(wb, ws, 'Dividends');
    XLSX.writeFile(wb, 'WealthMan_Dividends_Template.xlsx');
  };

  // ---- Import filled template ----
  document.getElementById('btnDivImport').onclick = () => document.getElementById('divImportFile').click();
  document.getElementById('divImportFile').onchange = function (ev) {
    const file = ev.target.files[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const wb = XLSX.read(rd.result, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        let rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        rows = rows.map(r => { const o = {}; Object.keys(r).forEach(k => { const m = String(k).trim().match(/^([a-z_]+)\b/i); o[m ? m[1].toLowerCase() : k] = r[k]; }); return o; }).filter(r => !/^คำอธิบาย/.test(String(r.security || '')));
        const toIso = v => {
          if (v == null || v === '') return '';
          if (typeof v === 'number') { const dt = XLSX.SSF.parse_date_code(v); return dt ? `${dt.y}-${String(dt.m).padStart(2,'0')}-${String(dt.d).padStart(2,'0')}` : ''; }
          const s = String(v).trim();
          const m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);  // dd/mm/yyyy
          if (m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
          return s.slice(0, 10);
        };
        // Bualuang "right_benefit" export → map to template columns (Thai BE dates, @ rate Baht)
        if (rows.length && 'Cash Dividend Before WHT (THB)' in rows[0]) {
          const TM = { 'ม.ค.':1,'ก.พ.':2,'มี.ค.':3,'เม.ย.':4,'พ.ค.':5,'มิ.ย.':6,'ก.ค.':7,'ส.ค.':8,'ก.ย.':9,'ต.ค.':10,'พ.ย.':11,'ธ.ค.':12 };
          const th = s => { const m = String(s || '').trim().split(/\s+/); if (m.length < 3 || !TM[m[1]]) return ''; let y = +m[2]; if (y > 2400) y -= 543; return `${y}-${String(TM[m[1]]).padStart(2,'0')}-${m[0].padStart(2,'0')}`; };
          rows = rows.filter(r => r.Symbol && r.Symbol !== 'Grand Total' && +r['Cash Dividend Before WHT (THB)']).map(r => {
            const rate = parseFloat(String(r.Detail || '').replace(/[^\d.]/g, '')) || null;
            const units = String(r.Unit || '').replace(/,/g, '');
            return { security: String(r.Symbol).trim(), pay_date: th(r['Pay Date']), ccy: 'THB', gross: +(+r['Cash Dividend Before WHT (THB)']).toFixed(2),
              wht: '', fee: '', per_share: rate, record_date: th(r['Close Date']), effective_date: '',
              note: `XD ${th(r['X-Date'])} · ${units} หุ้น · Bualuang right_benefit` };
          });
        }
        rows = rows.map(r => ({ ...r, pay_date: toIso(r.pay_date) })).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.pay_date));
        if (!rows.length) throw new Error('ไม่พบแถวข้อมูลที่ถูกต้อง (ต้องมีคอลัมน์ pay_date ที่เป็นวันที่)');
        const cleaned = rows.map(r => {
          const ccy = (r.ccy || 'USD').toString().toUpperCase() === 'THB' ? 'THB' : 'USD';
          const g = pickRaw(r, 'gross', 'gross_usd'), w = pickRaw(r, 'wht', 'wht_usd'), f = pickRaw(r, 'fee', 'fee_usd');
          return {
            security: (r.security || '').toString().trim(),
            pay_date: r.pay_date, ccy: ccy,
            gross: +g || 0,
            wht: w === '' || w == null ? null : +w,
            fee: f === '' || f == null ? null : +f,
            per_share: r.per_share === '' || r.per_share == null ? null : +r.per_share,
            record_date: toIso(r.record_date),
            effective_date: toIso(r.effective_date),
            note: (r.note || '').toString().trim(),
          };
        });
        const existing = importedRows();
        const map = {};
        existing.concat(cleaned).forEach(d => { map[d.security + '|' + d.pay_date] = d; });
        saveImported(Object.values(map));
        ROWS = allRows(); buildFilters(); render();
        DL.toast('นำเข้าปันผลสำเร็จ: ' + cleaned.length + ' รายการ (รวมในระบบ ' + ROWS.filter(r => r.security !== '(TAF Fee)').length + ' รายการ)');
      } catch (e) { DL.toast('นำเข้าไม่สำเร็จ: ' + e.message); }
      ev.target.value = '';
    };
    rd.readAsBinaryString(file);
  };
  function pickRaw(r, nw, old) { const v = (r[nw] != null && r[nw] !== '') ? r[nw] : r[old]; return v; }

  // ---- Delete a record (imported → remove; base → soft-delete) ----
  function onDelete(k) {
    if (!confirm('ลบรายการปันผลนี้?')) return;
    const imp = importedRows().filter(d => keyOf(norm(d)) !== k);
    if (imp.length !== importedRows().length) { saveImported(imp); }
    else { const del = loadDeleted(); if (!del.includes(k)) { del.push(k); saveDeleted(del); } }
    ROWS = allRows(); buildFilters(); render();
  }
  // ---- Edit a record (opens inline prompt form via a small modal) ----
  function onEdit(k) {
    const r = ROWS.find(x => keyOf(x) === k); if (!r) return;
    openDivForm(r, nd => {
    // remove old key from imported + deleted, add new as imported override
    const imp = importedRows().filter(d => keyOf(norm(d)) !== k);
    imp.push(nd);
    saveImported(imp);
    // if it was previously soft-deleted, undelete
    const del = loadDeleted().filter(x => x !== k && x !== keyOf(nd)); saveDeleted(del);
    if (DST.order) DST.order = DST.order.map(x => x === k ? keyOf(norm(nd)) : x);
    DST.last = keyOf(norm(nd)); DST.scroll = true; DST.freeze = true;
    ROWS = allRows(); buildFilters(); render();
    DL.toast('บันทึกการแก้ไขแล้ว');
    });
  }

  // ---- Add / Edit form (modal) — same feel as Transactions ----
  function openDivForm(r, onSave) {
    let ov = document.getElementById('divFormOv');
    if (!ov) { ov = document.createElement('div'); ov.id = 'divFormOv'; ov.className = 'dvf-ov'; document.body.appendChild(ov); }
    const v = x => (x == null ? '' : String(x).replace(/"/g, '&quot;'));
    const secs = [...new Set(ROWS.map(x => x.security).filter(Boolean))].sort();
    const isNew = !r.security;
    ov.innerHTML = `<div class="dvf-box">
      <h2>${isNew ? 'เพิ่มปันผล' : 'แก้ไขปันผล'}</h2>
      <div class="dvf-grid">
        <label>Security<input id="dvSec" value="${v(r.security)}"></label>
        <label>Pay Date<input type="date" id="dvPay" value="${v(r.pay_date)}"></label>
        <label>Ccy<select id="dvCcy"><option value=""${!r.ccy ? ' selected' : ''}></option><option${r.ccy === 'THB' ? ' selected' : ''}>THB</option><option${r.ccy === 'USD' ? ' selected' : ''}>USD</option></select></label>
        <label>Gross<input type="number" step="any" id="dvGross" value="${v(r.gross)}"></label>
        <label>WHT<input type="number" step="any" id="dvWht" value="${v(r.wht)}"></label>
        <label>Fee<input type="number" step="any" id="dvFee" value="${v(r.fee)}"></label>
        <label>Per Unit<input type="number" step="any" id="dvPs" value="${v(r.per_share)}"></label>
        <label>Record date<input type="date" id="dvRec" value="${v(r.record_date)}"></label>
        <label>Effective<input type="date" id="dvEff" value="${v(r.effective_date)}"></label>
        <label style="grid-column:1/-1">Note<input id="dvNote" value="${v(r.note)}"></label>
      </div>
      <div class="dvf-btns"><button class="btn" id="dvSave">บันทึก</button><button class="btn secondary" id="dvCancel">ยกเลิก</button></div>
    </div>`;
    ov.style.display = 'flex';
    DL.suggest(document.getElementById('dvSec'), secs.concat(DL.allTrades().map(x => x.security)));
    DL.combo(document.getElementById('dvCcy'));
    const g = id => document.getElementById(id).value.trim();
    const num = id => { const x = g(id); return x === '' ? null : +x; };
    const close = () => { ov.style.display = 'none'; };
    document.getElementById('dvCancel').onclick = close;
    ov.onclick = e => { if (e.target === ov) close(); };
    document.getElementById('dvSave').onclick = () => {
      if (!g('dvSec')) { DL.toast('ใส่ชื่อหลักทรัพย์ก่อน', 'err'); return; }
      if (!g('dvPay')) { DL.toast('เลือกวันจ่ายก่อน', 'err'); return; }
      if (!g('dvCcy')) { DL.toast('เลือกสกุลเงินก่อน', 'err'); return; }
      const nd = { security: g('dvSec'), pay_date: g('dvPay'), ccy: g('dvCcy'), gross: num('dvGross') || 0,
        wht: num('dvWht'), fee: num('dvFee'), per_share: num('dvPs'), record_date: g('dvRec'), effective_date: g('dvEff'), note: g('dvNote') };
      close(); onSave(nd);
    };
  }
  function onAdd() {
    openDivForm({ security: '', pay_date: '', ccy: '' }, nd => {
      const k = keyOf(norm(nd));
      if (ROWS.some(x => keyOf(x) === k)) { DL.toast('มีปันผลของหลักทรัพย์นี้ในวันนี้แล้ว', 'err'); return; }
      const imp = importedRows(); imp.push(nd); saveImported(imp);
      saveDeleted(loadDeleted().filter(x => x !== k));
      if (DST.order) DST.order.unshift(k);
      DST.last = k; DST.scroll = true; DST.freeze = true;
      ROWS = allRows(); buildFilters(); render();
      DL.toast('เพิ่มปันผลแล้ว');
    });
  }
  (function addBtn() {
    const exp = document.getElementById('btnDivExport'); if (!exp) return;
    if (!document.getElementById('btnDivAdd')) { const b = document.createElement('button'); b.className = 'btn'; b.id = 'btnDivAdd'; b.textContent = '+ Add dividend'; exp.parentNode.insertBefore(b, exp); }
    document.getElementById('btnDivAdd').onclick = onAdd;
  })();
  // minimal edit modal (reuses browser prompt for each field — simple + reliable)
  function editModal(r) {
    const sec = prompt('หลักทรัพย์', r.security); if (sec == null) return null;
    const pay = prompt('วันจ่าย (yyyy-mm-dd)', r.pay_date); if (pay == null) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pay.trim())) { DL.toast('วันจ่ายต้องเป็น yyyy-mm-dd'); return null; }
    const ccy = (prompt('สกุล (USD/THB)', r.ccy) || 'USD').toUpperCase() === 'THB' ? 'THB' : 'USD';
    const gross = prompt('ปันผล (ตามสกุล)', r.gross != null ? r.gross : ''); if (gross == null) return null;
    const wht = prompt('ภาษีหัก (ว่างได้)', r.wht != null ? r.wht : '');
    const fee = prompt('ค่าธรรมเนียม (ว่างได้)', r.fee != null ? r.fee : '');
    const ps = prompt('ต่อหน่วย (ว่างได้)', r.per_share != null ? r.per_share : '');
    const rec = prompt('record date yyyy-mm-dd (ว่างได้)', r.record_date || '');
    const eff = prompt('วันมีผล yyyy-mm-dd (ว่างได้)', r.effective_date || '');
    const note = prompt('หมายเหตุ (ว่างได้)', r.note || '');
    return {
      security: sec.trim(), pay_date: pay.trim(), ccy: ccy,
      gross: +gross || 0,
      wht: wht === '' || wht == null ? null : +wht,
      fee: fee === '' || fee == null ? null : +fee,
      per_share: ps === '' || ps == null ? null : +ps,
      record_date: (rec || '').trim(), effective_date: (eff || '').trim(), note: (note || '').trim(),
    };
  }

  buildFilters();
  render();
});
