// "Rewards bei Merkl" on the overview: what campaigns paid the wallet and nobody claimed yet, by chain, with the claim
// (checked at Merkl's Distributor first, src/app/merkl-rewards.ts) and, if wanted, the swap into one token afterwards.
import type { PositionPayout } from './engine.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { type Child, amount, h, money } from './dom.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, inlineLogo, tokenAvatar } from './logos.ts';
import type { MerklChainRewards, MerklClaimPlan, MerklRewardsBook } from './merkl-rewards.ts';

/** Below this in dollars the overview stays quiet (unless a reward has no price). */
const SHOWN_USD = 0.1;
/** The overview asks Merkl again when its numbers are older. */
const MAX_AGE_MS = 30 * 60_000;
/** Tokens named per chain; the rest is counted. */
const NAMED_TOKENS = 4;

export interface MerklViewHooks {
  book: MerklRewardsBook;
  /** The harvest bot that covers a chain, if any ("ab 5,00 $"), and the form for a new one. */
  harvest(chainId: string): { minUsd: number } | undefined;
  newHarvest(chains: string[]): void;
  /** Tokens of the wallet and the stablecoins of the chain, as targets of the swap afterwards. */
  targets(chainId: string): { address: string; symbol: string }[];
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  /** The claim is mined: into the wallet's history. */
  claimed(chainId: string, title: string, hash: string): void;
  /** What came in, to be swapped into the chosen token (the queue of the app). */
  payout(payout: PositionPayout): void;
  errorText(error: unknown): string;
  changed(): void;
}

export class MerklView {
  /** Changes when the card has something new to show. */
  version = 0;
  /** Chain whose claim is being checked. */
  private preparing?: string;

  constructor(private readonly hooks: MerklViewHooks) {}

  /** The book read (or failed to read) the rewards. */
  bump(): void {
    this.version++;
  }

  card(): HTMLElement | null {
    this.hooks.book.refreshIfOlder(MAX_AGE_MS);
    const state = this.hooks.book.state();
    const chains = state.chains.filter((chain) => chain.usd >= SHOWN_USD || chain.tokens.some((token) => token.usd === undefined));
    const pending = state.chains.reduce((sum, chain) => sum + chain.pendingUsd, 0);
    if (!chains.length && pending < SHOWN_USD) return null;
    const total = chains.reduce((sum, chain) => sum + chain.usd, 0);
    const open = chains.filter((chain) => !this.hooks.harvest(chain.chainId));
    return h(
      'section',
      { class: 'card merkl-card' },
      h(
        'div',
        { class: 'card-head' },
        h('h2', {}, 'Rewards bei Merkl'),
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            disabled: state.loading,
            onclick: () => {
              void this.hooks.book.refresh();
              this.bump();
              this.hooks.changed();
            },
          },
          state.loading ? 'Lädt …' : 'Aktualisieren',
        ),
      ),
      chains.length
        ? h(
            'div',
            { class: 'rewards-hero merkl-total' },
            h('span', { class: 'rewards-icon', 'aria-hidden': 'true' }, icon('gift')),
            h('div', { class: 'rewards-main' }, h('span', { class: 'label' }, 'Jetzt abholbar'), h('span', { class: 'small' }, 'aus Kampagnen für Pools und Vaults')),
            h('strong', { class: 'rewards-value' }, money(total)),
          )
        : null,
      chains.length ? h('ul', { class: 'merkl-chains' }, ...chains.map((chain) => this.chainRow(chain))) : null,
      pending >= SHOWN_USD
        ? h('p', { class: 'small muted merkl-pending' }, `${chains.length ? 'Weitere ' : ''}${money(pending)} sind verdient, aber von Merkl noch nicht freigegeben (das dauert meist einige Stunden).`)
        : null,
      open.length
        ? h(
            'p',
            { class: 'small muted' },
            'Von selbst abholen: ',
            h('button', { type: 'button', class: 'link merkl-bot', onclick: () => this.hooks.newHarvest(open.map((chain) => chain.chainId)) }, 'Ernte-Bot anlegen'),
          )
        : null,
    );
  }

  private chainRow(chain: MerklChainRewards): HTMLElement {
    const named = chain.tokens.slice(0, NAMED_TOKENS).map((token) => `${amount(token.amount)} ${token.symbol}${token.usd === undefined ? ' (ohne Kurs)' : ''}`);
    const more = chain.tokens.length - named.length;
    const bot = this.hooks.harvest(chain.chainId);
    const busy = this.preparing === chain.chainId;
    return h(
      'li',
      { 'data-id': chain.chainId },
      chain.tokens.length === 1 ? tokenAvatar(chain.tokens[0]!.symbol, chain.chainId, chain.tokens[0]!.token) : inlineLogo(chainLogoUrl(chain.chainId), 'chain', chainLabel(chain.chainId)),
      h(
        'span',
        { class: 'merkl-main' },
        h('strong', {}, chain.usd > 0 ? money(chain.usd) : 'ohne Kurs'),
        h('span', { class: 'small' }, `${named.join(' · ')}${more > 0 ? ` und ${more} weitere` : ''}`),
        h('span', { class: 'small muted' }, `${chainLabel(chain.chainId)}${bot ? ` · holt der Ernte-Bot ab ${money(bot.minUsd)}` : ''}`),
      ),
      h(
        'button',
        { type: 'button', class: 'small-button merkl-claim', disabled: busy, 'aria-label': `Merkl-Rewards auf ${chainLabel(chain.chainId)} abholen`, onclick: () => void this.claim(chain.chainId) },
        busy ? 'Prüft …' : 'Abholen',
      ),
    );
  }

  /** Checks the claim at the Distributor, then asks. */
  private async claim(chainId: string): Promise<void> {
    if (this.preparing) return;
    this.preparing = chainId;
    this.bump();
    this.hooks.changed();
    let plan: MerklClaimPlan | undefined;
    try {
      plan = await this.hooks.book.prepare(chainId);
    } catch (error) {
      this.hooks.toast(this.hooks.errorText(error), true);
    } finally {
      this.preparing = undefined;
      this.bump();
      this.hooks.changed();
    }
    if (plan) this.dialog(plan);
  }

  private dialog(plan: MerklClaimPlan): void {
    const { chainId } = plan;
    const gas = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const target = h('select', { 'aria-label': 'Auszahlen als' }, h('option', { value: 'keep' }, 'Wie sie kommen (kein Tausch)')) as HTMLSelectElement;
    const only = plan.tokens.length === 1 ? plan.tokens[0]!.token.toLowerCase() : undefined;
    target.appendChild(h('option', { value: 'native' }, `Alles in ${gas} (Gas-Coin)`));
    for (const token of this.hooks.targets(chainId)) {
      if (token.address.toLowerCase() !== only) target.appendChild(h('option', { value: token.address }, `Alles in ${token.symbol}`));
    }
    const dear = plan.gasUsd !== undefined && plan.usd > 0 && plan.gasUsd >= plan.usd / 2;
    this.hooks.openDialog(
      'Merkl-Rewards abholen',
      [
        h(
          'ul',
          { class: 'merkl-tokens' },
          ...plan.tokens.map((token) =>
            h(
              'li',
              {},
              tokenAvatar(token.symbol, chainId, token.token),
              h('span', {}, `${amount(token.amount)} ${token.symbol}`),
              h('strong', {}, token.usd === undefined ? 'ohne Kurs' : money(token.usd)),
            ),
          ),
        ),
        h('p', { class: 'small muted' }, `Eine Transaktion auf ${chainLabel(chainId)}, am Vertrag von Merkl geprüft. Gas${plan.gasUsd === undefined ? ' in ' + gas : ` ≈ ${money(plan.gasUsd)}`}.`),
        plan.refused.length ? h('p', { class: 'small warning' }, `${plan.refused.join(', ')} lässt sich gerade nicht abholen und bleibt bei Merkl.`) : null,
        dear ? h('p', { class: 'small warning' }, 'Das Gas kostet mindestens die Hälfte der Rewards. Meist lohnt es sich zu warten, bis mehr zusammenkommt.') : null,
        h('label', { class: 'field' }, h('span', {}, 'Auszahlen als'), target),
        h('p', { class: 'small muted' }, 'Ein Tausch läuft danach über den besten Weg (alle DEXe und Aggregatoren). Lohnt er sich für einen Token nicht, bleibt er im Wallet.'),
      ],
      'Abholen',
      () => {
        const zapTo = target.value === 'keep' ? undefined : target.value;
        void this.hooks.runTrade('Merkl-Rewards abholen', async (progress) => {
          progress(`Hole die Rewards auf ${chainLabel(chainId)} ab …`);
          const { hash, got } = await this.hooks.book.claim(plan);
          const list = plan.tokens.map((token) => `${amount(token.amount)} ${token.symbol}`).join(', ');
          this.hooks.claimed(chainId, `Merkl-Rewards abgeholt (${list})`, hash);
          this.bump();
          if (zapTo && got.length) {
            this.hooks.payout({
              chainId,
              position: `Merkl-Rewards auf ${chainLabel(chainId)}`,
              kind: 'claim',
              at: Date.now(),
              zapTo,
              tokens: got.map((token) => ({ address: token.address, symbol: token.symbol, decimals: token.decimals, amount: token.amount.toString() })),
            });
          }
          progress(`Abgeholt: ${list}${plan.usd > 0 ? ` (≈ ${money(plan.usd)})` : ''}.`);
        });
        return true;
      },
    );
  }
}
