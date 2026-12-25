import settings from './capacitor.config.json' with { type: 'json' };

const config = { ...settings, webDir: process.env.MUSIFY_ANDROID_WEB_DIR || settings.webDir };
export { config as 'module.exports' };
