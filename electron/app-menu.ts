import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';

export type AppMenuCommand =
  | 'new-file'
  | 'open-file'
  | 'refresh-file'
  | 'save-file'
  | 'save-as'
  | 'save-all'
  | 'format-json'
  | 'compact-json'
  | 'export-html'
  | 'export-pdf'
  | 'close-tab'
  | 'duplicate-tab'
  | 'copy-tab-path'
  | 'copy-tab-content'
  | 'undo'
  | 'redo'
  | 'show-search'
  | 'show-file-search'
  | 'find-next'
  | 'replace-current'
  | 'replace-all'
  | 'insert-table'
  | 'insert-link'
  | 'insert-code'
  | 'format-bold'
  | 'format-code-block'
  | 'import-image'
  | 'image-upload-local'
  | 'image-upload-cloud'
  | 'refresh-assets'
  | 'insert-selected-asset'
  | 'delete-selected-asset'
  | 'toggle-editor'
  | 'toggle-toc-panel'
  | 'toggle-preview'
  | 'toggle-fullscreen-preview'
  | 'preview-zoom-in'
  | 'preview-zoom-out'
  | 'preview-zoom-reset'
  | 'theme-light'
  | 'theme-dark'
  | 'theme-eye'
  | 'expand-toc'
  | 'collapse-toc'
  | 'toggle-vim'
  | 'open-editor-config'
  | 'show-help';

export function sendAppMenuCommand(command: AppMenuCommand, getMainWindow: () => BrowserWindow | null): void {
  const window = BrowserWindow.getFocusedWindow() ?? getMainWindow();
  window?.webContents.send('app:menu-command', command);
}

function commandMenuItem(
  label: string,
  command: AppMenuCommand,
  accelerator: string | undefined,
  getMainWindow: () => BrowserWindow | null,
): MenuItemConstructorOptions {
  return {
    label,
    accelerator,
    click: () => sendAppMenuCommand(command, getMainWindow),
  };
}

export function buildApplicationMenu(appTitle: string, getMainWindow: () => BrowserWindow | null): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        commandMenuItem('新建 Markdown', 'new-file', 'CmdOrCtrl+T', getMainWindow),
        commandMenuItem('打开文档...', 'open-file', 'CmdOrCtrl+O', getMainWindow),
        commandMenuItem('从磁盘刷新', 'refresh-file', 'CmdOrCtrl+R', getMainWindow),
        { type: 'separator' },
        commandMenuItem('保存', 'save-file', 'CmdOrCtrl+S', getMainWindow),
        commandMenuItem('另存为...', 'save-as', 'CmdOrCtrl+Shift+S', getMainWindow),
        commandMenuItem('全部保存', 'save-all', 'CmdOrCtrl+Alt+S', getMainWindow),
        { type: 'separator' },
        commandMenuItem('格式化 JSON', 'format-json', undefined, getMainWindow),
        commandMenuItem('JSON 压成一行', 'compact-json', undefined, getMainWindow),
        { type: 'separator' },
        commandMenuItem('导出 HTML...', 'export-html', 'CmdOrCtrl+Shift+H', getMainWindow),
        commandMenuItem('导出 PDF...', 'export-pdf', 'CmdOrCtrl+Shift+P', getMainWindow),
        { type: 'separator' },
        commandMenuItem('关闭当前标签页', 'close-tab', 'CmdOrCtrl+W', getMainWindow),
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        commandMenuItem('撤销', 'undo', 'CmdOrCtrl+Z', getMainWindow),
        commandMenuItem('重做', 'redo', process.platform === 'darwin' ? 'CmdOrCtrl+Shift+Z' : 'CmdOrCtrl+Y', getMainWindow),
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
        { type: 'separator' },
        commandMenuItem('查找...', 'show-search', 'CmdOrCtrl+F', getMainWindow),
        commandMenuItem('在文件中搜索...', 'show-file-search', 'CmdOrCtrl+Shift+F', getMainWindow),
        commandMenuItem('查找下一个', 'find-next', 'CmdOrCtrl+G', getMainWindow),
        commandMenuItem('替换当前匹配', 'replace-current', undefined, getMainWindow),
        commandMenuItem('全部替换', 'replace-all', undefined, getMainWindow),
      ],
    },
    {
      label: '标签页',
      submenu: [
        commandMenuItem('复制当前标签页', 'duplicate-tab', 'CmdOrCtrl+Shift+D', getMainWindow),
        commandMenuItem('复制文件路径', 'copy-tab-path', 'CmdOrCtrl+Shift+C', getMainWindow),
        commandMenuItem('复制文档内容', 'copy-tab-content', undefined, getMainWindow),
      ],
    },
    {
      label: '插入',
      submenu: [
        commandMenuItem('表格', 'insert-table', 'CmdOrCtrl+Alt+T', getMainWindow),
        commandMenuItem('链接', 'insert-link', 'CmdOrCtrl+K', getMainWindow),
        commandMenuItem('代码块', 'insert-code', 'CmdOrCtrl+Alt+C', getMainWindow),
        commandMenuItem('包裹代码', 'format-code-block', 'CmdOrCtrl+Alt+Shift+C', getMainWindow),
        commandMenuItem('粗体', 'format-bold', 'CmdOrCtrl+Alt+B', getMainWindow),
        { type: 'separator' },
        commandMenuItem('导入本地图片...', 'import-image', 'Alt+Shift+I', getMainWindow),
        {
          label: '粘贴图片上传方式',
          submenu: [
            commandMenuItem('保存到本地资源目录', 'image-upload-local', undefined, getMainWindow),
            commandMenuItem('上传到云端', 'image-upload-cloud', undefined, getMainWindow),
          ],
        },
      ],
    },
    {
      label: '资源',
      submenu: [
        commandMenuItem('刷新图片资源', 'refresh-assets', undefined, getMainWindow),
        commandMenuItem('插入选中图片', 'insert-selected-asset', undefined, getMainWindow),
        commandMenuItem('删除选中图片资源', 'delete-selected-asset', undefined, getMainWindow),
      ],
    },
    {
      label: '视图',
      submenu: [
        commandMenuItem('阅读/编辑模式', 'toggle-editor', 'CmdOrCtrl+E', getMainWindow),
        commandMenuItem('展开/收起目录侧栏', 'toggle-toc-panel', 'CmdOrCtrl+Alt+Shift+B', getMainWindow),
        commandMenuItem('显示/隐藏预览', 'toggle-preview', 'CmdOrCtrl+P', getMainWindow),
        commandMenuItem('全屏预览', 'toggle-fullscreen-preview', 'F11', getMainWindow),
        { type: 'separator' },
        commandMenuItem('放大预览', 'preview-zoom-in', 'CmdOrCtrl+=', getMainWindow),
        commandMenuItem('缩小预览', 'preview-zoom-out', 'CmdOrCtrl+-', getMainWindow),
        commandMenuItem('还原预览缩放', 'preview-zoom-reset', 'CmdOrCtrl+0', getMainWindow),
        { type: 'separator' },
        {
          label: '主题',
          submenu: [
            commandMenuItem('浅色', 'theme-light', undefined, getMainWindow),
            commandMenuItem('深色', 'theme-dark', undefined, getMainWindow),
            commandMenuItem('护眼', 'theme-eye', undefined, getMainWindow),
          ],
        },
        {
          label: '目录',
          submenu: [
            commandMenuItem('全部展开', 'expand-toc', undefined, getMainWindow),
            commandMenuItem('全部收起', 'collapse-toc', undefined, getMainWindow),
          ],
        },
      ],
    },
    {
      label: '工具',
      submenu: [
        commandMenuItem('开启/关闭 Vim 模式', 'toggle-vim', undefined, getMainWindow),
        commandMenuItem('Monaco / Vim 配置...', 'open-editor-config', undefined, getMainWindow),
        { type: 'separator' },
        { role: 'toggleDevTools', label: '开发者工具', accelerator: 'CmdOrCtrl+Alt+I' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        ...(process.platform === 'darwin' ? [
          { type: 'separator' } as MenuItemConstructorOptions,
          { role: 'front', label: '前置全部窗口' } as MenuItemConstructorOptions,
        ] : []),
      ],
    },
    {
      label: '帮助',
      submenu: [
        commandMenuItem('功能与快捷键说明', 'show-help', 'CmdOrCtrl+/', getMainWindow),
        { type: 'separator' },
        { role: 'about', label: `关于 ${appTitle}` },
      ],
    },
  ];

  if (process.platform === 'darwin') {
    template.unshift({
      label: appTitle,
      submenu: [
        { role: 'about', label: `关于 ${appTitle}` },
        { type: 'separator' },
        { role: 'services', label: '服务' },
        { type: 'separator' },
        { role: 'hide', label: `隐藏 ${appTitle}` },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '全部显示' },
        { type: 'separator' },
        { role: 'quit', label: `退出 ${appTitle}` },
      ],
    });
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
