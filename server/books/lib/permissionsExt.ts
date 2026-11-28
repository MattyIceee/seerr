import { Permission } from '@server/lib/permissions';

export enum PermissionExt {
  NONE = 0,
  REQUEST_AUDIOBOOK = 1,
  REQUEST_EBOOK = 2,
  AUTO_APPROVE_AUDIOBOOK = 4,
  AUTO_APPROVE_EBOOK = 8,
}

export type BookFormat = 'audiobook' | 'ebook';

export interface PermissionExtUser {
  permissions: number;
  permissionsExt: number;
}

export function hasPermissionExt(
  required: PermissionExt | PermissionExt[],
  user: PermissionExtUser,
  options: { type: 'and' | 'or' } = { type: 'and' }
): boolean {
  if (
    required === PermissionExt.NONE ||
    (Array.isArray(required) && required.length === 0)
  ) {
    return true;
  }

  if (user.permissions & Permission.ADMIN) {
    return true;
  }

  const permissions = Array.isArray(required) ? required : [required];

  return options.type === 'or'
    ? permissions.some((permission) => !!(user.permissionsExt & permission))
    : permissions.every((permission) => !!(user.permissionsExt & permission));
}

export function canRequestFormat(
  user: PermissionExtUser,
  format: BookFormat
): boolean {
  return hasPermissionExt(
    format === 'audiobook'
      ? PermissionExt.REQUEST_AUDIOBOOK
      : PermissionExt.REQUEST_EBOOK,
    user
  );
}

export function autoApprovesFormat(
  user: PermissionExtUser,
  format: BookFormat
): boolean {
  return hasPermissionExt(
    format === 'audiobook'
      ? PermissionExt.AUTO_APPROVE_AUDIOBOOK
      : PermissionExt.AUTO_APPROVE_EBOOK,
    user
  );
}
