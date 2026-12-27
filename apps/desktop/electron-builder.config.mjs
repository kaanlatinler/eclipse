/** Installers for the three systems. `docs/DEVELOPMENT.md` says how to build and sign them. */

const updateUrl = process.env.ECLIPSE_UPDATE_URL;

/** @type {import('electron-builder').Configuration} */
export default {
  appId: 'app.eclipse.desktop',
  productName: 'Eclipse',
  directories: { output: 'release', buildResources: 'resources' },
  // Everything the app needs is bundled into `out`.
  files: ['out/**', 'resources/*.png', 'package.json', '!node_modules'],
  asar: true,
  npmRebuild: false,
  protocols: [{ name: 'Eclipse', schemes: ['eclipse'] }],
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  },
  // Uploading is a step of its own. This only writes the files that the updater reads.
  publish: updateUrl ? { provider: 'generic', url: updateUrl } : null,
  win: { target: ['nsis'], icon: 'resources/icon.png' },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    // GitHub renames files that have a space in their name.
    artifactName: '${productName}-Setup-${version}.${ext}',
  },
  mac: {
    // Updates on macOS are taken from the zip.
    target: ['dmg', 'zip'],
    icon: 'resources/icon.png',
    category: 'public.app-category.social-networking',
    hardenedRuntime: true,
    entitlements: 'resources/entitlements.mac.plist',
    entitlementsInherit: 'resources/entitlements.mac.plist',
    extendInfo: {
      NSMicrophoneUsageDescription: 'Others hear you in voice channels and calls.',
      NSCameraUsageDescription: 'Others see you in voice channels and calls.',
    },
  },
  linux: {
    target: ['AppImage', 'deb'],
    icon: 'resources/icon.png',
    executableName: 'eclipse',
    // The default for a deb begins with the name of the package, which has a slash.
    artifactName: '${productName}-${version}.${ext}',
    syncDesktopName: true,
    category: 'Network;InstantMessaging',
    maintainer: 'Eclipse',
  },
  deb: { packageName: 'eclipse' },
};
