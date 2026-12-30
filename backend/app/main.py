from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import tempfile
import time
import uuid
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import ai
from .transcription import TranscriptionServiceError, transcribe_media

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

logging.basicConfig(level=os.getenv("SOMTIK_LOG_LEVEL", "INFO"))
logger = logging.getLogger("somtik.api")

MAX_UPLOAD_BYTES = int(os.getenv("SOMTIK_MAX_UPLOAD_MB", "500")) * 1024 * 1024
ALLOWED_EXTENSIONS = {".mp3", ".wav", ".mp4", ".m4a", ".webm", ".mpeg", ".mpga"}
VIDEO_DOMAINS = (
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "facebook.com",
    "fb.watch",
    "instagram.com",
)
LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}(?:-[A-Z]{2})?$")

configured_origins = os.getenv(
    "SOMTIK_CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
allowed_origins = [
    origin.strip() for origin in configured_origins.split(",") if origin.strip()
]

app = FastAPI(title="SOMTIK AI API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type"],
)

transcriptions: dict[str, dict[str, Any]] = {}
transcription_jobs: dict[str, dict[str, Any]] = {}


class UpdateTranscriptRequest(BaseModel):
    transcript: str = Field(min_length=1, max_length=2_000_000)


class TranscriptActionRequest(BaseModel):
    transcription_id: str


class TranslateRequest(TranscriptActionRequest):
    target_language: str = Field(min_length=2, max_length=8)


class ChatRequest(TranscriptActionRequest):
    message: str = Field(min_length=1, max_length=10_000)


def _validate_video_url(value: str) -> str:
    try:
        parsed = urlparse(value)
        hostname = (parsed.hostname or "").lower().rstrip(".")
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Enter a valid supported video URL.") from error

    supported = any(
        hostname == domain or hostname.endswith(f".{domain}")
        for domain in VIDEO_DOMAINS
    )
    if (
        parsed.scheme not in {"http", "https"}
        or not supported
        or parsed.username
        or parsed.password
    ):
        raise HTTPException(
            status_code=422,
            detail="Use a public YouTube, TikTok, Facebook, or Instagram video URL.",
        )
    return value


def _video_download_failure_message(error: Exception) -> str:
    message = str(error).casefold().replace("’", "'")
    if "confirm you're not a bot" in message:
        return (
            "YouTube blocked this request with an automated-traffic check. "
            "SOMTIK AI cannot bypass that restriction. Upload the audio or video "
            "file instead, or try a URL that is publicly downloadable."
        )
    return (
        "Could not download audio from that video. Check that it is public and "
        "supported, then review the backend logs."
    )


def _validate_language(language: str) -> None:
    if language != "auto" and not LANGUAGE_PATTERN.fullmatch(language):
        raise HTTPException(status_code=422, detail="Choose a valid language code.")


async def _save_upload(upload: UploadFile, destination: Path) -> int:
    size = 0
    with destination.open("wb") as output:
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"File is larger than the {MAX_UPLOAD_BYTES // (1024 * 1024)} MB upload limit.",
                )
            output.write(chunk)
    if size == 0:
        raise HTTPException(status_code=422, detail="The uploaded file is empty.")
    return size


def _download_video(
    url: str,
    directory: Path,
    progress_callback: Any | None = None,
) -> tuple[Path, str]:
    try:
        from yt_dlp import YoutubeDL
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="yt-dlp is not installed. Install backend/requirements.txt to enable video URL downloads.",
        ) from error

    options = {
        "format": "bestaudio/best",
        "outtmpl": str(directory / "source.%(ext)s"),
        "noplaylist": True,
        "max_filesize": MAX_UPLOAD_BYTES,
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 20,
        "retries": 2,
        "progress_hooks": [
            lambda status: _report_download_progress(status, progress_callback)
        ],
    }
    try:
        with YoutubeDL(options) as downloader:
            metadata = downloader.extract_info(url, download=True)
            media_path = Path(downloader.prepare_filename(metadata))
    except Exception as error:
        logger.exception("Video URL download failed")
        raise HTTPException(
            status_code=502,
            detail=_video_download_failure_message(error),
        ) from error

    if not media_path.is_file():
        raise HTTPException(
            status_code=502,
            detail="The video downloader did not produce an audio file.",
        )
    return media_path, str(metadata.get("title") or url)


def _report_download_progress(status: dict[str, Any], callback: Any | None) -> None:
    if callback is None:
        return
    if status.get("status") == "downloading":
        total = status.get("total_bytes") or status.get("total_bytes_estimate")
        downloaded = status.get("downloaded_bytes", 0)
        percent = 2
        if total:
            percent = min(22, 2 + int(downloaded / total * 20))
        callback(
            {
                "stage": "downloading",
                "progress": percent,
                "message": "Downloading video audio…",
            }
        )
    elif status.get("status") == "finished":
        callback(
            {
                "stage": "downloading",
                "progress": 24,
                "message": "Video audio downloaded.",
            }
        )


def _publish_job_event(job_id: str, event: str, payload: dict[str, Any]) -> None:
    job = transcription_jobs.get(job_id)
    if job is not None:
        job["events"].put_nowait({"event": event, "data": payload})


def _job_progress_callback(job_id: str) -> Any:
    loop = asyncio.get_running_loop()

    def report(payload: dict[str, Any]) -> None:
        loop.call_soon_threadsafe(_publish_job_event, job_id, "progress", payload)

    return report


async def _transcribe_path(
    media_path: Path,
    title: str,
    source: str,
    language: str,
    progress_callback: Any | None = None,
) -> dict[str, Any]:
    try:
        result = await asyncio.to_thread(
            transcribe_media,
            media_path,
            language,
            progress_callback,
        )
    except TranscriptionServiceError:
        raise
    except Exception as error:
        logger.exception("Unexpected transcription failure")
        raise HTTPException(
            status_code=500,
            detail="Transcription failed. Review the backend logs for details.",
        ) from error

    transcription_id = str(uuid.uuid4())
    response = {
        "id": transcription_id,
        "title": title,
        "source": source,
        "transcript": result["transcript"],
        "language": result["language"],
        "segments": result["segments"],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    transcriptions[transcription_id] = response
    return response


async def _run_transcription_job(
    job_id: str,
    temporary_directory: tempfile.TemporaryDirectory[str],
    media_path: Path | None,
    title: str,
    source: str,
    language: str,
    url: str | None,
) -> None:
    progress_callback = _job_progress_callback(job_id)
    job = transcription_jobs[job_id]
    job["status"] = "processing"
    try:
        if url is not None:
            progress_callback(
                {
                    "stage": "downloading",
                    "progress": 1,
                    "message": "Preparing video download…",
                }
            )
            media_path, title = await asyncio.to_thread(
                _download_video,
                url,
                Path(temporary_directory.name),
                progress_callback,
            )
            source = url

        if media_path is None:
            raise HTTPException(status_code=500, detail="No media file was prepared.")

        result = await _transcribe_path(
            media_path,
            title,
            source,
            language,
            progress_callback,
        )
        job["status"] = "completed"
        _publish_job_event(job_id, "complete", result)
    except HTTPException as error:
        job["status"] = "failed"
        _publish_job_event(
            job_id,
            "transcription_error",
            {"message": str(error.detail)},
        )
    except TranscriptionServiceError as error:
        logger.exception("Transcription job failed")
        job["status"] = "failed"
        _publish_job_event(
            job_id,
            "transcription_error",
            {"message": str(error)},
        )
    except Exception:
        logger.exception("Unexpected transcription job failure")
        job["status"] = "failed"
        _publish_job_event(
            job_id,
            "transcription_error",
            {"message": "Transcription failed. Review the backend logs for details."},
        )
    finally:
        temporary_directory.cleanup()
        job.pop("temporary_directory", None)
        job["finished_at"] = time.monotonic()


def _expire_old_jobs() -> None:
    cutoff = time.monotonic() - 3600
    for job_id, job in list(transcription_jobs.items()):
        if job.get("finished_at", cutoff + 1) < cutoff:
            transcription_jobs.pop(job_id, None)


def _get_transcription(transcription_id: str) -> dict[str, Any]:
    transcription = transcriptions.get(transcription_id)
    if transcription is None:
        raise HTTPException(status_code=404, detail="Transcript not found. It may have expired after a backend restart.")
    return transcription


def _ai_error(error: ai.LocalAIServiceError) -> HTTPException:
    return HTTPException(status_code=503, detail=str(error))


@app.get("/api/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "somtik-ai-api"}


@app.post("/api/transcribe")
async def create_transcription(
    file: UploadFile | None = File(default=None),
    url: str | None = Form(default=None),
    language: str = Form(default="auto"),
) -> dict[str, Any]:
    if (file is None) == (url is None):
        raise HTTPException(
            status_code=422,
            detail="Provide exactly one video URL or one audio/video file.",
        )
    _validate_language(language)

    with tempfile.TemporaryDirectory(prefix="somtik-media-") as temporary_directory:
        directory = Path(temporary_directory)
        if url is not None:
            validated_url = _validate_video_url(url.strip())
            media_path, title = await asyncio.to_thread(
                _download_video,
                validated_url,
                directory,
            )
            source = validated_url
        else:
            assert file is not None
            extension = Path(file.filename or "").suffix.lower()
            if extension not in ALLOWED_EXTENSIONS:
                raise HTTPException(
                    status_code=415,
                    detail="Upload an MP3, WAV, MP4, M4A, WEBM, or MPEG audio/video file.",
                )
            title = Path(file.filename or "Uploaded media").name
            media_path = directory / f"upload{extension}"
            await _save_upload(file, media_path)
            source = title

        try:
            return await _transcribe_path(media_path, title, source, language)
        except TranscriptionServiceError as error:
            logger.exception("Transcription could not be completed")
            raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/transcribe/jobs", status_code=202)
async def start_transcription_job(
    file: UploadFile | None = File(default=None),
    url: str | None = Form(default=None),
    language: str = Form(default="auto"),
) -> dict[str, str]:
    if (file is None) == (url is None):
        raise HTTPException(
            status_code=422,
            detail="Provide exactly one video URL or one audio/video file.",
        )
    _validate_language(language)
    _expire_old_jobs()

    temporary_directory = tempfile.TemporaryDirectory(prefix="somtik-media-")
    media_path: Path | None = None
    title = ""
    source = ""
    validated_url = None
    try:
        if url is not None:
            validated_url = _validate_video_url(url.strip())
            title = validated_url
            source = validated_url
        else:
            assert file is not None
            extension = Path(file.filename or "").suffix.lower()
            if extension not in ALLOWED_EXTENSIONS:
                raise HTTPException(
                    status_code=415,
                    detail="Upload an MP3, WAV, MP4, M4A, WEBM, or MPEG audio/video file.",
                )
            title = Path(file.filename or "Uploaded media").name
            source = title
            media_path = Path(temporary_directory.name) / f"upload{extension}"
            await _save_upload(file, media_path)
    except Exception:
        temporary_directory.cleanup()
        raise

    job_id = str(uuid.uuid4())
    transcription_jobs[job_id] = {
        "status": "queued",
        "events": asyncio.Queue(),
        "temporary_directory": temporary_directory,
        "created_at": time.monotonic(),
    }
    asyncio.create_task(
        _run_transcription_job(
            job_id,
            temporary_directory,
            media_path,
            title,
            source,
            language,
            validated_url,
        )
    )
    return {"job_id": job_id, "status": "queued"}


@app.get("/api/transcribe/jobs/{job_id}/events")
async def transcription_job_events(job_id: str) -> StreamingResponse:
    job = transcription_jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Transcription job not found or expired.")

    async def stream_events():
        while True:
            try:
                event = await asyncio.wait_for(job["events"].get(), timeout=15)
            except asyncio.TimeoutError:
                yield ": keep-alive\n\n"
                continue
            payload = json.dumps(event["data"], ensure_ascii=False)
            yield f"event: {event['event']}\ndata: {payload}\n\n"
            if event["event"] in {"complete", "transcription_error"}:
                break

    return StreamingResponse(
        stream_events(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.patch("/api/transcriptions/{transcription_id}")
async def save_transcript(
    transcription_id: str,
    request: UpdateTranscriptRequest,
) -> dict[str, str]:
    transcription = _get_transcription(transcription_id)
    transcription["transcript"] = request.transcript
    return {"status": "saved"}


@app.post("/api/translate")
async def translate_transcript(request: TranslateRequest) -> dict[str, str]:
    transcription = _get_transcription(request.transcription_id)
    try:
        translated_text = await ai.translate(
            transcription["transcript"],
            request.target_language,
        )
    except ai.LocalAIServiceError as error:
        raise _ai_error(error) from error
    transcription["transcript"] = translated_text
    return {"translated_text": translated_text}


@app.post("/api/summarize")
async def summarize_transcript(request: TranscriptActionRequest) -> dict[str, str]:
    transcription = _get_transcription(request.transcription_id)
    try:
        summary = await ai.summarize(transcription["transcript"])
    except ai.LocalAIServiceError as error:
        raise _ai_error(error) from error
    return {"summary": summary}


@app.post("/api/chat")
async def chat_with_transcript(request: ChatRequest) -> dict[str, str]:
    transcription = _get_transcription(request.transcription_id)
    try:
        answer = await ai.ask(transcription["transcript"], request.message)
    except ai.LocalAIServiceError as error:
        raise _ai_error(error) from error
    return {"answer": answer}


@app.get("/api/transcriptions/{transcription_id}/export")
async def export_transcript(transcription_id: str, format: str = "docx") -> StreamingResponse:
    if format != "docx":
        raise HTTPException(status_code=422, detail="Only DOCX export is supported by this endpoint.")
    transcription = _get_transcription(transcription_id)

    try:
        from docx import Document
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="python-docx is not installed. Install backend/requirements.txt to enable DOCX export.",
        ) from error

    document = Document()
    document.add_heading(str(transcription["title"]), level=1)
    document.add_paragraph(f"Detected language: {transcription['language']}")
    document.add_paragraph(str(transcription["transcript"]))
    output = BytesIO()
    document.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": 'attachment; filename="somtik-transcript.docx"'},
    )
