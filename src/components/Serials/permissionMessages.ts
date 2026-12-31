import defineMessages from '@app/utils/defineMessages';

const serialPermissionMessages = defineMessages(
  'components.Serials.Permissions',
  {
    requestManga: 'Request Manga',
    requestMangaDescription:
      'Grant permission to submit requests for manga, manhwa, manhua and light novels.',
    requestComics: 'Request Comics',
    requestComicsDescription: 'Grant permission to submit requests for comics.',
    autoapproveManga: 'Auto-Approve Manga',
    autoapproveMangaDescription:
      'Grant automatic approval for all manga requests.',
    autoapproveComics: 'Auto-Approve Comics',
    autoapproveComicsDescription:
      'Grant automatic approval for all comic requests.',
  }
);

export default serialPermissionMessages;
