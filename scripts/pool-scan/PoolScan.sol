// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;

/// Every pool of a V3-style DEX that holds money, from the DEX itself. Never deployed: scripts/pool-scan/lesen.ts puts
/// this runtime code at the address of the DEX's position manager for one eth_call (a state override, nothing is sent),
/// so it reads that contract's own storage. The manager keeps a numbered list of all pools a position was ever opened in
/// (_poolIdToPoolKey: token0, then token1 with the fee or tick spacing above it), which it shows to nobody.
/// Calldata (no selector), words of 32 bytes: slot of the list, first number, end number (not read), factory, selector of
/// its getPool (left-aligned), size of the table (a power of two, more than the tokens), number of tokens, and for each
/// known token its address (160 bits) and the least amount of it that counts (96 bits, not 0).
/// The top bit of the slot: a list of Algebra Integral, whose entries begin with the pool's deployer (0 for the pair's
/// default pool). The word of the selectors then holds poolByPair and, 4 bytes on, customPoolByPair(deployer, a, b).
/// Returns for each pool with that much of a known token: token0 with the key above it, token1, pool, what it holds of both.
contract PoolScan {
    fallback() external {
        assembly {
            function leastOf(token) -> least {
                let mask := sub(calldataload(160), 1)
                for { let at := and(token, mask) } 1 { at := and(add(at, 1), mask) } {
                    let entry := mload(add(0x200, mul(at, 32)))
                    if iszero(entry) { leave }
                    if eq(shr(96, entry), token) {
                        least := and(entry, 0xffffffffffffffffffffffff)
                        leave
                    }
                }
            }
            function held(token, pool) -> amount {
                mstore(0, shl(224, 0x70a08231))
                mstore(4, pool)
                if staticcall(80000, token, 0, 36, 0, 32) { if gt(returndatasize(), 31) { amount := mload(0) } }
            }
            function poolOf(a, b, key) -> pool {
                switch gt(key, 0xffffff)
                case 0 {
                    mstore(0, calldataload(128))
                    mstore(4, a)
                    mstore(36, b)
                    mstore(68, key)
                }
                default {
                    mstore(0, shl(32, calldataload(128)))
                    mstore(4, key)
                    mstore(36, a)
                    mstore(68, b)
                }
                if staticcall(gas(), calldataload(96), 0, 100, 0, 32) {
                    if gt(returndatasize(), 31) { pool := and(mload(0), 0xffffffffffffffffffffffffffffffffffffffff) }
                }
            }
            function look(id, out) -> next {
                next := out
                mstore(0, id)
                mstore(32, and(calldataload(0), 0xffff))
                let at := keccak256(0, 64)
                let key := 0
                if shr(255, calldataload(0)) {
                    key := sload(at)
                    at := add(at, 1)
                }
                let a := and(sload(at), 0xffffffffffffffffffffffffffffffffffffffff)
                let b := sload(add(at, 1))
                if iszero(key) { key := and(shr(160, b), 0xffffff) }
                b := and(b, 0xffffffffffffffffffffffffffffffffffffffff)
                let leastA := leastOf(a)
                let leastB := leastOf(b)
                if iszero(or(leastA, leastB)) { leave }
                let pool := poolOf(a, b, key)
                if iszero(pool) { leave }
                let heldA := held(a, pool)
                let heldB := held(b, pool)
                if iszero(or(and(gt(leastA, 0), iszero(lt(heldA, leastA))), and(gt(leastB, 0), iszero(lt(heldB, leastB))))) { leave }
                mstore(out, or(a, shl(160, and(key, 0xffffff))))
                mstore(add(out, 32), b)
                mstore(add(out, 64), pool)
                mstore(add(out, 96), heldA)
                mstore(add(out, 128), heldB)
                next := add(out, 160)
            }
            let size := calldataload(160)
            for { let i := 0 } lt(i, calldataload(192)) { i := add(i, 1) } {
                let entry := calldataload(add(224, mul(i, 32)))
                let at := and(shr(96, entry), sub(size, 1))
                for {} mload(add(0x200, mul(at, 32))) {} { at := and(add(at, 1), sub(size, 1)) }
                mstore(add(0x200, mul(at, 32)), entry)
            }
            let start := add(0x200, mul(size, 32))
            let out := start
            for { let id := calldataload(32) } lt(id, calldataload(64)) { id := add(id, 1) } { out := look(id, out) }
            return(start, sub(out, start))
        }
    }
}

/// The same for Uniswap V4, whose position manager keeps no list of its pools but one of its positions, and each names
/// its pool. Calldata: slot of positionInfo, first position, end position (not read), slot of poolKeys, the pool manager,
/// then the table and the tokens as above (the native coin is address 0). A pool counts if its liquidity at the price
/// would hold that much of a known token spread over all prices: no range holds more.
/// Returns for each pool once: currency0, currency1 with fee and tick spacing above it, hook, slot0 and liquidity.
contract PoolScanV4 {
    fallback() external {
        assembly {
            function leastOf(token) -> least {
                let mask := sub(calldataload(160), 1)
                for { let at := and(token, mask) } 1 { at := and(add(at, 1), mask) } {
                    let entry := mload(add(0x200, mul(at, 32)))
                    if iszero(entry) { leave }
                    if eq(shr(96, entry), token) {
                        least := and(entry, 0xffffffffffffffffffffffff)
                        leave
                    }
                }
            }
            function managerSlot(slot) -> value {
                mstore(0, shl(224, 0x1e2eaeaf))
                mstore(4, slot)
                if staticcall(gas(), calldataload(128), 0, 36, 0, 32) { value := mload(0) }
            }
            // whether the pool was not met before in this call
            function isNew(id) -> fresh {
                let base := add(0x200, mul(calldataload(160), 32))
                for { let at := and(shr(56, id), 0x7fff) } 1 { at := and(add(at, 1), 0x7fff) } {
                    let place := add(base, mul(at, 32))
                    let entry := mload(place)
                    if eq(entry, id) { leave }
                    if iszero(entry) {
                        mstore(place, id)
                        fresh := 1
                        leave
                    }
                }
            }
            function look(id, out) -> next {
                next := out
                mstore(0, id)
                mstore(32, calldataload(0))
                let info := and(sload(keccak256(0, 64)), not(0xffffffffffffff))
                if iszero(info) { leave }
                if iszero(isNew(info)) { leave }
                mstore(0, info)
                mstore(32, calldataload(96))
                let at := keccak256(0, 64)
                let a := and(sload(at), 0xffffffffffffffffffffffffffffffffffffffff)
                let b := sload(add(at, 1))
                let leastA := leastOf(a)
                let leastB := leastOf(and(b, 0xffffffffffffffffffffffffffffffffffffffff))
                if iszero(or(leastA, leastB)) { leave }
                mstore(out, a)
                mstore(add(out, 32), and(b, 0xffffffffffffffffffffffffffffffffffffffff))
                mstore(add(out, 64), and(shr(160, b), 0xffffff))
                mstore(add(out, 96), signextend(2, and(shr(184, b), 0xffffff)))
                mstore(add(out, 128), and(sload(add(at, 2)), 0xffffffffffffffffffffffffffffffffffffffff))
                let hook := mload(add(out, 128))
                mstore(0, keccak256(out, 160))
                mstore(32, 6)
                at := keccak256(0, 64)
                let liquidity := and(managerSlot(add(at, 3)), 0xffffffffffffffffffffffffffffffff)
                let slot0 := managerSlot(at)
                switch or(iszero(leastA), iszero(leastB))
                // two known tokens: the money may lie beside the price (USDG/QQQ: 37,000 $, next to nothing at the price)
                case 0 { if iszero(and(slot0, 0xffffffffffffffffffffffffffffffffffffffff)) { leave } }
                default {
                    if iszero(liquidity) { leave }
                    if iszero(enough(and(slot0, 0xffffffffffffffffffffffffffffffffffffffff), liquidity, leastA, leastB)) { leave }
                }
                mstore(add(out, 32), b)
                mstore(add(out, 64), hook)
                mstore(add(out, 96), slot0)
                mstore(add(out, 128), liquidity)
                next := add(out, 160)
            }
            function enough(root, liquidity, leastA, leastB) -> yes {
                if iszero(root) { leave }
                if leastA { if iszero(lt(div(shl(96, liquidity), root), leastA)) { yes := 1 leave } }
                if leastB {
                    let most := 0
                    switch shr(128, root)
                    case 0 { most := shr(96, mul(liquidity, root)) }
                    default { most := mul(liquidity, shr(96, root)) }
                    yes := iszero(lt(most, leastB))
                }
            }
            let size := calldataload(160)
            for { let i := 0 } lt(i, calldataload(192)) { i := add(i, 1) } {
                let entry := calldataload(add(224, mul(i, 32)))
                let at := and(shr(96, entry), sub(size, 1))
                for {} mload(add(0x200, mul(at, 32))) {} { at := and(add(at, 1), sub(size, 1)) }
                mstore(add(0x200, mul(at, 32)), entry)
            }
            let start := add(add(0x200, mul(size, 32)), mul(0x8000, 32))
            let out := start
            for { let id := calldataload(32) } lt(id, calldataload(64)) { id := add(id, 1) } { out := look(id, out) }
            return(start, sub(out, start))
        }
    }
}

/// What really lies in pools of Uniswap V4, whose tokens are all in one contract: put at the address of the pool manager
/// (whose storage has the pools in slot 6), it walks the ticks of each pool to both sides of the price and adds up what
/// the liquidity between them holds. Most launches put the new coin alone beside the price: their liquidity looks like a
/// fortune, and nothing of the known coin is in it.
/// Calldata: 20 words with 1/sqrt(1.0001)^(2^i) in 128.128 fixed point, the most words of ticks to look at on a side,
/// then for each pool its id and a word with its tick spacing (the sides wanted in the bits above: 1 for token0, 2 for
/// token1). Returns a word for each pool: token0 in the upper 128 bits, token1 in the lower ones (at least that much).
contract PoolDepthV4 {
    fallback() external {
        uint256 count = (msg.data.length - 672) / 64;
        uint256[] memory out = new uint256[](count);
        for (uint256 i = 0; i < count; i++) {
            uint256 id;
            uint256 how;
            assembly {
                id := calldataload(add(672, mul(i, 64)))
                how := calldataload(add(704, mul(i, 64)))
            }
            out[i] = depth(id, how);
        }
        assembly {
            return(add(out, 32), mul(count, 32))
        }
    }

    function read(uint256 slot) private view returns (uint256 value) {
        assembly {
            value := sload(slot)
        }
    }

    function entry(int256 key, uint256 map) private pure returns (uint256 slot) {
        assembly {
            mstore(0, key)
            mstore(32, map)
            slot := keccak256(0, 64)
        }
    }

    struct Walk {
        uint256 base;
        int256 spacing;
        uint256 root;
        int256 liquidity;
        uint256 sum;
    }

    function depth(uint256 id, uint256 how) private view returns (uint256) {
        Walk memory walk;
        walk.base = entry(int256(id), 6);
        walk.spacing = int256(how & 0xffffff);
        uint256 slot0 = read(walk.base);
        if (slot0 == 0 || walk.spacing == 0) return 0;
        int256 at = floor(int24(slot0 >> 160), walk.spacing);
        uint256 a;
        if ((how >> 24) & 1 == 1) {
            start(walk, slot0);
            above(walk, at + 1);
            a = most(walk.sum);
        }
        if ((how >> 24) & 2 == 2) {
            start(walk, slot0);
            below(walk, at);
            return (a << 128) | most(walk.sum);
        }
        return a << 128;
    }

    function start(Walk memory walk, uint256 slot0) private view {
        walk.root = uint256(uint160(slot0));
        walk.liquidity = int256(uint256(uint128(read(walk.base + 3))));
        walk.sum = 0;
    }

    function most(uint256 amount) private pure returns (uint256) {
        return amount >> 128 == 0 ? amount : uint256(uint128(-1));
    }

    function floor(int256 a, int256 b) private pure returns (int256 c) {
        c = a / b;
        if (a < 0 && a % b != 0) c--;
    }

    /// token1 under the price
    function below(Walk memory walk, int256 from) private view {
        int256 last = floor(floor(-887272, walk.spacing) + 1, 256);
        int256 place = floor(from, 256);
        uint256 bits = uint256(-1) >> (255 - uint256(from - place * 256));
        int256 end = place - int256(words());
        for (;;) {
            bits &= read(entry(place, walk.base + 5));
            while (bits != 0) {
                uint256 bit = highest(bits);
                bits ^= 1 << bit;
                down(walk, (place * 256 + int256(bit)) * walk.spacing);
            }
            if (place <= last) return;
            bits = uint256(-1);
            place--;
            // (so far and no further: only what goes over all prices is looked for at the very end)
            if (place < end) place = last;
        }
    }

    function down(Walk memory walk, int256 tick) private view {
        uint256 next = rootAt(tick);
        if (next < walk.root) {
            if (walk.liquidity > 0) walk.sum += times(uint256(walk.liquidity), walk.root - next);
            walk.root = next;
        }
        walk.liquidity -= net(walk, tick);
    }

    /// token0 above the price
    function above(Walk memory walk, int256 from) private view {
        int256 last = floor(floor(887272, walk.spacing), 256);
        int256 place = floor(from, 256);
        uint256 bits = uint256(-1) << uint256(from - place * 256);
        int256 end = place + int256(words());
        for (;;) {
            bits &= read(entry(place, walk.base + 5));
            while (bits != 0) {
                uint256 bit = highest(bits & (~bits + 1));
                bits &= bits - 1;
                up(walk, (place * 256 + int256(bit)) * walk.spacing);
            }
            if (place >= last) return;
            bits = uint256(-1);
            place++;
            if (place > end) place = last;
        }
    }

    function up(Walk memory walk, int256 tick) private view {
        uint256 next = rootAt(tick);
        if (next > walk.root) {
            if (walk.liquidity > 0) walk.sum += (uint256(walk.liquidity) << 96) / walk.root - (uint256(walk.liquidity) << 96) / next;
            walk.root = next;
        }
        walk.liquidity += net(walk, tick);
    }

    /// What the liquidity changes by at a tick (the upper half of its first word).
    function net(Walk memory walk, int256 tick) private view returns (int256) {
        return int128(read(entry(tick, walk.base + 4)) >> 128);
    }

    function words() private pure returns (uint256 count) {
        assembly {
            count := calldataload(640)
        }
    }

    function times(uint256 liquidity, uint256 width) private pure returns (uint256) {
        return width >> 128 == 0 ? (liquidity * width) >> 96 : liquidity * (width >> 96);
    }

    function highest(uint256 bits) private pure returns (uint256 bit) {
        if (bits >> 128 != 0) { bits >>= 128; bit = 128; }
        if (bits >> 64 != 0) { bits >>= 64; bit += 64; }
        if (bits >> 32 != 0) { bits >>= 32; bit += 32; }
        if (bits >> 16 != 0) { bits >>= 16; bit += 16; }
        if (bits >> 8 != 0) { bits >>= 8; bit += 8; }
        if (bits >> 4 != 0) { bits >>= 4; bit += 4; }
        if (bits >> 2 != 0) { bits >>= 2; bit += 2; }
        if (bits >> 1 != 0) bit += 1;
    }

    /// The square root of the price at a tick, in 64.96 fixed point (a hair off the DEX's own rounding).
    function rootAt(int256 tick) private pure returns (uint256 root) {
        uint256 size = tick < 0 ? uint256(-tick) : uint256(tick);
        root = 1 << 128;
        assembly {
            for { let i := 0 } size { i := add(i, 32) } {
                if and(size, 1) { root := shr(128, mul(root, calldataload(i))) }
                size := shr(1, size)
            }
        }
        if (tick > 0) root = uint256(-1) / root;
        root >>= 32;
    }
}
