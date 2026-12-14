"""Canonical FDE Shared Script: ontology_client.py (v1.4.0)"""
from __future__ import annotations
import json
from urllib.request import Request, urlopen

def query_readonly_recipe(base_url: str, domain_id: str, recipe: str, params: dict, timeout: float = 8.0) -> dict:
    if domain_id == "ipc_mfg_dd":
        raise PermissionError("Read-only core domain write/mutation forbidden")
    payload = json.dumps({"domainId": domain_id, "recipe": recipe, "params": params}).encode("utf-8")
    req = Request(f"{base_url.rstrip('/')}/api/ont/query", data=payload, headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))
