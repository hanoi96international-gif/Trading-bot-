// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;
pragma abicoder v2;

/// Never deployed. For one eth_call the app gives the wallet's address this code (a state override) and asks what the
/// transactions of a swap would do if the wallet sent them one after the other: src/rehearsal.ts. Nothing is signed,
/// nothing is sent.
/// Build: scripts/rehearsal/uebersetzen.ts (writes src/rehearsal-code.ts)
contract Rehearsal {
    struct Step {
        address to;
        uint256 value;
        bytes data;
        // may fail without ending the rehearsal (setting an allowance to 0 first)
        bool soft;
        // what the wallet gained of this token since the beginning goes into `data` at the places `gainAt`: the amount of
        // a second swap is only known when the first one is through (0: nothing to fill in)
        address gainOf;
        uint256[] gainAt;
    }
    struct Done {
        bool ok;
        uint256 gas;
        bytes data;
    }

    receive() external payable {}

    /// Several ways, each from the state of now: what one changes is gone again before the next begins.
    function compare(Step[][] calldata ways) external returns (bytes[] memory answers) {
        answers = new bytes[](ways.length);
        for (uint256 i = 0; i < ways.length; i++) {
            // a pool that burns all the gas it gets must not take that of the ways after it
            (, answers[i]) = address(this).call{gas: gasleft() / (ways.length - i + 1)}(abi.encodeWithSelector(this.run.selector, ways[i]));
        }
    }

    /// The steps of one way in a row; the answer comes as the revert data, which undoes everything.
    function run(Step[] calldata steps) external {
        uint256[] memory before = new uint256[](steps.length);
        for (uint256 i = 0; i < steps.length; i++) if (steps[i].gainOf != address(0)) before[i] = held(steps[i].gainOf);
        Done[] memory done = new Done[](steps.length);
        for (uint256 i = 0; i < steps.length; i++) {
            bytes memory data = steps[i].data;
            if (steps[i].gainOf != address(0)) {
                uint256 gain = held(steps[i].gainOf) - before[i];
                for (uint256 j = 0; j < steps[i].gainAt.length; j++) {
                    uint256 at = steps[i].gainAt[j];
                    require(at + 32 <= data.length);
                    assembly {
                        mstore(add(add(data, 32), at), gain)
                    }
                }
            }
            uint256 gasBefore = gasleft();
            (bool ok, bytes memory answer) = steps[i].to.call{value: steps[i].value}(data);
            done[i] = Done(ok, gasBefore - gasleft(), answer);
            if (!ok && !steps[i].soft) break;
        }
        bytes memory all = abi.encode(done);
        assembly {
            revert(add(all, 32), mload(all))
        }
    }

    function held(address token) private view returns (uint256 amount) {
        (bool ok, bytes memory answer) = token.staticcall(abi.encodeWithSelector(0x70a08231, address(this)));
        if (ok && answer.length >= 32) amount = abi.decode(answer, (uint256));
    }

    /// Permit2 asks a wallet with code whether a signature is its own: the rehearsal has none to show.
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0x1626ba7e;
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return 0x150b7a02;
    }
}
