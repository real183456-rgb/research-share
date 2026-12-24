{
const LC = LightweightCharts, $ = id => document.getElementById(id), DAY = 86400;
const store = {
  get(k, d){ try{ const v = localStorage.getItem('kd:'+k); return v ? JSON.parse(v) : d }catch{ return d } },
  set(k, v){ try{ localStorage.setItem('kd:'+k, JSON.stringify(v)); return true }catch{ return false } },
  del(k){ try{ localStorage.removeItem('kd:'+k) }catch{} }
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const COLORS = ['#2f5bff','#e0332f','#0f9d6b','#e08a00','#9b3fd1','#0a93b5','#7a7a85'];

/* ---------- 工具定義：n = 需要幾個點 ---------- */
const TOOLS = [
  ['cursor','選取／移動',0,'M6 3l12 10-6 1-3 6z'],
  0,
  ['trend','趨勢線',2,'M5 19L19 5M5 19h.01M19 5h.01'],
  ['ray','射線',2,'M4 18L20 6M4 18h.01M12 12h.01'],
  ['ext','延伸線',2,'M2 20L22 4M8 15.2h.01M16 8.8h.01'],
  ['hline','水平線',1,'M3 12h18M12 12h.01'],
  ['vline','垂直線',1,'M12 3v18M12 12h.01'],
  ['channel','平行通道',3,'M3 14L17 4M7 20L21 10'],
  0,
  ['fib','斐波那契回撤',2,'M4 5h16M4 10h16M4 14h16M4 19h16M6 19L18 5'],
  ['fibext','斐波那契擴展',3,'M3 20l6-9 4 5 7-13M14 3h7M14 9h7'],
  0,
  ['rect','矩形',2,'M4 6h16v12H4z'],
  ['arrow','箭頭',2,'M5 19L19 5M11 5h8v8'],
  ['text','文字',1,'M5 6V4h14v2M12 4v16M9 20h6'],
  ['brush','筆刷',0,'M4 17c3-9 5 5 8-3s4-9 8-8'],
  0,
  ['long','多方部位',1,'M4 4h16v9H4zM4 13h16v6H4zM12 11V7M10 9l2-2 2 2'],
  ['short','空方部位',1,'M4 5h16v6H4zM4 11h16v9H4zM12 13v4M10 15l2 2 2-2'],
  ['frvp','固定範圍成交量分布（FRVP）',2,'M3 3v18M21 3v18M3 7h6M3 11h13M3 15h9M3 19h4'],
  ['measure','量測',2,'M3 16L16 3l5 5L8 21zM8 11l2 2M11 8l3 3M14 5l2 2'],
];
const TNAME = Object.fromEntries(TOOLS.filter(Boolean).map(t => [t[0], t[1]]));
const NPTS = Object.fromEntries(TOOLS.filter(Boolean).map(t => [t[0], t[2]]));

/* ---------- 狀態 ---------- */
const DEMO = '示範資料';
const pref = store.get('pref', {iv:'D', log:false, magnet:true, keep:false, side:innerWidth > 1000, sym:DEMO});
pref.mag = pref.mag || (pref.magnet===false ? 'off' : 'strong');
pref.bar = pref.bar || {x:null, y:null, min:false};
pref.ma = pref.ma || {on:true, list:[{type:'SMA',n:5,color:'#e08a00',w:1,on:true},{type:'SMA',n:20,color:'#2f8cff',w:1,on:true},{type:'SMA',n:60,color:'#d63fae',w:1,on:true}]};
pref.bb = {on:false, n:20, k:2, color:'#7a8cff', fill:true, ...pref.bb};
pref.sub = pref.sub || {on:true, list:[{k:'kdj'},{k:'fi'}]};
let chipFetch = null, onPaint = null, snap = null, sym = pref.sym, daily = [], bars = [], items = [], meta = {}, undoS = [], redoS = [];
let tool = 'cursor', draft = null, sel = null, drag = null, hideAll = false, step = DAY, intraday = false;
const savePref = () => store.set('pref', pref);

/* ---------- 圖表 ---------- */
const chart = LC.createChart($('chart'), {autoSize:true, crosshair:{mode:0}, localization:{locale:'zh-TW', dateFormat:'yyyy/MM/dd'},
  rightPriceScale:{borderVisible:false, scaleMargins:{top:.12,bottom:.2}}, timeScale:{borderVisible:false, rightOffset:14, minBarSpacing:.5}});
const candle = chart.addSeries(LC.CandlestickSeries, {borderVisible:false});
const vol = chart.addSeries(LC.HistogramSeries, {priceScaleId:'vol', priceFormat:{type:'volume'}, lastValueVisible:false, priceLineVisible:false});
chart.priceScale('vol').applyOptions({scaleMargins:{top:.84,bottom:0}});
const ts = chart.timeScale();
const probe = document.createElement('i'); probe.hidden = true; document.body.append(probe);
const css = n => { probe.style.color = `var(--${n})`; return getComputedStyle(probe).color };
const alpha = (c, a) => { const m = c[0]==='#' ? [1,3,5].map(i => parseInt(c.slice(i,i+2),16)) : c.match(/[\d.]+/g).slice(0,3); return `rgba(${m.join(',')},${a})` };
let C = {};
function theme(){
  for(const k of ['bg','ink','mute','grid','up','down','acc','rule']) C[k] = css(k);
  chart.applyOptions({layout:{background:{color:C.bg}, textColor:C.mute, fontSize:13, panes:{separatorColor:C.rule, separatorHoverColor:alpha(C.acc,.3)}}, grid:{vertLines:{color:C.grid}, horzLines:{color:C.grid}}});
  candle.applyOptions({upColor:C.up, downColor:C.down, wickUpColor:C.up, wickDownColor:C.down});
  drawVol();
}
function drawVol(){ vol.setData(bars.map(b => ({time:b.t, value:b.v||0, color:alpha(b.c>=b.o?C.up:C.down,.35)}))); drawInd() }

/* ---------- 座標換算：時間 <-> K 棒序號 <-> 像素 ---------- */
const isWk = t => { const d = new Date(t*1000).getUTCDay(); return d===0||d===6 };
function shiftTime(t, n){           // 從 t 起往前後推 n 根
  if(intraday || pref.iv!=='D') return t + n*step;
  const s = Math.sign(n); let k = Math.abs(n);
  while(k > 0){ t += s*DAY; if(!isWk(t)) k-- }
  return t;
}
function gap(a, b){                 // a 到 b (b>a) 有幾根
  if(intraday || pref.iv!=='D') return Math.round((b-a)/step);
  const days = Math.round((b-a)/DAY), w = Math.floor(days/7); let n = w*5;
  for(let t = a + w*7*DAY + DAY; t <= b; t += DAY) if(!isWk(t)) n++;
  return n;
}
function idx(t){
  const L = bars.length-1; if(L < 0) return 0;
  if(t > bars[L].t){ if(pref.iv!=='D' && t < bars[L].t+step) return L; return L + gap(bars[L].t, t) }
  if(t < bars[0].t) return -gap(t, bars[0].t);
  let lo = 0, hi = L; while(lo < hi){ const m = (lo+hi+1)>>1; bars[m].t <= t ? lo = m : hi = m-1 }
  return lo;
}
const timeAt = i => { const L = bars.length-1; return i > L ? shiftTime(bars[L].t, i-L) : i < 0 ? shiftTime(bars[0].t, i) : bars[i].t };
const xAt = i => { const a = ts.logicalToCoordinate(0), b = ts.logicalToCoordinate(1000); return a + (b-a)*i/1000 };
const iAt = x => { const a = ts.logicalToCoordinate(0), b = ts.logicalToCoordinate(1000); return (x-a)*1000/(b-a) };
const yAt = p => candle.priceToCoordinate(p), pAt = y => candle.coordinateToPrice(y);
const rp = p => { const k = Math.abs(p) < 1 ? 1e4 : 100; return Math.round(p*k)/k };
const px = p => ({x:xAt(idx(p.t)+(p.f||0)), y:yAt(p.p)});
const fmt = p => p.toLocaleString('zh-TW', {minimumFractionDigits:2, maximumFractionDigits:Math.abs(p)<1?4:2});
const pct = v => (v>=0?'+':'') + v.toFixed(2) + '%';
const dstr = t => { const s = new Date(t*1000).toISOString(); return intraday ? s.slice(0,16).replace('T',' ') : s.slice(0,10) };
// 磁吸：strong 一律吸到最近的開高低收，weak 只在 14 像素內吸，按住 Ctrl 暫時反轉
function toPoint(x, y, e, kind){
  const fi = iAt(x), i = Math.round(fi);
  if(kind==='brush'){ const k = Math.floor(fi); return {t:timeAt(k), p:pAt(y), f:+(fi-k).toFixed(3)} }
  let p = pAt(y), m = pref.mag; snap = null;
  if(e && (e.ctrlKey||e.metaKey)) m = m==='off' ? 'strong' : 'off';
  if(m!=='off' && bars[i] && !['text','vline','frvp'].includes(kind)){
    let best = m==='strong' ? Infinity : 14;
    for(const [n,k] of [['開','o'],['高','h'],['低','l'],['收','c']]){ const v = bars[i][k], d = Math.abs(yAt(v)-y); if(d < best){ best = d; p = v; snap = {t:bars[i].t, p:v, s:`${n} ${fmt(v)}`} } }
  }
  return {t:timeAt(i), p:rp(p)};
}

/* ---------- 成交量分布 VRVP／FRVP ---------- */
pref.vp = {on:false, rows:50, va:70, mode:'ud', side:'left', w:30, rw:60, ext:false, src:'range', ...pref.vp};
pref.vr = pref.vr || {};             // 每檔股票各自記住 VRVP 區間
let vdrag = null;
let foreign = null; const vpCache = new Map(), POC = '#e08a00';
function profile(t0, t1){             // 一律用最細的原始 K 棒計算，週線月線畫面也一樣
  const src = foreign || daily, {rows:N, va} = pref.vp, z = src.at(-1); if(!z) return null; if(t0 > t1) [t0,t1] = [t1,t0];
  const key = [sym,!!foreign,src.length,z.t,z.h,z.l,z.c,z.v,t0,t1,N,va].join(); if(vpCache.has(key)) return vpCache.get(key);
  const B = src.filter(b => b.t>=t0 && b.t<=t1), hi = Math.max(...B.map(b => b.h)), lo = Math.min(...B.map(b => b.l)); let out = null;
  if(B.some(b => b.v>0)){
    const H = (hi-lo)/N || 1, up = Array(N).fill(0), dn = Array(N).fill(0), at = p => Math.max(0, Math.min(N-1, Math.floor((p-lo)/H)));
    for(const b of B){                // 每根 K 棒的量依高低區間平均分配到各價格列
      const k = b.c>b.o ? up : dn, i0 = at(b.l), i1 = at(b.h);
      if(b.h===b.l){ k[i0] += b.v; continue }
      for(let i = i0; i <= i1; i++) k[i] += b.v*Math.max(0, Math.min(b.h,lo+(i+1)*H)-Math.max(b.l,lo+i*H))/(b.h-b.l);
    }
    const tot = up.map((v,i) => v+dn[i]), sum = tot.reduce((x,y) => x+y,0); let c = 0; tot.forEach((v,i) => { if(v>tot[c]) c = i });
    let s = tot[c], d = c, u = c;     // 從 POC 往上下兩側，逐列併入量較大的一側
    while(s < sum*va/100 && (d>0 || u<N-1)){ const x = u<N-1?tot[u+1]:-1, y = d>0?tot[d-1]:-1; if(x>=y){ u++; s += x } else { d--; s += y } }
    out = {lo, hi, H, up, dn, tot, max:tot[c], sum, d, u, poc:lo+(c+.5)*H, vah:lo+(u+1)*H, val:lo+d*H, n:B.length};
  }
  if(vpCache.size > 60) vpCache.clear(); vpCache.set(key, out); return out;
}
const barEnd = i => pref.iv==='D' ? timeAt(i) : timeAt(i+1)-1;
function visibleVP(){
  const r = ts.getVisibleLogicalRange(); if(!pref.vp.on || !r || !bars.length) return null;
  const a = Math.max(0, Math.ceil(r.from)), z = Math.min(bars.length-1, Math.floor(r.to)); return z < a ? null : profile(bars[a].t, barEnd(z));
}
function vpBars(ctx, f, x, dir, W){
  const m = pref.vp.mode, mx = m==='delta' ? Math.max(...f.up.map((v,i) => Math.abs(v-f.dn[i])))||1 : f.max;
  for(let i = 0; i < f.tot.length; i++){
    const y0 = yAt(f.lo+(i+1)*f.H), y1 = yAt(f.lo+i*f.H); if(y0==null||y1==null) continue;
    const h = Math.max(.6, Math.abs(y1-y0)-(Math.abs(y1-y0)>3?1:0)), y = Math.min(y0,y1), al = i>=f.d&&i<=f.u ? .5 : .2, w = v => v/mx*W;
    const box = (o, l, c) => { ctx.fillStyle = alpha(c, al); ctx.fillRect(dir>0 ? x+o : x-o-l, y, l, h) };
    if(m==='total') box(0, w(f.tot[i]), C.acc); else if(m==='delta'){ const v = f.up[i]-f.dn[i]; box(0, w(Math.abs(v)), v>=0?C.up:C.down) } else { box(0, w(f.up[i]), C.up); box(w(f.up[i]), w(f.dn[i]), C.down) }
  }
}
function vpTag(ctx, s, x, y, c, al){ ctx.font = '600 13px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif'; ctx.textAlign = 'left'; const w = ctx.measureText(s).width, l = al==='right' ? x-w-4 : x+4; ctx.fillStyle = alpha(C.bg,.85); ctx.fillRect(l-3, y-15, w+6, 16); ctx.fillStyle = c; ctx.fillText(s, l, y-3) }
const vrNow = () => vdrag && vdrag.cur || pref.vr[sym];
const mkRange = (i, j) => { const L = bars.length-1, c = v => Math.max(0, Math.min(L, v)), a = c(Math.min(i,j)), b = c(Math.max(i,j)); return {a:bars[a].t, b:pref.iv==='D' ? bars[b].t : Math.floor(barEnd(b)/DAY)*DAY} };
const vrX = r => { const s = xAt(1)-xAt(0); return {x0:xAt(idx(r.a))-s/2, x1:xAt(idx(r.b))+s/2} };
function vrHit(p, touch){            // 兩側邊線可調整，下方標籤可整段移動
  const r = pref.vr[sym]; if(!pref.vp.on || pref.vp.src!=='range' || !r || hideAll) return null; const {x0,x1} = vrX(r), R = touch?16:6;
  const dl = Math.abs(p.x-x0), dr = Math.abs(p.x-x1); if(Math.min(dl,dr) <= R) return dl < dr ? 'a' : 'b';
  return p.x>x0 && p.x<x1 && Math.abs(p.y-(paneH()-16)) < (touch?18:12) ? 'move' : null;
}
function vrMove(p){
  const i = Math.round(iAt(p.x)), v = vdrag; if(v.m==='move'){ const L = bars.length-1, w = v.ib-v.ia, a = Math.max(0, Math.min(L-w, v.ia+i-v.i0)); v.cur = mkRange(a, a+w) } else v.cur = mkRange(v.i0, i); v.moved = v.moved || Math.abs(p.x-v.x) > 4; poke();
}
function vrDone(){
  const v = vdrag; vdrag = null; if(!v.moved){ if(v.m==='new') hint('請按住滑鼠左鍵，從起點拖曳到終點'); return poke() }
  pref.vr[sym] = v.cur; pref.vp.src = 'range'; pref.vp.on = true; savePref(); vpUi(); if(v.m==='new') setTool('cursor'); poke();
}
function paintVPBack(ctx, W){
  paintBB(ctx);
  if(pref.vp.on || vdrag){
    if(pref.vp.src==='visible' && !vdrag){ const v = visibleVP(), R = pref.vp.side==='right'; if(v) vpBars(ctx, v, R?W:0, R?-1:1, W*pref.vp.w/100) }
    else { const r = vrNow(); if(r && !hideAll){ const {x0,x1} = vrX(r), f = profile(r.a, r.b), R = pref.vp.side==='right'; ctx.fillStyle = alpha(C.acc,.06); ctx.fillRect(x0, 0, x1-x0, paneH()); if(f) vpBars(ctx, f, R?x1:x0, R?-1:1, Math.max(24,(x1-x0)*pref.vp.rw/100)) } }
  }
  const all = hideAll ? [] : items.filter(d => !d.hide && d.type==='frvp'); if(draft && draft.type==='frvp') all.push(draft);
  for(const d of all){ const f = profile(d.pts[0].t, d.pts[1].t); if(!f) continue; const a = px(d.pts[0]).x, b = px(d.pts[1]).x, x = Math.min(a,b);
    ctx.fillStyle = alpha(C.mute,.07); const y = yAt(f.hi), y2 = yAt(f.lo); ctx.fillRect(x, y, Math.abs(b-a), y2-y); vpBars(ctx, f, x, 1, Math.max(40, Math.abs(b-a)*.7)) }
}
let vpKey = '';
function paintVPLines(ctx, W){
  const full = pref.vp.src==='visible' && !vdrag, r = full ? null : vrNow(), show = pref.vp.on || vdrag, v = !show ? null : full ? visibleVP() : r && profile(r.a, r.b);
  const s = !show ? '目前關閉。' : !full && !r ? '這檔股票還沒選區間。' : v ? `${full?'目前畫面':dstr(r.a)+' 到 '+dstr(r.b)}，${v.n} 根：POC ${fmt(rp(v.poc))}，VAH ${fmt(rp(v.vah))}，VAL ${fmt(rp(v.val))}` : '這段資料沒有成交量，無法計算。';
  if(s!==vpKey){ vpKey = s; queueMicrotask(() => { $('vpinfo').textContent = s }) }
  if(!show || (!full && (!r || hideAll))) return; ctx.save(); let X0 = 0, X1 = W, tagX, al;
  if(full){ const R = pref.vp.side==='right'; tagX = R ? W-W*pref.vp.w/100 : W*pref.vp.w/100; al = R?'right':'left' }
  else {
    const {x0,x1} = vrX(r), H = paneH(); X0 = x0; X1 = pref.vp.ext ? W : x1; tagX = x1; al = 'left'; if(x1+110 > W) al = 'right';
    ctx.strokeStyle = C.acc; ctx.lineWidth = 1; ctx.setLineDash([5,4]); for(const x of [x0,x1]){ ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke() } ctx.setLineDash([]);
    ctx.fillStyle = C.acc; for(const x of [x0,x1]){ ctx.beginPath(); ctx.roundRect(x-4, H/2-16, 8, 32, 4); ctx.fill() }
    ctx.font = '600 13px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif'; const n = idx(r.b)-idx(r.a)+1, w0 = x1-x0, t = [`${dstr(r.a)} 到 ${dstr(r.b)}・${n} 根`, `${n} 根`, ''].find(q => ctx.measureText(q).width+20 < w0) || '', w = Math.max(24, ctx.measureText(t).width+20), m = (x0+x1)/2;
    ctx.beginPath(); ctx.roundRect(m-w/2, H-27, w, 22, 11); ctx.fill(); ctx.fillStyle = C.bg; ctx.textAlign = 'center'; ctx.fillText(t, m, H-11.5);
  }
  if(v){ ctx.lineWidth = 1.5; for(const [n,p,c,ds] of [['VAH',v.vah,C.acc,[6,4]],['VAL',v.val,C.acc,[6,4]],['POC',v.poc,POC,[]]]){ const y = yAt(p); if(y==null) continue; ctx.strokeStyle = c; ctx.setLineDash(ds); ctx.beginPath(); ctx.moveTo(X0,y); ctx.lineTo(X1,y); ctx.stroke(); vpTag(ctx, `${n} ${fmt(rp(p))}`, tagX, n==='VAL'?y+17:y, c, al) } }
  ctx.restore();
}

/* ---------- VPVR Fixed Range 2.0：從最近 N 個轉折低點各拉一段到最新 K 棒 ---------- */
function pullVP(B, len, rows, va){     // 單一區段：量平均分給 K 棒碰到的每一列
  const hi = Math.max(...B.map(b => b.h)), lo = Math.min(...B.map(b => b.l)), S = (hi-lo)/rows || 1, g = Array(rows).fill(0), cl = v => Math.max(0, Math.min(rows-1, v));
  for(const b of B){ const a = cl(Math.floor((b.l-lo)/S)), z = Math.max(a, cl(Math.ceil((b.h-lo)/S)-1)); for(let i = a; i <= z; i++) g[i] += b.v/(z-a+1) }
  const T = g.reduce((x,y) => x+y,0); if(!T) return null; let c = 0; g.forEach((v,i) => { if(v>g[c]) c = i });
  let s = g[c], d = c, u = c;          // 再加一列會超過目標量就停止
  while(d>0 || u<rows-1){ const x = u<rows-1?g[u+1]:-1, y = d>0?g[d-1]:-1; if(s+Math.max(x,y) > T*va/100) break; if(x>=y){ u++; s += x } else { d--; s += y } }
  return {poc:lo+c*S, vah:lo+(u+1)*S, val:lo+d*S};
}
function pullLevels(B, o){
  const L = o.len, H = [], W = [];
  for(let i = L; i < B.length-L; i++){ let h = true, l = true; for(let k = i-L; k <= i+L && (h||l); k++){ if(k===i) continue; if(k<i ? B[k].h>B[i].h : B[k].h>=B[i].h) h = false; if(k<i ? B[k].l<B[i].l : B[k].l<=B[i].l) l = false } if(h) H.push(i); if(l) W.push(i) }
  const R = W.slice(-o.n).map(i => ({i, ...pullVP(B.slice(Math.max(i+1, B.length-o.max)), L, o.rows, o.va)})).filter(r => r.poc);
  const av = k => R.reduce((s,r) => s+r[k],0)/R.length;
  return {H, L:W, R, lv: R.length ? {hi:Math.max(...R.map(r => r.vah)), vah:av('vah'), poc:av('poc'), val:av('val'), lo:Math.min(...R.map(r => r.val))} : null};
}
pref.pv = {on:true, len:15, n:5, rows:30, va:70, each:false, avg:true, ext:true, bars:100, max:500, mark:true, cVAH:'#ff5252', cPOC:'#e6c700', cVAL:'#4caf50', cEach:'#8a8d99', ...pref.pv};
let pvC = {k:null, v:null};
function pvNow(){
  const z = bars.at(-1), o = pref.pv; if(!z) return null; const k = [sym,pref.iv,bars.length,bars[0].t,z.t,z.h,z.l,z.v,o.len,o.n,o.rows,o.va,o.max].join();
  if(pvC.k!==k){ pvC = {k, v:pullLevels(bars, o)}; const l = pvC.v.lv, m = pvC.v.R.length; queueMicrotask(() => { $('pvinfo').textContent = l ? `由 ${m} 段計算：`+pvLines(l,true).map(x => `${x.n} ${x.s}`).join('，') : bars.some(b => b.v>0) ? '還找不到轉折低點，請縮短轉折長度或載入更長的資料。' : '這檔資料沒有成交量，無法計算。'; $('pvadd').disabled = !l }) }
  return pvC.v;
}
const tick = p => { if(!/^\d{4}/.test(sym)) return rp(p); const t = /^00/.test(sym) ? (p<50?.01:.05) : p<10?.01:p<50?.05:p<100?.1:p<500?.5:p<1000?1:5; return +(Math.round(p/t)*t).toFixed(2) };
const pvLines = (l, all) => { const o = pref.pv, f = (n,p,c,main) => ({n, p:tick(p), s:tick(p).toLocaleString('zh-TW'), c, main});
  return [...(all||o.ext ? [f('Hi VAH',l.hi,o.cVAH,1)] : []), ...(all||o.avg ? [f('Avg VAH',l.vah,o.cVAH), f('Avg POC',l.poc,o.cPOC,1), f('Avg VAL',l.val,o.cVAL)] : []), ...(all||o.ext ? [f('Lo VAL',l.lo,o.cVAL,1)] : [])] };
function paintPV(ctx, W){
  const o = pref.pv, v = pvNow(); if(!o.on || !v) return; ctx.save();
  if(o.mark){ const r = ts.getVisibleLogicalRange(), tri = (i, up) => { if(!r || i<r.from-1 || i>r.to+1) return; const x = xAt(i), y = yAt(up?bars[i].l:bars[i].h)+(up?9:-9), s = up?8:-8; ctx.fillStyle = up?o.cVAL:o.cVAH; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x-5,y+s); ctx.lineTo(x+5,y+s); ctx.fill() }; v.H.forEach(i => tri(i,false)); v.L.forEach(i => tri(i,true)) }
  const n = bars.length-1, x0 = xAt(n); if(!v.lv || x0 > W-20){ ctx.restore(); return }
  const F = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif', seg = (x, x2, y, c, w, d) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.setLineDash(d); ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x2,y); ctx.stroke(); ctx.setLineDash([]) };
  ctx.font = '600 13px '+F; const ln = pvLines(v.lv), tw = Math.max(0, ...ln.map(l => ctx.measureText(l.n+' '+l.s).width))+20, x1 = Math.max(x0+10, Math.min(xAt(n+o.bars), W-tw-2));
  if(o.each) for(const q of v.R) seg(xAt(q.i), x1, yAt(q.poc), alpha(o.cEach,.75), 1, [2,4]);
  let last = -99;                       // 標籤太近時往下錯開
  for(const l of ln){
    const y = yAt(l.p), h = l.main?22:18, ty = Math.max(y, last+h); last = ty; seg(x0, x1, y, l.c, l.main?2:1.2, l.main?[]:[7,6]);
    ctx.font = `600 ${l.main?13:12}px ${F}`; const w = ctx.measureText(l.n+' '+l.s).width+12; ctx.globalAlpha = l.main?1:.82; ctx.fillStyle = l.c;
    ctx.beginPath(); ctx.moveTo(x1,y); ctx.lineTo(x1+6,ty-h/2+1); ctx.lineTo(x1+6+w,ty-h/2+1); ctx.lineTo(x1+6+w,ty+h/2-1); ctx.lineTo(x1+6,ty+h/2-1); ctx.fill(); ctx.globalAlpha = 1;
    const [R,G,B] = [1,3,5].map(i => parseInt(l.c.slice(i,i+2),16)); ctx.fillStyle = R*.299+G*.587+B*.114 > 140 ? '#14110f' : '#fff'; ctx.textAlign = 'left'; ctx.fillText(l.n+' '+l.s, x1+12, ty+4.5);
  }
  ctx.restore();
}

/* ---------- 幾何：同一份結果用於繪製與點選 ---------- */
const FIB = [0,.236,.382,.5,.618,.786,1], FEXT = [0,.382,.618,1,1.272,1.618,2,2.618], FC = ['#7a7a85','#e0332f','#e08a00','#0f9d6b','#0a93b5','#2f5bff','#9b3fd1','#c23b8a'];
function clip(a, b, W, H, back, fwd){  // 把線延伸並裁切到畫面
  const dx = b.x-a.x, dy = b.y-a.y; let t0 = back?-1e6:0, t1 = fwd?1e6:1;
  for(const [p,q] of [[-dx,a.x+40],[dx,W+40-a.x],[-dy,a.y+40],[dy,H+40-a.y]]){
    if(!p){ if(q < 0) return null; continue }
    const r = q/p; if(p < 0) t0 = Math.max(t0,r); else t1 = Math.min(t1,r);
  }
  return t0 > t1 ? null : [a.x+dx*t0, a.y+dy*t0, a.x+dx*t1, a.y+dy*t1];
}
function geo(d, W, H){
  const P = d.pts.map(px), g = {P, L:[], F:[], T:[]}, [a,b,c] = P, k = d.type, D = d.pts;
  const line = (s, o) => s && g.L.push({s, ...o}), tx = (x,y,s,o) => g.T.push({x,y,s,...o});
  if(k==='hline'){ line([0,a.y,W,a.y]); if(d.text) tx(8, a.y-6, d.text) }
  else if(k==='vline') line([a.x,0,a.x,H]);
  else if(k==='frvp'){
    const f = profile(D[0].t, D[1].t), x0 = Math.min(a.x,b.x), x1 = Math.max(a.x,b.x), e = d.ext ? W : x1;
    if(!f){ line([a.x,0,a.x,H],{c:'#7a7a85',w:1,dash:1}); line([b.x,0,b.x,H],{c:'#7a7a85',w:1,dash:1}); tx(x0+6, a.y, '這段沒有成交量資料', {c:'#7a7a85'}) }
    else { const y = p => yAt(p), t = y(f.hi), l = y(f.lo); a.y = b.y = y(f.poc);
      for(const x of [x0,x1]) line([x,t,x,l], {c:'#7a7a85',w:1,dash:1});
      line([x0,y(f.vah),e,y(f.vah)], {c:C.acc,w:1.5,dash:1}); line([x0,y(f.val),e,y(f.val)], {c:C.acc,w:1.5,dash:1}); line([x0,y(f.poc),e,y(f.poc)], {c:POC,w:2,solid:1});
      const al = x1+110 > W ? {al:'right'} : {}, X = al.al ? x1-6 : x1+6;
      tx(X, y(f.vah)-4, `VAH ${fmt(rp(f.vah))}`, {c:C.acc,...al}); tx(X, y(f.val)+15, `VAL ${fmt(rp(f.val))}`, {c:C.acc,...al}); tx(X, y(f.poc)-4, `POC ${fmt(rp(f.poc))}`, {c:POC,...al}) }
  }
  else if(k==='text') tx(a.x, a.y, d.text||'文字', {size:16, box:true});
  else if(k==='brush') g.path = P;
  else if(['long','short'].includes(k)){
    const x0 = Math.min(a.x,b.x), w = Math.abs(b.x-a.x), [e,t,s] = D.map(p => p.p), sg = k==='long'?1:-1;
    g.F.push({r:[x0,a.y,w,b.y-a.y], c:'#0f9d6b', a:.2}, {r:[x0,a.y,w,c.y-a.y], c:'#e0332f', a:.2});
    line([x0,a.y,x0+w,a.y], {c:'#7a7a85'}); g.noStroke = true;
    const risk = (e-s)*sg, rew = (t-e)*sg, out = b.y < a.y ? -8 : 18, m = x0+w/2;
    tx(m, b.y+out, `目標 ${fmt(t)}（${pct((t/e-1)*100)}）`, {al:'center', c:'#0f9d6b', bg:1});
    tx(m, c.y+(c.y > a.y ? 18 : -8), `停損 ${fmt(s)}（${pct((s/e-1)*100)}）`, {al:'center', c:'#e0332f', bg:1});
    const q = risk > 0 ? Math.floor((d.risk||10000)/risk) : 0;
    tx(m, a.y-6, risk > 0 && rew > 0 ? `風報比 ${(rew/risk).toFixed(2)}・${q.toLocaleString()} 股` : '停損或目標位置相反', {al:'center', bg:1});
  }
  else if(b){
    if(k==='trend'||k==='arrow') line(clip(a,b,W,H,0,0));
    if(k==='ray') line(clip(a,b,W,H,0,1));
    if(k==='ext') line(clip(a,b,W,H,1,1));
    if(k==='arrow'){ const an = Math.atan2(b.y-a.y,b.x-a.x), z = 10+d.w*2; for(const s of [-.45,.45]) line([b.x,b.y,b.x-z*Math.cos(an+s),b.y-z*Math.sin(an+s)], {solid:1}) }
    if(d.text && ['trend','ray','ext','arrow','rect','channel'].includes(k)) tx(Math.min(a.x,b.x)+6, (k==='rect'?Math.min(a.y,b.y)+18:(a.x<b.x?a.y:b.y)-8), d.text);
    if(k==='rect'){ g.F.push({r:[a.x,a.y,b.x-a.x,b.y-a.y], c:d.color, a:.14}); line([a.x,a.y,b.x,a.y]); line([b.x,a.y,b.x,b.y]); line([b.x,b.y,a.x,b.y]); line([a.x,b.y,a.x,a.y]);
      if(d.div > 1){ const x0 = Math.min(a.x,b.x), x1 = Math.max(a.x,b.x), rt = x1+70 > W, hi = Math.max(D[0].p,D[1].p), lo = Math.min(D[0].p,D[1].p);
        for(let i = 0; i <= d.div; i++){ const p = hi-(hi-lo)*i/d.div, y = yAt(p); if(y==null) continue; if(i && i<d.div) line([x0,y,x1,y], {w:1.3,dash:1}); tx(rt?x1-6:x1+6, y+(rt?-4:4.5), fmt(rp(p)), {bg2:1, c:C.ink, ...(rt&&{al:'right'})}) } } }
    if(k==='channel'){
      line(clip(a,b,W,H,0,0));
      if(c && a.x!==b.x){ const o = c.y-(a.y+(b.y-a.y)*(c.x-a.x)/(b.x-a.x));
        g.F.push({poly:[a,b,{x:b.x,y:b.y+o},{x:a.x,y:a.y+o}], c:d.color, a:.1});
        line(clip({x:a.x,y:a.y+o},{x:b.x,y:b.y+o},W,H,0,0)); line(clip({x:a.x,y:a.y+o/2},{x:b.x,y:b.y+o/2},W,H,0,0), {w:1,dash:1}) }
    }
    if(k==='fib'||(k==='fibext'&&c)){
      const ex = k==='fibext', lv = ex?FEXT:FIB, x0 = ex?Math.min(b.x,c.x):Math.min(a.x,b.x), x1 = Math.max(ex?Math.max(b.x,c.x):Math.max(a.x,b.x), x0+60);
      let py = null;
      lv.forEach((r,i) => { const p = ex ? D[2].p+(D[1].p-D[0].p)*r : D[1].p+(D[0].p-D[1].p)*r, y = yAt(p); if(y==null||p<=0) return;
        if(py!=null) g.F.push({r:[x0,py,x1-x0,y-py], c:FC[i], a:.08}); py = y;
        line([x0,y,x1,y], {c:FC[i]}); tx(x1+6, y+4, `${r}（${fmt(rp(p))}）`, {c:FC[i]}) });
      line([a.x,a.y,b.x,b.y], {w:1,dash:1,c:'#7a7a85'}); if(ex) line([b.x,b.y,c.x,c.y], {w:1,dash:1,c:'#7a7a85'});
    }
    if(k==='fibext'&&!c) line([a.x,a.y,b.x,b.y]);
    if(k==='measure'){
      const up = D[1].p>=D[0].p, col = up?C.up:C.down, n = idx(D[1].t)-idx(D[0].t), my = (a.y+b.y)/2, mx = (a.x+b.x)/2;
      g.noStroke = true; g.F.push({r:[a.x,a.y,b.x-a.x,b.y-a.y], c:col, a:.15});
      line([mx,a.y,mx,b.y], {c:col,w:1}); line([a.x,my,b.x,my], {c:col,w:1});
      const y = b.y + (b.y<a.y?-26:20), days = Math.round((D[1].t-D[0].t)/DAY);
      tx(mx, y, `${D[1].p>=D[0].p?'+':''}${fmt(rp(D[1].p-D[0].p))}（${pct((D[1].p/D[0].p-1)*100)}）`, {al:'center',c:col,bg:1});
      tx(mx, y+17, `${n} 根 K 棒・${days} 天`, {al:'center',c:col,bg:1});
    }
  }
  return g;
}
const DASH = {solid:[], dash:[7,5], dot:[2,4]};
const ok = g => g.P.every(p => p.x!=null && p.y!=null && isFinite(p.x) && isFinite(p.y));
function paint(ctx, W, H){
  const all = hideAll ? [] : items.filter(d => !d.hide); if(draft) all.push(draft);
  for(const d of all){
    const g = geo(d, W, H); if(!ok(g)) continue;
    ctx.save(); ctx.lineCap = ctx.lineJoin = 'round';
    for(const f of g.F){ ctx.fillStyle = alpha(f.c, f.a); if(f.r) ctx.fillRect(...f.r); else { ctx.beginPath(); f.poly.forEach((p,i) => i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)); ctx.fill() } }
    for(const l of g.L){ ctx.strokeStyle = l.c||d.color; ctx.lineWidth = l.w||d.w; ctx.setLineDash(l.solid?[]:l.dash?DASH.dash:DASH[d.style]||[]); ctx.beginPath(); ctx.moveTo(l.s[0],l.s[1]); ctx.lineTo(l.s[2],l.s[3]); ctx.stroke() }
    ctx.setLineDash([]);
    if(g.path){ ctx.strokeStyle = d.color; ctx.lineWidth = d.w; ctx.beginPath(); g.path.forEach((p,i) => i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)); ctx.stroke() }
    for(const t of g.T){
      ctx.font = `${t.size?600:500} ${t.size||13}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`; ctx.textAlign = t.al||'left';
      const w = ctx.measureText(t.s).width; if(t.box) d._w = w;
      if(t.bg){ ctx.fillStyle = alpha(C.bg,.85); ctx.fillRect(t.x-w/2-4, t.y-13, w+8, 17) }
      if(t.bg2){ ctx.fillStyle = alpha(C.bg,.8); ctx.fillRect(t.al==='right'?t.x-w-3:t.x-3, t.y-13, w+6, 17) }
      ctx.fillStyle = t.c||d.color; ctx.fillText(t.s, t.x, t.y);
    }
    if(d.id===sel || d===draft) for(const p of (d.type==='brush'?[]:g.P)){ ctx.beginPath(); ctx.arc(p.x,p.y,5,0,7); ctx.fillStyle = C.bg; ctx.fill(); ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.stroke() }
    ctx.restore();
  }
}
function paintSnap(ctx, W){
  if(!snap) return; const {x, y} = px(snap); if(y==null) return;
  ctx.save(); ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x,y,7,0,7); ctx.stroke(); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(x,y,2.5,0,7); ctx.fill();
  ctx.font = '600 13px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif'; const w = ctx.measureText(snap.s).width, l = x+w+26 > W ? x-w-24 : x+12;
  ctx.fillRect(l, y-25, w+12, 20); ctx.fillStyle = C.bg; ctx.fillText(snap.s, l+6, y-10); ctx.restore();
}
let poke = () => {};
candle.attachPrimitive({
  attached(p){ poke = p.requestUpdate }, detached(){}, updateAllViews(){},
  paneViews: () => [{zOrder:() => 'bottom', renderer:() => ({draw:t => t.useMediaCoordinateSpace(s => paintVPBack(s.context, s.mediaSize.width))})}, {zOrder:() => 'top', renderer:() => ({draw:t => t.useMediaCoordinateSpace(s => { paintVPLines(s.context, s.mediaSize.width); paint(s.context, s.mediaSize.width, s.mediaSize.height); paintPV(s.context, s.mediaSize.width); paintDV(s.context, s.mediaSize.width); paintSnap(s.context, s.mediaSize.width); $('bar').classList.toggle('busy', !!(drag && drag.moved)); onPaint && onPaint(); layoutTick() })})}],
  priceAxisViews: () => hideAll ? [] : items.filter(d => d.type==='hline' && !d.hide).map(d => ({coordinate:() => yAt(d.pts[0].p) ?? -99, text:() => fmt(d.pts[0].p), textColor:() => '#fff', backColor:() => d.color}))
});

/* ---------- 點選判定 ---------- */
const segD = (x,y,[a,b,c,d]) => { const l = (c-a)**2+(d-b)**2, t = l ? Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/l)) : 0; return Math.hypot(x-a-t*(c-a), y-b-t*(d-b)) };
function hit(x, y, touch){
  if(hideAll) return null;
  const R = touch?16:7, W = ts.width(), H = paneH(), ord = items.filter(d => !d.hide).reverse();
  const s = items.find(d => d.id===sel); if(s && !s.hide && !s.lock && s.type!=='brush'){ const g = geo(s,W,H); if(ok(g)){ const i = g.P.findIndex(p => Math.hypot(p.x-x,p.y-y) < R+4); if(i>=0) return {d:s, h:i} } }
  for(const d of ord){
    const g = geo(d,W,H); if(!ok(g)) continue;
    if(g.L.some(l => segD(x,y,l.s) < R)) return {d, h:-1};
    if(g.path && g.path.some((p,i) => i && segD(x,y,[g.path[i-1].x,g.path[i-1].y,p.x,p.y]) < R)) return {d, h:-1};
    if(d.type==='text' && x>g.P[0].x-4 && x<g.P[0].x+(d._w||40)+4 && y>g.P[0].y-18 && y<g.P[0].y+6) return {d, h:-1};
    if(['long','short','measure'].includes(d.type) && g.F.some(f => { const [a,b,w,h] = f.r; return x>=Math.min(a,a+w)&&x<=Math.max(a,a+w)&&y>=Math.min(b,b+h)&&y<=Math.max(b,b+h) })) return {d, h:-1};
  }
  return null;
}
const paneH = () => chart.panes()[0].getHeight();

/* ---------- 指標操作 ---------- */
const box = $('chart');
const lockPan = v => chart.applyOptions({handleScroll:{pressedMouseMove:!v, horzTouchDrag:!v, vertTouchDrag:!v}, handleScale:{pinch:!v}});
const pos = e => { const r = box.getBoundingClientRect(); return {x:e.clientX-r.left, y:e.clientY-r.top} };
const inPane = p => p.x>=0 && p.x<ts.width() && p.y>=0 && p.y<paneH();
let down = null;
function fresh(type, pts){ const st = store.get('style:'+type, {}); return {id:uid(), type, pts, color:st.color||(type==='brush'?COLORS[3]:COLORS[0]), w:st.w||2, style:st.style||'solid', text:''} }
function setPt(d, i, p){
  d.pts[i] = p;
  if(['long','short'].includes(d.type)){ if(i===1) d.pts[2] = {...d.pts[2], t:p.t}; if(i===2) d.pts[1] = {...d.pts[1], t:p.t} }
}
function normVP(d){                   // 週線、月線上選的範圍要涵蓋最後那一整根
  if(d.type!=='frvp') return; d.pts.sort((x,y) => x.t-y.t); const e = d.pts[1]; if(pref.iv!=='D') e.t = Math.floor(barEnd(idx(e.t))/DAY)*DAY;
}
function commit(){
  const d = draft; normVP(d); draft = null; push(); items.push(d); sel = d.id;
  if(!pref.keep || d.type==='text') setTool('cursor');
  changed(); if(d.type==='text'){ const t = $('txt'); t && t.focus() }
}
box.addEventListener('pointerdown', e => {
  const p = pos(e); if(e.button || !inPane(p)) return;
  if(document.activeElement && document.activeElement!==document.body) document.activeElement.blur();
  if(tool==='vrange'){ vdrag = {m:'new', i0:Math.round(iAt(p.x)), x:p.x}; lockPan(true); vrMove(p); return }
  if(tool==='cursor'){
    const h = hit(p.x, p.y, e.pointerType==='touch'), vh = h && h.h>=0 ? null : vrHit(p, e.pointerType==='touch');
    if(vh){ const r = pref.vr[sym], ia = idx(r.a), ib = idx(r.b); vdrag = {m:vh, x:p.x, ia, ib, i0:vh==='a'?ib:vh==='b'?ia:Math.round(iAt(p.x)), cur:r}; sel = null; lockPan(true); ui(); poke(); return }
    if(h){ sel = h.d.id; if(!h.d.lock){ drag = {...h, x:p.x, y:p.y, o:h.d.pts.map(q => ({...q, ...px(q), i:idx(q.t)})), snap:JSON.stringify(items), moved:false}; lockPan(true) } }
    else down = {...p, clear:true};
    ui(); poke(); return;
  }
  lockPan(true); down = p;
  if(tool==='brush'){ draft = fresh('brush', [toPoint(p.x,p.y,e,'brush')]); return }
  const q = toPoint(p.x, p.y, e, tool); snap = null;
  if(tool==='long'||tool==='short'){
    const s = tool==='long'?1:-1, i = idx(q.t), H = paneH(), r = Math.abs(pAt(H*.42)-pAt(H*.5)) || q.p*.05, w = Math.max(5, Math.round(130/(xAt(1)-xAt(0)))), t = timeAt(i+w);
    draft = fresh(tool, [q, {t, p:rp(q.p+s*r*2)}, {t, p:rp(q.p-s*r)}]); return commit();
  }
  if(!draft){ draft = fresh(tool, [q]); if(NPTS[tool]===1) return commit(); draft.pts.push({...q}) }
  else { draft.pts[draft.pts.length-1] = q; if(draft.pts.length===NPTS[tool]) return commit(); draft.pts.push({...q}) }
  hint(); poke();
}, true);
addEventListener('pointermove', onMove);
function onMove(e){
  const p = pos(e);
  if(vdrag) return vrMove(p);
  if(drag){
    const d = drag.d; drag.moved = drag.moved || Math.hypot(p.x-drag.x,p.y-drag.y) > 3; if(!drag.moved) return;
    if(drag.h>=0) setPt(d, drag.h, constrain(d, drag.h, toPoint(p.x,p.y,e,d.type), e));
    else if(d.type==='hline') d.pts = [toPoint(p.x,p.y,e)];
    else { const n = Math.round((p.x-drag.x)/(xAt(1)-xAt(0))); d.pts = drag.o.map(o => ({t:n?timeAt(o.i+n):o.t, p:d.type==='brush'?pAt(o.y+p.y-drag.y):rp(pAt(o.y+p.y-drag.y)), ...(o.f!=null&&{f:o.f})})) }
    if(d.auto){ d.auto = null } poke(); return;
  }
  if(draft){
    if(draft.type==='brush'){ const l = px(draft.pts.at(-1)); if(Math.hypot(l.x-p.x,l.y-p.y) > 3) draft.pts.push(toPoint(p.x,p.y,e,'brush')) }
    else { const i = draft.pts.length-1; draft.pts[i] = constrain(draft, i, toPoint(p.x,p.y,e,tool), e) }
    poke(); return;
  }
  if(!['cursor','brush','vrange'].includes(tool)){ if(box.contains(e.target) && inPane(p)) toPoint(p.x,p.y,e,tool); else snap = null; poke() }
  if(tool==='cursor' && e.pointerType==='mouse'){ const on = !e.buttons && box.contains(e.target) && inPane(p), h = on && hit(p.x,p.y), v = on && !(h && h.h>=0) && vrHit(p); box.classList.toggle('ew', v==='a'||v==='b'); box.classList.toggle('hit', !!(h || v==='move')) }
}
const constrain = (d, i, q, e) => e.shiftKey && i>0 && ['trend','ray','ext','arrow','channel'].includes(d.type) ? {...q, p:d.pts[i-1].p} : q;
function up(e){
  if(vdrag || (drag && drag.moved)) onMove(e);      // 以放開時的位置為準
  const p = pos(e); lockPan(false); snap = null; if(vdrag) return vrDone();
  if(drag){ if(drag.moved){ normVP(drag.d); if(drag.d.alert) drag.d.side = sideOf(drag.d); undoS.push(drag.snap); redoS = []; drag = null; changed(); return } drag = null; return }
  if(draft && draft.type==='brush'){ if(draft.pts.length>2) commit(); else { draft = null; poke() } }
  else if(draft && down && draft.pts.length===2 && Math.hypot(p.x-down.x,p.y-down.y) > 10){ if(NPTS[draft.type]===2) commit(); else { draft.pts.push({...draft.pts[1]}); hint() } }
  else if(down && down.clear && Math.hypot(p.x-down.x,p.y-down.y) < 4 && sel){ sel = null; ui(); poke() }
  down = null;
}
addEventListener('pointerup', up);
addEventListener('pointercancel', () => { lockPan(false); vdrag = null; if(drag&&drag.moved){ items = JSON.parse(drag.snap) } drag = down = null; if(draft&&draft.type==='brush') draft = null; poke() });
addEventListener('keydown', e => {
  if($('dlg').open) return; const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
  if(e.key==='Escape'){ if(vdrag){ vdrag = null; lockPan(false) } else if(document.querySelector('.pop:not([hidden]):not(#dv)')) openPop(null); else if(dv) dvClose(); else if(draft) draft = null; else if(tool!=='cursor') setTool('cursor'); else sel = null; ui(); hint(); poke(); return }
  if(typing) return;
  if((e.key==='Delete'||e.key==='Backspace') && sel){ e.preventDefault(); removeItem(sel) }
  if(e.ctrlKey||e.metaKey){ const k = e.key.toLowerCase(); if(k==='z'){ e.preventDefault(); e.shiftKey?redo():undo() } if(k==='y'){ e.preventDefault(); redo() } }
});

/* ---------- 編輯、復原、儲存 ---------- */
const clean = l => l.map(({_w, _rb, ...d}) => d);
const push = () => { undoS.push(JSON.stringify(clean(items))); if(undoS.length>100) undoS.shift(); redoS = [] };
const undo = () => { if(draft){ draft = null; poke(); return hint() } if(undoS.length){ redoS.push(JSON.stringify(clean(items))); items = JSON.parse(undoS.pop()); changed() } };
const redo = () => { if(redoS.length){ undoS.push(JSON.stringify(clean(items))); items = JSON.parse(redoS.pop()); changed() } };
const removeItem = id => { push(); items = items.filter(d => d.id!==id); if(sel===id) sel = null; changed() };
function changed(){
  if(!items.some(d => d.id===sel)) sel = null;
  meta.updated = Date.now(); meta.dirty = true; persist(); ui(); poke(); syncSoon();
}
const persist = (s = sym, it = items, m = meta) => store.set('draw:'+s, {items:clean(it), ...m}) || status('瀏覽器空間不足，畫線沒有存到本機。');

const code = s => (s.match(/^(\d{4,6}[A-Z]?)(?=\s|$)/)||[])[1], quoteAt = {}; let due = {}, ready = false;
// 同一份程式兩種用法：localhost 走本機伺服器；放在網址上（hosted）時瀏覽器直接向 FinMind 查盤後資料，畫線只存瀏覽器
const hosted = !['localhost','127.0.0.1'].includes(location.hostname);
let db = null, dbState = 'wait', timer;
const status = s => { $('save').textContent = s };
const docOf = s => db.doc(s.replace(/[\\/:*?"<>|.\x00-\x1f]/g,'_').trim());
const SAY = {wait:'已存在這個瀏覽器，正在連線雲端。', ok:'已自動存到程式資料夾裡的 data 資料夾，每檔股票一個 JSON 檔。', off:'無法寫入 data 資料夾，目前只存在瀏覽器裡。請確認 Start.bat 的視窗還開著。', demo:'示範資料的畫線只存在這個瀏覽器。', local:'畫線已存在這個瀏覽器，不會上傳。換裝置或清除瀏覽資料前，請先匯出 JSON。'};
let busy = Promise.resolve();
function sync(){ busy = busy.then(doSync, doSync); return busy }
async function doSync(){
  const s = sym; if(s===DEMO) return status(SAY.demo); if(!db) return status(SAY[dbState]);
  try{
    const snap = await docOf(s).get(); if(snap.metadata && snap.metadata.fromCache) throw 0;
    if(s!==sym) return;
    const r = snap.exists ? snap.data() : null;
    if(r && r.updated!==meta.base){
      const remote = JSON.parse(r.items);
      if(!drag && !draft){
        if(meta.dirty){ const ids = new Set(items.map(d => d.id)); items = [...remote.filter(d => !ids.has(d.id)), ...items]; meta.updated = Date.now() }
        else { items = remote; meta.updated = r.updated }
        meta.base = r.updated; persist(); ui(); poke();
      } else return syncSoon();
    }
    if(meta.dirty){ const u = meta.updated; await docOf(s).set({symbol:s, updated:u, items:JSON.stringify(clean(items))});
      if(s===sym){ meta.base = u; if(meta.updated===u) meta.dirty = false; else syncSoon(); persist() }
      else { const o = store.get('draw:'+s); if(o){ o.base = u; if(o.updated===u) o.dirty = false; store.set('draw:'+s, o) } } }
    status(SAY.ok);
  }catch{ status(SAY.off) }
}
function syncSoon(){ clearTimeout(timer); timer = setTimeout(sync, 900) }
const FM = {price:'TaiwanStockPrice', name:'TaiwanStockInfo', margin:'TaiwanStockMarginPurchaseShortSale', sbl:'TaiwanDailyShortSaleBalances', dt:'TaiwanStockDayTrading', inst:'TaiwanStockInstitutionalInvestorsBuySell'};
function finmind(p){                  // 把本機伺服器的 fm/price、fm/name、fm/chip 路徑換成 FinMind 網址
  const u = new URL(p, 'http://x/'), g = k => u.searchParams.get(k), q = new URLSearchParams({dataset:FM[g('ds') || u.pathname.slice(4)], data_id:g('s')});
  if(g('from')){ q.set('start_date', g('from')); q.set('end_date', g('to')) }
  return 'https://api.finmindtrade.com/api/v4/data?'+q;
}
const api = async (p, o = {}) => { if(hosted && p==='status') return {key:false};
  let r; try{ r = await (hosted ? fetch(finmind(p), {cache:'no-store'}) : fetch('/api/'+p, {...o, headers:{'X-Kd':'1'}, cache:'no-store'})) }catch{ const e = Error(hosted ? '連不到 FinMind，請檢查網路後再試' : '連不到本機程式，請重新執行 Start.bat'); e.code = 0; throw e }
  if(!r.ok){ const e = Error({401:'行情金鑰無效或尚未設定',403:'目前方案不支援這項資料',402:'免費查詢次數已用完，請一小時後再試',404:'查無資料',429:'查詢太頻繁，稍後會自動再試'}[r.status]||`行情來源回應錯誤（${r.status}）`); e.code = r.status; throw e } return r.json() };
if(hosted) dbState = 'local'; else { db = {doc:k => ({ async get(){ const v = await api('doc?k='+encodeURIComponent(k)); return {exists:!!v, data:() => ({...v, items:JSON.stringify(v.items)}), metadata:{}} }, set:v => api('doc?k='+encodeURIComponent(k), {method:'POST', body:JSON.stringify({...v, items:JSON.parse(v.items)})}) })};
dbState = 'ok' }

/* ---------- 介面 ---------- */
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e };
$('tools').innerHTML = TOOLS.map(t => t ? `<button data-t="${t[0]}" title="${t[1]}" aria-label="${t[1]}"><svg viewBox="0 0 24 24"><path d="${t[3].replace(/h\.01/g,'m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0')}"/></svg></button>` : '<hr>').join('');
$('tools').onclick = e => { const b = e.target.closest('button'); if(b) setTool(b.dataset.t) };
function setTool(t){ tool = t; draft = null; snap = null; if(t!=='cursor') sel = null; box.classList.toggle('draw', t!=='cursor'); box.classList.remove('hit'); for(const b of $('tools').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.t===t); hint(); ui(); poke() }
let hintT;
function hint(msg){
  const h = $('hint'); clearTimeout(hintT);
  if(msg){ h.textContent = msg; h.hidden = false; hintT = setTimeout(() => hint(), 3200); return }
  if(tool==='cursor'){ h.hidden = true; return }
  if(tool==='vrange'){ h.textContent = 'VRVP：按住滑鼠左鍵，從起點拖曳到終點'; h.hidden = false; return }
  const n = NPTS[tool], i = draft ? draft.pts.length : 1;
  h.textContent = TNAME[tool] + '：' + (tool==='brush' ? '按住拖曳即可畫' : tool==='frvp' ? ['拖曳選取範圍，或點範圍起點','點範圍終點'][i-1] : tool==='channel'&&i===3 ? '點一下決定通道寬度' : tool==='fibext' ? ['點波段起點','點波段終點','點回檔位置'][i-1] : n===1 ? '在圖上點一下' : `點第 ${i} 個點` + (i===2&&tool!=='measure'&&tool!=='rect'&&tool!=='fib' ? '，按住 Shift 可畫水平' : ''));
  h.hidden = false;
}
function nowVal(d){
  const L = bars.length-1, [a,b] = d.pts; if(d.type==='hline') return a.p; if(d.type==='frvp') return profile(a.t, b.t)?.poc ?? null;
  if(!['trend','ray','ext','channel'].includes(d.type)) return null;
  const i = idx(a.t), j = idx(b.t); if(i===j) return null;
  if((d.type==='trend'||d.type==='channel') && (L<Math.min(i,j)||L>Math.max(i,j))) return null;
  if(d.type==='ray' && (j>i ? L<i : L>i)) return null;
  if(pref.log && a.p>0 && b.p>0) return a.p*Math.pow(b.p/a.p,(L-i)/(j-i));
  return a.p+(b.p-a.p)*(L-i)/(j-i);
}
function ui(){
  $('undo').disabled = !undoS.length; $('redo').disabled = !redoS.length;
  const last = bars.at(-1), ul = $('list'); ul.replaceChildren(...items.slice().reverse().map(d => {
    const v = nowVal(d), dot = el('i'); dot.style.background = d.color;
    const li = el('li', {className:d.id===sel?'on':''},
      el('button', {onclick(){ sel = d.id; const i = idx(d.pts[0].t), r = ts.getVisibleLogicalRange(); if(d.type!=='hline' && r && (i<r.from||i>r.to)){ const w = r.to-r.from; ts.setVisibleLogicalRange({from:i-w/3, to:i+w*2/3}) } ui(); poke() }}, dot, (d.alert?'提醒中・':'')+(d.auto?'自動 ':'')+TNAME[d.type]+(d.text?`「${d.text}」`:''),
        el('small', {textContent: v!=null&&last ? `${d.type==='frvp'?'POC':'線價'} ${fmt(rp(v))}，距現價 ${pct((v/last.c-1)*100)}` : dstr(d.pts[0].t)})),
      el('button', {textContent:d.hide?'顯示':'隱藏', onclick(){ push(); d.hide = !d.hide; changed() }}),
      el('button', {textContent:'刪除', onclick(){ removeItem(d.id) }}));
    return li }));
  $('empty').hidden = !!items.length; $('delall').disabled = !items.length;
  bar();
}
function bar(){
  const b = $('bar'), d = items.find(i => i.id===sel);
  b.hidden = !d || tool!=='cursor'; if(b.hidden) return;
  if(b.dataset.id===d.id && b.contains(document.activeElement) && document.activeElement.tagName==='INPUT') return;
  b.dataset.id = d.id;
  const edit = (f, sty) => { const c = items.find(i => i.id===d.id); if(!c) return; push(); f(c); if(sty) store.set('style:'+c.type, {color:c.color,w:c.w,style:c.style}); changed() };
  const k = [], own = !['long','short','measure','fib','fibext','frvp'].includes(d.type);
  if(own) for(const c of COLORS){ const s = el('button', {className:'sw', ariaLabel:'顏色 '+c, onclick(){ edit(x => x.color = c, 1) }}); s.style.background = c; s.setAttribute('aria-pressed', c===d.color); k.push(s) }
  if(d.type==='frvp'){ const x = el('button', {textContent:'向右延伸', onclick(){ edit(x => x.ext = !x.ext) }}); x.setAttribute('aria-pressed', !!d.ext); k.push(x, el('button', {textContent:'參數', onclick(){ openPop('vp') }})) }
  if(d.type!=='text' && !['long','short','measure','frvp'].includes(d.type)) k.push(el('button', {textContent:`粗細 ${d.w}`, onclick(){ edit(x => x.w = x.w%4+1, 1) }}));
  if(own && !['text','brush'].includes(d.type)) k.push(el('button', {textContent:{solid:'實線',dash:'虛線',dot:'點線'}[d.style], onclick(){ edit(x => x.style = {solid:'dash',dash:'dot',dot:'solid'}[x.style], 1) }}));
  const ic = (path, t, f) => { const x = el('button', {className:'ic', title:t, ariaLabel:t, onclick:f}); x.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; return x };
  if(d.type==='rect'){ const s = el('select', {id:'rdiv', ariaLabel:'等分線', title:'等分虛線與價格', onchange(){ const v = +this.value; edit(x => x.div = v) }}, ...[[0,'不等分'],[2,'2 等分'],[3,'3 等分'],[4,'4 等分']].map(([v,t]) => el('option', {value:v, textContent:t}))); s.value = d.div||0; k.push(s) }
  if(!d.lock && TURN.includes(d.type)) k.push(ic('M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', '旋轉 90 度', () => edit(x => turn(x,'rot'))));
  if(!d.lock && FLIP.includes(d.type)) k.push(ic('M12 3v18M9 7L3 17h6zM15 7l6 10h-6z', '左右翻轉', () => edit(x => turn(x,'h'))), ic('M3 12h18M7 9L17 3v6zM7 15l10 6v-6z', '上下翻轉', () => edit(x => turn(x,'v'))));
  if(own && !['brush','vline'].includes(d.type)) k.push(el('input', {id:'txt', value:d.text||'', placeholder:'文字標註', ariaLabel:'文字標註', maxLength:60, onchange(){ edit(x => x.text = this.value) }, onkeydown(e){ if(e.key==='Enter') this.blur() }}));
  if(['long','short'].includes(d.type)) k.push(el('label', {}, '最多虧損', el('input', {id:'risk', type:'number', min:1, value:d.risk||10000, onchange(){ edit(x => x.risk = Math.max(1, +this.value||10000)) }}), '元'));
  if(['hline','trend','ray','ext','channel','frvp'].includes(d.type) && code(sym)){ const b2 = el('button', {textContent:'到價提醒', onclick(){
      if(d.alert) return edit(x => { x.alert = false; x.side = null });
      if(withDaily(sym, () => nowVal(d))==null) return hint('這條線沒有延伸到今天，請改用射線、延伸線或水平線');
      if(window.Notification && Notification.permission==='default') Notification.requestPermission(); beepReady();
      edit(x => { x.alert = true; x.side = sideOf(x) }) }}); b2.setAttribute('aria-pressed', !!d.alert); k.push(b2) }
  k.push(el('button', {textContent:d.lock?'解鎖':'鎖定', onclick(){ edit(x => x.lock = !x.lock) }}),
    el('button', {textContent:'複製', onclick(){ push(); const c = JSON.parse(JSON.stringify(d)); c.id = uid(); c.auto = null; c.lock = false; c.alert = false; const H = paneH(); c.pts = c.pts.map(p => ({...p, p:rp(pAt(yAt(p.p)+(yAt(p.p)>H-60?-24:24)))})); items.push(c); sel = c.id; changed() }}),
    el('button', {textContent:'刪除', onclick(){ removeItem(d.id) }}));
  const o = pref.bar, grip = ic('M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01', '拖曳移動設定列', null); grip.className = 'grip ic'; grip.firstChild.style.strokeWidth = 3;
  grip.onpointerdown = e => { const m = b.parentElement.getBoundingClientRect(), q = b.getBoundingClientRect(), dx = e.clientX-q.left, dy = e.clientY-q.top; grip.setPointerCapture(e.pointerId); e.preventDefault();
    grip.onpointermove = v => { o.x = v.clientX-m.left-dx; o.y = v.clientY-m.top-dy; placeBar() }; grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; savePref() } };
  const min = ic(o.min ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7', o.min ? '展開設定列' : '收合設定列', () => { o.min = !o.min; savePref(); bar() });
  b.replaceChildren(grip, min, ...(o.min ? [el('b', {textContent:TNAME[d.type]})] : k)); placeBar();
}
function placeBar(){                  // 位置會記住，並限制在圖表範圍內
  const b = $('bar'), o = pref.bar, m = b.parentElement; if(b.hidden) return;
  if(o.x==null){ const d = items.find(q => q.id===sel), ys = d ? d.pts.map(p => yAt(p.p)) : [], top = 62, h = b.offsetHeight, H = paneH(); b.style.left = '50%'; b.style.transform = 'translateX(-50%)'; b.style.top = (ys.some(y => y>top-14 && y<top+h+14) && H > 2*h+140 ? H-h-34 : top)+'px'; return }
  b.style.transform = 'none'; b.style.left = '0px'; o.x = Math.max(0, Math.min(m.clientWidth-b.offsetWidth, o.x)); o.y = Math.max(0, Math.min(m.clientHeight-b.offsetHeight, o.y)); b.style.left = o.x+'px'; b.style.top = o.y+'px';
}
const TURN = ['rect','trend','ray','ext','arrow','channel','brush'], FLIP = ['trend','ray','ext','arrow','channel','brush','fib','fibext'];
function turn(d, op){                 // 以畫面上的中心點旋轉 90 度，或左右、上下翻轉
  const key = l => JSON.stringify(l.map(p => [p.t,p.p,p.f]));
  if(op==='rot'){ if(!d._rb || d._rb.now!==key(d.pts)) d._rb = {o:d.pts, k:0}; d._rb.k = (d._rb.k+1)%4 }
  const src = op==='rot' ? d._rb.o : d.pts, k = op==='rot' ? d._rb.k : 0;
  if(op==='rot' && !k) d.pts = src.map(p => ({...p}));       // 轉滿一圈就完全還原
  else {
    const P = src.map(px), xs = P.map(p => p.x), ys = P.map(p => p.y), cx = (Math.min(...xs)+Math.max(...xs))/2, cy = (Math.min(...ys)+Math.max(...ys))/2;
    const z = k%2 ? Math.min(1, paneH()*.9/Math.max(1, Math.max(...xs)-Math.min(...xs))) : 1;
    d.pts = P.map(({x,y}) => { let u = x-cx, v = y-cy; if(op==='h') u = -u; else if(op==='v') v = -v; else { for(let i = 0; i < k; i++) [u,v] = [-v,u]; u *= z; v *= z }
      const fi = iAt(cx+u), i = d.type==='brush' ? Math.floor(fi) : Math.round(fi), p = Math.max(.01, pAt(cy+v)); return d.type==='brush' ? {t:timeAt(i), p, f:+(fi-i).toFixed(3)} : {t:timeAt(i), p:rp(p)} });
    if(d.type==='rect' && d.pts[0].t===d.pts[1].t) d.pts[1].t = timeAt(idx(d.pts[1].t)+1);
  }
  if(op==='rot') d._rb.now = key(d.pts); else d._rb = null;
  d.auto = null; if(d.alert) d.side = null;
}
let footY = null;
function layoutTick(){                // 窗格高度改變時，讓提示列與附圖標題跟著移動
  const y = $('chart').clientHeight-paneH(); if(y===footY) return; footY = y; requestAnimationFrame(() => { $('foot').style.bottom = y+38+'px'; subLegend() });
}
function legend(b){
  b = b || bars.at(-1); const L = $('leg'); if(!b) return L.replaceChildren();
  const i = idx(b.t), pv = bars[i-1], ch = pv ? b.c-pv.c : 0, m = el('span', {textContent:`${ch>=0?'+':''}${fmt(rp(ch))}（${pct(pv?ch/pv.c*100:0)}）`}); m.style.color = ch>=0?C.up:C.down;
  L.replaceChildren(el('b', {textContent:sym}), ...[['開',b.o],['高',b.h],['低',b.l],['收',b.c]].map(([n,v]) => el('span', {textContent:`${n} ${fmt(v)}`})), m, el('small', {textContent:dstr(b.t)+(sym===DEMO?'　隨機產生的示範行情，不是真實股價':quoteAt[sym]&&b===bars.at(-1)?'　報價 '+quoteAt[sym]:'')}), ...mainLegend(i));
}
chart.subscribeCrosshairMove(p => { hoverI = p.time!=null && p.logical!=null && bars[p.logical] ? p.logical : null; legend(hoverI==null ? null : bars[hoverI]); subLegend() });

/* ---------- 資料 ---------- */
function demo(){
  let s = 20261225; const R = () => (s = (s*1664525+1013904223)%4294967296)/4294967296, G = () => R()+R()+R()+R()-2;
  const n = new Date(), out = []; let t = Date.UTC(n.getFullYear(),n.getMonth(),n.getDate())/1000, days = [];
  while(days.length<420){ if(!isWk(t)) days.unshift(t); t -= DAY }
  let c = 100; days.forEach((t,i) => { const tr = Math.sin(i/38)*.0045+.0008, o = c*(1+G()*.004); c = Math.max(20, o*(1+tr+G()*.013)); const h = Math.max(o,c)*(1+R()*.009), l = Math.min(o,c)*(1-R()*.009); out.push({t, o:rp(o), h:rp(h), l:rp(l), c:rp(c), v:Math.round((8+R()*9+Math.abs(c/o-1)*500)*1e6)}) });
  return out;
}
const syms = () => store.get('syms', []);
function fillSyms(){ $('sym').replaceChildren(...[...syms(), DEMO].map(s => el('option', {value:s, textContent:s}))); $('sym').value = sym }
function agg(){
  const d = daily.length>2 ? daily.slice(1).map((b,i) => b.t-daily[i].t).sort((a,b) => a-b)[daily.length>>1] : DAY;
  intraday = d < DAY*.8; step = intraday ? d : DAY;
  for(const b of $('iv').children){ b.disabled = intraday && b.dataset.v!=='D'; if(b.dataset.v==='D') b.textContent = intraday?'原始':'日'; b.setAttribute('aria-pressed', b.dataset.v===(intraday?'D':pref.iv)) }
  if(intraday || pref.iv==='D'){ if(intraday) pref.iv = 'D'; bars = daily; return }
  const key = pref.iv==='W' ? t => Math.floor((t/DAY+3)/7) : t => { const x = new Date(t*1000); return x.getUTCFullYear()*12+x.getUTCMonth() };
  step = pref.iv==='W' ? 7*DAY : 30.4375*DAY; bars = []; let k = null;
  for(const b of daily){ const q = key(b.t); if(q!==k){ bars.push({...b}); k = q } else { const w = bars.at(-1); w.h = Math.max(w.h,b.h); w.l = Math.min(w.l,b.l); w.c = b.c; w.v += b.v } }
}
function show(){
  agg(); const z = bars.length ? bars.at(-1).c : 1;
  candle.applyOptions({priceFormat:{type:'price', precision:z<1?4:2, minMove:z<1?.0001:.01}});
  candle.setData(bars.map(b => ({time:b.t, open:b.o, high:b.h, low:b.l, close:b.c}))); drawVol();
  chart.applyOptions({timeScale:{timeVisible:intraday}}); chart.priceScale('right').applyOptions({autoScale:true});
  const n = Math.min(bars.length, Math.max(50, Math.round(ts.width()/7))); ts.setVisibleLogicalRange({from:bars.length-n, to:bars.length+Math.max(6,Math.round(n*(pref.pv.on?.24:.12)))}); legend(); ui(); poke();
}
function load(s){
  dvClose(); if(s!==DEMO && !syms().includes(s)) s = DEMO;
  if(chipSym!==s){ chips = {d:{}}; chipMsg = ''; chipSym = null }     // 不沿用上一檔的籌碼
  sym = pref.sym = s; savePref(); daily = s===DEMO ? demo() : (store.get('bars:'+s, []).map(([t,o,h,l,c,v]) => ({t,o,h,l,c,v})));
  const o = store.get('draw:'+s, null); items = o ? o.items : []; meta = o ? {updated:o.updated, base:o.base, dirty:o.dirty} : {};
  undoS = []; redoS = []; sel = null; draft = null; vdrag = null; fillSyms(); show();
  if(pref.vp.on && pref.vp.src==='range' && !pref.vr[s]) hint('VRVP：這檔股票還沒選區間，請從「VRVP」的參數面板拖曳選取');
  if(s===DEMO && !o){ auto('sr'); auto('tl'); undoS = []; sel = null; ui() }
  loadChips(s); sync(); if(ready){ due[s] = 0; (hasKey ? history(s) : Promise.resolve()).then(pollQuotes) }
}
function pdate(s){
  s = s.trim(); let m;
  if(/^\d{9,10}$/.test(s)) return +s + 8*3600; if(/^\d{12,13}$/.test(s)) return Math.floor(s/1000)+8*3600;
  if(m = s.match(/^(\d{4})(\d\d)(\d\d)$/)) ; else if(m = s.match(/^(\d{2,4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?(?:[T ]+(\d{1,2}):(\d\d))?/)) ; else return NaN;
  let y = +m[1]; if(y < 1000) y += 1911; if(+m[2]<1||+m[2]>12||+m[3]<1||+m[3]>31) return NaN;
  return Date.UTC(y, m[2]-1, +m[3], +(m[4]||0), +(m[5]||0))/1000;
}
function cells(line, sep){ const o = []; let c = '', q = false; for(const ch of line){ if(ch==='"') q = !q; else if(ch===sep && !q){ o.push(c); c = '' } else c += ch } o.push(c); return o.map(x => x.replace(/^=/,'').trim()) }
function parse(text){
  const lines = text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l => l.trim()); let col = null, out = [], name = '', skip = 0;
  const sepOf = l => l.includes('\t') ? '\t' : l.includes(';')&&!l.includes(',') ? ';' : ',';
  const find = (h, re) => h.findIndex(x => re.test(x));
  for(const l of lines){
    const c = cells(l, sepOf(l));
    if(!col){
      const h = c.map(x => x.replace(/\s/g,'').toLowerCase()), k = {t:find(h,/^(日期|時間|交易日期|年月日|date|time|datetime)/), o:find(h,/^(開盤|open)/), h:find(h,/^(最高|high)/), l:find(h,/^(最低|low)/), c:find(h,/^(收盤|close)/), v:find(h,/^(成交股數|成交仟股|成交張數|成交量|volume|vol)/)};
      if([k.t,k.o,k.h,k.l,k.c].every(i => i>=0)){ k.m = /仟股|張數/.test(h[k.v]||'')?1000:1; col = k; continue }
      const m = l.match(/(\d{4,6}[A-Z]?)\s+([^\s",]+)\s+.*成交資訊/); if(m) name = m[1]+' '+m[2];
      if(c.length>=5 && isFinite(pdate(c[0])) && c.slice(1,5).every(x => x!=='' && isFinite(+x.replace(/,/g,'')))) col = {t:0,o:1,h:2,l:3,c:4,v:c.length>5?5:-1,m:1}; else continue;
    }
    const N = i => { const x = (c[i]??'').replace(/[, ]/g,''); return x===''?NaN:+x }, b = {t:pdate(c[col.t]||''), o:N(col.o), h:N(col.h), l:N(col.l), c:N(col.c), v:col.v<0?0:(N(col.v)||0)*col.m};
    if([b.t,b.o,b.h,b.l,b.c].every(isFinite) && b.c>0 && b.l>0) out.push(b); else if(isFinite(b.t)) skip++;
  }
  return {out, name, skip, head:!!col};
}
async function readFile(f){ const b = await f.arrayBuffer(); try{ return new TextDecoder('utf-8',{fatal:true}).decode(b) }catch{ return new TextDecoder('big5').decode(b) } }
$('imp').onsubmit = async e => {
  e.preventDefault(); $('err').textContent = '';
  const fs = [...$('files').files], src = []; for(const f of fs) src.push(await readFile(f)); if($('paste').value.trim()) src.push($('paste').value);
  if(!src.length) return $('err').textContent = '請選擇檔案或貼上資料。';
  const r = src.map(parse), got = r.flatMap(x => x.out);
  if(!got.length) return $('err').textContent = r.some(x => x.head) ? '找到欄位名稱，但沒有可用的價格資料。' : '找不到日期、開盤、最高、最低、收盤欄位，請檢查第一列標題。';
  const nm = ($('name').value.trim() || r.map(x => x.name).find(Boolean) || (fs[0]?fs[0].name.replace(/\.[^.]+$/,''):'')).slice(0,40);
  if(!nm || nm===DEMO) return $('err').textContent = '請填寫商品名稱。';
  const df = got.map(b => b.t).sort((a,b) => a-b).map((t,i,a) => t-a[i-1]).slice(1).filter(x => x>0).sort((a,b) => a-b), isD = !df.length || df[df.length>>1] >= DAY*.8;
  if(isD) for(const b of got) b.t = Math.floor(b.t/DAY)*DAY;
  const map = new Map(store.get('bars:'+nm, []).map(b => [b[0], b])); for(const b of got) map.set(b.t, [b.t,b.o,b.h,b.l,b.c,b.v]);
  const all = [...map.values()].sort((a,b) => a[0]-b[0]);
  if(!store.set('bars:'+nm, all)) return $('err').textContent = '瀏覽器空間不足，請先移除其他商品。';
  if(!syms().includes(nm)) store.set('syms', [...syms(), nm]);
  $('dlg').close(); $('imp').reset(); load(nm); const sk = r.reduce((a,x) => a+x.skip,0); hint(`已匯入 ${got.length} 筆${sk?`，略過 ${sk} 筆無價格資料`:''}`);
};
$('open').onclick = ()  => { $('err').textContent = ''; $('delsym').disabled = sym===DEMO; $('delsym').textContent = '移除目前商品'; $('dlg').showModal() };
$('cancel').onclick = () => $('dlg').close();
const twice = (b, f) => { const o = b.textContent; b.onclick = () => { if(b.dataset.s){ delete b.dataset.s; b.textContent = o; f() } else { b.dataset.s = 1; b.textContent = '再按一次確認'; setTimeout(() => { if(b.dataset.s){ delete b.dataset.s; b.textContent = o } }, 3000) } } };
twice($('delsym'), () => { store.set('syms', syms().filter(s => s!==sym)); store.del('bars:'+sym); $('dlg').close(); load(syms()[0]||DEMO) });
twice($('delall'), () => { push(); items = []; changed() });

/* ---------- 自動畫線 ---------- */
function auto(kind){
  const r = ts.getVisibleLogicalRange(); let a = Math.max(0, Math.ceil(r?r.from:0)), z = Math.min(bars.length-1, Math.floor(r?r.to:bars.length-1));
  push(); if(kind==='clear'){ items = items.filter(d => !d.auto); return changed() }
  const B = bars.slice(a, z+1), n = B.length; if(n<15){ undoS.pop(); return hint('畫面內至少要有 15 根 K 棒才能計算') }
  const atr = B.reduce((s,b) => s+b.h-b.l,0)/n, K = Math.max(2, Math.min(6, Math.round(n/30))), last = B[n-1].c, hi = [], lo = [];
  for(let i = K; i < n-K; i++){ const w = B.slice(i-K,i+K+1); if(w.every(b => b.h<=B[i].h) && B[i-1].h<B[i].h) hi.push({i,p:B[i].h}); if(w.every(b => b.l>=B[i].l) && B[i-1].l>B[i].l) lo.push({i,p:B[i].l}) }
  const add = [], mk = (type, pts, o) => add.push({...fresh(type, pts), color:COLORS[0], w:2, style:'solid', auto:kind, ...o}), P = q => ({t:timeAt(a+q.i), p:rp(q.p)});
  if(kind==='sr'){
    const g = []; for(const q of [...hi,...lo].sort((x,y) => x.p-y.p)){ const c = g.at(-1); if(c && q.p-c.p/c.n < atr*.8){ c.p += q.p; c.n++; c.i = Math.max(c.i,q.i) } else g.push({p:q.p,n:1,i:q.i}) }
    g.filter(c => c.n>1).sort((x,y) => y.n+y.i/n-x.n-x.i/n).slice(0,5).forEach(c => { const p = rp(c.p/c.n), up = p>last; mk('hline', [{t:timeAt(a+c.i),p}], {color:up?COLORS[1]:COLORS[2], w:1, style:'dash', text:`${up?'壓力':'支撐'}・觸及 ${c.n} 次`}) });
  }
  if(kind==='tl') for(const [pv,s] of [[lo,1],[hi,-1]]){
    let best = null;
    for(let x = 0; x < pv.length; x++) for(let y = x+1; y < pv.length; y++){
      const A = pv[x], Z = pv[y]; if(Z.i-A.i < n*.08) continue; const m = (Z.p-A.p)/(Z.i-A.i), f = i => A.p+m*(i-A.i);
      let bad = false; for(let i = A.i; i < n && !bad; i++) bad = (B[i].c-f(i))*s < -atr*.35; if(bad) continue;
      const tc = pv.filter(q => q.i>=A.i && Math.abs(q.p-f(q.i)) < atr*.4).length, sc = tc*3+(Z.i-A.i)/n*4+Z.i/n*4-Math.abs(f(n-1)-last)/atr*.3;
      if(!best || sc>best.sc) best = {sc,A,Z,tc};
    }
    if(best) mk('ray', [P(best.A),P(best.Z)], {color:s>0?COLORS[2]:COLORS[1], text:`${s>0?'支撐':'壓力'}趨勢・${best.tc} 點`});
  }
  if(kind==='fib'){ let h = 0, l = 0; B.forEach((b,i) => { if(b.h>B[h].h) h = i; if(b.l<B[l].l) l = i }); const H = {i:h,p:B[h].h}, L = {i:l,p:B[l].l}; mk('fib', l<h?[P(L),P(H)]:[P(H),P(L)], {w:1}) }
  if(!add.length){ undoS.pop(); return hint('目前範圍找不到明顯的線，請調整縮放後再試') }
  items = [...items.filter(d => d.auto!==kind), ...add]; changed();
}
$('panel').addEventListener('click', e => { const k = e.target.dataset.auto; if(k) auto(k) });

/* ---------- 匯出／還原 ---------- */
async function out(name, text){
  const file = name.replace(/[^\p{L}\p{N} ._-]/gu,'');
  const u = URL.createObjectURL(new Blob([text])), l = el('a', {href:u, download:file}); l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); hint('已匯出 '+file);
}
const vpOut = d => { const f = d.type==='frvp' && profile(d.pts[0].t, d.pts[1].t); return f ? {profile:{POC:rp(f.poc), VAH:rp(f.vah), VAL:rp(f.val)}} : {} };
$('xjson').onclick = () => out(`${sym} 畫線.json`, JSON.stringify({symbol:sym, exported:new Date().toISOString(), drawings:clean(items).map(d => ({...d, name:TNAME[d.type], points:d.pts.map(p => ({date:dstr(p.t), price:rp(p.p)})), ...vpOut(d)}))}, null, 1));
$('xcsv').onclick = () => { const q = s => { s = String(s??''); if(/^[=+@-]/.test(s) && !isFinite(+s)) s = "'"+s; return /[",\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s };
  out(`${sym} 畫線.csv`, '\uFEFF'+[['商品','類型','標註','日期1','價格1','日期2','價格2','日期3','價格3','目前線價','距現價%'], ...items.map(d => { const v = nowVal(d); return [sym,TNAME[d.type],d.type==='frvp'&&vpOut(d).profile?Object.entries(vpOut(d).profile).map(x => x.join(' ')).join('；'):d.text,...[0,1,2].flatMap(i => d.type!=='brush'&&d.pts[i]?[dstr(d.pts[i].t),rp(d.pts[i].p)]:['','']), v==null?'':rp(v), v==null?'':((v/bars.at(-1).c-1)*100).toFixed(2)] })].map(r => r.map(q).join(',')).join('\r\n')) };
$('ijson').onclick = () => $('jfile').click();
$('jfile').onchange = async function(){
  try{ const j = JSON.parse(await this.files[0].text()), l = j.drawings.filter(d => TNAME[d.type] && Array.isArray(d.pts) && d.pts.length>=Math.max(1,['long','short'].includes(d.type)?3:NPTS[d.type]) && d.pts.every(p => isFinite(p.t)&&isFinite(p.p)))
      .map(d => ({id:uid(), type:d.type, pts:d.pts.map(p => ({t:+p.t,p:+p.p,...(p.f!=null&&{f:+p.f})})), color:/^#[0-9a-f]{6}$/i.test(d.color)?d.color:COLORS[0], w:Math.min(4,Math.max(1,+d.w||2)), style:DASH[d.style]?d.style:'solid', text:String(d.text||'').slice(0,60), lock:!!d.lock, ...(d.ext&&{ext:true}), ...([2,3,4].includes(d.div)&&{div:d.div}), hide:!!d.hide, auto:d.auto||null, ...(d.risk&&{risk:+d.risk||10000})}));
    push(); items.push(...l); changed(); hint(`已加入 ${l.length} 條畫線`) }catch{ hint('這不是本工具匯出的 JSON 檔') } this.value = '';
};

/* ---------- 主圖指標：均線、布林通道 ---------- */
const sma = (a, n) => { let s = 0; return a.map((v,i) => { s += v; if(i>=n) s -= a[i-n]; return i>=n-1 ? s/n : null }) };
const ema = (a, n) => { let e = null, s = 0; return a.map((v,i) => { if(i<n-1){ s += v; return null } e = i===n-1 ? (s+v)/n : e+(v-e)*2/(n+1); return e }) };
const boll = (a, n, k) => { const m = sma(a,n); return {m, u:m.map((v,i) => v==null?null:v+k*dev(a,i,n,v)), l:m.map((v,i) => v==null?null:v-k*dev(a,i,n,v))} };
const dev = (a, i, n, m) => { let s = 0; for(let j = i-n+1; j <= i; j++) s += (a[j]-m)**2; return Math.sqrt(s/n) };
const pts = a => a.map((v,i) => v==null||!isFinite(v) ? {time:bars[i].t} : {time:bars[i].t, value:v});
const lineOpt = (c, w = 1.5) => ({color:c, lineWidth:Math.max(1,Math.round(w)), priceLineVisible:false, lastValueVisible:false, crosshairMarkerVisible:false});
let maS = [], maV = [], bbS = [], bbV = null;
function drawMain(){
  const c = bars.map(b => b.c), on = pref.ma.on ? pref.ma.list.filter(m => m.on) : [];
  while(maS.length > on.length) chart.removeSeries(maS.pop()); while(maS.length < on.length) maS.push(chart.addSeries(LC.LineSeries, {...lineOpt('#888'), autoscaleInfoProvider:() => null}, 0));
  maV = on.map((m,i) => { const v = (m.type==='EMA'?ema:sma)(c, m.n); maS[i].applyOptions({color:m.color, lineWidth:m.w}); maS[i].setData(pts(v)); return {m, v} });
  const B = pref.bb; if(!B.on){ while(bbS.length) chart.removeSeries(bbS.pop()); bbV = null }
  else { bbV = boll(c, B.n, B.k); while(bbS.length < 3) bbS.push(chart.addSeries(LC.LineSeries, lineOpt('#888'), 0)); [bbV.u,bbV.m,bbV.l].forEach((v,i) => { bbS[i].applyOptions({color:B.color, lineWidth:1, lineStyle:i===1?2:0}); bbS[i].setData(pts(v)) }) }
}
function paintBB(ctx){
  if(!bbV || !pref.bb.fill) return; const r = ts.getVisibleLogicalRange(); if(!r) return; const a = Math.max(pref.bb.n-1, Math.floor(r.from)-1), z = Math.min(bars.length-1, Math.ceil(r.to)+1); if(z<=a) return;
  ctx.beginPath(); for(let i = a; i <= z; i++){ const y = yAt(bbV.u[i]); i===a ? ctx.moveTo(xAt(i),y) : ctx.lineTo(xAt(i),y) } for(let i = z; i >= a; i--) ctx.lineTo(xAt(i), yAt(bbV.l[i])); ctx.closePath(); ctx.fillStyle = alpha(pref.bb.color,.08); ctx.fill();
}
function mainLegend(i){
  const o = maV.map(({m,v}) => [`${m.type}${m.n} ${v[i]==null?'－':fmt(rp(v[i]))}`, m.color]); if(bbV) o.push([`布林(${pref.bb.n}, ${pref.bb.k}) 上 ${bbV.u[i]==null?'－':fmt(rp(bbV.u[i]))} 中 ${bbV.m[i]==null?'－':fmt(rp(bbV.m[i]))} 下 ${bbV.l[i]==null?'－':fmt(rp(bbV.l[i]))}`, pref.bb.color]);
  if(!o.length) return []; const d = el('div', {className:'mv'}); d.append(...o.map(([s,c]) => { const x = el('span', {textContent:s}); x.style.color = c; return x })); return [d];
}

/* ---------- 附圖 ---------- */
const RED = '#e0474c', GRN = '#1fa971', BLU = '#4d7cff', ORG = '#e08a00', PUR = '#a855d6';
const num = (k, t, d, a, hi) => ({k, t, d, a, hi});
const SUBS = {                        // g: tech 由 K 線計算，auto 自動抓取，imp 需匯入；src 為籌碼資料欄位
  dmi:{n:'DMI', g:'tech', p:[num('n','期數',14,2,100)], calc:dmi, L:[['+DI',RED],['-DI',GRN],['ADX',ORG]], ref:[25]},
  kdj:{n:'KDJ', g:'tech', p:[num('n','期數',9,2,100),num('sk','K 平滑',3,1,20),num('sd','D 平滑',3,1,20)], calc:kdj, L:[['K',ORG],['D',BLU],['J',PUR]], ref:[20,80]},
  rsi:{n:'RSI', g:'tech', p:[num('n','短期',6,2,100),num('m','長期',12,2,200)], calc:o => [rsi(o.n), rsi(o.m)], L:[['短',ORG],['長',BLU]], ref:[30,70]},
  ad:{n:'收集派發 A/D', g:'tech', u:c => c.mode==='cmf'?'r':'張', ref:c => c.mode==='ad'?[]:[0],
    p:[{k:'mode', t:'看法', d:'ad', o:[['ad','累積線＋均線'],['cmf','CMF 資金流比率'],['cho','蔡金震盪']]}, {...num('n','期數',20,2,200), when:c => c.mode!=='cho'}, {...num('f','快線',3,1,50), when:c => c.mode==='cho'}, {...num('s','慢線',10,2,200), when:c => c.mode==='cho'}, {k:'gap', t:'計入跳空與漲跌停', d:0, b:1}],
    L:c => c.mode==='ad' ? [['A/D',PUR,'line'],[`EMA${c.n}`,ORG,'line']] : [[c.mode==='cmf'?`CMF${c.n}`:'震盪',PUR,'hist','right',1]], calc:adCalc},
  obv:{n:'OBV 能量潮', g:'tech', u:'張', p:[num('n','均線期數',20,2,200)], calc:c => { let q = 0; const v = bars.map((b,i) => q += i ? Math.sign(b.c-bars[i-1].c)*b.v/1000 : 0); return [v, ema(v,c.n)] }, L:c => [['OBV',BLU,'line'],[`EMA${c.n}`,ORG,'line']]},
  margin:{n:'融資', g:'auto', src:'mb', ds:'margin', bal:1, L:[['融資餘額',RED]], u:'張'},
  short:{n:'融券', g:'auto', src:'sb', ds:'margin', bal:1, L:[['融券餘額',GRN]], u:'張'},
  sblb:{n:'借券賣出餘額', g:'auto', src:'lb', ds:'sbl', bal:1, L:[['借券賣出餘額',ORG]], u:'張'},
  sbls:{n:'借券賣出', g:'auto', src:'ls', ds:'sbl', L:[['當日借券賣出',ORG]], u:'張'},
  dt:{n:'當沖率', g:'auto', src:'dt', ds:'dt', rate:1, L:[['當沖率',BLU]], u:'%'},
  fi:{n:'外資買賣超', g:'auto', src:'fi', ds:'inst', flow:1, L:[['外資',BLU]], u:'張'},
  it:{n:'投信買賣超', g:'auto', src:'it', ds:'inst', flow:1, L:[['投信',PUR]], u:'張'},
  main:{n:'主力買賣超', g:'imp', src:'main', flow:1, L:[['主力',RED]], u:'張', re:/主力/},
  top10:{n:'十大券商買賣超', g:'imp', src:'top10', flow:1, L:[['十大券商',ORG]], u:'張', re:/十大|券商/},
  lend:{n:'借券餘額（全市場借出）', g:'imp', src:'lend', bal:1, L:[['借券餘額',GRN]], u:'張', re:/借券/},
};
function adCalc(c){                   // 收盤在當日區間的位置 × 成交量；計入跳空時，區間納入前一日收盤
  const mf = bars.map((b,i) => { const p = c.gap && i ? bars[i-1].c : null, h = p==null?b.h:Math.max(b.h,p), l = p==null?b.l:Math.min(b.l,p); return h>l ? ((b.c-l)-(h-b.c))/(h-l)*b.v/1000 : 0 });
  if(c.mode==='cmf'){ let a = 0, v = 0; return [mf.map((m,i) => { a += m; v += bars[i].v/1000; if(i>=c.n){ a -= mf[i-c.n]; v -= bars[i-c.n].v/1000 } return i>=c.n-1 && v>0 ? a/v : null })] }
  let q = 0; const ad = mf.map(m => q += m); if(c.mode==='ad') return [ad, ema(ad,c.n)];
  const f = ema(ad,c.f), w = ema(ad,c.s); return [f.map((v,i) => v==null||w[i]==null ? null : v-w[i])];
}
const ma5 = a => { const o = []; return a.map(v => { if(v==null) return null; o.push(v); if(o.length>5) o.shift(); return o.length===5 ? o.reduce((x,y) => x+y,0)/5 : null }) };
function chipParts(D, c){              // 籌碼一律有兩組：單日柱狀，以及餘額、累計或 5 日平均的折線
  const v = chipVals(c), col = D.L[0][1]; let q = 0, last = null;
  const cum = () => v && v.map(x => x==null ? null : q += x), dif = () => v && v.map(x => { if(x==null) return null; const r = last==null ? null : x-last; last = x; return r });
  const A = D.bal ? [[D.L[0][0],col,'line','right',0,v],['單日增減',col,'hist','ov',1,dif()]] : D.flow ? [[D.L[0][0]+'單日',col,'hist','right',1,v],['累計',col,'line','ov',0,cum()]] : [[D.L[0][0],col,'hist','right',0,v],['5日均',D.rate?ORG:BLU,'line','right',0,v && ma5(v)]];
  return c.style==='both' ? A : A.filter(a => a[2]===c.style).map(a => [a[0],a[1],a[2],'right',a[4],a[5]]);
}
function kdj(o){ let K = 50, D = 50; const k = [], d = [], j = []; bars.forEach((b,i) => { if(i < o.n-1){ k.push(null); d.push(null); j.push(null); return } let h = -Infinity, l = Infinity; for(let q = i-o.n+1; q <= i; q++){ h = Math.max(h,bars[q].h); l = Math.min(l,bars[q].l) } const r = h>l ? (b.c-l)/(h-l)*100 : 50; K = (K*(o.sk-1)+r)/o.sk; D = (D*(o.sd-1)+K)/o.sd; k.push(K); d.push(D); j.push(3*K-2*D) }); return [k,d,j] }
function rsi(n){ let g = 0, l = 0; return bars.map((b,i) => { if(!i) return null; const d = b.c-bars[i-1].c, u = Math.max(d,0), w = Math.max(-d,0); if(i<=n){ g += u/n; l += w/n; if(i<n) return null } else { g = (g*(n-1)+u)/n; l = (l*(n-1)+w)/n } return g+l ? 100*g/(g+l) : 50 }) }
function dmi(o){
  const n = o.n, P = [], M = [], A = []; let tr = 0, p = 0, m = 0, adx = 0, c = 0;
  bars.forEach((b,i) => { if(!i){ P.push(null); M.push(null); A.push(null); return } const a = bars[i-1], up = b.h-a.h, dn = a.l-b.l, x = Math.max(b.h-b.l, Math.abs(b.h-a.c), Math.abs(b.l-a.c)), pd = up>dn&&up>0?up:0, md = dn>up&&dn>0?dn:0;
    if(i<=n){ tr += x; p += pd; m += md } else { tr += x-tr/n; p += pd-p/n; m += md-m/n } if(i<n){ P.push(null); M.push(null); A.push(null); return }
    const pi = tr?100*p/tr:0, mi = tr?100*m/tr:0, dx = pi+mi ? 100*Math.abs(pi-mi)/(pi+mi) : 0; P.push(pi); M.push(mi); c++; if(c<=n){ adx += dx/n; A.push(c===n?adx:null) } else { adx = (adx*(n-1)+dx)/n; A.push(adx) } });
  return [P,M,A];
}
/* 籌碼資料：每檔股票一份 {src:{日期秒:數值}}，存在瀏覽器資料庫 */
let chips = {d:{}}, chipMsg = '', subS = [];
const idb = new Promise(ok => { try{ const r = indexedDB.open('kd-chips',1); r.onupgradeneeded = () => r.result.createObjectStore('c'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) }catch{ ok(null) } });
const chipGet = async s => { const b = await idb; return b ? new Promise(ok => { const r = b.transaction('c').objectStore('c').get(s); r.onsuccess = () => ok(r.result||null); r.onerror = () => ok(null) }) : null };
const chipPut = async (s, v) => { const b = await idb; if(b) try{ b.transaction('c','readwrite').objectStore('c').put(v, s) }catch{} };
let chipSym = null;
async function loadChips(s){
  if(chipSym!==s){ const c = await chipGet(s); if(s!==sym) return; chipSym = s; if(c) chips = c; if(c) drawSubs() }
  if(chipFetch && pref.sub.on){ const need = [...new Set(pref.sub.list.map(x => SUBS[x.k].ds).filter(Boolean))]; if(need.length) await chipFetch(s, need) }
}
function chipVals(o){                 // 對齊到目前週期的每根 K 棒：餘額取期末，買賣超與賣出取加總
  const D = SUBS[o.k], m = chips.d[D.src] || {}, days = Object.keys(m).map(Number).sort((a,b) => a-b), out = Array(bars.length).fill(null); if(!days.length) return null; let j = 0;
  for(let i = 0; i < bars.length; i++){
    const a = Math.floor(bars[i].t/DAY)*DAY, e = pref.iv==='D' ? a+DAY : i+1<bars.length ? bars[i+1].t : Infinity; while(j < days.length && days[j] < a) j++; let q = j, s = null;
    while(q < days.length && days[q] < e){ s = D.bal ? m[days[q]] : (s||0)+m[days[q]]; q++ }
    out[i] = s==null ? null : D.rate ? (bars[i].v>0 ? s*1000/bars[i].v*100 : null) : s; if(!intraday) j = q;
  }
  return out;
}
const subFmt = u => v => u==='%' ? v.toFixed(1)+'%' : u==='r' ? v.toFixed(3) : u ? (Math.abs(v)>=1e8 ? (v/1e8).toFixed(2)+'億' : Math.abs(v)>=1e5 ? (v/1e4).toFixed(1)+'萬' : Math.round(v).toLocaleString('zh-TW')) : v.toFixed(1);
const subCfg = o => { const D = SUBS[o.k], r = {k:o.k, h:o.h||0, style:o.style||'both'}; for(const p of D.p||[]) r[p.k] = o[p.k]??p.d; return r };
const per = (v, c) => typeof v==='function' ? v(c) : v;
if(pref.sub.v!==2){ for(const x of pref.sub.list){ delete x.style; delete x.view } pref.sub.v = 2 }     // 舊設定改用柱狀加折線
function buildSubs(){                 // 設定改變時重建附圖窗格
  for(const x of subS) for(const s of x.S) chart.removeSeries(s); while(chart.panes().length > 1) chart.removePane(chart.panes().length-1); subS = [];
  subList().forEach((o,i) => { const D = SUBS[o.k], c = subCfg(o), u = per(D.u,c), f = subFmt(u), L = D.src ? chipParts(D,c) : per(D.L,c).map(l => [l[0],l[1],l[2]||'line',l[3]||'right',l[4]||0]), S = [], two = L.some(l => l[3]==='ov');
    for(const q of L.map((l,n) => n).sort((a,b) => (L[b][2]==='hist')-(L[a][2]==='hist'))){ const [,col,ty,sc] = L[q], one = q===0 && (D.src || L.length===1);   // 柱狀先畫，折線疊在上面
      const s = S[q] = chart.addSeries(ty==='hist' ? LC.HistogramSeries : LC.LineSeries, {...(ty==='hist' ? {color:col, priceLineVisible:false} : lineOpt(col, D.src||q===0&&L.length<3 ? 2 : 1)), lastValueVisible:!!one, priceScaleId:sc==='ov'?'ov':'right', priceFormat:{type:'custom', formatter:f, minMove:u==='r'?.001:.01}}, i+1);
      s.priceScale().applyOptions({scaleMargins:two && ty==='hist' ? {top:.34,bottom:.04} : {top:.24,bottom:.08}, borderVisible:false}) }
    for(const v of per(D.ref,c) || []) S[0].createPriceLine({price:v, color:alpha(C.mute,.6), lineWidth:1, lineStyle:2, axisLabelVisible:false, title:''});
    L.forEach((l,q) => { if(l[4] && !D.ref) S[q].createPriceLine({price:0, color:alpha(C.mute,.6), lineWidth:1, lineStyle:2, axisLabelVisible:false, title:''}) });
    subS.push({o, c, D, S, L, u, V:[]}) });
  const P = chart.panes(); if(P.length > 1){ const hs = subS.map(x => x.c.h||.24); P[0].setStretchFactor(1); subS.forEach((x,i) => P[i+1].setStretchFactor(hs[i])) }
  drawSubs(); subUi();
}
function drawSubs(){
  for(const x of subS){ const {D, c, S, L} = x; let V = D.src ? chipParts(D,c).map(l => l[5]) : D.calc(c); x.none = !V[0]; if(x.none) V = L.map(() => Array(bars.length).fill(null));
    x.V = V; S.forEach((s,i) => s.setData(pts(V[i]).map(p => p.value!=null && L[i][2]==='hist' ? {...p, color:alpha(L[i][4] ? (p.value>=0?C.up:C.down) : L[i][1], L.length>1 ? .55 : .85)} : p))) }
  subLegend();
}
function drawInd(){ if(!bars.length) return; drawMain(); drawSubs() }
let hoverI = null, subKey = '';
function subLegend(){
  const i = hoverI==null||!bars[hoverI] ? null : hoverI, P = chart.panes(), top = $('chart').getBoundingClientRect().top;
  const T = subS.map((x,n) => { const e = P[n+1] && P[n+1].getHTMLElement(), y = e ? Math.round(e.getBoundingClientRect().top-top) : 0, f = subFmt(x.u);
    return {x, n, y, v:x.L.map(([nm,col,,,sg],q) => { const a = x.V[q]||[]; let j = i; if(j==null){ j = a.length-1; while(j>0 && a[j]==null) j-- } return [`${nm} ${a[j]==null?'－':(sg&&a[j]>0?'+':'')+f(a[j])}`, sg&&a[j]!=null ? (a[j]>=0?C.up:C.down) : col] })} });
  const k = JSON.stringify([T.map(t => [t.y,t.v,t.x.c,t.x.none]),chipMsg]); if(k===subKey) return; subKey = k;
  const b = (t, path, f) => { const q = el('button', {title:t, ariaLabel:t, onclick:f}); q.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`; return q }, mv = (n, d) => { const l = pref.sub.list; [l[n],l[n+d]] = [l[n+d],l[n]]; savePref(); buildSubs() };
  $('subs').replaceChildren(...T.map(({x,n,y,v}) => { const D = x.D, ps = (D.p||[]).filter(p => !p.o && !p.b && (!p.when||p.when(x.c))).map(p => x.c[p.k]).join(', ');
    const e = el('div', {className:'sl'}, el('b', {textContent:D.n+(ps?`(${ps})`:'')}), ...v.map(([s,c]) => { const q = el('span', {textContent:s}); q.style.color = c; return q }));
    if(x.none) e.append(el('em', {textContent:sym===DEMO ? '示範資料沒有籌碼' : D.g==='imp' ? '尚無資料，請按參數圖示匯入' : chipMsg || (chipFetch ? '載入中' : '網頁版不能自動抓取，請用電腦版或匯入')}));
    else if(D.g==='auto' && chipMsg) e.append(el('em', {textContent:chipMsg}));
    if(!(dv && dv.step)) e.append(b('附圖參數','M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0', () => openPop('sub')), ...(n ? [b('往上移','M6 14l6-6 6 6',() => mv(n,-1))] : []), ...(n<subS.length-1 ? [b('往下移','M6 10l6 6 6-6',() => mv(n,1))] : []), b('關閉附圖','M7 7l10 10M17 7L7 17', () => { pref.sub.list.splice(n,1); savePref(); buildSubs() }));
    e.style.top = y+3+'px'; return e }));
}
addEventListener('pointerup', () => setTimeout(() => {   // 記住拖曳分隔線後的高度比例
  const P = chart.panes(); if(P.length!==subS.length+1 || !subS.length) return; const h = P[0].getHeight(); let ch = false; subS.forEach((x,i) => { const r = +(P[i+1].getHeight()/h).toFixed(3); if(Math.abs(r-(x.c.h||.24)) > .012){ x.o.h = x.c.h = r; ch = true } }); if(ch && !(dv && dv.step)) savePref(); subLegend(); poke();
}, 60));

/* ---------- 指標參數介面 ---------- */
const nInput = (v, a, b, f, t) => { const i = el('input', {type:'number', value:v, min:a, max:b, ariaLabel:t}); i.oninput = () => { const x = +i.value; if(i.value && x>=a && x<=b) f(x) }; i.onchange = () => { const x = Math.max(a, Math.min(b, +i.value||v)); i.value = x; f(x) }; return i };
const sel1 = (v, opts, f, t) => { const s = el('select', {ariaLabel:t, onchange(){ f(this.value) }}, ...opts.map(([a,b]) => el('option', {value:a, textContent:b}))); s.value = v; return s };
const redoMain = () => { savePref(); drawMain(); legend(); $('ma').setAttribute('aria-pressed', pref.ma.on); $('bb').setAttribute('aria-pressed', pref.bb.on); poke() };
function maUi(){
  $('ma').setAttribute('aria-pressed', pref.ma.on); $('bb').setAttribute('aria-pressed', pref.bb.on);
  $('malist').replaceChildren(...pref.ma.list.map((m,i) => el('div', {className:'mr'}, el('input', {type:'checkbox', checked:m.on, ariaLabel:'顯示', onchange(){ m.on = this.checked; redoMain() }}), sel1(m.type, [['SMA','SMA'],['EMA','EMA']], v => { m.type = v; redoMain() }, '類型'), nInput(m.n, 1, 500, v => { m.n = Math.round(v); redoMain() }, '期數'), el('input', {type:'color', value:m.color, ariaLabel:'顏色', oninput(){ m.color = this.value; redoMain() }}), sel1(m.w, [[1,'細'],[2,'中'],[3,'粗']], v => { m.w = +v; redoMain() }, '粗細'), el('button', {textContent:'刪除', onclick(){ pref.ma.list.splice(i,1); redoMain(); maUi() }}))));
  $('bbset').replaceChildren(el('label', {}, '期數', nInput(pref.bb.n, 2, 300, v => { pref.bb.n = Math.round(v); redoMain() }, '期數')), el('label', {}, '標準差倍數', Object.assign(nInput(pref.bb.k, .5, 5, v => { pref.bb.k = v; redoMain() }, '標準差倍數'), {step:.1})), el('label', {}, '顏色', el('input', {type:'color', value:pref.bb.color, oninput(){ pref.bb.color = this.value; redoMain() }})), el('label', {className:'ck'}, el('input', {type:'checkbox', checked:pref.bb.fill, onchange(){ pref.bb.fill = this.checked; redoMain() }}), '通道填色'));
}
$('maadd').onclick = () => { const l = pref.ma.list, C2 = ['#e08a00','#2f8cff','#d63fae','#12a67a','#9b5cf6','#e0474c','#0a93b5','#8a8d99']; l.push({type:'SMA', n:[5,10,20,60,120,240].find(n => !l.some(m => m.n===n)) || 30, color:C2.find(c => !l.some(m => m.color===c)) || C2[0], w:1, on:true}); pref.ma.on = true; redoMain(); maUi() };
$('ma').onclick = () => { if(!pref.ma.list.length) return openPop('ma'); pref.ma.on = !pref.ma.on; redoMain() };
$('bb').onclick = () => { pref.bb.on = !pref.bb.on; redoMain() };
function subUi(){
  $('sub').setAttribute('aria-pressed', pref.sub.on && !!pref.sub.list.length);
  const act = document.activeElement; if(act && $('sublist').contains(act) && act.type==='number') return;   // 正在輸入數字時不重畫
  const G = {tech:'技術指標', auto:chipFetch?'籌碼（自動更新）':'籌碼（電腦版自動更新，網頁版需匯入）', imp:'籌碼（需匯入資料）'}, out = [];
  for(const g in G){ out.push(el('h3', {textContent:G[g]}));
    for(const k in SUBS){ const D = SUBS[k]; if(D.g!==g) continue; const o = pref.sub.list.find(x => x.k===k), c = o && subCfg(o), re = () => { savePref(); buildSubs() };
      const row = el('div', {className:'sr'+(o?' on':'')}, el('label', {className:'ck'}, el('input', {type:'checkbox', checked:!!o, onchange(){ if(this.checked){ pref.sub.list.push({k}); pref.sub.on = true } else pref.sub.list = pref.sub.list.filter(x => x.k!==k); re(); loadChips(sym); if(pref.sub.list.length > 6) hint('附圖較多時每格會變矮，可拖曳分隔線調整高度') }}), D.n));
      if(o){ const s = el('div', {className:'ss'}); for(const p of D.p||[]) if(!p.when || p.when(c)) s.append(p.o ? sel1(c[p.k], p.o, v => { o[p.k] = v; re() }, D.n+p.t) : p.b ? el('label', {className:'ck'}, el('input', {type:'checkbox', checked:!!c[p.k], onchange(){ o[p.k] = this.checked?1:0; re() }}), p.t) : el('label', {}, p.t, nInput(c[p.k], p.a, p.hi, v => { o[p.k] = Math.round(v); re() }, D.n+p.t)));
        if(D.src) s.append(sel1(c.style, [['both','柱狀＋折線'],['hist','只看單日柱狀'],['line','只看折線']], v => { o.style = v; re() }, D.n+'圖形')); if(s.childNodes.length) row.append(s) }
      out.push(row) } }
  $('sublist').replaceChildren(...out);
}
$('sub').onclick = () => { if(dv && dv.step) dvClose(); if(!pref.sub.list.length) return openPop('sub'); pref.sub.on = !pref.sub.on; savePref(); buildSubs(); loadChips(sym) };
$('ck').replaceChildren(...Object.entries(SUBS).filter(([,D]) => D.src && !D.rate).sort((a,b) => (b[1].g==='imp')-(a[1].g==='imp')).map(([k,D]) => el('option', {value:k, textContent:D.n})));
function parseChip(text, D){          // 需有日期欄；數值欄優先找名稱相符的欄位，否則取日期後第一個數字欄
  let vc = -1, dc = 0; const out = {}; let n = 0;
  for(const l of text.replace(/^\uFEFF/,'').split(/\r?\n/)){ if(!l.trim()) continue; const c = cells(l, l.includes('\t')?'\t':','), i = c.findIndex(x => isFinite(pdate(x)) && /\D/.test(x) || /^(19|20)\d{6}$/.test(x));
    const N = x => { const s = (x??'').replace(/[, 張%+]/g,''); return s===''?NaN:+s };
    if(i<0){ const h = c.findIndex(x => /日期|時間|date/i.test(x)); if(h>=0){ dc = h; const j = c.findIndex((x,q) => q!==h && D.re && D.re.test(x)); vc = j>=0 ? j : c.findIndex((x,q) => q!==h && /買賣超|餘額|合計|數值|value/i.test(x)) } continue }
    const v = vc>=0 ? N(c[vc]) : c.map((x,q) => q===i?NaN:N(x)).find(isFinite); if(isFinite(v)){ out[Math.floor(pdate(c[i])/DAY)*DAY] = v; n++ } }
  return {out, n};
}
$('cgo').onclick = async () => {
  if(sym===DEMO) return $('cerr').textContent = '請先切換到真實股票，再匯入籌碼。'; const k = $('ck').value, D = SUBS[k], f = $('cfile').files[0], t = f ? await readFile(f) : $('cpaste').value, r = parseChip(t||'', D);
  if(!r.n) return $('cerr').textContent = '找不到「日期」和數值，請確認第一欄是日期。';
  chips.d[D.src] = {...chips.d[D.src], ...r.out}; chipSym = sym; await chipPut(sym, chips); if(!pref.sub.list.some(x => x.k===k)) pref.sub.list.push({k}); pref.sub.on = true; savePref(); buildSubs(); $('cfile').value = ''; $('cpaste').value = ''; $('cerr').textContent = `已匯入 ${sym} 的${D.n} ${r.n} 筆。`;
};

/* ---------- A/D 背離分析：判斷 ---------- */
// 一律用日線。轉折＝左 5 根、右 3 根內的最低（高）點；前後兩個轉折相隔 8～60 根；A/D 差距要超過 1 天均量才算背離
const DV = {L:5, R:3, near:8, far:60, back:40, adx:30};
function dvSeries(){
  const c = bars.map(b => b.c), v = bars.map(b => b.v/1000), [ad] = adCalc({mode:'ad', n:20, gap:1}), [pdi,mdi,adx] = dmi({n:14}); let q = 0;
  const tr = bars.map((b,i) => i ? Math.max(b.h-b.l, Math.abs(b.h-bars[i-1].c), Math.abs(b.l-bars[i-1].c)) : b.h-b.l);
  return {ad, obv:bars.map((b,i) => q += i ? Math.sign(b.c-bars[i-1].c)*v[i] : 0), pdi, mdi, adx, m20:sma(c,20), v20:sma(v,20), atr:sma(tr,14)};
}
function dvPivots(z, up){              // 到第 z 根為止看得到的轉折；最後 3 根創新低（高）時列為「形成中」
  const g = i => up ? -bars[i].h : bars[i].l, out = [];
  for(let i = Math.max(DV.L, z-DV.back-DV.far-5); i <= z; i++){
    let ok = true; for(let k = i-DV.L; k <= Math.min(z, i+DV.R) && ok; k++) if(k!==i && (k<i ? g(k)<=g(i) : g(k)<g(i))) ok = false;
    if(ok) out.push({i, p:up ? bars[i].h : bars[i].l, forming:i+DV.R > z});
  }
  return out;
}
function dvFind(S, z, up){             // up：頂背離；否則底背離。回傳最近一組，valid 表示之後收盤沒有再破（過）那個轉折
  const P = dvPivots(z, up), s = up ? -1 : 1; let first = null;
  for(const b of P.filter(p => p.i >= z-DV.back).reverse()){
    const A = P.filter(p => p.i<=b.i-DV.near && p.i>=b.i-DV.far); if(!A.length) continue;
    const a = A.reduce((x,y) => (y.p-x.p)*s <= 0 ? y : x), one = S.v20[b.i]||1, r = {up, a, b, beyond:(a.p-b.p)*s > 0, ad:(S.ad[b.i]-S.ad[a.i])*s/one, obv:(S.obv[b.i]-S.obv[a.i])*s/one};
    r.div = r.beyond && r.ad >= 1; r.valid = r.div; if(r.div) for(let k = b.i+1; k <= z; k++) if((bars[k].c-b.p)*s < 0) r.valid = false;
    if(r.div) return r; if(!first || r.beyond && !first.beyond) first = r;      // 沒有背離時，優先回報最接近背離的一組
  }
  return first;
}
function dvTurn(S, z, f){              // K 線確認：收盤站回月線，且越過轉折那天的另一端；頂背離相反
  const s = f.up ? -1 : 1, k = f.up ? bars[f.b.i].l : bars[f.b.i].h, c = bars[z].c; return {k, m:S.m20[z], a:(c-k)*s > 0, b:(c-S.m20[z])*s > 0};
}
const DVS = {up:'過去 5 年 250 檔台股出現 2,121 次頂背離：之後 20 日上漲機率 48%，平常是 49%，平均還比同期其他股票多漲 1.0%。所以頂背離只適合用來停止追價，不能單獨當賣出理由。',
  dn:'過去 5 年 250 檔台股出現 480 次底背離：之後 20 日上漲機率 53%，平常是 49%，但平均比同期其他股票少漲 0.8%，差距可能只是運氣。等 K 線轉強且 OBV 同步時（151 次）平均多漲 0.8%，也還不算明顯。所以底背離只當線索，不能單獨當買進理由。'};
const dvN = v => (v>0?'+':'')+subFmt('張')(v)+' 張', dvD = i => dstr(bars[i].t).slice(5).replace('-','/');
function dvSum(k, from, to){ const m = chips.d[k]; if(!m) return null; let s = 0, n = 0; for(let i = from; i <= to; i++){ const v = m[bars[i].t]; if(v!=null){ s += v; n++ } } return n ? s : null }
function dvLast(k, i){ const m = chips.d[k]; if(!m) return null; for(let j = i; j > i-8 && j >= 0; j--) if(m[bars[j].t]!=null) return {v:m[bars[j].t], i:j}; return null }
function dvAnalyse(){                  // 結論與七個步驟；st：1 支持、0 中性、-1 不支持、null 沒有資料
  const z = bars.length-1; if(z < 80) return {err:'日線不到 80 根，資料太短，無法判斷。'}; if(!bars.some(b => b.v>0)) return {err:'這檔資料沒有成交量，無法計算 A/D。'};
  const S = dvSeries(), F = [dvFind(S,z,false), dvFind(S,z,true)], rank = f => !f ? -1 : f.valid ? 1e6+f.b.i : f.div ? 1e3+f.b.i/1e4 : (f.beyond ? 1 : 0)+f.b.i/1e5, f = rank(F[0]) >= rank(F[1]) ? F[0] : F[1], g = f===F[0] ? F[1] : F[0];
  if(!f) return {err:'最近 60 個交易日沒有兩個可以比較的轉折點。'};
  const {up, a, b} = f, on = f.div, s = up ? -1 : 1, W = up ? '高點' : '低點', T = up ? '頂背離' : '底背離', hi = up ? '更高' : '更低', c = bars[z].c, A = S.atr[z], P = [], sup = on ? '，支持'+T : '', add = (k, t, st, look, now, why) => P.push({k, t, st, look, now, why});
  const lv = pullLevels(bars, pref.pv).lv, tv = dvTurn(S,z,f), near = lv && (up ? [['Avg POC',lv.poc],['Avg VAH',lv.vah],['Hi VAH',lv.hi]] : [['Avg POC',lv.poc],['Avg VAL',lv.val],['Lo VAL',lv.lo]]).map(([n,p]) => ({n, p:tick(p), d:Math.abs(p-b.p)})).sort((x,y) => x.d-y.d)[0];
  add('loc', '價格在不在關鍵位置', !near ? null : near.d<=A ? 1 : 0, `先看${W}有沒有落在成交量大的價位附近。${up?'上方':'下方'}的 POC、${up?'VAH':'VAL'} 是很多人成交過的地方，比較容易出現${up?'賣壓':'承接'}。`,
    near ? `${dvD(b.i)} 的${W} ${fmt(b.p)}，離最近的 ${near.n} ${fmt(near.p)} 有 ${fmt(rp(near.d))} 元；最近每天平均波動約 ${fmt(rp(A))} 元。` : '找不到足夠的轉折低點，算不出成交密集區。',
    !near ? '這一步先略過。' : near.d<=A ? '距離在一天的正常波動以內，算在關鍵價位'+(on?'，背離比較值得看。':'。') : '離關鍵價位有一段距離'+(on?'，這個背離的參考價值要打折。':'。'));
  const da = S.ad[b.i]-S.ad[a.i], dob = S.obv[b.i]-S.obv[a.i], one = S.v20[b.i], cmp = (v, r) => Math.abs(r)<1 ? '幾乎沒變' : v>0 ? '上升' : '下降';
  add('ad', 'A/D 有沒有和股價背離', on ? 1 : -1, `比較最近兩個主要${W}。股價創${hi}的${W}，A/D 卻沒有跟著${up?'創高':'破底'}，就是${T}，代表${up?'上漲時收盤越來越收不到高點':'下跌時收盤位置在改善'}。`,
    `股價${W}：${dvD(a.i)} ${fmt(a.p)}，${dvD(b.i)} ${fmt(b.p)}（${b.p>a.p?'較高':b.p<a.p?'較低':'相同'}）。A/D 同期間${da>0?'上升':'下降'} ${subFmt('張')(Math.abs(da))} 張，約 ${Math.abs(da/one).toFixed(1)} 天的均量。`,
    !on ? (!f.beyond ? `股價沒有創${hi}的${W}，所以不算${T}。` : `股價創了${hi}的${W}，${f.ad>0?`A/D 雖然${up?'降低':'墊高'}，但差距不到一天均量，太小，不算背離。`:'A/D 也往同一個方向走，沒有背離。'}`) : `股價創${hi}的${W}，A/D 反而${up?'降低':'墊高'}，${T}成立${b.forming?'，但這個轉折還不滿 3 天，尚未確認':''}。${f.valid?'':`不過之後收盤又${up?'突破':'跌破'}這個${W}，背離已經失效。`}`);
  add('obv', 'OBV 有沒有一起轉向', f.obv>=1 ? 1 : f.obv<=-1 ? -1 : 0, `OBV 只看當天漲或跌，算法和 A/D 不同。兩個都${up?'轉弱':'轉強'}比較可信，只有一個就先觀察。`,
    `同樣兩個${W}之間，OBV ${cmp(dob,f.obv)}（${dvN(dob)}）。`, f.obv>=1 ? `OBV ${up?'走弱':'走強'}${sup}。` : f.obv<=-1 ? `OBV ${up?'走強':'走弱'}${on?`，沒有和 A/D 同步，不支持${T}`:''}。` : 'OBV 差距太小，看不出方向。');
  const fi = dvSum('fi',a.i+1,z), it = dvSum('it',a.i+1,z), inst = fi==null&&it==null ? null : (fi||0)+(it||0), days = z-a.i, big = inst==null ? 0 : Math.abs(inst)/S.v20[z], i5 = inst==null ? null : (dvSum('fi',z-4,z)||0)+(dvSum('it',z-4,z)||0);
  add('inst', '法人有沒有真的在'+(up?'賣':'買'), inst==null ? null : big<1 ? 0 : inst*s>0 ? 1 : -1, `A/D 是用價格和成交量推估，不知道是誰在買賣。所以要對照外資和投信，看是否真的有大資金在${up?'賣':'買'}。`,
    inst==null ? '還沒有外資、投信資料。' : `從 ${dvD(a.i)} 之後到現在 ${days} 天，外資 ${dvN(fi||0)}、投信 ${dvN(it||0)}，合計 ${dvN(inst)}；其中最近 5 天 ${dvN(i5)}。`,
    inst==null ? '這一步沒有資料，不列入判斷。' : big<1 ? '合計不到一天的均量，法人沒有明顯方向。' : inst*s>0 ? `法人${up?'賣超':'買超'}${sup}。` : `法人整段是${up?'買超':'賣超'}${on?`，和${T}方向相反`:''}。`+(i5*s>0?`最近 5 天已轉為${up?'賣超':'買超'}，可以繼續追蹤。`:''));
  const m0 = dvLast('mb',a.i), m1 = dvLast('mb',z), mg = m0&&m1&&m0.v>0 ? (m1.v/m0.v-1)*100 : null, ms = mg==null ? null : up ? (mg>=3?1:mg<=-3?-1:0) : (mg<=-3?1:mg>=3?-1:0);
  add('margin', '融資是增加還是減少', ms, `融資多半是散戶借錢買股票。${up?'股價在高檔、A/D 轉弱，融資卻增加，代表籌碼可能轉到散戶手上。':'A/D 上升而融資減少，籌碼通常較乾淨；兩個一起增加，就要小心只是散戶追價。'}`,
    mg==null ? '還沒有融資資料，或這檔不能融資。' : `融資餘額從 ${dvD(m0.i)} 的 ${subFmt('張')(m0.v)} 張，變成 ${dvD(m1.i)} 的 ${subFmt('張')(m1.v)} 張（${pct(mg)}）。`,
    ms==null ? '這一步沒有資料，不列入判斷。' : ms>0 ? (up?`融資增加${sup}。`:'融資減少，籌碼較乾淨。') : ms<0 ? (up?'融資減少，籌碼沒有惡化。':'融資增加，要小心是散戶在接。') : '變化不到 3%，影響不大。');
  const ax = S.adx[z], pd = S.pdi[z], md = S.mdi[z], ag = (md-pd)*s>0;
  add('adx', '原本的趨勢會不會太強', ax>=DV.adx&&ag ? -1 : !ag||ax<20 ? 1 : 0, `ADX 看趨勢強弱，+DI 和 -DI 看方向。原本的${up?'漲勢':'跌勢'}還很強時，背離容易失敗。`,
    `ADX ${ax.toFixed(1)}，+DI ${pd.toFixed(1)}，-DI ${md.toFixed(1)}，目前${pd>=md?'多方':'空方'}較強。`, ax>=DV.adx&&ag ? `ADX 超過 ${DV.adx}，${up?'漲勢':'跌勢'}仍然很強，不適合急著${up?'放空或猜頭':'猜底'}。` : !ag ? `目前${up?'空方':'多方'}較強${on?'，原本的趨勢已經減弱':''}。` : ax<20 ? '原本的趨勢不強，背離比較有機會發揮。' : `${up?'漲勢':'跌勢'}還在，但不算很強。`);
  const tn = tv.a&&tv.b ? 1 : tv.a||tv.b ? 0 : -1, k1 = Math[up?'min':'max'](tv.k, tv.m);
  add('turn', `K 線有沒有真的轉${up?'弱':'強'}`, tn, `前面都是線索，最後要等價格自己確認。兩個條件：收盤${up?'跌破':'站上'}月線（20 日均線），也${up?'跌破':'越過'}${W}那天 K 棒的${up?'最低':'最高'}價。`,
    `收盤 ${fmt(c)}。月線 ${fmt(rp(tv.m))}（${tv.b?'已':'未'}${up?'跌破':'站上'}），${dvD(b.i)} 的${up?'最低':'最高'}價 ${fmt(tv.k)}（${tv.a?'已':'未'}${up?'跌破':'越過'}）。`, tn>0 ? `兩個條件都成立，價格已經轉${up?'弱':'強'}。` : tn===0 ? '只成立一個，還在確認中。' : `都還沒成立，價格沒有轉${up?'弱':'強'}。`);
  const O = P.filter(p => p.k!=='ad'), yes = O.filter(p => p.st===1).length, no = O.filter(p => p.st===-1).length, have = O.filter(p => p.st!=null).length, R = {f, P, yes, no, have, T, up, z, ok:k1, bad:b.p}, X = fmt(rp(k1)), Y = fmt(b.p), tail = '其他 6 項有 '+yes+' 項支持'+(no?`、${no} 項相反`:'')+(have<6?`、${6-have} 項沒有資料`:'')+'。';
  if(!on){ R.head = '目前沒有明顯背離'; R.sum = `最近兩個主要${W}（${dvD(a.i)}、${dvD(b.i)}）：`+P[1].why; R.act = '不需要因為 A/D 做任何動作，照你原本的規則就好。之後股價破前低而 A/D 沒破，或創新高而 A/D 沒跟上，再回來看。'; R.ok = R.bad = null }
  else if(!f.valid){ R.head = `${T}已經失效`; R.sum = `${dvD(b.i)} 出現過${T}，但之後收盤又${up?'突破':'跌破'} ${Y}，原本的${up?'漲勢':'跌勢'}還在延續。`; R.act = up ? '這個訊號不用再理會，照你原本的規則續抱或停利。' : '不要用這個背離當買進或攤平的理由，等下一個低點再重新判斷。'; R.ok = R.bad = null }
  else if(up){ R.head = tn>0 ? '頂背離，價格也轉弱' : '頂背離，但價格還沒轉弱'; R.sum = `${b.forming?'高點還不滿 3 天，尚未確認。':''}${tail}`; R.act = tn>0 ? `先不要加碼。要不要減碼，看你原本的減碼規則有沒有觸發。收盤站回 ${Y} 以上，背離就失效。` : `先不要追價或加碼，但不必只因為這個訊號賣出。收盤跌破 ${X} 才算轉弱；收盤突破 ${Y}，背離就失效。` }
  else { const good = tn>0 && yes>=4 && no<=1 && P[2].st===1; R.head = good ? '底背離，條件較完整' : tn>0 ? '底背離已轉強，但其他條件不足' : '底背離，但價格還沒轉強'; R.sum = `${b.forming?'低點還不滿 3 天，尚未確認。':''}${tail}`;
    R.act = good ? `可以列入優先觀察，再用你的進場規則確認。收盤跌破 ${Y}，背離就失效。` : tn>0 ? `先觀察，不建議只靠這個訊號進場。收盤跌破 ${Y}，背離就失效。` : `先觀察，不急著進場。收盤站上 ${X} 才算轉強；跌破 ${Y}，背離就失效。` }
  if(on && g && g.valid && f.valid) R.sum += `另外 ${dvD(g.b.i)} 也有${g.up?'頂':'底'}背離，兩個方向互相矛盾，訊號要再打折。`;
  return R;
}

/* ---------- A/D 背離分析：結論卡與逐步導讀 ---------- */
let dv = null;                         // {R 結果, step 0=結論 1~7=導讀 8=總結, prim 附圖標示}
const DVP = {ad:[{k:'ad',mode:'ad',gap:1}], obv:[{k:'ad',mode:'ad',gap:1},{k:'obv'}], inst:[{k:'fi'},{k:'it'}], margin:[{k:'margin'}], adx:[{k:'dmi'}]};
const subList = () => dv && dv.step ? (dv.step<8 && dv.R.P ? DVP[dv.R.P[dv.step-1].k] || [] : []) : pref.sub.on ? pref.sub.list : [];
const dvMark = (q, f) => q.st==null ? ['?','沒資料','m'] : f.div ? {1:['✓','支持','ok'], 0:['–','中性','m'], '-1':['✕','不支持','no']}[q.st] :
  q.k==='ad' ? ['–','沒有背離','m'] : q.k==='loc' ? (q.st ? ['✓','在附近','ok'] : ['–','不在附近','m']) : !q.st ? ['–','中性','m'] : (q.st>0)===!f.up ? ['▲','偏多','y'] : ['▼','偏空','n'];
function dvShow(){
  const R = dv.R, B = $('dvb'), s = dv.step, p = (t, c) => el('p', {textContent:t, className:c||''}), btn = (t, f, c) => el('button', {textContent:t, onclick:f, className:c||''}); $('dv').hidden = false; $('dvrun').setAttribute('aria-pressed', !s); $('dvtour').setAttribute('aria-pressed', !!s);
  $('dvt').textContent = `${sym}・${s ? (s<8 ? `逐步解讀 ${s}／7` : '逐步解讀・總結') : 'A/D 背離分析'}`;
  if(R.err) return B.replaceChildren(p(R.err));
  const list = () => el('ol', {className:'dvl'}, ...R.P.map((q,i) => { const [m,t,c] = dvMark(q, R.f); return el('li', {}, el('button', {title:'看這一步的說明', onclick:() => dvStep(i+1)}, el('i', {textContent:m, className:c}), el('span', {textContent:q.t}), el('small', {textContent:t}))) }));
  if(s && s<8){ const q = R.P[s-1], [m,t,c] = dvMark(q, R.f);
    B.replaceChildren(el('h3', {textContent:`${s}. ${q.t}`}), el('h4', {textContent:'看什麼'}), p(q.look), el('h4', {textContent:'現在的狀況'}), p(q.now), el('div', {className:'dvr '+c}, el('b', {textContent:`${m} ${t}`}), p(q.why)),
      el('div', {className:'row'}, btn('上一步', () => dvStep(s-1)), btn(s===7?'看總結':'下一步', () => dvStep(s+1), 'pri'), btn('回到結論', () => dvStep(0)))); }
  else B.replaceChildren(el('h3', {textContent:R.head}), p(R.sum), el('div', {className:'dvr'}, el('b', {textContent:'建議'}), p(R.act)), list(),
      ...(R.f.div ? [el('p', {textContent:R.up ? DVS.up : DVS.dn, className:'dvh'})] : []), p(`日線資料到 ${dstr(daily.at(-1).t)}${dv.msg?'；'+dv.msg:''}。這是依固定規則算出的解讀，買賣仍由你決定。`, 'dvh'),
      el('div', {className:'row'}, btn(s?'再看一次步驟':'一步一步帶我看', () => dvStep(1), 'pri'), btn(s?'回到原本畫面':'關閉', s ? () => dvStep(0) : dvClose)));
  B.scrollTop = 0;
}
function dvPrim(){                     // 附圖上標出同樣兩個轉折；法人、融資標出累計區間
  if(!dv || !dv.step || dv.step>7 || !dv.R.P) return; const {a,b} = dv.R.f, key = dv.R.P[dv.step-1].k, ta = bars[a.i].t, tb = bars[b.i].t;
  for(const x of subS){ const n = key==='inst'||key==='margin'||key==='adx', S = x.S[0], V = () => x.V[0]||[];
    S.attachPrimitive({updateAllViews(){}, paneViews:() => [{zOrder:() => 'top', renderer:() => ({draw:t => t.useMediaCoordinateSpace(({context:q, mediaSize:M}) => { if(!dv) return; const i = idx(ta), j = idx(tb), x0 = xAt(i), x1 = xAt(j); q.save();
      if(n){ q.fillStyle = alpha(C.acc,.1); if(key!=='adx') q.fillRect(x0, 0, xAt(bars.length-1)-x0, M.height) }
      else { const y0 = S.priceToCoordinate(V()[i]), y1 = S.priceToCoordinate(V()[j]); if(y0!=null && y1!=null) dvLine(q, x0, y0, x1, y1) } q.restore() })})}]}) }
}
function dvLine(q, x0, y0, x1, y1){ q.strokeStyle = q.fillStyle = '#ff7a00'; q.lineWidth = 3; q.setLineDash([]); q.beginPath(); q.moveTo(x0,y0); q.lineTo(x1,y1); q.stroke(); for(const [x,y] of [[x0,y0],[x1,y1]]){ q.beginPath(); q.arc(x,y,5,0,7); q.fill() } }
function paintDV(ctx, W){              // 主圖：兩個轉折的連線，以及轉強（弱）價與失效價
  if(!dv || !dv.R.P) return; const {f, ok, bad} = dv.R, x = p => xAt(idx(dv.t[p])), y0 = yAt(f.a.p), y1 = yAt(f.b.p); if(y0==null||y1==null) return; ctx.save();
  const k = dv.step && dv.step<8 ? dv.R.P[dv.step-1].k : ''; if(k==='inst'||k==='margin'){ ctx.fillStyle = alpha(C.acc,.08); ctx.fillRect(x(0), 0, xAt(bars.length-1)-x(0), paneH()) }
  dvLine(ctx, x(0), y0, x(1), y1); ctx.font = '600 13px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif'; ctx.textAlign = 'center';
  const lvl = ok!=null && (!k || k==='turn'); for(const [q,p,y] of [[0,f.a.p,y0],[1,f.b.p,y1]]){ if(q && lvl) continue; const s = fmt(p), w = ctx.measureText(s).width, Y = y+(f.up?-14:24); ctx.fillStyle = alpha(C.bg,.88); ctx.fillRect(x(q)-w/2-4, Y-13, w+8, 18); ctx.fillStyle = '#ff7a00'; ctx.fillText(s, x(q), Y) }
  if(lvl) for(const [p,t,c] of [[ok, dv.R.up?'轉弱確認':'轉強確認', dv.R.up?C.down:C.up],[bad,'背離失效',C.mute]]){ const y = yAt(p); if(y==null) continue; ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash([6,4]); ctx.beginPath(); ctx.moveTo(x(1),y); ctx.lineTo(W,y); ctx.stroke(); ctx.setLineDash([]); ctx.textAlign = 'left'; const s = `${t} ${fmt(rp(p))}`, w = ctx.measureText(s).width, X = Math.min(x(1)+12, W-w-10), up = (p===bad)===!!dv.R.up; ctx.fillStyle = alpha(C.bg,.88); ctx.fillRect(X-4, up?y-20:y+4, w+8, 18); ctx.fillStyle = c; ctx.fillText(s, X, up?y-6:y+17) }
  ctx.restore();
}
function dvStep(n){
  if(!dv || !dv.R.P) return dv && dvShow(); const was = dv.step; dv.step = n;
  if(n && !was){ if(pref.iv!=='D' && !intraday){ dv.iv = pref.iv; pref.iv = 'D'; show() } dv.view = ts.getVisibleLogicalRange();
    const {a} = dv.R.f, W = ts.width(), L = bars.length-1, pad = 12, room = W > 900 ? 1-450/W : .92; ts.setVisibleLogicalRange({from:Math.max(-60, L+pad-(L+pad-a.i)/room), to:L+pad}); chart.priceScale('right').applyOptions({autoScale:true}) }
  if(n || was){ buildSubs(); dvPrim() }
  if(!n && was) dvBack(); dvShow(); poke();
}
function dvBack(){ if(dv.iv){ pref.iv = dv.iv; dv.iv = null; savePref(); show() } else if(dv.view) ts.setVisibleLogicalRange(dv.view); dv.view = null }
function dvClose(){ if(!dv) return; const was = dv.step, d = dv; if(was) dvBack(); dv = null; $('dv').hidden = true; $('dvrun').setAttribute('aria-pressed', false); $('dvtour').setAttribute('aria-pressed', false); if(was) buildSubs(); poke() }
function dvCalc(){ const R = intraday ? {err:'背離分析只支援日線資料。'} : withDaily(sym, dvAnalyse); dv = {...dv, R, t:R.f ? [daily[R.f.a.i].t, daily[R.f.b.i].t] : null} }
async function dvRun(tour){
  if(dv && !!dv.step===tour) return dvClose(); if(dv) return dvStep(tour?1:0);
  openPop(null); setTool('cursor'); const s = sym, me = dv = {step:0, R:{err:'正在讀取法人與融資資料'}}; dvShow(); $('dv').scrollTop = 0;
  if(chipFetch && s!==DEMO){ if(chipSym!==s){ const c = await chipGet(s); if(s!==sym || dv!==me) return; if(chipSym!==s && c){ chips = c; chipSym = s } } for(let i = 0; i < 60 && chipBusyNow(); i++) await new Promise(r => setTimeout(r,250)); if(s!==sym || dv!==me) return; await chipFetch(s, ['inst','margin']) }
  if(s!==sym || dv!==me) return; dvCalc(); dv.msg = s!==DEMO && chipMsg ? chipMsg : ''; if(tour && dv.R.P) dvStep(1); else { dvShow(); poke() }
}
$('dvrun').onclick = () => dvRun(false); $('dvtour').onclick = () => dvRun(true); $('dvx').onclick = dvClose;

/* ---------- 自動行情與到價提醒 ---------- */
const twNow = () => new Date(Date.now()+8*3600e3), ymd = d => d.toISOString().slice(0,10), utc = s => Date.parse(s+'T00:00:00Z')/1000;
const live = s => { $('live').textContent = s };
function withDaily(s, f){            // 提醒一律以日線計算
  const k = [bars, pref.iv, intraday, step, foreign]; bars = s===sym ? daily : store.get('bars:'+s, []).map(([t,o,h,l,c,v]) => ({t,o,h,l,c,v})); foreign = s===sym ? null : bars; pref.iv = 'D'; intraday = false; step = DAY;
  try{ return f() } finally { [bars, pref.iv, intraday, step, foreign] = k }
}
async function candles(c, from){
  const end = ymd(twNow()), rows = (d, f) => (d||[]).map(f).filter(x => x.slice(1,5).every(v => v>0));
  if(!hasKey){                        // 免金鑰：FinMind 盤後日線
    const j = await api(`fm/price?s=${c}&from=${from}&to=${end}`); if(j.status && j.status!==200){ const e = Error('FinMind 暫時無法提供資料：'+(j.msg||j.status)); e.code = j.status; throw e }
    return rows(j.data, x => [utc(x.date.slice(0,10)), x.open, x.max, x.min, x.close, x.Trading_Volume||0]);
  }
  const out = []; let a = from;       // 富果：單次查詢須小於一年，分段抓
  while(a <= end){
    const b = [ymd(new Date(Date.parse(a)+360*864e5)), end].sort()[0];
    try{ const j = await api(`candles?s=${c}&from=${a}&to=${b}`); out.push(...rows(j.data, x => [utc(x.date.slice(0,10)), x.open, x.high, x.low, x.close, x.volume||0])) }
    catch(e){ if(e.code!==404) throw e }
    a = ymd(new Date(Date.parse(b)+864e5));
  }
  return out;
}
async function nameOf(c){ if(hasKey) try{ return (await api('quote?s='+c)).name||'' }catch(x){ if(x.code!==404) throw x } const j = await api('fm/name?s='+c); return j.data?.[0]?.stock_name||'' }
function merge(s, rows){
  if(!rows.length) return; const m = new Map(store.get('bars:'+s, []).map(b => [b[0], b])); for(const b of rows) m.set(b[0], b);
  const all = [...m.values()].sort((a,b) => a[0]-b[0]); if(!store.set('bars:'+s, all)) live('瀏覽器空間不足，股價沒有存下來，請移除不用的商品。');
  if(s!==sym) return;
  daily = all.map(([t,o,h,l,c,v]) => ({t,o,h,l,c,v})); const r = ts.getVisibleLogicalRange(), n = bars.length; agg();
  if(!n) return show();
  candle.setData(bars.map(b => ({time:b.t, open:b.o, high:b.h, low:b.l, close:b.c}))); drawVol();
  if(r){ const k = r.to > n-1 ? bars.length-n : 0; ts.setVisibleLogicalRange({from:r.from+k, to:r.to+k}) }
  legend(); if(dv && dv.R.P && !dv.step){ dvCalc(); dvShow() } if(!drag && !draft) ui(); poke();
}
async function history(s){
  const c = code(s); if(!c || !ready) return false; const b = store.get('bars:'+s, []), last = b.length ? b.at(-1)[0] : 0;
  try{ merge(s, await candles(c, ymd(new Date(((last||Date.now()/1000-5*365*DAY)-10*DAY)*1000)))); return true }catch(e){ live(e.message); return false }
}
async function quote(s){
  const c = code(s), q = await api('quote?s='+c); if(!q.date || !(q.openPrice>0) || !(q.closePrice>0)) return;
  quoteAt[s] = q.lastUpdated ? new Date(q.lastUpdated/1000).toLocaleString('zh-TW', {timeZone:'Asia/Taipei', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false}) : q.date;
  merge(s, [[utc(q.date), q.openPrice, q.highPrice, q.lowPrice, q.closePrice, (q.total?.tradeVolume||0)*1000]]); check(s, q.closePrice);
}
function check(s, price){
  if(s===sym && (drag || draft)) return;
  const mine = s===sym, o = mine ? null : store.get('draw:'+s); const list = mine ? items : o ? o.items : []; let touched = false;
  for(const d of list) if(d.alert){
    const v = withDaily(s, () => nowVal(d)); if(v==null) continue; const side = Math.sign(price-v);
    if(d.side==null){ if(side){ d.side = side; touched = true } continue }
    if(side!==d.side){ d.alert = false; d.side = null; touched = true; fire(s, d, price, v) }
  }
  if(!touched) return;
  if(mine) changed(); else { o.updated = Date.now(); o.dirty = true; store.set('draw:'+s, o) }
}
const sideOf = d => { const v = withDaily(sym, () => nowVal(d)); return v==null ? null : Math.sign(daily.at(-1).c-v)||null };
let chipKey = '';
onPaint = () => {                      // 提醒說明常駐，拖曳線條時數字同步更新
  const on = hideAll ? [] : items.filter(d => d.alert), last = daily.at(-1); let show = on.filter(d => d.id===sel); if(!show.length) show = on.slice(-3);
  const T = show.map(d => { const v = withDaily(sym, () => nowVal(d)), n = d.type==='frvp' ? '固定範圍 POC' : d.text||TNAME[d.type]; return {d, s:v==null ? `${n}：沒有延伸到今天，提醒暫停` : `${n}：價格穿越 ${fmt(rp(v))} 時會提醒，距現價 ${pct((v/last.c-1)*100)}`} });
  const more = on.length-show.length, k = sel+more+T.map(t => t.d.id+t.d.color+t.s).join(); if(k===chipKey) return; chipKey = k;
  queueMicrotask(() => $('alerts').replaceChildren(...T.map(({d,s}) => { const i = el('i'); i.style.background = d.color; return el('div', {className:d.id===sel?'on':''}, el('button', {title:'選取這條線', onclick(){ sel = d.id; ui(); poke() }}, i, s), el('button', {textContent:'關閉', ariaLabel:'關閉這個提醒', onclick(){ const x = items.find(q => q.id===d.id); if(x){ push(); x.alert = false; x.side = null; changed() } }})) }), ...(more>0 && !on.some(d => d.id===sel) ? [el('div', {}, el('button', {textContent:`另有 ${more} 個提醒，請看畫線清單`, onclick(){ if($('panel').hidden) $('side').click() }}))] : [])));
};
let ac = null; const beepReady = () => { try{ ac = ac || new AudioContext(); ac.resume() }catch{} };
function fire(s, d, price, v){
  const up = d.side===null && price>=v, msg = `現價 ${fmt(price)}，${up?'向上觸及':'向下觸及'}${d.type==='frvp'?'固定範圍 POC':d.text||TNAME[d.type]} ${fmt(rp(v))}`;
  const log = store.get('alog', []); log.unshift({s, msg, at:Date.now()}); store.set('alog', log.slice(0,30)); drawLog(); hint(s+' '+msg);
  try{ if(Notification.permission==='granted'){ const n = new Notification(s+' 到價', {body:msg, requireInteraction:true}); n.onclick = () => { focus(); if(sym!==s) load(s); n.close() } } }catch{}
  try{ if(ac) for(const i of [0,1,2]){ const g = ac.createGain(), w = ac.createOscillator(), t = ac.currentTime+i*.25; w.frequency.value = 880; g.gain.setValueAtTime(.15,t); g.gain.exponentialRampToValueAtTime(.001,t+.2); w.connect(g).connect(ac.destination); w.start(t); w.stop(t+.2) } }catch{}
}
const drawLog = () => $('alog').replaceChildren(...store.get('alog', []).slice(0,8).map(a => el('li', {textContent:`${new Date(a.at).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}　${a.s}：${a.msg}`})));
const CH = {margin:j => ({mb:j.map(x => [x.date,x.MarginPurchaseTodayBalance]), sb:j.map(x => [x.date,x.ShortSaleTodayBalance])}),
  sbl:j => ({lb:j.map(x => [x.date,x.SBLShortSalesCurrentDayBalance/1000]), ls:j.map(x => [x.date,x.SBLShortSalesShortSales/1000])}), dt:j => ({dt:j.map(x => [x.date,x.Volume/1000])}),
  inst:j => ({fi:j.filter(x => x.name==='Foreign_Investor').map(x => [x.date,(x.buy-x.sell)/1000]), it:j.filter(x => x.name==='Investment_Trust').map(x => [x.date,(x.buy-x.sell)/1000])})};
let chipBusy = ''; const chipBusyNow = () => chipBusy===sym;
chipFetch = async (s, need) => {        // FinMind 盤後籌碼，只補抓缺的日期，一小時內不重複查
  const c = code(s), z = bars.length && daily[0]; if(!c || !z || chipBusy===s) return; chipBusy = s;
  try{
    for(const ds of need){ chips.m = chips.m || {}; const m = chips.m[ds] || {}, first = ymd(new Date(z.t*1000)); if(m.at > Date.now()-3600e3 && m.from<=first) continue;
      const from = m.to && m.from<=first ? ymd(new Date(Date.parse(m.to)-7*864e5)) : first; chipMsg = '籌碼下載中'; subLegend();
      const j = await api(`fm/chip?ds=${ds}&s=${c}&from=${from}&to=${ymd(twNow())}`); if(s!==sym) return; if(j.status && j.status!==200) throw Error('FinMind：'+(j.msg||j.status));
      const R = CH[ds](j.data||[]); let to = m.to||from; for(const k in R){ chips.d[k] = chips.d[k]||{}; for(const [d,v] of R[k]) if(isFinite(v)){ chips.d[k][utc(d.slice(0,10))] = v; if(d>to) to = d.slice(0,10) } }
      chips.m[ds] = {at:Date.now(), from:first, to}; chipMsg = (j.data||[]).length || m.to ? '' : '這檔查無籌碼資料'; chipSym = s; await chipPut(s, chips); drawSubs() }
  }catch(e){ chipMsg = '籌碼更新失敗：'+e.message; subLegend() } finally { chipBusy = '' }
};
const isOpen = () => { const n = twNow(), m = n.getUTCHours()*60+n.getUTCMinutes(); return n.getUTCDay()%6 && m>=535 && m<=820 };
let ticking = false, calls = [], hasKey = false;
const count = w => w.reduce((a,s) => a+((s===sym?items:store.get('draw:'+s)?.items)||[]).filter(d => d.alert).length, 0);
async function pollQuotes(){
  if(!ready || ticking) return; ticking = true;
  try{
    const watch = syms().filter(s => code(s) && (s===sym || (store.get('draw:'+s)?.items||[]).some(d => d.alert))).sort((a,b) => (b===sym)-(a===sym));
    if(!hasKey){                      // 沒有即時報價：每小時檢查一次盤後日線，以收盤價判斷提醒
      let okAll = true;
      for(const s of watch){ if((due[s]||0) > Date.now()) continue; due[s] = Date.now()+3600e3; if(!await history(s)){ okAll = false; break } const b = store.get('bars:'+s, []).at(-1); if(b) check(s, b[4]) }
      if(okAll) live(`盤後日線（FinMind，免金鑰）。每小時檢查一次，提醒以收盤價判斷。提醒中 ${count(watch)} 條。${hosted ? '' : '設定富果金鑰後可改用盤中報價。'}`); return;
    }
    for(const s of watch){
      const n = Date.now(); calls = calls.filter(t => n-t < 60000); if(calls.length>=45) break;
      if((due[s]||0) > n) continue; calls.push(n); due[s] = n + (isOpen() ? (s===sym?15e3:60e3) : 600e3);
      try{ await quote(s) }catch(e){ live(e.message); if(e.code!==404) return; continue }
    }
    live(`${isOpen()?'盤中，每 15 秒更新目前股票':'非交易時段，每 10 分鐘檢查一次'}。提醒中 ${count(watch)} 條。`);
  } finally { ticking = false }
}
setInterval(pollQuotes, 3000); setInterval(() => ready && loadChips(sym), 600e3);
async function boot(){
  drawLog(); const nb = $('noti'), pn = () => { nb.hidden = !window.Notification || Notification.permission!=='default' }; pn(); nb.onclick = async () => { beepReady(); await Notification.requestPermission(); pn() };
  try{ hasKey = (await api('status')).key }catch(e){ return live(e.message) }
  ready = true; if(hasKey) await history(sym); pollQuotes();
}
addEventListener('pointerdown', beepReady, {once:true});
$('refresh').onclick = async () => { live('更新中'); due[sym] = 0; if(hasKey) await history(sym); pollQuotes() };
$('addb').onclick = () => { $('aerr').textContent = ''; $('dadd').showModal(); $('code').select() };
$('keyb').hidden = hosted;            // 富果金鑰只給電腦版用，不放在公開網址的瀏覽器儲存空間
$('keyb').onclick = () => { $('kerr').textContent = ''; $('akey').value = ''; $('keydel').hidden = !hasKey; $('dkey').showModal() };
for(const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
$('fadd').onsubmit = async e => {
  e.preventDefault(); const c = $('code').value.trim().toUpperCase(), er = $('aerr'), go = $('addgo'); if(!/^\d{4,6}[A-Z]?$/.test(c)) return er.textContent = '請輸入股票代號，例如 2330 或 00878。';
  go.disabled = true; er.textContent = '下載中，請稍候。';
  try{
        const rows = await candles(c, ymd(new Date(Date.now()-$('years').value*365*864e5))); if(!rows.length){ er.textContent = '查不到這個代號的日線資料。'; return }
    const nm = await nameOf(c).catch(() => '');
    const s = syms().find(x => code(x)===c) || (c+' '+nm).trim(); if(!syms().includes(s)) store.set('syms', [...syms(), s]);
    merge(s, rows); if(!store.get('bars:'+s)) throw Error('瀏覽器空間不足，請先移除其他商品。'); $('dadd').close(); load(s); hint(`已下載 ${rows.length} 根日線`);
  }catch(x){ er.textContent = x.message }finally{ go.disabled = false }
};
$('fkey').onsubmit = async e => {
  e.preventDefault(); const k = $('akey').value.trim(); if(!k) return $('kerr').textContent = '請貼上金鑰。';
  try{ await api('key', {method:'POST', body:k}); $('akey').value = ''; await api('quote?s=2330'); hasKey = true; due = {}; $('dkey').close(); hint('金鑰可以使用，已改用盤中報價'); history(sym).then(pollQuotes) }
  catch(x){ $('kerr').textContent = x.message; if(x.code===401){ hasKey = false; api('key', {method:'POST', body:''}).catch(() => {}) } }
};
$('keydel').onclick = async () => { try{ await api('key', {method:'POST', body:''}); hasKey = false; due = {}; for(const k in quoteAt) delete quoteAt[k]; $('dkey').close(); live('已移除金鑰，改用盤後日線。'); pollQuotes() }catch(x){ $('kerr').textContent = x.message } };

/* ---------- 上方按鈕 ---------- */
$('sym').onchange = e => { if(!daily.length && sym!==DEMO){} load(e.target.value) };
$('iv').onclick = e => { if(dv && dv.step) dvStep(0); const v = e.target.dataset.v; if(v && !e.target.disabled){ pref.iv = v; savePref(); show() } };
const tog = (id, k, f) => { const b = $(id), s = () => { b.setAttribute('aria-pressed', !!pref[k]); f && f(pref[k]) }; b.onclick = () => { pref[k] = !pref[k]; savePref(); s() }; s() };
tog('log','log', v => { chart.priceScale('right').applyOptions({mode:v?1:0}); poke() });
const MAG = {strong:'磁吸：強', weak:'磁吸：弱', off:'磁吸：關'}, magUi = () => { $('magnet').textContent = MAG[pref.mag]; $('magnet').setAttribute('aria-pressed', pref.mag!=='off') };
$('magnet').onclick = () => { pref.mag = {strong:'weak',weak:'off',off:'strong'}[pref.mag]; savePref(); magUi(); hint({strong:'強磁吸：一律吸到最近的開高低收',weak:'弱磁吸：靠近開高低收時才吸附',off:'磁吸已關閉，畫線時按住 Ctrl 可暫時開啟'}[pref.mag]) }; magUi();
 tog('keep','keep'); tog('side','side', v => $('panel').hidden = !v);
const PVN = ['len','n','rows','va','bars','max'], PVB = ['each','avg','ext','mark'], PVC = ['cVAH','cPOC','cVAL','cEach'];
const pvUi = () => { $('pv').setAttribute('aria-pressed', pref.pv.on); for(const k of [...PVN,...PVC]) $('pv-'+k).value = pref.pv[k]; for(const k of PVB) $('pv-'+k).checked = pref.pv[k] };
$('pv').onclick = () => { pref.pv.on = !pref.pv.on; savePref(); pvUi(); poke() };
for(const k of PVN){ const i = $('pv-'+k), set = v => { pref.pv[k] = v; savePref(); poke() };
  i.oninput = () => { const v = +i.value; if(i.value && Number.isInteger(v) && v>=+i.min && v<=+i.max) set(v) };   // 打字當下就重算
  i.onchange = () => { set(Math.max(+i.min, Math.min(+i.max, Math.round(+i.value)||+i.defaultValue))); pvUi() } }
for(const k of PVB) $('pv-'+k).onchange = e => { pref.pv[k] = e.target.checked; savePref(); poke() };
for(const k of PVC) $('pv-'+k).oninput = e => { pref.pv[k] = e.target.value; savePref(); poke() };
$('pvreset').onclick = () => { for(const k of PVN) pref.pv[k] = +$('pv-'+k).defaultValue; Object.assign(pref.pv, {each:false,avg:true,ext:true,mark:true,cVAH:'#ff5252',cPOC:'#e6c700',cVAL:'#4caf50',cEach:'#8a8d99'}); savePref(); pvUi(); poke() };
$('pvadd').onclick = () => { const v = pvNow(); if(!v || !v.lv) return; push(); const t = bars.at(-1).t; items = [...items.filter(d => d.auto!=='pv'), ...pvLines(v.lv,true).map(l => ({...fresh('hline',[{t,p:l.p}]), color:l.c, w:l.main?2:1, style:l.main?'solid':'dash', text:l.n, auto:'pv'}))]; changed(); hint('已轉成 5 條水平線，數值不會再變動') };
pvUi();
const vpUi = () => { const o = pref.vp; $('vp').setAttribute('aria-pressed', o.on); $('vp-full').setAttribute('aria-pressed', o.src==='visible'); for(const k of ['rows','va','mode','side']) $('vp-'+k).value = o[k]; $('vp-w').value = o.src==='visible' ? o.w : o.rw; $('vp-ext').checked = o.ext; $('vp-ext').disabled = o.src==='visible' };
const pick = () => { openPop(null); setTool('vrange') };
$('vp').onclick = () => { const o = pref.vp; if(tool==='vrange') return setTool('cursor'); if(!o.on && o.src==='range' && !pref.vr[sym]) return pick(); o.on = !o.on; savePref(); vpUi(); poke() };
$('vp-pick').onclick = pick;
$('vp-full').onclick = () => { const o = pref.vp; if(o.src==='visible'){ if(!pref.vr[sym]) return pick(); o.src = 'range' } else o.src = 'visible'; o.on = true; savePref(); vpUi(); poke() };
for(const k of ['rows','va','mode','side','w']) $('vp-'+k).onchange = e => { const v = e.target.value; pref.vp[k==='w'&&pref.vp.src==='range' ? 'rw' : k] = k==='mode'||k==='side' ? v : +v; savePref(); ui(); poke() };
$('vp-ext').onchange = e => { pref.vp.ext = e.target.checked; savePref(); poke() }; vpUi();
function openPop(k){ if(k==='sub' && dv && dv.step) dvStep(0);   // 參數面板貼在指標按鈕下方，一次開一個
  for(const b of document.querySelectorAll('[data-pop]')){
    const p = $('pop-'+b.dataset.pop), on = b.dataset.pop===k; b.setAttribute('aria-expanded', on); p.hidden = !on; if(!on) continue;
    const r = b.parentElement.getBoundingClientRect(), y = r.bottom+8; p.style.top = y+'px'; p.style.left = Math.max(8, Math.min(r.left, innerWidth-p.offsetWidth-8))+'px'; p.style.maxHeight = innerHeight-y-10+'px';
  }
}
for(const b of document.querySelectorAll('[data-pop]')) b.onclick = () => openPop(b.getAttribute('aria-expanded')==='true' ? null : b.dataset.pop);
for(const b of document.querySelectorAll('[data-x]')) b.onclick = () => openPop(null);
addEventListener('resize', () => { openPop(null); placeBar() });
for(const h of document.querySelectorAll('.pop header')) h.onpointerdown = e => {   // 拖標題列移開面板
  if(e.target.closest('button')) return; const p = h.parentElement, dx = e.clientX-p.offsetLeft, dy = e.clientY-p.offsetTop; h.setPointerCapture(e.pointerId);
  h.onpointermove = m => { p.style.left = Math.max(8-p.offsetWidth/2, Math.min(innerWidth-p.offsetWidth/2, m.clientX-dx))+'px'; p.style.top = Math.max(4, Math.min(innerHeight-50, m.clientY-dy))+'px' };
  h.onpointerup = h.onpointercancel = () => { h.onpointermove = null };
};
$('hideall').onclick = e => { hideAll = !hideAll; sel = null; e.target.setAttribute('aria-pressed', hideAll); ui(); poke() };
$('latest').onclick = () => { chart.priceScale('right').applyOptions({autoScale:true}); ts.scrollToRealTime() };
$('undo').onclick = undo; $('redo').onclick = redo;
theme(); new MutationObserver(() => { theme(); legend(); poke() }).observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => { theme(); legend(); poke() });
setTool('cursor'); requestAnimationFrame(() => { maUi(); buildSubs(); load(sym); boot() });
}
