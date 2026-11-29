"""File names (research R7) and format detection (research R4). Pure functions; nothing is decompressed."""

import unicodedata
from urllib.parse import quote, unquote_to_bytes

from src.cv.models import CvFormat

NAME_MAX = 150
DEFAULT_STEM = "CV"
PDF_MARKER_WINDOW = 1024
EXTENSIONS = {".pdf": CvFormat.pdf}
PDF_MEDIA_TYPE = "application/pdf"

_DROPPED = {"Cc", "Cf", "Cs"}  # control, bidi / invisible formatting, surrogates


class InvalidName(ValueError):
    """The `X-File-Name` header is missing or is not percent-encoded UTF-8."""


class UnsupportedName(ValueError):
    """The cleaned name does not end in .pdf."""


def decode_header(raw: str | None) -> str:
    if not raw:
        raise InvalidName
    if not raw.isascii():
        raise InvalidName
    try:
        return unquote_to_bytes(raw).decode("utf-8")  # strict
    except UnicodeDecodeError:
        raise InvalidName from None


def clean_name(decoded: str) -> tuple[str, CvFormat]:
    """The stored name and the format its extension claims. Raises UnsupportedName."""
    last = decoded.replace("\\", "/").rsplit("/", 1)[-1]
    kept = "".join(ch for ch in unicodedata.normalize("NFC", last) if unicodedata.category(ch) not in _DROPPED)
    name = " ".join(unicodedata.normalize("NFC", kept).split())

    stem, dot, ext = name.rpartition(".")
    extension = f".{ext.lower()}" if dot else ""
    if extension not in EXTENSIONS:
        raise UnsupportedName
    stem = stem[: NAME_MAX - len(extension)].strip() or DEFAULT_STEM
    return f"{stem}.{ext}", EXTENSIONS[extension]


def content_disposition(name: str) -> str:
    """RFC 5987 `filename*` plus an ASCII fallback with no quote, backslash, CR or LF."""
    fallback = "".join(ch if ch.isascii() and (ch.isalnum() or ch in " .-_()") else "_" for ch in name)
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(name, safe='')}"


def matches_format(data: bytes, claimed: CvFormat) -> bool:
    """Check the PDF marker without parsing; a ZIP (including DOCX) can contain the marker as data."""
    return claimed is CvFormat.pdf and not data.startswith(b"PK") and b"%PDF-" in data[:PDF_MARKER_WINDOW]
