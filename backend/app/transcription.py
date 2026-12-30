from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Any


class TranscriptionServiceError(Exception):
    """Raised when the local speech-to-text engine cannot process media."""


_model: Any | None = None
_model_lock = threading.Lock()
_transcription_lock = threading.Lock()


def _report_progress(
    callback: Any | None,
    stage: str,
    progress: int | None,
    message: str,
) -> None:
    if callback is not None:
        callback({"stage": stage, "progress": progress, "message": message})


def _get_model(progress_callback: Any | None = None) -> Any:
    global _model

    if _model is not None:
        _report_progress(progress_callback, "model_ready", 25, "Speech model ready.")
        return _model

    _report_progress(progress_callback, "loading_model", 8, "Loading speech model…")
    with _model_lock:
        if _model is not None:
            return _model

        try:
            from faster_whisper import WhisperModel
        except ImportError as error:
            raise TranscriptionServiceError(
                "faster-whisper is not installed. Install backend/requirements.txt."
            ) from error

        model_name = os.getenv("SOMTIK_WHISPER_MODEL", "tiny")
        device = os.getenv("SOMTIK_WHISPER_DEVICE", "cpu")
        compute_type = os.getenv("SOMTIK_WHISPER_COMPUTE_TYPE", "int8")
        cpu_threads = max(1, int(os.getenv("SOMTIK_WHISPER_CPU_THREADS", "4")))

        try:
            _model = WhisperModel(
                model_name,
                device=device,
                compute_type=compute_type,
                cpu_threads=cpu_threads,
                num_workers=1,
                download_root=os.getenv("SOMTIK_WHISPER_MODEL_DIR") or None,
            )
        except Exception as error:
            raise TranscriptionServiceError(
                "Could not load the Whisper model. Check the model name, available disk space, and network access for its first download."
            ) from error

    _report_progress(progress_callback, "model_ready", 25, "Speech model ready.")
    return _model


def transcribe_media(
    path: Path,
    language: str,
    progress_callback: Any | None = None,
) -> dict[str, Any]:
    model = _get_model(progress_callback)
    requested_language = None if language == "auto" else language.split("-")[0]

    try:
        _report_progress(progress_callback, "decoding", 30, "Reading audio track…")
        segments, info = model.transcribe(
            str(path),
            language=requested_language,
            beam_size=1,
            best_of=1,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        transcript_segments: list[dict[str, Any]] = []
        duration = float(getattr(info, "duration", 0) or 0)
        _report_progress(progress_callback, "transcribing", 35, "Transcribing speech…")
        with _transcription_lock:
            for segment in segments:
                text = segment.text.strip()
                if not text:
                    continue
                transcript_segments.append(
                    {
                        "start": float(segment.start),
                        "end": float(segment.end),
                        "text": text,
                    }
                )
                percent = 35
                if duration > 0:
                    percent = min(94, 35 + int(float(segment.end) / duration * 59))
                _report_progress(
                    progress_callback,
                    "transcribing",
                    percent,
                    "Transcribing speech…",
                )
    except Exception as error:
        raise TranscriptionServiceError(
            "Whisper could not decode or transcribe this media file."
        ) from error

    transcript = " ".join(segment["text"] for segment in transcript_segments).strip()
    if not transcript:
        raise TranscriptionServiceError(
            "No speech was detected in this media. No transcript was created."
        )

    return {
        "transcript": transcript,
        "language": info.language,
        "segments": transcript_segments,
    }
