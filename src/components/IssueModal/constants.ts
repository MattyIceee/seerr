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
    name: messages.issueWrongEdition,
    issueType: IssueType.WRONG_EDITION,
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
