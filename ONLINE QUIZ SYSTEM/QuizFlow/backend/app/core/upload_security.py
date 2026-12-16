"""Safe educational document upload processing."""
import os
import tempfile
import zipfile
from pathlib import Path
from fastapi import HTTPException, UploadFile
from app.core.request_guard import MAX_UPLOAD_BYTES

OFFICE_SUFFIXES = {'.docx', '.dotx', '.pptx', '.ppsx', '.xlsx', '.xlsm'}

async def save_bounded_upload(file: UploadFile, suffix: str) -> str:
    """Stream bounded bytes to a private temporary file. Caller must unlink."""
    path = None
    total = 0
    try:
        with tempfile.NamedTemporaryFile(prefix='qf_upload_', suffix=suffix, delete=False) as tmp:
            path = tmp.name
            while True:
                part = await file.read(64 * 1024)
                if not part:
                    break
                total += len(part)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail='Upload exceeds 8 MiB limit.')
                tmp.write(part)
        if suffix.lower() in OFFICE_SUFFIXES:
            check_office_archive(path)
        return path
    except Exception:
        if path and os.path.exists(path):
            os.unlink(path)
        raise
    finally:
        await file.close()

def check_office_archive(path):
    try:
        with zipfile.ZipFile(path) as archive:
            entries = archive.infolist()
            if len(entries) > 2000:
                raise ValueError('Too many archive components')
            total = 0
            for item in entries:
                total += item.file_size
                if total > 50 * 1024 * 1024:
                    raise ValueError('Uncompressed archive exceeds safety limit')
                if item.file_size > 2 * 1024 * 1024 and item.file_size > max(1, item.compress_size) * 500:
                    raise ValueError('Archive expansion ratio exceeds safety limit')
                if item.filename.startswith('/') or '..' in Path(item.filename).parts:
                    raise ValueError('Unsafe archive entry name')
    except (zipfile.BadZipFile, ValueError) as exc:
        raise HTTPException(status_code=422, detail='Invalid or unsafe office document.') from exc
