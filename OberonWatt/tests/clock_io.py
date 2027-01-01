"""Simulated sysfs and ps5-perf only."""
import asyncio,logging,sys,tempfile,types
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    with tempfile.TemporaryDirectory() as d:
        cpu=main.CPU=Path(d)
        gpu=main.GPU=cpu/'gpu'
        pol=cpu/'policy0'
        pol.mkdir()
        gpu.mkdir()
        main.LOCK=cpu/"lock"
        main.POLICY=cpu/"state"
        boost=cpu/"boost"
        cm=pol/"scaling_max_freq"
        gm=gpu/"max_freq"
        av=gpu/"available_frequencies"
        for k,v in {boost:1,pol/'scaling_governor':'oberon',gpu/'governor':'simple_ondemand',
                    cm:3500000,gm:2230000000,pol/'scaling_min_freq':800000,gpu/'min_freq':500000000,
                    pol/'scaling_available_frequencies':'800000 2560000 3200000',
                    av:'500000000 1625000000 2230000000'}.items():
            k.write_text(str(v))
        main.POLICY.write_text("owner host\noberon_governor 1\nfaulted 0\nsuspended 0\n")
        watts=173
        async def fake(*args):
            nonlocal watts
            if args==("raw",):
                return main.POLICY.read_text()+f"power_policy_active 1\nrequested_graphics_allowance_mw {watts*1000}\n"
            assert args[0]=="gpu-watts"
            watts=int(args[1])
        main.perf=fake
        p=main.Plugin()
        await p._main()
        def eco(): return p.sync_budget(0,True,True,False,True)
        def caps(): return int(cm.read_text()),int(gm.read_text())
        import threading
        entered=threading.Event()
        finish=threading.Event()
        original=main.wait_limit
        def delayed(*args,**kwargs):
            entered.set()
            assert finish.wait(2)
            return original(*args,**kwargs)
        with patch.object(main,'wait_limit',delayed):
            t=asyncio.create_task(eco())
            assert await asyncio.to_thread(entered.wait,1)
            assert not t.done()
            p.scope=types.SimpleNamespace(app=123,task=None,read_fast=lambda:{"fps":48})
            assert (await p.sample_fast(123))["fps"]==48
            p.scope=None
            t.cancel()
            await asyncio.sleep(.02)
            assert p.lock.locked()
            finish.set()
            try:
                await t
                raise AssertionError("Cancellation lost")
            except asyncio.CancelledError:
                pass
            assert not p.lock.locked()
        assert caps()==(2560000,1625000000)
        av.write_text("1625000000 1750000000")
        with patch.object(main,'wait_limit',side_effect=RuntimeError('timeout')), \
             patch.object(main,'rollback_switch',side_effect=main.PolicyHold('suspended',1)), \
             patch.object(main,'restore_locked',side_effect=AssertionError("unsafe restore")) as restore:
            r=await p.sync_budget(0,True,True,False,True,2560,1750)
            assert "suspended=1" in r['error'] and not restore.called
        assert p.guard_wait
        p.task.cancel()
        await asyncio.gather(p.task,return_exceptions=True)
asyncio.run(run())
