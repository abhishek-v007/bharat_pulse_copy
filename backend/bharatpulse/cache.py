"""TTL cache with request coalescing.

If twenty people open the same place at once, only the first request does the
work. The other nineteen await the same task and share its result.
"""

import asyncio
import time
from collections.abc import Awaitable, Callable, Hashable
from typing import Any

from cachetools import TLRUCache


class AsyncTTLCache:
    def __init__(self, maxsize: int, timer: Callable[[], float] = time.monotonic):
        # Each entry is (value, ttl_seconds), so results can have their own lifetime.
        self._store = TLRUCache(
            maxsize=maxsize, ttu=lambda _key, entry, now: now + entry[1], timer=timer
        )
        self._running: dict[Hashable, asyncio.Task] = {}

    async def get_or_create(
        self,
        key: Hashable,
        factory: Callable[[], Awaitable[Any]],
        ttl: Callable[[Any], float],
    ) -> tuple[Any, bool]:
        """Return (value, was_cached). Failures are never cached."""
        entry = self._store.get(key)
        if entry is not None:
            return entry[0], True

        task = self._running.get(key)
        shared = task is not None
        if task is None:

            async def run() -> Any:
                try:
                    value = await factory()
                    self._store[key] = (value, ttl(value))
                    return value
                finally:
                    self._running.pop(key, None)

            task = asyncio.create_task(run())
            self._running[key] = task
        # shield: one visitor closing their tab must not cancel everyone's request.
        return await asyncio.shield(task), shared
