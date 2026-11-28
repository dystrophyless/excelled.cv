"""Name cleaning (research R7) and format detection (research R4), without a database."""

import pytest

from src.cv import formats
from src.cv.models import CvFormat

from tests.cv.helpers import docx_bytes, pdf_bytes


def detect(data: bytes) -> CvFormat | None:
    """The one format the content matches, if any."""
    return next((fmt for fmt in CvFormat if formats.matches_format(data, fmt)), None)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("CV.pdf", ("CV.pdf", CvFormat.pdf)),
        ("Резюме Иван.PDF", ("Резюме Иван.PDF", CvFormat.pdf)),
        (r"C:\Users\me\cv.pdf",("cv.pdf", CvFormat.pdf)),
        ("../../etc/passwd/cv.pdf", ("cv.pdf", CvFormat.pdf)),
        ("a\x00b\x1f.pdf", ("ab.pdf", CvFormat.pdf)),
        ("cv\u202epdf.pdf", ("cvpdf.pdf", CvFormat.pdf)),  # right-to-left override
        ("cv\u200b.pdf", ("cv.pdf", CvFormat.pdf)),  # zero-width space (Cf)
        ("  my \t\n  cv\u2028final .pdf", ("my cv final.pdf", CvFormat.pdf)),
        ("e\u0301.pdf", ("\u00e9.pdf", CvFormat.pdf)),  # NFC
        (".pdf", ("CV.pdf", CvFormat.pdf)),
        (" \u202e .pdf", ("CV.pdf", CvFormat.pdf)),
        ("a.b.c.pdf", ("a.b.c.pdf", CvFormat.pdf)),
    ],
)
def test_names_are_cleaned(raw, expected):
    assert formats.clean_name(raw) == expected


def test_a_long_name_is_cut_but_keeps_its_extension():
    name, fmt = formats.clean_name("я" * 400 + ".pdf")
    assert len(name) == formats.NAME_MAX
    assert name.endswith("я.pdf") and fmt is CvFormat.pdf


def test_a_name_at_the_limit_is_kept():
    stem = "a" * (formats.NAME_MAX - 4)
    assert formats.clean_name(stem + ".pdf")[0] == stem + ".pdf"


@pytest.mark.parametrize("raw", ["cv", "cv.docx", "cv.txt", "cv.pdf.exe", "cv.pdf/", "cv.", "cv.pdf\u202e.exe", "a\\", "cv. pdf"])
def test_other_extensions_are_unsupported(raw):
    with pytest.raises(formats.UnsupportedName):
        formats.clean_name(raw)


def test_the_header_is_strict_percent_encoded_utf8():
    assert formats.decode_header("%D0%A0%D0%B5%D0%B7.pdf") == "Рез.pdf"
    for bad in (None, "", "%FF.pdf", "%C3.pdf", "Рез.pdf"):
        with pytest.raises(formats.InvalidName):
            formats.decode_header(bad)


def test_the_download_header_has_a_safe_ascii_fallback():
    header = formats.content_disposition('Резюме "x"\r\n;\\.pdf')
    ascii_part, _, star = header.partition("; filename*=")
    assert header.isascii() and "\r" not in header and "\n" not in header
    assert ascii_part.count('"') == 2  # only the delimiters
    assert star.startswith("UTF-8''%D0%A0")
    assert ascii_part.endswith('.pdf"')


def test_pdf_marker_must_be_in_the_first_kilobyte():
    assert detect(pdf_bytes()) is CvFormat.pdf
    assert detect(b"junk" * 100 + pdf_bytes()) is CvFormat.pdf
    assert detect(b" " * 1100 + pdf_bytes()) is None
    assert detect(b"hello") is None


def test_a_docx_with_an_embedded_pdf_marker_is_not_a_pdf():
    data = docx_bytes(members={"word/document.xml": b"%PDF-1.7 pasted text"})
    assert b"%PDF-" in data[:1024]
    assert detect(data) is None
    assert not formats.matches_format(pdf_bytes(), CvFormat.docx)
