const { withMainActivity } = require('@expo/config-plugins');
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

const TAG = 'chemisttasker-incoming-intent';

module.exports = function withAndroidIncomingIntent(config) {
  return withMainActivity(config, (config) => {
    const { language, contents } = config.modResults;
    if (language !== 'kt') {
      throw new Error('Incoming-link retention requires the Expo Kotlin MainActivity template.');
    }
    if (/\bfun\s+onNewIntent\s*\(/.test(contents) && !contents.includes(`@generated begin ${TAG}`)) {
      throw new Error('Review the existing MainActivity.onNewIntent before adding incoming-link retention.');
    }
    config.modResults.contents = mergeContents({
      src: contents,
      tag: TAG,
      anchor: /^class MainActivity\s*:\s*ReactActivity\(\)\s*\{/m,
      offset: 1,
      comment: '//',
      newSrc: `  override fun onNewIntent(intent: android.content.Intent) {
    // A link can arrive after launcher start but before React/Expo is ready.
    // Retain it for Linking.getInitialURL even when the live event is too early.
    setIntent(intent)
    super.onNewIntent(intent)
  }
`,
    }).contents;
    return config;
  });
};
