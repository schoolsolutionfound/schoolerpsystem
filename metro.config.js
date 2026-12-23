// Learn more https://docs.expo.io/guides/customizing-metro
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// react-native-web's RefreshControl does nothing, so on web every screen gets
// our working pull-to-refresh instead.
const webRefreshControl = path.resolve(__dirname, 'features/shared/components/WebRefreshControl.tsx');
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && /(^|\/)exports\/RefreshControl$/.test(moduleName)) {
    return { type: 'sourceFile', filePath: webRefreshControl };
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
