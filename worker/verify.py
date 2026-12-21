from __future__ import annotations

import os
from typing import Any, Callable

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MAX_CODE_LENGTH = 4000
MAX_LABEL_LENGTH = 200
MAX_STDOUT_CHARS = 2000
MAX_STDERR_CHARS = 500


class VerifyRequest(BaseModel):
    code: str
    label: str


def _default_sandbox_factory() -> Any:
    from luxor_ai import Sandbox

    return Sandbox


def _resolve_luxor_api_key() -> str:
    # The Luxor SDK reads LUXOR_API_KEY. Keep LUXORAI_API_KEY as a legacy alias
    # for existing FixFlow setups and pass it explicitly to Sandbox.create.
    for name in ("LUXOR_API_KEY", "LUXORAI_API_KEY"):
        value = (os.environ.get(name) or "").strip()
        if value:
            return value
    return ""


def create_app(
    sandbox_factory: Callable[[], Any] | None = None,
) -> FastAPI:
    app = FastAPI(title="FixFlow Luxor Worker", version="0.1.0")
    get_sandbox = sandbox_factory or _default_sandbox_factory

    @app.get("/health")
    def health() -> dict:
        return {"ok": True}

    @app.post("/verify")
    def verify(req: VerifyRequest) -> dict:
        if not req.code.strip():
            raise HTTPException(status_code=400, detail="Verification script is empty")
        if len(req.code) > MAX_CODE_LENGTH:
            raise HTTPException(
                status_code=400, detail="Verification script too long"
            )
        if not req.label.strip():
            raise HTTPException(status_code=400, detail="Verification label is empty")
        if len(req.label) > MAX_LABEL_LENGTH:
            raise HTTPException(status_code=400, detail="Verification label too long")

        api_key = _resolve_luxor_api_key()
        if not api_key:
            raise HTTPException(
                status_code=503, detail="LUXOR_API_KEY is not configured"
            )

        sandbox_cls = get_sandbox()
        try:
            with sandbox_cls.create(
                name="fixflow-verify", max_duration=60, api_key=api_key
            ) as sb:
                result = sb.exec("python3", "-c", req.code)
                sandbox_id = sb.id
        except HTTPException:
            raise
        except Exception as exc:  # pragma: no cover - exercised via fake failure
            raise HTTPException(
                status_code=502, detail=f"Luxor Sandbox failed: {exc}"
            ) from exc

        return {
            "label": req.label,
            "sandbox_id": sandbox_id,
            "exit_code": result.exit_code,
            "stdout": (result.stdout_text or "")[:MAX_STDOUT_CHARS],
            "stderr": (result.stderr_text or "")[:MAX_STDERR_CHARS],
        }

    return app


app = create_app()
