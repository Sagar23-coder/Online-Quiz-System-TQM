"""Request size and per-IP cost controls; in-memory limits only protect a single worker.
Production with multiple workers should use a shared gateway/Redis rate limiter.
"""
import os
import threading
import time
from collections import defaultdict, deque
from fastapi.responses import JSONResponse

MAX_BODY_BYTES = int(os.getenv("MAX_REQUEST_BODY_BYTES", str(12 * 1024 * 1024)))
MAX_UPLOAD_BYTES = int(os.getenv("MAX_IMPORT_FILE_BYTES", str(8 * 1024 * 1024)))
MAX_EXTRACTED_TEXT_CHARS = 300_000

class WindowLimiter:
    def __init__(self):
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key, limit, window=60):
        now = time.monotonic()
        with self._lock:
            recent = self._hits[key]
            while recent and recent[0] <= now - window:
                recent.popleft()
            if len(recent) >= limit:
                return max(1, int(window - (now - recent[0])))
            recent.append(now)
            # Memory hygiene: remove stale identities periodically.
            if len(self._hits) > 5000:
                for k, values in list(self._hits.items()):
                    if not values or values[-1] <= now - window:
                        self._hits.pop(k, None)
            return 0

limiter = WindowLimiter()

class SecurityRequestGuard:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        path = scope.get('path', '')
        method = scope.get('method', 'GET').upper()
        headers = {k.decode('latin-1').lower(): v.decode('latin-1') for k, v in scope.get('headers', [])}
        # Do not apply limits in test mode unless directly testing WindowLimiter.
        if os.getenv('ENVIRONMENT', 'development').lower() not in ('testing', 'test'):
            group = None
            if method == 'POST' and path in ('/api/v1/auth/register', '/api/v1/auth/login'):
                group = ('account', 20)
            elif method == 'POST' and path == '/api/v1/live/join':
                group = ('live-join', 30)
            elif method == 'POST' and '/ai/' in path:
                group = ('ai', 12)
            elif method == 'POST' and ('upload' in path or '/import/' in path):
                group = ('upload', 12)
            elif method == 'POST' and path.startswith('/api/v1/quiz/') and path.endswith('/start'):
                group = ('quiz-start', 20)
            elif path.startswith('/api/v1/attempt/'):
                group = ('attempt-ops', 180)
            elif path.startswith('/api/v1/live/') and method == 'POST':
                group = ('live-ops', 100)
            if group:
                client = scope.get('client')
                # Never trust X-Forwarded-For from a client (proxy should enforce a gateway limit).
                ip = str(client[0]) if client else 'unknown'
                retry = limiter.check(f'{group[0]}:{ip}', group[1])
                if retry:
                    return await self._error(scope, receive, send, 429, 'Too many requests.', retry)
        if method in ('POST', 'PUT', 'PATCH'):
            try:
                length = int(headers.get('content-length', '0'))
            except ValueError:
                length = MAX_BODY_BYTES + 1
            if length < 0 or length > MAX_BODY_BYTES:
                return await self._error(scope, receive, send, 413, 'Request too large.')
            # Protect against streaming/chunked uploads without Content-Length.
            total = 0
            buffered = []
            while True:
                part = await receive()
                if part['type'] == 'http.disconnect':
                    return
                total += len(part.get('body', b''))
                if total > MAX_BODY_BYTES:
                    return await self._error(scope, receive, send, 413, 'Request too large.')
                buffered.append(part.get('body', b''))
                if not part.get('more_body', False):
                    break
            body = b''.join(buffered)
            done = False
            async def replay_receive():
                nonlocal done
                if not done:
                    done = True
                    return {'type': 'http.request', 'body': body, 'more_body': False}
                # Avoid a hot loop and preserve disconnect notifications.
                return await receive()
            receive = replay_receive

        return await self.app(scope, receive, send)

    async def _error(self, scope, receive, send, code, message, retry=None):
        h = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}
        if retry:
            h['Retry-After'] = str(retry)
        return await JSONResponse({'detail': message}, status_code=code, headers=h)(scope, receive, send)
