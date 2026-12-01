import { IssueType } from '@server/constants/issue';

export type IssueMediaType = 'movie' | 'tv' | 'book';

/** Media types each issue type is offered for. The upstream types are for movies and TV. */
export const issueTypeMediaTypes: Record<IssueType, IssueMediaType[]> = {
  [IssueType.VIDEO]: ['movie', 'tv'],
  [IssueType.AUDIO]: ['movie', 'tv'],
  [IssueType.SUBTITLES]: ['movie', 'tv'],
  [IssueType.OTHER]: ['movie', 'tv', 'book'],
  [IssueType.WRONG_EDITION]: ['book'],
  [IssueType.METADATA]: ['book'],
  [IssueType.CHAPTERS]: ['book'],
  [IssueType.FILE_QUALITY]: ['book'],
};

export const isIssueTypeOffered = (
  issueType: IssueType,
  mediaType: IssueMediaType
): boolean => issueTypeMediaTypes[issueType].includes(mediaType);
