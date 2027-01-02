import ImageProxy from '@server/lib/imageproxy';
import { getSettings } from '@server/lib/settings';
import {
  SERIAL_IMAGE_HOSTS,
  SERIAL_IMAGE_NEEDS_REFERER,
  type SerialImageProxyType,
} from '@server/serials/imageHosts';

const MAX_CACHE_SIZE = 1024 * 1024 * 1024;

/** The cache directories of the manga and comic image proxies, for the cleanup job. */
export const SERIAL_IMAGE_CACHE_KEYS = Object.keys(
  SERIAL_IMAGE_HOSTS
) as SerialImageProxyType[];

const proxies = new Map<
  SerialImageProxyType,
  { proxy: ImageProxy; referer: string | undefined }
>();

/**
 * The image proxy for one allowlisted manga/comic host, created on first use like Hardcover's.
 * Hosts that need a Referer get Seerr's application URL; the proxy is rebuilt if that setting changes.
 */
export function serialImageProxy(type: SerialImageProxyType): ImageProxy {
  const referer = SERIAL_IMAGE_NEEDS_REFERER.includes(type)
    ? getSettings().main.applicationUrl || undefined
    : undefined;
  const existing = proxies.get(type);
  if (existing && existing.referer === referer) {
    return existing.proxy;
  }

  const proxy = new ImageProxy(type, `https://${SERIAL_IMAGE_HOSTS[type]}`, {
    rateLimitOptions: {
      maxRequests: 20,
      maxRPS: 50,
    },
    headers: referer ? { Referer: referer } : undefined,
    maxCacheSize: MAX_CACHE_SIZE,
  });
  proxies.set(type, { proxy, referer });
  return proxy;
}
