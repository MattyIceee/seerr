import { Router } from 'express';

/**
 * Express keeps the path of a route but not the path a router was mounted at.
 * Importing this module before any router is built records the mount path on
 * each layer, so a test can list the full path of every registered route.
 * Import it first in the test file.
 */

interface RecordedLayer {
  handle: { stack?: RecordedLayer[] };
  route?: {
    path: unknown;
    methods?: Record<string, boolean>;
    stack: { method?: string }[];
  };
  mountPath?: unknown;
}

interface RouterLike {
  use: (...args: unknown[]) => unknown;
  stack: RecordedLayer[];
}

const patchUse = (): void => {
  let owner: object | null = Router() as unknown as object;

  while (owner && !Object.prototype.hasOwnProperty.call(owner, 'use')) {
    owner = Object.getPrototypeOf(owner);
  }

  if (!owner) {
    throw new Error('Unable to find express Router.use to record mount paths');
  }

  const holder = owner as { use: RouterLike['use'] };

  if ((holder.use as { recordsMountPath?: boolean }).recordsMountPath) {
    return;
  }

  const original = holder.use;
  const recording = function (this: RouterLike, ...args: unknown[]) {
    const before = this.stack.length;
    const first = args[0];
    const hasPath =
      typeof first === 'string' ||
      first instanceof RegExp ||
      (Array.isArray(first) && typeof first[0] !== 'function');
    const result = original.apply(this, args);

    for (const layer of this.stack.slice(before)) {
      layer.mountPath = hasPath ? first : '/';
    }

    return result;
  };

  (recording as { recordsMountPath?: boolean }).recordsMountPath = true;
  holder.use = recording;
};

patchUse();

export interface RegisteredRoute {
  method: string;
  /** Express path pattern, e.g. `/book/:hardcoverId`. */
  pattern: string;
}

const joinPaths = (prefix: string, path: string): string =>
  `${prefix}/${path}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');

/** Every route registered on a router, including those on nested routers. */
export const collectRoutes = (
  router: unknown,
  prefix = '',
  unsupported: string[] = []
): RegisteredRoute[] => {
  const routes: RegisteredRoute[] = [];

  for (const layer of (router as RouterLike).stack) {
    if (layer.route) {
      const path = layer.route.path;

      if (typeof path !== 'string') {
        unsupported.push(`${prefix} route with a non-string path`);
        continue;
      }

      const methods = Object.keys(layer.route.methods ?? {}).filter(
        (method) => layer.route?.methods?.[method]
      );

      for (const method of methods) {
        routes.push({
          method: method === '_all' ? 'get' : method,
          pattern: joinPaths(prefix, path),
        });
      }
    } else if (layer.handle.stack) {
      if (
        layer.mountPath !== undefined &&
        typeof layer.mountPath !== 'string'
      ) {
        unsupported.push(`${prefix} router mounted at a non-string path`);
        continue;
      }

      routes.push(
        ...collectRoutes(
          layer.handle,
          joinPaths(prefix, (layer.mountPath as string | undefined) ?? '/'),
          unsupported
        )
      );
    }
  }

  return routes;
};

/** Fills path parameters with sample values so the pattern can be requested. */
export const concretePath = (pattern: string): string =>
  pattern
    .replace(/[{}]/g, '')
    .replace(/:[A-Za-z0-9_]+\??/g, '1')
    .replace(/\*[A-Za-z0-9_]*/g, 'x')
    .replace(/\/+/g, '/');
