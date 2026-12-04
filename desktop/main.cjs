const { app, BrowserWindow, dialog, protocol, session } = require("electron");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const origin = "cerakey://editor";
protocol.registerSchemesAsPrivileged([{
  scheme: "cerakey",
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

function createWindow() {
  const window = new BrowserWindow({
    width: 1280, height: 850,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  return window.loadURL(origin + "/");
}

app.whenReady().then(async () => {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
  const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'none'; base-uri 'none'";
  await protocol.handle("cerakey", async request => {
    const url = new URL(request.url);
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    if (url.host !== "editor" || !(file === "/index.html" || /^\/assets\/[\w.-]+\.(js|css)$/.test(file))) {
      return new Response(null, { status: 404 });
    }
    try {
      const data = await readFile(path.join(__dirname, "web", file));
      return new Response(data, { headers: {
        "Content-Type": types[path.extname(file)], "Content-Security-Policy": policy,
      } });
    } catch {
      return new Response(null, { status: 404 });
    }
  });

  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((_contents, permission, requester) =>
    permission === "hid" && (requester === origin || requester === origin + "/"));
  ses.on("select-hid-device", async (event, { frame, deviceList }, select) => {
    event.preventDefault();
    const window = BrowserWindow.getAllWindows().find(w => w.webContents.mainFrame === frame);
    if (!window || frame.url !== origin + "/") return select();
    const buttons = deviceList.map(device => device.serialNumber
      ? `${device.name} (${device.serialNumber})` : device.name || "Keyboard");
    try {
      const { response } = await dialog.showMessageBox(window, {
        message: buttons.length ? "Select a keyboard" : "No matching keyboard found",
        detail: buttons.length ? "" : "Connect the keyboard by USB and try again.",
        buttons: [...buttons, buttons.length ? "Cancel" : "Close"],
        cancelId: buttons.length, defaultId: buttons.length,
      });
      select(deviceList[response]?.deviceId);
    } catch {
      select();
    }
  });
  await createWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) void createWindow(); });
});
app.on("window-all-closed", () => app.quit());
