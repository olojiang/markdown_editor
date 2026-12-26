import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStylesSource } from './style-source';

describe('Electron build configuration', () => {
  it('emits CommonJS scripts so sandboxed preload can load', () => {
    const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
      type?: string;
      main?: string;
      dependencies?: Record<string, string>;
      scripts?: {
        'build:icon'?: string;
        'build:mac'?: string;
      };
      build?: {
        productName?: string;
        mac?: {
          icon?: string;
          target?: Array<{
            target?: string;
            arch?: string[];
          }>;
          identity?: string | null;
          hardenedRuntime?: boolean;
          entitlements?: string;
          entitlementsInherit?: string;
          fileAssociations?: Array<{
            ext?: string[];
            role?: string;
            rank?: string;
          }>;
        };
        win?: {
          fileAssociations?: Array<{
            ext?: string[];
            role?: string;
            rank?: string;
          }>;
        };
      };
    };
    const electronTsConfig = JSON.parse(fs.readFileSync('tsconfig.electron.json', 'utf8')) as {
      compilerOptions: { module?: string };
    };

    expect(packageJson.type).not.toBe('module');
    expect(packageJson.main).toBe('dist-electron/main.js');
    expect(packageJson.scripts?.['build:icon']).toBe('node scripts/generate-mac-icon.cjs');
    expect(packageJson.scripts?.['build:mac']).toContain('pnpm build:icon');
    expect(packageJson.scripts?.['build:mac']).toContain('--arm64');
    expect(packageJson.scripts?.['build:mac']).not.toContain('--x64');
    expect(packageJson.dependencies?.['iconv-lite']).toBe('0.6.3');
    expect(packageJson.dependencies?.['safer-buffer']).toBe('2.1.2');
    expect(packageJson.build?.productName).toBe('Markdown 纪');
    expect(packageJson.build?.mac?.icon).toBe('build/icon.icns');
    expect(packageJson.build?.mac?.identity).toBeNull();
    expect(packageJson.build?.mac?.hardenedRuntime).toBe(true);
    expect(packageJson.build?.mac?.entitlements).toBe('build/entitlements.mac.plist');
    expect(packageJson.build?.mac?.entitlementsInherit).toBe('build/entitlements.mac.plist');
    expect(packageJson.build?.mac?.target?.[0]).toEqual(
      expect.objectContaining({
        target: 'dmg',
        arch: ['arm64'],
      }),
    );
    expect(packageJson.build?.mac?.fileAssociations?.[0]).toEqual(
      expect.objectContaining({
        ext: ['md', 'markdown', 'mdown'],
        role: 'Viewer',
        rank: 'Owner',
      }),
    );
    expect(packageJson.build?.mac?.fileAssociations?.map((association) => association.ext)).toEqual([
      ['md', 'markdown', 'mdown'],
      ['html', 'htm'],
      ['txt', 'text'],
      ['json'],
    ]);
    expect(packageJson.build?.win?.fileAssociations?.map((association) => association.ext)).toEqual([
      ['md', 'markdown', 'mdown'],
      ['html', 'htm'],
      ['txt', 'text'],
      ['json'],
    ]);
    expect(electronTsConfig.compilerOptions.module).toBe('CommonJS');
  });

  it('keeps the sandboxed preload free of Node built-in imports', () => {
    const preloadSource = fs.readFileSync('electron/preload.ts', 'utf8');

    expect(preloadSource).not.toMatch(/from ['"]node:/);
    expect(preloadSource).not.toMatch(/require\(['"]node:/);
  });

  it('uses the product name in the packaged document title', () => {
    const indexHtml = fs.readFileSync('index.html', 'utf8');
    const mainSource = fs.readFileSync('electron/main.ts', 'utf8');

    expect(indexHtml).toContain('<title>Markdown 纪</title>');
    expect(indexHtml).toContain('img-src');
    expect(indexHtml).toContain('https:');
    expect(indexHtml).toContain('markdown-asset:');
    expect(indexHtml).toContain("connect-src 'self' http: https:");
    expect(indexHtml).toContain("frame-src 'self' http://127.0.0.1:*;");
    expect(mainSource).toContain("app.setName(appTitle)");
    expect(mainSource).not.toContain("const appTitle = 'Markdown Editor'");
  });

  it('keeps a legacy session fallback for pre-renamed app data', () => {
    const sessionStoreSource = fs.readFileSync('electron/session-store.ts', 'utf8');

    expect(sessionStoreSource).toContain("const legacySessionUserDataNames = ['markdown-editor'];");
    expect(sessionStoreSource).toContain('readLegacySessionFallback');
    expect(sessionStoreSource).toContain('session.legacy-fallback.loaded');
    expect(sessionStoreSource).toContain("app.getPath('appData')");
  });

  it('keeps 200 recent files when normalizing persisted sessions', () => {
    const normalizationSource = fs.readFileSync('electron/session-normalization.ts', 'utf8');
    const schemaSource = fs.readFileSync('electron/session-schema.ts', 'utf8');

    expect(schemaSource).toContain('export const maxRecentFiles = 200;');
    expect(normalizationSource).toContain('.slice(0, maxRecentFiles)');
  });

  it('keeps three rolling session backups and logs save snapshots', () => {
    const sessionStoreSource = fs.readFileSync('electron/session-store.ts', 'utf8');
    const storageSource = fs.readFileSync('electron/session-storage.ts', 'utf8');

    expect(sessionStoreSource).toContain('sessionBackupCount');
    expect(sessionStoreSource).toContain('session.save.committed');
    expect(sessionStoreSource).toContain('session.save.skipped-stale');
    expect(sessionStoreSource).toContain('sessionWriteQueue');
    expect(sessionStoreSource).toContain('fsSync.renameSync(tempPath, targetPath)');
    expect(storageSource).toContain('export const sessionBackupCount = 3;');
    expect(storageSource).toContain('`${sessionPath}.bak.${index}`');
    expect(storageSource).toContain('fs.copyFileSync(sourcePath, targetPath)');
  });

  it('keeps GUI-launched cloud uploads compatible with shell-defined tokens without blocking calls', () => {
    const mainSource = fs.readFileSync('electron/main.ts', 'utf8');
    const cloudUploadSource = fs.readFileSync('electron/cloud-upload.ts', 'utf8');
    const fileSearchSource = fs.readFileSync('electron/file-search.ts', 'utf8');
    const shellTokenSource = fs.readFileSync('electron/shell-token.ts', 'utf8');
    const executablePathSource = fs.readFileSync('electron/executable-path.ts', 'utf8');

    expect(fileSearchSource).toContain("import { execFile } from 'node:child_process';");
    expect(mainSource).not.toContain('execFileSync');
    expect(cloudUploadSource).not.toContain('execFileSync');
    expect(fileSearchSource).not.toContain('execFileSync');
    expect(executablePathSource).not.toContain('execFileSync');
    expect(shellTokenSource).not.toContain('execFileSync');
    expect(cloudUploadSource).toContain('readPfSessionTokenFromShell');
    expect(cloudUploadSource).toContain("process.env.PF_SESSION_TOKEN?.trim() || readPfSessionTokenFromShell()");
    expect(cloudUploadSource).toContain('await bearerAuthorizationHeader()');
    expect(fileSearchSource).toContain('await findRipgrepPath()');
  });

  it('keeps preview scrolling vertical and centers the cloud upload dialog', () => {
    const stylesSource = readStylesSource();

    expect(stylesSource).toContain('overflow-x: hidden;');
    expect(stylesSource).toContain('overflow-y: auto;');
    expect(stylesSource).toContain('grid-template-rows: minmax(0, 1fr);');
    expect(stylesSource).toContain('html,\nbody,\n#app');
  });

  it('quits on macOS window close and supports synchronous session saving', () => {
    const mainSource = fs.readFileSync('electron/main.ts', 'utf8');
    const appMenuSource = fs.readFileSync('electron/app-menu.ts', 'utf8');
    const loggerSource = fs.readFileSync('electron/logger.ts', 'utf8');
    const htmlPreviewServerSource = fs.readFileSync('electron/html-preview-server.ts', 'utf8');
    const preloadSource = fs.readFileSync('electron/preload.ts', 'utf8');

    expect(mainSource).toContain("app.on('window-all-closed', () => {\n  app.quit();\n});");
    expect(mainSource).toContain('show: false');
    expect(mainSource).toContain("window.once('ready-to-show'");
    expect(mainSource).toContain('window.maximize()');
    expect(mainSource).toContain('window.show()');
    expect(mainSource).toContain("ipcMain.on('session:save-sync'");
    expect(mainSource).toContain("ipcMain.handle('markdown:rename'");
    expect(preloadSource).toContain("ipcRenderer.invoke('markdown:rename'");
    expect(mainSource).toContain("'markdown:reveal-in-folder'");
    expect(mainSource).toContain('shell.showItemInFolder');
    expect(mainSource).toContain("'app:open-external-link'");
    expect(mainSource).toContain("'html-preview:url'");
    expect(htmlPreviewServerSource).toContain("htmlPreviewServer?.listen(0, '127.0.0.1'");
    expect(htmlPreviewServerSource).toContain("const htmlPreviewIdSearchParam = 'markdown-preview-id'");
    expect(mainSource).toContain('window.webContents.setWindowOpenHandler');
    expect(mainSource).toContain("window.webContents.on('will-navigate'");
    expect(mainSource).toContain('openLinkOutsideApp');
    expect(appMenuSource).toContain("'Alt+Shift+I'");
    expect(mainSource).toContain("window.webContents.toggleDevTools()");
    expect(mainSource).toContain("mainLog('devtools.shortcut-toggle'");
    expect(loggerSource).toContain("'markdown-editor-debug.log'");
    expect(mainSource).toContain("'app:confirm-close-sync'");
    expect(mainSource).toContain("'app:read-clipboard-sync'");
    expect(mainSource).toContain('clipboard.availableFormats()');
    expect(mainSource).toContain('clipboard.readHTML()');
    expect(mainSource).toContain("'app:debug-log'");
    expect(preloadSource).toContain("ipcRenderer.sendSync('app:confirm-close-sync'");
    expect(preloadSource).toContain("ipcRenderer.sendSync('app:read-clipboard-sync'");
    expect(preloadSource).toContain("ipcRenderer.invoke('app:debug-log'");
    expect(mainSource).toContain("let rendererReadyForExternalOpen = false;");
    expect(mainSource).toContain("'markdown:ready-for-external-open'");
    expect(mainSource).toContain("fileURLToPath");
    expect(mainSource).toContain("markdownPathFromLaunchValue");
    expect(mainSource).toContain("let launchMarkdownPathConsumed = false;");
    expect(mainSource).toContain("launchMarkdownPathConsumed ? null : markdownPathFromArgv(process.argv)");
    expect(mainSource).toContain("window.webContents.on('before-input-event'");
    expect(mainSource).not.toContain('markdown:toggle-editor-shortcut');
    expect(appMenuSource).toContain("commandMenuItem('阅读/编辑模式', 'toggle-editor', 'CmdOrCtrl+E'");
    expect(appMenuSource).toContain("commandMenuItem('显示/隐藏预览', 'toggle-preview', 'CmdOrCtrl+P'");
    expect(appMenuSource).toContain('buildApplicationMenu');
    expect(appMenuSource).toContain("label: '文件'");
    expect(appMenuSource).toContain("label: '插入'");
    expect(appMenuSource).toContain("label: '资源'");
    expect(appMenuSource).toContain("'app:menu-command'");
    expect(preloadSource).toContain("ipcRenderer.on('app:menu-command'");
    expect(preloadSource).toContain("ipcRenderer.sendSync('session:save-sync'");
    expect(preloadSource).toContain("notifyReadyForExternalOpen");
    expect(preloadSource).not.toContain('markdown:toggle-editor-shortcut');
    expect(preloadSource).toContain("ipcRenderer.invoke('app:open-external-link'");
    expect(preloadSource).toContain("ipcRenderer.invoke('html-preview:url'");
  });

  it('keeps the macOS local update path signed and relaunchable', () => {
    const afterPackSource = fs.readFileSync('scripts/after-pack.cjs', 'utf8');
    const signMacAppSource = fs.readFileSync('scripts/sign-mac-app.cjs', 'utf8');
    const notarizeMacAppSource = fs.readFileSync('scripts/notarize-mac-app.cjs', 'utf8');
    const updateAppSource = fs.readFileSync('update_app.sh', 'utf8');
    const clearReleaseSource = fs.readFileSync('clear_release.sh', 'utf8');

    expect(afterPackSource).toContain("require('./sign-mac-app.cjs')");
    expect(signMacAppSource).toContain("'--options'");
    expect(signMacAppSource).toContain("'runtime'");
    expect(signMacAppSource).toContain("'--timestamp'");
    expect(signMacAppSource).toContain("'--entitlements'");
    expect(signMacAppSource).toContain('Developer ID Application: Pine Field Inc (Y8JR7FG9SR)');
    expect(notarizeMacAppSource).toContain("'notarytool'");
    expect(notarizeMacAppSource).toContain("'submit'");
    expect(notarizeMacAppSource).toContain("'--wait'");
    expect(notarizeMacAppSource).toContain("'stapler'");
    expect(notarizeMacAppSource).toContain("'spctl'");
    expect(updateAppSource).toContain('pnpm build:mac');
    expect(updateAppSource).toContain('source "$APPLE_KEY_METADATA_ENV"');
    expect(updateAppSource).toContain('markdown-editor-build-signing.keychain-db');
    expect(updateAppSource).toContain('preconfigured signing keychain');
    expect(updateAppSource).not.toContain('security unlock-keychain');
    expect(updateAppSource).toContain('--sign');
    expect(updateAppSource).toContain('NOTARIZE=false');
    expect(updateAppSource).toContain('NOTARIZE=true');
    expect(updateAppSource).toContain('MAC_CODESIGN_REQUIRE_TIMESTAMP=1');
    expect(updateAppSource).toContain('MAC_CODESIGN_REQUIRE_TIMESTAMP="${MAC_CODESIGN_REQUIRE_TIMESTAMP:-0}"');
    expect(updateAppSource).toContain('node scripts/sign-mac-app.cjs "$BUILT_APP"');
    expect(updateAppSource).toContain('node scripts/notarize-mac-app.cjs "$BUILT_APP"');
    expect(updateAppSource).toContain('pkill -x "$APP_PROCESS_NAME"');
    expect(updateAppSource).toContain('cp -R "$BUILT_APP" "$TARGET_APP"');
    expect(updateAppSource).toContain('xcrun stapler validate "$TARGET_APP"');
    expect(updateAppSource).toContain('spctl --assess --type execute --verbose=4 "$TARGET_APP"');
    expect(updateAppSource).toContain('open "$TARGET_APP"');
    expect(clearReleaseSource).toContain('RELEASE_DIR="${ROOT_DIR}/release"');
    expect(clearReleaseSource).toContain('find "$RELEASE_DIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} +');
  });
});
