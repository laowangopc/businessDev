"""Canonical FDE Shared Script: pdf_export.py (v1.1.0)"""
from __future__ import annotations
import hashlib

def sign_report_digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()
