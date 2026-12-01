import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import ExternalAPI from '@server/api/externalapi';
import { IssueType } from '@server/constants/issue';
import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Issue from '@server/entity/Issue';
import IssueComment from '@server/entity/IssueComment';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import EditionRequest from '@server/entity/books/EditionRequest';
import notificationManager, { Notification } from '@server/lib/notifications';
import type { NotificationPayload } from '@server/lib/notifications/agents/agent';
import WebhookAgent from '@server/lib/notifications/agents/webhook';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import axios from 'axios';

// Seeded requests are declined so no insert hook sends a notification of its own.
setupTestDb();

const sendMock = mock.method(
  notificationManager,
  'sendNotification',
  async () => undefined
).mock;

const BOOK = {
  id: 777,
  title: 'The Test Book',
  subtitle: null,
  authors: [
    { id: 1, name: 'Ada Author' },
    { id: 2, name: 'Bo Writer' },
  ],
  coverUrl: 'https://covers.test/777.jpg',
  usersCount: 1,
  hasAudiobook: true,
  hasEbook: true,
  series: [],
};

let server: http.Server;
let scriptoriumStatus = 200;
let scriptoriumCalls = 0;

before(async () => {
  server = http.createServer((req, res) => {
    scriptoriumCalls += 1;
    res.statusCode = scriptoriumStatus;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(scriptoriumStatus === 200 ? BOOK : {}));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  getSettings().books.scriptorium = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    apiKey: 'test-key',
  };
});

after(async () => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  scriptoriumStatus = 200;
  scriptoriumCalls = 0;
  sendMock.resetCalls();
});

const seedBookRequest = async () => {
  const user = await getRepository(User).save(
    new User({ email: 'book-notify@seerr.dev', avatar: '' })
  );
  const media = await getRepository(Media).save(
    new Media({ mediaType: MediaType.BOOK, hardcoverId: BOOK.id })
  );
  const request = await getRepository(MediaRequest).save(
    new MediaRequest({
      type: MediaType.BOOK,
      media,
      requestedBy: user,
      status: MediaRequestStatus.DECLINED,
      is4k: false,
    })
  );

  for (const format of ['audiobook', 'ebook', 'audiobook'] as const) {
    await getRepository(EditionRequest).save(
      new EditionRequest({
        request,
        format,
        status: MediaRequestStatus.DECLINED,
      })
    );
  }

  return { request, media };
};

const lastPayload = (): NotificationPayload => {
  assert.equal(sendMock.callCount(), 1);
  return sendMock.calls[0].arguments[1] as NotificationPayload;
};

describe('book request notifications', () => {
  it('labels the event Book and carries title, author, cover and formats', async () => {
    const { request, media } = await seedBookRequest();

    await MediaRequest.sendNotification(
      request,
      media,
      Notification.MEDIA_PENDING
    );

    const payload = lastPayload();
    assert.equal(payload.event, 'New Book Request');
    assert.equal(payload.subject, 'The Test Book');
    assert.equal(payload.message, 'by Ada Author, Bo Writer');
    assert.equal(payload.image, 'https://covers.test/777.jpg');
    assert.deepEqual(payload.extra, [
      { name: 'Requested Formats', value: 'Audiobook, Ebook' },
    ]);
    assert.equal(scriptoriumCalls, 1);
  });

  it('uses the Book label for every notification type', async () => {
    const { request, media } = await seedBookRequest();
    const expected: [Notification, string][] = [
      [Notification.MEDIA_APPROVED, 'Book Request Approved'],
      [Notification.MEDIA_DECLINED, 'Book Request Declined'],
      [Notification.MEDIA_AVAILABLE, 'Book Now Available'],
      [Notification.MEDIA_FAILED, 'Book Request Failed'],
      [Notification.MEDIA_AUTO_APPROVED, 'Book Request Automatically Approved'],
    ];

    for (const [type, event] of expected) {
      sendMock.resetCalls();
      await MediaRequest.sendNotification(request, media, type);
      assert.equal(lastPayload().event, event);
    }
  });

  it('sends without a cover when scriptorium fails', async () => {
    const { request, media } = await seedBookRequest();
    scriptoriumStatus = 500;

    await MediaRequest.sendNotification(
      request,
      media,
      Notification.MEDIA_PENDING
    );

    const payload = lastPayload();
    assert.equal(payload.event, 'New Book Request');
    assert.equal(payload.subject, 'Unknown Book');
    assert.equal(payload.image, undefined);
  });

  it('builds the webhook payload for a book request', async () => {
    const { request, media } = await seedBookRequest();

    await MediaRequest.sendNotification(
      request,
      media,
      Notification.MEDIA_PENDING
    );

    const template = {
      notification_type: '{{notification_type}}',
      event: '{{event}}',
      subject: '{{subject}}',
      message: '{{message}}',
      image: '{{image}}',
      media: { media_type: '{{media_type}}' },
      '{{extra}}': [],
    };
    const agent = new WebhookAgent({
      enabled: true,
      embedPoster: false,
      types: Notification.MEDIA_PENDING,
      options: {
        webhookUrl: 'https://hooks.test/notify',
        jsonPayload: Buffer.from(
          JSON.stringify(JSON.stringify(template))
        ).toString('base64'),
      },
    });
    const postMock = mock.method(axios, 'post', async () => ({ data: {} }));

    try {
      assert.equal(
        await agent.send(Notification.MEDIA_PENDING, lastPayload()),
        true
      );
      const [url, body] = postMock.mock.calls[0].arguments as [
        string,
        Record<string, unknown>,
      ];
      assert.equal(url, 'https://hooks.test/notify');
      assert.deepEqual(body, {
        notification_type: 'MEDIA_PENDING',
        event: 'New Book Request',
        subject: 'The Test Book',
        message: 'by Ada Author, Bo Writer',
        image: 'https://covers.test/777.jpg',
        media: { media_type: 'book' },
        extra: [{ name: 'Requested Formats', value: 'Audiobook, Ebook' }],
      });
    } finally {
      postMock.mock.restore();
    }
  });
});

describe('movie and TV notifications are unchanged', () => {
  const getMock = mock.method(
    ExternalAPI.prototype as unknown as {
      get: (endpoint: string) => Promise<unknown>;
    },
    'get',
    async (endpoint: string) => {
      void endpoint;

      return {
        id: 5,
        external_ids: {},
        title: 'Some Movie',
        name: 'Some Show',
        release_date: '2020-05-01',
        first_air_date: '2021-06-02',
        overview: 'An overview.',
        poster_path: '/poster.jpg',
        seasons: [],
        videos: { results: [{ type: 'Trailer', key: 'trailer' }] },
      };
    }
  ).mock;

  const seed = async (type: MediaType) => {
    const user = await getRepository(User).save(
      new User({ email: `legacy-${type}@seerr.dev`, avatar: '' })
    );
    const media = await getRepository(Media).save(
      new Media({ mediaType: type, tmdbId: 5 })
    );
    const request = await getRepository(MediaRequest).save(
      new MediaRequest({
        type,
        media,
        requestedBy: user,
        status: MediaRequestStatus.DECLINED,
        is4k: false,
      })
    );
    request.seasons = [];

    return { request, media };
  };

  it('keeps the Movie label and payload', async () => {
    const { request, media } = await seed(MediaType.MOVIE);
    await MediaRequest.sendNotification(
      request,
      media,
      Notification.MEDIA_PENDING
    );

    const payload = lastPayload();
    assert.equal(payload.event, 'New Movie Request');
    assert.equal(payload.subject, 'Some Movie (2020)');
    assert.equal(payload.message, 'An overview.');
    assert.equal(
      payload.image,
      'https://image.tmdb.org/t/p/w600_and_h900_bestv2/poster.jpg'
    );
    assert.equal(payload.extra, undefined);
    assert.ok(getMock.callCount() > 0);
  });

  it('keeps the Series label and payload', async () => {
    const { request, media } = await seed(MediaType.TV);
    await MediaRequest.sendNotification(
      request,
      media,
      Notification.MEDIA_PENDING
    );

    const payload = lastPayload();
    assert.equal(payload.event, 'New Series Request');
    assert.equal(payload.subject, 'Some Show (2021)');
    assert.deepEqual(payload.extra, [{ name: 'Requested Seasons', value: '' }]);
  });
});

describe('book issue notifications', () => {
  it('sends the book title and cover for a new issue', async () => {
    const { media, request } = await seedBookRequest();
    sendMock.resetCalls();

    await getRepository(Issue).save(
      new Issue({
        issueType: IssueType.WRONG_EDITION,
        media,
        createdBy: request.requestedBy,
        comments: [
          new IssueComment({
            user: request.requestedBy,
            message: 'This is the wrong narrator.',
          }),
        ],
      })
    );

    // the subscriber sends without being awaited by the save
    for (let i = 0; i < 100 && sendMock.callCount() === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    const payload = lastPayload();
    assert.equal(payload.event, 'New Wrong Edition Issue Reported');
    assert.equal(payload.subject, 'The Test Book');
    assert.equal(payload.message, 'This is the wrong narrator.');
    assert.equal(payload.image, 'https://covers.test/777.jpg');
  });
});
