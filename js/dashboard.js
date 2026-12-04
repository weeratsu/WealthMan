/* DimeLog — Dashboard panel */
DL.register('dashboard', function (payload) {
  const C = DL.C, fmt = DL.fmt, money = DL.money, dmy = DL.dmy, isBuy = DL.isBuy, isSell = DL.isSell;
  const allT = DL.allTrades();   // auto + manual
  const SCOPE_KEY = 'dimelog_cum_mode';
  const heldMode = (localStorage.getItem(SCOPE_KEY) || 'all') === 'held';
  const _net = {};
  allT.forEach(t => { const u = +t.units || 0; if (isBuy(t)) _net[t.security] = (_net[t.security] || 0) + u; else if (isSell(t)) _net[t.security] = (_net[t.security] || 0) - u; });
  const trades = heldMode ? allT.filter(t => (_net[t.security] || 0) > 1e-6) : allT;
  (function scopeSwitch() {
    const k = document.getElementById('kpis'); if (!k) return;
    let w = document.getElementById('dashScope');
    if (!w) {
      w = document.createElement('div'); w.id = 'dashScope'; w.style.cssText = 'display:flex;gap:6px;align-items:center;margin:0 0 10px;font-size:12px';
      w.innerHTML = '<span style="color:var(--muted)">แสดง:</span><button data-v="all" class="btn">ทั้งหมด (รวมที่ขายแล้ว)</button><button data-v="held" class="btn">เฉพาะที่ถืออยู่</button>';
      k.parentNode.insertBefore(w, k);
    }
    w.querySelectorAll('button').forEach(b => {
      const on = (b.dataset.v === 'held') === heldMode;
      b.style.cssText = 'height:30px;padding:0 12px;border-radius:15px;font-size:12px;cursor:pointer;border:1px solid var(--primary);' + (on ? 'background:var(--primary);color:#fff' : 'background:transparent;color:var(--primary)');
      b.onclick = () => { localStorage.setItem(SCOPE_KEY, b.dataset.v); DL.refreshAll ? DL.refreshAll() : location.reload(); };
    });
  })();

  // KPIs
  const totalInvested = trades.filter(isBuy).reduce((a, t) => a + (t.total_thb || 0), 0);
  const totalSell = trades.filter(isSell).reduce((a, t) => a + (t.total_thb || 0), 0);
  const totalFee = allT.reduce((a, t) => a + (t.fee_thb || 0), 0);
  const nSec = new Set(trades.map(t => t.security)).size;
  const dates = trades.map(t => t.iso_date).filter(Boolean).sort();

  // ---- ราคาปัจจุบัน + กำไร/ขาดทุน (ใช้ localStorage ร่วมกับ Holdings + seed window.DIME_PRICES) ----
  const PRICE_KEY = 'dimelog_prices';
  function loadPrices() {
    const seed = Object.assign({}, (window.DIME_PRICES && window.DIME_PRICES.prices) || {});
    try { Object.assign(seed, JSON.parse(localStorage.getItem(PRICE_KEY) || '{}') || {}); } catch (e) {}
    return seed;
  }
  const BUYt = { BUY: 1, SUB: 1, SWI: 1 }, SELLt = { SEL: 1, SELL: 1, RED: 1, SWO: 1 };
  const prices = loadPrices();
  const PRIV = DL.isPrivate();
  // สรุปต่อ symbol: หน่วยคงเหลือ + เงินลงทุน native
  const pos = {};
  trades.forEach(t => {
    const s = t.security || '-';
    const a = pos[s] || (pos[s] = { sym: s, ccy: '', units: 0, inv_native: 0 });
    if (t.ccy) a.ccy = t.ccy;
    const native = (t.ccy === 'USD') ? (t.total_usd || 0) : (t.total_thb || 0);
    if (BUYt[t.type]) { a.units += (t.units || 0); a.inv_native += native; }
    else if (SELLt[t.type]) { const _u = t.units || 0, _r = a.units > 1e-9 ? Math.min(1, _u / a.units) : 1; a.inv_native -= a.inv_native * _r; a.units -= _u; }
  });
  let plUsd = 0, plThb = 0, mktUsd = 0, mktThb = 0;
  const plBySym = [];
  Object.values(pos).forEach(a => {
    if (a.units <= 0.0000001) return;
    const p = prices[a.sym];
    if (p == null || p === '' || isNaN(+p)) return;
    const mkt = (+p) * (a.units / DL.priceDivisor(a.sym)), pl = mkt - a.inv_native;
    if (a.ccy === 'USD') { plUsd += pl; mktUsd += mkt; } else { plThb += pl; mktThb += mkt; }
    plBySym.push({ sym: a.sym, pl: Math.round(pl * 100) / 100, ccy: a.ccy });
  });
  plBySym.sort((x, y) => y.pl - x.pl);

  // ---- ปันผล (window.INV_DIVIDENDS + localStorage import) ----
  function loadDivs() {
    const base = ((window.INV_DIVIDENDS && window.INV_DIVIDENDS.dividends) || []).slice();
    let imp = []; try { imp = JSON.parse(localStorage.getItem('dimelog_dividends_import') || '[]') || []; } catch (e) {}
    const map = {};
    base.concat(imp).forEach(d => { if (d.security && d.security !== '(TAF Fee)') map[d.security + '|' + d.pay_date] = d; });
    return Object.values(map);
  }
  const divs = loadDivs();
  const divGrossUsd = divs.reduce((s, d) => s + (+d.gross_usd || 0), 0);
  const divNetUsd = divs.reduce((s, d) => s + ((+d.gross_usd || 0) - (+d.wht_usd || 0) - (+d.fee_usd || 0)), 0);
  // ปันผลสุทธิเป็น THB (แปลงแต่ละรายการด้วยเรทวันจ่าย — เรทวันใกล้สุด)
  const _fxMap = DL.loadFx();
  const divNetThb = divs.reduce((s, d) => { const net = (+d.gross_usd || 0) - (+d.wht_usd || 0) - (+d.fee_usd || 0); const v = DL.usdToThb(net, d.pay_date, _fxMap); return s + (v || 0); }, 0);
  const _divThbSfx = DL.isPrivate() ? ' (≈฿•••)' : (divNetThb ? ` (≈฿${fmt(divNetThb, 0)})` : '');
  const divByMonth = {};
  divs.forEach(d => { const m = (d.pay_date || '').slice(0, 7); if (m) divByMonth[m] = (divByMonth[m] || 0) + (+d.gross_usd || 0); });
  // เติม ฿ ต่อท้ายส่วน USD (แปลงด้วยเรทล่าสุด)
  const _priv = DL.isPrivate();
  const _fxUsed = DL.fxRate(null);                     // เรท USD→THB ล่าสุด
  const _plUsdInThb = DL.usdToThb(plUsd, null);        // กำไรฝั่ง USD เป็นบาท
  let _plUsdThb = '';
  if ((plUsd || mktUsd) && !_priv) { if (_plUsdInThb != null) _plUsdThb = ` (≈${_plUsdInThb < 0 ? '-' : ''}฿${fmt(Math.abs(_plUsdInThb), 0)})`; }
  else if ((plUsd || mktUsd) && _priv) _plUsdThb = ' (≈฿•••)';
  const _pc = v => v > 0 ? 'var(--success)' : (v < 0 ? 'var(--error,#d33)' : 'inherit');
  const plStr = ((plUsd || mktUsd ? `<span style="color:${_pc(plUsd)}">` + (plUsd >= 0 ? '+' : '') + money(plUsd, 2) + ' USD' + _plUsdThb + '</span>' : '') +
                (plUsd && plThb ? '<br>' : '') +
                (plThb ? `<span style="color:${_pc(plThb)}">` + (plThb >= 0 ? '+' : '') + money(plThb, 0) + ' THB</span>' : '')) || '—';
  const plColor = (plUsd || 0) + (plThb || 0) > 0 ? 'var(--success)' : ((plUsd || 0) + (plThb || 0) < 0 ? 'var(--error,#d33)' : '');
  // รวมเป็นบาททั้งหมด = กำไร THB + กำไร USD แปลงบาท
  const _plAllThb = (plThb || 0) + (_plUsdInThb != null ? _plUsdInThb : 0);
  const _hasAny = (plUsd || plThb || mktUsd);
  const _allThbVal = _priv ? '•••••' : (_hasAny ? (_plAllThb >= 0 ? '+' : '') + fmt(_plAllThb, 0) : '—');
  const _fxNote = _fxUsed != null ? 'ใช้เรท ≈ ' + fmt(_fxUsed, 2) + ' ฿/USD' : '';
  const kpis = [
    { label: 'เงินลงทุนรวม', value: money(totalInvested, 0), unit: 'THB', note: heldMode ? 'เฉพาะที่ยังถืออยู่' : 'รวมทุกตัวที่เคยซื้อ (รวมที่ขายหมดแล้ว)' },
    { label: 'หลักทรัพย์', value: nSec, unit: 'ตัว', note: 'นับทุกตัวที่เคยซื้อ · Holdings นับเฉพาะที่ยังถือ' },
    { label: 'ค่าธรรมเนียมรวม', value: money(totalFee, 2), unit: 'THB' },
    { label: 'ปันผลรับสุทธิ', value: money(divNetUsd, 2) + '<span style="color:var(--muted);font-size:12px">' + _divThbSfx + '</span>', unit: 'USD', color: 'var(--success)' },
    { label: 'กำไร/ขาดทุน (แยกสกุลเงิน)', value: plStr, unit: '', note: 'หุ้น US (USD) · หุ้นไทย/กองทุน/ทอง (THB)' },
    { label: 'กำไร/ขาดทุน รวมเป็นบาท', value: _allThbVal, unit: 'THB', color: _pc(_plAllThb), note: _fxNote },
  ];
  document.getElementById('kpis').innerHTML = kpis.map(k =>
    `<div class="kpi"><div class="label">${k.label}</div><div class="value"${k.color ? ` style="color:${k.color}"` : ''}>${k.value}${k.unit ? ` <span class="unit">${k.unit}</span>` : ''}</div>${k.note ? `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">${k.note}</div>` : ''}</div>`).join('');
  // ===== สรุปมูลค่าต่อหลักทรัพย์ (THB) =====
  (function secSummary() {
    const kp = document.getElementById('kpis'); if (!kp) return;
    let box = document.getElementById('secSummary');
    if (!box) { box = document.createElement('div'); box.id = 'secSummary'; box.className = 'card'; box.style.margin = '12px 0'; kp.parentNode.insertBefore(box, kp.nextSibling); }
    const u = {}, inv = {}, ccy = {};
    trades.forEach(t => { const s = t.security; if (!s) return; const n = +t.units || 0;
      const thb = t.total_thb || DL.usdToThb(t.total_usd || 0, t.iso_date) || 0; if (t.ccy) ccy[s] = t.ccy;
      if (isBuy(t)) { u[s] = (u[s] || 0) + n; inv[s] = (inv[s] || 0) + thb; } else if (isSell(t)) { const pu = u[s] ? (inv[s] / u[s]) : 0; u[s] = (u[s] || 0) - n; inv[s] = Math.max(0, (inv[s] || 0) - pu * n); } });
    const today = new Date().toISOString().slice(0, 10);
    const rows = Object.keys(u).filter(s => u[s] > 1e-6).map(s => {
      const pr = prices[s], dv = DL.priceDivisor ? (DL.priceDivisor(s) || 1) : 1;
      let mv = null; if (pr != null && pr !== '') { const nat = +pr * u[s] / dv; mv = ccy[s] === 'USD' ? DL.usdToThb(nat, today) : nat; }
      return { s, cls: DL.clsLabel ? DL.clsLabel((trades.find(t => t.security === s) || {}).asset_class) : '', inv: inv[s], mv, pl: mv == null ? null : mv - inv[s] };
    }).sort((a, b) => (b.mv ?? b.inv) - (a.mv ?? a.inv));
    const tot = rows.reduce((a, r) => a + (r.mv ?? r.inv), 0);
    // Dec 4 2026: snapshot WealthMan's own holdings for LegacyMan (read-only) — only when changed
    try { const snap = JSON.stringify(rows.map(r => ({ s: r.s, cls: r.cls, units: Math.round(u[r.s] * 1e6) / 1e6, inv: Math.round(r.inv * 100) / 100, mv: r.mv == null ? null : Math.round(r.mv * 100) / 100, ccy: ccy[r.s] || '' })));
      if (localStorage.getItem('wm_holdings') !== snap) localStorage.setItem('wm_holdings', snap); } catch (e) {}
    const pc = v => v > 0 ? 'var(--success)' : (v < 0 ? 'var(--error,#d33)' : 'inherit');
    const byC = {};
    rows.forEach(r => { const k = r.cls || 'Other'; const g = byC[k] || (byC[k] = { n: 0, inv: 0, mv: 0, pinv: 0, pl: 0 }); g.n++; g.inv += r.inv; g.mv += (r.mv ?? r.inv); if (r.pl != null) { g.pl += r.pl; g.pinv += r.inv; } });
    const cRows = Object.entries(byC).sort((x, y) => y[1].mv - x[1].mv);
    const cT = cRows.reduce((a, [, g]) => ({ n: a.n + g.n, inv: a.inv + g.inv, mv: a.mv + g.mv, pl: a.pl + g.pl, pinv: a.pinv + g.pinv }), { n: 0, inv: 0, mv: 0, pl: 0, pinv: 0 });
    const PAL = ['#9333ea','#3b82f6','#f59e0b','#22c55e','#ef4444','#06b6d4','#ec4899','#64748b'];
    const colOf = {}; cRows.forEach(([k], i) => colOf[k] = PAL[i % PAL.length]);
    const dot = k => colOf[k] ? `<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${colOf[k]};margin-right:8px;vertical-align:middle"></span>` : '';
    const stack = `<div style="display:flex;height:14px;border-radius:7px;overflow:hidden;margin:0 0 12px;background:var(--border-light)">` + cRows.map(([k, g]) => `<div title="${k} ${tot ? fmt(g.mv / tot * 100, 1) : 0}%" style="width:${tot ? g.mv / tot * 100 : 0}%;background:${colOf[k]}"></div>`).join('') + `</div>`;
    const cLine = (k, g, bold) => `<tr${bold ? ' style="font-weight:600"' : ''}><td>${bold ? '' : dot(k)}${k}</td><td style="text-align:right">${g.n}</td><td style="text-align:right">${money(g.inv, 0)}</td><td style="text-align:right">${money(g.mv, 0)}</td><td style="text-align:right;color:${pc(g.pl)}">${(g.pl >= 0 ? '+' : '') + money(g.pl, 0)}</td><td style="text-align:right;color:${pc(g.pl)}">${g.pinv ? fmt(g.pl / g.pinv * 100, 1) + '%' : '—'}</td><td style="text-align:right">${tot ? fmt(g.mv / tot * 100, 1) + '%' : ''}</td></tr>`;
    const clsHtml = `<div style="display:flex;justify-content:space-between;align-items:baseline"><h3 style="margin:0 0 8px;font-size:14px">📊 สรุปตามชนิดสินทรัพย์ (THB)</h3><span style="font-size:12px;color:var(--muted)">รวม ฿${money(tot, 2)}</span></div>` + stack + `<table class="rpt" style="margin-bottom:14px"><thead><tr><th>ชนิด</th><th style="text-align:right">ตัว</th><th style="text-align:right">ต้นทุน (฿)</th><th style="text-align:right">มูลค่าตลาด (฿)</th><th style="text-align:right">กำไร/ขาดทุน (฿)</th><th style="text-align:right">P/L %</th><th style="text-align:right">สัดส่วน</th></tr></thead><tbody>` + cRows.map(([k, g]) => cLine(k, g)).join('') + cLine('รวม', cT, true) + `</tbody></table>`;
    // sync KPI cards with table numbers
    (function syncKpi() {
      let usdT = 0, thbT = 0; rows.forEach(r => { if (r.pl == null) return; if (ccy[r.s] === 'USD') usdT += r.pl; else thbT += r.pl; });
      const px = (typeof _plUsdInThb === 'number') ? _plUsdInThb : 0, fxG = usdT - px;
      const sg = v => (v >= 0 ? '+' : '') + money(v, 0);
      const cards = [...document.querySelectorAll('#kpis .kpi')];
      const find = t => cards.find(k => (k.querySelector('.label') || {}).textContent === t);
      const c1 = find('กำไร/ขาดทุน (แยกสกุลเงิน)');
      if (c1) { c1.querySelector('.value').innerHTML = `<span style="color:${pc(usdT)}">${sg(usdT)} ฿ หุ้น US</span> <span style="font-size:11px;color:var(--muted)">(ราคา ${sg(px)} · ค่าเงิน ${sg(fxG)})</span><br><span style="color:${pc(thbT)}">${sg(thbT)} ฿ ไทย/กองทุน/ทอง</span>`; const n = c1.querySelector('.kpi-note'); if (n) n.textContent = 'ตรงกับตารางด้านล่าง · ราคา = หุ้นขึ้นลง, ค่าเงิน = บาทอ่อน/แข็ง'; }
      const c2 = find('กำไร/ขาดทุน รวมเป็นบาท');
      if (c2) { const v = c2.querySelector('.value'); v.style.color = pc(usdT + thbT); v.innerHTML = sg(usdT + thbT) + ' <span class="unit">THB</span>'; }
    })();
    box.innerHTML = clsHtml + `<h3 style="margin:0 0 8px;font-size:14px">สรุปมูลค่าต่อหลักทรัพย์ (THB) · ${rows.length} ตัว · รวม ${money(tot, 0)} ฿</h3>
      <div style="max-height:360px;overflow:auto"><table class="rpt"><thead><tr><th>หลักทรัพย์</th><th>ชนิด</th><th style="text-align:right">ต้นทุน (฿)</th><th style="text-align:right">มูลค่าตลาด (฿)</th><th style="text-align:right">กำไร/ขาดทุน (฿)</th><th style="text-align:right">สัดส่วน</th></tr></thead><tbody>` +
      rows.map(r => `<tr><td>${r.s}</td><td>${r.cls || ''}</td><td style="text-align:right">${money(r.inv, 0)}</td><td style="text-align:right">${r.mv == null ? '—' : money(r.mv, 0)}</td><td style="text-align:right;color:${pc(r.pl)}">${r.pl == null ? '—' : (r.pl >= 0 ? '+' : '') + money(r.pl, 0)}</td><td style="text-align:right">${tot ? fmt((r.mv ?? r.inv) / tot * 100, 1) + '%' : ''}</td></tr>`).join('') +
      `</tbody></table></div><div style="font-size:11px;color:var(--muted);margin-top:4px">USD แปลงเป็นบาทด้วยเรทล่าสุด · ไม่มีราคา = "—" (สัดส่วนใช้ต้นทุนแทน)</div>`;
  })();
  // ===== Crypto wallets: THB in / cash balance =====
  (function cryptoWallets() {
    const ct = allT.filter(t => t.asset_class === 'crypto'); const kp = document.getElementById('kpis');
    let box = document.getElementById('cryptoWallets');
    if (!ct.length || !kp) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.id = 'cryptoWallets'; box.className = 'card'; box.style.margin = '12px 0'; kp.parentNode.insertBefore(box, kp.nextSibling); }
    const W = {};
    ct.forEach(t => { const w = DL.trxAmName(t) || t.exchange || '-'; const g = W[w] || (W[w] = { dep: 0, wdr: 0, cash: 0, fee: 0 }); const v = +t.total_thb || 0;
      if (t.type === 'DEP' || t.type === 'ADJ') { g.dep += v; g.cash += v; } else if (t.type === 'WDR') { g.wdr += v; g.cash -= v + (+t.fee_thb || 0); }
      else if (isBuy(t)) g.cash -= v; else if (isSell(t)) g.cash += v; g.fee += (+t.fee_thb || 0); });
    const rs = Object.entries(W);
    box.innerHTML = `<h3 style="margin:0 0 8px;font-size:14px">🪙 Crypto wallets (THB)</h3><table class="rpt"><thead><tr><th>Wallet</th><th style="text-align:right">ฝากรวม</th><th style="text-align:right">ถอนรวม</th><th style="text-align:right">ลงเงินสุทธิ</th><th style="text-align:right">เงินบาทคงเหลือ</th><th style="text-align:right">ค่าธรรมเนียม</th></tr></thead><tbody>` +
      rs.map(([w, g]) => `<tr><td>${w}</td><td style="text-align:right">${money(g.dep, 2)}</td><td style="text-align:right">${money(g.wdr, 2)}</td><td style="text-align:right;font-weight:600">${money(g.dep - g.wdr, 2)}</td><td style="text-align:right">${money(g.cash, 2)}</td><td style="text-align:right">${money(g.fee, 2)}</td></tr>`).join('') + `</tbody></table>`;
  })();
  document.getElementById('dashSub').textContent =
    `${payload.trade_count || trades.length} รายการ จาก ${payload.file_count || '?'} ไฟล์ · ช่วง ${dmy(dates[0])} – ${dmy(dates[dates.length - 1])}`;
  document.getElementById('dashFoot').textContent =
    `อัปเดตข้อมูลเมื่อ ${payload.generated_at || '-'}` + (payload.source_folder ? ` · ที่มา: ${payload.source_folder}` : '');

  // Monthly invested
  const monthly = {};
  allT.filter(isBuy).forEach(t => { if (t.iso_date) { const m = t.iso_date.slice(0, 7); monthly[m] = (monthly[m] || 0) + (t.total_thb || 0); } });
  const months = Object.keys(monthly).sort();
  Highcharts.chart('chartMonthly', {
    chart: { type: 'column', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    xAxis: { categories: months.map(m => { const [y, mm] = m.split('-'); return `${mm}/${y.slice(2)}`; }), labels: { style: { color: C('--text2'), fontSize: '11px' } }, lineColor: C('--border-light') },
    yAxis: { title: { text: null }, labels: { style: { color: C('--text2') } }, gridLineColor: C('--border-light') },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, valueSuffix: ' THB', valueDecimals: 0 },
    plotOptions: { column: { color: C('--primary'), borderRadius: 3 } },
    series: [{ name: 'เงินลงทุน', data: months.map(m => Math.round(monthly[m] * 100) / 100) }],
    legend: { enabled: false }, credits: { enabled: false }
  });

  // Allocation pie
  const alloc = {};
  trades.filter(isBuy).forEach(t => { alloc[t.security] = (alloc[t.security] || 0) + (t.total_thb || 0); });
  const allocArr = Object.entries(alloc).map(([name, y]) => ({ name, y: Math.round(y * 100) / 100 })).sort((a, b) => b.y - a.y);
  const topN = allocArr.slice(0, 10);
  const other = allocArr.slice(10).reduce((a, x) => a + x.y, 0);
  if (other > 0) topN.push({ name: 'อื่นๆ', y: Math.round(other * 100) / 100 });
  const palette = ['--primary', '--info', '--success', '--warning', '--error', '--primary-light'].map(C);
  Highcharts.chart('chartAlloc', {
    chart: { type: 'pie', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, pointFormat: '<b>{point.y:,.0f} THB</b> ({point.percentage:.1f}%)' },
    plotOptions: { pie: { innerSize: '55%', dataLabels: { enabled: true, format: '{point.name}', style: { color: C('--text2'), fontSize: '11px' }, distance: 12 } } },
    series: [{ name: 'สัดส่วน', data: topN }],
    colors: [...palette, '#8b5cf6', '#ec4899', '#f97316', '#06b6d4', '#84cc16', '#64748b'],
    credits: { enabled: false }
  });

  // Cumulative invested
  const CUM_KEY = 'dimelog_cum_mode';
  const cumEl = document.getElementById('chartCumulative');
  const _old = document.getElementById('cumMode'); if (_old) _old.remove();
  const cumSel = null;
  function drawCum() {
  const held = cumSel && cumSel.value === 'held';
  const net = {};
  trades.forEach(t => { const u = +t.units || 0; if (isBuy(t)) net[t.security] = (net[t.security] || 0) + u; else if (isSell(t)) net[t.security] = (net[t.security] || 0) - u; });
  const byDate = {};
  trades.filter(isBuy).filter(t => !held || (net[t.security] || 0) > 1e-6).forEach(t => { if (t.iso_date) byDate[t.iso_date] = (byDate[t.iso_date] || 0) + (t.total_thb || DL.usdToThb(t.total_usd || 0, t.iso_date) || 0); });
  let cum = 0; const cumData = Object.keys(byDate).sort().map(d => { cum += byDate[d]; return [Date.parse(d), Math.round(cum * 100) / 100]; });
  Highcharts.chart('chartCumulative', {
    chart: { type: 'area', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    xAxis: { type: 'datetime', labels: { style: { color: C('--text2'), fontSize: '11px' }, format: '{value:%m/%y}' }, lineColor: C('--border-light') },
    yAxis: { title: { text: null }, labels: { style: { color: C('--text2') } }, gridLineColor: C('--border-light') },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, xDateFormat: '%d/%m/%Y', valueSuffix: ' THB', valueDecimals: 0 },
    plotOptions: { area: { color: C('--primary'), fillOpacity: 0.15, marker: { enabled: false }, lineWidth: 2 } },
    series: [{ name: 'เงินลงทุนสะสม', data: cumData }],
    legend: { enabled: false }, credits: { enabled: false }
  });
  }
  drawCum();

  // Asset class pie
  const clsAgg = {};
  trades.filter(isBuy).forEach(t => { const k = {offshore:'Offshore (หุ้นต่างประเทศ)', mutual_fund:'Mutual Fund (กองทุนรวม)', gold:'Gold (ทองคำ)'}[t.asset_class] || t.asset_class; clsAgg[k] = (clsAgg[k] || 0) + (t.total_thb || 0); });
  Highcharts.chart('chartClass', {
    chart: { type: 'pie', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, pointFormat: '<b>{point.y:,.0f} THB</b> ({point.percentage:.1f}%)' },
    plotOptions: { pie: { innerSize: '55%', dataLabels: { enabled: true, format: '{point.name}: {point.percentage:.0f}%', style: { color: C('--text2'), fontSize: '11px' }, distance: 12 } } },
    series: [{ name: 'สัดส่วน', data: Object.entries(clsAgg).map(([name, y]) => ({ name, y: Math.round(y * 100) / 100 })) }],
    colors: [C('--primary'), C('--info')],
    credits: { enabled: false }
  });

  // By custom type (from Classify tab) — buy value grouped by DL.typeOf(security)
  const typeAgg = {};
  trades.filter(isBuy).forEach(t => {
    const ty = DL.typeOf(t.security) || 'Unclassified';
    typeAgg[ty] = (typeAgg[ty] || 0) + (t.total_thb || 0);
  });
  const typeArr = Object.entries(typeAgg).map(([name, y]) => ({ name, y: Math.round(y * 100) / 100 })).sort((a, b) => b.y - a.y);
  const typePalette = ['--primary', '--info', '--success', '--warning', '--error', '--primary-light'].map(C).concat(['#8b5cf6', '#ec4899', '#06b6d4']);
  Highcharts.chart('chartType', {
    chart: { type: 'pie', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, pointFormat: '<b>{point.y:,.0f} THB</b> ({point.percentage:.1f}%)' },
    plotOptions: { pie: { innerSize: '55%', dataLabels: { enabled: true, format: '{point.name}: {point.percentage:.0f}%', style: { color: C('--text2'), fontSize: '11px' }, distance: 12 } } },
    series: [{ name: 'สัดส่วน', data: typeArr }],
    colors: typePalette,
    credits: { enabled: false }
  });
  Highcharts.chart('chartTypeBar', {
    chart: { type: 'bar', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    xAxis: { categories: typeArr.map(x => x.name), labels: { style: { color: C('--text2'), fontSize: '11px' } }, lineColor: C('--border-light') },
    yAxis: { title: { text: null }, labels: { style: { color: C('--text2') } }, gridLineColor: C('--border-light') },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, valueSuffix: ' THB', valueDecimals: 0 },
    plotOptions: { bar: { color: C('--primary'), borderRadius: 3, dataLabels: { enabled: true, format: '{point.y:,.0f}', style: { color: C('--text2'), fontWeight: '400' } } } },
    series: [{ name: 'เงินลงทุน', data: typeArr.map(x => x.y) }],
    legend: { enabled: false }, credits: { enabled: false }
  });

  // ---- Dividend by month (column, USD) ----
  const divMonths = Object.keys(divByMonth).sort();
  Highcharts.chart('chartDiv', {
    chart: { type: 'column', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
    title: { text: null },
    xAxis: { categories: divMonths.map(m => { const [y, mm] = m.split('-'); return `${mm}/${y.slice(2)}`; }), labels: { style: { color: C('--text2'), fontSize: '11px' } }, lineColor: C('--border-light') },
    yAxis: { title: { text: null }, labels: { style: { color: C('--text2') } }, gridLineColor: C('--border-light') },
    tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, valuePrefix: '$', valueDecimals: 2 },
    plotOptions: { column: { color: C('--success'), borderRadius: 3 } },
    series: [{ name: 'ปันผล (gross)', data: divMonths.map(m => Math.round(divByMonth[m] * 100) / 100) }],
    legend: { enabled: false }, credits: { enabled: false }
  });

  // ---- P/L by security (bar, green/red) ----
  if (plBySym.length) {
    Highcharts.chart('chartPL', {
      chart: { type: 'bar', backgroundColor: 'transparent', style: { fontFamily: C('--font') } },
      title: { text: null },
      xAxis: { categories: plBySym.map(x => x.sym), labels: { style: { color: C('--text2'), fontSize: '11px' } }, lineColor: C('--border-light') },
      yAxis: { title: { text: null }, labels: { style: { color: C('--text2') } }, gridLineColor: C('--border-light'), plotLines: [{ value: 0, color: C('--border'), width: 1 }] },
      tooltip: { backgroundColor: C('--surface'), borderColor: C('--border'), style: { color: C('--text') }, formatter: function () { const r = plBySym[this.point.index]; return `<b>${r.sym}</b><br/>${r.pl >= 0 ? '+' : ''}${Highcharts.numberFormat(r.pl, 2)} ${r.ccy}`; } },
      plotOptions: { bar: { borderRadius: 2, dataLabels: { enabled: true, formatter: function () { return (this.y >= 0 ? '+' : '') + Highcharts.numberFormat(this.y, 0); }, style: { color: C('--text2'), fontWeight: '400' } } } },
      series: [{ name: 'กำไร/ขาดทุน', data: plBySym.map(x => ({ y: x.pl, color: x.pl >= 0 ? C('--success') : (C('--error') || '#d33') })) }],
      legend: { enabled: false }, credits: { enabled: false }
    });
  } else {
    document.getElementById('chartPL').innerHTML = '<div style="display:flex;height:100%;align-items:center;justify-content:center;color:var(--muted);font-size:13px;text-align:center;padding:20px;">ยังไม่มีราคาปัจจุบัน<br>ใส่ราคาในหน้า Holdings เพื่อดูกำไร/ขาดทุน</div>';
  }
});
