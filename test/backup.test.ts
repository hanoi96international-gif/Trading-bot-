import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupName, backupSummary, collectBackup, openBackup, restoreBackup, sealBackup, settledBot, settledSolana, settledState, summaryText } from '../src/app/backup.ts';
import { defaultSettings, stateKey, type AppSettings } from '../src/app/settings.ts';

const ME = '0x1111111111111111111111111111111111111111';

function memory(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  return { data, get: (key: string) => data.get(key), set: (key: string, value: string) => void data.set(key, value), remove: (key: string) => void data.delete(key) };
}

function filled() {
  const settings = { ...defaultSettings(), running: true, slots: [{ id: 'pos-1' }], bots: [{ id: 'bot-1', kind: 'order' }] } as unknown as AppSettings;
  const storage = memory({
    einstellungen: JSON.stringify(settings),
    [stateKey('pos-1')]: JSON.stringify({ stats: { gas: 1 }, history: [1, 2], rebalance: { step: 'swap' }, exited: { at: 1 }, doubt: { since: 1 }, leftover0: '77', leftover1: '5' }),
    solanaPositions: JSON.stringify([{ id: 's1', mint: 'M', job: { kind: 'exit' }, doubt: { since: 1 }, leftoverA: '9', stats: {} }, { id: 's2', mint: '', job: { kind: 'create' } }]),
    kassenbuch: '["2026-12"]',
    'kassenbuch/2026-12': '[{},{}]',
    geheimes: 'private key',
    vault: 'sealed',
  });
  return { settings, storage };
}

test('a backup comes back with the password only, and never holds what is not on its list', async () => {
  const { settings, storage } = filled();
  const content = collectBackup(storage, settings, { address: ME, solana: 'Sol1' }, ['kassenbuch', 'kassenbuch/2026-12'], '1.64.0', 1000);
  assert.ok(!('geheimes' in content.data) && !('vault' in content.data));
  assert.equal(summaryText(backupSummary(content)), '3 Positionen, 1 Bot, 2 Transaktionen');
  const file = await sealBackup(content, 'langes Passwort', 1000);
  assert.ok(!file.includes('einstellungen') && !file.includes(ME));
  await assert.rejects(openBackup(file, 'falsches Passwort'), /Passwort passt nicht/);
  await assert.rejects(openBackup('{"a":1}', 'x'), /keine Sicherung/);
  await assert.rejects(openBackup('hallo', 'x'), /keine Sicherung/);
  await assert.rejects(openBackup(JSON.stringify({ ...JSON.parse(file), format: 2 }), 'x'), /neueren Version/);
  await assert.rejects(sealBackup(content, 'kurz'), /mindestens 8/);
  assert.deepEqual(await openBackup(file, 'langes Passwort'), content);
});

test('restoring: the record stays, open steps and leftovers go, the bot is off and the bots are halted', async () => {
  const { settings, storage } = filled();
  const content = collectBackup(storage, settings, { address: ME, solana: 'Sol1' }, ['kassenbuch', 'kassenbuch/2026-12'], '1.64.0', 1000);
  content.data.fremd = 'x';
  const target = memory();
  restoreBackup(target, content, ME.toUpperCase().replace('0X', '0x'), 'Sol1');
  assert.deepEqual(JSON.parse(target.get(stateKey('pos-1'))!), { stats: { gas: 1 }, history: [1, 2], leftover0: '0', leftover1: '0' });
  assert.deepEqual(JSON.parse(target.get('solanaPositions')!), [{ id: 's1', mint: 'M', stats: {} }]);
  const back = JSON.parse(target.get('einstellungen')!) as AppSettings;
  assert.deepEqual([back.running, back.botsHalted], [false, true]);
  assert.equal(target.get('kassenbuch/2026-12'), '[{},{}]');
  assert.equal(target.get('fremd'), undefined);
});

test('restoring: another wallet is refused before anything is written, another Solana wallet keeps its positions out', () => {
  const { settings, storage } = filled();
  const content = collectBackup(storage, settings, { address: ME, solana: 'Sol1' }, [], '1.64.0', 1000);
  const target = memory();
  assert.throws(() => restoreBackup(target, content, '0x2222222222222222222222222222222222222222', 'Sol1'), /anderen Wallet/);
  assert.equal(target.data.size, 0);
  restoreBackup(target, content, ME, 'Sol2');
  assert.equal(target.get('solanaPositions'), undefined);
  content.data.einstellungen = 'kaputt';
  assert.throws(() => restoreBackup(memory(), content, ME), /keine lesbaren Einstellungen/);
});

test('restoring: a bot does not go on with what it was in the middle of', () => {
  const { settings, storage } = filled();
  storage.set('bot/bot-1', JSON.stringify({ move: { phase: 'create', title: 'Aero CL100 → Uniswap V3' }, pending: { title: 'x' }, toSwap: [{}], armedAt: 5, trade: { action: 'enter' }, note: 'zieht um', spent: 12, holding: { amount: '7' }, inFlight: { at: 1 }, history: [{ at: 1, text: 'alt' }] }));
  storage.set('freigaben', '[{"chainId":"8453"}]');
  const content = collectBackup(storage, settings, { address: ME }, [], '1.65.0', 1000);
  const target = memory();
  restoreBackup(target, content, ME);
  const state = JSON.parse(target.get('bot/bot-1')!) as { history: { at: number; text: string }[] } & Record<string, unknown>;
  assert.deepEqual(Object.keys(state).sort(), ['history', 'holding', 'inFlight', 'spent']);
  assert.match(state.history[0]!.text, /^Umzug Aero CL100 → Uniswap V3 war beim Sichern noch nicht fertig/);
  assert.equal(state.history[1]!.text, 'alt');
  assert.equal(target.get('freigaben'), '[{"chainId":"8453"}]', 'Verträge, die im Browser freigegeben wurden');
  // a sale that waited goes on, it only sells what the bot still holds
  assert.deepEqual(JSON.parse(settledBot('{"trade":{"action":"exit"},"history":[]}', 1)), { history: [], trade: { action: 'exit' } });
});

test('a basket that was half bought does not go on after a restore: the other phone may have bought the rest', () => {
  const run = (states: string[]) => ({ at: 5, parts: states.map((state) => ({ token: 'x', amount: '1', state })) });
  const open = JSON.parse(settledBot(JSON.stringify({ run: run(['done', 'open']), nextAt: 9, parts: { x: { bought: 1 } }, history: [{ at: 1 }] }), 7));
  assert.equal(open.run, undefined);
  assert.deepEqual([open.nextAt, open.parts], [9, { x: { bought: 1 } }], 'its time and what it holds stay');
  assert.match(open.history[0].text, /Korbs war beim Sichern noch nicht fertig/);
  assert.equal(open.history.length, 2);
  // all of it bought: nothing to tell
  assert.equal(JSON.parse(settledBot(JSON.stringify({ run: run(['done']), history: [] }), 7)).history.length, 0);
});

test('states that cannot be read stay as they are', () => {
  assert.equal(settledBot('kaputt', 1), 'kaputt');
  assert.equal(settledState('kaputt'), 'kaputt');
  assert.equal(settledSolana('kaputt'), 'kaputt');
  assert.equal(backupName(new Date(2026, 0, 3).getTime()), 'Conan-Money-Sicherung-2026-01-03.json');
});
