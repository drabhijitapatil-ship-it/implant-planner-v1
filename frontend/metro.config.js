// metro.config.js
const { getDefaultConfig } = require("expo/metro-config");
const path = require('path');
const { FileStore } = require('metro-cache');

const config = getDefaultConfig(__dirname);

// Use a stable on-disk store (shared across web/android)
const root = process.env.METRO_CACHE_ROOT || path.join(__dirname, '.metro-cache');
config.cacheStores = [
  new FileStore({ root: path.join(root, 'cache') }),
];


// // Exclude unnecessary directories from file watching
// config.watchFolders = [__dirname];
// config.resolver.blacklistRE = /(.*)\/(__tests__|android|ios|build|dist|.git|node_modules\/.*\/android|node_modules\/.*\/ios|node_modules\/.*\/windows|node_modules\/.*\/macos)(\/.*)?$/;

// // Alternative: use a more aggressive exclusion pattern
// config.resolver.blacklistRE = /node_modules\/.*\/(android|ios|windows|macos|__tests__|\.git|.*\.android\.js|.*\.ios\.js)$/;

// Reduce the number of workers to decrease resource usage
config.maxWorkers = 2;

// UX plan item 2: app code imports of 'react-native' go through
// shims/react-native.js, which caps text scaling at 1.5x. node_modules and
// the shim itself still get the real module.
const RN_SHIM = path.join(__dirname, 'shims', 'react-native.js');
const APP_DIRS = ['app', 'components', 'contexts', 'hooks', 'utils', 'constants', 'src'].map((d) => path.join(__dirname, d) + path.sep);
const prevResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === 'react-native' &&
    platform !== 'web' &&
    context.originModulePath !== RN_SHIM &&
    APP_DIRS.some((d) => context.originModulePath.startsWith(d))
  ) {
    return { type: 'sourceFile', filePath: RN_SHIM };
  }
  return prevResolveRequest
    ? prevResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
