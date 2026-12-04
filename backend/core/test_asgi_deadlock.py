import asyncio
import subprocess
import sys
import threading
import unittest
from pathlib import Path

from asgiref.sync import ThreadSensitiveContext, async_to_sync, sync_to_async


async def _exercise_context_exit(*, cancel_request):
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

    worker_task = None

    async def request():
        nonlocal worker_task
        async with ThreadSensitiveContext():
            worker_task = asyncio.create_task(
                sync_to_async(worker, thread_sensitive=True)()
            )
            if cancel_request:
                await main_loop.create_future()
            else:
                await asyncio.to_thread(worker_entered.wait)
                # Start context shutdown before yielding to the worker's callback.
                release_worker.set()

    if cancel_request:
        request_task = asyncio.create_task(request())
        await asyncio.to_thread(worker_entered.wait)
        # Queue request cleanup before the worker can schedule its callback.
        request_task.cancel()
        release_worker.set()
        try:
            await request_task
        except asyncio.CancelledError:
            pass
        else:
            raise AssertionError("Request task did not propagate cancellation")
    else:
        await request()

    if await worker_task != "callback completed":
        raise AssertionError("Worker failed to complete its callback")


class ThreadSensitiveContextTests(unittest.TestCase):
    def test_context_exit_allows_worker_callback_on_main_loop(self):
        self._run_scenario("normal")

    def test_cancelled_request_allows_worker_callback_on_main_loop(self):
        self._run_scenario("cancellation")

    def _run_scenario(self, scenario):
        try:
            result = subprocess.run(
                [sys.executable, str(Path(__file__).resolve()), scenario],
                capture_output=True,
                text=True,
                timeout=10,
            )
        except subprocess.TimeoutExpired:
            self.fail(
                f"ThreadSensitiveContext {scenario} scenario timed out while its "
                "worker needed the main event loop to run a callback"
            )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    cancel_request = {"normal": False, "cancellation": True}[sys.argv[1]]
    asyncio.run(_exercise_context_exit(cancel_request=cancel_request))
