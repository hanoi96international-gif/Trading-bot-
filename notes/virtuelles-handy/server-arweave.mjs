// Proxy and pages for the virtual phone: *.conan.example is served here, the rest goes through the session's own proxy
// (its rules stay in force). The test names never leave the machine.
import http from 'node:http'; import https from 'node:https'; import net from 'node:net'; import { readFileSync, appendFileSync } from 'node:fs';
const S = import.meta.dirname; const log = (t) => appendFileSync(S + '/zugriffe.log', new Date().toISOString().slice(11, 19) + ' ' + t + '\n');
const PAGE = (host, url) => `<!doctype html><meta charset="utf8">${url.startsWith('/ohne') ? '' : '<meta name="viewport" content="width=device-width">'}<title>${host}${url}</title>
<body style="font:18px sans-serif;background:#eef;margin:12px"><h2>${host}</h2><p id="s"></p><input id="i"><p><a id="p" href="https://zwei.conan.example/neu" target="_blank">neues Fenster</a> <a id="n" href="/weiter">weiter</a> <button id="o" onclick="window.open('https://drei.conan.example/offen')">window.open</button></p>
<div id="lang"></div><div id="box" style="height:150px;overflow:auto;background:#fff"><div style="height:900px">eigener Kasten zum Rollen</div></div>
<script>lang.innerHTML=Array.from({length:60},(_,k)=>'<p>Zeile '+k+(k%20==7?' Rosinenkuchen':'')+'</p>').join('');const n=+(sessionStorage.n||0)+1;sessionStorage.n=n;window.laden=n;
s.textContent='Laden '+n+', Breite '+innerWidth+', '+(/Android/.test(navigator.userAgent)?'Handy':'Rechner')+', '+(window.ethereum?'Wallet':'ohne Wallet');addEventListener('eip6963:announceProvider',(e)=>{window.prov=e.detail;});dispatchEvent(new Event('eip6963:requestProvider'));</script>`;
const app = (req, res) => { const host = (req.headers.host ?? '').split(':')[0]; log(`${host}${req.url} ${/Android/.test(req.headers['user-agent'] ?? '') ? 'Handy' : 'Rechner'}`); res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE(host, req.url)); };
https.createServer({ key: readFileSync(S + '/tls/gut.key'), cert: readFileSync(S + '/tls/gut.crt') }, app).listen(37701, '127.0.0.1');
// Arweave's own names (<file>.arweave.net) are closed to this machine: played here, the hop to them is the real one
const PNG = readFileSync('/home/user/Trading-bot-/web/' + (process.env.PNG ?? 'pwa/icon-192.png'));
https.createServer({ key: readFileSync(S + '/tls/ar.key'), cert: readFileSync(S + '/tls/ar.crt') }, (req, res) => { log('arweave ' + req.url); const slow = req.url.startsWith('/PVr5'); setTimeout(() => { if (req.url.startsWith('/WdKU')) res.writeHead(200, { 'content-type': 'application/json' }).end('{"name":"Probe"}'); else res.writeHead(200, { 'content-type': 'image/png' }).end(PNG); }, slow ? Number(process.env.LANGSAM ?? 18000) : 0); }).listen(37702, '127.0.0.1');
const up = new URL(process.env.HTTPS_PROXY); const proxy = http.createServer((req, res) => void res.writeHead(403).end());
proxy.on('connect', (req, sock, head) => {
  const [host] = req.url.split(':'); sock.on('error', () => {});
  if (host.endsWith('.arweave.net')) { const s = net.connect(37702, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); s.write(head); s.pipe(sock); sock.pipe(s); }); s.on('error', () => sock.destroy()); return; }
  if (host.endsWith('.conan.example')) { const s = net.connect(37701, '127.0.0.1', () => { sock.write('HTTP/1.1 200 OK\r\n\r\n'); s.write(head); s.pipe(sock); sock.pipe(s); }); s.on('error', () => sock.destroy()); return; }
  const s = net.connect(+up.port, up.hostname, () => s.write(`CONNECT ${req.url} HTTP/1.1\r\nHost: ${req.url}\r\n${up.username ? `Proxy-Authorization: Basic ${Buffer.from(decodeURIComponent(up.username) + ':' + decodeURIComponent(up.password)).toString('base64')}\r\n` : ''}\r\n`));
  s.once('data', (d) => { sock.write(d); s.write(head); s.pipe(sock); sock.pipe(s); }); s.on('error', () => sock.destroy()); s.on('close', () => sock.destroy()); sock.on('close', () => s.destroy());
});
proxy.listen(37700, '127.0.0.1', () => console.log('bereit'));
