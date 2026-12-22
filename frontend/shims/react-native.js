/**
 * App-wide text-size cap (UX plan item 2).
 *
 * Text follows the phone's font-size setting (React Native's default). Without
 * a cap, the largest accessibility sizes overflow chips, tables and buttons.
 * metro.config.js resolves `import ... from 'react-native'` in app code
 * (app/, components/, …) to this file, which re-exports React Native with
 * Text and TextInput defaulting to maxFontSizeMultiplier = 1.5. Any component
 * can still pass its own maxFontSizeMultiplier / allowFontScaling.
 *
 * React 19 no longer honours `defaultProps` on function components, hence a
 * wrapper instead of `Text.defaultProps`.
 */
const React = require('react');
const RN = require('react-native');

const MAX_FONT_SCALE = 1.5;

function withScaleCap(Component, name) {
  const Wrapped = React.forwardRef(function ScaledText(props, ref) {
    return React.createElement(Component, { maxFontSizeMultiplier: MAX_FONT_SCALE, ...props, ref });
  });
  Wrapped.displayName = name;
  // Keep statics such as TextInput.State.
  for (const key of Object.keys(Component)) {
    if (!(key in Wrapped)) {
      try { Wrapped[key] = Component[key]; } catch (_) { /* read-only */ }
    }
  }
  return Wrapped;
}

if (RN.Platform.OS === 'web') {
  module.exports = RN;
} else {
  const Text = withScaleCap(RN.Text, 'Text');
  const TextInput = withScaleCap(RN.TextInput, 'TextInput');
  module.exports = new Proxy(RN, {
    get(target, key) {
      if (key === 'Text') return Text;
      if (key === 'TextInput') return TextInput;
      return target[key];
    },
  });
}
