"""
Shared enums for users + activity. Keep in sync with the frontend's constants.
"""
from enum import StrEnum


class UserType(StrEnum):
    # Single persona: workspace/board roles carry the real permissions (ADR-008).
    CLIENT = "client"


class AccountStatus(StrEnum):
    ACTIVE = "active"
    BLOCKED = "blocked"


class OAuthProvider(StrEnum):
    GITHUB = "github"
    GOOGLE = "google"


class ActivityAction(StrEnum):
    CREATE = "create"
    UPDATE = "update"
    DELETE = "delete"
    SHARE = "share"
    REVOKE = "revoke"
    LOGIN = "login"
