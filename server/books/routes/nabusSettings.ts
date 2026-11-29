import NabusAPI from '@server/books/api/nabus';
import { Permission } from '@server/lib/permissions';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';
import { z } from 'zod';

const API_KEY_PLACEHOLDER = '********';

const nabusConnectionSchema = z.object({
  id: z.number().int().nonnegative().optional(),
  hostname: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  useSsl: z.boolean(),
  baseUrl: z.string().optional(),
  apiKey: z.string().min(1),
});

const nabusSettingsInputSchema = nabusConnectionSchema.extend({
  name: z.string().trim().min(1),
  isDefault: z.boolean(),
  syncEnabled: z.boolean(),
  audiobookProfileId: z.number().int().nonnegative(),
  audiobookRootFolder: z.string().min(1),
  ebookProfileId: z.number().int().nonnegative(),
  ebookRootFolder: z.string().min(1),
});

const maskNabusSettings = (nabus: NabusSettings): NabusSettings => ({
  ...nabus,
  apiKey: nabus.apiKey ? API_KEY_PLACEHOLDER : nabus.apiKey,
});

const resolveApiKey = (
  apiKey: string,
  id: number | undefined,
  instances: NabusSettings[]
): string | undefined =>
  apiKey === API_KEY_PLACEHOLDER
    ? instances.find((instance) => instance.id === id)?.apiKey
    : apiKey;

const nabusSettingsRoutes = Router();

nabusSettingsRoutes.use(isAuthenticated(Permission.MANAGE_SETTINGS));

nabusSettingsRoutes.get('/', (_req, res) => {
  res.status(200).json(getSettings().books.nabus.map(maskNabusSettings));
});

nabusSettingsRoutes.post('/', async (req, res, next) => {
  const bodyResult = nabusSettingsInputSchema.safeParse(req.body);

  if (!bodyResult.success) {
    return next({ status: 400, message: 'Invalid nabus settings.' });
  }

  const instances = getSettings().books.nabus;
  const apiKey = resolveApiKey(bodyResult.data.apiKey, undefined, instances);

  if (!apiKey) {
    return next({ status: 400, message: 'A valid nabus API key is required.' });
  }

  const id =
    instances.reduce((max, instance) => Math.max(max, instance.id), -1) + 1;
  const newNabus: NabusSettings = {
    ...bodyResult.data,
    id,
    apiKey,
  };

  if (newNabus.isDefault) {
    instances.forEach((instance) => {
      instance.isDefault = false;
    });
  }

  getSettings().books.nabus = [...instances, newNabus];
  await getSettings().save();

  return res.status(201).json(maskNabusSettings(newNabus));
});

nabusSettingsRoutes.post<undefined, unknown, unknown>(
  '/test',
  async (req, res, next) => {
    const bodyResult = nabusConnectionSchema.safeParse(req.body ?? {});

    if (!bodyResult.success) {
      return next({
        status: 400,
        message: 'Invalid nabus connection settings.',
      });
    }

    const instances = getSettings().books.nabus;
    const apiKey = resolveApiKey(
      bodyResult.data.apiKey,
      bodyResult.data.id,
      instances
    );

    if (!apiKey) {
      return next({
        status: 400,
        message: 'A valid nabus API key is required.',
      });
    }

    try {
      const nabus = new NabusAPI({
        apiKey,
        url: NabusAPI.buildUrl(bodyResult.data),
      });
      const [status, profiles, rootFolders] = await Promise.all([
        nabus.getSystemStatus(),
        nabus.getProfiles(),
        nabus.getRootFolders(),
      ]);

      return res.status(200).json({
        version: status.version,
        healthy: status.healthy,
        profiles,
        rootFolders,
      });
    } catch {
      logger.error('Failed to test nabus', {
        label: 'nabus',
      });

      return next({ status: 500, message: 'Failed to connect to nabus' });
    }
  }
);

nabusSettingsRoutes.put<{ id: string }, unknown, unknown>(
  '/:id',
  async (req, res, next) => {
    const id = Number(req.params.id);
    const instances = getSettings().books.nabus;
    const nabusIndex = instances.findIndex((instance) => instance.id === id);

    if (!Number.isInteger(id) || nabusIndex === -1) {
      return next({
        status: 404,
        message: 'Nabus settings instance not found',
      });
    }

    const bodyResult = nabusSettingsInputSchema.safeParse(req.body);

    if (!bodyResult.success) {
      return next({ status: 400, message: 'Invalid nabus settings.' });
    }

    const apiKey = resolveApiKey(bodyResult.data.apiKey, id, instances);

    if (!apiKey) {
      return next({
        status: 400,
        message: 'A valid nabus API key is required.',
      });
    }

    const updatedNabus: NabusSettings = {
      ...bodyResult.data,
      id,
      apiKey,
    };

    if (updatedNabus.isDefault) {
      instances.forEach((instance) => {
        instance.isDefault = false;
      });
    }

    instances[nabusIndex] = updatedNabus;
    await getSettings().save();

    return res.status(200).json(maskNabusSettings(updatedNabus));
  }
);

nabusSettingsRoutes.delete<{ id: string }>('/:id', async (req, res, next) => {
  const id = Number(req.params.id);
  const instances = getSettings().books.nabus;
  const nabusIndex = instances.findIndex((instance) => instance.id === id);

  if (!Number.isInteger(id) || nabusIndex === -1) {
    return next({ status: 404, message: 'Nabus settings instance not found' });
  }

  const [removed] = instances.splice(nabusIndex, 1);
  await getSettings().save();

  return res.status(200).json(maskNabusSettings(removed));
});

export default nabusSettingsRoutes;
