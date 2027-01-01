// "Geld arbeitet bis zum Kauf" (since 2.3.0) at savings plans and at orders that buy: the switch of the form with what
// it costs and brings, and the box on the bot's page.
import { type BotSettings, type BotState, type DcaBot, NATIVE, type OrderBot, amountSoFar, parks, payToken, percentText, tokenLabel } from '../bots.ts';
import { PARK_MIN_USD } from '../park.ts';
import { readable } from '../readable.ts';
import { type BotRunner, type ParkPreview, daysText } from './bot-runner.ts';
import { type Child, compactDollars as compactUsd, dollarMoney as money, glue, h, num } from './dom.ts';
import { icon } from './icons.ts';
import { parkedBox } from './portfolio-ui.ts';

const PREVIEW_WAIT_MS = 700;

export interface ParkHooks {
  runner: BotRunner;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  closeDialog(): void;
  toast(text: string, error?: boolean): void;
  authenticate(title: string): Promise<boolean>;
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
}

const RISKS = 'Risiko: Ein Vault ist ein fremder Vertrag und kann Fehler haben. Ist sein Geld gerade verliehen, zahlt er nicht sofort aus: Dann wartet der Kauf. Der Zins schwankt.';

const gasText = (usd: number): string => (usd < 0.01 ? 'unter 0,01\u00a0$' : money(usd));

/** The gas large, the interest next to it, and where the money goes. */
export function parkBox(preview: ParkPreview, plan: boolean): HTMLElement {
  const { forecast } = preview;
  const amount = `${num(preview.amount, preview.amount >= 100 ? 2 : 6)} ${preview.symbol}`;
  const place = `${preview.name}${preview.protocol === preview.name ? '' : ` (${preview.protocol})`}`;
  const gas = gasText(forecast.gasUsd);
  const rate = `${place}, zurzeit ${percentText(preview.apy)} im Jahr, TVL ${compactUsd(preview.tvlUsd)}`;
  // nothing to work out: too little lies in the wallet
  if (!(preview.amount > 0) || (!forecast.pays && forecast.interestUsd < 0.01)) {
    return h(
      'div',
      { class: 'buy-cost warn park-cost', role: 'status' },
      h('div', { class: 'buy-cost-head' }, h('span', { class: 'buy-cost-number' }, percentText(preview.apy)), h('strong', {}, 'Zinsen im Jahr, zurzeit')),
      h('p', { class: 'small' }, glue(`${rate}. ${preview.loose > 0 ? `Frei sind gerade ${amount}` : `Im Wallet liegt gerade kein ${preview.symbol}`}: Unter ${money(PARK_MIN_USD)} oder wenn das Gas mehr kostet, als es bringt, bleibt das Geld im Wallet.`)),
      h('p', { class: 'small muted' }, RISKS),
    );
  }
  return h(
    'div',
    { class: `buy-cost ${forecast.pays ? 'good' : 'warn'} park-cost`, role: 'status' },
    h('div', { class: 'buy-cost-head' }, h('span', { class: 'buy-cost-number' }, gas), h('strong', {}, glue(`kostet das Gas, dafür etwa ${money(forecast.interestUsd)} Zinsen`))),
    h(
      'p',
      { class: 'small' },
      glue(
        `${amount} in ${rate}. Gerechnet ${!plan ? `mit ${daysText(forecast.days)} Wartezeit` : forecast.lasts > forecast.days ? 'für das erste Jahr, das Geld reicht länger' : `bis das Geld aufgebraucht ist, in ${daysText(forecast.days)}`}${forecast.atOnce > 1 ? `; der Bot holt das Geld für ${forecast.atOnce} Käufe auf einmal, das spart Gas` : ''}. Keine Gebühr beim Ein- und Auszahlen.`,
      ),
    ),
    forecast.pays ? null : h('p', { class: 'small buy-cost-refused' }, 'Das lohnt sich so nicht: Der Bot lässt das Geld im Wallet, bis es sich lohnt.'),
    h('p', { class: 'small muted' }, RISKS),
  );
}

export interface ParkQuestionOfForm {
  chainId: string;
  /** The token the bot pays with, '' while none is chosen. */
  token: string;
  symbol: string;
  /** Per buy, and the hours between two (a savings plan); the whole buy of an order. */
  amount: string;
  everyHours?: number;
  most?: string;
}

/**
 * The switch in the form of a savings plan or an order, its cost box under it once it is on. `extra` (how much at most)
 * is shown with it.
 */
export function parkSwitch(runner: BotRunner, bot: DcaBot | OrderBot | undefined, id: string, ask: () => ParkQuestionOfForm, extra?: HTMLElement): { element: HTMLElement; on(): boolean; refresh(): void } {
  const plan = !bot || bot.kind === 'dca' ? ask().everyHours !== undefined : false;
  const input = h('input', { type: 'checkbox', checked: Boolean(bot?.park), 'aria-label': 'Geld arbeitet bis zum Kauf' });
  const box = h('div', { class: 'buy-cost-holder' });
  const line = h(
    'label',
    { class: 'switch' },
    h('span', { class: 'big' }, 'Geld arbeitet bis zum Kauf', h('span', { class: 'switch-sub' }, `${plan ? 'Was auf die nächsten Käufe wartet' : 'Das Geld der Order'}, liegt so lange in einem großen Vault und bringt Zinsen. Zum Kauf holt der Bot es heraus.`)),
    input,
    h('span', { class: 'slider' }),
  );
  const element = h('div', { class: 'park-form' }, line, extra ?? null, box);
  let asked = 0;
  let last = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  // (the gas coin itself goes into no vault)
  const possible = () => ask().token !== NATIVE;
  const refresh = () => {
    element.hidden = !possible();
    if (extra) extra.hidden = !input.checked;
    const question = ask();
    const key = JSON.stringify([input.checked, question]);
    if (key === last) return;
    last = key;
    const mine = ++asked;
    clearTimeout(timer);
    if (!input.checked || !possible() || !question.token || !amountSoFar(question.amount)) {
      box.replaceChildren(input.checked && possible() ? h('p', { class: 'small muted' }, 'Was es kostet und bringt, steht hier, sobald Token und Betrag gewählt sind.') : '');
      return;
    }
    const vault = bot && runner.state(bot.id).vault;
    if (vault) {
      box.replaceChildren(h('p', { class: 'small muted' }, glue(`Zurzeit liegen ${money(vault.valueUsd ?? vault.inUsd ?? 0)} in ${vault.name}. Ausschalten holt sie beim nächsten Durchlauf zurück.`)));
      return;
    }
    box.replaceChildren(h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was es kostet und bringt …'));
    timer = setTimeout(() => {
      const { chainId, token, amount, everyHours, most } = question;
      runner.parkPreview({ id, chainId, token, buyAmount: amount, everyHours, amount: everyHours === undefined ? amount : most }).then(
        (preview) => {
          if (mine === asked) box.replaceChildren(parkBox(preview, everyHours !== undefined));
        },
        (error: unknown) => {
          if (mine !== asked) return;
          last = '';
          box.replaceChildren(h('div', { class: 'buy-cost bad park-cost', role: 'status' }, h('strong', {}, 'Hier geht es gerade nicht'), h('p', { class: 'small' }, `${readable((error as Error).message)} Das Geld bliebe dann im Wallet.`)));
        },
      );
    }, PREVIEW_WAIT_MS);
  };
  input.addEventListener('change', refresh);
  return { element, on: () => input.checked && possible(), refresh };
}

/** On the bot's page: where its waiting money is and what it earned, or the offer to let it work. */
export function parkBlock(bot: DcaBot | OrderBot, state: BotState, hooks: ParkHooks): HTMLElement | null {
  const { vault } = state;
  if (bot.kind === 'order' && bot.type !== 'limit-buy' && !vault) return null;
  if (!vault && (state.done || !bot.enabled || payToken(bot) === NATIVE)) return null;
  const on: boolean = parks(bot as BotSettings);
  const symbol = tokenLabel(bot, payToken(bot));
  const earned = state.parkEarnedUsd ?? 0;
  const parts: Child[] = [];
  let text: string;
  if (vault) {
    const value = vault.valueUsd ?? vault.inUsd ?? 0;
    text = on ? 'Das Geld arbeitet bis zum Kauf: Zum Kauf holt der Bot, was er braucht, aus dem Vault.' : state.done || !bot.enabled ? 'Hier liegt noch Geld des Bots.' : 'Ausgeschaltet: Beim nächsten Durchlauf holt der Bot das Geld zurück ins Wallet.';
    parts.push(
      parkedBox(
        {
          name: vault.name,
          protocol: vault.protocol,
          chainId: bot.chainId,
          inUsd: vault.inUsd,
          valueUsd: value,
          apy: vault.apy ?? 0,
          earnedUsd: vault.inUsd !== undefined ? earned + value - vault.inUsd : earned,
          tvlUsd: hooks.runner.finderVault(vault.id)?.tvlUsd,
        },
        'plan-parked',
      ),
    );
    if (on && state.parkNote) parts.push(h('p', { class: 'small muted' }, glue(state.parkNote)));
  } else if (on) {
    text = `„Geld arbeitet bis zum Kauf“ ist an. ${state.parkNote ?? 'Beim nächsten Durchlauf legt der Bot das wartende Geld in einen Vault.'}${earned >= 0.005 ? ` Zinsen bisher ${money(earned)}.` : ''}`;
  } else {
    text = `${bot.kind === 'dca' ? `Das ${symbol} für die nächsten Käufe` : `Das ${symbol} der Order`} wartet ohne Zinsen im Wallet.${earned >= 0.005 ? ` Zinsen bisher ${money(earned)}.` : ''}`;
  }
  const off = () =>
    void hooks.runTrade('Geld zurück ins Wallet', async (progress) => {
      hooks.toast(await hooks.runner.setPark(bot.id, false, progress));
    });
  // back at once: what the transaction costs stands large in the question
  const askBack = (name: string) => {
    const box = h('div', { class: 'buy-cost-holder' }, h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was es kostet …'));
    const unknown = () => box.replaceChildren(h('p', { class: 'small' }, 'Es kostet das Gas einer Transaktion. Der Kurs dafür ist gerade nicht lesbar.'));
    hooks.runner.parkGasUsd(bot.chainId).then((both) => {
      if (both === undefined) return unknown();
      box.replaceChildren(h('div', { class: 'buy-cost good', role: 'status' }, h('div', { class: 'buy-cost-head' }, h('span', { class: 'buy-cost-number' }, gasText(both / 2)), h('strong', {}, 'kostet das Gas, sonst nichts'))));
    }, unknown);
    hooks.openDialog(
      'Zurück ins Wallet holen?',
      [h('p', {}, `Der Bot holt alles aus ${name} und schaltet „Geld arbeitet bis zum Kauf“ aus. ${bot.kind === 'dca' ? 'Der Sparplan' : 'Die Order'} läuft weiter und zahlt aus dem Wallet.`), box],
      'Zurückholen',
      () => {
        off();
        return true;
      },
    );
  };
  const button = vault
    ? h(
        'button',
        {
          type: 'button',
          class: 'secondary small-button park-off',
          onclick: () => askBack(vault.name),
        },
        'Zurück ins Wallet holen',
      )
    : on
      ? h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button park-off',
            onclick: () =>
              void hooks.runner.setPark(bot.id, false).then(
                (done) => hooks.toast(done),
                (error: unknown) => hooks.toast(readable((error as Error).message), true),
              ),
          },
          'Ausschalten',
        )
      : h('button', { type: 'button', class: 'secondary small-button park-on', onclick: () => parkDialog(bot, hooks) }, icon('sprout'), 'Arbeiten lassen …');
  return h('div', { class: `portfolio-cash-box park-block${on ? ' on' : ''}` }, h('p', { class: `small portfolio-cash${on || vault ? ' on' : ' muted'}` }, icon('sprout'), h('span', {}, glue(text))), ...parts, h('div', { class: 'actions' }, button));
}

/** The user's yes: what it does, costs and risks, then fingerprint or PIN where the bot acts on its own. */
function parkDialog(bot: DcaBot | OrderBot, hooks: ParkHooks): void {
  const plan = bot.kind === 'dca';
  const box = h('div', { class: 'buy-cost-holder' }, h('p', { class: 'small muted buy-cost-wait' }, 'Prüfe, was es kostet und bringt …'));
  const buyAmount = plan ? bot.amount : bot.buyAmount;
  hooks.runner.parkPreview({ id: bot.id, chainId: bot.chainId, token: payToken(bot), buyAmount, ...(plan ? { everyHours: bot.everyHours, amount: bot.parkMost } : { amount: buyAmount }) }).then(
    (preview) => box.replaceChildren(parkBox(preview, plan)),
    (error: unknown) => box.replaceChildren(h('div', { class: 'buy-cost bad park-cost', role: 'status' }, h('strong', {}, 'Hier geht es gerade nicht'), h('p', { class: 'small' }, `${readable((error as Error).message)} Eingeschaltet versucht der Bot es jeden Tag wieder.`))),
  );
  hooks.openDialog(
    'Geld arbeiten lassen?',
    [
      h('p', { class: 'small' }, `${plan ? 'Was auf die nächsten Käufe wartet' : 'Das Geld der Order'}, legt der Bot in einen großen Vault und holt es zum Kauf wieder heraus.`),
      box,
      h(
        'ul',
        { class: 'bots-lines small' },
        h('li', {}, 'Nur Vaults ab 5 Mio. $, mit 14 Tagen Verlauf, ohne Gebühr beim Ein- und Auszahlen.'),
        h('li', {}, 'Was andere Bots zum Zahlen brauchen, bleibt im Wallet. Neues Geld legt er erst weg, wenn es einen Tag da liegt.'),
        bot.mode === 'ask' ? h('li', {}, 'Der Bot fragt vorher, auch vor dem Einzahlen.') : bot.mode === 'test' ? h('li', {}, 'Im Testmodus legt er nichts weg.') : null,
      ),
    ],
    'Einschalten',
    () => {
      const apply = () =>
        void hooks.runner.setPark(bot.id, true).then(
          (done) => hooks.toast(done),
          (error: unknown) => hooks.toast(readable((error as Error).message), true),
        );
      if (bot.mode !== 'auto') apply();
      else void hooks.authenticate('Geld in einen Vault legen').then((ok) => ok && apply());
      return true;
    },
  );
}
