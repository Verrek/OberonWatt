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
        def host(): return p.sync_budget(0,False,False,False,True,3200,2000)
        def temporary(): return p.sync_budget(173,True,False,False,False,2560,1625,True)
        for _ in range(4):
            assert (await host())['retryable']
            assert not p.caps
        assert not (await host())['retryable']
        av.write_text('2000000000')
        assert not (await host())['retryable']
        await p.sync_budget(0,False)
        av.unlink()
        assert (await host())['retryable']
        av.write_text('2000000000')
        assert (await host())['eco'] and not p.host_retries
        # No writes or automatic retries through active protection.
        healthy=main.POLICY.read_text()+"gpu_ready 0\nboost_allowed 0\n"
        for key in ("thermal_guard_active", "thermal_recovery_active", "suspended", "oberon_governor", "owner"):
            bad=healthy.replace("owner host","owner unknown") if key=="owner" else healthy+key+(" 0\n" if key=="oberon_governor" else " 1\n")
            main.POLICY.write_text(bad)
            with patch.object(Path,"write_text",side_effect=AssertionError):
                r=await host()
                assert r["guard"] and r["retryable"] and key in r["error"]
                assert (await p.sync_budget(0,False,True,False,True))["guard"]
                try:
                    await main.release(p)
                except RuntimeError as err:
                    assert key in str(err)
                else:
                    raise AssertionError("release during hold")
            main.POLICY.write_text(healthy)
            assert "1/2" in (await host())["error"]
            assert (await host())["guard"]
            p.healthy_since-=3
            assert (await host())["eco"]
        main.POLICY.write_text(healthy+"faulted 1\n")
        assert not (await host())["retryable"]
        main.POLICY.write_text(healthy)
        assert "error" in await host()
        assert "1/2" in (await p.sync_budget(0,False))["error"]
        p.healthy_since-=3
        await p.sync_budget(0,False)
        assert (await host())["eco"]
        app=3764200
        async def disconnected(scope):
            scope.reason='disconnected'
        with patch.object(main,'open_meter',side_effect=OSError),patch.object(main.ScopeMeter,'run',disconnected):
            assert (await p.control_meter(app, True))['ok']
            old=p.scope
            await old.task
            assert (await p.sample_frames(app))['reconnect']
            assert (await p.control_meter(app,True))['ok']
            assert p.scope is not old
            await p.control_meter(app,False)
        await p.sync_budget(0,False)
        gm.write_text('1625000000')
        assert not (await host())['retryable']
        assert int(gm.read_text())==1625000000
        gm.write_text('2230000000')
        await p.sync_budget(0,False)
        for extra_poll in (False,True):
            assert (await p.sync_budget(130,True,True))['watts']==130
            assert (await host())['eco']
            p.scope=types.SimpleNamespace(app=app)
            assert (await temporary())['watts']==173
            main.POLICY.write_text(healthy+"thermal_guard_active 1\n")
            assert (await host())["guard"] and watts==173
            assert p.auto_return==130
            main.POLICY.write_text(healthy)
            assert "1/2" in (await host())["error"] and watts==173
            p.healthy_since-=3
            watts=90
            if extra_poll:
                assert 'error' in await temporary()
            else:
                assert 'error' in await host()
            assert p.auto_return is None and watts==90
            p.scope=None
            await p.sync_budget(0,False)
            assert (await host())['eco'] and watts==90
            await p.sync_budget(0,False)
            assert watts==90
        await p._unload()
        assert watts==90
    print('HOST retries, reconnect and external watt ownership OK')
asyncio.run(run())
