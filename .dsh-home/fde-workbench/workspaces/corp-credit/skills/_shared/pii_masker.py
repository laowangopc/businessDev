"""Canonical FDE Shared Script: pii_masker.py (v1.3.0)"""
from __future__ import annotations
import re

def mask_pii_text(text: str) -> str:
    text = re.sub(r"(?<!\d)(\d{6})\d{8}(\d{3}[0-9Xx])(?!\d)", r"\1********\2", text)
    text = re.sub(r"(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)", r"\1****\2", text)
    return text
