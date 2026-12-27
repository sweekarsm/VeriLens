"""Security & privacy guardrails: magic-byte MIME validation, size limits, SSRF, and retention TTL."""

from __future__ import annotations

import ipaddress
import shutil
import socket
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import httpx

from app.config import VeriLensSettings


@dataclass(slots=True)
class DetectedMediaType:
    media_type: str  # image | video
    mime_type: str
    extension: str


class MediaValidationError(ValueError):
    """Raised when uploaded or downloaded media violates magic-byte, size, or SSRF guardrails."""


def validate_magic_bytes(header: bytes) -> DetectedMediaType:
    """Inspect binary file signature (never trust filename extensions)."""
    if len(header) < 12:
        raise MediaValidationError("File too small or unreadable to determine magic-byte signature.")

    if header[:3] == b"\xff\xd8\xff":
        return DetectedMediaType("image", "image/jpeg", ".jpg")
    if header[:8] == b"\x89PNG\r\n\x1a\n":
        return DetectedMediaType("image", "image/png", ".png")
    if header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return DetectedMediaType("image", "image/webp", ".webp")
    if header[:6] in (b"GIF87a", b"GIF89a"):
        return DetectedMediaType("image", "image/gif", ".gif")
    if header[:4] == b"RIFF" and header[8:12] == b"AVI ":
        return DetectedMediaType("video", "video/x-msvideo", ".avi")
    if header[:4] == b"\x1a\x45\xdf\xa3":
        return DetectedMediaType("video", "video/webm", ".webm")
    if header[4:8] == b"ftyp":
        brand = header[8:12]
        ext = ".mov" if brand == b"qt  " else ".mp4"
        mime = "video/quicktime" if ext == ".mov" else "video/mp4"
        return DetectedMediaType("video", mime, ext)

    raise MediaValidationError("Unsupported or unrecognized file magic bytes (expected JPEG, PNG, WEBP, GIF, MP4, MOV, WEBM, or AVI).")


def enforce_size_limit(size_bytes: int, media_type: str, settings: VeriLensSettings) -> None:
    limit = settings.max_video_bytes if media_type == "video" else settings.max_image_bytes
    if size_bytes <= 0:
        raise MediaValidationError("Uploaded file is empty.")
    if size_bytes > limit:
        limit_mb = limit // (1024 * 1024)
        raise MediaValidationError(f"{media_type.capitalize()} exceeds maximum allowed size of {limit_mb}MB.")


def is_private_or_restricted_ip(ip_str: str) -> bool:
    """Return True if IP address belongs to loopback, private, link-local, or reserved space."""
    addr = ipaddress.ip_address(ip_str)
    return bool(
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_public_url(url: str) -> str:
    """Validate URL scheme and block private/internal IP targets (SSRF prevention)."""
    parsed = urlparse(url.strip())
    if parsed.scheme not in {"http", "https"}:
        raise MediaValidationError("Only http:// and https:// URLs are permitted.")
    hostname = parsed.hostname
    if not hostname:
        raise MediaValidationError("URL missing valid hostname.")

    lower_host = hostname.lower()
    if lower_host in {"localhost", "localhost.localdomain"} or lower_host.endswith(".local"):
        raise MediaValidationError("Blocked SSRF target: localhost or local domain is prohibited.")

    # Direct IP literal check
    try:
        if is_private_or_restricted_ip(hostname):
            raise MediaValidationError(f"Blocked SSRF target IP: {hostname}")
        return url.strip()
    except ValueError:
        pass

    # DNS resolution check
    try:
        addr_infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise MediaValidationError(f"Unable to resolve URL hostname {hostname!r}: {exc}") from exc

    for info in addr_infos:
        resolved_ip = info[4][0]
        if is_private_or_restricted_ip(resolved_ip):
            raise MediaValidationError(f"Blocked SSRF target: {hostname} resolves to private IP {resolved_ip}.")

    return url.strip()


async def download_validated_url(url: str, settings: VeriLensSettings) -> tuple[bytes, DetectedMediaType, str]:
    """Download media from a validated public URL with size cap and magic-byte verification."""
    safe_url = validate_public_url(url)
    max_cap = settings.max_video_bytes
    chunks: list[bytes] = []
    total = 0

    async with httpx.AsyncClient(follow_redirects=False, timeout=15.0) as client:
        resp = await client.get(safe_url)
        if resp.is_redirect and resp.headers.get("location"):
            redirect_url = resp.headers["location"]
            validate_public_url(redirect_url)
            resp = await client.get(redirect_url)
        resp.raise_for_status()
        async for chunk in resp.aiter_bytes(chunk_size=65536):
            total += len(chunk)
            if total > max_cap:
                raise MediaValidationError("Remote media exceeds maximum 250MB download limit.")
            chunks.append(chunk)

    raw = b"".join(chunks)
    detected = validate_magic_bytes(raw[:64])
    enforce_size_limit(len(raw), detected.media_type, settings)
    filename = Path(urlparse(safe_url).path).name or f"remote_media{detected.extension}"
    if not filename.lower().endswith(detected.extension):
        filename = f"{Path(filename).stem}{detected.extension}"
    return raw, detected, filename


def purge_job_media(job_id: str, settings: VeriLensSettings) -> None:
    """Remove raw uploads and generated artifacts for a job (used by TTL purge and Ephemeral Mode)."""
    upload_dir = settings.uploads_dir / job_id
    art_dir = settings.artifacts_dir / job_id
    if upload_dir.exists():
        shutil.rmtree(upload_dir, ignore_errors=True)
    if art_dir.exists():
        shutil.rmtree(art_dir, ignore_errors=True)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
