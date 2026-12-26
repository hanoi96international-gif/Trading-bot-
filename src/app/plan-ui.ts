// The box "Plan" of the two traders: what the bot does now and what makes it buy or sell next (bot-plan.ts).
import type { BotState } from '../bots.ts';
import type { BotPlan } from './bot-plan.ts';
import { whenText } from './bot-runner.ts';
import { h } from './dom.ts';

/** When the bot works out its plan anew ("morgen 01:01"), if that is still to come. */
export function planTime(state: BotState): string | undefined {
  const now = Date.now();
  return state.nextAt !== undefined && state.nextAt > now ? whenText(state.nextAt, now) : undefined;
}

export function planBox(plan: BotPlan | undefined, enabled: boolean): HTMLElement | null {
  if (!plan) return null;
  return h(
    'div',
    { class: 'bot-plan', role: 'group', 'aria-label': 'Plan' },
    h('span', { class: 'bots-label' }, enabled ? 'Plan' : 'Plan (Bot ist aus)'),
    h('p', { class: 'bot-plan-now' }, plan.now),
    h('dl', { class: 'bot-plan-lines' }, ...plan.lines.flatMap((line) => [h('dt', {}, line.label), ...line.items.map((item) => h('dd', {}, item))])),
  );
}
