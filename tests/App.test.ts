import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import App from '@/renderer/App.vue';
import MarkdownMonacoEditor from '@/renderer/components/MarkdownMonacoEditor.vue';

const openFile = {
  path: '/docs/readme.md',
  name: 'readme.md',
  content: '# Title\n\n## Alpha\n\nhello alpha\n\n## Beta\n\nhello beta\n\n```mermaid\ngraph TD\nA-->B\n```',
  size: 1536,
  modifiedAt: new Date('2026-06-08T04:34:00.000Z').getTime(),
};
const recentFile = {
  path: '/docs/recent.md',
  name: 'recent.md',
  content: '# Recent',
};
const secondFile = {
  path: '/docs/second.md',
  name: 'second.md',
  content: '# Second',
};
const imageAsset = {
  name: 'diagram.png',
  relativePath: 'assets/images/diagram.png',
  absolutePath: '/docs/assets/images/diagram.png',
  size: 128,
};

function expectedShortcut(key: string): string {
  const modifier = navigator.platform.toLowerCase().includes('mac') ? 'Cmd' : 'Ctrl';
  return `${modifier}+${key}`;
}

function setScrollMetrics(element: Element, scrollHeight: number, clientHeight: number): void {
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight });
}

function setElementTop(element: Element, top: number): void {
  const rect = {
    bottom: top,
    height: 0,
    left: 0,
    right: 0,
    top,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
  Object.defineProperty(element, 'offsetTop', { configurable: true, value: top });
  element.getBoundingClientRect = vi.fn(() => rect);
  element.getClientRects = vi.fn(() => [rect] as unknown as DOMRectList);
}

function setPreviewSourceLineGeometry(preview: HTMLElement, containerTop: number, lineTops: Record<number, number>): void {
  setElementTop(preview, containerTop);
  preview.querySelectorAll<HTMLElement>('[data-source-line]').forEach((node) => {
    const line = Number(node.dataset.sourceLine);
    const relativeTop = lineTops[line];
    if (relativeTop === undefined) {
      return;
    }

    setElementTop(node, containerTop + relativeTop - preview.scrollTop);
  });
}

function attachRenderedMermaidSvg(wrapper: ReturnType<typeof mount>): void {
  const container = wrapper.find<HTMLElement>('.mermaid-panzoom').element;
  if (container.querySelector('svg')) {
    return;
  }

  container.querySelector('.mermaid')?.remove();
  container.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 100 80" width="100" height="80"><text>Flow</text></svg>');
}

function offsetForLineColumn(value: string, lineNumber: number, column: number): number {
  const lines = value.split('\n');
  const lineIndex = Math.min(Math.max(1, lineNumber), lines.length) - 1;
  const prefix = lines.slice(0, lineIndex).join('\n');
  return (lineIndex === 0 ? 0 : prefix.length + 1) + Math.min(Math.max(1, column), lines[lineIndex].length + 1) - 1;
}

async function openRecentFileFromMenu(wrapper: ReturnType<typeof mount>, label: string): Promise<void> {
  await wrapper.find('[data-testid="recent-files"]').trigger('click');
  await nextTick();
  const row = wrapper.findAll('.recent-file-row').find((item) => item.text().includes(label));
  expect(row).toBeTruthy();
  await row!.find('.recent-file-open').trigger('click');
  await vi.dynamicImportSettled();
}

async function enableRichPasteConversion(wrapper: ReturnType<typeof mount>): Promise<void> {
  await wrapper.find('[data-testid="rich-paste-on"]').trigger('click');
  await nextTick();
}

const mountedAppWrappers: ReturnType<typeof mount>[] = [];

function mountApp(...args: Parameters<typeof mount>): ReturnType<typeof mount> {
  const wrapper = mount(...args);
  mountedAppWrappers.push(wrapper);
  return wrapper;
}

afterEach(() => {
  while (mountedAppWrappers.length > 0) {
    try {
      mountedAppWrappers.pop()?.unmount();
    } catch {
      // Some tests unmount explicitly before remounting.
    }
  }
});

describe('App', () => {
  beforeEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    window.markdownBridge = {
      openMarkdownFile: vi.fn().mockResolvedValue(openFile),
      chooseDirectory: vi.fn().mockResolvedValue('/workspace'),
      listDirectory: vi.fn().mockImplementation(async (_rootPath: string, directoryPath: string) => directoryPath === '/workspace/docs'
        ? [{ name: 'guide.md', path: '/workspace/docs/guide.md', isDirectory: false, size: 100, modifiedAt: 20 }]
        : [
            { name: 'docs', path: '/workspace/docs', isDirectory: true, size: null, modifiedAt: 30 },
            { name: 'readme.md', path: '/workspace/readme.md', isDirectory: false, size: 500, modifiedAt: 10 },
          ]),
      takeLaunchMarkdownFile: vi.fn().mockResolvedValue(null),
      notifyReadyForExternalOpen: vi.fn().mockResolvedValue(undefined),
      onExternalMarkdownFile: vi.fn().mockReturnValue(() => {}),
      onMarkdownFileChanged: vi.fn().mockReturnValue(() => {}),
      onCloseRequest: vi.fn().mockReturnValue(() => {}),
      onAppMenuCommand: vi.fn().mockReturnValue(() => {}),
      readLastMarkdownFile: vi.fn().mockResolvedValue(openFile),
      readMarkdownFile: vi.fn().mockImplementation(async (path: string) => ({
        ...(path === recentFile.path ? recentFile : path === secondFile.path ? secondFile : openFile),
        path,
        name: path.split('/').pop() ?? 'file.md',
      })),
      getPathForFile: vi.fn((file: File) => (file as File & { path?: string }).path ?? file.name),
      saveMarkdownFile: vi.fn().mockImplementation(async (path: string, content: string) => ({
        path,
        name: 'readme.md',
        content,
      })),
      saveMarkdownFileAs: vi.fn().mockImplementation(async (content: string, defaultName: string) => ({
        path: `/docs/${defaultName}`,
        name: defaultName,
        content,
      })),
      renameMarkdownFile: vi.fn().mockImplementation(async (filePath: string, newName: string) => ({
        path: `${filePath.slice(0, filePath.lastIndexOf('/') + 1)}${newName}`,
        name: newName,
        content: openFile.content,
      })),
      revealInFolder: vi.fn().mockResolvedValue(undefined),
      openExternalLink: vi.fn().mockResolvedValue(true),
      htmlPreviewUrl: vi.fn().mockImplementation(async ({ filePath }: { filePath: string | null; content: string }) =>
        `http://127.0.0.1:41000/?markdown-preview-id=${encodeURIComponent(filePath ?? 'draft')}`),
      exportHtml: vi.fn().mockResolvedValue('/docs/readme.html'),
      exportPdf: vi.fn().mockResolvedValue('/docs/readme.pdf'),
      saveImageAsset: vi.fn().mockResolvedValue(imageAsset),
      downloadImageAsset: vi.fn().mockResolvedValue(imageAsset),
      saveTempImageAsset: vi.fn().mockResolvedValue({
        name: '1778054400000.webp',
        absolutePath: '/tmp/1778054400000.webp',
        size: 4,
        mimeType: 'image/webp',
      }),
      uploadCloudImage: vi.fn().mockResolvedValue({
        url: 'https://assets.pinefield.cn/apps/pinefield.assets/2026-05-06/banner.webp',
        path: 'apps/pinefield.assets/2026-05-06/banner.webp',
        uploadedName: 'banner.webp',
        localPath: '/tmp/1778054400000.webp',
      }),
      importImageAsset: vi.fn().mockResolvedValue(imageAsset),
      listImageAssets: vi.fn().mockResolvedValue([imageAsset]),
      deleteImageAsset: vi.fn().mockResolvedValue([]),
      assetUrl: vi.fn((_markdownPath: string, relativePath: string) => `markdown-asset://local/?path=${encodeURIComponent(`/docs/${relativePath}`)}`),
      getSession: vi.fn().mockResolvedValue({
        filePath: openFile.path,
        tabs: [],
        activeTabId: null,
        recentFiles: [recentFile.path],
        scrollTop: 12,
        tocWidth: 300,
        editorWidth: 640,
        viewMode: 'preview',
        editorPreferences: {
          vimEnabled: false,
          configText: '{\n  "tabSize": 2,\n  "wordWrap": "on",\n  "minimap": false\n}',
        },
        theme: 'light',
      }),
      saveSession: vi.fn().mockImplementation(async (session) => {
        structuredClone(session);
      }),
      saveSessionSync: vi.fn().mockImplementation((session) => {
        structuredClone(session);
        return true;
      }),
      quitApp: vi.fn().mockResolvedValue(undefined),
      confirmClose: vi.fn().mockResolvedValue(undefined),
      confirmCloseSync: vi.fn().mockReturnValue(true),
      readClipboard: vi.fn().mockReturnValue({ formats: [], html: '', text: '' }),
      readClipboardImage: vi.fn().mockResolvedValue(null),
      searchInFiles: vi.fn().mockResolvedValue([]),
      debugLog: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('restores the last markdown file on launch', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readLastMarkdownFile).toHaveBeenCalled();
    expect(window.markdownBridge?.notifyReadyForExternalOpen).toHaveBeenCalled();
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).toContain('theme-light');
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', openFile.content);
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('Title');
    expect(wrapper.find('[data-testid="recent-files"]').text()).toContain('readme.md');
  });

  it('opens a Finder-launched markdown file in reader mode without editor layout state', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [],
      scrollTop: 120,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'editor',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.takeLaunchMarkdownFile).mockResolvedValue({
      file: recentFile,
      external: true,
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readLastMarkdownFile).not.toHaveBeenCalled();
    expect(window.markdownBridge?.notifyReadyForExternalOpen).toHaveBeenCalled();
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', recentFile.content);
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: recentFile.path,
        recentFiles: [recentFile.path],
        scrollTop: 0,
        viewMode: 'preview',
      }),
    );
  });

  it('switches and persists theme modes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="theme-dark"]').trigger('click');
    expect(wrapper.classes()).toContain('theme-dark');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'dark' }),
    );

    await wrapper.find('[data-testid="theme-eye"]').trigger('click');
    expect(wrapper.classes()).toContain('theme-eye');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ theme: 'eye' }),
    );
  });

  it('switches between reader and editor modes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ viewMode: 'split' }),
    );
  });

  it('toggles Vim mode and persists the editor preference', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-vim-mode"]').trigger('click');

    expect(wrapper.find('[data-testid="toggle-vim-mode"]').classes()).toContain('active');
    expect(wrapper.text()).toContain('Vim 模式已开启');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        editorPreferences: expect.objectContaining({ vimEnabled: true }),
      }),
    );
  });

  it('toggles automatic editor suggestions and persists the editor preference', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const toggle = wrapper.find('[data-testid="toggle-auto-suggestions"]');
    expect(toggle.classes()).not.toContain('active');

    await wrapper.get('[data-testid="new-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="toggle-auto-suggestions"]').classes()).not.toContain('active');

    await toggle.trigger('click');

    expect(toggle.classes()).toContain('active');
    expect(wrapper.text()).toContain('编辑器自动提示已开启');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        editorPreferences: expect.objectContaining({ autoSuggestionsEnabled: true }),
      }),
    );
  });

  it('defaults rich text paste conversion off and persists the selected mode', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="rich-paste-off"]').classes()).toContain('active');
    expect(wrapper.find('[data-testid="rich-paste-on"]').classes()).not.toContain('active');

    await wrapper.find('[data-testid="rich-paste-on"]').trigger('click');

    expect(wrapper.find('[data-testid="rich-paste-on"]').classes()).toContain('active');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        editorPreferences: expect.objectContaining({ richTextPasteEnabled: true }),
      }),
    );
  });

  it('restores the persisted rich text paste conversion mode on launch', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      editorPreferences: {
        vimEnabled: false,
        configText: '{\n  "tabSize": 2,\n  "wordWrap": "on",\n  "minimap": false\n}',
        richTextPasteEnabled: true,
      },
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="rich-paste-on"]').classes()).toContain('active');
    expect(wrapper.find('[data-testid="rich-paste-off"]').classes()).not.toContain('active');
  });

  it('edits and validates custom Monaco and Vim configuration JSON', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="open-editor-config"]').trigger('click');
    expect(wrapper.find('[data-testid="editor-config-modal"]').exists()).toBe(true);

    await wrapper.find('[data-testid="editor-config-text"]').setValue('{ bad json');
    await wrapper.find('[data-testid="editor-config-save"]').trigger('click');
    expect(wrapper.text()).toContain('编辑器配置不是合法 JSON');
    expect(window.markdownBridge?.saveSession).not.toHaveBeenCalledWith(
      expect.objectContaining({
        editorPreferences: expect.objectContaining({ configText: '{ bad json' }),
      }),
    );

    const configText = '{\n  "tabSize": 4,\n  "wordWrap": "off",\n  "minimap": true\n}';
    await wrapper.find('[data-testid="editor-config-text"]').setValue(configText);
    await wrapper.find('[data-testid="editor-config-save"]').trigger('click');

    expect(wrapper.find('[data-testid="editor-config-modal"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('编辑器配置已保存');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        editorPreferences: expect.objectContaining({ configText }),
      }),
    );
  });

  it('updates the preview when source changes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');

    expect(wrapper.find('[data-testid="preview"]').html()).toContain('Changed');
  });

  it('disables save until the source changes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const saveButton = wrapper.find<HTMLButtonElement>('[data-testid="save-file"]');
    expect(saveButton.element.disabled).toBe(true);

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    expect(saveButton.element.disabled).toBe(false);

    await saveButton.trigger('click');
    await vi.dynamicImportSettled();
    expect(saveButton.element.disabled).toBe(true);
  });

  it('exports the rendered document as HTML and PDF', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="export-html"]').trigger('click');
    await wrapper.find('[data-testid="export-pdf"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.exportHtml).toHaveBeenCalledWith(
      expect.objectContaining({
        markdownPath: openFile.path,
        title: openFile.name,
        bodyHtml: expect.stringContaining('Title'),
      }),
    );
    expect(window.markdownBridge?.exportPdf).toHaveBeenCalledWith(
      expect.objectContaining({ markdownPath: openFile.path }),
    );
    expect(wrapper.text()).toContain('已导出 /docs/readme.pdf');
  });

  it('inserts Markdown snippets from the formatting toolbar', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="insert-table"]').trigger('click');
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('| 列 1 | 列 2 |');

    await wrapper.find('[data-testid="insert-link"]').trigger('click');
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('[链接文本](https://example.com)');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    await wrapper.find('[data-testid="insert-code"]').trigger('click');
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('```\n代码\n```');
  });

  it('toggles bold, italic, and quote from format toolbar buttons', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(6, 11);
    await wrapper.find('[data-testid="format-bold"]').trigger('click');
    expect(editorEl.value).toContain('**world**');

    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(6, 11);
    await wrapper.find('[data-testid="format-italic"]').trigger('click');
    expect(editorEl.value).toContain('*world*');

    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 11);
    await wrapper.find('[data-testid="format-quote"]').trigger('click');
    expect(editorEl.value).toBe('> Hello world');
  });

  it('toggles code block, ordered list, and unordered list from toolbar', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'some code';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(0, 9);
    await wrapper.find('[data-testid="format-code"]').trigger('click');
    expect(editorEl.value).toBe('`some code`');

    editorEl.value = 'Line 1\nLine 2';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, editorEl.value.length);
    await wrapper.find('[data-testid="format-code"]').trigger('click');
    expect(editorEl.value).toBe('```\nLine 1\nLine 2\n```');

    editorEl.value = 'Apple\nBanana';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 12);
    await wrapper.find('[data-testid="format-ordered-list"]').trigger('click');
    expect(editorEl.value).toContain('1. Apple');
    expect(editorEl.value).toContain('2. Banana');

    editorEl.value = 'Apple\nBanana';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 12);
    await wrapper.find('[data-testid="format-unordered-list"]').trigger('click');
    expect(editorEl.value).toContain('- Apple');
    expect(editorEl.value).toContain('- Banana');
  });

  it('changes heading level via heading dropdown with shortcut hints', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(0, 0);
    const trigger = wrapper.find('[data-testid="heading-dropdown-trigger"]');
    await trigger.trigger('click');

    const option = document.body.querySelector<HTMLButtonElement>('[data-testid="heading-option-2"]');
    expect(option?.querySelector('kbd')?.textContent).toMatch(/\+2$/);
    option?.click();
    await nextTick();
    expect(editorEl.value).toBe('## Hello');
  });

  it('matches Alt shortcuts via event.code even when event.key is a Mac special char', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(6, 11);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toContain('**world**');

    editorEl.value = 'Test';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '¡', code: 'Digit1', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('# Test');
  });

  it('applies bold from editor keydown when editor is focused', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(6, 11);
    editorEl.focus();

    editorEl.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'b',
      code: 'KeyB',
      metaKey: true,
      altKey: true,
      bubbles: true,
    }));
    await nextTick();

    expect(editorEl.value).toContain('**world**');
  });

  it('applies italic with Cmd+Alt+I keyboard shortcut', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello world';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(6, 11);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', metaKey: true, altKey: true }));
    await nextTick();

    expect(editorEl.value).toContain('*world*');
  });

  it('toggles heading via Cmd+Alt+number shortcuts', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Hello';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(0, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('# Hello');

    editorEl.setSelectionRange(0, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', code: 'Digit0', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('Hello');
  });

  it('applies quote with Cmd+Alt+Q and list with Cmd+Alt+U/O shortcuts', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;

    editorEl.value = 'Quote me';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 8);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('> Quote me');

    editorEl.value = 'Item';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 4);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', code: 'KeyU', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('- Item');

    editorEl.value = 'Item';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 4);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('1. Item');
  });

  it('Cmd+Alt+0 does not reset zoom but sets normal text heading', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', metaKey: true }));
    await nextTick();
    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 1.1');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = '## Heading';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 0);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', code: 'Digit0', metaKey: true, altKey: true }));
    await nextTick();

    expect(editorEl.value).toBe('Heading');
    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 1.1');
  });

  it('does not trigger format shortcuts when editor is not visible', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('reader-mode');

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'Text';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();

    editorEl.setSelectionRange(0, 4);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', metaKey: true, altKey: true }));
    await nextTick();
    expect(editorEl.value).toBe('Text');
  });

  it('wraps selection with code shortcut Cmd+Alt+Shift+C', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await nextTick();

    const editorEl = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editorEl.value = 'inline code';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, 11);

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ç',
      code: 'KeyC',
      metaKey: true,
      altKey: true,
      shiftKey: true,
    }));
    await nextTick();
    expect(editorEl.value).toBe('`inline code`');

    editorEl.value = 'Line 1\nLine 2';
    editorEl.dispatchEvent(new Event('input'));
    await nextTick();
    editorEl.setSelectionRange(0, editorEl.value.length);
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ç',
      code: 'KeyC',
      metaKey: true,
      altKey: true,
      shiftKey: true,
    }));
    await nextTick();
    expect(editorEl.value).toBe('```\nLine 1\nLine 2\n```');
  });

  it('imports image assets and inserts relative image markdown', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="import-image"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.importImageAsset).toHaveBeenCalledWith(openFile.path);
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('![diagram](assets/images/diagram.png)');
    const assetTrigger = wrapper.find('[data-testid="asset-picker-trigger"]');
    expect(assetTrigger.attributes('title')).toBe('diagram.png');
    expect(assetTrigger.find('img').attributes('src')).toContain('markdown-asset://local/');
    await assetTrigger.trigger('click');
    const assetThumb = document.body.querySelector<HTMLButtonElement>('[data-testid="asset-list"] .asset-thumb');
    expect(assetThumb?.getAttribute('title')).toBe('diagram.png');
    expect(assetThumb?.classList.contains('active')).toBe(true);
    await assetTrigger.trigger('click');
  });

  it('saves pasted images into assets/images as timestamped WebP files', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T08:00:00.000Z'));
    const close = vi.fn();
    const createImageBitmap = vi.fn().mockResolvedValue({ width: 8, height: 6, close });
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: createImageBitmap });
    window.createImageBitmap = createImageBitmap as unknown as typeof window.createImageBitmap;
    const drawImage = vi.fn();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn().mockReturnValue({ drawImage }),
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => {
        const webpBlob = new Blob(['webp'], { type: 'image/webp' });
        Object.defineProperty(webpBlob, 'arrayBuffer', {
          configurable: true,
          value: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
        });
        callback(webpBlob);
      }),
    });
    const pastedAsset = {
      name: '1778054400000.webp',
      relativePath: 'assets/images/1778054400000.webp',
      absolutePath: '/docs/assets/images/1778054400000.webp',
      size: 4,
    };
    vi.mocked(window.markdownBridge!.saveImageAsset).mockResolvedValue(pastedAsset);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const file = {
      name: 'paste.png',
      type: 'image/png',
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
    };
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [file],
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(window.markdownBridge?.saveImageAsset).toHaveBeenCalledWith(
      openFile.path,
      '1778054400000.webp',
      expect.any(ArrayBuffer),
      'image/webp',
    );
    expect(drawImage).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('![1778054400000](assets/images/1778054400000.webp)');
  });

  it('converts rich text clipboard HTML to Markdown when pasting into a Markdown file', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: vi.fn((type: string) => (type === 'text/html'
          ? '<h2>Why Impeccable?</h2><p>Use <strong>7 files</strong> and <a href="https://example.com">source</a>.</p><ul><li><code>polish</code></li></ul>'
          : 'Why Impeccable?\nUse 7 files and source.\npolish')),
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(editor.value).toContain([
      '## Why Impeccable?',
      '',
      'Use **7 files** and [source](https://example.com).',
      '',
      '- `polish`',
    ].join('\n'));
  });

  it('downloads images embedded in rich clipboard HTML and inserts local asset links', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: vi.fn((type: string) => (type === 'text/html'
          ? '<p>咖啡图片：</p><p><img src="//example.com/images/coffee.png" alt="咖啡"></p>'
          : '咖啡图片：')),
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(window.markdownBridge?.downloadImageAsset).toHaveBeenCalledWith(
      openFile.path,
      'https://example.com/images/coffee.png',
    );
    expect(editor.value).toContain('![咖啡](assets/images/diagram.png)');
    expect(editor.value).not.toContain('https://example.com/images/coffee.png');
  });

  it('falls back to the Electron clipboard HTML when the paste event only exposes plain text', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['text/html', 'text/plain'],
      html: '<h2>Why Impeccable?</h2><p>Use <strong>7 files</strong> and <a href="https://example.com">source</a>.</p><ul><li><code>polish</code></li></ul>',
      text: 'Why Impeccable?\nUse 7 files and source.\npolish',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        types: ['text/plain'],
        getData: vi.fn((type: string) => (type === 'text/plain'
          ? 'Why Impeccable?\nUse 7 files and source.\npolish'
          : '')),
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(editor.value).toContain([
      '## Why Impeccable?',
      '',
      'Use **7 files** and [source](https://example.com).',
      '',
      '- `polish`',
    ].join('\n'));
  });

  it('replaces Monaco default plain-text paste with Markdown converted from Electron clipboard HTML', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['text/html', 'text/plain'],
      html: '<h2>Why Impeccable?</h2><p>Use <strong>7 files</strong> and <a href="https://example.com">source</a>.</p><ul><li><code>polish</code></li></ul>',
      text: 'Why Impeccable?\nUse 7 files and source.\npolish',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const plainText = 'Why Impeccable?\nUse 7 files and source.\npolish';
    const pasteStart = editor.value.length;
    editor.value = `${editor.value}${plainText}`;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    wrapper.findComponent(MarkdownMonacoEditor).vm.$emit('monaco-paste', {
      range: {
        start: pasteStart,
        end: pasteStart + plainText.length,
      },
    });
    await nextTick();

    expect(editor.value).toContain([
      '## Why Impeccable?',
      '',
      'Use **7 files** and [source](https://example.com).',
      '',
      '- `polish`',
    ].join('\n'));
    expect(editor.value).not.toContain(plainText);
  });

  it('converts rich HTML from the Electron clipboard before Monaco handles paste shortcuts', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['text/html', 'text/plain'],
      html: '<h2>Clipboard Heading</h2><p>Use <strong>rich</strong> text.</p>',
      text: 'Clipboard Heading\nUse rich text.',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'v',
      metaKey: true,
    });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    const stopPropagation = vi.spyOn(event, 'stopPropagation');

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(stopPropagation).toHaveBeenCalled();
    expect(editor.value).toContain('## Clipboard Heading\n\nUse **rich** text.');
  });

  it('saves clipboard images on Cmd+V when Monaco suppresses the DOM paste event', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T08:00:00.000Z'));
    const close = vi.fn();
    const createImageBitmap = vi.fn().mockResolvedValue({ width: 8, height: 6, close });
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: createImageBitmap });
    window.createImageBitmap = createImageBitmap as unknown as typeof window.createImageBitmap;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn().mockReturnValue({ drawImage: vi.fn() }),
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => {
        const webpBlob = new Blob(['webp'], { type: 'image/webp' });
        Object.defineProperty(webpBlob, 'arrayBuffer', {
          configurable: true,
          value: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
        });
        callback(webpBlob);
      }),
    });
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['image/png'],
      html: '',
      text: '',
    });
    const imageBuffer = new ArrayBuffer(8);
    vi.mocked(window.markdownBridge!.readClipboardImage!).mockResolvedValue({
      data: imageBuffer,
      mimeType: 'image/png',
    });
    const pastedAsset = {
      name: '1778054400000.webp',
      relativePath: 'assets/images/1778054400000.webp',
      absolutePath: '/docs/assets/images/1778054400000.webp',
      size: 4,
    };
    vi.mocked(window.markdownBridge!.saveImageAsset).mockResolvedValue(pastedAsset);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);

    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'v',
      metaKey: true,
    });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    const stopPropagation = vi.spyOn(event, 'stopPropagation');
    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalledBefore(stopPropagation);
    expect(window.markdownBridge?.readClipboardImage).toHaveBeenCalled();
    expect(window.markdownBridge?.saveImageAsset).toHaveBeenCalledTimes(1);
    expect(window.markdownBridge?.saveImageAsset).toHaveBeenCalledWith(
      openFile.path,
      '1778054400000.webp',
      expect.any(ArrayBuffer),
      'image/webp',
    );
    expect(editor.value).toContain('![1778054400000](assets/images/1778054400000.webp)');
  });

  it('saves an untitled draft before storing a clipboard image on Cmd+V', async () => {
    const createImageBitmap = vi.fn().mockResolvedValue({ width: 8, height: 6, close: vi.fn() });
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: createImageBitmap });
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn().mockReturnValue({ drawImage: vi.fn() }),
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => {
        const webpBlob = new Blob(['webp'], { type: 'image/webp' });
        Object.defineProperty(webpBlob, 'arrayBuffer', {
          configurable: true,
          value: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
        });
        callback(webpBlob);
      }),
    });
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['image/png'],
      html: '',
      text: '',
    });
    vi.mocked(window.markdownBridge!.readClipboardImage!).mockResolvedValue({
      data: new ArrayBuffer(8),
      mimeType: 'image/png',
    });
    vi.mocked(window.markdownBridge!.saveMarkdownFileAs).mockResolvedValue({
      path: '/docs/Draft.md',
      name: 'Draft.md',
      content: '# Draft',
    });
    const pastedAsset = {
      name: 'clipboard.png',
      relativePath: 'assets/images/clipboard.png',
      absolutePath: '/docs/assets/images/clipboard.png',
      size: 8,
    };
    vi.mocked(window.markdownBridge!.saveImageAsset).mockResolvedValue(pastedAsset);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    await editor.setValue('# Draft');
    editor.element.setSelectionRange(2, 2);
    editor.element.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'v',
      metaKey: true,
    }));
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFileAs).toHaveBeenCalledWith('# Draft', 'Draft.md');
    expect(window.markdownBridge?.saveImageAsset).toHaveBeenCalledWith(
      '/docs/Draft.md',
      expect.stringMatching(/\.webp$/),
      expect.any(ArrayBuffer),
      'image/webp',
    );
    expect(editor.element.value).toBe('# ![clipboard](assets/images/clipboard.png)Draft');
  });

  it('does not store a clipboard image when saving an untitled draft is cancelled', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['image/png'],
      html: '',
      text: '',
    });
    vi.mocked(window.markdownBridge!.readClipboardImage!).mockResolvedValue({
      data: new ArrayBuffer(8),
      mimeType: 'image/png',
    });
    vi.mocked(window.markdownBridge!.saveMarkdownFileAs).mockResolvedValue(null);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    await editor.setValue('# Keep draft');
    editor.element.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'v',
      metaKey: true,
    }));
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFileAs).toHaveBeenCalledWith('# Keep draft', 'Keep draft.md');
    expect(window.markdownBridge?.saveImageAsset).not.toHaveBeenCalled();
    expect(editor.element.value).toBe('# Keep draft');
  });

  it('does not insert anything when the clipboard reports an image but readClipboardImage returns null', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['image/png'],
      html: '',
      text: '',
    });
    vi.mocked(window.markdownBridge!.readClipboardImage!).mockResolvedValue(null);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const originalValue = editor.value;
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'v',
      metaKey: true,
    });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).toHaveBeenCalled();
    expect(window.markdownBridge?.saveImageAsset).not.toHaveBeenCalled();
    expect(editor.value).toBe(originalValue);
  });

  it('leaves rich HTML paste alone when Markdown conversion is disabled', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    editor.setSelectionRange(editor.value.length, editor.value.length);
    const originalValue = editor.value;
    const event = new Event('paste', { bubbles: true, cancelable: true });
    const preventDefault = vi.spyOn(event, 'preventDefault');
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: vi.fn((type: string) => (type === 'text/html'
          ? '<h2>Clipboard Heading</h2><p>Use <strong>rich</strong> text.</p>'
          : 'Clipboard Heading\nUse rich text.')),
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(preventDefault).not.toHaveBeenCalled();
    expect(editor.value).toBe(originalValue);
  });

  it('does not convert clipboard HTML that clearly comes from a code block', async () => {
    vi.mocked(window.markdownBridge!.readClipboard!).mockReturnValue({
      formats: ['text/html', 'text/plain'],
      html: '<pre><code>node ./bin/novel-main-character.js \'/Users/hunter/Downloads/Novel\' --top 5</code></pre>',
      text: 'node ./bin/novel-main-character.js \'/Users/hunter/Downloads/Novel\' --top 5',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await enableRichPasteConversion(wrapper);

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const plainText = 'node ./bin/novel-main-character.js \'/Users/hunter/Downloads/Novel\' --top 5';
    const pasteStart = editor.value.length;
    editor.value = `${editor.value}${plainText}`;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    wrapper.findComponent(MarkdownMonacoEditor).vm.$emit('monaco-paste', {
      range: {
        start: pasteStart,
        end: pasteStart + plainText.length,
      },
    });
    await nextTick();

    expect(editor.value).toContain(plainText);
    expect(editor.value).not.toContain(`\`\`\`\n${plainText}`);
  });

  it('opens a cloud upload dialog for pasted images and inserts the uploaded URL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T08:00:00.000Z'));
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: undefined,
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="image-upload-cloud"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const file = {
      name: 'paste.png',
      type: 'image/png',
      arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
    };
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [file],
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveTempImageAsset).toHaveBeenCalledWith(
      'paste.png',
      expect.any(ArrayBuffer),
      'image/png',
    );
    expect(wrapper.find('[data-testid="cloud-upload-modal"]').exists()).toBe(true);
    expect(wrapper.find<HTMLInputElement>('[data-testid="cloud-upload-app-id"]').element.value).toBe('pinefield.assets');
    expect(wrapper.find<HTMLInputElement>('[data-testid="cloud-upload-sub-dir"]').element.value).toBe('/2026-05-06');

    await wrapper.find('[data-testid="cloud-upload-link-name"]').setValue('banner');
    await wrapper.find('form.cloud-upload-dialog').trigger('submit');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.uploadCloudImage).toHaveBeenCalledWith({
      filePath: '/tmp/1778054400000.webp',
      appId: 'pinefield.assets',
      subDir: '/2026-05-06',
      linkName: 'banner',
    });
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain(
      '![banner](https://assets.pinefield.cn/apps/pinefield.assets/2026-05-06/banner.webp)',
    );
  });

  it('inserts cloud upload markdown at the original paste cursor after the dialog steals focus', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-06T08:00:00.000Z'));
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: undefined,
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="image-upload-cloud"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const insertionPoint = '# Title\n'.length;
    editor.scrollTop = 42;
    editor.setSelectionRange(insertionPoint, insertionPoint);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [{
          name: 'paste.png',
          type: 'image/png',
          arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(4)),
        }],
      },
    });

    editor.dispatchEvent(event);
    await vi.dynamicImportSettled();

    editor.setSelectionRange(editor.value.length, editor.value.length);
    await wrapper.find('[data-testid="cloud-upload-link-name"]').setValue('banner');
    await wrapper.find('form.cloud-upload-dialog').trigger('submit');
    await vi.dynamicImportSettled();

    const inserted = '![banner](https://assets.pinefield.cn/apps/pinefield.assets/2026-05-06/banner.webp)';
    expect(editor.value.slice(insertionPoint, insertionPoint + inserted.length)).toBe(inserted);
    expect(editor.selectionStart).toBe(insertionPoint + inserted.length);
    expect(editor.scrollTop).toBe(42);
  });

  it('routes editor insertions through the undoable replaceRange path', async () => {
    const replaceRangeSpy = vi.fn();
    const EditorStub = defineComponent({
      name: 'MarkdownMonacoEditor',
      props: {
        modelValue: { type: String, default: '' },
      },
      emits: ['update:modelValue'],
      setup(props, { emit, expose }) {
        const element = ref<HTMLTextAreaElement | null>(null);
        function replaceRange(
          replacement: string,
          range: { start: number; end: number },
          selectionStartOffset: number,
          selectionEndOffset: number,
        ): void {
          replaceRangeSpy({ replacement, range, selectionStartOffset, selectionEndOffset });
          const next = props.modelValue.slice(0, range.start) + replacement + props.modelValue.slice(range.end);
          emit('update:modelValue', next);
        }
        expose({
          focus: vi.fn(),
          getCursorPosition: vi.fn(() => ({ column: 1, lineNumber: 1 })),
          getElement: vi.fn(() => element.value),
          getLineScrollTop: vi.fn(() => 0),
          getMaxScrollTop: vi.fn(() => 1200),
          getScrollTop: vi.fn(() => 0),
          getSelectionRange: vi.fn(() => ({ start: 0, end: 0 })),
          redo: vi.fn(),
          replaceRange,
          setCursorPosition: vi.fn(),
          setScrollTop: vi.fn(),
          setSelectionRange: vi.fn(),
          undo: vi.fn(),
        });
        return () => h('textarea', {
          ref: element,
          class: 'source-editor',
          'data-testid': 'editor',
          value: props.modelValue,
        });
      },
    });

    const wrapper = mountApp(App, {
      global: { stubs: { MarkdownMonacoEditor: EditorStub } },
    });
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="insert-table"]').trigger('click');

    expect(replaceRangeSpy).toHaveBeenCalledTimes(1);
    const call = replaceRangeSpy.mock.calls[0][0] as {
      replacement: string;
      range: { start: number; end: number };
      selectionStartOffset: number;
      selectionEndOffset: number;
    };
    expect(call.replacement).toContain('| 列 1 | 列 2 |');
    expect(call.range.start).toBe(0);
    expect(call.range.end).toBe(0);
  });

  it('exposes an undoable replaceRange method on the editor component', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const editorWrapper = wrapper.findComponent(MarkdownMonacoEditor);
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;

    editor.setSelectionRange(editor.value.length, editor.value.length);
    await nextTick();

    editorWrapper.vm.replaceRange(' appended', {
      end: editor.value.length,
      scrollTop: 0,
      start: editor.value.length,
      selectionEndOffset: 9,
      selectionStartOffset: 9,
    });
    await nextTick();

    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toMatch(/ appended$/);
  });

  it('enables cloud image upload mode from the toolbar entry', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="cloud-image-upload"]').trigger('click');

    expect(wrapper.find('[data-testid="image-upload-cloud"]').classes()).toContain('active');
    expect(window.localStorage.getItem('markdown-editor-cloud-upload-prefs')).toContain('"mode":"cloud"');
    expect(wrapper.text()).toContain('云端上传已启用');
  });

  it('restores the persisted image upload mode on launch', async () => {
    window.localStorage.setItem('markdown-editor-cloud-upload-prefs', JSON.stringify({
      appId: 'pinefield.assets',
      mode: 'cloud',
      subDir: '/2026-05-06',
    }));

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="image-upload-cloud"]').classes()).toContain('active');
    await wrapper.find('[data-testid="image-upload-local"]').trigger('click');
    expect(wrapper.find('[data-testid="image-upload-local"]').classes()).toContain('active');
    expect(window.localStorage.getItem('markdown-editor-cloud-upload-prefs')).toContain('"mode":"local"');
  });

  it('syncs preview position when the editor scrolls', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    const scrollTo = vi.spyOn(preview, 'scrollTo');

    editor.scrollTop = 500;
    await wrapper.find('[data-testid="editor"]').trigger('scroll');

    expect(preview.scrollTop).toBe(1000);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'instant' });
  });

  it('syncs editor scrolling to preview source anchors relative to the preview pane', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    preview.scrollTop = 0;
    setPreviewSourceLineGeometry(preview, 500, {
      1: 20,
      3: 80,
      5: 120,
      7: 160,
      9: 210,
      11: 260,
    });

    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 22.4;
    editor.scrollTop = 6 * lineHeight;
    await wrapper.find('[data-testid="editor"]').trigger('scroll');

    expect(preview.scrollTop).toBe(160);
  });

  it('keeps the preview stationary when the editor cursor moves inside its viewport', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    preview.scrollTop = 0;
    setPreviewSourceLineGeometry(preview, 500, {
      1: 20,
      3: 80,
      5: 120,
      7: 160,
      9: 210,
      11: 260,
    });

    const betaBodyOffset = openFile.content.indexOf('hello beta');
    editor.focus();
    editor.setSelectionRange(betaBodyOffset, betaBodyOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');
    await vi.dynamicImportSettled();

    expect(preview.scrollTop).toBe(0);
    const betaLink = wrapper.findAll('.toc-link').find((link) => link.text() === 'Beta');
    expect(betaLink?.classes()).toContain('active');
  });

  it('keeps the preview stationary when the cursor moves in a scrolled editor', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    preview.scrollTop = 0;
    setPreviewSourceLineGeometry(preview, 500, {
      1: 20,
      3: 80,
      5: 120,
      7: 160,
      9: 210,
      11: 260,
    });

    editor.scrollTop = 80;
    const cursorLine = 7;
    const cursorOffset = offsetForLineColumn(openFile.content, cursorLine, 1);
    editor.setSelectionRange(cursorOffset, cursorOffset);
    wrapper.findComponent(MarkdownMonacoEditor).vm.$emit('focus-line-change');
    await nextTick();

    expect(preview.scrollTop).toBe(0);
  });

  it('builds a clickable table of contents for text chapters without a preview pane', async () => {
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue({
      path: '/docs/story.txt',
      name: 'story.txt',
      content: [
        '序言',
        '',
        '’  第一章 差点迟到‘',
        '正文',
        '1. 数字章节',
        '一、中文数字章节',
      ].join('\n'),
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="preview"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('第一章 差点迟到');
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('1. 数字章节');
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('一、中文数字章节');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    setScrollMetrics(editor, 1200, 200);
    const targetLink = wrapper.findAll('.toc-link').find((link) => link.text() === '一、中文数字章节');
    await targetLink?.trigger('click');

    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 22.4;
    expect(editor.scrollTop).toBeCloseTo(5 * lineHeight);
    expect(targetLink?.classes()).toContain('active');
  });

  it('uses editor-provided line positions when jumping through a text table of contents', async () => {
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue({
      path: '/docs/story.txt',
      name: 'story.txt',
      content: [
        '第一章 开始',
        '正文',
        '正文',
        '正文',
        '第二章 目标',
        '正文',
      ].join('\n'),
    });
    const getLineScrollTop = vi.fn(() => 876);
    const EditorStub = defineComponent({
      name: 'MarkdownMonacoEditor',
      props: {
        modelValue: {
          type: String,
          default: '',
        },
      },
      setup(props, { expose }) {
        const element = ref<HTMLTextAreaElement | null>(null);
        expose({
          focus: vi.fn(),
          getCursorPosition: vi.fn(() => ({ column: 1, lineNumber: 1 })),
          getElement: vi.fn(() => element.value),
          getLineScrollTop,
          getMaxScrollTop: vi.fn(() => 1200),
          getScrollTop: vi.fn(() => element.value?.scrollTop ?? 0),
          getSelectionRange: vi.fn(() => ({ end: 0, start: 0 })),
          redo: vi.fn(),
          setCursorPosition: vi.fn(),
          setScrollTop: vi.fn((value: number) => {
            if (element.value) {
              element.value.scrollTop = value;
            }
          }),
          setSelectionRange: vi.fn(),
          undo: vi.fn(),
        });
        return () => h('textarea', {
          ref: element,
          class: 'source-editor',
          'data-testid': 'editor',
          value: props.modelValue,
        });
      },
    });

    const wrapper = mountApp(App, {
      global: {
        stubs: {
          MarkdownMonacoEditor: EditorStub,
        },
      },
    });
    await vi.dynamicImportSettled();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    setScrollMetrics(editor, 1200, 200);

    const targetLink = wrapper.findAll('.toc-link').find((link) => link.text() === '第二章 目标');
    await targetLink?.trigger('click');

    expect(getLineScrollTop).toHaveBeenCalledWith(5);
    expect(editor.scrollTop).toBe(876);
  });

  it('debounces persisted scroll positions and keeps the latest value', async () => {
    vi.useFakeTimers();
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    vi.mocked(window.markdownBridge!.saveSession).mockClear();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);

    editor.scrollTop = 200;
    await wrapper.find('[data-testid="editor"]').trigger('scroll');
    editor.scrollTop = 400;
    await wrapper.find('[data-testid="editor"]').trigger('scroll');

    expect(window.markdownBridge?.saveSession).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(250);

    expect(window.markdownBridge?.saveSession).toHaveBeenCalledTimes(1);
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        scrollTop: preview.scrollTop,
        fileScrollPositions: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path, scrollTop: preview.scrollTop }),
        ]),
      }),
    );
  });

  it('syncs editor position when the preview scrolls', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);

    preview.scrollTop = 950;
    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    expect(editor.scrollTop).toBe(475);
  });

  it('pins the editor to its end when the preview reaches its end', async () => {
    const longFile = {
      ...openFile,
      content: ['# Title', '', ...Array.from({ length: 53 }, (_, index) => `/Volumes/disk/item-${index + 1} ${53 - index}g`)].join('\n'),
    };
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue(longFile);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 880, 200);
    const lineTops = Object.fromEntries(
      Array.from({ length: 53 }, (_, index) => [index + 3, 80 + index * 21.7]),
    );
    preview.scrollTop = preview.scrollHeight - preview.clientHeight;
    setPreviewSourceLineGeometry(preview, 500, lineTops);

    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    expect(editor.scrollTop).toBe(editor.scrollHeight - editor.clientHeight);
  });

  it('maps preview scrolling inside a soft-break paragraph to the matching editor line', async () => {
    const longFile = {
      ...openFile,
      content: ['# Title', '', '/Volumes/disk/one 10g', '/Volumes/disk/two 9g', '/Volumes/disk/three 8g', '/Volumes/disk/four 7g', '/Volumes/disk/five 6g', '/Volumes/disk/six 5g', '/Volumes/disk/seven 4g'].join('\n'),
    };
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue(longFile);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    preview.scrollTop = 146;
    setPreviewSourceLineGeometry(preview, 500, {
      1: 20,
      3: 80,
      4: 102,
      5: 124,
      6: 146,
      7: 168,
      8: 190,
      9: 212,
    });

    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 22.4;
    expect(editor.scrollTop).toBeCloseTo(5 * lineHeight);
  });

  it('keeps live preview scroll positions isolated while switching tabs', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(preview, 2200, 200);

    preview.scrollTop = 420;
    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    await openRecentFileFromMenu(wrapper, recentFile.name);
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('[data-testid="preview"]').element.scrollTop).toBe(0);

    const recentPreview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(recentPreview, 2200, 200);
    recentPreview.scrollTop = 80;
    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('[data-testid="preview"]').element.scrollTop).toBe(420);

    await wrapper.find('[data-testid="tab-recent.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('[data-testid="preview"]').element.scrollTop).toBe(80);
  });

  it('shows a floating scroll-to-top button only when the active document is scrolled', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(preview, 2200, 200);
    expect(wrapper.find('[data-testid="scroll-to-top"]').exists()).toBe(false);

    preview.scrollTop = 360;
    await wrapper.find('[data-testid="preview"]').trigger('scroll');
    await nextTick();

    expect(wrapper.find('[data-testid="scroll-to-top"]').exists()).toBe(true);

    await wrapper.find('[data-testid="scroll-to-top"]').trigger('click');
    await nextTick();

    expect(preview.scrollTop).toBe(0);
    expect(wrapper.find('[data-testid="scroll-to-top"]').exists()).toBe(false);
  });

  it('toggles fullscreen preview mode', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.get('[data-testid="preview-panel"]').find('[data-testid="fullscreen-preview"]').exists()).toBe(true);

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');

    expect(wrapper.classes()).toContain('preview-fullscreen');
  });

  it('keeps preview visible when entering fullscreen from editor-only mode', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true }));
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).toContain('preview-hidden');

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-fullscreen');
    expect(wrapper.classes()).not.toContain('preview-hidden');

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).not.toContain('preview-fullscreen');
    expect(wrapper.classes()).toContain('preview-hidden');
  });

  it('exits fullscreen preview to split with Cmd+E and to editor with Cmd+P', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-fullscreen');
    expect(wrapper.classes()).toContain('reader-mode');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', metaKey: true }));
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).not.toContain('preview-fullscreen');
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        viewMode: 'split',
        tabs: expect.arrayContaining([
          expect.objectContaining({ viewMode: 'split', previewFullscreen: false }),
        ]),
      }),
    );

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-fullscreen');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true }));
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).not.toContain('preview-fullscreen');
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        viewMode: 'editor',
        tabs: expect.arrayContaining([
          expect.objectContaining({ viewMode: 'editor', previewFullscreen: false }),
        ]),
      }),
    );
  });

  it('restores the base view mode after exiting fullscreen preview', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).not.toContain('preview-fullscreen');
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-fullscreen');
    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).not.toContain('preview-fullscreen');
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');
  });

  it('navigates between Mermaid diagrams with arrows and page dots', async () => {
    const content = [
      '# Diagrams',
      '',
      '```mermaid',
      'graph TD\nA-->B',
      '```',
      '',
      '```mermaid',
      'graph TD\nC-->D',
      '```',
      '',
      '```mermaid',
      'graph TD\nE-->F',
      '```',
    ].join('\n');
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="editor"]').setValue(content);
    await vi.dynamicImportSettled();

    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    const diagrams = wrapper.findAll<HTMLElement>('.mermaid-panzoom');
    diagrams.forEach((diagram, index) => {
      Object.defineProperty(diagram.element, 'offsetTop', { configurable: true, value: (index + 1) * 400 });
    });
    Object.defineProperty(preview, 'scrollTo', {
      configurable: true,
      value: vi.fn(({ top }: ScrollToOptions) => {
        preview.scrollTop = top ?? 0;
      }),
    });
    preview.scrollTop = 0;
    await wrapper.find('[data-testid="preview"]').trigger('scroll');

    expect(wrapper.findAll('.mermaid-page-dot')).toHaveLength(3);
    expect(wrapper.findAll('.mermaid-page-dot')[0].attributes('aria-current')).toBe('page');

    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    await wrapper.find('[data-testid="mermaid-next"]').trigger('click');
    expect(preview.scrollTop).toBe(776);
    expect(wrapper.findAll('.mermaid-page-dot')[1].attributes('aria-current')).toBe('page');
    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest', inline: 'nearest' }));
    await wrapper.find('[data-testid="preview"]').trigger('scroll');
    expect(wrapper.findAll('.mermaid-page-dot')[1].attributes('aria-current')).toBe('page');

    await wrapper.findAll('.mermaid-page-dot')[2].trigger('click');
    expect(preview.scrollTop).toBe(1176);
    expect(wrapper.findAll('.mermaid-page-dot')[2].attributes('aria-current')).toBe('page');

    await wrapper.find('[data-testid="mermaid-previous"]').trigger('click');
    expect(preview.scrollTop).toBe(776);
    expect(wrapper.findAll('.mermaid-page-dot')[1].attributes('aria-current')).toBe('page');
  });

  it('opens rendered Mermaid diagrams in fullscreen', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    attachRenderedMermaidSvg(wrapper);

    await wrapper.find('[data-mermaid-action="fullscreen"]').trigger('click');

    expect(wrapper.find('[data-testid="mermaid-modal"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="mermaid-modal"]').html()).toContain('<svg');
  });

  it('zooms, resets, and drags fullscreen Mermaid diagrams', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    attachRenderedMermaidSvg(wrapper);

    await wrapper.find('[data-mermaid-action="fullscreen"]').trigger('click');
    await wrapper.find('[data-testid="mermaid-modal-zoom-in"]').trigger('click');
    expect(wrapper.find('[data-testid="mermaid-modal-canvas"]').attributes('style')).toContain('scale(1.2)');

    await wrapper.find('[data-testid="mermaid-modal"]').trigger('wheel', { deltaY: 100 });
    expect(wrapper.find('[data-testid="mermaid-modal-canvas"]').attributes('style')).toContain('scale(1.1)');

    await wrapper.find('[data-testid="mermaid-modal"]').trigger('pointerdown', {
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    await wrapper.find('[data-testid="mermaid-modal"]').trigger('pointermove', {
      pointerId: 1,
      clientX: 30,
      clientY: 45,
    });
    expect(wrapper.find('[data-testid="mermaid-modal-canvas"]').attributes('style')).toContain('translate(20px, 35px)');
    await wrapper.find('[data-testid="mermaid-modal"]').trigger('pointerup', { pointerId: 1 });
    await wrapper.find('[data-testid="mermaid-modal"]').trigger('click');
    expect(wrapper.find('[data-testid="mermaid-modal"]').exists()).toBe(true);

    await wrapper.find('[data-testid="mermaid-modal-reset"]').trigger('click');
    expect(wrapper.find('[data-testid="mermaid-modal-canvas"]').attributes('style')).toContain('translate(0px, 0px) scale(1)');
  });

  it('exports rendered Mermaid diagrams as SVG', async () => {
    const createObjectUrl = vi.fn(() => 'blob:diagram');
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    attachRenderedMermaidSvg(wrapper);

    await wrapper.find('[data-mermaid-action="download-svg"]').trigger('click');

    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalled();
    expect(wrapper.text()).toContain('已导出 readme-mermaid-1.svg');
  });

  it('wraps preview images with bounded image actions', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Images\n\n![Diagram](readme.assets/diagram.png)');
    await vi.dynamicImportSettled();

    const frame = wrapper.find('.markdown-image-frame');
    const image = wrapper.find<HTMLImageElement>('.markdown-image');
    expect(frame.exists()).toBe(true);
    expect(image.exists()).toBe(true);
    expect(image.attributes('src')).toContain('markdown-asset://local/');
    expect(wrapper.find('[data-image-action="fullscreen"]').exists()).toBe(true);
    expect(wrapper.find('[data-image-action="download"]').exists()).toBe(true);

    await wrapper.find('[data-image-action="fullscreen"]').trigger('click');
    expect(wrapper.find('.image-modal-bar strong').text()).toBe('图片 1：Diagram · diagram.png');
  });

  it('copies preview code blocks from the hover action', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('```python\nprint("hello")\n```');
    await vi.dynamicImportSettled();

    expect(wrapper.find('.markdown-code-frame').exists()).toBe(true);
    expect(wrapper.find('[data-code-action="copy"]').exists()).toBe(true);

    await wrapper.find('[data-code-action="copy"]').trigger('click');

    expect(writeText).toHaveBeenCalledWith('print("hello")\n');
    expect(wrapper.find('[data-code-action="copy"]').classes()).toContain('is-copied');
    expect(wrapper.find('[data-code-action="copy"]').attributes('aria-label')).toBe('已复制');
    expect(wrapper.text()).toContain('已复制代码');
  });

  it('opens preview links outside the Electron window', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('[Apple](https://apple.com/account)');
    await vi.dynamicImportSettled();
    await wrapper.find('.preview a').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.openExternalLink).toHaveBeenCalledWith('https://apple.com/account', openFile.path);
    expect(wrapper.text()).toContain('已在系统浏览器中打开链接');
  });

  it('keeps same-document preview anchors inside the preview', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Title\n\n[Jump](#title)');
    await vi.dynamicImportSettled();
    await wrapper.find('.preview a').trigger('click');

    expect(window.markdownBridge?.openExternalLink).not.toHaveBeenCalled();
  });

  it('opens, zooms, drags, and downloads preview images', async () => {
    const createObjectUrl = vi.fn(() => 'blob:image');
    const revokeObjectUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectUrl });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      blob: vi.fn().mockResolvedValue(new Blob(['image'], { type: 'image/png' })),
    }));

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Images\n\n![Diagram](https://example.com/diagram.png)');
    await vi.dynamicImportSettled();
    await wrapper.find('[data-image-action="fullscreen"]').trigger('click');

    expect(wrapper.find('[data-testid="image-modal"]').exists()).toBe(true);
    expect(wrapper.find('.image-modal-bar strong').text()).toBe('图片 1：Diagram · diagram.png');
    expect(wrapper.find<HTMLImageElement>('[data-testid="image-modal-canvas"]').attributes('src')).toBe('https://example.com/diagram.png');
    expect(wrapper.find<HTMLImageElement>('[data-testid="image-modal-canvas"]').attributes('draggable')).toBe('false');

    await wrapper.find('[data-testid="image-modal-zoom-in"]').trigger('click');
    expect(wrapper.find('[data-testid="image-modal-canvas"]').attributes('style')).toContain('scale(1.2)');

    await wrapper.find('[data-testid="image-modal"]').trigger('wheel', { deltaY: 100 });
    expect(wrapper.find('[data-testid="image-modal-canvas"]').attributes('style')).toContain('scale(1.1)');

    await wrapper.find('[data-testid="image-modal"]').trigger('pointerdown', {
      pointerId: 1,
      clientX: 10,
      clientY: 10,
    });
    expect(wrapper.find('[data-testid="image-modal"]').classes()).toContain('image-modal--dragging');
    await wrapper.find('[data-testid="image-modal"]').trigger('pointermove', {
      pointerId: 1,
      clientX: 30,
      clientY: 45,
    });
    expect(wrapper.find('[data-testid="image-modal-canvas"]').attributes('style')).toContain('translate(20px, 35px)');

    await wrapper.find('[data-testid="image-modal-download"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(fetch).toHaveBeenCalledWith('https://example.com/diagram.png');
    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(click).toHaveBeenCalled();
  });

  it('filters the table of contents', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toc-search"]').setValue('beta');

    expect(wrapper.find('[data-testid="toc"]').text()).toContain('Beta');
    expect(wrapper.find('[data-testid="toc"]').text()).not.toContain('Alpha');
  });

  it('highlights the active heading after a table-of-contents jump', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const betaLink = wrapper.findAll('.toc-link').find((link) => link.text() === 'Beta');
    await betaLink?.trigger('click');

    expect(betaLink?.classes()).toContain('active');
  });

  it('jumps from the table of contents using preview-relative heading positions', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(editor, 1200, 200);
    setScrollMetrics(preview, 2200, 200);
    preview.scrollTop = 0;
    const scrollTo = vi.spyOn(preview, 'scrollTo');
    setPreviewSourceLineGeometry(preview, 500, {
      1: 20,
      3: 80,
      5: 120,
      7: 160,
      9: 210,
      11: 260,
    });

    const betaLink = wrapper.findAll('.toc-link').find((link) => link.text() === 'Beta');
    await betaLink?.trigger('click');

    expect(scrollTo).toHaveBeenCalledWith({ top: 144, behavior: 'instant' });
    expect(preview.scrollTop).toBe(144);
    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 22.4;
    expect(editor.scrollTop).toBeCloseTo(6 * lineHeight);
  });

  it('keeps the clicked adjacent heading active instead of the next one', async () => {
    const adjacentHeadingsFile = {
      path: '/docs/adjacent-headings.md',
      name: 'adjacent-headings.md',
      content: [
        '# Honeywell',
        '',
        '## 3Top:',
        '',
        '3top content',
        '',
        '## SpaceBuilder:',
        '',
        'spacebuilder content',
      ].join('\n'),
      size: 256,
      modifiedAt: new Date('2026-06-08T04:34:00.000Z').getTime(),
    };
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue(adjacentHeadingsFile);
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValue(adjacentHeadingsFile);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(preview, 2200, 600);
    preview.scrollTop = 0;

    const threeTopHeading = preview.querySelector<HTMLElement>('[id="3top"]');
    const spaceBuilderHeading = preview.querySelector<HTMLElement>('[id="spacebuilder"]');
    expect(threeTopHeading).toBeTruthy();
    expect(spaceBuilderHeading).toBeTruthy();

    setElementTop(preview, 500);
    setElementTop(threeTopHeading!, 900);
    setElementTop(spaceBuilderHeading!, 1020);

    const threeTopLink = wrapper.findAll('.toc-link').find((link) => link.text() === '3Top:');
    await threeTopLink?.trigger('click');
    await nextTick();

    expect(preview.scrollTop).toBe(384);
    expect(threeTopLink?.classes()).toContain('active');
    expect(wrapper.findAll('.toc-link').find((link) => link.text() === 'SpaceBuilder:')?.classes()).not.toContain('active');
  });

  it('does not let stale editor cursor overwrite toc jump highlight', async () => {
    const adjacentHeadingsFile = {
      path: '/docs/toc-race.md',
      name: 'toc-race.md',
      content: [
        '# Doc',
        '',
        '## Bug 表',
        '',
        'bug content',
        '',
        '## Code Agent 需求表',
        '',
        'agent content',
      ].join('\n'),
      size: 256,
      modifiedAt: new Date('2026-06-08T04:34:00.000Z').getTime(),
    };
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValue(adjacentHeadingsFile);
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValue(adjacentHeadingsFile);

    const cursorPosition = { column: 1, lineNumber: 3 };
    const setCursorPosition = vi.fn((position: { column: number; lineNumber: number }) => {
      cursorPosition.lineNumber = position.lineNumber;
      cursorPosition.column = position.column;
    });
    const EditorStub = defineComponent({
      name: 'MarkdownMonacoEditor',
      props: {
        modelValue: {
          type: String,
          default: '',
        },
      },
      emits: ['focus-line-change', 'scroll', 'update:modelValue', 'paste'],
      setup(props, { expose, emit }) {
        const element = ref<HTMLTextAreaElement | null>(null);
        expose({
          focus: vi.fn(),
          getCursorPosition: vi.fn(() => ({ ...cursorPosition })),
          getElement: vi.fn(() => element.value),
          getLineScrollTop: vi.fn(() => null),
          getMaxScrollTop: vi.fn(() => 1200),
          getScrollTop: vi.fn(() => element.value?.scrollTop ?? 0),
          getSelectionRange: vi.fn(() => ({ end: 0, start: 0 })),
          redo: vi.fn(),
          setCursorPosition,
          setScrollTop: vi.fn((value: number) => {
            if (element.value) {
              element.value.scrollTop = value;
            }
          }),
          setSelectionRange: vi.fn(),
          undo: vi.fn(),
        });
        return () => h('textarea', {
          ref: element,
          class: 'source-editor',
          'data-testid': 'editor',
          value: props.modelValue,
          onFocus: () => emit('focus-line-change'),
        });
      },
    });

    const wrapper = mountApp(App, {
      global: {
        stubs: {
          MarkdownMonacoEditor: EditorStub,
        },
      },
    });
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();

    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]').element;
    setScrollMetrics(preview, 2200, 600);
    preview.scrollTop = 0;

    const codeAgentLink = wrapper.findAll('.toc-link').find((link) => link.text() === 'Code Agent 需求表');
    const bugLink = wrapper.findAll('.toc-link').find((link) => link.text() === 'Bug 表');
    expect(codeAgentLink).toBeTruthy();
    expect(bugLink).toBeTruthy();

    const bugHeading = preview.querySelector<HTMLElement>(`[id="${bugLink!.attributes('data-toc-id')}"]`);
    const codeAgentHeading = preview.querySelector<HTMLElement>(`[id="${codeAgentLink!.attributes('data-toc-id')}"]`);
    expect(bugHeading).toBeTruthy();
    expect(codeAgentHeading).toBeTruthy();

    setElementTop(preview, 500);
    setElementTop(bugHeading!, 820);
    setElementTop(codeAgentHeading!, 960);

    await codeAgentLink!.trigger('click');
    await wrapper.find('[data-testid="editor"]').trigger('focus');
    await nextTick();
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });

    expect(setCursorPosition).toHaveBeenCalledWith(expect.objectContaining({
      lineNumber: Number(codeAgentHeading!.dataset.sourceLine),
      column: 1,
    }));
    expect(codeAgentLink?.classes()).toContain('active');
    expect(bugLink?.classes()).not.toContain('active');
  });

  it('opens a recent file and moves it to the front of the LRU list', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(recentFile.path);
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', recentFile.content);
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({ recentFiles: [recentFile.path, openFile.path] }),
    );
  });

  it('deduplicates recent file options and exposes full paths as hover titles', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [
        '/docs/kv_curls.md',
        '/docs/other.md',
        'file:///docs/kv_curls.md',
        '/docs/remote image.md',
        '/DOCS/REMOTE IMAGE.md',
      ],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="recent-files"]').trigger('click');
    await nextTick();

    const options = wrapper.findAll('.recent-file-row')
      .map((row) => ({
        text: row.find('.recent-file-open').text(),
        title: row.attributes('title'),
      }));

    expect(options.filter((option) => option.text === 'kv_curls.md')).toHaveLength(1);
    expect(options.filter((option) => option.text === 'remote image.md')).toHaveLength(1);
    expect(options).toContainEqual(expect.objectContaining({
      text: 'kv_curls.md',
      title: '/docs/kv_curls.md',
    }));
  });

  it('disambiguates recent file options that share the same file name', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [
        '/projects/alpha/remote image.md',
        '/projects/beta/remote image.md',
        '/projects/alpha/finder launch.md',
        '/projects/beta/finder launch.md',
      ],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="recent-files"]').trigger('click');
    await nextTick();

    const optionLabels = wrapper.findAll('.recent-file-open')
      .map((option) => option.text());

    expect(optionLabels).toContain('remote image.md (alpha)');
    expect(optionLabels).toContain('remote image.md (beta)');
    expect(optionLabels).toContain('finder launch.md (alpha)');
    expect(optionLabels).toContain('finder launch.md (beta)');
  });

  it('shows up to 200 recent files and filters them by name or path', async () => {
    const recentFiles = Array.from({ length: 205 }, (_, index) => `/docs/folder-${index}/note-${index}.md`);
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: null, tabs: [], activeTabId: null, recentFiles,
      scrollTop: 0, tocWidth: 260, editorWidth: 560,
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="recent-files"]').trigger('click');
    await nextTick();

    expect(wrapper.findAll('.recent-file-row')).toHaveLength(200);
    const search = wrapper.find('[data-testid="recent-files-search"]');
    await search.setValue('folder-');
    expect(wrapper.findAll('.recent-file-row')).toHaveLength(199);
    expect(wrapper.findAll('.recent-file-row').map((row) => row.attributes('title')))
      .toContain('/docs/folder-48/note-48.md');
  });

  it('removes a recent file from the custom recent menu without opening it', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="recent-files"]').trigger('click');
    await nextTick();
    const row = wrapper.findAll('.recent-file-row').find((item) => item.text().includes(recentFile.name));
    expect(row).toBeTruthy();

    await row!.find('.recent-file-delete').trigger('click');
    await nextTick();

    expect(window.markdownBridge?.readMarkdownFile).not.toHaveBeenCalledWith(recentFile.path);
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ recentFiles: [openFile.path] }),
    );
    expect(wrapper.findAll('.recent-file-row').some((item) => item.text().includes(recentFile.name))).toBe(false);
  });

  it('keeps an open file in the recent menu when delete is clicked', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="recent-files"]').trigger('click');
    await nextTick();
    const row = wrapper.findAll('.recent-file-row').find((item) => item.text().includes(openFile.name));
    expect(row).toBeTruthy();

    await row!.find('.recent-file-delete').trigger('click');
    await nextTick();

    const savedSession = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSession?.recentFiles).toContain(openFile.path);
    expect(wrapper.findAll('.recent-file-row').some((item) => item.text().includes(openFile.name))).toBe(true);
  });

  it('removes an unreadable recent file by normalized path', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [
        'file:///docs/recent.md',
        secondFile.path,
      ],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockImplementation(async (filePath: string) => {
      if (filePath === recentFile.path) {
        throw new Error('missing');
      }
      return {
        ...(filePath === secondFile.path ? secondFile : openFile),
        path: filePath,
        name: filePath.split('/').pop() ?? 'file.md',
      };
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);

    const savedSession = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSession?.recentFiles).toContain(secondFile.path);
    expect(savedSession?.recentFiles).not.toContain(recentFile.path);
  });

  it('opens different files in tabs and switches between them', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);

    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tab-recent.md"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="tab-readme.md"]').attributes('title')).toContain(`${expectedShortcut('1')} 切换到此标签页`);
    expect(wrapper.get('[data-testid="tab-recent.md"]').attributes('title')).toContain(`${expectedShortcut('2')} 切换到此标签页`);
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', recentFile.content);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', metaKey: true }));
    await vi.dynamicImportSettled();
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', openFile.content);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }));
    await vi.dynamicImportSettled();
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', recentFile.content);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');

    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', openFile.content);
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        activeTabId: openFile.path.startsWith('/') ? `file:${openFile.path}` : expect.any(String),
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path }),
          expect.objectContaining({ filePath: recentFile.path }),
        ]),
        fileScrollPositions: [
          expect.objectContaining({ filePath: openFile.path }),
          expect.objectContaining({ filePath: recentFile.path }),
        ],
      }),
    );
  });

  it('restores multiple tabs from the saved session', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: secondFile.path,
      tabs: [
        { id: `file:${openFile.path}`, filePath: openFile.path, name: openFile.name, scrollTop: 10 },
        { id: `file:${secondFile.path}`, filePath: secondFile.path, name: secondFile.name, scrollTop: 24 },
      ],
      activeTabId: `file:${secondFile.path}`,
      recentFiles: [secondFile.path, openFile.path],
      scrollTop: 24,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(openFile.path);
    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(secondFile.path);
    expect(window.markdownBridge?.readLastMarkdownFile).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tab-second.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', secondFile.content);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeTabId: `file:${openFile.path}`,
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path, scrollTop: 10 }),
          expect.objectContaining({ filePath: secondFile.path, scrollTop: 24 }),
        ]),
      }),
    );
  });

  it('retries one failed tab read before dropping it during session restore', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: secondFile.path,
      tabs: [
        { id: `file:${openFile.path}`, filePath: openFile.path, name: openFile.name, scrollTop: 10 },
        { id: `file:${secondFile.path}`, filePath: secondFile.path, name: secondFile.name, scrollTop: 24 },
      ],
      activeTabId: `file:${secondFile.path}`,
      recentFiles: [secondFile.path, openFile.path],
      scrollTop: 24,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockImplementation(async (filePath: string) => {
      if (filePath === secondFile.path && vi.mocked(window.markdownBridge!.readMarkdownFile).mock.calls
        .filter(([calledPath]) => calledPath === secondFile.path).length === 1) {
        throw new Error('Temporary file read failure');
      }
      return { ...(filePath === secondFile.path ? secondFile : openFile), path: filePath };
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledTimes(3));

    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tab-second.md"]').exists()).toBe(true);
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: openFile.path }),
        expect.objectContaining({ filePath: secondFile.path }),
      ]) }),
    );
  });

  it('keeps an unreadable saved tab in the session so a later launch can retry it', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [
        { id: `file:${openFile.path}`, filePath: openFile.path, name: openFile.name, scrollTop: 10 },
        { id: `file:${secondFile.path}`, filePath: secondFile.path, name: secondFile.name, scrollTop: 24 },
      ],
      activeTabId: `file:${openFile.path}`,
      recentFiles: [openFile.path, secondFile.path],
      scrollTop: 10,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockImplementation(async (filePath: string) => {
      if (filePath === secondFile.path) throw new Error('File temporarily unavailable');
      return { ...openFile, path: filePath };
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(window.markdownBridge?.saveSession).toHaveBeenCalled());

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: openFile.path }),
        expect.objectContaining({ filePath: secondFile.path }),
      ]) }),
    );

    await wrapper.find('[data-testid="close-tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: [] }),
    );
  });

  it('adds restored open tabs back to recent files when they are missing', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: secondFile.path,
      tabs: [
        { id: `file:${openFile.path}`, filePath: openFile.path, name: openFile.name, scrollTop: 10 },
        { id: `file:${secondFile.path}`, filePath: secondFile.path, name: secondFile.name, scrollTop: 24 },
      ],
      activeTabId: `file:${secondFile.path}`,
      recentFiles: [],
      scrollTop: 24,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);

    const savedSession = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSession?.recentFiles).toEqual(expect.arrayContaining([openFile.path, secondFile.path]));
  });

  it('restores editor, preview, and table-of-contents scroll independently when switching tabs', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: secondFile.path,
      tabs: [
        {
          id: `file:${openFile.path}`,
          filePath: openFile.path,
          name: openFile.name,
          scrollTop: 333,
          editorScrollTop: 111,
          previewScrollTop: 333,
          tocScrollTop: 55,
        },
        {
          id: `file:${secondFile.path}`,
          filePath: secondFile.path,
          name: secondFile.name,
          scrollTop: 24,
          editorScrollTop: 24,
          previewScrollTop: 24,
          tocScrollTop: 0,
        },
      ],
      activeTabId: `file:${secondFile.path}`,
      recentFiles: [secondFile.path, openFile.path],
      scrollTop: 24,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'split',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.scrollTop).toBe(111);
    expect(wrapper.find<HTMLElement>('[data-testid="preview"]').element.scrollTop).toBe(333);
    expect(wrapper.find<HTMLElement>('.toc-content').element.scrollTop).toBe(55);
  });

  it('restores each tab cursor and table-of-contents selection without cross-tab state leakage', async () => {
    const otherFile = {
      path: '/docs/other.md',
      name: 'other.md',
      content: '# Other\n\n## Gamma\n\nother body',
    };
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValue(otherFile);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const firstEditor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    await wrapper.findAll('.toc-link').find((link) => link.text() === 'Beta')!.trigger('click');
    await nextTick();
    const firstCursorOffset = offsetForLineColumn(openFile.content, 9, 4);
    firstEditor.element.focus();
    firstEditor.element.setSelectionRange(firstCursorOffset, firstCursorOffset);
    await firstEditor.trigger('select');
    await nextTick();

    await wrapper.find('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const secondEditor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    await wrapper.findAll('.toc-link').find((link) => link.text() === 'Gamma')!.trigger('click');
    await nextTick();
    const secondCursorOffset = offsetForLineColumn(otherFile.content, 4, 3);
    secondEditor.element.focus();
    secondEditor.element.setSelectionRange(secondCursorOffset, secondCursorOffset);
    await secondEditor.trigger('select');
    await nextTick();
    expect(secondEditor.element.selectionStart).toBe(secondCursorOffset);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();
    const savedSessionBeforeSwitch = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSessionBeforeSwitch?.tabs).toEqual(expect.arrayContaining([
      expect.objectContaining({
        filePath: openFile.path,
        cursorPosition: { lineNumber: 9, column: 4 },
        activeHeadingId: 'beta',
      }),
    ]));
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.selectionStart).toBe(firstCursorOffset);
    expect(wrapper.findAll('.toc-link').find((link) => link.text() === 'Beta')?.classes()).toContain('active');

    await wrapper.find('[data-testid="tab-other.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.selectionStart).toBe(secondCursorOffset);
    expect(wrapper.findAll('.toc-link').find((link) => link.text() === 'Gamma')?.classes()).toContain('active');
    wrapper.unmount();
  });

  it('keeps edit, preview, and fullscreen view state isolated per tab', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await wrapper.find('[data-testid="toggle-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(wrapper.classes()).not.toContain('reader-mode');

    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await wrapper.find('[data-testid="fullscreen-preview"]').trigger('click');
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).toContain('preview-fullscreen');

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-fullscreen');

    await wrapper.find('[data-testid="tab-recent.md"]').trigger('click');
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).toContain('preview-fullscreen');
    expect(window.markdownBridge?.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tabs: expect.arrayContaining([
          expect.objectContaining({
            filePath: openFile.path,
            viewMode: 'editor',
            previewFullscreen: false,
          }),
          expect.objectContaining({
            filePath: recentFile.path,
            viewMode: 'preview',
            previewFullscreen: true,
          }),
        ]),
      }),
    );
  });

  it('keeps editor width isolated per tab', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [
        {
          id: `file:${openFile.path}`,
          filePath: openFile.path,
          name: openFile.name,
          scrollTop: 0,
          viewMode: 'split',
          editorWidth: 700,
        },
        {
          id: `file:${secondFile.path}`,
          filePath: secondFile.path,
          name: secondFile.name,
          scrollTop: 0,
          viewMode: 'split',
          editorWidth: 900,
        },
      ],
      activeTabId: `file:${openFile.path}`,
      recentFiles: [openFile.path, secondFile.path],
      scrollTop: 0,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'split',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const workspace = wrapper.find<HTMLElement>('.workspace');
    expect(workspace.element.style.gridTemplateColumns).toContain('700px');

    await wrapper.find('[data-testid="tab-second.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('.workspace').element.style.gridTemplateColumns).toContain('900px');

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('.workspace').element.style.gridTemplateColumns).toContain('700px');
  });

  it('falls back to default editor width for tabs without a saved width', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [
        {
          id: `file:${openFile.path}`,
          filePath: openFile.path,
          name: openFile.name,
          scrollTop: 0,
          viewMode: 'split',
          editorWidth: 700,
        },
        {
          id: `file:${secondFile.path}`,
          filePath: secondFile.path,
          name: secondFile.name,
          scrollTop: 0,
          viewMode: 'split',
        },
      ],
      activeTabId: `file:${openFile.path}`,
      recentFiles: [openFile.path, secondFile.path],
      scrollTop: 0,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'split',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find<HTMLElement>('.workspace').element.style.gridTemplateColumns).toContain('700px');

    await wrapper.find('[data-testid="tab-second.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.find<HTMLElement>('.workspace').element.style.gridTemplateColumns).toContain('640px');
  });

  it('shows editor line and cursor position in the editor status bar', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    const offset = offsetForLineColumn(openFile.content, 3, 2);
    editor.element.setSelectionRange(offset, offset);
    await editor.trigger('select');
    await nextTick();

    expect(wrapper.find('[data-testid="editor-statusbar"]').text()).toContain('共 14 行');
    expect(wrapper.find('[data-testid="editor-statusbar"]').text()).toContain('第 3 行，第 2 列');
  });

  it('shows file size and last modified time in the editor status bar', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const statusbarText = wrapper.find('[data-testid="editor-statusbar"]').text();

    expect(statusbarText).toContain('1.5 KB');
    expect(statusbarText).toContain('最后更新');
    expect(statusbarText).toContain('2026-06-08');
  });

  it('restores recently remembered scroll positions when reopening files', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [recentFile.path],
      fileScrollPositions: [
        { filePath: recentFile.path, scrollTop: 77, updatedAt: 1 },
      ],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await openRecentFileFromMenu(wrapper, recentFile.name);

    expect(wrapper.find<HTMLElement>('[data-testid="preview"]').element.scrollTop).toBe(77);
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        fileScrollPositions: expect.arrayContaining([
          expect.objectContaining({ filePath: recentFile.path, scrollTop: 77 }),
        ]),
      }),
    );
  });

  it('restores saved tabs before opening a launch file', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: secondFile.path,
      tabs: [
        { id: `file:${openFile.path}`, filePath: openFile.path, name: openFile.name, scrollTop: 10 },
        { id: `file:${secondFile.path}`, filePath: secondFile.path, name: secondFile.name, scrollTop: 24 },
      ],
      activeTabId: `file:${secondFile.path}`,
      recentFiles: [secondFile.path, openFile.path],
      scrollTop: 24,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.takeLaunchMarkdownFile).mockResolvedValue({
      file: recentFile,
      external: true,
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tab-second.md"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tab-recent.md"]').exists()).toBe(true);
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeTabId: `file:${recentFile.path}`,
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path }),
          expect.objectContaining({ filePath: secondFile.path }),
          expect.objectContaining({ filePath: recentFile.path }),
        ]),
      }),
    );
  });

  it('persists tab order when tabs are moved', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);

    const dragged = { value: '' };
    const dataTransfer = {
      effectAllowed: '',
      setData: vi.fn((_type: string, value: string) => {
        dragged.value = value;
      }),
      getData: vi.fn(() => dragged.value),
    };

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('dragstart', { dataTransfer });
    await wrapper.find('[data-testid="tab-recent.md"]').trigger('drop', { dataTransfer });

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tabs: [
          expect.objectContaining({ filePath: recentFile.path }),
          expect.objectContaining({ filePath: openFile.path }),
        ],
      }),
    );
  });

  it('closes the app when the final clean tab closes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="close-tab-readme.md"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({ tabs: [], activeTabId: null, filePath: null }),
    );
    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('persists remaining tabs when a non-final tab closes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="close-tab-recent.md"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activeTabId: `file:${openFile.path}`,
        tabs: [
          expect.objectContaining({ filePath: openFile.path }),
        ],
      }),
    );
  });

  it('writes the full tab list synchronously when opening another file', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: openFile.path }),
        expect.objectContaining({ filePath: recentFile.path }),
      ]) }),
    );
  });

  it('asks before closing a dirty tab through the native close command', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    vi.mocked(window.markdownBridge!.saveMarkdownFile).mockClear();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    menuCallbacks[0]?.('close-tab');
    await nextTick();

    expect(wrapper.find('[data-testid="close-confirm-modal"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="close-confirm-modal"]').text()).toContain('readme.md 有未保存修改');

    await wrapper.find('[data-testid="close-cancel"]').trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="close-confirm-modal"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);

    menuCallbacks[0]?.('close-tab');
    await nextTick();
    await wrapper.find('[data-testid="close-discard-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).not.toHaveBeenCalled();
    expect(window.markdownBridge?.confirmCloseSync).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-recent.md"]').exists()).toBe(true);
  });

  it('saves a dirty tab before closing it through the native close command', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="tab-readme.md"]').trigger('click');
    vi.mocked(window.markdownBridge!.saveMarkdownFile).mockClear();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    menuCallbacks[0]?.('close-tab');
    await nextTick();
    await wrapper.find('[data-testid="close-save-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalledWith(openFile.path, '# Changed');
    expect(window.markdownBridge?.confirmCloseSync).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-recent.md"]').exists()).toBe(true);
  });

  it('saves all tabs synchronously before the window unloads', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await openRecentFileFromMenu(wrapper, recentFile.name);
    window.dispatchEvent(new Event('beforeunload'));

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({
        activeTabId: `file:${recentFile.path}`,
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path }),
          expect.objectContaining({ filePath: recentFile.path }),
        ]),
      }),
    );
  });

  it('asks how to handle dirty tabs before the app closes', async () => {
    const closeCallbacks: Array<() => void> = [];
    vi.mocked(window.markdownBridge!.onCloseRequest).mockImplementation((callback) => {
      closeCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    closeCallbacks[0]?.();
    await nextTick();

    expect(wrapper.find('[data-testid="close-confirm-modal"]').exists()).toBe(true);

    await wrapper.find('[data-testid="close-save-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalledWith(openFile.path, '# Changed');
    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('can discard dirty tabs before the app closes', async () => {
    const closeCallbacks: Array<() => void> = [];
    vi.mocked(window.markdownBridge!.onCloseRequest).mockImplementation((callback) => {
      closeCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    closeCallbacks[0]?.();
    await nextTick();

    await wrapper.find('[data-testid="close-discard-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).not.toHaveBeenCalled();
    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('keeps every open file tab when discarding edits before closing the app', async () => {
    const closeCallbacks: Array<() => void> = [];
    vi.mocked(window.markdownBridge!.onCloseRequest).mockImplementation((callback) => {
      closeCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="editor"]').setValue('# Changed');

    closeCallbacks[0]?.();
    await nextTick();
    await wrapper.find('[data-testid="close-discard-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: openFile.path }),
          expect.objectContaining({ filePath: recentFile.path }),
        ]),
      }),
    );
    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('saves all dirty documents and keeps all open file tabs when closing the app', async () => {
    const closeCallbacks: Array<() => void> = [];
    vi.mocked(window.markdownBridge!.onCloseRequest).mockImplementation((callback) => {
      closeCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await openRecentFileFromMenu(wrapper, recentFile.name);
    await wrapper.find('[data-testid="editor"]').setValue('# Changed');

    closeCallbacks[0]?.();
    await nextTick();
    await wrapper.find('[data-testid="close-save-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalledWith(recentFile.path, '# Changed');
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: openFile.path }),
        expect.objectContaining({ filePath: recentFile.path }),
      ]) }),
    );
    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('closes from a stale close dialog after dirty tabs were saved elsewhere', async () => {
    const closeCallbacks: Array<() => void> = [];
    vi.mocked(window.markdownBridge!.onCloseRequest).mockImplementation((callback) => {
      closeCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    closeCallbacks[0]?.();
    await nextTick();
    expect(wrapper.find('[data-testid="close-confirm-modal"]').exists()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="close-confirm-modal"]').text()).toContain('0 个文件');
    await wrapper.find('[data-testid="close-save-all"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.confirmCloseSync).toHaveBeenCalled();
  });

  it('opens a dropped markdown file', async () => {
    const droppedPath = '/docs/dropped.md';
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('main').trigger('drop', {
      dataTransfer: {
        files: [{ name: 'dropped.md', path: droppedPath }],
      },
    });
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(droppedPath);
  });

  it('expands and collapses the whole table of contents', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="expand-toc"]').attributes('aria-label')).toBe('展开全部标题');
    expect(wrapper.find('[data-testid="collapse-toc"]').attributes('aria-label')).toBe('收起全部标题');

    await wrapper.find('[data-testid="collapse-toc"]').trigger('click');
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('Title');
    expect(wrapper.find('[data-testid="toc"]').text()).not.toContain('Alpha');
    expect(wrapper.find('[data-testid="toc"]').text()).not.toContain('Beta');

    await wrapper.find('[data-testid="expand-toc"]').trigger('click');
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('Alpha');
    expect(wrapper.find('[data-testid="toc"]').text()).toContain('Beta');
  });

  it('expands and collapses the table of contents sidebar', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="toggle-toc-panel"]').attributes('aria-label')).toBe('收起目录侧栏');

    await wrapper.find('[data-testid="toggle-toc-panel"]').trigger('click');
    await nextTick();

    expect(wrapper.classes()).toContain('toc-collapsed');
    expect(wrapper.find('[data-testid="toggle-toc-panel"]').attributes('aria-label')).toBe('展开目录侧栏');
    expect(wrapper.find('.workspace').attributes('style')).toContain('44px 0px');

    await wrapper.find('[data-testid="toggle-toc-panel"]').trigger('click');
    await nextTick();

    expect(wrapper.classes()).not.toContain('toc-collapsed');
    expect(wrapper.find('.workspace').attributes('style')).toContain('300px 6px');
  });

  it('switches to the workspace file tree and opens a selected document', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="sidebar-files-tab"]').trigger('click');
    await nextTick();

    expect(wrapper.get('[data-testid="sidebar-heading"]').text()).toBe('文档目录');
    await wrapper.get('[data-testid="choose-workspace-folder"]').trigger('click');
    await nextTick();
    expect(window.markdownBridge?.chooseDirectory).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain('readme.md');

    await wrapper.get('[aria-label="展开文件夹 docs"]').trigger('click');
    await nextTick();
    expect(window.markdownBridge?.listDirectory).toHaveBeenCalledWith('/workspace', '/workspace/docs');
    await wrapper.get('[data-testid="workspace-file-/workspace/docs/guide.md"]').trigger('click');
    await nextTick();
    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith('/workspace/docs/guide.md');
    expect(wrapper.get('[data-testid="editor"]').element).toHaveProperty('value', '# Title\n\n## Alpha\n\nhello alpha\n\n## Beta\n\nhello beta\n\n```mermaid\ngraph TD\nA-->B\n```');
  });

  it('selects a workspace file on right-click and renames it from its context menu', async () => {
    const listDirectory = vi.mocked(window.markdownBridge!.listDirectory!);
    let renamed = false;
    listDirectory.mockImplementation(async (_rootPath: string, directoryPath: string) => {
      if (directoryPath === '/workspace/docs') return [];
      return renamed
        ? [{ name: 'renamed.md', path: '/workspace/renamed.md', isDirectory: false, size: 500, modifiedAt: 10 }]
        : [
            { name: 'docs', path: '/workspace/docs', isDirectory: true, size: null, modifiedAt: 30 },
            { name: 'readme.md', path: '/workspace/readme.md', isDirectory: false, size: 500, modifiedAt: 10 },
          ];
    });
    vi.mocked(window.markdownBridge!.renameMarkdownFile).mockImplementationOnce(async (_filePath, newName) => {
      renamed = true;
      return { ...openFile, path: `/workspace/${newName}`, name: newName };
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.get('[data-testid="sidebar-files-tab"]').trigger('click');
    await wrapper.get('[data-testid="choose-workspace-folder"]').trigger('click');

    const file = wrapper.get('[data-testid="workspace-file-/workspace/readme.md"]');
    await file.trigger('contextmenu', { clientX: 90, clientY: 70 });

    expect(file.classes()).toContain('selected');
    expect(wrapper.get('[data-testid="workspace-file-context-menu"]').isVisible()).toBe(true);
    await wrapper.get('[data-testid="workspace-file-rename"]').trigger('click');
    await wrapper.get('[data-testid="rename-file-input"]').setValue('renamed.md');
    await wrapper.get('[data-testid="rename-file-form"]').trigger('submit');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge!.renameMarkdownFile).toHaveBeenCalledWith('/workspace/readme.md', 'renamed.md');
    expect(wrapper.find('[data-testid="workspace-file-/workspace/readme.md"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="workspace-file-/workspace/renamed.md"]').exists()).toBe(true);
  });

  it('persists the selected workspace and file-tree view across app restarts', async () => {
    const firstRun = mountApp(App);
    await vi.dynamicImportSettled();
    await firstRun.get('[data-testid="sidebar-files-tab"]').trigger('click');
    await firstRun.get('[data-testid="choose-workspace-folder"]').trigger('click');
    await firstRun.get('[data-testid="workspace-filter-folders"]').trigger('click');
    await firstRun.get('[data-testid="workspace-sort-modifiedAt"]').trigger('click');
    await firstRun.get('[data-testid="workspace-sort-direction"]').trigger('click');

    expect(window.localStorage.getItem('markdown-editor.workspace-path')).toBe('/workspace');
    expect(window.localStorage.getItem('markdown-editor.sidebar-view')).toBe('files');
    expect(window.localStorage.getItem('markdown-editor.workspace-preferences')).toBe(
      '{"kind":"folders","sortBy":"modifiedAt","direction":"asc"}',
    );
    firstRun.unmount();

    const restarted = mountApp(App);
    await vi.waitFor(() => expect(window.markdownBridge?.listDirectory).toHaveBeenCalledWith('/workspace', '/workspace'));
    expect(restarted.get('[data-testid="sidebar-files-tab"]').attributes('aria-pressed')).toBe('true');
    expect(restarted.get('[data-testid="workspace-filter-folders"]').attributes('aria-pressed')).toBe('true');
    expect(restarted.get('[data-testid="workspace-sort-modifiedAt"]').attributes('aria-pressed')).toBe('true');
    expect(restarted.get('[data-testid="workspace-sort-direction"]').attributes('aria-label')).toBe('升序排列');
  });

  it('switches the directory search between names and nested document content', async () => {
    const listDirectory = vi.mocked(window.markdownBridge!.listDirectory!);
    const guide = { name: 'guide.md', path: '/workspace/docs/guide.md', isDirectory: false, size: 100, modifiedAt: 20 };
    const listEntries = listDirectory.getMockImplementation()!;
    listDirectory.mockImplementation((root, directory, query) =>
      directory === '/workspace/docs' && query === 'readme'
        ? Promise.resolve([{ ...guide, contentMatch: 'match' }])
        : listEntries(root, directory),
    );

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.get('[data-testid="sidebar-files-tab"]').trigger('click');
    await wrapper.get('[data-testid="choose-workspace-folder"]').trigger('click');
    await wrapper.get('[data-testid="workspace-filter-folders"]').trigger('click');

    const search = wrapper.get('[data-testid="workspace-search"]');
    const contentToggle = wrapper.get('[data-testid="workspace-search-content"]');
    await search.setValue('readme');
    await contentToggle.trigger('click');
    expect(contentToggle.attributes('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(wrapper.text()).toContain('guide.md'));
    expect(wrapper.find('[data-testid="workspace-file-/workspace/readme.md"]').exists()).toBe(false);
    expect(listDirectory).toHaveBeenCalledWith('/workspace', '/workspace/docs', 'readme');

    await wrapper.get('[data-testid="workspace-file-/workspace/docs/guide.md"]').trigger('click');
    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(guide.path);

    await contentToggle.trigger('click');
    await wrapper.get('[data-testid="workspace-filter-all"]').trigger('click');
    await vi.waitFor(() => expect(wrapper.find('[data-testid="workspace-file-/workspace/readme.md"]').exists()).toBe(true));
    expect(wrapper.find('[data-testid="workspace-file-/workspace/docs/guide.md"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('searches nested files and filters or sorts the workspace tree', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.get('[data-testid="sidebar-files-tab"]').trigger('click');
    await wrapper.get('[data-testid="choose-workspace-folder"]').trigger('click');
    await wrapper.get('[data-testid="workspace-search"]').setValue('guide');
    await vi.waitFor(() => expect(wrapper.text()).toContain('guide.md'), { timeout: 3000 });
    expect(window.markdownBridge?.listDirectory).toHaveBeenCalledWith('/workspace', '/workspace/docs');

    await wrapper.get('[data-testid="workspace-search"]').setValue('');
    await wrapper.get('[data-testid="workspace-filter-folders"]').trigger('click');
    expect(wrapper.find('[data-testid="workspace-file-/workspace/docs"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="workspace-file-/workspace/readme.md"]').exists()).toBe(false);

    await wrapper.get('[data-testid="workspace-filter-all"]').trigger('click');
    await wrapper.get('[data-testid="workspace-sort-size"]').trigger('click');
    expect(wrapper.get('[data-testid="workspace-sort-size"]').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('[data-testid="workspace-sort-name"]').attributes('aria-pressed')).toBe('false');
    expect(wrapper.get('[data-testid="workspace-sort-direction"]').attributes('aria-label')).toBe('降序排列');
    await wrapper.get('[data-testid="workspace-sort-direction"]').trigger('click');
    expect(wrapper.get('[data-testid="workspace-sort-direction"]').attributes('aria-label')).toBe('升序排列');

    await wrapper.get('[data-testid="workspace-sort-name"]').trigger('click');
    expect(wrapper.get('[data-testid="workspace-sort-name"]').attributes('aria-pressed')).toBe('true');
  });

  it('replaces all source matches in the editor', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    await nextTick();

    await wrapper.find('[data-testid="editor-search"]').setValue('HELLO');
    await wrapper.find('[data-testid="editor-replace"]').setValue('hi');
    await wrapper.find('[data-testid="replace-all"]').trigger('click');

    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('hi alpha');
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('hi beta');
  });

  it('shows and hides source search from keyboard shortcuts', async () => {
    const wrapper = mountApp(App, { attachTo: document.body });
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="editor-search"]').exists()).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    await nextTick();

    const searchInput = wrapper.find<HTMLInputElement>('[data-testid="editor-search"]');
    expect(searchInput.exists()).toBe(true);
    expect(document.activeElement).toBe(searchInput.element);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();

    expect(wrapper.find('[data-testid="editor-search"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('routes the source editor find shortcut to the custom search bar', async () => {
    const wrapper = mountApp(App, { attachTo: document.body });
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      key: 'f',
    });
    editor.dispatchEvent(event);
    await nextTick();

    const searchInput = wrapper.find<HTMLInputElement>('[data-testid="editor-search"]');
    expect(event.defaultPrevented).toBe(true);
    expect(searchInput.exists()).toBe(true);
    expect(document.activeElement).toBe(searchInput.element);
    wrapper.unmount();
  });

  it('uses the selected source text when opening search from the editor shortcut', async () => {
    const wrapper = mountApp(App, { attachTo: document.body });
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const selectedText = 'Beta';
    const start = openFile.content.indexOf(selectedText);
    editor.setSelectionRange(start, start + selectedText.length);
    editor.dispatchEvent(new Event('select', { bubbles: true }));

    const event = new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      key: 'f',
    });
    editor.dispatchEvent(event);
    await nextTick();

    const searchInput = wrapper.find<HTMLInputElement>('[data-testid="editor-search"]');
    expect(event.defaultPrevented).toBe(true);
    expect(searchInput.element.value).toBe(selectedText);
    expect(document.activeElement).toBe(searchInput.element);
    wrapper.unmount();
  });

  it('finds next and previous matches from the source search input', async () => {
    const wrapper = mountApp(App, { attachTo: document.body });
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    await nextTick();

    const searchInput = wrapper.find<HTMLInputElement>('[data-testid="editor-search"]');
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    await searchInput.setValue('HELLO');
    expect(wrapper.get('[data-testid="editor-search-status"]').text()).toBe('2 个匹配');
    searchInput.element.focus();

    await searchInput.trigger('keydown', { key: 'Enter' });
    await nextTick();

    const firstMatch = openFile.content.indexOf('hello');
    const lastMatch = openFile.content.lastIndexOf('hello');
    expect(editor.selectionStart).toBe(firstMatch);
    expect(editor.selectionEnd).toBe(firstMatch + 'hello'.length);
    expect(wrapper.findAll('.preview-search-match')).toHaveLength(2);
    expect(wrapper.find('.preview-search-match-active').text()).toBe('hello');
    expect(document.activeElement).toBe(searchInput.element);

    await searchInput.trigger('keydown', { key: 'Enter', shiftKey: true });
    await nextTick();

    expect(editor.selectionStart).toBe(lastMatch);
    expect(editor.selectionEnd).toBe(lastMatch + 'hello'.length);
    expect(wrapper.findAll('.preview-search-match')).toHaveLength(2);
    expect(wrapper.find('.preview-search-match-active').text()).toBe('hello');
    expect(document.activeElement).toBe(searchInput.element);
    wrapper.unmount();
  });

  it('searches and highlights matches while only the preview is visible', async () => {
    const wrapper = mountApp(App, { attachTo: document.body });
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('reader-mode');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }));
    await nextTick();

    const searchInput = wrapper.find<HTMLInputElement>('[data-testid="editor-search"]');
    await searchInput.setValue('hello');
    searchInput.element.focus();
    await nextTick();

    expect(wrapper.findAll('.preview-search-match')).toHaveLength(2);
    expect(wrapper.find('.preview-search-match-active').exists()).toBe(false);

    await searchInput.trigger('keydown', { key: 'Enter' });
    await nextTick();

    const firstMatch = wrapper.find<HTMLElement>('.preview-search-match-active');
    expect(firstMatch.exists()).toBe(true);
    expect(firstMatch.text()).toBe('hello');
    expect(wrapper.findAll('.preview-search-match')).toHaveLength(2);
    expect(wrapper.find('[data-testid="editor-replace"]').exists()).toBe(false);
    expect(document.activeElement).toBe(searchInput.element);

    await searchInput.trigger('keydown', { key: 'Enter', shiftKey: true });
    await nextTick();

    const previousMatch = wrapper.find<HTMLElement>('.preview-search-match-active');
    expect(previousMatch.text()).toBe('hello');
    expect(document.activeElement).toBe(searchInput.element);
    wrapper.unmount();
  });

  it('hides preview and persists the layout preference', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-preview"]').trigger('click');

    expect(wrapper.classes()).toContain('preview-hidden');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ viewMode: 'editor' }),
    );
  });

  it('keeps the split editor layout inside the viewport', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const workspaceStyle = wrapper.find('.workspace').attributes('style');
    expect(workspaceStyle).toContain('minmax(0, 640px)');
    expect(workspaceStyle).toContain('minmax(0, 1fr)');
    expect(wrapper.find('[data-testid="editor"]').attributes('wrap')).toBe('soft');
  });

  it('uses keyboard shortcuts for opening and saving files', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.openMarkdownFile).toHaveBeenCalled();
    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalled();
  });

  it('keeps cursor history for cross-line moves and updates same-line columns', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const firstOffset = offsetForLineColumn(openFile.content, 1, 3);
    const alphaColumnOffset = offsetForLineColumn(openFile.content, 3, 4);
    const alphaUpdatedOffset = offsetForLineColumn(openFile.content, 3, 7);

    editor.setSelectionRange(firstOffset, firstOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');
    editor.setSelectionRange(alphaColumnOffset, alphaColumnOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');
    editor.setSelectionRange(alphaUpdatedOffset, alphaUpdatedOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '[', ctrlKey: true }));
    await vi.dynamicImportSettled();
    expect(editor.selectionStart).toBe(firstOffset);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', ctrlKey: true }));
    await vi.dynamicImportSettled();
    expect(editor.selectionStart).toBe(alphaUpdatedOffset);
  });

  it('jumps cursor history across open files', async () => {
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce(secondFile);
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');

    let editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const firstFileOffset = offsetForLineColumn(openFile.content, 5, 3);
    editor.setSelectionRange(firstFileOffset, firstFileOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', metaKey: true }));
    await vi.dynamicImportSettled();

    editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const secondFileOffset = offsetForLineColumn(secondFile.content, 1, 4);
    editor.setSelectionRange(secondFileOffset, secondFileOffset);
    await wrapper.find('[data-testid="editor"]').trigger('keyup');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '[', ctrlKey: true }));
    await vi.dynamicImportSettled();
    editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;

    expect(editor.value).toBe(openFile.content);
    expect(editor.selectionStart).toBe(firstFileOffset);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', ctrlKey: true }));
    await vi.dynamicImportSettled();
    editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;

    expect(editor.value).toBe(secondFile.content);
    expect(editor.selectionStart).toBe(secondFileOffset);
  });

  it('zooms the preview from keyboard shortcuts and resets to 100%', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="preview-zoom-reset"]').exists()).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', metaKey: true }));
    await nextTick();

    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 1.1');
    expect(wrapper.get('[data-testid="preview-zoom-reset"]').attributes('title')).toContain('当前 110%');

    await wrapper.get('[data-testid="preview-zoom-out"]').trigger('click');
    await nextTick();

    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 1');
    expect(wrapper.find('[data-testid="preview-zoom-reset"]').exists()).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '-', metaKey: true }));
    await nextTick();

    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 0.9');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0', metaKey: true }));
    await nextTick();

    expect(wrapper.get('[data-testid="preview"]').attributes('style')).toContain('--preview-zoom: 1');
    expect(wrapper.find('[data-testid="preview-zoom-reset"]').exists()).toBe(false);
  });

  it('creates an untitled markdown tab with the new-file shortcut', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid^="tab-未命名"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', '');
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: null, content: '', viewMode: 'editor', previewFullscreen: false }),
        ]),
      }),
    );
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([expect.objectContaining({ filePath: null, content: '' })]) }),
    );
  });

  it('creates an editor-only untitled tab from the new-file button', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="new-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid^="tab-未命名"]').exists()).toBe(true);
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenCalledWith(
      expect.objectContaining({
        tabs: expect.arrayContaining([
          expect.objectContaining({ filePath: null, viewMode: 'editor', previewFullscreen: false }),
        ]),
      }),
    );
  });

  it('suggests a sanitized first-line filename when saving an untitled draft', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const content = '# abcdefghijklmnopqrstuvwxyz1234567890!!!\n正文';

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="editor"]').setValue(content);
    await wrapper.find('[data-testid="save-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFileAs).toHaveBeenCalledWith(
      content,
      'abcdefghijklmnopqrstuvwxyz1234.md',
    );
  });

  it('marks dirty tabs when their content changes', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');

    expect(wrapper.find('[data-testid="tab-readme.md"]').classes()).toContain('dirty');
    expect(wrapper.find('[data-testid="tab-readme.md"] .dirty-dot').exists()).toBe(true);
    expect(wrapper.find('.title-block strong').text()).toBe('readme.md *');
    expect(wrapper.find('.title-block span').text()).toContain('未保存');
  });

  it('does not auto-save file edits before the manual save shortcut', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    await new Promise((resolve) => window.setTimeout(resolve, 450));

    expect(window.markdownBridge?.saveMarkdownFile).not.toHaveBeenCalled();
  });

  it('supports tab context menu duplicate, copy path, reveal, save as, and copy content actions', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', {
      clientX: 80,
      clientY: 40,
    });
    expect(wrapper.find('[data-testid="tab-context-menu"]').exists()).toBe(true);

    await wrapper.find('[data-testid="tab-copy-path"]').trigger('click');
    expect(writeText).toHaveBeenCalledWith(openFile.path);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-copy-content"]').trigger('click');
    expect(writeText).toHaveBeenCalledWith(openFile.content);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-reveal-in-folder"]').trigger('click');
    expect(window.markdownBridge?.revealInFolder).toHaveBeenCalledWith(openFile.path);

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-duplicate"]').trigger('click');
    expect(wrapper.find('[data-testid="tab-readme 副本.md"]').exists()).toBe(true);

    await wrapper.find('[data-testid="tab-readme 副本.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-save-as"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.saveMarkdownFileAs).toHaveBeenCalledWith(openFile.content, 'readme 副本.md');
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: openFile.path }),
        expect.objectContaining({ filePath: '/docs/readme 副本.md' }),
      ]) }),
    );
    expect(window.markdownBridge?.saveSessionSync).not.toHaveBeenLastCalledWith(
      expect.objectContaining({ tabs: expect.arrayContaining([
        expect.objectContaining({ filePath: '/docs/readme 副本.md', id: 'file:/docs/readme.md' }),
      ]) }),
    );
  });

  it('keeps the tab context menu inside the viewport for the rightmost tab', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 400 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 300 });
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      bottom: 260,
      height: 260,
      left: 0,
      right: 220,
      top: 0,
      width: 220,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    try {
      await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', {
        clientX: 390,
        clientY: 280,
      });
      const menu = wrapper.get('[data-testid="tab-context-menu"]');
      expect(menu.attributes('style')).toContain('left: 172px');
      expect(menu.attributes('style')).toContain('top: 32px');
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight });
    }
  });

  it('creates persistent tab groups from the context menu and collapses their tabs', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-create-group"]').trigger('click');
    expect(wrapper.find('[data-testid="tab-group-dialog"]').exists()).toBe(true);
    await wrapper.find('#tab-group-name').setValue('Work');
    await wrapper.find('.tab-group-modal').trigger('submit');

    const groupHeader = wrapper.find('.tab-group');
    expect(groupHeader.text()).toContain('Work');
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
    await wrapper.find('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.find('[data-testid="tab-duplicate"]').trigger('click');
    const duplicate = wrapper.find('[data-testid="tab-readme 副本.md"]');
    const dataTransfer = { setData: vi.fn(), getData: vi.fn().mockReturnValue('draft:duplicate') };
    await duplicate.trigger('dragstart', { dataTransfer });
    await groupHeader.trigger('drop', { dataTransfer });
    expect(groupHeader.text()).toContain('2');
    await groupHeader.trigger('click');
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-readme 副本.md"]').exists()).toBe(false);
    expect(window.markdownBridge?.saveSession).toHaveBeenCalled();
    await groupHeader.trigger('click');
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
  });

  it('renames an open file from its tab context menu and preserves dirty edits and session references', async () => {
    const renamedFile = {
      ...openFile,
      path: '/docs/renamed.md',
      name: 'renamed.md',
    };
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValueOnce({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [openFile.path, recentFile.path],
      bookmarks: [{
        id: 'bookmark-1',
        tabId: `file:${openFile.path}`,
        filePath: openFile.path,
        fileName: openFile.name,
        lineNumber: 1,
        column: 1,
        excerpt: '# Readme',
        createdAt: 10,
        updatedAt: 10,
      }],
      fileEncodings: [{
        filePath: openFile.path,
        encoding: 'gbk',
        customized: true,
        updatedAt: 10,
      }],
      fileScrollPositions: [{ filePath: openFile.path, scrollTop: 42, updatedAt: 10 }],
    });
    vi.mocked(window.markdownBridge!.renameMarkdownFile).mockResolvedValueOnce(renamedFile);
    vi.mocked(window.markdownBridge!.readLastMarkdownFile).mockResolvedValueOnce({ ...openFile, encoding: 'gbk' });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.get('[data-testid="editor"]').setValue('# Unsaved edit');

    await wrapper.get('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    expect(wrapper.get('[data-testid="tab-rename"]').find('svg').exists()).toBe(true);
    await wrapper.get('[data-testid="tab-rename"]').trigger('click');
    expect(wrapper.get('[data-testid="rename-file-input"]').element).toHaveProperty('value', openFile.name);

    await wrapper.get('[data-testid="rename-file-input"]').setValue('renamed.md');
    await wrapper.get('[data-testid="rename-file-form"]').trigger('submit');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.renameMarkdownFile).toHaveBeenCalledWith(openFile.path, 'renamed.md');
    expect(wrapper.find('[data-testid="rename-file-dialog"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="tab-renamed.md"]').classes()).toContain('dirty');
    expect(wrapper.get('[data-testid="editor"]').element).toHaveProperty('value', '# Unsaved edit');

    const renamedSession = vi.mocked(window.markdownBridge!.saveSessionSync).mock.calls
      .map(([savedSession]) => savedSession)
      .find((savedSession) => savedSession.filePath === renamedFile.path);
    expect(renamedSession).toEqual(expect.objectContaining({
      filePath: renamedFile.path,
      activeTabId: `file:${renamedFile.path}`,
      tabs: expect.arrayContaining([
        expect.objectContaining({ id: `file:${renamedFile.path}`, filePath: renamedFile.path, name: renamedFile.name }),
      ]),
      recentFiles: expect.arrayContaining([renamedFile.path]),
      bookmarks: [expect.objectContaining({
        tabId: `file:${renamedFile.path}`,
        filePath: renamedFile.path,
        fileName: renamedFile.name,
      })],
      fileEncodings: [expect.objectContaining({ filePath: renamedFile.path, encoding: 'gbk', customized: true })],
      fileScrollPositions: [expect.objectContaining({ filePath: renamedFile.path, scrollTop: 42 })],
    }));

    await wrapper.get('[data-testid="save-file"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalledWith(renamedFile.path, '# Unsaved edit', 'gbk');
  });

  it('keeps the rename dialog open with an error when the destination name is unavailable', async () => {
    vi.mocked(window.markdownBridge!.renameMarkdownFile).mockRejectedValueOnce(new Error('同名文件已存在'));
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="tab-readme.md"]').trigger('contextmenu', { clientX: 80, clientY: 40 });
    await wrapper.get('[data-testid="tab-rename"]').trigger('click');
    await wrapper.get('[data-testid="rename-file-input"]').setValue('recent.md');
    await wrapper.get('[data-testid="rename-file-form"]').trigger('submit');
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="rename-file-dialog"]').exists()).toBe(true);
    expect(wrapper.get('[data-testid="rename-file-error"]').text()).toContain('同名文件已存在');
    expect(wrapper.find('[data-testid="tab-readme.md"]').exists()).toBe(true);
  });

  it('does not offer file rename for an untitled tab', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    const draft = wrapper.find('[data-testid^="tab-未命名"]');
    await draft.trigger('contextmenu', { clientX: 80, clientY: 40 });

    expect(wrapper.find('[data-testid="tab-rename"]').exists()).toBe(false);
  });

  it('auto-refreshes externally changed clean files without overwriting dirty edits', async () => {
    const changedCallbacks: Array<(file: MarkdownFile) => void> = [];
    vi.mocked(window.markdownBridge!.onMarkdownFileChanged).mockImplementation((callback) => {
      changedCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    changedCallbacks[0]?.({ ...openFile, content: '# External' });
    await vi.dynamicImportSettled();

    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toBe('# External');
    expect(wrapper.text()).toContain('已自动刷新');

    await wrapper.find('[data-testid="editor"]').setValue('# Local unsaved');
    changedCallbacks[0]?.({ ...openFile, content: '# External again' });
    await vi.dynamicImportSettled();

    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toBe('# Local unsaved');
    expect(wrapper.text()).toContain('未自动刷新');
  });

  it('manually refreshes the current clean file from disk', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockResolvedValueOnce({
      ...openFile,
      content: '# Disk version',
    });

    await wrapper.find('[data-testid="refresh-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(openFile.path);
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toBe('# Disk version');
    expect(wrapper.text()).toContain('已刷新');
  });

  it('uses the command refresh shortcut for clean files', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockResolvedValueOnce({
      ...openFile,
      content: '# Shortcut refresh',
    });

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(openFile.path);
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toBe('# Shortcut refresh');
  });

  it('supports Windows-style Ctrl shortcuts', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="editor"]').setValue('# Changed');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }));
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalled();
    expect(wrapper.classes()).toContain('preview-hidden');
  });

  it('shows shortcut hints on toolbar buttons', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.get('[data-testid="open-file"]').attributes('title')).toBe(`打开文档 (${expectedShortcut('O')})`);
    expect(wrapper.get('[data-testid="save-file"]').attributes('title')).toBe(`保存 Markdown 文件 (${expectedShortcut('S')})`);
    expect(wrapper.get('[data-testid="toggle-preview"]').attributes('title')).toBe(`显示/隐藏预览 (${expectedShortcut('P')})`);
    expect(wrapper.get('[data-testid="toggle-editor"]').attributes('title')).toBe(`切换阅读/编辑模式 (${expectedShortcut('E')})`);
    const formatPrefix = `${navigator.platform.toLowerCase().includes('mac') ? 'Cmd' : 'Ctrl'}+${navigator.platform.toLowerCase().includes('mac') ? 'Opt' : 'Alt'}`;
    expect(wrapper.get('[data-testid="format-bold"]').attributes('title')).toBe(`粗体 (${formatPrefix}+B)`);
    expect(wrapper.get('[data-testid="format-italic"]').attributes('title')).toBe(`斜体 (${formatPrefix}+I)`);
    expect(wrapper.get('[data-testid="format-ordered-list"]').attributes('title')).toBe(`有序列表 (${formatPrefix}+O)`);
    expect(wrapper.get('[data-testid="format-unordered-list"]').attributes('title')).toBe(`无序列表 (${formatPrefix}+U)`);
    expect(wrapper.get('[data-testid="toggle-toc-panel"]').attributes('title')).toBe(`收起目录侧栏 (${formatPrefix}+Shift+B)`);
    expect(wrapper.get('[data-testid="insert-table"]').attributes('title')).toBe(`插入表格 (${expectedShortcut('K')})`);
    expect(wrapper.get('[data-testid="insert-link"]').attributes('title')).toBe(`插入链接 (${expectedShortcut('K')})`);
    expect(wrapper.get('[data-testid="bookmark-manager-button"]').attributes('title')).toBe(`显示书签列表 (${expectedShortcut('B')})，共 0 个书签`);
    expect(wrapper.get('[data-testid="add-bookmark"]').attributes('title')).toBe(`添加当前位置到书签 (${expectedShortcut('Shift+B')})`);
    expect(wrapper.get('[data-testid="help-popover"]').text()).toContain('v0.1.4');
    expect(wrapper.get('[data-testid="help-popover"]').text()).toContain('文件');
    expect(wrapper.get('[data-testid="help-popover"]').text()).toContain('插入与资源');
    expect(wrapper.get('[data-testid="help-popover"]').text()).toContain(`打开文档${expectedShortcut('O')}`);
    expect(wrapper.get('[data-testid="help-popover"]').text()).toContain('Mermaid 预览');
  });

  it('opens JSON files and exposes format/compact actions', async () => {
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce({
      path: '/docs/data.json',
      name: 'data.json',
      content: '{"b":1,"a":{"c":2}}',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="insert-table"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="format-json"]').exists()).toBe(true);

    await wrapper.get('[data-testid="format-json"]').trigger('click');
    await nextTick();
    expect((wrapper.get('[data-testid="editor"]').element as HTMLTextAreaElement).value).toBe('{\n  "b": 1,\n  "a": {\n    "c": 2\n  }\n}');

    await wrapper.get('[data-testid="compact-json"]').trigger('click');
    await nextTick();
    expect((wrapper.get('[data-testid="editor"]').element as HTMLTextAreaElement).value).toBe('{"b":1,"a":{"c":2}}');
  });

  it('uses the selected encoding when reopening and saving documents', async () => {
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockImplementation(async (filePath: string, encoding?: string) => ({
      ...openFile,
      path: filePath,
      name: filePath.split('/').pop() ?? 'file.md',
      encoding,
    }));
    vi.mocked(window.markdownBridge!.saveMarkdownFile).mockImplementation(async (filePath: string, content: string, encoding?: string) => ({
      path: filePath,
      name: filePath.split('/').pop() ?? 'file.md',
      content,
      encoding,
    }));
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="encoding-select"]').setValue('gbk');
    await wrapper.get('[data-testid="reopen-with-encoding"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith('/docs/readme.md', 'gbk');

    await wrapper.get('[data-testid="editor"]').setValue('# Changed');
    await wrapper.get('[data-testid="save-file"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.saveMarkdownFile).toHaveBeenCalledWith('/docs/readme.md', '# Changed', 'gbk');
  });

  it('remembers a customized encoding for later opens of the same file', async () => {
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockImplementation(async (filePath: string, encoding?: string) => ({
      ...openFile,
      path: filePath,
      name: filePath.split('/').pop() ?? 'file.md',
      encoding,
    }));
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="encoding-select"]').setValue('gbk');
    await wrapper.get('[data-testid="reopen-with-encoding"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0].fileEncodings).toContainEqual(
      expect.objectContaining({ filePath: openFile.path, encoding: 'gbk', customized: true }),
    );

    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      recentFiles: [recentFile.path],
      fileEncodings: [{ filePath: recentFile.path, encoding: 'gbk', customized: true, updatedAt: 5 }],
      scrollTop: 0,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    vi.mocked(window.markdownBridge!.readMarkdownFile).mockClear();
    wrapper.unmount();

    const restored = mountApp(App);
    await vi.dynamicImportSettled();
    await openRecentFileFromMenu(restored, recentFile.name);

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(recentFile.path, 'gbk');
  });

  it('keeps JSON and text documents editor-only without opening preview', async () => {
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce({
      path: '/docs/data.json',
      name: 'data.json',
      content: '{"ok":true}',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('reader-mode');

    await wrapper.get('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).toContain('no-preview-pane');
    expect(wrapper.find('[data-testid="preview-panel"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="toggle-preview"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="format-json"]').exists()).toBe(true);
    expect(window.markdownBridge?.saveSessionSync).toHaveBeenLastCalledWith(
      expect.objectContaining({ viewMode: 'editor' }),
    );

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('no-preview-pane');
    expect(wrapper.find('[data-testid="preview-panel"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('JSON 文件没有预览视图');

    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce({
      path: '/docs/readme.txt',
      name: 'readme.txt',
      content: 'plain text',
    });
    await wrapper.get('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('no-preview-pane');
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.find('[data-testid="preview-panel"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="toggle-preview"]').exists()).toBe(false);

    await wrapper.get('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();

    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.text()).toContain('Text 文件始终使用编辑器模式');
  });

  it('previews HTML files in a reloading iframe served by the local preview server', async () => {
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce({
      path: '/docs/page.html',
      name: 'page.html',
      content: '<h1>Hello</h1>',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();
    await new Promise((resolve) => window.setTimeout(resolve, 220));

    expect(wrapper.classes()).not.toContain('reader-mode');
    const frame = wrapper.get<HTMLIFrameElement>('[data-testid="html-preview-frame"]');
    expect(frame.attributes('src')).toContain('http://127.0.0.1:41000/?markdown-preview-id=');
    expect(window.markdownBridge?.htmlPreviewUrl).toHaveBeenLastCalledWith({
      filePath: '/docs/page.html',
      content: '<h1>Hello</h1>',
    });
    expect(wrapper.find('[data-testid="preview"]').exists()).toBe(false);

    await wrapper.get('[data-testid="editor"]').setValue('<h1>Changed</h1>');
    await new Promise((resolve) => window.setTimeout(resolve, 220));

    expect(window.markdownBridge?.htmlPreviewUrl).toHaveBeenLastCalledWith({
      filePath: '/docs/page.html',
      content: '<h1>Changed</h1>',
    });

    await wrapper.get('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();

    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.text()).toContain('HTML 文件始终使用编辑器模式');
  });

  it('opens the current HTML document in the system default browser', async () => {
    vi.mocked(window.markdownBridge!.openMarkdownFile).mockResolvedValueOnce({
      path: '/docs/page.html',
      name: 'page.html',
      content: '<h1>Hello</h1>',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.get('[data-testid="open-file"]').trigger('click');
    await vi.dynamicImportSettled();
    await wrapper.get('[data-testid="editor"]').setValue('<h1>Latest content</h1>');
    await wrapper.get('[data-testid="open-html-in-browser"]').trigger('click');

    expect(window.markdownBridge?.htmlPreviewUrl).toHaveBeenLastCalledWith({
      filePath: '/docs/page.html',
      content: '<h1>Latest content</h1>',
    });
    expect(window.markdownBridge?.openExternalLink).toHaveBeenCalledWith(
      'http://127.0.0.1:41000/?markdown-preview-id=%2Fdocs%2Fpage.html',
      '/docs/page.html',
    );
  });

  it('does not show the browser action for non-HTML documents', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="open-html-in-browser"]').exists()).toBe(false);
  });

  it('uses keyboard shortcut for toggling preview', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true }));
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('preview-hidden');
    expect(window.markdownBridge?.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ viewMode: 'editor' }),
    );
  });

  it('adds, searches, filters, and deletes bookmarks from the manager', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const betaOffset = offsetForLineColumn(openFile.content, 9, 4);
    editor.setSelectionRange(betaOffset, betaOffset);

    await wrapper.find('[data-testid="add-bookmark"]').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-testid="bookmark-manager-button"] .action-badge').text()).toBe('1');
    expect(wrapper.find('[data-testid="add-bookmark"]').classes()).toContain('active');
    expect(wrapper.find('[data-testid="add-bookmark"]').attributes('title')).toContain('当前行已有 1 个书签');
    await wrapper.find('[data-testid="bookmark-manager-button"]').trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="bookmark-modal"]').exists()).toBe(true);
    expect(wrapper.find('.bookmark-dialog-bar').text()).toContain('书签 · 所有文件 1');
    expect(wrapper.find('.bookmark-row').text()).toContain('readme.md');
    expect(wrapper.find('.bookmark-row').text()).toContain('hello beta');
    expect(wrapper.find('.bookmark-position').text()).toContain('行 9');
    expect(wrapper.find('.bookmark-position').text()).toContain('列 4');

    await wrapper.find('[data-testid="bookmark-search"]').setValue('beta');
    expect(wrapper.findAll('.bookmark-row')).toHaveLength(1);

    await wrapper.find('[data-testid="bookmark-view-current"]').trigger('click');
    await nextTick();
    const savedSession = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSession?.bookmarkViewMode).toBe('current');

    await wrapper.find('.bookmark-delete').trigger('click');
    await nextTick();
    expect(wrapper.find('[data-testid="bookmark-empty"]').exists()).toBe(true);
    expect(vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0].bookmarks).toEqual([]);
  });

  it('toggles current-line bookmarks with the shortcut and toolbar button', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element;
    const betaStart = offsetForLineColumn(openFile.content, 9, 4);
    editor.setSelectionRange(betaStart, betaStart);

    await wrapper.find('[data-testid="add-bookmark"]').trigger('click');
    await nextTick();
    expect(vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0].bookmarks).toEqual([
      expect.objectContaining({ lineNumber: 9, column: 4 }),
    ]);

    const sameLineOtherColumn = offsetForLineColumn(openFile.content, 9, 8);
    editor.setSelectionRange(sameLineOtherColumn, sameLineOtherColumn);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true, shiftKey: true }));
    await nextTick();

    expect(vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0].bookmarks).toEqual([]);
    expect(wrapper.find('[data-testid="add-bookmark"]').classes()).not.toContain('active');

    await wrapper.find('[data-testid="add-bookmark"]').trigger('click');
    await nextTick();

    expect(vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0].bookmarks).toEqual([
      expect.objectContaining({ lineNumber: 9, column: 8 }),
    ]);
  });

  it('opens a saved bookmark with keyboard selection and jumps to its file position', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [],
      activeTabId: null,
      bookmarks: [
        {
          id: 'bookmark-second',
          tabId: `file:${secondFile.path}`,
          filePath: secondFile.path,
          fileName: secondFile.name,
          lineNumber: 1,
          column: 3,
          excerpt: '# Second',
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      bookmarkViewMode: 'all',
      recentFiles: [recentFile.path],
      scrollTop: 12,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'preview',
      theme: 'light',
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true }));
    await nextTick();
    expect(wrapper.find('[data-testid="bookmark-modal"]').exists()).toBe(true);

    await wrapper.find('[data-testid="bookmark-modal"]').trigger('keydown', { key: 'Enter' });
    await vi.dynamicImportSettled();

    expect(window.markdownBridge?.readMarkdownFile).toHaveBeenCalledWith(secondFile.path);
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toBe(secondFile.content);
    expect(wrapper.find('[data-testid="bookmark-modal"]').exists()).toBe(false);
  });

  it('matches view shortcuts via event.code and ignores modified chords', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'P', code: 'KeyP', metaKey: true, shiftKey: true,
    }));
    await nextTick();
    expect(wrapper.classes()).not.toContain('preview-hidden');

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'e', code: 'KeyE', metaKey: true, altKey: true,
    }));
    await nextTick();
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'π', code: 'KeyP', metaKey: true,
    }));
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).toContain('preview-hidden');
    expect(wrapper.classes()).not.toContain('reader-mode');

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Dead', code: 'KeyE', metaKey: true,
    }));
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).toContain('reader-mode');
  });

  it('migrates legacy session view flags into viewMode on launch', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [{
        id: `file:${openFile.path}`,
        filePath: openFile.path,
        name: openFile.name,
        scrollTop: 0,
        editorVisible: true,
        previewHidden: true,
        previewFullscreen: false,
      }],
      activeTabId: `file:${openFile.path}`,
      recentFiles: [openFile.path],
      scrollTop: 0,
      tocWidth: 300,
      editorWidth: 640,
      previewHidden: true,
      editorVisible: true,
      theme: 'light',
    } as never);

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.classes()).toContain('preview-hidden');
    expect(wrapper.classes()).not.toContain('reader-mode');
    const savedSession = vi.mocked(window.markdownBridge!.saveSession).mock.calls.at(-1)?.[0];
    expect(savedSession).toEqual(expect.objectContaining({
      viewMode: 'editor',
      tabs: expect.arrayContaining([
        expect.objectContaining({ viewMode: 'editor', previewFullscreen: false }),
      ]),
    }));
    expect(savedSession).not.toHaveProperty('previewHidden');
    expect(savedSession?.tabs[0]).not.toHaveProperty('editorVisible');
  });

  it('restores split and fullscreen view modes per tab', async () => {
    vi.mocked(window.markdownBridge!.getSession).mockResolvedValue({
      filePath: openFile.path,
      tabs: [
        {
          id: `file:${openFile.path}`,
          filePath: openFile.path,
          name: openFile.name,
          scrollTop: 0,
          viewMode: 'split',
          previewFullscreen: false,
        },
        {
          id: `file:${secondFile.path}`,
          filePath: secondFile.path,
          name: secondFile.name,
          scrollTop: 0,
          viewMode: 'preview',
          previewFullscreen: true,
        },
      ],
      activeTabId: `file:${openFile.path}`,
      recentFiles: [openFile.path, secondFile.path],
      scrollTop: 0,
      tocWidth: 300,
      editorWidth: 640,
      viewMode: 'split',
      theme: 'light',
    });

    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).not.toContain('reader-mode');
    expect(wrapper.classes()).not.toContain('preview-hidden');
    expect(wrapper.classes()).not.toContain('preview-fullscreen');

    await wrapper.find('[data-testid="tab-second.md"]').trigger('click');
    await vi.dynamicImportSettled();
    expect(wrapper.classes()).toContain('reader-mode');
    expect(wrapper.classes()).toContain('preview-fullscreen');
    expect(wrapper.classes()).not.toContain('preview-hidden');
  });

  it('routes native app menu commands to grouped editor actions', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    menuCallbacks[0]?.('insert-table');
    await nextTick();
    expect(wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').element.value).toContain('| 列 1 | 列 2 |');

    menuCallbacks[0]?.('export-pdf');
    await vi.dynamicImportSettled();
    expect(window.markdownBridge?.exportPdf).toHaveBeenCalled();

    menuCallbacks[0]?.('theme-dark');
    await nextTick();
    expect(wrapper.classes()).toContain('theme-dark');

    menuCallbacks[0]?.('show-help');
    await nextTick();
    expect(wrapper.find('.help-menu').classes()).toContain('is-open');
  });

  it('opens file search panel via menu command and closes with escape', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const searchPanel = () => wrapper.find('[data-testid="file-search-panel"]');
    const isHidden = () => searchPanel().attributes('style')?.includes('display: none');

    expect(isHidden()).toBe(true);

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    expect(isHidden()).toBeFalsy();
    expect(wrapper.find('[data-testid="file-search-input"]').exists()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(isHidden()).toBe(true);
  });

  it('searches across opened tabs and shows results', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    wrapper.unmount();

    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.length = 0;
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper2 = mountApp(App);
    await vi.dynamicImportSettled();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const input = wrapper2.find<HTMLInputElement>('[data-testid="file-search-input"]');
    expect(input.exists()).toBe(true);

    await input.setValue('Title');
    await wrapper2.find('[data-testid="file-search-run"]').trigger('click');
    await nextTick();

    const results = wrapper2.find('[data-testid="file-search-results"]');
    expect(results.exists()).toBe(true);
  });

  it('toggles file search panel with repeated menu command', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const searchPanel = () => wrapper.find('[data-testid="file-search-panel"]');
    const isHidden = () => searchPanel().attributes('style')?.includes('display: none');

    menuCallbacks[0]?.('show-file-search');
    await nextTick();
    expect(isHidden()).toBeFalsy();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();
    expect(isHidden()).toBe(true);
  });

  it('shows empty state when file search yields no results', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const input = wrapper.find<HTMLInputElement>('[data-testid="file-search-input"]');
    await input.setValue('zzz_nonexistent_zzz');
    await wrapper.find('[data-testid="file-search-run"]').trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="file-search-empty"]').exists()).toBe(true);
  });

  it('switches search scope between opened and folder', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const openedBtn = wrapper.find('[data-testid="file-search-scope-opened"]');
    const folderBtn = wrapper.find('[data-testid="file-search-scope-folder"]');

    expect(openedBtn.classes()).toContain('active');
    expect(folderBtn.classes()).not.toContain('active');

    await folderBtn.trigger('click');
    await nextTick();
    expect(folderBtn.classes()).toContain('active');
  });

  it('opens file search with Cmd+Shift+F and keeps editor search closed', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    const modifier = navigator.platform.toLowerCase().includes('mac') ? { metaKey: true } : { ctrlKey: true };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', shiftKey: true, ...modifier }));
    await nextTick();

    expect(wrapper.find('[data-testid="file-search-panel"]').attributes('style')).not.toContain('display: none');
    expect(wrapper.find('[data-testid="editor-search"]').exists()).toBe(false);
  });

  it('finds unsynced active tab content in file search', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();
    await wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').setValue('# Honeywell 迭代\n\nHoney content');
    await nextTick();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const input = wrapper.find<HTMLInputElement>('[data-testid="file-search-input"]');
    await input.setValue('Honey');
    await wrapper.find('[data-testid="file-search-run"]').trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="file-search-empty"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="file-search-status"]').text()).toContain('2 个结果');
  });

  it('search panel stays open after navigating to a result', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await nextTick();
    await wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]').setValue('# First\n\nalpha beta');
    await nextTick();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const input = wrapper.find<HTMLInputElement>('[data-testid="file-search-input"]');
    await input.setValue('alpha');
    await wrapper.find('[data-testid="file-search-run"]').trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="file-search-status"]').exists()).toBe(true);
    const resultRows = wrapper.findAll('.file-search-result-row');
    expect(resultRows.length).toBeGreaterThan(0);

    await resultRows[0].trigger('click');
    await nextTick();

    expect(wrapper.find('[data-testid="file-search-panel"]').attributes('style')).not.toContain('display: none');
    expect(wrapper.find('[data-testid="file-search-status"]').exists()).toBe(true);
    expect(wrapper.findAll('.file-search-result-row').length).toBe(resultRows.length);
  });

  it('toggles regex mode in file search', async () => {
    const menuCallbacks: Array<(command: AppMenuCommand) => void> = [];
    vi.mocked(window.markdownBridge!.onAppMenuCommand!).mockImplementation((callback) => {
      menuCallbacks.push(callback);
      return () => {};
    });
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    menuCallbacks[0]?.('show-file-search');
    await nextTick();

    const regexBtn = wrapper.find('[data-testid="file-search-regex"]');
    expect(regexBtn.classes()).not.toContain('active');

    await regexBtn.trigger('click');
    await nextTick();
    expect(regexBtn.classes()).toContain('active');
  });

  it('keeps a delayed preview scroll event from pulling back an actively scrolling editor', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]');
    setScrollMetrics(editor.element, 1200, 200);
    setScrollMetrics(preview.element, 2200, 200);

    await editor.trigger('wheel');
    editor.element.scrollTop = 300;
    await editor.trigger('scroll');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 20));

    preview.element.scrollTop = 900;
    await preview.trigger('scroll');

    expect(editor.element.scrollTop).toBe(300);

    window.dispatchEvent(new Event('pointerup'));
    await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
    preview.element.scrollTop = 950;
    await preview.trigger('scroll');

    expect(editor.element.scrollTop).toBe(475);
    wrapper.unmount();
  });

  it('keeps editor scroll ownership while its scrollbar is held longer than the idle delay', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    const editorShell = wrapper.find('.source-editor-shell');
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]');
    setScrollMetrics(editor.element, 1200, 200);
    setScrollMetrics(preview.element, 2200, 200);

    await editorShell.trigger('pointerdown');
    editor.element.scrollTop = 300;
    await editor.trigger('scroll');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 150));

    preview.element.scrollTop = 900;
    await preview.trigger('scroll');

    expect(editor.element.scrollTop).toBe(300);
    wrapper.unmount();
  });

  it('keeps editor scroll ownership while momentum scroll continues after wheel input', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    await wrapper.find('[data-testid="toggle-editor"]').trigger('click');
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
    });

    const editor = wrapper.find<HTMLTextAreaElement>('[data-testid="editor"]');
    const preview = wrapper.find<HTMLElement>('[data-testid="preview"]');
    setScrollMetrics(editor.element, 1200, 200);
    setScrollMetrics(preview.element, 2200, 200);

    await editor.trigger('wheel');
    editor.element.scrollTop = 300;
    await editor.trigger('scroll');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 140));

    editor.element.scrollTop = 400;
    await editor.trigger('scroll');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 20));

    preview.element.scrollTop = 0;
    await preview.trigger('scroll');

    expect(editor.element.scrollTop).toBe(400);
    wrapper.unmount();
  });

  it('shows tab overflow controls only after tabs exceed the track width', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();

    expect(wrapper.find('[data-testid="tab-scroll-left"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="tab-overflow-button"]').exists()).toBe(false);

    const track = wrapper.get<HTMLElement>('[data-testid="tabbar-track"]').element;
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 900 });
    await wrapper.get('[data-testid="tabbar-track"]').trigger('scroll');

    const left = wrapper.get('[data-testid="tab-scroll-left"]');
    const right = wrapper.get('[data-testid="tab-scroll-right"]');
    expect(left.find('svg').exists()).toBe(true);
    expect(left.attributes('title')).toBeTruthy();
    expect(left.attributes('disabled')).toBeDefined();
    expect(right.attributes('disabled')).toBeUndefined();
    expect(wrapper.find('[data-testid="tab-overflow-button"]').exists()).toBe(true);

    await right.trigger('click');
    expect(track.scrollLeft).toBe(280);
    expect(wrapper.get('[data-testid="tab-scroll-left"]').attributes('disabled')).toBeUndefined();

    await wrapper.get('[data-testid="tab-scroll-right"]').trigger('click');
    expect(track.scrollLeft).toBe(500);
    expect(wrapper.get('[data-testid="tab-scroll-right"]').attributes('disabled')).toBeDefined();

    await wrapper.get('[data-testid="tab-scroll-left"]').trigger('click');
    expect(track.scrollLeft).toBe(220);
    wrapper.unmount();
  });

  it('scrolls the tab track with the mouse wheel when tabs overflow', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    const track = wrapper.get<HTMLElement>('[data-testid="tabbar-track"]').element;
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 900 });
    await wrapper.get('[data-testid="tabbar-track"]').trigger('scroll');

    await wrapper.get('[data-testid="tabbar-track"]').trigger('wheel', { deltaX: 0, deltaY: 120 });
    expect(track.scrollLeft).toBe(120);

    await wrapper.get('[data-testid="tabbar-track"]').trigger('wheel', { deltaX: -200, deltaY: 10 });
    expect(track.scrollLeft).toBe(0);
    wrapper.unmount();
  });

  it('lists all open tabs in the overflow menu and switches tabs from it', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    const track = wrapper.get<HTMLElement>('[data-testid="tabbar-track"]').element;
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 900 });
    await wrapper.get('[data-testid="tabbar-track"]').trigger('scroll');

    await wrapper.get('[data-testid="tab-overflow-button"]').trigger('click');
    const menu = wrapper.get('[data-testid="tab-overflow-menu"]');
    expect(menu.text()).toContain('readme.md');
    expect(menu.text()).toContain('未命名-1.md');

    await wrapper.get('[data-testid="overflow-tab-readme.md"]').trigger('click');
    expect(wrapper.find('[data-testid="tab-overflow-menu"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="editor"]').element).toHaveProperty('value', openFile.content);

    await wrapper.get('[data-testid="tab-overflow-button"]').trigger('click');
    expect(wrapper.find('[data-testid="tab-overflow-menu"]').exists()).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.find('[data-testid="tab-overflow-menu"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('scrolls the active tab into view when switching tabs while overflowing', async () => {
    const wrapper = mountApp(App);
    await vi.dynamicImportSettled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', metaKey: true }));
    await vi.dynamicImportSettled();

    const track = wrapper.get<HTMLElement>('[data-testid="tabbar-track"]').element;
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 900 });
    await wrapper.get('[data-testid="tabbar-track"]').trigger('scroll');

    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    await wrapper.get('[data-testid="tab-readme.md"]').trigger('click');
    await nextTick();

    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ inline: 'nearest' }));
    wrapper.unmount();
  });
});
