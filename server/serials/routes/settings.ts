import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { isAuthenticated } from '@server/middleware/auth';
import ThothAPI from '@server/serials/api/thoth';
import {
  comicsForceDisabled,
  mangaForceDisabled,
} from '@server/serials/lib/switch';
import { Router } from 'express';
import { z } from 'zod';

const API_KEY_PLACEHOLDER = '********';

const SerialsSettingsSchema = z.object({
  mangaEnabled: z.boolean(),
  comicsEnabled: z.boolean(),
  thoth: z
    .object({
      url: z.string().trim().max(500),
      apiKey: z.string().max(500),
      externalUrl: z.string().trim().max(500).optional(),
    })
    .optional(),
  followFuture: z.boolean().optional(),
});

const ThothTestSchema = z.object({
  url: z.string().trim().min(1).max(500),
  apiKey: z.string().max(500),
});

const view = () => {
  const serials = getSettings().serials;
  return {
    mangaEnabled: serials.mangaEnabled,
    comicsEnabled: serials.comicsEnabled,
    followFuture: serials.followFuture,
    thoth: {
      url: serials.thoth.url,
      apiKey: serials.thoth.apiKey ? API_KEY_PLACEHOLDER : '',
      externalUrl: serials.thoth.externalUrl ?? '',
    },
    mangaForceDisabled: mangaForceDisabled(),
    comicsForceDisabled: comicsForceDisabled(),
    scriptoriumConfigured: !!getSettings().books.scriptorium.url,
  };
};

/** `********` keeps the stored key. */
const resolveApiKey = (apiKey: string) =>
  apiKey === API_KEY_PLACEHOLDER ? getSettings().serials.thoth.apiKey : apiKey;

/** Settings → Books → Manga & Comics (fork): the section switches and the Thoth connection. */
const serialsSettingsRoutes = Router();

serialsSettingsRoutes.get(
  '/',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  (_req, res) => res.status(200).json(view())
);

serialsSettingsRoutes.post(
  '/',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  async (req, res) => {
    const parsed = SerialsSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ message: 'Invalid manga/comics settings.' });
    }
    const settings = getSettings();
    const current = settings.serials;
    const { thoth, followFuture, ...switches } = parsed.data;
    settings.serials = {
      ...current,
      ...switches,
      followFuture: followFuture ?? current.followFuture,
      thoth: thoth
        ? {
            url: thoth.url,
            apiKey: resolveApiKey(thoth.apiKey),
            externalUrl: thoth.externalUrl ?? current.thoth.externalUrl,
          }
        : current.thoth,
    };
    await settings.save();
    return res.status(200).json(view());
  }
);

serialsSettingsRoutes.post(
  '/test-thoth',
  isAuthenticated(Permission.MANAGE_SETTINGS),
  async (req, res) => {
    const parsed = ThothTestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: 'A Thoth URL is required.' });
    }
    try {
      const thoth = new ThothAPI({
        url: parsed.data.url,
        apiKey: resolveApiKey(parsed.data.apiKey),
      });
      const status = await thoth.getSystemStatus();
      return res.status(200).json({ version: status.version });
    } catch {
      return res.status(400).json({ message: 'Unable to connect to Thoth.' });
    }
  }
);

export default serialsSettingsRoutes;
