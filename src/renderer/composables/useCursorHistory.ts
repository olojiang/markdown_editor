import { nextTick, ref } from 'vue';

interface CursorPosition {
  column: number;
  lineNumber: number;
}

export interface CursorHistoryEntry extends CursorPosition {
  fileName: string;
  filePath: string | null;
  tabId: string;
}

interface CursorHistoryTab {
  id: string;
  file: {
    path: string | null;
    name: string;
  };
}

interface CursorHistoryEditor {
  getCursorPosition(): CursorPosition | null;
  setCursorPosition(position: CursorPosition): void;
}

export interface UseCursorHistoryOptions {
  getActiveTab: () => CursorHistoryTab | null;
  getActiveTabId: () => string | null;
  getCurrentFilePath: () => string | null | undefined;
  getEditor: () => CursorHistoryEditor | null;
  getOpenTabs: () => CursorHistoryTab[];
  setStatus: (status: string) => void;
  activateTab: (tabId: string) => void;
  openFilePath: (filePath: string) => Promise<void>;
  syncPreviewToLine: (line: number) => void;
  updateActiveHeadingFromSourceLine: (line: number) => void;
}

const cursorHistoryMax = 200;

export function useCursorHistory(options: UseCursorHistoryOptions) {
  const cursorHistory = ref<CursorHistoryEntry[]>([]);
  let cursorHistoryIndex = -1;
  let isNavigatingCursorHistory = false;

  function currentCursorHistoryEntry(): CursorHistoryEntry | null {
    const tab = options.getActiveTab();
    const position = options.getEditor()?.getCursorPosition();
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
    return options.getActiveTabId() === entry.tabId
      || Boolean(entry.filePath && options.getCurrentFilePath() === entry.filePath);
  }

  async function activateCursorHistoryTarget(entry: CursorHistoryEntry): Promise<boolean> {
    const openTabs = options.getOpenTabs();
    const openedTab = openTabs.find((tab) => tab.id === entry.tabId)
      ?? openTabs.find((tab) => entry.filePath !== null && tab.file.path === entry.filePath);
    if (openedTab) {
      if (!activeTabMatchesCursorHistory(entry)) {
        options.activateTab(openedTab.id);
        await nextTick();
      }
      return true;
    }

    if (!entry.filePath) {
      return false;
    }

    await options.openFilePath(entry.filePath);
    await nextTick();
    return options.getCurrentFilePath() === entry.filePath;
  }

  async function jumpToCursorHistory(direction: -1 | 1): Promise<void> {
    rememberCursorPosition();
    const targetIndex = cursorHistoryIndex + direction;
    const target = cursorHistory.value[targetIndex];
    if (!target) {
      options.setStatus(direction < 0 ? '没有更早的光标历史' : '没有更新的光标历史');
      return;
    }

    isNavigatingCursorHistory = true;
    try {
      if (!await activateCursorHistoryTarget(target)) {
        options.setStatus(`无法跳转到 ${target.fileName}`);
        return;
      }

      cursorHistoryIndex = targetIndex;
      await nextTick();
      options.getEditor()?.setCursorPosition(target);
      options.syncPreviewToLine(target.lineNumber);
      options.updateActiveHeadingFromSourceLine(target.lineNumber);
      options.setStatus(`已跳转到 ${target.fileName}:${target.lineNumber}:${target.column}`);
    } finally {
      await nextTick();
      isNavigatingCursorHistory = false;
    }
  }

  return {
    rememberCursorPosition,
    jumpToCursorHistory,
  };
}
