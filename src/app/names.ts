// Names instead of addresses: ENS (alice.eth) through ENS' Universal Resolver on Ethereum, Basenames (alice.base.eth)
// straight from their resolver on Base (their way through Ethereum needs answers from a server outside the chain, which
// the app does not ask). A name always leads to an address the user sees before anything is sent.
import { AbiCoder, Contract, type Provider, ZeroAddress, dnsEncode, ensNormalize, getAddress, namehash } from 'ethers';
import { isNoAnswer } from '../chain.ts';

/** ENS' own proxy in front of its resolver: the address stays when ENS changes what is behind it (checked 24.12.2026). */
export const ENS_RESOLVER = '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';
export const BASENAMES_RESOLVER = '0xC6d566A56A1aFf6508b41f6c90ff131615583BCD';
const RESOLVER_ABI = [
  'function resolve(bytes name, bytes data) view returns (bytes, address)',
  'function reverse(bytes addr, uint256 coin) view returns (string, address, address)',
];
const ADDR_ABI = ['function addr(bytes32 node) view returns (address)'];
const OFFCHAIN_LOOKUP = '0x556f1830';
/** The coin number ENS keeps Ethereum addresses under. */
const COIN_ETH = 60;
const ETHEREUM = '1';
const BASE = '8453';

export class NameError extends Error {}

/** Address of a name. Throws a NameError the user can read: no such name, or no answer. */
export async function resolveName(input: string, provider: (chainId: string) => Provider): Promise<string> {
  let name: string;
  try {
    name = ensNormalize(input.trim());
  } catch {
    throw new NameError('Der Name enthält Zeichen, die in Namen nicht erlaubt sind (oft ein Zeichen, das einem anderen nur ähnlich sieht).');
  }
  const node = namehash(name);
  try {
    if (name.endsWith('.base.eth')) {
      return known((await new Contract(BASENAMES_RESOLVER, ADDR_ABI, provider(BASE)).addr(node)) as string, name);
    }
    const resolver = new Contract(ENS_RESOLVER, RESOLVER_ABI, provider(ETHEREUM));
    const [data] = (await resolver.resolve(dnsEncode(name, 255), new Contract(ZeroAddress, ADDR_ABI).interface.encodeFunctionData('addr', [node]))) as [string, string];
    return known(AbiCoder.defaultAbiCoder().decode(['address'], data)[0] as string, name);
  } catch (error) {
    if (error instanceof NameError) throw error;
    if (isNoAnswer(error)) throw new NameError(`„${name}“ ließ sich gerade nicht nachschlagen: ${name.endsWith('.base.eth') ? 'Base' : 'Ethereum'} antwortet nicht. Versuch es gleich noch einmal.`);
    if (String((error as { data?: unknown }).data ?? '').startsWith(OFFCHAIN_LOOKUP)) {
      throw new NameError(`„${name}“ ist außerhalb der Chain hinterlegt. Das schlägt die App nicht nach: Nimm die Adresse.`);
    }
    throw new NameError(`Den Namen „${name}“ gibt es nicht, oder zu ihm gehört keine Adresse.`);
  }
}

/** The name an address gave itself on ENS, checked in both directions by the resolver; undefined without one. */
export async function nameOf(address: string, provider: (chainId: string) => Provider): Promise<string | undefined> {
  try {
    const [name] = (await new Contract(ENS_RESOLVER, RESOLVER_ABI, provider(ETHEREUM)).reverse(getAddress(address), COIN_ETH)) as [string];
    return name && ensNormalize(name) === name ? name : undefined;
  } catch {
    return undefined;
  }
}

function known(address: string, name: string): string {
  if (!address || address === ZeroAddress) throw new NameError(`Den Namen „${name}“ gibt es nicht, oder zu ihm gehört keine Adresse.`);
  return getAddress(address);
}
