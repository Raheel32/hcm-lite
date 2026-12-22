"""Time-based one-time codes (RFC 6238), as shown by Google Authenticator, Microsoft Authenticator, Authy and others.

SHA-1, 6 digits and 30 seconds are what every authenticator app supports. SHA-1's weakness is about
collisions, which does not matter for this keyed use.
"""
import base64
import hmac
import struct
import time
from urllib.parse import quote, urlencode

DIGITS = 6
PERIOD = 30  # seconds
ISSUER = "HCM Lite"


def current_step(now: float | None = None) -> int:
    return int((time.time() if now is None else now) // PERIOD)


def code_at(secret: bytes, step: int) -> str:
    digest = hmac.digest(secret, struct.pack(">Q", step), "sha1")
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** DIGITS).zfill(DIGITS)


def matching_step(secret: bytes, code: str, now: float | None = None) -> int | None:
    """The time step this code belongs to, or None. One step either side is allowed, for clocks that differ a little."""
    here = current_step(now)
    found = None
    for step in (here - 1, here, here + 1):  # always all three, so the time taken says nothing
        if hmac.compare_digest(code_at(secret, step).encode(), code.encode()):
            found = step
    return found


def as_text(secret: bytes) -> str:
    """The secret the way authenticator apps accept it when typed by hand."""
    return base64.b32encode(secret).decode().rstrip("=")


def app_address(secret: bytes, account: str) -> str:
    """The otpauth:// address that goes into the QR code."""
    query = urlencode({"secret": as_text(secret), "issuer": ISSUER, "digits": DIGITS, "period": PERIOD}, quote_via=quote)
    return f"otpauth://totp/{quote(ISSUER)}:{quote(account)}?{query}"


def qr_svg(text: str) -> str:
    """A QR code as one small SVG. Drawn here, so the secret never goes to an outside service."""
    from reportlab.graphics.barcode.qr import QrCodeWidget  # already used for payslips; loaded only when needed

    code = QrCodeWidget(text, barLevel="M").qr
    code.make()
    size, quiet = code.getModuleCount(), 4  # the empty border scanners need
    path = "".join(
        f"M{col + quiet} {row + quiet}h1v1h-1z" for row in range(size) for col in range(size) if code.isDark(row, col)
    )
    full = size + 2 * quiet
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {full} {full}" shape-rendering="crispEdges">'
        f'<path fill="#fff" d="M0 0h{full}v{full}H0z"/><path d="{path}"/></svg>'
    )
