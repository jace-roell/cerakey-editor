# Cerakey Keyboard Editor

Use the editor to change Peak60 settings or assign keys on a wired ZEN75. The editor runs locally on your Mac or in your browser.

## Install the macOS app

Use Node.js 22.12 or later. From the project directory, run these commands. The first build downloads the desktop runtime.

```sh
npm install
npm run desktop:install
```

Open **Cerakey Keyboard Editor** from **Applications**. The installed app includes the editor and runs offline. Quit the app before you install an update.

To build and open the app from the project directory, run `npm run desktop`. To build a copy in `dist-desktop/`, run `npm run desktop:build`.
Before you connect a keyboard, close any other app or browser tab that uses it.

## Run the browser version

```sh
npm install
npm run dev
```

Open the local address shown by Vite in Chrome or Edge. USB access requires WebHID and a page served over HTTPS or from `localhost`.
Before you connect a keyboard, close other tabs that use it.

## Assign a key on the ZEN75

The editor also supports other single-layout VIA definitions with rectangular keys. USB access supports VIA protocol versions 11 and 12.

1. Click **Open layout or config…**.
2. Select the keyboard definition, such as `ZEN75.json`. The preview shows each key and its matrix address.
3. Connect the keyboard by USB.
4. Click **Connect and read**.
5. Select the matching keyboard. The editor reads its layers and key assignments.
6. Select a layer number above the keyboard.
7. Click the key to change. For multiple keys, hold Shift, Ctrl, or Command as you click each additional key.
8. Under **Key mapping**, select a category.
9. Select an assignment. To enter a numeric value, use **Enter a keycode** and then **Stage binding**.
10. Click the write button that shows the number of changes. Before the first write, the editor downloads a backup of the current keymap.

The editor reads back each changed assignment to verify the write. If a write fails, keep the editor open.
Reconnect the keyboard if necessary. Read the keyboard again to check which changes still need a write.

### Save or restore a keymap

**Export keymap** saves all layers, including pending changes. To restore a keymap that you saved with this editor, follow these steps.

1. Open the matching keyboard definition.
2. Click **Connect and read** to read the keyboard.
3. Use **Open file…** to select the keymap backup.
4. Review the pending changes.
5. Click the write button to apply the changes.

### Change ZEN75 lighting

Open **Lighting settings** to change the brightness, effect, speed, or color. The editor writes and verifies each change immediately.
Keymap backups contain key assignments only.

## Edit a Peak60 configuration

This is an independent project. The Peak60 file format and USB protocol come from the public Cerakey editor and can change.
Before you edit settings, save a backup from lab.cerakey.com or use **Export (encrypted)**. To restore that backup, import it at lab.cerakey.com.

1. Click **Read Peak60** to load the settings from a connected keyboard. To edit a file, open a `keyboard_config.json` export instead.
2. Change the settings or select a preset under **✨ Presets**.
3. If the editor shows **No keyboard**, click **Connect keyboard**.
4. Click **Write to keyboard…**.
5. Select **Only my changes** if the keyboard matches the configuration you started with. Otherwise, select **The whole file**.
6. Click **Start writing**.

To send each edit to the keyboard immediately, enable **Auto-write**. Auto-write pauses if an edit would remove the last Fn1 key.
If a write fails, click the status button to retry. Press Ctrl+Z to undo an edit. With auto-write enabled, the editor also writes the undo to the keyboard.

### Open or export an encrypted file

Cerakey uses a fixed passphrase for encrypted Peak60 files. Supply the passphrase when the editor prompts you.
The editor stores the passphrase in the desktop app or browser where you enter it. Use **Raw JSON** to change or clear the stored value.
USB access and plain JSON files work without a passphrase. Use **Export decrypted** to save a plain JSON file.

For local development, copy `.env.example` to `.env`. Set `VITE_CERAKEY_PASSPHRASE` in `.env`, then restart the development server.
A passphrase saved in the browser takes precedence. Before building a site for others, clear the build-time value.
Vite includes that value in the published JavaScript. Desktop builds always prompt for a passphrase when one is required and none is saved.

For Peak60 file fields and USB commands, see the [format reference](FORMAT.md).

## Build and test

`npm run build` checks the TypeScript types and creates a static site in `dist/`. Use `npm run preview` to serve the build locally.

Run `npm test` for the automated tests. The VIA simulator and interface tests run without a keyboard.
Some tests require local files. The test runner skips those tests when the files are unavailable.

| Optional test input | How to supply it |
| --- | --- |
| Decrypted Peak60 export | Set `CERAKEY_FIXTURE` to the file path, or place `keyboard_config (5).decrypted.json` in the project root. |
| Original ZEN75 definition | Set `CERAKEY_VIA_DEFINITION` to the file path. |
| Reference packet builders | Place the local reference module at `tests/official-reference.ts`. |
