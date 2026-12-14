"""Canonical FDE Shared Script: redline_policy.py (v1.2.1)"""
from __future__ import annotations

PROTECTED_DOMAINS = {"ipc_mfg_dd"}

def assert_action_allowed(domain_id: str, action: str, requires_human_approval: bool = False) -> None:
    if domain_id in PROTECTED_DOMAINS and action in {"write", "update", "delete"}:
        raise PermissionError(f"Protected domain {domain_id} blocks {action}")
    if requires_human_approval:
        raise RuntimeError("Action routed to human approval staging queue")
