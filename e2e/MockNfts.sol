// SPDX-License-Identifier: MIT
pragma solidity =0.7.6;

import '@openzeppelin/contracts/token/ERC721/ERC721.sol';
import '@openzeppelin/contracts/token/ERC1155/ERC1155.sol';

/// NFTs of the app test: OpenZeppelin's own contracts, with a way to make some.
contract TestNft is ERC721 {
  constructor(string memory name, string memory symbol) ERC721(name, symbol) {}

  function mint(address to, uint256 id, string memory uri) external {
    _mint(to, id);
    _setTokenURI(id, uri);
  }
}

contract TestCards is ERC1155 {
  string public name = 'Karten';

  constructor(string memory uri) ERC1155(uri) {}

  function mint(address to, uint256 id, uint256 amount) external {
    _mint(to, id, amount, '');
  }
}
