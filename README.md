# ROM Vault

Self-hosted ROM database with search, disk-usage stats, and URL import. Built for easy deployment on Coolify.

## Features
- Searchable ROM library with console filters
- URL importer that downloads ROM files from a page
- File explorer to upload and manage folders
- Saved sources for quick re-imports
- Disk usage and per-console storage breakdown
- Responsive, clean UI

## Quick start
1. Install dependencies
2. Start the server

The app serves the UI from `/public` and stores ROM files under `ROM_BASE_DIR`.

## Environment variables
- `PORT` (default: 3000)
- `ROM_BASE_DIR` (default: `./roms`)
- `ROM_INDEX_FILE` (default: `./roms/.romdb/index.json`)
- `ROM_EXTENSIONS` (default: common ROM extensions)

## Notes
You are responsible for ensuring you have the right to download and store ROMs.
