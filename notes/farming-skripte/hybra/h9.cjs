// Hybra: rHYBR conversion rate, gHYBR, GaugeManager functions. Read-only.
const { q, sels } = require('./lib.cjs');
const R = '0x6879db7e84c38e5f580b464d2f19e91e09f4bc98', GM = '0x742CAA5bA7C92ca6CFeBfD0e73c21739b3b65d5e';
(async () => {
  for (const [s, o] of [['fixedConversionRate()', 'uint256'], ['gHYBR()', 'address'], ['gaugeManager()', 'address'], ['votingEscrow()', 'address'], ['paused()', 'bool'], ['previewRedemption(uint256)', 'uint256,uint256,uint256']])
    console.log('rHYBR', s, await q(999, R, s, o, s.startsWith('preview') ? [10n ** 18n] : []));
  const g = await q(999, R, 'gHYBR()', 'address');
  for (const [s, o] of [['name()', 'string'], ['symbol()', 'string'], ['totalSupply()', 'uint256'], ['totalAssets()', 'uint256'], ['decimals()', 'uint8']]) console.log('gHYBR', s, await q(999, g, s, o));
  const gs = await sels(999, GM, ['claimRewards(address,uint256[],uint8)', 'claimRewards(address[],uint8)', 'claimAllRewards(address[],uint256[][],uint8)', 'gauges(address)', 'isGauge(address)', 'poolForGauge(address)', 'isAlive(address)']);
  console.log('GaugeManager impl', gs.impl, 'found', gs.found.join(' '), 'missing', gs.missing.join(' '));
  for (const [s, o, a] of [['gauges(address)', 'address', ['0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314']], ['isGauge(address)', 'bool', ['0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C']], ['isAlive(address)', 'bool', ['0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C']]])
    console.log('GM', s, await q(999, GM, s, o, a));
})();
