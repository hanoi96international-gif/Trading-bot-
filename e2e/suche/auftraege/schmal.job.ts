// the same on the narrowest phone (a folding one, outside)
import { walk } from '../affe.ts';
import type { Suche } from '../haken.ts';
const seed = Number(process.env.SEED ?? 1);
export default async (ctx: Suche) => {
  await ctx.page.setViewportSize({ width: 344, height: 760 });
  for (let i = 0; i < 4; i++) {
    await ctx.reset();
    await ctx.page.waitForTimeout(3000);
    await walk(ctx, seed + i, 60_000, 'schmal');
  }
  await ctx.page.setViewportSize({ width: 412, height: 915 });
};
