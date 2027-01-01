export enum IssueType {
  VIDEO = 1,
  AUDIO = 2,
  SUBTITLES = 3,
  OTHER = 4,
  WRONG_EDITION = 5,
  METADATA = 6,
  CHAPTERS = 7,
  FILE_QUALITY = 8,
  // Manga and comics (fork, 2027-01-01).
  MISSING_PAGES = 9,
  WRONG_LANGUAGE = 10,
  WRONG_ORDER = 11,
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
  [IssueType.MISSING_PAGES]: 'Missing or Broken Pages',
  [IssueType.WRONG_LANGUAGE]: 'Wrong Language',
  [IssueType.WRONG_ORDER]: 'Wrong Volume or Chapter Order',
};

/** Manga and comics reuse two book types under their own names. */
const SerialIssueTypeName: Partial<Record<IssueType, string>> = {
  [IssueType.WRONG_EDITION]: 'Wrong Series',
  [IssueType.FILE_QUALITY]: 'Image Quality',
};

/** An issue type's name for a media type (`manga`/`comic` rename two book types). */
export const issueTypeNameFor = (
  issueType: IssueType,
  mediaType?: string
): string =>
  ((mediaType === 'manga' || mediaType === 'comic') &&
    SerialIssueTypeName[issueType]) ||
  IssueTypeName[issueType];
