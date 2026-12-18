const { q, sels, rpc, sleep, id, codeOf, call } = require('./lib.js');
const { Interface } = require('/home/user/Trading-bot-/node_modules/ethers');
const C=999;
(async()=>{
  const NPM='0xcc9E3991360229Fd13694022b9456D371f1a2568', G='0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C', POOL='0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314';
  console.log('hybra npm name',await q(C,NPM,'name()','string'),'factory',await q(C,NPM,'factory()','address'),'WETH9',await q(C,NPM,'WETH9()','address'),'pool.factory',await q(C,POOL,'factory()','address'));
  console.log('hybra npm sels',JSON.stringify(await sels(C,NPM,[
    'mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256,uint160))',
    'mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))',
    'mint((address,address,uint24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))',
    'increaseLiquidity((uint256,uint256,uint256,uint256,uint256,uint256))','decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))','collect((uint256,address,uint128,uint128))','positions(uint256)','tokenOfOwnerByIndex(address,uint256)'])));
  console.log('pool sels',JSON.stringify(await sels(C,POOL,['stake(int128,int24,int24,bool)','stakedLiquidity()','rewardGrowthGlobalX128()','getRewardGrowthInside(int24,int24,uint256)','gauge()','nft()','unstakedFee()','rewardRate()','rewardReserve()','periodFinish()'])));
  const bal=await q(C,NPM,'balanceOf(address)','uint256',[G]); console.log('NFTs in gauge',bal);
  if(bal!=='ERR'&&bal!=='0'){ const tid=await q(C,NPM,'tokenOfOwnerByIndex(address,uint256)','uint256',[G,0]); console.log('tokenId',tid,'earned',await q(C,G,'earned(uint256)','uint256',[tid]),'balanceOf(uint256)',await q(C,G,'balanceOf(uint256)','uint256',[tid]));
    const iface=new Interface(['function getReward(uint256,address,uint8)','function withdraw(uint256,uint8)']);
    await sleep(500); const r=await rpc(C,'eth_call',[{from:'0x000000000000000000000000000000000000dEaD',to:G,data:iface.encodeFunctionData('getReward',[tid,'0x000000000000000000000000000000000000dEaD',0])},'latest']); console.log('getReward from stranger ->',JSON.stringify(r).slice(0,200));
    await sleep(500); const r2=await rpc(C,'eth_call',[{from:'0x000000000000000000000000000000000000dEaD',to:G,data:iface.encodeFunctionData('withdraw',[tid,0])},'latest']); console.log('withdraw from stranger ->',JSON.stringify(r2).slice(0,200));
  }
  console.log('rHYBR',await q(C,G,'rHYBR()','address'),'clPool',await q(C,G,'clPool()','address'),'DISTRIBUTION',await q(C,G,'DISTRIBUTION()','address'),'rewardReserve',await q(C,G,'rewardReserve()','uint256'));
})();
