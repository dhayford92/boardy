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


class AssetStatus(StrEnum):
    PENDING = "pending"  # upload URL issued, object not verified yet
    READY = "ready"      # object present, type/size verified


class VersionKind(StrEnum):
    AUTO = "auto"          # saved by the server (room closed / periodic); pruned past the cap
    NAMED = "named"        # saved by an editor with a name; never pruned
    RESTORE = "restore"    # the board just before a restore; never pruned
