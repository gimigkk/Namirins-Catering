"""What ae-api publishes and what it may import."""
import ast
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import main as M

ROOT = Path(__file__).resolve().parents[2]
PG_CLIENTS = {"psycopg", "psycopg2", "asyncpg", "sqlalchemy", "pg8000", "pg", "pgdb", "databases", "sqlmodel", "aiopg", "tortoise", "peewee"}


def imported_modules(source):
    """Top-level names from import statements and from any string that looks like a module passed to an importer."""
    found = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            found |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom) and not node.level:
            found.add(node.module)
        elif isinstance(node, ast.Call) and getattr(node.func, "attr", getattr(node.func, "id", "")) in {
                "import_module", "__import__", "find_spec", "spec_from_file_location", "run_module"}:
            found |= {arg.value for arg in node.args if isinstance(arg, ast.Constant) and isinstance(arg.value, str)}
    return {name.split(".")[0] for name in found}


@pytest.mark.parametrize("source", [
    "import psycopg", "import sqlalchemy.orm as x", "from asyncpg import connect", "def f():\n  import pg8000",
    "import importlib\nimportlib.import_module('psycopg2.extras')", "from importlib import import_module\nimport_module('databases')", "__import__('pg')",
])
def test_import_scanner_sees_every_way_to_load_a_postgres_client(source):
    assert imported_modules(source) & PG_CLIENTS


def test_ae_never_talks_to_postgres_directly():
    files = [path for path in (ROOT / "ae").rglob("*.py") if ".venv" not in path.parts]
    assert len(files) > 10, "The scan found no sources"
    offenders = {str(path.relative_to(ROOT)): names for path in files
                 if (names := imported_modules(path.read_text(encoding="utf-8")) & PG_CLIENTS)}
    assert not offenders, f"fs-api is the only PostgreSQL writer: {offenders}"
    for name in ("requirements.txt", "requirements-train.txt", "requirements-dev.txt"):
        packages = {line.split("[")[0].split("=")[0].split(">")[0].strip().lower().removesuffix("-binary")
                    for line in (ROOT / "ae" / name).read_text(encoding="utf-8").splitlines()}
        assert not packages & PG_CLIENTS, name


NER = ROOT / "ds" / "allergens" / "allergen_ner.py"


def test_allergen_extractor_imports_only_the_standard_library():
    modules = imported_modules(NER.read_text(encoding="utf-8"))
    assert modules and modules <= sys.stdlib_module_names, f"ae-api image has no {modules - sys.stdlib_module_names}"


@pytest.mark.integration
def test_allergen_extractor_runs_without_site_packages():
    code = """
import importlib.util, sys
class Block:
    def find_spec(self, name, path=None, target=None):
        if name.split('.')[0] not in sys.stdlib_module_names:
            raise ImportError('third-party import: ' + name)
sys.meta_path.insert(0, Block())
spec = importlib.util.spec_from_file_location('json_ner', sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
print(module.extract_dietary_allergens('Saya alergi udang')['allergens'], module.review_dietary('Saya alergi telur')['allergens'])
"""
    result = subprocess.run([sys.executable, "-I", "-S", "-c", code, str(NER)], capture_output=True, text=True, timeout=60)
    assert (result.returncode, result.stdout.strip()) == (0, "['udang'] ['telur']"), result.stderr


@pytest.fixture(scope="module")
def spec():
    return TestClient(M.app).get("/ai/openapi.json").json()


def test_openapi_document_is_valid_and_public_routes_are_documented(spec):
    assert spec["openapi"].startswith("3.") and spec["info"]["title"] and spec["info"]["version"]
    assert set(spec["paths"]) == {"/health", "/v1/decision", "/v1/predict-intent"}, "Swagger must not reveal /internal routes"
    refs = [value for key, value in walk(spec) if key == "$ref"]
    for ref in refs:
        target = spec
        for part in ref.removeprefix("#/").split("/"):
            assert part in target, f"Dangling reference {ref}"
            target = target[part]
    assert refs and all(op["responses"] for path in spec["paths"].values() for op in path.values())
    page = TestClient(M.app).get("/ai/docs")
    assert page.status_code == 200 and "/ai/openapi.json" in page.text


def walk(node):
    if isinstance(node, dict):
        for key, value in node.items():
            yield key, value
            yield from walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from walk(value)


@pytest.mark.parametrize("path", ["/v1/decision", "/v1/predict-intent"])
def test_decision_routes_declare_and_enforce_the_api_key(spec, path, monkeypatch):
    schemes = spec["components"]["securitySchemes"]
    used, = spec["paths"][path]["post"]["security"]
    assert [(schemes[name]["type"], schemes[name]["in"], schemes[name]["name"]) for name in used] == [("apiKey", "header", "X-Internal-Api-Key")]
    client, body = TestClient(M.app), {"clock": "invalid", "turns": []}
    for headers in ({}, {"X-Internal-Api-Key": ""}, {"X-Internal-Api-Key": "test-internal-ke"}, {"X-Internal-Api-Key": "TEST-INTERNAL-KEY"}):
        assert client.post(path, json=body, headers=headers).status_code == 401, headers
    assert client.post(path, json=body, headers={"X-Internal-Api-Key": "test-internal-key"}).status_code == 422
    for unset in ("", "  "):
        monkeypatch.setenv("INTERNAL_API_KEY", unset)
        assert client.post(path, json=body, headers={"X-Internal-Api-Key": unset}).status_code == 401, "An unset key must lock the API"


@pytest.mark.integration
def test_no_configured_secret_leaks_into_the_public_documentation():
    secrets = {name: f"canary-{name.lower()}" for name in ("INTERNAL_API_KEY", "WHATSAPP_HOOK_HMAC_KEY", "WAHA_API_KEY", "LLM_API_KEY")}
    urls = {name: f"http://canary-{name.lower()}" for name in ("FS_API_URL", "WAHA_API_URL", "LLAMA_SERVER_URL", "LLM_BASE_URL")}
    code = ("from app import main; from fastapi.testclient import TestClient; c = TestClient(main.app); "
            "print(c.get('/ai/openapi.json').text, c.get('/ai/docs').text, len(main.fs_client.internal_api_key))")
    env = {**os.environ, **secrets, **urls, "PYTHONPATH": os.pathsep.join([str(ROOT / "ae"), str(ROOT)])}
    result = subprocess.run([sys.executable, "-W", "ignore", "-c", code], env=env, capture_output=True, text=True, timeout=120)
    assert result.returncode == 0, result.stderr
    assert json.dumps(len(secrets["INTERNAL_API_KEY"])) == result.stdout.split()[-1], "The canaries never reached the app"
    assert "canary" not in result.stdout, "A secret or private URL is visible in Swagger"
