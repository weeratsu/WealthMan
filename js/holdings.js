/* DimeLog — Holdings panel: สรุปต่อหลักทรัพย์ (symbol) + ราคาปัจจุบัน → กำไร/ขาดทุน
 * หน่วยคงเหลือ, เงินลงทุนสุทธิ, ต้นทุนเฉลี่ย, ราคาปัจจุบัน (กรอก/import), มูลค่าตลาด, กำไร/ขาดทุน (%)
 * ราคาเก็บใน localStorage (dimelog_prices) ทับค่าตั้งต้น window.DIME_PRICES (จาก OCR watchlist)
 * มี KPI รวม + ตารางเรียง/กรอง + คลิกดูรายละเอียด + Export/Template/Import ราคา
 */
DL.register('holdings', function (payload) {
  const trades = DL.allTrades();   // auto (parser) + manual (localStorage)
  const fmt = DL.fmt, money = DL.money, dmy = DL.dmy, clsLabel = DL.clsLabel;
  const BUY = { BUY: 1, SUB: 1, SWI: 1 }, SELL = { SEL: 1, SELL: 1, RED: 1, SWO: 1 };
  const PRICE_KEY = 'dimelog_prices';

  // ---- ราคาปัจจุบัน: localStorage ทับ seed ----
  function seedPrices() { return (window.DIME_PRICES && window.DIME_PRICES.prices) || {}; }
  function loadPrices() {
    const seed = Object.assign({}, seedPrices());
    try { Object.assign(seed, JSON.parse(localStorage.getItem(PRICE_KEY) || '{}') || {}); } catch (e) {}
    return seed;
  }
  function userPrices() { try { return JSON.parse(localStorage.getItem(PRICE_KEY) || '{}') || {}; } catch (e) { return {}; } }
  const NAV_KEY = 'dimelog_price_dates';
  function navDates() { try { return JSON.parse(localStorage.getItem(NAV_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveNavDates(m) { try { localStorage.setItem(NAV_KEY, JSON.stringify(m)); } catch (e) {} }
  function toIsoD(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}` : ''; }
    const s = String(v).trim(), m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    const MON = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
    const w = s.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]{3})[A-Za-z]*[\s\-\/,]+(\d{4})$/);
    if (w && MON[w[2].toLowerCase()]) return `${w[3]}-${String(MON[w[2].toLowerCase()]).padStart(2,'0')}-${w[1].padStart(2,'0')}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s); return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function setPrice(sym, val) {
    { const nd = navDates(); if (val === '' || val == null || isNaN(+val)) delete nd[sym]; else nd[sym] = new Date().toISOString().slice(0, 10); saveNavDates(nd); }
    const m = userPrices();
    if (val === '' || val == null || isNaN(+val)) delete m[sym]; else m[sym] = +val;
    try { localStorage.setItem(PRICE_KEY, JSON.stringify(m)); } catch (e) {}
  }

  // ---- aggregate per security ----
  function build() {
    const prices = loadPrices();
    const m = {};
    trades.forEach(t => {
      const s = t.security || '-';
      if (m[s] && !m[s].am && DL.trxAmName) m[s].am = DL.trxAmName(t) || '';
      const a = m[s] || (m[s] = {
        sym: s, cls: t.asset_class, am: (DL.trxAmName && DL.trxAmName(t)) || '', fund_type: t.fund_type || '', units: 0, inv_thb: 0, inv_usd: 0,
        buy_thb: 0, sell_thb: 0, buy_units: 0, sell_units: 0, fees_thb: 0, buys: 0, sells: 0, n: 0, ccy: '', first: '', last: '',
      });
      a.cls = t.asset_class;
      if (t.fund_type) a.fund_type = t.fund_type;
      if (t.ccy) a.ccy = t.ccy;
      const u = t.units || 0;
      // Invested (THB): ถ้ารายการไม่มี total_thb (เช่น USD อย่าง GLDOZUSD) ให้แปลงจาก total_usd ด้วยเรทวันทำรายการ
      const thbVal = (t.total_thb != null && t.total_thb !== '') ? t.total_thb
                     : (t.total_usd != null ? (DL.usdToThb(t.total_usd, t.iso_date) || 0) : 0);
      if (BUY[t.type]) { a.units += u; a.buys++; a.inv_thb += (thbVal || 0); a.inv_usd += (t.total_usd || 0); a.buy_thb += (thbVal || 0); a.buy_usd = (a.buy_usd || 0) + (+t.total_usd || 0); a.buy_units += u; }
      else if (SELL[t.type]) { const _r = a.units > 1e-9 ? Math.min(1, u / a.units) : 1; a.inv_thb -= a.inv_thb * _r; a.inv_usd -= a.inv_usd * _r; a.units -= u; a.sells++; a.sell_thb += (thbVal || 0); a.sell_usd = (a.sell_usd || 0) + (+t.total_usd || 0); a.sell_units += u; }
      a.fees_thb += (t.fee_thb || 0);
      a.n++;
      const d = t.iso_date || '';
      if (d) { a.first = a.first ? (d < a.first ? d : a.first) : d; a.last = a.last ? (d > a.last ? d : a.last) : d; }
    });
    return Object.values(m).map(a => {
      a.type = DL.typeOf(a.sym) || '';
      a.held = a.units > 0.0000001;
      a.avg_native = a.held ? (a.ccy === 'USD' ? a.inv_usd / a.units : a.inv_thb / a.units) : null;
      a.inv_native = a.ccy === 'USD' ? a.inv_usd : a.inv_thb;   // เงินลงทุนในสกุลเดียวกับราคา
      // ราคาปัจจุบัน (สกุลเดียวกับหลักทรัพย์)
      const p = prices[a.sym];
      a.price = (p == null || p === '') ? null : +p;
      if (a.held && a.price != null) {
        a.mkt_native = a.price * (a.units / DL.priceDivisor(a.sym));  // มูลค่าตลาด (native) — ÷divisor กันหน่วยราคา≠หน่วย units (เช่นทอง HSH)
        a.pl_native = a.mkt_native - a.inv_native;        // กำไร/ขาดทุน (native)
        a.pl_pct = a.inv_native ? (a.pl_native / a.inv_native) * 100 : null;
      } else { a.mkt_native = null; a.pl_native = null; a.pl_pct = null; }
      // Realized P/L (THB): กำไร/ขาดทุนจากส่วนที่ขายไปแล้ว = เงินที่ได้จากขาย − ต้นทุนของหน่วยที่ขาย
      // ต้นทุนหน่วยที่ขาย = buy_thb × (หน่วยที่ขาย ÷ หน่วยที่ซื้อทั้งหมด)
      if (a.sell_thb > 0) {
        if (a.units <= 0.0000001) {
          a.realized_thb = a.sell_thb - a.buy_thb;              // ขายหมด: ได้ขาย − ต้นทุนซื้อทั้งหมด
        } else if (a.buy_units > 0) {
          const avgCost = a.buy_thb / a.buy_units;              // ต้นทุนเฉลี่ย/หน่วย
          a.realized_thb = a.sell_thb - avgCost * a.sell_units; // ขายบางส่วน: ได้ขาย − (ต้นทุนเฉลี่ย × หน่วยที่ขาย)
        } else { a.realized_thb = null; }
      } else { a.realized_thb = null; }
      return a;
    });
  }

  let ROWS = build();
  let sortCol = 'inv_thb', sortDir = -1;

  const kpiEl = document.getElementById('hldKpis');
  const body = document.getElementById('hldBody');
  const countEl = document.getElementById('hldCount');
  const searchEl = document.getElementById('hldSearch');
  const clsEl = document.getElementById('hldClass');
  const typeEl = document.getElementById('hldType');
  // Dec 9 2026: hide closed (sold-out) rows option, remembered
  const HC_KEY = 'wm_hld_hide_closed';
  const hideClosed = () => localStorage.getItem(HC_KEY) === '1';
  (function hcBox() { if (document.getElementById('hldHideClosed') || !countEl) return;
    const l = document.createElement('label'); l.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:13px;margin-right:8px;cursor:pointer;white-space:nowrap';
    l.innerHTML = '<input type="checkbox" id="hldHideClosed" style="width:auto;margin:0"> ซ่อนตัวที่ปิดแล้ว';
    countEl.parentNode.insertBefore(l, countEl);
    const cb = l.querySelector('input'); cb.checked = hideClosed();
    cb.onchange = () => { localStorage.setItem(HC_KEY, cb.checked ? '1' : ''); render && render(); }; })();

  // class filter — ดึงจาก master (allClasses)
  DL.buildClassOptions(clsEl, 'All classes');
  // type filter — cascade ตาม class ที่เลือก (ดึง type จริงของ security ในคลาสนั้น)
  function populateHldType() {
    if (!typeEl) return;
    const fc = clsEl.value; const prev = typeEl.value;
    const syms = [...new Set(trades.filter(t => !fc || t.asset_class === fc).map(t => t.security).filter(Boolean))];
    const types = [...new Set(syms.map(s => DL.typeOf(s)).filter(Boolean))].sort();
    typeEl.innerHTML = '<option value="">All types</option>' + types.map(t => `<option value="${t}">${t}</option>`).join('');
    if (prev && types.includes(prev)) typeEl.value = prev;
  }
  populateHldType();
  // security filter — cascade ตาม class + type
  const secEl = document.getElementById('hldSec');
  function populateHldSec() {
    if (!secEl) return;
    const fc = clsEl.value, ft = typeEl.value; const prev = secEl.value;
    const syms = [...new Set(trades.filter(t =>
      (!fc || t.asset_class === fc) && (!ft || (DL.typeOf(t.security) || '') === ft)
    ).map(t => t.security).filter(Boolean))].sort();
    secEl.innerHTML = '<option value="">All securities</option>' + syms.map(s => `<option value="${String(s).replace(/"/g,'&quot;')}">${s}</option>`).join('');
    if (prev && syms.includes(prev)) secEl.value = prev;
  }
  populateHldSec();

  function kpis(rows) {
    const held = rows.filter(r => r.held);
    const totTHB = rows.reduce((s, r) => s + r.inv_thb, 0);
    // กำไร/ขาดทุน รวม (เฉพาะที่มีราคา) — แยกสกุล USD/THB
    let plUsd = 0, plThb = 0, haveUsd = false, haveThb = false;
    held.forEach(r => {
      if (r.pl_native == null) return;
      if (r.ccy === 'USD') { plUsd += r.pl_native; haveUsd = true; }
      else { plThb += r.pl_native; haveThb = true; }
    });
    const priced = held.filter(r => r.price != null).length;
    const card = (label, val, unit, cls) => `<div class="kpi"><div class="label">${label}</div><div class="value"${cls ? ` style="color:${cls}"` : ''}>${val}${unit ? ` <span class="unit">${unit}</span>` : ''}</div></div>`;
    const plColor = v => v > 0 ? 'var(--success)' : v < 0 ? 'var(--error,#d33)' : '';
    // เรท USD→THB ล่าสุดที่ใช้แปลง + กำไร USD คิดเป็นบาท
    const fxUsed = DL.fxRate(null);                       // เรทล่าสุด
    const plUsdInThb = DL.usdToThb(plUsd, null);          // กำไรฝั่ง USD เป็นบาท
    const priv = DL.isPrivate();
    const usdThbSfx = haveUsd ? (priv ? ' (≈฿•••)' : (plUsdInThb != null ? ` (≈${plUsdInThb < 0 ? '-' : ''}฿${fmt(Math.abs(plUsdInThb), 0)})` : '')) : '';
    const plStr = (haveUsd ? (plUsd >= 0 ? '+' : '') + money(plUsd, 2) + ' USD' + usdThbSfx : '') +
                  (haveUsd && haveThb ? ' · ' : '') +
                  (haveThb ? (plThb >= 0 ? '+' : '') + money(plThb, 0) + ' THB' : '') || '—';
    // รวมเป็นบาททั้งหมด = กำไร THB + กำไร USD แปลงบาท
    // Dec 9 2026: THB view = market value at today's FX − cost at each trade's FX (same as Dashboard) → price + FX split
    let mvUsdThb = 0, costUsdThb = 0; held.forEach(r => { if (r.ccy === 'USD' && r.pl_native != null) { mvUsdThb += DL.usdToThb(r.mkt_native, null) || 0; costUsdThb += r.inv_thb || 0; } });
    const plUsdThbReal = mvUsdThb - costUsdThb, fxGain = plUsdThbReal - (plUsdInThb || 0);
    const plAllThb = (haveThb ? plThb : 0) + (haveUsd ? plUsdThbReal : 0);
    const canAllThb = haveThb || plUsdInThb != null;
    const allThbVal = priv ? '•••••' : (canAllThb ? (plAllThb >= 0 ? '+' : '') + fmt(plAllThb, 0) : '—');
    const fxNote = fxUsed != null ? `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">${haveUsd && !priv ? `หุ้น US: ราคา ${(plUsdInThb||0) >= 0 ? '+' : ''}${fmt(plUsdInThb || 0, 0)} · ค่าเงิน ${fxGain >= 0 ? '+' : ''}${fmt(fxGain, 0)} · ` : ''}ใช้เรท ≈ ${fmt(fxUsed, 2)} ฿/USD</div>` : '';
    const cardN = (label, val, unit, cls, note) => `<div class="kpi"><div class="label">${label}</div><div class="value"${cls ? ` style="color:${cls}"` : ''}>${val}${unit ? ` <span class="unit">${unit}</span>` : ''}</div>${note || ''}</div>`;
    kpiEl.innerHTML =
      cardN('เงินลงทุนสุทธิ', money(totTHB, 0), 'THB', '', '<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">เฉพาะที่ยังถืออยู่ (ไม่รวมที่ขายหมด)</div>') +
      cardN('ถืออยู่', held.length, 'ตัว', '', '<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">เฉพาะที่ยังถือ · Dashboard นับรวมที่ขายหมด</div>') +
      (() => { let mv = 0, n = 0; held.forEach(r => { if (r.mkt_native == null) return; n++; mv += r.ccy === 'USD' ? (DL.usdToThb(r.mkt_native, null) || 0) : r.mkt_native; });
        return cardN('มูลค่าตลาด', money(mv, 0), 'THB', '', `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">${n}/${held.length} ตัวที่มีราคา · USD แปลงเรทล่าสุด</div>`); })() +
      (() => { const S = new Set(rows.map(r => r.sym)); let imp = [], del = []; try { imp = JSON.parse(localStorage.getItem('dimelog_dividends_import') || '[]') || []; del = JSON.parse(localStorage.getItem('dimelog_dividends_deleted') || '[]') || []; } catch (e) {}
        const D = (((window.INV_DIVIDENDS || {}).dividends) || []).concat(imp).filter(d => S.has(d.security) && !(Array.isArray(del) && del.includes(d.security + '|' + String(d.pay_date).slice(0, 10))));
        const yNow = String(new Date().getFullYear()); let tot = 0, ytd = 0;
        D.forEach(d => { const n = d.net != null && d.net !== '' ? +d.net : ((+d.gross || +d.gross_usd || 0) - (+d.wht || +d.wht_usd || 0)); const v = (d.ccy || 'USD') === 'THB' ? n : (DL.usdToThb(n, d.pay_date) || 0); tot += v; if (String(d.pay_date).slice(0, 4) === yNow) ytd += v; });
        window.__hldDivTot = tot;
        return cardN('ปันผลรับ (สุทธิ)', money(tot, 0), 'THB', 'var(--success)', `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">ปี ${yNow}: ${money(ytd, 0)} ฿ · ${D.length} ครั้ง · ตามตัวกรอง</div>`); })() +
      (() => { const b = rows.reduce((s, r) => s + (r.buy_thb || 0), 0), sl = rows.reduce((s, r) => s + (r.sell_thb || 0), 0);
        return cardN('ซื้อ / ขาย ทั้งหมด', money(b, 0) + ' <span class="unit">/</span> ' + money(sl, 0), 'THB', '', `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">ซื้อสะสม · ขายสะสม (รวมตัวที่ปิดแล้ว · ตามตัวกรอง)</div>`); })() +
      card('ใส่ราคาแล้ว', priced + '/' + held.length, 'ตัว') +
      cardN('กำไร/ขาดทุน (ที่มีราคา)', plStr, '', plColor(haveUsd ? plUsd : plThb), fxNote) +
      cardN('กำไร/ขาดทุน รวมเป็นบาท', allThbVal, 'THB', plColor(plAllThb), fxNote) +
      (() => { const dv = window.__hldDivTot || 0, tr = plAllThb + dv, pct = totTHB ? tr / totTHB * 100 : 0;
        return cardN('Total Return (รวมปันผล)', priv ? '•••••' : (tr >= 0 ? '+' : '') + fmt(tr, 0), 'THB', plColor(tr), `<div class="kpi-note" style="font-size:11px;color:var(--muted);margin-top:2px;">${priv ? '' : (pct >= 0 ? '+' : '') + fmt(pct, 1) + '% · '}กำไร/ขาดทุน + ปันผลสุทธิ</div>`); })();
    // Dec 23 2026: summary TABLE (THB · USD · รวม ฿) + Total Return card — replaces KPI cards (user-approved mockup)
    (function summaryTable() {
      const TH = rows.filter(r => r.ccy !== 'USD'), US = rows.filter(r => r.ccy === 'USD'), H = a => a.filter(r => r.held);
      const sm = (a, f) => a.reduce((s, r) => s + (+f(r) || 0), 0);
      const S = new Set(rows.map(r => r.sym)); let imp = [], del = []; try { imp = JSON.parse(localStorage.getItem('dimelog_dividends_import') || '[]') || []; del = JSON.parse(localStorage.getItem('dimelog_dividends_deleted') || '[]') || []; } catch (e) {}
      let dT = 0, dU = 0, dUT = 0;
      (((window.INV_DIVIDENDS || {}).dividends) || []).concat(imp).filter(d => S.has(d.security) && !(Array.isArray(del) && del.includes(d.security + '|' + String(d.pay_date).slice(0, 10)))).forEach(d => {
        const n = d.net != null && d.net !== '' ? +d.net : ((+d.gross || +d.gross_usd || 0) - (+d.wht || +d.wht_usd || 0));
        if ((d.ccy || 'USD') === 'THB') dT += n; else { dU += n; dUT += DL.usdToThb(n, d.pay_date) || 0; } });
      const t = { buy: sm(TH, r => r.buy_thb), sell: sm(TH, r => r.sell_thb), net: sm(H(TH), r => r.inv_thb), mkt: sm(H(TH).filter(r => r.mkt_native != null), r => r.mkt_native), pl: haveThb ? plThb : 0, div: dT };
      const u = { buy: sm(US, r => r.buy_usd), sell: sm(US, r => r.sell_usd), net: sm(H(US), r => r.inv_usd), mkt: sm(H(US).filter(r => r.mkt_native != null), r => r.mkt_native), pl: haveUsd ? plUsd : 0, div: dU,
        buyT: sm(US, r => r.buy_thb), sellT: sm(US, r => r.sell_thb), netT: sm(H(US), r => r.inv_thb), mktT: mvUsdThb || 0, plT: plUsdInThb || 0, fxT: haveUsd ? fxGain : 0, divT: dUT };
      const showT = TH.length > 0, showU = US.length > 0;
      const sg = (v, d) => (v > 0 ? '+' : '') + money(v, d == null ? 0 : d), cl = v => v > 0 ? 'g' : v < 0 ? 'r' : '';
      const sub = v => `<div class="hs-s">≈฿${money(v, 0)}</div>`;
      const row = (l, tv, uv, utv, allv, signed) => `<tr><td>${l}</td>${showT ? `<td class="n ${signed ? cl(tv) : ''}">${tv == null ? '<span class="hs-s">—</span>' : signed ? sg(tv) : money(tv, 0)}</td>` : ''}${showU ? `<td class="n ${signed ? cl(utv) : ''}">${uv == null ? (utv == null ? '<span class="hs-s">—</span>' : '≈฿' + (signed ? sg(utv) : money(utv, 0))) : (signed ? sg(uv, 2) : money(uv, 2)) + sub(utv)}</td>` : ''}<td class="n all ${signed ? cl(allv) : ''}">${signed ? sg(allv) : money(allv, 0)}</td></tr>`;
      const totT = t.pl + t.div, totUT = u.plT + u.fxT + u.divT, tot = totT + totUT, netAll = t.net + u.netT, mktAll = t.mkt + u.mktT;
      const parts = [['ราคา', t.pl + u.plT, 'var(--primary)'], ['ค่าเงิน', u.fxT, 'var(--info,#3b82f6)'], ['ปันผล', t.div + u.divT, 'var(--success)']].filter(p => p[1]);
      const ab = parts.reduce((s, p) => s + Math.abs(p[1]), 0) || 1;
      kpiEl.style.display = 'block';
      kpiEl.innerHTML = `<style>.hs-wrap{display:grid;grid-template-columns:minmax(0,1.8fr) minmax(0,1fr);gap:12px}.hs-box{background:var(--surface);border:1px solid var(--border-light,var(--border));border-radius:12px;padding:12px 14px;min-width:0;overflow-x:auto}
        .hs-t{width:100%;border-collapse:collapse;font-size:13px}.hs-t th{font-weight:500;color:var(--muted);font-size:12px;text-align:right;padding:5px 8px;border-bottom:1px solid var(--border)}.hs-t th:first-child,.hs-t td:first-child{text-align:left}
        .hs-t td{padding:6px 8px;border-bottom:1px solid var(--border-light,var(--border));white-space:nowrap}.hs-t td.n{text-align:right;font-family:var(--mono);font-variant-numeric:tabular-nums}.hs-t .all{background:var(--bg,transparent)}
        .hs-t tr.tt td{font-weight:700;border-top:1px solid var(--border);border-bottom:0}.hs-s{color:var(--muted);font-size:11px;font-weight:400}.hs-t .g,.hs-big.g{color:var(--success)}.hs-t .r,.hs-big.r{color:var(--error,#d33)}
        .hs-big{font-size:26px;font-weight:700;font-family:var(--mono)}.hs-bar{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:8px 0 6px;background:var(--border-light,#eee)}.hs-bar i{display:block;height:100%}
        @media(max-width:900px){.hs-wrap{grid-template-columns:1fr}}</style>
      <div class="hs-wrap"><div class="hs-box"><table class="hs-t"><tr><th></th>${showT ? '<th>🇹🇭 THB</th>' : ''}${showU ? '<th>🇺🇸 USD</th>' : ''}<th class="all">รวม (฿)</th></tr>
        ${row('ซื้อสะสม', t.buy, u.buy, u.buyT, t.buy + u.buyT)}
        ${row('ขายสะสม', t.sell, u.sell, u.sellT, t.sell + u.sellT)}
        ${row(`เงินลงทุนสุทธิ <span class="hs-s">(${held.length} ตัวที่ถืออยู่)</span>`, t.net, u.net, u.netT, netAll)}
        ${row(`มูลค่าตลาด <span class="hs-s">(ราคาครบ ${priced}/${held.length})</span>`, t.mkt, u.mkt, u.mktT, mktAll)}
        ${row('กำไร/ขาดทุน (ราคา) <div class="hs-s">ราคาหุ้นขึ้น/ลง เทียบราคาซื้อ (USD แปลงเรทวันนี้)</div>', t.pl, u.pl, u.plT, t.pl + u.plT, true)}
        ${showU ? row('กำไร/ขาดทุน (ค่าเงิน) <div class="hs-s">บาทอ่อน = ได้ · เรทวันนี้ vs เรทตอนซื้อ</div>', null, null, u.fxT, u.fxT, true) : ''}
        ${row('ปันผลรับสุทธิ', t.div, u.div, u.divT, t.div + u.divT, true)}
        <tr class="tt"><td>Total Return</td>${showT ? `<td class="n ${cl(totT)}">${sg(totT)}</td>` : ''}${showU ? `<td class="n ${cl(totUT)}">≈฿${sg(totUT)}</td>` : ''}<td class="n all ${cl(tot)}">${sg(tot)}</td></tr></table>
        <div class="hs-s" style="margin-top:6px">💡 หุ้น US: ถ้าขายวันนี้แล้วแลกเป็นบาท กำไรจริง = ราคา + ค่าเงิน (เช่น หุ้นลง −4,941 แต่บาทอ่อน +4,691 → รวม ≈ −250) · ตามตัวกรอง · USD แปลงบาท: ต้นทุน = เรทวันซื้อ, มูลค่า = เรทล่าสุด${fxUsed ? ' (≈ ' + fmt(fxUsed, 2) + ' ฿/USD)' : ''}</div></div>
      <div class="hs-box"><div class="hs-s">ผลตอบแทนรวม</div><div class="hs-big ${cl(tot)}">${sg(tot)} ฿</div><div class="hs-s">${netAll && !priv ? (tot >= 0 ? '+' : '') + fmt(tot / netAll * 100, 1) + '% ของเงินลงทุนสุทธิ' : ''}</div>
        <div class="hs-bar">${parts.map(p => `<i style="width:${Math.abs(p[1]) / ab * 100}%;background:${p[2]}"></i>`).join('')}</div>
        <table class="hs-t">${parts.map(p => `<tr><td><span style="color:${p[2]}">■</span> ${p[0]}</td><td class="n ${cl(p[1])}">${sg(p[1])}</td></tr>`).join('')}</table>
        ${showT && showU && mktAll ? `<div class="hs-s" style="margin-top:8px">🇹🇭 ${fmt(t.mkt / mktAll * 100, 0)}% · 🇺🇸 ${fmt(u.mktT / mktAll * 100, 0)}% ของมูลค่าตลาด</div>` : ''}</div></div>`;
    })();
  }

  function current() {
    const q = (searchEl.value || '').trim().toLowerCase();
    const fc = clsEl.value, ft = typeEl.value, fs = secEl ? secEl.value : '';
    let list = ROWS.filter(r => {
      if (q && !DL.smatch(q, r.sym, r.am)) return false;
      if (fc && r.cls !== fc) return false;
      if (ft && r.type !== ft) return false;
      if (fs && r.sym !== fs) return false;
      if (q && false) return false;
      if (hideClosed() && !(r.units > 1e-6)) return false;
      return true;
    });
    const dir = sortDir;
    list.sort((a, b) => {
      let va = a[sortCol], vb = b[sortCol];
      if (typeof va === 'number' || typeof vb === 'number' || va == null || vb == null) {
        return ((va || 0) - (vb || 0)) * dir;
      }
      va = (va || '').toString().toLowerCase(); vb = (vb || '').toString().toLowerCase();
      return va < vb ? -dir : va > vb ? dir : 0;
    });
    return list;
  }

  function plCell(r) {
    if (!r.held) return '<td>—</td><td>—</td>';
    if (r.price == null) return '<td style="color:var(--muted)">ใส่ราคา</td><td>—</td>';
    const col = r.pl_native > 0 ? 'var(--success)' : r.pl_native < 0 ? 'var(--error,#d33)' : 'var(--text)';
    const sign = r.pl_native >= 0 ? '+' : '';
    const pct = r.pl_pct != null ? ` (${sign}${fmt(r.pl_pct, 1)}%)` : '';
    // มูลค่าตลาด USD → เติม (≈฿) ด้วยเรทล่าสุด (today/nearest)
    let mktThb = '';
    if (r.ccy === 'USD' && !DL.isPrivate()) { const b = DL.usdToThb(r.mkt_native, null); if (b != null) mktThb = `<span style="color:var(--muted);font-size:11px"> (≈฿${fmt(b, 0)})</span>`; }
    return `<td>${money(r.mkt_native, 2)}${mktThb}</td>` +
           `<td style="color:${col}">${sign}${money(r.pl_native, 2)}${pct}</td>`;
  }

  function render() {
    const list = current();
    kpis(list);
    countEl.textContent = `${list.length} หลักทรัพย์`;
    body.innerHTML = list.map(r => {
      const unitStr = (r.units).toLocaleString('en-US', { maximumFractionDigits: 7 });
      const avg = r.avg_native != null ? fmt(r.avg_native, 4) : '—';
      const typeTag = r.type ? r.type : '<span style="color:var(--muted)">—</span>';
      const priceInput = r.held
        ? `<input type="number" step="any" class="hld-price" data-sym="${r.sym.replace(/"/g, '&quot;')}" value="${r.price != null ? r.price : ''}" placeholder="—" style="width:92px;text-align:right;font-family:var(--mono);font-size:12px;padding:3px 6px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface);color:var(--text);">`
        : '<span style="color:var(--muted)">—</span>';
      return `<tr${r.held ? '' : ' style="opacity:.55"'}>
        <td class="yr hld-sym" data-sym="${r.sym.replace(/"/g, '&quot;')}" style="cursor:pointer" title="คลิกดูรายการของ ${r.sym}">${r.sym}${r.held ? '' : ' <span style="font-size:10px;color:var(--muted)">(ปิดแล้ว)</span>'}</td>
        <td style="text-align:left;font-family:var(--font)">${clsLabel(r.cls)}</td>
        <td style="text-align:left;font-family:var(--font)">${typeTag}</td>
        <td style="text-align:left;font-family:var(--font);white-space:nowrap">${r.am || '<span style="color:var(--muted)">—</span>'}</td>
        <td>${unitStr}</td>
        <td>${r.ccy || '-'}</td>
        <td>${avg}</td>
        <td>${priceInput}${r.held && navDates()[r.sym] ? `<div style="font-size:10px;color:var(--muted);margin-top:2px" title="NAV date">NAV ${dmy(navDates()[r.sym])}</div>` : ''}</td>
        ${plCell(r)}
        <td>${money(r.inv_thb, 2)}</td>
        <td>${r.realized_thb != null ? `<b style="color:${r.realized_thb >= 0 ? 'var(--success)' : 'var(--error,#d33)'}">${r.realized_thb >= 0 ? '+' : ''}${money(r.realized_thb, 0)}</b>` : '<span style="color:var(--muted)">—</span>'}</td>
        <td>${r.n}</td>
      </tr>`;
    }).join('');
    fitHldWrap();
    // คลิกชื่อ -> detail
    body.querySelectorAll('.hld-sym').forEach(td => td.addEventListener('click', () => openDetail(td.getAttribute('data-sym'))));
    // แก้ราคา -> บันทึก + re-render (เฉพาะแถวนั้น KPI อัปเดต)
    body.querySelectorAll('input.hld-price').forEach(inp => {
      inp.addEventListener('change', () => {
        setPrice(inp.getAttribute('data-sym'), inp.value);
        ROWS = build(); render();
      });
    });
  }

  // ---- detail drill-down ----
  function openDetail(sym) {
    const rows = trades.filter(t => t.security === sym)
      .sort((a, b) => (a.iso_date || '').localeCompare(b.iso_date || ''));
    const a = ROWS.find(r => r.sym === sym);
    const dlg = document.getElementById('hldDetail');
    document.getElementById('hldDetailTitle').textContent = sym + '  ·  ' + clsLabel(a.cls) + (a.type ? '  ·  ' + a.type : '');
    const plTxt = (a.pl_native != null) ? ` · กำไร/ขาดทุน <b style="color:${a.pl_native >= 0 ? 'var(--success)' : 'var(--error,#d33)'}">${a.pl_native >= 0 ? '+' : ''}${money(a.pl_native, 2)} ${a.ccy}${a.pl_pct != null ? ` (${a.pl_pct >= 0 ? '+' : ''}${fmt(a.pl_pct, 1)}%)` : ''}</b>` : '';
    document.getElementById('hldDetailSub').innerHTML =
      `หน่วยคงเหลือ <b>${a.units.toLocaleString('en-US', { maximumFractionDigits: 7 })}</b> · ` +
      `เงินลงทุนสุทธิ <b>฿${money(a.inv_thb, 2)}</b>` + (a.inv_usd ? ` ($${money(a.inv_usd, 2)})` : '') +
      ` · ต้นทุนเฉลี่ย <b>${a.avg_native != null ? fmt(a.avg_native, 4) : '—'}</b> ${a.ccy || ''}/หน่วย` +
      (a.price != null ? ` · ราคาปัจจุบัน <b>${fmt(a.price, 4)} ${a.ccy}</b>` : '') + plTxt;
    document.getElementById('hldDetailBody').innerHTML = rows.map(t => `<tr>
      <td class="yr">${dmy(t.iso_date)}</td>
      <td style="font-family:var(--font)">${t.type}</td>
      <td>${(t.units || 0).toLocaleString('en-US', { maximumFractionDigits: 7 })}</td>
      <td>${fmt(t.price, 4)}</td>
      <td>${t.ccy || '-'}</td>
      <td>${money(t.total_thb, 2)}</td>
      <td>${t.total_usd != null ? money(t.total_usd, 2) : '—'}</td>
      <td>${money(t.fee_thb, 2)}</td>
    </tr>`).join('');
    dlg.style.display = 'flex';
  }
  function closeDetail() { document.getElementById('hldDetail').style.display = 'none'; }
  document.getElementById('hldDetailClose').onclick = closeDetail;
  document.getElementById('hldDetail').addEventListener('click', e => { if (e.target.id === 'hldDetail') closeDetail(); });

  // ---- sortable headers ----
  const headerMap = ['sym', 'cls', 'type', 'am', 'units', 'ccy', 'avg_native', 'price', 'mkt_native', 'pl_native', 'inv_thb', 'realized_thb', 'n'];
  const thead = document.querySelector('#hldTable thead tr');
  if (thead && !thead.dataset.sortable) {
    thead.dataset.sortable = '1';
    [...thead.children].forEach((th, i) => {
      th.style.cursor = 'pointer'; th.title = 'คลิกเพื่อเรียง';
      th.addEventListener('click', () => {
        const col = headerMap[i]; if (!col) return;
        if (sortCol === col) sortDir = -sortDir; else { sortCol = col; sortDir = (typeof ROWS[0]?.[col] === 'number' || ROWS.some(r => typeof r[col] === 'number')) ? -1 : 1; }
        render();
      });
    });
  }

  searchEl.oninput = render;
  clsEl.onchange = () => { populateHldType(); populateHldSec(); render(); };
  typeEl.onchange = () => { populateHldSec(); render(); };
  if (secEl) secEl.onchange = render;

  // ---- Export / Template / Import ราคา ----
  document.getElementById('btnHldExport').onclick = function () {
    const rows = current().filter(r => r.held).map(r => ({
      'หลักทรัพย์': r.sym, 'สกุล': r.ccy, 'หน่วยคงเหลือ': r.units,
      'ต้นทุนเฉลี่ย': r.avg_native, 'ราคาปัจจุบัน': r.price,
      'มูลค่าตลาด': r.mkt_native, 'กำไร/ขาดทุน': r.pl_native, '%': r.pl_pct,
      'เงินลงทุน (THB)': r.inv_thb,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Holdings');
    XLSX.writeFile(wb, `WealthMan_Holdings_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  document.getElementById('btnHldTemplate').onclick = function () {
    // template: ทุก symbol ที่ถืออยู่ + ราคาปัจจุบัน · หัวคอลัมน์เป็น security/price/ccy (ตรงกับที่ import อ่าน)
    const rows = ROWS.filter(r => r.held).sort((a, b) => a.sym.localeCompare(b.sym))
      .map(r => ({ security: r.sym, price: r.price != null ? r.price : '', ccy: r.ccy, nav_date: navDates()[r.sym] || '' }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows, { header: ['security', 'price', 'ccy', 'nav_date'] });
    XLSX.utils.book_append_sheet(wb, ws, 'Prices');
    XLSX.writeFile(wb, 'WealthMan_Prices_Template.xlsx');
  };
  document.getElementById('btnHldImport').onclick = () => document.getElementById('hldImportFile').click();
  document.getElementById('hldImportFile').onchange = function (ev) {
    const file = ev.target.files[0]; if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const wb = XLSX.read(rd.result, { type: 'binary' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        const m = userPrices(); const nd = navDates(); const today = new Date().toISOString().slice(0, 10); let n = 0;
        rows.forEach(r => {
          // รับหัวคอลัมน์ได้ทั้งอังกฤษ (security/price) และไทย (จาก Template: ชื่อหลักทรัพย์/ราคาปัจจุบัน...)
          const sym = (r.security != null ? r.security : (r['ชื่อหลักทรัพย์'] != null ? r['ชื่อหลักทรัพย์'] : '')).toString().trim();
          let price = (r.price != null && r.price !== '') ? r.price : r['ราคาปัจจุบัน (ต่อหน่วย)'];
          if (!sym) return;
          if (price === '' || price == null || isNaN(+price)) return;
          m[sym] = +price; n++;
          nd[sym] = toIsoD(r.nav_date != null && r.nav_date !== '' ? r.nav_date : r['NAV date']) || today;
        });
        saveNavDates(nd);
        if (!n) throw new Error('ไม่พบราคาที่ถูกต้อง (ต้องมีคอลัมน์ security + price)');
        localStorage.setItem(PRICE_KEY, JSON.stringify(m));
        ROWS = build(); render();
        DL.toast('นำเข้าราคาสำเร็จ: ' + n + ' รายการ');
      } catch (e) { DL.toast('นำเข้าไม่สำเร็จ: ' + e.message); }
      ev.target.value = '';
    };
    rd.readAsBinaryString(file);
  };

  function fitHldWrap() {
    const t = document.getElementById('hldTable'); const w = t && t.parentElement; if (!w || !w.offsetParent) return;
    w.classList.add('div-wrap');
    w.style.height = Math.max(260, window.innerHeight - Math.max(w.getBoundingClientRect().top, 0) - 24) + 'px';
  }
  window.addEventListener('resize', fitHldWrap);
  ROWS = build();
  render();
});
