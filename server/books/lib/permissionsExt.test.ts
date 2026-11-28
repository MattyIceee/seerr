import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import {
  PermissionExt,
  autoApprovesFormat,
  canRequestFormat,
  hasPermissionExt,
} from './permissionsExt';

const userWith = (permissionsExt: number, permissions = Permission.NONE) => ({
  permissions,
  permissionsExt,
});

describe('hasPermissionExt', () => {
  it('checks each extended permission bit independently', () => {
    for (const permission of [
      PermissionExt.REQUEST_AUDIOBOOK,
      PermissionExt.REQUEST_EBOOK,
      PermissionExt.AUTO_APPROVE_AUDIOBOOK,
      PermissionExt.AUTO_APPROVE_EBOOK,
    ]) {
      assert.equal(hasPermissionExt(permission, userWith(permission)), true);
      assert.equal(
        hasPermissionExt(permission, userWith(PermissionExt.NONE)),
        false
      );
    }

    assert.equal(
      hasPermissionExt(
        PermissionExt.REQUEST_AUDIOBOOK,
        userWith(PermissionExt.REQUEST_EBOOK)
      ),
      false
    );
  });

  it('supports and/or checks', () => {
    const user = userWith(
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK
    );

    assert.equal(
      hasPermissionExt(
        [PermissionExt.REQUEST_AUDIOBOOK, PermissionExt.REQUEST_EBOOK],
        user
      ),
      true
    );
    assert.equal(
      hasPermissionExt(
        [PermissionExt.REQUEST_AUDIOBOOK, PermissionExt.AUTO_APPROVE_AUDIOBOOK],
        user
      ),
      false
    );
    assert.equal(
      hasPermissionExt(
        [PermissionExt.REQUEST_AUDIOBOOK, PermissionExt.AUTO_APPROVE_AUDIOBOOK],
        user,
        { type: 'or' }
      ),
      true
    );
    assert.equal(
      hasPermissionExt([PermissionExt.AUTO_APPROVE_AUDIOBOOK], user, {
        type: 'or',
      }),
      false
    );
  });

  it('grants every extended permission to upstream admins', () => {
    const admin = userWith(PermissionExt.NONE, Permission.ADMIN);

    for (const permission of [
      PermissionExt.REQUEST_AUDIOBOOK,
      PermissionExt.REQUEST_EBOOK,
      PermissionExt.AUTO_APPROVE_AUDIOBOOK,
      PermissionExt.AUTO_APPROVE_EBOOK,
    ]) {
      assert.equal(hasPermissionExt(permission, admin), true);
    }
  });

  it('does not inherit generic request or auto-approve permissions', () => {
    const user = userWith(
      PermissionExt.NONE,
      Permission.REQUEST | Permission.AUTO_APPROVE
    );

    assert.equal(
      hasPermissionExt(PermissionExt.REQUEST_AUDIOBOOK, user),
      false
    );
    assert.equal(hasPermissionExt(PermissionExt.REQUEST_EBOOK, user), false);
    assert.equal(
      hasPermissionExt(PermissionExt.AUTO_APPROVE_AUDIOBOOK, user),
      false
    );
    assert.equal(
      hasPermissionExt(PermissionExt.AUTO_APPROVE_EBOOK, user),
      false
    );
  });

  it('allows NONE and an empty array', () => {
    assert.equal(hasPermissionExt(PermissionExt.NONE, userWith(0)), true);
    assert.equal(hasPermissionExt([], userWith(0)), true);
    assert.equal(hasPermissionExt([], userWith(0), { type: 'or' }), true);
  });
});

describe('format permission helpers', () => {
  it('checks request permissions for each format', () => {
    assert.equal(
      canRequestFormat(userWith(PermissionExt.REQUEST_AUDIOBOOK), 'audiobook'),
      true
    );
    assert.equal(
      canRequestFormat(userWith(PermissionExt.REQUEST_AUDIOBOOK), 'ebook'),
      false
    );
    assert.equal(
      canRequestFormat(userWith(PermissionExt.REQUEST_EBOOK), 'ebook'),
      true
    );
    assert.equal(
      canRequestFormat(userWith(PermissionExt.REQUEST_EBOOK), 'audiobook'),
      false
    );
  });

  it('checks auto-approve permissions for each format', () => {
    assert.equal(
      autoApprovesFormat(
        userWith(PermissionExt.AUTO_APPROVE_AUDIOBOOK),
        'audiobook'
      ),
      true
    );
    assert.equal(
      autoApprovesFormat(
        userWith(PermissionExt.AUTO_APPROVE_AUDIOBOOK),
        'ebook'
      ),
      false
    );
    assert.equal(
      autoApprovesFormat(userWith(PermissionExt.AUTO_APPROVE_EBOOK), 'ebook'),
      true
    );
    assert.equal(
      autoApprovesFormat(
        userWith(PermissionExt.AUTO_APPROVE_EBOOK),
        'audiobook'
      ),
      false
    );
  });

  it('grants both helpers to upstream admins', () => {
    const admin = userWith(PermissionExt.NONE, Permission.ADMIN);

    assert.equal(canRequestFormat(admin, 'audiobook'), true);
    assert.equal(canRequestFormat(admin, 'ebook'), true);
    assert.equal(autoApprovesFormat(admin, 'audiobook'), true);
    assert.equal(autoApprovesFormat(admin, 'ebook'), true);
  });
});

describe('User.hasPermissionExt', () => {
  it('checks the entity extended permission mask', () => {
    const user = new User({
      permissions: Permission.REQUEST,
      permissionsExt: PermissionExt.REQUEST_EBOOK,
    });

    assert.equal(user.hasPermissionExt(PermissionExt.REQUEST_EBOOK), true);
    assert.equal(user.hasPermissionExt(PermissionExt.REQUEST_AUDIOBOOK), false);
  });
});
