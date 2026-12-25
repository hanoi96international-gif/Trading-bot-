import { rng, walk } from '../affe.ts';
import { type Suche, chaos } from '../haken.ts';
const seed = Number(process.env.SEED ?? 1);
// a third of all answers late, cut, empty, refused or with holes; afterwards the net is back: nothing may stay open
export default async (ctx: Suche) => {
  for (let s = 0; s < 4; s++) {
    chaos.rate = 0;
    await ctx.reset();
    chaos.next = rng(seed + s);
    chaos.rate = 0.33;
    await walk(ctx, seed + s, 50_000, 'störung');
    chaos.rate = 0;
    ctx.pageErrors.length = 0;
    await ctx.page.goto(`${ctx.origin}/index.html`);
    await ctx.page.locator('nav.tabbar').waitFor({ timeout: 60000 });
    await ctx.page.waitForTimeout(25000);
    for (const tab of ['Übersicht', 'Positionen', 'Bots', 'Pools', 'Verlauf']) {
      await ctx.gotoTab(tab);
      await ctx.page.waitForTimeout(1500);
      const left = await ctx.openEnds();
      if (left.length) ctx.say(`[danach/${seed + s}] ${tab}: bleibt offen: ${left.slice(0, 4).join(' | ')}`);
    }
  }
  ctx.say(JSON.stringify(chaos.seen));
};
