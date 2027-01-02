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
        baseline=caps()
        assert 'error' in await p.sync_budget(110,True,True,False,True)
        assert 'error' in await p.sync_budget(0,True,True,False,1)
        await p.sync_budget(110,True,True)
        av.write_text('1500000000')
        assert 'error' in await eco() and watts==110 and caps()==baseline
        assert 'error' not in await p.sync_budget(110,True)
        av.write_text('1625000000')
        initial = await eco()
        assert initial['eco'] and watts==110
        assert initial["cpuSteps"] == [800, 2560, 3200] and initial["gpuSteps"] == [1625]
        assert caps()==(2560000,1625000000) and boost.read_text()=='1'
        assert (await p.sync_budget(0,False,False,False,True))['eco']
        await p.sync_budget(110,True,True)
        assert caps()==baseline and watts==110
        await eco()
        await p.sync_budget(0,False)
        assert caps()==baseline and watts==173
        orig=Path.write_text
        def fail(path,data):
            if path==gm: raise OSError("GPU write denied")
            return orig(path,data)
        with patch.object(Path,"write_text",fail):
            assert 'error' in await eco()
        assert caps()==baseline
        await p.sync_budget(0,False)
        (pol/"scaling_available_frequencies").write_text(" ".join(str(n*1000) for n in main.CPU_STEPS))
        av.write_text(" ".join(str(n*1000000) for n in main.GPU_STEPS))
        def host(c,g): return p.sync_budget(0,True,True,False,True,c,g)
        # RE9 report: 3500 MHz available only as the original CPU ceiling.
        frequencies=pol/"scaling_available_frequencies"
        normal=frequencies.read_text()
        frequencies.write_text("3200000 2560000 2327000 1969000")
        hw=pol/"cpuinfo_max_freq"
        hw.write_text("3500000")
        assert (await host(2560,1625))["cpuSteps"]==[1969,2327,2560,3200,3500]
        assert (await host(3500,2000))["eco"] and caps()==(3500000,2000000000)
        assert (await host(2560,1875))["eco"]
        hw.write_text("3200000")
        assert "error" in await host(3500,2000) and caps()==(2560000,1875000000)
        hw.write_text("3500000")
        def ignore_ceiling(path,data):
            if path==cm and int(data)==3500000: return len(data)
            return orig(path,data)
        with patch.object(Path,"write_text",ignore_ceiling),patch.object(main.time,"sleep"):
            assert "error" in await host(3500,2000)
            assert caps()==(2560000,1875000000)
        assert (await host(3500,2000))["eco"]
        await p.sync_budget(0,False)
        assert caps()==baseline
        cm.write_text("3200000")
        assert "error" in await host(3500,2000) and caps()==(3200000,2230000000)
        cm.write_text("3500000")
        frequencies.write_text(normal)
        # Temporary firmware budget must leave metering and saved wattage intact.
        await p.sync_budget(110,True,True)
        assert watts==110
        await host(3200,2000)
        p.scope=types.SimpleNamespace(app=123, read=lambda: {"reason":"collecting"})
        for _ in range(2):
            fw=await p.sync_budget(173,True,False,False,False,2560,1625,True)
            assert fw.get("watts")==173 and caps()==baseline and p.auto_return==110,fw
            assert (await p.sample_frames(123))["reason"]=="collecting"
        assert (await host(2560,1625))["eco"] and watts==110 and p.auto_return is None
        p.scope=None
        await p.sync_budget(0,False)
        assert watts==173 and caps()==baseline
        full = await host(3200,2000)
        assert full["cpuSteps"] == [800, 1280, 1600, 1829, 1969, 2327, 2560, 3200, 3500]
        assert full["gpuSteps"] == [500, 625, 750, 875, 1000, 1125, 1250, 1375, 1500, 1625, 1750, 1875, 2000]
        (pol/'scaling_min_freq').write_text('2560000')
        (gpu/'min_freq').write_text('1875000000')
        restricted = await host(3200,2000)
        assert restricted["cpuSteps"] == [2560, 3200, 3500]
        assert restricted["gpuSteps"] == [1875, 2000]
        (pol/'scaling_min_freq').write_text('800000')
        (gpu/'min_freq').write_text('500000000')
        # Fail both the change to the original CPU ceiling and the rollback.
        # A later release must still find and restore the old 3200 MHz cap.
        def fail_cpu(path,data):
            if path==cm: raise OSError("CPU rejected")
            return orig(path,data)
        with patch.object(Path,"write_text",fail_cpu):
            assert "error" in await host(3500,2000)
            assert caps()==(3200000,2230000000) and cm in p.caps and cm in p.writing
        await p.sync_budget(0,False)
        assert caps()==baseline and not p.caps and not p.writing
        for c,g in [(3500,2000),(3500,2000),(2560,1875),(3500,2000)]:
            assert (await host(c,g)).get("eco") and caps()==(c*1000,g*1000000)
        await p.sync_budget(0,False)
        assert caps()==baseline
        for c in main.CPU_STEPS:
            for g in main.GPU_STEPS:
                result=await host(c,g)
                assert result.get("cpuCap")==c and result.get("gpuCap")==g, result
                assert caps()==(c*1000,g*1000000)
        for c,g in [(2560.0,1625),(2800,1600),(3200,2250),("2560",1250),(True,1250)]:
            assert 'error' in await host(c,g)
        await host(2327,1250)
        def after(path,data):
            n=orig(path,data)
            if path==gm and int(data)==2125000000: raise OSError("after write")
            return n
        with patch.object(Path,"write_text",after):
            assert 'error' in await host(3200,2125)
        assert caps()==(2327000,1250000000)
        av.write_text("1250000000 1625000000")
        assert 'error' in await host(2560,1875)
        assert caps()==(2327000,1250000000)
        await p.sync_budget(0,False)
        assert caps()==baseline
        with patch.object(Path,"write_text",after):
            av.write_text("1625000000 2125000000")
            assert 'error' in await host(3200,2125)
        assert caps()==baseline
        from threading import Timer
        def delayed(path,data):
            if path==cm:
                Timer(.05,orig,args=(path,data)).start()
                return len(data)
            return orig(path,data)
        with patch.object(Path,"write_text",delayed):
            assert (await eco())["eco"]
            assert caps()==(2560000,1625000000)
            await p.sync_budget(0,False)
            assert caps()==baseline
        def lag(path,data):
            if path==cm: return len(data)
            return orig(path,data)
        with patch.object(Path,"write_text",lag),patch.object(main.time,'sleep'):
            assert 'error' in await eco()
        assert caps()==baseline and not p.caps
        await eco()
        gm.write_text("1500000000")
        assert 'error' in await eco()
        assert caps()==(3500000,1500000000)
        assert 'error' in await eco()
        gm.write_text("2230000000")
        boost.write_text("0")
        cm.write_text("3200000")
        assert "error" in await eco() and caps()==(3200000,2230000000)
        boost.write_text("1")
        assert "error" in await eco()
        cm.write_text("3500000")
        assert (await eco())["eco"]
        with patch.object(Path,"write_text",fail):
            assert "error" in await p.sync_budget(0,False)
        assert caps()==(3500000,1625000000)
        await p.sync_budget(0,False)
        assert caps()==baseline
        await eco()
        p.seen-=31
        await asyncio.sleep(5.2)
        assert caps()==baseline
        assert (await eco())["eco"]
        await p._unload()
        assert caps()==baseline and boost.read_text()=="1"
    print("eco OK")
asyncio.run(run())
