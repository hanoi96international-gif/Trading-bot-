import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IPFS_GATEWAY, UnknownChainError, isLock, isPosition, looksLikeBait, nftSource, nftTitle, parseNftData, parseTransfers, transfersUrl, uriOf } from '../src/nfts.ts';

const ME = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc';
const ART = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D';
const CID = 'QmeSjSinHpPnmXmspMjwiXyN6zS4E9zccariGR3jxcaWtq';
const V1 = 'bafkreifn67lm7uf6gtlejaaxckcsfu5bey66i47pwwbra7rrz2qnf243qy';

const entry = (patch: Record<string, string>) => ({ blockNumber: '1', timeStamp: '1', hash: '0x1', from: '0x0000000000000000000000000000000000000000', contractAddress: ART.toLowerCase(), to: ME.toLowerCase(), tokenID: '7', tokenName: 'Bored Apes', tokenSymbol: 'BAYC', tokenDecimal: '0', ...patch });

test('Liste des Explorers: nur was ankam, jedes einmal, ohne kaputte Einträge', () => {
  const body = JSON.stringify({ status: '1', message: 'OK', result: [entry({}), entry({}), entry({ tokenID: '8', to: ART }), entry({ tokenID: 'x' }), entry({ contractAddress: 'nein' }), entry({ tokenID: '9', tokenName: 'A\u202Eb\n' })] });
  const { nfts, count } = parseTransfers(body, '8453', '721', ME);
  assert.equal(count, 6);
  assert.deepEqual(nfts, [
    { chainId: '8453', contract: ART, id: '7', kind: '721', collection: 'Bored Apes', symbol: 'BAYC' },
    { chainId: '8453', contract: ART, id: '9', kind: '721', collection: 'A b', symbol: 'BAYC' },
  ]);
  assert.match(transfersUrl('8453', '1155', ME, 2), /\/evm\/8453\/etherscan\/api\?module=account&action=token1155tx&address=0x9965[^&]+&page=2&offset=500&sort=desc$/);
});

test('Liste des Explorers: leer ist kein Fehler, unbekannte Chain und Ablehnung schon', () => {
  assert.deepEqual(parseTransfers('{"status":"0","message":"No transactions found","result":[]}', '1', '721', ME), { nfts: [], count: 0 });
  assert.deepEqual(parseTransfers('{"status":"0","message":"No transactions found","result":null}', '1', '721', ME), { nfts: [], count: 0 });
  assert.throws(() => parseTransfers('{"status":"0","message":"NOTOK","result":"Max rate limit reached"}', '1', '721', ME), /Max rate limit/);
  assert.throws(() => parseTransfers('{"statusCode":404,"error":"Not Found","message":"Chain not found"}', '1', '721', ME), UnknownChainError);
  assert.throws(() => parseTransfers('<html>', '1', '721', ME), /unlesbar/);
});

test('Positionen und gesperrte Token werden erkannt, Kunst nicht', () => {
  // the position manager of Uniswap V3 on Ethereum, without a name
  assert.ok(isPosition({ chainId: '1', contract: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88' }));
  for (const [collection, symbol] of [['Uniswap v4 Positions NFT', 'UNI-V4-POSM'], ['Slipstream Position NFT v1', 'AERO-CL-POS'], ['Pancake V3 Positions NFT-V1', 'PCS-V3-POS'], ['Algebra Positions NFT-V1', 'ALGB-POS'], ['Raydium Concentrated Liquidity', 'RCL'], ['Orca Whirlpool Position', 'OWP']]) {
    assert.ok(isPosition({ chainId: '8453', contract: ART, collection, symbol }), collection);
  }
  for (const [collection, symbol] of [['Bored Apes', 'BAYC'], ['Pole Position Racing', 'POLE'], ['Composed', 'POSE'], ['Position 7', 'P7']]) assert.ok(!isPosition({ chainId: '8453', contract: ART, collection, symbol }), collection);
  assert.ok(isLock({ collection: 'veNFT', symbol: 'veNFT' }));
  assert.ok(isLock({ collection: 'Vote-Escrowed AERO', symbol: 'X' }));
  assert.ok(!isLock({ collection: 'Vegas Club', symbol: 'VEGAS' }) && !isLock({ collection: 'vegetables', symbol: 'veg' }));
});

test('Köder: Adressen, Belohnungen und fremde Buchstaben im Namen', () => {
  // seen on Solana on 26.12.2026
  for (const name of ['For You 5000Jup 5000Jup.com', '3000$ WIF Drop 3000WIF.com', 'Claim your 5000WIF', 'JUP.PRO GIFT CARD', 'B\u043Enk\u0435r #2030', 'S\u0430nctum #2897', 'SAGABOX.io Community Drop']) assert.ok(looksLikeBait({ name }), name);
  for (const name of ['Derugging Ducks Pass #2642', 'Aliens Royale #22227', 'AWOLF', 'Mr. Smith', 'conan.eth', 'Rainbow Drop #4', 'Ape No.5']) assert.ok(!looksLikeBait({ name }), name);
  assert.ok(looksLikeBait({ name: 'Ticket 1' }, 'Claim it at ticket-1.xyz'));
});

test('Wo ein Bild liegt: IPFS und Arweave über das Tor der App, fremde Server nie von selbst', () => {
  const ipfs = (uri: string) => { const source = nftSource(uri); return source?.kind === 'gateway' ? source.url : source?.kind; };
  assert.equal(ipfs(`ipfs://${CID}/1`), `${IPFS_GATEWAY}${CID}/1`);
  assert.equal(ipfs(`ipfs://ipfs/${CID}/Ape #1.png`), `${IPFS_GATEWAY}${CID}/Ape%20%231.png`);
  assert.equal(ipfs(`ipfs://${CID}/a%20b.png`), `${IPFS_GATEWAY}${CID}/a%20b.png`);
  assert.equal(ipfs(CID), `${IPFS_GATEWAY}${CID}`);
  assert.equal(ipfs(`https://ipfs.io/ipfs/${CID}/1.json?x=1`), `${IPFS_GATEWAY}${CID}/1.json`);
  assert.equal(ipfs(`https://some-cat.mypinata.cloud/ipfs/${V1}`), `${IPFS_GATEWAY}${V1}`);
  assert.equal(ipfs(`https://${V1}.ipfs.nftstorage.link/`), `${IPFS_GATEWAY}${V1}`);
  assert.equal(ipfs(`https://${V1}.ipfs.dweb.link/7.png`), `${IPFS_GATEWAY}${V1}/7.png`);
  assert.equal(ipfs('ar://BEf89zXyWr1QSt9MPhMZQjwqmRq9Q7-eDBudDzkLHnQ'), 'https://arweave.net/BEf89zXyWr1QSt9MPhMZQjwqmRq9Q7-eDBudDzkLHnQ');
  assert.equal(ipfs('https://www.arweave.net/BEf89zXyWr1QSt9MPhMZQjwqmRq9Q7-eDBudDzkLHnQ?ext=png'), 'https://arweave.net/BEf89zXyWr1QSt9MPhMZQjwqmRq9Q7-eDBudDzkLHnQ');
  assert.deepEqual(nftSource('http://api.example.com/7'), { kind: 'foreign', url: 'https://api.example.com/7', host: 'api.example.com' });
  for (const uri of ['', undefined, 'javascript:alert(1)', 'file:///etc/passwd', 'http://localhost/1', 'http://192.168.0.1/1', 'https://router/1', 'https://user@example.com/1', 'https://example.com:8080/1', `ipfs://${CID}/../../x?y`]) assert.equal(nftSource(uri), undefined, String(uri));
});

test('Daten auf der Chain: base64, als Text und mit losem Prozentzeichen', () => {
  const json = '{"name":"Käse 5 %","image":"data:image/svg+xml;base64,PHN2Zy8+"}';
  for (const uri of [`data:application/json;base64,${Buffer.from(json).toString('base64')}`, `data:application/json;utf8,${json}`, `data:application/json,${encodeURIComponent(json)}`]) {
    const source = nftSource(uri);
    assert.ok(source?.kind === 'data' && source.type === 'application/json', uri);
    assert.equal(parseNftData(source.body)?.name, 'Käse 5 %');
  }
});

test('Angaben eines NFTs: Name, Text, Bild, Merkmale; Links bleiben weg', () => {
  const data = parseNftData(JSON.stringify({ name: ' Ape\n#1 ', description: 'x'.repeat(900), image_url: `ipfs://${CID}/1.png`, external_url: 'https://böse.example', attributes: [{ trait_type: 'Hut', value: 'Rot' }, { value: 5 }, null, { trait_type: 'leer' }] }))!;
  assert.equal(data.name, 'Ape #1');
  assert.equal(data.description!.length, 601);
  assert.equal(data.image, `ipfs://${CID}/1.png`);
  assert.deepEqual(data.traits, [{ type: 'Hut', value: 'Rot' }, { type: '', value: '5' }]);
  assert.ok(!JSON.stringify(data).includes('böse'));
  assert.match(parseNftData('{"image_data":"<svg xmlns=\\"x\\"/>"}')!.image!, /^data:image\/svg\+xml;utf8,%3Csvg/);
  for (const body of ['[]', 'null', '"x"', 'kein JSON']) assert.equal(parseNftData(body), undefined);
  assert.equal(uriOf('ipfs://x/{id}.json', '10'), `ipfs://x/${'0'.repeat(63)}a.json`);
  assert.equal(nftTitle({ chainId: '1', contract: ART, id: '123456789012345', kind: '721', collection: 'Apes' }), 'Apes #12345…345');
});
