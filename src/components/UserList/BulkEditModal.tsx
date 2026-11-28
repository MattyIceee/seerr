import Modal from '@app/components/Common/Modal';
import PermissionEdit from '@app/components/PermissionEdit';
import useSettings from '@app/hooks/useSettings';
import useToasts from '@app/hooks/useToasts';
import type { User } from '@app/hooks/useUser';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { hasPermission } from '@server/lib/permissions';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';

interface BulkEditProps {
  selectedUserIds: number[];
  users?: User[];
  onCancel?: () => void;
  onComplete?: (updatedUsers: User[]) => void;
  onSaving?: (isSaving: boolean) => void;
}

const messages = defineMessages('components.UserList', {
  userssaved: 'User permissions saved successfully!',
  userfail: 'Something went wrong while saving user permissions.',
  edituser: 'Edit User Permissions',
});

const BulkEditModal = ({
  selectedUserIds,
  users,
  onCancel,
  onComplete,
  onSaving,
}: BulkEditProps) => {
  const { user: currentUser } = useUser();
  const settings = useSettings();
  const intl = useIntl();
  const { addToast } = useToasts();
  const [currentPermission, setCurrentPermission] = useState(0);
  const [currentPermissionExt, setCurrentPermissionExt] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (onSaving) {
      onSaving(isSaving);
    }
  }, [isSaving, onSaving]);

  const updateUsers = async () => {
    try {
      setIsSaving(true);
      const { data: updated } = await axios.put<User[]>(`/api/v1/user`, {
        ids: selectedUserIds,
        permissions: currentPermission,
        ...(settings.currentSettings.booksEnabled && {
          permissionsExt: currentPermissionExt,
        }),
      });
      if (onComplete) {
        onComplete(updated);
      }
      addToast(intl.formatMessage(messages.userssaved), {
        appearance: 'success',
        autoDismiss: true,
      });
    } catch {
      addToast(intl.formatMessage(messages.userfail), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (users) {
      const selectedUsers = users.filter((u) => selectedUserIds.includes(u.id));
      const {
        permissions: allPermissionsEqual,
        permissionsExt: allPermissionsExtEqual,
      } = selectedUsers.reduce(
        (
          { permissions: aPerms, permissionsExt: aExtPerms },
          { permissions: bPerms, permissionsExt: bExtPerms }
        ) => {
          return {
            permissions:
              aPerms === bPerms || hasPermission(Permission.ADMIN, aPerms)
                ? aPerms
                : NaN,
            permissionsExt: aExtPerms === (bExtPerms ?? 0) ? aExtPerms : NaN,
          };
        },
        {
          permissions: selectedUsers[0].permissions,
          permissionsExt: selectedUsers[0].permissionsExt ?? 0,
        }
      );
      if (allPermissionsEqual) {
        setCurrentPermission(allPermissionsEqual);
      }
      if (!Number.isNaN(allPermissionsExtEqual)) {
        setCurrentPermissionExt(allPermissionsExtEqual);
      }
    }
  }, [users, selectedUserIds]);

  return (
    <Modal
      title={intl.formatMessage(messages.edituser)}
      onOk={() => {
        updateUsers();
      }}
      okDisabled={isSaving}
      okText={intl.formatMessage(globalMessages.save)}
      onCancel={onCancel}
    >
      <div className="mb-6">
        <PermissionEdit
          actingUser={currentUser}
          currentPermission={currentPermission}
          currentPermissionExt={currentPermissionExt}
          onUpdate={(newPermission) => setCurrentPermission(newPermission)}
          onUpdateExt={(newPermissionsExt) =>
            setCurrentPermissionExt(newPermissionsExt)
          }
        />
      </div>
    </Modal>
  );
};

export default BulkEditModal;
