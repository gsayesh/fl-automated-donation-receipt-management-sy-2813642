/* Donation Receipt Book: digital signatures (DSC) on the PDF receipts.
   The same file runs in the browser and on the server. It
   1. adds a signature field to a finished PDF as an incremental update (no byte before it changes),
   2. builds the PKCS#7 / CMS signature around an RSA signature that is made elsewhere: by the USB token, a .pfx file or a test key,
   3. checks a signed PDF: unchanged or not, who signed it, and whether the certificate leads to the CCA India root,
   4. makes a throw-away test certificate, so that the demo can sign for real without a token.
   It never stores a private key and never sees the PIN of a token. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RBSign = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const S = {}, subtle = globalThis.crypto && globalThis.crypto.subtle;
  // node-forge is only needed for .pfx files, and for hashing on pages opened over plain http. The page sets this to a lazy loader.
  S.loadForge = () => Promise.reject(new Error('This needs the forge library'));

  /* ───────────── bytes ───────────── */
  const lat = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
  const bin = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
  const cat = (...p) => { const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let o = 0; p.forEach(x => { out.set(x, o); o += x.length; }); return out; };
  const hex = b => { let s = ''; for (const v of b) s += (v < 16 ? '0' : '') + v.toString(16); return s; };
  const unhex = s => { const b = new Uint8Array(s.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16); return b; };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const order = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
  S.b64 = b => btoa(bin(b));
  S.unb64 = s => lat(atob(String(s).replace(/\s+/g, '')));
  S.hex = hex;

  /* ───────────── hashing and RSA checks ───────────── */
  const forgeMd = async (alg, data) => { const f = await S.loadForge(), md = f.md[alg.replace('-', '').toLowerCase()].create(); md.update(bin(data)); return md; };
  S.sha = async (data, alg) => subtle ? new Uint8Array(await subtle.digest(alg || 'SHA-256', data)) : lat((await forgeMd(alg || 'SHA-256', data)).digest().getBytes());
  async function rsaOk(spki, data, sig, alg) {
    try {
      if (subtle) return await subtle.verify('RSASSA-PKCS1-v1_5', await subtle.importKey('spki', spki, { name: 'RSASSA-PKCS1-v1_5', hash: alg }, false, ['verify']), sig, data);
      const f = await S.loadForge(); return f.pki.publicKeyFromAsn1(f.asn1.fromDer(bin(spki))).verify((await forgeMd(alg, data)).digest().getBytes(), bin(sig));
    } catch (e) { return false; }
  }

  /* ───────────── DER: writing and reading ───────────── */
  const size = n => n < 128 ? [n] : n < 256 ? [129, n] : n < 65536 ? [130, n >> 8, n & 255] : [131, n >> 16, n >> 8 & 255, n & 255];
  const tlv = (tag, ...p) => { const b = cat(...p); return cat([tag], size(b.length), b); };
  const seq = (...p) => tlv(0x30, ...p), set = (...p) => tlv(0x31, ...p), NUL = [5, 0];
  const oid = s => {
    const a = s.split('.').map(Number), out = [a[0] * 40 + a[1]];
    a.slice(2).forEach(v => { const t = [v % 128]; while ((v = Math.floor(v / 128))) t.unshift(v % 128 + 128); out.push(...t); });
    return tlv(6, out);
  };
  const readOid = b => { const out = [Math.min(2, Math.floor(b[0] / 40))]; out.push(b[0] - out[0] * 40); let v = 0; for (let i = 1; i < b.length; i++) { v = v * 128 + (b[i] & 127); if (b[i] < 128) { out.push(v); v = 0; } } return out.join('.'); };
  function node(b, o) {
    o = o || 0; let p = o + 1, n = b[p++];
    if (n > 127) { let k = n & 127; if (!k || k > 4) throw new Error('Unreadable signature data'); n = 0; while (k--) n = n * 256 + b[p++]; }
    if (!(p + n <= b.length)) throw new Error('Unreadable signature data');
    return { b, tag: b[o], from: p, end: p + n, raw: b.subarray(o, p + n), val: b.subarray(p, p + n) };
  }
  const kids = n => { const out = []; for (let o = n.from; o < n.end;) { const k = node(n.b, o); out.push(k); o = k.end; } return out; };
  const two = n => String(n).padStart(2, '0');
  const utc = d => tlv(23, lat(two(d.getUTCFullYear() % 100) + two(d.getUTCMonth() + 1) + two(d.getUTCDate()) + two(d.getUTCHours()) + two(d.getUTCMinutes()) + two(d.getUTCSeconds()) + 'Z'));
  const time = n => { const s = bin(n.val), y = n.tag === 23 ? (+s.slice(0, 2) < 50 ? '20' : '19') + s.slice(0, 2) : s.slice(0, 4), r = n.tag === 23 ? s.slice(2) : s.slice(4); return new Date(Date.UTC(+y, +r.slice(0, 2) - 1, +r.slice(2, 4), +r.slice(4, 6), +r.slice(6, 8), +r.slice(8, 10) || 0)); };

  /* ───────────── certificates ───────────── */
  const DN = { '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C', '2.5.4.8': 'ST', '2.5.4.7': 'L', '2.5.4.12': 'T' };
  const HASH = { '1.2.840.113549.1.1.5': 'SHA-1', '1.2.840.113549.1.1.11': 'SHA-256', '1.2.840.113549.1.1.12': 'SHA-384', '1.2.840.113549.1.1.13': 'SHA-512', '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' };
  const words = n => n.tag === 30 ? [...Array(n.val.length >> 1)].map((_, i) => String.fromCharCode(n.val[i * 2] << 8 | n.val[i * 2 + 1])).join('') : n.tag === 12 ? new TextDecoder().decode(n.val) : bin(n.val);
  const nameOf = n => { const o = {}; kids(n).forEach(r => kids(r).forEach(a => { const p = kids(a), k = DN[readOid(p[0].val)]; if (k && !o[k]) o[k] = words(p[1]); })); return o; };
  S.cert = function (der) {
    if (typeof der === 'string') der = S.unb64(der);
    const top = node(der), [tbs, alg, sig] = kids(top), f = kids(tbs), i = f[0].tag === 0xA0 ? 1 : 0, key = kids(f[i + 5]), val = kids(f[i + 3]);
    const c = {
      der: top.raw, tbs: tbs.raw, hash: HASH[readOid(kids(alg)[0].val)], sig: sig.val.subarray(1), serialRaw: f[i].raw, serial: hex(f[i].val).replace(/^00/, '').toUpperCase(),
      issuerRaw: f[i + 2].raw, issuer: nameOf(f[i + 2]), subjectRaw: f[i + 4].raw, subject: nameOf(f[i + 4]), spki: f[i + 5].raw, from: time(val[0]), to: time(val[1]),
      rsa: readOid(kids(key[0])[0].val) === '1.2.840.113549.1.1.1', bits: 0, isCA: false, usage: 255
    };
    if (c.rsa) c.bits = kids(node(key[1].val.subarray(1)))[0].val.filter((v, k) => k || v).length * 8;
    const ext = f.slice(i + 6).find(x => x.tag === 0xA3);
    if (ext) kids(kids(ext)[0]).forEach(e => {
      const p = kids(e), id = readOid(p[0].val);
      if (id === '2.5.29.19') { const b = kids(node(p[p.length - 1].val)); c.isCA = !!b[0] && b[0].tag === 1 && b[0].val[0] !== 0; }
      if (id === '2.5.29.15') c.usage = node(p[p.length - 1].val).val[1] || 0;   // 0x80 digital signature, 0x40 non-repudiation
    });
    c.canSign = c.rsa && !c.isCA && (c.usage & 0xC0) > 0;
    return c;
  };
  // trust = { root, cas }: the CCA India root and the licensed CAs under it, see assets/trust.js
  S.openTrust = t => ({ root: [].concat(t.root).map(S.cert), cas: t.cas.map(S.cert) });
  // Follows the issuers of certs[0] upwards and checks every signature on the way. india = ends at the CCA India root.
  S.chain = async function (certs, trust) {
    const t = trust || { root: [], cas: [] }, pool = certs.slice(1).concat(t.cas, t.root), out = [certs[0]];
    while (out.length < 8) {
      const c = out[out.length - 1]; let up = null;
      if (same(c.issuerRaw, c.subjectRaw)) break;
      for (const p of pool) if (p.isCA && same(p.subjectRaw, c.issuerRaw) && await rsaOk(p.spki, c.tbs, c.sig, c.hash)) { up = p; break; }
      if (!up) break;
      out.push(up);
    }
    const top = out[out.length - 1], india = out.length > 1 && t.root.some(r => same(r.der, top.der));
    return { chain: out, india, ca: india ? out[out.length - 2].subject.CN : '' };
  };
  // Why a certificate may not sign now, or '' when it may
  S.refuse = (c, now) => !c.rsa ? 'This certificate does not use an RSA key' : !c.canSign ? 'This certificate is not meant for signing (it may be the encryption certificate of the token)'
    : now < c.from ? 'This certificate is not valid yet' : now > c.to ? 'This certificate has expired' : '';

  /* ───────────── PDF: signature field and signature as an incremental update ───────────── */
  const ROOM = 16384;   // bytes kept free for the signature with its certificate chain
  const txt = s => /^[\x20-\x7E]*$/.test(s) ? '(' + s.replace(/[\\()]/g, '\\$&') + ')' : '<FEFF' + [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('') + '>';
  const zone = d => { const m = -d.getTimezoneOffset(), a = Math.abs(m); return (m < 0 ? '-' : '+') + two(Math.floor(a / 60)) + "'" + two(a % 60) + "'"; };
  const pdfDate = d => `D:${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}${zone(d)}`;
  // o.box = { x, y, w, h } in millimetres from the top left of the A4 page. Without o.sig the field stays empty, ready for Adobe Reader.
  S.prepare = function (pdf, o) {
    const s = bin(pdf), xref = parseInt(s.slice(s.lastIndexOf('startxref') + 9), 10), rows = s.slice(xref).split('\n'), at = {};
    if (rows[0].trim() !== 'xref') throw new Error('This PDF was not made by the receipt book');
    let k = 1; for (let h; (h = /^(\d+) (\d+)\s*$/.exec(rows[k])); k += +h[2] + 1) for (let i = 0; i < +h[2]; i++) if (rows[k + 1 + i].includes(' n')) at[+h[1] + i] = parseInt(rows[k + 1 + i], 10);
    const tail = s.slice(s.lastIndexOf('trailer')), n0 = +/\/Size (\d+)/.exec(tail)[1], root = +/\/Root (\d+)/.exec(tail)[1], info = /\/Info \d+ \d+ R/.exec(tail), id = /\/ID\s*\[[^\]]*\]/.exec(tail);
    const body = n => s.slice(s.indexOf('<<', at[n]), s.indexOf('endobj', at[n])).trim().replace(/>>$/, '');
    const page = +Object.keys(at).find(n => /\/Type \/Page\b/.test(body(n).slice(0, 200))), K = 72 / 25.4, b = o.box, r2 = v => Math.round(v * 100) / 100;
    const W = n0, V = n0 + 1, A = n0 + 2, put = {}, out = [pdf, lat('\n')]; let pos = pdf.length + 1, hole = 0, range = 0;
    const add = (n, t) => { put[n] = pos; t = `${n} 0 obj\n${t}\nendobj\n`; if (n === V) { hole = pos + t.indexOf('/Contents <') + 10; range = pos + t.indexOf('/ByteRange [') + 11; } out.push(lat(t)); pos += t.length; };
    add(page, body(page) + `/Annots [${W} 0 R]\n>>`);
    add(root, body(root) + `/Version /1.7\n/AcroForm << /Fields [${W} 0 R] /SigFlags ${o.sig ? 3 : 1} >>\n>>`);
    add(W, `<< /Type /Annot /Subtype /Widget /FT /Sig /T (DigitalSignature) /TU (Digital signature of the authorised signatory) /F ${o.sig ? 132 : 4} /P ${page} 0 R /Rect [${[b.x * K, (297 - b.y - b.h) * K, (b.x + b.w) * K, (297 - b.y) * K].map(r2).join(' ')}]${o.sig ? ` /V ${V} 0 R /AP << /N ${A} 0 R >>` : ''} >>`);
    if (o.sig) {
      const g = o.sig, blank = ' '.repeat(40);
      add(V, `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [${blank}] /Contents <${'0'.repeat(ROOM * 2)}> /M (${pdfDate(g.at)}) /Name ${txt(g.name)} /Reason ${txt(g.reason || '')} /Location ${txt(g.location || '')} /Prop_Build << /App << /Name /Donation#20Receipt#20Book >> >> >>`);
      add(A, `<< /Type /XObject /Subtype /Form /BBox [0 0 ${r2(b.w * K)} ${r2(b.h * K)}] /Resources << >> /Length 0 >>\nstream\n\nendstream`);
    }
    let x = 'xref\n'; const nums = Object.keys(put).map(Number).sort((p, q) => p - q);
    for (let i = 0; i < nums.length;) { let j = i; while (nums[j + 1] === nums[j] + 1) j++; x += `${nums[i]} ${j - i + 1}\n`; for (; i <= j; i++) x += String(put[nums[i]]).padStart(10, '0') + ' 00000 n \n'; }
    out.push(lat(x + `trailer\n<< /Size ${o.sig ? n0 + 3 : n0 + 1} /Root ${root} 0 R${info ? ' ' + info[0] : ''}${id ? ' ' + id[0] : ''} /Prev ${xref} >>\nstartxref\n${pos}\n%%EOF\n`));
    const full = cat(...out);
    if (!o.sig) return { pdf: full };
    const end = hole + ROOM * 2 + 2, br = [0, hole, end, full.length - end];
    full.set(lat(`[${br.join(' ')}]`.padEnd(42)), range);
    return { pdf: full, range: br };
  };
  const covered = (pdf, r) => cat(pdf.subarray(r[0], r[0] + r[1]), pdf.subarray(r[2], r[2] + r[3]));
  // The signed attributes: what the token really signs (hash of the document, time, hash of the certificate)
  S.toSign = async function (job, cert, at) {
    const attr = (id, v) => seq(oid(id), set(v));
    return set(...[
      attr('1.2.840.113549.1.9.3', oid('1.2.840.113549.1.7.1')), attr('1.2.840.113549.1.9.4', tlv(4, await S.sha(covered(job.pdf, job.range)))),
      attr('1.2.840.113549.1.9.5', utc(at)), attr('1.2.840.113549.1.9.16.2.47', seq(seq(seq(tlv(4, await S.sha(cert.der))))))
    ].sort(order));
  };
  S.finish = function (job, attrs, signature, chain) {
    const c = chain[0], sha256 = seq(oid('2.16.840.1.101.3.4.2.1'), NUL), signed = cat(attrs); signed[0] = 0xA0;
    const who = seq(tlv(2, [1]), seq(c.issuerRaw, c.serialRaw), sha256, signed, seq(oid('1.2.840.113549.1.1.1'), NUL), tlv(4, signature));
    const cms = seq(oid('1.2.840.113549.1.7.2'), tlv(0xA0, seq(tlv(2, [1]), set(sha256), seq(oid('1.2.840.113549.1.7.1')), tlv(0xA0, ...chain.map(x => x.der).sort(order)), set(who))));
    if (cms.length > ROOM) throw new Error('The certificate chain is too large');
    const pdf = cat(job.pdf); pdf.set(lat(hex(cms)), job.range[1] + 1);
    return pdf;
  };

  /* ───────────── checking a signed PDF ───────────── */
  S.verify = async function (pdf, trust) {
    const s = bin(pdf), re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g, all = []; let m;
    while ((m = re.exec(s))) all.push(m.slice(1, 5).map(Number));
    if (!all.length) return { signed: false, pdf: s.slice(0, 1024).includes('%PDF') };
    const r = all[all.length - 1], hole = s.slice(r[1], r[2]), v = { signed: true, count: all.length, whole: r[0] === 0 && r[2] + r[3] === pdf.length && /^<[0-9a-f\s]+>$/i.test(hole) };
    try {
      const data = kids(kids(node(unhex(hole.replace(/[^0-9a-f]/gi, ''))))[1])[0], f = kids(data), certs = kids(f.find(x => x.tag === 0xA0)).filter(x => x.tag === 0x30).map(x => S.cert(x.raw));
      const p = kids(kids(f[f.length - 1])[0]), sid = kids(p[1]), alg = HASH[readOid(kids(p[2])[0].val)], attrs = p.find((x, i) => i > 2 && x.tag === 0xA0), i = p.indexOf(attrs);
      const get = id => { const a = kids(attrs).map(kids).find(a => readOid(a[0].val) === id); return a && kids(a[1])[0]; }, t = get('1.2.840.113549.1.9.5');
      const c = certs.find(x => same(x.issuerRaw, sid[0].raw) && same(x.serialRaw, sid[1].raw)), der = cat(attrs.raw); der[0] = 0x31;
      v.intact = same(await S.sha(covered(pdf, r), alg), get('1.2.840.113549.1.9.4').val);
      v.genuine = await rsaOk(c.spki, der, p[i + 2].val, alg);
      v.cert = c; v.alg = alg; v.at = t ? time(t) : null;
      if (!v.at) {   // Adobe and others write the time only into the signature dictionary: /M (D:20270101154426+05'30')
        const d = /\/M\s*\(D:(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:Z|([+-])(\d\d)'?(\d\d)?)?/.exec((s.slice(s.lastIndexOf(' obj', r[1]), r[1]) + s.slice(r[2], s.indexOf('endobj', r[2]))).replace(/\\(\d{3})/g, (x, o) => String.fromCharCode(parseInt(o, 8))));
        if (d) v.at = new Date(Date.UTC(+d[1], d[2] - 1, +d[3], +d[4], +d[5], +d[6]) - (d[7] === '-' ? -1 : 1) * ((+d[8] || 0) * 60 + (+d[9] || 0)) * 6e4);
      }
      Object.assign(v, await S.chain([c].concat(certs.filter(x => x !== c)), trust));
      v.inTime = !v.at || (v.at >= c.from && v.at <= c.to);
    } catch (e) { v.intact = v.genuine = false; v.error = 'The signature in this file cannot be read'; }
    v.ok = !!(v.whole && v.intact && v.genuine && v.inTime);
    return v;
  };

  /* ───────────── signers: { kind, chain, sign(list of attributes) → list of signatures } ───────────── */
  const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  // A test certificate under a test CA, made on the spot. The signature is real, the identity is not.
  S.testSigner = async function (name, org) {
    if (!subtle) throw new Error('The test certificate needs a page opened over https');
    const [ca, me] = await Promise.all([0, 1].map(() => subtle.generateKey(RSA, true, ['sign', 'verify']))), now = new Date(), from = new Date(now - 36e5), to = new Date(now); to.setFullYear(to.getFullYear() + 1);
    const dn = o => seq(...Object.keys(o).map(k => set(seq(oid(Object.keys(DN).find(x => DN[x] === k)), tlv(k === 'C' ? 19 : 12, new TextEncoder().encode(o[k])))))), alg = seq(oid('1.2.840.113549.1.1.11'), NUL);
    const CA = dn({ C: 'IN', O: 'Test only', CN: 'Demo CA (test only)' }), ext = (id, critical, v) => seq(oid(id), ...(critical ? [[1, 1, 255]] : []), tlv(4, v));
    const spki = async k => new Uint8Array(await subtle.exportKey('spki', k.publicKey)), kid = async k => (await S.sha(await spki(k), 'SHA-256')).subarray(0, 20), caId = await kid(ca);
    const issue = async (subject, k, isCA) => {
      const serial = globalThis.crypto.getRandomValues(new Uint8Array(12)); serial[0] = 0x40 | serial[0] & 63;
      const tbs = seq(tlv(0xA0, tlv(2, [2])), tlv(2, serial), alg, CA, seq(utc(from), utc(to)), subject, await spki(k), tlv(0xA3, seq(
        ext('2.5.29.19', true, isCA ? seq([1, 1, 255]) : seq()), ext('2.5.29.15', true, isCA ? [3, 2, 1, 6] : [3, 2, 6, 192]), ext('2.5.29.14', false, tlv(4, await kid(k))), ext('2.5.29.35', false, seq(tlv(0x80, caId))))));
      return seq(tbs, alg, tlv(3, [0], new Uint8Array(await subtle.sign(RSA.name, ca.privateKey, tbs))));
    };
    return {
      kind: 'test', chain: [S.cert(await issue(dn({ C: 'IN', O: org, CN: name }), me, false)), S.cert(await issue(CA, ca, true))],
      sign: list => Promise.all(list.map(async a => new Uint8Array(await subtle.sign(RSA.name, me.privateKey, a))))
    };
  };
  // A certificate file (.pfx / .p12). Opened in this browser only; neither the file nor the password is sent anywhere.
  S.openPfx = async function (bytes, password) {
    const f = await S.loadForge(); let p;
    try { p = f.asn1.fromDer(bin(bytes)); } catch (e) { throw new Error('This is not a .pfx or .p12 certificate file'); }
    try { p = f.pkcs12.pkcs12FromAsn1(p, false, password); } catch (e) { throw new Error('The file could not be opened. Please check the password'); }
    const bags = t => p.getBags({ bagType: f.pki.oids[t] })[f.pki.oids[t]] || [], key = (bags('pkcs8ShroudedKeyBag')[0] || bags('keyBag')[0] || {}).key;
    if (!key) throw new Error('This file has no private key in it');
    const all = bags('certBag').filter(b => b.cert), own = all.find(b => b.cert.publicKey.n && b.cert.publicKey.n.equals(key.n));
    if (!own) throw new Error('This file has no certificate for its key');
    const der = b => S.cert(lat(f.asn1.toDer(f.pki.certificateToAsn1(b.cert)).getBytes()));
    return { kind: 'file', chain: [own].concat(all.filter(b => b !== own)).map(der), sign: async list => list.map(a => { const md = f.md.sha256.create(); md.update(bin(a)); return lat(key.sign(md)); }) };
  };
  // The USB token, through the signing helper on this PC (see /dsc-helper). Only 32-byte hashes go to the helper, never the receipt.
  S.helper = function (port) {
    const call = async (path, body) => {
      let r; try { r = await fetch(`http://127.0.0.1:${port || 17645}${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch (e) { const x = new Error('The signing helper is not running on this PC'); x.offline = true; throw x; }
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The signing helper reported a problem'); return j;
    };
    return {
      // every signing certificate on the token(s), ready to use as a signer
      async signers() {
        const j = await call('/v1/certs');
        return j.certs.map(c => ({ kind: 'usb', token: c.token || 'USB token', pin: j.pin, chain: c.chain.map(S.cert), async sign(list, pin) {
          const hashes = []; for (const a of list) hashes.push(S.b64(await S.sha(a)));
          return (await call('/v1/sign', { cert: c.id, hashes, pin })).signatures.map(S.unb64);
        } })).filter(x => x.chain[0].canSign);
      }
    };
  };
  return S;
});
