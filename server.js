import express from "express";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import Busboy from "busboy";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const ROM_BASE_DIR = path.resolve(process.env.ROM_BASE_DIR || path.join(__dirname, "roms"));
const INDEX_DIR = path.join(ROM_BASE_DIR, ".romdb");
const INDEX_FILE = process.env.ROM_INDEX_FILE || path.join(INDEX_DIR, "index.json");
const SOURCES_FILE = path.join(INDEX_DIR, "sources.json");

const ALLOWED_EXT = new Set(
  (process.env.ROM_EXTENSIONS ||
    "zip,7z,rar,bin,cue,iso,chd,nes,sfc,smc,gb,gbc,gba,nds,3ds,n64,z64,v64,gen,md,sms,gg,pce,wad,wbfs")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

let romIndex = [];
let lastScanAt = null;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function isAllowedRom(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return ALLOWED_EXT.has(ext);
}

function getConsoleFromPath(fullPath) {
  const rel = path.relative(ROM_BASE_DIR, fullPath);
  const parts = rel.split(path.sep).filter(Boolean);
  return parts.length > 1 ? parts[0] : "root";
}

async function ensureIndexDir() {
  await fsp.mkdir(INDEX_DIR, { recursive: true });
}

async function loadIndexFromDisk() {
  try {
    const raw = await fsp.readFile(INDEX_FILE, "utf8");
    const data = JSON.parse(raw);
    romIndex = Array.isArray(data?.roms) ? data.roms : [];
    lastScanAt = data?.lastScanAt || null;
  } catch {
    romIndex = [];
    lastScanAt = null;
  }
}

async function saveIndexToDisk() {
  await ensureIndexDir();
  const payload = JSON.stringify({ roms: romIndex, lastScanAt }, null, 2);
  await fsp.writeFile(INDEX_FILE, payload, "utf8");
}

function resolveSafePath(rel = "") {
  const target = path.resolve(ROM_BASE_DIR, rel);
  const base = ROM_BASE_DIR.endsWith(path.sep) ? ROM_BASE_DIR : `${ROM_BASE_DIR}${path.sep}`;
  if (target !== ROM_BASE_DIR && !target.startsWith(base)) {
    throw new Error("invalid_path");
  }
  return target;
}

async function loadSources() {
  try {
    const raw = await fsp.readFile(SOURCES_FILE, "utf8");
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function saveSources(sources) {
  await ensureIndexDir();
  await fsp.writeFile(SOURCES_FILE, JSON.stringify(sources, null, 2), "utf8");
}

async function scanDirRecursive(dir, results) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".romdb") continue;
      await scanDirRecursive(fullPath, results);
      continue;
    }
    if (!entry.isFile() || !isAllowedRom(fullPath)) continue;
    const stat = await fsp.stat(fullPath);
    const rel = path.relative(ROM_BASE_DIR, fullPath);
    results.push({
      name: path.basename(fullPath),
      path: rel,
      console: getConsoleFromPath(fullPath),
      size: stat.size,
      mtimeMs: stat.mtimeMs
    });
  }
}

async function scanAllRoms() {
  await fsp.mkdir(ROM_BASE_DIR, { recursive: true });
  const results = [];
  await scanDirRecursive(ROM_BASE_DIR, results);
  romIndex = results.sort((a, b) => a.name.localeCompare(b.name));
  lastScanAt = new Date().toISOString();
  await saveIndexToDisk();
  return romIndex;
}

function filterAndSortRoms(query) {
  const q = (query.q || "").trim().toLowerCase();
  const consoleFilter = (query.console || "").trim();
  const sort = (query.sort || "name").toLowerCase();
  const order = (query.order || "asc").toLowerCase();

  let items = romIndex;
  if (consoleFilter) {
    items = items.filter((r) => r.console === consoleFilter);
  }
  if (q) {
    items = items.filter((r) => r.name.toLowerCase().includes(q));
  }

  const dir = order === "desc" ? -1 : 1;
  items = [...items].sort((a, b) => {
    if (sort === "size") return dir * (a.size - b.size);
    if (sort === "mtime") return dir * (a.mtimeMs - b.mtimeMs);
    return dir * a.name.localeCompare(b.name);
  });

  return items;
}

async function getFolderSize(dir) {
  let total = 0;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await getFolderSize(fullPath);
    } else if (entry.isFile()) {
      const stat = await fsp.stat(fullPath);
      total += stat.size;
    }
  }
  return total;
}

async function getConsoleStats() {
  const consoles = [];
  await fsp.mkdir(ROM_BASE_DIR, { recursive: true });
  const entries = await fsp.readdir(ROM_BASE_DIR, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name === ".romdb") continue;
    const fullPath = path.join(ROM_BASE_DIR, entry.name);
    const size = await getFolderSize(fullPath);
    const count = romIndex.filter((r) => r.console === entry.name).length;
    consoles.push({ console: entry.name, size, count });
  }
  return consoles.sort((a, b) => a.console.localeCompare(b.console));
}

async function getDiskStats() {
  let total = 0;
  let free = 0;
  try {
    const statfs = await fsp.statfs(ROM_BASE_DIR);
    total = statfs.bsize * statfs.blocks;
    free = statfs.bsize * statfs.bfree;
  } catch {
    total = 0;
    free = 0;
  }
  const used = total > 0 ? total - free : 0;
  const usedPct = total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
  return { total, free, used, usedPct };
}

function extractLinks(html, baseUrl) {
  const hrefs = new Set();
  const regex = /href=["']([^"'#]+)["']/gi;
  let match;
  while ((match = regex.exec(html))) {
    try {
      const url = new URL(match[1], baseUrl);
      if (url.protocol === "http:" || url.protocol === "https:") {
        hrefs.add(url.toString());
      }
    } catch {
      // ignore invalid URLs
    }
  }
  return [...hrefs];
}

function getFileNameFromUrl(url) {
  try {
    const u = new URL(url);
    const name = path.basename(decodeURIComponent(u.pathname));
    return name || null;
  } catch {
    return null;
  }
}

async function downloadFile(url, targetPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to download: ${res.status}`);
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  const body = res.body;
  if (!body) throw new Error("No response body");
  const nodeStream = Readable.fromWeb(body);
  await pipeline(nodeStream, fs.createWriteStream(targetPath));
}

async function importFromUrl({ url, consoleName, max }) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch URL: ${res.status}`);
  const html = await res.text();
  const links = extractLinks(html, url)
    .filter((link) => {
      const ext = path.extname(new URL(link).pathname).slice(1).toLowerCase();
      return ALLOWED_EXT.has(ext);
    })
    .slice(0, max);

  const imported = [];
  const skipped = [];
  for (const link of links) {
    const fileName = getFileNameFromUrl(link);
    if (!fileName) {
      skipped.push({ url: link, reason: "invalid_filename" });
      continue;
    }
    const targetPath = path.join(ROM_BASE_DIR, consoleName, fileName);
    try {
      await fsp.access(targetPath);
      skipped.push({ url: link, reason: "exists" });
      continue;
    } catch {
      // ok to download
    }
    try {
      await downloadFile(link, targetPath);
      imported.push({ url: link, file: fileName });
    } catch (err) {
      skipped.push({ url: link, reason: String(err.message || err) });
    }
  }

  if (imported.length > 0) {
    await scanAllRoms();
  }
  return { imported, skipped, totalFound: links.length };
}

async function listFiles(relPath) {
  const dirPath = resolveSafePath(relPath);
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    if (relPath === "" && entry.name === ".romdb") continue;
    const fullPath = path.join(dirPath, entry.name);
    const stat = await fsp.stat(fullPath);
    items.push({
      name: entry.name,
      type: entry.isDirectory() ? "dir" : "file",
      size: stat.size,
      mtimeMs: stat.mtimeMs
    });
  }
  return items.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

async function createFolder(relPath) {
  const target = resolveSafePath(relPath);
  await fsp.mkdir(target, { recursive: true });
}

async function getUniquePath(dirPath, fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  const ext = path.extname(fileName);
  let candidate = path.join(dirPath, fileName);
  let counter = 1;
  while (true) {
    try {
      await fsp.access(candidate);
      candidate = path.join(dirPath, `${base}_${counter}${ext}`);
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

app.get("/api/roms", (req, res) => {
  res.json({ roms: filterAndSortRoms(req.query) });
});

app.get("/api/consoles", async (req, res) => {
  const consoles = await getConsoleStats();
  res.json({ consoles });
});

app.get("/api/disk", async (req, res) => {
  const disk = await getDiskStats();
  const consoles = await getConsoleStats();
  res.json({ disk, consoles });
});

app.get("/api/status", (req, res) => {
  res.json({
    romCount: romIndex.length,
    lastScanAt,
    baseDir: ROM_BASE_DIR
  });
});

app.post("/api/scan", async (req, res) => {
  const roms = await scanAllRoms();
  res.json({ roms, lastScanAt });
});

app.post("/api/import", async (req, res) => {
  const { url, console: consoleName, max } = req.body || {};
  if (!url || !consoleName) {
    res.status(400).json({ error: "url and console are required" });
    return;
  }
  const safeConsole = String(consoleName).replace(/[\\\/]/g, "").trim();
  if (!safeConsole) {
    res.status(400).json({ error: "invalid console name" });
    return;
  }
  const limit = Math.min(Number(max) || 50, 200);
  try {
    const result = await importFromUrl({ url, consoleName: safeConsole, max: limit });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get("/api/files", async (req, res) => {
  const relPath = (req.query.path || "").toString();
  try {
    const entries = await listFiles(relPath);
    res.json({ path: relPath, entries });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post("/api/folders", async (req, res) => {
  const { path: relPath } = req.body || {};
  if (!relPath) {
    res.status(400).json({ error: "path is required" });
    return;
  }
  try {
    await createFolder(relPath);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.post("/api/upload", async (req, res) => {
  const busboy = Busboy({ headers: req.headers });
  const uploads = [];
  const skipped = [];
  let targetDir = "";

  busboy.on("field", (name, value) => {
    if (name === "dir") targetDir = value || "";
  });

  busboy.on("file", (name, file, info) => {
    if (name !== "files") {
      file.resume();
      return;
    }
    const { filename } = info;
    const safeName = path.basename(filename);
    let writeStream;
    file.pause();
    file.on("limit", () => {
      skipped.push({ file: safeName, reason: "limit" });
    });
    file.on("end", () => {
      if (writeStream) writeStream.end();
    });
    try {
      const targetDirPath = resolveSafePath(targetDir);
      fsp.mkdir(targetDirPath, { recursive: true })
        .then(() => getUniquePath(targetDirPath, safeName))
        .then((uniquePath) => {
          writeStream = fs.createWriteStream(uniquePath);
          file.pipe(writeStream);
          uploads.push({ file: path.basename(uniquePath), dir: targetDir });
          file.resume();
        })
        .catch((err) => {
          skipped.push({ file: safeName, reason: String(err.message || err) });
          file.resume();
        });
    } catch (err) {
      skipped.push({ file: safeName, reason: String(err.message || err) });
      file.resume();
    }
  });

  busboy.on("finish", async () => {
    if (uploads.length > 0) {
      await scanAllRoms();
    }
    res.json({ uploaded: uploads, skipped });
  });

  req.pipe(busboy);
});

app.get("/api/sources", async (req, res) => {
  const sources = await loadSources();
  res.json({ sources });
});

app.post("/api/sources", async (req, res) => {
  const { name, url, console: consoleName } = req.body || {};
  if (!name || !url || !consoleName) {
    res.status(400).json({ error: "name, url, and console are required" });
    return;
  }
  const sources = await loadSources();
  sources.push({ name: String(name), url: String(url), console: String(consoleName) });
  await saveSources(sources);
  res.json({ sources });
});

app.delete("/api/sources", async (req, res) => {
  const { name } = req.query || {};
  if (!name) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  const sources = await loadSources();
  const filtered = sources.filter((s) => s.name !== name);
  await saveSources(filtered);
  res.json({ sources: filtered });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

async function start() {
  await loadIndexFromDisk();
  if (romIndex.length === 0) {
    await scanAllRoms();
  }
  app.listen(PORT, () => {
    console.log(`ROM DB running on port ${PORT}`);
    console.log(`ROM base dir: ${ROM_BASE_DIR}`);
  });
}

start();
