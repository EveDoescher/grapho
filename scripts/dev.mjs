import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, readdirSync } from "node:fs";

const home = homedir();
const cargoBin = join(home, ".cargo", "bin");
const localToolchainRoot = join(home, ".local", "w64devkit");

const dynamicBins = [];
if (existsSync(localToolchainRoot)) {
  for (const entry of readdirSync(localToolchainRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const candidate = join(localToolchainRoot, entry.name, "bin");
      if (existsSync(candidate)) {
        dynamicBins.push(candidate);
      }
    }
  }
}

const extraPaths = [...dynamicBins, cargoBin].filter((p) => existsSync(p));
const pathKey =
  Object.keys(process.env).find((k) => k.toLowerCase() === "path") || "PATH";
const currentPath = process.env[pathKey] || "";

const env = {
  ...process.env,
  [pathKey]: [...extraPaths, currentPath].join(";"),
};

const mode = process.argv[2] === "build" ? "build" : "dev";
const tauriCliJs = join(
  process.cwd(),
  "node_modules",
  "@tauri-apps",
  "cli",
  "tauri.js"
);

const child = spawn(process.execPath, [tauriCliJs, mode], {
  stdio: "inherit",
  env,
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
