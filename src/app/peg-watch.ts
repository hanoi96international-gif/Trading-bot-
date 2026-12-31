// The stablecoin watch: reads the price of every dollar token the wallet has in positions, vaults or lying free, from two
// sources of their own, tells the user when one loses its dollar and closes the positions with it if the user wants that
// (rules in src/pegs.ts).
import { type PegJudgement, type PegReading, type PegSettings, type PegState, PEG_CHECK_MS, PEG_SOON_MS, PEG_STALE_MS, PEG_STOOD_PERCENT, judgePeg, parsePegSettings, pegShown } from '../pegs.ts';
import type { KeyValueStorage } from './platform.ts';

const SETTINGS_KEY = 'stablecoinWaechter';
const STATE_KEY = 'stablecoinStand';
const KEEP_MS = 24 * 3_600_000;

export interface PegPosition {
  /** Slot of the app. */
  id: string;
  solana: boolean;
  /** "WETH/USDC #12 (Base)" */
  label: string;
  /** Its other token: what the exit swaps into. `doubt`: it may only bear the name of a coin (why); nothing is swapped into it then. */
  other: { address: string; symbol: string; doubt?: string };
}

/** A dollar token the wallet has something in. */
export interface PegHolding {
  chainId: string;
  chainName: string;
  address: string;
  symbol: string;
  /** No list of the app has it: only its name makes it a dollar. Watched once it was seen at one. */
  named?: true;
  /** Free in the wallet or in vaults (names), beside the positions. */
  places: string[];
  positions: PegPosition[];
}

export interface PegHooks {
  storage: KeyValueStorage;
  held(): PegHolding[];
  /** The market's price and the money behind it; undefined: not known, throws: no answer. */
  market(chainId: string, address: string): Promise<{ usd: number; liquidityUsd: number } | undefined>;
  /** What one of it costs in another dollar of the chain, from a source of its own. */
  rate(chainId: string, address: string): Promise<{ other: string; rate: number } | undefined>;
  /** Closes a position into its other token (the bot does it); why it cannot, or undefined: it is on its way. */
  exit(position: PegPosition, reason: string): string | undefined;
  /** Is a bot allowed to act on its own now (the background is on, no emergency stop)? */
  mayAct(): boolean;
  /** The prices of stablecoins the app reckons with (1 $ unless told here); undefined: a dollar again. */
  setPrice(chainId: string, address: string, usd: number | undefined): void;
  notify(title: string, text: string): void;
  log(level: 'info' | 'warnung' | 'meldung', text: string): void;
  changed(): void;
  now?(): number;
}

/** A token as the page shows it. */
export interface PegView extends PegHolding {
  key: string;
  usd?: number;
  at?: number;
  /** The price is an old one: the source has not answered for a while. */
  stale: boolean;
  /** Low at the last look, not surely enough yet to warn. */
  unsure: boolean;
  /** Two sources agree on the price. */
  confirmed: boolean;
  /** Only one source knows its price: warned about later, never closed by itself. */
  single: boolean;
  /** Percent below a dollar when the user was told (undefined: fine). */
  low?: number;
  /** Stands at the top of the overview. */
  alarm: boolean;
}

export const pegUsd = (usd: number) => `${usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
const percentText = (value: number) => `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 1 : 0 })} %`;

export class PegWatch {
  private settingsNow: PegSettings;
  private readonly states: Map<string, PegState>;
  private holdings: PegHolding[] = [];
  private nextAt = 0;
  private running = false;
  /** Positions the watch closes already, so it does not ask twice. */
  private readonly closing = new Set<string>();
  private readonly refused = new Set<string>();
  /** Tokens this session looked at already. */
  private readonly looked = new Set<string>();
  version = 0;

  constructor(private readonly hooks: PegHooks) {
    this.settingsNow = parsePegSettings(hooks.storage.get(SETTINGS_KEY));
    this.states = readStates(hooks.storage.get(STATE_KEY));
  }

  get settings(): PegSettings {
    return this.settingsNow;
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  change(settings: PegSettings): void {
    this.settingsNow = parsePegSettings(JSON.stringify(settings));
    this.hooks.storage.set(SETTINGS_KEY, JSON.stringify(this.settingsNow));
    if (!this.settingsNow.on) for (const holding of this.holdings) this.hooks.setPrice(holding.chainId, holding.address, undefined);
    // the new limits count from the next look, right now
    for (const state of this.states.values()) state.deep = 0;
    this.nextAt = 0;
    this.saved();
  }

  /** Seconds until the watch wants to look again; undefined: it is off or has nothing to look at. */
  nextLook(): number | undefined {
    if (!this.settingsNow.on || !this.holdings.length) return undefined;
    return Math.max(5, Math.ceil((this.nextAt - this.now()) / 1000));
  }

  /** One round (after each pass of the bot); reads only when it is time. */
  async run(force = false): Promise<void> {
    if (!this.settingsNow.on || this.running) return;
    this.holdings = this.hooks.held();
    // a token that joined (after a start the positions are read one after the other) is looked at right away
    const joined = this.holdings.some((holding) => !this.looked.has(keyOf(holding)));
    if (!this.holdings.length || (!force && !joined && this.now() < this.nextAt)) return;
    this.running = true;
    try {
      for (const holding of this.holdings) this.looked.add(keyOf(holding));
      // (after a start the positions are not read yet: what the user was told stays for a day)
      const present = new Set(this.holdings.map(keyOf));
      for (const [key, state] of [...this.states]) if (!present.has(key) && this.now() - (state.last?.at ?? 0) > KEEP_MS) this.states.delete(key);
      const prices = new Map<string, { usd: number; liquidityUsd: number }>();
      await Promise.all(
        this.holdings.map(async (holding) => {
          const quote = await this.hooks.market(holding.chainId, holding.address).catch(() => undefined);
          if (quote && quote.usd > 0) prices.set(keyOf(holding), quote);
        }),
      );
      let suspicious = false;
      // all of them are judged before anything is done: an exit into a token that falls as well would help nobody
      const judgements: { holding: PegHolding; judged: PegJudgement; reading: PegReading }[] = [];
      for (const holding of this.holdings) {
        const quote = prices.get(keyOf(holding));
        if (!quote) continue;
        const stood = this.states.get(keyOf(holding))?.stood;
        if (holding.named && !stood && Math.abs(quote.usd - 1) * 100 > PEG_STOOD_PERCENT) {
          this.states.delete(keyOf(holding));
          continue;
        }
        const reading: PegReading = { at: this.now(), usd: quote.usd, liquidityUsd: quote.liquidityUsd };
        const state = this.states.get(keyOf(holding)) ?? { symbol: holding.symbol, lows: 0, deep: 0 };
        this.states.set(keyOf(holding), state);
        if (holding.named) state.stood = true;
        // the second source is asked when the first one is off (and now and then whether there is one at all)
        const off = quote.usd < 1 - this.settingsNow.warnPercent / 200;
        if (off || this.now() - (state.pairedAt ?? -Infinity) > KEEP_MS) {
          let answered = true;
          const second = await this.hooks.rate(holding.chainId, holding.address).catch(() => {
            answered = false;
            return undefined;
          });
          const other = second && (await this.hooks.market(holding.chainId, second.other).catch(() => undefined));
          // the other dollar's own price: both could be off
          if (off && second && other && other.usd > 0) reading.second = second.rate * other.usd;
          if (answered) {
            state.paired = second !== undefined;
            state.pairedAt = this.now();
          }
        }
        const judged = judgePeg(state, reading, this.settingsNow);
        suspicious ||= judged.suspicious;
        // what it is worth, for the values of the app: only when it is sure
        this.hooks.setPrice(holding.chainId, holding.address, state.told !== undefined ? 1 - judged.below / 100 : undefined);
        judgements.push({ holding, judged, reading });
      }
      for (const { holding, judged, reading } of judgements) this.tell(holding, judged, reading);
      for (const { holding, judged } of judgements) if (judged.exit) this.exit(holding, judged);
      this.nextAt = this.now() + (suspicious ? PEG_SOON_MS : PEG_CHECK_MS);
      this.saved();
    } finally {
      this.running = false;
    }
  }

  private tell(holding: PegHolding, judged: PegJudgement, reading: PegReading): void {
    if (!judged.tell) return;
    const name = `${holding.symbol} auf ${holding.chainName}`;
    if (judged.tell === 'back') {
      const text = `${name} ist wieder bei ${pegUsd(reading.usd)}.`;
      this.hooks.log('meldung', text);
      this.hooks.notify('Stablecoin-Wächter', text);
      return;
    }
    const where = [...holding.positions.map((position) => position.label), ...holding.places];
    const plan =
      this.settingsNow.exitPercent === undefined || !holding.positions.length
        ? holding.positions.length
          ? ' In der App kannst du die Positionen mit einem Tipp auflösen.'
          : ''
        : judged.exit
          ? ''
          : ` Ab ${percentText(this.settingsNow.exitPercent)} löst die App die Positionen auf.`;
    const text =
      `⚠️ ${name} kostet nur noch ${pegUsd(1 - judged.below / 100)} (${percentText(judged.below)} unter 1 $)${judged.confirmed ? '' : ', laut einer einzelnen Quelle'}. ` +
      `Betroffen: ${where.join(', ') || 'dein Guthaben'}.${plan}`;
    this.hooks.log('meldung', text);
    this.hooks.notify(judged.tell === 'lower' ? 'Stablecoin fällt weiter' : 'Stablecoin unter 1 $', text);
  }

  private exit(holding: PegHolding, judged: PegJudgement): void {
    if (!this.hooks.mayAct()) return;
    for (const position of holding.positions) this.close(holding, position, `${holding.symbol} bei ${pegUsd(1 - judged.below / 100)}`);
  }

  /** Closes a position of a token in trouble, unless its other token is in trouble as well. */
  private close(holding: PegHolding, position: PegPosition, why: string): void {
    if (this.closing.has(position.id)) return;
    if (position.other.doubt) {
      this.closing.add(position.id);
      this.hooks.log('warnung', `Stablecoin-Wächter: ${position.label} bleibt. ${position.other.doubt} Bitte selbst entscheiden.`);
      this.hooks.notify('Stablecoin-Wächter', `${position.label}: ${why}. Die App löst sie nicht von selbst auf: ${position.other.doubt} „Auflösen“ auf der Karte der Position geht auch ohne Tausch.`);
      return;
    }
    const other = this.states.get(keyOf({ chainId: holding.chainId, address: position.other.address }));
    if (other?.told !== undefined || (other?.lows ?? 0) > 0) {
      this.closing.add(position.id);
      this.hooks.log('warnung', `Stablecoin-Wächter: ${position.label} bleibt, auch ${position.other.symbol} ist unter 1 $. Bitte selbst entscheiden.`);
      this.hooks.notify('Stablecoin-Wächter', `${position.label}: Beide Token sind unter 1 $. Die App löst sie nicht von selbst auf, bitte selbst entscheiden.`);
      return;
    }
    const refused = this.hooks.exit(position, `Stablecoin-Wächter: ${why}`);
    if (refused !== undefined) {
      // tried again at the next look; said once
      if (!this.refused.has(position.id)) {
        this.refused.add(position.id);
        this.hooks.log('warnung', `Stablecoin-Wächter: ${position.label} lässt sich gerade nicht auflösen (${refused}). Der Wächter versucht es weiter.`);
        this.hooks.notify('Stablecoin-Wächter', `${position.label} sollte aufgelöst werden (${why}), das geht gerade nicht: ${refused}`);
      }
      return;
    }
    this.closing.add(position.id);
    const text = `${position.label} wird aufgelöst, alles in ${position.other.symbol} (${why}).`;
    this.hooks.log('meldung', `Stablecoin-Wächter: ${text}`);
    this.hooks.notify('Stablecoin-Wächter', text);
  }

  /** The user dismissed the alarm on the page: it comes back when the price falls further. */
  dismiss(key: string): void {
    const state = this.states.get(key);
    if (!state || state.told === undefined) return;
    state.dismissed = state.told;
    this.saved();
  }

  views(): PegView[] {
    return this.holdings
      .filter((holding) => !holding.named || this.states.get(keyOf(holding))?.stood)
      .map((holding): PegView => {
        const state = this.states.get(keyOf(holding));
        const last = state?.last;
        return {
          ...holding,
          key: keyOf(holding),
          usd: last?.usd,
          at: last?.at,
          stale: last !== undefined && this.now() - last.at > PEG_STALE_MS,
          unsure: state !== undefined && state.told === undefined && state.lows > 0,
          confirmed: last?.second !== undefined,
          single: state?.paired === false,
          low: state?.told,
          alarm: this.settingsNow.on && state !== undefined && pegShown(state),
        };
      })
      .sort((a, b) => (b.low ?? 0) - (a.low ?? 0) || a.symbol.localeCompare(b.symbol) || a.chainName.localeCompare(b.chainName));
  }

  clear(): void {
    this.states.clear();
    this.holdings = [];
    this.closing.clear();
    this.looked.clear();
    this.hooks.storage.remove(STATE_KEY);
    this.hooks.storage.remove(SETTINGS_KEY);
    this.settingsNow = parsePegSettings(undefined);
    this.nextAt = 0;
    this.version++;
  }

  private saved(): void {
    this.hooks.storage.set(STATE_KEY, JSON.stringify([...this.states]));
    this.version++;
    this.hooks.changed();
  }
}

function keyOf(holding: Pick<PegHolding, 'chainId' | 'address'>): string {
  return `${holding.chainId}:${holding.address.startsWith('0x') ? holding.address.toLowerCase() : holding.address}`;
}

function readStates(raw: string | null | undefined): Map<string, PegState> {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(list)) return new Map();
    return new Map(
      (list as [unknown, Partial<PegState>][]).filter(
        (entry): entry is [string, PegState] => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1]?.symbol === 'string' && Number.isFinite(entry[1].lows) && Number.isFinite(entry[1].deep),
      ),
    );
  } catch {
    return new Map();
  }
}
