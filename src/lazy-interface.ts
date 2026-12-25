// The ABIs of the app are written as text; reading them all at the start took most of the script's start time (600 of
// 850 ms with the CPU slowed six times, 22.12.2026), though a start needs only a few. A lazy interface reads its text at
// the first use and passes for an Interface everywhere (also for ethers' Contract).
import { type FunctionFragment, Interface, type InterfaceAbi } from 'ethers';

export function lazyInterface(abi: InterfaceAbi): Interface {
  let made: Interface | undefined;
  const known = new Map<PropertyKey, unknown>();
  // the first four bytes of a call are a hash of its signature, which ethers works out anew at every call: scans of
  // pools make thousands of the same few
  const functions = new Map<string, { fragment: FunctionFragment; selector: string }>();
  const encode = (name: string | FunctionFragment, values?: readonly unknown[]): string => {
    made ??= new Interface(abi);
    if (typeof name !== 'string') return made.encodeFunctionData(name, values);
    let entry = functions.get(name);
    if (!entry) {
      // (unknown or not clear: ethers says so)
      const fragment = made.getFunction(name, values && [...values]);
      const plain = fragment && made.fragments.filter((each) => each.type === 'function' && (each as FunctionFragment).name === fragment.name).length === 1;
      if (!fragment || !plain) return made.encodeFunctionData(name, values);
      functions.set(name, (entry = { fragment, selector: fragment.selector }));
    }
    const { fragment, selector } = entry;
    if (!fragment.inputs.length && !values?.length) return selector;
    return selector + made._encodeParams(fragment.inputs, values ?? []).slice(2);
  };
  // an empty object with Interface's prototype: `instanceof Interface` holds, everything else asks the real one
  return new Proxy(Object.create(Interface.prototype) as Interface, {
    get(_target, property) {
      if (property === 'encodeFunctionData') return encode;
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
