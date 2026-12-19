// Hybra: all 4-byte selectors in the gauge's dispatcher (PUSH4 followed by EQ), matched against candidate signatures.
const { codeOf, id } = require('./lib.cjs');
const A = process.argv[2] || '0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C';
const CAND = `deposit(uint256) withdraw(uint256) withdraw(uint256,bool) getReward() getReward(uint256) getReward(address) getReward(address,uint256) getReward(uint256,address)
earned(uint256) earned(address) earned(address,uint256) claimFees() rewardToken() rewardRate() rewardRateByEpoch(uint256) DURATION() internal_bribe() external_bribe()
periodFinish() lastUpdateTime() rewardPerTokenStored() rewards(uint256) userRewardPerTokenPaid(uint256) balanceOf(address) totalSupply() emergency() emergencyWithdraw(uint256)
stakedContains(address,uint256) stakedValues(address) stakedLength(address) stakedByIndex(address,uint256) tokenIds(address) getPositionStakedTokenIds(address) getUserStakedTokenIds(address)
pool() nonfungiblePositionManager() nfpm() NFPM() positionManager() TOKEN() VE() voter() GAUGE_FACTORY() owner() feeVault() distribution() DISTRIBUTION() isForPair()
notifyRewardAmount(address,uint256) notifyRewardAmount(uint256) onERC721Received(address,address,uint256,bytes) collectReward(uint256) harvest(uint256) claimReward(uint256)
increaseStakedLiquidity(uint256,uint256,uint256,uint256,uint256,uint256) decreaseStakedLiquidity(uint256,uint128,uint256,uint256,uint256) minStakeBlocks() penaltyRate()
rewardForDuration() rewardRateByEpoch(uint256) rewardReserve() lastClaimTime(uint256) userTokenIds(address) depositedTokens(address) stakes(uint256) tokenOwner(uint256)
deposits(uint256) ownerOf(uint256) totalStaked() activateEmergencyMode() stopEmergencyMode() emergencyWithdraw() setDistribution(address) setGaugeRewarder(address)
gaugeRewarder() rewarder() getRewardForOwner(uint256) getRewardForOwner(address) unstake(uint256) stake(uint256) exit(uint256) _deposits(uint256) depositAll() withdrawAll()
earnedReward(uint256) pendingReward(uint256) pendingRewards(uint256) rewardGrowthInside(uint256) clPool() rewardsByTokenId(uint256) lastUpdateTime(uint256)`.split(/\s+/).filter(Boolean);
(async () => {
  const hex = (await codeOf(999, A)).slice(2);
  const found = new Set();
  for (let i = 0; i < hex.length - 12; i += 2) if (hex.slice(i, i + 2) === '63') { const s = hex.slice(i + 2, i + 10); if (hex.slice(i + 10, i + 12) === '14' || hex.slice(i + 10, i + 12) === '81') found.add(s); }
  const map = Object.fromEntries(CAND.map((s) => [id(s).slice(2, 10), s]));
  console.log([...found].map((s) => `${s} ${map[s] || '?'}`).join('\n'));
})();
