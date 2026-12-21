from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from verify import create_app


class FakeResult:
    def __init__(
        self,
        exit_code: int = 0,
        stdout_text: str = "1800",
        stderr_text: str = "",
    ) -> None:
        self.exit_code = exit_code
        self.stdout_text = stdout_text
        self.stderr_text = stderr_text


class FakeSandbox:
    created_with: dict | None = None
    exec_args: tuple | None = None
    result = FakeResult()

    def __init__(self) -> None:
        self.id = "sbx_test_123"

    @classmethod
    def create(
        cls, *, name: str, max_duration: int, api_key: str | None = None
    ) -> "FakeSandbox":
        cls.created_with = {
            "name": name,
            "max_duration": max_duration,
            "api_key": api_key,
        }
        return cls()

    def __enter__(self) -> "FakeSandbox":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None

    def exec(self, *args: str) -> FakeResult:
        type(self).exec_args = args
        return type(self).result


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.delenv("LUXOR_API_KEY", raising=False)
    monkeypatch.setenv("LUXORAI_API_KEY", "test-luxor-key")
    FakeSandbox.created_with = None
    FakeSandbox.exec_args = None
    FakeSandbox.result = FakeResult()
    app = create_app(sandbox_factory=lambda: FakeSandbox)
    return TestClient(app)


def test_verify_runs_code_in_a_fresh_sandbox_and_returns_receipt(client: TestClient) -> None:
    response = client.post(
        "/verify",
        json={"label": "Max load", "code": "print(120 * 15)"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "label": "Max load",
        "sandbox_id": "sbx_test_123",
        "exit_code": 0,
        "stdout": "1800",
        "stderr": "",
    }
    assert FakeSandbox.created_with == {
        "name": "fixflow-verify",
        "max_duration": 60,
        "api_key": "test-luxor-key",
    }
    assert FakeSandbox.exec_args == ("python3", "-c", "print(120 * 15)")


def test_verify_truncates_large_output(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    FakeSandbox.result = FakeResult(
        stdout_text="x" * 2500,
        stderr_text="y" * 600,
    )

    response = client.post("/verify", json={"label": "Big", "code": "print('x')"})

    assert response.status_code == 200
    payload = response.json()
    assert len(payload["stdout"]) == 2000
    assert len(payload["stderr"]) == 500


def test_verify_rejects_scripts_over_4000_chars(client: TestClient) -> None:
    response = client.post(
        "/verify",
        json={"label": "Too long", "code": "x" * 4001},
    )

    assert response.status_code == 400
    assert "too long" in response.json()["detail"].lower()


def test_verify_rejects_empty_code(client: TestClient) -> None:
    response = client.post("/verify", json={"label": "Empty", "code": ""})

    assert response.status_code == 400


def test_verify_requires_luxor_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("LUXOR_API_KEY", raising=False)
    monkeypatch.delenv("LUXORAI_API_KEY", raising=False)
    app = create_app(sandbox_factory=lambda: FakeSandbox)
    client = TestClient(app)

    response = client.post(
        "/verify",
        json={"label": "Max load", "code": "print(1)"},
    )

    assert response.status_code == 503
    assert "LUXOR_API_KEY" in response.json()["detail"]


def test_verify_prefers_canonical_luxor_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LUXOR_API_KEY", "canonical-key")
    monkeypatch.setenv("LUXORAI_API_KEY", "legacy-key")
    FakeSandbox.created_with = None
    app = create_app(sandbox_factory=lambda: FakeSandbox)
    client = TestClient(app)

    response = client.post(
        "/verify",
        json={"label": "Max load", "code": "print(1)"},
    )

    assert response.status_code == 200
    assert FakeSandbox.created_with is not None
    assert FakeSandbox.created_with["api_key"] == "canonical-key"


def test_verify_returns_502_when_sandbox_fails(client: TestClient) -> None:
    class BrokenSandbox:
        @classmethod
        def create(cls, **kwargs):
            raise RuntimeError("sandbox quota exceeded")

    app = create_app(sandbox_factory=lambda: BrokenSandbox)
    broken_client = TestClient(app)

    response = broken_client.post(
        "/verify",
        json={"label": "Max load", "code": "print(1)"},
    )

    assert response.status_code == 502
    assert "sandbox quota exceeded" in response.json()["detail"]
