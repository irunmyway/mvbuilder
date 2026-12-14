import json
import subprocess
import sys

from mvbuild.desktop_worker import execute
from mvbuild.demo import create_demo


def test_probe_returns_real_audio_waveform_and_visual_metadata(tmp_path):
    project = create_demo(tmp_path / 'sources')
    result = execute({'kind': 'probe', 'paths': [str(project.parent / name) for name in ['pulse.wav', 'calm.png', 'motion.gif', 'energy.mp4', 'missing.wav']]}, tmp_path / 'probe')
    assert len(result['assets']) == 4
    assert len(result['errors']) == 1
    audio = result['assets'][0]
    assert audio['kind'] == 'audio'
    assert audio['duration'] == 12
    assert max(audio['waveform']) > .1
    assert audio['preview'].endswith('.mp3')
    assert [a['kind'] for a in result['assets'][1:]] == ['image','gif','video']


def test_worker_json_protocol_emits_a_terminal_error(tmp_path):
    request = {'kind': 'unknown', 'work_dir': str(tmp_path)}
    result = subprocess.run([sys.executable, '-m', 'mvbuild.desktop_worker'], input=json.dumps(request), capture_output=True, text=True, encoding='utf-8')
    assert result.returncode == 1
    event = json.loads(result.stdout.strip().splitlines()[-1])
    assert event['stage'] == 'error'
    assert 'ValueError' in event['error']


def test_worker_accepts_unescaped_unicode_paths(tmp_path):
    from PIL import Image
    source = tmp_path / '海边照片.png'
    Image.new('RGB', (80,80), 'blue').save(source)
    request = {'kind':'probe', 'work_dir':str(tmp_path/'工作缓存'), 'paths':[str(source)]}
    result = subprocess.run([sys.executable, '-m', 'mvbuild.desktop_worker'], input=json.dumps(request,ensure_ascii=False), capture_output=True, text=True, encoding='utf-8')
    terminal=json.loads(result.stdout.strip().splitlines()[-1])
    assert result.returncode == 0
    assert terminal['result']['errors'] == []
    assert terminal['result']['assets'][0]['path'] == str(source.resolve())
