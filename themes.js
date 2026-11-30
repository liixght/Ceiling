// Theme data and generic application logic.
// Every color used by the UI is declared here; app.js and styles.css only reference variables.

export const THEMES = [
  {
    id: 'mono-blue',
    name: 'Mono + Blue',
    note: 'Black, white and grey with blue accents.',
    scheme: 'light',
    colors: {
      bg: '#F3F5F7', surface: '#FFFFFF', ink: '#0B0F14', muted: '#5C6773', line: '#D8DEE5',
      ok: '#2563EB', warn: '#B45309', over: '#DC2626', accent: '#2563EB', onAccent: '#FFFFFF',
      backdrop: 'rgba(11,15,20,.5)', shadow: 'rgba(11,15,20,.18)'
    },
    swatches: ['#F3F5F7', '#0B0F14', '#5C6773', '#2563EB'],
    chart: ['#2563EB', '#0B0F14', '#64748B', '#94A3B8', '#B45309', '#DC2626']
  },
  {
    id: 'candy',
    name: 'Pink / Purple / Red',
    note: 'Bright pink, purple and red on white.',
    scheme: 'light',
    colors: {
      bg: '#FFF5F9', surface: '#FFFFFF', ink: '#3A0D2B', muted: '#8B5A75', line: '#F4D7E5',
      ok: '#A21CAF', warn: '#E11D48', over: '#BE123C', accent: '#DB2777', onAccent: '#FFFFFF',
      backdrop: 'rgba(58,13,43,.45)', shadow: 'rgba(190,18,60,.18)'
    },
    swatches: ['#FFF5F9', '#DB2777', '#A21CAF', '#E11D48'],
    chart: ['#DB2777', '#A21CAF', '#E11D48', '#BE123C', '#F472B6', '#7E22CE']
  },
  {
    id: 'midnight',
    name: 'Midnight Teal',
    note: 'Dark navy with teal and cyan accents.',
    scheme: 'dark',
    colors: {
      bg: '#07131A', surface: '#0F222C', ink: '#E6F6F5', muted: '#91AAB3', line: '#1E3A45',
      ok: '#2DD4BF', warn: '#FBBF24', over: '#FB7185', accent: '#22D3EE', onAccent: '#04222B',
      backdrop: 'rgba(0,0,0,.65)', shadow: 'rgba(0,0,0,.4)'
    },
    swatches: ['#07131A', '#22D3EE', '#2DD4BF', '#E6F6F5'],
    chart: ['#22D3EE', '#2DD4BF', '#FBBF24', '#FB7185', '#A78BFA', '#94A3B8']
  },
  {
    id: 'sand',
    name: 'Sand + Clay',
    note: 'Warm cream with clay and amber accents.',
    scheme: 'light',
    colors: {
      bg: '#FBF7EF', surface: '#FFFFFF', ink: '#2A2118', muted: '#7C6E5D', line: '#E7DDCC',
      ok: '#B45309', warn: '#CA8A04', over: '#B91C1C', accent: '#EA580C', onAccent: '#FFFFFF',
      backdrop: 'rgba(42,33,24,.45)', shadow: 'rgba(120,70,20,.16)'
    },
    swatches: ['#FBF7EF', '#EA580C', '#B45309', '#2A2118'],
    chart: ['#EA580C', '#B45309', '#CA8A04', '#78716C', '#0F766E', '#B91C1C']
  },
  {
    id: 'forest',
    name: 'Forest Green',
    note: 'Dark green inspired by the Ceiling logo.',
    scheme: 'dark',
    colors: {
      bg: '#07120D', surface: '#0E2118', ink: '#E7F5EC', muted: '#8FB3A1', line: '#1E3A2C',
      ok: '#34D399', warn: '#FBBF24', over: '#FB7185', accent: '#0E7A5F', onAccent: '#FFFFFF',
      backdrop: 'rgba(0,0,0,.65)', shadow: 'rgba(0,0,0,.45)'
    },
    swatches: ['#07120D', '#0E7A5F', '#34D399', '#E7F5EC'],
    chart: ['#0E7A5F', '#34D399', '#A3E635', '#FBBF24', '#FB7185', '#8FB3A1']
  },
  {
    id: 'blackwhite',
    name: 'Black & White',
    note: 'Pure monochrome with no color accents.',
    scheme: 'dark',
    colors: {
      bg: '#000000', surface: '#111111', ink: '#FFFFFF', muted: '#A3A3A3', line: '#2E2E2E',
      ok: '#FFFFFF', warn: '#BDBDBD', over: '#E5E5E5', accent: '#FFFFFF', onAccent: '#000000',
      backdrop: 'rgba(0,0,0,.75)', shadow: 'rgba(0,0,0,.6)'
    },
    swatches: ['#000000', '#FFFFFF', '#A3A3A3', '#2E2E2E'],
    chart: ['#FFFFFF', '#D4D4D4', '#A3A3A3', '#737373', '#525252', '#262626']
  }
];

export const DEFAULT_THEME = THEMES[0].id;
export const THEME_IDS = THEMES.map(theme => theme.id);
export const themeById = id => THEMES.find(theme => theme.id === id) || THEMES[0];
const cssName = key => key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

// Generic: no per-theme branching here. New themes only need data above.
export function applyTheme(root, id) {
  const theme = themeById(id);
  if (!root) return theme;
  for (const [key, value] of Object.entries(theme.colors)) root.style.setProperty(`--${cssName(key)}`, value);
  root.style.setProperty('--chart-1', theme.chart[0]);
  root.dataset.theme = theme.id;
  root.style.colorScheme = theme.scheme;
  const doc = root.ownerDocument || globalThis.document;
  const themeColor = doc?.querySelector?.('meta[name="theme-color"]');
  const color = theme.colors.surface || theme.colors.bg;
  if (themeColor) themeColor.setAttribute('content', color);
  return theme;
}

export function themeSwatches(theme) {
  return theme.swatches.slice(0, 4).map((color, i) => [`major ${i + 1}`, color]);
}
