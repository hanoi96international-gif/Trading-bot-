// The ABIs of the app are written as text; reading them all at the start took most of the script's start time (600 of
// 850 ms with the CPU slowed six times, 22.12.2026), though a start needs only a few. A lazy interface reads its text at
// the first use and passes for an Interface everywhere (also for ethers' Contract).
import { Interface, type InterfaceAbi } from 'ethers';

export function lazyInterface(abi: InterfaceAbi): Interface {
  let made: Interface | undefined;
  const known = new Map<PropertyKey, unknown>();
  // an empty object with Interface's prototype: `instanceof Interface` holds, everything else asks the real one
  return new Proxy(Object.create(Interface.prototype) as Interface, {
    get(_target, property) {
      if (known.has(property)) return known.get(property);
      made ??= new Interface(abi);
      const value = Reflect.get(made, property, made) as unknown;
      // Interface keeps its lists in private fields: its methods only work on the real object
      const own = typeof value === 'function' && property !== 'constructor' ? (value as (...args: unknown[]) => unknown).bind(made) : value;
      known.set(property, own);
      return own;
    },
  });
}
