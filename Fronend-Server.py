from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import mimetypes
import re
import signal
import sys
import threading
import urllib.parse
import webbrowser

from functools import partial
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parent

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 5500
DEFAULT_TIMEOUT = 15

FRONTEND_DIRECTORIES = (
    PROJECT_ROOT,
    PROJECT_ROOT / "frontend" / "dist",
    PROJECT_ROOT / "dist",
    PROJECT_ROOT / "build",
    PROJECT_ROOT / "frontend",
    PROJECT_ROOT / "public",
)

ALLOWED_METHODS = ("GET", "HEAD", "OPTIONS")

BLOCKED_DIRECTORIES = {
    "ai-chats",
    "docs",
    "tests",
    "scripts",
    "__pycache__",
    "node_modules",
    ".git",
}

BLOCKED_FILES = {
    "readme.md",
    "license",
    "vercel.json",
    "package.json",
    "package-lock.json",
    "requirements.txt",
    "config.json",
    "database.csv",
    "404.html",
    ".env",
    ".vercelignore",
    ".gitignore",
}

BLOCKED_EXTENSIONS = {
    ".py",
    ".pyc",
    ".pyo",
    ".sh",
    ".bat",
    ".ps1",
    ".pem",
    ".key",
    ".crt",
    ".ts",
    ".tsx",
    ".jsx",
    ".env",
    ".log",
    ".bak",
    ".sql",
    ".sqlite",
    ".db",
    ".toml",
    ".yaml",
    ".yml",
    ".ini",
    ".conf",
    ".lock",
    ".md",
    ".csv",
}

PUBLIC_EXACT_FILES = frozenset({
    "index.html",
    "robots.txt",
    "favicon.ico",
    "data/companies.json",
})

PUBLIC_PREFIX_ALLOWLIST = (
    (
        "assets/dist/",
        frozenset({".css", ".js", ".mjs", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".avif", ".ico"}),
    ),
    (
        "assets/fonts/",
        frozenset({".woff2", ".woff"}),
    ),
    (
        "assets/icons/",
        frozenset({".svg", ".png", ".webp", ".avif", ".ico"}),
    ),
)

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".wasm": "application/wasm",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}

COMPRESSIBLE_EXTENSIONS = {
    ".html",
    ".htm",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".xml",
    ".webmanifest",
    ".csv",
    ".svg",
    ".txt",
}

HASH_PATTERN = re.compile(r"[.-][a-fA-F0-9]{8,}[.-]")
CSP_HEADER = (
    "default-src 'self'; script-src 'self' 'sha256-TwRvekTo8ljhv5VVOv+an1XfsEFgIT5h7PZIiiPTrEc='; "
    "style-src 'self'; "
    "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
    "worker-src 'self'; object-src 'none'; base-uri 'self'; "
    "form-action 'none'; frame-ancestors 'none'"
)
GZIP_MIN_BYTES = 512
_GZIP_CACHE_LOCK = threading.Lock()
_GZIP_CACHE: dict[tuple[str, int, int], tuple[bytes, str]] = {}


def configure_console() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass


def register_mime_types() -> None:
    mimetypes.init()
    for extension, mime_type in MIME_TYPES.items():
        mimetypes.add_type(mime_type.split(";")[0], extension, strict=True)


def detect_frontend_directory() -> Path:
    for directory in FRONTEND_DIRECTORIES:
        if directory.is_dir() and (directory / "index.html").is_file():
            return directory.resolve()
    return PROJECT_ROOT


def get_mime_type(path: Path) -> str:
    extension = path.suffix.lower()
    if extension in MIME_TYPES:
        return MIME_TYPES[extension]
    mime_type, _ = mimetypes.guess_type(str(path))
    return mime_type or "application/octet-stream"


def is_client_disconnect(error: BaseException) -> bool:
    return isinstance(
        error,
        (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError),
    )


def get_compressed_payload(path: Path, raw: bytes, mtime_ns: int) -> tuple[bytes, str]:
    key = (str(path), mtime_ns, len(raw))
    with _GZIP_CACHE_LOCK:
        cached = _GZIP_CACHE.get(key)
        if cached is not None:
            return cached
    compressed = gzip.compress(raw, compresslevel=6)
    etag = f'W/"{hashlib.sha256(raw).hexdigest()[:16]}"'
    entry = (compressed, etag)
    with _GZIP_CACHE_LOCK:
        if len(_GZIP_CACHE) > 256:
            _GZIP_CACHE.clear()
        _GZIP_CACHE[key] = entry
    return entry


def accepts_gzip(accept_encoding: str) -> bool:
    if not accept_encoding:
        return False
    for token in accept_encoding.lower().split(","):
        parts = [p.strip() for p in token.split(";")]
        if parts[0] != "gzip":
            continue
        if len(parts) == 1:
            return True
        for param in parts[1:]:
            if param.startswith("q="):
                try:
                    return float(param[2:]) > 0
                except ValueError:
                    return False
        return True
    return False


def decode_and_normalize_path(raw_path: str) -> str | None:
    if not raw_path or "\x00" in raw_path or "\r" in raw_path or "\n" in raw_path:
        return None
    url_path = raw_path.split("?", 1)[0].split("#", 1)[0]
    if not url_path.startswith("/"):
        return None

    decoded = url_path
    for _ in range(3):
        if re.search(r"%(?![0-9a-fA-F]{2})", decoded):
            return None
        try:
            next_decoded = urllib.parse.unquote(decoded, encoding="utf-8", errors="strict")
        except UnicodeError:
            return None
        if next_decoded == decoded:
            break
        decoded = next_decoded
    else:
        if "%" in decoded:
            return None

    if (
        "\x00" in decoded
        or "\\" in decoded
        or ":" in decoded
        or "\r" in decoded
        or "\n" in decoded
        or "//" in decoded
    ):
        return None

    if decoded == "/":
        return "index.html"

    parts = decoded.split("/")[1:]
    if not parts or any(part == "" for part in parts):
        return None

    for part in parts:
        if part in (".", "..") or part.startswith(".") or part.endswith((".", " ")):
            return None

    return "/".join(parts)


def is_public_resource(rel_posix: str) -> bool:
    lower_rel = rel_posix.lower()
    parts = lower_rel.split("/")
    for part in parts:
        if part in BLOCKED_DIRECTORIES or part.startswith("."):
            return False

    name = parts[-1]
    suffix = Path(name).suffix.lower()
    if name in BLOCKED_FILES or suffix in BLOCKED_EXTENSIONS:
        return False

    if lower_rel in PUBLIC_EXACT_FILES:
        return True

    for prefix, allowed_exts in PUBLIC_PREFIX_ALLOWLIST:
        if lower_rel.startswith(prefix):
            return suffix in allowed_exts

    return False


configure_console()
register_mime_types()


class FileSureHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 64

    def handle_error(self, request, client_address) -> None:
        _, error, _ = sys.exc_info()
        if error and is_client_disconnect(error):
            return
        super().handle_error(request, client_address)


class FileSureRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "FileSure-Frontend"
    sys_version = ""

    def __init__(
        self,
        *args,
        directory: str | Path,
        cache_seconds: int = 0,
        verbose: bool = False,
        quiet: bool = False,
        spa_fallback: bool = False,
        **kwargs,
    ) -> None:
        self.root = Path(directory).resolve()
        self.cache_seconds = max(0, cache_seconds)
        self.verbose = verbose
        self.quiet = quiet
        self.spa_fallback = spa_fallback
        self.cache_control = "no-store"
        self.extra_headers: list[tuple[str, str]] = []
        super().__init__(*args, **kwargs)

    def setup(self) -> None:
        super().setup()
        self.request.settimeout(DEFAULT_TIMEOUT)

    def version_string(self) -> str:
        return self.server_version

    def end_headers(self) -> None:
        self.send_header("Content-Security-Policy", CSP_HEADER)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header("Cache-Control", self.cache_control)
        for key, value in self.extra_headers:
            self.send_header(key, value)
        self.extra_headers = []
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        if self.quiet or not self.verbose:
            return
        message = format % args
        print(
            f"[{self.log_date_time_string()}] {self.client_address[0]} - {message}",
            flush=True,
        )

    def resolve_path(self, raw_path: str) -> Path | None:
        rel_posix = decode_and_normalize_path(raw_path)
        if rel_posix is None or not is_public_resource(rel_posix):
            return None

        try:
            candidate = self.root.joinpath(*rel_posix.split("/"))
            target = candidate.resolve(strict=False)
            relative_path = target.relative_to(self.root)
        except (OSError, ValueError, RuntimeError):
            return None

        resolved_posix = relative_path.as_posix()
        if not is_public_resource(resolved_posix):
            return None

        if resolved_posix.lower() != rel_posix.lower():
            return None

        return target

    def get_cache_policy(self, path: Path) -> str:
        if self.cache_seconds <= 0:
            return "no-cache, must-revalidate"

        suffix = path.suffix.lower()
        if suffix in {".html", ".htm"}:
            return "no-cache, must-revalidate"

        if HASH_PATTERN.search(path.name):
            return "public, max-age=31536000, immutable"

        if "fonts" in path.parts and suffix == ".woff2":
            return "public, max-age=31536000, immutable"

        if suffix == ".json" and "data" in path.parts:
            return f"public, max-age={self.cache_seconds}, stale-while-revalidate=86400"

        return f"public, max-age={self.cache_seconds}, stale-while-revalidate=86400"

    def send_json(
        self,
        data: dict,
        status: HTTPStatus = HTTPStatus.OK,
        head_only: bool = False,
    ) -> None:
        payload = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
        self.cache_control = "no-store"
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(payload)
            except OSError as error:
                if not is_client_disconnect(error):
                    raise

    def serve_health_check(self, head_only: bool = False) -> None:
        self.send_json({"status": "ok", "service": "filesure-frontend"}, head_only=head_only)

    def serve_file(
        self,
        path: Path,
        head_only: bool = False,
        status: HTTPStatus = HTTPStatus.OK,
        extra_response_headers: list[tuple[str, str]] | None = None,
    ) -> None:
        try:
            stat_result = path.stat()
            raw = path.read_bytes()
            suffix = path.suffix.lower()
            should_compress = (
                suffix in COMPRESSIBLE_EXTENSIONS
                and len(raw) >= GZIP_MIN_BYTES
                and accepts_gzip(self.headers.get("Accept-Encoding", ""))
            )

            if suffix in COMPRESSIBLE_EXTENSIONS:
                compressed, etag = get_compressed_payload(path, raw, stat_result.st_mtime_ns)
            else:
                compressed = b""
                etag = f'W/"{stat_result.st_mtime_ns:x}-{stat_result.st_size:x}"'

            self.cache_control = self.get_cache_policy(path)
            if status == HTTPStatus.OK and self.headers.get("If-None-Match") == etag:
                self.extra_headers = [("ETag", etag)]
                if suffix in COMPRESSIBLE_EXTENSIONS:
                    self.extra_headers.append(("Vary", "Accept-Encoding"))
                if extra_response_headers:
                    self.extra_headers.extend(extra_response_headers)
                self.send_response(HTTPStatus.NOT_MODIFIED)
                self.end_headers()
                return

            payload = compressed if should_compress and len(compressed) < len(raw) else raw
            self.extra_headers = [("ETag", etag)]
            if suffix in COMPRESSIBLE_EXTENSIONS:
                self.extra_headers.append(("Vary", "Accept-Encoding"))
            if payload is compressed:
                self.extra_headers.append(("Content-Encoding", "gzip"))
            if extra_response_headers:
                self.extra_headers.extend(extra_response_headers)

            self.send_response(status)
            self.send_header("Content-Type", get_mime_type(path))
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()

            if not head_only:
                self.wfile.write(payload)
        except (FileNotFoundError, PermissionError):
            self.serve_not_found_page(head_only)
        except OSError as error:
            if not is_client_disconnect(error):
                self.serve_not_found_page(head_only)

    def serve_not_found_page(self, head_only: bool = False) -> None:
        not_found_file = (self.root / "404.html").resolve(strict=False)
        try:
            not_found_file.relative_to(self.root)
            if not_found_file.is_file():
                stat_result = not_found_file.stat()
                raw = not_found_file.read_bytes()
                compressed, etag = get_compressed_payload(
                    not_found_file, raw, stat_result.st_mtime_ns
                )
                use_gzip = (
                    len(raw) >= GZIP_MIN_BYTES
                    and len(compressed) < len(raw)
                    and accepts_gzip(self.headers.get("Accept-Encoding", ""))
                )
                payload = compressed if use_gzip else raw
                self.cache_control = "no-cache, must-revalidate"
                self.extra_headers = [
                    ("ETag", etag),
                    ("Vary", "Accept-Encoding"),
                    ("X-Robots-Tag", "noindex, nofollow"),
                ]
                if use_gzip:
                    self.extra_headers.append(("Content-Encoding", "gzip"))
                self.send_response(HTTPStatus.NOT_FOUND)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                if not head_only:
                    try:
                        self.wfile.write(payload)
                    except OSError as error:
                        if not is_client_disconnect(error):
                            raise
                return
        except (OSError, ValueError):
            pass

        fallback = (
            b'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            b'<meta name="robots" content="noindex, nofollow">'
            b"<title>404 Page Not Found</title></head>"
            b'<body><h1>404 Page Not Found</h1><p><a href="/">Go to Homepage</a></p></body></html>'
        )
        self.cache_control = "no-cache, must-revalidate"
        self.extra_headers = [("X-Robots-Tag", "noindex, nofollow")]
        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(fallback)))
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(fallback)
            except OSError as error:
                if not is_client_disconnect(error):
                    raise

    def send_safe_error(self, status: HTTPStatus, head_only: bool = False) -> None:
        messages = {
            HTTPStatus.BAD_REQUEST: "Invalid request.",
            HTTPStatus.FORBIDDEN: "Access to this resource is not allowed.",
            HTTPStatus.NOT_FOUND: "The requested resource was not found.",
            HTTPStatus.METHOD_NOT_ALLOWED: "This HTTP method is not supported.",
        }
        message = messages.get(status, "An unexpected error occurred.")
        payload = f"{status.value} {message}\n".encode("utf-8")
        self.cache_control = "no-store"
        self.send_response(status)
        if status == HTTPStatus.METHOD_NOT_ALLOWED:
            self.send_header("Allow", ", ".join(ALLOWED_METHODS))
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if not head_only:
            try:
                self.wfile.write(payload)
            except OSError as error:
                if not is_client_disconnect(error):
                    raise

    def handle_read_request(self, head_only: bool = False) -> None:
        self.cache_control = "no-store"
        clean_path = urllib.parse.urlsplit(self.path).path

        if clean_path == "/healthz":
            self.serve_health_check(head_only)
            return

        target = self.resolve_path(self.path)
        if target is None:
            self.serve_not_found_page(head_only)
            return

        if target.is_file():
            self.serve_file(target, head_only)
            return

        self.serve_not_found_page(head_only)

    def send_error(self, code: int, message: str | None = None, explain: str | None = None) -> None:
        if code in (HTTPStatus.NOT_FOUND, HTTPStatus.FORBIDDEN, HTTPStatus.BAD_REQUEST):
            self.serve_not_found_page(head_only=(self.command == "HEAD"))
            return
        self.send_safe_error(HTTPStatus(code) if code in HTTPStatus._value2member_map_ else HTTPStatus.BAD_REQUEST)

    def do_GET(self) -> None:
        self.handle_read_request(head_only=False)

    def do_HEAD(self) -> None:
        self.handle_read_request(head_only=True)

    def do_OPTIONS(self) -> None:
        self.cache_control = "no-store"
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Allow", ", ".join(ALLOWED_METHODS))
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self) -> None:
        self.close_connection = True
        self.send_safe_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def do_PUT(self) -> None:
        self.close_connection = True
        self.send_safe_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def do_DELETE(self) -> None:
        self.close_connection = True
        self.send_safe_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def do_PATCH(self) -> None:
        self.close_connection = True
        self.send_safe_error(HTTPStatus.METHOD_NOT_ALLOWED)


def create_server(
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    directory: str | Path | None = None,
    cache_seconds: int = 0,
    verbose: bool = False,
    quiet: bool = False,
    spa_fallback: bool = False,
) -> FileSureHTTPServer:
    if not 0 <= port <= 65535:
        raise ValueError("Port must be between 0 and 65535.")

    frontend_directory = (
        Path(directory).resolve() if directory is not None else detect_frontend_directory()
    )
    if not frontend_directory.is_dir():
        raise FileNotFoundError(f"Frontend directory not found: {frontend_directory}")
    if not (frontend_directory / "index.html").is_file():
        raise FileNotFoundError(f"index.html not found inside: {frontend_directory}")

    handler = partial(
        FileSureRequestHandler,
        directory=frontend_directory,
        cache_seconds=cache_seconds,
        verbose=verbose,
        quiet=quiet,
        spa_fallback=spa_fallback,
    )
    return FileSureHTTPServer((host, port), handler)


def run_server(
    host: str = DEFAULT_HOST,
    port: int = DEFAULT_PORT,
    directory: str | Path | None = None,
    cache_seconds: int = 0,
    verbose: bool = False,
    quiet: bool = False,
    open_browser: bool = False,
    spa_fallback: bool = False,
) -> None:
    frontend_directory = (
        Path(directory).resolve() if directory is not None else detect_frontend_directory()
    )
    try:
        server = create_server(
            host=host,
            port=port,
            directory=frontend_directory,
            cache_seconds=cache_seconds,
            verbose=verbose,
            quiet=quiet,
            spa_fallback=spa_fallback,
        )
    except (FileNotFoundError, ValueError) as error:
        print(f"\n[FileSure Error] {error}\n", file=sys.stderr)
        print("Place index.html beside this script, or specify --dir.", file=sys.stderr)
        sys.exit(1)
    except OSError as error:
        print(f"\n[FileSure Error] Could not start server on {host}:{port}\n{error}\n", file=sys.stderr)
        sys.exit(1)

    bound_host, bound_port = server.server_address[:2]
    display_host = "127.0.0.1" if bound_host in ("0.0.0.0", "::", "") else bound_host
    url = f"http://{display_host}:{bound_port}"

    if not quiet:
        print("\n" + "=" * 65)
        print("       FILESURE COMPANY SEARCH - FRONTEND SERVER")
        print("=" * 65)
        print("\n[OK] Frontend server started successfully\n")
        print(f"Application : {url}")
        print(f"Health Check: {url}/healthz")
        print(f"Serving From: {frontend_directory}")
        print(f"Cache Mode  : {'Development' if cache_seconds <= 0 else f'Production ({cache_seconds}s)'}")
        print(f"SPA Routing : {'Enabled' if spa_fallback else 'Disabled (404.html served with HTTP 404)'}")
        print("\nPress Ctrl+C to stop the server.")
        print("=" * 65 + "\n")

    if open_browser:
        threading.Timer(0.5, webbrowser.open, args=(url,)).start()

    def request_shutdown(_signal_number, _frame) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    if threading.current_thread() is threading.main_thread():
        signal.signal(signal.SIGINT, request_shutdown)
        if hasattr(signal, "SIGTERM"):
            signal.signal(signal.SIGTERM, request_shutdown)

    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        pass
    finally:
        if not quiet:
            print("\nStopping FileSure server...")
        server.server_close()
        if not quiet:
            print("FileSure server stopped cleanly.")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Frontend server for the FileSure Company Search application."
    )
    parser.add_argument("--host", default=DEFAULT_HOST, help=f"Server host (default: {DEFAULT_HOST})")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"Server port (default: {DEFAULT_PORT})")
    parser.add_argument("--dir", type=Path, default=None, help="Frontend directory")
    parser.add_argument("--cache-seconds", type=int, default=0, help="Static asset cache duration")
    parser.add_argument("--verbose", action="store_true", help="Display HTTP request logs")
    parser.add_argument("--quiet", action="store_true", help="Suppress server output")
    parser.add_argument("--open", action="store_true", help="Open application in browser")
    parser.add_argument("--no-spa", action="store_true", help="Disable client-side routing fallback (default)")
    parser.add_argument("--spa", action="store_true", help="Enable client-side routing fallback to index.html")
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = parse_args()
    run_server(
        host=args.host,
        port=args.port,
        directory=args.dir,
        cache_seconds=args.cache_seconds,
        verbose=args.verbose,
        quiet=args.quiet,
        open_browser=args.open,
        spa_fallback=bool(args.spa and not args.no_spa),
    )
