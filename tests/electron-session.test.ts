import { describe, expect, it } from 'vitest';
import { persistedViewFields } from '../electron/session-view-fields';

describe('Electron persisted session view fields', () => {
  it('preserves canonical per-tab view state through main-process normalization', () => {
    expect(persistedViewFields({
      id: 'file:/docs/a.md',
      viewMode: 'split',
      previewFullscreen: true,
    })).toEqual({
      viewMode: 'split',
      previewFullscreen: true,
    });
  });

  it('preserves legacy flags so the renderer can migrate them once', () => {
    expect(persistedViewFields({
      editorVisible: true,
      previewHidden: true,
    })).toEqual({
      editorVisible: true,
      previewHidden: true,
    });
  });

  it('drops invalid view state values', () => {
    expect(persistedViewFields({
      viewMode: 'unknown',
      previewFullscreen: 'yes',
      editorVisible: 1,
      previewHidden: null,
    })).toEqual({});
    expect(persistedViewFields(null)).toEqual({});
  });
});
