"""
Workspace creation shared by sign-up (personal workspace), OAuth sign-up and the
workspaces API. Callers own the surrounding transaction.
"""
from src.apps.core.models.core_enum import WorkspaceRole
from src.apps.core.models.workspace_member_model import WorkspaceMemberModel
from src.apps.core.models.workspace_model import WorkspaceModel
from src.apps.users.models.user_model import UserModel
from src.libs.generators import code_generators


class WorkspaceService:
    @staticmethod
    async def create_with_owner(name: str, owner: UserModel,
                                is_personal: bool = False) -> WorkspaceModel:
        workspace = await WorkspaceModel.create(
            name=name, slug=code_generators.generate_slug(name),
            is_personal=is_personal, created_by=owner,
        )
        await WorkspaceMemberModel.create(workspace=workspace, user=owner,
                                          role=WorkspaceRole.OWNER)
        return workspace

    @staticmethod
    async def create_personal(owner: UserModel) -> WorkspaceModel:
        first_name = owner.full_name.split()[0] if owner.full_name.strip() else "My"
        return await WorkspaceService.create_with_owner(f"{first_name}'s workspace"[:80], owner,
                                                        is_personal=True)
