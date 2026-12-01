import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';
import { initI18n } from '@server/i18n';
import { Notification } from '@server/lib/notifications';
import { getSettings } from '@server/lib/settings';
import type { NotificationPayload } from './agent';
import DiscordAgent from './discord';
import GotifyAgent from './gotify';
import { getMediaPath } from './mediaPath';
import NtfyAgent from './ntfy';
import PushoverAgent from './pushover';
import SlackAgent from './slack';
import TelegramAgent from './telegram';
import WebPushAgent from './webpush';

const APP_URL = 'https://seerr.example.test';

const movie = { mediaType: MediaType.MOVIE, tmdbId: 603 } as Media;
const tv = { mediaType: MediaType.TV, tmdbId: 1399 } as Media;
const book = {
  mediaType: MediaType.BOOK,
  hardcoverId: 4242,
  tmdbId: undefined,
} as unknown as Media;

const payloadFor = (media: Media): NotificationPayload => ({
  event: 'Request Approved',
  subject: 'Subject',
  notifySystem: true,
  notifyAdmin: true,
  media,
});

const EXPECTED = [
  { media: movie, path: '/movie/603' },
  { media: tv, path: '/tv/1399' },
  { media: book, path: '/book/4242' },
];

describe('getMediaPath', () => {
  it('keeps the movie and TV paths unchanged', () => {
    assert.equal(getMediaPath(movie), '/movie/603');
    assert.equal(getMediaPath(tv), '/tv/1399');
  });

  it('links a book to its hardcover id', () => {
    assert.equal(getMediaPath(book), '/book/4242');
  });
});

describe('notification agent media links', () => {
  const settings = getSettings();
  const previousUrl = settings.main.applicationUrl;

  initI18n();
  settings.main.applicationUrl = APP_URL;

  const build = {
    discord: (payload: NotificationPayload) =>
      new DiscordAgent().buildEmbed(Notification.MEDIA_APPROVED, payload),
    slack: (payload: NotificationPayload) =>
      new SlackAgent().buildEmbed(Notification.MEDIA_APPROVED, payload),
    gotify: (payload: NotificationPayload) =>
      (
        new GotifyAgent() as unknown as {
          getNotificationPayload: (...args: unknown[]) => unknown;
        }
      ).getNotificationPayload(Notification.MEDIA_APPROVED, payload),
    ntfy: (payload: NotificationPayload) =>
      (
        new NtfyAgent() as unknown as {
          buildPayload: (...args: unknown[]) => unknown;
        }
      ).buildPayload(Notification.MEDIA_APPROVED, payload),
    telegram: (payload: NotificationPayload) =>
      (
        new TelegramAgent() as unknown as {
          getNotificationPayload: (...args: unknown[]) => unknown;
        }
      ).getNotificationPayload(Notification.MEDIA_APPROVED, payload),
    pushover: async (payload: NotificationPayload) =>
      (
        new PushoverAgent() as unknown as {
          getNotificationPayload: (...args: unknown[]) => Promise<unknown>;
        }
      ).getNotificationPayload(Notification.MEDIA_APPROVED, payload),
    webpush: (payload: NotificationPayload) =>
      (
        new WebPushAgent() as unknown as {
          getNotificationPayload: (...args: unknown[]) => unknown;
        }
      ).getNotificationPayload(Notification.MEDIA_APPROVED, payload),
  };

  for (const [agent, buildPayload] of Object.entries(build)) {
    it(`${agent} links movies, TV and books to the right page`, async () => {
      for (const { media, path } of EXPECTED) {
        const text = JSON.stringify(await buildPayload(payloadFor(media)));
        const expected =
          agent === 'webpush' ? JSON.stringify(path) : `${APP_URL}${path}`;

        assert.ok(
          text.includes(expected),
          `${agent}: expected ${expected} in ${text}`
        );
        assert.equal(text.includes('undefined'), false, text);
      }
    });
  }

  it('restores the application url', () => {
    settings.main.applicationUrl = previousUrl;
  });
});
