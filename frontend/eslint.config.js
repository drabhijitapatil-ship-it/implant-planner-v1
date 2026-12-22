// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const a11y = require('eslint-plugin-react-native-a11y');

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
        {
          selector:
            "JSXOpeningElement[name.name=/^(TouchableOpacity|Pressable|TouchableHighlight)$/]:not(:has(JSXAttribute[name.name=/^(accessibilityRole|role|accessible)$/])):not(:has(JSXSpreadAttribute))",
          message:
            'Tappable controls need accessibilityRole (and accessibilityLabel when they show only an icon). Use accessible={false} for a container that is not a control.',
        },
        {
          selector: "Property[key.name='fontSize'] > Literal[value<11]",
          message: 'Text smaller than 11 pt is hard to read. Use THEME.typography sizes (11 pt badges, 12 pt captions, 14 pt body).',
        },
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
]);
