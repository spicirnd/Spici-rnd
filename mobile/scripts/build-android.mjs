import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(mobileDir, '..');
const androidDir = path.join(mobileDir, 'android');
const appMainDir = path.join(androidDir, 'app', 'src', 'main');
const javaPkgDir = path.join(appMainDir, 'java', 'com', 'spicirnd', 'app');
const nativeSrcDir = path.join(mobileDir, 'native-android');
const outDir = path.join(repoRoot, 'dist-installers', 'android');
const prepareOnly = process.argv.includes('--prepare-only');

function run(cmd, args, cwd = mobileDir) {
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function patchManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) return;
  let xml = fs.readFileSync(manifestPath, 'utf8');

  const permissions = [
    'android.permission.INTERNET',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.REQUEST_INSTALL_PACKAGES'
  ];

  for (const perm of permissions) {
    if (!xml.includes(perm)) {
      xml = xml.replace(
        '</manifest>',
        `    <uses-permission android:name="${perm}" />\n</manifest>`
      );
    }
  }

  if (!xml.includes('android:scheme="spicirnd"')) {
    const intentFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="spicirnd" />
            </intent-filter>`;
    xml = xml.replace('</activity>', `${intentFilter}\n        </activity>`);
  }

  if (!xml.includes('androidx.core.content.FileProvider')) {
    const provider = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>`;
    xml = xml.replace('</application>', `${provider}\n    </application>`);
  }

  fs.writeFileSync(manifestPath, xml, 'utf8');
}

function syncGradleVersion(buildGradlePath) {
  if (!fs.existsSync(buildGradlePath)) return;
  const pkg = JSON.parse(fs.readFileSync(path.join(mobileDir, 'package.json'), 'utf8'));
  const versionName = String(process.env.SPICI_APP_VERSION || pkg.version || '1.0.0').replace(/^v/i, '');
  const parts = versionName.split('.').map((n) => parseInt(n, 10) || 0);
  const runNum = parseInt(process.env.GITHUB_RUN_NUMBER || '0', 10) || 0;
  const versionCode = runNum > 0
    ? parts[0] * 10000 + parts[1] * 100 + runNum
    : Math.max(1, parts[0] * 10000 + parts[1] * 100 + (parts[2] || 0));

  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);

  if (
    process.env.ANDROID_KEYSTORE_PATH &&
    process.env.ANDROID_KEYSTORE_PASSWORD &&
    process.env.ANDROID_KEY_ALIAS &&
    process.env.ANDROID_KEY_PASSWORD &&
    !gradle.includes('signingConfigs')
  ) {
    const signingBlock = `
    signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes {`;
    gradle = gradle.replace(/\n\s*buildTypes\s*\{/, signingBlock);
    gradle = gradle.replace(
      /release\s*\{/,
      'release {\n            signingConfig signingConfigs.release'
    );
  }

  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
}

if (!fs.existsSync(androidDir)) {
  run('npx', ['cap', 'add', 'android']);
}

fs.mkdirSync(javaPkgDir, { recursive: true });
fs.copyFileSync(path.join(nativeSrcDir, 'MainActivity.java'), path.join(javaPkgDir, 'MainActivity.java'));
fs.copyFileSync(path.join(nativeSrcDir, 'SpiciNativePlugin.java'), path.join(javaPkgDir, 'SpiciNativePlugin.java'));

const xmlResDir = path.join(appMainDir, 'res', 'xml');
fs.mkdirSync(xmlResDir, { recursive: true });
fs.copyFileSync(path.join(nativeSrcDir, 'file_paths.xml'), path.join(xmlResDir, 'file_paths.xml'));

function applyLauncherIcons(resDir, iconPath) {
  if (!fs.existsSync(iconPath) || !fs.existsSync(resDir)) return;

  const densities = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];
  for (const dirName of densities) {
    const targetDir = path.join(resDir, dirName);
    fs.mkdirSync(targetDir, { recursive: true });
    for (const baseName of ['ic_launcher', 'ic_launcher_round', 'ic_launcher_foreground']) {
      for (const oldExt of ['.webp', '.xml']) {
        const oldPath = path.join(targetDir, `${baseName}${oldExt}`);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      fs.copyFileSync(iconPath, path.join(targetDir, `${baseName}.png`));
    }
  }

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const bgXmlPath = path.join(valuesDir, 'ic_launcher_background.xml');
  const colorsXmlPath = path.join(valuesDir, 'colors.xml');
  const colorsHasBg = fs.existsSync(colorsXmlPath) && fs.readFileSync(colorsXmlPath, 'utf8').includes('name="ic_launcher_background"');
  if (colorsHasBg) {
    const updated = fs.readFileSync(colorsXmlPath, 'utf8').replace(
      /<color\s+name="ic_launcher_background">[^<]*<\/color>/,
      '<color name="ic_launcher_background">#FFFFFF</color>'
    );
    fs.writeFileSync(colorsXmlPath, updated, 'utf8');
  } else {
    fs.writeFileSync(
      bgXmlPath,
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFFFFF</color>\n</resources>\n',
      'utf8'
    );
  }

  const adaptiveXml =
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n' +
    '    <background android:drawable="@color/ic_launcher_background" />\n' +
    '    <foreground>\n' +
    '        <inset\n' +
    '            android:drawable="@mipmap/ic_launcher_foreground"\n' +
    '            android:inset="15%" />\n' +
    '    </foreground>\n' +
    '</adaptive-icon>\n';
  const anydpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anydpiDir, { recursive: true });
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
  fs.writeFileSync(path.join(anydpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');
}

const appIcon = path.join(repoRoot, 'public', 'spici-icon-512.png');
applyLauncherIcons(path.join(appMainDir, 'res'), appIcon);

patchManifest(path.join(appMainDir, 'AndroidManifest.xml'));
syncGradleVersion(path.join(androidDir, 'app', 'build.gradle'));
run('npx', ['cap', 'sync', 'android']);

if (prepareOnly) {
  console.log('Android Capacitor project prepared at mobile/android');
  process.exit(0);
}

const hasReleaseKeystore = Boolean(
  process.env.ANDROID_KEYSTORE_PATH &&
  process.env.ANDROID_KEYSTORE_PASSWORD &&
  process.env.ANDROID_KEY_ALIAS &&
  process.env.ANDROID_KEY_PASSWORD
);
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const gradleTask = hasReleaseKeystore ? 'assembleRelease' : 'assembleDebug';
run(gradlew, [gradleTask], androidDir);

const apkSource = hasReleaseKeystore
  ? path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
  : path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

if (!fs.existsSync(apkSource)) {
  console.error(`APK not found at ${apkSource}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const apkTarget = path.join(outDir, 'SpiciRnD-mobile.apk');
fs.copyFileSync(apkSource, apkTarget);
console.log(`Built Android APK -> ${apkTarget}`);
