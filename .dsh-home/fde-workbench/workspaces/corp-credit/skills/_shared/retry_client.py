"""Canonical FDE Shared Script: retry_client.py (v1.2.0)"""
from __future__ import annotations
import time

def call_with_backoff(fn, max_attempts: int = 3, base_delay: float = 0.25):
    for attempt in range(1, max_attempts + 1):
        try:
            return fn()
        except Exception:
            if attempt >= max_attempts:
                raise
            time.sleep(base_delay * (2 ** (attempt - 1)))
