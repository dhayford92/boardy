"""Configs package — re-exports the common entry points used by main.py."""
from configs.lifespan import lifespan
from configs.settings import settings

__all__ = ["settings", "lifespan"]
