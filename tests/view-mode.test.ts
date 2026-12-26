import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW_STATE,
  normalizeViewState,
  resolveEffectiveView,
  toggleEditorView,
  togglePreviewFullscreenView,
  togglePreviewView,
  type ViewContext,
  type ViewState,
} from '@/renderer/lib/view-mode';

const markdownContext: ViewContext = {
  hasDocument: true,
  hasPreview: true,
  editorForced: false,
};

function state(viewMode: ViewState['viewMode'], previewFullscreen = false): ViewState {
  return { viewMode, previewFullscreen };
}

describe('view mode state', () => {
  it('defaults to preview-only state', () => {
    expect(DEFAULT_VIEW_STATE).toEqual({ viewMode: 'preview', previewFullscreen: false });
  });

  it('normalizes new viewMode values and keeps preview fullscreen', () => {
    expect(normalizeViewState({ viewMode: 'editor', previewFullscreen: true })).toEqual({
      viewMode: 'editor',
      previewFullscreen: true,
    });
    expect(normalizeViewState({ viewMode: 'split' })).toEqual({
      viewMode: 'split',
      previewFullscreen: false,
    });
    expect(normalizeViewState({ viewMode: 'preview' })).toEqual({
      viewMode: 'preview',
      previewFullscreen: false,
    });
  });

  it('migrates legacy editorVisible and previewHidden flags without blank states', () => {
    expect(normalizeViewState({ editorVisible: false, previewHidden: false })).toEqual({
      viewMode: 'preview',
      previewFullscreen: false,
    });
    expect(normalizeViewState({ editorVisible: true, previewHidden: false })).toEqual({
      viewMode: 'split',
      previewFullscreen: false,
    });
    expect(normalizeViewState({ editorVisible: true, previewHidden: true })).toEqual({
      viewMode: 'editor',
      previewFullscreen: false,
    });
    expect(normalizeViewState({ editorVisible: false, previewHidden: true })).toEqual({
      viewMode: 'preview',
      previewFullscreen: false,
    });
  });

  it('prefers viewMode over legacy flags', () => {
    expect(normalizeViewState({
      viewMode: 'split',
      editorVisible: true,
      previewHidden: true,
    })).toEqual({
      viewMode: 'split',
      previewFullscreen: false,
    });
  });

  it('merges partial legacy flags with fallback view state', () => {
    expect(normalizeViewState(
      { editorVisible: true },
      { viewMode: 'preview', previewFullscreen: false },
    )).toEqual({ viewMode: 'split', previewFullscreen: false });
    expect(normalizeViewState(
      { previewHidden: true },
      { viewMode: 'split', previewFullscreen: false },
    )).toEqual({ viewMode: 'editor', previewFullscreen: false });
    expect(normalizeViewState(
      {},
      { viewMode: 'editor', previewFullscreen: true },
    )).toEqual({ viewMode: 'editor', previewFullscreen: true });
  });

  it('ignores unknown values and falls back safely', () => {
    expect(normalizeViewState({ viewMode: 'unknown' as never }, state('split'))).toEqual({
      viewMode: 'split',
      previewFullscreen: false,
    });
    expect(normalizeViewState(null, state('editor'))).toEqual({
      viewMode: 'editor',
      previewFullscreen: false,
    });
    expect(normalizeViewState(null, state('editor', true))).toEqual({
      viewMode: 'editor',
      previewFullscreen: true,
    });
  });
});

describe('view mode transitions', () => {
  it('Cmd/Ctrl+E toggles editor visibility while keeping preview visible', () => {
    expect(toggleEditorView(state('editor'))).toEqual(state('preview'));
    expect(toggleEditorView(state('split'))).toEqual(state('preview'));
    expect(toggleEditorView(state('preview'))).toEqual(state('split'));
  });

  it('Cmd/Ctrl+P toggles preview visibility while keeping editor visible', () => {
    expect(toggleEditorView(state('editor'))).toEqual(state('preview'));
    expect(togglePreviewView(state('editor'))).toEqual(state('split'));
    expect(togglePreviewView(state('split'))).toEqual(state('editor'));
    expect(togglePreviewView(state('preview'))).toEqual(state('editor'));
  });

  it('exits fullscreen preview when toggling editor or preview', () => {
    expect(toggleEditorView(state('split', true))).toEqual(state('split'));
    expect(toggleEditorView(state('preview', true))).toEqual(state('split'));
    expect(togglePreviewView(state('split', true))).toEqual(state('editor'));
    expect(togglePreviewView(state('preview', true))).toEqual(state('editor'));
  });

  it('toggles fullscreen independently and restores the layout mode', () => {
    const splitFullscreen = togglePreviewFullscreenView(state('split'), true);
    expect(splitFullscreen).toEqual(state('split', true));
    expect(togglePreviewFullscreenView(splitFullscreen, true)).toEqual(state('split'));

    const previewFullscreen = togglePreviewFullscreenView(state('preview'), true);
    expect(previewFullscreen).toEqual(state('preview', true));
    expect(togglePreviewFullscreenView(previewFullscreen, true)).toEqual(state('preview'));
  });

  it('clears fullscreen when preview is unavailable', () => {
    expect(togglePreviewFullscreenView(state('split', true), false)).toEqual(state('split'));
    expect(togglePreviewFullscreenView(state('split'), false)).toEqual(state('split'));
  });
});

describe('effective view presentation', () => {
  it('derives panel visibility and classes for the three layout modes', () => {
    expect(resolveEffectiveView(state('editor'), markdownContext)).toEqual({
      layoutMode: 'editor',
      displayMode: 'editor',
      editorVisible: true,
      previewHidden: true,
      previewFullscreen: false,
      readerMode: false,
    });
    expect(resolveEffectiveView(state('split'), markdownContext)).toEqual({
      layoutMode: 'split',
      displayMode: 'split',
      editorVisible: true,
      previewHidden: false,
      previewFullscreen: false,
      readerMode: false,
    });
    expect(resolveEffectiveView(state('preview'), markdownContext)).toEqual({
      layoutMode: 'preview',
      displayMode: 'preview',
      editorVisible: false,
      previewHidden: false,
      previewFullscreen: false,
      readerMode: true,
    });
  });

  it('never marks preview hidden while fullscreen preview is active', () => {
    expect(resolveEffectiveView(state('editor', true), markdownContext)).toMatchObject({
      layoutMode: 'editor',
      displayMode: 'preview-fullscreen',
      previewHidden: false,
      previewFullscreen: true,
      readerMode: false,
    });
    expect(resolveEffectiveView(state('split', true), markdownContext)).toMatchObject({
      layoutMode: 'split',
      displayMode: 'preview-fullscreen',
      previewHidden: false,
      previewFullscreen: true,
      readerMode: false,
    });
    expect(resolveEffectiveView(state('preview', true), markdownContext)).toMatchObject({
      layoutMode: 'preview',
      displayMode: 'preview-fullscreen',
      previewHidden: false,
      previewFullscreen: true,
      readerMode: true,
    });
  });

  it('keeps the editor visible for forced-editor documents', () => {
    expect(resolveEffectiveView(state('preview'), {
      hasDocument: true,
      hasPreview: true,
      editorForced: true,
    })).toMatchObject({
      layoutMode: 'split',
      displayMode: 'split',
      editorVisible: true,
      previewHidden: false,
      readerMode: false,
    });
  });

  it('forces editor-only presentation for documents without preview', () => {
    expect(resolveEffectiveView(state('split', true), {
      hasDocument: true,
      hasPreview: false,
      editorForced: true,
    })).toEqual({
      layoutMode: 'editor',
      displayMode: 'editor',
      editorVisible: true,
      previewHidden: false,
      previewFullscreen: false,
      readerMode: false,
    });
  });

  it('keeps the editor visible when no document is open', () => {
    expect(resolveEffectiveView(state('preview'), {
      hasDocument: false,
      hasPreview: true,
      editorForced: false,
    })).toMatchObject({
      layoutMode: 'split',
      editorVisible: true,
      readerMode: false,
    });
  });
});
