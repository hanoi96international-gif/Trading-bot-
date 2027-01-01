// The record of a position's profit and loss in the engine (src/app/engine.ts): there right after a start of the app,
// before any chain answered, and carried on by the position that takes the place of an ended one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Engine, LogBuffer, type EndedPosition, succeeds } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings, newSlot, stateKey } from '../src/app/settings.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { emptyState, lastReinvested } from '../src/state.ts';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 1);
const KEY = `0x${'11'.repeat(32)}`;

const stats = (from: number, values: number[], unit = 'USD') => ({
  unit,
  since: from,
  gas: 0,
  gasEth: 0,
  payout: 0,
  samples: values.map((v, i) => ({ t: from + i * HOUR, v, g: 0, p: 0 })),
});

function memory(entries: Record<string, unknown>) {
  const map = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  return { get: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
}

function ended(change: Partial<EndedPosition> = {}): EndedPosition {
  return {
    id: 'pos-8453-7',
    chainId: '8453',
    label: '#9',
    dex: 'aero',
    pool: '0xPool',
    tokenId: '9',
    pair: 'WETH/USDC',
    addedAt: START,
    endedAt: START + 3 * HOUR,
    reason: 'Position #9 ist leer: ihre ganze Liquidität wurde abgezogen (z. B. auf aero.xyz geschlossen).',
    stats: stats(START, [1000, 1050, 1100]),
    history: [],
    ...change,
  };
}

test('nach dem Start (auch nach einem Update) zählt jede Position mit ihrem letzten Wert, bevor eine Chain antwortet', () => {
  const settings = defaultSettings();
  settings.slots.push(newSlot('8453', '7'), newSlot('42161', '8', 'uniswap-v3'), newSlot('8453', '12'));
  const storage = memory({
    [stateKey('pos-8453-7')]: { version: 1, tokenId: '11', pair: { symbols: ['WETH', 'USDC'], addresses: ['0xWeth', '0xUsdc'] }, stats: stats(START, [1000, 1040]), history: [{ at: START, oldTokenId: '7', newTokenId: '11' }, { kind: 'compound', at: START, oldTokenId: '11', newTokenId: '11' }] },
    [stateKey('pos-uniswap-v3-42161-8')]: { version: 1, tokenId: '8', pair: { symbols: ['WETH'], addresses: 7 }, stats: stats(START, [500, 480]) },
    beendet: [ended({ id: 'pos-8453-3', stats: stats(START - 90 * HOUR, [200, 215]) })],
  });
  const engine = new Engine(KEY, { platform: { storage }, settings, contracts: {}, log: new LogBuffer(storage as never) } as never);
  const status = engine.status();
  const amount = (index: number) => status.slots[index]!.result?.pnl.find((entry) => entry.key === 'gesamt')?.amount;
  assert.deepEqual([amount(0), amount(1), amount(2)], [40, -20, undefined]);
  assert.equal(status.slots[0]!.result!.asOf, START + HOUR);
  assert.deepEqual([status.slots[0]!.pair?.symbols.join('/'), status.slots[1]!.pair, status.slots[2]!.pair], ['WETH/USDC', undefined, undefined], 'das Paar steht da, wo es gelesen war; ein kaputtes zählt nicht');
  assert.deepEqual([status.slots[0]!.result!.rebalances, status.slots[1]!.result!.rebalances], [1, 0], 'ein Compound ist kein Rebalance');
  assert.deepEqual([status.slots[0]!.label, status.slots[2]!.label], ['#11 (vorher #7)', '#12'], 'die Nummer von jetzt, nicht die vom Anfang');
  assert.deepEqual(status.slots.map((slot) => slot.history.map((entry) => entry.kind)), [['compound', 'rebalance'], [], []], 'der Verlauf ist ohne Netz da');
  const { total } = status;
  assert.deepEqual([total!.positions, total!.older, total!.ended, total!.value], [2, 2, 1, 1520]);
  assert.equal(total!.pnl[total!.pnl.length - 1]!.amount, 40 - 20 + 15);
});

test('eine leere oder weggeschickte Position zählt in der Summe 0 $, ihr Ergebnis zählt weiter', () => {
  const settings = defaultSettings();
  settings.slots.push(newSlot('8453', '7'), newSlot('8453', '8'), newSlot('8453', '9'), newSlot('8453', '10'), newSlot('8453', '11'));
  const storage = memory(Object.fromEntries(['7', '8', '9', '10', '11'].map((id) => [stateKey(`pos-8453-${id}`), { version: 1, tokenId: id, stats: stats(START, [1000, 1040]) }])));
  const engine = new Engine(KEY, { platform: { storage }, settings, contracts: {}, log: new LogBuffer(storage as never) } as never);
  const slots = engine.status().slots;
  const read = (index: number, view: object, rebalance?: object) => Object.assign(slots[index]!, { bot: { position: { empty: false, inWallet: true, ...view }, rebalance, stats: stats(START, [1000, 1040]) } });
  read(0, {});
  read(1, { empty: true });
  read(2, { inWallet: false });
  // in the middle of a rebalance it is empty too: its money is on the way
  read(3, { empty: true }, { stepName: 'Swap' });
  // closed: the chain does not know it any more, its last look is still there
  read(4, {});
  slots[4]!.ending = { reason: 'geschlossen', since: START };
  const sources = engine.resultSources(slots);
  assert.deepEqual([sources.value, sources.positions, sources.list.length], [2080, 2, 5]);
});

test('welche Position eine beendete fortführt: dieselbe Nummer, oder derselbe Pool bald danach mit ähnlichem Wert', () => {
  const slot = newSlot('8453', '20');
  const status = { pair: 'WETH/USDC', position: { pool: '0xPool' } } as never;
  const first = { t: START + 5 * HOUR, v: 1080 };
  const score = (entry: EndedPosition, at = first, settings = slot, ids = ['20']) => succeeds(entry, settings, status, ids, at);
  assert.ok(score(ended())! < 0.05, 'auf einem anderen Gerät neu aufgestellt');
  assert.equal(score(ended({ pool: '0xOther' })), undefined, 'ein anderer Pool');
  assert.equal(score(ended({ chainId: '10' })), undefined);
  assert.equal(score(ended(), { t: START + HOUR, v: 1080 }), undefined, 'es gab sie schon vorher');
  assert.equal(score(ended(), { t: START + 5 * HOUR, v: 5000 }), undefined, 'viel mehr Geld: eine andere Position');
  assert.equal(score(ended({ reason: 'Position #9 ist aufgelöst (Positions-Schutz).' })), undefined, 'der Nutzer wollte heraus');
  assert.equal(score(ended({ reason: 'von Hand aus der App entfernt' })), undefined);
  assert.equal(score(ended({ reason: 'von Hand aus der App entfernt', tokenId: '20' }), { t: START + 900 * HOUR, v: 5000 }), 0, 'dieselbe Nummer wieder hinzugefügt');
  // entries of older versions name neither DEX nor pool: the id and the pair tell
  const old = { dex: undefined, pool: undefined, tokenId: undefined };
  assert.ok(score(ended(old)) !== undefined);
  assert.equal(score(ended({ ...old, pair: 'WETH/AERO' })), undefined);
  assert.equal(score(ended({ ...old, id: 'pos-uniswap-v3-8453-7' })), undefined);
  assert.ok(score(ended({ ...old, id: 'pos-uniswap-v3-8453-7' }), first, newSlot('8453', '20', 'uniswap-v3')) !== undefined);
});

test('„letzter Compound“ nennt nur, was wirklich wieder angelegt wurde: nicht das Hinzufügen, keine Auszahlung, nichts von einem anderen Gerät', () => {
  const at = (hours: number) => START + hours * HOUR;
  assert.equal(lastReinvested([]), undefined, 'eben erst hinzugefügt: die Uhr des nächsten Compounds läuft, einen letzten gab es nicht');
  assert.equal(lastReinvested([{ at: at(1) }]), at(1), 'ein Rebalance legt die Erträge mit an');
  assert.equal(lastReinvested([{ at: at(1) }, { kind: 'compound', at: at(2) }]), at(2));
  assert.equal(lastReinvested([{ kind: 'compound', at: at(2) }, { kind: 'increase', at: at(3) }]), at(3), 'Erhöhen nimmt sie auch mit');
  assert.equal(lastReinvested([{ kind: 'compound', at: at(2) }, { kind: 'claim', at: at(3) }, { kind: 'decrease', at: at(4) }, { kind: 'exit', at: at(5) }]), at(2), 'eine Auszahlung legt nichts an');
  assert.equal(lastReinvested([{ kind: 'compound', at: at(2) }, { at: at(3), elsewhere: true }]), undefined, 'anderswo neu aufgestellt: wann, weiß niemand');
  assert.equal(lastReinvested([{ at: at(3), elsewhere: true }, { kind: 'compound', at: at(4) }]), at(4));

  // the bot itself: a position found a moment ago has a clock for its next compound, but no last one
  const bot = new Rebalancer({ dex: 'uniswap-v3', compoundHours: 24, ...DEFAULT_CONTRACTS } as never, { chainId: 8453n, chainName: 'Base', provider: {} } as never, {} as never, {} as never, KEY);
  const compound = (change: object) => (Object.assign(bot, { state: { ...emptyState(), lastCompoundAt: at(1), ...change } }), bot.status().compound);
  assert.deepEqual([compound({}).last, compound({}).next], [undefined, at(25)]);
  assert.deepEqual([compound({ history: [{ kind: 'compound', at: at(1) }] }).last, compound({}).next], [at(1), at(25)]);
});
