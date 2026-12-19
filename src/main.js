import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  MessageChannelMain,
  safeStorage,
  session,
  shell,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import started from 'electron-squirrel-startup';

// Skip default menu construction on startup for full horror immersion.
Menu.setApplicationMenu(null);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const PRESAGE_PORTAL_URL = 'https://physiology.presagetech.com/auth/register';
const SMART_SPECTRA_ATTACH_CHANNEL = 'smartspectra:attach';
const MAX_API_KEY_CHARS = 512;

function getSavedKeyPath() {
  return path.join(app.getPath('userData'), 'smartspectra-key.bin');
}

function parseEnvFileForKey(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    let legacyKey = '';
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1).trim();
      }
      if (name === 'SMARTSPECTRA_API_KEY' && val) {
        return val;
      }
      if (name === 'VITE_SMARTSPECTRA_API_KEY' && val) {
        legacyKey = val;
      }
    }
    if (legacyKey) {
      console.warn(
        '[main] Rename VITE_SMARTSPECTRA_API_KEY to SMARTSPECTRA_API_KEY in .env.',
      );
    }
    return legacyKey;
  } catch {
    return '';
  }
}

function readEnvApiKey() {
  const procKey = (process.env.SMARTSPECTRA_API_KEY || '').trim();
  if (procKey) return procKey;

  if (app.isPackaged) {
    return parseEnvFileForKey(
      path.join(path.dirname(process.execPath), '.env'),
    );
  }

  return (
    parseEnvFileForKey(path.join(app.getAppPath(), '.env')) ||
    parseEnvFileForKey(path.join(process.cwd(), '.env'))
  );
}

function readSavedApiKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return '';
    const keyPath = getSavedKeyPath();
    if (!fs.existsSync(keyPath)) return '';
    const encrypted = fs.readFileSync(keyPath);
    if (!encrypted || encrypted.length === 0) return '';
    return safeStorage.decryptString(encrypted).trim();
  } catch {
    return '';
  }
}

function resolveApiKeyStatus() {
  const envKey = readEnvApiKey();
  if (envKey) {
    return {
      configured: true,
      source: 'env',
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
    };
  }
  const savedKey = readSavedApiKey();
  if (savedKey) {
    return {
      configured: true,
      source: 'saved',
      encryptionAvailable: safeStorage.isEncryptionAvailable(),
    };
  }
  return {
    configured: false,
    source: 'none',
    encryptionAvailable: safeStorage.isEncryptionAvailable(),
  };
}

function resolveApiKeyValue() {
  return readEnvApiKey() || readSavedApiKey() || '';
}

function resolveWindowIcon() {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(app.getAppPath(), 'build', 'icon.ico'),
          path.join(app.getAppPath(), 'build', 'icon.png'),
        ]
      : [path.join(app.getAppPath(), 'build', 'icon.png')];
  for (let i = 0; i < candidates.length; i += 1) {
    if (fs.existsSync(candidates[i])) return candidates[i];
  }
  return undefined;
}

function ensurePackagedSmartSpectraCapiPath() {
  if (!app.isPackaged || process.env.SMARTSPECTRA_CAPI_PATH) return;
  const libName =
    process.platform === 'win32'
      ? 'smartspectra_capi.dll'
      : process.platform === 'darwin'
        ? 'libsmartspectra_capi.dylib'
        : 'libsmartspectra_capi.so';
  const pkgDirName = `node-sdk-${process.platform}-${process.arch}`;
  const extraPath = path.join(process.resourcesPath, pkgDirName, libName);
  if (fs.existsSync(extraPath)) {
    process.env.SMARTSPECTRA_CAPI_PATH = extraPath;
  }
}

/**
 * Wraps bindSmartSpectraIpc with a Main-process MessageChannelMain relay so the
 * plaintext SmartSpectra API key is injected strictly in Main memory on `configure`
 * and never sent to or stored in the renderer bundle.
 */
async function bindSmartSpectraIpcWithByok(mainWindow) {
  // Set SMARTSPECTRA_CAPI_PATH BEFORE importing @smartspectra/node-sdk/main because
  // its ffi.js calls loadNativeLibrary(koffi) at module evaluation time.
  ensurePackagedSmartSpectraCapiPath();
  const sdkMain = await import('@smartspectra/node-sdk/main');
  const bindSmartSpectraIpc =
    sdkMain.bindSmartSpectraIpc || sdkMain.default?.bindSmartSpectraIpc;
  if (typeof bindSmartSpectraIpc !== 'function') {
    throw new Error(
      'Failed to load bindSmartSpectraIpc from @smartspectra/node-sdk/main',
    );
  }
  if (mainWindow.isDestroyed()) return;

  let realOnAttach = null;
  const hasOwnOn = Object.prototype.hasOwnProperty.call(ipcMain, 'on');
  const origOnDesc = hasOwnOn
    ? Object.getOwnPropertyDescriptor(ipcMain, 'on')
    : null;
  const origOn = ipcMain.on.bind(ipcMain);

  ipcMain.on = (channel, listener) => {
    if (channel === SMART_SPECTRA_ATTACH_CHANNEL) {
      realOnAttach = listener;
      return ipcMain;
    }
    return origOn(channel, listener);
  };

  try {
    bindSmartSpectraIpc(mainWindow);
  } finally {
    if (hasOwnOn && origOnDesc) {
      Object.defineProperty(ipcMain, 'on', origOnDesc);
    } else {
      delete ipcMain.on;
    }
  }

  if (typeof realOnAttach !== 'function') {
    return;
  }

  const wc = mainWindow.webContents;
  let activeClientPort = null;
  let activeRelayPort = null;

  const closeActiveRelay = () => {
    if (activeClientPort) {
      try {
        activeClientPort.removeAllListeners?.();
        activeClientPort.close();
      } catch {
        // Ignore already-closed port errors
      }
      activeClientPort = null;
    }
    if (activeRelayPort) {
      try {
        activeRelayPort.removeAllListeners?.();
        activeRelayPort.close();
      } catch {
        // Ignore already-closed port errors
      }
      activeRelayPort = null;
    }
  };

  const onAttachRelay = (event, payload) => {
    if (event.sender !== wc) return;
    const clientPort = event.ports && event.ports[0];
    if (!clientPort) return;

    closeActiveRelay();

    const { port1: sdkServerPort, port2: relayToSdkPort } =
      new MessageChannelMain();
    activeClientPort = clientPort;
    activeRelayPort = relayToSdkPort;

    const handleClose = () => {
      if (
        activeClientPort === clientPort ||
        activeRelayPort === relayToSdkPort
      ) {
        closeActiveRelay();
      }
    };

    clientPort.on('close', handleClose);
    relayToSdkPort.on('close', handleClose);

    clientPort.on('message', (msgEvent) => {
      const data = msgEvent && msgEvent.data;
      let forwarded = data;
      if (data && typeof data === 'object' && data.kind === 'configure') {
        const injectedKey = resolveApiKeyValue();
        const opts =
          data.options && typeof data.options === 'object'
            ? { ...data.options }
            : {};
        opts.apiKey = injectedKey;
        forwarded = { ...data, options: opts };
      }

      try {
        const ports =
          msgEvent && Array.isArray(msgEvent.ports) && msgEvent.ports.length > 0
            ? msgEvent.ports
            : undefined;
        if (ports) {
          relayToSdkPort.postMessage(forwarded, ports);
        } else {
          relayToSdkPort.postMessage(forwarded);
        }
      } catch {
        // Port closed mid-message during stop/navigation.
      }
    });

    relayToSdkPort.on('message', (msgEvent) => {
      try {
        const ports =
          msgEvent && Array.isArray(msgEvent.ports) && msgEvent.ports.length > 0
            ? msgEvent.ports
            : undefined;
        if (ports) {
          clientPort.postMessage(msgEvent.data, ports);
        } else {
          clientPort.postMessage(msgEvent.data);
        }
      } catch {
        // Port closed mid-message during stop/navigation.
      }
    });

    clientPort.start();
    relayToSdkPort.start();

    realOnAttach({ sender: wc, ports: [sdkServerPort] }, payload);
  };

  ipcMain.on(SMART_SPECTRA_ATTACH_CHANNEL, onAttachRelay);
  mainWindow.once('closed', () => {
    closeActiveRelay();
    ipcMain.removeListener(SMART_SPECTRA_ATTACH_CHANNEL, onAttachRelay);
  });
}

function registerByokIpcHandlers(mainWindow) {
  const wc = mainWindow.webContents;
  const assertSender = (event) =>
    event.sender === wc && event.senderFrame === wc.mainFrame;

  ipcMain.removeHandler('hyb:has-api-key');
  ipcMain.removeHandler('hyb:get-api-key-status');
  ipcMain.removeHandler('hyb:save-api-key');
  ipcMain.removeHandler('hyb:clear-api-key');
  ipcMain.removeHandler('hyb:open-presage-portal');

  ipcMain.handle('hyb:has-api-key', (event) => {
    if (!assertSender(event)) return false;
    return resolveApiKeyStatus().configured;
  });

  ipcMain.handle('hyb:get-api-key-status', (event) => {
    if (!assertSender(event)) {
      return { configured: false, source: 'none', encryptionAvailable: false };
    }
    return resolveApiKeyStatus();
  });

  ipcMain.handle('hyb:save-api-key', (event, rawKey) => {
    if (!assertSender(event)) {
      return { ok: false, error: 'Unauthorized sender.' };
    }
    if (typeof rawKey !== 'string') {
      return { ok: false, error: 'Enter a valid API key.' };
    }
    const cleaned = rawKey.trim();
    if (!cleaned || cleaned.length > MAX_API_KEY_CHARS) {
      return { ok: false, error: 'API key length is invalid.' };
    }
    if (/[\r\n\0]/.test(cleaned)) {
      return { ok: false, error: 'API key contains invalid characters.' };
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return {
        ok: false,
        error: 'OS credential encryption is unavailable on this device.',
      };
    }

    const targetPath = getSavedKeyPath();
    const tmpPath = `${targetPath}.tmp`;
    try {
      const encrypted = safeStorage.encryptString(cleaned);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(tmpPath, encrypted, { mode: 0o600 });
      fs.renameSync(tmpPath, targetPath);
      return { ok: true };
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore temp cleanup errors
      }
      return { ok: false, error: 'Failed to save encrypted API key.' };
    }
  });

  ipcMain.handle('hyb:clear-api-key', (event) => {
    if (!assertSender(event)) return { ok: false };
    try {
      const targetPath = getSavedKeyPath();
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('hyb:open-presage-portal', async (event) => {
    if (!assertSender(event)) return false;
    try {
      await shell.openExternal(PRESAGE_PORTAL_URL);
      return true;
    } catch {
      return false;
    }
  });

  mainWindow.once('closed', () => {
    ipcMain.removeHandler('hyb:has-api-key');
    ipcMain.removeHandler('hyb:get-api-key-status');
    ipcMain.removeHandler('hyb:save-api-key');
    ipcMain.removeHandler('hyb:clear-api-key');
    ipcMain.removeHandler('hyb:open-presage-portal');
  });
}

const createWindow = async () => {
  const icon = resolveWindowIcon();
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    fullscreen: true,
    show: false,
    useContentSize: true,
    autoHideMenuBar: true,
    backgroundColor: '#05070b',
    ...(icon ? { icon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  registerByokIpcHandlers(mainWindow);
  try {
    await bindSmartSpectraIpcWithByok(mainWindow);
  } catch (err) {
    console.error('[main] Failed to bind SmartSpectra IPC:', err);
  }
  if (mainWindow.isDestroyed()) return;
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Toggle fullscreen (all builds) and DevTools (dev sessions only) via keyboard.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;

    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      return;
    }

    if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
      const isF12 = input.key === 'F12';
      const isInspect =
        (input.control || input.meta) &&
        input.shift &&
        input.key.toLowerCase() === 'i';
      if (isF12 || isInspect) {
        event.preventDefault();
        mainWindow.webContents.toggleDevTools();
      }
    }
  });
};

const ALLOWED_PERMISSIONS = new Set(['media', 'pointerLock', 'fullscreen']);

function isAllowedAppOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || rawOrigin.length === 0) return false;
  if (rawOrigin === 'file://' || rawOrigin.startsWith('file:///')) return true;
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    try {
      const targetOrigin = new URL(MAIN_WINDOW_VITE_DEV_SERVER_URL).origin;
      return new URL(rawOrigin).origin === targetOrigin;
    } catch {
      return false;
    }
  }
  return false;
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      callback(
        ALLOWED_PERMISSIONS.has(permission) &&
          Boolean(BrowserWindow.fromWebContents(webContents)),
      );
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (webContents, permission, requestingOrigin) => {
      if (!ALLOWED_PERMISSIONS.has(permission)) return false;
      if (webContents) {
        return (
          Boolean(BrowserWindow.fromWebContents(webContents)) &&
          isAllowedAppOrigin(requestingOrigin || webContents.getURL())
        );
      }
      return isAllowedAppOrigin(requestingOrigin);
    },
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
