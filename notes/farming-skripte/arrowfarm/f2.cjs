// Arrowfarm (Robinhood Chain): the ARROWFARM minter ("ArrowChef") and what it stakes (read only).
const { q, impl, code, sels, sleep } = require('./lib.cjs');
const C = 4663;
const CHEF = '0x0591F89386eBfF9AA52903939774E218eA25eC55';
(async () => {
  console.log('chef code', await code(C, CHEF), 'impl', await impl(C, CHEF));
  console.log(JSON.stringify(await sels(C, CHEF, ['poolLength()', 'poolInfo(uint256)', 'lpToken(uint256)', 'deposit(uint256,uint256)', 'deposit(uint256,uint256,address)', 'stake(address,uint256)', 'onERC721Received(address,address,uint256,bytes)', 'pendingReward(uint256,address)', 'pending(uint256,address)', 'harvest(uint256,address)', 'vaults(uint256)', 'vaultLength()', 'rewardPerSecond()', 'arrowPerSecond()', 'totalAllocPoint()'])));
  const n = await q(C, CHEF, 'poolLength()', 'uint256'); console.log('poolLength', n);
  for (let i = 0; i < Math.min(Number(n) || 0, 25); i++) {
    await sleep(300);
    const lp = await q(C, CHEF, 'lpToken(uint256)', 'address', [i]);
    const info = await q(C, CHEF, 'poolInfo(uint256)', 'address', [i]);
    const name = lp !== 'ERR' ? await q(C, lp, 'name()', 'string') : info !== 'ERR' ? await q(C, info, 'name()', 'string') : '?';
    console.log(i, 'lpToken', lp, 'poolInfo[0]', info, JSON.stringify(name));
  }
})();
