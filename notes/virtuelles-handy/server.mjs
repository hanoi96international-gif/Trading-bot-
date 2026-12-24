// Proxy and pages for the virtual phone: *.conan.example and one listed fraud name are served here, the rest goes
// through the session's own proxy (its rules stay in force). Nothing of the test names ever leaves the machine.
import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import { readFileSync, appendFileSync } from 'node:fs';
const S = import.meta.dirname; const FRAUD = readFileSync(S + '/betrug.txt', 'utf8').trim();
const log = (t) => appendFileSync(S + '/zugriffe.log', new Date().toISOString().slice(11, 19) + ' ' + t + '\n');
const PAGE = (host, req) => `<!doctype html><meta charset="utf8"><meta name="viewport" content="width=device-width"><title>${host}</title>
<body style="font:18px sans-serif;background:#eef"><h2>${host}</h2><p id="s"></p><textarea id="t" rows="4" style="width:95%"></textarea><br><input id="i">
<p><a id="b" href="https://${FRAUD}/">zu Betrug</a> <a id="r" href="/weiter">Weiterleitung</a> <a id="h" href="http://nurhttp.conan.example/">nur http</a> <a id="l" href="https://langsam.conan.example/">langsam</a> <a id="z" href="https://falsch.conan.example/">falsches Zertifikat</a> <a id="zz" href="/zufalsch">dorthin umgeleitet</a> <a id="m" href="mailto:x@y.z">Mail</a> <a id="w" href="wc:abc@2?x=1">wc</a></p>
<script src="https://www.google-analytics.com/analytics.js" onerror="window.gaBlocked=1"></script>
<script>const n=+(localStorage.n||0)+1;localStorage.n=n;const c=document.cookie;document.cookie='besuch=1; max-age=9999';
const say=()=>{s.textContent='Besuch '+n+', Cookie vorher: '+(c||'keiner')+', Wallet: '+(window.ethereum?'ja':'nein')+', Kanal: '+('aeroGuard' in window)+', Tracker gesperrt: '+!!window.gaBlocked};say();setTimeout(say,1500);
window.addEventListener('eip6963:announceProvider',(e)=>{window.prov=e.detail;});window.dispatchEvent(new Event('eip6963:requestProvider'));window.seen=[];for(const f of [t,i])f.addEventListener('input',()=>seen.push(f.value));</script>`;
const app = (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0]; log(`${req.socket.encrypted ? 'https' : 'http'} ${host}${req.url} cookie=${req.headers.cookie ?? '-'}`);
  if (host === 'nurhttp.conan.example' && req.socket.encrypted) return void res.writeHead(302, { location: 'http://nurhttp.conan.example/' }).end();
  if (req.url === '/weiter') return void res.writeHead(302, { location: `https://${FRAUD}/geld` }).end();
  if (req.url === '/zufalsch') return void res.writeHead(302, { location: 'https://falsch.conan.example/x' }).end();
  if (host === 'langsam.conan.example') return void setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE(host, req)), 45000);
  res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE(host, req));
};
const gut = { key: readFileSync(S + '/ca/gut.key'), cert: readFileSync(S + '/ca/gut.crt') }, falsch = { key: readFileSync(S + '/ca/falsch.key'), cert: readFileSync(S + '/ca/falsch.crt') };
https.createServer(gut, app).listen(37701, '127.0.0.1'); https.createServer(falsch, app).listen(37702, '127.0.0.1'); http.createServer(app).listen(37703, '127.0.0.1');
const up = new URL(process.env.HTTPS_PROXY);
const proxy = http.createServer((req, res) => { // plain http (the browser never should)
  log('KLARTEXT ' + req.url); const u = new URL(req.url); if (!u.hostname.endsWith('.conan.example')) return void res.writeHead(403).end(); req.headers.host = u.host; req.url = u.pathname; app(req, res); });
proxy.on('connect', (req, sock, head) => {
  const [host, port] = req.url.split(':'); sock.on('error', () => {});
  const local = host === 'falsch.conan.example' ? 37702 : host.endsWith('.conan.example') || host === FRAUD ? 37701 : 0;
  if (local) { const s = net.connect(local, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); s.write(head); s.pipe(sock); sock.pipe(s); }); s.on('error', () => sock.destroy()); return; }
  const s = net.connect(+up.port, up.hostname, () => s.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n${up.username ? `Proxy-Authorization: Basic ${Buffer.from(decodeURIComponent(up.username) + ':' + decodeURIComponent(up.password)).toString('base64')}\r\n` : ''}\r\n`));
  s.once('data', (d) => { const line = d.toString('latin1').split('\r\n')[0]; if (!/ 200/.test(line)) log(`abgelehnt ${host} ${line}`); sock.write(d); s.write(head); s.pipe(sock); sock.pipe(s); });
  s.on('error', () => sock.destroy()); s.on('close', () => sock.destroy()); sock.on('close', () => s.destroy());
});
proxy.listen(37700, '127.0.0.1', () => console.log('bereit'));
