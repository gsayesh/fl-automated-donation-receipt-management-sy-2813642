/* Donation Receipt Book: interface.
   Two modes, one code base: "demo" (static page, sample data kept in this browser) and "server" (API + database, real sign-in).
   The mode is the data-mode attribute on <html>; the server switches it when it serves the page. */
(() => {
  'use strict';
  const D = document, DEMO = D.documentElement.dataset.mode !== 'server';
  const $ = (s, r) => (r || D).querySelector(s), $$ = (s, r) => [...(r || D).querySelectorAll(s)];
  const E = RB.esc, inr = RB.inr, pad4 = n => String(n).padStart(4, '0');
  const S = { user: null, org: {}, modes: [], cats: [], rows: [], next: 1, today: RB.iso(new Date()), users: [], audit: [], backups: [], dscPort: 17645 };
  const subs = new Set(), changed = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  const isAdmin = () => !!S.user && S.user.role === 'admin';
  const IC = {
    dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    gear: '<path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11"/><circle cx="16" cy="6" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="18" r="2.2"/>',
    dl: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
    out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4"/>', xls: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/>',
    pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M13.5 6.5l4 4"/>', token: '<rect x="6.5" y="9" width="11" height="12" rx="2"/><path d="M9 9V3.5h6V9M11 6h.01M13 6h.01"/>',
    cert: '<path d="M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M8 8h8M8 12h4"/><circle cx="17" cy="16" r="2.6"/><path d="M15.5 18.2L15 22l2-1 2 1-.5-3.8"/>', pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 17c2-2 3.500-5 3-6.500c1 3 2 4.500 4 4.500"/>',
    flask: '<path d="M9 3h6M10 3v6.500L5 18a2 2 0 0 0 1.800 3h10.400A2 2 0 0 0 19 18l-5-8.500V3M7.500 15h9"/>', check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', up: '<path d="M12 20V9m0 0l-4 4m4-4l4 4M5 4h14"/>'
  };
  const ic = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;
  function toast(msg, kind) { const t = D.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), 3800); }
  function saveBlob(blob, name) { const a = D.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; D.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  const fail = e => toast(e.message || 'Something went wrong', 'bad');

  /* ───────────── the receipt: SVG on screen, PDF for download, both from RB.scene ───────────── */
  let M = null;
  const measure = () => M || (M = RB.measurer(window.jspdf.jsPDF, RB_FONTS));
  const sheetSVG = r => RB.svg(RB.scene(r, S.org, measure()), 'Donation receipt ' + r.no);
  const isSigned = r => !!r.signed && r.status !== 'cancelled';
  function downloadPDF(r) {
    if (!DEMO) { location.href = `/api/receipts/${r.id}/pdf`; return; }
    if (isSigned(r)) { Files.get(r.id).then(b => { if (!b) throw new Error('The signed file is no longer in this browser'); saveBlob(new Blob([b], { type: 'application/pdf' }), RB.pdfName(r)); }).catch(fail); return; }
    RB.pdf(RB.scene(r, S.org, measure()), window.jspdf.jsPDF, RB_FONTS, { title: 'Donation Receipt ' + r.no, author: S.org.name }).save(RB.pdfName(r));
  }
  function printReceipt(r) { $('#print').innerHTML = sheetSVG(r); setTimeout(() => window.print(), 80); }
  function loadFonts() {
    if (!window.FontFace) return Promise.resolve();
    const faces = [['RB Serif', 'serif', '600'], ['RB Sans', 'sans', '400'], ['RB Sans', 'sansb', '600']].map(f => new FontFace(f[0], `url(data:font/ttf;base64,${RB_FONTS[f[1]]})`, { weight: f[2] }));
    return Promise.all(faces.map(f => { D.fonts.add(f); return f.load(); })).catch(() => {});
  }

  /* ───────────── digital signature: parts that load when they are needed, and the signed files of the demo ───────────── */
  const scripts = {}, loadJs = src => scripts[src] || (scripts[src] = new Promise((ok, no) => { const s = D.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; no(new Error('A part of the page could not be loaded. Please try again')); }; D.head.append(s); }));
  RBSign.loadForge = () => loadJs('vendor/forge.min.js').then(() => window.forge);
  let roots = null; const trust = () => loadJs('assets/trust.js').then(() => roots || (roots = RBSign.openTrust(RB_TRUST)));
  const useDsc = () => S.org.signMode !== 'image', maySign = () => isAdmin() || (S.org.dsc || {}).signers === 'all';
  // A signed PDF is kept as it is, byte for byte. Demo: in this browser. Installed version: in the database.
  const Files = {
    mem: new Map(), box: null,
    open() { return this.box || (this.box = new Promise((ok, no) => { const q = indexedDB.open('rb-demo', 1); q.onupgradeneeded = () => q.result.createObjectStore('signed'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); })); },
    async run(mode, work) { const t = (await this.open()).transaction('signed', mode), q = work(t.objectStore('signed')); return new Promise((ok, no) => { t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); }); },
    async put(id, b) { this.mem.set(id, b); try { await this.run('readwrite', s => s.put(b, id)); } catch (e) { /* private mode: kept in memory until the tab closes */ } },
    async get(id) { if (this.mem.has(id)) return this.mem.get(id); try { return await this.run('readonly', s => s.get(id)) || null; } catch (e) { return null; } },
    async clear() { this.mem.clear(); try { await this.run('readwrite', s => s.clear()); } catch (e) { /* nothing stored */ } }
  };
  const drawn = (r, sig) => { const sc = RB.scene(Object.assign({}, r, { sig }), S.org, measure()); return { box: sc.box, pdf: new Uint8Array(RB.pdf(sc, window.jspdf.jsPDF, RB_FONTS, { title: 'Donation Receipt ' + r.no, author: S.org.name }).output('arraybuffer')) }; };

  /* ───────────── data layer: demo (this browser) ───────────── */
  const KEY = 'rb-demo-v2';
  const packOrg = o => Object.assign({}, o, { logo: o.logo === RB_SAMPLES.logo ? 'sample' : o.logo, sign: o.sign === RB_SAMPLES.sign ? 'sample' : o.sign });
  const openOrg = o => Object.assign({}, o, o.logo === 'sample' ? { logo: RB_SAMPLES.logo, logoAR: RB_SAMPLES.logoAR } : {}, o.sign === 'sample' ? { sign: RB_SAMPLES.sign, signAR: RB_SAMPLES.signAR } : {});
  const Demo = {
    db: null,
    init() {
      try { this.db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { this.db = null; }
      if (!this.db || !Array.isArray(this.db.rows) || !this.db.org) {
        const d = RB.defaults(), rows = RB.sample(S.today);
        this.db = {
          org: Object.assign(d.org, { logo: 'sample', sign: 'sample', signName: 'Meera Deshpande', dsc: Object.assign(d.org.dsc, { from: rows.length - 5 }) }), modes: d.modes, cats: d.cats, rows, next: rows.length + 1, me: 'admin', signed: false,
          users: [{ id: 1, name: 'Office Admin', username: 'admin', role: 'admin', active: true }, { id: 2, name: 'Front Desk', username: 'frontdesk', role: 'operator', active: true }],
          audit: [{ at: RB.stamp(new Date()), user: 'System', action: 'Demo data loaded', detail: rows.length + ' sample receipts' }]
        };
      }
      this.sync();
    },
    sync() { const b = this.db; Object.assign(S, { org: openOrg(b.org), modes: b.modes, cats: b.cats, rows: b.rows, next: b.next, users: b.users, audit: b.audit, backups: [], user: b.users.find(u => u.username === b.me) || b.users[0] }); },
    commit(action, detail) {
      if (action) { this.db.audit.unshift({ at: RB.stamp(new Date()), user: S.user ? S.user.name : 'System', action, detail: detail || '' }); this.db.audit.length = Math.min(this.db.audit.length, 80); }
      try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch (e) { /* storage full or private mode: the demo keeps working in memory */ }
      this.sync();
    },
    signed() { return !!this.db.signed; },
    async login(u, p) {
      const x = this.db.users.find(k => k.username === String(u).trim().toLowerCase() && k.active);
      if (!x || p !== 'demo1234') throw new Error('Wrong username or password');
      this.db.me = x.username; this.db.signed = true; this.sync(); this.commit('Signed in');
    },
    async logout() { this.db.signed = false; this.db.me = 'admin'; this.commit(); },
    async load() { this.sync(); },
    async create(c) {
      const serial = this.db.next++;
      const r = Object.assign({}, c, { id: serial, serial, no: RB.receiptNo(c.mode, c.cat, serial), status: 'issued', createdAt: RB.stamp(new Date()), createdBy: S.user.name });
      this.db.rows.push(r); this.commit('Receipt issued', `${r.no}, ${inr(r.amount)}, ${r.name}`); return r;
    },
    async cancel(id, reason) {
      const r = this.db.rows.find(x => x.id === id);
      Object.assign(r, { status: 'cancelled', cancelReason: reason, cancelledAt: RB.stamp(new Date()), cancelledBy: S.user.name });
      this.commit('Receipt cancelled', `${r.no}: ${reason}`); return r;
    },
    // the same steps as on the server: draw the receipt, leave room for the signature, let the certificate sign, check, store
    async sign(list, s, pin) {
      const at = new Date(), work = [], c = s.chain[0]; at.setMilliseconds(0);
      for (const r of list) {
        const info = RB.sigInfo(S.org, r, c, at), page = drawn(r, info), job = RBSign.prepare(page.pdf, { box: page.box, sig: { name: info.name, reason: info.reason, location: info.location, at } });
        work.push({ r, info, job, attrs: await RBSign.toSign(job, c, at) }); if (list.length > 1) await new Promise(k => setTimeout(k));
      }
      const t = await trust(), sigs = await s.sign(work.map(w => w.attrs), pin), chain = (await RBSign.chain(s.chain, t)).chain;
      const done = work.map((w, i) => RBSign.finish(w.job, w.attrs, sigs[i], chain));
      for (const pdf of done) if (!(await RBSign.verify(pdf, t)).ok) throw new Error('The signature is not correct. Nothing was saved');
      for (const [i, w] of work.entries()) { await Files.put(w.r.id, done[i]); this.db.rows.find(x => x.id === w.r.id).signed = Object.assign({ by: w.info.name, method: s.kind }, w.info); }
      this.commit(list.length === 1 ? 'Receipt signed' : 'Receipts signed', `${list.map(r => r.no).slice(0, 6).join(', ')}${list.length > 6 ? ' and more' : ''} with the certificate of ${c.subject.CN}`);
    },
    forms: {},
    async signForm(r) { const page = drawn(r, 'field'), { pdf } = RBSign.prepare(page.pdf, { box: page.box }); (this.forms[r.id] = this.forms[r.id] || []).push({ n: pdf.length, h: RBSign.hex(await RBSign.sha(pdf)) }); saveBlob(new Blob([pdf], { type: 'application/pdf' }), RB.pdfName(r).replace(/\.pdf$/, '-to-sign.pdf')); },
    async takeSigned(r, file) {
      const pdf = new Uint8Array(await file.arrayBuffer()), v = await RBSign.verify(pdf, await trust()); let ours = false;
      if (!v.signed) throw new Error('There is no digital signature in this file');
      if (!v.ok) throw new Error('The signature in this file is not valid, or the file was changed after signing');
      for (const f of this.forms[r.id] || []) ours = ours || RBSign.hex(await RBSign.sha(pdf.slice(0, f.n))) === f.h;
      if (!ours) throw new Error(`This is not the file that was downloaded for ${r.no}. Please sign exactly that file`);
      await Files.put(r.id, pdf); const info = RB.sigInfo(S.org, r, v.cert, v.at || new Date()); this.db.rows.find(x => x.id === r.id).signed = Object.assign({ by: info.name, method: 'adobe' }, info); this.commit('Receipt signed', `${r.no} in Adobe Reader with the certificate of ${info.name}`);
    },
    bytes: r => Files.get(r.id),
    async saveOrg(o) { this.db.org = packOrg(o); this.commit('Organisation details changed'); },
    upsert(list, x) { const i = list.findIndex(k => k.code === x.code); if (i < 0) list.push(x); else Object.assign(list[i], x); },
    async saveMode(m) { this.upsert(this.db.modes, m); this.commit('Bank / mode saved', `${m.code} ${m.name}`); },
    async saveCat(c) { this.upsert(this.db.cats, c); this.commit('Category saved', `${c.code} ${c.name}`); },
    async setNext(n) { if (!(n > this.db.next)) throw new Error('The next serial can only move forward'); this.db.next = n; this.commit('Serial moved forward', 'Next serial ' + pad4(n)); },
    async saveUser(u) {
      if (u.id) { const x = this.db.users.find(k => k.id === u.id); if (x.role === 'admin' && (u.active === false || u.role === 'operator') && this.db.users.filter(k => k.role === 'admin' && k.active).length < 2) throw new Error('At least one active admin is needed'); Object.assign(x, { name: u.name, role: u.role, active: u.active }); }
      else { if (this.db.users.some(k => k.username === u.username)) throw new Error('That username is already taken'); this.db.users.push({ id: Date.now(), name: u.name, username: u.username, role: u.role, active: true }); }
      this.commit('User saved', u.username || '');
    },
    async backup() {
      const files = {}; for (const r of this.db.rows) if (r.signed) { const b = await Files.get(r.id); if (b) files[r.id] = RBSign.b64(b); }
      saveBlob(new Blob([JSON.stringify(Object.assign({}, this.db, { files }))], { type: 'application/json' }), `donation-receipts-backup-${S.today}.json`); this.commit('Backup downloaded');
    },
    async restore(file) {
      let j; try { j = JSON.parse(await file.text()); } catch (e) { j = null; }
      if (!j || !Array.isArray(j.rows) || !j.org || !Array.isArray(j.modes)) throw new Error('This file is not a backup made by this demo');
      for (const id of Object.keys(j.files || {})) await Files.put(+id, RBSign.unb64(j.files[id])); delete j.files;
      j.next = Math.max(j.next || 1, this.db.next); j.signed = this.db.signed; this.db = j; this.commit('Backup restored', j.rows.length + ' receipts');
    },
    async xlsx(q) {
      const data = RB.xlsx(RB.workbook(RB.filter(S.rows, q), S.org, S.modes, S.cats, S.today));
      saveBlob(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), RB.xlsxName(S.today));
    }
  };

  /* ───────────── data layer: server ───────────── */
  const Http = {
    csrf: null,
    async req(method, url, body, raw) {
      const h = {};
      if (raw) h['Content-Type'] = 'application/octet-stream'; else if (body) h['Content-Type'] = 'application/json';
      if (method !== 'GET' && this.csrf) h['X-CSRF-Token'] = this.csrf;
      const res = await fetch(url, { method, headers: h, credentials: 'same-origin', body: raw ? body : body ? JSON.stringify(body) : undefined });
      const j = await res.json().catch(() => ({}));
      if (res.status === 401 && !/login|session/.test(url)) { S.user = null; route(); }
      if (!res.ok) { const e = new Error(j.error || 'Something went wrong. Please try again.'); e.errors = j.errors; throw e; }
      return j;
    },
    signed() { return !!S.user; },
    async session() { const j = await this.req('GET', '/api/session'); this.csrf = j.csrf; S.user = j.user; },
    async login(u, p) { const j = await this.req('POST', '/api/login', { username: u, password: p }); this.csrf = j.csrf; S.user = j.user; await this.load(); },
    async logout() { await this.req('POST', '/api/logout'); this.csrf = null; S.user = null; },
    async load() {
      const [b, l] = await Promise.all([this.req('GET', '/api/boot'), this.req('GET', '/api/receipts')]);
      Object.assign(S, { org: b.org, modes: b.modes, cats: b.cats, next: b.nextSerial, today: b.today, user: b.user, rows: l.rows, dscPort: b.dscPort || 17645 });
      if (isAdmin()) {
        const [u, a, k] = await Promise.all([this.req('GET', '/api/users'), this.req('GET', '/api/audit'), this.req('GET', '/api/backups')]);
        S.users = u.users; S.audit = a.rows; S.backups = k.rows;
      }
    },
    async create(c) { const j = await this.req('POST', '/api/receipts', c); await this.load(); return j.receipt; },
    async cancel(id, reason) { const j = await this.req('POST', `/api/receipts/${id}/cancel`, { reason }); await this.load(); return j.receipt; },
    async sign(list, s, pin) {
      const p = await this.req('POST', '/api/sign/prepare', { ids: list.map(r => r.id), chain: s.chain.map(c => RBSign.b64(c.der)), method: s.kind });
      const sigs = await s.sign(p.items.map(i => RBSign.unb64(i.attrs)), pin);
      await this.req('POST', '/api/sign/complete', { token: p.token, signatures: sigs.map(RBSign.b64) }); await this.load();
    },
    async signForm(r) { location.href = `/api/receipts/${r.id}/sign-form`; },
    async takeSigned(r, file) { await this.req('POST', `/api/receipts/${r.id}/signed`, file, true); await this.load(); },
    async bytes(r) { const x = await fetch(`/api/receipts/${r.id}/pdf?inline=1`, { credentials: 'same-origin' }); return x.ok ? new Uint8Array(await x.arrayBuffer()) : null; },
    async saveOrg(o) { await this.req('PUT', '/api/org', o); await this.load(); },
    async saveMode(m) { await this.req('PUT', '/api/modes/' + encodeURIComponent(m.code), m); await this.load(); },
    async saveCat(c) { await this.req('PUT', '/api/cats/' + encodeURIComponent(c.code), c); await this.load(); },
    async setNext(n) { await this.req('PUT', '/api/serial', { next: n }); await this.load(); },
    async saveUser(u) { await this.req('POST', '/api/users', u); await this.load(); },
    async backup() { location.href = '/api/backup'; },
    async restore(file) { await this.req('POST', '/api/restore', file, true); },
    async xlsx(q) { const p = new URLSearchParams(); Object.keys(q).forEach(k => q[k] && p.set(k, q[k])); location.href = '/api/export.xlsx?' + p; }
  };
  const api = DEMO ? Demo : Http;

  /* ───────────── digital signature (DSC): choosing the certificate, signing, checking ───────────── */
  // The certificate in use is shared by every signing panel on the page. Private keys stay in the token, the file or this tab.
  const DSC = { src: DEMO ? 'test' : 'usb', usb: null, file: null, test: null, at: 0, pin: '', panels: new Set(), redraw() { this.panels.forEach(f => f()); } };
  const picked = () => DSC.src === 'usb' ? (DSC.usb || [])[DSC.at] : DSC.src === 'file' ? DSC.file : DSC.src === 'test' ? DSC.test : null;
  const TESTCA = 'Demo CA (test only)', signName = () => S.org.signName || 'Authorised Signatory';
  async function getSigner() {
    if (DSC.src === 'test' && (!DSC.test || DSC.test.chain[0].subject.CN !== signName())) DSC.test = await RBSign.testSigner(signName(), S.org.name || 'Organisation');
    return picked();
  }
  const grade = async list => { const t = await trust(); for (const s of list) { const k = await RBSign.chain(s.chain, t); s.india = k.india; s.ca = k.ca; } return list; };
  // what the signature box will say, before the signature is made
  const sigPreview = r => { const s = picked(), c = DSC.src === 'test' ? { subject: { CN: signName() }, issuer: { CN: TESTCA }, serial: '' } : s && s.chain[0]; return c && useDsc() ? RB.sigInfo(S.org, r, c, null) : null; };
  const day = d => RB.fmtDate(RB.iso(d)), serialText = s => String(s || '').replace(/(.{4})(?=.)/g, '$1 ');
  const HOW = { usb: 'USB token (DSC)', file: 'Certificate file', adobe: 'Adobe Acrobat Reader', test: 'Test certificate' };

  // opt = { rows(): receipts to sign, done(receipts), later(), preview() }
  function SignPanel(root, opt) {
    const SRC = [['usb', 'token', 'USB token', 'eMudhra or any licensed CA'], ['file', 'cert', 'Certificate file', '.pfx or .p12'], ['adobe', 'pdf', 'Adobe Reader', 'sign there, bring it back']].concat(DEMO ? [['test', 'flask', 'Test certificate', 'try it without a token']] : []);
    let busy = '', err = '';
    const certCard = (s, i) => {
      const c = s.chain[0], on = s === picked(), late = (c.to - Date.now()) / 864e5;
      return `<button type="button" class="cert${on ? ' on' : ''}" data-pick="${i}" aria-pressed="${on}"><i class="dot"></i><span class="cert-t"><b>${E(c.subject.CN)}</b><span>Issued by ${E(c.issuer.CN)}</span><small>Valid until ${day(c.to)}${late < 30 ? ', renew it soon' : ''}. Serial ${E(c.serial.slice(0, 16))}${c.serial.length > 16 ? '…' : ''}</small></span><span class="badge ${s.india ? 'ok' : 'acc'}">${s.india ? 'Licensed CA' : 'Test, not a licensed CA'}</span></button>`;
    };
    const body = () => {
      if (DSC.src === 'test') return `<div class="certs"><div class="cert on"><i class="dot"></i><span class="cert-t"><b>${E(signName())}</b><span>Issued by ${TESTCA}</span><small>A real cryptographic signature with a made-up identity. Your own DSC takes this place.</small></span><span class="badge acc">Test</span></div></div>`;
      if (DSC.src === 'usb') {
        if (!DSC.usb) return `<ol class="st"><li>Plug in the USB token with your DSC.</li><li>Start the signing helper on this PC.</li><li>Press Connect and choose your certificate.</li></ol><button type="button" class="btn" data-a="connect">${ic('token')}Connect the token</button>${err && DEMO ? '<p class="note" style="margin-top:10px">In this online demo no token is connected. At set-up the helper is installed on the PC with your token, and your certificate appears here. To try your own token today, choose <b>Adobe Reader</b>.</p>' : ''}`;
        const s = picked();
        return `<div class="certs">${DSC.usb.map(certCard).join('') || '<p class="note">No signing certificate was found. Check that the token is plugged in and its driver is installed.</p>'}</div>` + (s && s.pin === 'page' ? '<label class="f pin"><span class="lb">PIN of the token</span><input type="password" name="pin" autocomplete="off" placeholder="PIN"></label>' : s ? '<p class="note">The PIN is typed in the window of your token. This application never sees it.</p>' : '') + `<button type="button" class="link" data-a="connect">Read the token again</button>`;
      }
      if (DSC.src === 'file') return (DSC.file ? `<div class="certs">${certCard(DSC.file, 0)}</div>` : '') + `<form class="pfx" data-f="pfx"><label class="btn">${ic('cert')}<span>Choose file</span><input type="file" name="file" accept=".pfx,.p12" hidden></label><input type="password" name="password" placeholder="Password of the file" autocomplete="off" aria-label="Password of the file"><button class="btn">Open</button></form><p class="note">The file is opened in this browser only. Neither the file nor the password is sent anywhere.</p>`;
      const one = opt.rows().length === 1;
      return `<ol class="st"><li>Download the receipt with its empty signature field.<button type="button" class="btn sm" data-a="form"${one ? '' : ' disabled'}>${ic('dl')}Download to sign</button></li><li>Open it in Adobe Acrobat Reader, click the field, choose your DSC and type the PIN. Save the file.</li><li>Bring the signed file back into the records.<label class="btn sm${one ? '' : ' off'}">${ic('up')}Choose the signed PDF<input type="file" accept="application/pdf,.pdf" data-up="signed" hidden></label></li></ol>${one ? '' : '<p class="note">Adobe Reader signs one receipt at a time. Choose one receipt in the list.</p>'}`;
    };
    const draw = () => {
      const list = opt.rows(), n = list.length, go = DSC.src !== 'adobe';
      root.innerHTML = `<div class="sp-src" role="group" aria-label="How to sign">${SRC.map(s => `<button type="button" data-src="${s[0]}" class="${s[0] === DSC.src ? 'on' : ''}" aria-pressed="${s[0] === DSC.src}">${ic(s[1])}<b>${s[2]}</b><small>${s[3]}</small></button>`).join('')}</div><div class="sp-b">${body()}</div>
        <p class="er0" role="alert">${E(err)}</p><div class="form-foot">${go ? `<button type="button" class="btn pri" data-a="sign"${n && !busy && (picked() || DSC.src === 'test') ? '' : ' disabled'}>${ic('pen')}${busy || (n === 1 ? 'Sign ' + E(list[0].no) : n ? `Sign ${n} receipts` : 'Nothing to sign')}</button>` : ''}${opt.later ? '<button type="button" class="btn" data-a="later">Sign later</button>' : ''}${go && n > 1 ? '<p class="hint">One PIN for the whole batch.</p>' : ''}</div>`;
      if (opt.preview) opt.preview();
    };
    const act = async (label, work) => { if (busy) return; busy = label; err = ''; draw(); try { await work(); } catch (e) { err = e.message || 'Something went wrong'; } busy = ''; DSC.redraw(); };
    const finish = ids => { const done = ids.map(id => S.rows.find(r => r.id === id)); DSC.pin = ''; changed(); opt.done(done); };
    root.addEventListener('click', ev => {
      const s = ev.target.closest('[data-src]'), p = ev.target.closest('[data-pick]'), a = ev.target.closest('[data-a]'), list = opt.rows(), ids = list.map(r => r.id);
      if (s) { DSC.src = s.dataset.src; DSC.at = 0; err = ''; DSC.redraw(); }
      if (p) { DSC.at = +p.dataset.pick; DSC.redraw(); }
      if (!a) return;
      if (a.dataset.a === 'later') opt.later();
      if (a.dataset.a === 'connect') act('Reading the token…', async () => { DSC.usb = null; DSC.usb = await grade(await RBSign.helper(S.dscPort).signers()); DSC.at = Math.max(0, DSC.usb.findIndex(x => x.india)); });
      if (a.dataset.a === 'form') act('Preparing the file…', () => api.signForm(list[0]));
      if (a.dataset.a === 'sign') act(list.length === 1 ? 'Signing…' : `Signing ${list.length} receipts…`, async () => {
        const k = await getSigner(); if (!k) throw new Error('Choose your certificate first');
        const no = RBSign.refuse(k.chain[0], new Date()); if (no) throw new Error(no);
        if (k.pin === 'page' && !DSC.pin) throw new Error('Type the PIN of your token');
        await api.sign(list, k, DSC.pin); finish(ids); toast(ids.length === 1 ? `${S.rows.find(r => r.id === ids[0]).no} is digitally signed` : `${ids.length} receipts are digitally signed`, 'ok');
      });
    });
    root.addEventListener('input', ev => { if (ev.target.name === 'pin') DSC.pin = ev.target.value; });
    root.addEventListener('change', ev => {
      const t = ev.target, f = t.files && t.files[0]; if (!f) return;
      if (t.name === 'file') $('.pfx .btn span', root).textContent = f.name;
      if (t.dataset.up === 'signed') { const r = opt.rows()[0]; act('Checking the file…', async () => { await api.takeSigned(r, f); finish([r.id]); toast(`${r.no}: the signed file is stored`, 'ok'); }); }
    });
    root.addEventListener('submit', ev => {
      ev.preventDefault(); const f = ev.target.elements, file = f.file.files[0], pw = f.password.value; if (!file) { err = 'Choose the certificate file first'; return draw(); }
      act('Opening…', async () => { [DSC.file] = await grade([await RBSign.openPfx(new Uint8Array(await file.arrayBuffer()), pw)]); });
    });
    DSC.panels.add(draw); draw();
    return { root, draw, drop() { DSC.panels.delete(draw); } };
  }

  // the result of a check, in plain words
  function checkHTML(v, r) {
    if (!v.signed) return `<div class="res"><b>${v.pdf ? 'No digital signature in this file' : 'This is not a PDF file'}</b></div>`;
    if (!v.ok) return `<div class="res bad"><b>${ic('x')}${v.intact && v.genuine && v.whole ? 'The certificate was not valid on the day of signing' : 'Changed after signing. Do not accept this file.'}</b><p>${v.cert ? `It carries a signature of ${E(v.cert.subject.CN)}, but the content is no longer what was signed.` : E(v.error || '')}</p></div>`;
    return `<div class="res good"><b>${ic('check')}${r ? E(r.no) + ' is digitally signed' : 'Valid digital signature'}</b><dl><dt>Signed by</dt><dd>${E(v.cert.subject.CN)}${v.cert.subject.O ? `, ${E(v.cert.subject.O)}` : ''}</dd><dt>Signed on</dt><dd>${v.at ? RB.fmtSign({ at: RB.stamp(v.at), zone: RB.zone(v.at) }) : ''}</dd><dt>Issued by</dt><dd>${E(v.cert.issuer.CN)}</dd><dt>Certificate no.</dt><dd>${serialText(v.cert.serial)}</dd>${r && r.signed ? `<dt>Signed with</dt><dd>${HOW[r.signed.method] || ''}</dd>` : ''}</dl>
      <ul class="ticks"><li>Not one character was changed since the signature</li><li>The signature covers the whole PDF</li><li class="${v.india ? '' : 'no'}">${v.india ? `Certificate chain: ${E(v.ca)}, CCA India` : 'Test certificate. With your DSC this line names your CA, for example eMudhra, and CCA India'}</li></ul></div>`;
  }
  const checkFile = async bytes => RBSign.verify(bytes, await trust());
  function CheckPanel(root) {
    let last = null;
    root.innerHTML = `<div class="panel-h"><h3>Check a signed receipt</h3></div><label class="drop">${ic('pdf')}<span><b>Choose a PDF, or drop it here</b><small>Checked in this browser. Nothing is uploaded.</small></span><input type="file" accept="application/pdf,.pdf"></label><div class="chk-b"><button type="button" class="btn sm" data-a="last">Check the last signed receipt</button><button type="button" class="btn sm" data-a="spoil">Change one digit in it, then check</button></div><div class="chk-r" aria-live="polite"></div>`;
    const show = async (bytes, r) => { $('.chk-r', root).innerHTML = checkHTML(await checkFile(bytes), r); };
    const file = f => f && f.arrayBuffer().then(b => show(new Uint8Array(b))).catch(fail);
    $('input', root).addEventListener('change', ev => { file(ev.target.files[0]); ev.target.value = ''; });
    ['dragover', 'drop'].forEach(k => $('.drop', root).addEventListener(k, ev => { ev.preventDefault(); if (k === 'drop') file(ev.dataTransfer.files[0]); }));
    root.addEventListener('click', ev => { const a = ev.target.closest('[data-a]'); if (!a || !last) return; api.bytes(last).then(b => { if (!b) throw new Error('The signed file is no longer in this browser'); b = b.slice(); if (a.dataset.a === 'spoil') b[Math.floor(b.length * .3)] ^= 1; return show(b, a.dataset.a === 'spoil' ? null : last); }).catch(fail); });
    const update = () => { last = S.rows.filter(r => r.signed && r.status !== 'cancelled').sort((a, b) => a.signed.at < b.signed.at ? 1 : -1)[0] || null; $$('.chk-b button', root).forEach(b => { b.disabled = !last; }); };
    update(); return { root, update };
  }

  /* ───────────── view: receipts waiting for the signature ───────────── */
  function SignView(root) {
    const off = new Set();
    root.innerHTML = `<div class="sv"><div class="sv-l"><div class="panel"><div class="panel-h"><h3></h3><button type="button" class="btn sm" data-a="all"></button></div><div class="tbl-wrap"><table class="tbl pick"><tbody></tbody></table></div></div></div><div class="sv-l"><div class="panel sv-r"><div class="panel-h"><h3>Sign with your DSC</h3></div><div class="sp"></div></div><div class="panel chk"></div></div></div>`;
    const wait = () => RB.toSign(S.rows, S.org).slice(0, 50), on = () => wait().filter(r => !off.has(r.id));
    const panel = SignPanel($('.sp', root), { rows: on, done: () => update() }), chk = CheckPanel($('.chk', root));
    const update = () => {
      const w = wait(), signed = S.rows.filter(r => r.signed && r.status !== 'cancelled').sort((a, b) => b.serial - a.serial).slice(0, w.length ? 3 : 6);
      $('.panel-h h3', root).textContent = w.length ? `${w.length} receipt${w.length === 1 ? '' : 's'} waiting for your signature` : 'Every receipt is signed';
      const all = $('[data-a=all]', root); all.hidden = w.length < 2; all.textContent = on().length === w.length ? 'Choose none' : 'Choose all';
      $('tbody', root).innerHTML = w.map(r => `<tr data-id="${r.id}"><td class="ck"><input type="checkbox" aria-label="Sign ${E(r.no)}"${off.has(r.id) ? '' : ' checked'}></td><td class="no">${E(r.no)}<small>${RB.fmtDate(r.date)}</small></td><td>${E(r.name)}<small>${E(r.modeName)}, ${E(r.catName)}</small></td><td class="r amt">${inr(r.amount, 'short')}</td></tr>`).join('')
        + signed.map(r => `<tr data-id="${r.id}" class="sg"><td class="ck">${ic('check')}</td><td class="no">${E(r.no)}<small>${RB.fmtDate(r.date)}</small></td><td>${E(r.name)}<small>Signed ${RB.fmtSign(r.signed)}</small></td><td class="r amt">${inr(r.amount, 'short')}</td></tr>`).join('') || '<tr><td class="empty">New receipts appear here until they are signed.</td></tr>';
      panel.draw(); chk.update();
    };
    root.addEventListener('click', ev => {
      const tr = ev.target.closest('.pick tr[data-id]'); if (ev.target.closest('[data-a=all]')) { const w = wait(); if (on().length === w.length) w.forEach(r => off.add(r.id)); else off.clear(); return update(); }
      if (!tr) return; const id = +tr.dataset.id; if (tr.classList.contains('sg')) return openReceipt(id);
      if (off.has(id)) off.delete(id); else off.add(id); update();
    });
    update();
    return { root, update, drop: panel.drop };
  }

  /* ───────────── view: new receipt (form, signature, live A4 sheet) ───────────── */
  function NewReceipt(root, opt) {
    opt = opt || {};
    const id = 'dl' + Math.random().toString(36).slice(2, 8);
    const fld = (n, label, ctl, cls) => `<label class="f ${cls || ''}" data-f="${n}"><span class="lb">${label}</span>${ctl}<small class="er"></small></label>`;
    root.classList.add('nr');
    root.innerHTML = `<div class="nr-l"><ol class="stepper"><li><i>1</i>Details</li><li><i>2</i>Your DSC</li><li><i>3</i>Signed PDF</li></ol><form class="card form" novalidate autocomplete="off"><div class="done" hidden></div>
      <fieldset style="border:0;padding:0;margin:0;min-width:0"><div class="fg">
      ${fld('name', 'Donor name', `<input name="name" list="${id}" maxlength="80" placeholder="Full name of the donor">`, 'full')}
      ${fld('amount', 'Donation amount', '<div class="pre"><span>₹</span><input name="amount" inputmode="decimal" placeholder="0"></div><span class="tip" hidden>Cash above ₹2,000 does not qualify for 80G. The receipt will say so.</span>')}
      ${fld('date', 'Donation date', '<div class="datebox"><input name="date" type="date"><input name="dateText" readonly tabindex="-1" aria-hidden="true"></div>')}
      ${fld('address', 'Donor address', '<textarea name="address" rows="2" maxlength="220" placeholder="House no., street, city, PIN"></textarea>', 'full')}
      ${fld('pan', 'PAN number', '<input name="pan" maxlength="10" placeholder="ABCDE1234F" class="up">')}
      ${fld('mobile', 'Mobile number', '<input name="mobile" inputmode="tel" maxlength="14" placeholder="10-digit mobile">')}
      ${fld('email', 'Email ID', '<input name="email" type="email" placeholder="name@example.com">')}
      ${fld('ref', 'Transaction reference no.', '<input name="ref" maxlength="40" placeholder="UTR, UPI or cheque no., if any">')}
      <div class="f" data-f="mode"><span class="lb">Received in</span><div data-seg="mode"></div><small class="er"></small></div>
      <div class="f" data-f="cat"><span class="lb">Nature of donation</span><div data-seg="cat"></div><small class="er"></small></div>
      </div></fieldset>
      <div class="form-foot"><button class="btn pri" type="submit">Generate receipt</button><p class="hint"></p></div></form><div class="card form signcard" hidden></div><datalist id="${id}"></datalist></div>
      <div class="nr-r"><div class="sheet-tag"><i></i><span></span></div><div class="sheet"><div class="svg"></div><div class="pulse"></div><div class="pulse sgn"></div></div></div>`;
    const form = $('form', root), f = form.elements, sheet = $('.sheet', root), tag = $('.sheet-tag', root), done = $('.done', root), fs = $('fieldset', root), foot = $('.form-foot', root);
    const vals = { mode: '', cat: '' };
    let saved = null, busy = false, lastNo = '', raf = 0, panel = null;
    const signcard = $('.signcard', root), intro0 = opt.intro && opt.intro.innerHTML;
    if (opt.intro) $('.nr-l', root).prepend(opt.intro);
    let touched = false; ['pointerdown', 'keydown'].forEach(k => root.addEventListener(k, () => { touched = true; }));
    // step 1 the form, step 2 the certificate, step 3 the signed file
    const step = n => {
      $('.stepper', root).hidden = !useDsc(); $$('.stepper li', root).forEach((li, i) => { li.className = i + 1 < n || n === 3 ? 'ok' : i + 1 === n ? 'on' : ''; $('i', li).innerHTML = i + 1 < n || n === 3 ? ic('check') : i + 1; });
      form.hidden = n > 1 && useDsc(); signcard.hidden = n === 1 || !useDsc();
      if (opt.intro) opt.intro.innerHTML = n === 1 ? intro0 : `<span class="eyebrow">Receipt ${E(saved.no)}, ${inr(saved.amount, 'short')}</span><h1>${n === 2 ? 'Receipt saved.<br><em>Now sign it.</em>' : 'Digitally signed.<br><em>Ready to send.</em>'}</h1><p class="lead">${n === 2 ? 'Choose where your certificate is. The signature goes into the PDF itself, and the key never leaves your token.' : 'The signature is part of the PDF. Anyone who opens it in Adobe Acrobat Reader sees who signed it, when, and that nothing was changed.'}</p>`;
      if (panel) { panel.drop(); panel = null; }
      if (touched) requestAnimationFrame(() => { const l = $('.nr-l', root); if (l.getBoundingClientRect().top < 0) l.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
      if (n === 2) { signcard.innerHTML = `${opt.intro ? '' : `<h3 class="sc-h">Receipt ${E(saved.no)} is saved. Sign it with your DSC.</h3>`}<div class="sp"></div>`; panel = SignPanel($('.sp', signcard), { rows: () => saved && !saved.signed ? [saved] : [], preview: () => queue(), later: () => { toast(`${saved.no} waits for your signature under Digital signature`); reset(); }, done: l => signedNow(l[0]) }); }
    };
    const signedNow = async r => {
      saved = r; step(3); paint(); sheet.classList.add('signed');
      signcard.innerHTML = '<div class="chk-r"></div><div class="form-foot wrapb"><button type="button" class="btn pri" data-a="pdf">' + ic('dl') + 'Download signed PDF</button><button type="button" class="btn" data-a="print">' + ic('print') + 'Print</button><button type="button" class="btn" data-a="new">New receipt</button></div>';
      try { $('.chk-r', signcard).innerHTML = checkHTML(await checkFile(await api.bytes(r)), r); } catch (e) { fail(e); }
      if (!navigator.webdriver) downloadPDF(r);
    };
    const num = v => Number(String(v).replace(/[₹,\s]/g, '')) || 0;
    const segs = () => ['mode', 'cat'].forEach(k => {
      const list = (k === 'mode' ? S.modes : S.cats).filter(x => x.active !== false), el = $(`[data-seg=${k}]`, root);
      if (!list.some(x => x.code === vals[k])) vals[k] = list[0] ? list[0].code : '';
      if (list.length > 4) { el.className = ''; el.innerHTML = `<select>${list.map(x => `<option value="${E(x.code)}"${x.code === vals[k] ? ' selected' : ''}>${E(x.name)} (${E(x.code)})</option>`).join('')}</select>`; }
      else { el.className = 'seg'; el.innerHTML = list.map(x => `<button type="button" data-v="${E(x.code)}" class="${x.code === vals[k] ? 'on' : ''}" aria-pressed="${x.code === vals[k]}" title="${E(x.name)} (${E(x.code)})">${E(x.name)}</button>`).join(''); }
    });
    const draft = () => {
      const m = S.modes.find(x => x.code === vals.mode) || {}, c = S.cats.find(x => x.code === vals.cat) || {};
      return {
        no: RB.receiptNo(vals.mode || '--', vals.cat || '--', S.next), serial: S.next, date: f.date.value || S.today, name: f.name.value.trim(), amount: num(f.amount.value),
        address: f.address.value.trim().replace(/\s*\n+\s*/g, ', '), pan: f.pan.value.trim().toUpperCase(), mobile: f.mobile.value.replace(/\D/g, '').slice(-10), email: f.email.value.trim(),
        mode: vals.mode, modeName: m.name || '', modeKind: m.kind || '', cat: vals.cat, catName: c.name || '', ref: f.ref.value.trim(), status: 'issued', createdAt: RB.stamp(new Date()), createdBy: S.user ? S.user.name : ''
      };
    };
    const paint = () => {
      raf = 0;
      const r = saved ? (saved.signed ? saved : Object.assign({}, saved, { sig: sigPreview(saved) })) : draft();
      $('.svg', sheet).innerHTML = sheetSVG(r);
      f.dateText.value = RB.fmtDate(f.date.value);
      if (r.no !== lastNo) { if (lastNo) { sheet.classList.remove('flash'); void sheet.offsetWidth; sheet.classList.add('flash'); } lastNo = r.no; }
      tag.className = 'sheet-tag' + (saved && (r.signed || !useDsc()) ? ' ok' : '');
      $('span', tag).innerHTML = !saved ? `Live preview, next number <b>${E(r.no)}</b>` : r.signed ? `<b>${E(r.no)}</b>, digitally signed and stored` : `Saved as <b>${E(r.no)}</b>, ${useDsc() ? 'waiting for your signature' : 'stored in Records'}`;
      $('.hint', root).innerHTML = `The number is assigned at the moment of saving. Next in the series: <b>${pad4(S.next)}</b>`;
      $('.tip', root).hidden = !(r.modeKind === 'cash' && r.amount > 2000 && S.org.cashNote !== false);
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const errs = e => $$('.f', root).forEach(el => { const m = (e || {})[el.dataset.f] || ''; el.classList.toggle('bad', !!m); $('.er', el).textContent = m; });
    const fill = d => { Object.keys(d).forEach(k => { if (f[k]) f[k].value = d[k]; else vals[k] = d[k]; }); };
    const reset = () => { saved = null; sheet.classList.remove('signed'); step(1); ['name', 'amount', 'address', 'pan', 'mobile', 'email', 'ref'].forEach(k => { f[k].value = ''; }); done.hidden = true; fs.disabled = false; foot.hidden = false; errs({}); paint(); f.name.focus({ preventScroll: true }); };
    root.addEventListener('click', ev => {
      const b = ev.target.closest('[data-seg] button'), a = ev.target.closest('[data-a]');
      if (b && !fs.disabled) { vals[b.closest('[data-seg]').dataset.seg] = b.dataset.v; segs(); queue(); }
      if (a && saved) { if (a.dataset.a === 'pdf') downloadPDF(saved); if (a.dataset.a === 'print') printReceipt(saved); if (a.dataset.a === 'new') reset(); }
    });
    root.addEventListener('change', ev => {
      const s = ev.target.closest('[data-seg] select'); if (s) { vals[s.closest('[data-seg]').dataset.seg] = s.value; queue(); }
      if (ev.target === f.name) { const d = RB.donors(S.rows).find(x => x.name.toLowerCase() === f.name.value.trim().toLowerCase()); if (d && !f.address.value && !f.pan.value && !f.mobile.value) { fill({ address: d.address, pan: d.pan, mobile: d.mobile, email: d.email }); queue(); } }
      if (ev.target === f.amount) { const n = num(f.amount.value); f.amount.value = n ? inr(n).slice(1) : ''; }
    });
    form.addEventListener('input', queue);
    form.addEventListener('submit', async ev => {
      ev.preventDefault(); if (busy || saved) return;
      const v = RB.validate(Object.assign(draft(), { amount: f.amount.value, mobile: f.mobile.value }), S.modes, S.cats, S.today);
      errs(v.errors);
      if (!v.ok) { const bad = $('.f.bad input, .f.bad textarea', root); if (bad) bad.focus(); return; }
      busy = true; $('[type=submit]', form).disabled = true;
      try {
        saved = await api.create(v.clean);
        if (useDsc() && maySign()) { step(2); paint(); changed(); toast(`Receipt ${saved.no} saved. Now sign it.`, 'ok'); busy = false; $('[type=submit]', form).disabled = false; return; }
        done.hidden = false; fs.disabled = true; foot.hidden = true;
        done.innerHTML = `<strong>Receipt ${E(saved.no)} generated</strong><button type="button" class="btn sm" data-a="pdf">${ic('dl')}Download PDF</button><button type="button" class="btn sm" data-a="print">${ic('print')}Print</button><button type="button" class="btn sm pri" data-a="new">New receipt</button>`;
        paint(); changed(); toast(`Receipt ${saved.no} saved. The PDF is downloading.`, 'ok');
        if (!navigator.webdriver) downloadPDF(saved);
      } catch (e) { errs(e.errors); fail(e); }
      busy = false; $('[type=submit]', form).disabled = false;
    });
    f.date.value = S.today; f.date.max = S.today;
    if (opt.sample) fill(opt.sample);
    step(1);
    const update = () => { if (saved) saved = S.rows.find(x => x.id === saved.id) || saved; $('.stepper', root).hidden = !useDsc(); segs(); $('#' + id).innerHTML = RB.donors(S.rows).slice(0, 400).map(d => `<option value="${E(d.name)}">${E(d.pan || '')}</option>`).join(''); f.date.max = S.today; paint(); };
    update();
    return { root, update, drop() { if (panel) panel.drop(); }, set(k, v) { if (saved) return; vals[k] = v; segs(); queue(); } };
  }

  /* ───────────── view: dashboard ───────────── */
  const SER = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)'];
  const colour = code => { const i = S.modes.findIndex(m => m.code === code); return i >= 0 && i < SER.length ? SER[i] : '#8A8378'; };
  const niceMax = v => { const p = Math.pow(10, Math.floor(Math.log10(v || 1))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
  function chart(st, narrow) {
    const W = narrow ? 400 : 720, H = 256, L = narrow ? 46 : 54, R = 6, T = 22, B = 26, pw = W - L - R, ph = H - T - B, max = niceMax(Math.max(1, ...st.months.map(m => m.sum))), bw = narrow ? 17 : 30;
    const peak = st.months.reduce((a, m) => m.sum > a.sum ? m : a, st.months[0]);
    let g = '';
    for (let i = 0; i <= 4; i++) { const y = T + ph - ph * i / 4; g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 8}" y="${y + 4}" text-anchor="end">${i ? RB.inrShort(max * i / 4) : '0'}</text>`; }
    st.months.forEach((m, i) => {
      const cx = L + pw * (i + .5) / 12, x = cx - bw / 2, parts = S.modes.filter(md => m.by[md.code] > 0);
      let y = T + ph, bars = '';
      parts.forEach((md, k) => {
        const top = k === parts.length - 1, h = Math.max(2, ph * m.by[md.code] / max - (top ? 0 : 2)); y -= h;
        const r = top ? Math.min(4, h, bw / 2) : 0;
        bars += `<path fill="${colour(md.code)}" d="M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${y + h}Z"/>`; y -= 2;
      });
      g += `<g class="bar" style="--i:${i}">${bars}</g><text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle"${m.future ? ' opacity=".5"' : ''}>${m.label}</text>`;
      if (m.sum && (m === peak || m.key === S.today.slice(0, 7))) g += `<text class="val" x="${cx}" y="${y - 4}" text-anchor="middle">${RB.inrShort(m.sum)}</text>`;
      g += `<rect class="hit" data-i="${i}" x="${cx - pw / 24}" y="${T}" width="${pw / 12}" height="${ph}"/>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Donations by month for financial year ${st.fy.label}, stacked by bank or mode">${g}</svg>`;
  }
  function Dashboard(root) {
    let seen = false, asTable = false, st = null;
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { seen = true; e.target.classList.remove('pre'); e.target.classList.add('in'); } }), { threshold: .25 }) : null;
    const hb = (rows, fn) => { const mx = Math.max(1, ...rows.map(g => g.sum)); return rows.map(g => `<div class="row"><span>${E(g.name)} <span class="mut">(${E(g.code)})</span></span><span>${inr(g.sum, 'short')}</span><div class="track"><i style="width:${Math.max(1, g.sum / mx * 100).toFixed(1)}%;background:${fn(g)}"></i></div><small>${g.count} receipt${g.count === 1 ? '' : 's'}</small></div>`).join(''); };
    const update = () => {
      st = RB.stats(S.rows, S.today, S.modes, S.cats);
      const used = S.modes.filter(m => st.months.some(x => x.by[m.code] > 0));
      const plot = asTable ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Month</th>${used.map(m => `<th class="r">${E(m.name)}</th>`).join('')}<th class="r">Total</th><th class="r">Receipts</th></tr></thead><tbody style="cursor:default">${st.months.filter(m => !m.future).map(m => `<tr><td>${m.label} ${m.year}</td>${used.map(u => `<td class="r">${inr(m.by[u.code] || 0, 'short')}</td>`).join('')}<td class="r amt">${inr(m.sum, 'short')}</td><td class="r">${m.count}</td></tr>`).join('')}</tbody></table></div>` : chart(st, root.clientWidth < 560);
      const wait = maySign() ? RB.toSign(S.rows, S.org).length : 0;
      root.innerHTML = `${wait ? `<div class="notice">${ic('pen')}<span><b>${wait} receipt${wait === 1 ? ' is' : 's are'} waiting for your digital signature.</b> Sign ${wait === 1 ? 'it' : 'them'} with one PIN.</span><button type="button" class="btn sm pri" data-a="sign">Sign now</button></div>` : ''}<div class="tiles">
        <div class="tile"><div class="k">Total donations</div><div class="v">${inr(st.all.sum, 'short')}</div><div class="s">${st.issued} receipts generated${st.cancelled ? ', ' + st.cancelled + ' cancelled' : ''}</div></div>
        <div class="tile"><div class="k">Financial year ${st.fy.label}</div><div class="v">${inr(st.fy.sum, 'short')}</div><div class="s">${st.fy.count} receipts, April to March</div></div>
        <div class="tile"><div class="k">${st.month.label}</div><div class="v">${inr(st.month.sum, 'short')}</div><div class="s">${st.month.count} receipts this month</div></div>
        <div class="tile hi"><div class="k">Next receipt number</div><div class="v">${pad4(S.next)}</div><div class="s">one series, ${st.donors} donors on record</div></div></div>
        <div class="dash"><div class="panel viz ${seen ? 'in' : 'pre'}"><div class="panel-h"><h3>Donations by month, FY ${st.fy.label}</h3><button type="button" class="btn sm" data-a="table">${asTable ? 'Show as chart' : 'Show as table'}</button></div>
          <div class="legend">${used.map(m => `<span><i style="background:${colour(m.code)}"></i>${E(m.name)}</span>`).join('')}</div>${plot}<div class="tip2" hidden></div></div>
        <div class="stack"><div class="panel"><div class="panel-h"><h3>By bank / mode, FY ${st.fy.label}</h3></div><div class="hb">${hb(st.byMode, g => colour(g.code))}</div></div>
          <div class="panel"><div class="panel-h"><h3>By nature of donation</h3></div><div class="hb">${hb(st.byCat, () => '#6F675B')}</div></div></div></div>
        <div class="panel latest"><div class="panel-h"><h3>Latest receipts</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Receipt no.</th><th class="hm">Date</th><th>Donor</th><th class="hm">Received in</th><th class="hm">Nature</th><th class="r">Amount</th></tr></thead><tbody>${st.recent.map(rowHTML).join('')}</tbody></table></div></div>`;
      if (io) io.observe($('.viz', root)); else $('.viz', root).classList.replace('pre', 'in');
    };
    root.addEventListener('click', ev => {
      if (ev.target.closest('[data-a=table]')) { asTable = !asTable; update(); return; }
      if (ev.target.closest('[data-a=sign]')) { const t = $('#sign'); if (t && $('#app').hidden) t.scrollIntoView({ behavior: 'smooth' }); else location.hash = '#/sign'; return; }
      const tr = ev.target.closest('tr[data-id]'); if (tr) openReceipt(+tr.dataset.id);
    });
    root.addEventListener('pointermove', ev => {
      const hit = ev.target.closest && ev.target.closest('.hit'), tip = $('.tip2', root); if (!tip) return;
      if (!hit) { tip.hidden = true; return; }
      const m = st.months[+hit.dataset.i], box = $('.viz', root).getBoundingClientRect();
      tip.innerHTML = `<b>${m.label} ${m.year}: ${inr(m.sum, 'short')}</b>${S.modes.filter(x => m.by[x.code]).map(x => `<span><i style="background:${colour(x.code)}"></i>${E(x.name)} ${inr(m.by[x.code], 'short')}</span><br>`).join('')}${m.count} receipt${m.count === 1 ? '' : 's'}`;
      tip.style.left = Math.min(box.width - 90, Math.max(90, ev.clientX - box.left)) + 'px'; tip.style.top = (ev.clientY - box.top) + 'px'; tip.hidden = false;
    });
    root.addEventListener('pointerleave', () => { const t = $('.tip2', root); if (t) t.hidden = true; });
    update();
    return { root, update };
  }
  const rowHTML = r => `<tr data-id="${r.id}" class="${r.status === 'cancelled' ? 'x' : ''}"><td class="no">${E(r.no)}${r.status === 'cancelled' ? ' <span class="badge bad">Cancelled</span>' : r.signed ? ` <span class="badge ok" title="Digitally signed by ${E(r.signed.by)}">${ic('check')}Signed</span>` : ''}<small class="sm-only">${RB.fmtDate(r.date)}</small></td><td class="hm" style="white-space:nowrap">${RB.fmtDate(r.date)}</td><td>${E(r.name)}<small>${E(r.pan || 'PAN not given')}</small></td><td class="hm">${E(r.modeName)}</td><td class="hm">${E(r.catName)}</td><td class="r amt">${inr(r.amount, 'short')}</td>`;

  /* ───────────── view: records (search, filters, export, reprint) ───────────── */
  function Records(root, opt) {
    const per = (opt && opt.per) || 12, q = { text: '', mode: '', cat: '', from: '', to: '', status: '', sig: '' };
    let page = 0;
    root.innerHTML = `<div class="tools">
      <label class="search">${ic('search')}<input type="search" name="text" placeholder="Search receipt no., donor name, PAN or date" aria-label="Search receipts"></label>
      <select name="mode" aria-label="Bank / mode"></select><select name="cat" aria-label="Nature"></select>
      <label class="dt">From <span class="datebox"><input type="date" name="from"><input name="fromText" readonly tabindex="-1" aria-hidden="true" placeholder="Any date"></span></label><label class="dt">To <span class="datebox"><input type="date" name="to"><input name="toText" readonly tabindex="-1" aria-hidden="true" placeholder="Any date"></span></label>
      <select name="status" aria-label="Status"><option value="">Any status</option><option value="issued">Issued</option><option value="cancelled">Cancelled</option></select>
      <select name="sig" aria-label="Digital signature"><option value="">Signed or not</option><option value="yes">Digitally signed</option><option value="no">Not signed</option></select>
      <button type="button" class="btn" data-a="xlsx">${ic('xls')}Export to Excel</button></div>
      <div class="sumline"></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Receipt no.</th><th class="hm">Date</th><th>Donor</th><th class="hm">Received in</th><th class="hm">Nature</th><th class="r">Amount</th><th class="r hm">Reprint</th></tr></thead><tbody></tbody></table></div><div class="pager"></div>`;
    const opts = (list, all) => `<option value="">${all}</option>` + list.map(x => `<option value="${E(x.code)}">${E(x.name)}${x.active === false ? ' (retired)' : ''}</option>`).join('');
    const update = () => {
      const sm = $('[name=mode]', root), sc = $('[name=cat]', root);
      $('[name=fromText]', root).value = RB.fmtDate(q.from); $('[name=toText]', root).value = RB.fmtDate(q.to);
      sm.innerHTML = opts(S.modes, 'All banks / modes'); sm.value = q.mode; sc.innerHTML = opts(S.cats, 'All natures'); sc.value = q.cat;
      const rows = RB.filter(S.rows, q), pages = Math.max(1, Math.ceil(rows.length / per)); page = Math.min(page, pages - 1);
      const filtered = Object.keys(q).some(k => q[k]), live = rows.filter(r => r.status !== 'cancelled');
      $('.sumline', root).innerHTML = `<span><b>${rows.length}</b> receipt${rows.length === 1 ? '' : 's'}${filtered ? ' match' : ' on record'}</span><span>Total <b>${inr(RB.sum(rows), 'short')}</b>${rows.length - live.length ? ` (${rows.length - live.length} cancelled, not counted)` : ''}</span>${filtered ? '<button type="button" data-a="clear">Clear filters</button>' : ''}`;
      $('tbody', root).innerHTML = rows.length ? rows.slice(page * per, page * per + per).map(r => rowHTML(r) + `<td class="hm"><div class="acts"><button type="button" class="icon" data-a="pdf" title="Download PDF" aria-label="Download PDF of ${E(r.no)}">${ic('dl')}</button><button type="button" class="icon" data-a="print" title="Print" aria-label="Print ${E(r.no)}">${ic('print')}</button></div></td></tr>`).join('') : '<tr><td colspan="7" class="empty">No receipt matches. Try the receipt number, a part of the name, the PAN, or a date like 30/12/2026.</td></tr>';
      $('.pager', root).innerHTML = rows.length > per ? `<span>${page * per + 1} to ${Math.min(rows.length, page * per + per)} of ${rows.length}</span><button type="button" class="btn sm" data-a="prev"${page ? '' : ' disabled'}>Previous</button><button type="button" class="btn sm" data-a="next"${page < pages - 1 ? '' : ' disabled'}>Next</button>` : '';
    };
    root.addEventListener('input', ev => { const n = ev.target.name; if (n in q) { q[n] = ev.target.value; page = 0; update(); } });
    root.addEventListener('click', ev => {
      const a = ev.target.closest('[data-a]'), tr = ev.target.closest('tr[data-id]'), r = tr && S.rows.find(x => x.id === +tr.dataset.id);
      if (a) {
        const k = a.dataset.a;
        if (k === 'xlsx') api.xlsx(q).then(() => toast('Excel file with ' + RB.filter(S.rows, q).length + ' receipts is downloading', 'ok')).catch(fail);
        else if (k === 'clear') { Object.keys(q).forEach(x => { q[x] = ''; }); $$('.tools input, .tools select', root).forEach(el => { el.value = ''; }); page = 0; update(); }
        else if (k === 'prev') { page--; update(); } else if (k === 'next') { page++; update(); }
        else if (k === 'pdf' && r) downloadPDF(r); else if (k === 'print' && r) printReceipt(r);
        return;
      }
      if (r) openReceipt(r.id);
    });
    update();
    return { root, update };
  }

  /* ───────────── one receipt: view, download, print, cancel ───────────── */
  function openReceipt(id) {
    const m = $('#modal'), close = () => { if (panel) panel.drop(); m.hidden = true; m.innerHTML = ''; D.removeEventListener('keydown', esc); }, esc = ev => { if (ev.key === 'Escape') close(); };
    let panel = null;
    const draw = () => {
      if (panel) { panel.drop(); panel = null; }
      const r = S.rows.find(x => x.id === id); if (!r) return close();
      m.innerHTML = `<div class="rc" role="dialog" aria-modal="true" aria-label="Receipt ${E(r.no)}"><button type="button" class="x" data-a="close" aria-label="Close">×</button>
        <div class="rc-sheet"><div class="sheet">${sheetSVG(r)}</div></div>
        <aside class="rc-side"><div><span class="badge ${r.status === 'cancelled' ? 'bad' : isSigned(r) || !useDsc() ? 'ok' : 'acc'}">${r.status === 'cancelled' ? 'Cancelled' : isSigned(r) ? 'Digitally signed' : useDsc() ? 'Not signed yet' : 'Issued'}</span><h3>${E(r.no)}</h3></div>
        <dl><dt>Donor</dt><dd>${E(r.name)}</dd><dt>Amount</dt><dd>${inr(r.amount, 'full')}</dd><dt>Date</dt><dd>${RB.fmtDate(r.date)}</dd><dt>Received in</dt><dd>${E(r.modeName)}</dd><dt>Nature</dt><dd>${E(r.catName)}</dd><dt>Entered by</dt><dd>${E(r.createdBy || '')}</dd><dt>Entered on</dt><dd>${RB.fmtStamp(r.createdAt)}</dd>${isSigned(r) ? `<dt>Signed by</dt><dd>${E(r.signed.by)}</dd><dt>Signed on</dt><dd>${RB.fmtSign(r.signed)}</dd><dt>Certificate by</dt><dd>${E(r.signed.issuer)}</dd>` : ''}${r.status === 'cancelled' ? `<dt>Cancelled</dt><dd>${E(r.cancelReason || '')}</dd>` : ''}</dl>
        ${!r.signed && r.status !== 'cancelled' && useDsc() && maySign() ? `<button type="button" class="btn pri" data-a="dsc">${ic('pen')}Sign with DSC</button><div class="sp" hidden></div>` : ''}<button type="button" class="btn${isSigned(r) || !useDsc() ? ' pri' : ''}" data-a="pdf">${ic('dl')}Download ${isSigned(r) ? 'signed ' : ''}PDF</button><button type="button" class="btn" data-a="print">${ic('print')}Print</button>
        ${isAdmin() && r.status !== 'cancelled' ? `<button type="button" class="btn danger" data-a="ask">Cancel receipt</button><form hidden><label class="f"><span class="lb">Reason for cancelling</span><input name="reason" maxlength="120" placeholder="e.g. entered twice"></label><button class="btn danger">Confirm: cancel ${E(r.no)}</button><p class="note">The number stays in the records and is never used again.</p></form>` : ''}</aside></div>`;
    };
    m.onclick = ev => {
      const a = ev.target.closest('[data-a]'), r = S.rows.find(x => x.id === id);
      if (ev.target === m || (a && a.dataset.a === 'close')) return close();
      if (!a) return;
      if (a.dataset.a === 'pdf') downloadPDF(r); if (a.dataset.a === 'print') printReceipt(r);
      if (a.dataset.a === 'dsc') { a.hidden = true; const sp = $('.sp', m); sp.hidden = false; panel = SignPanel(sp, { rows: () => [S.rows.find(x => x.id === id)].filter(x => x && !x.signed), done: () => draw() }); }
      if (a.dataset.a === 'ask') { a.hidden = true; $('input[name=reason]', m).closest('form').hidden = false; $('input[name=reason]', m).focus(); }
    };
    m.onsubmit = ev => {
      if (ev.target.dataset.f === 'pfx') return;
      ev.preventDefault(); const reason = $('input[name=reason]', m).value.trim();
      if (reason.length < 3) return toast('Please give a short reason', 'bad');
      api.cancel(id, reason).then(() => { draw(); changed(); toast('Receipt cancelled. Its number is kept.', 'ok'); }).catch(fail);
    };
    D.addEventListener('keydown', esc); draw(); m.hidden = false;
  }

  /* ───────────── view: settings ───────────── */
  const OF = [['name', 'Organisation name', 'full'], ['regLine', 'Registration line under the name', 'full'], ['address', 'Address', 'full', 2], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website'], ['pan', 'PAN of the organisation'],
    ['g80No', '80G approval no. (URN)'], ['g80Date', 'Approval date'], ['g80Valid', 'Validity', 'full'], ['declaration', '80G declaration printed on the receipt', 'full', 3], ['thanks', 'Thank-you line', 'full'], ['footer', 'Footer text', 'full', 2], ['signName', 'Signatory name'], ['signTitle', 'Designation']];
  const SW = ['#B8470B', '#8A1C2B', '#1F4E8C', '#1E6B4A', '#3D3A8C', '#2B2B2B'];
  const readImage = (file, max) => new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = D.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height); let src = c.toDataURL('image/png');
      if (src.length > 380000) { x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); src = c.toDataURL('image/jpeg', .88); }
      URL.revokeObjectURL(url); ok({ src, ar: c.width / c.height });
    };
    img.onerror = () => no(new Error('That file is not an image')); img.src = url;
  });
  function Settings(root) {
    let tab = 'org', o = null;
    const sample = () => S.rows.reduce((a, r) => r.status !== 'cancelled' && (!a || r.serial > a.serial) ? r : a, null) || Object.assign(RB.sample(S.today, 4)[0], { no: RB.receiptNo('AB', 'DN', S.next) });
    const mini = () => { const el = $('.mini .sheet', root); if (el) el.innerHTML = RB.svg(RB.scene(sample(), o, measure())); };
    const T = { org: 'Organisation & receipt', dsc: 'Digital signature', masters: 'Banks & categories', users: 'Users', backup: 'Backup & security' };
    const tOrg = () => `<div class="set"><form data-f="org"><h3>Organisation details</h3><div class="fg">${OF.map(f => `<label class="f ${f[2] || ''}"><span class="lb">${f[1]}</span>${f[3] ? `<textarea name="${f[0]}" rows="${f[3]}" maxlength="600">${E(o[f[0]] || '')}</textarea>` : `<input name="${f[0]}" maxlength="${f[0] === 'name' ? 80 : 200}" value="${E(o[f[0]] || '')}">`}</label>`).join('')}</div>
      <h3>${o.signMode === 'image' ? 'Logo, signature and colour' : 'Logo and colour'}</h3><div class="fg">
      <div class="f"><span class="lb">Logo</span><div class="upl">${o.logo ? `<img src="${o.logo}" alt="Current logo">` : ''}<label class="btn sm">Upload logo<input type="file" accept="image/png,image/jpeg" data-up="logo"></label></div></div>
      ${o.signMode === 'image' ? `<div class="f"><span class="lb">Signature of the authorised signatory</span><div class="upl">${o.sign ? `<img src="${o.sign}" alt="Current signature">` : ''}<label class="btn sm">Upload signature<input type="file" accept="image/png,image/jpeg" data-up="sign"></label></div></div>` : ''}
      <div class="f full"><span class="lb">Receipt colour</span><div class="swatches">${SW.map(c => `<button type="button" data-sw="${c}" class="${(o.accent || '').toUpperCase() === c ? 'on' : ''}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}<input type="color" name="accent" value="${E(o.accent || SW[0])}" aria-label="Custom colour"></div></div>
      <label class="check full"><input type="checkbox" name="cashNote"${o.cashNote !== false ? ' checked' : ''}><span>Print a note on cash receipts above ₹2,000 that they are not eligible for the 80G deduction</span></label></div>
      <div class="savebar"><button class="btn pri">Save changes</button><button type="button" class="btn" data-a="undo">Undo</button><span class="note">Receipts already issued are reprinted with the saved details.</span></div></form>
      <div class="mini"><h3>Receipt with these settings</h3><div class="sheet"></div></div></div>`;
    const tDsc = () => {
      const d = o.dsc, c = d.cert, s = picked(), k = s && s.chain[0], dscOn = o.signMode !== 'image', days = c && c.to ? Math.round((Date.parse(c.to) - Date.now()) / 864e5) : 0;
      return `<div class="two"><form data-f="dsc"><h3>Signature on the receipts</h3><div class="opts">
        <label class="opt"><input type="radio" name="signMode" value="dsc"${dscOn ? ' checked' : ''}><span><b>Digital signature (DSC)</b><small>A certificate-based signature inside the PDF, from your USB token or certificate file</small></span></label>
        <label class="opt"><input type="radio" name="signMode" value="image"${dscOn ? '' : ' checked'}><span><b>Printed signature image only</b><small>A picture of the signature, without a certificate. Upload it under Organisation & receipt</small></span></label></div>
        <div class="fg" style="margin-top:14px"><label class="f"><span class="lb">Reason written into the signature</span><input name="reason" maxlength="60" value="${E(d.reason)}"></label><label class="f"><span class="lb">Place</span><input name="location" maxlength="40" value="${E(d.location)}"></label>
        <label class="f"><span class="lb">Who may sign</span><select name="signers"><option value="admin"${d.signers === 'admin' ? ' selected' : ''}>Admins only</option><option value="all"${d.signers === 'all' ? ' selected' : ''}>Admins and operators</option></select></label><label class="f"><span class="lb">Sign receipts from serial no.</span><input name="from" inputmode="numeric" maxlength="7" value="${pad4(d.from)}"></label></div>
        <div class="savebar"><button class="btn pri">Save changes</button><button type="button" class="btn" data-a="undo">Undo</button></div></form>
        <div><div class="box"><h3>Registered certificate</h3>${c ? `<p class="reg"><b>${E(c.name)}</b><span>Issued by ${E(c.issuer)}</span><span>Serial ${E(serialText(c.serial))}</span>${c.to ? `<span>Valid until ${RB.fmtDate(c.to)}${days < 30 ? ', <b>renew it now</b>' : ` (${days} days)`}</span>` : ''}</p><button type="button" class="btn sm" data-a="unreg">Remove</button>`
        : `<p class="note" style="margin-bottom:12px">Register the DSC of your signatory, and no other certificate can sign a receipt. You also see here when it has to be renewed.</p><button type="button" class="btn sm" data-a="reg"${k || DSC.src === 'test' ? '' : ' disabled'}>Register ${k || DSC.src === 'test' ? 'the certificate of ' + E(k ? k.subject.CN : signName()) : 'a certificate: connect it under Digital signature first'}</button>`}</div>
        <div class="box"><h3>The USB token on this PC</h3><ol class="st"><li>Install the driver that came with your token. In Windows your certificate is then listed in the certificate store.</li><li>Start <b>start-dsc-helper.bat</b> on the PC where the token is plugged in. It listens on this PC only.</li><li>Press Connect on the signing screen, choose the certificate, type the PIN in the window of the token.</li></ol><p class="note">Accepted: certificates that lead to the CCA India root, so eMudhra, (n)Code, Capricorn, VSign, SafeScrypt, IDSign, PantaSign, XtraTrust and every other licensed CA.</p></div></div></div>`;
    };
    const tMasters = () => `<div class="two"><div><h3>Banks and payment modes</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Status</th><th></th></tr></thead><tbody style="cursor:default">${S.modes.map(m => `<tr><td class="no">${E(m.code)}</td><td>${E(m.name)}</td><td>${m.kind === 'cash' ? 'Cash' : m.kind === 'other' ? 'Other' : 'Bank'}</td><td><span class="badge ${m.active === false ? '' : 'ok'}">${m.active === false ? 'Retired' : 'In use'}</span></td><td class="r"><button type="button" class="btn sm" data-tg="mode" data-code="${E(m.code)}">${m.active === false ? 'Use again' : 'Retire'}</button></td></tr>`).join('')}</tbody></table></div>
      <form class="addrow" data-f="mode"><input name="code" class="up" maxlength="3" placeholder="Code" aria-label="Code"><input name="name" maxlength="40" placeholder="New bank or mode, e.g. HDFC Bank" aria-label="Name"><select name="kind" aria-label="Type"><option value="bank">Bank</option><option value="cash">Cash</option><option value="other">Other</option></select><button class="btn sm pri">Add</button></form>
      <p class="note" style="margin-top:10px">A code has 2 or 3 capital letters and becomes the first part of the receipt number. Codes cannot be deleted, only retired, so old receipts always stay readable.</p></div>
      <div><h3>Donation categories</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Code</th><th>Name</th><th>Status</th><th></th></tr></thead><tbody style="cursor:default">${S.cats.map(c => `<tr><td class="no">${E(c.code)}</td><td>${E(c.name)}</td><td><span class="badge ${c.active === false ? '' : 'ok'}">${c.active === false ? 'Retired' : 'In use'}</span></td><td class="r"><button type="button" class="btn sm" data-tg="cat" data-code="${E(c.code)}">${c.active === false ? 'Use again' : 'Retire'}</button></td></tr>`).join('')}</tbody></table></div>
      <form class="addrow c" data-f="cat"><input name="code" class="up" maxlength="3" placeholder="Code" aria-label="Code"><input name="name" maxlength="40" placeholder="New category, e.g. CSR Grant" aria-label="Name"><button class="btn sm pri">Add</button></form>
      <div class="box" style="margin-top:18px"><h3>Receipt series</h3><p class="note">The next receipt gets serial <b>${pad4(S.next)}</b>. To continue from your last paper receipt, move the series forward. It can never move back.</p>
      <form class="inline" data-f="serial" style="margin-top:10px"><input name="next" inputmode="numeric" maxlength="7" placeholder="e.g. ${pad4(S.next + 500)}" aria-label="Next serial"><button class="btn sm">Move forward</button></form></div></div></div>`;
    const tUsers = () => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody style="cursor:default">${S.users.map(u => `<tr><td>${E(u.name)}</td><td>${E(u.username)}</td><td>${u.role === 'admin' ? 'Admin: everything' : 'Operator: issue and view receipts'}</td><td><span class="badge ${u.active ? 'ok' : ''}">${u.active ? 'Active' : 'Deactivated'}</span></td><td class="r"><div class="acts"><button type="button" class="btn sm" data-u="pw" data-id="${u.id}">Reset password</button><button type="button" class="btn sm" data-u="tg" data-id="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button></div></td></tr>`).join('')}</tbody></table></div>
      <form class="addrow" data-f="user" style="grid-template-columns:1fr 1fr 150px 1fr auto;margin-top:14px"><input name="name" placeholder="Full name" maxlength="60" aria-label="Full name"><input name="username" placeholder="Username" maxlength="30" aria-label="Username"><select name="role" aria-label="Role"><option value="operator">Operator</option><option value="admin">Admin</option></select><input name="password" type="password" placeholder="Password, 8 or more characters" aria-label="Password" autocomplete="new-password"><button class="btn sm pri">Add user</button></form>
      <p class="note" style="margin-top:10px">Passwords are stored only as salted hashes. Sign-in is locked for 15 minutes after repeated wrong passwords.</p>`;
    const tBackup = () => `<div class="two"><div><div class="box"><h3>Backup and recovery</h3><p class="note" style="margin-bottom:12px">A backup is one file with every receipt, donor, setting and user. Restoring it brings everything back, and never lowers the receipt series.</p>
      <button type="button" class="btn pri" data-a="backup">${ic('dl')}Download backup</button><label class="btn">Restore from backup<input type="file" data-up="restore" style="display:none"></label></div>
      <div class="box"><h3>Automatic daily backups</h3>${DEMO ? '<p class="note">On the server a copy of the database is saved every day and the last 30 are kept. This list fills in once the application is installed.</p>' : S.backups.length ? `<ul class="log">${S.backups.slice(0, 8).map(b => `<li><span>${E(RB.fmtStamp(String(b.at).slice(0, 19)) || b.at)}</span><span>${E(b.name)}, ${Math.round(b.size / 1024)} KB</span></li>`).join('')}</ul>` : '<p class="note">The first automatic copy is made within a few hours.</p>'}</div></div>
      <div class="box"><h3>Activity log</h3><ul class="log">${S.audit.slice(0, 12).map(a => `<li><span>${E(RB.fmtStamp(String(a.at).slice(0, 19)))}</span><span><b>${E(a.action)}</b>${a.detail ? ': ' + E(a.detail) : ''} <span class="mut">(${E(a.user || '')})</span></span></li>`).join('') || '<li><span></span><span>Nothing yet</span></li>'}</ul></div></div>`;
    const draw = () => {
      if (!o) o = Object.assign({}, S.org, { dsc: Object.assign({}, S.org.dsc) });
      root.innerHTML = `<div class="tabs" role="tablist">${Object.keys(T).map(k => `<button type="button" role="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${T[k]}</button>`).join('')}</div>` + ({ org: tOrg, dsc: tDsc, masters: tMasters, users: tUsers, backup: tBackup })[tab]();
      mini();
    };
    const run = (p, msg, redraw) => p.then(() => { if (redraw !== false) { o = null; draw(); } changed(); if (msg) toast(msg, 'ok'); }).catch(fail);
    root.addEventListener('click', ev => {
      const t = ev.target.closest('[data-tab]'), sw = ev.target.closest('[data-sw]'), tg = ev.target.closest('[data-tg]'), u = ev.target.closest('[data-u]'), a = ev.target.closest('[data-a]');
      if (t) { tab = t.dataset.tab; draw(); }
      if (sw) { o.accent = sw.dataset.sw; $('[name=accent]', root).value = o.accent; $$('[data-sw]', root).forEach(b => b.classList.toggle('on', b === sw)); mini(); }
      if (tg) { const list = tg.dataset.tg === 'mode' ? S.modes : S.cats, x = list.find(k => k.code === tg.dataset.code), nx = Object.assign({}, x, { active: x.active === false }); run(tg.dataset.tg === 'mode' ? api.saveMode(nx) : api.saveCat(nx), `${x.name} ${nx.active ? 'is in use again' : 'retired'}`); }
      if (u) {
        const x = S.users.find(k => String(k.id) === u.dataset.id);
        if (u.dataset.u === 'tg') run(api.saveUser(Object.assign({}, x, { active: !x.active })), `${x.name} ${x.active ? 'deactivated' : 'activated'}`);
        else { const p = prompt(`New password for ${x.name} (8 or more characters)`); if (p != null) { if (p.length < 8) toast('Use 8 or more characters', 'bad'); else run(api.saveUser(Object.assign({}, x, { password: p })), 'Password changed'); } }
      }
      if (a && a.dataset.a === 'undo') { o = null; draw(); }
      if (a && a.dataset.a === 'unreg') { o.dsc = Object.assign({}, o.dsc, { cert: null }); run(api.saveOrg(o), 'The registered certificate is removed'); }
      if (a && a.dataset.a === 'reg') getSigner().then(s => { const c = s.chain[0]; o.dsc = Object.assign({}, o.dsc, { cert: { name: c.subject.CN, issuer: c.issuer.CN, serial: c.serial, to: RB.iso(c.to) } }); run(api.saveOrg(o), `Only the certificate of ${c.subject.CN} can sign from now on`); }).catch(fail);
      if (a && a.dataset.a === 'backup') run(api.backup(), 'Backup file is downloading', false);
    });
    root.addEventListener('input', ev => { const n = ev.target.name, fm = ev.target.closest('[data-f=org]'); if (!fm || !n) return; o[n] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value; if (n === 'accent') $$('[data-sw]', root).forEach(b => b.classList.remove('on')); mini(); });
    root.addEventListener('change', ev => {
      const up = ev.target.dataset && ev.target.dataset.up, file = ev.target.files && ev.target.files[0]; if (!up || !file) return;
      if (up === 'restore') { if (confirm('Replace the current data with this backup?')) api.restore(file).then(() => { if (DEMO) { o = null; draw(); changed(); toast('Backup restored', 'ok'); } else location.reload(); }).catch(fail); ev.target.value = ''; return; }
      readImage(file, up === 'logo' ? 520 : 640).then(im => { o[up] = im.src; o[up + 'AR'] = im.ar; draw(); toast('Image added. Press Save changes to keep it.'); }).catch(fail);
    });
    root.addEventListener('submit', ev => {
      ev.preventDefault(); const fm = ev.target, k = fm.dataset.f, v = n => (fm.elements[n] ? fm.elements[n].value.trim() : '');
      if (k === 'org') { if (!o.name || !o.name.trim()) return toast('The organisation name is needed', 'bad'); run(api.saveOrg(o), 'Saved. Every receipt now uses these details.'); }
      if (k === 'dsc') { const from = parseInt(v('from'), 10); if (!(from > 0)) return toast('Enter the first serial number to sign', 'bad'); o.signMode = $('[name=signMode]:checked', fm).value; o.dsc = Object.assign({}, o.dsc, { reason: v('reason'), location: v('location'), signers: v('signers'), from }); run(api.saveOrg(o), 'Saved'); }
      if (k === 'mode' || k === 'cat') {
        const code = v('code').toUpperCase(), list = k === 'mode' ? S.modes : S.cats;
        if (!RB.validCode(code)) return toast('The code needs 2 or 3 capital letters', 'bad');
        if (list.some(x => x.code === code)) return toast(`Code ${code} is already in use`, 'bad');
        if (!v('name')) return toast('Please enter a name', 'bad');
        run(k === 'mode' ? api.saveMode({ code, name: v('name'), kind: v('kind'), active: true }) : api.saveCat({ code, name: v('name'), active: true }), `${v('name')} added. It is now a choice in the receipt form.`);
      }
      if (k === 'serial') { const n = parseInt(v('next'), 10); if (!(n > S.next)) return toast('Enter a number above ' + pad4(S.next), 'bad'); if (confirm(`Move the series forward? The next receipt will be ${pad4(n)}.`)) run(api.setNext(n), 'The next receipt will be ' + pad4(n)); }
      if (k === 'user') { if (!v('name') || !/^[a-z0-9._-]{3,30}$/.test(v('username').toLowerCase())) return toast('Enter a name and a username of 3 or more letters', 'bad'); if (fm.elements.password.value.length < 8) return toast('The password needs 8 or more characters', 'bad'); run(api.saveUser({ name: v('name'), username: v('username').toLowerCase(), role: v('role'), active: true, password: fm.elements.password.value }), 'User added'); }
    });
    draw();
    return { root, update() { if (!root.contains(D.activeElement) || tab !== 'org') { if (tab !== 'org') draw(); else mini(); } } };
  }

  /* ───────────── app shell, sign-in, routes ───────────── */
  const VIEWS = { dashboard: ['Dashboard', Dashboard, 'dash'], new: ['New receipt', NewReceipt, 'plus'], sign: ['Digital signature', SignView, 'pen'], records: ['Records', Records, 'list'], settings: ['Settings', Settings, 'gear'] };
  let cur = null, curName = '';
  function shell() {
    $('#side-name').textContent = S.org.name || 'Donation Receipt Book'; $('#side-logo').src = S.org.logo || 'assets/favicon.svg';
    const n = RB.toSign(S.rows, S.org).length; $('#side-nav').innerHTML = Object.keys(VIEWS).filter(k => (k !== 'settings' || isAdmin()) && (k !== 'sign' || (useDsc() && maySign()))).map(k => `<button type="button" data-go="${k}" class="${k === curName ? 'on' : ''}">${ic(VIEWS[k][2])}<span>${VIEWS[k][0]}</span>${k === 'sign' && n ? `<em>${n}</em>` : ''}</button>`).join('');
    $('#who-name').textContent = S.user ? S.user.name : ''; $('#who-role').textContent = S.user ? (S.user.role === 'admin' ? 'Admin' : 'Operator') : '';
    $('#signout').innerHTML = ic('out') + '<span>Sign out</span>'; $('#quick-new').innerHTML = ic('plus') + 'New receipt'; $('#quick-new').hidden = curName === 'new';
    $('#demo-bar').hidden = !DEMO;
  }
  function route() {
    const hash = location.hash, inApp = !DEMO || hash.startsWith('#/'), signed = api.signed();
    $('#tour').hidden = inApp; $('#login').hidden = !(inApp && !signed); $('#app').hidden = !(inApp && signed);
    if (!inApp || !signed) {
      if (cur) { subs.delete(cur.update); if (cur.drop) cur.drop(); cur = null; curName = ''; }
      if (inApp) { const f = $('#login form'); $('#login-org').textContent = S.org.name || 'Donation Receipt Book'; if (DEMO) { f.username.value = 'admin'; f.password.value = 'demo1234'; $('#login-note').innerHTML = 'Demo sign-in: <b>admin</b> / <b>demo1234</b> (or <b>frontdesk</b> for an operator). <a href="#receipt">Back to the tour</a>'; } }
      return;
    }
    let name = hash.replace('#/', '') || 'dashboard'; if (!VIEWS[name] || (name === 'settings' && !isAdmin()) || (name === 'sign' && !(useDsc() && maySign()))) name = 'dashboard';
    if (name !== curName) {
      if (cur) { subs.delete(cur.update); if (cur.drop) cur.drop(); }
      // a fresh element per view, so the listeners of the previous view go away with it
      curName = name; const v = $('#view'); v.innerHTML = '<div></div>'; $('#view-title').textContent = VIEWS[name][0];
      cur = VIEWS[name][1](v.firstChild, { per: 14 }); subs.add(cur.update); window.scrollTo(0, 0);
    }
    shell();
  }
  function wire() {
    window.addEventListener('hashchange', route);
    $('#side-nav').addEventListener('click', ev => { const b = ev.target.closest('[data-go]'); if (b) location.hash = '#/' + b.dataset.go; });
    $('#quick-new').addEventListener('click', () => { location.hash = '#/new'; });
    $('#signout').addEventListener('click', () => api.logout().then(() => { if (DEMO) location.hash = '#receipt'; route(); }).catch(fail));
    $('#login form').addEventListener('submit', ev => {
      ev.preventDefault(); const f = ev.target; $('.er0', f).textContent = '';
      api.login(f.username.value, f.password.value).then(() => { f.password.value = ''; if (!location.hash.startsWith('#/')) location.hash = '#/dashboard'; route(); changed(); }).catch(e => { $('.er0', f).textContent = e.message; });
    });
    subs.add(() => { if (!$('#app').hidden) shell(); });
  }

  /* ───────────── the tour (demo only): live sections, gentle motion ───────────── */
  function tour() {
    const hero = NewReceipt($('#hero-mount'), { intro: $('#hero-intro'), sample: { name: 'Anil Kumar Patidar', amount: '2,51,000', address: '45, Scheme No. 78, Vijay Nagar, Indore – 452010', pan: 'ABCPP1234K', mobile: '9000012345', email: 'anil.patidar@example.com', ref: 'UPI 436125907718', mode: 'AB', cat: 'DN' } });
    hero.update(); subs.add(hero.update);
    $$('[data-mount]').forEach(el => { const v = VIEWS[el.dataset.mount][1](el, { per: 8 }); subs.add(v.update); });
    const live = () => {
      const first = [...S.rows].sort((a, b) => a.serial - b.serial).slice(0, 4);
      $('#series').innerHTML = first.map(r => `<div class="chip"><div class="n">${E(r.mode)}-${E(r.cat)}-<span>${pad4(r.serial)}</span></div><p><b>${E(r.modeName)}</b>${E(r.catName)}</p></div>`).join('') + `<div class="chip next"><div class="n">Next: <span>${pad4(S.next)}</span></div><p><b>Whatever comes in</b>the same series continues</p></div>`;
      $('#codes tbody').innerHTML = S.modes.concat(S.cats).filter(x => x.active !== false).map(x => `<tr><td>${E(x.code)}</td><td>${E(x.name)}</td></tr>`).join('');
    };
    live(); subs.add(live);
    $('#reset').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ } Files.clear().then(() => { location.hash = ''; location.reload(); }); });
    const top = $('.top'), links = $$('.top nav a'); addEventListener('scroll', () => top.classList.toggle('stuck', scrollY > 8), { passive: true });
    if ('IntersectionObserver' in window) { const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-45% 0px -50% 0px' }); $$('main section[id]').forEach(s => io.observe(s)); }
    $$('.top nav a, .brand').forEach(a => a.addEventListener('click', ev => { const t = $(a.getAttribute('href')); if (t) { ev.preventDefault(); t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // the prefix follows the choice, the serial stays: shown once, stops as soon as the visitor touches the form
    if (!/still/.test(location.search)) {
      const steps = [['mode', 'IB'], ['cat', 'CP'], ['mode', 'AB'], ['cat', 'DN']]; let i = 0, stop = false;
      ['pointerdown', 'keydown', 'focusin'].forEach(e => hero.root.addEventListener(e, () => { stop = true; }, { once: true }));
      const tick = () => { if (stop || i >= steps.length || !$('#app').hidden) return; const s = steps[i++]; if ((s[0] === 'mode' ? S.modes : S.cats).some(x => x.code === s[1] && x.active !== false)) hero.set(s[0], s[1]); setTimeout(tick, 1000); };
      setTimeout(tick, 1600);
    }
    // scroll reveals with GSAP + ScrollTrigger; without them everything is simply visible
    const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/', load = src => new Promise((ok, no) => { const s = D.createElement('script'); s.src = CDN + src; s.onload = ok; s.onerror = no; D.head.append(s); });
    load('gsap.min.js').then(() => load('ScrollTrigger.min.js')).then(() => {
      const g = window.gsap; g.registerPlugin(window.ScrollTrigger);
      $$('.rv').forEach(el => { if (el.getBoundingClientRect().top < innerHeight * .95) return; g.from(el, { autoAlpha: 0, y: 24, duration: .7, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 92%', once: true } }); });
      const chips = $$('#series .chip'); if (chips.length && chips[0].getBoundingClientRect().top > innerHeight * .95) g.from(chips, { autoAlpha: 0, y: 20, scale: .96, duration: .5, stagger: .09, ease: 'back.out(1.5)', scrollTrigger: { trigger: '#series', start: 'top 90%', once: true } });
    }).catch(() => { /* offline: no motion, nothing hidden */ });
  }

  /* ───────────── start ───────────── */
  async function start() {
    wire();
    await loadFonts();
    try {
      if (DEMO) { Demo.init(); tour(); }
      else { await Http.session(); if (S.user) await Http.load(); }
    } catch (e) { console.error(e); fail(e); }
    route();
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start); else start();
})();
