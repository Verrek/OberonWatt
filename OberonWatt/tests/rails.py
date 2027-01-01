import asyncio,logging,sys,tempfile,types
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

async def run():
    with tempfile.TemporaryDirectory() as d:
        p = main.Plugin()
        main.HWMON = Path(d)
        h = Path(d)/"hwmon1"
        h.mkdir()
        assert await p.read_rails()=={}
        for key,val in {"name":"oberon_rails","power1_label":"GFX","power2_label":"CPU",
                        "power1_input":"79200000","power2_input":"24700000"}.items():
            (h/key).write_text(val)
        assert await p.read_rails()=={"GFX":79.2,"CPU":24.7}
        (h/"power1_input").write_text("n/a")
        assert await p.read_rails()=={"CPU":24.7}
        (h/"power2_label").write_text("other")
        assert await p.read_rails()=={}
        (h/"power1_input").write_text("101000000")
        h2=Path(d)/"hwmon2"
        h2.mkdir()
        (h2/"name").write_text("oberon_rails")
        assert await p.read_rails()=={}
asyncio.run(run())
