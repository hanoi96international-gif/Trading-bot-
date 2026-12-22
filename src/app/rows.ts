// Rows of the settings: a line that opens a dialog, and a switch.
import { h } from './dom.ts';
import { type IconName, icon } from './icons.ts';

export function navRow(name: IconName, title: string, sub: string, label: string, onclick: () => void): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'nav-row', 'aria-label': label, onclick },
    h('span', { class: 'nav-icon' }, icon(name)),
    h('span', { class: 'nav-main' }, h('strong', {}, title), h('span', { class: 'small muted' }, sub)),
    h('span', { class: 'nav-chevron' }, icon('chevron')),
  );
}

export function switchRow(label: string, input: HTMLInputElement, sub?: string): HTMLElement {
  return h(
    'label',
    { class: 'switch' },
    h('span', { class: 'big' }, label, sub ? h('span', { class: 'switch-sub' }, sub) : null),
    input,
    h('span', { class: 'slider' }),
  );
}
