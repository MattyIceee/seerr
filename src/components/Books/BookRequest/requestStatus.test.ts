import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaRequestStatus, MediaStatus } from '@server/constants/media';

import { getBookRequestStatus, getRequestedFormats } from './requestStatus';

type Editions = NonNullable<
  Parameters<typeof getBookRequestStatus>[0]['editionRequests']
>;

const make = (
  status: MediaRequestStatus,
  editionRequests: Editions,
  mediaStatus = MediaStatus.UNKNOWN
) => ({ status, media: { status: mediaStatus }, editionRequests });

describe('getBookRequestStatus', () => {
  it('maps a pending request to Requested', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.PENDING, [
          { format: 'ebook', status: MediaRequestStatus.PENDING },
        ])
      ),
      { kind: 'status', status: MediaStatus.PENDING }
    );
  });

  it('maps an approved format to Processing', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.APPROVED, [
          { format: 'audiobook', status: MediaRequestStatus.APPROVED },
        ])
      ),
      { kind: 'status', status: MediaStatus.PROCESSING }
    );
  });

  it('is Available when every requested format is available', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.COMPLETED, [
          {
            format: 'audiobook',
            status: MediaRequestStatus.APPROVED,
            editionStatus: MediaStatus.AVAILABLE,
          },
          {
            format: 'ebook',
            status: MediaRequestStatus.APPROVED,
            editionStatus: MediaStatus.AVAILABLE,
          },
        ])
      ),
      { kind: 'status', status: MediaStatus.AVAILABLE }
    );
  });

  it('is Partially Available when one format is available and another is processing', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.APPROVED, [
          {
            format: 'audiobook',
            status: MediaRequestStatus.APPROVED,
            editionStatus: MediaStatus.AVAILABLE,
          },
          { format: 'ebook', status: MediaRequestStatus.APPROVED },
        ])
      ),
      { kind: 'status', status: MediaStatus.PARTIALLY_AVAILABLE }
    );
  });

  it('ignores a declined edition when judging availability', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.APPROVED, [
          {
            format: 'audiobook',
            status: MediaRequestStatus.APPROVED,
            editionStatus: MediaStatus.AVAILABLE,
          },
          { format: 'ebook', status: MediaRequestStatus.DECLINED },
        ])
      ),
      { kind: 'status', status: MediaStatus.AVAILABLE }
    );
  });

  it('shows a delivered book that left the library as deleted', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.COMPLETED, [
          {
            format: 'ebook',
            status: MediaRequestStatus.COMPLETED,
            editionStatus: MediaStatus.DELETED,
          },
        ])
      ),
      { kind: 'status', status: MediaStatus.DELETED }
    );
  });

  it('keeps declined and failed requests', () => {
    assert.deepEqual(
      getBookRequestStatus(make(MediaRequestStatus.DECLINED, [])),
      { kind: 'declined' }
    );
    assert.deepEqual(
      getBookRequestStatus(make(MediaRequestStatus.FAILED, [])),
      { kind: 'failed' }
    );
  });

  it('falls back to the media status without editions', () => {
    assert.deepEqual(
      getBookRequestStatus(
        make(MediaRequestStatus.APPROVED, [], MediaStatus.PROCESSING)
      ),
      { kind: 'status', status: MediaStatus.PROCESSING }
    );
  });
});

describe('getRequestedFormats', () => {
  it('lists distinct formats, audiobook first', () => {
    assert.deepEqual(
      getRequestedFormats([
        { format: 'ebook' },
        { format: 'audiobook' },
        { format: 'ebook' },
      ]),
      ['audiobook', 'ebook']
    );
  });

  it('is empty without editions', () => {
    assert.deepEqual(getRequestedFormats(undefined), []);
  });
});
