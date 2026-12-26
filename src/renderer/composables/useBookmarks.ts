import { computed, nextTick, ref, watch, type Ref } from 'vue';
import {
  bookmarkFileKey,
  bookmarkTargetKey,
  normalizeBookmarks,
  type BookmarkViewMode,
  type MarkdownBookmark,
  type MarkdownSession,
} from '@/renderer/lib/session';
import { toggleEditorView, type ViewState } from '@/renderer/lib/view-mode';

export interface BookmarkListItem extends MarkdownBookmark {
  searchableText: string;
}

interface BookmarkTab {
  id: string;
  file: {
    path: string | null;
    name: string;
  };
}

interface BookmarkFile {
  path: string | null;
}

interface BookmarkEditor {
  focus(): void;
  getCursorPosition(): { column: number; lineNumber: number } | null;
  setCursorPosition(position: { column: number; lineNumber: number }): void;
}

export interface UseBookmarksOptions {
  getSession: () => Pick<MarkdownSession, 'bookmarkViewMode' | 'bookmarks'>;
  getActiveTabId: () => string | null;
  getActiveTab: () => BookmarkTab | null;
  getCurrentFile: () => BookmarkFile | null;
  getSource: () => string;
  getEditor: () => BookmarkEditor | null;
  getOpenTabs: () => BookmarkTab[];
  getActiveEditorLine: () => number;
  setIsActiveEditorLine: (line: number) => void;
  getIsEditorVisible: () => boolean;
  getActiveViewState: () => ViewState;
  setStatus: (status: string) => void;
  persistSession: (patch: Partial<MarkdownSession>) => void;
  persistViewState: (state: ViewState) => void;
  activateTab: (tabId: string) => void;
  openFilePath: (filePath: string) => Promise<void>;
  syncPreviewToLine: (line: number) => void;
  updateActiveHeadingFromSourceLine: (line: number) => void;
  escapeCssIdentifier: (value: string) => string;
}

export function useBookmarks(options: UseBookmarksOptions) {
  const bookmarkManagerOpen = ref(false);
  const bookmarkSearch = ref('');
  const bookmarkList = ref<HTMLElement | null>(null);
  const bookmarkSearchInput = ref<HTMLInputElement | null>(null);
  const selectedBookmarkId = ref<string | null>(null);

  function currentBookmarkFileKey(): string {
    return bookmarkFileKey({
      filePath: options.getCurrentFile()?.path ?? null,
      tabId: options.getActiveTabId() ?? '',
    });
  }

  function bookmarkExcerpt(lineNumber: number): string {
    return options.getSource().split('\n')[lineNumber - 1]?.trim().slice(0, 160) ?? '';
  }

  function formatBookmarkPath(bookmark: MarkdownBookmark): string {
    return bookmark.filePath ?? '未保存标签页';
  }

  const normalizedBookmarks = computed(() => normalizeBookmarks(options.getSession().bookmarks));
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
    currentFileBookmarks.value.filter((bookmark) => bookmark.lineNumber === options.getActiveEditorLine()).length
  ));
  const currentLineHasBookmark = computed(() => currentLineBookmarkCount.value > 0);
  const bookmarkManagerTitle = computed(() => {
    const viewMode = options.getSession().bookmarkViewMode;
    const scopeCount = viewMode === 'current' ? currentFileBookmarkCount.value : bookmarkTotalCount.value;
    const scopeLabel = viewMode === 'current' ? '当前文件' : '所有文件';
    return `书签 · ${scopeLabel} ${scopeCount}`;
  });
  const visibleBookmarks = computed<BookmarkListItem[]>(() => {
    const query = bookmarkSearch.value.trim().toLocaleLowerCase();
    const currentKey = currentBookmarkFileKey();
    const viewMode = options.getSession().bookmarkViewMode;
    const bookmarks = normalizedBookmarks.value
      .filter((bookmark) => viewMode === 'all' || bookmarkFileKey(bookmark) === currentKey)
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

  function selectFirstVisibleBookmark(): void {
    selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
  }

  function revealSelectedBookmark(): void {
    const bookmarkId = selectedBookmarkId.value;
    if (!bookmarkId) {
      return;
    }
    void nextTick(() => {
      const row = bookmarkList.value?.querySelector<HTMLElement>(
        `[data-bookmark-id="${options.escapeCssIdentifier(bookmarkId)}"]`,
      );
      row?.scrollIntoView({ block: 'nearest' });
    });
  }

  watch(visibleBookmarks, (bookmarks) => {
    if (bookmarks.some((bookmark) => bookmark.id === selectedBookmarkId.value)) {
      revealSelectedBookmark();
      return;
    }
    selectedBookmarkId.value = bookmarks[0]?.id ?? null;
    revealSelectedBookmark();
  });

  function setBookmarkViewMode(viewMode: BookmarkViewMode): void {
    options.persistSession({ bookmarkViewMode: viewMode });
    selectFirstVisibleBookmark();
  }

  function toggleBookmarkAtCursor(): void {
    const tab = options.getActiveTab();
    const position = options.getEditor()?.getCursorPosition();
    if (!tab || !position) {
      options.setStatus('没有可切换书签的编辑位置');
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
      options.persistSession({ bookmarks: nextBookmarks });
      options.setIsActiveEditorLine(position.lineNumber);
      if (selectedBookmarkId.value && removedIds.has(selectedBookmarkId.value)) {
        selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
      }
      options.setStatus(`已取消当前行 ${bookmarksOnLine.length} 个书签 · 当前文件 ${nextCurrentFileBookmarkCount} 个`);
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
    options.persistSession({ bookmarks: nextBookmarks });
    options.setIsActiveEditorLine(candidate.lineNumber);
    selectedBookmarkId.value = candidate.id;
    options.setStatus(`已添加书签 ${candidate.fileName}:${candidate.lineNumber}:${candidate.column} · 当前文件 ${nextCurrentFileBookmarkCount} 个`);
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
    void nextTick(() => options.getEditor()?.focus());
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

  function deleteBookmark(bookmarkId: string, event?: Event): void {
    event?.stopPropagation();
    const removed = normalizedBookmarks.value.find((bookmark) => bookmark.id === bookmarkId);
    if (!removed) {
      return;
    }

    options.persistSession({ bookmarks: normalizedBookmarks.value.filter((bookmark) => bookmark.id !== bookmarkId) });
    if (selectedBookmarkId.value === bookmarkId) {
      selectedBookmarkId.value = visibleBookmarks.value[0]?.id ?? null;
    }
    options.setStatus(`已删除书签 ${removed.fileName}:${removed.lineNumber}:${removed.column}`);
  }

  async function activateBookmark(bookmark: MarkdownBookmark | null = selectedBookmark.value): Promise<void> {
    if (!bookmark) {
      options.setStatus('没有可跳转的书签');
      return;
    }

    const openTabs = options.getOpenTabs();
    const openedTab = openTabs.find((tab) => tab.id === bookmark.tabId)
      ?? openTabs.find((tab) => bookmark.filePath !== null && tab.file.path === bookmark.filePath);
    if (openedTab) {
      options.activateTab(openedTab.id);
    } else if (bookmark.filePath) {
      await options.openFilePath(bookmark.filePath);
    } else {
      options.setStatus(`无法跳转到未打开的书签 ${bookmark.fileName}`);
      return;
    }

    await nextTick();
    if (!options.getIsEditorVisible()) {
      options.persistViewState(toggleEditorView(options.getActiveViewState()));
      await nextTick();
    }
    options.getEditor()?.setCursorPosition(bookmark);
    options.syncPreviewToLine(bookmark.lineNumber);
    options.updateActiveHeadingFromSourceLine(bookmark.lineNumber);
    options.setStatus(`已跳转到书签 ${bookmark.fileName}:${bookmark.lineNumber}:${bookmark.column}`);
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

  return {
    bookmarkManagerOpen,
    bookmarkSearch,
    bookmarkList,
    bookmarkSearchInput,
    selectedBookmarkId,
    bookmarkTotalCount,
    currentFileBookmarkLines,
    currentLineBookmarkCount,
    currentLineHasBookmark,
    bookmarkManagerTitle,
    visibleBookmarks,
    selectedBookmark,
    formatBookmarkPath,
    setBookmarkViewMode,
    toggleBookmarkAtCursor,
    openBookmarkManager,
    closeBookmarkManager,
    moveBookmarkSelection,
    revealSelectedBookmark,
    deleteBookmark,
    activateBookmark,
    onBookmarkManagerKeyDown,
  };
}
