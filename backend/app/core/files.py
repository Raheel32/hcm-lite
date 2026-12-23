"""Checks uploaded files by what is inside them, never by their name. Nothing here decodes a picture."""
import base64
import binascii


MAX_SIDE = 2000  # pixels of a photo


class BadFile(Exception):
    """The text is for the person who sent the file."""


def from_base64(text: str, max_bytes: int, what: str) -> bytes:
    if len(text) > (max_bytes + 2) // 3 * 4:
        size = f"{max_bytes // 1_000_000} MB" if max_bytes >= 1_000_000 else f"{max_bytes // 1000} KB"
        raise BadFile(f"{what} is too large. The limit is {size}.")
    try:
        data = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        raise BadFile(f"{what} could not be read. Please try again.")
    if not data:
        raise BadFile(f"{what} is empty.")
    return data


def clean_jpeg(data: bytes) -> bytes:
    """The same picture without its extra blocks. Phones write the place, time and device into those."""
    bad = BadFile("The photo is not a JPEG picture.")
    if data[:2] != b"\xff\xd8":
        raise bad
    out, at, has_size = bytearray(data[:2]), 2, False
    while True:
        if at + 4 > len(data) or data[at] != 0xFF:
            raise bad
        marker = data[at + 1]
        if marker == 0xFF:  # padding
            at += 1
            continue
        end = at + 2 + int.from_bytes(data[at + 2:at + 4], "big")
        if end <= at + 3 or end > len(data):
            raise bad
        if marker in (0xC0, 0xC1, 0xC2):  # height and width: a tiny file can claim to be a gigantic picture
            sides = (int.from_bytes(data[at + 5:at + 7], "big"), int.from_bytes(data[at + 7:at + 9], "big"))
            if not all(1 <= side <= MAX_SIDE for side in sides):
                raise BadFile("The photo has an unusual size.")
            has_size = True
        if marker == 0xDA:  # the picture itself follows, up to the end mark
            finish = data.rfind(b"\xff\xd9")
            if not has_size or finish < end:
                raise bad
            return bytes(out + data[at:finish + 2])
        if not (0xE1 <= marker <= 0xEF or marker == 0xFE):  # APP1 to APP15 and comments are left out
            out += data[at:end]
        at = end


# What a document may be, by its first bytes
KINDS = {b"%PDF-": ("application/pdf", ".pdf"), b"\xff\xd8\xff": ("image/jpeg", ".jpg"), b"\x89PNG\r\n\x1a\n": ("image/png", ".png")}


def document_type(data: bytes) -> tuple[str, str]:
    for start, kind in KINDS.items():
        if data.startswith(start):
            return kind
    raise BadFile("Only PDF, JPG and PNG files can be uploaded.")
