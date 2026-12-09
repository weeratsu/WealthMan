/* WealthMan — Thai Tax (Dec 9 2026): Thai dividends (stocks/funds) + tax-saving fund deductions per year. Estimate only. */
DL.register('taxth', function () {
  const el = document.getElementById('panel-taxth'), money = DL.money, fmt = DL.fmt;
  const IK = 'wm_tax_income'; let INC = {}; try { INC = JSON.parse(localStorage.getItem(IK) || '{}') || {}; } catch (e) {}
  const RK = 'wm_tax_base'; let NB = {}; try { NB = JSON.parse(localStorage.getItem(RK) || '{}') || {}; } catch (e) {}
  const BR = [[150000, 0], [300000, .05], [500000, .10], [750000, .15], [1000000, .20], [2000000, .25], [5000000, .30], [Infinity, .35]];
  const mr = n => { for (const [hi, r] of BR) if (n <= hi) return r; return .35; };
  // dividends THB
  const base = ((window.INV_DIVIDENDS || {}).dividends || []); let imp = []; try { imp = JSON.parse(localStorage.getItem('dimelog_dividends_import') || '[]') || []; } catch (e) {}
  let del = []; try { del = JSON.parse(localStorage.getItem('dimelog_dividends_deleted') || '[]') || []; } catch (e) {}
  const cls = {}; DL.allTrades().forEach(t => { if (t.security) cls[t.security] = t.asset_class; });
  const divs = base.concat(imp).filter(d => (d.ccy || 'USD') === 'THB' && d.pay_date && !(Array.isArray(del) && del.includes(d.security + '|' + String(d.pay_date).slice(0, 10))));
  const Y = {}; const yr = y => (Y[y] = Y[y] || { stG: 0, stW: 0, mfG: 0, mfW: 0, n: 0, RMF: 0, SSF: 0, 'Thai ESG': 0, 'Thai ESGX': 0, LTF: 0, sellTH: 0 });
  divs.forEach(d => { const y = String(d.pay_date).slice(0, 4), r = yr(y), g = +d.gross || 0, w = d.wht != null && d.wht !== '' ? +d.wht : g * .1;
    if (cls[d.security] === 'thai_stock') { r.stG += g; r.stW += w; } else { r.mfG += g; r.mfW += w; } r.n++; });
  DL.allTrades().forEach(t => { const y = String(t.iso_date || '').slice(0, 4); if (!y) return; const ty = DL.typeOf(t.security) || '';
    if (DL.isBuy(t) && /^(RMF|SSF|Thai ESG|Thai ESGX|LTF)$/.test(ty) && !/^SWI$/i.test(t.type || '')) yr(y)[ty] += (+t.total_thb || 0);
    if (DL.isSell(t) && (t.asset_class === 'thai_stock' || t.asset_class === 'mutual_fund')) yr(y).sellTH += (+t.total_thb || 0); });
  const years = Object.keys(Y).filter(y => +y >= 2005).sort().reverse();
  const CAP = { SSF: [.30, 200000], RMF: [.30, 500000], 'Thai ESG': [.30, 300000], LTF: [.15, 500000] };
  const rows = years.map(y => { const r = Y[y], inc = +INC[y] || 0, nb = +NB[y] || 0, m = mr(nb);
    const ded = k => { const v = r[k] || 0; if (!CAP[k] || !inc) return v; return Math.min(v, CAP[k][0] * inc, CAP[k][1]); };
    const dS = ded('SSF'), dR = ded('RMF'), dE = ded('Thai ESG') + (r['Thai ESGX'] || 0), dL = ded('LTF'), retire = Math.min(dS + dR, 500000), totD = retire + dE + dL;
    const save = nb ? totD * m : null;
    // dividends: final 10% vs include (stock dividend credit assume 20% corp tax → credit = gross×20/80)
    const g = r.stG + r.mfG, w = r.stW + r.mfW, cr = r.stG * .25, incl = nb ? g * m - w - cr : null;
    return { y, r, inc, nb, m, dS, dR, dE, totD, save, g, w, cr, incl }; });
  const f2 = v => (+v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const inp = (k, y, v, ph) => `<input class="inp" data-${k}="${y}" style="width:140px;height:30px;box-sizing:border-box;padding:0 8px;text-align:right;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text);font-family:var(--mono)" inputmode="decimal" value="${v ? f2(v) : ''}" placeholder="${ph}">`;
  el.innerHTML = `<div class="top"><div><h1>Thai Tax</h1><div class="sub">ภาษีหุ้นไทย / กองทุนไทย รายปี — ปันผล · ลดหย่อน RMF/SSF/Thai ESG · กำไรขาย (ประมาณการ)</div></div></div>
   <div class="card"><h2>1) ใส่ข้อมูลรายปี</h2><div class="hint" style="margin-bottom:6px">เงินได้พึงประเมิน = เงินเดือน+โบนัสทั้งปี (ใช้คิดเพดาน 30%) · เงินได้สุทธิ = หลังหักค่าใช้จ่าย+ลดหย่อน (ใช้หาอัตราขั้น) — ช่องเดียวกับหน้า Offshore</div>
    <div style="overflow-x:auto"><table class="rpt"><thead><tr><th style="text-align:left">ปี</th><th>เงินได้พึงประเมิน (฿)</th><th>เงินได้สุทธิ (฿)</th><th>อัตราขั้น</th></tr></thead><tbody>${rows.map(o => `<tr><td style="text-align:left">${o.y}</td><td>${inp('inc', o.y, INC[o.y], 'เงินเดือนทั้งปี')}</td><td>${inp('nb', o.y, NB[o.y], 'เงินได้สุทธิ')}</td><td>${o.nb ? fmt(o.m * 100, 0) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div></div>
   <div class="card" style="margin-top:12px"><h2>2) ลดหย่อนกองทุน (ซื้อในปีนั้น)</h2><div style="overflow-x:auto"><table class="rpt" id="thDed"><thead><tr><th style="text-align:left">ปี</th><th>RMF ซื้อ</th><th>SSF ซื้อ</th><th>Thai ESG ซื้อ</th><th>LTF ซื้อ</th><th>ใช้ลดหย่อนได้ ≈</th><th>ประหยัดภาษี ≈</th></tr></thead><tbody>${rows.map(o => `<tr><td style="text-align:left">${o.y}</td><td>${money(o.r.RMF, 0)}</td><td>${money(o.r.SSF, 0)}</td><td>${money(o.r['Thai ESG'] + o.r['Thai ESGX'], 0)}</td><td>${money(o.r.LTF, 0)}</td><td style="font-weight:600">${money(o.totD, 0)}${o.inc ? '' : ' <span class="hint">(ยังไม่ใส่เงินได้ → ไม่ได้ตัดเพดาน)</span>'}</td><td style="color:var(--success)">${o.save != null ? money(o.save, 0) : '—'}</td></tr>`).join('')}</tbody></table></div>
    <div class="hint" style="margin-top:6px">เพดาน: SSF 30% ≤200,000 · RMF 30% ≤500,000 · Thai ESG 30% ≤300,000 (แยกต่างหาก) · LTF 15% ≤500,000 (แยก · ซื้อได้ถึงปี 2562) · SSF+RMF+PVD+ประกันบำนาญ รวม ≤500,000 · ยื่นในหมวดลดหย่อนของ ภ.ง.ด.90/91 + แนบหนังสือรับรองจาก บลจ. · ขายก่อนครบเงื่อนไข = คืนสิทธิ์ + เงินเพิ่ม</div></div>
   <div class="card" style="margin-top:12px"><h2>3) เงินปันผลไทย</h2><div style="overflow-x:auto"><table class="rpt"><thead><tr><th style="text-align:left">ปี</th><th>ปันผลหุ้นไทย</th><th>ปันผลกองทุนไทย</th><th>ถูกหัก 10% แล้ว</th><th>เครดิตปันผล (หุ้น) ≈</th><th>ถ้านำไปรวมยื่น ≈</th><th>แนะนำ</th></tr></thead><tbody>${rows.map(o => `<tr><td style="text-align:left">${o.y}</td><td>${money(o.r.stG, 2)}</td><td>${money(o.r.mfG, 2)}</td><td>${money(o.w, 2)}</td><td>${money(o.cr, 2)}</td><td style="color:${o.incl == null ? 'inherit' : o.incl < 0 ? 'var(--success)' : 'var(--danger)'}">${o.incl == null ? '—' : o.incl < 0 ? 'ได้คืน ' + money(-o.incl, 0) : 'จ่ายเพิ่ม ' + money(o.incl, 0)}</td><td>${!o.g ? '—' : o.incl == null ? 'ใส่เงินได้สุทธิก่อน' : o.incl < 0 ? '✅ รวมยื่น (ขอคืน)' : 'ไม่ต้องยื่น (ภาษี 10% จบ)'}</td></tr>`).join('')}</tbody></table></div>
    <div class="hint" style="margin-top:6px">ปันผลถูกหัก ณ ที่จ่าย 10% → เลือก <b>ไม่ยื่น</b> (จบที่ 10%) หรือ <b>นำมารวม</b> ที่ ม.40(4)(ข) ใน ภ.ง.ด.90 · ถ้ารวม: <u>ต้องรวมทุกรายการของปีนั้น</u> · หุ้นไทยได้เครดิตภาษีเงินปันผล (สมมติภาษีนิติบุคคล 20% → เครดิต = ปันผล × 20/80; บริษัท BOI/ไม่เสียภาษีไม่ได้เครดิต) · ปันผลกองทุนรวมไม่ได้เครดิต · ใช้หนังสือรับรองการหักภาษี (50 ทวิ) จาก บลจ./TSD</div></div>
   <div class="card" style="margin-top:12px"><h2>4) กำไรจากการขาย</h2><div class="hint">หุ้นไทยขายใน SET และหน่วยลงทุนกองทุนรวมไทย → <b>กำไรได้รับยกเว้นภาษี</b> (บุคคลธรรมดา) ไม่ต้องยื่น · ยกเว้น RMF/SSF/Thai ESG ที่ขายผิดเงื่อนไข ต้องนำกำไรไปรวมเสียภาษี + คืนสิทธิ์ลดหย่อนย้อนหลัง</div>
    <table class="rpt" style="margin-top:6px"><thead><tr><th style="text-align:left">ปี</th><th>ยอดขายหุ้นไทย/กองทุน (฿)</th><th>ภาระภาษี</th></tr></thead><tbody>${rows.filter(o => o.r.sellTH).map(o => `<tr><td style="text-align:left">${o.y}</td><td>${money(o.r.sellTH, 0)}</td><td>ยกเว้น (เช็ก RMF/SSF ที่ขายก่อนกำหนด)</td></tr>`).join('') || '<tr><td colspan="3">—</td></tr>'}</tbody></table></div>
   <div class="hint" style="margin-top:10px">⚠ ประมาณการเพื่อวางแผน ไม่ใช่คำแนะนำภาษี · ยื่นที่ efiling.rd.go.th ม.ค.–มี.ค. ปีถัดไป · หุ้น/กองทุนต่างประเทศดูหน้า Offshore Tax Check</div>`;
  const bind = (k, store, key) => el.querySelectorAll(`[data-${k}]`).forEach(i => i.onchange = () => { store[i.dataset[k]] = +String(i.value).replace(/,/g, '') || 0; localStorage.setItem(key, JSON.stringify(store));
    const m = document.querySelector('.main'), s = m ? m.scrollTop : 0; DL.refreshAll && DL.refreshAll(); if (m) m.scrollTop = s; });
  bind('inc', INC, IK); bind('nb', NB, RK);
  el.querySelectorAll('[data-inc],[data-nb]').forEach(i => { i.onfocus = () => { i.value = String(i.value).replace(/,/g, ''); }; i.onblur = () => { const v = +String(i.value).replace(/,/g, ''); if (i.value !== '' && !isNaN(v)) i.value = f2(v); }; });
});
