"""Vercel Python ASGI entrypoint exporting the FastAPI `app` instance."""

from api.app import app

__all__ = ["app"]
