// The gallery is its own Expo project root, so nothing under ../app (routes,
// auth) is an entry point here and the gallery is never an entry point of the
// product. It borrows the app's installed packages and shared src/ui code.
const path = require("node:path");

const { getDefaultConfig } = require("expo/metro-config");

const mobile = path.resolve(__dirname, "..");
const config = getDefaultConfig(__dirname);

config.watchFolders = [path.join(mobile, "src"), path.join(mobile, "node_modules")];
config.resolver.nodeModulesPaths = [path.join(mobile, "node_modules")];

module.exports = config;
