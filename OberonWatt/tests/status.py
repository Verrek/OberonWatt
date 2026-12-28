import sys, types, logging, asyncio, tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    with tempfile.TemporaryDirectory() as tmp:
        main.CPU=Path(tmp)
        main.POLICY=Path(tmp)/"clock_policy"
        main.tuning_allowed=lambda fields: True
        status="requested_graphics_allowance_mw 110000\nowner boost\nfaulted 0\nsuspended 0\noberon_governor 1\n"
        calls=[]
        async def fake(*args):
            calls.append(args)
            assert args==("raw",)
            raise main.ReadTimeout("timeout")
        main.perf=fake
        p=main.Plugin()
        await p._main()
        assert "error" in await p.sync_budget(110,False)
        assert not p.blocked
        main.POLICY.write_text(status)
        assert (await p.sync_budget(110,False))["watts"]==110
        for i in range(10):
            assert (await p.sync_budget(110,True))["owner"]=="boost"
        assert calls==[("raw",)]
        await p._unload()
        print("status OK")
asyncio.run(run())
