/**
 * Manga and comic image hosts the image proxy may fetch from (fork), one proxy type per host.
 * Shared by the server route and `CachedImage`, so it imports nothing. Never an open proxy:
 * a type not listed here is refused.
 */
export const SERIAL_IMAGE_HOSTS = {
  metron: 'static.metron.cloud',
  comicvine: 'comicvine.gamespot.com',
  // MangaBaka's resized covers (`/imgproxy/plain/x250@1/<base64>`).
  mangabaka: 'cdn.mangabaka.dev',
  // MangaBaka's original covers.
  'mangabaka-images': 'images.mangabaka.dev',
  // MangaBaka's newer cover CDN (`/plain/w<width>/<base64>.<format>`).
  'mangabaka-org': 'cdn.mangabaka.org',
  // AniList banners.
  anilist: 's4.anilist.co',
} as const;

export type SerialImageProxyType = keyof typeof SERIAL_IMAGE_HOSTS;

/** MangaBaka answers 403 to image requests without a Referer (from 2027-03-01). */
export const SERIAL_IMAGE_NEEDS_REFERER: readonly SerialImageProxyType[] = [
  'mangabaka',
  'mangabaka-images',
  'mangabaka-org',
];

export const isSerialImageProxyType = (
  type: string
): type is SerialImageProxyType =>
  Object.prototype.hasOwnProperty.call(SERIAL_IMAGE_HOSTS, type);
