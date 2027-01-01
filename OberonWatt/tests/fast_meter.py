"""Simulate Gamescope frames without a compositor or hardware access."""
import asyncio
import logging
from pathlib import Path
import sys
import types
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.modules["decky"] = types.SimpleNamespace(logger=logging.getLogger())
import main

APP = 3764200


async def run():
    p = main.Plugin()
    p.caps = {1: 1}
    p.seen = 42
    assert "reason" in await p.sample_fast(APP)
    m = p.scope = main.ScopeMeter(APP)
    m.poll = 7
    with patch.object(main.time, "monotonic", return_value=100), \
         patch.object(main, "scope_load", side_effect=AssertionError), \
         patch.object(main, "read_frames", side_effect=AssertionError):
        for rate in (10, 12, 15, 20, 24, 30, 40, 45, 48, 50, 60, 90, 120):
            m.frames.clear()
            for i in range(-rate, 1):
                m.feed(round(1e9 / rate), 100 + i / rate)
            sample = await p.sample_fast(APP)
            expected = dict(source=m.source, stamp=100000, fps=rate,
                            p95=round(1000/rate, 2), gpuLoad=None)
            assert sample == {**expected, "control":expected}, sample
            assert "reason" in m._window(100, 2.5, 25, .50)
        for app in (0, 769, True, "123", APP+1):
            assert "reason" in await p.sample_fast(app)
        # Show a 60 -> 20 drop after 250 ms, without shortening the
        # 500 ms interval used for control. No warm-up in the slow path.
        m.frames.clear()
        for i in range(-180, 1):
            m.feed(16666667, 99.75+i/60)
        for i in range(1, 6):
            m.feed(50000000, 99.75+i/20)
        sample = await p.sample_fast(APP)
        assert sample["fps"] == 20 and sample["control"]["fps"] == 40
        assert sample["stamp"] == sample["control"]["stamp"]
        assert m._window(100, 2.5, 25, .50)["fps"] == 56
        m.frames.clear()
        for i in range(-5, 1):
            m.feed(50000000, 100+i/20)
        sample = await p.sample_fast(APP)
        assert sample["fps"] == 20 and "reason" in sample["control"]
        m.frames.clear()
        for i in range(-180, 1):
            m.feed(16666667, 99.5+i/60)
        for i in range(1, 16):
            m.feed(33333333, 99.5+i/30)
        assert (await p.sample_fast(APP))["fps"] == 30
        assert p.seen == 42 and m.poll == 7
        assert m.read()["fps"] == 54 and m.poll == 100
        p.caps = {}
        assert "reason" in await p.sample_fast(APP)
        p.auto_return = 0
        assert (await p.sample_fast(APP))["fps"] == 30
        p.closing = True
        assert "reason" in await p.sample_fast(APP)
        p.closing = False
        m.task = asyncio.get_running_loop().create_future()
        m.task.set_result(None)
        assert "reason" in await p.sample_fast(APP)
        m.task = None
        with patch.object(main.time, "monotonic", return_value=100.3):
            sample = await p.sample_fast(APP)
            assert "reason" in sample and "reason" in sample["control"]
            assert m.read()["fps"] == 54
        m.frames.clear()
        for i in range(-30, 1):
            m.feed(16666667, 100+i/30)
        sample = await p.sample_fast(APP)
        assert "fehlende" in sample["reason"] and "fehlende" in sample["control"]["reason"]
        m.feed(300000000, 100)
        assert "reason" in await p.sample_fast(APP)
        assert p.seen == 42
    print("Fast Gamescope snapshots OK")


asyncio.run(run())
