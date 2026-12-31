// What the app's own search for pools found on each chain, how much of it is in the finder's list and why the rest is
// not (src/pool-directory.ts, `counts`): below the list, so that who misses a pool sees where it went. The section is
// built when it is opened.
import { chainLabel } from '../chains.ts';
import type { ChainCount } from '../pool-directory.ts';
import { LEAST_POOL_USD } from '../pool-numbers.ts';
import { append, dateTime, h, num } from './dom.ts';
import { chainLogoUrl, inlineLogo } from './logos.ts';
import { reasonText } from './refusal-text.ts';

/** The section stays open while the page is drawn anew. */
let open = false;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
const outOf = ({ out }: ChainCount): number => sum(out.map(({ count }) => count));

export function foundBox(counts: readonly ChainCount[], at: number | undefined): HTMLElement | null {
  if (!counts.length || at === undefined) return null;
  const box = h('details', { class: 'finder-found' }, h('summary', { class: 'small muted' }, 'Was auf jeder Chain gefunden wurde'));
  let built = false;
  const show = () => {
    if (built || !open) return;
    built = true;
    append(box, content(counts, at));
  };
  box.open = open;
  show();
  box.addEventListener('toggle', () => {
    open = box.open;
    show();
  });
  return box;
}

function content(counts: readonly ChainCount[], at: number): HTMLElement[] {
  const chains = [...counts].sort((a, b) => b.listed - a.listed);
  const [listed, out] = [sum(chains.map((chain) => chain.listed)), sum(chains.map(outOf))];
  // every reason once, the most frequent first
  const reasons = new Map<string, number>();
  for (const { reason, count } of chains.flatMap((chain) => chain.out)) reasons.set(reason, (reasons.get(reason) ?? 0) + count);
  return [
    h(
      'p',
      { class: 'small muted' },
      `Stand ${dateTime(at)}. Ein Programm der App liest die Verträge der DEXe und fragt dazu DexScreener und GeckoTerminal. Es fand ${num(listed + out, 0)} Pools ab ` +
        `${num(LEAST_POOL_USD, 0)} $ auf den DEXen, die der Bot verwaltet: ${num(listed, 0)} stehen in der Liste, ${num(out, 0)} nicht. Tipp auf eine Chain, dann siehst du, warum. ` +
        'Fehlt dir ein Pool, füge oben seine Adresse ein: Die App prüft ihn einzeln.',
    ),
    h(
      'ul',
      { class: 'found-chains' },
      h('li', { class: 'found-chain small muted' }, h('span'), h('span', {}, 'Chain'), h('span', { class: 'found-listed' }, 'in der Liste'), h('span', { class: 'found-out' }, 'nicht')),
      ...chains.map((chain) => {
        const missing = outOf(chain);
        const head = [
          inlineLogo(chainLogoUrl(chain.chainId)) ?? '',
          h('strong', {}, chainLabel(chain.chainId)),
          h('span', { class: 'found-listed' }, num(chain.listed, 0)),
          h('span', { class: 'found-out muted' }, num(missing, 0)),
        ];
        return h(
          'li',
          { 'data-key': `gefunden-${chain.chainId}` },
          missing
            ? h(
                'details',
                { class: 'found-chain' },
                h('summary', {}, ...head),
                h('ul', { class: 'found-why small' }, ...chain.out.map(({ reason, count }) => h('li', {}, h('span', { class: 'found-count' }, num(count, 0)), h('span', { class: 'muted' }, reasonText(reason)[1])))),
              )
            : h('div', { class: 'found-chain' }, ...head),
        );
      }),
    ),
    h(
      'details',
      { class: 'found-reasons' },
      h('summary', { class: 'small muted' }, 'Was die Gründe heißen'),
      h('dl', { class: 'small' }, ...[...reasons].sort((a, b) => b[1] - a[1]).flatMap(([reason]) => [h('dt', {}, reasonText(reason)[1]), h('dd', { class: 'muted' }, reason === 'stumm' ? 'Die Chain hat beim Nachsehen nicht geantwortet. Der nächste Lauf fragt wieder.' : `${reasonText(reason)[0]}.`)])),
    ),
  ];
}
