from pathlib import Path
from types import SimpleNamespace

from backend.app import transcription


def test_transcription_uses_fast_decode_settings_and_reports_progress(monkeypatch) -> None:
    captured = {}

    class FakeModel:
        def transcribe(self, _path, **options):
            captured.update(options)
            return iter(
                [
                    SimpleNamespace(start=0.0, end=2.0, text=" Speech from the audio. "),
                ]
            ), SimpleNamespace(language="en", duration=4.0)

    monkeypatch.setattr(transcription, "_get_model", lambda _callback: FakeModel())
    progress = []
    result = transcription.transcribe_media(
        Path("test.wav"),
        "auto",
        progress.append,
    )

    assert result["transcript"] == "Speech from the audio."
    assert result["language"] == "en"
    assert captured["beam_size"] == 1
    assert captured["best_of"] == 1
    assert captured["condition_on_previous_text"] is False
    assert captured["vad_filter"] is True
    assert any(item["stage"] == "transcribing" for item in progress)


def test_cached_model_is_reused(monkeypatch) -> None:
    cached = object()
    monkeypatch.setattr(transcription, "_model", cached)

    assert transcription._get_model() is cached
