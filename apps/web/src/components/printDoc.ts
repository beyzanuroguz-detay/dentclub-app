/** Yazdırılabilir A4 belge (reçete, kurye fişi): gizli iframe'de açılır, tarayıcının Yazdır / PDF olarak kaydet penceresi çıkar. */
export const CLINIC_NAME = 'Dentclub Ağız ve Diş Sağlığı';

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const BASE = `@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;font:300 11pt/1.5 'Inter Display',Inter,system-ui,sans-serif;letter-spacing:-0.01em;color:#222}
.doc-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:5mm;margin-bottom:6mm;border-bottom:1px solid #362F37}
.brand{display:flex;align-items:center;gap:10px}.brand img{width:40px;height:40px}.brand b{display:block;font-weight:400;font-size:13pt;color:#362F37}.brand small{color:#777;font-size:9pt}
.doc-title{text-align:right}.doc-title h1{margin:0;font-size:15pt;font-weight:400;letter-spacing:.04em;color:#362F37}.doc-title small{color:#777}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:2.5mm 3mm;border:1px solid #bbb}th{width:34%;font-weight:400;color:#555;background:#f6f3f1}
small{font-size:9pt;color:#666}.sign{display:grid;grid-template-columns:repeat(3,1fr);gap:10mm;margin-top:22mm}.sign div{border-top:1px solid #222;padding-top:2mm;font-size:9.5pt}
.foot{margin-top:8mm;text-align:center;font-size:9pt;color:#777}`;

export function printDoc(title: string, docTitle: string, body: string, css = '') {
  const logo = new URL('icon.svg', document.baseURI).href;
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${BASE}${css}</style></head><body>
<header class="doc-head"><div class="brand"><img src="${logo}" alt=""><div><b>Dentclub</b><small>Ağız ve Diş Sağlığı</small></div></div><div class="doc-title"><h1>${esc(docTitle)}</h1></div></header>
${body}</body></html>`;
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  const w = f.contentWindow!;
  w.document.open();
  w.document.write(html);
  w.document.close();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    w.focus();
    w.print();
    setTimeout(() => f.remove(), 1000);
  };
  // Logo yüklenince yazdır (en geç 1 sn)
  const img = w.document.querySelector('img');
  if (img && !img.complete) {
    const t = setTimeout(go, 1000);
    img.onload = img.onerror = () => { clearTimeout(t); go(); };
  } else go();
}
