/* Donation Receipt Book: shared logic.
   The same file runs in the browser (live preview, demo data) and on the server (validation, PDF, Excel),
   so a receipt looks and counts the same everywhere. No dependencies except jsPDF for the PDF itself. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RB = {};

  /* ───────────── money, words, dates ───────────── */
  // Indian digit grouping: 2,51,000.00 (lakh / crore)
  RB.inr = function (n, style) {
    n = Number(n) || 0;
    const parts = Math.abs(n).toFixed(2).split('.');
    let head = parts[0].slice(0, -3), tail = parts[0].slice(-3);
    if (head) tail = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + tail;
    const dec = style === 'full' || (style !== 'short' && parts[1] !== '00') ? '.' + parts[1] : '';
    return (n < 0 ? '-' : '') + '₹' + tail + dec;
  };
  // 4132200 → "41.32 L" for chart axes and tiles
  RB.inrShort = function (n) {
    n = Number(n) || 0;
    if (n >= 1e7) return '₹' + (n / 1e7).toFixed(2).replace(/\.?0+$/, '') + ' Cr';
    if (n >= 1e5) return '₹' + (n / 1e5).toFixed(2).replace(/\.?0+$/, '') + ' L';
    if (n >= 1e3) return '₹' + (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return '₹' + Math.round(n);
  };
  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
    'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = n => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  const three = n => { const h = Math.floor(n / 100), r = n % 100; return (h ? ONES[h] + ' Hundred' + (r ? ' ' : '') : '') + (r ? two(r) : ''); };
  function intWords(n) {
    if (n === 0) return 'Zero';
    const out = [], cr = Math.floor(n / 1e7); n %= 1e7;
    const lk = Math.floor(n / 1e5); n %= 1e5;
    const th = Math.floor(n / 1e3); n %= 1e3;
    if (cr) out.push(intWords(cr) + ' Crore');
    if (lk) out.push(two(lk) + ' Lakh');
    if (th) out.push(two(th) + ' Thousand');
    if (n) out.push(three(n));
    return out.join(' ');
  }
  // 251000 → "Rupees Two Lakh Fifty-One Thousand Only"
  RB.words = function (amount) {
    const p = Math.round((Number(amount) || 0) * 100), r = Math.floor(p / 100), ps = p % 100;
    return 'Rupees ' + intWords(r) + (ps ? ' and ' + two(ps) + ' Paise' : '') + ' Only';
  };
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  RB.MON = MON;
  RB.fmtDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]} ${MON[+m[2] - 1]} ${m[1]}` : ''; };
  RB.fmtStamp = iso => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || ''); if (!m) return RB.fmtDate(iso);
    const h = +m[4]; return `${m[3]} ${MON[+m[2] - 1]} ${m[1]}, ${h % 12 || 12}:${m[5]} ${h < 12 ? 'am' : 'pm'}`;
  };
  const pad = n => String(n).padStart(2, '0');
  // "01 Jan 2027, 2:55:08 pm IST"
  RB.zone = d => { const m = -d.getTimezoneOffset(), a = Math.abs(m); return m === 330 ? 'IST' : 'UTC' + (m < 0 ? '-' : '+') + pad(Math.floor(a / 60)) + ':' + pad(a % 60); };
  RB.fmtSign = g => g && g.at ? RB.fmtStamp(g.at).replace(/ (am|pm)$/, ':' + g.at.slice(17, 19) + ' $1') + (g.zone ? ' ' + g.zone : '') : '';
  RB.iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  RB.stamp = d => `${RB.iso(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  // Indian financial year, 1 April to 31 March
  RB.fy = function (iso) {
    const y = +iso.slice(0, 4), m = +iso.slice(5, 7), s = m >= 4 ? y : y - 1;
    return { start: s, label: `${s}-${String(s + 1).slice(2)}`, from: `${s}-04-01`, to: `${s + 1}-03-31` };
  };

  /* ───────────── receipt number: AB-DN-0001 ───────────── */
  // mode code + category code + ONE global serial. The serial comes from a single counter (server: inside one DB transaction).
  RB.receiptNo = (mode, cat, serial) => `${mode}-${cat}-${String(serial).padStart(4, '0')}`;

  /* ───────────── validation (same rules in the form and on the server) ───────────── */
  const tidy = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000B-\u001F]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
  RB.validate = function (d, modes, cats, today) {
    const e = {}, c = {};
    c.name = tidy(d.name, 80).replace(/\n/g, ' ');
    if (c.name.length < 2) e.name = 'Enter the donor’s name';
    const amt = Number(String(d.amount == null ? '' : d.amount).replace(/[₹,\s]/g, ''));
    if (!(amt > 0)) e.amount = 'Enter the amount in rupees';
    else if (amt > 999999999) e.amount = 'Amount is too large';
    c.amount = Math.round((amt || 0) * 100) / 100;
    c.date = String(d.date || '');
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date);
    if (!dm || isNaN(Date.parse(c.date)) || +dm[1] < 2000) e.date = 'Choose the donation date';
    else if (today && c.date > today) e.date = 'The date cannot be in the future';
    c.address = tidy(d.address, 220).replace(/\s*\n+\s*/g, ', ');
    c.pan = tidy(d.pan, 12).toUpperCase().replace(/\s/g, '');
    if (c.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(c.pan)) e.pan = 'PAN has 10 characters, like ABCDE1234F';
    c.mobile = tidy(d.mobile, 20).replace(/[\s-]/g, '').replace(/^(\+?91|0)(?=\d{10}$)/, '');
    if (c.mobile && !/^[6-9]\d{9}$/.test(c.mobile)) e.mobile = 'Enter a 10-digit mobile number';
    c.email = tidy(d.email, 100).toLowerCase();
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email)) e.email = 'Check the email address';
    const mode = (modes || []).find(m => m.code === d.mode && m.active !== false);
    if (!mode) e.mode = 'Choose where the donation was received';
    const cat = (cats || []).find(k => k.code === d.cat && k.active !== false);
    if (!cat) e.cat = 'Choose the nature of donation';
    c.mode = mode ? mode.code : ''; c.modeName = mode ? mode.name : ''; c.modeKind = mode ? mode.kind || 'bank' : '';
    c.cat = cat ? cat.code : ''; c.catName = cat ? cat.name : '';
    c.ref = tidy(d.ref, 40).replace(/\n/g, ' ');
    return { ok: !Object.keys(e).length, errors: e, clean: c };
  };
  RB.validCode = s => /^[A-Z]{2,3}$/.test(String(s || ''));

  /* ───────────── search, filters, totals ───────────── */
  // q = { text, mode, cat, from, to, status }. Text matches receipt no., donor name, PAN, mobile or date.
  RB.filter = function (list, q) {
    q = q || {};
    const t = String(q.text || '').trim().toLowerCase(), tn = t.replace(/[\s-]/g, '');
    return list.filter(r => {
      if (q.mode && r.mode !== q.mode) return false;
      if (q.cat && r.cat !== q.cat) return false;
      if (q.status && r.status !== q.status) return false;
      if (q.sig === 'yes' && !r.signed) return false;
      if (q.sig === 'no' && (r.signed || r.status === 'cancelled')) return false;
      if (q.from && r.date < q.from) return false;
      if (q.to && r.date > q.to) return false;
      if (!t) return true;
      const d = r.date, dmy = `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
      return r.no.toLowerCase().replace(/-/g, '').includes(tn) || String(r.serial) === tn.replace(/^0+/, '') ||
        r.name.toLowerCase().includes(t) || (r.pan || '').toLowerCase().includes(tn) || (r.mobile || '').includes(tn) ||
        d.includes(t) || dmy.includes(t) || dmy.replace(/\//g, '-').includes(t) || RB.fmtDate(d).toLowerCase().includes(t);
    }).sort((a, b) => b.serial - a.serial);
  };
  // receipts that still need the digital signature, oldest first
  RB.toSign = (list, org) => org.signMode === 'image' ? [] : list.filter(r => r.status !== 'cancelled' && !r.signed && r.serial >= ((org.dsc || {}).from || 1)).sort((a, b) => a.serial - b.serial);
  // what is printed in the signature box and written into the signature: everything about the person comes from the certificate
  RB.sigInfo = (org, r, cert, at) => ({ name: cert.subject.CN || 'Signatory', title: org.signTitle || '', reason: ((org.dsc || {}).reason || 'Donation receipt') + ' ' + r.no, location: (org.dsc || {}).location || '', issuer: cert.issuer.CN || '', serial: cert.serial, at: at ? RB.stamp(at) : '', zone: at ? RB.zone(at) : '' });
  RB.sum = list => list.reduce((s, r) => s + (r.status === 'cancelled' ? 0 : r.amount), 0);
  RB.stats = function (list, today, modes, cats) {
    const live = list.filter(r => r.status !== 'cancelled'), fy = RB.fy(today), ym = today.slice(0, 7);
    const inFy = live.filter(r => r.date >= fy.from && r.date <= fy.to), inMonth = live.filter(r => r.date.slice(0, 7) === ym);
    const group = (rows, key, defs) => {
      const m = new Map((defs || []).map(d => [d.code, { code: d.code, name: d.name, sum: 0, count: 0 }]));
      rows.forEach(r => { const g = m.get(r[key]) || { code: r[key], name: r[key + 'Name'], sum: 0, count: 0 }; g.sum += r.amount; g.count++; m.set(r[key], g); });
      return [...m.values()].filter(g => g.count || (defs || []).some(d => d.code === g.code && d.active !== false));
    };
    const months = [];
    for (let i = 0; i < 12; i++) {
      const mo = (3 + i) % 12, y = fy.start + (i > 8 ? 1 : 0), key = `${y}-${pad(mo + 1)}`;
      const rows = inFy.filter(r => r.date.slice(0, 7) === key), by = {};
      rows.forEach(r => { by[r.mode] = (by[r.mode] || 0) + r.amount; });
      months.push({ key, label: MON[mo], year: y, sum: RB.sum(rows), count: rows.length, by, future: key > ym });
    }
    return {
      all: { sum: RB.sum(live), count: live.length }, issued: list.length, cancelled: list.length - live.length,
      fy: { label: fy.label, sum: RB.sum(inFy), count: inFy.length }, month: { label: `${MON[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, sum: RB.sum(inMonth), count: inMonth.length },
      byMode: group(inFy, 'mode', modes), byCat: group(inFy, 'cat', cats), months,
      donors: new Set(live.map(r => (r.pan || r.name).toLowerCase())).size,
      recent: [...list].sort((a, b) => b.serial - a.serial).slice(0, 6)
    };
  };
  // donors already on record, for the name suggestions in the form
  RB.donors = function (list) {
    const m = new Map();
    [...list].sort((a, b) => a.serial - b.serial).forEach(r => m.set((r.pan || r.name).toLowerCase(), { name: r.name, address: r.address, pan: r.pan, mobile: r.mobile, email: r.email }));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  };

  /* ───────────── defaults and sample data ───────────── */
  RB.defaults = function () {
    return {
      org: {
        name: 'Demo Charitable Trust',
        regLine: 'Registered Public Charitable Trust  ·  Reg. No. SAMPLE/0000  ·  PAN AAATD0000A',
        address: '12, Sample Marg, Vijay Nagar, Indore – 452010, Madhya Pradesh',
        phone: '+91 731 000 0000', email: 'office@example.org', website: 'www.example.org',
        pan: 'AAATD0000A', g80No: 'AAATD0000AF20260', g80Date: '01 Apr 2026', g80Valid: 'AY 2027-28 to AY 2031-32',
        declaration: 'This donation is eligible for deduction under section 80G of the Income-tax Act, 1961 (and the corresponding provision of the Income-tax Act, 2025), subject to the limits and conditions laid down in the Act. Please keep this receipt for your income-tax records.',
        thanks: 'Thank you for your generous support.',
        footer: 'Sample receipt from the demo. The organisation and approval details shown are placeholders and are not valid for a tax claim.',
        signName: 'Name of Signatory', signTitle: 'Managing Trustee',
        accent: '#B8470B', cashNote: true, logo: null, logoAR: 1, sign: null, signAR: 3.84,
        signMode: 'dsc',   // 'dsc' = digital signature certificate, 'image' = printed signature image only
        dsc: { reason: 'Donation receipt', location: 'Indore', from: 1, signers: 'admin', cert: null }
      },
      modes: [
        { code: 'AB', name: 'Axis Bank', kind: 'bank', active: true },
        { code: 'IB', name: 'IDFC Bank', kind: 'bank', active: true },
        { code: 'CH', name: 'Cash', kind: 'cash', active: true }
      ],
      cats: [
        { code: 'DN', name: 'General Donation', active: true },
        { code: 'CP', name: 'Corpus Donation', active: true }
      ]
    };
  };
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  // 186 sample receipts over the last nine months. Fictional donors; the first four follow the brief's own example.
  RB.sample = function (today, count) {
    const R = rng(20261230), pick = a => a[Math.floor(R() * a.length)], N = count || 186;
    const first = ['Rajesh', 'Sunita', 'Anil', 'Kavita', 'Mahesh', 'Rekha', 'Dinesh', 'Pooja', 'Vikram', 'Seema', 'Ashok', 'Nidhi', 'Sanjay', 'Archana', 'Hemant', 'Jyoti', 'Prakash', 'Manisha', 'Rohit', 'Shalini', 'Girish', 'Vandana', 'Nilesh', 'Usha', 'Deepak', 'Anjali', 'Kailash', 'Smita'];
    const last = ['Agrawal', 'Jain', 'Sharma', 'Patidar', 'Joshi', 'Khandelwal', 'Maheshwari', 'Verma', 'Chouhan', 'Rathore', 'Solanki', 'Bansal', 'Vyas', 'Tiwari', 'Kothari', 'Dubey', 'Pathak', 'Mittal', 'Soni', 'Trivedi'];
    const area = ['Vijay Nagar', 'Palasia', 'Sudama Nagar', 'Rajendra Nagar', 'Annapurna Road', 'Scheme No. 54', 'Scheme No. 78', 'Bhawarkuan', 'Old Palasia', 'Saket Nagar', 'Tilak Nagar', 'Mahalaxmi Nagar', 'Sukhliya', 'Geeta Bhawan', 'Khajrana Road'];
    const AZ = 'ABCDEFGHJKLMNPRSTUVW', dig = n => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(R() * 10); return s; };
    const donors = [];
    for (let i = 0; i < 74; i++) {
      const f = pick(first), l = pick(last);
      donors.push({
        name: `${f} ${l}`, address: `${10 + Math.floor(R() * 280)}, ${pick(area)}, Indore – 4520${pad(1 + Math.floor(R() * 17))}`,
        pan: R() < 0.9 ? pick(AZ) + pick(AZ) + pick(AZ) + 'P' + l[0] + dig(4) + pick(AZ) : '',
        mobile: '90000' + dig(5), email: R() < 0.7 ? `${f}.${l}@example.com`.toLowerCase() : ''
      });
    }
    const bank = [1100, 2100, 2100, 5000, 5100, 5100, 11000, 11000, 11000, 21000, 21000, 25000, 31000, 51000, 51000, 100000, 111000, 125000];
    const cash = [251, 501, 501, 1001, 1100, 1100, 1500, 2000, 2000, 2100, 5100], corpus = [51000, 100000, 111000, 125000, 251000, 500000];
    const end = new Date(today + 'T12:00:00'), out = [], days = [];
    for (let i = 0; i < N; i++) days.push(Math.floor(Math.pow(R(), 0.85) * 272));
    days.sort((a, b) => b - a); days[N - 1] = 0; days[N - 2] = 0; days[N - 3] = 1;
    const brief = [['AB', 'DN'], ['IB', 'DN'], ['CH', 'CP'], ['AB', 'CP']];
    const names = { AB: 'Axis Bank', IB: 'IDFC Bank', CH: 'Cash', DN: 'General Donation', CP: 'Corpus Donation' };
    for (let i = 0; i < N; i++) {
      const d = new Date(end); d.setDate(d.getDate() - days[i]);
      const x = R(), mode = brief[i] ? brief[i][0] : x < 0.46 ? 'AB' : x < 0.8 ? 'IB' : 'CH';
      const cat = brief[i] ? brief[i][1] : (mode !== 'CH' && R() < 0.17) ? 'CP' : 'DN', who = pick(donors);
      const amount = cat === 'CP' ? (mode === 'CH' ? 2000 : pick(corpus)) : mode === 'CH' ? pick(cash) : pick(bank);
      d.setHours(10 + Math.floor(R() * 8), Math.floor(R() * 60), Math.floor(R() * 60));
      out.push({
        id: i + 1, serial: i + 1, no: RB.receiptNo(mode, cat, i + 1), date: RB.iso(d), name: who.name, amount, address: who.address, pan: who.pan,
        mobile: who.mobile, email: who.email, mode, modeName: names[mode], modeKind: mode === 'CH' ? 'cash' : 'bank', cat, catName: names[cat],
        ref: mode === 'CH' ? '' : (R() < 0.6 ? 'UPI ' + dig(12) : 'NEFT ' + (mode === 'AB' ? 'UTIBN' : 'IDFBN') + dig(11)),
        status: 'issued', createdAt: RB.stamp(d), createdBy: R() < 0.7 ? 'Office Admin' : 'Front Desk'
      });
    }
    // receipts of one day were entered one after the other, and none of them later than now
    const now = new Date(), latest = RB.stamp(now);
    for (let i = 0; i < N;) {
      let j = i; while (j < N && out[j].date === out[i].date) j++;
      out.slice(i, j).map(r => r.createdAt).sort().forEach((t, k) => { out[i + k].createdAt = t > latest ? RB.stamp(new Date(now - (N - i - k) * 7 * 6e4)) : t; });
      i = j;
    }
    [[57, 'Entered twice by mistake'], [131, 'Cheque returned by the bank']].forEach(([n, why]) => {
      const r = out[n - 1]; if (r) { r.status = 'cancelled'; r.cancelReason = why; r.cancelledAt = r.createdAt; r.cancelledBy = 'Office Admin'; }
    });
    return out;
  };

  /* ───────────── the receipt: one layout, drawn as SVG on screen and as PDF on paper ───────────── */
  const FONT = { serif: ['RBSerif', 'RB Serif', 600], sans: ['RBSans', 'RB Sans', 400], sansb: ['RBSansB', 'RB Sans', 600] };
  const hex = c => { c = String(c || '').replace('#', ''); if (c.length === 3) c = c.replace(/./g, '$&$&'); const n = parseInt(c, 16); return isNaN(n) || c.length !== 6 ? [184, 71, 11] : [n >> 16, n >> 8 & 255, n & 255]; };
  const mix = (c, a) => '#' + hex(c).map(v => Math.round(255 - (255 - v) * a).toString(16).padStart(2, '0')).join('');
  RB.tint = mix;
  RB.code = function (r) { let h = 2166136261; const s = [r.no, r.amount, r.date, r.name].join('|'); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).toUpperCase().padStart(8, '0'); };
  RB.newDoc = function (jsPDF, fonts) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    Object.keys(FONT).forEach(k => { doc.addFileToVFS(FONT[k][0] + '.ttf', fonts[k]); doc.addFont(FONT[k][0] + '.ttf', FONT[k][0], 'normal'); });
    return doc;
  };
  // width of a string in mm, from the same font files the PDF embeds
  RB.measurer = function (jsPDF, fonts) {
    const doc = RB.newDoc(jsPDF, fonts);
    return (s, font, size, cs) => { doc.setFont(FONT[font][0], 'normal'); doc.setFontSize(size); return doc.getTextWidth(s) + (cs || 0) * s.length; };
  };
  // A4 in millimetres. Returns drawing instructions: rect, line, text, img.
  RB.scene = function (r, org, M) {
    const A = org.accent || '#B8470B', INK = '#1F1B16', MUT = '#6B6459', HAIR = '#D9D3C7', TINT = mix(A, 0.09);
    const L = 16, R = 194, W = R - L, C1 = L, C2 = L + 62, C3 = L + 112, el = [];
    const T = (s, x, y, font, size, fill, o) => { s = String(s == null ? '' : s); el.push(Object.assign({ t: 'text', s, x, y, font, size, fill }, o)); return M(s, font, size, o && o.cs); };
    const TR = (s, x, y, font, size, fill, o) => T(s, x - M(String(s), font, size, o && o.cs), y, font, size, fill, o);
    const TC = (s, x, y, font, size, fill, o) => T(s, x - M(String(s), font, size, o && o.cs) / 2, y, font, size, fill, o);
    const label = (s, x, y, right) => (right ? TR : T)(s.toUpperCase(), x, y, 'sansb', 6.4, MUT, { cs: 0.22 });
    const wrap = (s, font, size, max, lines) => {
      const out = []; let cur = '';
      String(s || '').split(/\s+/).filter(Boolean).forEach(w => { const t = cur ? cur + ' ' + w : w; if (cur && M(t, font, size) > max) { out.push(cur); cur = w; } else cur = t; });
      if (cur) out.push(cur);
      if (lines && out.length > lines) { out.length = lines; let last = out[lines - 1]; while (last && M(last + '…', font, size) > max) last = last.slice(0, -1); out[lines - 1] = last + '…'; }
      return out;
    };
    const fit = (s, font, size, max, min) => { while (size > min && M(s, font, size) > max) size -= 0.5; return size; };
    const rect = (x, y, w, h, fill, o) => el.push(Object.assign({ t: 'rect', x, y, w, h, fill }, o));
    const line = (x1, y1, x2, y2, stroke, lw) => el.push({ t: 'line', x1, y1, x2, y2, stroke, lw });
    const field = (name, value, x, y, max, size) => { label(name, x, y); const v = value || '—', sz = fit(v, 'sansb', size || 10, max, 7); T(v, x, y + 5.3, 'sansb', sz, INK); };

    // header: logo, organisation, address
    rect(0, 0, 210, 4, A);
    let tx = L;
    if (org.logo) { const ar = org.logoAR || 1; let h = 25, w = h * ar; if (w > 36) { w = 36; h = w / ar; } el.push({ t: 'img', x: L, y: 12.5 + (25 - h) / 2, w, h, src: org.logo }); tx = L + w + 6; }
    const nameSize = fit(org.name, 'serif', 21, R - tx, 12);
    T(org.name, tx, 21.6, 'serif', nameSize, INK);
    let y = 27.2;
    if (org.regLine) { T(org.regLine, tx, y, 'sans', fit(org.regLine, 'sans', 8.2, R - tx, 6), MUT); y += 4.9; }
    wrap(org.address, 'sans', 8.8, R - tx, 2).forEach(s => { T(s, tx, y, 'sans', 8.8, INK); y += 4.3; });
    const contact = [org.phone, org.email, org.website].filter(Boolean).join('   ·   ');
    if (contact) T(contact, tx, y + 0.3, 'sans', fit(contact, 'sans', 8.2, R - tx, 6), MUT);
    line(L, 45.5, R, 45.5, A, 0.5);

    // receipt number and date at the top
    rect(L, 50.5, W, 20, TINT, { r: 1.6 });
    T('Donation Receipt', L + 7, 63.4, 'serif', 18, INK);
    label('Receipt No.', 112, 57.6); T(r.no, 112, 65, 'sansb', 14.5, A, { cs: 0.12 });
    label('Date', R - 7, 57.6, true); TR(RB.fmtDate(r.date), R - 7, 65, 'sansb', 12, INK);

    // donor
    label('Received with thanks from', L, 80.5);
    T(r.name || 'Donor name', L, 88.6, 'serif', fit(r.name || 'Donor name', 'serif', 15.5, W, 10), r.name ? INK : HAIR);
    y = 94.6;
    wrap(r.address, 'sans', 9.6, 120, 3).forEach(s => { T(s, L, y, 'sans', 9.6, INK); y += 4.7; });
    y = Math.max(105, y + 4.5);
    field('PAN', r.pan, C1, y, 56); field('Mobile', r.mobile ? '+91 ' + r.mobile.replace(/(\d{5})(\d{5})/, '$1 $2') : '', C2, y, 46); field('Email', r.email, C3, y, R - C3, 10);
    line(L, y + 10.2, R, y + 10.2, HAIR, 0.25);

    // amount in figures and in words
    y += 16.5;
    rect(L, y, W, 27, '#FFFFFF', { stroke: HAIR, lw: 0.3, r: 1.6 }); rect(L, y, 1.7, 27, A);
    label('Donation amount', L + 8, y + 8);
    const amt = RB.inr(r.amount, 'full'), aw = T(amt, L + 8, y + 20, 'serif', fit(amt, 'serif', 25, 74, 14), INK);
    const dx = L + 8 + Math.max(aw, 46) + 8; line(dx, y + 5, dx, y + 22, HAIR, 0.25);
    label('Amount in words', dx + 8, y + 8);
    let wy = y + 14.2; const wl = wrap(RB.words(r.amount), 'sansb', 10.2, R - dx - 14, 3); if (wl.length === 1) wy += 2.4;
    wl.forEach(s => { T(s, dx + 8, wy, 'sansb', 10.2, INK); wy += 4.9; });

    // payment mode, donation category, reference
    y += 36;
    field('Received in', r.modeName, C1, y, 56); field('Nature of donation', r.catName, C2, y, 46);
    field('Transaction reference no.', r.ref || (r.modeKind === 'cash' ? 'Not applicable (cash)' : ''), C3, y, R - C3);
    line(L, y + 10.2, R, y + 10.2, HAIR, 0.25);

    // 80G declaration and approval details
    y += 17.5;
    label('Income-tax exemption  ·  Section 80G', L, y); y += 5.6;
    wrap(org.declaration, 'sans', 9, W, 5).forEach(s => { T(s, L, y, 'sans', 9, INK); y += 4.45; });
    y += 3.2;
    field('80G approval no. (URN)', org.g80No, C1, y, 56, 9.4); field('Approval date', org.g80Date, C2, y, 46, 9.4); field('Validity', org.g80Valid, C3, y, R - C3, 9.4);
    if (org.cashNote !== false && r.modeKind === 'cash' && r.amount > 2000) T('Note: cash donations exceeding ₹2,000 are not eligible for deduction under section 80G.', L, y + 11.6, 'sans', 8.4, A);

    // the authorised signatory: digital signature (DSC), or a printed signature image when the trust chooses that in Settings
    const g = r.sig || (r.status !== 'cancelled' && r.signed) || null, by = Math.min(227, Math.max(219, y + 13)), B = el.box = { x: 106, y: by, w: 88, h: 40 };
    const notes = (title, s, n) => { label(title, L, by + 3.2); let ny = by + 8.4; wrap(s, 'sans', 8.4, 82, n).forEach(t => { T(t, L, ny, 'sans', 8.4, INK); ny += 4.1; }); return ny; };
    const issued = ny => { T('Issued ' + RB.fmtStamp(r.createdAt || r.date) + (r.createdBy ? ' by ' + r.createdBy : ''), L, ny, 'sans', 7.4, MUT); T('Verification code ' + RB.code(r), L, ny + 3.6, 'sans', 7.4, MUT); };
    if (org.signMode === 'image') {
      const sx = 138, sm = (sx + R) / 2;
      if (org.sign) { const ar = org.signAR || 3.5; let w = 46, h = w / ar; if (h > 17) { h = 17; w = h * ar; } el.push({ t: 'img', x: sm - w / 2, y: 245.5 - h, w, h, src: org.sign }); }
      line(sx, 247, R, 247, INK, 0.3);
      TC('Authorised Signatory', sm, 251.8, 'sansb', 9, INK);
      if (org.signName) TC(org.signName + (org.signTitle ? ', ' + org.signTitle : ''), sm, 256, 'sans', fit(org.signName + ', ' + (org.signTitle || ''), 'sans', 8.4, R - sx, 6), MUT);
      issued(notes('Computer-generated receipt', 'Issued by computer for ' + org.name + '. The signature shown is a printed image, not a digital signature.', 3) + 1.4);
    } else if (g === 'field') {   // empty signature field, to be signed in Adobe Acrobat Reader
      label('Digital signature of the authorised signatory', B.x, by - 2.4);
      rect(B.x, B.y, B.w, B.h, '#FFFFFF', { stroke: '#B9B1A2', lw: 0.3, r: 1.6 });
      issued(notes('Digital signature', 'Digitally signed in the box on the right with the digital signature certificate (DSC) of the authorised signatory. To check it, open the PDF in Adobe Acrobat Reader and click the signature.', 5) + 1.4);
    } else {
      const on = g && g.at, x = B.x + 7.5, w = B.w - 12;
      rect(B.x, B.y, B.w, B.h, on ? TINT : '#FFFFFF', { stroke: on ? A : '#B9B1A2', lw: on ? 0.35 : 0.3, r: 1.6, dash: on ? null : [1.5, 1.2] });
      if (on) rect(B.x, B.y, 1.7, B.h, A);
      label(on ? 'Digitally signed by the authorised signatory' : 'Digital signature of the authorised signatory', x, by + 6.6);
      const nm = g ? g.name : org.signName || 'Authorised Signatory', role = (g ? g.title : org.signTitle) ? (g ? g.title : org.signTitle) + ', ' + org.name : org.name;
      T(nm, x, by + 13.8, 'serif', fit(nm, 'serif', 15, w, 9), on ? INK : MUT); T(role, x, by + 18.5, 'sans', fit(role, 'sans', 8.4, w, 6), MUT);
      line(x, by + 21.3, B.x + B.w - 4.5, by + 21.3, on ? mix(A, 0.35) : HAIR, 0.25);
      if (g) [['Date', on ? RB.fmtSign(g) : 'set at the moment of signing'], ['Reason', g.reason], ['Place', g.location || '—'], ['Issued by', g.issuer]].forEach((p, i) => { const ry = by + 25.4 + i * 3.8; T(p[0], x, ry, 'sans', 7.9, MUT); T(p[1], x + 15, ry, 'sansb', fit(p[1], 'sansb', 7.9, w - 15, 5.5), on ? INK : MUT); });
      else wrap(r.status === 'cancelled' ? 'Cancelled receipt, no digital signature.' : 'Waiting for the digital signature (DSC). This box fills in when the receipt is signed.', 'sans', 8.4, w, 3).forEach((t, i) => T(t, x, by + 27 + i * 4.1, 'sans', 8.4, MUT));
      if (on) {
        const ny = notes('Digital signature (DSC)', 'This receipt is signed with the digital signature certificate of the authorised signatory. To check it, open the PDF in Adobe Acrobat Reader and click the signature. A printed copy cannot be checked this way.', 5);
        T('Certificate serial no. ' + g.serial, L, ny + 1.4, 'sans', fit('Certificate serial no. ' + g.serial, 'sans', 7.4, 82, 5), MUT); issued(ny + 5);
      } else issued(notes('Digital signature (DSC)', r.status === 'cancelled' ? 'This receipt was cancelled. It is not valid.' : 'This receipt is complete once it is signed with the digital signature certificate of the authorised signatory.', 4) + 1.4);
    }

    // footer
    line(L, 268, R, 268, HAIR, 0.25);
    if (org.thanks) TC(org.thanks, 105, 276, 'serif', fit(org.thanks, 'serif', 12, W, 8), INK);
    let fy = 281.6; wrap(org.footer, 'sans', 7.6, W - 10, 2).forEach(s => { TC(s, 105, fy, 'sans', 7.6, MUT); fy += 3.6; });
    rect(0, 293, 210, 4, A);

    if (r.status === 'cancelled') {
      const s = 'CANCELLED', size = 64, w = M(s, 'serif', size), a = 28 * Math.PI / 180;
      el.push({ t: 'text', s, x: 105 - w / 2 * Math.cos(a), y: 158 + w / 2 * Math.sin(a), font: 'serif', size, fill: '#B42318', rot: 28, op: 0.17 });
      T('Cancelled' + (r.cancelledAt ? ' on ' + RB.fmtDate(r.cancelledAt) : '') + (r.cancelReason ? ': ' + r.cancelReason : '') + '. This number is not reused.', L + 7, 68.2, 'sans', 7.6, '#B42318');
    }
    return el;
  };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  RB.esc = esc;
  const PT = 0.352778, n2 = v => Math.round(v * 1000) / 1000;
  RB.svg = function (scene, title) {
    let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" role="img" aria-label="${esc(title || 'Donation receipt')}" style="font-kerning:none;font-variant-ligatures:none;text-rendering:geometricPrecision"><rect width="210" height="297" fill="#fff"/>`;
    scene.forEach(e => {
      if (e.t === 'rect') s += `<rect x="${n2(e.x)}" y="${n2(e.y)}" width="${n2(e.w)}" height="${n2(e.h)}" fill="${e.fill || 'none'}"${e.r ? ` rx="${e.r}"` : ''}${e.stroke ? ` stroke="${e.stroke}" stroke-width="${e.lw}"` : ''}${e.dash ? ` stroke-dasharray="${e.dash.join(' ')}"` : ''}/>`;
      else if (e.t === 'line') s += `<line x1="${n2(e.x1)}" y1="${n2(e.y1)}" x2="${n2(e.x2)}" y2="${n2(e.y2)}" stroke="${e.stroke}" stroke-width="${e.lw}"/>`;
      else if (e.t === 'img') s += `<image href="${e.src}" x="${n2(e.x)}" y="${n2(e.y)}" width="${n2(e.w)}" height="${n2(e.h)}" preserveAspectRatio="none"/>`;
      else if (e.t === 'text') { const f = FONT[e.font]; s += `<text x="${n2(e.x)}" y="${n2(e.y)}" font-family="'${f[1]}'" font-weight="${f[2]}" font-size="${n2(e.size * PT)}" fill="${e.fill}"${e.cs ? ` letter-spacing="${e.cs}"` : ''}${e.op ? ` opacity="${e.op}"` : ''}${e.rot ? ` transform="rotate(${-e.rot} ${n2(e.x)} ${n2(e.y)})"` : ''} xml:space="preserve">${esc(e.s)}</text>`; }
    });
    return s + '</svg>';
  };
  // scenes: one scene or an array of scenes (one page each). Returns the jsPDF document.
  RB.pdf = function (scenes, jsPDF, fonts, meta) {
    const doc = RB.newDoc(jsPDF, fonts), pages = Array.isArray(scenes[0]) ? scenes : [scenes];
    if (meta) doc.setProperties(meta);
    pages.forEach((scene, i) => {
      if (i) doc.addPage('a4');
      scene.forEach(e => {
        if (e.t === 'rect') {
          if (e.fill) doc.setFillColor(e.fill);
          if (e.stroke) { doc.setDrawColor(e.stroke); doc.setLineWidth(e.lw); }
          const st = e.fill && e.stroke ? 'FD' : e.stroke ? 'S' : 'F';
          if (e.dash) doc.setLineDashPattern(e.dash, 0);
          if (e.r) doc.roundedRect(e.x, e.y, e.w, e.h, e.r, e.r, st); else doc.rect(e.x, e.y, e.w, e.h, st);
          if (e.dash) doc.setLineDashPattern([], 0);
        } else if (e.t === 'line') { doc.setDrawColor(e.stroke); doc.setLineWidth(e.lw); doc.line(e.x1, e.y1, e.x2, e.y2); }
        else if (e.t === 'img') { try { doc.addImage(e.src, /^data:image\/jpe?g/i.test(e.src) ? 'JPEG' : 'PNG', e.x, e.y, e.w, e.h, undefined, 'FAST'); } catch (err) { /* an unreadable image never blocks a receipt */ } }
        else if (e.t === 'text') {
          doc.setFont(FONT[e.font][0], 'normal'); doc.setFontSize(e.size); doc.setTextColor(e.fill);
          if (e.op) { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: e.op })); }
          doc.text(e.s, e.x, e.y, { charSpace: e.cs || 0, angle: e.rot || 0 });
          if (e.op) doc.restoreGraphicsState();
        }
      });
    });
    return doc;
  };
  RB.pdfName = r => `Receipt-${r.no}-${(r.name || 'donor').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}${r.signed && r.status !== 'cancelled' ? '-signed' : ''}.pdf`;

  /* ───────────── Excel (.xlsx) writer: styled header, Indian number format, frozen first row ───────────── */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  // deflate: optional raw-deflate function (the server passes zlib.deflateRawSync); without it the parts are stored as they are
  function zip(files, deflate) {
    const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
    files.forEach(f => {
      const name = enc.encode(f.name), raw = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(raw);
      const data = deflate ? new Uint8Array(deflate(raw)) : raw, method = deflate ? 8 : 0;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true); h.setUint16(12, 0x5C21, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, name.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true); c.setUint16(14, 0x5C21, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      parts.push(new Uint8Array(h.buffer), name, data); cd.push(new Uint8Array(c.buffer), name); off += 30 + name.length + data.length;
    });
    const cdSize = cd.reduce((s, p) => s + p.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = parts.concat(cd, [new Uint8Array(e.buffer)]), out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
    let p = 0; all.forEach(a => { out.set(a, p); p += a.length; });
    return out;
  }
  const colName = i => { let s = ''; i++; while (i) { s = String.fromCharCode(65 + (i - 1) % 26) + s; i = Math.floor((i - 1) / 26); } return s; };
  const STYLE = { head: 1, money: 2, date: 3, bold: 4, total: 5 };
  // sheets: [{ name, widths: [..], rows: [[cell]], filter }]; cell = text | number | { v, s: 'head'|'money'|'date'|'bold'|'total' }
  RB.xlsx = function (sheets, deflate) {
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const files = [
      { name: '[Content_Types].xml', data: X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>' },
      { name: '_rels/.rels', data: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: X + `<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: X + `<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;##,##0.00"/><numFmt numFmtId="165" formatCode="dd\\-mmm\\-yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF8F3A0B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` }
    ];
    sheets.forEach((sh, i) => {
      let x = X + `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
      if (sh.widths) x += '<cols>' + sh.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
      x += '<sheetData>';
      sh.rows.forEach((row, r) => {
        x += `<row r="${r + 1}">`;
        row.forEach((cell, c) => {
          if (cell == null || cell === '') return;
          const o = typeof cell === 'object' ? cell : { v: cell }, ref = colName(c) + (r + 1), st = STYLE[o.s] ? ` s="${STYLE[o.s]}"` : '';
          if (o.s === 'date' && /^\d{4}-\d{2}-\d{2}/.test(o.v)) x += `<c r="${ref}"${st}><v>${Date.UTC(+o.v.slice(0, 4), +o.v.slice(5, 7) - 1, +o.v.slice(8, 10)) / 86400000 + 25569}</v></c>`;
          else if (typeof o.v === 'number' && isFinite(o.v)) x += `<c r="${ref}"${st}><v>${o.v}</v></c>`;
          else x += `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(String(o.v)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')}</t></is></c>`;
        });
        x += '</row>';
      });
      x += '</sheetData>';
      if (sh.filter && sh.rows.length > 1) x += `<autoFilter ref="A1:${colName(sh.rows[0].length - 1)}${sh.filter}"/>`;
      files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x + '</worksheet>' });
    });
    return zip(files, deflate);
  };
  // The export: every filtered record, a summary, and the same rows in the column order of the Form 10BD donor statement.
  RB.workbook = function (rows, org, modes, cats, today) {
    const H = a => a.map(v => ({ v, s: 'head' })), asc = [...rows].sort((a, b) => a.serial - b.serial), live = asc.filter(r => r.status !== 'cancelled');
    const s1 = [H(['Receipt No.', 'Serial', 'Date', 'Donor Name', 'Amount (₹)', 'Amount in Words', 'Address', 'PAN', 'Mobile', 'Email', 'Received In', 'Nature of Donation', 'Transaction Ref.', 'Status', 'Digitally Signed By', 'Signed On', 'Entered By', 'Entered On'])];
    asc.forEach(r => s1.push([r.no, r.serial, { v: r.date, s: 'date' }, r.name, { v: r.amount, s: 'money' }, RB.words(r.amount), r.address, r.pan, r.mobile, r.email, r.modeName, r.catName, r.ref,
      r.status === 'cancelled' ? 'Cancelled' + (r.cancelReason ? ': ' + r.cancelReason : '') : 'Issued', r.signed ? r.signed.by : '', r.signed ? RB.fmtSign(r.signed) : '', r.createdBy, RB.fmtStamp(r.createdAt)]));
    s1.push([{ v: 'Total of issued receipts', s: 'bold' }, live.length, '', '', { v: RB.sum(live), s: 'total' }]);
    const st = RB.stats(asc, today, modes, cats), s2 = [H(['Summary', 'Receipts', 'Amount (₹)'])];
    const grp = (key, title) => { const m = new Map(); live.forEach(r => { const g = m.get(r[key]) || [r[key + 'Name'], 0, 0]; g[1]++; g[2] += r.amount; m.set(r[key], g); }); s2.push([], [{ v: title, s: 'bold' }]); m.forEach(g => s2.push([g[0], g[1], { v: g[2], s: 'money' }])); };
    s2.push([{ v: org.name, s: 'bold' }], ['Exported on ' + RB.fmtDate(today)], [], ['Receipts in this export', asc.length], ['Cancelled (number kept, amount not counted)', asc.length - live.length], [{ v: 'Total donations', s: 'bold' }, live.length, { v: RB.sum(live), s: 'total' }]);
    grp('mode', 'By bank / mode'); grp('cat', 'By nature of donation');
    s2.push([], [{ v: 'By month, financial year ' + st.fy.label, s: 'bold' }]); st.months.filter(m => m.count).forEach(m => s2.push([`${m.label} ${m.year}`, m.count, { v: m.sum, s: 'money' }]));
    const s3 = [H(['Sl. No.', 'Pre Acknowledgement Number', 'ID Code', 'Unique Identification Number', 'Section Code', 'Unique Registration Number (URN)', 'Date of Issuance of Unique Registration Number', 'Name of donor', 'Address of donor', 'Donation Type', 'Mode of receipt', 'Amount of donation (Indian rupees)'])];
    live.forEach((r, i) => s3.push([i + 1, '', r.pan ? 'Permanent Account Number' : '', r.pan, 'Section 80G', org.g80No, org.g80Date, r.name, r.address, /corpus/i.test(r.catName) ? 'Corpus' : 'Others',
      r.modeKind === 'cash' ? 'Cash' : 'Electronic modes including account payee cheque/draft', { v: r.amount, s: 'money' }]));
    return [
      { name: 'Receipts', widths: [14, 8, 13, 26, 15, 44, 42, 14, 13, 28, 13, 19, 24, 16, 24, 30, 14, 22], rows: s1, filter: asc.length + 1 },
      { name: 'Summary', widths: [44, 12, 18], rows: s2 },
      { name: 'Form 10BD format', widths: [8, 16, 26, 18, 14, 22, 18, 26, 42, 14, 44, 18], rows: s3 }
    ];
  };
  RB.xlsxName = today => `Donation-records-${today}.xlsx`;
  return RB;
});
