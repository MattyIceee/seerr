import { SERIAL_IMAGE_HOSTS } from '@server/serials/imageHosts';

const proxyTypeByHost = new Map<string, string>(
  Object.entries(SERIAL_IMAGE_HOSTS).map(([type, host]) => [host, type])
);

// The characters the image proxy accepts in a path segment (see server/routes/imageproxy.ts).
// A URL with anything else (percent-escapes, a query string) loads directly instead.
const PROXYABLE_PATH = /^(\/([\w.-]+|x\d+@\d+))+$/;

/**
 * A manga or comic image URL (cover, banner) as the browser should load it: through Seerr's image
 * proxy when "Cache Images" is on and the host is allowlisted, otherwise unchanged.
 */
export const serialImageUrl = (src: string, cacheImages: boolean): string => {
  if (!cacheImages || src.startsWith('/')) {
    return src;
  }

  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return src;
  }

  const type = proxyTypeByHost.get(url.host);
  if (
    !type ||
    url.protocol !== 'https:' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !PROXYABLE_PATH.test(url.pathname) ||
    url.pathname
      .split('/')
      .some((segment) => segment === '.' || segment === '..')
  ) {
    return src;
  }

  return `/imageproxy/${type}${url.pathname}`;
};
