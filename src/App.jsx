import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowRight,
  AudioLines,
  Camera,
  Check,
  ChevronDown,
  CirclePlay,
  Clock3,
  Copy,
  FileAudio,
  FileText,
  Globe2,
  Headphones,
  Languages,
  Link2,
  LoaderCircle,
  LockKeyhole,
  Menu,
  MessageCircle,
  Mic2,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Upload,
  UserRound,
  X,
} from 'lucide-react'
import {
  checkHealth,
  chatWithTranscript,
  createFileTranscript,
  createUrlTranscript,
  exportTranscript,
  summarizeTranscript,
  translateTranscript,
  updateTranscript,
} from './lib/transcriptionApi'
import './App.css'

const LANGUAGES = [
  ['auto', 'Auto detect'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['it', 'Italian'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['zh', 'Chinese'],
  ['ar', 'Arabic'],
  ['hi', 'Hindi'],
]

const FEATURES = [
  {
    icon: Languages,
    title: 'Made for every language',
    text: 'Detect speech automatically or choose a language before you begin.',
    tag: 'Language detection',
  },
  {
    icon: Sparkles,
    title: 'More than a transcript',
    text: 'Turn long recordings into concise, useful summaries with AI.',
    tag: 'AI summaries',
  },
  {
    icon: AudioLines,
    title: 'Know who said what',
    text: 'Speaker labels and precise timestamps keep every conversation clear.',
    tag: 'Speaker labels',
  },
  {
    icon: Subtitles,
    title: 'Ready-to-use subtitles',
    text: 'Export timestamped captions in SRT, ready for your editing workflow.',
    tag: 'SRT subtitles',
  },
  {
    icon: FileText,
    title: 'Your words, your format',
    text: 'Copy, edit and export your transcript into the format you need.',
    tag: 'Flexible export',
  },
  {
    icon: MessageCircle,
    title: 'Ask your content anything',
    text: 'Chat with a transcript to find key points, quotes and answers.',
    tag: 'Transcript chat',
  },
]

const PLATFORM_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'facebook.com',
  'fb.watch',
  'instagram.com',
]

function isSupportedVideoUrl(value) {
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '')
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      PLATFORM_DOMAINS.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`),
      )
    )
  } catch {
    return false
  }
}

function normalizeTranscript(result, source) {
  if (!result || typeof result.transcript !== 'string' || !result.transcript.trim()) {
    throw new Error(
      'The service did not return transcript text. Check the transcription API response.',
    )
  }
  const id = result.id || result.transcription_id
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error(
      'The service did not return a transcript ID. Check the transcription API response.',
    )
  }

  return {
    id,
    title: result.title || source,
    source,
    transcript: result.transcript,
    language: result.language || 'Undetected',
    segments: Array.isArray(result.segments) ? result.segments : [],
    createdAt: new Date().toISOString(),
  }
}

function formatTime(seconds) {
  const value = Number(seconds)
  if (!Number.isFinite(value) || value < 0) return '00:00'
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const remainingSeconds = Math.floor(value % 60)
  return [hours, minutes, remainingSeconds]
    .map((part) => String(part).padStart(2, '0'))
    .slice(hours > 0 ? 0 : 1)
    .join(':')
}

function saveBlob(blob, filename) {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(objectUrl)
}

function Logo({ small = false }) {
  return (
    <a className={`brand${small ? ' brand-small' : ''}`} href="#home" aria-label="Somtik AI home">
      <span className="brand-mark" aria-hidden="true">
        <AudioLines size={small ? 17 : 19} strokeWidth={2.2} />
      </span>
      <span>
        SOMTIK<span className="brand-ai"> AI</span>
      </span>
    </a>
  )
}

function SiteHeader({ onSignIn }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const navItems = [
    ['Home', '#home'],
    ['Features', '#features'],
    ['Pricing', '#pricing'],
    ['About', '#about'],
  ]

  return (
    <header className="site-header">
      <div className="header-inner">
        <Logo />
        <button
          className="mobile-menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <nav className={`main-nav${menuOpen ? ' nav-open' : ''}`} aria-label="Main navigation">
          {navItems.map(([label, href]) => (
            <a key={href} href={href} onClick={() => setMenuOpen(false)}>
              {label}
            </a>
          ))}
          <button
            type="button"
            className="nav-sign-in"
            onClick={() => {
              setMenuOpen(false)
              onSignIn()
            }}
          >
            Sign in
          </button>
          <a className="button button-gold header-cta" href="#workspace" onClick={() => setMenuOpen(false)}>
            Open workspace <ArrowRight size={15} />
          </a>
        </nav>
      </div>
    </header>
  )
}

function Toast({ toast, onDismiss }) {
  if (!toast) return null
  return (
    <div className={`toast toast-${toast.type}`} role="status">
      <span className="toast-icon">
        {toast.type === 'success' ? <Check size={16} /> : <ShieldCheck size={16} />}
      </span>
      <span>{toast.message}</span>
      <button type="button" aria-label="Dismiss notification" onClick={onDismiss}>
        <X size={15} />
      </button>
    </div>
  )
}

function ProgressIndicator({ progress }) {
  if (!progress) return null
  const amount = Number.isFinite(progress.progress) ? progress.progress : null
  return (
    <div className="transcription-progress" role="status" aria-live="polite">
      <div className="progress-copy">
        <span>{progress.message}</span>
        {amount !== null && <span>{amount}%</span>}
      </div>
      <div className="progress-track">
        <div
          className={`progress-fill${amount === null ? ' progress-indeterminate' : ''}`}
          style={amount === null ? undefined : { width: `${amount}%` }}
        />
      </div>
    </div>
  )
}

function Hero({ language, setLanguage, onTranscript, notify, progress, onProgress, isBusy, onBusyChange }) {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [uploadFallback, setUploadFallback] = useState(false)

  async function submitUrl(event) {
    event.preventDefault()
    if (loading || isBusy) return
    if (!isSupportedVideoUrl(url.trim())) {
      notify('Enter a valid YouTube, TikTok, Facebook or Instagram video URL.', 'error')
      return
    }

    setLoading(true)
    onBusyChange(true)
    onProgress({ stage: 'queued', progress: null, message: 'Starting transcription…' })
    try {
      const result = await createUrlTranscript({
        url: url.trim(),
        language,
        onProgress,
      })
      onTranscript(normalizeTranscript(result, url.trim()))
      notify('Your transcript is ready.', 'success')
      document.querySelector('#transcript-workspace')?.scrollIntoView({ behavior: 'smooth' })
    } catch (error) {
      if (
        error.message?.includes('automated-traffic check')
        || error.message?.includes('Could not download audio from that video')
      ) {
        setUploadFallback(true)
      } else {
        notify(error.message || 'The transcription request failed.', 'error')
      }
    } finally {
      setLoading(false)
      onBusyChange(false)
      onProgress(null)
    }
  }

  return (
    <section className="hero-section" id="home">
      <div className="hero-glow" aria-hidden="true" />
      <div className="hero-grid">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR WORDS, UNLOCKED</div>
          <h1>Turn any video<br />into <span>text with AI.</span></h1>
          <p className="hero-subtitle">
            Transcribe, translate, summarize and transform your videos into powerful content.
          </p>
          <div className="platform-list" aria-label="Supported video platforms">
            <span className="platform-chip"><CirclePlay size={15} /> YouTube</span>
            <span className="platform-chip tiktok-chip"><CirclePlay size={14} /> TikTok</span>
            <span className="platform-chip"><Globe2 size={14} /> Facebook</span>
            <span className="platform-chip"><Camera size={14} /> Instagram</span>
          </div>
          <div className="hero-proof">
            <span><Check size={14} /> Clean, timestamped text</span>
            <span><Check size={14} /> Your content stays yours</span>
          </div>
        </div>

        <div className="hero-card-wrap">
          <div className="hero-card-topline">
            <div className="card-title-lockup">
              <span className="card-icon"><Link2 size={17} /></span>
              <span><strong>Start with a link</strong><small>Paste a public video URL to get started</small></span>
            </div>
            <span className="secure-label"><LockKeyhole size={12} /> PRIVATE</span>
          </div>
          <form onSubmit={submitUrl} className="url-form">
            <label htmlFor="video-url">Video URL</label>
            <div className="url-input-wrap">
              <Link2 size={17} aria-hidden="true" />
              <input
                id="video-url"
                type="url"
                value={url}
                onChange={(event) => {
                  setUrl(event.target.value)
                  setUploadFallback(false)
                }}
                placeholder="Paste your video link here..."
                autoComplete="url"
              />
              {url && (
                <button type="button" className="clear-url" aria-label="Clear video URL" onClick={() => setUrl('')}>
                  <X size={15} />
                </button>
              )}
            </div>
            <div className="hero-options">
              <label htmlFor="hero-language">Transcript language</label>
              <div className="select-wrap">
                <Globe2 size={15} />
                <select id="hero-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
                  {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <ChevronDown size={14} />
              </div>
            </div>
            <button type="submit" className="button button-gold generate-button" disabled={loading || isBusy}>
              {loading ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={16} />}
              {loading ? 'Transcribing…' : isBusy ? 'Transcription in progress…' : 'Generate transcript'}
              {!loading && <ArrowRight size={16} />}
            </button>
            <ProgressIndicator progress={progress} />
          </form>
          {uploadFallback && (
            <div className="upload-fallback" role="status" aria-live="polite">
              <p>This platform did not let SOMTIK AI access the media from its link. It may be private or block downloads from cloud servers. Upload its audio or video file to get a real transcript.</p>
              <a href="#workspace">Go to file upload <ArrowDown size={12} /></a>
            </div>
          )}
          <div className="upload-hint">
            <span>Have a file instead?</span> <a href="#workspace">Upload MP3, WAV or MP4 <ArrowDown size={12} /></a>
          </div>
          <div className="card-footnote"><ShieldCheck size={13} /> No transcript is created until your AI service is connected.</div>
        </div>
      </div>
      <div className="hero-bottom-line">
        <span>MADE FOR THE WAY YOU CREATE</span>
        <div className="hero-platform-wordmarks"><b>▶ YouTube</b><b>♪ TikTok</b><b>f Facebook</b><b>◎ Instagram</b></div>
        <a href="#features">Explore the platform <ArrowDown size={13} /></a>
      </div>
    </section>
  )
}

function SectionHeading({ eyebrow, title, text, centered = false }) {
  return (
    <div className={`section-heading${centered ? ' centered' : ''}`}>
      <span className="eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  )
}

function FeaturesSection() {
  return (
    <section className="features-section section-pad" id="features">
      <SectionHeading
        eyebrow="A smarter way to work"
        title={<>Everything your words<br className="desktop-break" /> need to go further.</>}
        text="From first listen to final export, get the tools to turn spoken content into something more."
        centered
      />
      <div className="feature-grid">
        {FEATURES.map(({ icon: Icon, title, text, tag }, index) => (
          <article className="feature-card" key={title}>
            <div className="feature-card-top"><span className="feature-icon"><Icon size={19} /></span><span className="feature-index">0{index + 1}</span></div>
            <h3>{title}</h3>
            <p>{text}</p>
            <span className="feature-tag">{tag}</span>
          </article>
        ))}
      </div>
    </section>
  )
}

function StatCard({ icon: Icon, label, value, note }) {
  return (
    <div className="stat-card">
      <div className="stat-card-top"><span className="stat-icon"><Icon size={16} /></span><span className="stat-label">{label}</span></div>
      <strong>{value}</strong>
      <span className="stat-note">{note}</span>
    </div>
  )
}

function Dashboard({
  history,
  selectedLanguage,
  setSelectedLanguage,
  onLoadTranscript,
  onFileSelected,
  isUploading,
  progress,
  onNotify,
}) {
  const fileRef = useRef(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [historySearch, setHistorySearch] = useState('')
  const [apiStatus, setApiStatus] = useState('checking')
  const [apiError, setApiError] = useState('')
  const recentItems = useMemo(
    () => history.filter((item) => item.title.toLowerCase().includes(historySearch.toLowerCase())),
    [history, historySearch],
  )

  useEffect(() => {
    let active = true
    checkHealth()
      .then(() => {
        if (active) {
          setApiStatus('online')
          setApiError('')
        }
      })
      .catch((error) => {
        if (active) {
          setApiStatus('offline')
          setApiError(error.message)
        }
      })
    return () => {
      active = false
    }
  }, [])

  async function refreshApiStatus() {
    setApiStatus('checking')
    try {
      await checkHealth()
      setApiStatus('online')
      setApiError('')
    } catch (error) {
      setApiStatus('offline')
      setApiError(error.message)
    }
  }

  return (
    <section className="dashboard-section section-pad" id="workspace">
      <div className="dashboard-heading">
        <div>
          <span className="eyebrow">YOUR CREATIVE HQ</span>
          <h2>Make something<br className="mobile-break" /> of every word.</h2>
          <p>Your workspace for turning spoken ideas into useful things.</p>
        </div>
        <div className="dashboard-tools">
          <button
            type="button"
            className={`api-status api-${apiStatus}`}
            onClick={refreshApiStatus}
            title={apiError || 'Click to check the local API again'}
            aria-label={`API status: ${apiStatus}. Click to check again.`}
          >
            <span />
            {apiStatus === 'checking' ? 'Checking API' : apiStatus === 'online' ? 'API online' : 'API offline'}
          </button>
          <div className="profile-wrap">
            <button type="button" className="profile-button" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen}>
              <span className="avatar">S</span><span>My workspace</span><ChevronDown size={14} />
            </button>
            {profileOpen && (
              <div className="profile-menu">
                <strong>Guest workspace</strong>
                <span>Your projects stay in this browser session.</span>
                <button type="button" onClick={() => { setProfileOpen(false); onNotify('Sign-in is not connected yet. Configure an authentication provider to enable accounts.', 'error') }}>
                  <UserRound size={14} /> Sign in
                </button>
                <button type="button" onClick={() => { setProfileOpen(false); setSettingsOpen(true) }}>
                  <Settings size={14} /> Settings
                </button>
              </div>
            )}
          </div>
          <button type="button" className={`settings-button${settingsOpen ? ' selected' : ''}`} aria-label="Workspace settings" onClick={() => setSettingsOpen((open) => !open)}>
            <Settings size={17} />
          </button>
          <a className="button button-gold dashboard-new-button" href="#transcript-workspace"><Plus size={16} /> New transcription</a>
        </div>
      </div>

      <div className="stats-grid">
        <StatCard icon={FileText} label="TRANSCRIPTIONS" value={history.length} note="Completed projects" />
        <StatCard icon={Clock3} label="IN YOUR LIBRARY" value={history.length} note="This session" />
        <StatCard icon={Globe2} label="LANGUAGES" value={LANGUAGES.length - 1} note="Selectable languages" />
        <StatCard icon={Sparkles} label="AI TOOLS" value="6" note="Built for your workflow" />
      </div>

      {settingsOpen && (
        <div className="settings-panel">
          <div><Settings size={17} /><span><strong>Workspace settings</strong><small>Set the default language for new transcripts.</small></span></div>
          <label htmlFor="dashboard-language">Default language</label>
          <div className="select-wrap">
            <Globe2 size={15} />
            <select id="dashboard-language" value={selectedLanguage} onChange={(event) => setSelectedLanguage(event.target.value)}>
              {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronDown size={14} />
          </div>
          <button type="button" className="text-button" onClick={() => setSettingsOpen(false)}>Done</button>
        </div>
      )}

      <div className="dashboard-content">
        <div className="recent-card">
          <div className="recent-heading">
            <div><h3>Recent projects</h3><span>Pick up where you left off</span></div>
            <div className="history-search"><Search size={14} /><input value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} aria-label="Search projects" placeholder="Search projects" /></div>
          </div>
          {recentItems.length ? (
            <div className="project-list">
              {recentItems.map((item) => (
                <button type="button" className="project-row" key={item.id || item.createdAt} onClick={() => onLoadTranscript(item)}>
                  <span className="project-file-icon"><FileAudio size={17} /></span>
                  <span className="project-info"><strong>{item.title}</strong><small>{item.language} · {new Date(item.createdAt).toLocaleDateString()}</small></span>
                  <ArrowRight size={15} className="project-arrow" />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-projects">
              <span className="empty-icon"><FileText size={21} /></span>
              <strong>{historySearch ? 'No matching projects' : 'Your next big idea starts here.'}</strong>
              <p>{historySearch ? 'Try another search term.' : 'Completed transcripts will appear here after your AI service is connected.'}</p>
              {!historySearch && <a href="#transcript-workspace">Create your first transcript <ArrowRight size={14} /></a>}
            </div>
          )}
        </div>
        <div className="upload-card">
          <span className="upload-card-icon"><Upload size={19} /></span>
          <span className="upload-card-eyebrow">AUDIO & VIDEO</span>
          <h3>Start with a file.</h3>
          <p>Drop in a recording and let your connected AI do the listening.</p>
          <button type="button" className="button button-outline upload-action" onClick={() => fileRef.current?.click()} disabled={isUploading}>
            {isUploading ? <LoaderCircle className="spin" size={15} /> : <Upload size={15} />}
            {isUploading ? 'Transcribing…' : 'Upload a file'}
          </button>
          <ProgressIndicator progress={isUploading ? progress : null} />
          <span className="upload-formats">MP3 <i /> WAV <i /> MP4 · Up to 500 MB</span>
          <input
            ref={fileRef}
            type="file"
            accept=".mp3,.wav,.mp4,audio/mpeg,audio/wav,video/mp4"
            hidden
            onChange={(event) => {
              onFileSelected(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      </div>
    </section>
  )
}

function TranscriptWorkspace({
  transcript,
  transcriptText,
  setTranscriptText,
  targetLanguage,
  setTargetLanguage,
  onSave,
  isSaving,
  notify,
  onTranscriptUpdate,
}) {
  const [search, setSearch] = useState('')
  const [summary, setSummary] = useState('')
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [translationLoading, setTranslationLoading] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatInput, setChatInput] = useState('')
  const [chatAnswer, setChatAnswer] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const editorRef = useRef(null)
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const searchCount = normalizedSearch
    ? transcriptText.toLocaleLowerCase().split(normalizedSearch).length - 1
    : 0

  function findNextMatch() {
    if (!editorRef.current || !normalizedSearch) return
    const text = transcriptText.toLocaleLowerCase()
    const currentPosition = editorRef.current.selectionEnd
    const nextPosition = text.indexOf(normalizedSearch, currentPosition)
    const matchPosition = nextPosition === -1 ? text.indexOf(normalizedSearch) : nextPosition
    if (matchPosition !== -1) {
      editorRef.current.focus()
      editorRef.current.setSelectionRange(matchPosition, matchPosition + normalizedSearch.length)
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(transcriptText)
      notify('Transcript copied to clipboard.', 'success')
    } catch {
      notify('Could not access the clipboard. Check your browser permissions.', 'error')
    }
  }

  function downloadText() {
    saveBlob(new Blob([transcriptText], { type: 'text/plain;charset=utf-8' }), 'somtik-transcript.txt')
    notify('TXT transcript downloaded.', 'success')
  }

  function downloadSrt() {
    if (!transcript.segments.length) {
      notify('SRT export needs timestamped segments from your transcription service.', 'error')
      return
    }
    const content = transcript.segments.map((segment, index) => {
      const start = formatSrtTime(segment.start ?? segment.start_time)
      const end = formatSrtTime(segment.end ?? segment.end_time)
      return `${index + 1}\n${start} --> ${end}\n${segment.text || ''}\n`
    }).join('\n')
    saveBlob(new Blob([content], { type: 'text/plain;charset=utf-8' }), 'somtik-subtitles.srt')
    notify('SRT subtitles downloaded.', 'success')
  }

  async function downloadDocument(format) {
    if (!transcript.id) {
      notify('Document export needs a saved transcript ID from your API.', 'error')
      return
    }
    try {
      const blob = await exportTranscript(transcript.id, format)
      saveBlob(blob, `somtik-transcript.${format}`)
      notify(`${format.toUpperCase()} export downloaded.`, 'success')
    } catch (error) {
      notify(error.message || 'Document export failed.', 'error')
    }
  }

  async function handleSummary() {
    if (!transcript.id) {
      notify('AI summaries need a saved transcript ID from your API.', 'error')
      return
    }
    setSummaryLoading(true)
    try {
      const result = await summarizeTranscript(transcript.id)
      const text = typeof result?.summary === 'string' ? result.summary : ''
      if (!text.trim()) throw new Error('The service did not return a summary.')
      setSummary(text)
      notify('Summary is ready.', 'success')
    } catch (error) {
      notify(error.message || 'Could not summarize this transcript.', 'error')
    } finally {
      setSummaryLoading(false)
    }
  }

  async function handleTranslate() {
    if (!transcript.id) {
      notify('Translation needs a saved transcript ID from your API.', 'error')
      return
    }
    setTranslationLoading(true)
    try {
      const result = await translateTranscript(transcript.id, targetLanguage)
      const translated = result?.translated_text || result?.transcript
      if (typeof translated !== 'string' || !translated.trim()) {
        throw new Error('The service did not return translated text.')
      }
      setTranscriptText(translated)
      onTranscriptUpdate({ ...transcript, transcript: translated, language: languageLabel(targetLanguage) })
      notify(`Translated into ${languageLabel(targetLanguage)}.`, 'success')
    } catch (error) {
      notify(error.message || 'Could not translate this transcript.', 'error')
    } finally {
      setTranslationLoading(false)
    }
  }

  async function handleChat(event) {
    event.preventDefault()
    const question = chatInput.trim()
    if (!question) return
    if (!transcript.id) {
      notify('Transcript chat needs a saved transcript ID from your API.', 'error')
      return
    }
    setChatLoading(true)
    try {
      const result = await chatWithTranscript(transcript.id, question)
      const answer = result?.answer || result?.response
      if (typeof answer !== 'string' || !answer.trim()) throw new Error('The service did not return an answer.')
      setChatAnswer(answer)
      setChatInput('')
    } catch (error) {
      notify(error.message || 'Could not get an answer from the transcript.', 'error')
    } finally {
      setChatLoading(false)
    }
  }

  if (!transcript) {
    return (
      <section className="transcript-section section-pad" id="transcript-workspace">
        <div className="transcript-empty">
          <div className="transcript-empty-icon"><Mic2 size={22} /></div>
          <span className="eyebrow">TRANSCRIPT WORKSPACE</span>
          <h2>Your words, in focus.</h2>
          <p>Start with a video link above or upload an MP3, WAV or MP4 from your workspace. Once connected, your real transcript and tools will appear here.</p>
          <a className="button button-outline" href="#home">Add a video link <ArrowRight size={15} /></a>
        </div>
      </section>
    )
  }

  return (
    <section className="transcript-section section-pad" id="transcript-workspace">
      <div className="transcript-header">
        <div>
          <span className="eyebrow">TRANSCRIPT WORKSPACE</span>
          <h2>{transcript.title}</h2>
          <div className="transcript-metadata">
            <span><Globe2 size={13} /> {transcript.language}</span>
            <span><Clock3 size={13} /> {transcript.segments.length ? `${transcript.segments.length} timestamped segments` : 'Transcript'}</span>
          </div>
        </div>
        <div className="transcript-header-actions">
          <button className="button button-outline" type="button" onClick={handleCopy}><Copy size={15} /> Copy</button>
          <button className="button button-gold" type="button" onClick={downloadText}><ArrowDownToLine size={15} /> Download TXT</button>
        </div>
      </div>

      <div className="transcript-toolbar">
        <div className="transcript-search">
          <Search size={15} />
          <input aria-label="Search transcript" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find in transcript..." />
          {search && <span>{searchCount} match{searchCount === 1 ? '' : 'es'}</span>}
          {searchCount > 0 && <button type="button" className="find-next" aria-label="Find next match" onClick={findNextMatch}><ArrowDown size={13} /></button>}
        </div>
        <div className="transcript-utility-actions">
          <div className="select-wrap compact-select">
            <Languages size={14} />
            <select aria-label="Translate into" value={targetLanguage} onChange={(event) => setTargetLanguage(event.target.value)}>
              {LANGUAGES.filter(([value]) => value !== 'auto').map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronDown size={13} />
          </div>
          <button className="tool-button" type="button" onClick={handleTranslate} disabled={translationLoading}>
            {translationLoading ? <LoaderCircle className="spin" size={15} /> : <Languages size={15} />} Translate
          </button>
          <button className="tool-button" type="button" onClick={handleSummary} disabled={summaryLoading}>
            {summaryLoading ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />} Summarize
          </button>
        </div>
      </div>

      <div className="transcript-layout">
        <div className="transcript-editor-card">
          <div className="editor-topbar"><span><span className="editor-status-dot" /> EDITOR</span><span>Changes are saved when you choose Save</span></div>
          {transcript.segments.length > 0 && (
            <div className="segment-list">
              {transcript.segments.map((segment, index) => (
                <div className="transcript-segment" key={`${segment.start ?? segment.start_time}-${index}`}>
                  <span className="segment-time">{formatTime(segment.start ?? segment.start_time)}</span>
                  <span className="segment-content">
                    {segment.speaker && <strong className="speaker-label">{segment.speaker}</strong>}
                    <span>{segment.text}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          <label className="sr-only" htmlFor="transcript-editor">Edit transcript</label>
          <textarea ref={editorRef} id="transcript-editor" value={transcriptText} onChange={(event) => setTranscriptText(event.target.value)} spellCheck="false" />
          <div className="editor-footer">
            <span>{transcriptText.trim() ? transcriptText.trim().split(/\s+/).length : 0} words</span>
            <button className="text-button" type="button" onClick={onSave} disabled={isSaving}>
              {isSaving ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />} {isSaving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
        <aside className="transcript-side-card">
          <div className="side-card-heading"><span className="side-card-icon"><AudioLines size={16} /></span><div><strong>Make it useful.</strong><span>Take your transcript further.</span></div></div>
          <div className="export-list">
            <button type="button" onClick={downloadText}><FileText size={16} /><span>Plain text <small>.TXT</small></span><ArrowDownToLine size={14} /></button>
            <button type="button" onClick={() => window.print()}><FileText size={16} /><span>Save as PDF <small>PRINT DIALOG</small></span><ArrowDownToLine size={14} /></button>
            <button type="button" onClick={() => downloadDocument('docx')}><FileText size={16} /><span>Word document <small>.DOCX</small></span><ArrowDownToLine size={14} /></button>
            <button type="button" onClick={downloadSrt}><Subtitles size={16} /><span>Subtitles <small>.SRT</small></span><ArrowDownToLine size={14} /></button>
          </div>
          {summary && <div className="summary-result"><span>AI SUMMARY</span><p>{summary}</p></div>}
          <button type="button" className={`chat-launch${chatOpen ? ' active' : ''}`} onClick={() => setChatOpen((open) => !open)}>
            <MessageCircle size={16} /> {chatOpen ? 'Close transcript chat' : 'Chat with transcript'} <ArrowRight size={14} />
          </button>
          {chatOpen && (
            <div className="chat-panel">
              {chatAnswer && <p className="chat-answer">{chatAnswer}</p>}
              <form onSubmit={handleChat}>
                <label htmlFor="transcript-chat">Ask about this transcript</label>
                <div><input id="transcript-chat" value={chatInput} onChange={(event) => setChatInput(event.target.value)} placeholder="What are the key points?" /><button type="submit" disabled={chatLoading}>{chatLoading ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={15} />}</button></div>
              </form>
            </div>
          )}
        </aside>
      </div>
    </section>
  )
}

function formatSrtTime(seconds) {
  const value = Math.max(0, Number(seconds) || 0)
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const remainingSeconds = Math.floor(value % 60)
  const milliseconds = Math.floor((value % 1) * 1000)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')},${String(milliseconds).padStart(3, '0')}`
}

function languageLabel(code) {
  return LANGUAGES.find(([value]) => value === code)?.[1] || code
}

function PricingSection({ onNotify }) {
  const plans = [
    { name: 'Free', price: '$0', suffix: ' / forever', description: 'For curious minds and one-off ideas.', features: ['Limited monthly transcription', 'Video & audio uploads', 'TXT and SRT exports'], action: 'Get started', featured: false },
    { name: 'Pro', price: 'Custom', suffix: '', description: 'For creators who turn words into work.', features: ['More monthly transcription', 'Translations & AI summaries', 'Speaker labels and timestamps', 'All export formats'], action: 'Talk to our team', featured: true },
    { name: 'Business', price: 'Let’s talk', suffix: '', description: 'For teams building something bigger.', features: ['Shared team workspace', 'Higher usage limits', 'Team-ready collaboration', 'Priority support'], action: 'Contact sales', featured: false },
  ]
  return (
    <section className="pricing-section section-pad" id="pricing">
      <SectionHeading eyebrow="Simple, considered plans" title="Room to grow, built in." text="Start free. Find the plan that fits when you're ready." centered />
      <div className="pricing-grid">
        {plans.map((plan) => (
          <article className={`pricing-card${plan.featured ? ' pricing-featured' : ''}`} key={plan.name}>
            {plan.featured && <span className="popular-label"><Sparkles size={12} /> MOST POPULAR</span>}
            <span className="plan-name">{plan.name}</span>
            <div className="plan-price">{plan.price}<span>{plan.suffix}</span></div>
            <p>{plan.description}</p>
            <a
              className={`button ${plan.featured ? 'button-gold' : 'button-outline'} plan-action`}
              href={plan.name === 'Free' ? '#workspace' : 'mailto:hello@somtik.ai?subject=SOMTIK%20AI%20plans'}
              onClick={() => {
                if (plan.name !== 'Free') onNotify('No payment is taken here. Your email app will open to contact the SOMTIK AI team.', 'success')
              }}
            >
              {plan.action} <ArrowRight size={15} />
            </a>
            <div className="plan-divider" />
            <span className="plan-includes">WHAT'S INCLUDED</span>
            <ul>{plan.features.map((feature) => <li key={feature}><Check size={14} />{feature}</li>)}</ul>
          </article>
        ))}
      </div>
      <p className="pricing-note"><LockKeyhole size={13} /> No payment processing is enabled in this preview.</p>
    </section>
  )
}

function Footer() {
  return (
    <footer className="site-footer" id="contact">
      <div className="footer-main">
        <div className="footer-brand">
          <Logo small />
          <p>Transforming Videos Into Knowledge.</p>
          <span>Make every conversation count.</span>
        </div>
        <div className="footer-links">
          <div><strong>Product</strong><a href="#workspace">Workspace</a><a href="#features">Features</a><a href="#pricing">Pricing</a></div>
          <div><strong>Company</strong><a href="#about">About us</a><a href="mailto:hello@somtik.ai">Contact us</a><a href="#features">How it works</a></div>
          <div><strong>Legal & social</strong><a href="mailto:privacy@somtik.ai?subject=Privacy%20Policy">Privacy policy</a><a href="mailto:legal@somtik.ai?subject=Terms%20of%20Service">Terms of service</a><a href="https://www.instagram.com/" target="_blank" rel="noreferrer">Instagram <ArrowRight size={12} /></a></div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 SOMTIK AI. All Rights Reserved.</span>
        <span>Designed &amp; Developed by SOMTIK AI Team.</span>
      </div>
    </footer>
  )
}

function App() {
  const [toast, setToast] = useState(null)
  const [selectedLanguage, setSelectedLanguage] = useState('auto')
  const [targetLanguage, setTargetLanguage] = useState('en')
  const [transcript, setTranscript] = useState(null)
  const [transcriptText, setTranscriptText] = useState('')
  const [history, setHistory] = useState([])
  const [uploading, setUploading] = useState(false)
  const [transcriptionProgress, setTranscriptionProgress] = useState(null)
  const [saving, setSaving] = useState(false)
  const toastTimeout = useRef(null)

  function notify(message, type = 'error') {
    setToast({ message, type })
    if (toastTimeout.current) window.clearTimeout(toastTimeout.current)
    toastTimeout.current = window.setTimeout(() => setToast(null), 5200)
  }

  function loadTranscript(item) {
    setTranscript(item)
    setTranscriptText(item.transcript)
    document.querySelector('#transcript-workspace')?.scrollIntoView({ behavior: 'smooth' })
  }

  function handleTranscriptReady(item) {
    setTranscript(item)
    setTranscriptText(item.transcript)
    setHistory((previous) => [item, ...previous.filter((entry) => entry.id !== item.id)])
  }

  async function handleFileSelected(file) {
    if (!file || uploading) return
    const extension = file.name.split('.').pop()?.toLowerCase()
    if (!['mp3', 'wav', 'mp4'].includes(extension)) {
      notify('Choose an MP3, WAV or MP4 file.', 'error')
      return
    }
    if (file.size > 500 * 1024 * 1024) {
      notify('Choose a file smaller than 500 MB.', 'error')
      return
    }
    setUploading(true)
    setTranscriptionProgress({
      stage: 'uploading',
      progress: null,
      message: 'Uploading media…',
    })
    try {
      const result = await createFileTranscript({
        file,
        language: selectedLanguage,
        onProgress: setTranscriptionProgress,
      })
      handleTranscriptReady(normalizeTranscript(result, file.name))
      notify('Your transcript is ready.', 'success')
      document.querySelector('#transcript-workspace')?.scrollIntoView({ behavior: 'smooth' })
    } catch (error) {
      notify(error.message || 'The file could not be transcribed.', 'error')
    } finally {
      setUploading(false)
      setTranscriptionProgress(null)
    }
  }

  async function handleSave() {
    if (!transcript?.id) {
      notify('Saving edits needs a saved transcript ID from your API.', 'error')
      return
    }
    setSaving(true)
    try {
      await updateTranscript(transcript.id, transcriptText)
      const updated = { ...transcript, transcript: transcriptText }
      setTranscript(updated)
      setHistory((previous) => previous.map((item) => item.id === updated.id ? updated : item))
      notify('Transcript changes saved.', 'success')
    } catch (error) {
      notify(error.message || 'Could not save transcript changes.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SiteHeader onSignIn={() => notify('Authentication is not connected yet. Configure an authentication provider to enable sign-in.', 'error')} />
      <main>
        <Hero
          language={selectedLanguage}
          setLanguage={setSelectedLanguage}
          onTranscript={handleTranscriptReady}
          notify={notify}
          progress={transcriptionProgress}
          onProgress={setTranscriptionProgress}
          isBusy={uploading}
          onBusyChange={setUploading}
        />
        <div className="trust-strip">
          <span><ShieldCheck size={15} /> BUILT FOR YOUR PRIVACY</span><i /><span>VIDEO LINK TO TRANSCRIPT</span><i /><span>AUDIO TO TEXT</span><i /><span>VIDEO TO TEXT</span>
        </div>
        <FeaturesSection />
        <Dashboard
          history={history}
          selectedLanguage={selectedLanguage}
          setSelectedLanguage={setSelectedLanguage}
          onLoadTranscript={loadTranscript}
          onFileSelected={handleFileSelected}
          isUploading={uploading}
          progress={transcriptionProgress}
          onNotify={notify}
        />
        <TranscriptWorkspace
          transcript={transcript}
          transcriptText={transcriptText}
          setTranscriptText={setTranscriptText}
          targetLanguage={targetLanguage}
          setTargetLanguage={setTargetLanguage}
          onSave={handleSave}
          isSaving={saving}
          notify={notify}
          onTranscriptUpdate={(updated) => {
            setTranscript(updated)
            setHistory((previous) => previous.map((item) => item.id === updated.id ? updated : item))
          }}
        />
        <PricingSection onNotify={notify} />
        <section className="about-section section-pad" id="about">
          <div className="about-icon"><Headphones size={20} /></div>
          <div><span className="eyebrow">ABOUT SOMTIK AI</span><h2>Good ideas deserve<br />to be heard twice.</h2></div>
          <p>We’re building a clearer way to turn the spoken word into something you can search, shape and share. SOMTIK AI is designed for creators, curious teams and anyone with a lot to say.</p>
          <a href="#workspace" className="button button-outline">Explore your workspace <ArrowRight size={15} /></a>
        </section>
      </main>
      <Footer />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  )
}

export default App
