const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
// The game engine/protocol lives in ../shared and is imported by both the app and the server.
config.watchFolders = [path.resolve(__dirname, '../shared')];

module.exports = config;
