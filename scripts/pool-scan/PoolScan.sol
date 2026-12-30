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
                if iszero(liquidity) { leave }
                let slot0 := managerSlot(at)
                if iszero(enough(and(slot0, 0xffffffffffffffffffffffffffffffffffffffff), liquidity, leastA, leastB)) { leave }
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
