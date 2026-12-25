// five walks of a minute, everything as usual
import { walk } from '../affe.ts';
import type { Suche } from '../haken.ts';
const seed = Number(process.env.SEED ?? 1);
export default async (ctx: Suche) => {
  for (let i = 0; i < 5; i++) {
    await ctx.reset();
    await ctx.page.waitForTimeout(3000);
    await walk(ctx, seed + i, 60_000, 'normal');
  }
};
