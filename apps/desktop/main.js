// Deal Radar for Mac and Windows: the web app (https://deal-radar-pink-pi.vercel.app) in its own window.
// Links to other sites (Marktplaats, shops) open in the default browser.
const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("node:path");

const APP_URL = process.env.DEAL_RADAR_URL || "https://deal-radar-pink-pi.vercel.app/";
const APP_ORIGIN = new URL(APP_URL).origin;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 600,
    title: "Deal Radar", backgroundColor: "#0b0e13", autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // The web app hides its "install me" hint inside the native app.
  win.webContents.setUserAgent(win.webContents.getUserAgent() + " DealRadarApp/" + app.getVersion());
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(APP_ORIGIN)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(APP_ORIGIN) || url.startsWith("file:")) return;
    event.preventDefault();
    shell.openExternal(url);
  });
  // No internet: a page with a retry button instead of a blank window.
  win.webContents.on("did-fail-load", (_event, code, _description, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && !url.startsWith("file:")) win.loadFile(path.join(__dirname, "offline.html"), { query: { url: APP_URL } });
  });
  win.loadURL(APP_URL);
  return win;
}

app.setName("Deal Radar");
app.whenReady().then(() => {
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: "appMenu" }, { role: "editMenu" },
      { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
      { role: "windowMenu" },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
