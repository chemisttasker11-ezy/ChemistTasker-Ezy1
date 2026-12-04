"""Private chat storage; the legacy namespace remains readable only for migration.

No direct URL, no fallback to public storage for new files. Azure deployments
must provide a separate container and disable anonymous access to it.
"""
from pathlib import Path

from django.conf import settings
from django.core.files.storage import FileSystemStorage, Storage, storages
from django.utils.deconstruct import deconstructible

from chat.attachment_security import AttachmentScanUnavailable


PRIVATE_PREFIX = 'chat-private/'


@deconstructible
class ChatAttachmentStorage(Storage):
    def _backend(self, name):
        if not name.startswith(PRIVATE_PREFIX):
            return storages['default']
        if settings.USE_AZURE_STORAGE:
            container = settings.CHAT_PRIVATE_AZURE_CONTAINER
            if not container or container == settings.STORAGES['default']['OPTIONS']['azure_container']:
                raise AttachmentScanUnavailable()
            try:
                from storages.backends.azure_storage import AzureStorage
                options = dict(settings.STORAGES['default']['OPTIONS'])
                options['azure_container'] = container
                storage = AzureStorage(**options)
                if storage.client.get_container_properties().get('public_access'):
                    raise AttachmentScanUnavailable()
                return storage
            except Exception:
                raise AttachmentScanUnavailable() from None
        root = Path(settings.CHAT_PRIVATE_MEDIA_ROOT).resolve()
        public = Path(settings.MEDIA_ROOT).resolve()
        if root == public or public in root.parents or root in public.parents:
            raise AttachmentScanUnavailable()
        return FileSystemStorage(location=root)

    def _open(self, name, mode='rb'):
        return self._backend(name).open(name, mode)

    def _save(self, name, content):
        if not name.startswith(PRIVATE_PREFIX):
            raise AttachmentScanUnavailable()
        return self._backend(name).save(name, content)

    def delete(self, name):
        self._backend(name).delete(name)

    def exists(self, name):
        return self._backend(name).exists(name)

    def size(self, name):
        return self._backend(name).size(name)

    def iter_private_objects(self):
        """Inventory only the private namespace, including crash-created orphans."""
        backend = self._backend(PRIVATE_PREFIX)
        pending = [PRIVATE_PREFIX.rstrip('/')]
        while pending:
            prefix = pending.pop()
            try:
                directories, files = backend.listdir(prefix)
            except FileNotFoundError:
                continue
            pending.extend(f'{prefix}/{directory}' for directory in directories)
            for filename in files:
                name = f'{prefix}/{filename}'
                yield name, backend.get_modified_time(name)

    def url(self, name):
        raise NotImplementedError('Chat files are only available through the authorized message endpoint.')
