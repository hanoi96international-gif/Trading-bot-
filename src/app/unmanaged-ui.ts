// The pools of a fund, stock or metal the bot cannot manage, with the reason: below the pool finder's list and on the
// card of a token. Who looks a pool up elsewhere finds here why the app does not offer it.
import { chainLabel } from '../chains.ts';
import type { UnmanagedPool } from '../pool-directory.ts';
import { compactUsd, dotted, h } from './dom.ts';
import { REFUSAL_TEXT } from './refusal-text.ts';

/** So many are listed; the rest is a number. */
const SHOWN = 40;

export function unmanagedBox(pools: readonly UnmanagedPool[], openPage: (url: string) => void): HTMLElement | null {
  if (!pools.length) return null;
  const usd = pools.reduce((sum, pool) => sum + pool.tvlUsd, 0);
  return h(
    'details',
    { class: 'unmanaged' },
    h('summary', {}, `${pools.length === 1 ? 'Ein weiterer Pool' : `${pools.length} weitere Pools`} (${compactUsd(usd)}), ${pools.length === 1 ? 'den' : 'die'} der Bot nicht verwalten kann`),
    h(
      'ul',
      { class: 'unmanaged-list' },
      ...pools.slice(0, SHOWN).map((pool) =>
        h(
          'li',
          { 'data-key': pool.id },
          h(
            'button',
            { type: 'button', class: 'unmanaged-pool', 'aria-label': `${pool.pair} auf DexScreener öffnen`, onclick: () => openPage(pool.url) },
            h('span', { class: 'unmanaged-head' }, h('strong', {}, pool.pair), h('span', {}, compactUsd(pool.tvlUsd))),
            h('span', { class: 'small muted' }, dotted([pool.dex, pool.chainId ? chainLabel(pool.chainId) : pool.chain])),
            h('span', { class: 'small unmanaged-why' }, REFUSAL_TEXT[pool.reason][1]),
          ),
        ),
      ),
    ),
    pools.length > SHOWN ? h('p', { class: 'small muted' }, `Dazu ${pools.length - SHOWN} kleinere.`) : null,
  );
}
