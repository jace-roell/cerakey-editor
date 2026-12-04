import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { copyFile, lstat, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const name = "Cerakey Keyboard Editor";
const bundleId = "com.cerakey-editor.desktop";
const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const action = process.argv[2];
if (process.platform !== "darwin") throw Error("Build the desktop app on macOS.");
if (!["build", "launch", "install"].includes(action)) throw Error("Select build, launch, or install.");

async function install(bundle) {
  const target = path.join("/Applications", path.basename(bundle));
  const current = await lstat(target).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (current) {
    const info = path.join(target, "Contents/Info.plist");
    const id = execFileSync("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", info], { encoding: "utf8" });
    if (!current.isDirectory() || id.trim() !== bundleId) throw Error(`Another app uses ${target}.`);
  }
  const staging = await mkdtemp("/Applications/.cerakey-install-");
  const next = path.join(staging, "next.app");
  const previous = path.join(staging, "previous.app");
  let keepPrevious = false;
  try {
    execFileSync("/usr/bin/ditto", [bundle, next]);
    if (current) await rename(target, previous);
    try {
      await rename(next, target);
    } catch (error) {
      if (current) {
        keepPrevious = true;
        await rename(previous, target);
        keepPrevious = false;
      }
      throw error;
    }
  } finally {
    // Keep the previous app if the new installation and the recovery both fail.
    if (!keepPrevious) await rm(staging, { recursive: true });
  }
  console.log(`Installed ${target}`);
}

const source = await mkdtemp(path.join(tmpdir(), "cerakey-desktop-"));
try {
  await build({
    root, publicDir: false, envFile: false,
    define: { "import.meta.env.VITE_CERAKEY_PASSPHRASE": '""' },
    build: { outDir: path.join(source, "web"), emptyOutDir: true },
  });
  await copyFile(path.join(root, "desktop/main.cjs"), path.join(source, "main.cjs"));
  await writeFile(path.join(source, "package.json"), JSON.stringify({
    name: pkg.name, productName: name, version: pkg.version, main: "main.cjs",
  }));
  const [output] = await packager({
    dir: source, out: path.join(root, "dist-desktop"), name, appBundleId: bundleId,
    electronVersion: pkg.devDependencies.electron, platform: "darwin", arch: process.arch,
    overwrite: true, asar: true, prune: false,
    osxSign: {
      identity: "-", identityValidation: false, continueOnError: false,
      // An ad hoc signature has no team ID for macOS library validation.
      optionsForFile: () => ({ hardenedRuntime: false, timestamp: "none" }),
    },
  });
  const bundle = path.join(output, name + ".app");
  console.log(`Built ${bundle}`);
  if (action === "install") await install(bundle);
  if (action === "launch") execFileSync("/usr/bin/open", [bundle]);
} finally {
  await rm(source, { recursive: true });
}
