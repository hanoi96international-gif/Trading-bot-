// The market cycle on the learning trader's card: the phase of now with what followed it before, the map of all
// phases it knows, and what it learnt from its losses (cause, remedy, and whether that held on many coins).
import type { CycleState, LearnerState } from '../trading/learner.ts';
import { type Knowledge, type Lesson, type MistakeKind, PRIOR_WEEKS, REMEDIES } from '../trading/cycle.ts';
import { signedPercent } from './bot-runner.ts';
import { type Child, h, num } from './dom.ts';
import { icon } from './icons.ts';
import { signed } from '../signed.ts';

const SWING_NAMES = ['ruhig', 'lebhaft', 'wild'] as const;

export const MISTAKE_NAMES: Readonly<Record<MistakeKind, { name: string; text: string }>> = {
  falsestart: { name: 'Fehlstart', text: 'Der Aufwärtstrend brach nach höchstens zwei Wochen wieder ab.' },
  crash: { name: 'Kurssturz', text: 'An einem Tag fiel der Kurs um 12 % oder mehr.' },
  gaveback: { name: 'Gewinn abgegeben', text: 'Der Trade lag 15 % oder mehr im Plus und endete im Minus.' },
  market: { name: 'Bitcoin gekippt', text: 'Bitcoins Zyklus drehte, bevor der Trade ins Plus kam.' },
  faded: { name: 'Trend versandet', text: 'Der Trend lief langsam aus. Das gehört zu jeder Trendregel dazu.' },
};

function dots(count: number, label: string): HTMLElement {
  return h('span', { class: 'cycle-dots', role: 'img', 'aria-label': `${label}: ${count} von 3 Schnitten` }, ...[0, 1, 2].map((i) => h('span', { class: `cycle-dot${i < count ? ' on' : ''}` })));
}

const direction = (count: number) => (count >= 3 ? 'aufwärts' : count === 2 ? 'eher aufwärts' : count === 1 ? 'eher abwärts' : 'abwärts');

/** The phase of now: both trends as three dots, the swing, and the experience with it in one sentence. */
export function phaseBox(cycle: CycleState, symbol: string): HTMLElement {
  const phase = cycle.phase;
  if (!phase) return h('div', { class: 'cycle-phase' }, h('span', { class: 'bots-label' }, 'Marktphase'), h('p', { class: 'small muted' }, 'Noch zu wenige Tageskerzen für eine Aussage.'));
  const e = cycle.experience;
  const row = (name: string, count: number) => h('div', { class: 'cycle-row' }, h('span', { class: 'cycle-name' }, name), dots(count, name), h('span', { class: `small cycle-way${count >= 2 ? ' up' : ' down'}` }, direction(count)));
  return h(
    'div',
    { class: 'cycle-phase' },
    h('span', { class: 'bots-label' }, 'Marktphase jetzt'),
    row(symbol, phase.up),
    row('Bitcoin', phase.market),
    h('p', { class: 'small muted' }, `Schwankung: ${SWING_NAMES[phase.swing]}${cycle.vol !== undefined ? ` (${num(cycle.vol * 100, 0)} % im Jahr)` : ''}. Ein Punkt je Durchschnitt (40, 80, 160 Tage), über dem der Kurs liegt.`),
    e && e.weeks > 0
      ? h(
          'p',
          { class: 'small cycle-experience' },
          'Erfahrung mit genau dieser Phase: ',
          h('strong', { class: e.mean > 0 ? 'up' : 'down' }, signedPercent(e.mean)),
          ` in den 10 Tagen danach, im Schnitt aus ${num(e.weeks, 0)} Wochen; ${num(e.positive * 100, 0)} % davon im Plus.`,
        )
      : null,
  );
}

/** Every phase the bot knows, as a map: the coin's trend against Bitcoin's, all swings together. */
export function phaseMap(knowledge: Knowledge, cycle: CycleState): HTMLElement {
  const cell = (up: number, market: number) => {
    let weeks = 0;
    let sum = 0;
    for (const swing of [0, 1, 2]) {
      const [n, s] = knowledge.cells[`${up}${market}${swing}`] ?? [0, 0];
      weeks += n;
      sum += s;
    }
    const mean = weeks ? sum / (weeks + PRIOR_WEEKS) : 0;
    const now = cycle.phase?.up === up && cycle.phase?.market === market;
    const strength = Math.min(1, Math.abs(mean) / 0.03);
    const box = h('span', { class: `cycle-cell${mean > 0 ? ' up' : ' down'}${now ? ' now' : ''}`, title: `${weeks} Wochen` }, signedPercent(mean).replace(/\s/g, '\u00a0'));
    box.style.setProperty('--strength', strength.toFixed(2));
    return box;
  };
  const rows: Child[] = [h('span', {}), ...[0, 1, 2, 3].map((market) => h('span', { class: 'cycle-head' }, `${market}`))];
  for (const up of [3, 2, 1, 0]) rows.push(h('span', { class: 'cycle-head' }, `${up}`), ...[0, 1, 2, 3].map((market) => cell(up, market)));
  return h(
    'div',
    { class: 'cycle-map-box' },
    h('p', { class: 'small muted' }, `Was die 10 Tage danach brachten, aus ${knowledge.coins} Coins seit ${new Date(knowledge.from).getUTCFullYear()}. Zeilen: Trend des Coins, Spalten: Trend von Bitcoin (3 = voll aufwärts, 0 = voll abwärts).`),
    h('div', { class: 'cycle-map', role: 'img', 'aria-label': 'Karte der Marktphasen: Coin gegen Bitcoin' }, ...rows),
    h('p', { class: 'small muted' }, `Dazugelernt seit dem Start: ${knowledge.learnt === 1 ? '1 Woche' : `${num(knowledge.learnt, 0)} Wochen`}. Er schaut dafür jede Woche auf zwölf große Coins. Die umrandete Phase ist die von jetzt.`),
  );
}

const points = (share: number) => signed(share, num(Math.abs(share * 100), 1));

function lessonText(lesson: Lesson): Child[] {
  const tried = `an ${lesson.of} großen Coins geprüft: ${points(lesson.halves[0])} und ${points(lesson.halves[1])} Punkte im Jahr (frühere und spätere Hälfte), besser bei ${lesson.better}`;
  return [
    h('span', { class: 'small' }, `Gegenmittel: ${REMEDIES[lesson.kind].text}. `),
    h('span', { class: 'small muted' }, `${tried}. `),
    h('strong', { class: `small ${lesson.adopted ? 'up' : 'cycle-refused'}` }, lesson.adopted ? 'Übernommen.' : 'Hätte nicht verlässlich geholfen, deshalb nicht übernommen.'),
  ];
}

/** The causes of the book's losses, the most frequent first, with what the bot tried against each. */
export function mistakesBox(cycle: CycleState): HTMLElement {
  const kinds = (Object.entries(cycle.mistakes) as [MistakeKind, [number, number]][]).filter(([, [n]]) => n > 0).sort((a, b) => b[1][0] - a[1][0]);
  const losses = kinds.reduce((sum, [, [n]]) => sum + n, 0);
  const [wins, won] = cycle.wins;
  if (!losses && !wins) return h('div', { class: 'cycle-mistakes' }, h('span', { class: 'bots-label' }, 'Aus Fehlern lernen'), h('p', { class: 'small muted' }, 'Noch kein abgeschlossener Trade.'));
  return h(
    'div',
    { class: 'cycle-mistakes' },
    h('span', { class: 'bots-label' }, 'Aus Fehlern lernen'),
    h(
      'p',
      { class: 'small' },
      `${losses} ${losses === 1 ? 'Verlust' : 'Verluste'}, im Schnitt ${losses ? signedPercent(kinds.reduce((sum, [, [, s]]) => sum + s, 0) / losses) : '–'}, gegen ${wins} ${wins === 1 ? 'Gewinn' : 'Gewinne'}${wins ? ` mit ${signedPercent(won / wins)}` : ''}. Viele kleine Verluste und wenige große Gewinne sind bei Trends normal.`,
    ),
    h(
      'ul',
      { class: 'cycle-causes' },
      ...kinds.map(([kind, [n, sum]]) => {
        const lesson = cycle.lessons.find((entry) => entry.kind === kind);
        return h(
          'li',
          {},
          h('div', { class: 'cycle-cause' }, h('strong', {}, `${MISTAKE_NAMES[kind].name}`), h('span', { class: 'small muted' }, `${n}-mal, im Schnitt ${signedPercent(sum / n)}`)),
          h('p', { class: 'small muted' }, MISTAKE_NAMES[kind].text),
          lesson ? h('p', { class: 'cycle-lesson' }, ...lessonText(lesson)) : null,
        );
      }),
    ),
  );
}

/** For a bot that still goes by the entries: what the cycle did better, and the switch. */
export function switchBox(onSwitch: () => void): HTMLElement {
  return h(
    'div',
    { class: 'cycle-switch' },
    h('strong', {}, 'Neu: nach Marktzyklen lernen'),
    h('p', { class: 'small' }, 'An 60 Coins gemessen, dieselbe Zeit: Dieser Bot lag mit bekannten Einstiegen im Schnitt 18 % im Minus, 5 Coins im Plus. Nach Marktzyklen waren es 12 % Plus und 25 Coins, nur Halten brachte 54 % Minus.'),
    h('p', { class: 'small muted' }, 'Er beginnt dann mit einem neuen Buch; Budget und Limits bleiben.'),
    h('div', { class: 'actions' }, h('button', { type: 'button', onclick: onSwitch }, icon('refresh'), 'Umstellen')),
  );
}

/** What the measurement gave, in plain sight. */
export function cycleMeasuredNote(): HTMLElement {
  return h(
    'p',
    { class: 'small muted trader-measured' },
    h('strong', {}, 'Gemessen: '),
    'Mit 13 großen Coins seit 2020 im Schnitt +24 % im Jahr (Halten +6 %), bei 11 von 13 besser als Halten. Der tiefste Punkt lag je Coin im Schnitt 61 % unter dem Höchststand davor. Über alle 60 Coins verlor der mittlere Coin trotzdem leicht (−1 % im Jahr). Am besten also mit großen Coins, und nichts davon ist versprochen.',
  );
}

export const usesCycle = (learner: LearnerState | undefined): learner is LearnerState & { cycle: CycleState } => learner?.cycle !== undefined;
