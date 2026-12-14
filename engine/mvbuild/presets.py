from .config import ExportSettings

PRESETS = {
    "short": ExportSettings(width=1080, height=1920, fps=30, video_kbps=8000),
    "tv": ExportSettings(width=1920, height=1080, fps=30, video_kbps=12000),
    "square": ExportSettings(width=1080, height=1080, fps=30, video_kbps=6000),
    "web": ExportSettings(width=1280, height=720, fps=30, container="webm", codec="vp9", video_kbps=4000, audio_kbps=128),
}
