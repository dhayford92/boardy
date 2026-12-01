"""
Copying a board's content with its images (duplicate board).

Image layers reference assets by id, and asset reads are checked against the asset's board.
A plain document copy keeps pointing at the source board's assets, so anyone who can see the
copy but not the source gets broken images (and the copy breaks entirely once the source is
purged). Copying gives the new board its own objects and `assets` rows and rewrites the ids in
its document.

Order of work (no storage calls inside a DB transaction):
  1. `prepare()` copies the objects and returns the new state plus unsaved asset rows;
  2. the caller creates the board, its snapshot and the rows in one transaction;
  3. if that fails, `discard()` deletes the copied objects.
"""
import logging
import uuid
from dataclasses import dataclass, field
from uuid import UUID

from fastapi import HTTPException
from pycrdt import Doc, Map

from src.apps.core.models.asset_model import AssetModel
from src.apps.core.models.core_enum import AssetStatus
from src.services.access.access_service import BoardAccessService
from src.services.realtime.document_store import DocumentStore
from src.services.storage.storage_service import storage_service

logger = logging.getLogger(__name__)


@dataclass
class PreparedCopy:
    state: bytes | None  # the target board's first snapshot (None: empty board)
    assets: list[AssetModel] = field(default_factory=list)  # unsaved rows for the target
    images_unavailable: int = 0  # references left as they were (missing, or not visible to the caller)


def _image_layers(doc: Doc) -> list[Map]:
    layers = doc.get("layers", type=Map)
    return [layer for layer in layers.values()
            if isinstance(layer, Map) and layer.get("type") == "image" and isinstance(layer.get("asset_id"), str)]


async def _readable(asset: AssetModel, source_board_id: UUID, user_id: UUID) -> bool:
    """Assets of the source board are fine; anything else (e.g. a board duplicated before
    this fix) only if the caller can see that board. Never copy what they couldn't open."""
    if asset.board_id == source_board_id:
        return True
    try:
        await BoardAccessService.require(asset.board_id, user_id)
        return True
    except HTTPException:
        return False


class BoardCopier:

    @staticmethod
    async def prepare(source_board_id: UUID, target_board_id: UUID, user_id: UUID) -> PreparedCopy:
        loaded = await DocumentStore.load(source_board_id)
        if not loaded.state:
            return PreparedCopy(state=None)
        doc = Doc()
        doc.apply_update(loaded.state)
        images = _image_layers(doc)
        if not images:
            return PreparedCopy(state=loaded.state)

        prepared = PreparedCopy(state=None)
        new_ids: dict[str, str] = {}  # old asset id → new asset id (one copy per asset)
        for asset_id in {layer["asset_id"] for layer in images}:
            try:
                asset = await AssetModel.get_or_none(id=UUID(asset_id), status=AssetStatus.READY,
                                                     deleted_at=None)
            except ValueError:
                asset = None
            if asset is None or not await _readable(asset, source_board_id, user_id):
                continue
            new_id = uuid.uuid4()
            ext = asset.storage_key.rsplit(".", 1)[-1]
            key = f"{target_board_id}/{new_id}.{ext}"
            if not await storage_service.copy(asset.storage_key, key):
                continue
            new_ids[asset_id] = str(new_id)
            prepared.assets.append(AssetModel(
                id=new_id, board_id=target_board_id, uploaded_by_id=user_id, storage_key=key,
                content_type=asset.content_type, size_bytes=asset.size_bytes,
                width=asset.width, height=asset.height, status=AssetStatus.READY))

        with doc.transaction():
            for layer in images:
                if layer["asset_id"] in new_ids:
                    layer["asset_id"] = new_ids[layer["asset_id"]]
        prepared.images_unavailable = sum(1 for layer in images if layer["asset_id"] not in new_ids.values())
        prepared.state = doc.get_update()
        return prepared

    @staticmethod
    async def discard(target_board_id: UUID) -> None:
        """The transaction failed: remove the objects `prepare()` copied."""
        await storage_service.delete_prefix(f"{target_board_id}/")
