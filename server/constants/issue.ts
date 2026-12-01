export enum IssueType {
  VIDEO = 1,
  AUDIO = 2,
  SUBTITLES = 3,
  OTHER = 4,
  WRONG_EDITION = 5,
  METADATA = 6,
  CHAPTERS = 7,
  FILE_QUALITY = 8,
}

export enum IssueStatus {
  OPEN = 1,
  RESOLVED = 2,
}

export const IssueTypeName = {
  [IssueType.AUDIO]: 'Audio',
  [IssueType.VIDEO]: 'Video',
  [IssueType.SUBTITLES]: 'Subtitle',
  [IssueType.OTHER]: 'Other',
  [IssueType.WRONG_EDITION]: 'Wrong Edition',
  [IssueType.METADATA]: 'Metadata',
  [IssueType.CHAPTERS]: 'Chapters',
  [IssueType.FILE_QUALITY]: 'File Quality',
};
