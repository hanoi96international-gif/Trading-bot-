// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;

/// Lists the token ids of an owner in a range of ids. Never deployed: src/owner-scan.ts puts this runtime code at the
/// address of an ERC-721 contract for one eth_call (a state override), so it reads that contract's own storage. The
/// owners are the mapping at storage slot 2 (solmate's ERC721: name, symbol, _ownerOf), as in Uniswap V4's
/// PositionManager, which offers no list of an owner's positions.
/// Calldata (no selector): owner, first id, end id (not read). Returns the found ids, 32 bytes each.
contract OwnerScan {
    fallback() external {
        assembly {
            let owner := calldataload(0)
            let id := calldataload(32)
            let end := calldataload(64)
            mstore(32, 2)
            let out := 64
            for {} lt(id, end) { id := add(id, 1) } {
                mstore(0, id)
                if eq(sload(keccak256(0, 64)), owner) {
                    mstore(out, id)
                    out := add(out, 32)
                }
            }
            return(64, sub(out, 64))
        }
    }
}
