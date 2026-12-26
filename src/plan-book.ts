// The book of a savings plan: what it bought (one token in the state's sums, a basket and earlier tokens in `parts`),
// and what a sale takes out of it. Nothing here talks to the chain.
import { type BasketHolding, type BotState, type BotToken, type DcaBot, type PlanSale, SOLANA_CHAIN } from './bots.ts';

/** Below this part of what was bought nothing is left of it (rounding of whole tokens). */
const NOTHING = 1e-9;

const keyOf = (token: BotToken): string => String(token).toLowerCase();

export interface PlanHolding extends BasketHolding {
  token: BotToken;
  /** Not bought by the plan any more: a token of before. */
  old: boolean;
}

/** What the plan bought so far and did not sell, the tokens of now first. */
export function planHoldings(bot: DcaBot, state: Pick<BotState, 'parts' | 'bought' | 'spent' | 'spentUsd'>): PlanHolding[] {
  const out: PlanHolding[] = [];
  if (!bot.basket && state.bought !== undefined && state.bought > 0) out.push({ token: bot.tokenOut, old: false, bought: state.bought, spent: state.spent ?? 0, spentUsd: state.spentUsd ?? 0 });
  const parts = { ...state.parts };
  for (const { token } of bot.basket ?? []) {
    const held = parts[keyOf(token)];
    delete parts[keyOf(token)];
    if (held && held.bought > 0) out.push({ ...held, token, old: false });
  }
  // (kept before 2.2.0: the key is in small letters, which is no address on Solana)
  for (const [token, held] of Object.entries(parts)) if (held.bought > 0 && (held.token || bot.chainId !== SOLANA_CHAIN)) out.push({ ...held, token: held.token ?? token, old: true });
  return out;
}

/** Takes what was sold out of the book, with the money that was paid for it, and adds up what the sales brought. */
export function bookPlanSale(bot: DcaBot, state: BotState, token: BotToken, sold: number, gotUsd: number | undefined, all: boolean, now: number): void {
  const key = keyOf(token);
  const single = !bot.basket && keyOf(bot.tokenOut) === key;
  const held = single ? { bought: state.bought ?? 0, spent: state.spent ?? 0, spentUsd: state.spentUsd ?? 0 } : state.parts?.[key];
  if (!held || !(held.bought > 0)) return;
  // (the wallet may hold less than was bought: after "Alles" nothing is left either way)
  const share = all ? 1 : Math.min(1, sold / held.bought);
  const cost = held.spentUsd * Math.min(1, sold / held.bought);
  const gone = 1 - share < NOTHING;
  const [spent, spentUsd] = gone ? [held.spent, held.spentUsd] : [held.spent * share, held.spentUsd * share];
  const left = { bought: held.bought * (1 - share), spent: held.spent - spent, spentUsd: held.spentUsd - spentUsd };
  if (single) Object.assign(state, gone ? { bought: undefined, spent: undefined, spentUsd: undefined } : left);
  else {
    if (gone) delete state.parts![key];
    else Object.assign(held, left);
    if (bot.basket) {
      state.spent = Math.max(0, (state.spent ?? 0) - spent);
      state.spentUsd = Math.max(0, (state.spentUsd ?? 0) - spentUsd);
    }
  }
  if (gotUsd === undefined) return;
  state.sold = { at: now, usd: (state.sold?.usd ?? 0) + gotUsd, gainUsd: (state.sold?.gainUsd ?? 0) + (cost > 0 ? gotUsd - cost : 0) };
}

/**
 * The plan buys something else from now on: what it bought before keeps its own line in the book, and is not counted as
 * the new token. On another chain the book starts anew (the tokens of before stay in the wallet).
 */
export function movePlanBook(bot: DcaBot, before: DcaBot, state: BotState): void {
  if (bot.chainId !== before.chainId) {
    state.parts = state.bought = state.spent = state.spentUsd = undefined;
    return;
  }
  const [was, is] = [before, bot].map((plan) => (plan.basket ? undefined : keyOf(plan.tokenOut)));
  if (was !== is) {
    const parts: Record<string, BasketHolding> = { ...state.parts };
    if (was !== undefined && state.bought) {
      const held = parts[was] ?? { bought: 0, spent: 0, spentUsd: 0 };
      parts[was] = { ...held, token: before.tokenOut, bought: held.bought + state.bought, spent: held.spent + (state.spent ?? 0), spentUsd: held.spentUsd + (state.spentUsd ?? 0) };
    }
    state.bought = state.spent = state.spentUsd = undefined;
    if (is === undefined) {
      const all = Object.values(parts);
      if (all.length) [state.spent, state.spentUsd] = [all.reduce((sum, held) => sum + held.spent, 0), all.reduce((sum, held) => sum + held.spentUsd, 0)];
    } else if (parts[is]) {
      ({ bought: state.bought, spent: state.spent, spentUsd: state.spentUsd } = parts[is]!);
      delete parts[is];
    }
    state.parts = Object.keys(parts).length ? parts : undefined;
  }
  // whole tokens of another token to pay with cannot be added up: only the dollars go on
  if (keyOf(bot.tokenIn) !== keyOf(before.tokenIn)) {
    state.spent = undefined;
    for (const held of Object.values(state.parts ?? {})) held.spent = 0;
  }
}

/** "Alles" or a share of it in percent, and whether a sale of it can start. */
export function saleProblem(percent: number, tokens: number): string | undefined {
  if (!(percent > 0 && percent <= 100)) return 'Der Anteil muss zwischen 1 und 100 % liegen.';
  return tokens ? undefined : 'Bitte mindestens einen Token wählen.';
}

/** What a sale brought and what is still open, in one sentence each. */
export function saleText(sale: PlanSale, label: (token: BotToken) => string, amount: (value: number) => string, over: boolean): string {
  const done = sale.parts.filter((part) => part.state === 'done');
  const got = done.reduce((sum, part) => sum + (part.got ?? 0), 0);
  const names = (parts: PlanSale['parts']) => parts.map((part) => `${label(part.token)}${part.why ? ` (${part.why})` : ''}`).join('; ');
  const open = sale.parts.filter((part) => part.state === 'open');
  const left = sale.parts.filter((part) => part.state === 'out');
  const unknown = sale.parts.filter((part) => part.state === 'unknown');
  return [
    done.length ? `Verkauft: ${done.map((part) => label(part.token)).join(', ')} für zusammen ${amount(got)} ${sale.symbol}.` : over ? 'Verkauft wurde nichts.' : '',
    open.length ? `Noch offen: ${names(open)}. Er versucht es weiter.` : '',
    left.length ? `Nicht verkauft: ${names(left)}. Das bleibt im Wallet.` : '',
    unknown.length ? `Unklar: ${unknown.map((part) => label(part.token)).join(', ')}. Bitte im Verlauf der Wallet nachsehen.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
