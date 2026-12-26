<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { createThrottle } from '@/renderer/lib/throttle';
import MarkdownMonacoEditor from '@/renderer/components/MarkdownMonacoEditor.vue';
import FileTree from '@/renderer/components/FileTree.vue';
import SearchPanel from '@/renderer/components/SearchPanel.vue';
import TocTree from '@/renderer/components/TocTree.vue';
import {
  buildDocumentHeadingTree,
  documentKindFromFileName,
  documentLabel,
  formatJsonDocument,
  htmlToMarkdown,
  isPreviewableDocumentKind,
  monacoLanguageForDocument,
  renderDocumentPreview,
  supportedDocumentExtensions,
  type DocumentKind,
} from '@/renderer/lib/document';
import {
  headingLevelOfLine,
  setLineHeading,
  toggleBold,
  toggleCodeBlock,
  toggleItalic,
  toggleOrderedList,
  toggleQuote,
  toggleUnorderedList,
  type FormatResult,
  type HeadingLevel,
} from '@/renderer/lib/editor-format';
import { countTextMatches, findAllMatches, findNextMatch, findPreviousMatch, replaceAllMatches } from '@/renderer/lib/editor-search';
import { highlightPreviewSearch } from '@/renderer/lib/preview-search';
import { resolveFormatShortcut, type FormatShortcutAction } from '@/renderer/lib/editor-shortcut';
import { parseEditorConfig } from '@/renderer/lib/editorConfig';
import { formatFileModifiedTime, formatFileSize } from '@/renderer/lib/format';
import {
  headingElementSelector,
  previewHeadingScrollTarget,
  resolveActiveHeadingId,
  resolveActiveHeadingIdFromSourceLine,
  shouldBlockActiveHeadingUpdate,
  tocScrollTarget,
} from '@/renderer/lib/heading-scroll';
import { clampContextMenuPosition } from '@/renderer/lib/context-menu';
import {
  normalizeViewState,
  resolveEffectiveView,
  toggleEditorView,
  togglePreviewFullscreenView,
  togglePreviewView,
  type ViewContext,
  type ViewMode,
  type ViewState,
} from '@/renderer/lib/view-mode';
import { rendererLog } from '@/renderer/lib/logger';
import {
  createTabGroup,
  moveTabToGroup,
  removeTabFromGroups,
  toggleTabGroup,
  type TabGroup,
} from '@/renderer/lib/tab-groups';
import {
  computeTabOverflowState,
  nextTabScrollLeft,
  NO_TAB_OVERFLOW,
  sameTabOverflowState,
  tabScrollLeftForWheel,
  type TabOverflowState,
} from '@/renderer/lib/tab-overflow';
import { loadWorkspacePreferences, saveWorkspacePreferences } from '@/renderer/lib/workspace-preferences';
import {
  filterWorkspaceEntries,
  type SortDirection,
  type WorkspaceEntryKind,
  type WorkspaceSortKey,
  type WorkspaceTreeFilter,
} from '@/renderer/lib/workspace-tree';
import {
  filterHeadingTree,
  type HeadingNode,
} from '@/renderer/lib/markdown';
import { makeMarkdownTablesResizable } from '@/renderer/lib/markdown-table-layout';
import {
  addFileScrollPosition,
  addRecentFile,
  bookmarkFileKey,
  bookmarkTargetKey,
  createDefaultSession,
  findFileEncoding,
  findFileScrollPosition,
  mergeSession,
  normalizeBookmarks,
  normalizeFileEncodings,
  normalizeRecentFiles,
  normalizeSession,
  renameSessionFileReferences,
  rememberFileEncoding,
  removeRecentFile,
  tabIdForPath,
  type BookmarkViewMode,
  type MarkdownBookmark,
  type MarkdownSession,
  type ThemeMode,
} from '@/renderer/lib/session';
import {
  defaultTextEncoding,
  encodingIpcArgument,
  normalizeTextEncoding,
  textEncodingLabel,
  textEncodingOptions,
  type TextEncoding,
} from '@/renderer/lib/text-encoding';

interface MarkdownFile {
  path: string | null;
  name: string;
  content: string;
  encoding?: string;
  size?: number;
  modifiedAt?: number;
}

interface ScrollAnchor {
  line: number;
  top: number;
}

interface OpenTab {
  id: string;
  file: MarkdownFile;
  source: string;
  lastSavedContent: string;
  scrollTop: number;
  editorScrollTop: number;
  previewScrollTop: number;
  tocScrollTop: number;
  cursorPosition: CursorPosition;
  activeHeadingId: string;
  collapsedHeadingIds: string[];
  viewMode: ViewMode;
  previewFullscreen: boolean;
  editorWidth: number;
}

interface TabContextMenu {
  tabId: string;
  x: number;
  y: number;
}

type TabBarItem = { type: 'tab'; tab: OpenTab; index: number } | { type: 'group'; group: TabGroup };

interface RenameFileDialog {
  filePath: string;
  tabId?: string;
  name: string;
  error: string;
  isRenaming: boolean;
}

interface WorkspaceFileContextMenu {
  path: string;
  name: string;
  x: number;
  y: number;
}

interface HelpItem {
  label: string;
  shortcut: string;
  detail: string;
}

interface HelpGroup {
  title: string;
  items: HelpItem[];
}

interface RecentFileOption {
  path: string;
  label: string;
}

interface CloudUploadDialog {
  file: TempImageAsset;
  appId: string;
  subDir: string;
  linkName: string;
  error: string;
  isUploading: boolean;
  insertionRange: EditorInsertionRange;
}

interface EditorInsertionRange {
  start: number;
  end: number;
  scrollTop: number;
}

interface MonacoPasteEvent {
  clipboardEvent?: ClipboardEvent;
  range: {
    end: number;
    start: number;
  };
}

interface PasteShortcutEvent {
  preventDefault(): void;
  stopPropagation(): void;
}

interface CursorPosition {
  column: number;
  lineNumber: number;
}

interface CursorHistoryEntry extends CursorPosition {
  fileName: string;
  filePath: string | null;
  tabId: string;
}

interface BookmarkListItem extends MarkdownBookmark {
  searchableText: string;
}

interface SearchMatchRange {
  end: number;
  start: number;
  term: string;
}

interface EditorSurface {
  focus(): void;
  getCursorPosition(): CursorPosition;
  getElement(): HTMLElement | null;
  getLinePositionAtScrollTop?(scrollTop: number): number | null;
  getLineScrollTop(lineNumber: number): number | null;
  getMaxScrollTop(): number;
  getScrollTop(): number;
  getSelectionRange(): { start: number; end: number };
  redo(): void;
  replaceRange(replacement: string, options: { end: number; scrollTop: number; start: number; selectionEndOffset: number; selectionStartOffset: number }): void;
  setCursorPosition(position: CursorPosition, options?: { focus?: boolean }): void;
  setScrollTop(value: number): void;
  setSelectionRange(start: number, end: number): void;
  undo(): void;
}

type VimCommand = 'write' | 'write-quit' | 'quit' | 'force-quit';

interface ActiveMermaidDiagram {
  container: HTMLElement;
  html: string;
  title: string;
  scale: number;
  x: number;
  y: number;
  dragPointerId: number | null;
  dragStartX: number;
  dragStartY: number;
}

interface ActiveImagePreview {
  src: string;
  title: string;
  filename: string;
  scale: number;
  x: number;
  y: number;
  dragPointerId: number | null;
  dragStartX: number;
  dragStartY: number;
}

type MermaidExportFormat = 'svg' | 'png' | 'webp';
type ImageUploadMode = 'local' | 'cloud';
const icons = {
  archive: 'M21 8v13H3V8 M1 3h22v5H1z M10 12h4',
  bookmark: 'M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z',
  bookOpen: 'M2 4.5A3 3 0 0 1 5 3h5v18H5a3 3 0 0 0-3 3V4.5z M22 4.5A3 3 0 0 0 19 3h-5v18h5a3 3 0 0 1 3 3V4.5z',
  check: 'm5 12 4 4L19 6',
  close: 'M18 6 6 18 M6 6l12 12',
  chevronDown: 'm6 9 6 6 6-6',
  chevronUp: 'm18 15-6-6-6 6',
  chevronLeft: 'm15 18-6-6 6-6',
  chevronRight: 'm9 18 6-6-6-6',
  code: 'm16 18 6-6-6-6 M8 6l-6 6 6 6',
  columns: 'M3 5h18 M3 12h18 M3 19h18 M8 5v14 M16 5v14',
  copy: 'M8 8h12v13H8z M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3',
  cloudUpload: 'M16 16l-4-4-4 4 M12 12v9 M20 17.6A5 5 0 0 0 18 8h-1.3A7 7 0 1 0 5.1 15.8',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
  edit: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z',
  expand: 'M8 3H5a2 2 0 0 0-2 2v3 M16 3h3a2 2 0 0 1 2 2v3 M8 21H5a2 2 0 0 1-2-2v-3 M16 21h3a2 2 0 0 0 2-2v-3',
  externalLink: 'M15 3h6v6 M10 14 21 3 M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  fileText: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8 M8 9h2',
  folder: 'M3 7h5l2 2h11v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V5a2 2 0 0 1 2-2h4l2 2h4',
  folderPlus: 'M3 7h5l2 2h11v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V5a2 2 0 0 1 2-2h4l2 2h4 M15 12v6 M12 15h6',
  folderMinus: 'M3 7h5l2 2h11v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V5a2 2 0 0 1 2-2h4l2 2h4 M12 15h6',
  image: 'M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z M8.5 11.5 11 14l2-2.5L17 16 M8 9h.01',
  info: 'M12 17v-5 M12 8h.01 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  keyboard: 'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M6 10h.01 M10 10h.01 M14 10h.01 M18 10h.01 M7 14h10',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  markdown: 'M3 5h18v14H3z M6 15V9l3 3 3-3v6 M15 9v6 M13 13l2 2 2-2',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  minus: 'M5 12h14',
  open: 'M3 7h5l2 2h11v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 7V5a2 2 0 0 1 2-2h4l2 2h4',
  plus: 'M12 5v14 M5 12h14',
  refresh: 'M21 12a9 9 0 0 1-15 6.7L3 16 M3 21v-5h5 M3 12a9 9 0 0 1 15-6.7L21 8 M21 3v5h-5',
  history: 'M3 12a9 9 0 1 0 2.64-6.36L3 8 M3 3v5h5 M12 7v5l3 2',
  replace: 'M3 7h11 M10 3l4 4-4 4 M21 17H10 M14 13l-4 4 4 4',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z M17 21v-8H7v8 M7 3v5h8',
  search: 'M21 21l-4.35-4.35 M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z',
  settings: 'M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.65 1.65 0 0 0 15 19.4a1.65 1.65 0 0 0-1 .6 1.65 1.65 0 0 0-.33 1.82V22a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 8.6 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-.6-1 1.65 1.65 0 0 0-1.82-.33H2a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 8.6a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-.6 1.65 1.65 0 0 0 .33-1.82V2a2 2 0 1 1 4 0v.09A1.65 1.65 0 0 0 15.4 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.37.37.7.6 1 .45.58 1.14.73 1.82.5H22a2 2 0 1 1 0 4h-.09A1.65 1.65 0 0 0 19.4 15z',
  sidebarHide: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M9 5v14 M15 8l-4 4 4 4',
  sidebarShow: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M9 5v14 M12 8l4 4-4 4',
  sun: 'M12 1v2 M12 21v2 M4.22 4.22l1.42 1.42 M18.36 18.36l1.42 1.42 M1 12h2 M21 12h2 M4.22 19.78l1.42-1.42 M18.36 5.64l1.42-1.42 M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  tocCollapseAll: 'M4 6h7 M4 12h10 M4 18h13 M17 9h5',
  tocExpandAll: 'M4 6h7 M4 12h10 M4 18h13 M19.5 6v6 M16.5 9h6',
  trash: 'M3 6h18 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6 M10 11v6 M14 11v6',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12',
  x: 'M18 6 6 18 M6 6l12 12',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18 M10.6 10.6A3 3 0 0 0 13.4 13.4 M9.9 4.2A10.7 10.7 0 0 1 12 4.9c6.5 0 10 7.1 10 7.1a18.4 18.4 0 0 1-3.2 4.2 M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7.1 10 7.1a10.9 10.9 0 0 0 4.2-.8',
  bold: 'M6 4h8a4 4 0 0 1 0 8H6zm0 8h9a4 4 0 0 1 0 8H6z',
  italic: 'M19 4h-9 M14 20H5 M15 4L9 20',
  heading: 'M6 12h12 M6 4v16 M18 4v16',
  lightbulb: 'M9 18h6 M10 22h4 M8.2 14.5A7 7 0 1 1 15.8 14.5c-.9.8-1.5 1.6-1.7 2.5h-4.2c-.2-.9-.8-1.7-1.7-2.5z',
  quote: 'M17 6H3 M21 12H8 M21 18H8 M3 12v6',
  listOrdered: 'M10 6h11 M10 12h11 M10 18h11 M4 6h1v4 M4 10h2 M6 18H4c0-1 2-2 2-3s-1-1.5-2-1',
  listUnordered: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
} as const;

const bridge = window.markdownBridge;
const openTabs = ref<OpenTab[]>([]);
const activeTabId = ref<string | null>(null);
const currentFile = ref<MarkdownFile | null>(null);
const source = ref('');
const lastSavedContent = ref('');
const session = ref<MarkdownSession>(createDefaultSession());
const previewZoom = ref(1);
const activeMermaidDiagram = shallowRef<ActiveMermaidDiagram | null>(null);
const activeImagePreview = shallowRef<ActiveImagePreview | null>(null);
const preview = ref<HTMLElement | null>(null);
const activeMermaidDiagramIndex = ref(0);
const mermaidIndicators = ref<HTMLElement | null>(null);
const tocScroller = ref<HTMLElement | null>(null);
const editor = ref<EditorSurface | null>(null);
const status = ref('请选择或打开一个支持的文档');
const activeEditorLine = ref(1);
const activeEditorColumn = ref(1);
const tocSearch = ref('');
const sidebarView = ref<'outline' | 'files'>(window.localStorage.getItem('markdown-editor.sidebar-view') === 'files' ? 'files' : 'outline');
const workspacePath = ref(window.localStorage.getItem('markdown-editor.workspace-path') ?? '');
const savedWorkspacePreferences = loadWorkspacePreferences(window.localStorage);
const workspaceEntries = ref<DirectoryEntry[]>([]);
const selectedWorkspacePath = ref('');
const workspaceTreeRevision = ref(0);
const workspaceSearchResults = ref<DirectoryEntry[]>([]);
const workspaceSearch = ref('');
const workspaceSearchContent = ref(false);
const workspaceContentSearchActive = computed(() => workspaceSearchContent.value && !!workspaceSearch.value.trim());
const workspaceKind = ref<WorkspaceEntryKind>(savedWorkspacePreferences.kind);
const workspaceSortBy = ref<WorkspaceSortKey>(savedWorkspacePreferences.sortBy);
const workspaceSortDirection = ref<SortDirection>(savedWorkspacePreferences.direction);
const workspaceIsSearching = ref(false);
const workspaceSearchLimited = ref(false);
const workspaceSearchSkipped = ref(false);
const workspaceError = ref('');
let workspaceSearchTimer: number | undefined;
let workspaceSearchGeneration = 0;
const collapsedHeadingIds = ref(new Set<string>());
const activeHeadingId = ref('');
const editorSearchVisible = ref(false);
const editorSearch = ref('');
const editorReplace = ref('');
const editorSearchInput = ref<HTMLInputElement | null>(null);
const previewSearchRange = ref<SearchMatchRange | null>(null);
const editorSearchMatchStart = ref<number | null>(null);
const editorSearchStatus = computed(() => {
  const query = editorSearch.value;
  if (!query) return '';
  const count = countTextMatches(source.value, query);
  return count ? `${count} 个匹配` : '无匹配';
});
const bookmarkManagerOpen = ref(false);
const bookmarkSearch = ref('');
const bookmarkList = ref<HTMLElement | null>(null);
const bookmarkSearchInput = ref<HTMLInputElement | null>(null);
const selectedBookmarkId = ref<string | null>(null);
const imageAssets = ref<ImageAsset[]>([]);
const selectedAssetPath = ref('');
const imageUploadMode = ref<ImageUploadMode>(loadImageUploadMode());
const cloudUploadDialog = ref<CloudUploadDialog | null>(null);
const tabContextMenu = ref<TabContextMenu | null>(null);
const tabContextMenuElement = ref<HTMLElement | null>(null);
const workspaceFileContextMenu = ref<WorkspaceFileContextMenu | null>(null);
const workspaceFileContextMenuElement = ref<HTMLElement | null>(null);
const tabGroupDialog = ref<{ tabId: string; name: string } | null>(null);
const tabGroupNameInput = ref<HTMLInputElement | null>(null);
const renameFileDialog = ref<RenameFileDialog | null>(null);
const renameFileInput = ref<HTMLInputElement | null>(null);
const editorConfigDialogOpen = ref(false);
const editorConfigDraft = ref('');
const editorConfigError = ref('');
const closeConfirmationVisible = ref(false);
const closeConfirmationBusy = ref(false);
const closeConfirmationTargetTabId = ref<string | null>(null);
const fileSearchVisible = ref(false);
const fileSearchPanel = ref<InstanceType<typeof SearchPanel> | null>(null);
const helpPopoverPinned = ref(false);
const htmlPreviewSrc = ref('');
const recentFilesOpen = ref(false);
const isTocPanelCollapsed = ref(false);
const draggedTabId = ref<string | null>(null);
const tabTrack = ref<HTMLElement | null>(null);
const tabOverflow = ref<TabOverflowState>({ ...NO_TAB_OVERFLOW });
const allTabsMenuOpen = ref(false);
const tabGroups = computed(() => session.value.tabGroups);
const tabBarItems = computed<TabBarItem[]>(() => {
  const groupsByTab = new Map(tabGroups.value.flatMap((group) => group.tabIds.map((id) => [id, group] as const)));
  const emittedGroups = new Set<string>();
  return openTabs.value.flatMap((tab, index): TabBarItem[] => {
    const group = groupsByTab.get(tab.id);
    if (!group) return [{ type: 'tab', tab, index }];
    if (emittedGroups.has(group.id)) return [];
    emittedGroups.add(group.id);
    return [
      { type: 'group', group },
      ...(group.collapsed ? [] : group.tabIds.flatMap((id): TabBarItem[] => {
        const memberIndex = openTabs.value.findIndex((item) => item.id === id);
        const member = openTabs.value[memberIndex];
        return member ? [{ type: 'tab', tab: member, index: memberIndex }] : [];
      })),
    ];
  });
});
const activeResize = ref<'toc' | 'editor' | null>(null);
const cursorHistory = ref<CursorHistoryEntry[]>([]);
const scrollBackToTopVisible = ref(false);
let sessionSaveTimer: number | undefined;
let sessionRestorePendingTabs: MarkdownSession['tabs'] = [];
let untitledCounter = 1;
const untitledDraftNamePattern = /^未命名-\d+\.md$/;
let cursorHistoryIndex = -1;
let isNavigatingCursorHistory = false;
const scrollSyncIdleDelayMs = 120;
const editorScrollSyncThrottleMs = 48;
let scrollSyncSource: 'editor' | 'preview' | null = null;
let scrollSyncFrame: number | undefined;
let scrollSyncInteractionSource: 'editor' | 'preview' | null = null;
let scrollSyncInteractionTimer: number | undefined;
let scrollSyncPointerSource: 'editor' | 'preview' | null = null;
let isRestoringDocumentScroll = false;
let isMermaidNavigationInProgress = false;
let mermaidNavigationTimer: number | undefined;
let activeViewRevision = 0;
let removeExternalOpenListener: (() => void) | undefined;
let removeMarkdownFileChangedListener: (() => void) | undefined;
let removeCloseRequestListener: (() => void) | undefined;
let removeAppMenuCommandListener: (() => void) | undefined;
let mermaidModalDragged = false;
let imageModalDragged = false;
let isRestoringStartup = false;
let isFlushingOpenQueue = false;
let lastRecentFilesDiagnosticSignature = '';
let htmlPreviewTimer: number | undefined;
const queuedOpenRequests: MarkdownOpenRequest[] = [];
let lockedActiveHeadingId = '';
let headingNavigationFrame: number | undefined;
const sessionSaveDelay = 200;
const previewZoomStep = 0.1;
const previewZoomMin = 0.7;
const previewZoomMax = 1.6;
const cursorHistoryMax = 200;
const cloudUploadPrefsKey = 'markdown-editor-cloud-upload-prefs';
const codeCopyResetTimers = new WeakMap<HTMLButtonElement, number>();
const codeCopyIconSvg = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 8h10v12H8z M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>';
const codeCopySuccessSvg = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" /></svg>';

const currentDocumentKind = computed<DocumentKind>(() => documentKindFromFileName(currentFile.value?.path ?? currentFile.value?.name));
const currentDocumentLabel = computed(() => documentLabel(currentDocumentKind.value));
const currentEditorLanguage = computed(() => monacoLanguageForDocument(currentDocumentKind.value));
const isMarkdownDocument = computed(() => currentDocumentKind.value === 'markdown');
const isHtmlDocument = computed(() => currentDocumentKind.value === 'html');
const isJsonDocument = computed(() => currentDocumentKind.value === 'json');
const currentEncoding = computed(() => normalizeTextEncoding(currentFile.value?.encoding));
const currentEncodingLabel = computed(() => textEncodingLabel(currentEncoding.value));
const hasPreviewPane = computed(() => isPreviewableDocumentKind(currentDocumentKind.value));
const previewHtml = computed(() => rewriteLocalImageSources(`${renderDocumentPreview(source.value, currentDocumentKind.value)}<!-- theme:${session.value.theme} -->`));
const mermaidDiagramCount = computed(() => previewHtml.value.match(/class="mermaid-panzoom"/g)?.length ?? 0);
const headingTree = computed(() => applyCollapsedState(buildDocumentHeadingTree(source.value, currentDocumentKind.value)));
const visibleHeadingTree = computed(() => filterHeadingTree(headingTree.value, tocSearch.value));
const workspaceTreeFilter = computed<WorkspaceTreeFilter>(() => ({
  query: '',
  kind: workspaceContentSearchActive.value ? 'files' : workspaceKind.value,
  sortBy: workspaceSortBy.value,
  direction: workspaceSortDirection.value,
}));
const visibleWorkspaceEntries = computed(() => filterWorkspaceEntries(
  workspaceSearch.value.trim() ? workspaceSearchResults.value : workspaceEntries.value,
  workspaceTreeFilter.value,
));
watch(
  () => [workspaceKind.value, workspaceSortBy.value, workspaceSortDirection.value] as const,
  ([kind, sortBy, direction]) => saveWorkspacePreferences(window.localStorage, { kind, sortBy, direction }),
  { flush: 'sync' },
);
const workspaceName = computed(() => workspacePath.value.split(/[\\/]/).filter(Boolean).at(-1) ?? workspacePath.value);
const title = computed(() => currentFile.value?.name ?? 'Markdown 纪');
const activeTab = computed(() => openTabs.value.find((tab) => tab.id === activeTabId.value) ?? null);
const contextMenuTab = computed(() => openTabs.value.find((tab) => tab.id === tabContextMenu.value?.tabId) ?? null);
const contextMenuTabIsGrouped = computed(() => {
  const tab = contextMenuTab.value;
  return tab ? tabGroups.value.some((group) => group.tabIds.includes(tab.id)) : false;
});
const appVersion = __APP_VERSION__;
const activeMermaidStyle = computed(() => {
  const diagram = activeMermaidDiagram.value;
  if (!diagram) {
    return {};
  }
  return {
    transform: `translate(${diagram.x}px, ${diagram.y}px) scale(${diagram.scale})`,
  };
});
const activeImageStyle = computed(() => {
  const image = activeImagePreview.value;
  if (!image) {
    return {};
  }
  return {
    transform: `translate(${image.x}px, ${image.y}px) scale(${image.scale})`,
  };
});
const isEditorForcedVisible = computed(() => currentFile.value !== null && currentDocumentKind.value !== 'markdown');
const activeViewState = computed<ViewState>(() => {
  const tab = activeTab.value;
  return tab
    ? normalizeViewState({ viewMode: tab.viewMode, previewFullscreen: tab.previewFullscreen })
    : { viewMode: session.value.viewMode, previewFullscreen: false };
});
const viewContext = computed<ViewContext>(() => ({
  hasDocument: currentFile.value !== null,
  hasPreview: hasPreviewPane.value,
  editorForced: isEditorForcedVisible.value,
}));
const effectiveView = computed(() => resolveEffectiveView(activeViewState.value, viewContext.value));
const isEditorVisible = computed(() => effectiveView.value.editorVisible);
const isPreviewHidden = computed(() => effectiveView.value.previewHidden);
const isPreviewFullscreen = computed(() => effectiveView.value.previewFullscreen);
const isReaderMode = computed(() => effectiveView.value.readerMode);
const editorColumnWidth = computed(() => activeTab.value?.editorWidth ?? session.value.editorWidth);
const isPreviewSearchMode = computed(() => (
  editorSearchVisible.value
  && hasPreviewPane.value
  && !isPreviewHidden.value
  && (!isEditorVisible.value || isPreviewFullscreen.value)
));
const fileSearchTabs = computed(() => openTabs.value.map((tab) => ({
  filePath: tab.file.path,
  fileName: tab.file.name,
  content: tab.id === activeTabId.value ? source.value : tab.source,
})));
const fileSearchDir = computed(() => {
  const filePath = currentFile.value?.path;
  if (!filePath) {
    return null;
  }
  const lastSep = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return lastSep > 0 ? filePath.slice(0, lastSep) : null;
});
const hasUnsavedChanges = computed(() => currentFile.value !== null && source.value !== lastSavedContent.value);
const unsavedTabCount = computed(() => openTabs.value.filter((tab) => tab.source !== tab.lastSavedContent).length);
const closeConfirmationTargetTab = computed(() =>
  openTabs.value.find((tab) => tab.id === closeConfirmationTargetTabId.value) ?? null);
const isCloseConfirmationForTab = computed(() => closeConfirmationTargetTabId.value !== null);
const closeConfirmationUnsavedCount = computed(() => {
  if (!isCloseConfirmationForTab.value) {
    return unsavedTabCount.value;
  }

  const tab = closeConfirmationTargetTab.value;
  return tab && tab.source !== tab.lastSavedContent ? 1 : 0;
});
const closeConfirmationLeadText = computed(() => {
  if (!isCloseConfirmationForTab.value) {
    return `${closeConfirmationUnsavedCount.value} 个文件还没有手工保存。`;
  }

  const name = closeConfirmationTargetTab.value?.file.name ?? '当前文档';
  return closeConfirmationUnsavedCount.value === 0
    ? `${name} 没有未保存修改。`
    : `${name} 有未保存修改。`;
});
const closeConfirmationHelpText = computed(() =>
  isCloseConfirmationForTab.value
    ? '关闭前可以保存这个标签页，也可以放弃这些未保存修改。'
    : '关闭前可以全部保存，也可以放弃这些未保存修改。');
const closeConfirmationDiscardLabel = computed(() =>
  isCloseConfirmationForTab.value ? '放弃修改并关闭标签页' : '放弃修改并关闭');
const closeConfirmationSaveLabel = computed(() =>
  isCloseConfirmationForTab.value ? '保存并关闭标签页' : '全部保存并关闭');
const displayTitle = computed(() => (hasUnsavedChanges.value ? `${title.value} *` : title.value));
const statusText = computed(() => (hasUnsavedChanges.value ? `${status.value} · 未保存` : status.value));
const currentFileSizeText = computed(() => formatFileSize(currentFileSize()));
const currentFileModifiedText = computed(() => formatFileModifiedTime(currentFile.value?.modifiedAt));
const editorStatusText = computed(() => (
  `${currentFileSizeText.value} · 最后更新 ${currentFileModifiedText.value} · 共 ${sourceLineCount()} 行 · 第 ${activeEditorLine.value} 行，第 ${activeEditorColumn.value} 列`
));
const recentFilePaths = computed(() => normalizeRecentFiles(session.value.recentFiles));
const recentFileOptions = computed(() => buildRecentFileOptions(recentFilePaths.value));
const recentFileSearch = ref('');
const filteredRecentFileOptions = computed(() => {
  const query = recentFileSearch.value.trim().toLocaleLowerCase();
  if (!query) return recentFileOptions.value;
  return recentFileOptions.value.filter(({ path, label }) => `${label} ${path}`.toLocaleLowerCase().includes(query));
});
const shortcutModifier = computed(() => (navigator.platform.toLowerCase().includes('mac') ? 'Cmd' : 'Ctrl'));
const openShortcutHint = computed(() => `打开文档 (${shortcutModifier.value}+O)`);
const saveShortcutHint = computed(() => `保存 ${currentDocumentLabel.value} 文件 (${shortcutModifier.value}+S)`);
const refreshShortcutHint = computed(() => `从磁盘重新读取当前 ${currentDocumentLabel.value} 文件 (${shortcutModifier.value}+R)`);
const previewShortcutHint = computed(() => `显示/隐藏预览 (${shortcutModifier.value}+P)`);
const editorShortcutHint = computed(() => `切换阅读/编辑模式 (${shortcutModifier.value}+E)`);
const addBookmarkShortcutHint = computed(() => {
  const action = currentLineHasBookmark.value ? '取消当前行书签' : '添加当前位置到书签';
  const suffix = currentLineHasBookmark.value ? `，当前行已有 ${currentLineBookmarkCount.value} 个书签` : '';
  return `${action} (${shortcutModifier.value}+Shift+B)${suffix}`;
});
const bookmarkManagerShortcutHint = computed(() => `显示书签列表 (${shortcutModifier.value}+B)，共 ${bookmarkTotalCount.value} 个书签`);
const currentLineHeadingLevel = computed(() => headingLevelOfLine(source.value, activeEditorLine.value));
const altModifier = computed(() => (navigator.platform.toLowerCase().includes('mac') ? 'Opt' : 'Alt'));
const previewZoomPercent = computed(() => Math.round(previewZoom.value * 100));
const previewZoomStyle = computed(() => ({
  '--preview-zoom': previewZoom.value,
}));
const isPreviewZoomResettable = computed(() => Math.abs(previewZoom.value - 1) > 0.001);
const tocColumnWidth = computed(() => (isTocPanelCollapsed.value ? 44 : session.value.tocWidth));
const normalizedBookmarks = computed(() => normalizeBookmarks(session.value.bookmarks));
const bookmarkTotalCount = computed(() => normalizedBookmarks.value.length);
const currentFileBookmarks = computed(() => {
  const currentKey = currentBookmarkFileKey();
  if (!currentKey) {
    return [];
  }
  return normalizedBookmarks.value.filter((bookmark) => bookmarkFileKey(bookmark) === currentKey);
});
const currentFileBookmarkCount = computed(() => currentFileBookmarks.value.length);
const currentFileBookmarkLines = computed(() => currentFileBookmarks.value.map((bookmark) => bookmark.lineNumber));
const currentLineBookmarkCount = computed(() => (
  currentFileBookmarks.value.filter((bookmark) => bookmark.lineNumber === activeEditorLine.value).length
));
const currentLineHasBookmark = computed(() => currentLineBookmarkCount.value > 0);
const bookmarkManagerTitle = computed(() => {
  const scopeCount = session.value.bookmarkViewMode === 'current' ? currentFileBookmarkCount.value : bookmarkTotalCount.value;
  const scopeLabel = session.value.bookmarkViewMode === 'current' ? '当前文件' : '所有文件';
  return `书签 · ${scopeLabel} ${scopeCount}`;
});
const visibleBookmarks = computed<BookmarkListItem[]>(() => {
  const query = bookmarkSearch.value.trim().toLocaleLowerCase();
  const currentKey = currentBookmarkFileKey();
  const bookmarks = normalizedBookmarks.value
    .filter((bookmark) => session.value.bookmarkViewMode === 'all' || bookmarkFileKey(bookmark) === currentKey)
    .map((bookmark) => ({
      ...bookmark,
      searchableText: [
        bookmark.fileName,
        bookmark.filePath ?? '',
        `${bookmark.lineNumber}:${bookmark.column}`,
        bookmark.excerpt,
      ].join(' ').toLocaleLowerCase(),
    }));

  if (!query) {
    return bookmarks;
  }
  return bookmarks.filter((bookmark) => bookmark.searchableText.includes(query));
});
const selectedBookmark = computed(() => visibleBookmarks.value.find((bookmark) => bookmark.id === selectedBookmarkId.value) ?? null);
watch(recentFilePaths, (filePaths) => {
  logRecentFileDiagnostics(filePaths);
}, { immediate: true });
watch(visibleBookmarks, (bookmarks) => {
  if (bookmarks.some((bookmark) => bookmark.id === selectedBookmarkId.value)) {
    revealSelectedBookmark();
    return;
  }
  selectedBookmarkId.value = bookmarks[0]?.id ?? null;
  revealSelectedBookmark();
});
watch(editorSearch, () => {
  editorSearchMatchStart.value = null;
  previewSearchRange.value = null;
  updatePreviewSearchHighlights();
});
const helpGroups = computed<HelpGroup[]>(() => [
  {
    title: '文件',
    items: [
      { label: '新建 Markdown', shortcut: `${shortcutModifier.value}+T`, detail: '创建一个未保存的空白 Markdown 标签页' },
      { label: '打开文档', shortcut: `${shortcutModifier.value}+O`, detail: '选择 Markdown、HTML、TXT/Text 或 JSON 文件' },
      { label: '保存 / 另存为', shortcut: `${shortcutModifier.value}+S`, detail: '保存当前文件；菜单栏里也提供另存为和全部保存' },
      { label: '刷新当前文件', shortcut: `${shortcutModifier.value}+R`, detail: '从磁盘重新读取；有未保存修改时不会覆盖' },
      { label: '最近文件', shortcut: '', detail: '快速打开最近访问过的支持文档' },
      { label: '导出 HTML/PDF', shortcut: '', detail: '把当前渲染结果导出为独立文件' },
    ],
  },
  {
    title: '编辑',
    items: [
      { label: '搜索 / 替换', shortcut: `${shortcutModifier.value}+F`, detail: '打开源码搜索栏，支持查找、替换和全部替换' },
      { label: '切换书签', shortcut: `${shortcutModifier.value}+Shift+B`, detail: '当前行无书签时添加，有书签时取消' },
      { label: '书签列表', shortcut: `${shortcutModifier.value}+B`, detail: '搜索、按文件筛选、键盘选择、跳转或删除书签' },
      { label: '光标历史', shortcut: 'Ctrl+[ / Ctrl+]', detail: '在跨行或跨文件的光标位置之间后退和前进' },
      { label: '阅读/编辑', shortcut: `${shortcutModifier.value}+E`, detail: '阅读模式只显示预览，需要时切回源码编辑' },
      { label: 'Vim 与编辑器配置', shortcut: '', detail: '开启 Vim 模式，或配置 Monaco / Vim JSON 选项' },
      { label: 'JSON 格式化', shortcut: '', detail: 'JSON 文件可格式化为 2 空格缩进，或压缩为单行' },
    ],
  },
  {
    title: '格式化',
    items: [
      { label: '标题 H1~H4 / 正文', shortcut: `${shortcutModifier.value}+${altModifier.value}+1~4/0`, detail: '光标所在行快速切换标题级别或恢复正文' },
      { label: '粗体', shortcut: `${shortcutModifier.value}+${altModifier.value}+B`, detail: 'B = Bold，选中文本加粗或取消加粗' },
      { label: '斜体', shortcut: `${shortcutModifier.value}+${altModifier.value}+I`, detail: 'I = Italic，选中文本斜体或取消斜体' },
      { label: '引用', shortcut: `${shortcutModifier.value}+${altModifier.value}+Q`, detail: '切换引用块前缀' },
      { label: '包裹代码', shortcut: `${shortcutModifier.value}+${altModifier.value}+Shift+C`, detail: '单行选区用行内 ` 包裹，跨行选区用 ``` 代码块包裹' },
      { label: '插入代码块', shortcut: `${shortcutModifier.value}+${altModifier.value}+C`, detail: '插入 ``` 代码块模板（插入菜单 / 工具栏 + 按钮）' },
      { label: '有序列表', shortcut: `${shortcutModifier.value}+${altModifier.value}+O`, detail: '切换有序列表编号' },
      { label: '无序列表', shortcut: `${shortcutModifier.value}+${altModifier.value}+U`, detail: 'U = Unordered，切换无序列表前缀' },
    ],
  },
  {
    title: '插入与资源',
    items: [
      { label: '表格 / 链接', shortcut: `${shortcutModifier.value}+K`, detail: '从插入菜单或编辑器工具栏插入表格、链接' },
      { label: '图片资源', shortcut: '', detail: '导入或粘贴图片到当前文档的 assets/images 目录' },
      { label: '云端图片', shortcut: '', detail: '切换粘贴图片上传方式，上传后插入远程图片链接' },
      { label: '图片预览', shortcut: '', detail: '在预览中查看、放大、拖拽和下载 Markdown 图片' },
    ],
  },
  {
    title: '视图',
    items: [
      { label: '显示/隐藏预览', shortcut: `${shortcutModifier.value}+P`, detail: '编辑时切换右侧预览区域' },
      { label: '预览缩放', shortcut: `${shortcutModifier.value}+/ ${shortcutModifier.value}+-`, detail: '放大或缩小 Markdown 预览' },
      { label: '还原预览缩放', shortcut: `${shortcutModifier.value}+0`, detail: '把预览缩放还原为 100%' },
      { label: '目录', shortcut: `${shortcutModifier.value}+${altModifier.value}+Shift+B`, detail: '搜索、折叠标题，并跳转到对应位置' },
      { label: 'Mermaid 预览', shortcut: `${shortcutModifier.value}+滚轮`, detail: '在预览或放大视图中缩放，拖拽移动图表' },
      { label: '关闭弹窗', shortcut: 'Esc', detail: '关闭 Mermaid 或图片放大视图' },
    ],
  },
]);
const gridStyle = computed(() => {
  if (!hasPreviewPane.value) {
    return {
      gridTemplateColumns: `${tocColumnWidth.value}px ${isTocPanelCollapsed.value ? 0 : 6}px minmax(0, 1fr) 0 0`,
    };
  }

  if (effectiveView.value.displayMode === 'preview-fullscreen') {
    return {
      gridTemplateColumns: `${tocColumnWidth.value}px ${isTocPanelCollapsed.value ? 0 : 6}px minmax(0, 1fr) 6px 0`,
    };
  }

  if (effectiveView.value.layoutMode === 'preview') {
    return {
      gridTemplateColumns: `${tocColumnWidth.value}px ${isTocPanelCollapsed.value ? 0 : 6}px 0 0 minmax(0, 1fr)`,
    };
  }

  if (effectiveView.value.layoutMode === 'editor') {
    return {
      gridTemplateColumns: `${tocColumnWidth.value}px ${isTocPanelCollapsed.value ? 0 : 6}px minmax(0, 1fr) 6px 0`,
    };
  }

  return {
    gridTemplateColumns: `${tocColumnWidth.value}px ${isTocPanelCollapsed.value ? 0 : 6}px minmax(0, ${editorColumnWidth.value}px) 6px minmax(0, 1fr)`,
  };
});

function applyCollapsedState(nodes: HeadingNode[]): HeadingNode[] {
  return nodes.map((node) => ({
    ...node,
    collapsed: collapsedHeadingIds.value.has(node.id),
    children: applyCollapsedState(node.children),
  }));
}

function toggleNode(target: HeadingNode): void {
  const collapsed = new Set(collapsedHeadingIds.value);
  if (collapsed.has(target.id)) {
    collapsed.delete(target.id);
  } else {
    collapsed.add(target.id);
  }
  collapsedHeadingIds.value = collapsed;
  persistTabSession({}, { deferred: true });
}

function collectCollapsibleHeadingIds(nodes: HeadingNode[], ids: Set<string>): void {
  nodes.forEach((node) => {
    if (node.children.length > 0) {
      ids.add(node.id);
    }
    collectCollapsibleHeadingIds(node.children, ids);
  });
}

function expandAllHeadings(): void {
  collapsedHeadingIds.value = new Set();
  persistTabSession({}, { deferred: true });
}

function collapseAllHeadings(): void {
  const ids = new Set<string>();
  collectCollapsibleHeadingIds(headingTree.value, ids);
  collapsedHeadingIds.value = ids;
  persistTabSession({}, { deferred: true });
}

function rewriteLocalImageSources(html: string): string {
  const markdownPath = currentFilePath();
  if (typeof document === 'undefined') {
    return html;
  }

  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll<HTMLImageElement>('img[src]').forEach((image) => {
    const sourcePath = image.getAttribute('src') ?? '';
    const shouldRewriteLocal = markdownPath && bridge?.assetUrl && !/^(?:[a-z]+:|#|\/)/i.test(sourcePath);
    if (shouldRewriteLocal) {
      image.dataset.originalSrc = sourcePath;
      image.src = bridge.assetUrl(markdownPath, sourcePath);
    }
    enhanceMarkdownImage(image);
  });
  return template.innerHTML;
}

function enhanceMarkdownImage(image: HTMLImageElement): void {
  if (image.closest('.mermaid-panzoom, .markdown-image-frame')) {
    return;
  }

  image.loading = image.loading || 'lazy';
  image.dataset.imageSrc = image.getAttribute('src') ?? '';
  image.dataset.imageTitle = image.getAttribute('alt') || '文档图片';
  image.classList.add('markdown-image');

  const frame = document.createElement('span');
  frame.className = 'markdown-image-frame';
  frame.dataset.imageSrc = image.dataset.imageSrc;
  frame.dataset.imageTitle = image.dataset.imageTitle;

  const actions = document.createElement('span');
  actions.className = 'markdown-image-actions';
  actions.setAttribute('aria-label', '图片操作');
  actions.innerHTML = [
    '<button class="icon-button" type="button" data-image-action="fullscreen" aria-label="查看图片" title="查看图片">⛶</button>',
    '<button class="icon-button" type="button" data-image-action="download" aria-label="下载图片" title="下载图片">↓</button>',
  ].join('');

  image.replaceWith(frame);
  frame.append(actions, image);
}

function escapeCssIdentifier(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/["\\]/g, '\\$&');
}

function nextDraftId(): string {
  return `draft:${Date.now()}:${untitledCounter++}`;
}

function suggestedMarkdownFileNameFromContent(content: string, fallbackName: string): string {
  const firstLine = content.split(/\r?\n/, 1)[0] ?? '';
  const safeBaseName = firstLine
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30)
    .trim();

  return safeBaseName ? `${safeBaseName}.md` : fallbackName;
}

function saveAsDefaultNameForTab(tab: OpenTab): string {
  if (tab.file.path || !untitledDraftNamePattern.test(tab.file.name)) {
    return tab.file.name;
  }
  return suggestedMarkdownFileNameFromContent(tab.source, tab.file.name);
}

function currentFilePath(): string | null {
  return currentFile.value?.path ?? null;
}


function readMarkdownFileWithEncoding(filePath: string, encoding?: unknown): Promise<MarkdownFile> {
  const rememberedEncoding = encoding === undefined ? rememberedCustomizedEncodingForFile(filePath) : undefined;
  const normalized = encodingIpcArgument(encoding ?? rememberedEncoding);
  return normalized === undefined
    ? bridge!.readMarkdownFile(filePath)
    : bridge!.readMarkdownFile(filePath, normalized);
}

function saveMarkdownFileWithEncoding(filePath: string, content: string, encoding?: unknown): Promise<MarkdownFile> {
  const normalized = encodingIpcArgument(encoding);
  return normalized === undefined
    ? bridge!.saveMarkdownFile(filePath, content)
    : bridge!.saveMarkdownFile(filePath, content, normalized);
}

function saveMarkdownFileAsWithEncoding(content: string, defaultName: string, encoding?: unknown): Promise<MarkdownFile | null> {
  const normalized = encodingIpcArgument(encoding);
  return normalized === undefined
    ? bridge!.saveMarkdownFileAs(content, defaultName)
    : bridge!.saveMarkdownFileAs(content, defaultName, normalized);
}

function setFileEncoding(file: MarkdownFile, encoding: unknown): MarkdownFile {
  return {
    ...file,
    encoding: normalizeTextEncoding(encoding),
  };
}

function rememberedCustomizedEncodingForFile(filePath: string): string | undefined {
  const remembered = findFileEncoding(session.value.fileEncodings, filePath);
  return remembered?.customized === true ? remembered.encoding : undefined;
}

function currentFileSize(): number {
  const savedSize = currentFile.value?.size;
  if (!hasUnsavedChanges.value && typeof savedSize === 'number' && Number.isFinite(savedSize) && savedSize >= 0) {
    return savedSize;
  }
  return new TextEncoder().encode(source.value).byteLength;
}

function tabPath(tab: OpenTab): string | null {
  return tab.file.path;
}

function currentBookmarkFileKey(): string {
  return bookmarkFileKey({
    filePath: currentFile.value?.path ?? null,
    tabId: activeTabId.value ?? '',
  });
}

function bookmarkExcerpt(lineNumber: number): string {
  return source.value.split('\n')[lineNumber - 1]?.trim().slice(0, 160) ?? '';
}

function formatBookmarkPath(bookmark: MarkdownBookmark): string {
  return bookmark.filePath ?? '未保存标签页';
}

function setBookmarkViewMode(viewMode: BookmarkViewMode): void {
  persistSession({ bookmarkViewMode: viewMode });
  selectFirstVisibleBookmark();
}

function selectFirstVisibleBookmark(): void {
  selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
}

function toggleBookmarkAtCursor(): void {
  const tab = activeTab.value;
  const position = editor.value?.getCursorPosition();
  if (!tab || !position) {
    status.value = '没有可切换书签的编辑位置';
    return;
  }

  const currentKey = bookmarkFileKey({
    filePath: tab.file.path,
    tabId: tab.id,
  });
  const bookmarksOnLine = normalizedBookmarks.value.filter((bookmark) => (
    bookmarkFileKey(bookmark) === currentKey && bookmark.lineNumber === position.lineNumber
  ));
  if (bookmarksOnLine.length > 0) {
    const removedIds = new Set(bookmarksOnLine.map((bookmark) => bookmark.id));
    const nextBookmarks = normalizedBookmarks.value.filter((bookmark) => !removedIds.has(bookmark.id));
    const nextCurrentFileBookmarkCount = nextBookmarks.filter((bookmark) => bookmarkFileKey(bookmark) === currentKey).length;
    persistSession({ bookmarks: nextBookmarks });
    activeEditorLine.value = position.lineNumber;
    if (selectedBookmarkId.value && removedIds.has(selectedBookmarkId.value)) {
      selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
    }
    status.value = `已取消当前行 ${bookmarksOnLine.length} 个书签 · 当前文件 ${nextCurrentFileBookmarkCount} 个`;
    return;
  }

  const now = Date.now();
  const candidate: MarkdownBookmark = {
    id: `bookmark:${now}:${Math.random().toString(36).slice(2, 8)}`,
    tabId: tab.id,
    filePath: tab.file.path,
    fileName: tab.file.name,
    lineNumber: position.lineNumber,
    column: position.column,
    excerpt: bookmarkExcerpt(position.lineNumber),
    createdAt: now,
    updatedAt: now,
  };
  const targetKey = bookmarkTargetKey(candidate);
  const nextBookmarks = normalizedBookmarks.value.filter((bookmark) => bookmarkTargetKey(bookmark) !== targetKey);
  nextBookmarks.unshift(candidate);
  const nextCurrentFileBookmarkCount = nextBookmarks.filter((bookmark) => bookmarkFileKey(bookmark) === bookmarkFileKey(candidate)).length;
  persistSession({ bookmarks: nextBookmarks });
  activeEditorLine.value = candidate.lineNumber;
  selectedBookmarkId.value = candidate.id;
  status.value = `已添加书签 ${candidate.fileName}:${candidate.lineNumber}:${candidate.column} · 当前文件 ${nextCurrentFileBookmarkCount} 个`;
}

function openBookmarkManager(): void {
  bookmarkManagerOpen.value = true;
  if (!selectedBookmark.value) {
    selectFirstVisibleBookmark();
  }
  void nextTick(() => bookmarkSearchInput.value?.focus());
}

function closeBookmarkManager(): void {
  bookmarkManagerOpen.value = false;
  bookmarkSearch.value = '';
  void nextTick(() => editor.value?.focus());
}

function moveBookmarkSelection(delta: number): void {
  const bookmarks = visibleBookmarks.value;
  if (bookmarks.length === 0) {
    selectedBookmarkId.value = null;
    return;
  }
  const currentIndex = Math.max(0, bookmarks.findIndex((bookmark) => bookmark.id === selectedBookmarkId.value));
  const nextIndex = Math.min(bookmarks.length - 1, Math.max(0, currentIndex + delta));
  selectedBookmarkId.value = bookmarks[nextIndex].id;
  revealSelectedBookmark();
}

function revealSelectedBookmark(): void {
  const bookmarkId = selectedBookmarkId.value;
  if (!bookmarkId) {
    return;
  }
  void nextTick(() => {
    const row = bookmarkList.value?.querySelector<HTMLElement>(`[data-bookmark-id="${escapeCssIdentifier(bookmarkId)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  });
}

function deleteBookmark(bookmarkId: string, event?: Event): void {
  event?.stopPropagation();
  const removed = normalizedBookmarks.value.find((bookmark) => bookmark.id === bookmarkId);
  if (!removed) {
    return;
  }

  persistSession({ bookmarks: normalizedBookmarks.value.filter((bookmark) => bookmark.id !== bookmarkId) });
  if (selectedBookmarkId.value === bookmarkId) {
    selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
  }
  status.value = `已删除书签 ${removed.fileName}:${removed.lineNumber}:${removed.column}`;
}

async function activateBookmark(bookmark: MarkdownBookmark | null = selectedBookmark.value): Promise<void> {
  if (!bookmark) {
    status.value = '没有可跳转的书签';
    return;
  }

  const openedTab = openTabs.value.find((tab) => tab.id === bookmark.tabId)
    ?? openTabs.value.find((tab) => bookmark.filePath !== null && tab.file.path === bookmark.filePath);
  if (openedTab) {
    activateTab(openedTab.id);
  } else if (bookmark.filePath) {
    await openFilePath(bookmark.filePath);
  } else {
    status.value = `无法跳转到未打开的书签 ${bookmark.fileName}`;
    return;
  }

  await nextTick();
  if (!isEditorVisible.value) {
    persistViewState(toggleEditorView(activeViewState.value));
    await nextTick();
  }
  editor.value?.setCursorPosition(bookmark);
  syncPreviewToLine(bookmark.lineNumber);
  updateActiveHeadingFromSourceLine(bookmark.lineNumber);
  status.value = `已跳转到书签 ${bookmark.fileName}:${bookmark.lineNumber}:${bookmark.column}`;
  bookmarkManagerOpen.value = false;
}

function onBookmarkManagerKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    closeBookmarkManager();
    event.preventDefault();
    return;
  }
  if (event.key === 'ArrowDown') {
    moveBookmarkSelection(event.ctrlKey ? 7 : 1);
    event.preventDefault();
    return;
  }
  if (event.key === 'ArrowUp') {
    moveBookmarkSelection(event.ctrlKey ? -7 : -1);
    event.preventDefault();
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    void activateBookmark();
    return;
  }
  const target = event.target;
  const isEditingSearch = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if ((event.key === 'Delete' || event.key === 'Backspace') && !isEditingSearch && selectedBookmarkId.value) {
    deleteBookmark(selectedBookmarkId.value, event);
    event.preventDefault();
  }
}

function currentCursorHistoryEntry(): CursorHistoryEntry | null {
  const tab = activeTab.value;
  const position = editor.value?.getCursorPosition();
  if (!tab || !position) {
    return null;
  }

  return {
    tabId: tab.id,
    filePath: tab.file.path,
    fileName: tab.file.name,
    lineNumber: position.lineNumber,
    column: position.column,
  };
}

function isSameCursorLine(first: CursorHistoryEntry, second: CursorHistoryEntry): boolean {
  return first.tabId === second.tabId
    && first.filePath === second.filePath
    && first.lineNumber === second.lineNumber;
}

function pushCursorHistoryEntry(entry: CursorHistoryEntry): void {
  if (cursorHistory.value.length >= cursorHistoryMax) {
    cursorHistory.value.shift();
    cursorHistoryIndex = Math.max(-1, cursorHistoryIndex - 1);
  }
  cursorHistory.value.push(entry);
  cursorHistoryIndex = cursorHistory.value.length - 1;
}

function rememberCursorPosition(): void {
  if (isNavigatingCursorHistory) {
    return;
  }

  const entry = currentCursorHistoryEntry();
  if (!entry) {
    return;
  }

  const current = cursorHistory.value[cursorHistoryIndex];
  if (!current) {
    pushCursorHistoryEntry(entry);
    return;
  }

  if (isSameCursorLine(current, entry)) {
    Object.assign(current, entry);
    return;
  }

  if (cursorHistoryIndex < cursorHistory.value.length - 1) {
    cursorHistory.value.splice(cursorHistoryIndex + 1);
  }

  pushCursorHistoryEntry(entry);
}

function activeTabMatchesCursorHistory(entry: CursorHistoryEntry): boolean {
  return activeTabId.value === entry.tabId || Boolean(entry.filePath && currentFile.value?.path === entry.filePath);
}

async function activateCursorHistoryTarget(entry: CursorHistoryEntry): Promise<boolean> {
  const openedTab = openTabs.value.find((tab) => tab.id === entry.tabId)
    ?? openTabs.value.find((tab) => entry.filePath !== null && tab.file.path === entry.filePath);
  if (openedTab) {
    if (!activeTabMatchesCursorHistory(entry)) {
      activateTab(openedTab.id);
      await nextTick();
    }
    return true;
  }

  if (!entry.filePath || !bridge) {
    return false;
  }

  await openFilePath(entry.filePath);
  await nextTick();
  return currentFile.value?.path === entry.filePath;
}

async function jumpToCursorHistory(direction: -1 | 1): Promise<void> {
  rememberCursorPosition();
  const targetIndex = cursorHistoryIndex + direction;
  const target = cursorHistory.value[targetIndex];
  if (!target) {
    status.value = direction < 0 ? '没有更早的光标历史' : '没有更新的光标历史';
    return;
  }

  isNavigatingCursorHistory = true;
  try {
    if (!await activateCursorHistoryTarget(target)) {
      status.value = `无法跳转到 ${target.fileName}`;
      return;
    }

    cursorHistoryIndex = targetIndex;
    await nextTick();
    editor.value?.setCursorPosition(target);
    syncPreviewToLine(target.lineNumber);
    updateActiveHeadingFromSourceLine(target.lineNumber);
    status.value = `已跳转到 ${target.fileName}:${target.lineNumber}:${target.column}`;
  } finally {
    await nextTick();
    isNavigatingCursorHistory = false;
  }
}

function activeScrollTop(): number {
  if (hasPreviewPane.value && !isPreviewHidden.value && preview.value) {
    return preview.value.scrollTop;
  }
  if (isEditorVisible.value && editor.value) {
    return editorScrollTop();
  }
  return activeTab.value?.scrollTop ?? session.value.scrollTop;
}

function activeEditorScrollTop(): number {
  return editor.value ? editorScrollTop() : activeTab.value?.editorScrollTop ?? activeTab.value?.scrollTop ?? session.value.scrollTop;
}

function activePreviewScrollTop(): number {
  return preview.value?.scrollTop ?? activeTab.value?.previewScrollTop ?? activeTab.value?.scrollTop ?? session.value.scrollTop;
}

function activeTocScrollTop(): number {
  return tocScroller.value?.scrollTop ?? activeTab.value?.tocScrollTop ?? 0;
}

function activeDocumentHasScrollableTop(): boolean {
  if (hasPreviewPane.value && !isPreviewHidden.value && preview.value) {
    return preview.value.scrollTop > 0 && maxScrollTop(preview.value) > 0;
  }
  if (isEditorVisible.value && editor.value) {
    return editorScrollTop() > 0 && editor.value.getMaxScrollTop() > 0;
  }
  return false;
}

function updateScrollBackToTopVisibility(): void {
  scrollBackToTopVisible.value = !isRestoringDocumentScroll && activeDocumentHasScrollableTop();
}

function beginDocumentScrollRestore(): void {
  isRestoringDocumentScroll = true;
  scrollBackToTopVisible.value = false;
}

function finishDocumentScrollRestore(): void {
  isRestoringDocumentScroll = false;
  updateScrollBackToTopVisibility();
}

function syncActiveTabState(): void {
  const tab = activeTab.value;
  if (!tab || !currentFile.value) {
    return;
  }

  tab.file = currentFile.value;
  tab.source = source.value;
  tab.lastSavedContent = lastSavedContent.value;
  tab.scrollTop = activeScrollTop();
  tab.editorScrollTop = activeEditorScrollTop();
  tab.previewScrollTop = activePreviewScrollTop();
  tab.tocScrollTop = activeTocScrollTop();
  tab.cursorPosition = editor.value?.getCursorPosition() ?? tab.cursorPosition;
  tab.activeHeadingId = activeHeadingId.value;
  tab.collapsedHeadingIds = Array.from(collapsedHeadingIds.value);
}

function serializedOpenTabs(): MarkdownSession['tabs'] {
  return openTabs.value.map((tab) => ({
    id: tab.id,
    filePath: tab.file.path,
    name: tab.file.name,
    scrollTop: tab.scrollTop,
    editorScrollTop: tab.editorScrollTop,
    previewScrollTop: tab.previewScrollTop,
    tocScrollTop: tab.tocScrollTop,
    cursorPosition: { ...tab.cursorPosition },
    activeHeadingId: tab.activeHeadingId,
    collapsedHeadingIds: [...tab.collapsedHeadingIds],
    viewMode: tab.viewMode,
    previewFullscreen: tab.previewFullscreen,
    editorWidth: tab.editorWidth,
    content: tab.file.path ? undefined : tab.source,
    lastSavedContent: tab.file.path ? undefined : tab.lastSavedContent,
    encoding: normalizeTextEncoding(tab.file.encoding),
  }));
}

function tabSessionPatch(patch: Partial<MarkdownSession> = {}): Partial<MarkdownSession> {
  const visibleTabs = patch.tabs ?? serializedOpenTabs();
  const retainedUnavailableTabs = patch.tabs?.length === 0
    ? []
    : sessionRestorePendingTabs.filter((savedTab) => savedTab.filePath
      && !visibleTabs.some((visibleTab) => visibleTab.id === savedTab.id || visibleTab.filePath === savedTab.filePath));
  sessionRestorePendingTabs = retainedUnavailableTabs;
  const tabs = [...visibleTabs, ...retainedUnavailableTabs];
  return {
    filePath: currentFilePath(),
    tabs,
    activeTabId: activeTabId.value,
    scrollTop: activeScrollTop(),
    ...patch,
    recentFiles: protectOpenFilesInRecentFiles(patch.recentFiles ?? session.value.recentFiles, tabs),
  };
}

function protectOpenFilesInRecentFiles(
  recentFiles: unknown,
  tabs: MarkdownSession['tabs'] = serializedOpenTabs(),
): string[] {
  return tabs
    .map((tab) => tab.filePath)
    .filter((filePath): filePath is string => typeof filePath === 'string' && filePath.length > 0)
    .reduce((current, filePath) => (
      recentFilePathIncluded(current, filePath) ? current : addRecentFile(current, filePath)
    ), normalizeRecentFiles(recentFiles));
}

function isOpenFilePath(filePath: string): boolean {
  const target = tabIdForPath(filePath).toLocaleLowerCase();
  return openTabs.value.some((tab) => tab.file.path && tabIdForPath(tab.file.path).toLocaleLowerCase() === target);
}

function recentFilePathIncluded(recentFiles: unknown, filePath: string): boolean {
  const [normalizedTarget] = normalizeRecentFiles([filePath]);
  if (!normalizedTarget) {
    return false;
  }
  return normalizeRecentFiles(recentFiles).some((recent) => recent.toLocaleLowerCase() === normalizedTarget.toLocaleLowerCase());
}

function documentKindForFile(file: MarkdownFile): DocumentKind {
  return documentKindFromFileName(file.path ?? file.name);
}

function effectiveViewStateForFile(file: MarkdownFile, state: ViewState): ViewState {
  const kind = documentKindForFile(file);
  const effective = resolveEffectiveView(state, {
    hasDocument: true,
    hasPreview: isPreviewableDocumentKind(kind),
    editorForced: kind !== 'markdown',
  });
  return {
    viewMode: effective.layoutMode,
    previewFullscreen: effective.previewFullscreen,
  };
}

function tabViewStateForFile(
  file: MarkdownFile,
  baseState: ViewState = { viewMode: session.value.viewMode, previewFullscreen: false },
): Pick<OpenTab, 'viewMode' | 'previewFullscreen' | 'editorWidth'> {
  return {
    ...effectiveViewStateForFile(file, baseState),
    editorWidth: session.value.editorWidth,
  };
}

function persistViewState(nextState: ViewState, options: { deferred?: boolean } = {}): void {
  const state: ViewState = {
    viewMode: nextState.viewMode,
    previewFullscreen: nextState.previewFullscreen && hasPreviewPane.value,
  };
  const tab = activeTab.value;
  if (tab) {
    tab.viewMode = state.viewMode;
    tab.previewFullscreen = state.previewFullscreen;
  }
  session.value = mergeSession(session.value, { viewMode: state.viewMode });
  if (options.deferred) {
    scheduleSessionSave();
  } else {
    saveSessionNow();
  }
}

function persistableSession(): MarkdownSession {
  syncActiveTabState();
  return {
    ...session.value,
    ...tabSessionPatch(),
  };
}

function cloneableSession(snapshot?: MarkdownSession): MarkdownSession {
  const normalized = normalizeSession(snapshot ?? persistableSession());
  return {
    filePath: normalized.filePath,
    tabGroups: normalized.tabGroups.map((group) => ({ ...group, tabIds: [...group.tabIds] })),
    tabs: normalized.tabs.map((tab) => ({
      id: tab.id,
      filePath: tab.filePath,
      name: tab.name,
      scrollTop: tab.scrollTop,
      editorScrollTop: tab.editorScrollTop,
      previewScrollTop: tab.previewScrollTop,
      tocScrollTop: tab.tocScrollTop,
      cursorPosition: { ...tab.cursorPosition },
      activeHeadingId: tab.activeHeadingId,
      collapsedHeadingIds: [...tab.collapsedHeadingIds],
      viewMode: tab.viewMode,
      previewFullscreen: tab.previewFullscreen,
      editorWidth: tab.editorWidth,
      content: tab.content,
      lastSavedContent: tab.lastSavedContent,
      encoding: tab.encoding,
    })),
    activeTabId: normalized.activeTabId,
    bookmarks: normalized.bookmarks.map((bookmark) => ({ ...bookmark })),
    bookmarkViewMode: normalized.bookmarkViewMode,
    recentFiles: [...normalized.recentFiles],
    fileEncodings: normalizeFileEncodings(normalized.fileEncodings).map((encoding) => ({ ...encoding })),
    fileScrollPositions: normalized.fileScrollPositions.map((position) => ({ ...position })),
    scrollTop: normalized.scrollTop,
    tocWidth: normalized.tocWidth,
    editorWidth: normalized.editorWidth,
    viewMode: normalized.viewMode,
    editorPreferences: {
      autoSuggestionsEnabled: normalized.editorPreferences.autoSuggestionsEnabled,
      vimEnabled: normalized.editorPreferences.vimEnabled,
      configText: normalized.editorPreferences.configText,
      richTextPasteEnabled: normalized.editorPreferences.richTextPasteEnabled,
    },
    theme: normalized.theme,
  };
}

function persistTabSession(
  patch: Partial<MarkdownSession> = {},
  options: { deferred?: boolean; syncActive?: boolean; syncPersist?: boolean } = {},
): void {
  if (options.syncActive !== false) {
    syncActiveTabState();
  }
  const nextSession = mergeSession(session.value, tabSessionPatch(patch));
  session.value = nextSession;
  if (options.deferred) {
    scheduleSessionSave();
  } else if (options.syncPersist) {
    saveSessionSynchronouslyNow(nextSession);
  } else {
    saveSessionNow(nextSession);
  }
}

function saveSessionNow(snapshot?: MarkdownSession): void {
  if (sessionSaveTimer !== undefined) {
    window.clearTimeout(sessionSaveTimer);
    sessionSaveTimer = undefined;
  }
  void bridge?.saveSession(cloneableSession(snapshot));
}

function saveSessionSynchronouslyNow(snapshot?: MarkdownSession): void {
  try {
    if (bridge?.saveSessionSync?.(cloneableSession(snapshot))) {
      return;
    }
  } catch (error) {
    debugLog('session.save-sync.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  saveSessionNow(snapshot);
}

function scheduleSessionSave(): void {
  if (sessionSaveTimer !== undefined) {
    window.clearTimeout(sessionSaveTimer);
  }

  sessionSaveTimer = window.setTimeout(() => {
    sessionSaveTimer = undefined;
    void bridge?.saveSession(cloneableSession());
  }, sessionSaveDelay);
}

function saveSessionBeforeUnload(): void {
  if (sessionSaveTimer !== undefined) {
    window.clearTimeout(sessionSaveTimer);
    sessionSaveTimer = undefined;
  }

  saveSessionSynchronouslyNow();
}

async function updateHtmlPreview(): Promise<void> {
  if (!isHtmlDocument.value || !bridge?.htmlPreviewUrl) {
    htmlPreviewSrc.value = '';
    return;
  }

  try {
    htmlPreviewSrc.value = await bridge.htmlPreviewUrl({
      filePath: currentFile.value?.path ?? null,
      content: source.value,
    });
  } catch (error) {
    htmlPreviewSrc.value = '';
    status.value = 'HTML 预览服务不可用';
    debugLog('html-preview.url.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function openHtmlPreviewInBrowser(): Promise<void> {
  const filePath = currentFile.value?.path;
  if (!isHtmlDocument.value || !bridge?.htmlPreviewUrl || !bridge.openExternalLink) {
    return;
  }

  try {
    const url = await bridge.htmlPreviewUrl({ filePath: filePath ?? null, content: source.value });
    const opened = await bridge.openExternalLink(url, filePath);
    if (!opened) {
      status.value = '无法在默认浏览器中打开 HTML 预览';
    }
  } catch (error) {
    status.value = '无法在默认浏览器中打开 HTML 预览';
    debugLog('html-preview.open-browser.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function scheduleHtmlPreviewReload(): void {
  if (htmlPreviewTimer !== undefined) {
    window.clearTimeout(htmlPreviewTimer);
    htmlPreviewTimer = undefined;
  }

  if (!isHtmlDocument.value) {
    htmlPreviewSrc.value = '';
    return;
  }

  htmlPreviewTimer = window.setTimeout(() => {
    htmlPreviewTimer = undefined;
    void updateHtmlPreview();
  }, 180);
}

function debugLog(event: string, payload: Record<string, unknown> = {}): void {
  rendererLog.info(event, payload);
  void bridge?.debugLog?.(event, payload);
}

function logRecentFileDiagnostics(filePaths: string[]): void {
  const duplicateBasenameGroups = recentFileDuplicateBasenameGroups(filePaths);
  if (duplicateBasenameGroups.length === 0) {
    lastRecentFilesDiagnosticSignature = '';
    return;
  }

  const signature = JSON.stringify(duplicateBasenameGroups);
  if (signature === lastRecentFilesDiagnosticSignature) {
    return;
  }
  lastRecentFilesDiagnosticSignature = signature;
  debugLog('recent-files.duplicate-basename.detected', {
    total: filePaths.length,
    duplicateGroups: duplicateBasenameGroups,
  });
}

function unsavedTabs(): OpenTab[] {
  syncActiveTabState();
  return openTabs.value.filter((tab) => tab.source !== tab.lastSavedContent);
}

async function saveDirtyTab(tab: OpenTab): Promise<boolean> {
  if (!bridge) {
    return false;
  }

  if (!tab.file.path) {
    await saveTabAs(tab.id);
    return Boolean(tab.file.path) && tab.source === tab.lastSavedContent;
  }

  const saved = await saveMarkdownFileWithEncoding(tab.file.path, tab.source, tab.file.encoding);
  tab.file = saved;
  tab.source = saved.content;
  tab.lastSavedContent = saved.content;
  if (tab.id === activeTabId.value) {
    currentFile.value = saved;
    source.value = saved.content;
    lastSavedContent.value = saved.content;
    status.value = `已保存 ${saved.path}（${textEncodingLabel(saved.encoding)}）`;
  }
  return true;
}

async function saveAllUnsavedTabs(): Promise<boolean> {
  if (!bridge) {
    return false;
  }

  for (const tab of unsavedTabs()) {
    if (!await saveDirtyTab(tab)) {
      return false;
    }
  }

  saveSessionNow();
  return true;
}

function discardUnsavedChangesBeforeClose(): void {
  syncActiveTabState();
  openTabs.value = openTabs.value.flatMap((tab) => {
    if (tab.source === tab.lastSavedContent) {
      return [tab];
    }
    if (!tab.file.path) {
      return [];
    }

    return [{
      ...tab,
      file: {
        ...tab.file,
        content: tab.lastSavedContent,
      },
      source: tab.lastSavedContent,
    }];
  });

  const active = openTabs.value.find((tab) => tab.id === activeTabId.value) ?? openTabs.value[0] ?? null;
  activeTabId.value = active?.id ?? null;
  currentFile.value = active?.file ?? null;
  source.value = active?.source ?? '';
  lastSavedContent.value = active?.lastSavedContent ?? '';
  status.value = active?.file.path ?? (active ? '未保存的新文档' : '请选择或打开一个支持的文档');
  saveSessionNow();
}

async function closeApplication(): Promise<void> {
  debugLog('app.close-application.start', {
    hasConfirmClose: Boolean(bridge?.confirmClose),
    hasConfirmCloseSync: Boolean(bridge?.confirmCloseSync),
    unsavedCount: unsavedTabs().length,
  });
  saveSessionBeforeUnload();
  if (bridge?.confirmCloseSync) {
    bridge.confirmCloseSync();
    debugLog('app.close-application.confirm-close-sync-sent');
    return;
  }
  if (bridge?.confirmClose) {
    await bridge.confirmClose();
    debugLog('app.close-application.confirm-close-sent');
    return;
  }
  await bridge?.quitApp?.();
  debugLog('app.close-application.quit-sent');
}

async function requestApplicationClose(): Promise<void> {
  const unsavedCount = unsavedTabs().length;
  debugLog('app.close-request.received', { unsavedCount });
  if (unsavedCount === 0) {
    closeConfirmationVisible.value = false;
    closeConfirmationTargetTabId.value = null;
    await closeApplication();
    return;
  }

  closeConfirmationTargetTabId.value = null;
  closeConfirmationVisible.value = true;
}

async function saveAllAndClose(): Promise<void> {
  closeConfirmationBusy.value = true;
  try {
    if (closeConfirmationTargetTabId.value) {
      const tab = closeConfirmationTargetTab.value;
      if (!tab) {
        closeConfirmationVisible.value = false;
        closeConfirmationTargetTabId.value = null;
        return;
      }

      syncActiveTabState();
      if (tab.source !== tab.lastSavedContent && !await saveDirtyTab(tab)) {
        status.value = '仍有未保存文件，已取消关闭';
        return;
      }

      closeConfirmationVisible.value = false;
      closeConfirmationTargetTabId.value = null;
      await closeTabNow(tab.id);
      return;
    }

    if (unsavedTabs().length === 0) {
      closeConfirmationVisible.value = false;
      await closeApplication();
      return;
    }
    const saved = await saveAllUnsavedTabs();
    if (saved) {
      closeConfirmationVisible.value = false;
      await closeApplication();
      return;
    }
    status.value = '仍有未保存文件，已取消关闭';
  } catch {
    status.value = '保存失败，已取消关闭';
  } finally {
    closeConfirmationBusy.value = false;
  }
}

async function discardAllAndClose(): Promise<void> {
  closeConfirmationBusy.value = true;
  try {
    if (closeConfirmationTargetTabId.value) {
      const tab = closeConfirmationTargetTab.value;
      closeConfirmationVisible.value = false;
      closeConfirmationTargetTabId.value = null;
      if (tab) {
        await closeTabNow(tab.id);
      }
      return;
    }

    if (unsavedTabs().length > 0) {
      discardUnsavedChangesBeforeClose();
    }
    closeConfirmationVisible.value = false;
    await closeApplication();
  } finally {
    closeConfirmationBusy.value = false;
  }
}

function cancelCloseConfirmation(): void {
  closeConfirmationVisible.value = false;
  closeConfirmationTargetTabId.value = null;
}

function recentFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function recentFileDirectory(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const slashIndex = normalized.lastIndexOf('/');
  if (slashIndex < 0) {
    return '';
  }
  if (slashIndex === 0) {
    return '/';
  }
  return normalized.slice(0, slashIndex);
}

function recentFileParentName(filePath: string): string {
  const directory = recentFileDirectory(filePath);
  if (!directory) {
    return '.';
  }
  if (directory === '/') {
    return '/';
  }
  return directory.split('/').filter(Boolean).at(-1) ?? directory;
}

function buildRecentFileOptions(filePaths: string[]): RecentFileOption[] {
  const paths = normalizeRecentFiles(filePaths);
  const nameCounts = new Map<string, number>();
  paths.forEach((filePath) => {
    const key = recentFileName(filePath).toLocaleLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  });

  const candidateLabels = paths.map((filePath) => {
    const name = recentFileName(filePath);
    if ((nameCounts.get(name.toLocaleLowerCase()) ?? 0) <= 1) {
      return name;
    }
    return `${name} (${recentFileParentName(filePath)})`;
  });
  const labelCounts = new Map<string, number>();
  candidateLabels.forEach((label) => {
    const key = label.toLocaleLowerCase();
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  });

  return paths.map((filePath, index) => {
    const candidateLabel = candidateLabels[index];
    const label = (labelCounts.get(candidateLabel.toLocaleLowerCase()) ?? 0) > 1
      ? `${recentFileName(filePath)} (${recentFileDirectory(filePath) || filePath})`
      : candidateLabel;
    return { path: filePath, label };
  });
}

function recentFileTriggerLabel(): string {
  const currentPath = currentFile.value?.path;
  if (!currentPath) {
    return '最近文件';
  }
  return recentFileOptions.value.find((file) => file.path === currentPath)?.label ?? '最近文件';
}

function recentFileDuplicateBasenameGroups(filePaths: string[]): { name: string; paths: string[] }[] {
  const groups = new Map<string, { name: string; paths: string[] }>();
  normalizeRecentFiles(filePaths).forEach((filePath) => {
    const name = recentFileName(filePath);
    const key = name.toLocaleLowerCase();
    const group = groups.get(key) ?? { name, paths: [] };
    group.paths.push(filePath);
    groups.set(key, group);
  });
  return Array.from(groups.values()).filter((group) => group.paths.length > 1);
}

function persistOpenedFile(file: MarkdownFile, scrollTop: number, tabId = file.path ? tabIdForPath(file.path) : ''): void {
  if (!file.path) {
    return;
  }
  persistTabSession({
    filePath: file.path,
    tabs: serializedOpenTabs().map((tab) => ({
      ...tab,
      scrollTop: tab.id === tabId ? scrollTop : tab.scrollTop,
      editorScrollTop: tab.id === tabId ? scrollTop : tab.editorScrollTop,
      previewScrollTop: tab.id === tabId ? scrollTop : tab.previewScrollTop,
    })),
    activeTabId: tabId,
    recentFiles: addRecentFile(session.value.recentFiles, file.path),
    fileEncodings: rememberFileEncoding(
      session.value.fileEncodings,
      file.path,
      normalizeTextEncoding(file.encoding),
      findFileEncoding(session.value.fileEncodings, file.path)?.customized === true,
    ),
    fileScrollPositions: addFileScrollPosition(session.value.fileScrollPositions, file.path, scrollTop),
    scrollTop,
  }, { syncActive: false, syncPersist: true });
}

async function readSessionTabFile(tab: MarkdownSession['tabs'][number]): Promise<MarkdownFile | null> {
  const filePath = tab.filePath;
  if (!filePath) {
    return null;
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await readMarkdownFileWithEncoding(filePath, tab.encoding);
    } catch (error) {
      if (attempt === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      } else {
        debugLog('session.restore-tab.failed', {
          filePath,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return null;
}

function rememberScroll(scrollTop: number): void {
  if (isRestoringDocumentScroll) {
    updateScrollBackToTopVisibility();
    return;
  }
  const filePath = currentFile.value?.path ?? null;
  if (activeTab.value) {
    activeTab.value.scrollTop = scrollTop;
    activeTab.value.editorScrollTop = activeEditorScrollTop();
    activeTab.value.previewScrollTop = activePreviewScrollTop();
    activeTab.value.tocScrollTop = activeTocScrollTop();
  }
  persistTabSession({
    scrollTop,
    fileScrollPositions: filePath
      ? addFileScrollPosition(session.value.fileScrollPositions, filePath, scrollTop)
      : session.value.fileScrollPositions,
  }, { deferred: true });
  updateScrollBackToTopVisibility();
}

function onTocScroll(): void {
  if (isRestoringDocumentScroll) {
    return;
  }
  rememberScroll(activeScrollTop());
}

function flattenHeadingIds(nodes: HeadingNode[]): Set<string> {
  const ids = new Set<string>();
  nodes.forEach((node) => {
    ids.add(node.id);
    flattenHeadingIds(node.children).forEach((id) => ids.add(id));
  });
  return ids;
}

function scrollRatio(element: HTMLElement): number {
  const maxScroll = element.scrollHeight - element.clientHeight;
  return maxScroll <= 0 ? 0 : element.scrollTop / maxScroll;
}

function applyScrollRatio(element: HTMLElement, ratio: number): void {
  const maxScroll = element.scrollHeight - element.clientHeight;
  element.scrollTop = maxScroll <= 0 ? 0 : maxScroll * ratio;
}

function scrollToInstant(element: HTMLElement, top: number): void {
  element.scrollTo({
    top: Math.min(maxScrollTop(element), Math.max(0, top)),
    behavior: 'instant',
  });
}

function maxScrollTop(element: HTMLElement): number {
  return Math.max(0, element.scrollHeight - element.clientHeight);
}

function sourceLineCount(): number {
  return Math.max(1, source.value.split('\n').length);
}

function editorElement(): HTMLElement | null {
  return editor.value?.getElement() ?? null;
}

function eventTargetIsEditor(target: EventTarget | null): boolean {
  const element = editorElement();
  return target instanceof Node && Boolean(element?.contains(target));
}

function editorSelectionRange(): { start: number; end: number } | null {
  return editor.value?.getSelectionRange() ?? null;
}

function editorScrollTop(): number {
  return editor.value?.getScrollTop() ?? 0;
}

function setEditorScrollTop(scrollTop: number): void {
  editor.value?.setScrollTop(scrollTop);
}

function editorLineHeight(): number {
  const element = editorElement();
  const lineHeight = element ? Number.parseFloat(window.getComputedStyle(element).lineHeight) : 0;
  return Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 22.4;
}

function interpolateLineFromAnchors(scrollTop: number, anchors: ScrollAnchor[]): number {
  const nextIndex = anchors.findIndex((anchor) => anchor.top > scrollTop);
  const before = anchors[Math.max(0, nextIndex === -1 ? anchors.length - 2 : nextIndex - 1)];
  const after = anchors[nextIndex === -1 ? anchors.length - 1 : nextIndex];
  const topSpan = after.top - before.top;
  const ratio = topSpan <= 0 ? 0 : (scrollTop - before.top) / topSpan;

  return before.line + (after.line - before.line) * ratio;
}

function interpolateTopFromAnchors(line: number, anchors: ScrollAnchor[]): number {
  const nextIndex = anchors.findIndex((anchor) => anchor.line > line);
  const before = anchors[Math.max(0, nextIndex === -1 ? anchors.length - 2 : nextIndex - 1)];
  const after = anchors[nextIndex === -1 ? anchors.length - 1 : nextIndex];
  const lineSpan = after.line - before.line;
  const ratio = lineSpan <= 0 ? 0 : (line - before.line) / lineSpan;

  return before.top + (after.top - before.top) * ratio;
}

function lineFromEditorScroll(): number {
  if (!editor.value) {
    return 1;
  }

  const linePosition = editor.value.getLinePositionAtScrollTop?.(editorScrollTop());
  if (linePosition !== null && linePosition !== undefined && Number.isFinite(linePosition)) {
    return Math.min(sourceLineCount(), Math.max(1, linePosition));
  }

  return Math.min(sourceLineCount(), Math.max(1, editorScrollTop() / editorLineHeight() + 1));
}

function lineFromEditorSelection(): number {
  const selection = editorSelectionRange();
  if (!selection) {
    return 1;
  }

  const selectionStart = Math.min(Math.max(0, selection.start), source.value.length);
  return source.value.slice(0, selectionStart).split('\n').length;
}

function syncEditorToLine(line: number): void {
  if (!editor.value) {
    return;
  }

  const exactLineTop = editor.value.getLineScrollTop(line);
  const targetTop = exactLineTop
    ?? (line - 1) * editorLineHeight();
  setEditorScrollTop(Math.min(editor.value.getMaxScrollTop(), Math.max(0, targetTop)));
}

function previewNodeScrollTop(node: HTMLElement, container: HTMLElement): number {
  const hasLayoutBox = node.getClientRects().length > 0 && container.getClientRects().length > 0;
  const nodeTop = node.getBoundingClientRect().top;
  const containerTop = container.getBoundingClientRect().top;

  if (hasLayoutBox && Number.isFinite(nodeTop) && Number.isFinite(containerTop)) {
    return Math.max(0, nodeTop - containerTop + container.scrollTop);
  }

  return Math.max(0, node.offsetTop);
}

function mermaidContainers(): HTMLElement[] {
  return Array.from(preview.value?.querySelectorAll<HTMLElement>('.mermaid-panzoom') ?? []);
}

function updateActiveMermaidDiagramIndex(): void {
  const container = preview.value;
  const diagrams = mermaidContainers();
  if (!container || diagrams.length === 0) {
    activeMermaidDiagramIndex.value = 0;
    return;
  }

  const markerTop = container.scrollTop + 48;
  activeMermaidDiagramIndex.value = diagrams.reduce((activeIndex, diagram, index) => (
    previewNodeScrollTop(diagram, container) <= markerTop ? index : activeIndex
  ), 0);
}

function navigateToMermaidDiagram(index: number): void {
  const container = preview.value;
  const diagram = mermaidContainers()[index];
  if (!container || !diagram) {
    return;
  }

  activeMermaidDiagramIndex.value = index;
  isMermaidNavigationInProgress = true;
  if (mermaidNavigationTimer !== undefined) {
    window.clearTimeout(mermaidNavigationTimer);
  }
  mermaidNavigationTimer = window.setTimeout(() => {
    isMermaidNavigationInProgress = false;
    mermaidNavigationTimer = undefined;
  }, 800);
  container.scrollTo({ top: Math.max(0, previewNodeScrollTop(diagram, container) - 24) });
}

function revealActiveMermaidIndicator(): void {
  mermaidIndicators.value
    ?.querySelector<HTMLElement>('.mermaid-page-dot.active')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

watch([activeMermaidDiagramIndex, mermaidDiagramCount], () => {
  revealActiveMermaidIndicator();
}, { flush: 'post' });

function previewAnchors(): ScrollAnchor[] {
  const container = preview.value;
  if (!container) {
    return [];
  }

  const renderedAnchors = Array.from(container.querySelectorAll<HTMLElement>('[data-source-line]'))
    .map((node) => ({
      line: Number(node.dataset.sourceLine),
      top: previewNodeScrollTop(node, container),
    }))
    .filter((anchor) => Number.isFinite(anchor.line))
    .sort((first, second) => first.line - second.line || first.top - second.top);

  const anchors = [{ line: 1, top: 0 }];
  renderedAnchors.forEach((anchor) => {
    const previous = anchors[anchors.length - 1];
    if (anchor.top > previous.top && anchor.line > previous.line) {
      anchors.push(anchor);
    }
  });

  const maxPreviewScroll = maxScrollTop(container);
  const lastAnchor = anchors[anchors.length - 1];
  if (maxPreviewScroll > lastAnchor.top && sourceLineCount() > lastAnchor.line) {
    anchors.push({ line: sourceLineCount(), top: maxPreviewScroll });
  }

  return anchors.length > 2 ? anchors : [];
}

function interpolateLineFromPreviewScroll(): number | null {
  const container = preview.value;
  if (!container) {
    return null;
  }

  const scrollTop = Math.max(0, container.scrollTop);
  const anchors = previewAnchors();
  if (anchors.length === 0) {
    return null;
  }

  return interpolateLineFromAnchors(scrollTop, anchors);
}

function interpolatePreviewScrollFromLine(line: number): number | null {
  const anchors = previewAnchors();
  if (anchors.length === 0) {
    return null;
  }

  return interpolateTopFromAnchors(line, anchors);
}

function syncPreviewToLine(line: number, lock = true, viewportOffset = 0): void {
  if (isScrollSyncBlocked('editor', lock)) {
    return;
  }

  const sourceElement = editorElement();
  const targetElement = preview.value;
  if (!sourceElement || !targetElement || isPreviewHidden.value || !isEditorVisible.value) {
    return;
  }

  if (lock) {
    lockScrollSync('editor');
  }

  const targetTop = interpolatePreviewScrollFromLine(line);
  if (targetTop === null) {
    scrollToInstant(
      targetElement,
      maxScrollTop(targetElement) * scrollRatio(sourceElement) - viewportOffset,
    );
  } else {
    scrollToInstant(targetElement, targetTop - viewportOffset);
  }
}

function resetScrollSyncLock(): void {
  if (scrollSyncFrame !== undefined) {
    window.cancelAnimationFrame(scrollSyncFrame);
    scrollSyncFrame = undefined;
  }
  if (scrollSyncInteractionTimer !== undefined) {
    window.clearTimeout(scrollSyncInteractionTimer);
    scrollSyncInteractionTimer = undefined;
  }
  scrollSyncSource = null;
  scrollSyncInteractionSource = null;
  scrollSyncPointerSource = null;
}

function lockScrollSync(source: 'editor' | 'preview'): void {
  scrollSyncSource = source;
  if (scrollSyncFrame !== undefined) {
    window.cancelAnimationFrame(scrollSyncFrame);
  }
  scrollSyncFrame = window.requestAnimationFrame(() => {
    scrollSyncSource = null;
    scrollSyncFrame = undefined;
  });
}

function isScrollSyncBlocked(source: 'editor' | 'preview', lock = true): boolean {
  return lock && (
    (scrollSyncPointerSource !== null && scrollSyncPointerSource !== source)
    || (scrollSyncInteractionSource !== null && scrollSyncInteractionSource !== source)
    || (scrollSyncSource !== null && scrollSyncSource !== source)
  );
}

function claimScrollSync(source: 'editor' | 'preview', idleDelay = scrollSyncIdleDelayMs): void {
  if (scrollSyncPointerSource && scrollSyncPointerSource !== source) {
    return;
  }
  scrollSyncInteractionSource = source;
  if (scrollSyncFrame !== undefined) {
    window.cancelAnimationFrame(scrollSyncFrame);
    scrollSyncFrame = undefined;
  }
  scrollSyncSource = null;
  if (scrollSyncInteractionTimer !== undefined) {
    window.clearTimeout(scrollSyncInteractionTimer);
  }
  if (idleDelay > 0) {
    scrollSyncInteractionTimer = window.setTimeout(() => {
      scrollSyncInteractionSource = null;
      scrollSyncInteractionTimer = undefined;
    }, idleDelay);
  }
}

function refreshScrollSyncFromScroll(source: 'editor' | 'preview'): void {
  if (isScrollSyncBlocked(source)) {
    return;
  }
  claimScrollSync(source);
}

function beginScrollSyncPointer(source: 'editor' | 'preview'): void {
  scrollSyncPointerSource = source;
  claimScrollSync(source, 0);
}

function endScrollSyncPointer(): void {
  const source = scrollSyncPointerSource;
  if (!source) {
    return;
  }
  scrollSyncPointerSource = null;
  claimScrollSync(source);
}

function syncScroll(from: 'editor' | 'preview', lock = true): void {
  if (isScrollSyncBlocked(from, lock)) {
    return;
  }

  const sourceElement = from === 'editor' ? editorElement() : preview.value;
  const targetElement = from === 'editor' ? preview.value : editorElement();
  if (!sourceElement || !targetElement || isPreviewHidden.value || !isEditorVisible.value) {
    return;
  }

  if (lock) {
    lockScrollSync(from);
  }

  if (from === 'preview') {
    const sourceScrollTop = Math.max(0, sourceElement.scrollTop);
    const sourceMaxScrollTop = maxScrollTop(sourceElement);
    if (sourceScrollTop <= 1) {
      setEditorScrollTop(0);
      return;
    }
    if (sourceMaxScrollTop > 0 && sourceScrollTop >= sourceMaxScrollTop - 1) {
      setEditorScrollTop(editor.value?.getMaxScrollTop() ?? 0);
      return;
    }

    const line = interpolateLineFromPreviewScroll();
    if (line === null) {
      applyScrollRatio(targetElement, scrollRatio(sourceElement));
    } else {
      syncEditorToLine(line);
    }
  } else {
    syncPreviewToLine(lineFromEditorScroll(), false);
  }
}

const editorScrollSync = createThrottle(() => {
  if (isScrollSyncBlocked('editor')) {
    return;
  }
  syncScroll('editor', false);
}, editorScrollSyncThrottleMs);

function onEditorScroll(): void {
  if (isRestoringDocumentScroll) {
    return;
  }
  refreshScrollSyncFromScroll('editor');
  editorScrollSync();
  updateActiveHeadingFromPreview();
  rememberScroll(activeScrollTop());
}

function onEditorFocusLineChange(): void {
  const eventTabId = activeTabId.value;
  const eventRevision = activeViewRevision;
  void nextTick(() => {
    if (eventTabId !== activeTabId.value || eventRevision !== activeViewRevision) {
      rendererLog.debug('editor.focus.skipped-stale', {
        eventTabId,
        activeTabId: activeTabId.value,
        eventRevision,
        activeViewRevision,
      });
      return;
    }
    const position = editor.value?.getCursorPosition();
    const line = position?.lineNumber ?? lineFromEditorSelection();
    activeEditorLine.value = Math.min(sourceLineCount(), Math.max(1, line));
    activeEditorColumn.value = Math.max(1, position?.column ?? 1);
    rememberCursorPosition();
    if (isRestoringDocumentScroll) {
      return;
    }
    updateActiveHeadingFromSourceLine(line);
    rememberScroll(activeScrollTop());
  });
}

function onPreviewScroll(event: Event): void {
  if (isRestoringDocumentScroll) {
    return;
  }
  refreshScrollSyncFromScroll('preview');
  if (isMermaidNavigationInProgress) {
    if (mermaidNavigationTimer !== undefined) {
      window.clearTimeout(mermaidNavigationTimer);
    }
    mermaidNavigationTimer = window.setTimeout(() => {
      isMermaidNavigationInProgress = false;
      mermaidNavigationTimer = undefined;
    }, 120);
  } else {
    updateActiveMermaidDiagramIndex();
  }
  updateActiveHeadingFromPreview();
  syncScroll('preview');
  rememberScroll((event.target as HTMLElement).scrollTop);
}

function lockActiveHeading(id: string, source: string): void {
  lockedActiveHeadingId = id;
  activeHeadingId.value = id;
  if (activeTab.value) {
    activeTab.value.activeHeadingId = id;
  }
  rendererLog.debug('heading.navigation.lock', { id, source });
}

function setActiveHeadingId(id: string, source: string): void {
  if (shouldBlockActiveHeadingUpdate(lockedActiveHeadingId, id)) {
    rendererLog.debug('heading.active.blocked', {
      lockedId: lockedActiveHeadingId,
      attemptedId: id,
      source,
    });
    return;
  }

  if (activeHeadingId.value !== id) {
    rendererLog.debug('heading.active.update', {
      from: activeHeadingId.value,
      to: id,
      source,
    });
  }
  activeHeadingId.value = id;
  if (activeTab.value) {
    activeTab.value.activeHeadingId = id;
  }
}

function scheduleHeadingNavigationCompletion(id: string): void {
  if (headingNavigationFrame !== undefined) {
    window.cancelAnimationFrame(headingNavigationFrame);
    headingNavigationFrame = undefined;
  }

  void nextTick(() => {
    window.requestAnimationFrame(() => {
      finishDocumentScrollRestore();
      headingNavigationFrame = window.requestAnimationFrame(() => {
        if (lockedActiveHeadingId === id) {
          lockedActiveHeadingId = '';
          rendererLog.debug('heading.navigation.unlock', { id });
        }
        headingNavigationFrame = undefined;
      });
    });
  });
}

function updateActiveHeadingFromSourceLine(line: number): void {
  const container = preview.value;
  if (!container) {
    const headings = flattenHeadingNodes(headingTree.value)
      .filter((node) => Number.isFinite(node.sourceLine))
      .map((node) => ({
        id: node.id,
        line: node.sourceLine ?? 0,
      }));
    setActiveHeadingId(resolveActiveHeadingIdFromSourceLine(headings, line), 'source-line-tree');
    return;
  }

  const headings = Array.from(container.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'))
    .map((heading) => ({
      id: heading.id,
      line: Number(heading.dataset.sourceLine),
    }))
    .filter((item) => item.id.length > 0 && Number.isFinite(item.line));
  setActiveHeadingId(resolveActiveHeadingIdFromSourceLine(headings, line), 'source-line-preview');
}

function previewHeadingAnchors(container: HTMLElement): Array<{ id: string; top: number }> {
  return Array.from(container.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]'))
    .map((heading) => ({
      id: heading.id,
      top: previewNodeScrollTop(heading, container),
    }))
    .filter((heading) => heading.id.length > 0);
}

function updateActiveHeadingFromPreview(): void {
  const container = preview.value;
  if (!container) {
    setActiveHeadingId('', 'preview-missing');
    return;
  }

  setActiveHeadingId(
    resolveActiveHeadingId(previewHeadingAnchors(container), container.scrollTop),
    'preview-scroll',
  );
}

function flattenHeadingNodes(nodes: HeadingNode[]): HeadingNode[] {
  return nodes.flatMap((node) => [node, ...flattenHeadingNodes(node.children)]);
}

function findHeadingNode(nodes: HeadingNode[], id: string): HeadingNode | null {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    const child = findHeadingNode(node.children, id);
    if (child) {
      return child;
    }
  }

  return null;
}

function persistSession(patch: Partial<MarkdownSession>, options: { deferred?: boolean } = {}): void {
  session.value = mergeSession(session.value, patch);
  if (options.deferred) {
    scheduleSessionSave();
  } else {
    saveSessionNow();
  }
}

function jumpToHeading(id: string): void {
  beginDocumentScrollRestore();
  lockActiveHeading(id, 'toc-jump');

  const container = preview.value;
  const heading = container?.querySelector<HTMLElement>(headingElementSelector(id));
  if (!container || !heading) {
    const node = findHeadingNode(headingTree.value, id);
    if (node?.sourceLine) {
      editor.value?.setCursorPosition({ lineNumber: node.sourceLine, column: 1 });
      syncEditorToLine(node.sourceLine);
      rememberScroll(activeScrollTop());
    }
    scheduleHeadingNavigationCompletion(id);
    return;
  }

  container.scrollTo({
    top: previewHeadingScrollTarget(previewNodeScrollTop(heading, container)),
    behavior: 'instant',
  });
  const sourceLine = Number(heading.dataset.sourceLine);
  if (Number.isFinite(sourceLine)) {
    editor.value?.setCursorPosition({ lineNumber: sourceLine, column: 1 });
    syncEditorToLine(sourceLine);
  }
  rememberScroll(container.scrollTop);
  scheduleHeadingNavigationCompletion(id);
}

function rememberedFileScrollTop(filePath: string | null): number | null {
  if (!filePath) {
    return null;
  }
  return findFileScrollPosition(session.value.fileScrollPositions, filePath)?.scrollTop ?? null;
}

function restoreTocScroll(scrollTop: number): void {
  const restoreTabId = activeTabId.value;
  const restoreRevision = activeViewRevision;
  if (tocScroller.value) {
    tocScroller.value.scrollTop = scrollTop;
  }
  void nextTick(() => {
    if (restoreTabId !== activeTabId.value || restoreRevision !== activeViewRevision) {
      return;
    }
    if (tocScroller.value) {
      tocScroller.value.scrollTop = scrollTop;
    }
    window.requestAnimationFrame(() => {
      if (restoreTabId !== activeTabId.value || restoreRevision !== activeViewRevision) {
        return;
      }
      if (tocScroller.value) {
        tocScroller.value.scrollTop = scrollTop;
      }
    });
  });
}

function restoreDocumentScroll(tab: OpenTab): void {
  if (activeTabId.value !== tab.id) {
    rendererLog.debug('tab.restore.skipped-stale', {
      restoreTabId: tab.id,
      activeTabId: activeTabId.value,
    });
    return;
  }
  if (!isRestoringDocumentScroll) {
    beginDocumentScrollRestore();
  }
  const editorTop = tab.editorScrollTop ?? tab.scrollTop;
  const previewTop = tab.previewScrollTop ?? tab.scrollTop;
  if (preview.value) {
    preview.value.scrollTop = previewTop;
  }
  setEditorScrollTop(editorTop);
  restoreTocScroll(tab.tocScrollTop ?? 0);
  updateActiveHeadingFromPreview();
  const restoreRevision = activeViewRevision;
  void nextTick(() => {
    window.requestAnimationFrame(() => {
      if (activeTabId.value !== tab.id || activeViewRevision !== restoreRevision) {
        return;
      }
      finishDocumentScrollRestore();
    });
  });
}

function prepareActiveTabTreeState(tab: OpenTab): void {
  collapsedHeadingIds.value = new Set(tab.collapsedHeadingIds);
  activeHeadingId.value = tab.activeHeadingId;
}

function restoreActiveTabState(tab: OpenTab, options: { focus?: boolean } = {}): void {
  if (activeTabId.value !== tab.id) {
    rendererLog.debug('tab.restore.skipped-stale', {
      restoreTabId: tab.id,
      activeTabId: activeTabId.value,
    });
    return;
  }

  if (headingNavigationFrame !== undefined) {
    window.cancelAnimationFrame(headingNavigationFrame);
    headingNavigationFrame = undefined;
  }
  lockedActiveHeadingId = '';
  prepareActiveTabTreeState(tab);
  const restoredActiveHeadingId = flattenHeadingIds(headingTree.value).has(tab.activeHeadingId)
    ? tab.activeHeadingId
    : '';
  activeHeadingId.value = restoredActiveHeadingId;
  activeEditorLine.value = tab.cursorPosition.lineNumber;
  activeEditorColumn.value = tab.cursorPosition.column;
  if (options.focus || tab.cursorPosition.lineNumber !== 1 || tab.cursorPosition.column !== 1) {
    editor.value?.setCursorPosition(tab.cursorPosition, { focus: false });
    if (options.focus) {
      editor.value?.focus();
    }
  }
  rendererLog.debug('tab.restore.applied', {
    tabId: tab.id,
    editorScrollTop: tab.editorScrollTop,
    previewScrollTop: tab.previewScrollTop,
    tocScrollTop: tab.tocScrollTop,
    cursorPosition: tab.cursorPosition,
    activeHeadingId: activeHeadingId.value,
  });
  restoreDocumentScroll(tab);
  if (restoredActiveHeadingId) {
    activeHeadingId.value = restoredActiveHeadingId;
    tab.activeHeadingId = restoredActiveHeadingId;
  }
}

function scheduleActiveTabRestore(tabId: string, options: { focus?: boolean } = {}): void {
  const restoreRevision = activeViewRevision;
  void nextTick(() => {
    const tab = openTabs.value.find((item) => item.id === tabId);
    if (!tab || activeTabId.value !== tabId || restoreRevision !== activeViewRevision) {
      rendererLog.debug('tab.restore.skipped-stale', {
        restoreTabId: tabId,
        activeTabId: activeTabId.value,
        restoreRevision,
        activeViewRevision,
      });
      return;
    }
    restoreActiveTabState(tab, options);
  });
}

function scrollActiveDocumentToTop(): void {
  if (hasPreviewPane.value && !isPreviewHidden.value && preview.value) {
    preview.value.scrollTop = 0;
    syncScroll('preview', false);
    updateActiveHeadingFromPreview();
    rememberScroll(0);
    return;
  }

  if (isEditorVisible.value && editor.value) {
    setEditorScrollTop(0);
    syncScroll('editor', false);
    updateActiveHeadingFromSourceLine(1);
    rememberScroll(0);
  }
}

function tabSwitchShortcut(index: number): string | null {
  return index >= 0 && index < 9 ? `${shortcutModifier.value}+${index + 1}` : null;
}

function tabTitle(tab: OpenTab, index: number): string {
  const path = tab.file.path ?? '未保存的新文档';
  const shortcut = tabSwitchShortcut(index);
  return shortcut ? `${path}\n${shortcut} 切换到此标签页` : path;
}

function activateTab(tabId: string, options: { syncPersist?: boolean } = {}): void {
  syncActiveTabState();
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab) {
    return;
  }

  beginDocumentScrollRestore();
  activeViewRevision += 1;
  activeTabId.value = tab.id;
  prepareActiveTabTreeState(tab);
  currentFile.value = tab.file;
  source.value = tab.source;
  lastSavedContent.value = tab.lastSavedContent;
  status.value = tab.file.path ?? '未保存的新文档';
  selectedAssetPath.value = '';
  const tabViewState = effectiveViewStateForFile(tab.file, {
    viewMode: tab.viewMode,
    previewFullscreen: tab.previewFullscreen,
  });
  persistTabSession({
    filePath: tab.file.path,
    activeTabId: tab.id,
    fileScrollPositions: tab.file.path
      ? addFileScrollPosition(session.value.fileScrollPositions, tab.file.path, tab.scrollTop)
      : session.value.fileScrollPositions,
    scrollTop: tab.scrollTop,
    viewMode: tabViewState.viewMode,
  }, { syncActive: false, syncPersist: options.syncPersist });
  void refreshImageAssets(tab.file.path ?? undefined);
  scheduleActiveTabRestore(tab.id, { focus: true });
  void renderMermaid();
}

function setFile(file: MarkdownFile, scrollTop = 0, options: { external?: boolean; persist?: boolean } = {}): void {
  const normalizedFile = setFileEncoding(file, file.encoding);
  const requestedScrollTop = options.external ? 0 : scrollTop;
  const rememberedScrollTop = options.external ? 0 : rememberedFileScrollTop(normalizedFile.path);
  let nextScrollTop = requestedScrollTop > 0 ? requestedScrollTop : rememberedScrollTop ?? requestedScrollTop;
  if (options.external) {
    session.value = mergeSession(session.value, { scrollTop: 0 });
  }
  syncActiveTabState();
  const tabId = normalizedFile.path ? tabIdForPath(normalizedFile.path) : nextDraftId();
  const existing = openTabs.value.find((tab) => tab.id === tabId);
  const incomingBaseState: ViewState = {
    viewMode: options.external ? 'preview' : session.value.viewMode,
    previewFullscreen: false,
  };
  let activeTabViewState = effectiveViewStateForFile(normalizedFile, incomingBaseState);
  if (existing) {
    nextScrollTop = options.external ? 0 : existing.scrollTop;
    existing.file = normalizedFile;
    existing.source = normalizedFile.content;
    existing.lastSavedContent = normalizedFile.content;
    existing.scrollTop = nextScrollTop;
    if (options.external) {
      existing.editorScrollTop = 0;
      existing.previewScrollTop = 0;
      existing.tocScrollTop = 0;
      existing.cursorPosition = { lineNumber: 1, column: 1 };
      existing.activeHeadingId = '';
      existing.collapsedHeadingIds = [];
      existing.viewMode = activeTabViewState.viewMode;
      existing.previewFullscreen = false;
    } else {
      activeTabViewState = effectiveViewStateForFile(normalizedFile, {
        viewMode: existing.viewMode,
        previewFullscreen: existing.previewFullscreen,
      });
    }
  } else {
    openTabs.value.push({
      id: tabId,
      file: normalizedFile,
      source: normalizedFile.content,
      lastSavedContent: normalizedFile.content,
      scrollTop: nextScrollTop,
      editorScrollTop: nextScrollTop,
      previewScrollTop: nextScrollTop,
      tocScrollTop: 0,
      cursorPosition: { lineNumber: 1, column: 1 },
      activeHeadingId: '',
      collapsedHeadingIds: [],
      ...tabViewStateForFile(normalizedFile, incomingBaseState),
    });
  }
  session.value = mergeSession(session.value, { viewMode: activeTabViewState.viewMode });
  beginDocumentScrollRestore();
  activeViewRevision += 1;
  activeTabId.value = tabId;
  const tabForRestore = openTabs.value.find((tab) => tab.id === tabId);
  if (tabForRestore) {
    prepareActiveTabTreeState(tabForRestore);
  } else {
    rendererLog.warn('tab.restore.missing', { tabId });
  }
  currentFile.value = normalizedFile;
  source.value = normalizedFile.content;
  lastSavedContent.value = normalizedFile.content;
  if (options.persist !== false) {
    persistOpenedFile(normalizedFile, nextScrollTop, tabId);
  }
  status.value = normalizedFile.path ?? '未保存的新文档';
  void refreshImageAssets(normalizedFile.path ?? undefined);
  scheduleActiveTabRestore(tabId);
}

async function closeTabNow(tabId: string): Promise<void> {
  const index = openTabs.value.findIndex((tab) => tab.id === tabId);
  if (index === -1) {
    return;
  }

  openTabs.value.splice(index, 1);
  if (openTabs.value.length === 0) {
    activeTabId.value = null;
    currentFile.value = null;
    source.value = '';
    lastSavedContent.value = '';
    status.value = '请选择或打开一个支持的文档';
    persistTabSession(
      { filePath: null, tabs: [], activeTabId: null, scrollTop: 0 },
      { syncActive: false, syncPersist: true },
    );
    await closeApplication();
    return;
  }

  const nextTab = openTabs.value[Math.min(index, openTabs.value.length - 1)];
  activateTab(nextTab.id, { syncPersist: true });
}

async function closeTab(tabId: string, event?: MouseEvent): Promise<void> {
  event?.stopPropagation();
  syncActiveTabState();
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab) {
    return;
  }

  if (tab.source !== tab.lastSavedContent) {
    closeConfirmationTargetTabId.value = tab.id;
    closeConfirmationVisible.value = true;
    return;
  }

  await closeTabNow(tab.id);
}

function startTabDrag(tabId: string, event: DragEvent): void {
  draggedTabId.value = tabId;
  event.dataTransfer?.setData('text/plain', tabId);
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
  }
}

function dropTabOn(tabId: string, event: DragEvent): void {
  const sourceTabId = draggedTabId.value ?? event.dataTransfer?.getData('text/plain');
  draggedTabId.value = null;
  if (!sourceTabId || sourceTabId === tabId) {
    return;
  }

  syncActiveTabState();
  const sourceIndex = openTabs.value.findIndex((tab) => tab.id === sourceTabId);
  const targetIndex = openTabs.value.findIndex((tab) => tab.id === tabId);
  if (sourceIndex < 0 || targetIndex < 0) {
    return;
  }

  const [movedTab] = openTabs.value.splice(sourceIndex, 1);
  openTabs.value.splice(targetIndex, 0, movedTab);
  persistTabSession({}, { syncPersist: true });
}

function dropTabIntoGroup(groupId: string, event: DragEvent): void {
  const tabId = draggedTabId.value ?? event.dataTransfer?.getData('text/plain');
  draggedTabId.value = null;
  if (!tabId || !openTabs.value.some((tab) => tab.id === tabId)) return;
  persistTabSession({ tabGroups: moveTabToGroup(tabGroups.value, tabId, groupId) });
}

function createGroupForTab(tabId: string): void {
  closeTabContextMenu();
  tabGroupDialog.value = { tabId, name: '' };
  void nextTick(() => tabGroupNameInput.value?.focus());
}

function submitTabGroup(): void {
  const dialog = tabGroupDialog.value;
  const name = dialog?.name.trim();
  if (!dialog || !name) return;
  const id = `group:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
  persistTabSession({ tabGroups: createTabGroup(tabGroups.value, id, name, dialog.tabId) });
  tabGroupDialog.value = null;
}

function addTabToGroup(tabId: string, groupId: string): void {
  persistTabSession({ tabGroups: moveTabToGroup(tabGroups.value, tabId, groupId) });
  closeTabContextMenu();
}

function removeTabFromGroup(tabId: string): void {
  persistTabSession({ tabGroups: removeTabFromGroups(tabGroups.value, tabId) });
  closeTabContextMenu();
}

function removeContextTabFromGroup(): void {
  if (tabContextMenu.value) removeTabFromGroup(tabContextMenu.value.tabId);
}

function toggleGroup(groupId: string): void {
  persistTabSession({ tabGroups: toggleTabGroup(tabGroups.value, groupId) });
}

function finishTabDrag(): void {
  draggedTabId.value = null;
}

function updateTabOverflow(): void {
  const el = tabTrack.value;
  const next = el
    ? computeTabOverflowState({ clientWidth: el.clientWidth, scrollLeft: el.scrollLeft, scrollWidth: el.scrollWidth })
    : { ...NO_TAB_OVERFLOW };
  if (sameTabOverflowState(tabOverflow.value, next)) {
    return;
  }
  tabOverflow.value = next;
  if (!next.hasOverflow) {
    allTabsMenuOpen.value = false;
  }
}

function revealActiveTab(): void {
  tabTrack.value
    ?.querySelector<HTMLElement>('.tab-button.active')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function scrollTabs(direction: -1 | 1): void {
  const el = tabTrack.value;
  if (!el) {
    return;
  }
  el.scrollLeft = nextTabScrollLeft(el.scrollLeft, el.clientWidth, el.scrollWidth, direction);
  updateTabOverflow();
}

function onTabbarWheel(event: WheelEvent): void {
  const el = tabTrack.value;
  if (!el) {
    return;
  }
  const next = tabScrollLeftForWheel(el.scrollLeft, el.clientWidth, el.scrollWidth, event.deltaX, event.deltaY);
  if (next === el.scrollLeft) {
    return;
  }
  event.preventDefault();
  el.scrollLeft = next;
  updateTabOverflow();
}

function toggleAllTabsMenu(): void {
  allTabsMenuOpen.value = !allTabsMenuOpen.value;
}

function selectTabFromOverflow(tabId: string): void {
  allTabsMenuOpen.value = false;
  activateTab(tabId);
}

watch(tabTrack, (el, _previous, onCleanup) => {
  if (!el) {
    tabOverflow.value = { ...NO_TAB_OVERFLOW };
    allTabsMenuOpen.value = false;
    return;
  }
  updateTabOverflow();
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(updateTabOverflow);
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  }
}, { flush: 'post' });

watch([tabBarItems, activeTabId], () => {
  updateTabOverflow();
  if (tabOverflow.value.hasOverflow) {
    revealActiveTab();
  }
}, { flush: 'post' });

function fitContextMenuWithinViewport(
  menu: { x: number; y: number } | null,
  element: HTMLElement | null,
): void {
  if (!menu || !element) {
    return;
  }
  const rect = element.getBoundingClientRect();
  const position = clampContextMenuPosition({
    x: menu.x,
    y: menu.y,
    menuWidth: rect.width,
    menuHeight: rect.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  });
  menu.x = position.x;
  menu.y = position.y;
}

function openTabContextMenu(tabId: string, event: MouseEvent): void {
  event.preventDefault();
  allTabsMenuOpen.value = false;
  activateTab(tabId);
  tabContextMenu.value = {
    tabId,
    x: event.clientX,
    y: event.clientY,
  };
  void nextTick(() => fitContextMenuWithinViewport(tabContextMenu.value, tabContextMenuElement.value));
}

function openRenameFileDialog(tabId: string): void {
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab?.file.path) {
    return;
  }

  closeTabContextMenu();
  renameFileDialog.value = {
    filePath: tab.file.path,
    tabId,
    name: tab.file.name,
    error: '',
    isRenaming: false,
  };
  void nextTick(() => {
    renameFileInput.value?.focus();
    renameFileInput.value?.select();
  });
}

function openRenameWorkspaceFileDialog(filePath: string, name: string): void {
  workspaceFileContextMenu.value = null;
  renameFileDialog.value = { filePath, name, error: '', isRenaming: false };
  void nextTick(() => {
    renameFileInput.value?.focus();
    renameFileInput.value?.select();
  });
}

function closeRenameFileDialog(): void {
  if (renameFileDialog.value?.isRenaming) {
    return;
  }
  renameFileDialog.value = null;
  void nextTick(() => editor.value?.focus());
}

function renamedSiblingPath(filePath: string, newName: string): string {
  const separatorIndex = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return `${filePath.slice(0, separatorIndex + 1)}${newName}`;
}

async function submitRenameFile(): Promise<void> {
  const dialog = renameFileDialog.value;
  const tab = dialog?.tabId ? openTabs.value.find((item) => item.id === dialog.tabId) : undefined;
  const newName = dialog?.name.trim() ?? '';
  if (!dialog || dialog.isRenaming) {
    return;
  }
  if (!newName || newName === '.' || newName === '..' || /[\\/\0]/.test(newName)) {
    dialog.error = '请输入有效的文件名';
    return;
  }
  const oldName = tab?.file.name ?? dialog.filePath.split(/[\\/]/).at(-1) ?? dialog.name;
  const oldPath = tab?.file.path ?? dialog.filePath;
  if (newName === oldName) {
    closeRenameFileDialog();
    return;
  }
  if (!bridge?.renameMarkdownFile) {
    dialog.error = '当前环境不支持文件重命名';
    return;
  }

  const targetPath = renamedSiblingPath(oldPath, newName);
  if (openTabs.value.some((item) => item !== tab && item.id === tabIdForPath(targetPath))) {
    dialog.error = '该文件已在另一个标签页打开';
    return;
  }

  dialog.isRenaming = true;
  dialog.error = '';
  try {
    const renamedFile = await bridge.renameMarkdownFile(oldPath, newName);
    if (!renamedFile.path) {
      throw new Error('重命名后没有返回有效的文件路径');
    }
    if (tab) {
      const previousTabId = tab.id;
      const nextTabId = tabIdForPath(renamedFile.path);
      tab.id = nextTabId;
      tab.file = setFileEncoding({ ...renamedFile, content: tab.source }, renamedFile.encoding ?? tab.file.encoding);
      if (activeTabId.value === previousTabId) {
        activeTabId.value = nextTabId;
        currentFile.value = tab.file;
      }

      const sessionReferences = renameSessionFileReferences(session.value, oldPath, renamedFile.path, renamedFile.name);
      persistTabSession({ ...sessionReferences, filePath: renamedFile.path, activeTabId: nextTabId }, { syncActive: false, syncPersist: true });
    } else {
      selectedWorkspacePath.value = renamedFile.path;
      await refreshWorkspaceAfterRename();
    }
    status.value = `已将 ${oldName} 重命名为 ${renamedFile.name}`;
    dialog.isRenaming = false;
    closeRenameFileDialog();
  } catch (error) {
    dialog.error = error instanceof Error ? error.message : '重命名失败';
  } finally {
    if (renameFileDialog.value === dialog) {
      dialog.isRenaming = false;
    }
  }
}

function closeTabContextMenu(): void {
  tabContextMenu.value = null;
}

function closeFloatingMenus(event?: MouseEvent): void {
  closeTabContextMenu();
  workspaceFileContextMenu.value = null;
  if (!(event?.target instanceof HTMLElement && event.target.closest('.tabbar-overflow-menu'))) {
    allTabsMenuOpen.value = false;
  }
  if (event?.target instanceof HTMLElement && event.target.closest('.recent-files-menu')) {
    return;
  }
  recentFilesOpen.value = false;
  if (event?.target instanceof HTMLElement && event.target.closest('.help-menu')) {
    return;
  }
  helpPopoverPinned.value = false;
}

function toggleHelpPopover(): void {
  helpPopoverPinned.value = !helpPopoverPinned.value;
}

function duplicateTab(tabId: string): void {
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab) {
    return;
  }

  createNewMarkdownTab(tab.source, `${tab.file.name.replace(/\.md$/i, '')} 副本.md`);
  status.value = `已复制标签页 ${tab.file.name}`;
  closeTabContextMenu();
}

async function copyTextToClipboard(text: string, successMessage: string): Promise<void> {
  await navigator.clipboard?.writeText(text);
  status.value = successMessage;
}

async function copyTabPath(tabId: string): Promise<void> {
  const tab = openTabs.value.find((item) => item.id === tabId);
  const path = tab ? tabPath(tab) : null;
  if (!path) {
    status.value = '当前标签页还没有文件路径';
    closeTabContextMenu();
    return;
  }

  await copyTextToClipboard(path, '已复制文件路径');
  closeTabContextMenu();
}

async function copyTabContent(tabId: string): Promise<void> {
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab) {
    return;
  }

  syncActiveTabState();
  await copyTextToClipboard(tab.source, '已复制文档内容');
  closeTabContextMenu();
}

async function revealTabInFolder(tabId: string): Promise<void> {
  const tab = openTabs.value.find((item) => item.id === tabId);
  const path = tab ? tabPath(tab) : null;
  if (!tab || !path || !bridge?.revealInFolder) {
    status.value = '当前标签页还没有文件路径';
    closeTabContextMenu();
    return;
  }

  await bridge.revealInFolder(path);
  status.value = `已在文件夹中定位 ${tab.file.name}`;
  closeTabContextMenu();
}

function markCodeCopyButtonCopied(button: HTMLButtonElement): void {
  const previousTimer = codeCopyResetTimers.get(button);
  if (previousTimer !== undefined) {
    window.clearTimeout(previousTimer);
  }

  button.classList.add('is-copied');
  button.setAttribute('aria-label', '已复制');
  button.setAttribute('title', '已复制');
  button.innerHTML = codeCopySuccessSvg;

  const resetTimer = window.setTimeout(() => {
    button.classList.remove('is-copied');
    button.setAttribute('aria-label', '复制代码');
    button.setAttribute('title', '复制代码');
    button.innerHTML = codeCopyIconSvg;
    codeCopyResetTimers.delete(button);
  }, 1200);
  codeCopyResetTimers.set(button, resetTimer);
}

async function copyCodeBlock(container: HTMLElement, button: HTMLButtonElement): Promise<void> {
  const code = container.querySelector('code')?.textContent;
  if (!code) {
    status.value = '没有可复制的代码';
    return;
  }

  try {
    await copyTextToClipboard(code, '已复制代码');
    markCodeCopyButtonCopied(button);
  } catch {
    status.value = '复制代码失败';
  }
}

async function saveContextTabAs(tabId: string): Promise<void> {
  await saveTabAs(tabId);
  closeTabContextMenu();
}

function openMarkdownRequest(request: MarkdownOpenRequest): void {
  setFile(request.file, 0, { external: request.external });
}

function queueMarkdownOpenRequest(request: MarkdownOpenRequest): void {
  queuedOpenRequests.push(request);
  void flushQueuedOpenRequests();
}

async function flushQueuedOpenRequests(): Promise<void> {
  if (isRestoringStartup || isFlushingOpenQueue) {
    return;
  }

  isFlushingOpenQueue = true;
  try {
    while (queuedOpenRequests.length > 0) {
      const request = queuedOpenRequests.shift();
      if (request) {
        openMarkdownRequest(request);
        await nextTick();
      }
    }
  } finally {
    isFlushingOpenQueue = false;
  }
}

function createNewMarkdownTab(content = '', name?: string): void {
  syncActiveTabState();
  const tabName = name ?? `未命名-${untitledCounter}.md`;
  const tab: OpenTab = {
    id: nextDraftId(),
    file: {
      path: null,
      name: tabName,
      content,
      encoding: defaultTextEncoding,
    },
    source: content,
    lastSavedContent: '',
    scrollTop: 0,
    editorScrollTop: 0,
    previewScrollTop: 0,
    tocScrollTop: 0,
    cursorPosition: { lineNumber: 1, column: 1 },
    activeHeadingId: '',
    collapsedHeadingIds: [],
    viewMode: 'editor',
    previewFullscreen: false,
    editorWidth: session.value.editorWidth,
  };
  openTabs.value.push(tab);
  beginDocumentScrollRestore();
  activeViewRevision += 1;
  activeTabId.value = tab.id;
  prepareActiveTabTreeState(tab);
  currentFile.value = tab.file;
  source.value = tab.source;
  lastSavedContent.value = tab.lastSavedContent;
  selectedAssetPath.value = '';
  imageAssets.value = [];
  status.value = '未保存的新 Markdown 文件';
  persistTabSession({ viewMode: 'editor' }, { syncActive: false, syncPersist: true });
  scheduleActiveTabRestore(tab.id);
  void renderMermaid();
}

async function openFile(): Promise<void> {
  const file = await bridge?.openMarkdownFile();
  if (file) {
    setFile(file, 0);
  }
}

async function chooseWorkspaceFolder(): Promise<void> {
  const selectedPath = await bridge?.chooseDirectory?.();
  if (!selectedPath) return;
  workspacePath.value = selectedPath;
  window.localStorage.setItem('markdown-editor.workspace-path', selectedPath);
  workspaceSearch.value = '';
  workspaceSearchResults.value = [];
  await loadWorkspaceEntries();
}

async function loadWorkspaceEntries(): Promise<void> {
  if (!workspacePath.value || !bridge?.listDirectory) return;
  workspaceError.value = '';
  try {
    workspaceEntries.value = await bridge.listDirectory(workspacePath.value, workspacePath.value);
  } catch {
    workspaceEntries.value = [];
    workspaceError.value = '无法读取此文件夹';
  }
}

async function refreshWorkspaceAfterRename(): Promise<void> {
  await loadWorkspaceEntries();
  workspaceTreeRevision.value += 1;
  const query = workspaceSearch.value.trim();
  if (!query) return;
  const generation = ++workspaceSearchGeneration;
  workspaceSearchResults.value = [];
  workspaceIsSearching.value = true;
  await searchWorkspace(query, workspaceSearchContent.value, workspacePath.value, generation);
}

function openWorkspaceContextMenu(menu: WorkspaceFileContextMenu): void {
  selectedWorkspacePath.value = menu.path;
  workspaceFileContextMenu.value = { ...menu };
  void nextTick(() => fitContextMenuWithinViewport(workspaceFileContextMenu.value, workspaceFileContextMenuElement.value));
}

function openSelectedWorkspaceFile(): void {
  const filePath = workspaceFileContextMenu.value?.path;
  workspaceFileContextMenu.value = null;
  if (filePath) void openFilePath(filePath);
}

function setSidebarView(view: 'outline' | 'files'): void {
  sidebarView.value = view;
  window.localStorage.setItem('markdown-editor.sidebar-view', view);
}

function setWorkspaceSort(sortBy: WorkspaceSortKey): void {
  workspaceSortBy.value = sortBy;
  workspaceSortDirection.value = sortBy === 'name' ? 'asc' : 'desc';
}

async function searchWorkspace(query: string, contentMode: boolean, rootPath: string, generation: number): Promise<void> {
  if (!bridge?.listDirectory) {
    workspaceIsSearching.value = false;
    return;
  }

  const pending = [rootPath];
  const matches: DirectoryEntry[] = [];
  let inspectedEntries = 0;
  let skipped = false;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  while (pending.length && inspectedEntries < 10_000) {
    const directoryPath = pending.shift()!;
    try {
      const entries = contentMode
        ? await bridge.listDirectory(rootPath, directoryPath, normalizedQuery)
        : await bridge.listDirectory(rootPath, directoryPath);
      if (generation !== workspaceSearchGeneration) return;
      inspectedEntries += entries.length;
      for (const entry of entries) {
        const matched = contentMode ? entry.contentMatch === 'match' : entry.name.toLocaleLowerCase().includes(normalizedQuery);
        if (matched) matches.push(entry);
        if (entry.isDirectory) pending.push(entry.path);
        if (entry.contentMatch === 'skipped') skipped = true;
      }
    } catch {
      skipped = true;
      if (generation !== workspaceSearchGeneration) return;
    }
  }

  workspaceSearchResults.value = matches;
  workspaceSearchLimited.value = pending.length > 0;
  workspaceSearchSkipped.value = contentMode && skipped;
  workspaceIsSearching.value = false;
}

watch([workspaceSearch, workspaceSearchContent, workspacePath], ([query, contentMode, rootPath]) => {
  const generation = ++workspaceSearchGeneration;
  window.clearTimeout(workspaceSearchTimer);
  workspaceSearchResults.value = [];
  workspaceSearchLimited.value = false;
  workspaceSearchSkipped.value = false;
  workspaceIsSearching.value = !!query.trim() && !!rootPath;
  if (workspaceIsSearching.value) {
    workspaceSearchTimer = window.setTimeout(() => void searchWorkspace(query, contentMode, rootPath, generation), 250);
  }
});

async function openFilePath(filePath: string, encoding?: TextEncoding): Promise<void> {
  if (!bridge) {
    return;
  }

  try {
    setFile(await readMarkdownFileWithEncoding(filePath, encoding), 0);
  } catch {
    status.value = `无法打开 ${filePath}`;
    persistSession({
      recentFiles: removeRecentFile(session.value.recentFiles, filePath),
    });
  }
}

function applyFreshFileContent(file: MarkdownFile, message: string): void {
  if (!file.path) {
    return;
  }
  const freshFile = setFileEncoding(file, file.encoding);
  const tab = openTabs.value.find((item) => item.file.path === file.path);
  if (!tab) {
    return;
  }

  const scrollTop = tab.scrollTop;
  tab.file = freshFile;
  tab.lastSavedContent = freshFile.content;
  tab.source = freshFile.content;

  if (tab.id !== activeTabId.value) {
    persistTabSession(undefined, { syncActive: false, deferred: true });
    return;
  }

  beginDocumentScrollRestore();
  currentFile.value = freshFile;
  lastSavedContent.value = freshFile.content;
  source.value = freshFile.content;
  status.value = message;
  persistTabSession({
    filePath: file.path,
    tabs: serializedOpenTabs(),
    scrollTop,
  }, { syncActive: false, deferred: true });
  void refreshImageAssets(file.path ?? undefined);
  scheduleActiveTabRestore(tab.id);
  void renderMermaid();
}

function onMarkdownFileChanged(file: MarkdownFile): void {
  if (!file.path) {
    return;
  }
  const tab = openTabs.value.find((item) => item.file.path === file.path);
  if (!tab) {
    return;
  }
  if (tab.source === file.content && tab.lastSavedContent === file.content) {
    return;
  }
  if (tab.source !== tab.lastSavedContent) {
    if (tab.id === activeTabId.value) {
      status.value = '磁盘文件已更新；当前有未保存修改，未自动刷新';
    }
    return;
  }

  applyFreshFileContent(file, `已自动刷新 ${file.path}`);
}

async function refreshCurrentFile(): Promise<void> {
  const filePath = currentFile.value?.path;
  if (!filePath || !bridge) {
    return;
  }
  if (hasUnsavedChanges.value) {
    status.value = '当前有未保存修改，未从磁盘刷新';
    return;
  }

  try {
    applyFreshFileContent(await readMarkdownFileWithEncoding(filePath, currentEncoding.value), `已刷新 ${filePath}`);
  } catch {
    status.value = `无法刷新 ${filePath}`;
  }
}

function setCurrentFileEncoding(encoding: unknown): void {
  const normalized = normalizeTextEncoding(encoding);
  const tab = activeTab.value;
  if (!tab || !currentFile.value) {
    return;
  }

  const nextFile = setFileEncoding(currentFile.value, normalized);
  currentFile.value = nextFile;
  tab.file = nextFile;
  persistTabSession({
    tabs: serializedOpenTabs(),
    fileEncodings: currentFile.value.path
      ? rememberFileEncoding(session.value.fileEncodings, currentFile.value.path, normalized, true)
      : session.value.fileEncodings,
  }, { syncActive: false });
  status.value = `当前编码 ${textEncodingLabel(normalized)}；保存时将使用该编码`;
}

function onEncodingChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  setCurrentFileEncoding(value);
}

async function reopenCurrentFileWithEncoding(): Promise<void> {
  const filePath = currentFile.value?.path;
  if (!filePath || !bridge) {
    status.value = `新文件保存时将使用 ${currentEncodingLabel.value}`;
    return;
  }
  if (hasUnsavedChanges.value) {
    status.value = '当前有未保存修改，未重新读取磁盘';
    return;
  }

  try {
    applyFreshFileContent(
      await readMarkdownFileWithEncoding(filePath, currentEncoding.value),
      `已用 ${currentEncodingLabel.value} 重新打开 ${filePath}`,
    );
  } catch {
    status.value = `无法用 ${currentEncodingLabel.value} 重新打开 ${filePath}`;
  }
}

function isSupportedDocumentPath(filePath: string): boolean {
  const extension = filePath.split('.').pop()?.toLowerCase() ?? '';
  return supportedDocumentExtensions.includes(extension as (typeof supportedDocumentExtensions)[number]);
}

function toggleRecentFiles(): void {
  if (recentFileOptions.value.length === 0) {
    return;
  }
  recentFilesOpen.value = !recentFilesOpen.value;
  if (recentFilesOpen.value) recentFileSearch.value = '';
}

async function openRecentFilePath(filePath: string): Promise<void> {
  recentFilesOpen.value = false;
  await openFilePath(filePath);
}

function deleteRecentFile(filePath: string): void {
  if (isOpenFilePath(filePath)) {
    persistSession({
      recentFiles: protectOpenFilesInRecentFiles(session.value.recentFiles),
    });
    recentFilesOpen.value = true;
    status.value = `已打开的文件会保留在最近文件中：${recentFileName(filePath)}`;
    return;
  }
  persistSession({
    recentFiles: removeRecentFile(session.value.recentFiles, filePath),
  });
  if (recentFileOptions.value.length <= 1) {
    recentFilesOpen.value = false;
  }
  status.value = `已从最近文件移除 ${recentFileName(filePath)}`;
}

async function onDropFile(event: DragEvent): Promise<void> {
  const files = Array.from(event.dataTransfer?.files ?? []);
  const documentFile = files.find((file) => {
    const filePath = bridge?.getPathForFile(file) || (file as File & { path?: string }).path || file.name;
    return isSupportedDocumentPath(filePath);
  });
  const filePath = documentFile
    ? bridge?.getPathForFile(documentFile) || (documentFile as File & { path?: string }).path
    : undefined;

  if (!filePath) {
    status.value = '请拖入 Markdown、HTML、Text 或 JSON 文件';
    return;
  }

  await openFilePath(filePath);
}

async function saveCurrentFile(): Promise<void> {
  await saveCurrentFileAndReport();
}

async function saveCurrentFileAndReport(): Promise<boolean> {
  if (!currentFile.value || !bridge) {
    return false;
  }
  if (!currentFile.value.path) {
    await saveTabAs(activeTabId.value);
    return source.value === lastSavedContent.value && Boolean(currentFile.value?.path);
  }
  if (!hasUnsavedChanges.value) {
    return true;
  }

  currentFile.value = await saveMarkdownFileWithEncoding(currentFile.value.path, source.value, currentEncoding.value);
  lastSavedContent.value = currentFile.value.content;
  if (activeTab.value) {
    activeTab.value.file = currentFile.value;
    activeTab.value.source = source.value;
    activeTab.value.lastSavedContent = lastSavedContent.value;
  }
  status.value = `已保存 ${currentFile.value.path}（${currentEncodingLabel.value}）`;
  scheduleSessionSave();
  return true;
}

async function saveTabAs(tabId: string | null): Promise<void> {
  const tab = openTabs.value.find((item) => item.id === tabId);
  if (!tab || !bridge?.saveMarkdownFileAs) {
    return;
  }

  syncActiveTabState();
  const saved = await saveMarkdownFileAsWithEncoding(tab.source, saveAsDefaultNameForTab(tab), tab.file.encoding);
  if (!saved?.path) {
    status.value = '已取消另存为';
    return;
  }

  const nextId = tabIdForPath(saved.path);
  const duplicateIndex = openTabs.value.findIndex((item) => item.id === nextId && item !== tab);
  if (duplicateIndex >= 0) {
    openTabs.value.splice(duplicateIndex, 1);
  }
  tab.id = nextId;
  tab.file = saved;
  tab.source = saved.content;
  tab.lastSavedContent = saved.content;
  activeTabId.value = nextId;
  currentFile.value = saved;
  source.value = saved.content;
  lastSavedContent.value = saved.content;
  status.value = `已另存为 ${saved.path}（${textEncodingLabel(saved.encoding)}）`;
  session.value = mergeSession(session.value, {
    filePath: saved.path,
    activeTabId: nextId,
    recentFiles: addRecentFile(session.value.recentFiles, saved.path),
  });
  await refreshImageAssets(saved.path);
  saveSessionSynchronouslyNow();
}

function currentExportPayload(options: { relativeImages: boolean }): ExportDocumentPayload | null {
  const markdownPath = currentFilePath();
  if (!currentFile.value || !markdownPath || !preview.value) {
    status.value = '请先保存当前文档';
    return null;
  }

  const clone = preview.value.cloneNode(true) as HTMLElement;
  if (options.relativeImages) {
    clone.querySelectorAll<HTMLImageElement>('img[data-original-src]').forEach((image) => {
      image.src = image.dataset.originalSrc ?? image.getAttribute('src') ?? '';
      image.removeAttribute('data-original-src');
    });
  }

  return {
    markdownPath,
    title: currentFile.value.name,
    bodyHtml: clone.innerHTML,
    theme: session.value.theme,
  };
}

async function exportDocument(format: 'html' | 'pdf'): Promise<void> {
  if (!bridge) {
    return;
  }

  await renderMermaid();
  const payload = currentExportPayload({ relativeImages: format === 'html' });
  if (!payload) {
    return;
  }

  const exportedPath = format === 'html'
    ? await bridge.exportHtml(payload)
    : await bridge.exportPdf(payload);
  status.value = exportedPath ? `已导出 ${exportedPath}` : '已取消导出';
}

function editorInsertionRange(): EditorInsertionRange | null {
  const selection = editorSelectionRange();
  if (!selection) {
    return null;
  }

  return {
    start: selection.start,
    end: selection.end,
    scrollTop: editorScrollTop(),
  };
}

function replaceEditorRange(
  replacement: string,
  range: EditorInsertionRange | null,
  selectionStartOffset = replacement.length,
  selectionEndOffset = selectionStartOffset,
): void {
  const element = editor.value;
  if (!element || !range) {
    source.value += replacement;
    return;
  }

  if (typeof element.replaceRange === 'function') {
    element.replaceRange(replacement, {
      end: range.end,
      scrollTop: range.scrollTop,
      start: range.start,
      selectionEndOffset,
      selectionStartOffset,
    });
    return;
  }

  const start = Math.min(Math.max(0, range.start), source.value.length);
  const end = Math.min(Math.max(start, range.end), source.value.length);
  source.value = `${source.value.slice(0, start)}${replacement}${source.value.slice(end)}`;
  void nextTick(() => {
    editor.value?.focus();
    editor.value?.setSelectionRange(start + selectionStartOffset, start + selectionEndOffset);
    editor.value?.setScrollTop(range.scrollTop);
  });
}

function replaceSelection(replacement: string, selectionStartOffset = replacement.length, selectionEndOffset = selectionStartOffset): void {
  replaceEditorRange(replacement, editorInsertionRange(), selectionStartOffset, selectionEndOffset);
}

function selectedEditorText(): string {
  const selection = editorSelectionRange();
  return selection ? source.value.slice(selection.start, selection.end) : '';
}

function insertTable(): void {
  replaceSelection('| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n');
}

function insertLink(): void {
  const text = selectedEditorText() || '链接文本';
  const snippet = `[${text}](https://example.com)`;
  replaceSelection(snippet, text.length + 3, snippet.length - 1);
}

function insertCodeBlock(): void {
  const text = selectedEditorText() || '代码';
  const snippet = `\`\`\`\n${text}\n\`\`\`\n`;
  replaceSelection(snippet, 4, 4 + text.length);
}

function applyFormatResult(result: FormatResult): void {
  replaceEditorRange(
    result.replacement,
    { start: result.rangeStart, end: result.rangeEnd, scrollTop: editorScrollTop() },
    result.cursorStart,
    result.cursorEnd,
  );
}

let formatShortcutGuard: { action: FormatShortcutAction; at: number } | null = null;

function shouldSkipDuplicateFormatShortcut(action: FormatShortcutAction): boolean {
  const now = Date.now();
  if (formatShortcutGuard && formatShortcutGuard.action === action && now - formatShortcutGuard.at < 80) {
    return true;
  }
  formatShortcutGuard = { action, at: now };
  return false;
}

function executeFormatShortcut(action: FormatShortcutAction, source: 'window' | 'editor'): void {
  if (shouldSkipDuplicateFormatShortcut(action)) {
    debugLog('formatShortcut.duplicate', { action, source });
    return;
  }
  if (!isMarkdownDocument.value) {
    debugLog('formatShortcut.skipped', { action, reason: 'not-markdown', source });
    return;
  }
  if (!isEditorVisible.value) {
    debugLog('formatShortcut.skipped', { action, reason: 'editor-hidden', source });
    return;
  }

  debugLog('formatShortcut.execute', { action, source });
  switch (action) {
    case 'heading-0': formatHeading(0); break;
    case 'heading-1': formatHeading(1); break;
    case 'heading-2': formatHeading(2); break;
    case 'heading-3': formatHeading(3); break;
    case 'heading-4': formatHeading(4); break;
    case 'bold': formatBold(); break;
    case 'italic': formatItalic(); break;
    case 'quote': formatQuote(); break;
    case 'code-block': formatCodeBlock(); break;
    case 'ordered-list': formatOrderedList(); break;
    case 'unordered-list': formatUnorderedList(); break;
  }
}

function onFormatShortcut(action: FormatShortcutAction): void {
  executeFormatShortcut(action, 'editor');
}

function formatHeading(level: HeadingLevel): void {
  const selection = editorSelectionRange();
  const cursorOffset = selection?.start ?? 0;
  applyFormatResult(setLineHeading(source.value, cursorOffset, level));
}

function formatBold(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleBold(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function formatItalic(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleItalic(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function formatQuote(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleQuote(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function formatCodeBlock(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleCodeBlock(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function formatOrderedList(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleOrderedList(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function formatUnorderedList(): void {
  const selection = editorSelectionRange();
  applyFormatResult(toggleUnorderedList(source.value, selection?.start ?? 0, selection?.end ?? 0));
}

function onHeadingSelectChange(event: Event): void {
  const level = Number((event.target as HTMLSelectElement).value) as HeadingLevel;
  formatHeading(level);
  editor.value?.focus();
}

function insertImageMarkdown(
  asset: ImageAsset,
  altText = asset.name.replace(/\.[^.]+$/, ''),
  range: EditorInsertionRange | null = editorInsertionRange(),
): void {
  replaceEditorRange(`![${altText}](${asset.relativePath})`, range);
  status.value = `已插入图片 ${asset.name}`;
}

function escapeMarkdownImageAlt(value: string): string {
  return value.replace(/]/g, '\\]');
}

function insertRemoteImageMarkdown(url: string, name: string, range: EditorInsertionRange | null = editorInsertionRange()): void {
  const altText = escapeMarkdownImageAlt(name.replace(/\.[^.]+$/, '') || 'image');
  replaceEditorRange(`![${altText}](${url})`, range);
}

function clipboardHtmlLooksLikeCodeBlock(html: string): boolean {
  if (!html.trim() || typeof DOMParser === 'undefined') {
    return false;
  }

  const document = new DOMParser().parseFromString(html, 'text/html');
  const body = document.body;
  if (!body.querySelector('pre, code')) {
    return false;
  }

  if (body.querySelector('a, img, table, ul, ol, li, blockquote, h1, h2, h3, h4, h5, h6, p')) {
    return false;
  }

  const allowedTags = new Set(['pre', 'code', 'span', 'div', 'br']);
  return Array.from(body.querySelectorAll('*')).every((element) => allowedTags.has(element.tagName.toLowerCase()));
}

function richClipboardConversionSkipReason(html: string): 'code-block-source' | 'disabled' | 'missing-text-html' | null {
  if (!html.trim()) {
    return 'missing-text-html';
  }
  if (!session.value.editorPreferences.richTextPasteEnabled) {
    return 'disabled';
  }
  if (clipboardHtmlLooksLikeCodeBlock(html)) {
    return 'code-block-source';
  }
  return null;
}

function canConvertRichClipboardHtml(html: string): boolean {
  return isMarkdownDocument.value
    && !richClipboardConversionSkipReason(html)
    && Boolean(htmlToMarkdown(html).trim());
}

async function markdownFromRichClipboardHtml(html: string): Promise<{
  markdown: string;
  savedImageCount: number;
  failedImageCount: number;
} | null> {
  if (typeof DOMParser === 'undefined') {
    return { markdown: htmlToMarkdown(html), savedImageCount: 0, failedImageCount: 0 };
  }

  const clipboardDocument = new DOMParser().parseFromString(html, 'text/html');
  const images = Array.from(clipboardDocument.querySelectorAll<HTMLImageElement>('img'));
  if (images.length === 0 || !bridge?.downloadImageAsset) {
    return {
      markdown: htmlToMarkdown(html),
      savedImageCount: 0,
      failedImageCount: images.length,
    };
  }

  let markdownPath = currentFilePath();
  if (!markdownPath) {
    if (!await saveCurrentFileAndReport()) {
      return null;
    }
    markdownPath = currentFilePath();
  }
  if (!markdownPath) {
    return null;
  }

  const baseUrl = clipboardDocument.querySelector('base[href]')?.getAttribute('href') ?? undefined;
  const downloadedAssets = new Map<string, ImageAsset>();
  let savedImageCount = 0;
  let failedImageCount = 0;

  for (const image of images) {
    const source = image.getAttribute('src')?.trim() ?? '';
    try {
      const sourceUrl = /^data:image\//i.test(source)
        ? source
        : source.startsWith('//') && !baseUrl
          ? `https:${source}`
          : new URL(source, baseUrl).toString();
      if (!/^https?:\/\//i.test(sourceUrl) && !/^data:image\//i.test(sourceUrl)) {
        throw new Error('Unsupported clipboard image source.');
      }

      let asset = downloadedAssets.get(sourceUrl);
      if (!asset) {
        asset = await bridge.downloadImageAsset(markdownPath, sourceUrl);
        downloadedAssets.set(sourceUrl, asset);
      }
      image.setAttribute('src', asset.relativePath);
      savedImageCount += 1;
    } catch (error) {
      failedImageCount += 1;
      debugLog('editor.paste.richText.image-save-failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (savedImageCount > 0) {
    try {
      await refreshImageAssets(markdownPath);
    } catch (error) {
      debugLog('editor.paste.richText.asset-refresh-failed', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    markdown: htmlToMarkdown(clipboardDocument.body.innerHTML),
    savedImageCount,
    failedImageCount,
  };
}

async function insertRichClipboardMarkdown(html: string, sourceName: 'clipboard' | 'paste-event'): Promise<boolean> {
  if (!isMarkdownDocument.value) {
    return false;
  }

  const skipReason = richClipboardConversionSkipReason(html);
  if (skipReason) {
    return false;
  }

  const insertionRange = editorInsertionRange();
  const result = await markdownFromRichClipboardHtml(html);
  if (!result) {
    return false;
  }
  const { markdown, savedImageCount, failedImageCount } = result;
  if (!markdown.trim()) {
    return false;
  }

  replaceEditorRange(markdown, insertionRange);
  reportRichClipboardConversion(html, markdown, sourceName, savedImageCount, failedImageCount);
  return true;
}

async function replaceRangeWithRichClipboardMarkdown(
  html: string,
  sourceName: 'clipboard' | 'monaco-paste-event',
  range: EditorInsertionRange,
): Promise<boolean> {
  if (!isMarkdownDocument.value) {
    return false;
  }

  const skipReason = richClipboardConversionSkipReason(html);
  if (skipReason) {
    return false;
  }

  const result = await markdownFromRichClipboardHtml(html);
  if (!result) {
    return false;
  }
  const { markdown, savedImageCount, failedImageCount } = result;
  if (!markdown.trim()) {
    return false;
  }

  replaceEditorRange(markdown, range);
  reportRichClipboardConversion(html, markdown, sourceName, savedImageCount, failedImageCount);
  return true;
}

function reportRichClipboardConversion(
  html: string,
  markdown: string,
  sourceName: 'clipboard' | 'paste-event' | 'monaco-paste-event',
  savedImageCount: number,
  failedImageCount: number,
): void {
  status.value = failedImageCount > 0
    ? `已转换富文本，${failedImageCount} 张图片未能保存`
    : savedImageCount > 0
      ? `已转换富文本并保存 ${savedImageCount} 张图片`
      : '已将富文本转换为 Markdown';
  debugLog('editor.paste.richText.converted', {
    failedImageCount,
    htmlLength: html.length,
    markdownLength: markdown.length,
    savedImageCount,
    source: sourceName,
  });
}

function readBridgeClipboardHtml(): { formats: string[]; html: string; textLength: number } | null {
  const clipboard = bridge?.readClipboard?.();
  if (!clipboard) {
    return null;
  }

  return {
    formats: clipboard.formats,
    html: clipboard.html,
    textLength: clipboard.text.length,
  };
}

function timestampedWebpName(): string {
  return `${Date.now()}.webp`;
}

function todaySubDir(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `/${year}-${month}-${day}`;
}

function loadCloudUploadPrefs(): { appId: string; subDir: string; mode: ImageUploadMode } {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(cloudUploadPrefsKey) ?? '{}') as Partial<{
      appId: string;
      mode: ImageUploadMode;
      subDir: string;
    }>;
    return {
      appId: typeof parsed.appId === 'string' && parsed.appId.trim() ? parsed.appId : 'pinefield.assets',
      mode: parsed.mode === 'cloud' ? 'cloud' : 'local',
      subDir: typeof parsed.subDir === 'string' && parsed.subDir.trim() ? parsed.subDir : todaySubDir(),
    };
  } catch {
    return {
      appId: 'pinefield.assets',
      mode: 'local',
      subDir: todaySubDir(),
    };
  }
}

function loadImageUploadMode(): ImageUploadMode {
  return loadCloudUploadPrefs().mode;
}

function saveCloudUploadPrefs(appId: string, subDir: string): void {
  window.localStorage.setItem(cloudUploadPrefsKey, JSON.stringify({
    ...loadCloudUploadPrefs(),
    appId,
    subDir,
  }));
}

function setImageUploadMode(mode: ImageUploadMode): void {
  imageUploadMode.value = mode;
  const prefs = loadCloudUploadPrefs();
  window.localStorage.setItem(cloudUploadPrefsKey, JSON.stringify({
    ...prefs,
    mode,
  }));
}

function openCloudUploadDialog(file: TempImageAsset, insertionRange: EditorInsertionRange): void {
  const prefs = loadCloudUploadPrefs();
  cloudUploadDialog.value = {
    file,
    appId: prefs.appId,
    subDir: prefs.subDir,
    linkName: '',
    error: '',
    isUploading: false,
    insertionRange,
  };
  status.value = `已暂存图片 ${file.absolutePath}`;
}

async function convertImageFileToWebp(imageFile: File): Promise<{ data: ArrayBuffer; fileName: string; mimeType: string }> {
  const createBitmap = window.createImageBitmap ?? globalThis.createImageBitmap;
  if (!createBitmap || typeof HTMLCanvasElement.prototype.toBlob !== 'function') {
    return {
      data: await imageFile.arrayBuffer(),
      fileName: imageFile.name || 'pasted-image.png',
      mimeType: imageFile.type || 'image/png',
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createBitmap(imageFile);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) {
          resolve(result);
          return;
        }
        reject(new Error('WebP encoding failed.'));
      }, 'image/webp', 0.88);
    });

    return {
      data: await blob.arrayBuffer(),
      fileName: timestampedWebpName(),
      mimeType: 'image/webp',
    };
  } catch {
    return {
      data: await imageFile.arrayBuffer(),
      fileName: imageFile.name || 'pasted-image.png',
      mimeType: imageFile.type || 'image/png',
    };
  } finally {
    bitmap?.close();
  }
}

async function refreshImageAssets(markdownPath = currentFile.value?.path): Promise<void> {
  if (!markdownPath || !bridge?.listImageAssets) {
    imageAssets.value = [];
    selectedAssetPath.value = '';
    return;
  }

  imageAssets.value = await bridge.listImageAssets(markdownPath);
  if (!imageAssets.value.some((asset) => asset.relativePath === selectedAssetPath.value)) {
    selectedAssetPath.value = imageAssets.value[0]?.relativePath ?? '';
  }
}

async function importImageAsset(): Promise<void> {
  const markdownPath = currentFilePath();
  if (!markdownPath || !bridge?.importImageAsset) {
    status.value = '请先保存 Markdown 文件';
    return;
  }

  const asset = await bridge.importImageAsset(markdownPath);
  if (!asset) {
    return;
  }
  await refreshImageAssets();
  selectedAssetPath.value = asset.relativePath;
  insertImageMarkdown(asset);
}

function showCloudUploadPlaceholder(): void {
  setImageUploadMode('cloud');
  status.value = '云端上传已启用，粘贴图片后会先保存到 /tmp 并打开上传参数窗口';
}

function closeCloudUploadDialog(): void {
  if (cloudUploadDialog.value?.isUploading) {
    return;
  }
  cloudUploadDialog.value = null;
  void nextTick(() => editor.value?.focus());
}

async function confirmCloudImageUpload(): Promise<void> {
  const dialog = cloudUploadDialog.value;
  if (!dialog || dialog.isUploading) {
    return;
  }
  if (!dialog.appId.trim()) {
    dialog.error = '请输入 appId';
    return;
  }

  dialog.isUploading = true;
  dialog.error = '';
  status.value = '正在上传云端图片...';
  try {
    saveCloudUploadPrefs(dialog.appId.trim(), dialog.subDir.trim());
    const result = await bridge?.uploadCloudImage({
      filePath: dialog.file.absolutePath,
      appId: dialog.appId.trim(),
      subDir: dialog.subDir.trim(),
      linkName: dialog.linkName.trim() || undefined,
    });
    if (!result) {
      throw new Error('当前环境不支持云端图片上传');
    }
    insertRemoteImageMarkdown(result.url, dialog.linkName.trim() || result.uploadedName, dialog.insertionRange);
    status.value = `已上传图片 ${result.uploadedName}`;
    cloudUploadDialog.value = null;
  } catch (error) {
    dialog.error = error instanceof Error ? error.message : '云端图片上传失败';
    status.value = dialog.error;
  } finally {
    dialog.isUploading = false;
  }
}

function insertSelectedAsset(): void {
  const asset = imageAssets.value.find((item) => item.relativePath === selectedAssetPath.value);
  if (asset) {
    insertImageMarkdown(asset);
  }
}

async function deleteSelectedAsset(): Promise<void> {
  const markdownPath = currentFilePath();
  if (!markdownPath || !selectedAssetPath.value || !bridge?.deleteImageAsset) {
    return;
  }

  imageAssets.value = await bridge.deleteImageAsset(markdownPath, selectedAssetPath.value);
  selectedAssetPath.value = imageAssets.value[0]?.relativePath ?? '';
  status.value = '已删除资源文件';
}

async function pasteImageFromFile(imageFile: File): Promise<void> {
  const insertionRange = editorInsertionRange();
  debugLog('editor.paste.image.detected', {
    fileName: imageFile.name,
    mode: imageUploadMode.value,
    type: imageFile.type,
  });
  if (imageUploadMode.value === 'cloud') {
    if (!bridge?.saveTempImageAsset || !bridge.uploadCloudImage) {
      status.value = '当前环境不支持云端图片上传';
      return;
    }
    const insertionRange = editorInsertionRange() ?? {
      start: source.value.length,
      end: source.value.length,
      scrollTop: 0,
    };
    const converted = await convertImageFileToWebp(imageFile);
    debugLog('editor.paste.image.converted', {
      fileName: converted.fileName,
      mode: 'cloud',
      mimeType: converted.mimeType,
    });
    const tempAsset = await bridge.saveTempImageAsset(converted.fileName, converted.data, converted.mimeType);
    openCloudUploadDialog(tempAsset, insertionRange);
    return;
  }

  if (!bridge?.saveImageAsset) {
    status.value = '当前环境不支持保存粘贴的图片';
    return;
  }

  let markdownPath = currentFilePath();
  if (!markdownPath) {
    debugLog('editor.paste.image.document-save-required', { fileName: currentFile.value?.name ?? '' });
    if (!await saveCurrentFileAndReport()) {
      debugLog('editor.paste.image.document-save-cancelled');
      return;
    }
    markdownPath = currentFilePath();
    if (!markdownPath) {
      return;
    }
  }

  const converted = await convertImageFileToWebp(imageFile);
  debugLog('editor.paste.image.converted', {
    fileName: converted.fileName,
    mode: 'local',
    mimeType: converted.mimeType,
  });
  const asset = await bridge.saveImageAsset(
    markdownPath,
    converted.fileName,
    converted.data,
    converted.mimeType,
  );
  await refreshImageAssets();
  selectedAssetPath.value = asset.relativePath;
  insertImageMarkdown(asset, undefined, insertionRange);
}

async function onEditorPaste(event: ClipboardEvent): Promise<void> {
  const clipboardData = event.clipboardData;
  const clipboardTypes = Array.from(clipboardData?.types ?? []);
  const imageFile = Array.from(event.clipboardData?.files ?? []).find((file) => file.type.startsWith('image/'));
  if (!imageFile) {
    const richHtml = clipboardData?.getData('text/html') ?? '';
    const plainText = clipboardData?.getData('text/plain') ?? '';
    const fallbackClipboard = richHtml.trim() ? null : readBridgeClipboardHtml();
    const conversionHtml = richHtml.trim() ? richHtml : fallbackClipboard?.html ?? '';
    debugLog('editor.paste.detected', {
      currentDocumentKind: currentDocumentKind.value,
      fallbackFormats: fallbackClipboard?.formats ?? [],
      fallbackHtmlLength: fallbackClipboard?.html.length ?? 0,
      fallbackPlainTextLength: fallbackClipboard?.textLength ?? 0,
      fileCount: clipboardData?.files.length ?? 0,
      htmlLength: richHtml.length,
      isMarkdownDocument: isMarkdownDocument.value,
      plainTextLength: plainText.length,
      types: clipboardTypes,
    });
    if (isMarkdownDocument.value && richHtml.trim() && canConvertRichClipboardHtml(richHtml)) {
      event.preventDefault();
      void insertRichClipboardMarkdown(richHtml, 'paste-event');
    } else if (fallbackClipboard && canConvertRichClipboardHtml(fallbackClipboard.html)) {
      event.preventDefault();
      void insertRichClipboardMarkdown(fallbackClipboard.html, 'clipboard');
    } else if (isMarkdownDocument.value) {
      debugLog('editor.paste.richText.skipped', {
        fallbackFormats: fallbackClipboard?.formats ?? [],
        reason: richClipboardConversionSkipReason(conversionHtml)
          ?? (conversionHtml.trim() ? 'empty-conversion' : 'missing-text-html'),
        types: clipboardTypes,
      });
    }
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  await pasteImageFromFile(imageFile);
}

function onEditorMonacoPaste(event: MonacoPasteEvent): void {
  const richHtml = event.clipboardEvent?.clipboardData?.getData('text/html') ?? '';
  const plainText = event.clipboardEvent?.clipboardData?.getData('text/plain') ?? '';
  const fallbackClipboard = richHtml.trim() ? null : readBridgeClipboardHtml();
  const conversionHtml = richHtml.trim() ? richHtml : fallbackClipboard?.html ?? '';
  const range = {
    start: event.range.start,
    end: event.range.end,
    scrollTop: editorScrollTop(),
  };

  debugLog('editor.paste.monaco-did-paste', {
    currentDocumentKind: currentDocumentKind.value,
    fallbackFormats: fallbackClipboard?.formats ?? [],
    fallbackHtmlLength: fallbackClipboard?.html.length ?? 0,
    fallbackPlainTextLength: fallbackClipboard?.textLength ?? 0,
    htmlLength: richHtml.length,
    isMarkdownDocument: isMarkdownDocument.value,
    plainTextLength: plainText.length,
    rangeEnd: range.end,
    rangeStart: range.start,
  });

  if (richHtml.trim()) {
    if (canConvertRichClipboardHtml(richHtml)) {
      void replaceRangeWithRichClipboardMarkdown(richHtml, 'monaco-paste-event', range);
      return;
    }
  } else if (fallbackClipboard && canConvertRichClipboardHtml(fallbackClipboard.html)) {
    void replaceRangeWithRichClipboardMarkdown(fallbackClipboard.html, 'clipboard', range);
    return;
  }

  if (isMarkdownDocument.value) {
    debugLog('editor.paste.richText.skipped', {
      fallbackFormats: fallbackClipboard?.formats ?? [],
      reason: richClipboardConversionSkipReason(conversionHtml)
        ?? (conversionHtml.trim() ? 'empty-conversion' : 'missing-text-html'),
      source: 'monaco-did-paste',
    });
  }
}

function onEditorPasteShortcut(event: PasteShortcutEvent): void {
  const clipboard = readBridgeClipboardHtml();
  if (!clipboard) {
    return;
  }

  if (clipboard.formats.some((format) => format.startsWith('image/'))) {
    event.preventDefault();
    event.stopPropagation();
    debugLog('editor.paste.shortcut.image-detected', { formats: clipboard.formats });
    void pasteClipboardImage();
    return;
  }

  debugLog('editor.paste.shortcut.detected', {
    currentDocumentKind: currentDocumentKind.value,
    formats: clipboard.formats,
    htmlLength: clipboard.html.length,
    isMarkdownDocument: isMarkdownDocument.value,
    plainTextLength: clipboard.textLength,
  });

  if (canConvertRichClipboardHtml(clipboard.html)) {
    event.preventDefault();
    event.stopPropagation();
    void insertRichClipboardMarkdown(clipboard.html, 'clipboard');
  } else if (isMarkdownDocument.value) {
    debugLog('editor.paste.richText.skipped', {
      formats: clipboard.formats,
      reason: richClipboardConversionSkipReason(clipboard.html)
        ?? (clipboard.html.trim() ? 'empty-conversion' : 'missing-clipboard-html'),
    });
  }
}

async function pasteClipboardImage(): Promise<void> {
  if (!bridge?.readClipboardImage) {
    debugLog('editor.paste.shortcut.image-unavailable', { reason: 'missing-bridge' });
    return;
  }
  const image = await bridge.readClipboardImage();
  if (!image) {
    debugLog('editor.paste.shortcut.image-unavailable', { reason: 'empty-clipboard-image' });
    return;
  }
  debugLog('editor.paste.shortcut.image-fetched', { mimeType: image.mimeType, size: image.data.byteLength });
  const imageFile = new File([image.data], `clipboard-${Date.now()}.png`, { type: image.mimeType });
  await pasteImageFromFile(imageFile);
}

function scheduleSave(): void {
  scheduleSessionSave();
}

function refocusEditorSearchInput(): void {
  void nextTick(() => {
    editorSearchInput.value?.focus();
  });
}

function sourceLineFromOffset(offset: number): number {
  const safeOffset = Math.min(Math.max(0, offset), source.value.length);
  return source.value.slice(0, safeOffset).split('\n').length;
}

function clearPreviewSearchHighlight(): void {
  if (preview.value) highlightPreviewSearch(preview.value, '');
}

function updatePreviewSearchHighlights(activeMatchStart: number | null = null): void {
  if (!preview.value) return;
  const query = editorSearch.value;
  const activeMatchIndex = activeMatchStart === null
    ? null
    : findAllMatches(source.value, query).findIndex((match) => match.start === activeMatchStart);
  highlightPreviewSearch(preview.value, query, activeMatchIndex);
}

function previewNodeForSourceLine(line: number): HTMLElement | null {
  const container = preview.value;
  if (!container) {
    return null;
  }

  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-source-line]'))
    .map((node) => ({ line: Number(node.dataset.sourceLine), node }))
    .filter((item) => Number.isFinite(item.line))
    .sort((first, second) => first.line - second.line);

  return nodes.find((item) => item.line === line)?.node
    ?? nodes.filter((item) => item.line <= line).at(-1)?.node
    ?? nodes[0]?.node
    ?? null;
}

function revealPreviewSearchMatch(match: SearchMatchRange): void {
  void nextTick(() => {
    const container = preview.value;
    if (!container) {
      return;
    }

    updatePreviewSearchHighlights(match.start);
    const line = sourceLineFromOffset(match.start);
    const node = previewNodeForSourceLine(line);

    const activeHighlight = container.querySelector<HTMLElement>('.preview-search-match-active');
    const targetTop = activeHighlight
      ? previewNodeScrollTop(activeHighlight, container)
      : interpolatePreviewScrollFromLine(line)
      ?? (node ? previewNodeScrollTop(node, container) : null);
    if (targetTop !== null) {
      container.scrollTop = Math.min(maxScrollTop(container), Math.max(0, targetTop - 16));
    }
  });
}

function nextSourceMatch(term: string, start: number): SearchMatchRange | null {
  const match = findNextMatch(source.value, term, start);
  return match ? { ...match, term } : null;
}

function previousSourceMatch(term: string, start: number): SearchMatchRange | null {
  const match = findPreviousMatch(source.value, term, start);
  return match ? { ...match, term } : null;
}

function findPreviewMatch(direction: 'next' | 'previous'): void {
  const term = editorSearch.value;
  if (!term) {
    return;
  }

  const previous = previewSearchRange.value?.term === term ? previewSearchRange.value : null;
  const match = direction === 'next'
    ? nextSourceMatch(term, previous?.end ?? 0)
    : previousSourceMatch(term, previous?.start ?? source.value.length);
  if (!match) {
    status.value = '没有找到匹配内容';
    return;
  }

  previewSearchRange.value = match;
  status.value = `预览匹配：第 ${sourceLineFromOffset(match.start)} 行`;
  revealPreviewSearchMatch(match);
}

function findNext(focusEditor = true): void {
  if (isPreviewSearchMode.value) {
    findPreviewMatch('next');
    return;
  }

  const term = editorSearch.value;
  const selection = editorSelectionRange();
  if (!term || !selection || !editor.value) {
    return;
  }

  const match = nextSourceMatch(term, selection.end);
  if (!match) {
    status.value = '没有找到匹配内容';
    return;
  }

  if (focusEditor) {
    editor.value.focus();
  }
  editorSearchMatchStart.value = match.start;
  updatePreviewSearchHighlights(match.start);
  editor.value.setSelectionRange(match.start, match.end);
}

function findPrevious(focusEditor = true): void {
  if (isPreviewSearchMode.value) {
    findPreviewMatch('previous');
    return;
  }

  const term = editorSearch.value;
  const selection = editorSelectionRange();
  if (!term || !selection || !editor.value) {
    return;
  }

  const match = previousSourceMatch(term, selection.start);
  if (!match) {
    status.value = '没有找到匹配内容';
    return;
  }

  if (focusEditor) {
    editor.value.focus();
  }
  editorSearchMatchStart.value = match.start;
  updatePreviewSearchHighlights(match.start);
  editor.value.setSelectionRange(match.start, match.end);
}

function onEditorSearchKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Enter') {
    return;
  }

  event.preventDefault();
  if (event.shiftKey) {
    findPrevious(false);
  } else {
    findNext(false);
  }
  refocusEditorSearchInput();
}

function replaceCurrent(): void {
  const term = editorSearch.value;
  const selection = editorSelectionRange();
  if (!term || !selection || !editor.value) {
    return;
  }

  const selected = source.value.slice(selection.start, selection.end);
  if (selected.length !== term.length || countTextMatches(selected, term) !== 1) {
    findNext();
    return;
  }

  const before = source.value.slice(0, selection.start);
  const after = source.value.slice(selection.end);
  const cursor = before.length + editorReplace.value.length;
  source.value = `${before}${editorReplace.value}${after}`;
  void nextTick(() => {
    editor.value?.focus();
    editor.value?.setSelectionRange(cursor, cursor);
  });
}

function replaceAll(): void {
  const term = editorSearch.value;
  if (!term) {
    return;
  }

  const result = replaceAllMatches(source.value, term, editorReplace.value);
  source.value = result.value;
  status.value = `已替换 ${result.count} 处`;
}

function transformJsonSource(compact: boolean): void {
  if (!isJsonDocument.value) {
    status.value = '当前文件不是 JSON';
    return;
  }

  try {
    source.value = formatJsonDocument(source.value, compact);
    status.value = compact ? '已将 JSON 转换为单行' : '已格式化 JSON（2 空格缩进）';
    void nextTick(() => editor.value?.focus());
  } catch (error) {
    status.value = 'JSON 格式不合法，无法处理';
    rendererLog.warn('json.format.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function showFileSearch(): void {
  syncActiveTabState();
  if (editorSearchVisible.value) {
    hideEditorSearch();
  }
  if (isTocPanelCollapsed.value) {
    isTocPanelCollapsed.value = false;
  }
  fileSearchVisible.value = true;
  void nextTick(() => fileSearchPanel.value?.focusInput());
}

function hideFileSearch(): void {
  fileSearchVisible.value = false;
}

function toggleFileSearch(): void {
  if (fileSearchVisible.value) {
    hideFileSearch();
  } else {
    showFileSearch();
  }
}

async function navigateToSearchResult(match: FileSearchMatch): Promise<void> {
  const openedTab = openTabs.value.find(
    (tab) => tab.file.path && tab.file.path === match.filePath,
  );

  if (openedTab) {
    activateTab(openedTab.id);
  } else if (match.filePath) {
    await openFilePath(match.filePath);
  } else {
    status.value = `navigateToSearchResult: file not found ${match.fileName}`;
    return;
  }

  await nextTick();
  if (!isEditorVisible.value) {
    persistViewState(toggleEditorView(activeViewState.value));
    await nextTick();
  }
  editor.value?.setCursorPosition({ lineNumber: match.lineNumber, column: match.column });
  syncPreviewToLine(match.lineNumber);
  updateActiveHeadingFromSourceLine(match.lineNumber);
  status.value = `${match.fileName}:${match.lineNumber}:${match.column}`;
  rendererLog.info('search.navigate', {
    filePath: match.filePath,
    lineNumber: match.lineNumber,
    column: match.column,
  });
}

function showEditorSearch(searchText = selectedEditorText()): void {
  editorSearchVisible.value = true;
  if (searchText) {
    editorSearch.value = searchText;
  }
  void nextTick(() => {
    editorSearchInput.value?.focus();
    editorSearchInput.value?.select();
  });
}

function hideEditorSearch(): void {
  const wasPreviewSearchMode = isPreviewSearchMode.value;
  editorSearchVisible.value = false;
  editorSearchMatchStart.value = null;
  previewSearchRange.value = null;
  clearPreviewSearchHighlight();
  if (!wasPreviewSearchMode) {
    void nextTick(() => editor.value?.focus());
  }
}

function setTheme(theme: ThemeMode): void {
  persistSession({ theme });
  rendererLog.info('app.theme.changed', { theme });
}

function persistEditorPreferences(patch: Partial<MarkdownSession['editorPreferences']>): void {
  const editorPreferences = {
    ...session.value.editorPreferences,
    ...patch,
  };
  persistSession({ editorPreferences });
  rendererLog.info('editor.preferences.persisted', {
    autoSuggestionsEnabled: editorPreferences.autoSuggestionsEnabled,
    configLength: editorPreferences.configText.length,
    richTextPasteEnabled: editorPreferences.richTextPasteEnabled,
    vimEnabled: editorPreferences.vimEnabled,
  });
}

function setAutoSuggestionsEnabled(enabled: boolean): void {
  if (session.value.editorPreferences.autoSuggestionsEnabled === enabled) {
    return;
  }

  persistEditorPreferences({ autoSuggestionsEnabled: enabled });
  status.value = enabled ? '编辑器自动提示已开启' : '编辑器自动提示已关闭';
}

function toggleVimMode(): void {
  const vimEnabled = !session.value.editorPreferences.vimEnabled;
  persistEditorPreferences({ vimEnabled });
  status.value = vimEnabled ? 'Vim 模式已开启' : 'Vim 模式已关闭';
}

function setRichTextPasteEnabled(enabled: boolean): void {
  if (session.value.editorPreferences.richTextPasteEnabled === enabled) {
    return;
  }

  persistEditorPreferences({ richTextPasteEnabled: enabled });
  status.value = enabled ? '富文本粘贴转 Markdown 已开启' : '富文本粘贴转 Markdown 已关闭';
}

function openEditorConfigDialog(): void {
  editorConfigDraft.value = session.value.editorPreferences.configText;
  editorConfigError.value = '';
  editorConfigDialogOpen.value = true;
}

function closeEditorConfigDialog(): void {
  editorConfigDialogOpen.value = false;
  editorConfigError.value = '';
  void nextTick(() => editor.value?.focus());
}

function saveEditorConfig(): void {
  try {
    parseEditorConfig(editorConfigDraft.value);
  } catch (error) {
    editorConfigError.value = '编辑器配置不是合法 JSON';
    status.value = editorConfigError.value;
    rendererLog.warn('editor.config.invalid', {
      message: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  persistEditorPreferences({ configText: editorConfigDraft.value });
  editorConfigDialogOpen.value = false;
  editorConfigError.value = '';
  status.value = '编辑器配置已保存';
}

function onVimStatus(message: string): void {
  status.value = message;
}

function undoEditor(): void {
  editor.value?.undo();
}

function redoEditor(): void {
  editor.value?.redo();
}

async function closeActiveCleanTab(): Promise<void> {
  if (!activeTabId.value) {
    return;
  }
  if (hasUnsavedChanges.value) {
    status.value = '当前有未保存修改，使用 :q! 强制关闭';
    return;
  }
  await closeTab(activeTabId.value);
}

async function forceCloseActiveTab(): Promise<void> {
  const tab = activeTab.value;
  if (!tab || !activeTabId.value) {
    return;
  }

  tab.source = tab.lastSavedContent;
  tab.file = {
    ...tab.file,
    content: tab.lastSavedContent,
  };
  if (tab.id === activeTabId.value) {
    currentFile.value = tab.file;
    source.value = tab.source;
    lastSavedContent.value = tab.lastSavedContent;
  }
  await closeTab(tab.id);
}

async function onVimCommand(command: VimCommand): Promise<void> {
  if (command === 'write') {
    if (await saveCurrentFileAndReport()) {
      status.value = 'Vim :w 已保存';
    }
    return;
  }
  if (command === 'write-quit') {
    if (await saveCurrentFileAndReport()) {
      await closeActiveCleanTab();
    }
    return;
  }
  if (command === 'quit') {
    await closeActiveCleanTab();
    return;
  }
  await forceCloseActiveTab();
}

function toggleEditor(): void {
  if (isEditorForcedVisible.value) {
    persistViewState({
      viewMode: effectiveView.value.layoutMode,
      previewFullscreen: effectiveView.value.previewFullscreen,
    });
    status.value = `${currentDocumentLabel.value} 文件始终使用编辑器模式`;
    return;
  }

  const nextState = toggleEditorView(activeViewState.value);
  const willShowEditor = nextState.viewMode !== 'preview';
  persistViewState(nextState);
  if (willShowEditor) {
    void nextTick(() => {
      syncScroll('preview', false);
      updateScrollBackToTopVisibility();
    });
  } else {
    updateScrollBackToTopVisibility();
  }
}

function togglePreview(): void {
  if (!hasPreviewPane.value) {
    status.value = `${currentDocumentLabel.value} 文件没有预览视图`;
    return;
  }

  const willShowPreview = isPreviewHidden.value;
  persistViewState(togglePreviewView(activeViewState.value));
  if (willShowPreview) {
    void nextTick(() => {
      syncScroll('editor', false);
      updateScrollBackToTopVisibility();
    });
  } else {
    updateScrollBackToTopVisibility();
  }
}

function togglePreviewFullscreen(): void {
  if (!hasPreviewPane.value) {
    return;
  }
  persistViewState(togglePreviewFullscreenView(activeViewState.value, hasPreviewPane.value));
  void nextTick(updateScrollBackToTopVisibility);
}

function toggleTocPanel(): void {
  isTocPanelCollapsed.value = !isTocPanelCollapsed.value;
}

function startResize(target: 'toc' | 'editor', event: PointerEvent): void {
  if (target === 'toc' && isTocPanelCollapsed.value) {
    return;
  }
  activeResize.value = target;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
}

function onResizeMove(event: PointerEvent): void {
  if (!activeResize.value) {
    return;
  }

  if (activeResize.value === 'toc') {
    persistSession({ tocWidth: Math.max(180, Math.min(520, event.clientX)) }, { deferred: true });
    return;
  }

  const tab = activeTab.value;
  const nextWidth = Math.max(320, Math.min(1200, event.clientX - tocColumnWidth.value - 6));
  if (tab) {
    tab.editorWidth = nextWidth;
    scheduleSessionSave();
  } else {
    persistSession({ editorWidth: nextWidth }, { deferred: true });
  }
}

function stopResize(): void {
  activeResize.value = null;
}

function setPreviewZoom(value: number): void {
  previewZoom.value = Math.min(previewZoomMax, Math.max(previewZoomMin, Number(value.toFixed(2))));
}

function zoomPreview(delta: number): void {
  setPreviewZoom(previewZoom.value + delta);
}

function resetPreviewZoom(): void {
  setPreviewZoom(1);
}

function executeAppMenuCommand(command: AppMenuCommand): void {
  if (command === 'new-file') {
    createNewMarkdownTab();
    return;
  }
  if (command === 'open-file') {
    void openFile();
    return;
  }
  if (command === 'refresh-file') {
    void refreshCurrentFile();
    return;
  }
  if (command === 'save-file') {
    void saveCurrentFile();
    return;
  }
  if (command === 'save-as') {
    void saveTabAs(activeTabId.value);
    return;
  }
  if (command === 'save-all') {
    void saveAllUnsavedTabs();
    return;
  }
  if (command === 'format-json') {
    transformJsonSource(false);
    return;
  }
  if (command === 'compact-json') {
    transformJsonSource(true);
    return;
  }
  if (command === 'export-html') {
    void exportDocument('html');
    return;
  }
  if (command === 'export-pdf') {
    void exportDocument('pdf');
    return;
  }
  if (command === 'close-tab' && activeTabId.value) {
    void closeTab(activeTabId.value);
    return;
  }
  if (command === 'duplicate-tab' && activeTabId.value) {
    duplicateTab(activeTabId.value);
    return;
  }
  if (command === 'copy-tab-path' && activeTabId.value) {
    void copyTabPath(activeTabId.value);
    return;
  }
  if (command === 'copy-tab-content' && activeTabId.value) {
    void copyTabContent(activeTabId.value);
    return;
  }
  if (command === 'undo') {
    undoEditor();
    return;
  }
  if (command === 'redo') {
    redoEditor();
    return;
  }
  if (command === 'show-search') {
    showEditorSearch();
    return;
  }
  if (command === 'show-file-search') {
    toggleFileSearch();
    return;
  }
  if (command === 'find-next') {
    findNext();
    return;
  }
  if (command === 'replace-current') {
    replaceCurrent();
    return;
  }
  if (command === 'replace-all') {
    replaceAll();
    return;
  }
  if (command === 'insert-table') {
    insertTable();
    return;
  }
  if (command === 'insert-link') {
    insertLink();
    return;
  }
  if (command === 'insert-code') {
    insertCodeBlock();
    return;
  }
  if (command === 'format-bold') {
    debugLog('formatShortcut.menuCommand', { command });
    executeFormatShortcut('bold', 'window');
    return;
  }
  if (command === 'format-italic') { formatItalic(); return; }
  if (command === 'format-quote') { formatQuote(); return; }
  if (command === 'format-code-block') {
    debugLog('formatShortcut.menuCommand', { command });
    executeFormatShortcut('code-block', 'window');
    return;
  }
  if (command === 'format-ordered-list') { formatOrderedList(); return; }
  if (command === 'format-unordered-list') { formatUnorderedList(); return; }
  if (command === 'format-heading-0') { formatHeading(0); return; }
  if (command === 'format-heading-1') { formatHeading(1); return; }
  if (command === 'format-heading-2') { formatHeading(2); return; }
  if (command === 'format-heading-3') { formatHeading(3); return; }
  if (command === 'format-heading-4') { formatHeading(4); return; }
  if (command === 'import-image') {
    void importImageAsset();
    return;
  }
  if (command === 'image-upload-local') {
    setImageUploadMode('local');
    status.value = '粘贴图片将保存到本地资源目录';
    return;
  }
  if (command === 'image-upload-cloud') {
    showCloudUploadPlaceholder();
    return;
  }
  if (command === 'refresh-assets') {
    void refreshImageAssets();
    return;
  }
  if (command === 'insert-selected-asset') {
    insertSelectedAsset();
    return;
  }
  if (command === 'delete-selected-asset') {
    void deleteSelectedAsset();
    return;
  }
  if (command === 'toggle-editor') {
    toggleEditor();
    return;
  }
  if (command === 'toggle-toc-panel') {
    toggleTocPanel();
    return;
  }
  if (command === 'toggle-preview') {
    togglePreview();
    return;
  }
  if (command === 'toggle-fullscreen-preview') {
    togglePreviewFullscreen();
    return;
  }
  if (command === 'preview-zoom-in') {
    zoomPreview(previewZoomStep);
    return;
  }
  if (command === 'preview-zoom-out') {
    zoomPreview(-previewZoomStep);
    return;
  }
  if (command === 'preview-zoom-reset') {
    resetPreviewZoom();
    return;
  }
  if (command === 'theme-light') {
    setTheme('light');
    return;
  }
  if (command === 'theme-dark') {
    setTheme('dark');
    return;
  }
  if (command === 'theme-eye') {
    setTheme('eye');
    return;
  }
  if (command === 'expand-toc') {
    expandAllHeadings();
    return;
  }
  if (command === 'collapse-toc') {
    collapseAllHeadings();
    return;
  }
  if (command === 'toggle-vim') {
    toggleVimMode();
    return;
  }
  if (command === 'open-editor-config') {
    openEditorConfigDialog();
    return;
  }
  if (command === 'show-help') {
    helpPopoverPinned.value = true;
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && allTabsMenuOpen.value) {
    allTabsMenuOpen.value = false;
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && renameFileDialog.value) {
    closeRenameFileDialog();
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && activeMermaidDiagram.value) {
    activeMermaidDiagram.value = null;
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && activeImagePreview.value) {
    activeImagePreview.value = null;
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && editorSearchVisible.value) {
    hideEditorSearch();
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && fileSearchVisible.value) {
    hideFileSearch();
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && bookmarkManagerOpen.value) {
    closeBookmarkManager();
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && helpPopoverPinned.value) {
    helpPopoverPinned.value = false;
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && recentFilesOpen.value) {
    recentFilesOpen.value = false;
    event.preventDefault();
    return;
  }

  const command = event.metaKey || event.ctrlKey;
  if (!command) {
    return;
  }

  const key = event.key.toLowerCase();

  if (command && event.altKey && ['KeyB', 'KeyC', 'KeyI', 'KeyO', 'KeyQ', 'KeyU'].includes(event.code)) {
    debugLog('formatShortcut.keyProbe', {
      code: event.code,
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      inEditor: eventTargetIsEditor(event.target),
      isMarkdown: isMarkdownDocument.value,
      editorVisible: isEditorVisible.value,
      resolvedAction: resolveFormatShortcut(event),
    });
  }

  const formatAction = resolveFormatShortcut(event);
  if (formatAction && isMarkdownDocument.value && isEditorVisible.value) {
    event.preventDefault();
    event.stopImmediatePropagation();
    executeFormatShortcut(formatAction, eventTargetIsEditor(event.target) ? 'editor' : 'window');
    return;
  }

  if (!event.altKey && !event.shiftKey && /^[1-9]$/.test(key)) {
    const tab = openTabs.value[Number(key) - 1];
    if (tab) {
      event.preventDefault();
      activateTab(tab.id);
    }
    return;
  }
  if (event.ctrlKey && !event.altKey && !event.shiftKey && (key === '[' || key === ']')) {
    event.preventDefault();
    void jumpToCursorHistory(key === '[' ? -1 : 1);
    return;
  }
  if (key === 'b' && !event.altKey) {
    event.preventDefault();
    if (event.shiftKey) {
      toggleBookmarkAtCursor();
    } else {
      openBookmarkManager();
    }
    return;
  }
  if (key === 'z' && !event.altKey && !event.shiftKey && eventTargetIsEditor(event.target)) {
    undoEditor();
    event.preventDefault();
    return;
  }
  if ((key === 'z' && event.shiftKey || key === 'y') && !event.altKey && eventTargetIsEditor(event.target)) {
    redoEditor();
    event.preventDefault();
    return;
  }
  if (key === '+' || key === '=') {
    event.preventDefault();
    zoomPreview(previewZoomStep);
    return;
  }
  if (key === '-' || key === '_') {
    event.preventDefault();
    zoomPreview(-previewZoomStep);
    return;
  }
  if (key === '0' && !event.altKey) {
    event.preventDefault();
    resetPreviewZoom();
    return;
  }
  if (key === 'f' && event.shiftKey && !event.altKey) {
    event.preventDefault();
    toggleFileSearch();
    return;
  }
  if (key === 'f' && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    showEditorSearch();
    return;
  }
  if (key === 'o' && !event.altKey) {
    event.preventDefault();
    void openFile();
  }
  if (key === 't') {
    event.preventDefault();
    createNewMarkdownTab();
  }
  if (key === 's') {
    event.preventDefault();
    void saveCurrentFile();
  }
  if (key === 'r') {
    event.preventDefault();
    void refreshCurrentFile();
  }
  if (!event.altKey && !event.shiftKey) {
    const shortcutCode = event.code || `Key${key.toUpperCase()}`;
    if (shortcutCode === 'KeyP') {
      event.preventDefault();
      togglePreview();
      return;
    }
    if (shortcutCode === 'KeyE') {
      event.preventDefault();
      toggleEditor();
      return;
    }
  }
}

function applyMermaidTransforms(): void {
  preview.value?.querySelectorAll<HTMLElement>('.mermaid-panzoom').forEach((node) => {
    const scale = Number(node.dataset.scale ?? '1');
    const x = Number(node.dataset.x ?? '0');
    const y = Number(node.dataset.y ?? '0');
    const target = node.querySelector<HTMLElement>('svg, .mermaid');
    if (target) {
      target.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      target.style.transformOrigin = '0 0';
    }
  });
}

function mermaidThemeConfig(): Record<string, unknown> {
  const dark = session.value.theme === 'dark';
  const eye = session.value.theme === 'eye';

  return {
    startOnLoad: false,
    suppressErrorRendering: true,
    securityLevel: 'strict',
    theme: 'base',
    flowchart: {
      htmlLabels: false,
    },
    themeVariables: {
      background: dark ? '#111827' : eye ? '#fffff7' : '#ffffff',
      primaryColor: dark ? '#1f2937' : eye ? '#f5f8eb' : '#f8fafb',
      primaryTextColor: dark ? '#e5edf6' : eye ? '#243024' : '#172026',
      primaryBorderColor: dark ? '#5eead4' : eye ? '#557a35' : '#0b7a75',
      lineColor: dark ? '#9fb0c3' : eye ? '#667159' : '#66717a',
      secondaryColor: dark ? '#202c3c' : eye ? '#edf2df' : '#f4f7f9',
      tertiaryColor: dark ? '#131c29' : eye ? '#f1f5e8' : '#eef1f4',
      noteBkgColor: dark ? '#202c3c' : eye ? '#edf2df' : '#f4f7f9',
      noteTextColor: dark ? '#e5edf6' : eye ? '#243024' : '#172026',
      fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    },
  };
}

async function renderMermaid(): Promise<void> {
  await nextTick();
  const diagrams = Array.from(preview.value?.querySelectorAll<HTMLElement>('.mermaid') ?? []);
  if (!diagrams?.length) {
    return;
  }

  const mermaid = await import('mermaid');
  mermaid.default.initialize(mermaidThemeConfig());
  for (const element of diagrams) {
    try {
      await mermaid.default.run({ nodes: [element] });
    } catch (error) {
      const message = error instanceof Error ? error.message.split('\n')[0] : '请检查语法';
      element.removeAttribute('data-processed');
      element.textContent = `Mermaid 图渲染失败：${message}`;
      element.classList.add('mermaid-error');
      element.style.transform = '';
      element.style.transformOrigin = '';
      status.value = `Mermaid 图渲染失败：${message}`;
    }
  }
  applyMermaidTransforms();
}

function mermaidSvg(container: HTMLElement): SVGSVGElement | null {
  return container.querySelector<SVGSVGElement>('svg');
}

function mermaidDiagramIndex(container: HTMLElement): number {
  const containers = Array.from(preview.value?.querySelectorAll<HTMLElement>('.mermaid-panzoom') ?? []);
  return Math.max(0, containers.indexOf(container));
}

function mermaidDownloadBaseName(container: HTMLElement): string {
  const fileName = currentFile.value?.name.replace(/\.[^.]+$/, '') || 'markdown-diagram';
  const safeName = fileName.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'markdown-diagram';
  return `${safeName}-mermaid-${mermaidDiagramIndex(container) + 1}`;
}

function svgDimension(svg: SVGSVGElement, attribute: 'width' | 'height', fallback: number): number {
  const attributeValue = Number.parseFloat(svg.getAttribute(attribute) ?? '');
  if (Number.isFinite(attributeValue) && attributeValue > 0) {
    return attributeValue;
  }

  const rectValue = attribute === 'width' ? svg.getBoundingClientRect().width : svg.getBoundingClientRect().height;
  if (Number.isFinite(rectValue) && rectValue > 0) {
    return rectValue;
  }

  const viewBox = svg.getAttribute('viewBox')?.trim().split(/\s+/).map(Number) ?? [];
  const viewBoxValue = attribute === 'width' ? viewBox[2] : viewBox[3];
  return Number.isFinite(viewBoxValue) && viewBoxValue > 0 ? viewBoxValue : fallback;
}

function preparedMermaidSvg(container: HTMLElement): { text: string; width: number; height: number } | null {
  const sourceSvg = mermaidSvg(container);
  if (!sourceSvg) {
    return null;
  }

  const clone = sourceSvg.cloneNode(true) as SVGSVGElement;
  const width = Math.ceil(svgDimension(sourceSvg, 'width', 960));
  const height = Math.ceil(svgDimension(sourceSvg, 'height', 640));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.style.transform = '';
  clone.style.transformOrigin = '';
  clone.style.background = session.value.theme === 'dark' ? '#111827' : session.value.theme === 'eye' ? '#fffff7' : '#ffffff';

  return {
    text: new XMLSerializer().serializeToString(clone),
    width,
    height,
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function safeDownloadName(value: string, fallback: string): string {
  return value
    .replace(/[?#].*$/, '')
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    || fallback;
}

function imageFilenameFromSource(src: string, title: string): string {
  try {
    const url = new URL(src, window.location.href);
    const name = safeDownloadName(decodeURIComponent(url.pathname), '');
    if (name && /\.[a-z0-9]{2,5}$/i.test(name)) {
      return name;
    }
  } catch {
    const name = safeDownloadName(src, '');
    if (name && /\.[a-z0-9]{2,5}$/i.test(name)) {
      return name;
    }
  }

  const baseName = safeDownloadName(title, 'markdown-image');
  return `${baseName}.png`;
}

function imageNameFromSource(src: string): string {
  try {
    const url = new URL(src, window.location.href);
    const assetPath = url.searchParams.get('path');
    return safeDownloadName(decodeURIComponent(assetPath || url.pathname), '');
  } catch {
    return safeDownloadName(src, '');
  }
}

function imageContainerIndex(container: HTMLElement): number {
  const containers = Array.from(preview.value?.querySelectorAll<HTMLElement>('.markdown-image-frame') ?? []);
  return Math.max(0, containers.indexOf(container));
}

function imagePreviewTitle(altText: string, src: string, index: number): string {
  const fallbackTitle = `图片 ${index + 1}`;
  const title = altText.trim() || fallbackTitle;
  const sourceName = imageNameFromSource(src);

  if (!sourceName || sourceName === title) {
    return title;
  }

  return `${fallbackTitle}：${title} · ${sourceName}`;
}

function openImagePreview(container: HTMLElement): void {
  const image = container.querySelector<HTMLImageElement>('img');
  const src = image?.currentSrc || image?.src || container.dataset.imageSrc;
  if (!image || !src) {
    status.value = '图片尚未加载完成';
    return;
  }

  const index = imageContainerIndex(container);
  const altText = image.getAttribute('alt') || container.dataset.imageTitle || '';
  const title = imagePreviewTitle(altText, src, index);
  activeImagePreview.value = {
    src,
    title,
    filename: imageFilenameFromSource(src, title),
    scale: 1,
    x: 0,
    y: 0,
    dragPointerId: null,
    dragStartX: 0,
    dragStartY: 0,
  };
}

function updateActiveImagePreview(patch: Partial<ActiveImagePreview>): void {
  if (!activeImagePreview.value) {
    return;
  }
  activeImagePreview.value = {
    ...activeImagePreview.value,
    ...patch,
  };
}

function zoomActiveImage(delta: number): void {
  const image = activeImagePreview.value;
  if (!image) {
    return;
  }
  updateActiveImagePreview({
    scale: Math.min(8, Math.max(0.1, Number((image.scale + delta).toFixed(2)))),
  });
}

function resetActiveImageView(): void {
  updateActiveImagePreview({
    scale: 1,
    x: 0,
    y: 0,
    dragPointerId: null,
  });
}

async function downloadImage(src: string, filename: string): Promise<void> {
  try {
    const response = await fetch(src);
    if (!response.ok) {
      throw new Error(`Image request failed: ${response.status}`);
    }
    downloadBlob(await response.blob(), filename);
    status.value = `已下载 ${filename}`;
  } catch {
    const link = document.createElement('a');
    link.href = src;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    status.value = `已打开图片下载 ${filename}`;
  }
}

async function downloadImageFromContainer(container: HTMLElement): Promise<void> {
  const image = container.querySelector<HTMLImageElement>('img');
  const src = image?.currentSrc || image?.src || container.dataset.imageSrc;
  if (!src) {
    status.value = '图片尚未加载完成';
    return;
  }

  const title = image?.getAttribute('alt') || container.dataset.imageTitle || `图片 ${imageContainerIndex(container) + 1}`;
  await downloadImage(src, imageFilenameFromSource(src, title));
}

async function downloadActiveImage(): Promise<void> {
  const image = activeImagePreview.value;
  if (!image) {
    return;
  }
  await downloadImage(image.src, image.filename);
}

async function openPreviewLink(link: HTMLAnchorElement): Promise<void> {
  const href = link.getAttribute('href') ?? '';
  const opened = await bridge?.openExternalLink(href, currentFile.value?.path ?? null);
  status.value = opened ? '已在系统浏览器中打开链接' : '无法打开此链接';
}

function openMermaidFullscreen(container: HTMLElement): void {
  const prepared = preparedMermaidSvg(container);
  if (!prepared) {
    status.value = 'Mermaid 图尚未渲染完成';
    return;
  }

  const sourceScale = Number(container.dataset.scale ?? '1');
  const sourceX = Number(container.dataset.x ?? '0');
  const sourceY = Number(container.dataset.y ?? '0');
  activeMermaidDiagram.value = {
    container,
    html: prepared.text,
    title: `Mermaid 图 ${mermaidDiagramIndex(container) + 1}`,
    scale: Number.isFinite(sourceScale) ? sourceScale : 1,
    x: Number.isFinite(sourceX) ? sourceX : 0,
    y: Number.isFinite(sourceY) ? sourceY : 0,
    dragPointerId: null,
    dragStartX: 0,
    dragStartY: 0,
  };
}

function updateActiveMermaidDiagram(patch: Partial<ActiveMermaidDiagram>): void {
  if (!activeMermaidDiagram.value) {
    return;
  }
  activeMermaidDiagram.value = {
    ...activeMermaidDiagram.value,
    ...patch,
  };
}

function zoomActiveMermaid(delta: number): void {
  const diagram = activeMermaidDiagram.value;
  if (!diagram) {
    return;
  }
  updateActiveMermaidDiagram({
    scale: Math.min(6, Math.max(0.2, Number((diagram.scale + delta).toFixed(2)))),
  });
}

function resetActiveMermaidView(): void {
  updateActiveMermaidDiagram({
    scale: 1,
    x: 0,
    y: 0,
    dragPointerId: null,
  });
}

function closeMermaidModalFromBackdrop(): void {
  if (mermaidModalDragged) {
    mermaidModalDragged = false;
    return;
  }
  activeMermaidDiagram.value = null;
}

function closeImageModalFromBackdrop(): void {
  if (imageModalDragged) {
    imageModalDragged = false;
    return;
  }
  activeImagePreview.value = null;
}

function onMermaidModalWheel(event: WheelEvent): void {
  event.preventDefault();
  zoomActiveMermaid(event.deltaY > 0 ? -0.1 : 0.1);
}

function onMermaidModalPointerDown(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('.mermaid-modal-bar')) {
    return;
  }
  mermaidModalDragged = false;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  updateActiveMermaidDiagram({
    dragPointerId: event.pointerId,
    dragStartX: event.clientX,
    dragStartY: event.clientY,
  });
}

function onMermaidModalPointerMove(event: PointerEvent): void {
  const diagram = activeMermaidDiagram.value;
  if (!diagram || diagram.dragPointerId !== event.pointerId) {
    return;
  }

  const deltaX = event.clientX - diagram.dragStartX;
  const deltaY = event.clientY - diagram.dragStartY;
  if (Math.abs(deltaX) + Math.abs(deltaY) > 2) {
    mermaidModalDragged = true;
  }

  updateActiveMermaidDiagram({
    x: diagram.x + deltaX,
    y: diagram.y + deltaY,
    dragStartX: event.clientX,
    dragStartY: event.clientY,
  });
}

function onMermaidModalPointerUp(event: PointerEvent): void {
  if (activeMermaidDiagram.value?.dragPointerId !== event.pointerId) {
    return;
  }
  updateActiveMermaidDiagram({ dragPointerId: null });
}

function onImageModalWheel(event: WheelEvent): void {
  event.preventDefault();
  zoomActiveImage(event.deltaY > 0 ? -0.1 : 0.1);
}

function onImageModalPointerDown(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('.image-modal-bar')) {
    return;
  }
  imageModalDragged = false;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  updateActiveImagePreview({
    dragPointerId: event.pointerId,
    dragStartX: event.clientX,
    dragStartY: event.clientY,
  });
}

function onImageModalPointerMove(event: PointerEvent): void {
  const image = activeImagePreview.value;
  if (!image || image.dragPointerId !== event.pointerId) {
    return;
  }

  const deltaX = event.clientX - image.dragStartX;
  const deltaY = event.clientY - image.dragStartY;
  if (Math.abs(deltaX) + Math.abs(deltaY) > 2) {
    imageModalDragged = true;
  }

  updateActiveImagePreview({
    x: image.x + deltaX,
    y: image.y + deltaY,
    dragStartX: event.clientX,
    dragStartY: event.clientY,
  });
}

function onImageModalPointerUp(event: PointerEvent): void {
  if (activeImagePreview.value?.dragPointerId !== event.pointerId) {
    return;
  }
  updateActiveImagePreview({ dragPointerId: null });
}

async function exportMermaid(container: HTMLElement, format: MermaidExportFormat): Promise<void> {
  const prepared = preparedMermaidSvg(container);
  if (!prepared) {
    status.value = 'Mermaid 图尚未渲染完成';
    return;
  }

  const baseName = mermaidDownloadBaseName(container);
  if (format === 'svg') {
    downloadBlob(new Blob([prepared.text], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`);
    status.value = `已导出 ${baseName}.svg`;
    return;
  }

  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(prepared.text)}`;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = prepared.width * 2;
    canvas.height = prepared.height * 2;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas is unavailable.');
    }

    context.fillStyle = session.value.theme === 'dark' ? '#111827' : session.value.theme === 'eye' ? '#fffff7' : '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const mimeType = format === 'png' ? 'image/png' : 'image/webp';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Unable to encode image.'));
        }
      }, mimeType, 0.95);
    });
    downloadBlob(blob, `${baseName}.${format}`);
    status.value = `已导出 ${baseName}.${format}`;
  } catch {
    status.value = `导出 ${format.toUpperCase()} 失败`;
  }
}

function onPreviewClick(event: MouseEvent): void {
  const codeCopyButton = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-code-action="copy"]');
  if (codeCopyButton) {
    const container = codeCopyButton.closest<HTMLElement>('.markdown-code-frame');
    if (!container) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    void copyCodeBlock(container, codeCopyButton);
    return;
  }

  const imageActionButton = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-image-action]');
  if (imageActionButton) {
    const container = imageActionButton.closest<HTMLElement>('.markdown-image-frame');
    if (!container) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (imageActionButton.dataset.imageAction === 'fullscreen') {
      openImagePreview(container);
      return;
    }
    if (imageActionButton.dataset.imageAction === 'download') {
      void downloadImageFromContainer(container);
      return;
    }
  }

  const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
  if (link && preview.value?.contains(link)) {
    const href = link.getAttribute('href')?.trim() ?? '';
    if (!href || href.startsWith('#')) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    void openPreviewLink(link);
    return;
  }

  const actionButton = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-mermaid-action]');
  if (!actionButton) {
    return;
  }

  const container = actionButton.closest<HTMLElement>('.mermaid-panzoom');
  if (!container) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  const action = actionButton.dataset.mermaidAction;
  if (action === 'fullscreen') {
    openMermaidFullscreen(container);
    return;
  }

  if (action === 'download-svg' || action === 'download-png' || action === 'download-webp') {
    void exportMermaid(container, action.replace('download-', '') as MermaidExportFormat);
  }
}

function onPreviewWheel(event: WheelEvent): void {
  const target = (event.target as HTMLElement).closest<HTMLElement>('.mermaid-panzoom');
  if (!target || !event.metaKey && !event.ctrlKey) {
    return;
  }

  event.preventDefault();
  const currentScale = Number(target.dataset.scale ?? '1');
  const nextScale = Math.min(4, Math.max(0.4, currentScale + (event.deltaY > 0 ? -0.1 : 0.1)));
  target.dataset.scale = nextScale.toFixed(2);
  applyMermaidTransforms();
}

function onPreviewPointerDown(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('.mermaid-actions')) {
    return;
  }

  const target = (event.target as HTMLElement).closest<HTMLElement>('.mermaid-panzoom');
  if (!target) {
    return;
  }

  target.setPointerCapture(event.pointerId);
  target.dataset.dragStartX = String(event.clientX);
  target.dataset.dragStartY = String(event.clientY);
}

function onPreviewPointerMove(event: PointerEvent): void {
  const target = (event.target as HTMLElement).closest<HTMLElement>('.mermaid-panzoom');
  if (!target || !target.hasPointerCapture(event.pointerId)) {
    return;
  }

  const startX = Number(target.dataset.dragStartX ?? event.clientX);
  const startY = Number(target.dataset.dragStartY ?? event.clientY);
  const x = Number(target.dataset.x ?? '0') + event.clientX - startX;
  const y = Number(target.dataset.y ?? '0') + event.clientY - startY;
  target.dataset.x = String(x);
  target.dataset.y = String(y);
  target.dataset.dragStartX = String(event.clientX);
  target.dataset.dragStartY = String(event.clientY);
  applyMermaidTransforms();
}

watch(source, () => {
  previewSearchRange.value = null;
  editorSearchMatchStart.value = null;
  clearPreviewSearchHighlight();
  if (activeTab.value) {
    activeTab.value.source = source.value;
  }
  scheduleSave();
  if (isHtmlDocument.value) {
    scheduleHtmlPreviewReload();
  } else {
    void renderMermaid();
  }
});

watch(previewHtml, async () => {
  await nextTick();
  if (preview.value) {
    makeMarkdownTablesResizable(preview.value);
    updatePreviewSearchHighlights();
  }
}, { flush: 'post' });

watch(() => [currentDocumentKind.value, currentFile.value?.path ?? null] as const, () => {
  if (!hasPreviewPane.value) {
    if (activeTab.value) {
      activeTab.value.previewFullscreen = false;
    }
    htmlPreviewSrc.value = '';
    return;
  }
  scheduleHtmlPreviewReload();
});

watch(() => session.value.theme, () => {
  void renderMermaid();
});

function scrollActiveTocItemIntoView(id: string): void {
  const scroller = tocScroller.value;
  const row = scroller?.querySelector<HTMLElement>(`[data-toc-id="${escapeCssIdentifier(id)}"]`);
  if (!scroller || !row || scroller.clientHeight <= 0 || scroller.scrollHeight <= scroller.clientHeight) {
    return;
  }

  const scrollerRect = scroller.getBoundingClientRect();
  const rowRect = row.getBoundingClientRect();
  const rowHeight = rowRect.height || row.offsetHeight || 28;
  const rowTop = scroller.scrollTop + rowRect.top - scrollerRect.top;
  scroller.scrollTop = tocScrollTarget(
    rowTop,
    rowHeight,
    scroller.clientHeight,
    scroller.scrollTop,
    maxScrollTop(scroller),
  );
}

watch(activeHeadingId, async (id) => {
  if (!id) {
    return;
  }

  await nextTick();
  scrollActiveTocItemIntoView(id);
});

watch(headingTree, (nodes) => {
  if (activeHeadingId.value && !flattenHeadingIds(nodes).has(activeHeadingId.value)) {
    activeHeadingId.value = '';
    if (activeTab.value) {
      activeTab.value.activeHeadingId = '';
    }
  }
});

async function restoreSessionTabs(startupSession: MarkdownSession): Promise<boolean> {
  const savedTabs = startupSession.tabs;
  if (!bridge || savedTabs.length === 0) {
    debugLog('session.restore-startup.skipped', {
      hasBridge: Boolean(bridge),
      savedTabCount: savedTabs.length,
      savedFilePaths: savedTabs.map((tab) => tab.filePath),
    });
    return false;
  }

  debugLog('session.restore-startup.started', {
    savedTabCount: savedTabs.length,
    savedFilePaths: savedTabs.map((tab) => tab.filePath),
    activeTabId: startupSession.activeTabId,
  });
  const restoredTabs = (await Promise.all(savedTabs.map(async (tab) => {
    if (!tab.filePath) {
      const content = tab.content ?? '';
      const file: MarkdownFile = {
        path: null,
        name: tab.name,
        content,
        encoding: normalizeTextEncoding(tab.encoding),
      };
      const viewState = effectiveViewStateForFile(file, {
        viewMode: tab.viewMode,
        previewFullscreen: tab.previewFullscreen,
      });
      return {
        id: tab.id,
        file,
        source: content,
        lastSavedContent: tab.lastSavedContent ?? '',
        scrollTop: tab.scrollTop,
        editorScrollTop: tab.editorScrollTop,
        previewScrollTop: tab.previewScrollTop,
        tocScrollTop: tab.tocScrollTop,
        cursorPosition: { ...tab.cursorPosition },
        activeHeadingId: tab.activeHeadingId,
        collapsedHeadingIds: [...tab.collapsedHeadingIds],
        ...viewState,
        editorWidth: tab.editorWidth ?? session.value.editorWidth,
      } satisfies OpenTab;
    }
    const file = await readSessionTabFile(tab);
    if (file) {
      const viewState = effectiveViewStateForFile(file, {
        viewMode: tab.viewMode,
        previewFullscreen: tab.previewFullscreen,
      });
      return {
        id: file.path ? tabIdForPath(file.path) : tab.id,
        file,
        source: file.content,
        lastSavedContent: file.content,
        scrollTop: tab.scrollTop,
        editorScrollTop: tab.editorScrollTop,
        previewScrollTop: tab.previewScrollTop,
        tocScrollTop: tab.tocScrollTop,
        cursorPosition: { ...tab.cursorPosition },
        activeHeadingId: tab.activeHeadingId,
        collapsedHeadingIds: [...tab.collapsedHeadingIds],
        ...viewState,
        editorWidth: tab.editorWidth ?? session.value.editorWidth,
      } satisfies OpenTab;
    }
    return null;
  }))).filter((tab): tab is OpenTab => tab !== null);
  debugLog('session.restore-startup.completed', {
    restoredTabCount: restoredTabs.length,
    restoredFilePaths: restoredTabs.map((tab) => tab.file.path),
    failedFilePaths: savedTabs
      .filter((tab) => tab.filePath && !restoredTabs.some((restored) => restored.file.path === tab.filePath))
      .map((tab) => tab.filePath),
  });

  if (restoredTabs.length === 0) {
    return false;
  }

  openTabs.value = restoredTabs;
  const desired = savedTabs.find((tab) => tab.id === startupSession.activeTabId);
  const active = restoredTabs.find((tab) => tab.id === desired?.id)
    ?? restoredTabs.find((tab) => tab.file.path === desired?.filePath)
    ?? restoredTabs[0];
  beginDocumentScrollRestore();
  activeViewRevision += 1;
  activeTabId.value = active.id;
  prepareActiveTabTreeState(active);
  currentFile.value = active.file;
  source.value = active.source;
  lastSavedContent.value = active.lastSavedContent;
  const unavailableTabs = savedTabs.filter((savedTab) => savedTab.filePath
    && !restoredTabs.some((tab) => tab.id === savedTab.id || tab.file.path === savedTab.filePath));
  sessionRestorePendingTabs = unavailableTabs;
  status.value = unavailableTabs.length
    ? `${active.file.path ?? active.file.name}（${unavailableTabs.length} 个标签暂不可读取，已保留恢复记录）`
    : active.file.path ?? '未保存的新文档';
  const restoredSessionTabs = savedTabs.map((savedTab) => {
    const tab = restoredTabs.find((restored) => restored.id === savedTab.id
      || (savedTab.filePath && restored.file.path === savedTab.filePath));
    if (!tab) {
      return savedTab;
    }
    return {
      id: tab.id,
      filePath: tab.file.path,
      name: tab.file.name,
      scrollTop: tab.scrollTop,
      editorScrollTop: tab.editorScrollTop,
      previewScrollTop: tab.previewScrollTop,
      tocScrollTop: tab.tocScrollTop,
      cursorPosition: { ...tab.cursorPosition },
      activeHeadingId: tab.activeHeadingId,
      collapsedHeadingIds: [...tab.collapsedHeadingIds],
      viewMode: tab.viewMode,
      previewFullscreen: tab.previewFullscreen,
      editorWidth: tab.editorWidth,
      content: tab.file.path ? undefined : tab.source,
      lastSavedContent: tab.file.path ? undefined : tab.lastSavedContent,
      encoding: normalizeTextEncoding(tab.file.encoding),
    };
  });
  session.value = mergeSession(session.value, {
    filePath: active.file.path,
    tabs: restoredSessionTabs,
    activeTabId: active.id,
    recentFiles: protectOpenFilesInRecentFiles(session.value.recentFiles, restoredSessionTabs),
    scrollTop: active.scrollTop,
    viewMode: active.viewMode,
  });
  void refreshImageAssets(active.file.path ?? undefined);
  scheduleActiveTabRestore(active.id);
  saveSessionNow(session.value);
  return true;
}

onMounted(async () => {
  isRestoringStartup = true;
  await loadWorkspaceEntries();
  const savedSession = await bridge?.getSession();
  debugLog('session.startup.session-received', {
    hasSession: Boolean(savedSession),
    rawTabCount: Array.isArray(savedSession?.tabs) ? savedSession.tabs.length : null,
    rawFilePaths: Array.isArray(savedSession?.tabs) ? savedSession.tabs.map((tab) => tab.filePath) : [],
  });
  const startupSession = normalizeSession(savedSession as Partial<MarkdownSession> | null | undefined);
  session.value = startupSession;
  debugLog('session.startup.session-normalized', {
    normalizedTabCount: session.value.tabs.length,
    normalizedFilePaths: session.value.tabs.map((tab) => tab.filePath),
  });
  removeExternalOpenListener = bridge?.onExternalMarkdownFile(queueMarkdownOpenRequest);
  removeMarkdownFileChangedListener = bridge?.onMarkdownFileChanged(onMarkdownFileChanged);
  removeCloseRequestListener = bridge?.onCloseRequest(requestApplicationClose);
  removeAppMenuCommandListener = bridge?.onAppMenuCommand?.(executeAppMenuCommand);
  const launchRequest = await bridge?.takeLaunchMarkdownFile();
  if (launchRequest) {
    queuedOpenRequests.push(launchRequest);
  }

  const restored = await restoreSessionTabs(startupSession);
  if (!restored && queuedOpenRequests.length === 0) {
    const file = await bridge?.readLastMarkdownFile();
    if (file) {
      setFile(file, session.value.scrollTop);
    }
  }
  isRestoringStartup = false;
  await flushQueuedOpenRequests();
  await bridge?.notifyReadyForExternalOpen?.();
  await renderMermaid();
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', closeFloatingMenus);
  window.addEventListener('beforeunload', saveSessionBeforeUnload);
  window.addEventListener('pointermove', onResizeMove);
  window.addEventListener('pointerup', stopResize);
  window.addEventListener('pointerup', endScrollSyncPointer, true);
  window.addEventListener('pointercancel', endScrollSyncPointer, true);
});

onBeforeUnmount(() => {
  ++workspaceSearchGeneration;
  window.clearTimeout(workspaceSearchTimer);
  if (mermaidNavigationTimer !== undefined) {
    window.clearTimeout(mermaidNavigationTimer);
  }
  resetScrollSyncLock();
  editorScrollSync.cancel();
  if (sessionSaveTimer !== undefined) {
    saveSessionNow();
  }
  if (htmlPreviewTimer !== undefined) {
    window.clearTimeout(htmlPreviewTimer);
    htmlPreviewTimer = undefined;
  }
  removeExternalOpenListener?.();
  removeMarkdownFileChangedListener?.();
  removeCloseRequestListener?.();
  removeAppMenuCommandListener?.();
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('click', closeFloatingMenus);
  window.removeEventListener('beforeunload', saveSessionBeforeUnload);
  window.removeEventListener('pointermove', onResizeMove);
  window.removeEventListener('pointerup', stopResize);
  window.removeEventListener('pointerup', endScrollSyncPointer, true);
  window.removeEventListener('pointercancel', endScrollSyncPointer, true);
});
</script>

<template>
  <main
    :class="[
      'app-shell',
      `theme-${session.theme}`,
      {
        'preview-fullscreen': isPreviewFullscreen && hasPreviewPane,
        'preview-hidden': isPreviewHidden,
        'reader-mode': isReaderMode,
        'no-preview-pane': !hasPreviewPane,
        'toc-collapsed': isTocPanelCollapsed,
      },
    ]"
    @dragover.prevent
    @drop.prevent="onDropFile"
  >
    <header class="topbar">
      <div class="title-block">
        <strong>{{ displayTitle }}</strong>
        <span>{{ statusText }}</span>
      </div>
      <div class="actions">
        <div class="theme-switcher" aria-label="主题">
          <button
            data-testid="theme-light"
            class="icon-button"
            type="button"
            :class="{ active: session.theme === 'light' }"
            aria-label="浅色主题"
            title="浅色主题"
            @click="setTheme('light')"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.sun" /></svg>
          </button>
          <button
            data-testid="theme-dark"
            class="icon-button"
            type="button"
            :class="{ active: session.theme === 'dark' }"
            aria-label="深色主题"
            title="深色主题"
            @click="setTheme('dark')"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.moon" /></svg>
          </button>
          <button
            data-testid="theme-eye"
            class="icon-button"
            type="button"
            :class="{ active: session.theme === 'eye' }"
            aria-label="护眼模式"
            title="护眼模式"
            @click="setTheme('eye')"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.eye" /></svg>
          </button>
        </div>
        <button
          data-testid="new-file"
          class="icon-button"
          type="button"
          aria-label="新建"
          :title="`新建 Markdown 文件 (${shortcutModifier}+T)`"
          @click="createNewMarkdownTab()"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.plus" /></svg>
        </button>
        <button
          data-testid="open-file"
          class="icon-button"
          type="button"
          aria-label="打开"
          :title="openShortcutHint"
          @click="openFile"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.open" /></svg>
        </button>
        <button
          data-testid="open-recent-files-history"
          class="icon-button"
          type="button"
          aria-label="打开最近文件变更历史"
          title="打开最近文件变更历史（最多 1000 条）"
          @click="bridge?.openRecentFilesHistory?.()"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.history" /></svg>
        </button>
        <div class="recent-files-menu" :class="{ 'is-open': recentFilesOpen }">
          <button
            data-testid="recent-files"
            class="recent-files-trigger"
            type="button"
            :disabled="recentFileOptions.length === 0"
            :title="`最近打开文件（最多 200 个）`"
            :aria-expanded="recentFilesOpen"
            aria-haspopup="menu"
            @click.stop="toggleRecentFiles"
          >
            <span>{{ recentFileTriggerLabel() }}</span>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronDown" /></svg>
          </button>
          <div
            v-if="recentFilesOpen"
            class="recent-files-popover"
            data-testid="recent-files-popover"
            role="menu"
            @click.stop
          >
            <label class="recent-files-search-field">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.search" /></svg>
              <input
                v-model="recentFileSearch"
                data-testid="recent-files-search"
                type="search"
                aria-label="搜索最近打开的文件"
                placeholder="搜索名称或路径"
              />
              <button
                v-if="recentFileSearch"
                class="icon-button recent-files-search-clear"
                type="button"
                aria-label="清除最近文件搜索"
                title="清除搜索"
                @click="recentFileSearch = ''"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.close" /></svg>
              </button>
            </label>
            <div
              v-for="file in filteredRecentFileOptions"
              :key="file.path"
              class="recent-file-row"
              role="none"
              :data-testid="`recent-file-${file.label}`"
              :title="file.path"
            >
              <button
                class="recent-file-open"
                type="button"
                role="menuitem"
                @click="openRecentFilePath(file.path)"
              >
                <span>{{ file.label }}</span>
              </button>
              <button
                class="recent-file-delete"
                type="button"
                :data-testid="`delete-recent-file-${file.label}`"
                :aria-label="`从最近文件移除 ${file.label}`"
                :title="`从最近文件移除 ${file.path}`"
                @click.stop="deleteRecentFile(file.path)"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.trash" /></svg>
              </button>
            </div>
            <p v-if="filteredRecentFileOptions.length === 0" class="recent-files-empty">没有匹配的文件</p>
          </div>
        </div>
        <button
          data-testid="bookmark-manager-button"
          class="icon-button"
          type="button"
          :class="{ active: bookmarkTotalCount > 0 }"
          aria-label="书签"
          :title="bookmarkManagerShortcutHint"
          @click="openBookmarkManager"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.bookmark" /></svg>
          <span v-if="bookmarkTotalCount > 0" class="action-badge" aria-hidden="true">{{ bookmarkTotalCount }}</span>
        </button>
        <button
          data-testid="save-file"
          class="icon-button"
          type="button"
          :disabled="!hasUnsavedChanges"
          aria-label="保存"
          :title="saveShortcutHint"
          @click="saveCurrentFile"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.save" /></svg>
        </button>
        <button
          data-testid="refresh-file"
          class="icon-button"
          type="button"
          :disabled="!currentFilePath()"
          aria-label="刷新"
          :title="refreshShortcutHint"
          @click="refreshCurrentFile"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
        </button>
        <button
          data-testid="export-html"
          class="icon-button"
          type="button"
          :disabled="!currentFilePath()"
          aria-label="导出 HTML"
          title="导出整篇文档为 HTML"
          @click="exportDocument('html')"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.download" /></svg>
        </button>
        <button
          data-testid="export-pdf"
          class="icon-button"
          type="button"
          :disabled="!currentFilePath()"
          aria-label="导出 PDF"
          title="导出整篇文档为 PDF"
          @click="exportDocument('pdf')"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.fileText" /></svg>
        </button>
        <button
          v-if="hasPreviewPane"
          data-testid="toggle-preview"
          class="icon-button"
          type="button"
          :aria-label="isPreviewHidden ? '展开预览' : '隐藏预览'"
          :title="previewShortcutHint"
          @click="togglePreview"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="isPreviewHidden ? icons.eye : icons.eyeOff" /></svg>
        </button>
        <button
          data-testid="toggle-editor"
          class="icon-button"
          type="button"
          :aria-label="isEditorVisible ? '阅读' : '编辑'"
          :title="editorShortcutHint"
          @click="toggleEditor"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="isEditorVisible ? icons.bookOpen : icons.edit" /></svg>
        </button>
        <div class="help-menu" :class="{ 'is-open': helpPopoverPinned }">
          <button
            data-testid="help-button"
            class="icon-button"
            type="button"
            aria-label="帮助"
            title="帮助"
            @click.stop="toggleHelpPopover"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.info" /></svg>
          </button>
          <div class="help-popover" data-testid="help-popover" role="tooltip" @click.stop>
            <div class="help-popover-header">
              <strong>Markdown 纪 <span>v{{ appVersion }}</span></strong>
              <span>菜单分组、功能说明与快捷键</span>
            </div>
            <section v-for="group in helpGroups" :key="group.title" class="help-group">
              <h3>{{ group.title }}</h3>
              <dl>
                <template v-for="item in group.items" :key="item.label">
                  <dt>
                    <span>{{ item.label }}</span>
                    <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
                  </dt>
                  <dd>{{ item.detail }}</dd>
                </template>
              </dl>
            </section>
          </div>
        </div>
      </div>
    </header>

    <nav
      v-if="tabBarItems.length"
      class="tabbar"
      :class="{ 'has-overflow': tabOverflow.hasOverflow }"
      aria-label="打开的文件"
    >
      <button
        v-if="tabOverflow.hasOverflow"
        class="icon-button tabbar-scroll-button"
        data-testid="tab-scroll-left"
        type="button"
        aria-label="向左滚动标签页"
        title="向左滚动标签页"
        :disabled="!tabOverflow.canScrollLeft"
        @click="scrollTabs(-1)"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronLeft" /></svg>
      </button>
      <div
        ref="tabTrack"
        class="tabbar__track"
        data-testid="tabbar-track"
        @scroll="updateTabOverflow"
        @wheel="onTabbarWheel"
      >
        <div
          v-for="item in tabBarItems"
          :key="item.type === 'group' ? item.group.id : item.tab.id"
          v-bind="item.type === 'group' ? { class: 'tab-group', role: 'button', tabindex: 0, 'aria-label': `${item.group.name} 分组，${item.group.tabIds.length} 个标签`, 'aria-expanded': !item.group.collapsed, 'data-testid': `tab-group-${item.group.id}` } : { class: 'tab-button', role: 'button', tabindex: 0, 'data-testid': `tab-${item.tab.file.name}`, 'data-tab-id': item.tab.id, draggable: 'true', title: tabTitle(item.tab, item.index) }"
          :class="item.type === 'group' ? { collapsed: item.group.collapsed } : { active: item.tab.id === activeTabId, dirty: item.tab.source !== item.tab.lastSavedContent, grouped: tabGroups.some((group) => group.tabIds.includes(item.tab.id)) }"
          @click="item.type === 'group' ? toggleGroup(item.group.id) : activateTab(item.tab.id)"
          @contextmenu="item.type === 'tab' && openTabContextMenu(item.tab.id, $event)"
          @dragstart="item.type === 'tab' && startTabDrag(item.tab.id, $event)"
          @dragover.prevent
          @drop.stop.prevent="item.type === 'group' ? dropTabIntoGroup(item.group.id, $event) : dropTabOn(item.tab.id, $event)"
          @dragend="finishTabDrag"
          @keydown.enter.prevent="item.type === 'group' ? toggleGroup(item.group.id) : activateTab(item.tab.id)"
          @keydown.space.prevent="item.type === 'group' ? toggleGroup(item.group.id) : activateTab(item.tab.id)"
        >
          <template v-if="item.type === 'group'">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="item.group.collapsed ? icons.chevronRight : icons.chevronDown" /></svg>
            <span>{{ item.group.name }}</span>
            <span class="tab-group__count">{{ item.group.tabIds.length }}</span>
          </template>
          <template v-else>
            <span>{{ item.tab.file.name }}</span>
            <span v-if="item.tab.source !== item.tab.lastSavedContent" class="dirty-dot" aria-label="有未保存更改" />
            <button
              class="tab-close"
              type="button"
              :aria-label="`关闭 ${item.tab.file.name}`"
              :title="`关闭 ${item.tab.file.name}`"
              :data-testid="`close-tab-${item.tab.file.name}`"
              @click="closeTab(item.tab.id, $event)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.close" /></svg>
            </button>
          </template>
        </div>
      </div>
      <button
        v-if="tabOverflow.hasOverflow"
        class="icon-button tabbar-scroll-button"
        data-testid="tab-scroll-right"
        type="button"
        aria-label="向右滚动标签页"
        title="向右滚动标签页"
        :disabled="!tabOverflow.canScrollRight"
        @click="scrollTabs(1)"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronRight" /></svg>
      </button>
      <div v-if="tabOverflow.hasOverflow" class="tabbar-overflow-menu">
        <button
          class="icon-button tabbar-scroll-button"
          data-testid="tab-overflow-button"
          type="button"
          aria-label="所有标签页"
          title="所有标签页"
          :aria-expanded="allTabsMenuOpen"
          @click.stop="toggleAllTabsMenu"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.listUnordered" /></svg>
        </button>
        <div
          v-if="allTabsMenuOpen"
          class="tabbar-overflow-popover"
          data-testid="tab-overflow-menu"
          role="menu"
          @click.stop
        >
          <button
            v-for="(tab, index) in openTabs"
            :key="tab.id"
            class="tabbar-overflow-item"
            :class="{ active: tab.id === activeTabId }"
            type="button"
            role="menuitem"
            :data-testid="`overflow-tab-${tab.file.name}`"
            :title="tabTitle(tab, index)"
            @click="selectTabFromOverflow(tab.id)"
          >
            <span class="tabbar-overflow-item__name">{{ tab.file.name }}</span>
            <span v-if="tab.source !== tab.lastSavedContent" class="dirty-dot" aria-label="有未保存更改" />
          </button>
        </div>
      </div>
    </nav>

    <div
      v-if="tabContextMenu"
      ref="tabContextMenuElement"
      class="tab-context-menu"
      data-testid="tab-context-menu"
      role="menu"
      :style="{ left: `${tabContextMenu.x}px`, top: `${tabContextMenu.y}px` }"
      @click.stop
    >
      <div class="tab-context-menu__section-label">添加到分组</div>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-create-group" @click="createGroupForTab(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.folderPlus" /></svg>
        <span>新建分组</span>
      </button>
      <button
        v-for="group in tabGroups"
        :key="group.id"
        type="button"
        role="menuitem"
        class="tab-context-menu__item"
        :data-testid="`tab-add-to-group-${group.id}`"
        @click="addTabToGroup(tabContextMenu.tabId, group.id)"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.folder" /></svg>
        <span>{{ group.name }}</span>
      </button>
      <button v-if="contextMenuTabIsGrouped" type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-remove-from-group" @click="removeContextTabFromGroup">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.folderMinus" /></svg>
        <span>移出分组</span>
      </button>
      <div class="tab-context-menu__separator" />
      <button
        v-if="contextMenuTab?.file.path"
        type="button"
        role="menuitem"
        class="tab-context-menu__item"
        data-testid="tab-rename"
        @click="openRenameFileDialog(tabContextMenu.tabId)"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.edit" /></svg>
        <span>重命名</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-duplicate" @click="duplicateTab(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.copy" /></svg>
        <span>Duplicate</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-copy-path" @click="copyTabPath(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.fileText" /></svg>
        <span>复制路径</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-copy-content" @click="copyTabContent(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.archive" /></svg>
        <span>复制内容</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-save-as" @click="saveContextTabAs(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.save" /></svg>
        <span>另存为</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="tab-reveal-in-folder" @click="revealTabInFolder(tabContextMenu.tabId)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.open" /></svg>
        <span>在文件夹中显示</span>
      </button>
    </div>

    <div
      v-if="workspaceFileContextMenu"
      ref="workspaceFileContextMenuElement"
      class="tab-context-menu"
      data-testid="workspace-file-context-menu"
      role="menu"
      :style="{ left: `${workspaceFileContextMenu.x}px`, top: `${workspaceFileContextMenu.y}px` }"
      @click.stop
    >
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="workspace-file-open" @click="openSelectedWorkspaceFile">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.fileText" /></svg>
        <span>打开</span>
      </button>
      <button type="button" role="menuitem" class="tab-context-menu__item" data-testid="workspace-file-rename" @click="openRenameWorkspaceFileDialog(workspaceFileContextMenu.path, workspaceFileContextMenu.name)">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.edit" /></svg>
        <span>重命名</span>
      </button>
    </div>

    <div
      v-if="tabGroupDialog"
      class="tab-group-modal-backdrop"
      data-testid="tab-group-dialog"
      role="presentation"
      @click.self="tabGroupDialog = null"
    >
      <form class="tab-group-modal" role="dialog" aria-modal="true" aria-labelledby="tab-group-dialog-title" @submit.prevent="submitTabGroup">
        <header class="tab-group-modal__header">
          <h2 id="tab-group-dialog-title">新建标签分组</h2>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" @click="tabGroupDialog = null">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.close" /></svg>
          </button>
        </header>
        <label for="tab-group-name">分组名称</label>
        <input id="tab-group-name" ref="tabGroupNameInput" v-model="tabGroupDialog.name" maxlength="40" required autofocus />
        <footer class="tab-group-modal__actions">
          <button class="icon-button" type="button" aria-label="取消" title="取消" @click="tabGroupDialog = null">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.close" /></svg>
          </button>
          <button class="icon-button" type="submit" aria-label="创建分组" title="创建分组" :disabled="!tabGroupDialog.name.trim()">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.check" /></svg>
          </button>
        </footer>
      </form>
    </div>

    <div
      v-if="renameFileDialog"
      class="rename-file-modal"
      data-testid="rename-file-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rename-file-title"
      @click.self="closeRenameFileDialog"
    >
      <form class="rename-file-dialog" data-testid="rename-file-form" @submit.prevent="submitRenameFile">
        <header class="rename-file-dialog__header">
          <h2 id="rename-file-title">重命名文件</h2>
        </header>
        <div class="rename-file-dialog__body">
          <label for="rename-file-input">文件名</label>
          <input
            id="rename-file-input"
            ref="renameFileInput"
            v-model="renameFileDialog.name"
            data-testid="rename-file-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            aria-describedby="rename-file-hint"
            :disabled="renameFileDialog.isRenaming"
          />
          <p id="rename-file-hint">文件会保留在原文件夹中，扩展名需为支持的文档类型。</p>
          <p v-if="renameFileDialog.error" class="rename-file-error" data-testid="rename-file-error" role="alert">
            {{ renameFileDialog.error }}
          </p>
        </div>
        <footer class="rename-file-dialog__actions">
          <button class="icon-button" type="button" aria-label="取消重命名" title="取消" :disabled="renameFileDialog.isRenaming" @click="closeRenameFileDialog">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
          <button class="icon-button primary-button" type="submit" aria-label="保存新文件名" title="保存" :disabled="renameFileDialog.isRenaming">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.check" /></svg>
          </button>
        </footer>
      </form>
    </div>

    <section class="workspace" :style="gridStyle">
      <aside class="toc-panel" data-testid="toc">
        <SearchPanel
          v-show="fileSearchVisible"
          ref="fileSearchPanel"
          :opened-tabs="fileSearchTabs"
          :current-file-dir="fileSearchDir"
          @navigate="navigateToSearchResult"
          @close="hideFileSearch"
        />
        <div v-show="!fileSearchVisible" ref="tocScroller" class="toc-content" @scroll="onTocScroll">
          <div class="panel-toolbar">
            <div class="toc-toolbar-row">
              <h2 data-testid="sidebar-heading">文档目录</h2>
              <div class="toc-actions">
                <div class="sidebar-mode-switch" role="group" aria-label="侧栏视图">
                  <button
                    data-testid="sidebar-outline-tab"
                    class="icon-button"
                    :class="{ active: sidebarView === 'outline' }"
                    type="button"
                    aria-label="目录树"
                    title="目录树"
                    :aria-pressed="sidebarView === 'outline'"
                    @click="setSidebarView('outline')"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5h3v3H5zM11 6.5h8M5 11h3v3H5zM11 12.5h8M5 17h3v3H5zM11 18.5h8" /></svg>
                  </button>
                  <button
                    data-testid="sidebar-files-tab"
                    class="icon-button"
                    :class="{ active: sidebarView === 'files' }"
                    type="button"
                    aria-label="文件树"
                    title="文件树"
                    :aria-pressed="sidebarView === 'files'"
                    @click="setSidebarView('files')"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 6.5h6l2 2H20v9.8H3.5z" /><path d="M3.5 9h16.5" /></svg>
                  </button>
                </div>
                <button
                  data-testid="toggle-toc-panel"
                  class="icon-button toc-panel-toggle"
                  type="button"
                  :aria-label="isTocPanelCollapsed ? '展开目录侧栏' : '收起目录侧栏'"
                  :title="`${isTocPanelCollapsed ? '展开目录侧栏' : '收起目录侧栏'} (${shortcutModifier}+${altModifier}+Shift+B)`"
                  @click="toggleTocPanel"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="isTocPanelCollapsed ? icons.sidebarShow : icons.sidebarHide" /></svg>
                </button>
                <template v-if="sidebarView === 'outline'">
                  <button data-testid="expand-toc" class="icon-button" type="button" aria-label="展开全部标题" title="展开全部标题" @click="expandAllHeadings">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.tocExpandAll" /></svg>
                  </button>
                  <button data-testid="collapse-toc" class="icon-button" type="button" aria-label="收起全部标题" title="收起全部标题" @click="collapseAllHeadings">
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.tocCollapseAll" /></svg>
                  </button>
                </template>
                <button
                  v-else
                  data-testid="choose-workspace-folder"
                  class="icon-button"
                  type="button"
                  :aria-label="workspacePath ? '更换工作目录' : '选择工作目录'"
                  :title="workspacePath ? '更换工作目录' : '选择工作目录'"
                  @click="chooseWorkspaceFolder"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 6.5h6l2 2H20v9.8H3.5z" /><path d="M12 12v4M10 14h4" /></svg>
                </button>
              </div>
            </div>
            <input v-if="sidebarView === 'outline'" v-model="tocSearch" data-testid="toc-search" type="search" placeholder="搜索标题" />
            <template v-else>
              <div v-if="workspacePath" class="workspace-root-label" :title="workspacePath">
                <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M1.5 4.5h5l1.4 1.6h6.6v6.4H1.5z" /></svg>
                <span>{{ workspaceName }}</span>
              </div>
              <div class="workspace-search-controls">
                <label class="workspace-search-field">
                  <svg aria-hidden="true" viewBox="0 0 20 20"><circle cx="8.8" cy="8.8" r="5.5" /><path d="m13 13 4 4" /></svg>
                  <input
                    v-model="workspaceSearch"
                    data-testid="workspace-search"
                    type="search"
                    :aria-label="workspaceSearchContent ? '搜索文件正文' : '搜索文件和文件夹'"
                    :placeholder="workspaceSearchContent ? '搜索文件正文' : '搜索文件和文件夹'"
                  />
                </label>
                <button
                  class="icon-button workspace-search-mode"
                  :class="{ active: workspaceSearchContent }"
                  data-testid="workspace-search-content"
                  type="button"
                  aria-label="正文搜索"
                  :title="workspaceSearchContent ? '切换到名称搜索' : '切换到正文搜索'"
                  :aria-pressed="workspaceSearchContent"
                  @click="workspaceSearchContent = !workspaceSearchContent"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 16h6" /></svg>
                </button>
              </div>
              <div class="workspace-controls">
                <div v-if="!workspaceContentSearchActive" class="workspace-kind-switch" role="group" aria-label="显示内容类型">
                  <button class="icon-button" :class="{ active: workspaceKind === 'folders' }" data-testid="workspace-filter-folders" type="button" aria-label="仅显示文件夹" title="仅显示文件夹" :aria-pressed="workspaceKind === 'folders'" @click="workspaceKind = workspaceKind === 'folders' ? 'all' : 'folders'">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 6.5h6l2 2H20v10H3.5z" /></svg>
                  </button>
                  <button class="icon-button" :class="{ active: workspaceKind === 'files' }" data-testid="workspace-filter-files" type="button" aria-label="仅显示文件" title="仅显示文件" :aria-pressed="workspaceKind === 'files'" @click="workspaceKind = workspaceKind === 'files' ? 'all' : 'files'">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3.5h9l5 5v12H5z" /><path d="M14 3.5v5h5" /></svg>
                  </button>
                  <button class="icon-button" :class="{ active: workspaceKind === 'all' }" data-testid="workspace-filter-all" type="button" aria-label="显示文件和文件夹" title="显示文件和文件夹" :aria-pressed="workspaceKind === 'all'" @click="workspaceKind = 'all'">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 6.5h6l2 2H20v10H3.5z" /><path d="M6 12h11M6 15h8" /></svg>
                  </button>
                </div>
                <div class="workspace-sort-switch" role="group" aria-label="排序方式">
                  <button class="icon-button" :class="{ active: workspaceSortBy === 'name' }" data-testid="workspace-sort-name" type="button" aria-label="按名称排序" title="按名称排序" :aria-pressed="workspaceSortBy === 'name'" @click="setWorkspaceSort('name')">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h3v3H4zM10 6.5h10M4 11h3v3H4zM10 12.5h10M4 17h3v3H4zM10 18.5h10" /></svg>
                  </button>
                  <button class="icon-button" :class="{ active: workspaceSortBy === 'size' }" data-testid="workspace-sort-size" type="button" aria-label="按文件大小排序" title="按文件大小排序" :aria-pressed="workspaceSortBy === 'size'" @click="setWorkspaceSort('size')">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3.5h9l5 5v12H5zM14 3.5v5h5M8 17h2M12 14v3M16 11v6" /></svg>
                  </button>
                  <button class="icon-button" :class="{ active: workspaceSortBy === 'modifiedAt' }" data-testid="workspace-sort-modifiedAt" type="button" aria-label="按最近修改排序" title="按最近修改排序" :aria-pressed="workspaceSortBy === 'modifiedAt'" @click="setWorkspaceSort('modifiedAt')">
                    <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></svg>
                  </button>
                </div>
                <button class="icon-button workspace-sort-direction" data-testid="workspace-sort-direction" type="button" :aria-label="workspaceSortDirection === 'asc' ? '升序排列' : '降序排列'" :title="workspaceSortDirection === 'asc' ? '升序排列' : '降序排列'" @click="workspaceSortDirection = workspaceSortDirection === 'asc' ? 'desc' : 'asc'">
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="workspaceSortDirection === 'asc' ? 'M7 14 12 9l5 5 M4 19h16' : 'M7 10l5 5 5-5 M4 5h16'" /></svg>
                </button>
              </div>
            </template>
          </div>
          <template v-if="sidebarView === 'outline'">
            <TocTree
              v-if="visibleHeadingTree.length"
              :nodes="visibleHeadingTree"
              :active-id="activeHeadingId"
              @toggle="toggleNode"
              @jump="jumpToHeading"
            />
            <p v-else class="empty">暂无标题</p>
          </template>
          <div v-else class="workspace-file-tree" data-testid="workspace-file-tree">
            <p v-if="workspaceError" class="empty" role="alert">{{ workspaceError }}</p>
            <p v-else-if="!workspacePath" class="workspace-tree-empty">尚未打开文件夹</p>
            <p v-else-if="workspaceIsSearching" class="workspace-tree-empty" role="status">正在搜索工作目录…</p>
            <p v-else-if="workspaceSearch.trim() && visibleWorkspaceEntries.length === 0" class="workspace-tree-empty">{{ workspaceSearchContent ? '没有找到包含此关键词的文件' : '没有匹配的文件或文件夹' }}</p>
            <p v-else-if="visibleWorkspaceEntries.length === 0" class="workspace-tree-empty">此文件夹中没有符合条件的内容</p>
            <ul v-else class="file-tree-list">
              <FileTree
                v-for="entry in visibleWorkspaceEntries"
                :key="`${entry.path}:${workspaceTreeRevision}`"
                :root-path="workspacePath"
                :entry="entry"
                :active-path="currentFilePath() ?? undefined"
                :selected-path="selectedWorkspacePath"
                :filter="workspaceTreeFilter"
                @open="openFilePath"
                @select="selectedWorkspacePath = $event"
                @context-menu="openWorkspaceContextMenu"
              />
            </ul>
            <p v-if="workspaceSearchSkipped" class="workspace-search-limit">已跳过无法读取或超过 2 MB 的文件</p>
            <p v-if="workspaceSearchLimited" class="workspace-search-limit">已达到 10,000 项扫描上限</p>
          </div>
        </div>
      </aside>

      <div
        class="resize-handle toc-resize-handle"
        data-testid="toc-resizer"
        role="separator"
        @pointerdown="startResize('toc', $event)"
      />

      <section class="editor-panel" :class="{ 'search-visible': editorSearchVisible && !isPreviewSearchMode }">
        <div class="format-toolbar" :aria-label="`${currentDocumentLabel} 快捷工具栏`">
          <div class="format-actions">
            <select
              v-if="isMarkdownDocument"
              data-testid="heading-select"
              class="heading-select"
              :value="currentLineHeadingLevel"
              :title="`标题级别 (${shortcutModifier}+${altModifier}+0~4)`"
              @change="onHeadingSelectChange"
            >
              <option value="0">正文</option>
              <option value="1">H1</option>
              <option value="2">H2</option>
              <option value="3">H3</option>
              <option value="4">H4</option>
            </select>
            <button v-if="isMarkdownDocument" data-testid="format-bold" class="icon-button" type="button" :aria-label="`粗体 (${shortcutModifier}+${altModifier}+B)`" :title="`粗体 (${shortcutModifier}+${altModifier}+B)`" @click="formatBold">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.bold" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="format-italic" class="icon-button" type="button" :aria-label="`斜体 (${shortcutModifier}+${altModifier}+I)`" :title="`斜体 (${shortcutModifier}+${altModifier}+I)`" @click="formatItalic">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.italic" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="format-quote" class="icon-button" type="button" :aria-label="`引用 (${shortcutModifier}+${altModifier}+Q)`" :title="`引用 (${shortcutModifier}+${altModifier}+Q)`" @click="formatQuote">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.quote" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="format-code" class="icon-button" type="button" :aria-label="`包裹代码 (${shortcutModifier}+${altModifier}+Shift+C)`" :title="`包裹代码 (${shortcutModifier}+${altModifier}+Shift+C)`" @click="formatCodeBlock">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.code" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="format-ordered-list" class="icon-button" type="button" :aria-label="`有序列表 (${shortcutModifier}+${altModifier}+O)`" :title="`有序列表 (${shortcutModifier}+${altModifier}+O)`" @click="formatOrderedList">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.listOrdered" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="format-unordered-list" class="icon-button" type="button" :aria-label="`无序列表 (${shortcutModifier}+${altModifier}+U)`" :title="`无序列表 (${shortcutModifier}+${altModifier}+U)`" @click="formatUnorderedList">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.listUnordered" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="insert-table" class="icon-button" type="button" aria-label="插入表格" :title="`插入表格 (${shortcutModifier}+K)`" @click="insertTable">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.columns" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="insert-link" class="icon-button" type="button" aria-label="插入链接" :title="`插入链接 (${shortcutModifier}+K)`" @click="insertLink">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.link" /></svg>
            </button>
            <button v-if="isMarkdownDocument" data-testid="insert-code" class="icon-button" type="button" :aria-label="`插入代码块 (${shortcutModifier}+${altModifier}+C)`" :title="`插入代码块 (${shortcutModifier}+${altModifier}+C)`" @click="insertCodeBlock">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.code" /></svg>
            </button>
            <button v-if="isJsonDocument" data-testid="format-json" class="icon-button" type="button" aria-label="格式化 JSON" title="格式化 JSON（2 空格缩进）" @click="transformJsonSource(false)">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.code" /></svg>
            </button>
            <button v-if="isJsonDocument" data-testid="compact-json" class="icon-button" type="button" aria-label="JSON 转单行" title="JSON 转换为单行" @click="transformJsonSource(true)">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.columns" /></svg>
            </button>
            <button
              data-testid="add-bookmark"
              class="icon-button"
              type="button"
              :aria-label="currentLineHasBookmark ? '取消当前行书签' : '添加书签'"
              :class="{ active: currentLineHasBookmark }"
              :disabled="!activeTab"
              :title="addBookmarkShortcutHint"
              @click="toggleBookmarkAtCursor"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.bookmark" /></svg>
            </button>
            <button
              data-testid="toggle-auto-suggestions"
              class="icon-button"
              type="button"
              :class="{ active: session.editorPreferences.autoSuggestionsEnabled }"
              :aria-label="session.editorPreferences.autoSuggestionsEnabled ? '关闭编辑器自动提示' : '开启编辑器自动提示'"
              :title="session.editorPreferences.autoSuggestionsEnabled ? '关闭编辑器自动提示' : '开启编辑器自动提示'"
              @click="setAutoSuggestionsEnabled(!session.editorPreferences.autoSuggestionsEnabled)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.lightbulb" /></svg>
            </button>
            <button
              data-testid="toggle-vim-mode"
              class="icon-button"
              type="button"
              :class="{ active: session.editorPreferences.vimEnabled }"
              :aria-label="session.editorPreferences.vimEnabled ? '关闭 Vim' : '开启 Vim'"
              :title="session.editorPreferences.vimEnabled ? '关闭 Vim 模式' : '开启 Vim 模式'"
              @click="toggleVimMode"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.keyboard" /></svg>
            </button>
            <button
              data-testid="open-editor-config"
              class="icon-button"
              type="button"
              aria-label="编辑器配置"
              title="配置 Monaco 与 Vim"
              @click="openEditorConfigDialog"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.settings" /></svg>
            </button>
            <div class="image-upload-mode" role="group" aria-label="富文本粘贴转换">
              <button
                data-testid="rich-paste-off"
                class="icon-button"
                type="button"
                :class="{ active: !session.editorPreferences.richTextPasteEnabled }"
                aria-label="纯文本粘贴"
                title="关闭富文本转 Markdown，按原样粘贴纯文本"
                @click="setRichTextPasteEnabled(false)"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.fileText" /></svg>
              </button>
              <button
                data-testid="rich-paste-on"
                class="icon-button"
                type="button"
                :class="{ active: session.editorPreferences.richTextPasteEnabled }"
                aria-label="富文本转 Markdown"
                title="开启富文本转 Markdown；代码块复制内容会尽量保持纯文本"
                @click="setRichTextPasteEnabled(true)"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.markdown" /></svg>
              </button>
            </div>
            <button data-testid="import-image" class="icon-button" type="button" :disabled="!currentFilePath()" aria-label="导入图片" title="选择图片并复制到资源目录" @click="importImageAsset">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.image" /></svg>
            </button>
            <div class="image-upload-mode" role="group" aria-label="图片上传方式">
              <button
                data-testid="image-upload-local"
                class="icon-button"
                type="button"
                :class="{ active: imageUploadMode === 'local' }"
                aria-label="使用本地图片"
                title="粘贴图片保存到 assets/images"
                @click="setImageUploadMode('local')"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.image" /></svg>
              </button>
              <button
                data-testid="image-upload-cloud"
                class="icon-button"
                type="button"
                :class="{ active: imageUploadMode === 'cloud' }"
                aria-label="使用云端图片"
                title="云端上传入口，下一步实现服务配置"
                @click="showCloudUploadPlaceholder"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.cloudUpload" /></svg>
              </button>
            </div>
            <button data-testid="cloud-image-upload" class="icon-button" type="button" aria-label="云端上传图片" title="云端上传入口，下一步实现服务配置" @click="showCloudUploadPlaceholder">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.cloudUpload" /></svg>
            </button>
            <button
              v-if="isHtmlDocument"
              data-testid="open-html-in-browser"
              class="icon-button"
              type="button"
              aria-label="在默认浏览器中打开 HTML 预览"
              title="在默认浏览器中打开 HTML 预览"
              @click="openHtmlPreviewInBrowser"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.externalLink" /></svg>
            </button>
          </div>
          <div class="encoding-tools" role="group" aria-label="文档编码">
            <select
              :value="currentEncoding"
              data-testid="encoding-select"
              :disabled="!activeTab"
              :title="`当前编码 ${currentEncodingLabel}；保存时使用该编码`"
              @change="onEncodingChange"
            >
              <option v-for="option in textEncodingOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <button
              data-testid="reopen-with-encoding"
              class="icon-button"
              type="button"
              :disabled="!currentFilePath() || hasUnsavedChanges"
              aria-label="用当前编码重新打开"
              :title="`用 ${currentEncodingLabel} 重新打开当前文件`"
              @click="reopenCurrentFileWithEncoding"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
            </button>
          </div>
          <div class="asset-tools">
            <select
              v-model="selectedAssetPath"
              data-testid="asset-list"
              :disabled="imageAssets.length === 0"
              title="当前文档图片资源"
            >
              <option value="">图片资源</option>
              <option v-for="asset in imageAssets" :key="asset.relativePath" :value="asset.relativePath">
                {{ asset.name }}
              </option>
            </select>
            <button data-testid="refresh-assets" class="icon-button" type="button" :disabled="!currentFilePath()" aria-label="刷新图片资源" title="刷新图片资源" @click="refreshImageAssets()">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
            </button>
            <button data-testid="insert-asset" class="icon-button" type="button" :disabled="!selectedAssetPath" aria-label="插入选中图片" title="插入选中图片" @click="insertSelectedAsset">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.upload" /></svg>
            </button>
            <button data-testid="delete-asset" class="icon-button" type="button" :disabled="!selectedAssetPath" aria-label="删除选中图片资源" title="删除选中图片资源" @click="deleteSelectedAsset">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.trash" /></svg>
            </button>
          </div>
        </div>
        <div v-if="editorSearchVisible && !isPreviewSearchMode" class="editor-tools">
          <input
            ref="editorSearchInput"
            v-model="editorSearch"
            data-testid="editor-search"
            type="search"
            placeholder="搜索源码"
            @keydown="onEditorSearchKeyDown"
          />
          <input v-model="editorReplace" data-testid="editor-replace" type="text" placeholder="替换为" />
          <button class="icon-button" type="button" aria-label="查找" title="查找" @click="findNext()">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.search" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="替换" title="替换" @click="replaceCurrent">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.replace" /></svg>
          </button>
          <button data-testid="replace-all" class="icon-button" type="button" aria-label="全部替换" title="全部替换" @click="replaceAll">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
          </button>
          <span class="editor-search-status" data-testid="editor-search-status" aria-live="polite">{{ editorSearchStatus }}</span>
        </div>
        <div
          class="source-editor-shell"
          @wheel.capture="claimScrollSync('editor')"
          @pointerdown.capture="beginScrollSyncPointer('editor')"
        >
          <MarkdownMonacoEditor
            ref="editor"
            v-model="source"
            :bookmark-line-numbers="currentFileBookmarkLines"
            :auto-suggestions-enabled="session.editorPreferences.autoSuggestionsEnabled"
            :config-text="session.editorPreferences.configText"
            :language="currentEditorLanguage"
            :search-query="editorSearchVisible && !isPreviewSearchMode ? editorSearch : ''"
            :search-match-start="editorSearchMatchStart"
            :theme="session.theme"
            :vim-enabled="session.editorPreferences.vimEnabled"
            @focus-line-change="onEditorFocusLineChange"
            @format-shortcut="onFormatShortcut"
            @monaco-paste="onEditorMonacoPaste"
            @scroll="onEditorScroll"
            @paste="onEditorPaste"
            @paste-shortcut="onEditorPasteShortcut"
            @show-search-shortcut="showEditorSearch"
            @vim-command="onVimCommand"
            @vim-status="onVimStatus"
          />
        </div>
        <div class="editor-statusbar" data-testid="editor-statusbar">
          <span>{{ editorStatusText }}</span>
        </div>
      </section>

      <div
        class="resize-handle editor-resize-handle"
        data-testid="editor-resizer"
        role="separator"
        @pointerdown="startResize('editor', $event)"
      />

      <section v-if="hasPreviewPane" class="preview-panel" data-testid="preview-panel" :aria-label="`${currentDocumentLabel} 预览`">
        <div class="preview-controls" role="group" aria-label="预览控制">
          <div v-if="isPreviewSearchMode" class="preview-search-tools">
            <input
              ref="editorSearchInput"
              v-model="editorSearch"
              data-testid="editor-search"
              type="search"
              placeholder="搜索预览"
              @keydown="onEditorSearchKeyDown"
            />
            <button class="icon-button" type="button" aria-label="查找" title="查找" @click="findNext()">
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.search" /></svg>
            </button>
            <span class="editor-search-status" data-testid="editor-search-status" aria-live="polite">{{ editorSearchStatus }}</span>
          </div>
          <nav v-if="mermaidDiagramCount > 1" class="mermaid-navigation" data-testid="mermaid-navigation" aria-label="Mermaid 图导航">
            <button
              class="icon-button mermaid-navigation__previous"
              data-testid="mermaid-previous"
              type="button"
              aria-label="上一张 Mermaid 图"
              title="上一张 Mermaid 图"
              :disabled="activeMermaidDiagramIndex === 0"
              @click="navigateToMermaidDiagram(activeMermaidDiagramIndex - 1)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronRight" /></svg>
            </button>
            <div ref="mermaidIndicators" class="mermaid-page-indicators" role="group" aria-label="选择 Mermaid 图">
              <button
                v-for="index in mermaidDiagramCount"
                :key="index"
                class="mermaid-page-dot"
                :class="{ active: activeMermaidDiagramIndex === index - 1 }"
                :data-testid="`mermaid-page-dot-${index - 1}`"
                type="button"
                :aria-label="`跳转到第 ${index} 张 Mermaid 图`"
                :aria-current="activeMermaidDiagramIndex === index - 1 ? 'page' : undefined"
                :title="`第 ${index} 张 Mermaid 图`"
                @click="navigateToMermaidDiagram(index - 1)"
              >
                <span aria-hidden="true" />
              </button>
            </div>
            <button
              class="icon-button"
              data-testid="mermaid-next"
              type="button"
              aria-label="下一张 Mermaid 图"
              title="下一张 Mermaid 图"
              :disabled="activeMermaidDiagramIndex >= mermaidDiagramCount - 1"
              @click="navigateToMermaidDiagram(activeMermaidDiagramIndex + 1)"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronRight" /></svg>
            </button>
          </nav>
          <button
            data-testid="fullscreen-preview"
            class="icon-button"
            type="button"
            :aria-label="isPreviewFullscreen ? '退出预览' : '全屏预览'"
            :title="isPreviewFullscreen ? '退出预览' : '全屏预览'"
            @click="togglePreviewFullscreen"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.expand" /></svg>
          </button>
          <button
            data-testid="preview-zoom-out"
            class="icon-button"
            type="button"
            :disabled="previewZoom <= previewZoomMin"
            aria-label="缩小预览"
            :title="`缩小预览 (${shortcutModifier}+-)，当前 ${previewZoomPercent}%`"
            @click="zoomPreview(-previewZoomStep)"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.minus" /></svg>
          </button>
          <button
            v-if="isPreviewZoomResettable"
            data-testid="preview-zoom-reset"
            class="icon-button"
            type="button"
            aria-label="还原预览缩放"
            :title="`还原预览缩放 (${shortcutModifier}+0)，当前 ${previewZoomPercent}%`"
            @click="resetPreviewZoom"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
          </button>
          <button
            data-testid="preview-zoom-in"
            class="icon-button"
            type="button"
            :disabled="previewZoom >= previewZoomMax"
            aria-label="放大预览"
            :title="`放大预览 (${shortcutModifier}++)，当前 ${previewZoomPercent}%`"
            @click="zoomPreview(previewZoomStep)"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.plus" /></svg>
          </button>
        </div>
        <iframe
          v-if="isHtmlDocument"
          class="preview html-preview-frame"
          data-testid="html-preview-frame"
          :src="htmlPreviewSrc"
          title="HTML 预览"
          scrolling="auto"
          sandbox="allow-downloads allow-forms allow-modals allow-popups allow-same-origin allow-scripts"
        />
        <article
          v-else
          ref="preview"
          class="preview"
          data-testid="preview"
          :style="previewZoomStyle"
          @scroll="onPreviewScroll"
          @wheel.capture="claimScrollSync('preview')"
          @wheel="onPreviewWheel"
          @click="onPreviewClick"
          @pointerdown.capture="beginScrollSyncPointer('preview')"
          @pointerdown="onPreviewPointerDown"
          @pointermove="onPreviewPointerMove"
          v-html="previewHtml"
        />
      </section>
    </section>

    <button
      v-if="scrollBackToTopVisible"
      class="scroll-top-button"
      data-testid="scroll-to-top"
      type="button"
      aria-label="回到顶部"
      title="回到顶部"
      @click="scrollActiveDocumentToTop"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.chevronUp" /></svg>
    </button>

    <div
      v-if="bookmarkManagerOpen"
      class="bookmark-modal"
      data-testid="bookmark-modal"
      role="dialog"
      aria-modal="true"
      aria-label="书签管理"
      @click.self="closeBookmarkManager"
      @keydown.capture="onBookmarkManagerKeyDown"
    >
      <section class="bookmark-dialog">
        <div class="bookmark-dialog-bar">
          <strong>{{ bookmarkManagerTitle }}</strong>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" @click="closeBookmarkManager">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
        </div>
        <div class="bookmark-tools">
          <input
            ref="bookmarkSearchInput"
            v-model="bookmarkSearch"
            data-testid="bookmark-search"
            type="search"
            placeholder="搜索文件、路径或正文片段"
          />
          <div class="bookmark-view-switch" role="group" aria-label="书签范围">
            <button
              data-testid="bookmark-view-all"
              class="icon-button"
              type="button"
              :class="{ active: session.bookmarkViewMode === 'all' }"
              aria-label="所有文件的全部书签"
              title="所有文件"
              @click="setBookmarkViewMode('all')"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.listUnordered" /></svg>
            </button>
            <button
              data-testid="bookmark-view-current"
              class="icon-button"
              type="button"
              :class="{ active: session.bookmarkViewMode === 'current' }"
              aria-label="当前文件的书签"
              title="当前文件"
              @click="setBookmarkViewMode('current')"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.fileText" /></svg>
            </button>
          </div>
        </div>
        <div ref="bookmarkList" class="bookmark-list" role="listbox" aria-label="书签列表" tabindex="0">
          <div
            v-for="bookmark in visibleBookmarks"
            :key="bookmark.id"
            class="bookmark-row"
            role="option"
            tabindex="-1"
            :data-bookmark-id="bookmark.id"
            :aria-selected="bookmark.id === selectedBookmarkId"
            :class="{ active: bookmark.id === selectedBookmarkId }"
            :title="formatBookmarkPath(bookmark)"
            :data-testid="`bookmark-${bookmark.fileName}-${bookmark.lineNumber}-${bookmark.column}`"
            @click="selectedBookmarkId = bookmark.id"
            @dblclick="activateBookmark(bookmark)"
          >
            <span class="bookmark-main">
              <strong>{{ bookmark.fileName }}</strong>
              <span>{{ bookmark.excerpt || '空行' }}</span>
            </span>
            <span class="bookmark-meta">
              <span class="bookmark-position">
                <span>行 {{ bookmark.lineNumber }}</span>
                <span>列 {{ bookmark.column }}</span>
              </span>
              <button
                class="bookmark-delete"
                type="button"
                :aria-label="`删除 ${bookmark.fileName} ${bookmark.lineNumber}:${bookmark.column}`"
                title="删除书签"
                @click="deleteBookmark(bookmark.id, $event)"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.trash" /></svg>
              </button>
            </span>
          </div>
          <p v-if="visibleBookmarks.length === 0" class="bookmark-empty" data-testid="bookmark-empty">
            没有匹配的书签
          </p>
        </div>
        <div class="bookmark-dialog-actions">
          <span>↑/↓ 选择 · Ctrl+↑/↓ 翻页 · Enter 跳转 · Delete 删除</span>
          <button type="button" class="primary-button" data-testid="bookmark-jump" :disabled="!selectedBookmark" @click="activateBookmark()">
            跳转
          </button>
        </div>
      </section>
    </div>

    <div
      v-if="closeConfirmationVisible"
      class="close-confirm-modal"
      data-testid="close-confirm-modal"
      role="dialog"
      aria-modal="true"
      aria-label="关闭前处理未保存文件"
    >
      <div class="close-confirm-dialog">
        <div class="close-confirm-dialog-bar">
          <strong>有未保存的修改</strong>
        </div>
        <div class="close-confirm-body">
          <p>{{ closeConfirmationLeadText }}</p>
          <p>{{ closeConfirmationHelpText }}</p>
        </div>
        <div class="close-confirm-actions">
          <button type="button" class="secondary-button" data-testid="close-cancel" :disabled="closeConfirmationBusy" @click="cancelCloseConfirmation">
            取消
          </button>
          <button type="button" class="secondary-button" data-testid="close-discard-all" :disabled="closeConfirmationBusy" @click="discardAllAndClose">
            {{ closeConfirmationDiscardLabel }}
          </button>
          <button type="button" class="primary-button" data-testid="close-save-all" :disabled="closeConfirmationBusy" @click="saveAllAndClose">
            {{ closeConfirmationSaveLabel }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="cloudUploadDialog"
      class="cloud-upload-modal"
      data-testid="cloud-upload-modal"
      role="dialog"
      aria-modal="true"
      aria-label="云端上传图片"
      @click.self="closeCloudUploadDialog"
    >
      <form class="cloud-upload-dialog" @submit.prevent="confirmCloudImageUpload">
        <div class="cloud-upload-dialog-bar">
          <strong>云端上传图片</strong>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" :disabled="cloudUploadDialog.isUploading" @click="closeCloudUploadDialog">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
        </div>
        <div class="cloud-upload-fields">
          <label>
            <span>appId</span>
            <input v-model="cloudUploadDialog.appId" data-testid="cloud-upload-app-id" type="text" required autocomplete="off" />
          </label>
          <label>
            <span>subDir</span>
            <input v-model="cloudUploadDialog.subDir" data-testid="cloud-upload-sub-dir" type="text" autocomplete="off" />
          </label>
          <label>
            <span>链接名称</span>
            <input v-model="cloudUploadDialog.linkName" data-testid="cloud-upload-link-name" type="text" autocomplete="off" :placeholder="cloudUploadDialog.file.name" />
          </label>
          <p class="cloud-upload-file" :title="cloudUploadDialog.file.absolutePath">{{ cloudUploadDialog.file.absolutePath }}</p>
          <p v-if="cloudUploadDialog.error" class="cloud-upload-error" data-testid="cloud-upload-error">{{ cloudUploadDialog.error }}</p>
        </div>
        <div class="cloud-upload-actions">
          <button type="button" class="secondary-button" :disabled="cloudUploadDialog.isUploading" @click="closeCloudUploadDialog">取消</button>
          <button type="submit" class="primary-button" data-testid="cloud-upload-confirm" :disabled="cloudUploadDialog.isUploading">
            {{ cloudUploadDialog.isUploading ? '上传中...' : '确认上传' }}
          </button>
        </div>
      </form>
    </div>

    <div
      v-if="editorConfigDialogOpen"
      class="editor-config-modal"
      data-testid="editor-config-modal"
      role="dialog"
      aria-modal="true"
      aria-label="编辑器配置"
      @click.self="closeEditorConfigDialog"
    >
      <form class="editor-config-dialog" @submit.prevent="saveEditorConfig">
        <div class="editor-config-dialog-bar">
          <strong>Monaco / Vim 配置</strong>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" @click="closeEditorConfigDialog">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
        </div>
        <textarea
          v-model="editorConfigDraft"
          data-testid="editor-config-text"
          spellcheck="false"
          aria-label="编辑器配置 JSON"
        />
        <p v-if="editorConfigError" class="editor-config-error" data-testid="editor-config-error">{{ editorConfigError }}</p>
        <div class="editor-config-actions">
          <button type="button" class="secondary-button" @click="closeEditorConfigDialog">取消</button>
          <button type="button" class="primary-button" data-testid="editor-config-save" @click="saveEditorConfig">保存配置</button>
        </div>
      </form>
    </div>

    <div
      v-if="activeMermaidDiagram"
      class="mermaid-modal"
      data-testid="mermaid-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="activeMermaidDiagram.title"
      @click.self="closeMermaidModalFromBackdrop"
      @wheel="onMermaidModalWheel"
      @pointerdown="onMermaidModalPointerDown"
      @pointermove="onMermaidModalPointerMove"
      @pointerup="onMermaidModalPointerUp"
      @pointercancel="onMermaidModalPointerUp"
    >
      <div class="mermaid-modal-bar">
        <strong>{{ activeMermaidDiagram.title }}</strong>
        <div class="mermaid-modal-actions">
          <button data-testid="mermaid-modal-zoom-out" class="icon-button" type="button" aria-label="缩小" title="缩小" @click="zoomActiveMermaid(-0.2)">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.minus" /></svg>
          </button>
          <button data-testid="mermaid-modal-reset" class="icon-button" type="button" aria-label="还原比例" title="还原比例" @click="resetActiveMermaidView">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
          </button>
          <button data-testid="mermaid-modal-zoom-in" class="icon-button" type="button" aria-label="放大" title="放大" @click="zoomActiveMermaid(0.2)">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.plus" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="导出 SVG" title="导出 SVG" @click="exportMermaid(activeMermaidDiagram.container, 'svg')">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.download" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="导出 PNG" title="导出 PNG" @click="exportMermaid(activeMermaidDiagram.container, 'png')">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.image" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="导出 WebP" title="导出 WebP" @click="exportMermaid(activeMermaidDiagram.container, 'webp')">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.image" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" @click="activeMermaidDiagram = null">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
        </div>
      </div>
      <div class="mermaid-modal-body">
        <div
          class="mermaid-modal-canvas"
          data-testid="mermaid-modal-canvas"
          :style="activeMermaidStyle"
          v-html="activeMermaidDiagram.html"
        />
      </div>
    </div>

    <div
      v-if="activeImagePreview"
      class="image-modal"
      :class="{ 'image-modal--dragging': activeImagePreview.dragPointerId !== null }"
      data-testid="image-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="activeImagePreview.title"
      @click.self="closeImageModalFromBackdrop"
      @wheel="onImageModalWheel"
      @pointerdown="onImageModalPointerDown"
      @pointermove="onImageModalPointerMove"
      @pointerup="onImageModalPointerUp"
      @pointercancel="onImageModalPointerUp"
    >
      <div class="image-modal-bar">
        <strong>{{ activeImagePreview.title }}</strong>
        <div class="image-modal-actions">
          <button data-testid="image-modal-zoom-out" class="icon-button" type="button" aria-label="缩小" title="缩小" @click="zoomActiveImage(-0.2)">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.minus" /></svg>
          </button>
          <button data-testid="image-modal-reset" class="icon-button" type="button" aria-label="还原比例" title="还原比例" @click="resetActiveImageView">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.refresh" /></svg>
          </button>
          <button data-testid="image-modal-zoom-in" class="icon-button" type="button" aria-label="放大" title="放大" @click="zoomActiveImage(0.2)">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.plus" /></svg>
          </button>
          <button data-testid="image-modal-download" class="icon-button" type="button" aria-label="下载图片" title="下载图片" @click="downloadActiveImage">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.download" /></svg>
          </button>
          <button class="icon-button" type="button" aria-label="关闭" title="关闭" @click="activeImagePreview = null">
            <svg aria-hidden="true" viewBox="0 0 24 24"><path :d="icons.x" /></svg>
          </button>
        </div>
      </div>
      <div class="image-modal-body">
        <img
          class="image-modal-canvas"
          data-testid="image-modal-canvas"
          :alt="activeImagePreview.title"
          :src="activeImagePreview.src"
          :style="activeImageStyle"
          draggable="false"
          @dragstart.prevent
        />
      </div>
    </div>
  </main>
</template>
