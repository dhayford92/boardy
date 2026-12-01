"""
Copying a board document together with its images (ADR-020, ADR-021).

Image layers reference images by id, and every image is owned by something whose access
rules protect it: an `assets` row (board) or a `board_template_assets` row (template). A plain
document copy would keep pointing at the source's images, which break as soon as the reader
can't see the source, or the source is purged. So copies get their own objects and rows, and
the ids in their document are rewritten.

`copy_images()` is the shared core: it copies the objects and rewrites the document; callers
then create the rows that fit the destination (board assets or template assets) inside their
own transaction, and call `discard_prefix()` if that transaction fails. No storage calls ever
run inside a DB transaction.
"""
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from uuid import UUID

from fastapi import HTTPException
from pycrdt import Array, Doc, Map

from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.core_enum import AssetStatus
from src.services.access.access_service import BoardAccessService
from src.services.realtime.document_store import DocumentStore
from src.services.storage.storage_service import storage_service

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ImageSource:
    """An existing image object that may be copied."""
    storage_key: str
    content_type: str
    size_bytes: int
    width: int | None
    height: int | None

    @property
    def ext(self) -> str:
        return self.storage_key.rsplit(".", 1)[-1]


@dataclass(frozen=True)
class CopiedImage:
    id: UUID  # the image's new id (what the rewritten layers reference)
    storage_key: str  # where the object was copied to
    source: ImageSource


@dataclass
class ImageCopy:
    state: bytes | None  # the rewritten document (None: the source was empty)
    images: list[CopiedImage] = field(default_factory=list)
    unavailable: int = 0  # image layers whose image couldn't be copied (left / stripped)


Resolver = Callable[[str], Awaitable[ImageSource | None]]  # layer asset_id → source (None: skip)
KeyFor = Callable[[UUID, str], str]  # (new id, extension) → destination storage key


def _image_layers(doc: Doc) -> dict[str, Map]:
    layers = doc.get("layers", type=Map)
    return {lid: layer for lid, layer in layers.items()
            if isinstance(layer, Map) and layer.get("type") == "image" and isinstance(layer.get("asset_id"), str)}


async def copy_images(state: bytes | None, resolve: Resolver, key_for: KeyFor,
                      drop_unavailable: bool = False) -> ImageCopy:
    """Copy every image `state` references (once per image, however many layers use it) and
    point the layers at the copies. Images `resolve` refuses, or that fail to copy, are left as
    they were, or with `drop_unavailable` removed along with connectors attached to them."""
    if not state:
        return ImageCopy(state=None)
    doc = Doc()
    doc.apply_update(state)
    images = _image_layers(doc)
    if not images:
        return ImageCopy(state=state)

    result = ImageCopy(state=None)
    new_ids: dict[str, str] = {}
    for old_id in {layer["asset_id"] for layer in images.values()}:
        source = await resolve(old_id)
        if source is None:
            continue
        new_id = uuid.uuid4()
        key = key_for(new_id, source.ext)
        if not await storage_service.copy(source.storage_key, key):
            continue
        new_ids[old_id] = str(new_id)
        result.images.append(CopiedImage(id=new_id, storage_key=key, source=source))

    lost = {lid for lid, layer in images.items() if layer["asset_id"] not in new_ids}
    result.unavailable = len(lost)
    with doc.transaction():
        for layer in images.values():
            if layer["asset_id"] in new_ids:
                layer["asset_id"] = new_ids[layer["asset_id"]]
        if drop_unavailable and lost:
            _remove_layers(doc, lost)
    result.state = doc.get_update()
    return result


def _remove_layers(doc: Doc, ids: set[str]) -> None:
    """Delete layers `ids` and connectors attached to them (call inside a transaction)."""
    lmap = doc.get("layers", type=Map)
    order = doc.get("layer_order", type=Array)
    doomed = set(ids) | {
        lid for lid, layer in lmap.items()
        if isinstance(layer, Map) and layer.get("type") == "connector"
        and (layer.get("from_id") in ids or layer.get("to_id") in ids)
    }
    for lid in doomed:
        if lid in lmap:
            del lmap[lid]
    for i in reversed(range(len(order))):
        if order[i] in doomed:
            del order[i]


def layer_count(state: bytes | None) -> int:
    if not state:
        return 0
    doc = Doc()
    doc.apply_update(state)
    return len(doc.get("layers", type=Map))


async def discard_prefix(prefix: str) -> None:
    """A transaction after `copy_images()` failed: remove the objects it copied."""
    await storage_service.delete_prefix(prefix)


def board_asset_resolver(source_board_id: UUID, user_id: UUID) -> Resolver:
    """Board assets the caller may copy: the source board's own, or those of any other board
    they can see (e.g. a board duplicated before ADR-020). Never what they couldn't open."""
    async def resolve(asset_id: str) -> ImageSource | None:
        try:
            asset = await AssetModel.get_or_none(id=UUID(asset_id), status=AssetStatus.READY, deleted_at=None)
        except ValueError:
            return None
        if asset is None:
            return None
        if asset.board_id != source_board_id:
            try:
                await BoardAccessService.require(asset.board_id, user_id)
            except HTTPException:
                return None
        return ImageSource(asset.storage_key, asset.content_type, asset.size_bytes, asset.width, asset.height)
    return resolve


def board_asset_rows(images: list[CopiedImage], board_id: UUID, user_id: UUID) -> list[AssetModel]:
    """Unsaved `assets` rows for images copied into a board."""
    return [AssetModel(id=i.id, board_id=board_id, uploaded_by_id=user_id, storage_key=i.storage_key,
                       content_type=i.source.content_type, size_bytes=i.source.size_bytes,
                       width=i.source.width, height=i.source.height, status=AssetStatus.READY)
            for i in images]


class BoardCopier:
    """Duplicate board (ADR-020)."""

    @staticmethod
    async def prepare(source_board_id: UUID, target_board_id: UUID, user_id: UUID):
        loaded = await DocumentStore.load(source_board_id)
        copied = await copy_images(loaded.state, board_asset_resolver(source_board_id, user_id),
                                   lambda new_id, ext: f"{target_board_id}/{new_id}.{ext}")
        return copied, board_asset_rows(copied.images, target_board_id, user_id)

    @staticmethod
    async def discard(target_board_id: UUID) -> None:
        await discard_prefix(f"{target_board_id}/")
