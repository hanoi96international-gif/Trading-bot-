const { call, code, selectors } = require('./rpc.js');
(async () => {
  // Hydrex (Base)
  const NPM='0xC63E9672f8e93234C73cE954a1d1292e4103Ab86', VOTER='0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b', DEP='0x1595A5D101d69D2a2bAB2976839cC8eeEb13Ab94';
  for (const a of [NPM,VOTER,DEP,'0x6f4bE24d7dC93b6ffcBAb3Fd0747c5817Cea3F9e','0x00000e7efa313F4E11Bfff432471eD9423AC6B30']) console.log('code', a, await code(8453,a));
  console.log('npm.factory', await call(8453,NPM,'factory()',[],'address'));
  console.log('npm.poolDeployer', await call(8453,NPM,'poolDeployer()',[],'address'));
  console.log('npm.farmingCenter', await call(8453,NPM,'farmingCenter()',[],'address'));
  console.log('npm.name', await call(8453,NPM,'name()',[],'string'));
  console.log('npm.totalSupply', await call(8453,NPM,'totalSupply()',[],'uint256'));
  console.log('voter.length', await call(8453,VOTER,'length()',[],'uint256'));
  console.log('voter.ve', await call(8453,VOTER,'_ve()',[],'address'));
  console.log('voter sels', await selectors(8453,VOTER,['length()','pools(uint256)','gauges(address)','poolForGauge(address)','claimRewards(address[])','isAlive(address)','gaugeFactory()','minter()','bribefactory()','emissionToken()']));
})();
