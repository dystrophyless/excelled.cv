"""Standalone PDFium worker for untrusted PDFs.

Default mode: stdin is the file, stdout is a page count or a fixed token.

`redact` mode (argv[1]): stdin is a 4-byte big-endian header length, a UTF-8 JSON header with the
redaction patterns and limits, then the PDF. stdout is one status byte, then the payload:
b"R" + an image-only PDF (also for a file without a text layer: re-rendered, nothing to mask), or
b"F" for any failure. No message from the PDF or an exception ever reaches stdout.
"""

import ctypes
import json
import math
import re
import struct
import sys
from urllib.parse import urlsplit

_DPI = 200
_MAX_PIXELS = 6_000_000
_PAD_POINTS = 2.0
_LABELS = re.compile(
    r"(?<!\w)(?:linked\s?in|telegram|github|gitlab|whats\s?app|instagram|facebook|vkontakte|vk|e-?mail|mail|phone|"
    r"mobile|tel|телеграм|почта|телефон|тел)(?!\w)", re.IGNORECASE,
)


def _root(parts):  # the first path segment is the account: t.me/name, x.com/name
    return bool(parts)


def _single(parts):  # a profile root only; github.com/name/repo is a project
    return len(parts) == 1


def _after(*names):  # an account path such as linkedin.com/in/name
    return lambda parts: len(parts) >= 2 and parts[0].lower() in names


def _any_segment(*names):  # habr.com/ru/users/name, stackoverflow.com/users/1/name
    return lambda parts: len(parts) >= 2 and any(part.lower() in names for part in parts[:-1])


def _at(parts):  # medium.com/@name
    return bool(parts) and parts[0].startswith("@")


# Host -> the path shape of an account on it. Hosts match with or without "www."/"m." and, for the
# keys below, any subdomain of them; everything else (repositories, apps, stores) keeps its title.
_PROFILE_RULES = {
    "linkedin.com": _after("in", "pub"),
    "github.com": _single, "gitlab.com": _single,
    "t.me": _root, "telegram.me": _root, "telegram.dog": _root, "wa.me": _root,
    "instagram.com": _root, "facebook.com": _root, "fb.com": _root, "vk.com": _root, "vk.ru": _root,
    "twitter.com": _root, "x.com": _root, "behance.net": _root, "dribbble.com": _root,
    "kaggle.com": _single, "leetcode.com": _root, "leetcode.cn": _root, "codeforces.com": _after("profile"),
    "stackoverflow.com": _any_segment("users"), "habr.com": _any_segment("users"), "career.habr.com": _root,
    "medium.com": _at, "api.whatsapp.com": _root, "hh.ru": _after("resume"), "ok.ru": _after("profile"),
}


def _install_limits() -> None:
    if sys.platform == "linux":
        import resource

        # Install the limits before reading stdin or importing PDFium. A preexec_fn in the
        # multithreaded web process could deadlock between fork and exec.
        memory = 1024 * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
        resource.setrlimit(resource.RLIMIT_CPU, (30, 30))


def _count_pages() -> None:
    import pypdfium2
    from pypdfium2.raw import FPDF_ERR_PASSWORD

    try:
        with pypdfium2.PdfDocument(sys.stdin.buffer.read()) as document:
            print(len(document))
    except pypdfium2.PdfiumError as error:
        print("protected" if error.err_code == FPDF_ERR_PASSWORD else "unreadable")


def is_contact_url(url: str) -> bool:
    """Contact and profile links only; repository, app and store links keep their visible titles."""
    try:
        text = url.strip()
        parsed = urlsplit(text if re.match(r"[a-z][a-z0-9+.-]*:(?!\d)", text, re.IGNORECASE) else f"https://{text}")
        host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    except ValueError:
        return False
    if parsed.scheme.lower() in {"mailto", "tel", "sms", "callto"}:
        return True
    parts = [part for part in parsed.path.split("/") if part]
    while host:
        if host in _PROFILE_RULES:
            return _PROFILE_RULES[host](parts)
        host = host.partition(".")[2]
    return False


def _link_rects(raw, document, page):
    """(left, bottom, right, top, url) for every link annotation with a URI action."""
    position = ctypes.c_int(0)
    link = raw.FPDF_LINK()
    found = []
    for _ in range(10_000):
        if not raw.FPDFLink_Enumerate(page.raw, ctypes.byref(position), ctypes.byref(link)):
            break
        rect = raw.FS_RECTF()
        if not raw.FPDFLink_GetAnnotRect(link, ctypes.byref(rect)):
            continue
        action = raw.FPDFLink_GetAction(link)
        if not action or raw.FPDFAction_GetType(action) != raw.PDFACTION_URI:
            continue
        size = raw.FPDFAction_GetURIPath(document.raw, action, None, 0)
        if not 0 < size <= 4096:
            continue
        buffer = ctypes.create_string_buffer(size)
        raw.FPDFAction_GetURIPath(document.raw, action, buffer, size)
        url = buffer.value.decode("latin-1")
        found.append((rect.left, rect.bottom, rect.right, rect.top, url))
    return found


def _union(boxes, pad):
    return (
        min(b[0] for b in boxes) - pad, min(b[1] for b in boxes) - pad,
        max(b[2] for b in boxes) + pad, max(b[3] for b in boxes) + pad,
    )


def build_patterns(spec: dict) -> dict:
    """Compiled matchers from the header: contacts, stored literals, the name (as written and letter-spaced)."""
    flags = re.IGNORECASE
    patterns = {"contacts": re.compile(spec["contacts"], flags), "name": None, "compact": None, "literals": None}
    name_parts, compact_parts = [], []
    full = r"\s+".join(map(re.escape, spec["full"].split()))
    if full:
        name_parts.append(rf"(?<!\w){full}(?!\w)")
    compact_full = re.escape("".join(spec["full"].split()))
    if len(compact_full) >= 6:
        compact_parts.append(compact_full)
    forms = []
    for form in spec["parts"]:
        # A name is declined or pluralised: allow up to three letters after a stem of five or more.
        suffix = r"[^\W\d_]{0,3}" if len(form) >= 5 else ""
        forms.append(rf"{re.escape(form)}{suffix}")
        if len(form) >= 5:
            compact_parts.append(re.escape(form))  # the case rule is kept
    if forms:
        name_parts.append(rf"(?<!\w)(?-i:{'|'.join(forms)})(?!\w)")
    if name_parts:
        patterns["name"] = re.compile("|".join(name_parts), flags)
    if compact_parts:
        patterns["compact"] = re.compile(
            "|".join(f"(?-i:{part})" if part != compact_full else part for part in compact_parts), flags
        )
    literals = []
    for kind, values in spec["literals"].items():
        if not values:
            continue
        body = "|".join(re.escape(value) for value in sorted(values, key=lambda v: (-len(v), v)))
        if kind == "handle":
            literals.append(rf"(?-i:(?<!\w)(?:{body})(?!\w))")
        elif kind == "phone":
            literals.append(rf"(?<!\d)(?:{body})(?!\d)")
        else:
            literals.append(rf"(?<!\w)(?:{body})(?!\w)")
    if literals:
        patterns["literals"] = re.compile("|".join(literals), flags)
    return patterns


def _page_masks(raw, document, page, textpage, spec, patterns):
    """Rectangles in page space to black out."""
    width, height = page.get_size()
    count = textpage.count_chars()
    units = [raw.FPDFText_GetUnicode(textpage.raw, i) for i in range(count)]
    text = "".join(chr(unit) if unit else " " for unit in units)

    boxes = [None] * count
    for i, char in enumerate(text):
        if char.isspace():
            continue
        left, bottom, right, top = textpage.get_charbox(i)
        if not all(math.isfinite(v) for v in (left, bottom, right, top)):
            continue
        if right <= left or top <= bottom or right - left > 0.6 * width or top - bottom > 0.3 * height:
            continue
        boxes[i] = (left, bottom, right, top)

    def segments(start, end):
        """Union boxes of the glyphs in text[start:end], one rect per line."""
        rects, run = [], []
        for i in range(start, end):
            if text[i] in "\r\n":
                if run:
                    rects.append(_union(run, _PAD_POINTS))
                    run = []
            elif boxes[i] is not None:
                run.append(boxes[i])
        if run:
            rects.append(_union(run, _PAD_POINTS))
        return rects

    spans = []  # (start, end, holds a contact)
    for match in patterns["contacts"].finditer(text):
        if match.lastgroup == "bare_link" and match.group().casefold() in spec["tech"]:
            continue
        spans.append((match.start(), match.end(), True))
    if patterns["literals"] is not None:
        spans.extend((m.start(), m.end(), True) for m in patterns["literals"].finditer(text))
    if patterns["name"] is not None:
        spans.extend((m.start(), m.end(), False) for m in patterns["name"].finditer(text))
    if patterns["compact"] is not None:
        # Letter-spaced names: match a copy without whitespace and map back to the char indexes.
        index = [i for i, char in enumerate(text) if not char.isspace()]
        squeezed = "".join(text[i] for i in index)
        spans.extend((index[m.start()], index[m.end() - 1] + 1, False) for m in patterns["compact"].finditer(squeezed))

    rects = []
    contact_lines = set()
    line_of = []
    line = 0
    for char in text:
        line_of.append(line)
        if char in "\r\n":
            line += 1
    for start, end, is_contact in spans:
        rects.extend(segments(start, end))
        if is_contact:
            contact_lines.update(line_of[start:end])

    for left, bottom, right, top, url in _link_rects(raw, document, page):
        if not is_contact_url(url):
            continue
        rects.append((left, bottom, right, top))
        for i, box in enumerate(boxes):
            if box is not None and left <= (box[0] + box[2]) / 2 <= right and bottom <= (box[1] + box[3]) / 2 <= top:
                contact_lines.add(line_of[i])

    for match in _LABELS.finditer(text):
        if line_of[match.start()] in contact_lines:
            rects.extend(segments(match.start(), match.end()))
    return rects


def _redact(payload: bytes) -> bytes:
    import io

    import pypdfium2
    import pypdfium2.raw as raw

    header_length = struct.unpack(">I", payload[:4])[0]
    spec = json.loads(payload[4:4 + header_length].decode("utf-8"))
    patterns = build_patterns(spec)

    source = pypdfium2.PdfDocument(payload[4 + header_length:])
    if not 0 < len(source) <= spec["max_pages"]:
        raise ValueError("pages")
    output = pypdfium2.PdfDocument.new()
    for index in range(len(source)):
        page = source[index]
        width, height = page.get_size()
        if not width > 0 or not height > 0:
            raise ValueError("page size")
        scale = min(_DPI / 72, math.sqrt(_MAX_PIXELS / (width * height)))
        if scale < 1:
            raise ValueError("page size")
        textpage = page.get_textpage()
        rects = _page_masks(raw, source, page, textpage, spec, patterns)
        # Annotation appearances (stamps, notes, widgets) would show what the masks never saw.
        # Grayscale: colour is not needed for skill extraction and costs 3x the memory and upload size.
        bitmap = page.render(scale=scale, may_draw_forms=False, draw_annots=False,
                             force_bitmap_format=raw.FPDFBitmap_Gray)
        for left, bottom, right, top in rects:
            xs, ys = [], []
            for x, y in ((left, bottom), (left, top), (right, bottom), (right, top)):
                device_x, device_y = ctypes.c_int(), ctypes.c_int()
                raw.FPDF_PageToDevice(page.raw, 0, 0, bitmap.width, bitmap.height, 0, x, y,
                                      ctypes.byref(device_x), ctypes.byref(device_y))
                xs.append(device_x.value)
                ys.append(device_y.value)
            x0, y0 = max(min(xs) - 1, 0), max(min(ys) - 1, 0)
            x1, y1 = min(max(xs) + 1, bitmap.width), min(max(ys) + 1, bitmap.height)
            if x1 > x0 and y1 > y0:
                bitmap.fill_rect((0, 0, 0, 255), x0, y0, x1 - x0, y1 - y0)
        target = output.new_page(width, height)
        image = pypdfium2.PdfImage.new(output)
        image.set_bitmap(bitmap)
        image.set_matrix(pypdfium2.PdfMatrix().scale(width, height))
        target.insert_obj(image)
        target.gen_content()
        bitmap.close()
        textpage.close()
        page.close()
    buffer = io.BytesIO()
    output.save(buffer)
    return buffer.getvalue()


def _redact_mode() -> None:
    out = sys.stdout.buffer
    try:
        out.write(b"R" + _redact(sys.stdin.buffer.read()))
    except BaseException:  # fail closed with a fixed token; never echo PDF-derived text
        out.write(b"F")
    out.flush()


def main() -> None:
    _install_limits()
    if sys.argv[1:] == ["redact"]:
        _redact_mode()
    else:
        _count_pages()


if __name__ == "__main__":
    main()
