"""
Comment threads on a board (ADR-018).

Roles: viewers read; commenters and editors create threads, reply, resolve/reopen and move
pins; only the author edits a comment; the author or a board editor deletes it. Deleting a
thread's last comment deletes the thread. Every change pings open sockets on the board
(`comments.changed`) so their clients refetch.
"""
import logging
from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException, Request, status
from tortoise.transactions import in_transaction

from src.apps.core.models.comment_model import CommentModel, CommentThreadModel
from src.apps.core.models.core_enum import BoardRole
from src.apps.users.models.user_enum import ActivityAction
from src.schemas.core.comment_schemas import (
    CommentSchema,
    CommentUserSchema,
    CreateCommentSchema,
    CreateThreadSchema,
    ThreadListSchema,
    ThreadSchema,
    ThreadStatus,
    UpdateCommentSchema,
    UpdateThreadSchema,
)
from src.schemas.shared.base import ErrorCodes
from src.schemas.shared.responses import SuccessResponse
from src.services.access.access_service import BOARD_ROLE_RANK, BoardAccessService
from src.services.activity.activity_service import ActivityService
from src.services.realtime.room_manager import room_manager
from src.services.storage.avatars import avatar_url

logger = logging.getLogger(__name__)

MAX_THREADS = 500  # per list call; a board with more open threads has other problems


def _not_found(what: str) -> HTTPException:
    return HTTPException(
        status.HTTP_404_NOT_FOUND, 
        detail=f"{what} not found",
        headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND}
    )


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(
        status.HTTP_403_FORBIDDEN, 
        detail=detail,
        headers={"X-Error-Code": ErrorCodes.AUTH_FORBIDDEN}
    )


def _user(u) -> CommentUserSchema | None:
    return CommentUserSchema(id=u.id, full_name=u.full_name, avatar_url=avatar_url(u)) if u else None


def _can_comment(role: BoardRole) -> bool:
    return BOARD_ROLE_RANK[role] >= BOARD_ROLE_RANK[BoardRole.COMMENTER]


def _comment(c: CommentModel, me: UUID, role: BoardRole) -> CommentSchema:
    mine = c.author_id == me
    return CommentSchema(
        id=c.id, author=_user(c.author), body=c.body, created_at=c.created_at,
        edited_at=c.edited_at, can_edit=mine and _can_comment(role),
        can_delete=(mine and _can_comment(role)) or role == BoardRole.EDITOR
    )


async def _threads(threads: list[CommentThreadModel], me: UUID, role: BoardRole) -> list[ThreadSchema]:
    """Serialize threads with their live comments; threads left without any are skipped."""
    if not threads:
        return []
    comments = await CommentModel.filter(thread_id__in=[t.id for t in threads], deleted_at=None) \
        .order_by("created_at").prefetch_related("author")
    by_thread: dict[UUID, list[CommentModel]] = {}
    for c in comments:
        by_thread.setdefault(c.thread_id, []).append(c)
    return [
        ThreadSchema(id=t.id, board_id=t.board_id, anchor=t.anchor, created_by=_user(t.created_by),
                     created_at=t.created_at, resolved_at=t.resolved_at,
                     resolved_by=_user(t.resolved_by),
                     comments=[_comment(c, me, role) for c in by_thread[t.id]])
        for t in threads if t.id in by_thread
    ]


async def _thread_detail(thread_id: UUID, me: UUID, role: BoardRole) -> ThreadSchema:
    thread = await CommentThreadModel.get(id=thread_id).prefetch_related("created_by", "resolved_by")
    return (await _threads([thread], me, role))[0]


async def _require_thread(thread_id: UUID, user_id: UUID, min_role: BoardRole):
    """(thread, role) or 404 when the thread is gone or the caller can't see its board."""
    thread = await CommentThreadModel.get_or_none(id=thread_id, deleted_at=None)
    if thread is None:
        raise _not_found("Thread")
    try:
        _, role, _ = await BoardAccessService.require(thread.board_id, user_id)
    except HTTPException:
        raise _not_found("Thread") from None  # thread ids leak nothing about other boards
    if BOARD_ROLE_RANK[role] < BOARD_ROLE_RANK[min_role]:
        raise _forbidden(f"Requires board role '{min_role.value}' or higher")
    return thread, role


async def _require_comment(comment_id: UUID, user_id: UUID):
    comment = await CommentModel.get_or_none(id=comment_id, deleted_at=None, thread__deleted_at=None) \
        .prefetch_related("thread")
    if comment is None:
        raise _not_found("Comment")
    _, role = await _require_thread(comment.thread_id, user_id, BoardRole.VIEWER)
    return comment, role


class CommentController:

    @staticmethod
    async def list_threads(auth, board_id: UUID, thread_status: ThreadStatus) -> ThreadListSchema:
        _, role, _ = await BoardAccessService.require(board_id, auth.user_id)
        query = CommentThreadModel.filter(board_id=board_id, deleted_at=None)
        if thread_status == "open":
            query = query.filter(resolved_at=None)
        elif thread_status == "resolved":
            query = query.filter(resolved_at__not_isnull=True)
        threads = await query.order_by("created_at").limit(MAX_THREADS) \
            .prefetch_related("created_by", "resolved_by")
        return ThreadListSchema(data=await _threads(threads, auth.user_id, role))

    @staticmethod
    async def create_thread(
        auth, board_id: UUID, 
        body: CreateThreadSchema,
        request: Request
    ) -> ThreadSchema:
        board, role, _ = await BoardAccessService.require(board_id, auth.user_id, BoardRole.COMMENTER)
        async with in_transaction():
            thread = await CommentThreadModel.create(
                board=board, created_by_id=auth.user_id,
                anchor=body.anchor.model_dump(exclude_none=True))
            await CommentModel.create(thread=thread, author_id=auth.user_id, body=body.body)
        await ActivityService.log(auth.user_id, ActivityAction.CREATE, "comment_thread", thread.id,
                                  metadata={"board_id": str(board.id)}, request=request)
        await room_manager.notify_comments_changed(board.id)
        return await _thread_detail(thread.id, auth.user_id, role)

    @staticmethod
    async def update_thread(auth, thread_id: UUID, body: UpdateThreadSchema) -> ThreadSchema:
        thread, role = await _require_thread(thread_id, auth.user_id, BoardRole.COMMENTER)
        changed = []
        if body.resolved is not None and body.resolved != (thread.resolved_at is not None):
            thread.resolved_at = datetime.now(UTC) if body.resolved else None
            thread.resolved_by_id = auth.user_id if body.resolved else None
            changed += ["resolved_at", "resolved_by_id"]
        if body.anchor is not None:
            thread.anchor = body.anchor.model_dump(exclude_none=True)
            changed.append("anchor")
        if changed:
            await thread.save(update_fields=[*changed, "updated_at"])
            await room_manager.notify_comments_changed(thread.board_id)
        return await _thread_detail(thread.id, auth.user_id, role)

    @staticmethod
    async def add_comment(auth, thread_id: UUID, body: CreateCommentSchema) -> ThreadSchema:
        thread, role = await _require_thread(thread_id, auth.user_id, BoardRole.COMMENTER)
        await CommentModel.create(thread=thread, author_id=auth.user_id, body=body.body)
        await room_manager.notify_comments_changed(thread.board_id)
        return await _thread_detail(thread.id, auth.user_id, role)

    @staticmethod
    async def edit_comment(auth, comment_id: UUID, body: UpdateCommentSchema) -> ThreadSchema:
        comment, role = await _require_comment(comment_id, auth.user_id)
        if comment.author_id != auth.user_id or not _can_comment(role):
            raise _forbidden("Only the author can edit a comment")
        if comment.body != body.body:
            comment.body = body.body
            comment.edited_at = datetime.now(UTC)
            await comment.save(update_fields=["body", "edited_at", "updated_at"])
            await room_manager.notify_comments_changed(comment.thread.board_id)
        return await _thread_detail(comment.thread_id, auth.user_id, role)

    @staticmethod
    async def delete_comment(auth, comment_id: UUID, request: Request) -> SuccessResponse:
        comment, role = await _require_comment(comment_id, auth.user_id)
        mine = comment.author_id == auth.user_id and _can_comment(role)
        if not (mine or role == BoardRole.EDITOR):
            raise _forbidden("Only the author or a board editor can delete a comment")
        now = datetime.now(UTC)
        async with in_transaction():
            comment.deleted_at = now
            await comment.save(update_fields=["deleted_at", "updated_at"])
            thread_gone = not await CommentModel.exists(thread_id=comment.thread_id, deleted_at=None)
            if thread_gone:
                await CommentThreadModel.filter(id=comment.thread_id).update(deleted_at=now)
        await ActivityService.log(auth.user_id, ActivityAction.DELETE, "comment", comment.id,
                                  metadata={"board_id": str(comment.thread.board_id),
                                            "thread_deleted": thread_gone}, request=request)
        await room_manager.notify_comments_changed(comment.thread.board_id)
        return SuccessResponse(message="Thread deleted" if thread_gone else "Comment deleted")
