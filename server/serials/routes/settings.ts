import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { isAuthenticated } from '@server/middleware/auth';
import {
  comicsForceDisabled,
  mangaForceDisabled,
} from '@server/serials/lib/switch';
import { Router } from 'express';
import { z } from 'zod';

const SerialsSettingsSchema = z.object({
  mangaEnabled: z.boolean(),
  comicsEnabled: z.boolean(),
});

const view = () => ({
  ...getSettings().serials,
  mangaForceDisabled: mangaForceDisabled(),
  comicsForceDisabled: comicsForceDisabled(),
  scriptoriumConfigured: !!getSettings().books.scriptorium.url,
});

/** Settings → Books → Manga / Comics switches (fork). They reuse the books scriptorium connection. */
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
    settings.serials = parsed.data;
    await settings.save();
    return res.status(200).json(view());
  }
);

export default serialsSettingsRoutes;
