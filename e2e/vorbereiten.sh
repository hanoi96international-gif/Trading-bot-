#!/usr/bin/env bash
# Prepares the local end-to-end test: fetches the Aero CL contracts (metadex-slipstream-public, the version
# deployed on 21 Oct 2026), adds the test mocks and compiles everything with Foundry.
# Also fetches and compiles the PancakeSwap V3 contracts. Needs: git, npm, node, Foundry (forge, anvil).
# Optional: SOLC=/path/to/solc-0.7.6 for an offline compiler.
set -euo pipefail
cd "$(dirname "$0")"

COMMIT=f99f2095918cab69eafeffa2c3d0a8762de737b7
REPO=https://github.com/dromos-labs/metadex-slipstream-public.git

if [ ! -d metadex-slipstream-public/.git ]; then
  git init -q metadex-slipstream-public
  git -C metadex-slipstream-public fetch -q --depth 1 "$REPO" "$COMMIT"
  git -C metadex-slipstream-public checkout -q FETCH_HEAD
fi

# Solidity libraries the contracts import (installed outside the repo, its own package.json pulls in much more),
# and the published Uniswap V3 contracts (compiled artifacts) for uniswap-test.ts and the ABI snapshot
if [ ! -d .soldeps/node_modules/@nomad-xyz ] || [ ! -d .soldeps/node_modules/@uniswap/swap-router-contracts/artifacts ]; then
  npm install --prefix .soldeps --no-save --no-package-lock --ignore-scripts \
    @openzeppelin/contracts@3.4.2-solc-0.7 @uniswap/lib@4.0.1-alpha base64-sol@1.1.0 \
    @nomad-xyz/excessively-safe-call@0.0.1-rc.1 \
    @uniswap/v3-core@1.0.1 @uniswap/v3-periphery@1.4.4 @uniswap/swap-router-contracts@1.3.1
fi
ln -sfn ../.soldeps/node_modules metadex-slipstream-public/node_modules

mkdir -p metadex-slipstream-public/contracts/e2e
cp Mocks.sol MockNfts.sol MockV4.sol metadex-slipstream-public/contracts/e2e/

cd metadex-slipstream-public
forge build --skip test --skip script ${SOLC:+--offline --use "$SOLC"}
cd ..

# PancakeSwap V3 (uniswap-test.ts with E2E_DEX=pancake-v3): the sources of the deployed contracts, compiled with
# solc 0.7.6 and the settings of their hardhat configs (pancake-kompilieren.mjs checks the pool's init code hash)
PANCAKE_COMMIT=986847948755cba528324d41be19480731c36c2a
if [ ! -e pancake-v3-contracts/projects/v3-periphery/contracts/SwapRouter.sol ]; then
  rm -rf pancake-v3-contracts
  git init -q pancake-v3-contracts
  git -C pancake-v3-contracts sparse-checkout set --no-cone /projects/v3-core/contracts/ /projects/v3-periphery/contracts/ /projects/v3-lm-pool/contracts/
  git -C pancake-v3-contracts fetch -q --depth 1 --filter=blob:none https://github.com/pancakeswap/pancake-v3-contracts.git "$PANCAKE_COMMIT"
  git -C pancake-v3-contracts checkout -q FETCH_HEAD
fi
SOLC_076="${SOLC:-$HOME/.svm/0.7.6/solc-0.7.6}"
node pancake-kompilieren.mjs "$SOLC_076" pancake-v3-contracts .soldeps/node_modules pancake-artefakte

# Uniswap V4 (uniswap-v4-test.ts): the compiled contracts from the published npm packages, only the files needed
if [ ! -e uniswap-v4-artefakte/Permit2.runtime.hex ]; then
  V4TMP=$(mktemp -d)
  npm pack -q --pack-destination "$V4TMP" @uniswap/v4-core@1.0.2 @uniswap/v4-periphery@1.0.3 @uniswap/universal-router@2.0.0 >/dev/null
  for pkg in v4-core-1.0.2 v4-periphery-1.0.3 universal-router-2.0.0; do
    mkdir -p "$V4TMP/${pkg%-*}"
    tar -xzf "$V4TMP/uniswap-$pkg.tgz" -C "$V4TMP/${pkg%-*}" --wildcards \
      'package/out/PoolManager.sol/*' 'package/out/PoolSwapTest.sol/*' 'package/out/UniversalRouter.sol/*' 'package/foundry-out/PositionManager.sol/*' \
      'package/foundry-out/StateView.sol/*' 'package/foundry-out/V4Quoter.sol/*' \
      'package/lib/permit2/test/utils/DeployPermit2.sol' 'package/lib/v3-periphery/test/contracts/WETH9.json' 2>/dev/null || true
  done
  node uniswap-v4-artefakte.mjs "$V4TMP" uniswap-v4-artefakte
  rm -rf "$V4TMP"
fi

# Algebra (algebra-test.ts): 1.0 as QuickSwap runs it and Integral (Blackhole, Thena, Supernova, KittenSwap), compiled
# by Algebra, from the published npm packages
if [ ! -e algebra-artefakte/TestAlgebraCallee.json ]; then
  ALGTMP=$(mktemp -d)
  npm pack -q --pack-destination "$ALGTMP" @cryptoalgebra/core@2.0.0 @cryptoalgebra/periphery@1.0.0 @cryptoalgebra/integral-core@1.2.10 @cryptoalgebra/integral-periphery@1.2.5 >/dev/null
  for pkg in core-2.0.0 periphery-1.0.0 integral-core-1.2.10 integral-periphery-1.2.5; do
    mkdir -p "$ALGTMP/${pkg%-*}"
    tar -xzf "$ALGTMP/cryptoalgebra-$pkg.tgz" -C "$ALGTMP/${pkg%-*}"
  done
  node algebra-artefakte.mjs "$ALGTMP" algebra-artefakte
  rm -rf "$ALGTMP"
fi
echo "Fertig. Tests starten mit: npm run e2e (Aero), npm run e2e:uniswap, e2e:pancake, e2e:sushi, e2e:uniswap-v4 und e2e:algebra"
