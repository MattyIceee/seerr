import defineMessages from '@app/utils/defineMessages';
import { IssueType } from '@server/constants/issue';
import type { MessageDescriptor } from 'react-intl';

const messages = defineMessages('components.IssueModal', {
  issueAudio: 'Audio',
  issueVideo: 'Video',
  issueSubtitles: 'Subtitle',
  issueOther: 'Other',
  issueWrongEdition: 'Wrong edition',
  issueMetadata: 'Metadata',
  issueChapters: 'Chapters',
  issueFileQuality: 'File quality',
  issueMissingPages: 'Missing or broken pages',
  issueWrongLanguage: 'Wrong language',
  issueWrongOrder: 'Wrong volume or chapter order',
  issueWrongSeries: 'Wrong series',
  issueImageQuality: 'Image quality',
});

interface IssueOption {
  name: MessageDescriptor;
  issueType: IssueType;
}

export const issueOptions: IssueOption[] = [
  {
    name: messages.issueVideo,
    issueType: IssueType.VIDEO,
  },
  {
    name: messages.issueAudio,
    issueType: IssueType.AUDIO,
  },
  {
    name: messages.issueSubtitles,
    issueType: IssueType.SUBTITLES,
  },
  {
    name: messages.issueMissingPages,
    issueType: IssueType.MISSING_PAGES,
  },
  {
    name: messages.issueWrongLanguage,
    issueType: IssueType.WRONG_LANGUAGE,
  },
  {
    name: messages.issueWrongEdition,
    issueType: IssueType.WRONG_EDITION,
  },
  {
    name: messages.issueWrongOrder,
    issueType: IssueType.WRONG_ORDER,
  },
  {
    name: messages.issueMetadata,
    issueType: IssueType.METADATA,
  },
  {
    name: messages.issueChapters,
    issueType: IssueType.CHAPTERS,
  },
  {
    name: messages.issueFileQuality,
    issueType: IssueType.FILE_QUALITY,
  },
  {
    name: messages.issueOther,
    issueType: IssueType.OTHER,
  },
];

/** Manga and comics reuse two book types under their own names. */
const serialNames: Partial<Record<IssueType, MessageDescriptor>> = {
  [IssueType.WRONG_EDITION]: messages.issueWrongSeries,
  [IssueType.FILE_QUALITY]: messages.issueImageQuality,
};

/** An issue type's label for a media type, or undefined for an unknown type. */
export const issueTypeLabel = (
  issueType: IssueType | undefined,
  mediaType?: string
): MessageDescriptor | undefined =>
  ((mediaType === 'manga' || mediaType === 'comic') &&
    issueType !== undefined &&
    serialNames[issueType]) ||
  issueOptions.find((option) => option.issueType === issueType)?.name;
