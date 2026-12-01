const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { compileModsAsync } = require('expo/config-plugins');
const withIncomingIntent = require('../plugins/withAndroidIncomingIntent');

async function generatedProject(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-incoming-intent-'));
  try {
    // Exercise the actual installed Expo template and config-mod file pipeline.
    execFileSync('tar', ['-xzf', require.resolve('expo/template.tgz'), '--strip-components=1', '-C', root,
      'package/android/app/src/main/java/com/helloworld/MainActivity.kt']);
    const activity = path.join(root, 'android/app/src/main/java/com/helloworld/MainActivity.kt');
    const original = fs.readFileSync(activity, 'utf8');
    const compile = () => compileModsAsync(withIncomingIntent({ name: 'Intent regression', slug: 'intent-regression',
      android: { package: 'com.helloworld' } }), { projectRoot: root, platforms: ['android'] });
    await run({ root, activity, original, compile });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('configured Android prebuild retains the incoming intent before forwarding to Expo and React Native', async () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8')).expo;
  assert.equal(config.plugins.filter(row => row === './plugins/withAndroidIncomingIntent').length, 1);
  await generatedProject(async ({ activity, original, compile }) => {
    assert.doesNotMatch(original, /fun onNewIntent/);
    await compile();
    const generated = fs.readFileSync(activity, 'utf8');
    assert.match(generated, /override fun onNewIntent\(intent: android\.content\.Intent\)\s*\{[^}]*setIntent\(intent\)\s+super\.onNewIntent\(intent\)\s*\}/);
    assert.equal((generated.match(/fun onNewIntent/g) || []).length, 1);
    assert.match(generated, /override fun getMainComponentName\(\): String = "main"/);
    assert.match(generated, /super\.onCreate\(null\)/);
    assert.match(generated, /ReactActivityDelegateWrapper\(/);
    await compile();
    assert.equal(fs.readFileSync(activity, 'utf8'), generated, 'Repeated prebuild must not duplicate native handlers.');
  });
});

test('prebuild refuses to overwrite an independently implemented incoming-intent handler', async () => {
  await generatedProject(async ({ activity, original, compile }) => {
    const custom = original.replace('class MainActivity : ReactActivity() {',
      'class MainActivity : ReactActivity() {\n  override fun onNewIntent(intent: android.content.Intent) { super.onNewIntent(intent) }');
    fs.writeFileSync(activity, custom);
    await assert.rejects(compile(), /Review the existing MainActivity\.onNewIntent/);
    assert.equal(fs.readFileSync(activity, 'utf8'), custom);
  });
});
