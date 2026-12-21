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
    files: ['app/**/*.tsx', 'components/**/*.tsx'],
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
      ],
      'react-native-a11y/has-valid-accessibility-role': 'error',
      'react-native-a11y/has-valid-accessibility-state': 'error',
      'react-native-a11y/has-valid-accessibility-actions': 'error',
    },
  },
]);
