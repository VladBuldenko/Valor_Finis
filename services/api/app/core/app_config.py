import os
from typing import Mapping, Optional

from dotenv import load_dotenv
from sqlalchemy.engine import make_url


load_dotenv()


SUPPORTED_AUTH_MODES = {
    "development",
    "supabase",
}

SUPPORTED_RECEIPT_STORAGE_DRIVERS = {
    "local",
    "supabase",
}

SUPPORTED_RECEIPT_OCR_DRIVERS = {
    "tesseract",
    "unconfigured",
}

# Default maximum number of decoded receipt image pixels (width * height)
# allowed before OCR processing.
#
# Rationale: sized to the worst-case *decoded* memory a single request can
# hold on a modest single-instance production container, not to the
# largest image a camera can produce.
#
# - RGB decodes to 3 bytes/pixel, RGBA (e.g. a PNG with transparency) to
#   4 bytes/pixel. At 30,000,000 pixels that is ~90MB (RGB) / ~120MB
#   (RGBA) for the raw decoded bitmap alone.
# - pytesseract.image_to_string() is called with a PIL Image object (not
#   a file path). For an image with an alpha channel, pytesseract's
#   internal prepare()/save() flattens it onto a *new* opaque RGB copy
#   before writing it to a temp file for the tesseract subprocess to
#   read; that second full-resolution RGB buffer (~90MB more at 30MP)
#   stays referenced in our process alongside the original RGBA buffer
#   for the whole subprocess call, since the OCR provider keeps the
#   source PIL Image open until the call returns. Worst case (RGBA
#   input) is therefore ~7 bytes/pixel held concurrently in our own
#   process: ~210MB at 30,000,000 pixels (versus ~420MB at the previous
#   60,000,000-pixel default).
# - Tesseract itself then runs as a *separate* OS subprocess (its own
#   Leptonica image decode plus binarization/layout-analysis/LSTM
#   buffers, which scale with image dimensions) on top of that, adding a
#   further, comparable-order-of-magnitude cost sharing the same
#   container memory ceiling as the FastAPI process.
# - `process_receipt` is a sync route (FastAPI threadpool), so multiple
#   uploads can each independently hold this footprint at the same time.
#   A modest Render MVP instance (roughly 512MB-1GB total RAM) also has
#   to fit the baseline Python/FastAPI/SQLAlchemy process. At the
#   previous 60,000,000-pixel default, a single worst-case (RGBA) request
#   could already approach or exceed a 512MB-1GB instance on its own once
#   the tesseract subprocess is included, and two concurrent such
#   requests could plausibly OOM-kill the whole container for all users
#   -- a needlessly large resource-exhaustion window. 30,000,000 pixels
#   cuts that single-request footprint roughly in half while still
#   comfortably covering real iPhone receipt photos (~12-24MP, i.e.
#   25%-150% headroom); unusually high-resolution 44-48MP ProRAW/HEIF-max
#   captures fall outside this MVP budget and can be handled later via
#   client- or server-side downscaling before OCR.
# - This stays well below Pillow's own decompression-bomb warning
#   threshold (~89,478,485 pixels, `PIL.Image.MAX_IMAGE_PIXELS`), so a
#   compressed-but-small malicious file is still rejected before it can
#   decode into a large in-memory bitmap.
DEFAULT_RECEIPT_OCR_MAX_IMAGE_PIXELS = 30_000_000

# Default Tesseract OCR execution timeout, in seconds.
#
# Rationale: this MVP processes one receipt photo per request (not a
# batch job) on a modest Render instance. Normal OCR of a single receipt
# image typically completes in a few seconds; 20 seconds gives generous
# headroom for slower/cold hardware while still bounding the worst-case
# CPU time a single request can consume, protecting the API worker from
# a pathological or adversarial image tying up processing indefinitely.
DEFAULT_RECEIPT_OCR_TIMEOUT_SECONDS = 20

# Default maximum long edge (in pixels) of the image handed to Tesseract,
# after EXIF orientation normalization and before OCR.
#
# Rationale: production evidence (iPhone 15 Pro Max, 3024x4032, ~12MP)
# showed OCR timing out at 45s on a real receipt photo even though upload,
# Supabase materialization, and Tesseract itself all work correctly - the
# bottleneck is OCR wall-clock time on real-resolution photos, not a bug.
# The receipt also occupies only part of the camera frame (the rest is
# background/hand/desk), so most of those ~12,000,000 decoded pixels carry
# no receipt text at all and only add Tesseract layout-analysis/LSTM cost.
#
# A local benchmark using a generated receipt-photo approximation (see
# task history; not part of this repository) compared Tesseract text
# extraction at the full synthetic resolution (3024x4032, ~12.2MP) against
# downscaled long edges of 2500, 2000, and 1600px:
# - 2500px and 2000px both preserved the extracted receipt fields
#   (merchant, line items, total) at least as reliably as the untouched
#   full-resolution image.
# - 1600px measurably degraded text quality and dropped the total-amount
#   line, which the receipt parser depends on (see receipt_parser_service
#   "SUMME"/"GESAMT"/"MWST" matching) - too aggressive for an MVP default.
# 2000px is chosen as the default: it matched full-resolution OCR
# reliability in that comparison while cutting decoded pixels roughly 4x
# (~12,000,000 -> ~3,000,000 for a 3:4 photo), which is what actually
# drives Tesseract's CPU time on a modest Render instance.
#
# Memory reconciliation with RECEIPT_OCR_MAX_IMAGE_PIXELS above: this
# long-edge downscale happens *after* the existing pre-decode pixel-budget
# check (which still bounds the initial full-resolution decode) and *after*
# EXIF orientation normalization. The full-resolution decoded buffer is
# closed as soon as the smaller working copy is produced (see
# _prepare_receipt_image_for_ocr() in receipt_ocr_service.py), so the
# worst case is a brief overlap of the full-resolution buffer and the
# much smaller resized
# buffer, not a fourth full-resolution copy held for the whole OCR call.
# The ~7 bytes/pixel worst case documented above is unaffected: it already
# describes the pre-resize decode/orient/prepare() chain, and Tesseract
# itself now runs against a smaller image than before, reducing (not
# increasing) its own subprocess memory/CPU footprint.
DEFAULT_RECEIPT_OCR_MAX_LONG_EDGE = 2000


# Returns and validates the configured authentication mode.
# This function exists to fail fast when AUTH_MODE is missing, blank,
# or contains an unsupported or misspelled value. AUTH_MODE has no
# implicit default: an absent or blank value must not silently select
# development authentication (X-User-Id, no signature/existence check),
# since that would fail open if a deployed environment forgot to set it.
# Parameters:
# - None.
# Returns:
# - Validated authentication mode.
# Raises:
# - ValueError when AUTH_MODE is missing, blank, or unsupported.
def get_auth_mode() -> str:
    supported_modes = ", ".join(
        sorted(SUPPORTED_AUTH_MODES),
    )

    raw_auth_mode = os.getenv("AUTH_MODE")

    if raw_auth_mode is None or not raw_auth_mode.strip():
        raise ValueError(
            "AUTH_MODE is required and must not be blank. "
            f"Supported values: {supported_modes}."
        )

    auth_mode = raw_auth_mode.strip().lower()

    if auth_mode not in SUPPORTED_AUTH_MODES:
        raise ValueError(
            "Unsupported AUTH_MODE "
            f"'{auth_mode}'. "
            f"Supported values: {supported_modes}."
        )

    return auth_mode


# Returns and validates the configured receipt storage driver.
# This function exists to fail fast when RECEIPT_STORAGE_DRIVER
# contains an unsupported or misspelled value.
# Parameters:
# - None.
# Returns:
# - Validated receipt storage driver.
# Raises:
# - ValueError when RECEIPT_STORAGE_DRIVER is unsupported.
def get_receipt_storage_driver() -> str:
    storage_driver = os.getenv(
        "RECEIPT_STORAGE_DRIVER",
        "local",
    ).strip().lower()

    if storage_driver not in SUPPORTED_RECEIPT_STORAGE_DRIVERS:
        supported_drivers = ", ".join(
            sorted(SUPPORTED_RECEIPT_STORAGE_DRIVERS),
        )

        raise ValueError(
            "Unsupported RECEIPT_STORAGE_DRIVER "
            f"'{storage_driver}'. "
            f"Supported values: {supported_drivers}."
        )

    return storage_driver


# Returns and validates the configured receipt OCR driver.
# This function exists to fail fast when RECEIPT_OCR_DRIVER
# contains an unsupported or misspelled value.
# Parameters:
# - None.
# Returns:
# - Validated receipt OCR driver.
# Raises:
# - ValueError when RECEIPT_OCR_DRIVER is unsupported.
def get_receipt_ocr_driver() -> str:
    ocr_driver = os.getenv(
        "RECEIPT_OCR_DRIVER",
        "tesseract",
    ).strip().lower()

    if ocr_driver not in SUPPORTED_RECEIPT_OCR_DRIVERS:
        supported_drivers = ", ".join(
            sorted(SUPPORTED_RECEIPT_OCR_DRIVERS),
        )

        raise ValueError(
            "Unsupported RECEIPT_OCR_DRIVER "
            f"'{ocr_driver}'. "
            f"Supported values: {supported_drivers}."
        )

    return ocr_driver


# Returns and validates the configured maximum decoded receipt image
# pixel count allowed before OCR processing.
# This function exists to bound OCR memory usage for decoded images
# independently of the uploaded file's compressed byte size, since a
# small compressed file can still decode into a very large bitmap
# ("decompression bomb").
# Parameters:
# - None.
# Returns:
# - Validated maximum number of decoded image pixels.
# Raises:
# - ValueError when RECEIPT_OCR_MAX_IMAGE_PIXELS is not a positive integer.
def get_receipt_ocr_max_image_pixels() -> int:
    raw_value = os.getenv(
        "RECEIPT_OCR_MAX_IMAGE_PIXELS",
        str(DEFAULT_RECEIPT_OCR_MAX_IMAGE_PIXELS),
    ).strip()

    try:
        max_image_pixels = int(raw_value)
    except ValueError:
        max_image_pixels = None

    if max_image_pixels is None or max_image_pixels <= 0:
        raise ValueError(
            "Invalid RECEIPT_OCR_MAX_IMAGE_PIXELS "
            f"'{raw_value}'. Must be a positive integer."
        )

    return max_image_pixels


# Returns and validates the configured Tesseract OCR execution timeout.
# This function exists to bound worst-case OCR CPU/wall-clock time per
# receipt so a single pathological or adversarial image cannot tie up
# an application worker indefinitely.
# Parameters:
# - None.
# Returns:
# - Validated Tesseract OCR timeout in seconds.
# Raises:
# - ValueError when RECEIPT_OCR_TIMEOUT_SECONDS is not a positive integer.
def get_receipt_ocr_timeout_seconds() -> int:
    raw_value = os.getenv(
        "RECEIPT_OCR_TIMEOUT_SECONDS",
        str(DEFAULT_RECEIPT_OCR_TIMEOUT_SECONDS),
    ).strip()

    try:
        timeout_seconds = int(raw_value)
    except ValueError:
        timeout_seconds = None

    if timeout_seconds is None or timeout_seconds <= 0:
        raise ValueError(
            "Invalid RECEIPT_OCR_TIMEOUT_SECONDS "
            f"'{raw_value}'. Must be a positive integer."
        )

    return timeout_seconds


# Returns and validates the configured maximum long edge (in pixels) used
# to downscale a receipt image before OCR.
# This function exists to bound OCR processing time/CPU cost for
# real-resolution camera photos independently of the pre-decode pixel
# budget, which protects against decompression-bomb-style files but does
# not by itself keep normal, legitimately large iPhone photos fast to
# process.
# Parameters:
# - None.
# Returns:
# - Validated maximum long edge in pixels.
# Raises:
# - ValueError when RECEIPT_OCR_MAX_LONG_EDGE is not a positive integer.
def get_receipt_ocr_max_long_edge() -> int:
    raw_value = os.getenv(
        "RECEIPT_OCR_MAX_LONG_EDGE",
        str(DEFAULT_RECEIPT_OCR_MAX_LONG_EDGE),
    ).strip()

    try:
        max_long_edge = int(raw_value)
    except ValueError:
        max_long_edge = None

    if max_long_edge is None or max_long_edge <= 0:
        raise ValueError(
            "Invalid RECEIPT_OCR_MAX_LONG_EDGE "
            f"'{raw_value}'. Must be a positive integer."
        )

    return max_long_edge


# Validates authentication-related application configuration.
# This function exists to fail fast during application startup
# when Supabase authentication is enabled but required settings
# are missing.
# Parameters:
# - auth_mode: configured authentication mode.
# - supabase_url: configured Supabase project URL.
# - supabase_publishable_key: configured Supabase publishable key.
# Returns:
# - None.
# Raises:
# - ValueError when required Supabase authentication
#   configuration is missing.
def validate_auth_configuration(
    auth_mode: str,
    supabase_url: Optional[str],
    supabase_publishable_key: Optional[str],
) -> None:
    if auth_mode != "supabase":
        return

    missing_settings = []

    if not supabase_url:
        missing_settings.append(
            "SUPABASE_URL",
        )

    if not supabase_publishable_key:
        missing_settings.append(
            "SUPABASE_PUBLISHABLE_KEY",
        )

    if missing_settings:
        missing_settings_text = ", ".join(
            missing_settings,
        )

        raise ValueError(
            "Missing required Supabase configuration: "
            f"{missing_settings_text}."
        )


# Validates receipt storage configuration.
# This function exists to fail fast during application startup
# when Supabase receipt storage is enabled but required settings
# are missing.
# Parameters:
# - storage_driver: configured receipt storage driver.
# - supabase_url: configured Supabase project URL.
# - supabase_secret_key: configured Supabase backend secret key.
# - receipt_storage_bucket: configured Supabase Storage bucket.
# Returns:
# - None.
# Raises:
# - ValueError when required Supabase Storage configuration
#   is missing.
def validate_receipt_storage_configuration(
    storage_driver: str,
    supabase_url: Optional[str],
    supabase_secret_key: Optional[str],
    receipt_storage_bucket: str,
) -> None:
    if storage_driver != "supabase":
        return

    missing_settings = []

    if not supabase_url:
        missing_settings.append(
            "SUPABASE_URL",
        )

    if not supabase_secret_key:
        missing_settings.append(
            "SUPABASE_SECRET_KEY",
        )

    if not receipt_storage_bucket:
        missing_settings.append(
            "RECEIPT_STORAGE_BUCKET",
        )

    if missing_settings:
        missing_settings_text = ", ".join(
            missing_settings,
        )

        raise ValueError(
            "Missing required Supabase receipt storage configuration: "
            f"{missing_settings_text}."
        )


# Refuses to start a staging API that is configured with anything but its own staging resources.
# This function exists because the operator tools' identity guard does not cover the running
# API: a production value pasted into the staging service's settings would otherwise connect silently.
# It is inert unless STAGING_PROJECT_REF is set, which only a staging deployment sets.
# Parameters:
# - staging_project_ref: reference of the staging Supabase project, or None outside staging.
# - auth_mode: configured authentication mode.
# - supabase_url: configured Supabase project URL.
# - database_url: configured database URL.
# - environ: process environment, checked for libpq variables that redirect a connection.
# Returns:
# - None.
# Raises:
# - ValueError with a fixed message (never a URL, host or credential).
def validate_staging_isolation(
    staging_project_ref: Optional[str],
    auth_mode: str,
    supabase_url: Optional[str],
    database_url: str,
    environ: Mapping[str, str],
) -> None:
    if not staging_project_ref:
        return

    def refuse(reason: str) -> None:
        raise ValueError(f"Staging isolation check failed: {reason}.")

    if auth_mode != "supabase":
        refuse("AUTH_MODE must be supabase")

    if (supabase_url or "").rstrip("/") != f"https://{staging_project_ref}.supabase.co":
        refuse("SUPABASE_URL is not the staging project named by STAGING_PROJECT_REF")

    if any(environ.get(name) for name in ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE")):
        refuse("libpq variables that redirect the database connection must be unset")

    try:
        url = make_url(database_url)
    except Exception:
        url = None

    if url is None or not url.host:
        refuse("DATABASE_URL is not a database URL with a host")

    if set(url.query) - {"sslmode", "sslrootcert", "connect_timeout", "application_name"}:
        refuse("DATABASE_URL has parameters that can redirect the connection")

    if not (url.database or "").endswith("_staging"):
        refuse("the database name must end with _staging")

    # A Supabase database is identified by its project: in the host (direct) or in the user name (pooler).
    host = url.host.lower().rstrip(".")

    if host.endswith((".supabase.co", ".supabase.com")):
        if host != f"db.{staging_project_ref}.supabase.co" and not (url.username or "").endswith(f".{staging_project_ref}"):
            refuse("the database belongs to a different Supabase project")


class AppSettings:
    """
    Application settings.

    This class stores and validates environment-based
    application configuration.

    Fields:
    - database_url: PostgreSQL database connection string.
    - auth_mode: authentication mode used by the API.
    - supabase_url: Supabase project URL.
    - supabase_publishable_key: Supabase publishable key used for Auth.
    - supabase_secret_key: Supabase secret key used by trusted backend services.
    - receipt_storage_driver: Storage backend used for receipt files.
    - receipt_storage_bucket: Supabase Storage bucket used for receipts.
    - receipt_upload_dir: Local directory used for receipt file uploads.
    - receipt_max_file_size_mb: Maximum receipt file size in megabytes.
    - rule_event_background_dispatch: Whether Income writes schedule a
      best-effort, post-response drain of the user's due financial events.
    - receipt_ocr_driver: OCR provider used to extract text from receipts.
    - receipt_ocr_max_image_pixels: maximum decoded receipt image pixel
      count (width * height) allowed before OCR processing.
    - receipt_ocr_timeout_seconds: maximum Tesseract OCR execution time,
      in seconds, allowed per receipt.
    - receipt_ocr_max_long_edge: maximum long edge (in pixels) of the
      image passed to Tesseract; larger images are downscaled (never
      upscaled) before OCR.
    """

    def __init__(self) -> None:
        self.database_url = os.getenv(
            "DATABASE_URL",
            "postgresql://postgres:postgres@localhost:5432/valor",
        )

        self.auth_mode = get_auth_mode()

        self.supabase_url = (
            os.getenv("SUPABASE_URL") or None
        )

        self.supabase_publishable_key = (
            os.getenv("SUPABASE_PUBLISHABLE_KEY")
            or os.getenv("SUPABASE_ANON_KEY")
            or None
        )

        self.supabase_secret_key = (
            os.getenv("SUPABASE_SECRET_KEY")
            or None
        )

        self.receipt_storage_driver = (
            get_receipt_storage_driver()
        )

        self.receipt_storage_bucket = os.getenv(
            "RECEIPT_STORAGE_BUCKET",
            "receipts",
        ).strip()

        self.receipt_upload_dir = os.getenv(
            "RECEIPT_UPLOAD_DIR",
            "uploads/receipts",
        )

        self.receipt_max_file_size_mb = int(
            os.getenv(
                "RECEIPT_MAX_FILE_SIZE_MB",
                "10",
            )
        )

        # Best-effort draining of the caller's due income events after an
        # Income response (VF-020E7). Failure never affects the response and
        # the durable outbox still holds every event. It is NOT the unattended
        # dispatcher guarantee (VF-020E10).
        self.rule_event_background_dispatch = os.getenv(
            "RULE_EVENT_BACKGROUND_DISPATCH",
            "true",
        ).strip().lower() in ("1", "true", "yes", "on")

        self.receipt_ocr_driver = (
            get_receipt_ocr_driver()
        )

        self.receipt_ocr_max_image_pixels = (
            get_receipt_ocr_max_image_pixels()
        )

        self.receipt_ocr_timeout_seconds = (
            get_receipt_ocr_timeout_seconds()
        )

        self.receipt_ocr_max_long_edge = (
            get_receipt_ocr_max_long_edge()
        )

        validate_auth_configuration(
            auth_mode=self.auth_mode,
            supabase_url=self.supabase_url,
            supabase_publishable_key=self.supabase_publishable_key,
        )

        validate_receipt_storage_configuration(
            storage_driver=self.receipt_storage_driver,
            supabase_url=self.supabase_url,
            supabase_secret_key=self.supabase_secret_key,
            receipt_storage_bucket=self.receipt_storage_bucket,
        )

        validate_staging_isolation(
            staging_project_ref=(os.getenv("STAGING_PROJECT_REF") or "").strip() or None,
            auth_mode=self.auth_mode,
            supabase_url=self.supabase_url,
            database_url=self.database_url,
            environ=os.environ,
        )

    @property
    def receipt_max_file_size_bytes(self) -> int:
        """
        Returns the maximum allowed receipt file size in bytes.

        What:
            Converts the configured megabyte limit into bytes.

        Why:
            Keeps file size conversion outside the receipt storage service.
        """

        return self.receipt_max_file_size_mb * 1024 * 1024


settings = AppSettings()