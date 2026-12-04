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

## Edit a ZEN75 configuration

The ZEN75 uses the same editor toolbar and read/edit/write flow as the Peak60. Its tabs show presets, key mapping, supported lighting settings, Raw JSON, and macros when the firmware reports macro storage. Actuation, Rapid Trigger, and Peak60 advanced-key settings are omitted. VIA layers are numbered as reported by the keyboard; there is no separate Windows/Mac selector.

The editor also supports other single-layout VIA definitions with rectangular keys. USB access supports VIA protocol versions 11 and 12.

1. Set the ZEN75 to wired mode and plug it in over USB.
2. Click **Connect keyboard** or **Read from keyboard**, then choose the ZEN75. Its [published VIA layout](https://drive.google.com/file/d/11W_VxQ6CNzMBq3MlwxgEIBDZpndku19R/view) is built in and the editor reads the settings when it first connects. To use another VIA definition or a custom ZEN75 layout, import it through **Open file…**.
3. Select a layer above the keyboard.
4. Click a key to change. For multiple keys, hold Shift, Ctrl, or Command as you click each additional key.
5. Under **Keymap**, select a category and assignment. Numeric keycodes are available under **Enter a keycode**.
6. Under **Lighting**, change any available controls. These changes are staged just like key assignments.
7. Click **Write to keyboard…**, choose **Only my changes** or **The whole configuration**, then **Start writing**.

Enable **Auto-write** to send each edit immediately. **Undo** or Ctrl/Command+Z restores an edit; with Auto-write enabled, the undo is written too. Before the first write, the editor downloads a backup of the settings it read. Each write is read back to verify it.

If a write fails, close the write dialog, keep the editor open, and reconnect if necessary. Read the keyboard again to check pending changes, then retry the write. Pending key, lighting, and macro edits survive a reread.

### Save or restore settings

**Export configuration** saves all layers, loaded macro storage, and available lighting settings, including pending changes. To restore an export, connect and read the matching keyboard, open the backup using **Open file…**, review the changes, and write them. Older keymap-only backups still work.

### ZEN75 presets

Open **✨ Presets** to apply compatible keymap and lighting settings. Caps Lock/Ctrl presets affect the selected layer. Select a non-base layer to add Vim or WASD arrows at the corresponding base-layer key positions. Lighting presets appear only for controls that were loaded; solid-color themes require a declared solid effect. Every preset can be undone and uses the normal write controls.

These presets use VIA bindings and the keyboard's declared lighting controls. Peak60 actuation presets and per-key color themes cannot be sent through these controls.

### ZEN75 macros

Read the keyboard first. The editor queries its VIA macro slot count and shared storage size. If the firmware reports usable storage, **Macros** appears; otherwise the read status explains why it is unavailable.

1. Select a macro slot such as **M0**.
2. Append text or add key taps, key down/up actions, and delays. Edit, reorder, or remove actions in the table.
3. Select the key or keys that should trigger it, then click **Assign M0 to selected keys**.
4. Write the configuration, or use Auto-write. Undo also works for macro edits.

Text supports ASCII, tabs, and newlines, and follows the host keyboard layout. Delays range from 0 to 9999 ms. Slots share the storage reported by the keyboard, so the editor rejects sequences that do not fit. VIA macros play once per key press; Peak60's repeat and special playback modes are not exposed by this interface.

Macro writes pause playback while the shared buffer is updated and verify every chunk. If a write fails, reread and retry with the editor open. Pending edits remain available. Playback resumes after a successful write. Commands the action editor cannot decode are preserved in backups and Raw JSON.

The implementation follows the [VIA macro transport](https://github.com/the-via/app/blob/master/src/utils/keyboard-api.ts) and [VIA 11/12 macro encoding](https://github.com/the-via/app/blob/master/src/utils/macro-api/macro-api.v11.ts).

### ZEN75 Raw JSON

**Raw JSON** edits the VIA configuration used by this editor, including layers, lighting, and loaded macro bytes. **Apply JSON** validates and stages changes; **Reload JSON** discards unapplied text. Keyboard identity, matrix dimensions, layer count, protocol, and macro storage size must match the open configuration. Unused matrix slots cannot be remapped. A failed validation leaves the draft unchanged.

The VIA format differs from Peak60's `keyboard_config.json`; copying Peak60 fields into it cannot add firmware features. Older keymap-only VIA backups remain supported and leave existing macros unchanged when imported into a read configuration.

## Preview presets and lighting

In **Presets**, select **Preview** to see what will change on the main keyboard. In **Lighting**, select an effect tile to try it on the same keyboard. Reactive previews simulate occasional key presses. Use **Pause** to stop the motion.

Previews run in the browser and approximate the firmware effects. **Apply preset** or **Use effect** stages the settings and follows the normal write or Auto-write flow.

## Test without a keyboard

1. Expand **Developer mode** beneath the toolbar.
2. Choose **Peak60** or **ZEN75**.
3. Click **Load simulated keyboard**.

Both simulated keyboards support reading, editing, writing, Auto-write, undo, and disconnect/reconnect. The ZEN75 demo includes presets, Raw JSON, and simulated macro storage. Settings stay in memory across simulated reconnects. Loading a new simulated keyboard or reloading the page resets them. A banner identifies developer mode; USB access is never used while it is active. Its Auto-write preference is separate from hardware mode.

The ZEN75 demo uses the same physical layout as the wired keyboard, with sample bindings. To test a custom layout, open its VIA definition in developer mode, then click **Read from keyboard** to load simulated settings.

Click **Exit developer mode** to return to hardware use. Unwritten edits prompt before switching or exiting. Simulation exercises the editor and packet handling; it does not verify real keyboard firmware behavior.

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
