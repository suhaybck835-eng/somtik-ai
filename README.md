# SOMTIK AI

SOMTIK AI is a React/Vite frontend with a separate FastAPI backend. The backend uses local `faster-whisper` speech recognition and optional local Ollama text generation. It does not return sample transcripts or pretend unavailable AI features succeeded.

## Start the backend on Windows

The installed Python runtime for this workspace is Python 3.14.6. From PowerShell:

```powershell
Set-Location C:\Users\hp\Desktop\somtik-ai
if (-not (Test-Path backend\.venv\Scripts\python.exe)) { py -3.14 -m venv backend\.venv }
& ".\backend\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\backend\.venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
& ".\backend\.venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend --reload --host 127.0.0.1 --port 8000
```

The default Whisper `tiny` model is chosen for faster local transcription. It downloads on the first transcription request; allow that first request to finish and ensure it has internet access. The model is loaded once per backend process and reused. Set `SOMTIK_WHISPER_MODEL` in `backend\.env` to `base`, `small`, or another Faster-Whisper model when accuracy is more important than speed; set `SOMTIK_WHISPER_CPU_THREADS` to tune CPU usage.

Check the health endpoint in a second PowerShell window:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/health
```

## Start the frontend

The local Vite API URL is set in the ignored `.env.local` file and documented in `.env.example`. In another PowerShell window:

```powershell
Set-Location C:\Users\hp\Desktop\somtik-ai
npm run dev
```

Vite reads `.env.local` on startup, so restart the dev server if the URL was just changed. The workspace shows the local API health status; transcription actions also show clear errors if the backend is offline.

## Optional local translation, summaries and transcript chat

Install and start [Ollama](https://ollama.com/), then download the configured open model:

```powershell
ollama pull qwen2.5:3b
```

Ollama should be available at `http://127.0.0.1:11434`; if it is not already running as a service, start it with `ollama serve`. Model name and local address can be changed in `backend\.env`. Translation, summaries and chat return an explicit `503` until Ollama and its model are available. No provider API key is required.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Backend health |
| `POST` | `/api/transcribe` | Multipart form with exactly one `file` or `url`; optional `language` (`auto` by default) |
| `POST` | `/api/transcribe/jobs` | Start a background transcription job and receive a `job_id` |
| `GET` | `/api/transcribe/jobs/{job_id}/events` | Server-sent progress events and the completed real transcript |
| `PATCH` | `/api/transcriptions/{id}` | Save edited transcript text |
| `POST` | `/api/translate` | Translate a saved transcript using local Ollama |
| `POST` | `/api/summarize` | Summarize a saved transcript using local Ollama |
| `POST` | `/api/chat` | Ask a question about a saved transcript using local Ollama |
| `GET` | `/api/transcriptions/{id}/export?format=docx` | Export a saved transcript as DOCX |

`/api/transcribe` accepts MP3, WAV, MP4, M4A, WEBM and MPEG media uploads, or a public video URL from YouTube, TikTok, Facebook or Instagram. URL downloads use `yt-dlp`; platform restrictions and access limitations still apply. Only submit media you have permission to process.

Some YouTube requests are blocked by YouTube's automated-traffic check when made from cloud hosting. SOMTIK AI does not bypass that check; upload the audio/video file or use a URL that is publicly downloadable instead.

Transcription uses the local Whisper model with greedy decoding (`beam_size=1`), one best candidate, CPU int8 by default, VAD and direct audio decoding from the selected audio track. Automatic language detection and timestamped segments come from the transcription result. Job events report model loading, download, decoding and segment-based progress; model loading and downloads may not produce a smooth percentage. The current speech model does not identify speakers, so speaker labels are only shown if a future diarization service returns them.

Transcripts are currently held in backend process memory, not a database; restarting the backend clears them. The backend binds to loopback by default and is a local-development integration, not production-ready authentication, multi-user isolation, persistence, or hardened public upload infrastructure. Keep any future provider credentials in `backend\.env` (ignored by Git), never in Vite `VITE_*` variables or frontend code.

## Deploy frontend and API to Render

The root `render.yaml` defines the static frontend and FastAPI service, including the frontend API URL, backend health check, and CORS origin. To deploy, push this repository to GitHub, sign in to [Render](https://render.com/), choose **New → Blueprint**, and select the repository. Review the services and deploy them. The expected URLs are `https://somtik-ai.onrender.com` and `https://somtik-ai-api.onrender.com`; verify the API at `/api/health` after both services finish deploying.

The Blueprint uses Render's free web-service plan for the API. Free services can sleep when idle and have limited CPU and memory, so the first request can be slow while the service starts and downloads the Whisper model. Filesystem and in-memory transcript data are temporary. This setup is for evaluation, not production or private user data. Translation, summaries, and chat require a reachable Ollama instance or a separately configured text-generation provider; they return an error rather than fabricated results when unavailable.

## Project checks

```powershell
npm run build
npm run lint
```

Run the backend API tests from the repository root:

```powershell
& ".\backend\.venv\Scripts\python.exe" -m pip install -r backend\requirements-dev.txt
& ".\backend\.venv\Scripts\python.exe" -m pytest backend\tests
```
