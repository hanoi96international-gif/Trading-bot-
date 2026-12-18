const { call, code } = require('./rpc.js');
(async () => {
  for (const C of [56,1,42161,8453]) for (const MC of ['0x556B9306565093C855AEA9AE92A594704c2Cd59e','0x5e09ACf80C0296740eC5d6F643005a4ef8DaA694']) {
    const c = await code(C,MC); if (!c) { console.log(C,MC,'no code'); continue; }
    const r = {};
    r.cake = (await call(C,MC,'CAKE()',[],'address')).value;
    r.npm = (await call(C,MC,'nonfungiblePositionManager()',[],'address')).value;
    r.len = (await call(C,MC,'poolLength()',[],'uint256')).value;
    r.cps = (await call(C,MC,'latestPeriodCakePerSecond()',[],'uint256')).value;
    r.end = (await call(C,MC,'latestPeriodEndTime()',[],'uint256')).value;
    r.tap = (await call(C,MC,'totalAllocPoint()',[],'uint256')).value;
    console.log(C,MC,'code',c,JSON.stringify(r,(k,v)=>typeof v==='bigint'?v.toString():v));
  }
})();
