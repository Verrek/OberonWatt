import sys, asyncio, types, logging, json
from pathlib import Path
from unittest.mock import patch, mock_open
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    assert json.loads((root/'plugin.json').read_text())['flags']==['root']
    with patch('builtins.open',mock_open(read_data='Y\n')):
        assert main.tuning_allowed({'power_policy_active':'0'})
    with patch('builtins.open',mock_open(read_data='N\n')):
        assert not main.tuning_allowed({'power_policy_active':'1'})
    watts=173
    writes=[]
    fail='before'
    read_error=False
    async def fake(*args):
        nonlocal watts,read_error
        if args==('raw',):
            if read_error:
                read_error=False
                raise RuntimeError('readback unavailable')
            return f"requested_graphics_allowance_mw {watts*1000}\noberon_governor 1\nfaulted 0\nsuspended 0\npower_policy_active 1\nowner boost"
        writes.append(int(args[1]))
        if fail!='before':
            watts=int(args[1])
        if fail=='readback':
            read_error=True
        if fail:
            raise RuntimeError('write timeout')
    main.tuning_allowed=lambda fields: fields["power_policy_active"]=="1"
    main.perf=fake
    p=main.Plugin()
    await p._main()
    assert 'error' in await p.sync_budget(110, True)
    for i in range(6):
        assert 'error' in await p.sync_budget(110, False)
    assert writes==[110]
    fail=False
    watts=130
    await p.sync_budget(0,False)
    assert watts==130
    watts=173
    await p.sync_budget(110, False)
    fail='after'
    assert (await p.sync_budget(150,True))['watts']==150
    fail=False
    await p.sync_budget(0, False)
    assert watts==173
    fail='readback'
    assert 'error' in await p.sync_budget(110,True)
    fail=False
    await p.sync_budget(0,False)
    assert watts==173
    await p.sync_budget(110,True)
    watts=100
    assert 'error' in await p.sync_budget(150,True)
    assert 'error' in await p.sync_budget(150,False)
    assert watts==100
    await p.sync_budget(110,True,True)
    assert watts==110
    await p._unload()
    assert watts==100
    assert 'error' in await p.sync_budget(90,True)
    assert watts==100
    print("regression OK")
asyncio.run(run())
