import asyncio
import subprocess
import sys
import threading
import unittest
from pathlib import Path

from asgiref.sync import ThreadSensitiveContext, async_to_sync, sync_to_async


async def _exercise_context_exit():
    main_loop = asyncio.get_running_loop()
    worker_entered = threading.Event()
    release_worker = threading.Event()

    async def callback():
        if asyncio.get_running_loop() is not main_loop:
            raise AssertionError("Worker callback ran on a different event loop")
        return "callback completed"

    def worker():
        worker_entered.set()
        release_worker.wait()
        return async_to_sync(callback)()

    async with ThreadSensitiveContext():
        worker_task = asyncio.create_task(
            sync_to_async(worker, thread_sensitive=True)()
        )
        await asyncio.to_thread(worker_entered.wait)
        # Start context shutdown before yielding to the worker's callback.
        release_worker.set()

    if await worker_task != "callback completed":
        raise AssertionError("Worker failed to complete its callback")


class ThreadSensitiveContextTests(unittest.TestCase):
    def test_context_exit_allows_worker_callback_on_main_loop(self):
        try:
            result = subprocess.run(
                [sys.executable, str(Path(__file__).resolve())],
                capture_output=True,
                text=True,
                timeout=10,
            )
        except subprocess.TimeoutExpired:
            self.fail(
                "ThreadSensitiveContext exit timed out while its worker needed "
                "the main event loop to run a callback"
            )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    asyncio.run(_exercise_context_exit())
