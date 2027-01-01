// The same wallet in the app on two devices, or used on the page of a DEX: what the app shows is compared with the
// chains (src/app/wallet-look.ts, Engine.compare). Closed positions leave, new ones come in and go on with the record.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Wallet } from 'ethers';
import { chainInfo } from '../src/chains.ts';
import { dexContracts, type DexId } from '../src/dexes.ts';
import { closeRecord, joinStats, type Opening } from '../src/pnl.ts';
import { PositionGoneError } from '../src/rebalancer.ts';
import type { Stats } from '../src/state.ts';
import { Engine, LogBuffer, type SlotStatus } from '../src/app/engine.ts';
import { PostRpcProvider, memoryStorage } from '../src/app/platform.ts';
import { DEFAULT_CONTRACTS, defaultSettings, newSlot, stateKey, type SlotSettings } from '../src/app/settings.ts';
import { type ChainMark, lookAtWallet, marked, provenGone, searchDue, withWitness } from '../src/app/wallet-look.ts';
import { POOL, walletChains, withClock } from './helpers/wallet-chain.ts';

const START = Date.UTC(2026, 11, 30, 12);
const [SECOND, MINUTE, HOUR] = [1000, 60_000, 3_600_000];
const KEY = `0x${'22'.repeat(32)}`;
const ME = new Wallet(KEY).address;
const BASE = '8453';
const ARBITRUM = '42161';
const DOLLAR = 10n ** 6n;

const statsOf = (from: number, values: number[], step = HOUR): Stats => ({ unit: 'USD', since: from, gas: 0, gasEth: 0, payout: 0, samples: values.map((v, i) => ({ t: from + i * step, v, g: 0, p: 0 })) });

type Chains = ReturnType<typeof walletChains>;

/** One device: its storage, its engine, and a bot that only reads its position from the played chain. */
function device(chains: Chains, storage = memoryStorage(), slots: SlotSettings[] = [], sending: () => boolean = () => false) {
  const settings = defaultSettings();
  const kept = storage.get('einstellungen');
  settings.slots.push(...(kept ? (JSON.parse(kept) as { slots: SlotSettings[] }).slots : slots));
  const log = new LogBuffer(storage as never);
  const notes: string[] = [];
  const followed: [string, string][] = [];
  const engine = new Engine(KEY, {
    platform: { storage, post: chains.post, notify: (title: string) => void notes.push(title) },
    settings,
    contracts: DEFAULT_CONTRACTS,
    log,
    sending,
    onSuccessor: (before: string, now: SlotStatus) => void followed.push([before, now.id]),
  } as never);
  const openings: Opening[] = [];
  const inside = engine as unknown as { createBot: (slot: { settings: SlotSettings }) => unknown };
  inside.createBot = ({ settings: slot }) => {
    const key = stateKey(slot.id);
    const saved = JSON.parse(storage.get(key) ?? '{}') as { tokenId?: string; stats?: Stats };
    let view: object | undefined;
    let stats = saved.stats;
    const id = saved.tokenId ?? slot.positionId;
    const save = () => storage.set(key, JSON.stringify({ version: 1, tokenId: id, stats, pair: { symbols: ['WETH', 'USDC'], addresses: ['0xWeth', '0xUsdc'] } }));
    const read = async () => {
      const held = chains.on(slot.chainId).positions.get(id);
      if (!held) throw new PositionGoneError('weg', id);
      view = { tokenId: id, token0: 'WETH', token1: 'USDC', pool: POOL, empty: held.liquidity === 0n, inWallet: held.owner === ME, updatedAt: Date.now() };
      if (held.liquidity > 0n) {
        stats ??= statsOf(Date.now(), []);
        stats.samples.push({ t: Date.now(), v: Number(held.liquidity / DOLLAR), g: 0, p: 0 });
      }
      save();
    };
    return {
      currentTokenId: id,
      rebalanceOpen: false,
      userPending: false,
      init: read,
      refresh: read,
      tick: read,
      status: () => ({ tokenId: id, position: view, pair: 'WETH/USDC', stats, history: [], compound: { hours: 0, requested: false }, manualRequested: false }),
      opened: (opening: Opening) => void openings.push(opening),
      finalStats: () => stats && closeRecord(stats),
      continueRecord: (before: { stats: Stats }, moved: boolean) => {
        const joined = stats && joinStats(before.stats, stats, moved);
        if (!joined) return false;
        stats = joined;
        save();
        return true;
      },
      walletTokens: () => [],
    };
  };
  const save = () => storage.set('einstellungen', JSON.stringify({ slots: settings.slots }));
  return { engine, settings, storage, log, notes, followed, openings, save, ids: () => engine.status().slots.map((slot) => slot.id), texts: () => log.since(0).map((entry) => entry.text) };
}

const slotOf = (id: string, change: Partial<SlotSettings> = {}, dex: DexId = 'uniswap-v3', chainId = BASE): SlotSettings => ({ ...newSlot(chainId, id, dex), addedAt: START - 90 * HOUR, ...change });
const savedState = (id: string, value: number, at = START - 2 * HOUR) => JSON.stringify({ version: 1, tokenId: id, pair: { symbols: ['WETH', 'USDC'], addresses: ['0xWeth', '0xUsdc'] }, stats: statsOf(at - 2 * HOUR, [value * 0.9, value, value]) });

// ------------------------------------------------------------------ the rules

test('gesucht wird, wenn sich in der Wallet etwas getan hat, eine Minute später noch einmal, sonst erst nach 12 Stunden', () => {
  const first = marked(undefined, { mark: '5 aero:1', used: true }, START);
  assert.deepEqual(first, { mark: '5 aero:1', used: true, since: START });
  assert.equal(searchDue(first, START), true, 'noch nie gesucht');
  const searched: ChainMark = { ...first, searched: START + SECOND };
  assert.equal(marked(searched, { mark: '5 aero:1', used: true }, START + MINUTE), searched, 'nichts Neues: derselbe Merker');
  assert.equal(searchDue(searched, START + MINUTE), true, 'ein Knoten kann zuerst noch hinterher sein: einmal nach');
  const settled = { ...first, searched: START + MINUTE };
  assert.equal(searchDue(settled, START + 2 * MINUTE), false);
  assert.equal(searchDue(settled, START + MINUTE + 12 * HOUR), true);
  assert.equal(searchDue(settled, START), true, 'die Uhr wurde zurückgestellt');
  // a transaction of the other device: another number
  const changed = marked(settled, { mark: '6 aero:1', used: true }, START + 3 * MINUTE);
  assert.deepEqual([changed.searched, searchDue(changed, START + 3 * MINUTE)], [undefined, true]);
  assert.equal(searchDue(marked(undefined, { mark: '0 aero:0', used: false }, START), START), false, 'die Wallet war nie dort');
});

test('weg ist eine Position erst, wenn zwei Knoten es sagen oder einer zweimal, und nie nach einem Knoten, der hinterherhinkt', () => {
  const alive = START - MINUTE;
  assert.deepEqual(withWitness([], 'a.example', START - 1, alive), [], 'der Block kann noch von vor dem letzten Lesen sein');
  const one = withWitness([], 'a.example', START, alive);
  assert.equal(provenGone(one), false);
  assert.equal(provenGone(withWitness(one, 'a.example', START + 19 * SECOND, alive)), false);
  assert.equal(provenGone(withWitness(one, 'a.example', START + 20 * SECOND, alive)), true);
  assert.equal(provenGone(withWitness(one, 'b.example', START, alive)), true);
});

test('der Blick auf die Wallet: da, leer, geschlossen, unbekannt; ein Knoten einer anderen Chain zählt nicht', async () => {
  const now = Math.floor(Date.now() / 1000) * 1000;
  const chains = walletChains(() => now);
  const base = chains.on(BASE);
  base.nonce = 7;
  base.positions.set('5', { dex: 'uniswap-v3', owner: ME, liquidity: 9n });
  base.positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 0n });
  base.positions.set('8', { dex: 'uniswap-v4', owner: ME, liquidity: 9n });
  base.positions.set('9', { dex: 'uniswap-v4', owner: ME, liquidity: 0n });
  const manager = (dex: DexId) => ({ dex, address: dexContracts(dex, BASE)!.positionManager });
  const [v3, v4] = [manager('uniswap-v3'), manager('uniswap-v4')];
  const known = [...['5', '6', '7'].map((tokenId) => ({ ...v3, tokenId })), ...['8', '9', '10'].map((tokenId) => ({ ...v4, tokenId })), { dex: 'fables' as const, address: v3.address, tokenId: '1' }];
  const url = chainInfo(BASE)!.rpcUrl;
  const provider = new PostRpcProvider(url, chains.post, 8453n, { retryPauseMs: 1 });
  const none = { dex: 'camelot-v3' as const, address: '0x00000000000000000000000000000000000000c3' };
  const look = await lookAtWallet(provider, BASE, ME, [v3, v4, none], known);
  assert.deepEqual(look.sights, ['there', 'empty', 'closed', 'there', 'empty', 'closed', 'unknown']);
  assert.deepEqual([look.mark, look.used, look.at], ['7 uniswap-v3:2 uniswap-v4:2 camelot-v3:-', true, now]);
  assert.equal(chains.requests.length, 2, 'zwei Anfragen je Chain');
  chains.node(url, { chainId: '1' });
  await assert.rejects(lookAtWallet(provider, BASE, ME, [v3], []), /gehört zu Chain 1, nicht zu 8453/);
  chains.node(url, { silent: true });
  await assert.rejects(lookAtWallet(provider, BASE, ME, [v3], []), /503/);
});

// ------------------------------------------------------------------ two devices

test('auf dem anderen Gerät rebalanced: Beim nächsten Öffnen ist die alte Position heraus, die neue da und führt sie fort', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const storage = memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000) });
    const phone = device(chains, storage, [slotOf('5', { waitSeconds: 900, range: { art: 'manuell', unten: 3, oben: 4 } })]);
    phone.save();
    // (the other device closed 5 and opened 6 with what it paid out)
    chains.on(BASE).nonce = 40;
    chains.on(BASE).positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 1010n * DOLLAR });
    const done = await phone.engine.compare();
    assert.deepEqual(done.gone, ['WETH/USDC #5 (Base)']);
    assert.deepEqual(done.added.map((entry) => [entry.id, entry.pair, entry.chainId]), [['6', 'WETH/USDC', BASE]]);
    assert.deepEqual([done.failed, done.problems, done.partial], [[], [], []]);
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-8453-6'], 'nur die neue');
    const [slot] = phone.engine.status().slots;
    assert.equal(slot!.settings.mode, 'beobachten', 'zwei Geräte dürfen nicht dieselbe Position rebalancen');
    assert.deepEqual([slot!.settings.waitSeconds, slot!.settings.range], [900, { art: 'manuell', unten: 3, oben: 4 }], 'was eingestellt war, gilt weiter');
    assert.equal(slot!.bot!.stats!.samples[0]!.v, 900, 'das Ergebnis zählt vom Anfang der alten an');
    assert.deepEqual(phone.engine.status().ended, [], 'fortgeführt, nicht beendet');
    assert.deepEqual(phone.followed, [['pos-uniswap-v3-8453-5', 'pos-uniswap-v3-8453-6']], 'Schutz und Pool-Wechsler folgen');
    assert.deepEqual(phone.notes, ['🗑️ Entfernt · WETH/USDC #5 · Base']);
    assert.match(phone.texts().join('\n'), /Position #5 gibt es auf Base nicht mehr \(auf einem anderen Gerät oder bei Uniswap V3 geschlossen\)\. Ich habe sie aus der App genommen\./);
    const { compared } = phone.engine.status();
    assert.deepEqual(compared, { at: START, open: [], searching: [] });
    // nothing new: a minute later one search more (a node may lag), then only the small looks
    const searches = () => chains.searches(BASE);
    const first = searches();
    clock.now += MINUTE;
    await phone.engine.compare();
    assert.ok(searches() > first, 'einmal nach');
    const second = searches();
    for (let i = 0; i < 5; i++) {
      clock.now += MINUTE;
      assert.deepEqual((await phone.engine.compare()).added, []);
    }
    assert.equal(searches(), second, 'dann nicht mehr');
    // the app starts anew (iOS does that at every opening): what was searched is known
    phone.save();
    const again = device(chains, storage);
    clock.now += MINUTE;
    await again.engine.compare();
    assert.equal(searches(), second);
    assert.deepEqual(again.ids(), ['pos-uniswap-v3-8453-6']);
  });
});

test('ein Knoten allein, oder einer, der hinterherhinkt, nimmt keine Position heraus; zwei Blicke im Abstand schon', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const storage = memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000) });
    const phone = device(chains, storage, [slotOf('5')]);
    phone.save();
    chains.on(BASE).nonce = 40;
    const [first, ...others] = chains.urls(BASE);
    for (const url of others) chains.node(url, { silent: true });
    // its newest block is older than the last time the app read the position
    const lagging = chains.node(first!, { behind: 3 * HOUR });
    assert.deepEqual((await phone.engine.compare()).gone, []);
    assert.equal(phone.engine.status().slots[0]!.ending, undefined, 'ein alter Block sagt nichts');
    lagging.behind = 0;
    assert.deepEqual((await phone.engine.compare()).gone, []);
    assert.match(phone.engine.status().slots[0]!.ending!.reason, /gibt es auf Base nicht mehr/, 'schon markiert');
    // the app is closed after a moment: the second look counts from there
    phone.save();
    const again = device(chains, storage);
    assert.equal(again.engine.status().slots[0]!.ending!.since, START, 'über den Neustart gemerkt');
    clock.now += 30 * SECOND;
    assert.deepEqual((await again.engine.compare()).gone, ['WETH/USDC #5 (Base)']);
    assert.deepEqual(again.ids(), []);
    assert.equal(again.engine.status().ended[0]!.pair, 'WETH/USDC');
    assert.equal(storage.get('verschwunden'), undefined, 'nichts bleibt liegen');
  });
});

test('wieder da: Ein Knoten kannte die Position nur noch nicht', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const phone = device(chains, memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000) }), [slotOf('5')]);
    chains.on(BASE).nonce = 40;
    const [first, ...others] = chains.urls(BASE);
    for (const url of others) chains.node(url, { silent: true });
    const node = chains.node(first!, { positions: new Map() });
    await phone.engine.compare();
    assert.ok(phone.engine.status().slots[0]!.ending);
    node.positions.set('5', { dex: 'uniswap-v3', owner: ME, liquidity: 1000n * DOLLAR });
    clock.now += MINUTE;
    await phone.engine.compare();
    assert.equal(phone.engine.status().slots[0]!.ending, undefined);
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-8453-5']);
    assert.doesNotMatch(phone.texts().join('\n'), /wieder da/, 'dem Nutzer war nichts gesagt worden');
  });
});

test('hat die App selbst gerade etwas gesendet, nimmt der Blick nichts heraus und die Suche nichts herein', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    let sending = true;
    const phone = device(chains, memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000) }), [slotOf('5')], () => sending);
    chains.on(BASE).nonce = 40;
    chains.on(BASE).positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 1000n * DOLLAR });
    assert.deepEqual(await phone.engine.compare(), { added: [], gone: [], problems: [], failed: [], partial: [] });
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-8453-5']);
    assert.equal(chains.searches(BASE), 0, 'gesucht wird erst danach');
    sending = false;
    clock.now += MINUTE;
    await phone.engine.compare();
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-8453-6']);
  });
});

test('eine leere Position bleibt im Modus „Automatisch“ noch, bis die neue da ist; sonst geht sie sofort', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const storage = memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000), [stateKey('pos-uniswap-v3-8453-7')]: savedState('7', 400) });
    const phone = device(chains, storage, [slotOf('5', { mode: 'automatisch' }), slotOf('7')]);
    const base = chains.on(BASE);
    base.nonce = 40;
    base.positions.set('5', { dex: 'uniswap-v3', owner: ME, liquidity: 0n });
    base.positions.set('7', { dex: 'uniswap-v3', owner: ME, liquidity: 0n });
    assert.deepEqual((await phone.engine.compare()).gone, ['WETH/USDC #7 (Base)']);
    assert.match(phone.engine.status().slots[0]!.ending!.reason, /ist leer: Ihre ganze Liquidität wurde abgezogen/, 'vielleicht füllt der Nutzer sie gleich wieder');
    base.nonce++;
    base.positions.set('8', { dex: 'uniswap-v3', owner: ME, liquidity: 990n * DOLLAR });
    clock.now += MINUTE;
    const done = await phone.engine.compare();
    assert.deepEqual([done.gone, done.added.map((entry) => entry.id)], [['WETH/USDC #5 (Base)'], ['8']]);
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-8453-8']);
    assert.equal(phone.engine.status().slots[0]!.settings.mode, 'beobachten');
    assert.equal(phone.engine.status().slots[0]!.bot!.stats!.samples[0]!.v, 900, 'die Nachfolgerin der Position mit dem passenden Wert');
  });
});

test('wer eine Position selbst öffnet, bekommt sie auch dann, wenn die Suche schneller war', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const phone = device(chains);
    chains.on(BASE).nonce = 3;
    chains.on(BASE).positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 50n * DOLLAR });
    await phone.engine.compare();
    assert.deepEqual([phone.engine.manages(BASE, '6', 'uniswap-v3'), phone.engine.cameBySearch(BASE, '6', 'uniswap-v3')], [true, true]);
    const opening = { usd: 51, gasEth: 0.0001 } as unknown as Opening;
    const slot = await phone.engine.addPosition(BASE, '6', 'uniswap-v3', opening);
    assert.equal(slot.id, 'pos-uniswap-v3-8453-6');
    assert.deepEqual(phone.openings, [opening], 'mit dem, was sie gekostet hat');
    await assert.rejects(phone.engine.addPosition(BASE, '6', 'uniswap-v3'), /wird schon verwaltet/, 'nur einmal');
    // taken out by hand: neither the look nor the search brings it back
    phone.engine.removePosition('pos-uniswap-v3-8453-6');
    clock.now += 13 * HOUR;
    assert.deepEqual((await phone.engine.compare()).added, []);
    assert.deepEqual((await phone.engine.compare({ all: true })).added, []);
  });
});

test('eine Chain, die schweigt, hält die anderen nicht auf, ihre Positionen bleiben und die App sagt es', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const storage = memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000), [stateKey('pos-uniswap-v3-42161-9')]: savedState('9', 300) });
    const phone = device(chains, storage, [slotOf('5'), slotOf('9', {}, 'uniswap-v3', ARBITRUM)]);
    chains.on(BASE).nonce = 40;
    chains.on(ARBITRUM).silent = true;
    const done = await phone.engine.compare();
    assert.deepEqual([done.gone, done.failed], [['WETH/USDC #5 (Base)'], ['Arbitrum']]);
    assert.deepEqual(phone.ids(), ['pos-uniswap-v3-42161-9']);
    assert.deepEqual(phone.engine.status().compared, { at: START, open: ['Arbitrum'], searching: [] });
    chains.on(ARBITRUM).silent = false;
    chains.on(ARBITRUM).nonce = 2;
    clock.now += 2 * MINUTE;
    assert.deepEqual((await phone.engine.compare()).gone, ['WETH/USDC #9 (Arbitrum)']);
    assert.deepEqual(phone.engine.status().compared.open, []);
  });
});

test('Chains ohne die Wallet werden nur alle halbe Stunde angesehen; kommt dort eine Position an, ist sie da', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const phone = device(chains);
    await phone.engine.compare();
    assert.equal(chains.searches(BASE), 0, 'nie benutzt: nichts zu suchen');
    const looks = () => chains.requests.filter((request) => request.chainId === BASE).length;
    const first = looks();
    clock.now += MINUTE;
    await phone.engine.compare();
    assert.equal(looks(), first);
    // someone sends a position there: the wallet itself never sent anything
    chains.on(BASE).positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 50n * DOLLAR });
    clock.now += 30 * MINUTE;
    assert.deepEqual((await phone.engine.compare()).added.map((entry) => entry.id), ['6']);
  });
});

test('Hunderte leere NFTs vor sich: Auch die alte Position dahinter wird gefunden', async () => {
  await withClock(START, async (clock) => {
    const chains = walletChains(() => clock.now);
    const phone = device(chains);
    const base = chains.on(BASE);
    base.nonce = 900;
    base.positions.set('1', { dex: 'uniswap-v3', owner: ME, liquidity: 70n * DOLLAR });
    for (let id = 2; id <= 250; id++) base.positions.set(String(id), { dex: 'uniswap-v3', owner: ME, liquidity: 0n });
    assert.deepEqual((await phone.engine.compare()).added.map((entry) => entry.id), ['1']);
  });
});

test('„Wallet entfernen“, egal an welcher Stelle des Abgleichs: Danach kommt nichts mehr in die App, und kein Merker bleibt', async () => {
  let [stops, addedLate] = [0, 0];
  await withClock(START, async (clock) => {
    for (let stopAt = 1; ; stopAt++) {
      const chains = walletChains(() => clock.now);
      const storage = memoryStorage({ [stateKey('pos-uniswap-v3-8453-5')]: savedState('5', 1000) });
      const phone = device(chains, storage, [slotOf('5')]);
      chains.on(BASE).nonce = 3;
      chains.on(BASE).positions.set('6', { dex: 'uniswap-v3', owner: ME, liquidity: 50n * DOLLAR });
      let then: string[] | undefined;
      chains.hooks.onRequest = (count) => {
        if (count !== stopAt) return;
        phone.engine.stop();
        phone.engine.forgetRemoved();
        then = phone.ids();
      };
      await phone.engine.compare();
      if (!then) break; // it was through before
      stops++;
      addedLate += phone.ids().filter((id) => !then!.includes(id)).length;
      assert.deepEqual([...storage.data.keys()].filter((key) => key.startsWith('walletStand') || key === 'verschwunden'), [], `gestoppt bei Anfrage ${stopAt}`);
    }
  });
  assert.equal(addedLate, 0);
  assert.ok(stops > 20, `${stops} Stellen`);
});
