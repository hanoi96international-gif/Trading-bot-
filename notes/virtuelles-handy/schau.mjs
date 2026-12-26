import { app } from './cdp.mjs'; const a = await app(process.env.PKG); console.log(await a.js(process.argv[2])); process.exit(0);
