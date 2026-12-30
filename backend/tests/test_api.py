from fastapi.testclient import TestClient

from backend.app import ai, main


def test_video_download_explains_youtube_bot_check() -> None:
    message = main._video_download_failure_message(
        RuntimeError("Sign in to confirm you’re not a bot.")
    )

    assert "automated-traffic check" in message
    assert "cannot bypass" in message
    assert "Upload the audio or video file" in message


def test_health_check() -> None:
    with TestClient(main.app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_transcribe_rejects_unsupported_video_host() -> None:
    with TestClient(main.app) as client:
        response = client.post(
            "/api/transcribe",
            data={"url": "https://example.com/video", "language": "auto"},
        )

    assert response.status_code == 422
    assert "YouTube" in response.json()["detail"]


def test_upload_returns_transcription_engine_result(monkeypatch) -> None:
    def fake_transcription(_path, _language, _progress_callback=None):
        return {
            "transcript": "A real result supplied by the test engine.",
            "language": "en",
            "segments": [{"start": 0.0, "end": 2.0, "text": "A real result supplied by the test engine."}],
        }

    monkeypatch.setattr(main, "transcribe_media", fake_transcription)
    with TestClient(main.app) as client:
        response = client.post(
            "/api/transcribe",
            data={"language": "auto"},
            files={"file": ("sample.mp3", b"test media", "audio/mpeg")},
        )

    assert response.status_code == 200
    assert response.json()["transcript"] == "A real result supplied by the test engine."
    assert response.json()["language"] == "en"
    assert response.json()["segments"][0]["start"] == 0.0


def test_transcription_job_streams_progress_and_real_result(monkeypatch) -> None:
    def fake_transcription(_path, _language, progress_callback=None):
        if progress_callback:
            progress_callback(
                {
                    "stage": "transcribing",
                    "progress": 60,
                    "message": "Transcribing speech…",
                }
            )
        return {
            "transcript": "Speech returned by the configured transcription engine.",
            "language": "en",
            "segments": [],
        }

    monkeypatch.setattr(main, "transcribe_media", fake_transcription)
    with TestClient(main.app) as client:
        started = client.post(
            "/api/transcribe/jobs",
            data={"language": "auto"},
            files={"file": ("sample.mp3", b"test media", "audio/mpeg")},
        )
        assert started.status_code == 202
        job_id = started.json()["job_id"]
        events = client.get(f"/api/transcribe/jobs/{job_id}/events").text

    assert "event: progress" in events
    assert "event: complete" in events
    assert "Speech returned by the configured transcription engine." in events


def test_transcription_job_rejects_unsupported_host() -> None:
    with TestClient(main.app) as client:
        response = client.post(
            "/api/transcribe/jobs",
            data={"url": "https://example.com/video", "language": "auto"},
        )

    assert response.status_code == 422


def test_summary_returns_unavailable_instead_of_fake_result(monkeypatch) -> None:
    async def unavailable(_transcript):
        raise ai.LocalAIServiceError("Local AI is unavailable.")

    monkeypatch.setattr(ai, "summarize", unavailable)
    main.transcriptions["test-id"] = {"transcript": "Saved transcript."}

    try:
        with TestClient(main.app) as client:
            response = client.post(
                "/api/summarize",
                json={"transcription_id": "test-id"},
            )
    finally:
        main.transcriptions.pop("test-id", None)

    assert response.status_code == 503
    assert response.json()["detail"] == "Local AI is unavailable."
