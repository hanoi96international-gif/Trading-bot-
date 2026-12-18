const { call, code } = require('./rpc.js');
(async () => {
  const C=8453;
  for (const MC of ['0xC6A2Db661D5a5690172d8eB0a7DEA2d3008665A3']) {
    const c = await code(C,MC); console.log(MC,'code',c);
    if (!c) continue;
    for (const [s,o] of [['CAKE()','address'],['nonfungiblePositionManager()','address'],['poolLength()','uint256'],['latestPeriodCakePerSecond()','uint256'],['latestPeriodEndTime()','uint256'],['totalAllocPoint()','uint256']]) console.log(' ',s,(await call(C,MC,s,[],o)));
  }
  // BSC: CAKE per second detail
  const cps=35985095853278952075679012345n; console.log('BSC CAKE/s', Number(cps)/1e30, 'per day', Number(cps)/1e30*86400, 'end', new Date(1797665995*1000).toISOString());
})();
