"""Simulated sysfs and ps5-perf only."""
import asyncio,logging,sys,tempfile,types
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

import os,csv
with tempfile.TemporaryDirectory() as d:
    home=Path(d)
    main.meter_home=lambda:(home,os.getuid())
    folder=home/"Downloads"
    folder.mkdir()
    r=[1000,"up",60,48,20.83,2560,1625,2560,1750,0,0]
    name=main.export_trace(1681430,[r]*480)
    with (folder/name).open() as f:
        rows=list(csv.reader(f))
        assert len(rows)==481 and rows[1]==list(map(str,r))
    for bad in [[],[r]*481,[[0,"=1",*r[2:]]],[[float("nan"),*r[1:]]]]:
        assert asyncio.run(main.Plugin().save_trace(1681430,bad))==""
    extended=[*r,12.1,45.6,"=formula"]
    name=main.export_trace(1681430,[extended]*960)
    with (folder/name).open() as f:
        rows=list(csv.reader(f))
        assert len(rows)==961 and rows[0][-3:]==["cpu_w","gpu_w","reason"]
        assert rows[-1][-3:]==["12.1","45.6","info =formula"]
    for bad in [[extended]*961,[extended,r],[[*r,1,1,"line\nbreak"]],[[*r,1,-1,""]]]:
        assert asyncio.run(main.Plugin().save_trace(1681430,bad))==""
    folder.rename(home/"actual")
    folder.symlink_to(home/"actual")
    assert asyncio.run(main.Plugin().save_trace(1681430,[r]))==""
