const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('path');

if (process.platform === 'win32') {
  try {
    if (require('electron-squirrel-startup')) {
      app.quit();
    }
  } catch {
    // Ignore when squirrel startup helper is unavailable
  }
}

function initAutoUpdaterSafely() {
  if (!app.isPackaged) return;
  try {
    const { updateElectronApp } = require('update-electron-app');
    updateElectronApp({
      logger: {
        log: (...args) => console.log('[updater]', ...args),
      },
    });
  } catch (err) {
    // Unsigned macOS builds throw in Squirrel.Mac setFeedURL; never crash the app over update checks.
    console.warn('[updater] Auto-update disabled:', err && err.message ? err.message : err);
  }
}

function sanitizePdfFilename(raw) {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 120);
  return `${cleaned || 'ampersand-document'}.pdf`;
}

ipcMain.handle('ampersand:save-pdf', async (event, defaultTitle) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) {
    return { ok: false, error: 'Window is no longer available.' };
  }
  try {
    const filename = sanitizePdfFilename(defaultTitle);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save PDF',
      defaultPath: path.join(app.getPath('documents'), filename),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) {
      return { ok: true, canceled: true };
    }
    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'Letter',
    });
    await fs.writeFile(filePath, pdfBuffer);
    return { ok: true, canceled: false, filename: path.basename(filePath) };
  } catch (err) {
    console.error('Failed to export PDF:', err);
    return {
      ok: false,
      error: err && err.message ? err.message : 'Unable to save PDF.',
    };
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
        shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process exited:', details);
    if (!win.isDestroyed() && details.reason !== 'clean-exit') {
      win.loadFile(path.join(__dirname, 'dist', 'index.html')).catch(() => {});
    }
  });

  win.loadFile(path.join(__dirname, 'dist', 'index.html')).catch((err) => {
    console.error('Failed to load dist/index.html:', err);
  });
}

app.whenReady().then(() => {
  initAutoUpdaterSafely();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
