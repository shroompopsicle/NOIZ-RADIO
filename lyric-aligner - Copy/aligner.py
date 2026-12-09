"""Optional, private NOIZ word-timing service. Uses public Suno audio only.
Requires creator permission, a strong bearer secret, and an HTTPS reverse proxy.
No cookies, credentials, private audio decryption, or arbitrary download URLs.
"""
import difflib
import hmac
import json
import os
import re
import tempfile
import threading
import unicodedata
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, urljoin
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', re.I)
MAX_AUDIO = 40 * 1024 * 1024
MAX_DURATION = 600
BUSY = threading.Lock()
MODEL = None

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

OPENER = build_opener(NoRedirect())

def checked_url(raw, kind):
    u = urlsplit(raw)
    if u.scheme != 'https' or u.username or u.password or u.port:
        raise ValueError('Invalid HTTPS URL')
    if kind == 'song':
        if u.hostname not in ('suno.com', 'www.suno.com') or not re.fullmatch(r'/(?:song|s)/[A-Za-z0-9_-]+/?', u.path):
            raise ValueError('Invalid Suno song URL')
    elif kind == 'audio':
        if not re.fullmatch(r'cdn\d*\.suno\.ai', u.hostname or '') or not re.search(r'\.(mp3|m4a|wav|aac)$', u.path, re.I):
            raise ValueError('No explicitly public Suno audio source')
    return raw

def fetch(raw, cap, accept='application/json'):
    with OPENER.open(Request(raw, headers={'Accept': accept, 'User-Agent': 'NOIZ-LyricAligner/10'}), timeout=20) as res:
        data = res.read(cap+1)
        if len(data) > cap:
            raise ValueError('Source exceeds size limit')
        return data

def source_for_song(song):
    url = checked_url(song, 'song')
    song_id = UUID.search(urlsplit(url).path)
    for _ in range(5):
        if song_id:
            break
        try:
            html = fetch(url, 3_000_000, 'text/html').decode('utf-8', 'replace')
            m = re.search(r'(?:suno\.com/song/|"id"\s*:\s*")([0-9a-f-]{36})', html, re.I)
            song_id = UUID.fullmatch(m.group(1)) if m else None
            break
        except HTTPError as exc:
            if exc.code not in (301, 302, 303, 307, 308):
                raise ValueError('Suno share link unavailable') from exc
            url = checked_url(urljoin(url, exc.headers.get('Location', '')), 'song')
            song_id = UUID.search(urlsplit(url).path)
    if not song_id:
        raise ValueError('Suno song ID unavailable')
    data = json.loads(fetch(f'https://studio-api.prod.suno.com/api/clip/{song_id.group(0)}', 400_000))
    clip = data.get('clip', data)
    if clip.get('is_public') is False or clip.get('is_private') is True:
        raise ValueError('Track is not publicly available')
    duration = float(clip.get('metadata', {}).get('duration') or clip.get('duration') or 0)
    if not 0 < duration <= MAX_DURATION:
        raise ValueError('Alignment supports public songs of up to 10 minutes with known duration')
    audio = clip.get('audio_url') or clip.get('audioUrl')
    if not isinstance(audio, str):
        raise ValueError('Suno did not expose an unencrypted public audio file')
    return checked_url(audio, 'audio'), duration

def normalized(text):
    return ''.join(c for c in unicodedata.normalize('NFKC', text).casefold() if c.isalnum())

def align_lines(lyrics, words, duration):
    """Align authorized lyric characters with ASR word timestamps. Refuse low matches.
    A line with no matched characters uses interpolation only when surrounded by anchors.
    Word timing is emitted only when every token in a line has a matched timestamp.
    """
    lines = [re.sub(r'\[[^\]]*\]', '', line).strip() for line in lyrics.splitlines()]
    lines = [line for line in lines if normalized(line)][:500]
    if not lines:
        raise ValueError('No usable lyrics')
    ref, spans = '', []
    for line in lines:
        start = len(ref)
        ref += normalized(line)
        spans.append((start, len(ref)))
    transcript, times = '', []
    for word in words:
        token = normalized(word['text'])
        if not token:
            continue
        transcript += token
        times.extend([max(0.0, min(duration, float(word['at']))) for _ in token])
    if not transcript or len(ref) > 16000 or len(transcript) > 30000:
        raise ValueError('Insufficient or oversized transcript')
    matches = difflib.SequenceMatcher(None, ref, transcript, autojunk=False).get_matching_blocks()
    indices = {}
    for a, b, n in matches:
        for i in range(n):
            indices[a+i] = times[b+i]
    if len(indices) / max(1, len(ref)) < .55:
        raise ValueError('Low lyric/transcript agreement; use manual LRC')
    result, anchors = [], []
    for i, (start, end) in enumerate(spans):
        matched = [indices[j] for j in range(start, end) if j in indices]
        at = min(matched) if matched else None
        if at is not None:
            anchors.append(i)
        row = {'at': at, 'text': lines[i]}
        # For whitespace-delimited languages, preserve original punctuation.
        tokens = re.findall(r'\S+', lines[i]); cursor = start; timed = []
        for token in tokens:
            norm = normalized(token); stop = cursor+len(norm)
            found = [indices[j] for j in range(cursor, stop) if j in indices]
            cursor = stop
            if not found:
                timed = []; break
            timed.append({'at': min(found), 'text': token})
        if timed and at is not None:
            row['words'] = timed
        result.append(row)
    if len(anchors)/len(lines) < .6:
        raise ValueError('Too few lyric lines aligned; use manual LRC')
    for i, row in enumerate(result):
        if row['at'] is None:
            prev = max((j for j in anchors if j < i), default=-1)
            nxt = min((j for j in anchors if j > i), default=len(lines))
            lo = result[prev]['at'] if prev >= 0 else 0.0
            hi = result[nxt]['at'] if nxt < len(lines) else duration
            row['at'] = lo + (hi-lo)*(i-prev)/(nxt-prev)
    return result

def transcribe(song, lyrics):
    global MODEL
    audio, duration = source_for_song(song)
    source = fetch(audio, MAX_AUDIO, 'audio/*')
    with tempfile.NamedTemporaryFile(suffix='.audio') as tmp:
        tmp.write(source); tmp.flush()
        if MODEL is None:
            from faster_whisper import WhisperModel
            MODEL = WhisperModel(os.environ.get('WHISPER_MODEL', 'small'), device='cpu', compute_type='int8', cpu_threads=int(os.environ.get('WHISPER_THREADS', '2')))
        segments, _ = MODEL.transcribe(tmp.name, word_timestamps=True, vad_filter=True, beam_size=3)
        words = [{'at': w.start, 'text': w.word} for seg in segments for w in (seg.words or [])]
    return align_lines(lyrics, words, duration)

class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        self.send_json(200 if self.path == '/healthz' else 404, {'ok': self.path == '/healthz'})
    def do_POST(self):
        secret = os.environ.get('ALIGN_TOKEN','')
        if self.path != '/align':
            return self.send_json(404, {'error':'Not found'})
        if len(secret) < 32 or not hmac.compare_digest(self.headers.get('Authorization',''), 'Bearer '+secret):
            return self.send_json(401, {'error':'Unauthorized'})
        try:
            length = int(self.headers.get('Content-Length','0'))
        except ValueError:
            return self.send_json(400, {'error':'Invalid length'})
        if not 0 < length <= 80000:
            return self.send_json(413, {'error':'Invalid body size'})
        if not BUSY.acquire(blocking=False):
            return self.send_json(429, {'error':'Alignment busy'})
        try:
            data = json.loads(self.rfile.read(length)); song = data['song']; lyrics = data['lyrics']
            if not isinstance(lyrics,str) or not 0 < len(lyrics) <= 16000:
                raise ValueError('Invalid lyric length')
            self.send_json(200, {'lines':transcribe(song, lyrics)})
        except (ValueError, KeyError, TypeError, HTTPError):
            self.send_json(422, {'error':'Public audio or reliable lyric alignment unavailable'})
        except Exception:
            self.send_json(500, {'error':'Alignment failed'})
        finally:
            BUSY.release()
    def log_message(self, fmt, *args):
        # Do not log authorization tokens, songs or lyrics.
        pass

if __name__ == '__main__':
    if len(os.environ.get('ALIGN_TOKEN','')) < 32:
        raise SystemExit('Set ALIGN_TOKEN to a private random secret of at least 32 characters')
    ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8080'))),Handler).serve_forever()
