// "NFTs" of an account: a wall of pictures over all chains, the page of one with its data, and the way to send it.
// Positions stand apart and cannot be sent from here, gifts that lure to a page stand folded away at the end.
import { SOLANA_RELAY_ID, chainLabel, explorerOf } from '../chains.ts';
import { type Nft, type NftData, isLock, isPosition, looksLikeBait, nftKey, nftSource, nftTitle } from '../nfts.ts';
import type { Purse } from './accounts-ui.ts';
import { type Child, clock, h, shortAddress } from './dom.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, inlineLogo } from './logos.ts';
import type { NftBook } from './nft-book.ts';
import type { SolanaWallet } from './solana-wallet.ts';

/** Path of the page's service for pictures: Pictures.java on Android, the service worker of the web app (sw.js). */
let picturePath = '/bild';

export function setPictureService(path: string): void {
  picturePath = path;
}

export interface NftHooks {
  book: NftBook;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  toast(text: string, error?: boolean): void;
  copyText(text: string): void;
  /** A page of someone else: in the app's browser. */
  openPage(url: string): void;
  /** The tab "Positionen". */
  openPositions(): void;
  send(purse: Purse, nft: Nft, title: string): void;
  sendSolana(nft: Nft, title: string): void;
  /** The Solana wallet of the bot's account; `readable`: its NFTs can be asked for here (not in a browser). */
  solana(): { wallet: SolanaWallet; readable: boolean } | undefined;
  /** Chains an NFT can be added on by hand. */
  chains(): string[];
  errorText(error: unknown): string;
}

/** Tiles drawn at once; more on a tap. */
const TILES = 60;
/** Data of so many are read at the same time. */
const LOOKS = 4;

type Group = 'nfts' | 'positions' | 'bait';

export class NftView {
  private purse?: Purse;
  private wall?: HTMLElement;
  /** Tiles live on while the wall is drawn anew: their pictures do not blink. */
  private tiles = new Map<string, HTMLElement>();
  private readonly shown: Record<Group, number> = { nfts: TILES, positions: TILES, bait: TILES };
  private readonly unfolded = new Set<Group>();
  private filter = '';
  private seen?: IntersectionObserver;
  private readonly waiting: { nft: Nft; done: () => void }[] = [];
  private looking = 0;

  constructor(private readonly hooks: NftHooks) {}

  /** How many are known now (for the line under the tokens). */
  count(purse: Purse): number | undefined {
    const { book } = this.hooks;
    const solana = purse.account.bot ? this.hooks.solana() : undefined;
    const lists = [book.of(purse.account.address), ...(solana ? [book.of(solana.wallet.address)] : [])];
    if (lists.every((list) => list.at === undefined)) return undefined;
    return lists.flatMap((list) => list.items).filter((nft) => groupOf(nft) === 'nfts').length;
  }

  open(purse: Purse): void {
    if (this.purse?.account.address !== purse.account.address) {
      this.tiles.clear();
      this.filter = '';
      this.shown.nfts = this.shown.positions = this.shown.bait = TILES;
      this.unfolded.clear();
    }
    this.purse = purse;
    const wall = h('div', { class: 'nft-wall' });
    this.wall = wall;
    this.seen?.disconnect();
    this.seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          this.seen?.unobserve(entry.target);
          (entry.target as HTMLElement & { look?: () => void }).look?.();
        }
      },
      { rootMargin: '300px' },
    );
    this.draw();
    this.hooks.openDialog(
      purse.account.bot ? 'NFTs' : `NFTs von ${purse.account.name}`,
      [wall],
      'NFT eintragen',
      () => {
        this.addDialog(purse);
        return false;
      },
      () => {
        if (this.wall === wall) this.wall = undefined;
      },
      'Schließen',
    );
    this.read(false);
  }

  private read(force: boolean): void {
    const { purse } = this;
    if (!purse) return;
    const solana = purse.account.bot ? this.hooks.solana() : undefined;
    // (its list comes with one question, the chains take their time)
    if (solana?.readable) void this.hooks.book.readSolana(solana.wallet, force);
    void this.hooks.book.read(purse.wallet, purse.account.address, force);
  }

  /** The book has something new. */
  refresh(): void {
    if (this.wall) this.draw();
  }

  private draw(): void {
    const { purse, wall } = this;
    if (!purse || !wall) return;
    const { book } = this.hooks;
    const own = book.of(purse.account.address);
    const solana = purse.account.bot ? this.hooks.solana() : undefined;
    const theirs = solana ? book.of(solana.wallet.address) : undefined;
    const all = [...own.items, ...(theirs?.items ?? [])];
    const groups: Record<Group, Nft[]> = { nfts: [], positions: [], bait: [] };
    for (const nft of all) groups[groupOf(nft, book.known(nft))].push(nft);
    const words = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (nft: Nft) => words.every((word) => [nftTitle(nft, book.known(nft)), nft.collection, nft.symbol, chainLabel(nft.chainId)].some((text) => text?.toLowerCase().includes(word)));
    const main = groups.nfts.filter(fits);
    const chain = book.readingOf(purse.account.address);
    const busy = chain !== undefined || (solana !== undefined && book.readingOf(solana.wallet.address) !== undefined);
    const silent = [...own.silent, ...(theirs?.silent ?? [])];
    const search =
      groups.nfts.length > 12
        ? (wall.querySelector<HTMLInputElement>('.nft-search') ??
          h('input', {
            type: 'search',
            class: 'nft-search',
            placeholder: 'Name, Sammlung oder Chain',
            'aria-label': 'NFTs durchsuchen',
            value: this.filter,
            oninput: (event: Event) => {
              this.filter = (event.target as HTMLInputElement).value;
              this.shown.nfts = TILES;
              this.draw();
            },
          }))
        : null;
    const focused = search !== null && document.activeElement === search;
    const next = h(
      'div',
      {},
      h(
        'div',
        { class: 'nft-state' },
        h('span', { class: 'small muted', role: 'status' }, chain ? `Suche auf ${chain} …` : busy ? 'Suche …' : own.at ? `Stand ${clock(own.at)}` : ''),
        busy ? null : h('button', { type: 'button', class: 'link small', onclick: () => this.read(true) }, 'Neu suchen'),
      ),
      own.busy ? h('p', { class: 'small warning' }, 'Der Explorer nimmt gerade keine weiteren Fragen an. Was schon bekannt ist, siehst du hier; versuche es in ein paar Minuten noch einmal.') : null,
      !busy && silent.length && !own.busy ? h('p', { class: 'small warning' }, `Gerade nicht vollständig: ${[...new Set(silent)].map(chainLabel).join(', ')}.`) : null,
      search,
      !all.length && !busy ? h('p', { class: 'muted nft-none' }, 'Hier liegen keine NFTs, soweit der Explorer es weiß.') : null,
      this.grid(main, 'nfts'),
      words.length && !main.length ? h('p', { class: 'small muted' }, 'Kein NFT mit diesem Namen.') : null,
      this.folded('positions', `Liquiditätspositionen (${groups.positions.length})`, 'Darin liegt Geld. Du verwaltest sie im Reiter Positionen, hier lassen sie sich nicht senden.', groups.positions),
      this.folded(
        'bait',
        `Verdächtig (${groups.bait.length})`,
        'Ungefragt geschickt, meist um dich auf eine Webseite zu locken. Einfach liegen lassen: Öffne keine Adresse, die im Namen oder im Bild steht, und sende sie nicht weg.',
        groups.bait,
      ),
      solana && !solana.readable
        ? h(
            'p',
            { class: 'small muted' },
            'Die NFTs auf Solana kann die Web-App nicht lesen (der Knoten weist Browser ab). ',
            h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openPage(`https://solscan.io/account/${solana.wallet.address}#portfolio`) }, 'Auf Solscan ansehen'),
          )
        : null,
      theirs?.more ? h('p', { class: 'small muted' }, 'Von Solana stehen hier die ersten 1.000, alle weiteren zeigt Solscan.') : null,
      own.unknown.length ? h('p', { class: 'small muted' }, `Nicht durchsucht, weil der Explorer sie nicht kennt: ${own.unknown.map(chainLabel).join(', ')}. Ein NFT dort kannst du eintragen.`) : null,
      h('p', { class: 'small muted' }, 'Welche NFTs zu dir kamen, sagt der Explorer Routescan; er erfährt dafür deine Adresse. Die Bilder kommen von IPFS und Arweave.'),
    );
    wall.replaceChildren(...next.childNodes);
    if (focused) search.focus();
  }

  private folded(group: Group, title: string, text: string, nfts: Nft[]): HTMLElement | null {
    if (!nfts.length) return null;
    const box = h('details', { class: `nft-group ${group}` }, h('summary', {}, title), h('p', { class: 'small muted' }, text), this.unfolded.has(group) ? this.grid(nfts, group) : null);
    box.open = this.unfolded.has(group);
    box.addEventListener('toggle', () => {
      if (box.open === this.unfolded.has(group)) return;
      if (box.open) this.unfolded.add(group);
      else this.unfolded.delete(group);
      this.draw();
    });
    return box;
  }

  private grid(nfts: Nft[], group: Group): HTMLElement | null {
    if (!nfts.length) return null;
    const more = nfts.length - this.shown[group];
    return h(
      'div',
      {},
      h('div', { class: 'nft-grid' }, ...nfts.slice(0, this.shown[group]).map((nft) => this.tile(nft, group))),
      more > 0
        ? h(
            'button',
            {
              type: 'button',
              class: 'secondary wide',
              onclick: () => {
                this.shown[group] += TILES;
                this.draw();
              },
            },
            `Weitere anzeigen (${more})`,
          )
        : null,
    );
  }

  private tile(nft: Nft, group: Group): HTMLElement {
    const key = `${group} ${nft.amount ?? ''} ${nftKey(nft)}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const picture = h('div', { class: 'nft-picture loading' });
    const title = h('strong', { class: 'nft-title' }, nftTitle(nft, this.hooks.book.known(nft)));
    const tile = h(
      'button',
      { type: 'button', class: 'nft-tile', onclick: () => this.page(nft) },
      picture,
      nft.amount && nft.amount !== '1' ? h('span', { class: 'nft-count' }, `${nft.amount}×`) : null,
      title,
      h('span', { class: 'small muted nft-place' }, inlineLogo(chainLogoUrl(nft.chainId)), h('span', {}, nft.collection ?? chainLabel(nft.chainId))),
    ) as HTMLElement & { look?: () => void };
    this.tiles.set(key, tile);
    const fill = () => {
      const data = this.hooks.book.known(nft);
      title.textContent = nftTitle(nft, data);
      this.paint(picture, data);
    };
    if (group === 'bait') {
      // (what it shows is part of the trap: nothing of it is fetched for the wall)
      picture.classList.remove('loading');
      picture.replaceChildren(icon('shield'));
    } else if (this.hooks.book.known(nft)) fill();
    else {
      tile.look = () => this.look(nft, fill);
      this.seen?.observe(tile);
    }
    return tile;
  }

  /** Reads the data of one, a few at a time; `done` follows also when nothing came. */
  private look(nft: Nft, done: () => void): void {
    this.waiting.push({ nft, done });
    this.work();
  }

  private work(): void {
    while (this.looking < LOOKS && this.waiting.length) {
      const { nft, done } = this.waiting.shift()!;
      this.looking++;
      void this.hooks.book
        .look(nft, this.purse?.wallet)
        .catch(() => undefined)
        .then(() => {
          this.looking--;
          done();
          this.work();
        });
    }
  }

  /** The picture, or in words why there is none. */
  private paint(box: HTMLElement, data: NftData | undefined, whole = false): void {
    box.classList.remove('loading');
    const none = (text: string) => box.replaceChildren(icon('layers'), h('span', { class: 'small' }, text));
    if (!data) return none('Gerade nicht lesbar');
    const source = nftSource(data.image);
    if (!source) return none(data.elsewhere ? 'Bild auf fremder Seite' : 'Ohne Bild');
    if (source.kind === 'foreign') return none('Bild auf fremder Seite');
    if (source.kind === 'data' && !/^image\//.test(source.type)) return none('Ohne Bild');
    const image = h('img', { alt: '', src: source.kind === 'data' ? source.url : `${picturePath}?src=${encodeURIComponent(source.url)}` });
    image.decoding = 'async';
    if (!whole) image.loading = 'lazy';
    image.addEventListener('error', () => none('Bild nicht ladbar'));
    box.replaceChildren(image);
  }

  /** One NFT: large, with what it says about itself. */
  private page(nft: Nft): void {
    const { purse } = this;
    if (!purse) return;
    const { book } = this.hooks;
    const picture = h('div', { class: 'nft-picture whole loading' });
    const facts = h('div', { class: 'nft-facts' });
    const group = groupOf(nft, book.known(nft));
    const title = () => nftTitle(nft, book.known(nft));
    const draw = () => {
      const data = book.known(nft);
      const foreign = nftSource(data?.image ?? nft.image);
      this.paint(picture, data);
      facts.replaceChildren(
        ...[
          data?.description ? h('p', { class: 'small nft-text' }, data.description) : null,
          data?.traits.length ? h('dl', { class: 'nft-traits' }, ...data.traits.map((trait) => h('div', {}, h('dt', {}, trait.type || 'Merkmal'), h('dd', {}, trait.value)))) : null,
          foreign?.kind === 'foreign' && group !== 'bait'
            ? h(
                'p',
                { class: 'small muted' },
                `Das Bild liegt bei ${foreign.host}. Die App lädt es nicht von selbst: Die Seite sähe, dass du es besitzt. `,
                h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openPage(foreign.url) }, 'Im Browser ansehen'),
              )
            : null,
          !foreign && data?.elsewhere && group !== 'bait'
            ? h('p', { class: 'small muted' }, `Bild und Angaben liegen bei ${data.elsewhere}. Die App fragt dort nicht nach: Die Seite sähe, dass du es besitzt. Der Explorer zeigt sie meist.`)
            : null,
        ].filter((part) => part !== null),
      );
    };
    if (group === 'bait') {
      picture.classList.remove('loading');
      picture.replaceChildren(icon('shield'), h('span', { class: 'small' }, 'Bild nicht geladen'));
    } else if (book.known(nft)) draw();
    else this.look(nft, draw);
    const explorer = explorerOf(nft.chainId);
    const link = !explorer ? undefined : nft.chainId === SOLANA_RELAY_ID ? `${explorer}/token/${nft.contract}` : `${explorer}/nft/${nft.contract}/${nft.id}`;
    const warning = (text: string) => h('p', { class: 'alert warn small' }, icon('shield'), h('span', {}, text));
    const sends = group !== 'positions' && !nft.frozen;
    this.hooks.openDialog(
      title(),
      [
        h('button', { type: 'button', class: 'link small nft-back', onclick: () => this.open(purse) }, '‹ Alle NFTs'),
        picture,
        h('p', { class: 'small muted nft-place' }, inlineLogo(chainLogoUrl(nft.chainId)), h('span', {}, [nft.collection, chainLabel(nft.chainId), nft.amount && nft.amount !== '1' ? `${nft.amount} Stück` : ''].filter(Boolean).join(' · '))),
        group === 'positions' ? warning('Das ist eine Liquiditätsposition: In ihr liegt Geld. Senden geht hier deshalb nicht. Im Reiter Positionen kannst du sie verwalten, auflösen und umziehen.') : null,
        group === 'bait' ? warning('Dieses NFT sieht nach Betrug aus. Öffne keine Webseite, die darin steht, und unterschreibe dort nichts. Liegen lassen schadet nicht.') : null,
        isLock(nft) ? warning('In diesem NFT stecken gesperrte Token. Wer es bekommt, bekommt auch sie.') : null,
        nft.frozen ? h('p', { class: 'small warning' }, 'Gesperrt (von seiner Sammlung oder weil es gestaked ist): Es lässt sich gerade nicht senden.') : null,
        facts,
        h(
          'div',
          { class: 'row nft-links' },
          h(
            'button',
            {
              type: 'button',
              class: 'address-pill',
              'aria-label': nft.chainId === SOLANA_RELAY_ID ? 'Adresse des NFTs kopieren' : 'Vertrag kopieren',
              onclick: () => {
                this.hooks.copyText(nft.contract);
                this.hooks.toast('Kopiert.');
              },
            },
            shortAddress(nft.contract),
            icon('copy'),
          ),
          nft.id ? h('span', { class: 'small muted break' }, `Nummer ${nft.id.length > 14 ? `${nft.id.slice(0, 8)}…${nft.id.slice(-4)}` : nft.id}`) : null,
          link ? h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.hooks.openPage(link) }, icon('external'), 'Explorer') : null,
        ),
      ],
      sends ? 'Senden' : group === 'positions' ? 'Zu den Positionen' : 'Alle NFTs',
      () => {
        if (group === 'positions') {
          this.hooks.openPositions();
          return true;
        }
        if (!sends) this.open(purse);
        else if (nft.chainId === SOLANA_RELAY_ID) this.hooks.sendSolana(nft, title());
        else this.hooks.send(purse, nft, title());
        return false;
      },
      undefined,
      'Schließen',
    );
  }

  /** One the explorer does not know, by its contract and number. */
  private addDialog(purse: Purse): void {
    const chain = h('select', { 'aria-label': 'Chain des NFTs' }, ...this.hooks.chains().map((id) => h('option', { value: id }, chainLabel(id))));
    const contract = h('input', { type: 'text', placeholder: '0x…', 'aria-label': 'Vertrag des NFTs', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const id = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'Zum Beispiel 1234', 'aria-label': 'Nummer des NFTs', autocomplete: 'off' });
    const message = h('p', { class: 'error small', role: 'alert' });
    let busy = false;
    this.hooks.openDialog(
      'NFT eintragen',
      [
        h('button', { type: 'button', class: 'link small nft-back', onclick: () => this.open(purse) }, '‹ Alle NFTs'),
        h('p', { class: 'small muted' }, 'Fehlt eins, das dir gehört? Vertrag und Nummer stehen beim Marktplatz oder im Explorer.'),
        h('label', { class: 'field' }, h('span', {}, 'Chain'), chain),
        h('label', { class: 'field' }, h('span', {}, 'Vertrag'), contract),
        h('label', { class: 'field' }, h('span', {}, 'Nummer (Token-ID)'), id),
        message,
      ],
      'Eintragen',
      () => {
        if (busy) return false;
        busy = true;
        message.textContent = 'Prüfe …';
        this.hooks.book
          .add(purse.wallet, purse.account.address, chain.value, contract.value, id.value)
          .then((nft) => {
            // (gone back meanwhile: it stands in the list)
            if (message.isConnected) this.page(nft);
          })
          .catch((error) => {
            message.textContent = this.hooks.errorText(error);
          })
          .finally(() => {
            busy = false;
          });
        return false;
      },
    );
  }
}

/** Where it stands: by what the list says and, once they were read, by its own name and text. */
export function groupOf(nft: Nft, data?: NftData): Group {
  if (isPosition(nft)) return 'positions';
  return looksLikeBait(data?.name ? { ...nft, name: data.name } : nft, data?.description ?? nft.description) ? 'bait' : 'nfts';
}
