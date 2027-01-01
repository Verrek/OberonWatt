"""Simulated MangoHud CSV samples without PS5 hardware."""
import tempfile, types, sys, os, time, logging
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.modules["decky"]=types.SimpleNamespace(logger=logging.getLogger())
import main

def reject():
    try: main.read_frames(123)
    except ValueError: return
    raise AssertionError("Invalid input accepted")

with tempfile.TemporaryDirectory() as td:
    home=Path(td)
    main.meter_home=lambda:(home,os.getuid())
    log=home/'AutoEco'/'123'/'test.csv'
    log.parent.mkdir(parents=True)
    head='os,cpu\nTest,Test\nfps,frametime,gpu_load,elapsed\n'
    def frames(n,ms):
        log.write_text(head+''.join(f'{1000/ms},{ms:.5f},99,{round(i*ms*1e6)}\n' for i in range(n)))
    def message(prefix):
        try: main.read_frames(123)
        except ValueError as exc:
            assert str(exc).startswith(prefix), str(exc)
            return
        raise AssertionError("Unexpected active log")
    message("Warte")
    frames(10,20)
    reject()
    frames(16000,1000/60)
    with log.open('a') as f: f.write('60,16.')
    data=main.read_frames(123)
    assert data['fps']==60 and data['p95']==16.67 and data['gpuLoad']==99
    extra=log.with_name('other.csv')
    extra.symlink_to(log)
    assert main.read_frames(123)==data
    extra.unlink()
    extra.write_text(head)
    reject()
    extra.unlink()
    os.utime(log,(time.time()-30,)*2)
    message("Log ohne")
    summary=log.with_name('test_summary.csv')
    summary.write_text('done')
    message("Letztes Log beendet")
    fresh=log.with_name("new.csv")
    fresh.write_text(head)
    message("Messung unklar")
    fresh.unlink()
    os.utime(summary,(time.time()-50,)*2)
    message("Log ohne")
    summary.unlink()
    def series(rows, sensor=True):
        lines=[head if sensor else head.replace('gpu_load,','')]
        stamp=0
        for delta,ms,load in rows:
            stamp+=round(delta*1e6)
            field=f'{load},' if sensor else ''
            lines.append(f'{1000/ms},{ms},{field}{stamp}\n')
        log.write_text(''.join(lines))
    # 100 short frames at 35% occupy less time than 50 long frames at 95%.
    series([(10,10,35)]*101+[(30,30,95)]*50)
    assert main.read_frames(123)['gpuLoad']==95
    series([(20,20,99)]*130,False)
    assert main.read_frames(123)['gpuLoad'] is None
    for bad in (0,-5,101,'nan','inf','unknown',''):
        series([(20,20,bad)]*130)
        assert main.read_frames(123)['gpuLoad'] is None
    series([(20,20,90)]*101+[(20,20,0)]*25)
    assert main.read_frames(123)['gpuLoad']==90
    series([(20,20,90)]*100+[(20,20,0)]*26)
    assert main.read_frames(123)['gpuLoad'] is None
    good=[(20,20,93)]*150
    series(good+[(20,1601770,93)])
    fixed=main.read_frames(123)
    assert fixed['fps']==50 and fixed['p95']==20 and fixed['gpuLoad']==93
    for delta,ms in [(836,1602610),(532,532),(250,20),(20,351),(0,20),(-20,20)]:
        series(good+[(delta,ms,92)])
        reject()
    series(good+[(20,1601770,92)]*4)
    message('Messung unklar')
    series([(100,8.36,95)]*40)
    message('Messung unklar')
    series([(100,8.36,95)]*39+[(100,1601770,95)])
    message('Messung unklar')
    frames(200,20)
    assert main.read_frames(123)['fps']==50
    for row in ['60,nan,0,4000000000','60,16,0,5000000000','a,b,c,d']:
        frames(200,20)
        with log.open('a') as f:f.write(row+'\n')
        reject()
    log.unlink()
    os.mkfifo(log)
    reject()
    print('meter OK')
