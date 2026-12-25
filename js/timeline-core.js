/* WealthMan timeline-core.js (Dec 25 2026) — pure functions for the Age-based Financial Timeline.
 * No DOM, no localStorage: input = plain data, output = classified events + summaries. Works in browser (window.TLCore) and Node (module.exports).
 * Event: {id,name,date,age,type,category,direction,amount,currency,source,relatedId,recurrence,guarantee,conditions,status,basis,valuationDate,monthly,annual,startAge,endDate,lifetime,note}
 */
(function (root) {
  const TYPES = { CASH_INFLOW: 'CASH_INFLOW', CASH_OUTFLOW: 'CASH_OUTFLOW', ASSET_UNLOCK: 'ASSET_UNLOCK', RECURRING_INCOME: 'RECURRING_INCOME', UNSCHEDULED_RECEIVABLE: 'UNSCHEDULED_RECEIVABLE', FINANCIAL_MILESTONE: 'FINANCIAL_MILESTONE' };
  // SSO rules as data (not UI) — update here when law changes
  const SSO_RULES = { minMonths: 180, age: 55, basePct: 20, extraPctPerYear: 1.5, startOffsetMonths: 1, startDay: 15,
    ceilings: [[2032, 23000], [2029, 20000], [2026, 17500], [0, 15000]] };
  const iso = d => { if (!d) return ''; if (d instanceof Date) { const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return z.toISOString().slice(0, 10); } return String(d).slice(0, 10); };
  const pd = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  function ageAt(dob, date) { const b = pd(dob), d = pd(date); if (!b || !d) return null; let a = d.getFullYear() - b.getFullYear(); if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--; return a; }
  function dateAtAge(dob, age) { const b = pd(dob); return b ? iso(new Date(b.getFullYear() + age, b.getMonth(), b.getDate())) : ''; }
  function todayBKK(now) { const d = now ? new Date(now) : new Date(); return new Date(d.getTime() + (7 * 60 + d.getTimezoneOffset()) * 6e4).toISOString().slice(0, 10); }
  function ssoCeiling(year, rules) { const r = rules || SSO_RULES; for (const [y, c] of r.ceilings) if (year >= y) return c; return r.ceilings[r.ceilings.length - 1][1]; }
  let _id = 0; const mk = o => Object.assign({ id: 'ev' + (++_id), currency: 'THB', recurrence: 'ONE_TIME', status: 'Estimated', guarantee: 'Estimated', conditions: '', relatedId: '', basis: '', note: '' }, o);
  const DIR = { CASH_INFLOW: 'IN', RECURRING_INCOME: 'IN', CASH_OUTFLOW: 'OUT' };

  /** Social Security old-age: pension (>=180 months) as RECURRING_INCOME, else lump sum; never uses accumulated contributions as lump sum when pension-eligible */
  function ssoEvents(sso, dob, rules) {
    const r = rules || SSO_RULES, out = [];
    if (!sso) return out;
    const months = +sso.months || 0, avg = +sso.avgSalary || 0;
    if (!dob || !months) { out.push(mk({ name: 'ประกันสังคม ชราภาพ', type: TYPES.RECURRING_INCOME, category: 'SOCIAL_SECURITY', source: 'CashMan', status: 'Conditional', guarantee: 'Conditional', amount: null, pending: true,
      conditions: 'Pending Calculation — ต้องมีวันเกิด (Profile) และจำนวนเดือนที่ส่ง (CashMan)', date: dob ? dateAtAge(dob, r.age) : '' })); return out; }
    const b = pd(dob), st = new Date(b.getFullYear() + r.age, b.getMonth() + r.startOffsetMonths, r.startDay), startIso = iso(st);
    if (months < r.minMonths) {
      out.push(mk({ name: 'ประกันสังคม บำเหน็จชราภาพ (ก้อนเดียว)', type: TYPES.CASH_INFLOW, category: 'SOCIAL_SECURITY', source: 'CashMan', date: startIso, amount: +sso.accumulated || null, guarantee: 'Conditional', status: 'Conditional',
        conditions: `ส่ง ${months}/${r.minMonths} เดือน → ได้บำเหน็จ · อายุ ${r.age} + สิ้นสภาพผู้ประกันตน`, basis: 'ยอดสะสมชราภาพตอนนี้' }));
      return out; }
    if (!avg) { out.push(mk({ name: 'ประกันสังคม บำนาญชราภาพ', type: TYPES.RECURRING_INCOME, category: 'SOCIAL_SECURITY', source: 'CashMan', date: startIso, amount: null, pending: true, status: 'Conditional', guarantee: 'Conditional',
      conditions: 'Pending Calculation — ไม่มีค่าจ้างเฉลี่ย (sso_avg_salary)' })); return out; }
    const cap = ssoCeiling(st.getFullYear(), r), base = Math.min(avg, cap), pct = r.basePct + Math.floor((months - r.minMonths) / 12) * r.extraPctPerYear, mo = Math.round(base * pct) / 100;
    out.push(mk({ name: 'ประกันสังคม บำนาญชราภาพ (รายเดือน ตลอดชีพ)', type: TYPES.RECURRING_INCOME, category: 'SOCIAL_SECURITY', source: 'CashMan', date: startIso, amount: mo, monthly: mo, annual: mo * 12, lifetime: true, recurrence: 'MONTHLY',
      startAge: ageAt(dob, startIso), status: 'Conditional', guarantee: 'Conditional',
      conditions: `ส่งครบ ${months} เดือน (≥${r.minMonths}) · อายุ ≥ ${r.age} · สิ้นสภาพผู้ประกันตน (เลิกงาน)`,
      basis: `${pct}% × ค่าจ้างเฉลี่ย min(${avg}, เพดาน ${cap} ปี ${st.getFullYear()}) · นับเดือนที่ส่งถึงวันนี้ (ส่งต่อ % จะเพิ่ม)` }));
    out.push(mk({ name: 'มีสิทธิ์รับบำนาญประกันสังคม', type: TYPES.FINANCIAL_MILESTONE, category: 'RETIREMENT_ELIGIBILITY', source: 'CashMan', date: startIso, amount: null, status: 'Conditional', guarantee: 'Conditional' }));
    return out;
  }
  /** PVD: ASSET_UNLOCK at user's planned cash-out date (CashMan epf_cashout_date); no date => conditional, undated */
  function pvdEvents(pvd, opt) {
    const out = []; if (!pvd || !(+pvd.balance)) return out;
    const o = opt || {}, vest = pvd.vestingPct == null || pvd.vestingPct === '' ? 100 : +pvd.vestingPct, cur = +pvd.balance * vest / 100;
    let amt = cur, basis = `มูลค่าปัจจุบัน × vesting ${vest}%`, valDate = pvd.valuationDate || '';
    if (o.mode === 'projected' && pvd.cashoutDate && o.assump) {
      const a = o.assump, yrs = Math.max(0, (pd(pvd.cashoutDate) - pd(o.today || todayBKK())) / 31557600000), sal = +a.salary || 0, ee = (+a.employeePct || 0) / 100, er = (+a.employerPct || 0) / 100, g = (+a.salaryGrowth || 0) / 100, rr = (+a.returnPct || 0) / 100;
      let bal = +pvd.balance, s = sal * 12; for (let i = 0; i < Math.floor(yrs); i++) { bal = bal * (1 + rr) + s * (ee + er); s *= 1 + g; } bal *= Math.pow(1 + rr, yrs - Math.floor(yrs));
      amt = bal * vest / 100; basis = `Projected: ผลตอบแทน ${a.returnPct || 0}%/ปี · สมทบ ${a.employeePct || 0}%+${a.employerPct || 0}% · เงินเดือนโต ${a.salaryGrowth || 0}%/ปี`; valDate = '';
    }
    out.push(mk({ name: 'กองทุนสำรองเลี้ยงชีพ ถอนได้', type: TYPES.ASSET_UNLOCK, category: 'PROVIDENT_FUND', source: 'CashMan', date: pvd.cashoutDate || '', amount: amt, valuationDate: valDate, basis,
      status: pvd.cashoutDate ? 'Scheduled' : 'Conditional', guarantee: 'Estimated', projected: o.mode === 'projected' && !!pvd.cashoutDate,
      conditions: pvd.cashoutDate ? `ตามแผนใน CashMan (${pvd.action || 'cash out'})` : 'ยังไม่กำหนดวันออกจากงาน — ตั้ง epf_cashout_date ใน CashMan' }));
    return out;
  }
  /** Tax-advantaged lots: ASSET_UNLOCK per lot at sellable date, current market value of units still held */
  function unlockEvents(lots, today) {
    const t = today || todayBKK();
    return (lots || []).filter(l => l.date && l.date >= t && l.units > 1e-9).map(l => mk({ name: 'ขายได้โดยไม่ผิดเงื่อนไขภาษี · ' + l.security + (l.fundType ? ' (' + l.fundType + ')' : ''), type: TYPES.ASSET_UNLOCK, category: 'TAX_FUND',
      source: 'WealthMan', relatedId: l.security, date: l.date, amount: l.price ? l.price * l.units : l.cost, valuationDate: l.priceDate || '', basis: l.price ? 'มูลค่าตลาดปัจจุบัน (NAV × หน่วยของ lot)' : 'ต้นทุน (ยังไม่มีราคา)',
      status: 'Scheduled', guarantee: 'Estimated', conditions: l.rule || '', remainDays: Math.round((pd(l.date) - pd(t)) / 864e5) }));
  }
  /** Loans: dated => CASH_INFLOW conditional; undated/overdue => UNSCHEDULED_RECEIVABLE */
  function loanEvents(loans, today) {
    const t = today || todayBKK();
    return (loans || []).filter(x => +x.amount > 0).map(x => x.expectedDate && x.expectedDate >= t
      ? mk({ name: 'เงินให้ยืมคืน · ' + x.name, type: TYPES.CASH_INFLOW, category: 'LOAN_REPAYMENT', source: 'LoanMan', relatedId: x.id || x.name, date: x.expectedDate, amount: +x.amount, status: 'Conditional', guarantee: 'Conditional', conditions: 'ขึ้นกับลูกหนี้ชำระตามงวด' })
      : mk({ name: 'เงินให้ยืม (ไม่กำหนดวันคืน) · ' + x.name, type: TYPES.UNSCHEDULED_RECEIVABLE, category: 'LOAN_REPAYMENT', source: 'LoanMan', relatedId: x.id || x.name, date: '', amount: +x.amount, status: 'Conditional', guarantee: 'Conditional',
          conditions: x.expectedDate ? 'เลยกำหนด ' + x.expectedDate : 'ไม่มี Expected Repayment Date ใน LoanMan' }));
  }
  /** Insurance: payouts (guaranteed), dividends (non-guaranteed, separate — not inside maturity), future premiums (outflow), milestones */
  function insuranceEvents(policies, today) {
    const t = today || todayBKK(), out = [];
    (policies || []).forEach(p => {
      const pid = p.no || p.name;
      (p.payouts || []).forEach(x => { if (x.d >= t) out.push(mk({ name: (/ครบ/.test(x.note || '') ? 'เงินครบสัญญา' : 'เงินคืนระหว่างทาง') + ' · ' + p.name, type: TYPES.CASH_INFLOW, category: /ครบ/.test(x.note || '') ? 'INSURANCE_MATURITY' : 'INSURANCE_SURVIVAL',
        source: 'IPF', relatedId: pid, date: x.d, amount: +x.amt, status: 'Scheduled', guarantee: 'Guaranteed', note: x.note || '' })); });
      const fut = Object.entries(p.div || {}).filter(([y, v]) => v && v[1] !== 'a' && +y >= +t.slice(0, 4)).reduce((s, [, v]) => s + (+v[0] || 0), 0), acc = +p.divAcc || 0, mat = (p.payouts || []).map(x => x.d).sort().pop();
      if ((fut + acc) > 0 && mat && mat >= t) out.push(mk({ name: 'ปันผลสะสม (จ่ายพร้อมครบสัญญา) · ' + p.name, type: TYPES.CASH_INFLOW, category: 'INSURANCE_DIVIDEND', source: 'IPF', relatedId: pid, date: mat, amount: acc + fut,
        status: 'Estimated', guarantee: 'Non-guaranteed', basis: `สะสมแล้ว ${acc} + คาดการณ์ ${Math.round(fut)}`, note: 'แยกจากเงินครบสัญญา (ตาราง IPF ไม่รวมปันผล)' }));
      const st = pd(p.date), py = +p.payYears || 0, prem = +p.premium || 0;
      if (st && py && prem) { for (let k = 0; k < py; k++) { const d = iso(new Date(st.getFullYear() + k, st.getMonth(), st.getDate())); if (d < t) continue; if ((p.paidDues || []).some(x => String(x).slice(0, 4) === d.slice(0, 4))) continue;
          out.push(mk({ name: 'เบี้ยประกัน · ' + p.name, type: TYPES.CASH_OUTFLOW, category: 'INSURANCE_PREMIUM', source: 'IPF', relatedId: pid, date: d, amount: prem, status: 'Scheduled', guarantee: 'Guaranteed', recurrence: 'YEARLY' })); }
        const last = iso(new Date(st.getFullYear() + py - 1, st.getMonth(), st.getDate())); if (last >= t) out.push(mk({ name: 'จ่ายเบี้ยครบ · ' + p.name, type: TYPES.FINANCIAL_MILESTONE, category: 'PREMIUM_COMPLETION', source: 'IPF', relatedId: pid, date: last, amount: null, status: 'Scheduled', guarantee: 'Guaranteed' })); }
      if (p.end && p.end >= t) out.push(mk({ name: 'ครบสัญญา / สิ้นสุดความคุ้มครอง · ' + p.name, type: TYPES.FINANCIAL_MILESTONE, category: 'COVERAGE_END', source: 'IPF', relatedId: pid, date: p.end, amount: null, status: 'Scheduled', guarantee: 'Guaranteed' }));
    });
    return out;
  }
  /** Attach age; inflation-adjust future nominal amounts only (never current-value basis) */
  function finalize(events, dob, opt) {
    const o = opt || {}, t = o.today || todayBKK(), inf = (+o.inflation || 0) / 100;
    return events.map(e => { const a = e.date && dob ? ageAt(dob, e.date) : null; const yrs = e.date ? Math.max(0, (pd(e.date) - pd(t)) / 31557600000) : 0;
      const nominal = e.type === TYPES.CASH_INFLOW || e.type === TYPES.CASH_OUTFLOW || e.type === TYPES.RECURRING_INCOME || e.projected;
      const real = o.real && inf && nominal && e.amount != null ? e.amount / Math.pow(1 + inf, yrs) : e.amount;
      return Object.assign({}, e, { age: a, year: e.date ? +e.date.slice(0, 4) : null, direction: DIR[e.type] || 'NONE', display: real, realAdjusted: !!(o.real && inf && nominal) }); })
      .sort((x, y) => (x.date || '9999') < (y.date || '9999') ? -1 : 1);
  }
  const VIEWS = { all: () => true, unlock: e => e.type === TYPES.ASSET_UNLOCK, cash: e => e.type === TYPES.CASH_INFLOW || e.type === TYPES.CASH_OUTFLOW,
    retire: e => e.type === TYPES.RECURRING_INCOME || ['SOCIAL_SECURITY', 'PROVIDENT_FUND', 'RETIREMENT_ELIGIBILITY'].includes(e.category), guaranteed: e => e.guarantee === 'Guaranteed', unscheduled: e => e.type === TYPES.UNSCHEDULED_RECEIVABLE };
  /** Cumulative metrics by type — never sums across types; unscheduled & recurring kept out of lump sums; one unlock per asset (dedupe relatedId+date) */
  function summarize(events) {
    const seen = new Set(), m = { inflow: 0, outflow: 0, net: 0, unlock: 0, recurringMonthly: 0, unscheduled: 0 }, years = {}, rows = [];
    events.forEach(e => {
      if (e.type === TYPES.ASSET_UNLOCK) { const k = (e.relatedId || e.name) + '|' + e.date; if (seen.has(k)) return; seen.add(k); }
      const v = +e.display || 0, y = e.year, Y = y ? (years[y] = years[y] || { year: y, age: e.age, inflow: 0, outflow: 0, net: 0, unlock: 0, recurring: 0, events: [] }) : null;
      if (e.type === TYPES.CASH_INFLOW) { m.inflow += v; if (Y) Y.inflow += v; }
      else if (e.type === TYPES.CASH_OUTFLOW) { m.outflow += v; if (Y) Y.outflow += v; }
      else if (e.type === TYPES.ASSET_UNLOCK) { m.unlock += v; if (Y) Y.unlock += v; }
      else if (e.type === TYPES.RECURRING_INCOME) { m.recurringMonthly += +e.monthly || 0; if (Y) Y.recurring += (+e.monthly || 0); }
      else if (e.type === TYPES.UNSCHEDULED_RECEIVABLE) { m.unscheduled += v; }
      m.net = m.inflow - m.outflow; if (Y) { Y.net = Y.inflow - Y.outflow; Y.events.push(e); }
      rows.push(Object.assign({}, e, { cumIn: m.inflow, cumOut: m.outflow, cumNet: m.net, cumUnlock: m.unlock }));
    });
    return { metrics: m, years: Object.values(years).sort((a, b) => a.year - b.year), rows };
  }
  const API = { TYPES, SSO_RULES, VIEWS, ageAt, dateAtAge, todayBKK, ssoCeiling, ssoEvents, pvdEvents, unlockEvents, loanEvents, insuranceEvents, finalize, summarize };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.TLCore = API;
})(typeof window !== 'undefined' ? window : this);
