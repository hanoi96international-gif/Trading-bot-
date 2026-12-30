// SPDX-License-Identifier: MIT
pragma solidity 0.7.6;
pragma abicoder v2;

/// Never deployed. For one eth_call the app gives the wallet's address this code (a state override) and asks what the
/// transactions of a swap would do if the wallet sent them one after the other: src/rehearsal.ts. Nothing is signed,
/// nothing is sent.
contract Rehearsal {
    struct Step {
        address to;
        uint256 value;
        bytes data;
        // may fail without ending the rehearsal (setting an allowance to 0 first)
        bool soft;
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
        Done[] memory done = new Done[](steps.length);
        for (uint256 i = 0; i < steps.length; i++) {
            uint256 gasBefore = gasleft();
            (bool ok, bytes memory data) = steps[i].to.call{value: steps[i].value}(steps[i].data);
            done[i] = Done(ok, gasBefore - gasleft(), data);
            if (!ok && !steps[i].soft) break;
        }
        bytes memory answer = abi.encode(done);
        assembly {
            revert(add(answer, 32), mload(answer))
        }
    }

    /// Permit2 asks a wallet with code whether a signature is its own: the rehearsal carries a made-up one.
    function isValidSignature(bytes32, bytes calldata) external pure returns (bytes4) {
        return 0x1626ba7e;
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return 0x150b7a02;
    }
}
