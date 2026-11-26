import { alpha, createTheme, Theme } from '@mui/material/styles';

// Colore principale dell'app — configurabile in cookiecutter.json (app_color)
// Esportato: usato anche nell'header (PramaLayout), che ha colori fissi e non segue il tema
// (vedi C:/PramaIA-HelpDesk/docs/UI_HEADER.md).
export const APP_COLOR = '#10b981';
// Secondario: completa la sfumatura delle icone delle intestazioni
const SECONDARY = '#64d2ad';
const APP_STORAGE_PREFIX = 'pramaia-licserver';

export type ThemeName = 'light' | 'dark' | 'blue';

export const THEME_STORAGE_KEY = `${APP_STORAGE_PREFIX}_theme`;

export const themeOptions: Array<{ value: ThemeName; label: string }> = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'blue', label: 'Blue' },
];

// Aspetto comune a tutte le app PramaIA: vedi docs/GUIDA_GRAFICA.md
const baseTypography = {
  fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
  h4: { fontWeight: 700, letterSpacing: -0.5 },
  h5: { fontWeight: 700, letterSpacing: -0.3 },
  h6: { fontWeight: 600, letterSpacing: -0.2 },
  overline: { fontWeight: 600, letterSpacing: 1.2 },
  button: { fontWeight: 600 },
};

/** Ombra leggera delle superfici nei temi chiari; nel tema scuro bastano i bordi. */
const softShadow = (theme: Theme) =>
  theme.palette.mode === 'dark' ? 'none' : '0 1px 2px rgba(16,24,40,.05), 0 1px 3px rgba(16,24,40,.07)';

/** Aspetto comune: superfici con bordo sottile e angoli arrotondati, niente ombre pesanti, tabelle leggere. */
const baseComponents = {
  // barre di scorrimento e controlli nativi del browser nei colori del tema (scure nel tema scuro)
  MuiCssBaseline: {
    styleOverrides: (theme: Theme) => ({ html: { colorScheme: theme.palette.mode } }),
  },
  MuiPaper: {
    styleOverrides: {
      root: { backgroundImage: 'none' },
      outlined: ({ theme }: { theme: Theme }) => ({ borderColor: theme.palette.divider, boxShadow: softShadow(theme) }),
      rounded: { borderRadius: 14 },
    },
  },
  MuiCard: {
    defaultProps: { variant: 'outlined' as const },
    styleOverrides: {
      root: ({ theme }: { theme: Theme }) => ({
        backgroundImage: 'none', borderRadius: 16, borderColor: theme.palette.divider, boxShadow: softShadow(theme),
      }),
    },
  },
  MuiButton: {
    defaultProps: { disableElevation: true },
    styleOverrides: {
      root: { textTransform: 'none' as const, fontWeight: 600, borderRadius: 10 },
    },
  },
  MuiIconButton: {
    styleOverrides: { root: { borderRadius: 10 } },
  },
  MuiToggleButton: {
    styleOverrides: { root: { textTransform: 'none' as const, fontWeight: 600 } },
  },
  MuiChip: {
    styleOverrides: {
      root: { borderRadius: 8, fontWeight: 600 },
      // i chip colorati pieni diventano tenui: colore del testo e fondo leggero
      filled: ({ theme, ownerState }: { theme: Theme; ownerState: any }) => {
        const color = ownerState?.color;
        if (!color || color === 'default') return {};
        const main = (theme.palette as any)[color]?.main;
        return main ? { color: main, backgroundColor: alpha(main, 0.14) } : {};
      },
    },
  },
  MuiAlert: {
    styleOverrides: { root: { borderRadius: 12 } },
  },
  MuiDialog: {
    styleOverrides: { paper: { borderRadius: 18 } },
  },
  MuiOutlinedInput: {
    styleOverrides: { root: { borderRadius: 10 } },
  },
  MuiMenu: {
    styleOverrides: { paper: { borderRadius: 12 } },
  },
  MuiTab: {
    styleOverrides: { root: { textTransform: 'none' as const, fontWeight: 600, minHeight: 44 } },
  },
  MuiTooltip: {
    styleOverrides: { tooltip: { borderRadius: 8, fontSize: 12.5 } },
  },
  MuiTableContainer: {
    styleOverrides: { root: { borderRadius: 14 } },
  },
  MuiTableCell: {
    styleOverrides: {
      root: ({ theme }: { theme: Theme }) => ({ borderColor: theme.palette.divider }),
      head: ({ theme }: { theme: Theme }) => ({
        fontWeight: 600, fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: 0.6,
        color: theme.palette.text.secondary,
        backgroundColor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.04 : 0.025),
      }),
    },
  },
  MuiTableRow: {
    styleOverrides: {
      root: ({ theme }: { theme: Theme }) => ({
        '&:last-child td': { borderBottom: 0 },
        '&.MuiTableRow-hover:hover': { backgroundColor: alpha(theme.palette.primary.main, 0.05) },
        '&.Mui-selected, &.Mui-selected:hover': { backgroundColor: alpha(theme.palette.primary.main, 0.1) },
      }),
    },
  },
  MuiLinearProgress: {
    styleOverrides: { root: { borderRadius: 4 } },
  },
};

export const themes = {
  light: createTheme({
    palette: {
      mode: 'light',
      primary: { main: APP_COLOR },
      secondary: { main: SECONDARY },
      background: { default: '#f4f6fb', paper: '#ffffff' },
      text: { primary: '#1a1a2e', secondary: '#5b6478' },
      divider: 'rgba(15, 23, 42, 0.09)',
    },
    typography: baseTypography,
    shape: { borderRadius: 12 },
    components: baseComponents,
  }),
  dark: createTheme({
    palette: {
      mode: 'dark',
      primary: { main: APP_COLOR },
      secondary: { main: SECONDARY },
      background: { default: '#0f0f1a', paper: '#171727' },
      text: { primary: '#f1f5f9', secondary: '#94a3b8' },
      divider: 'rgba(148, 163, 184, 0.14)',
    },
    typography: baseTypography,
    shape: { borderRadius: 12 },
    components: baseComponents,
  }),
  blue: createTheme({
    palette: {
      mode: 'light',
      primary: { main: APP_COLOR },
      secondary: { main: '#38bdf8' },
      background: { default: '#e0f2fe', paper: '#f7fbff' },
      text: { primary: '#1e293b', secondary: '#4b6584' },
      divider: 'rgba(14, 116, 144, 0.14)',
    },
    typography: baseTypography,
    shape: { borderRadius: 12 },
    components: baseComponents,
  }),
} satisfies Record<ThemeName, ReturnType<typeof createTheme>>;

export function isThemeName(value: string): value is ThemeName {
  return themeOptions.some((option) => option.value === value);
}

export function getStoredThemeName(): ThemeName {
  const storedThemeName = localStorage.getItem(THEME_STORAGE_KEY);
  if (!storedThemeName || !isThemeName(storedThemeName)) {
    return 'dark';
  }

  return storedThemeName;
}

