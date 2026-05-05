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

const navButtons = document.querySelectorAll(".nav-btn");
const panels = {
  library: document.getElementById("panel-library"),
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
  const [disk, consoles, status] = await Promise.all([
    fetchJSON("/api/disk"),
    fetchJSON("/api/consoles"),
    fetchJSON("/api/status")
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
  const consoleName = document.getElementById("importConsole").value.trim();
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

refreshAll().catch((err) => {
  console.error(err);
});
