/**
 * Central Theme & Design System Tokens for Implanr
 *
 * The only place colours are defined (UI/UX plan item 12). Screens use
 * THEME.colors tokens; lint rejects hex values in app/ and components/, except
 * in named category maps (*_COLORS, *PALETTE) such as drill, role and
 * department colours, where each colour stands for something specific.
 */

export const THEME = {
  colors: {
    // Blue: the one primary colour, for actions, links and selection
    primary: '#1565C0',
    primaryDark: '#0D47A1',
    primaryLight: '#E3F2FD',
    primarySubtle: '#F0F7FF',
    primaryBorder: '#BBDEFB',
    primaryMuted: '#90CAF9',

    // Meaning: done / needs attention / problem
    success: '#2E7D32',
    successDark: '#1B5E20',
    successLight: '#E8F5E9',
    successBorder: '#A5D6A7',

    warning: '#B45309',
    warningLight: '#FFF3E0',
    warningBorder: '#FFCC80',

    danger: '#C62828',
    dangerDark: '#B71C1C',
    dangerLight: '#FFEBEE',
    dangerBorder: '#FFCDD2',

    // Accents: tell categories apart (roles, phases, modules). They carry no
    // good/bad meaning, so never use them for a status.
    purple: '#5E35B1',
    purpleLight: '#F3E5F5',
    purpleBorder: '#D1C4E9',
    teal: '#00695C',
    tealLight: '#E0F2F1',
    tealBorder: '#B2DFDB',
    pink: '#AD1457',
    pinkLight: '#FCE4EC',
    pinkBorder: '#F8BBD0',
    brown: '#5D4037',
    brownLight: '#EFEBE9',
    brownBorder: '#D7CCC8',
    gold: '#8A6100',
    goldLight: '#FFF8E1',
    goldBorder: '#FFE082',
    goldBright: '#FFB300', // fills only, with dark text or icons on top

    // Surfaces
    background: '#F5F7FA',
    surface: '#FFFFFF',
    surfaceSubtle: '#F8FAFC',
    surfaceMuted: '#ECEFF1',
    surfaceDark: '#0F172A',
    black: '#000000',

    // Text. Everything here is at least 4.5:1 on white and on background (WCAG AA).
    text: '#0F172A',
    textBody: '#37474F',
    textSecondary: '#546E7A',
    textMuted: '#5F6F84',
    textInverse: '#FFFFFF',
    // Not for text that must be read: decorative icons and input hints.
    iconMuted: '#94A3B8',
    placeholder: '#8493A5',

    // Borders and dividers
    border: '#E2E8F0',
    borderLight: '#ECEFF1',
    borderStrong: '#CFD8DC',
  },

  gradients: {
    auth: ['#F4F9FD', '#EBF4FC', '#D6E9FA'],
    authClinic: ['#F0F9F4', '#E8F5E9', '#C8E6C9'],
  },

  typography: {
    fontFamily: undefined, // uses system font
    // Minimums (UI/UX plan item 2): badges and tab labels 11 pt, all other
    // text 12 pt, body text 14 pt. Lint rejects literal sizes below 11.
    minFontSize: 11,
    badgeFontSize: 11,
    tabLabelFontSize: 11,
    captionFontSize: 12,
    bodyFontSize: 14,
    subheadFontSize: 16,
    titleFontSize: 18,
    headlineFontSize: 20,
  },

  radii: {
    sm: 6,
    md: 10,
    lg: 14,
    xl: 20,
    full: 9999,
  },

  shadows: {
    sm: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
    },
    md: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 6,
      elevation: 3,
    },
    lg: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 10,
      elevation: 6,
    },
  },
} as const;

export default THEME;
