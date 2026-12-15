import { app, BrowserWindow, Menu, session } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { bindSmartSpectraIpc } from '@smartspectra/node-sdk/main';

// Skip default menu construction on startup for full horror immersion.
Menu.setApplicationMenu(null);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    fullscreen: true,
    show: false,
    useContentSize: true,
    autoHideMenuBar: true,
    backgroundColor: '#05070b',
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

  bindSmartSpectraIpc(mainWindow);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.on('console-message', (...args) => {
      const msg =
        typeof args[0]?.message === 'string' ? args[0].message : args[2];
      if (
        typeof msg === 'string' &&
        (msg.startsWith('[BIO-DEBUG]') || msg.startsWith('[LOCK-DEBUG]'))
      ) {
        console.log(msg);
      }
    });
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

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
const ALLOWED_PERMISSIONS = new Set(['media', 'pointerLock', 'fullscreen']);

function isAllowedAppOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || rawOrigin.length === 0) return false;
  if (rawOrigin === 'file://' || rawOrigin.startsWith('file://')) return true;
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

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
