import Button from '@app/components/Common/Button';
import Modal from '@app/components/Common/Modal';
import useToasts from '@app/hooks/useToasts';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import { PencilIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import type { NabusSettings } from '@server/lib/settings';
import axios from 'axios';
import { useState } from 'react';
import { useIntl } from 'react-intl';

import NabusModal from '@app/components/Books/Settings/NabusModal';

import { mergeNabusServer, removeNabusServer } from './nabusServers';

interface NabusSettingsSectionProps {
  servers: NabusSettings[];
  onChange: (servers: NabusSettings[]) => void;
  disabled?: boolean;
}

const messages = defineMessages('components.Books.Settings.Nabus', {
  addServer: 'Add nabus Server',
  defaultServer: 'Default',
  scanEnabled: 'Scan enabled',
  scanDisabled: 'Scan disabled',
  deleteServer: 'Delete nabus Server',
  deleteConfirmation:
    'Are you sure you want to delete this nabus server? Existing requests on the server are not cancelled.',
  deleteFailed: 'Unable to delete the nabus server.',
  deleted: 'nabus server deleted.',
  audiobookProfile: 'Audiobook profile ID',
  ebookProfile: 'Ebook profile ID',
});

const NabusSettingsSection = ({
  servers,
  onChange,
  disabled = false,
}: NabusSettingsSectionProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const [editingServer, setEditingServer] = useState<NabusSettings | null>(
    null
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [deletingServer, setDeletingServer] = useState<NabusSettings | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);

  const saveServer = (server: NabusSettings) => {
    onChange(mergeNabusServer(servers, server));
    setEditingServer(null);
    setModalOpen(false);
  };

  const deleteServer = async () => {
    if (!deletingServer) {
      return;
    }

    setIsDeleting(true);
    try {
      await axios.delete(`/api/v1/settings/books/nabus/${deletingServer.id}`);
      onChange(removeNabusServer(servers, deletingServer.id));
      setDeletingServer(null);
      addToast(intl.formatMessage(messages.deleted), {
        appearance: 'success',
        autoDismiss: true,
      });
    } catch {
      addToast(intl.formatMessage(messages.deleteFailed), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      {modalOpen && (
        <Transition
          as="div"
          appear
          show
          enter="transition-opacity ease-in-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="transition-opacity ease-in-out duration-300"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <NabusModal
            nabus={editingServer}
            onClose={() => {
              setEditingServer(null);
              setModalOpen(false);
            }}
            onSave={saveServer}
          />
        </Transition>
      )}
      {deletingServer && (
        <Transition
          as="div"
          appear
          show
          enter="transition-opacity ease-in-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="transition-opacity ease-in-out duration-300"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <Modal
            title={intl.formatMessage(messages.deleteServer)}
            okText={intl.formatMessage(globalMessages.delete)}
            okButtonType="danger"
            onOk={() => deleteServer()}
            onCancel={() => setDeletingServer(null)}
            okDisabled={isDeleting}
            loading={isDeleting}
          >
            {intl.formatMessage(messages.deleteConfirmation)}
          </Modal>
        </Transition>
      )}
      <ul className="grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
        {servers.map((server) => (
          <li
            key={server.id}
            className="overflow-hidden rounded-lg bg-gray-800 shadow"
          >
            <div className="px-4 py-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h4 className="truncate text-lg font-semibold text-white">
                  {server.name}
                </h4>
                {server.isDefault && (
                  <span className="rounded bg-indigo-600 px-2 py-1 text-xs font-semibold text-white">
                    {intl.formatMessage(messages.defaultServer)}
                  </span>
                )}
              </div>
              <p className="mt-2 break-all text-sm text-gray-300">
                {server.useSsl ? 'https' : 'http'}://{server.hostname}:
                {server.port}
                {server.baseUrl}
              </p>
              <p className="mt-2 text-sm text-gray-400">
                {intl.formatMessage(
                  server.syncEnabled
                    ? messages.scanEnabled
                    : messages.scanDisabled
                )}
              </p>
              <dl className="mt-4 space-y-2 text-sm">
                <div>
                  <dt className="inline text-gray-400">
                    {intl.formatMessage(messages.audiobookProfile)}:{' '}
                  </dt>
                  <dd className="inline text-gray-200">
                    {server.audiobookProfileId}
                  </dd>
                </div>
                <div>
                  <dt className="inline text-gray-400">
                    {intl.formatMessage(messages.ebookProfile)}:{' '}
                  </dt>
                  <dd className="inline text-gray-200">
                    {server.ebookProfileId}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="grid grid-cols-2 border-t border-gray-500">
              <Button
                buttonType="ghost"
                className="rounded-none border-0"
                disabled={disabled || isDeleting}
                onClick={() => {
                  setEditingServer(server);
                  setModalOpen(true);
                }}
              >
                <PencilIcon className="mr-2 h-5 w-5" />
                {intl.formatMessage(globalMessages.edit)}
              </Button>
              <Button
                buttonType="ghost"
                className="rounded-none border-0"
                disabled={disabled || isDeleting}
                onClick={() => setDeletingServer(server)}
              >
                <TrashIcon className="mr-2 h-5 w-5" />
                {intl.formatMessage(globalMessages.delete)}
              </Button>
            </div>
          </li>
        ))}
        <li className="flex h-32 items-center justify-center rounded-lg border-2 border-dashed border-gray-400 shadow sm:h-44">
          <Button
            buttonType="ghost"
            disabled={disabled || isDeleting}
            onClick={() => {
              setEditingServer(null);
              setModalOpen(true);
            }}
          >
            <PlusIcon className="mr-2 h-5 w-5" />
            {intl.formatMessage(messages.addServer)}
          </Button>
        </li>
      </ul>
    </>
  );
};

export default NabusSettingsSection;
