const formatBytes = (bytes) => {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / 1024 ** idx).toFixed(idx >= 2 ? 2 : 0)} ${units[idx]}`;
};

const formatDate = (ms) => {
  if (!ms) return "—";
  return new Date(ms).toLocaleString();
};

const state = {
  roms: [],
  consoles: [],
  disk: null
};

const romTable = document.getElementById("romTable");
const consoleGrid = document.getElementById("consoleGrid");
const consoleSelect = document.getElementById("consoleSelect");
const searchInput = document.getElementById("searchInput");
const sortSelect = document.getElementById("sortSelect");
const refreshBtn = document.getElementById("refreshBtn");
const rescanBtn = document.getElementById("rescanBtn");
const romCount = document.getElementById("romCount");
const diskUsed = document.getElementById("diskUsed");
const diskMeta = document.getElementById("diskMeta");
const lastScan = document.getElementById("lastScan");
const baseDir = document.getElementById("baseDir");
const importBtn = document.getElementById("importBtn");
const importLog = document.getElementById("importLog");
const storageList = document.getElementById("storageList");
const importConsoleSelect = document.getElementById("importConsoleSelect");
const sourceConsole = document.getElementById("sourceConsole");
const sourceName = document.getElementById("sourceName");
const sourceUrl = document.getElementById("sourceUrl");
const addSourceBtn = document.getElementById("addSourceBtn");
const sourceList = document.getElementById("sourceList");
const runSourcesBtn = document.getElementById("runSourcesBtn");
const fileList = document.getElementById("fileList");
const filePath = document.getElementById("filePath");
const upBtn = document.getElementById("upBtn");
const newFolderBtn = document.getElementById("newFolderBtn");
const fileInput = document.getElementById("fileInput");
const uploadProgress = document.getElementById("uploadProgress");
const uploadBar = document.getElementById("uploadBar");
const uploadLabel = document.getElementById("uploadLabel");

const navButtons = document.querySelectorAll(".nav-btn");
const panels = {
  library: document.getElementById("panel-library"),
  files: document.getElementById("panel-files"),
  import: document.getElementById("panel-import"),
  status: document.getElementById("panel-status")
};

navButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    navButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    Object.values(panels).forEach((panel) => panel.classList.remove("panel-active"));
    panels[btn.dataset.panel].classList.add("panel-active");
  });
});

const fetchJSON = async (url, options) => {
  const res = await fetch(url, options);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed: ${res.status}`);
  }
  return res.json();
};

const renderRoms = () => {
  const filtered = state.roms;
  romTable.innerHTML = filtered
    .map(
      (rom) => `
        <div class="table-row">
          <div>${rom.name}</div>
          <div class="muted">${rom.console}</div>
          <div>${formatBytes(rom.size)}</div>
          <div class="muted">${formatDate(rom.mtimeMs)}</div>
        </div>
      `
    )
    .join("");
};

const renderConsoles = () => {
  consoleGrid.innerHTML = state.consoles
    .map(
      (c) => `
        <div class="console-card">
          <div class="console-title">${c.console}</div>
          <div class="console-meta">${c.count} ROMs · ${formatBytes(c.size)}</div>
        </div>
      `
    )
    .join("");

  const options = ['<option value="">All Consoles</option>']
    .concat(state.consoles.map((c) => `<option value="${c.console}">${c.console}</option>`))
    .join("");
  consoleSelect.innerHTML = options;

  const importOptions = ['<option value="">Select console</option>']
    .concat(state.consoles.map((c) => `<option value="${c.console}">${c.console}</option>`))
    .join("");
  importConsoleSelect.innerHTML = importOptions;
  sourceConsole.innerHTML = importOptions;
};

const renderStorageList = () => {
  storageList.innerHTML = state.consoles
    .map(
      (c) => `
        <div class="storage-item">
          <div>${c.console}</div>
          <div>${formatBytes(c.size)} · ${c.count} ROMs</div>
        </div>
      `
    )
    .join("");
};

const renderSources = (sources) => {
  sourceList.innerHTML = sources
    .map(
      (s) => `
        <div class="source-item">
          <div><strong>${s.name}</strong></div>
          <div class="muted">${s.url}</div>
          <div class="muted">Console: ${s.console}</div>
          <div class="source-actions">
            <button class="ghost" data-action="run" data-name="${s.name}">Run</button>
            <button class="ghost" data-action="delete" data-name="${s.name}">Delete</button>
          </div>
        </div>
      `
    )
    .join("");
};

let currentPath = "";

const loadFiles = async () => {
  const data = await fetchJSON(`/api/files?path=${encodeURIComponent(currentPath)}`);
  filePath.textContent = `/${data.path || ""}`;
  fileList.innerHTML = data.entries
    .map(
      (entry) => `
        <div class="file-row" data-name="${entry.name}" data-type="${entry.type}">
          <div class="name">
            ${entry.type === "dir" ? "📁" : "📄"} ${entry.name}
          </div>
          <div class="type">${entry.type}</div>
          <div class="muted">${entry.type === "file" ? formatBytes(entry.size) : ""}</div>
        </div>
      `
    )
    .join("");
};

fileList.addEventListener("click", (event) => {
  const row = event.target.closest(".file-row");
  if (!row) return;
  const type = row.dataset.type;
  const name = row.dataset.name;
  if (type !== "dir") return;
  currentPath = currentPath ? `${currentPath}/${name}` : name;
  loadFiles().catch(console.error);
});

upBtn.addEventListener("click", () => {
  if (!currentPath) return;
  const parts = currentPath.split("/").filter(Boolean);
  parts.pop();
  currentPath = parts.join("/");
  loadFiles().catch(console.error);
});

newFolderBtn.addEventListener("click", async () => {
  const name = prompt("New folder name");
  if (!name) return;
  const rel = currentPath ? `${currentPath}/${name}` : name;
  try {
    await fetchJSON("/api/folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: rel })
    });
    await loadFiles();
    await refreshAll();
  } catch (err) {
    alert(err.message);
  }
});

fileInput.addEventListener("change", async () => {
  if (!fileInput.files?.length) return;
  const form = new FormData();
  form.append("dir", currentPath);
  Array.from(fileInput.files).forEach((file) => form.append("files", file));
  uploadProgress.classList.remove("hidden");
  uploadBar.style.width = "0%";
  uploadLabel.textContent = "0%";
  try {
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/upload");
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.round((event.loaded / event.total) * 100);
        uploadBar.style.width = `${percent}%`;
        uploadLabel.textContent = `${percent}%`;
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Upload failed: ${xhr.status}`));
        }
      };
      xhr.onerror = () => reject(new Error("Upload failed"));
      xhr.send(form);
    });
    await loadFiles();
    await refreshAll();
  } catch (err) {
    alert(err.message);
  } finally {
    fileInput.value = "";
    uploadProgress.classList.add("hidden");
  }
});

const applyFilters = async () => {
  const params = new URLSearchParams();
  if (searchInput.value.trim()) params.set("q", searchInput.value.trim());
  if (consoleSelect.value) params.set("console", consoleSelect.value);
  if (sortSelect.value) params.set("sort", sortSelect.value);
  const data = await fetchJSON(`/api/roms?${params.toString()}`);
  state.roms = data.roms;
  renderRoms();
};

const refreshAll = async () => {
  const [disk, consoles, status, sources] = await Promise.all([
    fetchJSON("/api/disk"),
    fetchJSON("/api/consoles"),
    fetchJSON("/api/status"),
    fetchJSON("/api/sources")
  ]);
  state.disk = disk.disk;
  state.consoles = consoles.consoles;
  romCount.textContent = status.romCount;
  baseDir.textContent = status.baseDir;
  lastScan.textContent = status.lastScanAt ? new Date(status.lastScanAt).toLocaleString() : "—";
  diskUsed.textContent = formatBytes(state.disk.used);
  diskMeta.textContent = `${state.disk.usedPct}% · ${formatBytes(state.disk.free)} free`;
  renderConsoles();
  renderStorageList();
  renderSources(sources.sources || []);
  await applyFilters();
};

refreshBtn.addEventListener("click", applyFilters);
rescanBtn.addEventListener("click", async () => {
  rescanBtn.disabled = true;
  rescanBtn.textContent = "Scanning...";
  try {
    await fetchJSON("/api/scan", { method: "POST" });
    await refreshAll();
  } catch (err) {
    alert(err.message);
  } finally {
    rescanBtn.textContent = "Rescan";
    rescanBtn.disabled = false;
  }
});

searchInput.addEventListener("input", () => {
  clearTimeout(searchInput._timer);
  searchInput._timer = setTimeout(applyFilters, 200);
});

consoleSelect.addEventListener("change", applyFilters);
sortSelect.addEventListener("change", applyFilters);

importBtn.addEventListener("click", async () => {
  const url = document.getElementById("importUrl").value.trim();
  const manualConsole = document.getElementById("importConsole").value.trim();
  const consoleName = importConsoleSelect.value || manualConsole;
  const max = Number(document.getElementById("importMax").value || 50);
  if (!url || !consoleName) {
    importLog.textContent = "Please enter both a URL and a console folder.";
    return;
  }
  importBtn.disabled = true;
  importLog.textContent = "Import started...\n";
  try {
    const result = await fetchJSON("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, console: consoleName, max })
    });
    importLog.textContent += `Found ${result.totalFound} files.\n`;
    importLog.textContent += `Imported: ${result.imported.length}\n`;
    importLog.textContent += result.imported.map((r) => `+ ${r.file}`).join("\n") || "";
    if (result.skipped.length) {
      importLog.textContent += "\nSkipped:\n";
      importLog.textContent += result.skipped.map((r) => `- ${r.url} (${r.reason})`).join("\n");
    }
    await refreshAll();
  } catch (err) {
    importLog.textContent += `\nError: ${err.message}`;
  } finally {
    importBtn.disabled = false;
  }
});

addSourceBtn.addEventListener("click", async () => {
  const name = sourceName.value.trim();
  const url = sourceUrl.value.trim();
  const consoleName = sourceConsole.value;
  if (!name || !url || !consoleName) {
    alert("Please enter name, URL, and console.");
    return;
  }
  try {
    await fetchJSON("/api/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, url, console: consoleName })
    });
    sourceName.value = "";
    sourceUrl.value = "";
    await refreshAll();
  } catch (err) {
    alert(err.message);
  }
});

sourceList.addEventListener("click", async (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;
  const name = btn.dataset.name;
  const action = btn.dataset.action;
  if (action === "delete") {
    await fetchJSON(`/api/sources?name=${encodeURIComponent(name)}`, { method: "DELETE" });
    await refreshAll();
    return;
  }
  if (action === "run") {
    importLog.textContent = `Running source: ${name}\n`;
    const sources = await fetchJSON("/api/sources");
    const source = (sources.sources || []).find((s) => s.name === name);
    if (!source) return;
    try {
      const result = await fetchJSON("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: source.url, console: source.console, max: 50 })
      });
      importLog.textContent += `Imported ${result.imported.length} files.\n`;
      await refreshAll();
    } catch (err) {
      importLog.textContent += `Error: ${err.message}`;
    }
  }
});

runSourcesBtn.addEventListener("click", async () => {
  runSourcesBtn.disabled = true;
  importLog.textContent = "Running saved sources...\n";
  try {
    const sources = await fetchJSON("/api/sources");
    for (const source of sources.sources || []) {
      importLog.textContent += `\nSource: ${source.name}\n`;
      const result = await fetchJSON("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: source.url, console: source.console, max: 50 })
      });
      importLog.textContent += `Imported ${result.imported.length} files.\n`;
    }
    await refreshAll();
  } catch (err) {
    importLog.textContent += `\nError: ${err.message}`;
  } finally {
    runSourcesBtn.disabled = false;
  }
});

refreshAll().catch((err) => {
  console.error(err);
});

loadFiles().catch((err) => {
  console.error(err);
});
