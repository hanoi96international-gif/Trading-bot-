import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayOf, firstDay, reportDue, reportText } from '../src/app/daily-report.ts';
import { HEARTBEAT_MS, Heartbeat } from '../src/app/heartbeat.ts';
import type { PnlValue } from '../src/pnl.ts';

const pnl = (key: PnlValue['key'], amount: number, percent?: number) => ({ key, label: key, amount, base: 100, percent, partial: false }) as PnlValue;
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 30).getTime();

test('the summary: result, earnings, positions, what was done and what hangs', () => {
  const text = reportText({
    pnl: [pnl('tag', -12.345, -1.23), pnl('gesamt', 250)],
    earned: 18.2,
    value: 1500,
    inRange: 2,
    outOfRange: 1,
    done: new Map([['Rebalance', 3], ['Compound', 1]]),
    problems: ['WETH/USDC (Base): zu wenig ETH für Gas'],
  });
  assert.equal(
    text,
    '24 h: −12,35 $ (−1,2 %), gesamt +250,00 $. Gebühren und Rewards: 18,20 $. 3 Positionen, 1.500,00 $, 1 außerhalb der Range. 3 × Rebalance, 1 × Compound. Bitte ansehen: WETH/USDC (Base): zu wenig ETH für Gas.',
  );
  assert.equal(reportText({ pnl: [], value: 0, inRange: 0, outOfRange: 0, done: new Map(), problems: [] }), undefined);
  // less than half a cent is no loss
  assert.match(reportText({ pnl: [pnl('tag', -0.003)], value: 5, inRange: 1, outOfRange: 0, done: new Map(), problems: [] })!, /^24 h: 0,00 \$/);
  assert.equal(reportText({ pnl: [], value: 5, inRange: 1, outOfRange: 0, done: new Map(), problems: [] }), 'Eine Position, 5,00 $, in der Range.');
});

test('the summary comes once a day from its hour on, and not for a day the app did not see', () => {
  assert.equal(reportDue(20, undefined, at(22, 21)), false);
  assert.equal(firstDay(20, at(22, 21)), dayOf(at(22, 12)));
  assert.equal(firstDay(20, at(22, 9)), dayOf(at(21, 12)));
  assert.equal(reportDue(20, dayOf(at(21, 12)), at(22, 9)), false);
  assert.equal(reportDue(20, dayOf(at(21, 12)), at(22, 20)), true);
  assert.equal(reportDue(20, dayOf(at(22, 12)), at(22, 23)), false);
  assert.equal(reportDue(-1, dayOf(at(21, 12)), at(22, 20)), false);
});

test('the watchdog hears from the app every five minutes at most, and only while a chain answers', async () => {
  const calls: string[] = [];
  const clock = { now: 1_000_000 };
  let status = 200;
  const heartbeat = new Heartbeat(async (url, body) => {
    calls.push(`${url}|${body}`);
    return { status, body: 'OK' } as never;
  }, () => clock.now);
  await heartbeat.beat(undefined, true);
  await heartbeat.beat('https://hc-ping.com/x', false);
  assert.equal(calls.length, 0);
  await heartbeat.beat('https://hc-ping.com/x', true);
  await heartbeat.beat('https://hc-ping.com/x', true);
  assert.deepEqual(calls, ['https://hc-ping.com/x|']);
  clock.now += HEARTBEAT_MS;
  status = 404;
  await heartbeat.beat('https://hc-ping.com/x', true);
  assert.equal(heartbeat.problem, 'HTTP 404');
  status = 200;
  assert.equal(await heartbeat.call('https://hc-ping.com/x'), true);
  assert.equal(heartbeat.problem, undefined);
});
