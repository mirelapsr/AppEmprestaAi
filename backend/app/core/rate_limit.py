"""Limite de tentativas em janela deslizante, guardado em memória.

Vale por processo da API: com vários workers/instâncias, cada um conta à parte.
Para escalar horizontalmente, troque o armazenamento por Redis.
"""

import math
import threading
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _recent(self, key: str, window: float, now: float) -> deque[float]:
        hits = self._hits.get(key)
        if hits is None:
            return deque()
        while hits and hits[0] <= now - window:
            hits.popleft()
        if not hits:
            del self._hits[key]  # não acumula chaves antigas
        return hits

    def retry_after(self, key: str, limit: int, window: float) -> int:
        """Segundos até a próxima tentativa ser aceita; 0 se já pode tentar."""
        now = time.monotonic()
        with self._lock:
            hits = self._recent(key, window, now)
            if len(hits) < limit:
                return 0
            return max(1, math.ceil(hits[0] + window - now))

    def hit(self, key: str) -> None:
        with self._lock:
            self._hits.setdefault(key, deque()).append(time.monotonic())

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._hits.clear()
            else:
                self._hits.pop(key, None)


login_failures = SlidingWindowLimiter()
register_attempts = SlidingWindowLimiter()


def wait_message(seconds: int) -> str:
    minutes = math.ceil(seconds / 60)
    return f"{minutes} minuto{'s' if minutes > 1 else ''}"
