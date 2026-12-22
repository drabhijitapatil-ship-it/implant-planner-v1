// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const a11y = require('eslint-plugin-react-native-a11y');

const SYNTAX_RULES = [
  {
    selector:
      "JSXOpeningElement[name.name=/^(TouchableOpacity|Pressable|TouchableHighlight)$/]:not(:has(JSXAttribute[name.name=/^(accessibilityRole|role|accessible)$/])):not(:has(JSXSpreadAttribute))",
    message:
      'Tappable controls need accessibilityRole (and accessibilityLabel when they show only an icon). Use accessible={false} for a container that is not a control.',
  },
  {
    selector:
      ":not(VariableDeclarator[id.name=/COLORS?$|PALETTE|SWATCH/] *):matches(Literal, JSXAttribute > Literal)[value=/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/]",
    message:
      'Use a token from THEME.colors (constants/theme.ts). Colours that stand for a specific thing (drill, role, department) go in a named *_COLORS map.',
  },
  {
    selector: "Property[key.name='fontSize'] > Literal[value<11]",
    message: 'Text smaller than 11 pt is hard to read. Use THEME.typography sizes (11 pt badges, 12 pt captions, 14 pt body).',
  },
];
const isColourRule = (r) => r.message.includes('THEME.colors');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Accessibility: every tappable control must have a role a screen reader
    // can announce, and roles and states must be valid values.
    files: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'],
    plugins: { 'react-native-a11y': a11y },
    rules: {
      'no-restricted-syntax': [
        'error',
        ...SYNTAX_RULES,
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['TouchableOpacity'],
              message: "Import TouchableOpacity from '@/components/Touchable': it keeps small buttons large enough to tap.",
            },
          ],
        },
      ],
      'react-native-a11y/has-valid-accessibility-role': 'error',
      'react-native-a11y/has-valid-accessibility-state': 'error',
      'react-native-a11y/has-valid-accessibility-actions': 'error',
    },
  },
  {
    // The dark image viewers use their own colours: lines and labels must stay
    // visible on photographs and radiographs, not match the app's light theme.
    files: [
      'components/RadiographCompare.tsx',
      'components/photos/AlbumPageViewer.tsx',
      'components/photos/PhotoViewerModal.tsx',
      'components/research/RadiographMeasure.tsx',
    ],
    rules: { 'no-restricted-syntax': ['error', ...SYNTAX_RULES.filter((r) => !isColourRule(r))] },
  },
]);
