import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { remoteTokenLogoUrl } from '../src/app/logos.ts';
import { TOKEN_LOGO_PATHS, TOKEN_LOGO_PREFIX } from '../src/app/token-logo-data.ts';

const sources = (url: string | undefined) => new URLSearchParams(url!.split('?')[1]).getAll('src');

test('Logos: Token ohne Bild bei den üblichen Quellen bekommen das von CoinGecko, alle anderen werden dort gesucht wie bisher', () => {
  const entries = Object.entries(TOKEN_LOGO_PATHS);
  assert.ok(entries.length > 50, `${entries.length} Bilder`);
  for (const [key, path] of entries) {
    assert.match(key, /^\d+:0x[0-9a-f]{40}$/, key);
    assert.match(path, /^\d+\/(?:large|small|standard|thumb)\/[^\s"'<>?#]+$/, path);
  }
  const [key, path] = entries[0]!;
  const [chainId, address] = key.split(':') as [string, string];
  // (any case of the address)
  assert.deepEqual(sources(remoteTokenLogoUrl(chainId, `0x${address.slice(2).toUpperCase()}`)), [`${TOKEN_LOGO_PREFIX}${path}`]);
  assert.ok(sources(remoteTokenLogoUrl('8453', '0x1111111111111111111111111111111111111111')).some((url) => url.startsWith('https://token-icons.llamao.fi/')));
});

test('Logos: Der Logo-Dienst des Handys und der Web-App fragt den Host der Bilder', () => {
  const { host } = new URL(TOKEN_LOGO_PREFIX);
  assert.ok(readFileSync(new URL('../android/app/src/main/java/de/aerobot/rebalancer/Logos.java', import.meta.url), 'utf8').includes(`"${host}"`));
  assert.ok(readFileSync(new URL('../web/pwa/sw.js', import.meta.url), 'utf8').includes(`'${host}'`));
});
