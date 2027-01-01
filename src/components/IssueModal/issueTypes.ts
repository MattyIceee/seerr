import { IssueType } from '@server/constants/issue';

export type IssueMediaType = 'movie' | 'tv' | 'book' | 'manga' | 'comic';

/** Media types each issue type is offered for. The upstream types are for movies and TV; manga/comics rename two book types. */
export const issueTypeMediaTypes: Record<IssueType, IssueMediaType[]> = {
  [IssueType.VIDEO]: ['movie', 'tv'],
  [IssueType.AUDIO]: ['movie', 'tv'],
  [IssueType.SUBTITLES]: ['movie', 'tv'],
  [IssueType.OTHER]: ['movie', 'tv', 'book', 'manga', 'comic'],
  [IssueType.WRONG_EDITION]: ['book', 'manga', 'comic'],
  [IssueType.METADATA]: ['book', 'manga', 'comic'],
  [IssueType.CHAPTERS]: ['book'],
  [IssueType.FILE_QUALITY]: ['book', 'manga', 'comic'],
  [IssueType.MISSING_PAGES]: ['manga', 'comic'],
  [IssueType.WRONG_LANGUAGE]: ['manga'],
  [IssueType.WRONG_ORDER]: ['manga'],
};

export const isIssueTypeOffered = (
  issueType: IssueType,
  mediaType: IssueMediaType
): boolean => issueTypeMediaTypes[issueType].includes(mediaType);
