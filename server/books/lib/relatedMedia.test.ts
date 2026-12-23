import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { IssueType } from '@server/constants/issue';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Issue from '@server/entity/Issue';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { setupTestDb } from '@server/test/db';
import { getRelatedBookMedia } from './relatedMedia';

let user: User;

setupTestDb();

beforeEach(async () => {
  user = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
});

const seedRequestedBook = async () => {
  const media = await getRepository(Media).save(
    new Media({
      mediaType: MediaType.BOOK,
      hardcoverId: 123,
      status: MediaStatus.PARTIALLY_AVAILABLE,
    })
  );
  const audiobook = await getRepository(Edition).save(
    new Edition({
      media: Promise.resolve(media),
      hardcoverEditionId: 10,
      format: 'audiobook',
      status: MediaStatus.AVAILABLE,
    })
  );
  const ebook = await getRepository(Edition).save(
    new Edition({
      media: Promise.resolve(media),
      hardcoverEditionId: 20,
      format: 'ebook',
      status: MediaStatus.PENDING,
    })
  );
  const request = await getRepository(MediaRequest).save(
    new MediaRequest({
      media,
      type: MediaType.BOOK,
      status: MediaRequestStatus.PENDING,
      requestedBy: user,
    })
  );
  const audiobookRequest = await getRepository(EditionRequest).save(
    new EditionRequest({
      request,
      format: 'audiobook',
      hardcoverEditionId: audiobook.hardcoverEditionId,
      status: MediaRequestStatus.PENDING,
    })
  );
  const ebookRequest = await getRepository(EditionRequest).save(
    new EditionRequest({
      request,
      format: 'ebook',
      hardcoverEditionId: ebook.hardcoverEditionId,
      status: MediaRequestStatus.PENDING,
    })
  );

  return { media, request, audiobookRequest, ebookRequest };
};

describe('getRelatedBookMedia', () => {
  it('loads book editions and requests with their edition requests', async () => {
    const seeded = await seedRequestedBook();

    const media = await getRelatedBookMedia(user, [123, 123, 999]);

    assert.equal(media.length, 1);
    assert.equal(media[0].id, seeded.media.id);
    assert.equal(media[0].hardcoverId, 123);
    assert.equal(media[0].mediaType, MediaType.BOOK);
    assert.equal(media[0].status, MediaStatus.PARTIALLY_AVAILABLE);
    assert.deepEqual(
      media[0].editions.map((edition) => edition.hardcoverEditionId),
      [10, 20]
    );
    assert.deepEqual(media[0].downloadStatus, []);
    assert.equal(media[0].requests.length, 1);

    const request = media[0].requests[0];
    assert.equal(request.id, seeded.request.id);
    assert.equal(request.type, MediaType.BOOK);
    assert.equal(request.status, MediaRequestStatus.PENDING);
    assert.deepEqual(
      request.editionRequests.map((editionRequest) => editionRequest.id),
      [seeded.audiobookRequest.id, seeded.ebookRequest.id]
    );
    assert.deepEqual(
      request.editionRequests.map(
        (editionRequest) => editionRequest.hardcoverEditionId
      ),
      [10, 20]
    );
    // The manage panel reads the book's id from the request.
    assert.equal(request.media.hardcoverId, 123);
    assert.doesNotThrow(() => JSON.stringify(media[0]));
    assert.equal(
      request.editionRequests[0].editionStatus,
      MediaStatus.AVAILABLE
    );
    assert.equal('request' in request.editionRequests[0], false);
    assert.equal('email' in request.requestedBy, false);
    assert.equal('plexToken' in request.requestedBy, false);
  });

  it('includes issues and who reported them', async () => {
    const { media } = await seedRequestedBook();
    await getRepository(Issue).save(
      new Issue({ issueType: IssueType.OTHER, media, createdBy: user })
    );
    const admin = await getRepository(User).findOneByOrFail({ id: 1 });

    const [book] = await getRelatedBookMedia(admin, [123]);

    assert.equal(book.issues.length, 1);
    assert.equal(book.issues[0].createdBy.id, user.id);
  });

  it('does not return other media types or unrelated books', async () => {
    await seedRequestedBook();
    await getRepository(Media).save(
      new Media({
        mediaType: MediaType.MOVIE,
        tmdbId: 123,
        hardcoverId: 123,
      })
    );
    await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 456,
      })
    );

    const media = await getRelatedBookMedia(user, [123]);

    assert.equal(media.length, 1);
    assert.equal(media[0].mediaType, MediaType.BOOK);
    assert.equal(media[0].hardcoverId, 123);
  });

  it('returns empty relations for local books without requests', async () => {
    await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 123,
      })
    );

    const media = await getRelatedBookMedia(user, [123]);

    assert.equal(media.length, 1);
    assert.deepEqual(media[0].editions, []);
    assert.deepEqual(media[0].requests, []);
  });

  it('returns no media for an empty ID list', async () => {
    assert.deepEqual(await getRelatedBookMedia(user, []), []);
  });
});
