"""
Enums for the core domain (workspaces, boards). Keep in sync with the frontend's constants.
Role ordering lives in src/services/access/access_service.py.
"""
from enum import StrEnum


class WorkspaceRole(StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    MEMBER = "member"


class BoardRole(StrEnum):
    EDITOR = "editor"
    COMMENTER = "commenter"
    VIEWER = "viewer"


class BoardVisibility(StrEnum):
    WORKSPACE = "workspace"  # every workspace member can edit
    PRIVATE = "private"      # creator + workspace owner/admins (+ explicit board members, M3)
