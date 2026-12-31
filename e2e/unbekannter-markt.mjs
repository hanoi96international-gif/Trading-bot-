// Preloaded into the start command of a chain test (NODE_OPTIONS=--import=…): DexScreener answers as it does about any
// token it does not know, with an empty list. Without a network it gave no answer at all, and the bot waited for its word.
const real = globalThis.fetch;
globalThis.fetch = (input, init) =>
  String(input?.url ?? input).startsWith('https://api.dexscreener.com/') ? Promise.resolve(new Response('[]', { status: 200 })) : real(input, init);
