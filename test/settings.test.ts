import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryStorage } from '../src/app/platform.ts';
import {
  ValidationError,
  applyChainPatch,
  applyGlobalPatch,
  applySlotPatch,
  cleanRelayKey,
  defaultSettings,
  dexChainIds,
  knownChainIds,
  loadSettings,
  maxGasOf,
  newSlot,
  parseChainId,
  parsePositionId,
  resolveLegacyChain,
  rpcUrlOf,
  saveSettings,
  slotConfig,
  slotContracts,
  slotDex,
} from '../src/app/settings.ts';

const CONTRACTS = {
  positionManager: '0x4857DB576eE0e45F10525eC59527BfD10beeC60b',
  swapRouter: '0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418',
  quoter: '0x1dDfeC5058180C207F55BB77D95AcDd0d8227868',
  swapPriorityFeeGwei: 0,
};

test('new positions start in observe mode, with the start range and daily compounding', () => {
  const slot = newSlot('8453', '123');
  assert.equal(slot.id, 'pos-8453-123');
  assert.equal(slot.mode, 'beobachten');
  assert.deepEqual(slot.range, { art: 'start' });
  assert.equal(slot.compoundHours, 24);
  const cfg = slotConfig(defaultSettings(), slot, CONTRACTS);
  assert.equal(cfg.testMode, true);
  assert.equal(cfg.range, undefined);
  assert.equal(cfg.compoundHours, 24);
  assert.equal(cfg.positionId, 123n);
  assert.equal(cfg.rpcUrl, 'https://mainnet.base.org');
  assert.equal(cfg.maxGasGwei, 1);
});

test('slot changes are checked and applied all or nothing', () => {
  const slot = newSlot('4663', '7');
  applySlotPatch(slot, { mode: 'automatisch', range: { art: 'manuell', unten: '0,5', oben: 0.5 }, compoundHours: 12 });
  assert.equal(slot.mode, 'automatisch');
  assert.deepEqual(slot.range, { art: 'manuell', unten: 0.5, oben: 0.5 });
  assert.equal(slot.compoundHours, 12);
  const cfg = slotConfig(defaultSettings(), slot, CONTRACTS);
  assert.deepEqual(cfg.range, { below: 0.5, above: 0.5 });
  assert.equal(cfg.testMode, false);

  // the range optimizer
  const auto = newSlot('8453', '8');
  applySlotPatch(auto, { range: { art: 'auto' } });
  assert.deepEqual(auto.range, { art: 'auto' });
  const autoCfg = slotConfig(defaultSettings(), auto, CONTRACTS);
  assert.equal(autoCfg.autoRange, true);
  assert.equal(autoCfg.range, undefined);
  assert.equal(cfg.autoRange, undefined, 'a manual range is not the optimizer');

  const before = structuredClone(slot);
  assert.throws(() => applySlotPatch(slot, { mode: 'beobachten', range: { art: 'manuell', unten: 95, oben: 1 } }), ValidationError);
  assert.throws(() => applySlotPatch(slot, { range: { art: 'irgendwie' } }), ValidationError);
  assert.throws(() => applySlotPatch(slot, { compoundHours: 200 }), ValidationError);
  assert.throws(() => applySlotPatch(slot, { mode: 'turbo' }), ValidationError);
  assert.throws(() => applySlotPatch(slot, { geheim: 1 }), ValidationError);
  assert.deepEqual(slot, before);
  applySlotPatch(slot, { compoundHours: 0, range: { art: 'start' } });
  assert.equal(slot.compoundHours, 0);
  assert.deepEqual(slot.range, { art: 'start' });
});

test('global settings: Telegram and limits are validated', () => {
  const settings = defaultSettings();
  applyGlobalPatch(settings, { intervalSeconds: '90', running: true });
  assert.equal(settings.intervalSeconds, 90);
  assert.equal(settings.running, true);
  assert.throws(() => applyGlobalPatch(settings, { rpcUrl: 'https://mainnet.optimism.io' }), ValidationError);
  assert.throws(() => applyGlobalPatch(settings, { intervalSeconds: 5 }), ValidationError);
  assert.throws(() => applyGlobalPatch(settings, { telegramToken: 'abc' }), ValidationError);
  applyGlobalPatch(settings, { telegramToken: '123456:AAHabcdefghijklmnopqrstuv', telegramChatId: '-1001' });
  assert.equal(settings.telegramChatId, '-1001');
  applyGlobalPatch(settings, { telegramToken: '' });
  assert.equal(settings.telegramToken, undefined);
});

test('a global change keeps the objects of the positions (later changes of a position are saved)', () => {
  const settings = defaultSettings();
  const slot = newSlot('8453', '7');
  settings.slots.push(slot);
  const slots = settings.slots;
  const chains = settings.chains;
  applyGlobalPatch(settings, { running: true, intervalSeconds: 120 });
  assert.equal(settings.slots, slots);
  assert.equal(settings.slots[0], slot);
  assert.equal(settings.chains, chains);
  applySlotPatch(slot, { stake: 'nein' });
  assert.equal(JSON.parse(JSON.stringify(settings)).slots[0].stake, 'nein');
  // a refused value changes nothing
  assert.throws(() => applyGlobalPatch(settings, { running: false, intervalSeconds: 5 }), ValidationError);
  assert.equal(settings.running, true);
});

test('every app chain has a public RPC; own RPC URL and gas limit per chain', () => {
  const settings = defaultSettings();
  assert.deepEqual(knownChainIds(settings), ['8453', '1', '4663', '42161', '10', '57073', '56', '137', '43114', '130', '196', '5000', '999', '5042']);
  assert.equal(rpcUrlOf(settings, '4663'), 'https://rpc.mainnet.chain.robinhood.com');
  assert.equal(maxGasOf(settings, '1'), 5);
  assert.equal(maxGasOf(settings, '5042'), 0);

  applyChainPatch(settings, '4663', { rpcUrl: ' https://robinhood.example.com/v1/key ', maxGasGwei: '0,5' });
  assert.equal(rpcUrlOf(settings, '4663'), 'https://robinhood.example.com/v1/key');
  assert.equal(maxGasOf(settings, '4663'), 0.5);
  assert.equal(rpcUrlOf(settings, '8453'), 'https://mainnet.base.org');
  assert.throws(() => applyChainPatch(settings, '4663', { rpcUrl: 'javascript:alert(1)' }), ValidationError);
  // unencrypted only to an own node at home
  assert.throws(() => applyChainPatch(settings, '8453', { rpcUrl: 'http://mainnet.base.org' }), /Heimnetz/);
  assert.throws(() => applyChainPatch(settings, '8453', { rpcUrl: 'http://8.8.8.8:8545' }), /Heimnetz/);
  for (const local of ['http://127.0.0.1:8545', 'http://192.168.1.20:8545', 'http://node.local:8545', 'http://[::1]:8545']) {
    applyChainPatch(settings, '8453', { rpcUrl: local });
    assert.equal(rpcUrlOf(settings, '8453'), local);
  }
  // empty: back to the defaults, nothing stored
  applyChainPatch(settings, '4663', { rpcUrl: '', maxGasGwei: '' });
  applyChainPatch(settings, '8453', { rpcUrl: '' });
  assert.deepEqual(settings.chains, {});

  // a local test chain is known once it has an RPC URL
  assert.throws(() => parseChainId(settings, '31337'), ValidationError);
  applyChainPatch(settings, '31337', { rpcUrl: 'http://127.0.0.1:8545' });
  assert.equal(parseChainId(settings, '31337'), '31337');
  assert.throws(() => applyChainPatch(settings, '31337', { rpcUrl: '' }), ValidationError);
  assert.equal(parseChainId(settings, ' 4663'), '4663');
});

test('settings of version 1 (one network for everything) are taken over', () => {
  const v1 = {
    version: 1,
    running: true,
    rpcUrl: 'https://mainnet.optimism.io',
    intervalSeconds: 120,
    maxGasGwei: 2,
    maxRebalancesPerDay: 3,
    keepAwake: false,
    telegramChatId: '42',
    slots: [{ id: 'pos-77', positionId: '77', mode: 'automatisch', range: { art: 'manuell', unten: 1, oben: 2 }, stake: 'ja', compoundHours: 6, waitMinutes: 5, slippagePercent: 0.5, addedAt: 1 }],
  };
  const storage = memoryStorage({ einstellungen: JSON.stringify(v1) });
  const loaded = loadSettings(storage);
  assert.equal(loaded.version, 2);
  assert.equal(loaded.running, true);
  assert.equal(loaded.intervalSeconds, 120);
  assert.equal(loaded.telegramChatId, '42');
  assert.deepEqual(loaded.chains, { '10': { maxGasGwei: 2 } });
  // the id stays, the bot state stored under it stays the position's
  assert.equal(loaded.slots[0]!.id, 'pos-77');
  assert.equal(loaded.slots[0]!.chainId, '10');
  assert.equal(loaded.slots[0]!.mode, 'automatisch');
  // 5 minutes were the old default: now 30 s
  assert.equal(loaded.slots[0]!.waitSeconds, 30);
  assert.equal('waitMinutes' in loaded.slots[0]!, false);
  assert.equal(loaded.legacyRpcUrl, undefined);

  // an own RPC URL: its chain is asked later
  const own = loadSettings(memoryStorage({ einstellungen: JSON.stringify({ ...v1, rpcUrl: 'https://base.example.com/key', maxGasGwei: 1 }) }));
  assert.equal(own.slots[0]!.chainId, '');
  assert.equal(own.legacyRpcUrl, 'https://base.example.com/key');
  assert.equal(slotConfig(own, own.slots[0]!, CONTRACTS).rpcUrl, 'https://base.example.com/key');
  resolveLegacyChain(own, '8453');
  assert.equal(own.slots[0]!.chainId, '8453');
  assert.deepEqual(own.chains, { '8453': { rpcUrl: 'https://base.example.com/key' } });
  assert.equal(own.legacyRpcUrl, undefined);
  assert.equal(slotConfig(own, own.slots[0]!, CONTRACTS).rpcUrl, 'https://base.example.com/key');
});

test('stored settings of an older version get the new fields', () => {
  const storage = memoryStorage();
  const settings = defaultSettings();
  settings.slots.push(newSlot('8453', '5'));
  saveSettings(storage, settings);
  const stored = JSON.parse(storage.get('einstellungen')!);
  delete stored.slots[0].compoundHours;
  delete stored.running;
  storage.set('einstellungen', JSON.stringify(stored));
  const loaded = loadSettings(storage);
  assert.equal(loaded.slots[0]!.compoundHours, 24);
  assert.equal(loaded.running, false);
  assert.deepEqual(loadSettings(memoryStorage()), defaultSettings());
});

test('position numbers', () => {
  assert.equal(parsePositionId(' #00123 '), '123');
  assert.throws(() => parsePositionId('12a'), ValidationError);
  assert.throws(() => parsePositionId(''), ValidationError);
});

test('waiting time: minutes of 1.2.3 become seconds, the old default 5 min becomes 60 s', () => {
  const settings = defaultSettings();
  settings.slots.push(newSlot('8453', '5'), newSlot('8453', '6'), newSlot('8453', '7'));
  const stored = JSON.parse(JSON.stringify(settings));
  for (const [index, minutes] of [5, 10, 0].entries()) {
    delete stored.slots[index].waitSeconds;
    stored.slots[index].waitMinutes = minutes;
  }
  const loaded = loadSettings(memoryStorage({ einstellungen: JSON.stringify(stored) }));
  assert.deepEqual(
    loaded.slots.map((slot) => slot.waitSeconds),
    [30, 600, 0],
  );
  assert.equal(newSlot('8453', '8').waitSeconds, 30);
  // 60 s, the default up to 1.53.0, becomes 30 s once; chosen by hand afterwards it stays
  const old = JSON.parse(JSON.stringify(settings));
  old.slots[0].waitSeconds = 60;
  old.slots[1].waitSeconds = 90;
  delete old.waitDefault30;
  const moved = loadSettings(memoryStorage({ einstellungen: JSON.stringify(old) }));
  assert.deepEqual([moved.slots[0]!.waitSeconds, moved.slots[1]!.waitSeconds], [30, 90]);
  assert.equal(moved.waitDefault30, true);
  const chosen = loadSettings(memoryStorage({ einstellungen: JSON.stringify({ ...old, waitDefault30: true }) }));
  assert.equal(chosen.slots[0]!.waitSeconds, 60);
  assert.equal(slotConfig(loaded, loaded.slots[1]!, CONTRACTS).waitSeconds, 600);
  const slot = loaded.slots[0]!;
  applySlotPatch(slot, { waitSeconds: '45' });
  assert.equal(slot.waitSeconds, 45);
  assert.throws(() => applySlotPatch(slot, { waitSeconds: '-1' }), ValidationError);
  assert.throws(() => applySlotPatch(slot, { waitMinutes: '5' }), ValidationError);
});

test('Uniswap positions: own slot id per DEX, the contracts of the DEX on the slot chain', () => {
  const aero = newSlot('8453', '7');
  const uni = newSlot('8453', '7', 'uniswap-v3');
  assert.equal(aero.id, 'pos-8453-7', 'Aero keeps the ids of older versions');
  assert.equal(uni.id, 'pos-uniswap-v3-8453-7');
  assert.equal(slotDex(aero), 'aero');
  assert.equal(slotDex(uni), 'uniswap-v3');
  assert.equal(slotContracts(aero, CONTRACTS).positionManager, CONTRACTS.positionManager);
  assert.equal(slotContracts(uni, CONTRACTS).positionManager, '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1');
  assert.equal(slotContracts({ ...uni, chainId: '1' }, CONTRACTS).swapRouter, '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45');
  // a chain without Uniswap in the app: no contracts, the bot then reports a missing position manager
  assert.equal(slotContracts({ ...uni, chainId: '5000' }, CONTRACTS).positionManager, '');
  const settings = defaultSettings();
  assert.deepEqual(dexChainIds(settings, 'uniswap-v3', CONTRACTS).sort(), ['1', '10', '130', '137', '196', '42161', '43114', '4663', '5042', '56', '57073', '8453', '999']);
  // Aero only where it has its own contracts (not on BNB Chain, Polygon, Avalanche, Unichain)
  assert.deepEqual(dexChainIds(settings, 'aero', CONTRACTS), ['8453', '1', '4663', '42161', '10', '57073', '5042']);
  const config = slotConfig(settings, uni, CONTRACTS);
  assert.equal(config.dex, 'uniswap-v3');
  assert.equal(config.positionManager, '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1');
  assert.equal(config.quoter, '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a');
});

test('compound by the gas: default of new positions, once for the old default 24 h, a choice by hand stays', () => {
  const contracts = CONTRACTS;
  const fresh = newSlot('8453', '9');
  assert.equal(fresh.compoundAuto, true);
  assert.equal(slotConfig(defaultSettings(), fresh, contracts).compoundAuto, true);

  // settings of 1.56.0: the old default (24 h), hours chosen by hand and "aus"
  const storage = memoryStorage();
  const old = defaultSettings();
  for (const [id, hours] of [['1', 24], ['2', 6], ['3', 0]] as const) {
    const slot = newSlot('8453', id);
    delete slot.compoundAuto;
    slot.compoundHours = hours;
    old.slots.push(slot);
  }
  saveSettings(storage, old);
  const loaded = loadSettings(storage);
  assert.deepEqual(loaded.slots.map((slot) => slot.compoundAuto), [true, false, false]);
  assert.equal(loaded.compoundAutoDefault, true);
  assert.equal(slotConfig(loaded, loaded.slots[1]!, contracts).compoundAuto, undefined);
  assert.equal(slotConfig(loaded, loaded.slots[1]!, contracts).compoundHours, 6);

  // after the switch: 24 h set by hand stays 24 h
  applySlotPatch(loaded.slots[0]!, { compoundHours: 24 });
  assert.equal(loaded.slots[0]!.compoundAuto, false);
  saveSettings(storage, loaded);
  const again = loadSettings(storage);
  assert.equal(again.slots[0]!.compoundAuto, false);
  assert.equal(again.slots[0]!.compoundHours, 24);

  // "automatisch" from "aus": the schedule without prices is 24 h
  applySlotPatch(again.slots[2]!, { compoundHours: 'auto' });
  assert.equal(again.slots[2]!.compoundAuto, true);
  assert.equal(again.slots[2]!.compoundHours, 24);
  const cfg = slotConfig(again, again.slots[2]!, contracts);
  assert.equal(cfg.compoundAuto, true);
  assert.equal(cfg.compoundHours, 24);
  assert.throws(() => applySlotPatch(again.slots[2]!, { compoundHours: 'oft' }), ValidationError);
});

test('the Relay API key: pasted text is cleaned, an id or the shortened display is named for what it is', () => {
  const key = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
  assert.equal(cleanRelayKey(key), key);
  assert.equal(cleanRelayKey(`  ${key}\n`), key);
  assert.equal(cleanRelayKey(`x-api-key: ${key}`), key);
  assert.equal(cleanRelayKey(`„${key}“`), key);
  assert.equal(cleanRelayKey(`"${key}"`), key);
  assert.equal(cleanRelayKey(''), '');
  assert.equal(cleanRelayKey(undefined), '');
  assert.throws(() => cleanRelayKey('app_id_0123456789abcdef'), /nur eine Kennung/);
  assert.throws(() => cleanRelayKey('key_id_0123456789abcdef'), /nur eine Kennung/);
  for (const shown of ['0b1c...e9f0', '0b1c2d3e…e9f0', '••••••••e9f0', '********e9f0']) assert.throws(() => cleanRelayKey(shown), /gekürzte Anzeige/, shown);
  assert.throws(() => cleanRelayKey('kurz'), ValidationError);
  assert.throws(() => cleanRelayKey('Schlüssel für Relay'), ValidationError);

  const app = defaultSettings();
  applyGlobalPatch(app, { relayApiKey: ` ${key} ` });
  assert.equal(app.relayApiKey, key);
  assert.throws(() => applyGlobalPatch(app, { relayApiKey: 'app_id_0123456789abcdef' }), ValidationError);
  assert.equal(app.relayApiKey, key, 'the saved one stays');
  applyGlobalPatch(app, { relayApiKey: '' });
  assert.equal(app.relayApiKey, undefined);
});
