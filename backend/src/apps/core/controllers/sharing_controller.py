"""
Board sharing: explicit board members and share links (guests), plus "shared with me".
Role/membership changes are pushed to open realtime sockets.
"""
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException, Request, status
from tortoise.transactions import in_transaction

from configs.settings import settings
from src.apps.core.controllers.board_controller import BoardController
from src.apps.core.controllers.thumbnail_controller import thumbnail_url
from src.apps.core.models.board_favorite_model import BoardFavoriteModel
from src.apps.core.models.board_member_model import BoardMemberModel
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.board_share_link_model import BoardShareLinkModel
from src.apps.core.models.core_enum import BoardRole
from src.apps.core.models.workspace_member_model import WorkspaceMemberModel
from src.apps.users.models.user_enum import ActivityAction
from src.libs.generators import code_generators
from src.schemas.core.board_schemas import BoardDetailSchema, BoardListSchema, BoardTableSchema
from src.schemas.core.sharing_schemas import (
    BoardMemberTableSchema,
    CreateShareLinkSchema,
    ShareLinkPreviewSchema,
    ShareLinkTableSchema,
    UpdateBoardMemberSchema,
)
from src.schemas.shared.base import (
    ErrorCodes,
    PaginatedResponse,
    PaginationParams,
    create_paginated_response,
)
from src.schemas.shared.responses import SuccessResponse
from src.services.access.access_service import BOARD_ROLE_RANK, BoardAccessService
from src.services.activity.activity_service import ActivityService
from src.services.realtime.room_manager import room_manager
from src.services.storage.avatars import avatar_url

logger = logging.getLogger(__name__)


def _link_invalid() -> HTTPException:
    return HTTPException(status.HTTP_410_GONE, detail="This share link has expired or was revoked",
                         headers={"X-Error-Code": ErrorCodes.SHARE_LINK_INVALID})


async def _usable_link(token: str) -> BoardShareLinkModel:
    link = await BoardShareLinkModel.get_or_none(
        token_hash=code_generators.hash_token(token), board__deleted_at=None,
        board__workspace__deleted_at=None,
    ).prefetch_related("board", "board__workspace", "created_by")
    if link is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Share link not found",
                            headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
    if link.revoked_at or (link.expires_at and link.expires_at <= datetime.now(UTC)):
        raise _link_invalid()
    return link


class SharingController:

    # ==== members ============================================================

    @staticmethod
    async def list_members(auth, board_id: UUID,
                           params: PaginationParams) -> PaginatedResponse[BoardMemberTableSchema]:
        await BoardAccessService.require(board_id, auth.user_id)
        query = BoardMemberModel.filter(board_id=board_id)
        total = await query.count()
        rows = await query.offset(params.offset).limit(params.limit).prefetch_related("user")
        data = [BoardMemberTableSchema(user_id=m.user.id, full_name=m.user.full_name,
                                       email=m.user.email, avatar_url=avatar_url(m.user),
                                       role=m.role, added_at=m.created_at) for m in rows]
        return create_paginated_response(data, params.page, params.limit, total)

    @staticmethod
    async def update_member(auth, board_id: UUID, user_id: UUID, body: UpdateBoardMemberSchema,
                            request: Request) -> SuccessResponse:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        updated = await BoardMemberModel.filter(board_id=board_id, user_id=user_id) \
            .update(role=body.role)
        if not updated:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Board member not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        await ActivityService.log(auth.user_id, ActivityAction.SHARE, "board_member", board.id,
                                  board.title, metadata={"user_id": str(user_id),
                                                         "role": body.role.value}, request=request)
        await room_manager.revalidate_user(user_id)  # role changes apply to open sockets
        return SuccessResponse(message="Role updated")

    @staticmethod
    async def remove_member(auth, board_id: UUID, user_id: UUID, request: Request) -> SuccessResponse:
        """Editors remove anyone; anyone may remove themselves (leave a shared board)."""
        min_role = BoardRole.VIEWER if user_id == auth.user_id else BoardRole.EDITOR
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, min_role)
        deleted = await BoardMemberModel.filter(board_id=board_id, user_id=user_id).delete()
        if not deleted:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Board member not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        await ActivityService.log(auth.user_id, ActivityAction.REVOKE, "board_member", board.id,
                                  board.title, metadata={"user_id": str(user_id)}, request=request)
        await room_manager.revalidate_user(user_id)
        return SuccessResponse(message="Removed from board")

    # ==== share links ========================================================

    @staticmethod
    async def list_links(auth, board_id: UUID) -> list[ShareLinkTableSchema]:
        await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        now = datetime.now(UTC)
        links = await BoardShareLinkModel.filter(board_id=board_id, revoked_at=None) \
            .prefetch_related("created_by")
        return [ShareLinkTableSchema(id=link.id, role=link.role, created_by_name=link.created_by.full_name,
                                     expires_at=link.expires_at, created_at=link.created_at)
                for link in links if not link.expires_at or link.expires_at > now]

    @staticmethod
    async def create_link(auth, board_id: UUID, body: CreateShareLinkSchema,
                          request: Request) -> ShareLinkTableSchema:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        raw, token_hash = code_generators.generate_url_token()
        expires_at = (datetime.now(UTC) + timedelta(days=body.expires_in_days)
                      if body.expires_in_days else None)
        link = await BoardShareLinkModel.create(board=board, created_by_id=auth.user_id,
                                                token_hash=token_hash, role=body.role,
                                                expires_at=expires_at)
        await link.fetch_related("created_by")
        await ActivityService.log(auth.user_id, ActivityAction.SHARE, "share_link", board.id,
                                  board.title, metadata={"role": body.role.value}, request=request)
        return ShareLinkTableSchema(
            id=link.id, role=link.role, created_by_name=link.created_by.full_name,
            expires_at=link.expires_at, created_at=link.created_at,
            url=f"{settings.FRONTEND_BASE_URL.rstrip('/')}/share/{raw}")

    @staticmethod
    async def revoke_link(auth, board_id: UUID, link_id: UUID, request: Request) -> SuccessResponse:
        board, _, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.EDITOR)
        updated = await BoardShareLinkModel.filter(id=link_id, board_id=board_id, revoked_at=None) \
            .update(revoked_at=datetime.now(UTC))
        if not updated:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Share link not found",
                                headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})
        await ActivityService.log(auth.user_id, ActivityAction.REVOKE, "share_link", board.id,
                                  board.title, metadata={"link_id": str(link_id)}, request=request)
        return SuccessResponse(message="Link revoked. People who already joined keep access.")

    @staticmethod
    async def preview_link(auth, token: str) -> ShareLinkPreviewSchema:
        link = await _usable_link(token)
        return ShareLinkPreviewSchema(board_id=link.board.id, board_title=link.board.title,
                                      workspace_name=link.board.workspace.name, role=link.role,
                                      created_by_name=link.created_by.full_name)

    @staticmethod
    async def join_link(auth, token: str, request: Request) -> BoardDetailSchema:
        """Grant the link's role (never lowers an existing explicit role)."""
        link = await _usable_link(token)
        async with in_transaction():
            member = await BoardMemberModel.get_or_none(board_id=link.board.id, user_id=auth.user_id)
            if member is None:
                await BoardMemberModel.create(board_id=link.board.id, user_id=auth.user_id,
                                              role=link.role, added_by_id=link.created_by.id)
            elif BOARD_ROLE_RANK[link.role] > BOARD_ROLE_RANK[member.role]:
                member.role = link.role
                await member.save(update_fields=["role", "updated_at"])
            await ActivityService.log(auth.user_id, ActivityAction.CREATE, "board_member",
                                      link.board.id, link.board.title,
                                      metadata={"via": "share_link", "role": link.role.value},
                                      request=request)
        await room_manager.revalidate_user(auth.user_id)  # an open socket may gain edit rights
        return await BoardController.get_board(auth, link.board.id)

    # ==== shared with me =====================================================

    @staticmethod
    async def shared_with_me(auth, params: PaginationParams) -> BoardListSchema:
        """Boards I can open only through an explicit membership (not my workspaces')."""
        my_workspaces = await WorkspaceMemberModel.filter(user_id=auth.user_id) \
            .values_list("workspace_id", flat=True)
        query = BoardModel.filter(members__user_id=auth.user_id, deleted_at=None,
                                  workspace__deleted_at=None).exclude(workspace_id__in=my_workspaces)
        total = await query.count()
        boards = await query.order_by("-updated_at").offset(params.offset).limit(params.limit) \
            .prefetch_related("created_by")
        ids = [b.id for b in boards]
        roles = dict(await BoardMemberModel.filter(user_id=auth.user_id, board_id__in=ids)
                     .values_list("board_id", "role"))
        favorites = set(await BoardFavoriteModel.filter(user_id=auth.user_id, board_id__in=ids)
                        .values_list("board_id", flat=True)) if ids else set()
        data = [BoardTableSchema(id=b.id, workspace_id=b.workspace_id, title=b.title,
                                 visibility=b.visibility,
                                 thumbnail_url=thumbnail_url(b.thumbnail_key), author={"id": b.created_by.id,
                                                                  "full_name": b.created_by.full_name},
                                 is_favorite=b.id in favorites, role=roles[b.id],
                                 created_at=b.created_at, updated_at=b.updated_at) for b in boards]
        return BoardListSchema(data=data, current_page=params.page, page_limit=params.limit,
                               total_count=total)
