import { API_ORIGIN, boot, handle, demoTools, setInterpreter, setAiMode } from './backend.js';

// Route the app's API calls to the in-browser backend
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith(API_ORIGIN)) return realFetch(input, init);
  const headers = {};
  new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
  const [status, data] = await handle((init.method || 'GET').toUpperCase(), url, typeof init.body === 'string' ? init.body : '', headers);
  await new Promise((r) => setTimeout(r, 120)); // feel like a network call
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
};
boot();

// Floating "Demo tools" panel (outside the app) to show the background workflows
function panel() {
  const css = `
  #bk-demo-btn{position:fixed;left:50%;transform:translateX(-50%);top:8px;padding:5px 11px!important;font-size:12px!important;opacity:.9;z-index:99999;background:#1c1917;color:#fff;border:0;border-radius:999px;padding:8px 14px;font:600 13px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.25);cursor:pointer}
  #bk-demo{position:fixed;left:50%;transform:translateX(-50%);top:44px;max-height:70vh;overflow:auto;z-index:99999;width:300px;max-width:calc(100vw - 24px);background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.25);padding:14px;font:14px system-ui;color:#1c1917;display:none}
  #bk-demo h4{margin:0 0 4px;font-size:15px}#bk-demo p{margin:0 0 10px;color:#78716c;font-size:12.5px;line-height:1.4}
  #bk-demo button{display:block;width:100%;text-align:left;margin:6px 0;padding:10px 12px;border-radius:12px;border:1px solid #eceae5;background:#f6f5f2;font:600 13.5px system-ui;color:#115e59;cursor:pointer}
  #bk-demo button small{display:block;font-weight:400;color:#78716c;margin-top:2px}
  #bk-demo .out{background:#ccfbf1;border-radius:10px;padding:8px 10px;font-size:12.5px;margin-top:8px;display:none}
  @media (min-width:700px){#root{max-width:430px;margin:0 auto;box-shadow:0 0 0 1px #eceae5,0 20px 60px rgba(0,0,0,.12)}body{background:#e7e5e4}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const btn = document.createElement('button'); btn.id = 'bk-demo-btn'; btn.textContent = '⚙︎ Demo tools';
  const box = document.createElement('div'); box.id = 'bk-demo';
  box.innerHTML = `<h4>BoloKhata web demo</h4>
  <p>Runs entirely in your browser with sample data. Login <b>9999999999</b> / <b>demo123</b>. Payments &amp; SMS/WhatsApp are <b>simulated</b>. Tap the mic and speak (Chrome/Edge on a computer or the Claude desktop app; allow the microphone once). In this web demo the browser's dictation writes down your words — the phone app uses Wispr Flow. On phones, use <b>Type instead</b>.</p>
  <button data-a="fastforward">⏩ Fast-forward 7 days<small>Run the day-7 reminder job for unpaid credit bills</small></button>
  <button data-a="customerpays">💳 Customer pays the latest link<small>Simulated UPI payment → signed gateway callback → khata updated</small></button>
  <button data-a="reset">↺ Reset demo data</button>
  <div class="out"></div>`;
  document.body.append(btn, box);
  btn.onclick = () => { box.style.display = box.style.display === 'block' ? 'none' : 'block'; };
  box.querySelectorAll('button[data-a]').forEach((b) => b.addEventListener('click', async () => {
    const out = box.querySelector('.out');
    out.style.display = 'block'; out.textContent = 'Working…';
    try { out.textContent = await demoTools(b.dataset.a) + ' Pull down / switch tabs to refresh.'; }
    catch (e) { out.textContent = 'Error: ' + e.message; }
    if (b.dataset.a === 'reset') setTimeout(() => location.replace(window.__BK_HREF || location.href), 600);
  }));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();

// ---- Voice in the web demo: the artifact's dictation capability stands in for Wispr Flow
let dict = null;
let current = null; // { buf, onPartial, onDone, onError, quietTimer }
try {
  window.claude?.use?.('dictation').then((d) => {
    dict = d;
    if (!d) return;
    d.onPartial(({ text }) => { if (current) { current.onPartial?.((current.buf + ' ' + text).trim()); arm(); } });
    d.onFinal(({ text }) => { if (current) { current.buf = (current.buf + ' ' + text).trim(); current.onPartial?.(current.buf); arm(); } });
    d.onState(({ state, reason }) => {
      if (state === 'idle' && current) {
        const c = current; current = null; clearTimeout(c.quietTimer);
        c.onDone(c.buf.trim(), reason);
      }
    });
  }).catch(() => {});
} catch { /* not in an artifact */ }
// stop by itself after ~1.8 s of silence once words were heard
function arm() { if (!current) return; clearTimeout(current.quietTimer); current.quietTimer = setTimeout(() => dict?.stop().catch(() => {}), 1800); }

window.__bkDictation = {
  available: () => !!dict,
  /** must be called straight from the tap */
  start(cb) {
    current = { buf: '', ...cb, quietTimer: null };
    dict.start().catch((e) => {
      const c = current; current = null;
      c?.onError?.(String(e?.message || e).includes('not_granted') ? 'Microphone permission was declined. You can still type.' : 'Could not start the microphone: ' + (e?.message || e));
    });
  },
  stop() { return dict?.stop().catch(() => {}); },
};

// ---- Understanding: ask Claude through the page (same prompt + schema as the server's AI extractor)
try {
  window.claude?.use?.('sample').then((sample) => {
    if (!sample) return;
    setAiMode('claude');
    setInterpreter(async (system, user, tool) => {
      const prompt = `${system}\n\nReturn ONLY a JSON object (no prose) that is valid input for this tool schema:\n${JSON.stringify(tool.input_schema)}\n\n${user}`;
      const out = await sample.json(prompt, { modelTier: 'default' });
      return typeof out === 'string' ? JSON.parse(out) : out;
    });
  }).catch(() => {});
} catch { /* not in an artifact */ }
