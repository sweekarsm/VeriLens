"""In-memory per-job SSE event bus with replay buffer to eliminate race conditions."""

from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, AsyncIterator


@dataclass
class JobEventStream:
    history: list[dict[str, Any]] = field(default_factory=list)
    subscribers: list[asyncio.Queue[dict[str, Any] | None]] = field(default_factory=list)
    closed: bool = False


class ForensicEventBus:
    """Publishes real-time pipeline events (provenance_done, model_progress, heatmap_ready, complete)."""

    def __init__(self) -> None:
        self._streams: dict[str, JobEventStream] = defaultdict(JobEventStream)

    async def publish(self, job_id: str, event: str, data: dict[str, Any]) -> None:
        stream = self._streams[job_id]
        payload = {"event": event, "data": json.dumps(data)}
        stream.history.append(payload)
        for q in list(stream.subscribers):
            await q.put(payload)
        if event in {"complete", "error"}:
            stream.closed = True
            for q in list(stream.subscribers):
                await q.put(None)

    async def subscribe(self, job_id: str) -> AsyncIterator[dict[str, Any]]:
        stream = self._streams[job_id]
        queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

        # Replay already-emitted events first so fast jobs never miss SSE frames
        for item in stream.history:
            yield item

        if stream.closed:
            return

        stream.subscribers.append(queue)
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield item
        finally:
            if queue in stream.subscribers:
                stream.subscribers.remove(queue)

    def clear(self, job_id: str) -> None:
        self._streams.pop(job_id, None)
