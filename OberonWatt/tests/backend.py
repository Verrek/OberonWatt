import sys, asyncio, types, logging
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    watts=150
    calls=[]
    ready=1
    async def fake(*args):
        nonlocal watts
        if args==("raw",):
            return f"requested_graphics_allowance_mw {watts*1000}\noberon_governor 1\nfaulted 0\nsuspended 0\npower_policy_active {ready}\nowner boost\ngpu_busy_pct 99\ngfx_clock_last_mhz 1600\n"
        assert args[0]=="gpu-watts"
        watts=int(args[1])
        calls.append(watts)
    main.tuning_allowed=lambda fields: fields["power_policy_active"]=="1"
    main.perf=fake
    p=main.Plugin()
    await p._main()
    for bad in (200, 89, "110", True, None, -1):
        assert "error" in await p.sync_budget(bad,True)
    assert not calls
    assert (await p.sync_budget(110, True))["base"]==150
    await p.sync_budget(110,False)
    await p.sync_budget(110,True)
    assert calls==[110]
    await p.sync_budget(130, False)
    await p.sync_budget(0,False)
    assert calls==[110,130,150]
    ready=0
    assert "error" in await p.sync_budget(90,True)
    ready=1
    await p.sync_budget(90,True)
    watts=173
    await p.sync_budget(0,True)
    assert watts==173
    await p.sync_budget(110,True)
    await p._unload()
    assert watts==173
    p=main.Plugin()
    await p._main()
    await p.sync_budget(110,True)
    p.seen-=30
    await asyncio.sleep(5.2)
    assert watts==173
    await p._unload()
    print("backend OK")
asyncio.run(run())
