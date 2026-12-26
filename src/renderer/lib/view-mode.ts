export type ViewMode = 'editor' | 'split' | 'preview';
export type EffectiveViewMode = ViewMode | 'preview-fullscreen';

export interface ViewState {
  viewMode: ViewMode;
  previewFullscreen: boolean;
}

export interface LegacyViewFlags {
  editorVisible?: boolean;
  previewHidden?: boolean;
}

export interface ViewContext {
  hasDocument: boolean;
  hasPreview: boolean;
  editorForced: boolean;
}

export interface EffectiveView {
  layoutMode: ViewMode;
  displayMode: EffectiveViewMode;
  editorVisible: boolean;
  previewHidden: boolean;
  previewFullscreen: boolean;
  readerMode: boolean;
}

export const DEFAULT_VIEW_STATE: ViewState = {
  viewMode: 'preview',
  previewFullscreen: false,
};

function isViewMode(value: unknown): value is ViewMode {
  return value === 'editor' || value === 'split' || value === 'preview';
}

function viewModeFromLegacyFlags(editorVisible: boolean, previewHidden: boolean): ViewMode {
  if (!editorVisible) {
    return 'preview';
  }
  return previewHidden ? 'editor' : 'split';
}

export function normalizeViewState(
  input: unknown,
  fallback: ViewState = DEFAULT_VIEW_STATE,
): ViewState {
  if (!input || typeof input !== 'object') {
    return { viewMode: fallback.viewMode, previewFullscreen: fallback.previewFullscreen };
  }

  const candidate = input as Partial<ViewState> & LegacyViewFlags;
  const previewFullscreen = typeof candidate.previewFullscreen === 'boolean'
    ? candidate.previewFullscreen
    : fallback.previewFullscreen;

  if (isViewMode(candidate.viewMode)) {
    return { viewMode: candidate.viewMode, previewFullscreen };
  }

  const fallbackEditorVisible = fallback.viewMode !== 'preview';
  const fallbackPreviewHidden = fallback.viewMode === 'editor';
  const editorVisible = typeof candidate.editorVisible === 'boolean'
    ? candidate.editorVisible
    : fallbackEditorVisible;
  const previewHidden = typeof candidate.previewHidden === 'boolean'
    ? candidate.previewHidden
    : fallbackPreviewHidden;

  return {
    viewMode: viewModeFromLegacyFlags(editorVisible, previewHidden),
    previewFullscreen,
  };
}

export function toggleEditorView(state: ViewState): ViewState {
  if (state.previewFullscreen) {
    return { viewMode: 'split', previewFullscreen: false };
  }
  return {
    viewMode: state.viewMode === 'preview' ? 'split' : 'preview',
    previewFullscreen: false,
  };
}

export function togglePreviewView(state: ViewState): ViewState {
  if (state.previewFullscreen) {
    return { viewMode: 'editor', previewFullscreen: false };
  }
  return {
    viewMode: state.viewMode === 'editor' ? 'split' : 'editor',
    previewFullscreen: false,
  };
}

export function togglePreviewFullscreenView(state: ViewState, canPreview: boolean): ViewState {
  if (!canPreview) {
    return { viewMode: state.viewMode, previewFullscreen: false };
  }
  return {
    viewMode: state.viewMode,
    previewFullscreen: !state.previewFullscreen,
  };
}

export function resolveEffectiveView(state: ViewState, context: ViewContext): EffectiveView {
  if (!context.hasPreview) {
    return {
      layoutMode: 'editor',
      displayMode: 'editor',
      editorVisible: true,
      previewHidden: false,
      previewFullscreen: false,
      readerMode: false,
    };
  }

  const forcedEditor = context.editorForced || !context.hasDocument;
  const layoutMode: ViewMode = forcedEditor && state.viewMode === 'preview'
    ? 'split'
    : state.viewMode;
  const previewFullscreen = state.previewFullscreen;
  return {
    layoutMode,
    displayMode: previewFullscreen ? 'preview-fullscreen' : layoutMode,
    editorVisible: layoutMode !== 'preview',
    previewHidden: layoutMode === 'editor' && !previewFullscreen,
    previewFullscreen,
    readerMode: layoutMode === 'preview',
  };
}
