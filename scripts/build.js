/**
 * Packages the extension into dist/ (no dependencies, works on Windows/macOS/Linux):
 *   dist/game-currency-converter-<version>-chrome.zip   Chrome, Brave, Edge
 *   dist/game-currency-converter-<version>-firefox.zip  Firefox (manifest_firefox.json)
 *   dist/unpacked/                                  folder for "Load unpacked"
 *
 * Usage: node scripts/build.js
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const INCLUDE = ["manifest.json", "LICENSE", "NOTICE.md", "src"];

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const firefoxManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest_firefox.json"), "utf8"));
if (manifest.version !== firefoxManifest.version) {
  throw new Error(`Version mismatch: manifest.json ${manifest.version} vs manifest_firefox.json ${firefoxManifest.version}`);
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (pkg.version !== manifest.version) {
  throw new Error(`Version mismatch: package.json ${pkg.version} vs manifest.json ${manifest.version}`);
}

function listFiles(rel) {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).flatMap((name) => listFiles(path.join(rel, name)));
}

/** Every file referenced by the manifest must exist (catches typos before release). */
function checkManifestFiles(m) {
  const refs = [
    ...Object.values(m.icons || {}),
    m.action?.default_popup,
    m.options_ui?.page,
    m.background?.service_worker,
    ...(m.background?.scripts || []),
    ...(m.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
    ...(m.web_accessible_resources || []).flatMap((w) => w.resources.filter((r) => !r.includes("*"))),
  ].filter(Boolean);
  const missing = refs.filter((r) => !fs.existsSync(path.join(ROOT, r)));
  if (missing.length) throw new Error(`Manifest references missing files: ${missing.join(", ")}`);
}

/* ---- minimal ZIP writer (deflate) ---- */

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  // Fixed timestamp => byte-identical builds from identical sources.
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1;
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, "/"), "utf8");
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, compressed);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cdBuf, end]);
}

/* ---- build ---- */

checkManifestFiles(manifest);
checkManifestFiles(firefoxManifest);

const files = INCLUDE.flatMap(listFiles)
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => !/(^|\/)(\.DS_Store|Thumbs\.db)$/.test(f))
  .sort();

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const base = `game-currency-converter-${manifest.version}`;
const read = (f) => fs.readFileSync(path.join(ROOT, f));

const chrome = files.map((name) => ({ name, data: read(name) }));
fs.writeFileSync(path.join(DIST, `${base}-chrome.zip`), zip(chrome));

const firefox = files.map((name) => ({
  name,
  data: name === "manifest.json" ? read("manifest_firefox.json") : read(name),
}));
fs.writeFileSync(path.join(DIST, `${base}-firefox.zip`), zip(firefox));

for (const name of files) {
  const out = path.join(DIST, "unpacked", name);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(path.join(ROOT, name), out);
}

for (const f of fs.readdirSync(DIST).filter((f) => f.endsWith(".zip"))) {
  console.log(`dist/${f}  ${(fs.statSync(path.join(DIST, f)).size / 1024).toFixed(1)} KB`);
}
console.log(`dist/unpacked/  (${files.length} files)  version ${manifest.version}`);
