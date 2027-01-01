import asyncio,logging,sys,tempfile,types
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    with tempfile.TemporaryDirectory() as d:
        cpu=main.CPU=Path(d)
        main.LOCK=cpu/"lock"
        main.POLICY=cpu/"state"
        (cpu/"policy0").mkdir()
        gov=cpu/"policy0/scaling_governor"
        gov.write_text("oberon")
        boost=cpu/"boost"
        boost.write_text("1")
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
        assert "error" in await p.sync_budget(0,True,True,"yes")
        await p.sync_budget(110,True,True)
        r=await p.sync_budget(110,True,True,True)
        assert r["paused"] and not r["boost"] and watts==110
        assert (await p.sync_budget(110,True,True))["boost"] and watts==110
        await p.sync_budget(110,True,True,True)
        assert (await p.sync_budget(0,False))["boost"] and watts==173
        boost.write_text("0")
        await p.sync_budget(0,True,True,True)
        assert not (await p.sync_budget(0,False))["boost"]
        boost.write_text("1")
        gov.write_text("schedutil")
        assert "error" in await p.sync_budget(0,True,True,True)
        assert boost.read_text()=="1"
        gov.write_text("oberon")
        assert "1/2" in (await p.sync_budget(0,True,True,True))["error"]
        assert boost.read_text()=="1"
        p.healthy_since-=3
        await p.sync_budget(0,True,True,True)
        assert boost.read_text().strip()=="0"
        await p._unload()
        assert boost.read_text().strip()=="1"
    print("boost OK")
asyncio.run(run())
