// Windows installer for ClariPrompt (run through scripts/package.mjs, normally in CI: see docs/desktop-release.md).
//
// The app is fully bundled by esbuild, so the installer packs a staged folder (release/app: package.json, dist,
// assets) with no node_modules, on top of the exact Electron runtime the tests ran against.
//
// Signing and the update feed are switched on by the environment, so the same config builds an unsigned test
// installer locally or in a pull request and a signed, self-updating release from the release workflow:
//   DESKTOP_UPDATE_URL       https address of the folder that serves latest.yml and the installers
//   Azure Trusted Signing    AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT, AZURE_SIGNING_PROFILE, DESKTOP_PUBLISHER_NAME
//                            (+ AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET for the sign-in itself)
//   or a cloud-signing tool  DESKTOP_SIGN_COMMAND, DESKTOP_PUBLISHER_NAME: for an OV certificate whose key lives in the
//                            CA's cloud HSM (e.g. SSL.com eSigner CodeSignTool). The command runs once per file with
//                            {file} replaced by its path; credentials come from the environment (see docs/desktop-release.md)
//   or a certificate file    WIN_CSC_LINK, WIN_CSC_KEY_PASSWORD (read by electron-builder itself)
//   DESKTOP_PUBLISHER_NAMES  extra publisher names installed apps accept (comma-separated): the bridge release when
//                            the certificate's name changes, e.g. from Nexora Technologies to the later company
//   DESKTOP_REQUIRE_SIGNING  'true' fails the build instead of producing an unsigned installer
//
// Microsoft Store build (DESKTOP_STORE=true, `npm run package:store`): an MSIX package instead of the NSIS installer.
// Unsigned on purpose: the Store re-signs it with Microsoft's certificate, so no code-signing certificate is needed.
// No update feed: the Store updates the app. Identity values come from Partner Center → Product identity:
//   STORE_IDENTITY_NAME          Package/Identity/Name, e.g. 12345NexoraTechnologies.ClariPrompt
//   STORE_PUBLISHER              Package/Identity/Publisher, e.g. CN=1A2B3C4D-…
//   STORE_PUBLISHER_DISPLAY_NAME Package/Properties/PublisherDisplayName (default Nexora Technologies)
// Without them it builds a local test package (placeholder identity) that can't be submitted.
const path = require('node:path');
const { execSync } = require('node:child_process');

const electronPackage = require.resolve('electron/package.json');
const env = process.env;
const publisherNames = [env.DESKTOP_PUBLISHER_NAME, ...(env.DESKTOP_PUBLISHER_NAMES || '').split(',')].map((n) => (n || '').trim()).filter(Boolean);

const azure = env.AZURE_SIGNING_ENDPOINT && env.AZURE_SIGNING_ACCOUNT && env.AZURE_SIGNING_PROFILE && env.DESKTOP_PUBLISHER_NAME
  ? {
      azureSignOptions: {
        endpoint: env.AZURE_SIGNING_ENDPOINT,
        codeSigningAccountName: env.AZURE_SIGNING_ACCOUNT,
        certificateProfileName: env.AZURE_SIGNING_PROFILE,
        publisherName: env.DESKTOP_PUBLISHER_NAME,
      },
    }
  : {};

/** Signs one file with the CA's cloud-signing tool. electron-builder calls this for the app, installer and uninstaller. */
async function cloudSign(configuration) {
  const file = configuration.path;
  if (!file || /["%^&|<>]/.test(file)) throw new Error(`Refusing to sign an unexpected path: ${file}`);
  execSync(env.DESKTOP_SIGN_COMMAND.replaceAll('{file}', file), { stdio: 'inherit', timeout: 300_000, windowsHide: true });
}
const cloud = !Object.keys(azure).length && env.DESKTOP_SIGN_COMMAND && env.DESKTOP_PUBLISHER_NAME
  ? { signtoolOptions: { sign: cloudSign, signingHashAlgorithms: ['sha256'], publisherName: publisherNames } }
  : {};
if (env.DESKTOP_SIGN_COMMAND && !env.DESKTOP_SIGN_COMMAND.includes('{file}')) throw new Error('DESKTOP_SIGN_COMMAND must contain {file}.');
const signing = Object.keys(azure).length > 0 || Object.keys(cloud).length > 0 || !!env.WIN_CSC_LINK;

const store = env.DESKTOP_STORE === 'true';
if (store && env.DESKTOP_UPDATE_URL) throw new Error('The Microsoft Store build has no update feed (the Store updates it): unset DESKTOP_UPDATE_URL.');
if (store && env.STORE_PUBLISHER && !/^CN=/.test(env.STORE_PUBLISHER)) throw new Error('STORE_PUBLISHER must be the Partner Center value starting with CN=.');

const updateUrl = (env.DESKTOP_UPDATE_URL || '').replace(/\/+$/, '');
if (updateUrl && !updateUrl.startsWith('https://')) throw new Error('DESKTOP_UPDATE_URL must be an https address.');
// An update feed on an unsigned build would install whatever the feed serves, unverified.
if (updateUrl && !signing) throw new Error('DESKTOP_UPDATE_URL is set but code signing is not configured: refusing to build an unsigned self-updating app.');

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.clariprompt.app', // the AppUserModelId main.ts sets
  productName: 'ClariPrompt',
  copyright: `Copyright © ${new Date().getFullYear()} Nexora Technologies`,
  directories: { app: 'release/app', output: 'release/out', buildResources: 'assets' },
  electronVersion: require(electronPackage).version,
  electronDist: path.join(path.dirname(electronPackage), 'dist'),
  files: ['package.json', 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'dist/**', 'assets/**', '!**/*.map'],
  asar: true,
  npmRebuild: false,
  forceCodeSigning: !store && env.DESKTOP_REQUIRE_SIGNING === 'true',
  // Electron's own switches for running arbitrary code are turned off in the shipped binary.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  win: {
    target: store
      ? [{ target: 'appx', arch: ['x64'] }]
      : [{ target: 'nsis', arch: ['x64'] }, { target: 'zip', arch: ['x64'] }],
    icon: 'assets/icon.ico',
    // The Store signs MSIX packages itself; never sign them with our certificate.
    ...(store ? {} : azure),
    ...(store ? {} : cloud),
  },
  artifactName: 'ClariPrompt-${version}-portable.${ext}',
  appx: {
    identityName: env.STORE_IDENTITY_NAME || 'ClariPrompt.LocalTest',
    publisher: env.STORE_PUBLISHER || 'CN=ClariPromptLocalTest',
    publisherDisplayName: env.STORE_PUBLISHER_DISPLAY_NAME || 'Nexora Technologies',
    applicationId: 'ClariPrompt',
    displayName: 'ClariPrompt',
    backgroundColor: '#0b0d12',
    languages: ['en-US'],
    // Windows 10 1809 or later (Electron needs Windows 10+); tested up to Windows 11 24H2.
    minVersion: '10.0.17763.0',
    maxVersionTested: '10.0.26100.0',
    customExtensionsPath: path.join(__dirname, 'build', 'appx-extensions.xml'),
    artifactName: 'ClariPrompt-${version}-store.${ext}',
  },
  nsis: {
    // Installs for the current user without an administrator prompt, into %LOCALAPPDATA%\Programs\ClariPrompt.
    oneClick: true,
    perMachine: false,
    artifactName: 'ClariPrompt-Setup-${version}.${ext}',
    shortcutName: 'ClariPrompt',
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false, // profiles and call history stay unless the user removes them
  },
  // Writes app-update.yml into the app and latest.yml beside the installer. Without it the app has no updater.
  publish: updateUrl && !store ? [{ provider: 'generic', url: updateUrl }] : null,
};
