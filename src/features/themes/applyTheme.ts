import type { Theme } from './types';

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * Publishes the theme as CSS custom properties on the root element. Components
 * only ever reference these variables (through Tailwind tokens in styles/app.css),
 * so switching theme is a single DOM write and needs no re-render of the tree.
 */
export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.scheme;
  for (const [key, value] of Object.entries(theme.ui))
    root.style.setProperty(`--da-${kebab(key)}`, value);
  for (const [key, value] of Object.entries(theme.category))
    root.style.setProperty(`--da-cat-${key}`, value);
  root.style.setProperty('--da-map-land', theme.map.land);
  root.style.setProperty('--da-marker-outline', theme.marker.outline);
}
