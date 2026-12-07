"""Redaction before upload (R13). Invented student and CV; PDFs are generated here."""

import base64
import ctypes
import io
import json
import random

import httpx
import pypdfium2
import pypdfium2.raw as raw
import pytest

from src.profile_analysis.inputs import private_literals, redaction_spec
from src.student_skills import pdf_redact
from src.student_skills._pdf_worker import build_patterns, is_contact_url
from src.student_skills.models import CvAnalysisOutcome as Outcome
from src.student_skills.pdf_redact import _MAX_OUTPUT, RedactionFailed, redact_pdf
from tests.student_skills.test_analysis import settle  # noqa: F401
from tests.student_skills.test_pdf_check import _pdf
from tests.student_skills.test_skill_endpoints import cv_id, found_response, runner, start, state  # noqa: F401

NAME = "Avery Example"
PAGE_W, PAGE_H = 612, 792

# (text, x, y, size); every text sits on its own baseline so the regions below are easy to probe.
TEXTS = [
    ("Avery Example", 50, 755, 20),
    ("GitHub", 50, 720, 12),
    ("|", 98, 720, 12),
    ("LinkedIn", 110, 720, 12),
    ("|", 160, 720, 12),
    ("Telegram", 172, 720, 12),
    ("|", 222, 720, 12),
    ("avery.example@mail.test", 234, 720, 12),
    ("|", 370, 720, 12),
    ("+1 202 555 0104", 382, 720, 12),
    ("Weather Dashboard", 50, 660, 14),
    ("Built a Telegram bot with Chart.js and Vue.js", 50, 630, 12),
    ("Skills: Python, FastAPI, PostgreSQL, Docker", 50, 600, 12),
]
LINKS = [  # (rect, url)
    ((48, 716, 96, 734), "https://github.com/avery-example"),
    ((108, 716, 158, 734), "https://www.linkedin.com/in/avery-example"),
    ((48, 654, 180, 676), "https://github.com/avery-example/weather-dashboard"),
]
MASKED = [  # rects (left, bottom, right, top) that must be black in the output
    (50, 755, 180, 770),     # the name
    (50, 720, 90, 730),      # "GitHub", linked to a profile
    (110, 720, 150, 730),    # "LinkedIn", linked to a profile
    (172, 720, 215, 730),    # "Telegram" label on a line that holds contacts
    (236, 720, 350, 730),    # the email
    (384, 720, 450, 730),    # the phone
]
KEPT = [  # rects that must stay readable
    (50, 654, 150, 672),     # project title with a repository link
    (50, 630, 150, 640),     # the bullet, including the word "Telegram"
    (50, 600, 300, 610),     # skills
]
FONT = b"<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>"


def cv_pdf(pages=(TEXTS,), links=LINKS, rotate=0, cropbox=None, annots=(), info=b"", raw_lines=()) -> bytes:
    """pages: one list of (text, x, y, size) per page; `links` and `annots` go on page 1.

    `annots` are (subtype, rect, appearance text) with the appearance as a form XObject.
    `raw_lines` are extra content stream lines on page 1.
    """
    objects = [None, None]  # catalog, page tree: filled below
    kids = []

    def add(obj: bytes) -> int:
        objects.append(obj)
        return len(objects)

    link_ids = [
        add(f"<< /Type /Annot /Subtype /Link /Rect [{' '.join(map(str, rect))}] /Border [0 0 0] "
            f"/A << /S /URI /URI ({url}) >> >>".encode())
        for rect, url in links
    ]
    for subtype, rect, appearance in annots:
        form = (f"<< /Type /XObject /Subtype /Form /BBox [0 0 {rect[2] - rect[0]} {rect[3] - rect[1]}] "
                f"/Resources {FONT.decode()} /Length {len(appearance)} >>\nstream\n").encode() \
            + appearance + b"\nendstream"
        form_id = add(form)
        link_ids.append(add(
            f"<< /Type /Annot /Subtype /{subtype} /Rect [{' '.join(map(str, rect))}] /AP << /N {form_id} 0 R >> >>"
            .encode()))
    for number, texts in enumerate(pages):
        lines = [f"BT /F1 {size} Tf {x} {y} Td ({text}) Tj ET" for text, x, y, size in texts]
        lines += list(raw_lines) if number == 0 else []
        stream = ("\n".join(lines) + "\n").encode()
        content = add(f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"endstream")
        page = f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {PAGE_W} {PAGE_H}] /Rotate {rotate} /Contents {content} 0 R "
        if cropbox:
            page += f"/CropBox [{' '.join(map(str, cropbox))}] "
        if number == 0 and link_ids:
            page += "/Annots [ " + " ".join(f"{i} 0 R" for i in link_ids) + " ] "
        kids.append(add((page + f"/Resources {FONT.decode()} >>").encode()))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objects[1] = f"<< /Type /Pages /Count {len(kids)} /Kids [{' '.join(f'{k} 0 R' for k in kids)}] >>".encode()
    trailer = b""
    if info:
        trailer = f"/Info {add(info)} 0 R ".encode()
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f"{number} 0 obj\n".encode() + obj + b"\nendobj\n"
    xref = len(pdf)
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    pdf += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    pdf += f"trailer\n<< /Root 1 0 R /Size {len(objects) + 1} ".encode() + trailer
    pdf += f">>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(pdf)


def to_device(x, y, rotation=0, box=(0, 0, PAGE_W, PAGE_H)):
    """Page space (origin bottom-left) to a scale-1 render, written out by hand for each rotation."""
    left, bottom, right, top = box
    width, height = right - left, top - bottom
    x, y = x - left, y - bottom
    return {0: (x, height - y), 90: (y, x), 180: (width - x, y), 270: (height - y, width - x)}[rotation]


def region_pixels(bitmap, rect, rotation=0, box=(0, 0, PAGE_W, PAGE_H)):
    """Grey values (0 = black) of a page-space rect, shrunk by a pixel, in a scale-1 render."""
    left, bottom, right, top = rect
    corners = [to_device(x, y, rotation, box) for x in (left, right) for y in (bottom, top)]
    x0, x1 = int(min(c[0] for c in corners)) + 1, int(max(c[0] for c in corners)) - 1
    y0, y1 = int(min(c[1] for c in corners)) + 1, int(max(c[1] for c in corners)) - 1
    data = bytes(bitmap.buffer)
    stride, channels = bitmap.stride, bitmap.n_channels
    return [data[y * stride + x * channels] for y in range(y0, y1) for x in range(x0, x1)]


def render(data: bytes, page=0, **kwargs):
    document = pypdfium2.PdfDocument(data)
    return document, document[page].render(scale=1, may_draw_forms=False, **kwargs)


def assert_black(bitmap, rect, **kw):
    assert max(region_pixels(bitmap, rect, **kw)) < 10, rect


def assert_readable(bitmap, rect, **kw):
    pixels = region_pixels(bitmap, rect, **kw)
    assert sum(pixels) / len(pixels) > 150 and min(pixels) < 100, rect  # white page with dark glyphs


def assert_image_only(document):
    for page in document:
        assert page.get_textpage().count_chars() == 0
        assert raw.FPDFPage_GetAnnotCount(page.raw) == 0


def test_the_original_fixture_has_the_text_and_links():
    document = pypdfium2.PdfDocument(cv_pdf())
    page = document[0]
    assert "avery.example@mail.test" in page.get_textpage().get_text_range()
    assert raw.FPDFPage_GetAnnotCount(page.raw) == len(LINKS)


async def test_redacted_pdf_is_image_only_with_contacts_blacked_out():
    original = cv_pdf()
    redacted = await redact_pdf(original, NAME)
    assert redacted != original and redacted.startswith(b"%PDF-")
    document, bitmap = render(redacted)
    assert len(document) == 1 and document[0].get_size() == (PAGE_W, PAGE_H)
    assert_image_only(document)
    for rect in MASKED:
        assert_black(bitmap, rect)
    for rect in KEPT:
        assert_readable(bitmap, rect)


@pytest.mark.parametrize("rotation", [90, 180, 270])
async def test_rotated_pages_are_masked_where_the_text_is_drawn(rotation):
    document, bitmap = render(await redact_pdf(cv_pdf(rotate=rotation), NAME))
    assert document[0].get_size() == ((PAGE_H, PAGE_W) if rotation != 180 else (PAGE_W, PAGE_H))
    for rect in MASKED:
        assert_black(bitmap, rect, rotation=rotation)
    for rect in KEPT:
        assert_readable(bitmap, rect, rotation=rotation)


@pytest.mark.parametrize("rotation", [0, 90])
async def test_crop_box_is_respected(rotation):
    box = (30, 40, 590, 770)
    document, bitmap = render(await redact_pdf(cv_pdf(cropbox=box, rotate=rotation), NAME))
    assert_image_only(document)
    for rect in MASKED:
        assert_black(bitmap, rect, rotation=rotation, box=box)
    for rect in KEPT:
        assert_readable(bitmap, rect, rotation=rotation, box=box)


async def test_text_only_on_a_later_page_is_still_masked():
    redacted = await redact_pdf(cv_pdf(pages=([], TEXTS), links=[]), NAME)
    document, bitmap = render(redacted, page=1)
    assert len(document) == 2
    assert_image_only(document)
    for rect in MASKED:
        assert_black(bitmap, rect)
    assert_readable(bitmap, KEPT[2])
    assert min(region_pixels(render(redacted, page=0)[1], (0, 0, PAGE_W, PAGE_H))) == 255  # page 1 stays blank


async def test_annotation_appearances_are_not_drawn():
    box = (300, 500, 450, 530)
    appearance = b"BT /F1 20 Tf 0 5 Td (Avery Example) Tj ET"
    original = cv_pdf(links=[], annots=[("Stamp", box, appearance)])
    assert min(region_pixels(render(original)[1], box)) < 100  # drawn by the viewer
    document, bitmap = render(await redact_pdf(original, NAME))
    assert_image_only(document)
    assert min(region_pixels(bitmap, box)) == 255


async def test_letter_spaced_name_is_masked():
    spaced = "".join(f"({letter}) -1500 " for letter in "AVERYEXAMPLE").encode()
    raw_lines = ["BT /F1 12 Tf 50 500 Td [" + spaced.decode() + "] TJ ET"]
    original = cv_pdf(pages=([("Skills: Python", 50, 460, 12)],), links=[], raw_lines=raw_lines)
    assert "AVERYEXAMPLE" in "".join(pypdfium2.PdfDocument(original)[0].get_textpage().get_text_range().split())
    _, bitmap = render(await redact_pdf(original, NAME))
    assert_black(bitmap, (52, 500, 300, 510))
    assert_readable(bitmap, (50, 460, 100, 470))


async def test_inflected_name_parts_are_masked_but_ordinary_words_are_not():
    texts = [("Dear Averys and Examples", 50, 500, 12), ("an example of averys", 50, 470, 12)]
    _, bitmap = render(await redact_pdf(cv_pdf(pages=(texts,), links=[]), NAME))
    assert_black(bitmap, (84, 500, 105, 510))
    assert_readable(bitmap, (50, 470, 160, 480))


def test_inflected_and_cyrillic_forms():
    patterns = build_patterns(redaction_spec("Иван Иванов"))
    name = patterns["name"]
    for text in ("Иванов", "Иванова", "Иванову", "ИВАНОВ", "Иван Иванов", "Иван   Иванов"):
        assert name.search(text), text
    for text in ("иванову", "Ивановский", "Ив"):
        assert not name.search(text), text
    assert build_patterns(redaction_spec("Avery Example"))["compact"].search("AVERYEXAMPLE")
    assert not build_patterns(redaction_spec("Will Smith"))["name"].search("will do")


async def test_stored_private_values_are_masked_as_literals():
    private = private_literals(email=None, phone=None, whatsapp=None, telegram="@averyx99",
                               links=(None, "https://github.com/avery-example", None))
    texts = [("Telegram: averyx99", 50, 500, 12), ("Written by averyx99 once", 50, 470, 12)]
    original = cv_pdf(pages=(texts,), links=[])
    _, plain = render(await redact_pdf(original, NAME))
    assert_readable(plain, (50, 500, 150, 510))  # without the stored handle nothing marks this line
    _, bitmap = render(await redact_pdf(original, NAME, private))
    assert_black(bitmap, (50, 500, 95, 510))  # the label
    assert_black(bitmap, (112, 500, 135, 510))  # the stored handle
    assert_black(bitmap, (112, 470, 125, 480))
    assert_readable(bitmap, (50, 470, 100, 480))


async def test_profile_link_label_is_masked_but_a_project_link_keeps_its_title():
    texts = [("Portfolio on Behance", 50, 500, 12), ("Habr article about Docker", 50, 470, 12)]
    links = [((48, 496, 190, 514), "https://www.behance.net/avery"),
             ((48, 466, 220, 484), "https://habr.com/ru/articles/123456/")]
    _, bitmap = render(await redact_pdf(cv_pdf(pages=(texts,), links=links), NAME))
    assert_black(bitmap, (50, 500, 180, 510))
    assert_readable(bitmap, (50, 470, 150, 480))


async def test_text_less_pdf_is_sent_as_an_image_only_copy_without_metadata():
    info = b"<< /Author (Avery Example) /Title (Avery Example CV) /Producer (Invented) >>"
    original = cv_pdf(pages=([],), links=[(LINKS[0][0], "https://github.com/avery-example")], info=info,
                      raw_lines=["0 g 100 100 200 100 re f"])
    redacted = await redact_pdf(original, NAME)
    assert redacted != original and b"Avery" not in redacted and b"github" not in redacted
    document, bitmap = render(redacted)
    assert_image_only(document)
    assert document.get_metadata_dict(skip_empty=True).get("Author") is None
    assert_black(bitmap, (120, 120, 280, 180))  # the page content is kept as it was
    assert max(region_pixels(bitmap, (320, 120, 400, 180))) == 255


async def test_scan_like_pdf_is_rendered_not_passed_through():
    scan = _pdf(scan=True)
    redacted = await redact_pdf(scan, NAME)
    assert redacted != scan
    assert_image_only(pypdfium2.PdfDocument(redacted))


def photo_pdf(pages=10, width=1700, height=2200) -> bytes:
    """Full-page photo-like pages (a noisy gradient at 200 dpi), built without Pillow."""
    rnd = random.Random(1)
    noise = bytes(rnd.randrange(16) * 4 for _ in range(width * 8))
    rows = bytearray()
    for y in range(height):
        offset = (y * 13) % (width * 5)
        rows += bytes((value + y * 200 // height) & 255 for value in noise[offset:offset + width * 3])
    bitmap = pypdfium2.PdfBitmap.new_native(width, height, raw.FPDFBitmap_BGR)
    ctypes.memmove(bitmap.buffer, bytes(rows), len(rows))
    document = pypdfium2.PdfDocument.new()
    for _ in range(pages):
        page = document.new_page(PAGE_W, PAGE_H)
        image = pypdfium2.PdfImage.new(document)
        image.set_bitmap(bitmap)
        image.set_matrix(pypdfium2.PdfMatrix().scale(PAGE_W, PAGE_H))
        page.insert_obj(image)
        page.gen_content()
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


async def test_pages_are_rendered_as_grayscale():
    original = cv_pdf(links=[], raw_lines=["1 0 0 rg 100 100 200 100 re f", "0 0 1 rg 320 100 80 100 re f"])
    colour = pypdfium2.PdfDocument(original)[0].render(scale=1, may_draw_forms=False)
    offset = 642 * colour.stride + 150 * colour.n_channels
    red = bytes(colour.buffer)[offset:offset + 3]
    assert red[2] > 200 and red[0] < 50  # the fixture really is coloured (BGR)
    document, bitmap = render(await redact_pdf(original, NAME))
    (image,) = list(document[0].get_objects())
    metadata = image.get_metadata()
    assert metadata.bits_per_pixel == 8
    data = bytes(bitmap.buffer)
    for x, y in ((150, 642), (350, 642)):
        offset = y * bitmap.stride + x * bitmap.n_channels
        assert data[offset] == data[offset + 1] == data[offset + 2]
    assert_black(bitmap, MASKED[0])
    assert_readable(bitmap, KEPT[2])


async def test_ten_photo_pages_stay_under_the_output_cap():
    redacted = await redact_pdf(photo_pdf(), NAME)
    assert len(redacted) < _MAX_OUTPUT
    assert len(pypdfium2.PdfDocument(redacted)) == 10


@pytest.mark.parametrize("data", [b"%PDF-1.4\nnot an openable document", b"", _pdf(pages=11)])
async def test_unredactable_input_fails_closed(data):
    with pytest.raises(RedactionFailed):
        await redact_pdf(data, NAME)


async def test_worker_crash_fails_closed(monkeypatch, tmp_path):
    broken = tmp_path / "broken.py"
    broken.write_text("import sys\nsys.exit(3)\n")
    monkeypatch.setattr(pdf_redact, "_WORKER", broken)
    with pytest.raises(RedactionFailed):
        await redact_pdf(cv_pdf(), NAME)


async def test_output_over_the_cap_fails_closed(monkeypatch):
    monkeypatch.setattr(pdf_redact, "_MAX_OUTPUT", 1000)
    with pytest.raises(RedactionFailed):
        await redact_pdf(cv_pdf(), NAME)


@pytest.mark.parametrize("url", [
    "mailto:avery.example@mail.test", "tel:+12025550104", "https://linkedin.com/in/avery", "https://t.me/avery",
    "https://wa.me/12025550104", "https://github.com/avery", "https://github.com/avery/", "https://www.gitlab.com/avery",
    "https://instagram.com/avery", "https://www.behance.net/avery", "https://dribbble.com/avery",
    "https://twitter.com/avery", "https://x.com/avery", "https://habr.com/ru/users/avery/",
    "https://medium.com/@avery", "https://www.kaggle.com/avery", "https://leetcode.com/avery/",
    "https://codeforces.com/profile/avery", "https://stackoverflow.com/users/123/avery", "linkedin.com/in/avery",
    "https://de.linkedin.com/in/avery",
])
def test_contact_urls(url):
    assert is_contact_url(url)


@pytest.mark.parametrize("url", [
    "https://github.com/avery/weather-dashboard", "https://gitlab.com/avery/app", "https://example.test/app",
    "https://play.google.com/store/apps/details?id=x", "https://linkedin.com/company/acme", "https://avery.github.io",
    "https://habr.com/ru/articles/123456/", "https://medium.com/some-publication/post", "https://x.com",
    "https://stackoverflow.com/questions/1/how", "https://codeforces.com/contest/1",
])
def test_project_urls_are_not_contacts(url):
    assert not is_contact_url(url)


def test_redaction_spec_carries_private_literals_only_when_handles_look_like_handles():
    private = private_literals(email="a@mail.test", phone="+1 202 555 0104", whatsapp=None, telegram="@ab",
                               links=("https://github.com/avery99",))
    literals = redaction_spec(NAME, private)["literals"]
    assert literals["email"] == ["a@mail.test"] and literals["handle"] == ["avery99"]


async def test_service_uploads_the_redacted_pdf_not_the_original(client, student_with_profile, cv_id, runner):  # noqa: F811
    service, _ = runner

    async def check(_):
        return None

    requests = []

    def transport(request):
        requests.append(json.loads(request.content))
        return found_response()

    service.checker = check
    service.redactor = redact_pdf  # the real worker, on a real (invented) PDF with a text layer
    service.transport = httpx.MockTransport(transport)
    current = await run_once_real(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == "found"
    (body,) = requests
    sent = base64.b64decode(body["document"])
    assert sent.startswith(b"%PDF-") and sent != _pdf()
    assert_image_only(pypdfium2.PdfDocument(sent))


async def test_failed_redaction_sends_nothing_but_counts_as_an_attempt(client, student_with_profile, cv_id, runner, db):  # noqa: F811
    from sqlalchemy import select

    from src.student_skills.models import CvAnalysis

    service, _ = runner

    async def check(_):
        return None

    async def broken(*_):
        raise RedactionFailed

    calls = []
    service.checker = check
    service.redactor = broken
    service.transport = httpx.MockTransport(lambda r: calls.append(r) or found_response())
    current = await run_once_real(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == Outcome.failed.value
    assert not calls
    assert (await db.scalars(select(CvAnalysis))).one().sent_at is not None
    assert current["analysis"]["remaining"] == 4


async def run_once_real(client, account, cv_id, service):
    response = await start(client, account, cv_id)
    assert response.status_code == 202
    await settle(service)
    return await state(client, account)
