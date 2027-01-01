"""Gamescope control v6 protocol fixture. No compositor or root needed."""
import asyncio,logging,sys,types,struct,socket,time
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main
app=3764200
def words(*v):return struct.pack('='+str(len(v))+'I',*v)
async def run():
    a,b=socket.socketpair()
    reader,writer=await asyncio.open_connection(sock=a)
    server,sender=await asyncio.open_connection(sock=b)
    m=main.ScopeMeter(app)
    task=asyncio.create_task(m.stream(reader,writer))
    assert await server.readexactly(12)==words(1,12<<16|1,2)
    name=b'gamescope_control\0\0\0'
    assert len(name)==20
    sender.write(words(2,40<<16,56,18)+name+words(7))
    assert await server.readexactly(44)==words(2,44<<16,56,18)+name+words(6,3)
    for i in range(3):
        assert await server.readexactly(12)==words(3,12<<16|6,app)
        sender.write(words(3,20<<16|3,app,16666667,0))
    assert await server.readexactly(12)==words(3,12<<16|6,app)
    assert len(m.frames)==3
    sender.write(words(3,20<<16|3,app+1,16666667,0))
    try:await task
    except ValueError as exc:assert str(exc)=='app'
    else:raise AssertionError
    writer.close();sender.close()
    await writer.wait_closed();await sender.wait_closed()
    m.frames.clear()
    now=time.monotonic()
    for i in range(180):m.feed(16666667,now+(i-179)/60)
    x=m.read()
    assert x["p95"]==16.67 and x["fps"]==60,x
    m.feed(300000000,now)
    assert "reason" in m.read()
    for i in range(100):m.feed(16666667,now+(i-99)/30)
    assert "fehlende" in m.read()["reason"]
    p=main.Plugin();p.scope=p.meter=None;p.lock=asyncio.Lock()
    p.caps={1:1};p.closing=False;p.meter_end=-2
    with patch.object(main,'open_meter',side_effect=ConnectionRefusedError()):
        assert (await p.control_meter(app,True))['source']=='Gamescope'
        assert "reason" in await p.sample_frames(app+1)
        assert (await p.control_meter(app,False))['ok'] and p.scope is None
    print('Gamescope OK')
asyncio.run(asyncio.wait_for(run(),3))
