// Shared helpers for the pack tools. No dependencies besides classic-level (LevelDB), which is resolved from this repo's
// node_modules first and from a local Foundry V14+ install (../FoundryVTT-Node-<version>) second.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PACKS_DIR = path.join(ROOT, "packs");
export const SRC_DIR = path.join(ROOT, "src");
export const PACKS = (() => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "module.json"), "utf8"));
  return manifest.packs.map(p => ({ name: p.name, path: path.join(ROOT, p.path) }));
})();

/**
 * Load classic-level. Foundry installs are tried oldest first: macOS blocks the native module of every new install until
 * it is allowed once, so the oldest one is the most likely to work already.
 */
export function loadClassicLevel() {
  const parent = path.join(ROOT, "..");
  const installs = fs.readdirSync(parent)
    .filter(name => Number(name.match(/^FoundryVTT-Node-(\d+)\./)?.[1]) >= 14)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map(name => path.join(parent, name));
  const problems = [];
  for ( const base of [ROOT, ...installs] ) {
    try {
      return createRequire(path.join(base, "package.json"))("classic-level").ClassicLevel;
    } catch ( err ) {
      const reason = err.code === "MODULE_NOT_FOUND" ? "not installed" : err.message.slice(0, 300);
      problems.push(`  ${base}: ${reason}`);
    }
  }
  throw new Error(`classic-level could not be loaded:\n${problems.join("\n")}\n`
    + "Run `npm install --no-save classic-level` in the repo, or keep a Foundry install next to it. If macOS blocked the "
    + "file, allow it in System Settings > Privacy & Security and try again.");
}

/**
 * Read every document of a pack from a temporary copy: opening a LevelDB rewrites its MANIFEST and log files, which are
 * tracked in git.
 * @returns {Promise<Map<string, object>>} database key -> document
 */
export async function readPack(ClassicLevel, packPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "niks-macros-pack-"));
  try {
    fs.cpSync(packPath, tmp, { recursive: true });
    const db = new ClassicLevel(tmp, { valueEncoding: "json" });
    const docs = new Map();
    for await ( const [key, doc] of db.iterator() ) docs.set(key, doc);
    await db.close();
    return docs;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A file-system-safe name: keeps spaces and most punctuation, replaces path separators and reserved characters. */
export function safeName(name) {
  return name.replace(/[/\\]/g, "-").replace(/[<>:"|?*]/g, "").replace(/\s+/g, " ").trim();
}

/** Stable JSON: keys in a fixed order so the files diff cleanly. */
export function stableJSON(value) {
  const sort = v => {
    if ( Array.isArray(v) ) return v.map(sort);
    if ( v && (typeof v === "object") ) return Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])]));
    return v;
  };
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}

/** Remove every file below `dir` (only inside this repo's src folder). */
export function clearDir(dir) {
  if ( !path.resolve(dir).startsWith(SRC_DIR + path.sep) ) throw new Error(`Refusing to clear ${dir}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}
