const configuredApiUrl = import.meta.env.VITE_API_BASE_URL?.trim()
const API_BASE_URL = configuredApiUrl
  ? `${/^https?:\/\//i.test(configuredApiUrl) ? '' : 'https://'}${configuredApiUrl.replace(/\/+$/, '')}`
  : ''

async function fetchApi(path, options) {
  try {
    return await fetch(`${API_BASE_URL}${path}`, options)
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        `Could not connect to the SOMTIK AI API at ${API_BASE_URL}. Make sure the FastAPI backend is running.`,
        { cause: error },
      )
    }
    throw error
  }
}

async function request(path, { method = 'GET', body, isForm = false } = {}) {
  if (!API_BASE_URL) {
    throw new Error(
      'AI processing is not connected yet. Set VITE_API_BASE_URL to your transcription API.',
    )
  }

  const response = await fetchApi(path, {
    method,
    body,
    headers:
      body && !isForm
        ? { 'Content-Type': 'application/json' }
        : undefined,
  })

  if (!response.ok) {
    let message = `The transcription service returned an error (${response.status}).`
    try {
      const error = await response.json()
      if (typeof error.message === 'string') message = error.message
      if (typeof error.error === 'string') message = error.error
      if (typeof error.detail === 'string') message = error.detail
    } catch {
      message = `The transcription service returned an error (${response.status}).`
    }
    throw new Error(message)
  }

  if (response.status === 204) return null

  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    throw new Error('The transcription service returned an unexpected response.')
  }

  return response.json()
}

export function checkHealth() {
  return request('/api/health')
}

async function createTranscriptionJob(body, onProgress) {
  if (typeof EventSource === 'undefined') {
    throw new Error('Live transcription updates are not supported by this browser.')
  }
  const { job_id: jobId } = await request('/api/transcribe/jobs', {
    method: 'POST',
    body,
    isForm: true,
  })
  if (typeof jobId !== 'string' || !jobId) {
    throw new Error('The transcription API did not return a job ID.')
  }

  return new Promise((resolve, reject) => {
    const events = new EventSource(
      `${API_BASE_URL}/api/transcribe/jobs/${encodeURIComponent(jobId)}/events`,
    )
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      events.close()
      callback(value)
    }

    events.addEventListener('progress', (event) => {
      try {
        onProgress?.(JSON.parse(event.data))
      } catch {
        finish(reject, new Error('The transcription service sent invalid progress data.'))
      }
    })
    events.addEventListener('complete', (event) => {
      try {
        finish(resolve, JSON.parse(event.data))
      } catch {
        finish(reject, new Error('The transcription service sent an invalid transcript.'))
      }
    })
    events.addEventListener('transcription_error', (event) => {
      try {
        const error = JSON.parse(event.data)
        finish(reject, new Error(error.message || 'Transcription failed.'))
      } catch {
        finish(reject, new Error('Transcription failed. The service returned an invalid error.'))
      }
    })
    events.onerror = () => {
      finish(
        reject,
        new Error('The live transcription connection was interrupted. Check the backend and try again.'),
      )
    }
  })
}

export function createUrlTranscript({ url, language, onProgress }) {
  const body = new FormData()
  body.append('url', url)
  body.append('language', language)
  return createTranscriptionJob(body, onProgress)
}

export function createFileTranscript({ file, language, onProgress }) {
  const body = new FormData()
  body.append('file', file)
  body.append('language', language)
  onProgress?.({ stage: 'uploading', progress: null, message: 'Uploading media…' })
  return createTranscriptionJob(body, onProgress)
}

export function updateTranscript(id, transcript) {
  return request(`/api/transcriptions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ transcript }),
  })
}

export function translateTranscript(id, targetLanguage) {
  return request('/api/translate', {
    method: 'POST',
    body: JSON.stringify({ transcription_id: id, target_language: targetLanguage }),
  })
}

export function summarizeTranscript(id) {
  return request('/api/summarize', {
    method: 'POST',
    body: JSON.stringify({ transcription_id: id }),
  })
}

export function chatWithTranscript(id, message) {
  return request('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ transcription_id: id, message }),
  })
}

export async function exportTranscript(id, format) {
  if (!API_BASE_URL) {
    throw new Error(
      'Document export is not connected yet. Set VITE_API_BASE_URL to your transcription API.',
    )
  }

  const response = await fetchApi(
    `/api/transcriptions/${encodeURIComponent(id)}/export?format=${encodeURIComponent(format)}`,
  )

  if (!response.ok) {
    throw new Error(`Document export failed (${response.status}).`)
  }

  return response.blob()
}
