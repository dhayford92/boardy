"""
Comment routers (ADR-018). Final paths: /core/api/v1/client/boards/{id}/threads,
/core/api/v1/client/threads/..., /core/api/v1/client/comments/...
"""
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request, status

from configs.rate_limiting import RateLimitConfig, limiter
from src.apps.core.controllers.comment_controller import CommentController
from src.libs.auth import CurrentVerifiedUser
from src.schemas.core.comment_schemas import (
    CreateCommentSchema,
    CreateThreadSchema,
    ThreadListSchema,
    ThreadSchema,
    ThreadStatus,
    UpdateCommentSchema,
    UpdateThreadSchema,
)
from src.schemas.shared.responses import SuccessResponse

router = APIRouter(prefix="/client", tags=["Comments"])


@router.get("/boards/{board_id}/threads", response_model=ThreadListSchema)
async def list_threads(auth: CurrentVerifiedUser, board_id: UUID,
                       thread_status: Annotated[ThreadStatus, Query(alias="status")] = "open"):
    """Threads with their comments (viewer). `status`: open (default), resolved or all."""
    return await CommentController.list_threads(auth, board_id, thread_status)


@router.post("/boards/{board_id}/threads", response_model=ThreadSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def create_thread(request: Request, auth: CurrentVerifiedUser, board_id: UUID,
                        body: CreateThreadSchema):
    """Start a thread with its first comment (commenter)."""
    return await CommentController.create_thread(auth, board_id, body, request)


@router.patch("/threads/{thread_id}", response_model=ThreadSchema)
async def update_thread(auth: CurrentVerifiedUser, thread_id: UUID, body: UpdateThreadSchema):
    """Resolve / reopen, or move the pin (commenter)."""
    return await CommentController.update_thread(auth, thread_id, body)


@router.post("/threads/{thread_id}/comments", response_model=ThreadSchema,
             status_code=status.HTTP_201_CREATED)
@limiter.limit(RateLimitConfig.CREATE_RESOURCE)
async def add_comment(request: Request, auth: CurrentVerifiedUser, thread_id: UUID,
                      body: CreateCommentSchema):
    """Reply (commenter)."""
    return await CommentController.add_comment(auth, thread_id, body)


@router.patch("/comments/{comment_id}", response_model=ThreadSchema)
async def edit_comment(auth: CurrentVerifiedUser, comment_id: UUID, body: UpdateCommentSchema):
    """Edit your own comment."""
    return await CommentController.edit_comment(auth, comment_id, body)


@router.delete("/comments/{comment_id}", response_model=SuccessResponse)
async def delete_comment(request: Request, auth: CurrentVerifiedUser, comment_id: UUID):
    """Delete (author or board editor). The last comment takes its thread with it."""
    return await CommentController.delete_comment(auth, comment_id, request)
