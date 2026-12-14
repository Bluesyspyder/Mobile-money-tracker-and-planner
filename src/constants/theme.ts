/** Dark-first, near-black palette with one green accent (fits a Niagara-style minimal home screen). */
export const Colors = {
  bg: '#0B0B0F',
  card: '#16161C',
  cardAlt: '#1F1F27',
  border: '#26262F',
  text: '#F4F4F6',
  textDim: '#8B8B97',
  accent: '#3DDC97',
  expense: '#FF6B6B',
  income: '#3DDC97',
  warn: '#F5B841',
} as const;

export const Spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const Radius = { sm: 10, md: 16, lg: 24, pill: 999 } as const;

/** Colour choices offered when creating accounts and categories. */
export const PALETTE = [
  '#3DDC97', '#5B8DEF', '#C77DFF', '#FF7A59', '#F5B841', '#EF476F',
  '#06D6A0', '#118AB2', '#FFD166', '#8D99AE', '#ADB5BD', '#FF9F1C',
] as const;
