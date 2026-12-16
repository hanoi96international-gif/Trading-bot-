// Start of the web app (iPhone, iPad): first the storage and the vault (web-platform.ts), then the same app as
// on Android. Built by scripts/build-web.mjs into dist/pwa.
import { start } from './main.ts';
import { bootWebApp } from './web-platform.ts';

void bootWebApp(start);
