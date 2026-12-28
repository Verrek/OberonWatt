"""Use an isolated executable substitute, never the system ps5-perf."""
import asyncio,logging,sys,tempfile,types
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    with tempfile.TemporaryDirectory() as tmp:
        main.POLICY=Path(tmp)/"missing"
        path=Path(tmp)/"mock"
        path.write_text("""#!/bin/sh
set -eu
[ "$LC_ALL" = C ]
case "$1" in
raw) printf 'requested_graphics_allowance_mw 110000\\noberon_governor 1\\nfaulted 0\\nsuspended 0\\npower_policy_active 1\\nowner boost\\ngfx_clock_last_mhz 1600\\ngpu_busy_pct 98\\n' ;;
gpu-watts) sleep 1.6; echo "$2" ;;
slow) sleep 20 ;;
*) exit 7 ;;
esac
""")
        path.chmod(0o700)
        delegate=asyncio.create_subprocess_exec
        async def stub(exe,*args,**kwargs):
            assert exe=='/usr/bin/ps5-perf'
            return await delegate(str(path),*args,**kwargs)
        with patch.object(main.os,'access',return_value=True),patch.object(asyncio,'create_subprocess_exec',stub):
            state=await main.read_state()
            assert state['watts']==110 and state['busy']=='98'
            assert await main.perf('gpu-watts','110')=='110'
            for action,expected in [('bad','Fehler'),('slow','Zeitüberschreitung')]:
                try:
                    await asyncio.wait_for(main.perf(action),7)
                except RuntimeError as err:
                    assert expected in str(err)
                else:
                    raise AssertionError(action)
    print("process OK")
asyncio.run(run())
