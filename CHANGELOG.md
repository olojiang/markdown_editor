# Changelog

## Unreleased

### Fixed

- Fixed the packaged app white-screen startup failure caused by manual chunk splitting of Monaco internals, restoring Vite's default dynamic chunking so Monaco and Mermaid stay lazy-loaded.

### Changed

- **Heading dropdown with shortcut hints**: the format toolbar heading selector is now an icon button with a hover tooltip that opens a teleported dropdown menu showing body text and H1–H4 with each option's keyboard shortcut (`Cmd/Ctrl+Opt/Alt+0~4`), a check mark on the current heading level, and keyboard navigation. Shared popover positioning now clamps both the heading menu and the image asset picker inside the viewport.
- **Image asset picker**: the image asset selector now shows a compact preview of the selected image in the toolbar that opens a dropdown grid of all asset thumbnails, with each filename shown as a hover tooltip and the selected asset highlighted, instead of a filename-only list. The dropdown is teleported to the viewport and anchored to the trigger so toolbar overflow no longer clips it.
- **Borderless icon buttons**: icon buttons across the top bar, format toolbar, sidebar, tabs, preview controls, dialogs, and modals are now borderless with transparent resting states and hover, press, active, focus-visible, and disabled feedback. Segmented controls use soft pill containers, selects use lighter borders, and motion is disabled under `prefers-reduced-motion`.
- **Icon-first toolbar actions**: rich-text paste mode, image upload mode, bookmark scope, and file-search regex, run, and scope controls now use icon buttons with native tooltips instead of plain-text buttons.
- **Mermaid indicator overflow**: Mermaid diagram page indicators no longer cap at 280px when the preview toolbar has room, hide the native horizontal scrollbar, and keep the active indicator scrolled into view.
- **Canonical view state**: replaced per-tab `editorVisible` / `previewHidden` flags with a single `viewMode` (`editor` / `split` / `preview`) plus `previewFullscreen`. Legacy session files and flags are migrated automatically in the renderer, and Electron main preserves view fields during session normalization.
- **Deterministic fullscreen exits**: exiting fullscreen preview with `Cmd/Ctrl+E` goes to split and with `Cmd/Ctrl+P` goes to editor-only; `F11` restores the previous base layout. Entering fullscreen from editor-only no longer applies `preview-hidden`.
- **View shortcut handling**: `Cmd/Ctrl+E` and `Cmd/Ctrl+P` now ignore Alt/Shift-modified chords and match via `event.code` for macOS keyboard-layout compatibility. Removed the duplicate Electron `before-input-event` Cmd+E IPC path in favor of menu accelerators and renderer keydown.
- **Mermaid fullscreen fit**: enlarged Mermaid diagrams now scale to fill the available fullscreen viewport while preserving aspect ratio, instead of being capped at 1120px.
- **Tab bar overflow handling**: tabs now shrink from 120px down to 72px (64px inside groups) before overflowing. When they still overflow, the native horizontal scrollbar is hidden and replaced with icon-only left/right scroll buttons, an all-tabs menu, wheel horizontal scrolling, and automatic scrolling of the active tab into view.
- Tab close controls now use an SVG icon button with hover and focus states.
- Syntax highlighting now caches repeated code blocks with a bounded LRU cache and scans tokens without repeated slicing.
- Preview images are enhanced in place after rendering, avoiding a second DOM parse of the preview HTML.
- Refactored large renderer and Electron modules into focused composables and services for maintainability.

## 0.1.12

### Added

- **Per-tab editor width**: each tab now independently remembers its editor/preview split width. Tabs without a saved width fall back to the default.
- **Markdown formatting shortcuts**: 11 keyboard shortcuts for headings (H1–H4, body text), bold, italic, blockquote, code (inline/fenced), code block template, ordered list, and unordered list.
- **Format toolbar**: heading dropdown, bold, italic, quote, code, and list buttons for Markdown documents.
- **Sidebar file search**: full-text search across opened tabs or a folder on disk, with regex mode, exclude filters, and search history (last 20 queries).
- **Mac Alt-key compatibility**: formatting shortcuts use `event.code` matching so Option key combinations work correctly on macOS.
- **Plain-text chapter detection**: Chinese chapter patterns (第一章, 第1章) and numbered chapters in `.txt` files are detected for TOC navigation.
- **Per-file encoding memory**: once you select an encoding for a file, it is remembered across sessions (up to 100 files).
- **Expanded encoding support**: GB18030, GBK, Big5, Shift_JIS, Windows-1252, Latin-1 in addition to UTF-8 and UTF-16.
- **Cursor history navigation**: `Ctrl+[` / `Ctrl+]` to move backward/forward through cursor positions across files.
- **TOC heading navigation lock**: clicking a heading locks the active heading until you scroll away.

### Changed

- Extracted pure formatting functions into `editor-format.ts` with full unit test coverage (56 tests).
- Extracted renderer-side encoding utilities into `src/renderer/lib/text-encoding.ts`.
- Consolidated bookmark key functions into `session.ts` (DRY).
- Per-tab view state now includes `editorWidth` alongside `editorVisible`, `previewHidden`, and `previewFullscreen`.
- README rewritten to document previously-undocumented features: Save As / Save All, close tab, find next, insert link / insert table, reveal in folder, editor config dialog, TOC toggle, fullscreen preview (`F11`), help popover, auto file refresh, single-instance forwarding, bookmark gutter indicators, and rich-text paste toggle.
- Expanded keyboard shortcuts reference to cover all menu-defined shortcuts.

### Fixed

- `shift_jis` and other underscore-containing encoding names now correctly round-trip through normalization.
- Editor recovery and paste behavior made predictable: rich text and image paste modes no longer conflict.
- Scroll state no longer leaks between tabs when switching quickly.
- Local macOS signing updates no longer overwrite incorrect app bundles.

## 0.1.11

### Added

- Persistent bookmark navigation with bookmark manager dialog.
- Bookmark line indicators in the editor gutter.
- Controllable recent file history with LRU management.
- Editor history tracking for undo/redo across session restores.

### Fixed

- Manual edits protected from implicit auto-saves.
- Collapsed table of contents no longer shifts preview position.
- Rich clipboard structure preserved when pasting Markdown.

## 0.1.10

### Added

- Broadened document support: HTML, Text, and JSON files alongside Markdown.
- Live HTML preview via local static server for relative resource resolution.
- JSON formatting (2-space and compact modes).
- Vim mode integration with configurable keymaps.
- Mermaid diagram rendering with pan, zoom, fullscreen, and SVG/PNG/WebP export.
- Image asset management: paste, import, insert, delete, cloud upload.
- Code syntax highlighting in preview for JavaScript, TypeScript, Python, Shell, JSON.
- Three themes: Light, Dark, Eye-protection.
- Export as HTML and PDF.
- Session restore with full state recovery.
- Collapsible table of contents with heading search and active heading tracking.
- Search and replace within the editor.
- Multi-tab editing with drag-and-drop reordering.
- macOS DMG and Windows NSIS installer builds.
