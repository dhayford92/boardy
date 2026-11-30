"""
Workspace + board authorization (ADR-008 hybrid model). Every core controller goes through
these helpers; routers never check roles.

Rules (docs/ARCHITECTURE.md section 2):
- No access at all -> 404, so the API never confirms that a workspace/board exists.
- Access but insufficient role -> 403.
- Effective board role = max(workspace-derived, explicit board_members row):
  workspace-derived = editor if the user is a workspace owner/admin, the board's creator, or a
  member and the board's visibility is `workspace`; explicit = guests and raised roles (M3).
- Commenter is view-only until comments exist (M4): only editors write.
"""
from uuid import UUID

from fastapi import HTTPException, status

from src.apps.core.models.board_member_model import BoardMemberModel
from src.apps.core.models.board_model import BoardModel
from src.apps.core.models.core_enum import BoardRole, BoardVisibility, WorkspaceRole
from src.apps.core.models.workspace_member_model import WorkspaceMemberModel
from src.apps.core.models.workspace_model import WorkspaceModel
from src.schemas.shared.base import ErrorCodes

WORKSPACE_ROLE_RANK = {WorkspaceRole.MEMBER: 1, WorkspaceRole.ADMIN: 2, WorkspaceRole.OWNER: 3}
BOARD_ROLE_RANK = {BoardRole.VIEWER: 1, BoardRole.COMMENTER: 2, BoardRole.EDITOR: 3}


def _not_found(what: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, detail=f"{what} not found",
                         headers={"X-Error-Code": ErrorCodes.RESOURCE_NOT_FOUND})


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_403_FORBIDDEN, detail=detail,
                         headers={"X-Error-Code": ErrorCodes.AUTH_FORBIDDEN})


class WorkspaceAccessService:
    @staticmethod
    async def require_member(
        workspace_id: UUID, user_id: UUID, min_role: WorkspaceRole = WorkspaceRole.MEMBER,
    ) -> tuple[WorkspaceModel, WorkspaceMemberModel]:
        """Return (workspace, membership) or raise 404 (not a member) / 403 (role too low)."""
        membership = await WorkspaceMemberModel.get_or_none(
            workspace_id=workspace_id, user_id=user_id, workspace__deleted_at=None,
        ).prefetch_related("workspace")
        if membership is None:
            raise _not_found("Workspace")
        if WORKSPACE_ROLE_RANK[membership.role] < WORKSPACE_ROLE_RANK[min_role]:
            raise _forbidden(f"Requires workspace role '{min_role.value}' or higher")
        return membership.workspace, membership


class BoardAccessService:
    @staticmethod
    def effective_role(board: BoardModel, user_id: UUID, membership: WorkspaceMemberModel | None,
                       explicit: BoardRole | None = None) -> BoardRole | None:
        """Pure rule: the higher of the workspace-derived role and an explicit board role."""
        derived: BoardRole | None = None
        if membership is not None and (
                membership.role in (WorkspaceRole.OWNER, WorkspaceRole.ADMIN)
                or board.created_by_id == user_id
                or board.visibility == BoardVisibility.WORKSPACE):
            derived = BoardRole.EDITOR
        roles = [r for r in (derived, explicit) if r is not None]
        return max(roles, key=BOARD_ROLE_RANK.__getitem__) if roles else None

    @staticmethod
    async def require(
        board_id: UUID, user_id: UUID, min_role: BoardRole = BoardRole.VIEWER,
    ) -> tuple[BoardModel, BoardRole, WorkspaceMemberModel | None]:
        """Return (board, effective_role, workspace membership or None for guests) or raise
        404 (no access at all) / 403 (role too low)."""
        board = await BoardModel.get_or_none(id=board_id, deleted_at=None,
                                             workspace__deleted_at=None)
        if board is None:
            raise _not_found("Board")
        membership = await WorkspaceMemberModel.get_or_none(
            workspace_id=board.workspace_id, user_id=user_id)
        explicit = await BoardMemberModel.get_or_none(board_id=board.id, user_id=user_id)             .values_list("role", flat=True)
        role = BoardAccessService.effective_role(board, user_id, membership,
                                                 BoardRole(explicit) if explicit else None)
        if role is None:
            raise _not_found("Board")
        if BOARD_ROLE_RANK[role] < BOARD_ROLE_RANK[min_role]:
            raise _forbidden(f"Requires board role '{min_role.value}' or higher")
        return board, role, membership

    @staticmethod
    def can_manage(board: BoardModel, user_id: UUID,
                   membership: WorkspaceMemberModel | None) -> bool:
        """Delete / change visibility: the creator or a workspace owner/admin (never a guest)."""
        if membership is None:
            return False
        return board.created_by_id == user_id or membership.role in (
            WorkspaceRole.OWNER, WorkspaceRole.ADMIN)
