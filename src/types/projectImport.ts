import type { AspectRatioId, ProjectState } from '../types';

export type ImportSourceApp = 'camtasia' | 'filmora' | 'shotcut';

export type ImportSourceFormat =
  | 'camtasia-tscproj'
  | 'camtasia-camproj'
  | 'camtasia-cmproj'
  | 'filmora-wfp'
  | 'filmora-wfpbundle'
  | 'filmora-wve'
  | 'filmora-json'
  | 'shotcut-mlt'
  | 'unknown';

export type ImportIssueSeverity = 'error' | 'warning' | 'info';

export type ImportIssueCategory =
  | 'media'
  | 'effect'
  | 'transition'
  | 'keyframe'
  | 'speed'
  | 'audio'
  | 'text'
  | 'subtitle'
  | 'structure'
  | 'color'
  | 'format';

export interface ImportIssue {
  id: string;
  severity: ImportIssueSeverity;
  category: ImportIssueCategory;
  feature: string;
  message: string;
  suggestion?: string;
  trackName?: string;
  clipName?: string;
  startTime?: number;
  endTime?: number;
  rawPath?: string;
}

export interface ImportMissingMedia {
  oldId: string;
  name: string;
  originalPath: string;
  ext: string;
  expectedDuration: number;
  type: 'video' | 'audio';
  isTrec?: boolean;
  isImage?: boolean;
  usedInClips: number;
  firstStart?: number;
  trackName?: string;
}

export interface ImportStats {
  tracksImported: number;
  videoClipsImported: number;
  audioClipsImported: number;
  cutsDetected: number;
  transitionsMapped: number;
  keyframesImported: number;
  calloutsConverted: number;
  subtitlesImported: number;
  effectsMapped: number;
  colorAdjustmentsMapped: number;
  speedChangesImported: number;
  audioFxMapped: number;
  mediaEmbedded: number;
  mediaMissing: number;
  mediaReused: number;
  warningsCount: number;
  errorsCount: number;
  infoCount: number;
}

export interface ProjectImportResult {
  sourceApp: ImportSourceApp;
  sourceFormat: ImportSourceFormat;
  sourceVersion?: string;
  projectName: string;
  aspectRatio: AspectRatioId;
  originalWidth?: number;
  originalHeight?: number;
  originalFps?: number;
  timeUnit?: string;
  totalDuration: number;
  project: ProjectState;
  missingMedia: ImportMissingMedia[];
  issues: ImportIssue[];
  stats: ImportStats;
  embeddedFilesExtracted: number;
  fileName: string;
}
