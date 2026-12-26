export interface HelpItem {
  label: string;
  shortcut: string;
  detail: string;
}

export interface HelpGroup {
  title: string;
  items: HelpItem[];
}

export function buildHelpGroups(shortcutModifier: string, altModifier: string): HelpGroup[] {
  return [
    {
      title: '文件',
    items: [
      { label: '新建 Markdown', shortcut: `${shortcutModifier}+T`, detail: '创建一个未保存的空白 Markdown 标签页' },
      { label: '打开文档', shortcut: `${shortcutModifier}+O`, detail: '选择 Markdown、HTML、TXT/Text 或 JSON 文件' },
      { label: '保存 / 另存为', shortcut: `${shortcutModifier}+S`, detail: '保存当前文件；菜单栏里也提供另存为和全部保存' },
      { label: '刷新当前文件', shortcut: `${shortcutModifier}+R`, detail: '从磁盘重新读取；有未保存修改时不会覆盖' },
      { label: '最近文件', shortcut: '', detail: '快速打开最近访问过的支持文档' },
      { label: '导出 HTML/PDF', shortcut: '', detail: '把当前渲染结果导出为独立文件' },
    ],
  },
  {
    title: '编辑',
    items: [
      { label: '搜索 / 替换', shortcut: `${shortcutModifier}+F`, detail: '打开源码搜索栏，支持查找、替换和全部替换' },
      { label: '切换书签', shortcut: `${shortcutModifier}+Shift+B`, detail: '当前行无书签时添加，有书签时取消' },
      { label: '书签列表', shortcut: `${shortcutModifier}+B`, detail: '搜索、按文件筛选、键盘选择、跳转或删除书签' },
      { label: '光标历史', shortcut: 'Ctrl+[ / Ctrl+]', detail: '在跨行或跨文件的光标位置之间后退和前进' },
      { label: '阅读/编辑', shortcut: `${shortcutModifier}+E`, detail: '阅读模式只显示预览，需要时切回源码编辑' },
      { label: 'Vim 与编辑器配置', shortcut: '', detail: '开启 Vim 模式，或配置 Monaco / Vim JSON 选项' },
      { label: 'JSON 格式化', shortcut: '', detail: 'JSON 文件可格式化为 2 空格缩进，或压缩为单行' },
    ],
  },
  {
    title: '格式化',
    items: [
      { label: '标题 H1~H4 / 正文', shortcut: `${shortcutModifier}+${altModifier}+1~4/0`, detail: '光标所在行快速切换标题级别或恢复正文' },
      { label: '粗体', shortcut: `${shortcutModifier}+${altModifier}+B`, detail: 'B = Bold，选中文本加粗或取消加粗' },
      { label: '斜体', shortcut: `${shortcutModifier}+${altModifier}+I`, detail: 'I = Italic，选中文本斜体或取消斜体' },
      { label: '引用', shortcut: `${shortcutModifier}+${altModifier}+Q`, detail: '切换引用块前缀' },
      { label: '包裹代码', shortcut: `${shortcutModifier}+${altModifier}+Shift+C`, detail: '单行选区用行内 ` 包裹，跨行选区用 ``` 代码块包裹' },
      { label: '插入代码块', shortcut: `${shortcutModifier}+${altModifier}+C`, detail: '插入 ``` 代码块模板（插入菜单 / 工具栏 + 按钮）' },
      { label: '有序列表', shortcut: `${shortcutModifier}+${altModifier}+O`, detail: '切换有序列表编号' },
      { label: '无序列表', shortcut: `${shortcutModifier}+${altModifier}+U`, detail: 'U = Unordered，切换无序列表前缀' },
    ],
  },
  {
    title: '插入与资源',
    items: [
      { label: '表格 / 链接', shortcut: `${shortcutModifier}+K`, detail: '从插入菜单或编辑器工具栏插入表格、链接' },
      { label: '图片资源', shortcut: '', detail: '导入或粘贴图片到当前文档的 assets/images 目录' },
      { label: '云端图片', shortcut: '', detail: '切换粘贴图片上传方式，上传后插入远程图片链接' },
      { label: '图片预览', shortcut: '', detail: '在预览中查看、放大、拖拽和下载 Markdown 图片' },
    ],
  },
  {
    title: '视图',
    items: [
      { label: '显示/隐藏预览', shortcut: `${shortcutModifier}+P`, detail: '编辑时切换右侧预览区域' },
      { label: '预览缩放', shortcut: `${shortcutModifier}+/ ${shortcutModifier}+-`, detail: '放大或缩小 Markdown 预览' },
      { label: '还原预览缩放', shortcut: `${shortcutModifier}+0`, detail: '把预览缩放还原为 100%' },
      { label: '目录', shortcut: `${shortcutModifier}+${altModifier}+Shift+B`, detail: '搜索、折叠标题，并跳转到对应位置' },
      { label: 'Mermaid 预览', shortcut: `${shortcutModifier}+滚轮`, detail: '在预览或放大视图中缩放，拖拽移动图表' },
      { label: '关闭弹窗', shortcut: 'Esc', detail: '关闭 Mermaid 或图片放大视图' },
    ],
  },
  ];
}
