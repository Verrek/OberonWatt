"""Simulate MangoHud protocol 1 over a Linux socketpair with simulated connect."""
import asyncio,logging,sys,types,os,socket
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main
from unittest.mock import patch

async def run():
    app=10000000+os.getpid()
    main.meter_home=lambda:(Path('/'),os.getuid())
    p=main.Plugin()
    p.lock=asyncio.Lock()
    p.meter=None
    p.scope=None
    p.meter_end=-2
    p.caps={1:1}
    p.closing=False
    calls=[]
    pairs=[socket.socketpair() for _ in range(3)]
    async def peer(server):
        server.setblocking(False)
        loop=asyncio.get_running_loop()
        with server:
            await loop.sock_sendall(server,b':MangoHudControlVersion=1;:DeviceName=Oberon;')
            await asyncio.sleep(.01)
            await loop.sock_sendall(server,b':MangoHudVersion=MangoHud 0.8.4;')
            data=b""
            while True:
                chunk=await loop.sock_recv(server,4096)
                if not chunk:break
                data+=chunk
                if data.count(b";")==2:break
            calls.extend([c+b";" for c in data.split(b";") if c])
            await loop.sock_sendall(server,b':LoggingFinished')
    def connect(client,addr):
        assert addr=="\0oberonwatt-"+str(app)
    tasks=[asyncio.create_task(peer(server)) for _,server in pairs[:2]]
    with patch.object(socket.socket,"connect",connect),patch.object(socket,"socket",side_effect=[cl for cl,_ in pairs]):
        for bad in (True,0,'123',769,-1,2**32):
            assert 'error' in await p.control_meter(bad,True)
        assert 'error' in await p.control_meter(app,'1')
        for _ in range(2):
            assert (await p.control_meter(app,True))['ok']
            assert (await p.control_meter(app,True))['ok']
            assert 'error' in await p.control_meter(app+1,False)
            assert (await p.control_meter(app,False))['ok']
            assert (await p.control_meter(app,False))['ok']
        assert calls==[b':logging=1;',b':logging=0;']*2,calls
        main.meter_home=lambda:(Path('/'),os.getuid()+1)
        p.meter_end=-2
        assert 'error' in await p.control_meter(app,True)
    await asyncio.gather(*tasks)
    pairs[-1][1].close()
    p.caps={}
    assert 'error' in await p.control_meter(app,True)
    print("socket_control OK")
asyncio.run(run())
