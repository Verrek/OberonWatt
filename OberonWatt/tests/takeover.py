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
        cm.write_text("2327000")
        gm.write_text("1250000000")
        (pol/"scaling_available_frequencies").write_text("2327000 2560000 3200000")
        av.write_text("1250000000 1625000000 2000000000 2230000000")
        (pol/"cpuinfo_max_freq").write_text("3500000")
        def start(pair=None):
            return p.sync_budget(0,True,False,False,True,2560,1625,False,pair)
        initial=caps()
        assert "error" in await start("2327/1250")
        offer=(await start())["existing"]
        assert offer=="2327/1250" and caps()==initial and not p.caps
        gm.write_text("1625000000")
        assert "error" in await start(offer)
        assert not p.caps and caps()==(2327000,1625000000)
        gm.write_text("1250000000")
        assert (await start())["existing"]==offer
        state=main.POLICY.read_text()
        main.POLICY.write_text(state.replace("faulted 0","faulted 1"))
        assert (await start(offer))["guard"]
        assert caps()==initial and not p.caps
        await p._unload()
        main.POLICY.write_text(state)
        p=main.Plugin()
        await p._main()
        assert (await start())["existing"]==offer
        assert (await start(offer))["eco"]
        assert caps()==(2560000,1625000000)
        assert (await p.sync_budget(0,True,False,False,True,3200,2000))["eco"]
        assert caps()==(3200000,2000000000)
        await p.sync_budget(0,False)
        assert caps()==(3500000,2230000000)
        assert (await start())["eco"]
        await p._unload()
asyncio.run(run())
