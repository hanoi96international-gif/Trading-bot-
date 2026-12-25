// Draws the proposal for the new design (2.1) as pictures: the app itself is not touched by it.
// node notes/design-2.1/entwurf.mjs <folder with logos.mjs and icons.mjs> <folder for the pictures>; see README.md here.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [, , PARTS, OUT] = process.argv;
const { TOKEN_LOGOS, CHAIN_LOGOS } = await import(join(PARTS, 'logos.mjs'));
const { PATHS } = await import(join(PARTS, 'icons.mjs'));
const { chromium } = createRequire(import.meta.url)('playwright');
mkdirSync(OUT, { recursive: true });
const cat = `data:image/png;base64,${readFileSync(new URL('../../web/pwa/icon-192.png', import.meta.url)).toString('base64')}`;
const GEAR =
  'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 7.18 19.73l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3.09 14H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.27 7.18l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.18l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 20.91 10H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z';

const icon = (name, size = 22) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${name === 'gear' ? GEAR : PATHS[name]}"/></svg>`;
const EXTRA = { AERO: ['#0433ff', 'A'], GLDX: ['#c9a227', 'G'], USDT0: ['#009393', '₮'], WETH: null };
const token = (symbol, chain, small) => {
  const key = symbol.toUpperCase();
  const src = TOKEN_LOGOS[key === 'WETH' ? 'ETH' : key];
  const [color, letter] = EXTRA[key] ?? ['#3a4254', symbol[0]];
  const badge = chain && CHAIN_LOGOS[chain] ? `<img class="badge" src="${CHAIN_LOGOS[chain]}">` : '';
  return `<span class="tok${small ? ' s' : ''}">${src ? `<img src="${src}">` : `<b style="background:${color}">${letter}</b>`}${badge}</span>`;
};
const pair = (a, b, chain) => `<span class="pair">${token(a)}${token(b, chain)}</span>`;
const gain = (text) => `<span class="${/^[−-]/.test(text) ? 'bad' : 'good'}">${text}</span>`;
const toggle = (on = true) => `<span class="switch${on ? ' on' : ''}"><i></i></span>`;

/** Where the price stands in the range: `at` from 0 (lower end) to 1 (upper end), beyond it the range is left. */
const range = (at, min, max, now) => {
  const inside = at >= 0 && at <= 1;
  // the range fills the middle, so there is room to stand outside of it
  const spot = inside ? 12 + at * 76 : at > 1 ? 94 : 6;
  // each number stands below its place on the bar; outside, the price needs the room beyond the end
  const marks = at > 1 ? [[16, min], [66, max], [92, now]] : [[16, min], [spot, now], [84, max]];
  const ends = min ? `<div class="ends">${marks.map(([x, n]) => `<span class="${n === now ? `now${inside ? '' : ' warn'}` : ''}" style="left:${x}%">${n}</span>`).join('')}</div>` : '';
  return `<div class="range${inside ? '' : ' out'}"><i class="band"></i><i class="spot" style="left:${spot}%"></i></div>${ends}`;
};

const TABS = [['home', 'Übersicht'], ['drop', 'Positionen'], ['search', 'Finden'], ['swap', 'Swap'], ['bot', 'Bots']];
const tabbar = (active) => `<nav>${TABS.map(([i, name]) => `<span class="${name === active ? 'on' : ''}"><em>${icon(i, 24)}</em>${name}</span>`).join('')}</nav>`;
const chart = `<svg class="chart" viewBox="0 0 412 64" preserveAspectRatio="none"><defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3ccf8e" stop-opacity=".22"/><stop offset="1" stop-color="#3ccf8e" stop-opacity="0"/></linearGradient></defs>
<path d="M0 50C20 48 30 54 50 49S85 38 104 41s28 9 48 4 26-16 46-15 24 11 44 9 28-15 48-17 26 5 44 2 30-13 48-14 20 3 30 1V64H0z" fill="url(#g)"/><path d="M0 50C20 48 30 54 50 49S85 38 104 41s28 9 48 4 26-16 46-15 24 11 44 9 28-15 48-17 26 5 44 2 30-13 48-14 20 3 30 1" fill="none" stroke="#3ccf8e" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
const spans = (list, on) => `<span class="spans">${list.map((s) => `<span class="${s === on ? 'on' : ''}">${s}</span>`).join('')}</span>`;

const row = (left, title, sub, right, below, extra = '') => `<div class="row ${extra}">${left}<div class="mid"><strong>${title}</strong><small>${sub}</small></div><div class="end"><strong>${right}</strong><small>${below}</small></div></div>`;
const go = icon('chevron', 18);

const home = `
<header><img class="cat" src="${cat}"><div class="who"><strong>Bot-Konto <span class="turn">${icon('chevron', 14)}</span></strong><small><i class="dot"></i>Bot läuft · geprüft 18:09</small></div><span class="ib">${icon('clock')}</span><span class="ib mark">${icon('gear')}</span></header>
<section class="total"><small>Gesamtguthaben</small><div class="big">8.469,72 $</div><div class="line"><span class="good">+52,41 $ <span class="soft">(+0,62 %)</span></span>${spans(['24 h', '7 T', '30 T', 'Alles'], '24 h')}</div></section>
${chart}
<div class="acts">${[['down', 'Empfangen'], ['up', 'Senden'], ['scan', 'Scannen'], ['globe', 'Browser']].map(([i, n]) => `<span><em>${icon(i, 24)}</em>${n}</span>`).join('')}</div>
<div class="alert">${icon('info', 20)}<span>Akku-Optimierung an: Im Standby kann der Bot aussetzen</span><b>Ausschalten</b></div>
<section class="card"><h2>Positionen <span>5.048,64 $ ${go}</span></h2>
<div class="pos">${pair('WETH', 'USDC', 'Base')}<div class="mid"><strong>WETH/USDC <u>#6</u></strong><small>Im Bereich · Automatisch</small></div><div class="end"><strong>3.416,87 $</strong><small>${gain('+28,57 $')}</small></div>${range(0.51)}</div>
<div class="pos">${pair('WETH', 'USDC', 'Base')}<div class="mid"><strong>WETH/USDC <u>#11</u></strong><small class="warn">Über dem Bereich: verdient nichts</small></div><div class="end"><strong>238,39 $</strong><small>${gain('−4,12 $')}</small></div>${range(1.2)}</div>
<div class="pos">${pair('GLDx', 'USDC', 'Solana')}<div class="mid"><strong>GLDx/USDC</strong><small>Im Bereich · Nur beobachten</small></div><div class="end"><strong>1.393,38 $</strong><small>${gain('+6,63 $')}</small></div>${range(0.5)}</div>
<div class="foot">${icon('gift', 20)}<span>Offene Erträge, noch nicht ausgezahlt</span><strong>9,60 $</strong></div></section>
<section class="card"><h2>Token <span>2.771,08 $</span></h2>
${row(token('ETH', 'Base'), 'ETH', '0,42', '1.332,48 $', 'Base')}${row(token('USDC'), 'USDC', '1.139,39', '1.139,39 $', 'Base, Solana')}${row(token('SOL', 'Solana'), 'SOL', '1,12614', '168,92 $', 'Solana')}${row(token('AERO', 'Base'), 'AERO', '95,2', '95,29 $', 'Base')}${row(token('USDT0', 'HyperEVM'), 'USDT0', '35', '35,00 $', 'HyperEVM')}
<div class="foot plain"><span class="blue">Token hinzufügen</span></div></section>
<section class="card"><h2>Vaults <span>650,00 $ ${go}</span></h2>${row(token('USDC', 'Base'), 'Steakhouse USDC', 'Morpho · Base', '650,00 $', '6,8 % im Jahr')}</section>
<section class="card"><h2>Zuletzt <span class="blue">Ganzer Verlauf</span></h2>
${[['swap', '0,121794 SOL → 18,2691 USDC', 'Kurs-Order · Solana', 'jetzt'], ['down', '33 USDC erhalten', 'Base', 'vor 1 min'], ['rebalance', 'Rebalance · WETH/USDC', 'Base · Position #6', '18:02']].map(([i, a, b, c]) => `<div class="row"><span class="tile">${icon(i, 20)}</span><div class="mid"><strong>${a}</strong><small>${b}</small></div><div class="end"><small>${c}</small></div></div>`).join('')}</section>`;

const bot = (i, name, status, { on = true, warn = false } = {}) => `<div class="row bot"><span class="tile">${icon(i, 20)}</span><div class="mid"><strong>${name}</strong><small class="${warn ? 'warn' : ''}">${status}</small></div>${toggle(on)}</div>`;
const bots = `
<header class="title"><h1>Bots</h1><span class="btn main">${icon('plus', 18)}Neuer Bot</span></header>
<section class="card all"><div class="row"><div class="mid"><strong class="l">9 Bots an</strong><small>Heute 17 Aktionen · 9.896 $ bewegt</small></div>${toggle()}</div><small class="hint">Ausschalten = Not-Aus: Sofort handelt kein Bot mehr.</small></section>
<div class="alert two">${icon('shield', 20)}<span><strong>Stablecoin-Wächter</strong>Kein Kurs für USDT0, gerade ungeschützt</span>${go}</div>
<section class="card"><h2>Mit echtem Geld <span>6</span></h2>
${bot('sprout', 'Sparplan', '100 USDC → WETH · Mo., 08:17 Uhr')}${bot('vault', 'Zins-Optimierer', '301 $ in Steakhouse USDC · 6,8 %')}${bot('gift', 'Ernte-Bot', '0,00 $ offen · holt ab 5,00 $')}${bot('rebalance', 'Pool-Wechsler', 'WETH/USDC · prüft wieder um 18:44')}${bot('layers', 'Portfolio-Trader', 'Hält ETH · Budget 300 $')}${bot('layers', 'Portfolio-Trader 2×', 'Not-Stopp: schließt alle Positionen', { warn: true })}</section>
<section class="card"><h2>Nur auf Papier <span>sendet nichts</span></h2>${bot('trend', 'Lern-Trader', 'WETH · Rookie, übt noch')}${bot('fuel', 'Gas-Wächter', 'Testmodus · kauft Gas unter 5,00 $')}${bot('wave', 'Funding-Carry', 'Testmodus · BTC, ETH, Budget 600 $')}</section>
<section class="card slim"><h2>Erledigt <span>6 ${go}</span></h2></section>`;

const one = `
<header class="back"><span class="ib turned">${go}</span><h1>Sparplan</h1>${toggle()}</header>
<section class="next"><small>Nächster Kauf · Mo., 28.12., 08:17 Uhr</small><div class="big m">100 USDC → WETH</div><small>Danach täglich. USDC reicht für 10 Käufe (bis 06.01.)</small></section>
<section class="card"><h2>Bisher</h2><div class="stats"><div><small>Bezahlt</small><strong>100 $</strong></div><div class="wide"><small>Gekauft</small><strong>0,031499 WETH</strong></div><div><small>Ø Kurs</small><strong>3.174,71 $</strong></div></div></section>
<section class="card"><h2>Modus</h2><div class="seg"><span>Testmodus</span><span>Vorher fragen</span><span class="on">Automatisch</span></div><small class="hint">Handelt allein mit echtem Geld, innerhalb der Limits.</small></section>
<section class="card"><h2>Kosten und Limits</h2><div class="kv"><span>Heute ausgegeben</span><strong>100 $ von 500 $</strong></div><div class="bar"><i style="width:20%"></i></div><div class="kv"><span>Höchstens je Kauf</span><strong>250 $</strong></div><div class="kv"><span>Netzwerkgebühr höchstens</span><strong>5 % des Betrags</strong></div></section>
<section class="card slim"><h2>Was er tut <span class="turn">${go}</span></h2></section>
<section class="card"><h2>Verlauf <span>2 ${go}</span></h2><div class="row"><span class="tile">${icon('swap', 20)}</span><div class="mid"><strong>100 USDC → 0,031499 WETH</strong><small>zu 3.174,71 $ · Base</small></div><div class="end"><small>18:07</small></div></div></section>
<div class="btns"><span class="btn main wide">Jetzt prüfen</span><span class="btn wide">Bearbeiten</span><span class="btn sq">${icon('trash', 20)}</span></div>`;

const stat = (a, b, c = '') => `<div><small>${a}</small><strong class="${c}">${b}</strong></div>`;
const positions = `
<header class="title"><h1>Positionen</h1><span class="btn main">${icon('plus', 18)}Anlegen</span></header>
<section class="total low"><div class="big m2">5.048,64 $</div><div class="line"><span class="good">+52,41 $ <span class="soft">(+0,59 %)</span></span>${spans(['1T', '1W', '1M', '1J', 'Gesamt'], 'Gesamt')}</div></section>
<section class="card"><div class="stats">${stat('Offene Erträge', '9,60 $')}${stat('Pro Tag', '≈ 4,40 $')}${stat('Im Bereich', '2 von 3')}</div></section>
<section class="card p"><div class="pos">${pair('WETH', 'USDC', 'Base')}<div class="mid"><strong>WETH/USDC <u>#6</u></strong><small>Aero · Base · Automatisch</small></div><div class="end"><strong>3.416,87 $</strong><small>${gain('+28,57 $')}</small></div>${range(0.51, '3.124,41', '3.219,56', '3.172,58')}</div>
<div class="stats">${stat('Offen', '5,14 $')}${stat('APR live', '38,4 %')}${stat('Pro Tag', '≈ 3,60 $')}</div><div class="btns in"><span class="btn wide">Abholen</span><span class="btn wide">Erhöhen</span><span class="btn wide">Mehr</span></div></section>
<section class="card p"><div class="pos">${pair('WETH', 'USDC', 'Base')}<div class="mid"><strong>WETH/USDC <u>#11</u></strong><small>Aero · Base · Nur beobachten</small></div><div class="end"><strong>238,39 $</strong><small>${gain('−4,12 $')}</small></div>${range(1.2, '3.010,20', '3.140,80', '3.172,58')}</div>
<div class="alert in">${icon('info', 20)}<span>Über dem Bereich: verdient gerade nichts</span></div><div class="btns in"><span class="btn main wide">Neu aufstellen</span><span class="btn wide">Mehr</span></div></section>
<section class="card p"><div class="pos">${pair('GLDx', 'USDC', 'Solana')}<div class="mid"><strong>GLDx/USDC</strong><small>Orca · Solana · Nur beobachten</small></div><div class="end"><strong>1.393,38 $</strong><small>${gain('+6,63 $')}</small></div>${range(0.5, '326,40', '346,60', '336,50')}</div>
<div class="stats">${stat('Offen', '3,02 $')}${stat('APR live', '21 %')}${stat('Pro Tag', '≈ 0,80 $')}</div><div class="btns in"><span class="btn wide">Abholen</span><span class="btn wide">Erhöhen</span><span class="btn wide">Mehr</span></div></section>`;

const pool = (a, b, chain, where, apr, mean, note = '') => `<div class="row">${pair(a, b, chain)}<div class="mid"><strong>${a}/${b}</strong><small>${where}</small>${note}</div><div class="end"><strong>${apr}</strong><small>${mean}</small></div></div>`;
const find = `
<header class="title"><h1>Finden</h1><span class="ib">${icon('star')}</span></header>
<div class="search">${icon('search', 20)}<span>Coin, Pool, ETF oder Aktie</span></div>
<div class="seg four"><span class="on">Pools</span><span>Vaults</span><span>ETFs, Aktien</span><span>DEXe</span></div>
<div class="chips"><span>Empfohlen <i class="turn">${icon('chevron', 14)}</i></span><span>Alle Chains <i class="turn">${icon('chevron', 14)}</i></span><span>${icon('filter', 16)}Filter</span></div>
<section class="card list"><h2>7 Pools <span>APR 24 h</span></h2>
${pool('WETH', 'USDC', 'Base', 'Aero CL50 · 3,1 Mio. $', '84 %', 'Ø 30 T 75 %')}${pool('WETH', 'USDC', 'Base', 'Aero CL100 · 12,6 Mio. $', '55 %', 'Ø 30 T 48 %')}${pool('cbBTC', 'USDC', 'Base', 'Aero · 12 Mio. $', '42 %', 'Ø 30 T 35 %')}${pool('WBTC', 'WETH', 'Arbitrum', 'Uniswap V3 · 40 Mio. $', '22 %', 'Ø 30 T 18 %')}${pool('AERO', 'USDC', 'Base', 'Aero CL200 · 2 Mio. $', '15,8 %', 'Ø 30 T –')}${pool('XRP', 'USDT', 'BSC', 'PancakeSwap V3 · 0,9 Mio. $', '12 %', '<s>Ø 30 T 80 %</s>', '<small class="warn">Ø verzerrt, zählt nicht</small>')}${pool('EURC', 'USDC', 'Base', 'Aero · 3 Mio. $', '9 %', 'Ø 30 T 8 %')}</section>`;

const css = `
*{box-sizing:border-box;margin:0}body{background:#0b0d12;color:#eef0f4;font:15px/1.35 system-ui,Roboto,sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.phone{width:412px;background:#0b0d12;position:relative;overflow:hidden}.page{padding:12px 14px 96px}
.i{fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}small{font-size:13px;color:#9ba3b3}strong{font-weight:620}
.good{color:#3ccf8e}.bad{color:#ff6b6b}small.warn,.warn{color:#f5b942}.blue{color:#7ea5ff!important}.soft{opacity:.8;font-weight:450}
header{display:flex;align-items:center;gap:4px;height:52px;padding:0 2px;margin-bottom:6px}.cat{width:42px;height:42px;border-radius:50%;margin-right:8px}.who{flex:1;display:flex;flex-direction:column}.who strong{font-size:16px;display:flex;align-items:center;gap:4px}
.turn{display:inline-flex;transform:rotate(90deg)}.turned{transform:rotate(180deg)}.dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#5b8cff;margin-right:6px;vertical-align:1px}
.ib{width:44px;height:44px;display:grid;place-items:center;color:#c3c9d6;border-radius:50%;position:relative}.mark:after{content:'';position:absolute;top:9px;right:8px;width:9px;height:9px;border-radius:50%;background:#f5b942;border:2px solid #0b0d12;box-sizing:content-box}
h1{font-size:26px;font-weight:700;letter-spacing:-.4px;flex:1}.title,.back{margin-bottom:10px}
.total{padding:6px 4px 0}.big{font-size:42px;font-weight:700;letter-spacing:-1.2px;line-height:1.15}.big.m{font-size:28px;letter-spacing:-.5px;margin:4px 0}.big.m2{font-size:34px}.line{display:flex;justify-content:space-between;align-items:center;margin-top:4px;font-weight:600}.low{padding:0 4px 14px}
.spans{display:flex;font-size:13px;color:#9ba3b3;font-weight:550}.spans span{padding:6px 9px;border-radius:9px}.spans .on{background:#1c212b;color:#eef0f4}
.chart{display:block;width:412px;height:60px;margin:6px -14px 14px}
.acts{display:flex;justify-content:space-around;margin-bottom:16px}.acts span{display:flex;flex-direction:column;align-items:center;gap:7px;font-size:13px;font-weight:550;width:84px}.acts em{width:54px;height:54px;border-radius:50%;display:grid;place-items:center;background:rgba(91,140,255,.16);color:#8fb0ff}
.alert{display:flex;align-items:center;gap:10px;background:rgba(245,185,66,.12);color:#f5b942;border-radius:14px;padding:11px 14px;margin-bottom:12px;font-size:13.5px;line-height:1.3}.alert span{flex:1;color:#f3dfb4}.alert b{font-weight:650;padding:4px 0}.alert.two strong{display:block;color:#f5b942;font-size:15px;margin-bottom:1px}.alert.in{margin:2px 0 0}
.card{background:#141820;border-radius:20px;padding:14px 16px;margin-bottom:12px}.card h2{font-size:17px;font-weight:660;display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}.card h2 span{font-size:15px;font-weight:600;color:#9ba3b3;display:flex;align-items:center;gap:4px}.card.slim h2{margin:0}
.row,.pos{display:flex;align-items:center;gap:12px;padding:10px 0}.row+.row,.pos+.pos{border-top:1px solid rgba(255,255,255,.06)}.row:last-child{padding-bottom:2px}.mid{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}.mid strong,.mid small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.end{text-align:right;display:flex;flex-direction:column;gap:1px;white-space:nowrap}u{text-decoration:none;color:#828a9a;font-weight:500;font-size:13px}
.pos{flex-wrap:wrap;padding:11px 0 13px}.pos .mid{flex:1 1 0}.tok{position:relative;width:38px;height:38px;flex:none;display:block}.tok>img:first-child,.tok b{width:100%;height:100%;border-radius:50%;display:grid;place-items:center;font-size:17px}.badge{position:absolute;right:-3px;bottom:-2px;width:16px;height:16px;border-radius:5px;border:2px solid #141820}
.pair{display:flex;flex:none}.pair .tok{width:32px;height:32px}.pair .tok+.tok{margin-left:-11px}.pair .tok+.tok>:first-child{box-shadow:0 0 0 2px #141820}
.range{flex:0 0 100%;height:6px;border-radius:3px;background:#1f2530;position:relative;margin-top:1px}.range .band{position:absolute;left:12%;right:12%;top:0;bottom:0;border-radius:3px;background:#3a5597}.range .spot{position:absolute;top:-4px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:#eef0f4;border:3px solid #5b8cff}.range.out .band{background:#39404e;right:20%}.range.out .spot{border-color:#f5b942}
.ends{flex:0 0 100%;height:17px;position:relative;font-size:13px;color:#9ba3b3}.ends span{position:absolute;transform:translateX(-50%)}.ends .now{color:#eef0f4;font-weight:620}.ends .now.warn{color:#f5b942}
.foot{display:flex;align-items:center;gap:10px;border-top:1px solid rgba(255,255,255,.06);padding-top:12px;margin-top:2px;color:#9ba3b3;font-size:14px}.foot span{flex:1}.foot strong{color:#eef0f4;font-size:15px}.foot.plain{margin-top:8px}
.tile{width:40px;height:40px;border-radius:12px;background:#1c212b;color:#aeb6c6;display:grid;place-items:center;flex:none}
.switch{width:48px;height:29px;border-radius:15px;background:#39404e;padding:3px;flex:none}.switch i{display:block;width:23px;height:23px;border-radius:50%;background:#fff}.switch.on{background:#5b8cff}.switch.on i{margin-left:19px}
.all .row{padding:0}.l{font-size:18px}.hint{display:block;margin-top:9px;line-height:1.35}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:42px;padding:0 16px;border-radius:13px;background:#1f2530;font-weight:620;font-size:14.5px}.btn.main{background:#5b8cff;color:#fff}.btns{display:flex;gap:8px;margin-top:4px}.btns.in{margin-top:13px}.btn.wide{flex:1;padding:0 6px}.btn.sq{width:46px;padding:0;color:#ff8a8a}
.stats{display:flex;gap:8px}.stats div{flex:1;display:flex;flex-direction:column;gap:2px}.stats .wide{flex:1.5}.p .stats{margin-top:4px}.p .pos{padding-top:0}
.next{background:linear-gradient(160deg,rgba(91,140,255,.2),rgba(91,140,255,.08));border-radius:20px;padding:16px;margin-bottom:12px}.next small{color:#b8c6ea}
.seg{display:flex;background:#1c212b;border-radius:13px;padding:4px}.seg span{flex:1;text-align:center;padding:9px 2px;border-radius:10px;font-size:14px;font-weight:570;color:#9ba3b3;white-space:nowrap}.seg .on{background:#5b8cff;color:#fff}.four{margin-bottom:12px}
.kv{display:flex;justify-content:space-between;padding:6px 0;font-size:14.5px}.kv span{color:#9ba3b3}.bar{height:6px;border-radius:3px;background:#252b37;margin:2px 0 8px}.bar i{display:block;height:100%;border-radius:3px;background:#5b8cff}
.search{display:flex;align-items:center;gap:10px;background:#141820;border-radius:15px;height:50px;padding:0 16px;color:#9ba3b3;margin-bottom:10px;font-size:15.5px}.chips{display:flex;gap:8px;margin-bottom:12px}.chips>span{display:flex;align-items:center;gap:6px;border:1px solid rgba(255,255,255,.13);border-radius:12px;height:38px;padding:0 13px;font-size:14px;font-weight:550}
nav{position:absolute;left:0;right:0;bottom:0;height:78px;background:#0f1219;border-top:1px solid rgba(255,255,255,.07);display:flex;padding:8px 6px 0}nav span{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12.5px;font-weight:550;color:#9ba3b3}nav em{width:58px;height:32px;border-radius:16px;display:grid;place-items:center}nav .on{color:#eef0f4}nav .on em{background:#5b8cff;color:#fff}`;

const doc = (body, extra = '') => `<!doctype html><html lang="de"><meta charset="utf-8"><style>${css}${extra}</style><body>${body}</body></html>`;
const phone = (inner, tab, height) => `<div class="phone"${height ? ` style="height:${height}px"` : ''}><div class="page">${inner}</div>${tabbar(tab)}</div>`;
const SCREENS = { uebersicht: [home, 'Übersicht'], bots: [bots, 'Bots'], 'bot-offen': [one, 'Bots'], positionen: [positions, 'Positionen'], finden: [find, 'Finden'] };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
for (const [name, [inner, tab]] of Object.entries(SCREENS)) {
  await page.setContent(doc(phone(inner, tab)));
  const whole = await page.locator('.phone').boundingBox();
  // a page shorter than the screen still ends at its lower edge
  if (whole.height < 915) await page.setContent(doc(phone(inner, tab, 915)));
  await page.locator('.phone').screenshot({ path: join(OUT, `neu-${name}.png`) });
  await page.setContent(doc(phone(inner, tab, 915)));
  await page.locator('.phone').screenshot({ path: join(OUT, `erster-${name}.png`) });
  const wide = await page.evaluate(() => [...document.querySelectorAll('.phone *')].filter((e) => e.getBoundingClientRect().right > 412.5 || (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'hidden' && e.className !== 'phone')).map((e) => e.className || e.textContent.slice(0, 40)));
  console.log(name, Math.round(whole.height), 'px,', (whole.height / 837).toFixed(1), 'Bildschirme', wide.length ? `zu breit: ${wide.join(' | ')}` : '');
}
await browser.close();
writeFileSync(join(OUT, 'fertig.txt'), 'ok\n');
