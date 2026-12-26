export type SessionViewMode = 'editor' | 'split' | 'preview';

export interface SessionViewFields {
  viewMode?: SessionViewMode;
  previewFullscreen?: boolean;
  editorVisible?: boolean;
  previewHidden?: boolean;
}

export function persistedViewFields(source: unknown): SessionViewFields {
  if (!source || typeof source !== 'object') {
    return {};
  }

  const candidate = source as Record<string, unknown>;
  const fields: SessionViewFields = {};
  if (candidate.viewMode === 'editor' || candidate.viewMode === 'split' || candidate.viewMode === 'preview') {
    fields.viewMode = candidate.viewMode;
  }
  if (typeof candidate.previewFullscreen === 'boolean') {
    fields.previewFullscreen = candidate.previewFullscreen;
  }
  if (typeof candidate.editorVisible === 'boolean') {
    fields.editorVisible = candidate.editorVisible;
  }
  if (typeof candidate.previewHidden === 'boolean') {
    fields.previewHidden = candidate.previewHidden;
  }
  return fields;
}
