// Settings around the bot: the backup, approvals of the wallet, the daily summary, the watchdog and private sending;
// in the tab "Verlauf" the history as a table. The work itself is in backup.ts, approvals.ts, daily-report.ts,
// heartbeat.ts, src/private-rpc.ts and ledger.ts.
import { readable } from '../readable.ts';
import { formatUnits, getAddress, isAddress } from 'ethers';
import { chainInfo, chainLabel, explorerOf } from '../chains.ts';
import { DEXES } from '../dexes.ts';
import { knownTokens } from '../prices.ts';
import { PRIVATE_CHAINS } from '../private-rpc.ts';
import { type Approval, type ApprovalNotes, UNLIMITED_FROM, knownSpenders, revokeCall, scanApprovals } from './approvals.ts';
import {
  BACKUP_AT_KEY,
  type BackupContent,
  MIN_BACKUP_PASSWORD,
  backupName,
  backupSummary,
  collectBackup,
  openBackup,
  restoreBackup,
  sealBackup,
  summaryText,
} from './backup.ts';
import { REPORT_HOUR } from './daily-report.ts';
import type { AppPlatform } from './device.ts';
import { type Child, clear, dateTime, h, money, relative, shortAddress } from './dom.ts';
import type { Engine } from './engine.ts';
import { HEARTBEAT_MS, type Heartbeat } from './heartbeat.ts';
import { type Ledger, ledgerCsv } from './ledger.ts';
import { navRow, switchRow } from './rows.ts';
import { type AppSettings, knownChainIds } from './settings.ts';
import { sendAndWait } from './tx.ts';
import { type WalletHome, type WalletToken, formatAmount } from './wallet-home.ts';

/** A message for the first page after a restart of the app (a backup was brought back). */
export const RESTART_NOTE_KEY = 'hinweisNachStart';

export interface ToolsHooks {
  platform: AppPlatform;
  settings: AppSettings;
  ledger: Ledger;
  notes: ApprovalNotes;
  heartbeat: Heartbeat;
  openPage(url: string): void;
  wallet: WalletHome;
  engine(): Engine | undefined;
  solanaAddress(): string | undefined;
  web(): boolean;
  updateSettings(patch: Record<string, unknown>): void;
  /** Something of the app is under way that a backup must not cut off. */
  busy(): boolean;
  /** Stops the bot for good (the app starts again right after). */
  halt(): Promise<void>;
  /** Covers the app until it starts anew; returns the way out for a failure. */
  leaving(title: string, text: string): () => void;
  walletTokens(): readonly WalletToken[];
  /** Resolves once the wallet's balances are read (right after a start they are not), or could not be read. */
  balancesRead(): Promise<void>;
  /** Chains the wallet is on, with the tokens of its positions there. */
  walletChains(): Map<string, string[]>;
  /** Vaults the app deposited into: they were allowed to take the deposit. */
  vaults(chainId: string): string[];
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  closeDialog(): void;
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  authenticate(title: string): Promise<boolean>;
  errorText(error: unknown): string;
  fail(message: string): Error;
  changed(): void;
}

const passwordField = (label: string, value = '') => h('input', { type: 'password', autocomplete: 'off', 'aria-label': label, value });

export class ToolsView {
  private saving = false;

  constructor(private readonly hooks: ToolsHooks) {}

  /** Rows of the tab "Einstellungen". */
  rows(): HTMLElement[] {
    const { platform, settings, heartbeat } = this.hooks;
    const savedAt = Number(platform.storage.get(BACKUP_AT_KEY)) || undefined;
    const hour = settings.reportHour ?? REPORT_HOUR;
    const watch = settings.heartbeatUrl ? (heartbeat.problem ? `Wächter: letzter Anruf fehlgeschlagen (${heartbeat.problem})` : 'Wächter an') : 'Wächter aus';
    return [
      navRow('bell', 'Tagesbericht, Geldeingang, Wächter', `${hour < 0 ? 'Kein Tagesbericht' : `Tagesbericht um ${hour} Uhr`} · ${this.hooks.web() ? 'Wächter nur in der Android-App' : watch}`, 'Tagesbericht und Wächter einstellen', () => this.reportDialog()),
      navRow('shield', 'Freigaben', 'Welche Verträge Token aus der Wallet nehmen dürfen. Ansehen und entziehen.', 'Freigaben ansehen', () => this.approvalsDialog()),
      navRow(
        'lock',
        'Privat senden',
        settings.privateSend === false ? 'Aus: Tausche gehen überall über die öffentlichen RPCs' : `An: auf ${this.privateChains()} sehen Mitleser deine Tausche nicht vorher`,
        'Privat senden einstellen',
        () => this.privateDialog(),
      ),
      ...(platform.saveFile && platform.openFile
        ? [navRow('vault', 'Sicherung', savedAt ? `Zuletzt gesichert ${relative(savedAt)}` : 'Noch keine. Geht das Gerät verloren, sind Gewinn/Verlust, Bots und Verlauf weg.', 'Sicherung öffnen', () => this.backupDialog())]
        : []),
    ];
  }

  private privateChains(): string {
    return PRIVATE_CHAINS.map((id) => chainLabel(id)).join(' und ');
  }

  // ---------------------------------------------------------------- daily summary and watchdog

  private reportDialog(): void {
    const { settings } = this.hooks;
    const hour = h('select', { 'aria-label': 'Uhrzeit des Tagesberichts' }, h('option', { value: '-1' }, 'Aus'), ...Array.from({ length: 24 }, (_, i) => h('option', { value: String(i) }, `${i} Uhr`)));
    hour.value = String(settings.reportHour ?? REPORT_HOUR);
    const url = h('input', { type: 'url', value: settings.heartbeatUrl ?? '', placeholder: 'https://hc-ping.com/…', autocomplete: 'off', spellcheck: false, 'aria-label': 'Adresse des Wächters' });
    const message = h('p', { class: 'error', role: 'alert' });
    const arrivals = h('input', { type: 'checkbox', checked: settings.arrivals !== false, 'aria-label': 'Geldeingang melden' });
    const apply = () => this.hooks.updateSettings({ arrivals: arrivals.checked, reportHour: Number(hour.value), ...(this.hooks.web() ? {} : { heartbeatUrl: url.value }) });
    const test = h('button', { type: 'button', class: 'secondary' }, 'Speichern und Wächter testen');
    test.addEventListener('click', async () => {
      message.textContent = '';
      try {
        apply();
      } catch (error) {
        message.textContent = this.hooks.errorText(error);
        return;
      }
      if (!settings.heartbeatUrl) {
        message.textContent = 'Trage zuerst die Adresse des Wächters ein.';
        return;
      }
      const ok = await this.hooks.heartbeat.call(settings.heartbeatUrl);
      if (ok) this.hooks.toast('Der Wächter hat geantwortet.');
      else message.textContent = readable(`Der Wächter antwortet nicht: ${this.hooks.heartbeat.problem ?? 'unbekannt'}`);
    });
    this.hooks.openDialog(
      'Tagesbericht, Geldeingang, Wächter',
      [
        h('label', { class: 'field' }, h('span', {}, 'Tagesbericht'), hour),
        h('p', { class: 'small muted' }, 'Einmal am Tag eine Meldung (auch über Telegram, wenn eingerichtet): Ergebnis der letzten 24 Stunden, verdiente Gebühren und Rewards, was der Bot getan hat und was hängt. Nur bei eingeschaltetem Bot.'),
        ...(this.hooks.web()
          ? []
          : [
              h('label', { class: 'field' }, h('span', {}, 'Wächter (Adresse, optional)'), url),
              h(
                'p',
                { class: 'small muted' },
                `Steht die App (Handy aus, kein Netz, von Android beendet), kann sie dich nicht selbst warnen. Ein Dienst wie healthchecks.io kann es: Lege dort kostenlos einen „Check“ an (Period 30 Minuten, Grace 30 Minuten) und trage seine Adresse hier ein. Solange der Bot läuft, ruft die App sie höchstens alle ${HEARTBEAT_MS / 60_000} Minuten auf; bleiben die Anrufe aus, schreibt dir der Dienst. Das tut er auch, wenn du den Bot ausschaltest. Über deine Wallet erfährt er nichts.`,
              ),
              h('div', { class: 'actions' }, test),
            ]),
        switchRow('Geldeingang melden', arrivals, 'Kommt Geld auf einem deiner Konten an, sagt die App es dir (bei laufendem Bot auch im Hintergrund, alle 10 Minuten). Token ohne Kurs meldet sie nicht: Das sind meist Betrugsversuche.'),
        message,
      ],
      'Speichern',
      () => {
        try {
          apply();
          this.hooks.toast('Gespeichert.');
          return true;
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
      },
    );
  }

  private privateDialog(): void {
    const on = h('input', { type: 'checkbox', 'aria-label': 'Privat senden' });
    on.checked = this.hooks.settings.privateSend !== false;
    this.hooks.openDialog(
      'Privat senden',
      [
        switchRow('Privat senden', on, `Tausche auf ${this.privateChains()}`),
        h(
          'p',
          { class: 'small muted' },
          `Auf diesen Chains warten Transaktionen öffentlich sichtbar auf ihren Block. Andere können vor deinem Tausch kaufen und danach verkaufen, du bekommst dann den schlechteren Kurs (bis zum eingestellten Slippage). Mit dem Schalter gehen sie zuerst direkt an Block-Bauer (Ethereum: MEV Blocker, Flashbots; BNB Chain: PancakeSwap, 48 Club). Nimmt sie dort keiner oder kommt sie nicht schnell in einen Block, geht dieselbe Transaktion den öffentlichen Weg.`,
        ),
        h('p', { class: 'small muted' }, 'Eine eigene RPC-URL unter „Netzwerke“ hat Vorrang: Dann geht alles nur dorthin. Auf den anderen Chains der App gibt es dieses Problem kaum.'),
      ],
      'Speichern',
      () => {
        this.hooks.updateSettings({ privateSend: on.checked });
        this.hooks.toast('Gespeichert.');
        return true;
      },
    );
  }

  // ---------------------------------------------------------------- backup

  private backupDialog(): void {
    const first = passwordField('Passwort der Sicherung');
    const second = passwordField('Passwort wiederholen');
    const message = h('p', { class: 'error', role: 'alert' });
    const load = h('button', { type: 'button', class: 'secondary backup-load' }, 'Sicherung zurückholen …');
    load.addEventListener('click', () => void this.pickBackup());
    for (const field of [first, second]) field.addEventListener('input', () => (message.textContent = ''));
    this.hooks.openDialog(
      'Sicherung',
      [
        h('p', {}, 'Speichert Positionen mit Gewinn und Verlust, Einstellungen, Bots und Verlauf in einer Datei. Sie ist mit deinem Passwort verschlüsselt.'),
        h('p', { class: 'small warning' }, 'Der private Schlüssel ist nicht dabei. Ihn (oder die Seed-Phrase) brauchst du auf einem neuen Gerät zuerst, die Sicherung bringt danach den Rest zurück.'),
        h('label', { class: 'field' }, h('span', {}, `Passwort (mindestens ${MIN_BACKUP_PASSWORD} Zeichen)`), first),
        h('label', { class: 'field' }, h('span', {}, 'Passwort wiederholen'), second),
        h('p', { class: 'small muted' }, 'Ohne das Passwort lässt sich die Datei nicht mehr öffnen, von niemandem. Telegram-Token und Relay-Schlüssel stecken verschlüsselt mit darin.'),
        message,
        h('div', { class: 'actions' }, load),
      ],
      'Datei speichern',
      () => {
        message.textContent = '';
        if (first.value.length < MIN_BACKUP_PASSWORD) message.textContent = `Das Passwort braucht mindestens ${MIN_BACKUP_PASSWORD} Zeichen.`;
        else if (first.value !== second.value) message.textContent = 'Die beiden Passwörter sind nicht gleich.';
        else if (!this.saving) void this.saveBackup(first.value, message);
        return false;
      },
    );
  }

  private async saveBackup(password: string, message: HTMLElement): Promise<void> {
    const { platform, settings, ledger } = this.hooks;
    const engine = this.hooks.engine();
    if (!engine || !platform.saveFile) return;
    this.saving = true;
    message.textContent = 'Verschlüsselt …';
    try {
      const content = collectBackup(platform.storage, settings, { address: engine.address, solana: this.hooks.solanaAddress() }, ledger.keys(), platform.appVersion());
      const saved = await platform.saveFile(backupName(), 'application/json', await sealBackup(content, password));
      message.textContent = '';
      if (!saved) {
        this.hooks.toast('Keine Datei gespeichert.', true);
        return;
      }
      platform.storage.set(BACKUP_AT_KEY, String(Date.now()));
      this.hooks.closeDialog();
      this.hooks.toast(`Gesichert: ${summaryText(backupSummary(content))}.`);
    } catch (error) {
      message.textContent = this.hooks.errorText(error);
    } finally {
      this.saving = false;
    }
  }

  private async pickBackup(): Promise<void> {
    let text: string | undefined;
    try {
      text = await this.hooks.platform.openFile?.();
    } catch (error) {
      this.hooks.toast(this.hooks.errorText(error), true);
      return;
    }
    if (text === undefined) return;
    const file = text;
    const password = passwordField('Passwort der Sicherung');
    const message = h('p', { class: 'error', role: 'alert' });
    let opening = false;
    this.hooks.openDialog(
      'Sicherung öffnen',
      [h('label', { class: 'field' }, h('span', {}, 'Passwort der Sicherung'), password), message],
      'Öffnen',
      () => {
        if (opening) return false;
        opening = true;
        message.textContent = 'Entschlüsselt …';
        void openBackup(file, password.value)
          .then((content) => this.confirmRestore(content))
          .catch((error) => {
            message.textContent = this.hooks.errorText(error);
          })
          .finally(() => {
            opening = false;
          });
        return false;
      },
    );
  }

  private confirmRestore(content: BackupContent): void {
    const message = h('p', { class: 'error', role: 'alert' });
    let restoring = false;
    this.hooks.openDialog(
      'Sicherung zurückholen?',
      [
        h('p', {}, `Vom ${dateTime(content.createdAt)} (Version ${content.appVersion}): ${summaryText(backupSummary(content))}.`),
        h('p', { class: 'small warning' }, 'Alles, was die App seitdem aufgezeichnet hat, wird durch den Stand der Sicherung ersetzt. Dein Geld und deine Positionen auf der Chain ändern sich nicht.'),
        h('p', { class: 'small muted' }, 'Danach startet die App neu, mit ausgeschaltetem Bot und angehaltenen Bots. Sieh alles durch und schalte sie dann wieder ein. Lass dieselben Positionen nicht auf zwei Geräten automatisch laufen.'),
        message,
      ],
      'Zurückholen',
      () => {
        if (restoring) return false;
        restoring = true;
        void this.restore(content)
          .catch((error) => {
            const text = this.hooks.errorText(error);
            // (once it has begun, this window is gone)
            if (message.isConnected) message.textContent = text;
            else this.hooks.toast(text, true);
          })
          .finally(() => {
            restoring = false;
          });
        return false;
      },
    );
  }

  private async restore(content: BackupContent): Promise<void> {
    const { platform } = this.hooks;
    const engine = this.hooks.engine();
    if (!engine) return;
    if (content.address.toLowerCase() !== engine.address.toLowerCase()) {
      throw this.hooks.fail(`Diese Sicherung gehört zu einer anderen Wallet (${shortAddress(content.address)}). Trage zuerst deren Schlüssel in die App ein.`);
    }
    if (this.hooks.busy()) throw this.hooks.fail('Gerade läuft noch etwas (Rebalance, Tausch oder Compound). Warte, bis es fertig ist.');
    if (!(await this.hooks.authenticate('Sicherung zurückholen'))) throw this.hooks.fail('Nicht bestätigt, nichts geändert.');
    const done = this.hooks.leaving('Sicherung wird zurückgeholt …', 'Lass die App offen, bis sie neu startet.');
    try {
      await this.hooks.halt();
      restoreBackup(platform.storage, content, engine.address, this.hooks.solanaAddress());
      platform.storage.set(RESTART_NOTE_KEY, `Sicherung vom ${dateTime(content.createdAt)} zurückgeholt. Der Bot und die Bots sind aus: Sieh alles durch und schalte sie dann wieder ein.`);
      platform.storage.set(BACKUP_AT_KEY, String(content.createdAt));
      // whatever still runs in this page writes its old state no more
      platform.storage.set = () => undefined;
      platform.storage.remove = () => undefined;
      platform.restart();
    } catch (error) {
      done();
      throw error;
    }
  }

  // ---------------------------------------------------------------- approvals

  private approvalsDialog(): void {
    const list = h('div', { class: 'approvals', role: 'status' });
    const extra = h('input', { type: 'text', placeholder: '0x… (optional)', autocomplete: 'off', spellcheck: false, 'aria-label': 'Weiterer Vertrag' });
    let closed = false;
    let scanning = false;
    const scan = async () => {
      if (scanning || closed) return;
      const own = extra.value.trim();
      if (own && !isAddress(own)) {
        this.hooks.toast('Das ist keine gültige Adresse.', true);
        return;
      }
      scanning = true;
      try {
        await this.scan(list, own ? [own] : [], () => closed);
      } finally {
        scanning = false;
      }
    };
    this.hooks.openDialog(
      'Freigaben',
      [
        h('p', { class: 'small muted' }, 'Eine Freigabe erlaubt einem Vertrag, einen Token aus deiner Wallet zu nehmen, ohne dich noch einmal zu fragen. Die App selbst gibt immer nur den Betrag frei, den sie gerade braucht. Webseiten verlangen oft „unbegrenzt“. Was du nicht mehr brauchst, kannst du hier entziehen (kostet etwas Gas).'),
        list,
        h('label', { class: 'field' }, h('span', {}, 'Auch bei diesem Vertrag nachsehen'), extra),
        h('p', { class: 'small muted' }, 'Geprüft werden die Token deiner Wallet und deiner Positionen bei allen Verträgen, die die App kennt, und bei denen, die du im Browser der App freigegeben hast (seit Version 1.64.0). Eine Freigabe an einen anderen Vertrag aus einer anderen Wallet-App sieht sie nur, wenn du ihn oben einträgst.'),
      ],
      'Neu suchen',
      () => {
        void scan();
        return false;
      },
      () => {
        closed = true;
      },
      'Schließen',
    );
    void scan();
  }

  private async scan(list: HTMLElement, extra: string[], closed: () => boolean): Promise<void> {
    const engine = this.hooks.engine();
    if (!engine) return;
    clear(list);
    const state = h('p', { class: 'small muted approvals-state' }, 'Sucht …');
    list.appendChild(state);
    // which tokens to ask about, and what a contract could take of them
    await this.hooks.balancesRead();
    if (closed()) return;
    const notes = this.hooks.notes.list();
    const chains = this.hooks.walletChains();
    for (const note of notes) if (!chains.has(note.chainId)) chains.set(note.chainId, []);
    const ids = [...chains.keys()].filter((id) => knownChainIds(this.hooks.settings).includes(id));
    let found = 0;
    const missed: string[] = [];
    for (const [index, chainId] of ids.entries()) {
      if (closed()) return;
      state.textContent = `Sucht auf ${chainLabel(chainId)} (${index + 1} von ${ids.length}) …`;
      const tokens = [...new Set([...(chains.get(chainId) ?? []), ...this.held(chainId).map((token) => token.address!), ...knownTokens(chainId)])];
      try {
        const result = await scanApprovals(this.hooks.wallet.provider(chainId), { chainId, owner: engine.address, tokens, notes, extra: [...extra, ...this.hooks.vaults(chainId)] });
        if (closed()) return;
        found += result.list.length;
        if (result.list.length) list.insertBefore(await this.chainApprovals(chainId, result.list), state);
        if (result.failed > 0) missed.push(chainLabel(chainId));
      } catch {
        missed.push(chainLabel(chainId));
      }
    }
    state.textContent = [
      found ? '' : missed.length === ids.length && ids.length ? '' : `Keine offenen Freigaben gefunden (${ids.length - missed.length} ${ids.length - missed.length === 1 ? 'Chain' : 'Chains'} geprüft).`,
      missed.length ? `Nicht vollständig geprüft: ${missed.join(', ')}. Bitte später noch einmal.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  private held(chainId: string): WalletToken[] {
    return this.hooks.walletTokens().filter((token) => token.chainId === chainId && token.address);
  }

  private async chainApprovals(chainId: string, approvals: Approval[]): Promise<HTMLElement> {
    const names = knownSpenders(chainId);
    const vaults = new Set(this.hooks.vaults(chainId).map((address) => address.toLowerCase()));
    const rows = await Promise.all(
      approvals.map(async (entry) => {
        const holding = this.held(chainId).find((token) => token.address!.toLowerCase() === entry.token.toLowerCase());
        const meta = entry.kind === 'positions' ? undefined : (holding ?? (await this.hooks.wallet.token(chainId, entry.token).catch(() => undefined)));
        const dex = entry.kind === 'positions' ? Object.values(DEXES).find((each) => each.chains[chainId]?.positionManager?.toLowerCase() === entry.token.toLowerCase()) : undefined;
        const what = entry.kind === 'positions' ? `Alle Positionen${dex ? ` bei ${dex.name}` : ''}` : (meta?.symbol ?? shortAddress(entry.token));
        const unlimited = entry.kind === 'positions' || (entry.amount ?? 0n) >= UNLIMITED_FROM;
        // what the contract could take right now
        const reach = holding && entry.amount !== undefined && holding.usd !== undefined && holding.amount > 0n
          ? holding.usd * (entry.amount >= holding.amount ? 1 : Number(formatUnits(entry.amount, holding.decimals)) / Number(formatUnits(holding.amount, holding.decimals)))
          : 0;
        const name = names.get(getAddress(entry.spender)) ?? (vaults.has(entry.spender.toLowerCase()) ? 'Vault' : undefined);
        const explorer = explorerOf(chainId);
        const button = h('button', { type: 'button', class: 'small-button', 'aria-label': `Freigabe ${what} für ${name ?? entry.spender} entziehen` }, 'Entziehen');
        const row = h(
          'li',
          { class: unlimited && !name ? 'risky' : '' },
          h(
            'span',
            { class: 'approval-main' },
            h('strong', {}, entry.kind === 'positions' ? what : `${unlimited ? 'Unbegrenzt' : formatAmount(entry.amount!, meta?.decimals ?? 18)} ${what}`),
            h('span', { class: 'small' }, `für ${name ?? 'unbekannten Vertrag'}${entry.kind === 'permit2' ? ' (über Permit2)' : ''}`),
            h(
              'span',
              { class: 'small muted' },
              h('button', { type: 'button', class: 'link', onclick: () => explorer && this.hooks.openPage(`${explorer}/address/${entry.spender}`) }, shortAddress(entry.spender)),
              reach >= 0.01 ? ` · könnte jetzt ${money(reach)} nehmen` : '',
              entry.expires && entry.expires < 4e9 ? ` · bis ${dateTime(entry.expires * 1000)}` : '',
            ),
          ),
          button,
        );
        button.addEventListener('click', () => {
          button.disabled = true;
          void this.revoke(entry, what).then((ok) => {
            if (ok) row.remove();
            else button.disabled = false;
          });
        });
        return row;
      }),
    );
    return h('section', { class: 'approval-chain', 'data-key': chainId }, h('h3', {}, chainLabel(chainId)), h('ul', {}, ...rows));
  }

  private async revoke(entry: Approval, what: string): Promise<boolean> {
    let done = false;
    await this.hooks.runTrade(`Freigabe ${what} entziehen`, async (progress) => {
      const engine = this.hooks.engine();
      if (!engine) throw this.hooks.fail('Keine Wallet in der App.');
      const { chainId } = entry;
      // the bot approves right before it swaps or deposits: taking that away in between would only stop it
      if (engine.chainBusy(chainId)) throw this.hooks.fail(`Auf ${chainLabel(chainId)} arbeitet gerade der Bot. Bitte gleich noch einmal.`);
      progress(`Entzieht die Freigabe auf ${chainLabel(chainId)} …`);
      const receipt = await engine.sendLock(chainId).run(() => sendAndWait(this.hooks.wallet, chainId, revokeCall(entry), (message) => this.hooks.fail(message)));
      this.hooks.ledger.track({ chainId, hash: receipt.hash, kind: 'Freigabe entzogen', title: `${what} auf ${chainInfo(chainId)?.name ?? chainId}` });
      done = true;
      this.hooks.toast(`Freigabe für ${what} entzogen.`);
    });
    return done;
  }

  // ---------------------------------------------------------------- the history as a table

  /** The year the user chose for the table ('': everything). */
  private tableYear?: string;

  /** Card of the tab "Verlauf". */
  tableCard(): HTMLElement | null {
    if (!this.hooks.platform.saveFile) return null;
    const { ledger } = this.hooks;
    const months = ledger.months();
    const years = [...new Set(months.map((month) => month.slice(0, 4)))].reverse();
    const span = h('select', { 'aria-label': 'Zeitraum der Tabelle' }, h('option', { value: '' }, 'Alles'), ...years.map((year) => h('option', { value: year }, year)));
    // the page is drawn anew while it is open (a new line in the log): the choice stays
    const chosen = this.tableYear !== undefined && ['', ...years].includes(this.tableYear) ? this.tableYear : years[0];
    if (chosen !== undefined) span.value = chosen;
    span.addEventListener('change', () => {
      this.tableYear = span.value;
    });
    const save = h('button', { type: 'button', class: 'secondary', disabled: !months.length }, 'Als Tabelle speichern');
    save.addEventListener('click', () => {
      const year = Number(span.value);
      const [from, to] = span.value ? [new Date(year, 0, 1).getTime(), new Date(year + 1, 0, 1).getTime() - 1] : [0, Number.MAX_SAFE_INTEGER];
      const entries = ledger.entries(from, span.value ? to : Date.now());
      void this.hooks.platform
        .saveFile!(`Conan-Money-Verlauf-${span.value || 'alles'}.csv`, 'text/csv', ledgerCsv(entries))
        .then((saved) => this.hooks.toast(saved ? `Gespeichert: ${entries.length} Transaktionen.` : 'Keine Datei gespeichert.', !saved))
        .catch((error) => this.hooks.toast(this.hooks.errorText(error), true));
    });
    return h(
      'section',
      { class: 'card ledger-card' },
      h('h2', {}, 'Alle Transaktionen als Tabelle'),
      h(
        'p',
        { class: 'small muted' },
        months.length
          ? 'Jede Transaktion der App mit Token, Menge, Dollar-Kurs und Netzwerkgebühr, für Excel, LibreOffice oder ein Steuerprogramm. Aufgezeichnet wird seit Version 1.64.0; Trades auf Hyperliquid stehen nicht darin.'
          : 'Ab jetzt zeichnet die App jede ihrer Transaktionen mit Mengen und Kursen auf. Sobald die erste da ist, kannst du die Tabelle hier speichern.',
      ),
      h('div', { class: 'actions' }, h('label', { class: 'field inline' }, h('span', {}, 'Zeitraum'), span), save),
    );
  }
}
