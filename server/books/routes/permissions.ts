import { PermissionExt } from '@server/books/lib/permissionsExt';
import dataSource from '@server/datasource';
import { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';

interface BulkGrantResult {
  granted: number;
  alreadyDone: boolean;
}

const requestPermissions =
  Permission.REQUEST |
  Permission.REQUEST_MOVIE |
  Permission.REQUEST_TV |
  Permission.ADMIN;
const grantPermissions =
  PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK;

let bulkGrantPromise: Promise<BulkGrantResult> | undefined;

const grantRequesterPermissions = async (): Promise<number> =>
  dataSource.transaction(async (entityManager) => {
    const users = await entityManager
      .createQueryBuilder(User, 'user')
      .select(['user.id', 'user.permissions', 'user.permissionsExt'])
      .where('(user.permissions & :requestPermissions) <> 0', {
        requestPermissions,
      })
      .orderBy('user.id', 'ASC')
      .getMany();

    let granted = 0;

    for (const user of users) {
      const permissionsExt = user.permissionsExt | grantPermissions;

      if (permissionsExt !== user.permissionsExt) {
        await entityManager.update(User, user.id, { permissionsExt });
        granted += 1;
      }
    }

    return granted;
  });

const runBulkGrant = async (): Promise<BulkGrantResult> => {
  const settings = getSettings();

  if (settings.books.bulkGrantDone) {
    return { granted: 0, alreadyDone: true };
  }

  const granted = await grantRequesterPermissions();
  settings.books.bulkGrantDone = true;

  try {
    await settings.save();
  } catch (error) {
    settings.books.bulkGrantDone = false;
    throw error;
  }

  return { granted, alreadyDone: false };
};

const bulkGrant = (): Promise<BulkGrantResult> => {
  if (!bulkGrantPromise) {
    bulkGrantPromise = runBulkGrant().finally(() => {
      bulkGrantPromise = undefined;
    });
  }

  return bulkGrantPromise;
};

const bookPermissionRoutes = Router();

bookPermissionRoutes.post(
  '/bulk-grant',
  isAuthenticated(Permission.MANAGE_USERS),
  async (_req, res, next) => {
    try {
      return res.status(200).json(await bulkGrant());
    } catch (error) {
      return next({ status: 500, message: error.message });
    }
  }
);

export default bookPermissionRoutes;
