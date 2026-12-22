"""Security headers for every answer the API gives.

Written as plain ASGI (not BaseHTTPMiddleware), so it adds nothing but the headers.
"""
from starlette.datastructures import MutableHeaders

DOCS_PATHS = ("/docs", "/redoc")

HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
    # Salaries, payslips and personal details must not stay in a browser or proxy cache
    "Cache-Control": "no-store",
}
# The API answers with data, never with pages, so nothing in an answer may load or run
API_POLICY = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
HSTS = "max-age=31536000; includeSubDomains"


class SecurityHeadersMiddleware:
    def __init__(self, app, https_only: bool = False):
        self.app = app
        self.https_only = https_only

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in HEADERS.items():
                    headers.setdefault(name, value)
                if not scope["path"].startswith(DOCS_PATHS):  # the interactive docs load scripts from a CDN
                    headers.setdefault("Content-Security-Policy", API_POLICY)
                if self.https_only:
                    headers.setdefault("Strict-Transport-Security", HSTS)
            await send(message)

        await self.app(scope, receive, send_with_headers)
