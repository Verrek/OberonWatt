"""Decky backend. Fixed ps5-perf operations and verified HOST caps, never shell commands."""
import asyncio
import fcntl
from pathlib import Path
import os
import re
import time
import signal
import decky

LEVELS = (90, 110, 130, 150, 173)


class ReadTimeout(RuntimeError):
    pass


async def perf(*args):
    exe = next((p for p in ("/usr/bin/ps5-perf", "/usr/sbin/ps5-perf",
                            "/usr/libexec/ps5-perf") if os.access(p, os.X_OK)), None)
    if not exe:
        raise RuntimeError("ps5-perf fehlt in /usr/bin, /usr/sbin und /usr/libexec.")
    proc = await asyncio.create_subprocess_exec(
        exe, *args, cwd="/", start_new_session=True, env={"PATH": "/usr/sbin:/usr/bin", "LC_ALL": "C", "HOME": "/root"},
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    try:
        data, _ = await asyncio.wait_for(proc.communicate(), 5.0)
    except (asyncio.TimeoutError, asyncio.CancelledError) as err:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        try:
            await asyncio.wait_for(proc.wait(), .5)
        except asyncio.TimeoutError:
            decky.logger.warning("ps5-perf %s reagiert nach Abbruch nicht.", args[0])
        if isinstance(err, asyncio.CancelledError):
            raise
        decky.logger.warning("Zeitüberschreitung nach 5 s bei ps5-perf %s", args[0])
        if args[0] == "raw":
            raise ReadTimeout("Zeitüberschreitung bei ps5-perf raw (5 s).")
        raise RuntimeError(f"Zeitüberschreitung bei ps5-perf {args[0]} (5 s).")
    output = data.decode(errors="replace").strip()
    if proc.returncode:
        raise RuntimeError(output[-160:] or "ps5-perf meldet einen Fehler.")
    return output


class Inactive(RuntimeError):
    pass


def tuning_allowed(fields):
    try:
        with open("/sys/module/mp1/parameters/oberon_power_tuning_supported") as flag:
            return flag.read().strip() == "Y"
    except OSError:
        return fields.get("power_policy_active") == "1"


async def read_policy():
    # ps5-perf raw reads this same kernel file. Avoid a CLI startup per poll.
    try:
        raw = POLICY.read_text()
    except OSError:
        raw = ""
    if re.search(r"^requested_graphics_allowance_mw[ \t]+", raw, re.M):
        return raw
    return await perf("raw")


async def read_state():
    fields = dict(re.findall(r"^(\w+)\s+(-?[\w.-]+)$", await read_policy(), re.M))
    mw = int(fields.get("requested_graphics_allowance_mw", "-1"))
    if mw % 1000 or not 60000 <= mw <= 225000:
        raise RuntimeError("Aktuelles GPU-Budget ist nicht lesbar.")
    ok = (fields.get("oberon_governor") == "1" and fields.get("faulted") == "0"
          and fields.get("suspended") == "0" and tuning_allowed(fields))
    return {"watts": mw // 1000, "ready": ok, "owner": fields.get("owner", "?"),
            "clock": fields.get("gfx_clock_last_mhz", "–"), "busy": fields.get("gpu_busy_pct", "–")}


def clear(p):
    p.base = p.last = p.pending = p.target = None


async def transition(p, watts):
    state = await read_state()
    current = state["watts"]
    if p.pending is not None:
        # A previous write could have succeeded even though its readback failed.
        before, goal = p.pending
        p.pending = None
        if current == goal:
            p.base = before if p.base is None else p.base
            p.last = goal
        elif current != before:
            clear(p)
            if watts:
                raise RuntimeError("Budget extern geändert. Bitte Profil erneut wählen.")
    if p.last is not None and current != p.last:
        clear(p)
        if watts:
            raise RuntimeError("Budget extern geändert. Bitte Profil erneut wählen.")
    if watts:
        if not state["ready"]:
            raise Inactive("Oberon-Leistungsregelung inaktiv. ps5-perf status prüfen.")
        if current > 173:
            raise RuntimeError("Ausgangswert über 173 W. Erst auf Standard zurückstellen.")
        goal = watts
    elif p.base is not None:
        goal = p.base
    else:
        clear(p)
        p.target = 0
        return state
    if goal != current:
        p.pending = (current, goal)
        p.target = None
        # Always verify after a timeout or nonzero exit, too.
        failure = None
        try:
            await perf("gpu-watts", str(goal))
        except Exception as e:
            failure = str(e)
        state = await read_state()
        p.pending = None
        if state["watts"] != goal:
            if state["watts"] != current:
                clear(p)
            raise RuntimeError(failure or "Angefordertes Budget wurde nicht bestätigt.")
        if p.base is None:
            p.base = current
    if not watts:
        clear(p)
    else:
        p.last = goal
    p.target = watts
    return state


CPU = Path("/sys/devices/system/cpu/cpufreq")
POLICY = Path("/sys/kernel/debug/ps5_mp1/clock_policy")
LOCK = Path("/run/ps5-perf.lock")


class PolicyHold(RuntimeError):
    def __init__(self, field, value, hard=False):
        self.hard = hard
        super().__init__(f"Oberon · {field}={str(value)[:36]}")


def boost_state():
    fields = dict(re.findall(r"^(\w+)[ \t]+(\S+)[ \t]*$", POLICY.read_text(), re.M))
    boost = (CPU / "boost").read_text().strip()
    governor = (CPU / "policy0/scaling_governor").read_text().strip()
    for key in ("faulted", "suspended", "thermal_guard_active", "thermal_recovery_active"):
        value = fields.get(key, "0" if key.startswith("thermal_") else "?")
        if value != "0":
            raise PolicyHold(key, value, hard=key=="faulted" and value!="?")
    if fields.get("oberon_governor") != "1":
        raise PolicyHold("oberon_governor", fields.get("oberon_governor", "?"))
    if governor != "oberon":
        raise PolicyHold("scaling_governor", governor)
    if fields.get("owner") not in ("host", "boost"):
        raise PolicyHold("owner", fields.get("owner", "?"))
    if boost not in ("0", "1"):
        raise PolicyHold("boost", boost)
    return boost, fields["owner"]


def check_host_gate(p, require_boost=True):
    # Read-only preflight. Never enter rollback or restore a watt request
    # merely because the policy is temporarily unavailable.
    try:
        boost, _ = boost_state()
        if require_boost and boost != "1":
            return {"error": "Oberon · boost=0", "retryable": False, "guard": True}
    except (PolicyHold, OSError) as exc:
        p.healthy_since = None
        p.guard_wait = True
        hard = isinstance(exc, PolicyHold) and exc.hard
        return {"error": str(exc)[:180], "retryable": not hard, "guard": True}
    if p.guard_wait:
        now = time.monotonic()
        if p.healthy_since is None or now-p.healthy_since > 7:
            p.healthy_since = now
        if now-p.healthy_since < 2.5:
            return {"error": "Oberon · Statusprüfung 1/2", "retryable": True, "guard": True}
        p.guard_wait = False
        p.healthy_since = None
    return None


def set_pause(p, pause):
    if not pause and not p.owns_pause:
        return
    with LOCK.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        current, owner = boost_state()
        if p.owns_pause and current == "1":
            p.owns_pause = False
            if pause:
                raise RuntimeError("BOOST extern aktiviert. Profil prüfen.")
            return
        if current == "0" and owner != "host":
            raise RuntimeError("HOST noch nicht bestätigt.")
        if pause and current == "0":
            return
        goal = "0" if pause else "1"
        if pause:
            p.owns_pause = True
        (CPU / "boost").write_text(goal + "\n")
        actual, owner = boost_state()
        if actual != goal or (pause and owner != "host"):
            raise RuntimeError("BOOST-Umschaltung nicht bestätigt.")
        p.owns_pause = pause


GPU = Path("/sys/class/devfreq/ps5-gpufreq")
CPU_STEPS = (1600, 1829, 1969, 2327, 2560, 3200, 3500)
GPU_STEPS = tuple(range(1250, 2126, 125))


def cap_specs(cpu_mhz, gpu_mhz):
    cpu = CPU / "policy0"
    if set(CPU.glob("policy[0-9]*")) != {cpu}:
        raise RuntimeError("HOST braucht eine gemeinsame CPU-Policy.")
    if (GPU / "governor").read_text().strip() != "simple_ondemand":
        raise RuntimeError("HOST braucht simple_ondemand für die GPU.")
    return [(cpu, "scaling_", cpu_mhz * 1000, 3500000), (GPU, "", gpu_mhz * 1000000, 2230000000)]


def read_limit(path):
    return int(path.read_text().strip())


def wait_limit(path, goal, require_host=False):
    # cpufreq QoS notifications may schedule work after sysfs write returns.
    for attempt in range(41):
        if read_limit(path) == goal and (not require_host or boost_state()[1] == "host"):
            return
        if attempt < 40:
            time.sleep(.02)
    raise RuntimeError("Grenze oder HOST nicht bestätigt: " + str(path))


def restore_locked(p):
    # Restore GPU before CPU. Keep failed writes for a later retry.
    errors = []
    for path in reversed(list(p.caps)):
        try:
            original, limit = p.caps[path]
            current = read_limit(path)
            # Cancel a queued QoS change even if the old limit is still visible.
            # A failed switch back to the ceiling can leave the old cap
            # installed. Keep ownership until that write is confirmed.
            if (original != limit and current == limit) or current == p.writing.get(path):
                boost_state()
                path.write_text(str(original) + "\n")
                wait_limit(path, original)
            p.writing.pop(path, None)
            del p.caps[path]
        except PolicyHold:
            raise
        except Exception as e:
            errors.append(str(e))
    if errors:
        raise RuntimeError("HOST-Rückstellung offen: " + ", ".join(errors))


def restore_caps(p):
    if p.caps:
        with LOCK.open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            restore_locked(p)


class HostNotReady(RuntimeError):
    """A startup precondition that can be rechecked before any write."""


class PreviousRestored(RuntimeError):
    pass


def rollback_switch(p, previous):
    if len(previous) != 2 or boost_state() != ("1", "host"):
        return False
    for path, (baseline, old) in reversed(list(previous.items())):
        current = read_limit(path)
        attempted = p.caps[path][1]
        if current not in (old, attempted):
            return False
        if current != old or path in p.writing:
            if boost_state() != ("1", "host"):
                raise PolicyHold("owner", "changed")
            path.write_text(str(old) + "\n")
            wait_limit(path, old, require_host=True)
        p.caps[path] = (baseline, old)
        p.writing.pop(path, None)
    return all(read_limit(k) == v[1] for k,v in previous.items())


class ExistingLimits(RuntimeError):
    def __init__(self, pair):
        self.pair = pair
        super().__init__("HOST bereits begrenzt · " + pair + " MHz")


def apply_eco(p, cpu_mhz, gpu_mhz, adopt=None):
    with LOCK.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        previous = dict(p.caps) if not p.writing else {}
        try:
            boost, owner = boost_state()
            if boost != "1":
                raise RuntimeError("Zuerst BOOST-Sperre ausschalten und Universal prüfen.")
            specs = cap_specs(cpu_mhz, gpu_mhz)
            plan = {}
            steps = {}
            for folder, prefix, goal, ceiling in specs:
                path = folder / (prefix + "max_freq")
                current = read_limit(path)
                minimum = read_limit(folder / (prefix + "min_freq"))
                allowed = (folder / (prefix + "available_frequencies")).read_text().split()
                # Oberon may omit the boost ceiling from the ordinary OPP list.
                # Only allow restoring the original, observed policy maximum.
                if prefix == "scaling_" and str(ceiling) not in allowed:
                    baseline = p.caps.get(path, (current,))[0]
                    try:
                        hardware_max = read_limit(folder / "cpuinfo_max_freq")
                    except (OSError, ValueError):
                        hardware_max = None
                    if boost == "1" and baseline == hardware_max == ceiling:
                        allowed.append(str(ceiling))
                if str(goal) not in allowed and 0 <= minimum <= goal <= ceiling:
                    raise HostNotReady(f"{folder.name} {goal // (1000 if prefix else 1000000)} MHz: Taktstufe fehlt.")
                if not 0 <= minimum <= goal <= ceiling:
                    raise RuntimeError(f"{folder.name} {goal // (1000 if prefix else 1000000)} MHz: Taktstufe nicht verfügbar oder Minimum zu hoch.")
                # Automatic limits stay within ECO+ and Performance. The
                # wider manual range is still validated above as before.
                if prefix == "scaling_":
                    key, choices, unit, low, high = "cpuSteps", CPU_STEPS, 1000, 2327, 3500
                else:
                    key, choices, unit, low, high = "gpuSteps", GPU_STEPS, 1000000, 1250, 2000
                steps[key] = [n for n in choices if low <= n <= high
                              and minimum <= n * unit <= ceiling and str(n * unit) in allowed]
                if p.caps:
                    if path not in p.caps or current != p.caps[path][1] or p.writing:
                        raise RuntimeError("HOST-Limit extern geändert oder Rückstellung offen.")

                plan[path] = (current, goal, ceiling)
            if not p.caps and any(cur != top for cur, _, top in plan.values()):
                # A familiar pair alone does not establish ownership. Require
                # an explicit action bound to both live limits, under the lock.
                cpu, gpu = (entry[0] for entry in plan.values())
                pair = f"{cpu//1000}/{gpu//1000000}"
                if (owner != "host" or p.writing or cpu % 1000 or gpu % 1000000
                        or cpu//1000 not in (2327, 2560, 3200)
                        or cpu//1000 not in steps["cpuSteps"]
                        or gpu//1000000 not in steps["gpuSteps"]):
                    raise RuntimeError("HOST braucht 3500/2230 MHz als Ausgangsgrenzen.")
                if adopt != pair:
                    raise ExistingLimits(pair)
                if (boost_state() != ("1", "host") or
                        any(read_limit(k) != v[0] for k, v in plan.items())):
                    raise RuntimeError("Grenze extern geändert.")
                # The user selected standard release limits explicitly.
                # On a failed switch try to roll back to the observed pair.
                previous = {k: (v[2], v[0]) for k, v in plan.items()}
                p.caps.update(previous)
            elif adopt is not None:
                raise RuntimeError("Grenze extern geändert.")
            # Switch between HOST profiles without opening a temporary BOOST window.
            for path, (current, goal, ceiling) in plan.items():
                if read_limit(path) != current:
                    raise RuntimeError("Grenze extern geändert.")
                p.caps.setdefault(path, (ceiling, goal))
                if current != goal:
                    p.writing[path] = current
                    p.caps[path] = (ceiling, goal)
                    if boost_state()[0] != "1":
                        raise PolicyHold("boost", "0")
                    path.write_text(str(goal) + "\n")
                    wait_limit(path, goal, require_host=True)
                    p.writing.pop(path, None)
            boost, owner = boost_state()
            if owner != "host" or any(read_limit(k) != v[1] for k,v in p.caps.items()):
                raise RuntimeError("ECO im HOST-Modus nicht bestätigt.")
            return {"eco": True, "owner": owner, "boost": boost == "1",
                    "cpuCap": cpu_mhz, "gpuCap": gpu_mhz, **steps}
        except PolicyHold:
            # Never initiate rollback writes while the kernel signals protection.
            raise
        except Exception as error:
            if previous and tuple(v[1] for v in previous.values()) != (cpu_mhz*1000, gpu_mhz*1000000):
                try:
                    restored = rollback_switch(p, previous)
                except PolicyHold:
                    raise
                except Exception:
                    restored = False
                if restored:
                    raise PreviousRestored(f"Vorheriges HOST-Profil aktiv. {error}") from error
            restore_locked(p)
            raise


async def clock_io(fn, *args):
    # Caller owns the plugin lock. Keep it until the worker has stopped,
    # even if Decky cancels the RPC while the driver confirms a limit.
    task = asyncio.create_task(asyncio.to_thread(fn, *args))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        while not task.done():
            try:
                await asyncio.shield(task)
            except asyncio.CancelledError:
                continue
            except Exception:
                break
        if not task.cancelled():
            task.exception()
        raise


async def release(p):
    if p.guard_wait or p.caps or p.auto_return is not None:
        hold = check_host_gate(p, require_boost=False)
        if hold:
            raise RuntimeError(hold["error"])
    p.auto_return = None
    await clock_io(restore_caps, p)
    await release_profile(p)


async def release_profile(p):
    try:
        if p.last is not None or p.pending is not None:
            await transition(p, 0)
    finally:
        set_pause(p, False)
        p.paused = False


async def watchdog(p):
    while True:
        await asyncio.sleep(5)
        if time.monotonic() - p.seen <= 25:
            continue
        async with p.lock:
            if p.closing:
                return
            if time.monotonic() - p.seen > 25 and getattr(p, "scope", None):
                await p.scope.stop()
                p.scope=None
            if time.monotonic() - p.seen > 25 and (p.caps or p.owns_pause or p.last is not None or p.pending is not None):
                try:
                    await release(p)
                except Exception as e:
                    decky.logger.warning("Rückkehr zum Ausgangswert: %s", e)


# Read a bounded tail of a single, fresh, user-owned MangoHud log. No path
# from the UI is accepted. Pin regular files before opening them for reading.
import contextlib
import math
import pwd
import stat

def meter_home():
    user = pwd.getpwnam("ps5")
    return Path(user.pw_dir), user.pw_uid

def read_frames(app):
    home, uid = meter_home()
    now = time.time()
    with contextlib.ExitStack() as stack:
        def pin(name, flags, parent=None):
            fd = os.open(name, flags | os.O_CLOEXEC, dir_fd=parent)
            stack.callback(os.close, fd)
            return fd
        folder = pin(home, os.O_DIRECTORY | os.O_NOFOLLOW)
        for part in ("AutoEco", str(app)):
            folder = pin(part, os.O_DIRECTORY | os.O_NOFOLLOW, folder)
            if os.fstat(folder).st_uid != uid:
                raise ValueError("Ordner gehört nicht ps5.")
        chosen = None
        logs = {}
        with os.scandir(folder) as entries:
            for index, entry in enumerate(entries):
                if index >= 256:
                    raise ValueError("Messordner zu voll. Alte Logs verschieben.")
                if not entry.name.endswith(".csv"):
                    continue
                try:
                    info = entry.stat(follow_symlinks=False)
                except FileNotFoundError:
                    continue
                if (stat.S_ISREG(info.st_mode) and info.st_uid == uid
                        and info.st_nlink == 1 and info.st_mtime <= now + .5):
                    logs[entry.name] = info
        latest = None
        for name, info in logs.items():
            if name.endswith("_summary.csv"):
                continue
            if latest is None or info.st_mtime_ns > logs[latest].st_mtime_ns:
                latest = name
            summary = logs.get(name[:-4] + "_summary.csv")
            if summary and summary.st_size and summary.st_mtime_ns >= info.st_mtime_ns:
                continue
            if now - info.st_mtime <= 2:
                if chosen is not None:
                    raise ValueError("Mehrere aktive Logs. Messung pausiert.")
                chosen = name
        if not chosen:
            if latest is None:
                raise ValueError("Warte auf aktuelles MangoHud-Log.")
            summary = logs.get(latest[:-4] + "_summary.csv")
            if summary and summary.st_size and summary.st_mtime_ns >= logs[latest].st_mtime_ns:
                raise ValueError("Letztes Log beendet · Stoppen, dann „Automatisch regeln“ wählen.")
            raise ValueError("Log ohne neue Daten · Warte auf Aufnahme.")
        try:
            ref = pin(chosen, os.O_PATH | os.O_NOFOLLOW, folder)
        except FileNotFoundError:
            raise ValueError("Log nicht verfügbar.") from None
        st = os.fstat(ref)
        if (not stat.S_ISREG(st.st_mode) or st.st_uid != uid or st.st_nlink != 1
                or not -0.5 <= now-st.st_mtime <= 2):
            raise ValueError("Log nicht verfügbar.")
        fd = pin(f"/proc/self/fd/{ref}", os.O_RDONLY | os.O_NONBLOCK)
        start = max(0, st.st_size-262144)
        head = os.pread(fd, 8192, 0)
        data = os.pread(fd, st.st_size-start, start)
    header = next((line.lower().strip().split(b',') for line in head.splitlines()
                   if line.lower().startswith(b'fps,frametime,')), [])
    if not header or b'elapsed' not in header:
        raise ValueError("Warte auf MangoHud-Einzelbilder.")
    elapsed = header.index(b'elapsed')
    gpu = header.index(b'gpu_load') if b'gpu_load' in header else None
    values = []
    loads = []
    covered = repairs = 0
    end = pending = None
    for line in reversed(data.split(b'\n')[int(start>0):-1]):
        if not line.strip():
            continue
        if line.lower().startswith(b'fps,'):
            break
        row = line.split(b',')
        if len(row) <= elapsed:
            raise ValueError("CSV unvollständig.")
        stamp = int(row[elapsed])
        if not 0 <= stamp < 10**17:
            raise ValueError("Unterbrochene Messung.")
        if end is None:
            end = stamp
        else:
            # A row's frame ends at its elapsed timestamp. Pair it with
            # the preceding timestamp before deciding whether to repair it.
            last, frame = pending
            delta = last - stamp
            if not 0 < delta < 250_000_000:
                raise ValueError("Unterbrochene Messung.")
            ms = float(frame[1])
            if not math.isfinite(ms) or ms <= 0:
                raise ValueError("Hänger oder Messlücke.")
            if ms >= 10_000:
                # Occasional timer spikes in MangoHud. Never infer the
                # entire series from elapsed: sampled logs are not frames.
                ms = delta / 1e6
                repairs += 1
            elif ms >= 250:
                raise ValueError("Hänger oder Messlücke.")
            values.append(ms)
            if gpu is not None and gpu < len(frame):
                try:
                    load = float(frame[gpu])
                except ValueError:
                    load = 0
                if 0 < load <= 100:
                    loads.append((load, delta))
                    covered += delta
            duration = (end-stamp)/1e6
            if duration >= 2500:
                break
        pending = stamp, row
    else:
        raise ValueError("Sammle Einzelbilder …")
    if (len(values)<25 or duration<2500 or abs(sum(values)-duration)>duration*.12
            or repairs > 3 or repairs * 20 > len(values)):
        raise ValueError("Messung unklar. log_interval=0 prüfen.")
    # Weight by time, so high-FPS bursts do not dominate GPU telemetry.
    gpu_load = None
    if covered * 5 >= (end-stamp) * 4:
        cumulative = 0
        for load, delta in sorted(loads):
            cumulative += delta
            if 2 * cumulative >= covered:
                gpu_load = load
                break
    return dict(source=str(st.st_ino), stamp=end//1000000, gpuLoad=gpu_load,
                fps=round(1000*len(values)/duration,2),
                p95=round(sorted(values)[math.ceil(.95*len(values))-1],2))


import socket
import struct


class PeerMismatch(Exception):
    pass


def open_meter(app):
    # MangoHud 0.8.4 src/control.cpp. Only the dedicated per-game endpoint.
    _, uid = meter_home()
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.settimeout(1.2)
        sock.connect("\0oberonwatt-" + str(app))
        _, peer, _ = struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        if peer != uid:
            raise PeerMismatch()
        deadline = time.monotonic() + 1.2
        hello = b""
        while (b":MangoHudVersion=" not in hello or not hello.endswith(b";")) and len(hello) < 4096:
            sock.settimeout(max(.01, deadline-time.monotonic()))
            part = sock.recv(4096-len(hello))
            if not part or time.monotonic() > deadline:
                raise TimeoutError
            hello += part
        if not (hello.startswith(b":MangoHudControlVersion=1;:DeviceName") and
                b":MangoHudVersion=" in hello and hello.endswith(b";")):
            raise ValueError("MangoHud-Protokoll nicht erkannt.")
        sock.settimeout(.75)
        sock.sendall(b":logging=1;")
        return sock
    except BaseException:
        sock.close()
        raise


def close_meter(sock):
    with sock:
        try:
            sock.settimeout(.75)
            sock.sendall(b":logging=0;")
            data = b""
            deadline = time.monotonic()+.75
            while len(data)<4096 and time.monotonic()<deadline:
                part = sock.recv(4096-len(data))
                if not part:
                    break
                data += part
                if b":LoggingFinished" in data:
                    return True
        except OSError:
            pass
    return False


# Minimal Wayland client for Valve's protocol/gamescope-control.xml v6.
# Only get_registry, bind and request_app_performance_stats are sent.
from collections import deque


def wl_packet(obj, opcode, payload=b""):
    return struct.pack("=II", obj, ((len(payload)+8)<<16)|opcode) + payload


async def wl_event(reader):
    obj, word = struct.unpack("=II", await reader.readexactly(8))
    size = word >> 16
    if size < 8 or size % 4 or (obj == 1 and word & 65535 == 0):
        raise ValueError("Wayland")
    return obj, word & 65535, await reader.readexactly(size-8)


def scope_load():
    # Optional instantaneous hint, not a measurement of electrical power.
    try:
        m = re.search(r"^gpu_busy_pct[ \t]+([0-9]{1,3})[ \t]*$", POLICY.read_text(), re.M)
        if m and 0 < int(m[1]) <= 100:
            return int(m[1])
    except OSError:
        pass
    return None


class ScopeMeter:
    def __init__(self, app):
        self.app = app
        self.frames = deque(maxlen=1500)
        self.reason = "Gamescope · Verbinde …"
        self.task = None
        self.source = "gs-"+str(time.monotonic_ns())
        self.poll = time.monotonic()

    def feed(self, ns, now):
        if not 1000000 <= ns < 250000000 or (self.frames and now-self.frames[-1][0] > .30):
            self.frames.clear()
            self.reason = "Gamescope · Messlücke"
            return
        self.frames.append((now, ns))
        self.reason = "Gamescope · Sammle Bildzeiten …"

    def read(self):
        now = self.poll = time.monotonic()
        return self._window(now, 2.5, 25, .50)

    def read_fast(self):
        # One snapshot, two independently validated windows. A preview
        # must neither keep an abandoned capture alive nor drive the controller.
        now = time.monotonic()
        preview = self._window(now, .25, 3, .25)
        preview["control"] = self._window(now, .5, 5, .25)
        return preview

    def _window(self, now, duration, minimum, max_age):
        if not self.frames:
            return {"reason":self.reason}
        last = self.frames[-1][0]
        if now-last > max_age:
            return {"reason":"Gamescope · Keine aktuellen Bilder für App "+str(self.app)}
        intervals = []
        for stamp, ns in reversed(self.frames):
            if last-stamp >= duration:
                break
            intervals.append(ns)
        else:
            return {"reason":self.reason}
        # A request is good for one presentation only. Detect missed frames
        # and queued bursts instead of treating partial samples as reliable.
        span = last-stamp
        total = sum(intervals)/1e9
        if len(intervals)<minimum or abs(total-span)>span*.08:
            return {"reason":"Gamescope · Zu viele fehlende Bildzeiten"}
        return dict(source=self.source, stamp=int(last*1000),
                    fps=round(len(intervals)/total,2),
                    p95=round(sorted(intervals)[math.ceil(.95*len(intervals))-1]/1e6,2),
                    gpuLoad=None)

    async def bind(self, reader, writer):
        writer.write(wl_packet(1,1,struct.pack("=I",2)))
        await writer.drain()
        for _ in range(512):
            obj, op, data = await wl_event(reader)
            if (obj,op)!=(2,0) or len(data)<12:
                continue
            name, n = struct.unpack_from("=II",data)
            if n!=18 or data[8:8+n]!=b"gamescope_control\0" or len(data)!=32:
                continue
            if struct.unpack_from("=I",data,28)[0]<6:
                raise ValueError("version")
            writer.write(wl_packet(2,0,data[:28]+struct.pack("=II",6,3)))
            await writer.drain()
            return
        raise ValueError("registry")

    async def stream(self,reader,writer):
        await asyncio.wait_for(self.bind(reader,writer),2)
        self.reason = "Gamescope · Warte auf App "+str(self.app)
        query = wl_packet(3,6,struct.pack("=I",self.app))
        while True:
            writer.write(query)
            await writer.drain()
            for _ in range(256):
                obj, op, data = await wl_event(reader)
                if (obj,op)!=(3,3):
                    continue
                if len(data)!=12:
                    raise ValueError("size")
                app,lo,hi=struct.unpack("=III",data)
                if app!=self.app:
                    raise ValueError("app")
                now=time.monotonic()
                self.feed((hi<<32)|lo,now)
                if now-self.poll>25:
                    return
                break
            else:
                raise ValueError("events")
            if len(self.frames)%128==0:
                await asyncio.sleep(.001)

    async def run(self):
        writer=None
        try:
            _,uid=meter_home()
            paths=[p for p in Path(f"/run/user/{uid}").glob("gamescope-*")
                   if re.fullmatch(r"gamescope-[0-9]+",p.name) and p.is_socket()
                   and not p.is_symlink() and p.stat().st_uid==uid]
            if len(paths)!=1:
                self.reason="Gamescope · Mehrere Sitzungen" if paths else "Gamescope · Kein Socket im Game Mode"
                return
            reader,writer=await asyncio.wait_for(asyncio.open_unix_connection(str(paths[0])),2)
            peer=writer.get_extra_info("socket").getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12)
            if struct.unpack("3i",peer)[1]!=uid:
                raise PermissionError
            await self.stream(reader,writer)
        except (ValueError,asyncio.TimeoutError):
            self.reason="Gamescope · Steuerprotokoll v6 nicht verfügbar"
        except (OSError,KeyError,asyncio.IncompleteReadError):
            self.reason="Gamescope · Verbindung fehlt oder beendet"
        finally:
            self.frames.clear()
            if writer:
                writer.close()

    async def stop(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task,return_exceptions=True)


HWMON = Path("/sys/class/hwmon")


def rail_snapshot():
    # A missing rail is unknown. Never substitute a budget or rejected sample.
    candidates = []
    for path in HWMON.glob("hwmon*"):
        try:
            if (path / "name").read_text().strip() == "oberon_rails":
                candidates.append(path)
        except OSError:
            continue
    if len(candidates) != 1:
        return {}
    result = {}
    for number, label in ((1, "GFX"), (2, "CPU")):
        try:
            prefix = f"power{number}_"
            if (candidates[0] / (prefix+"label")).read_text().strip().upper() != label:
                continue
            uw = int((candidates[0] / (prefix+"input")).read_text())
            if 0 < uw <= 500000000:
                result[label] = round(uw / 1000000, 1)
        except (OSError, ValueError):
            continue
    return result


def export_trace(app, rows):
    import csv
    import secrets
    if type(app) is not int or not 0 < app < 4294967295 or app == 769:
        raise ValueError()
    if type(rows) is not list or not 1 <= len(rows) <= 960:
        raise ValueError()
    width=len(rows[0]) if type(rows[0]) is list else 0
    if width not in (11,14) or (width==11 and len(rows)>480):
        raise ValueError()
    for r in rows:
        if (type(r) is not list or len(r)!=width
                or (width==14 and (type(r[13]) is not str or len(r[13])>180
                    or any(ord(c)<32 for c in r[13]))) or type(r[1]) is not str
                or r[1] not in ("target","sample","up","slow","request","confirmed","error","boost","missing")
                or any(type(v) not in (int,float) or not 0<=v<=10**12 for v in r[:1]+r[2:13])):
            raise ValueError()
    home,uid=meter_home()
    filename=f"OberonWatt-{app}-{time.strftime('%Y%m%d-%H%M%S')}-{secrets.token_hex(3)}.csv"
    with contextlib.ExitStack() as stack:
        root=os.open(home,os.O_DIRECTORY|os.O_NOFOLLOW)
        stack.callback(os.close,root)
        folder=os.open("Downloads",os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=root)
        stack.callback(os.close,folder)
        if os.fstat(folder).st_uid!=uid:
            raise ValueError()
        fd=os.open(filename,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=folder)
        with os.fdopen(fd,"w",newline="") as out:
            writer=csv.writer(out)
            writer.writerow(["ms","event","goal_fps","fps","p95_ms","cpu_cap_mhz","gpu_cap_mhz",
                             "requested_cpu_mhz","requested_gpu_mhz","boost_owner","rpc_ms","cpu_w","gpu_w","reason"][:width])
            for row in rows:
                # The fixed prefix prevents CSV formula evaluation.
                writer.writerow(row[:13]+(["info "+row[13] if row[13] else ""] if width==14 else []))
            out.flush()
            os.fchown(fd,uid,-1)
    return filename


class Plugin:
    async def save_trace(self, app, rows):
        try:
            return await asyncio.to_thread(export_trace,app,rows)
        except (OSError,ValueError,KeyError):
            return ""

    async def read_rails(self):
        try:
            return await asyncio.wait_for(asyncio.to_thread(rail_snapshot), 2)
        except (asyncio.TimeoutError, OSError):
            return {}

    async def control_meter(self, app, enabled):
        if (type(app) is not int or not 0 < app < 4294967295 or app == 769
                or type(enabled) is not bool or not hasattr(self, "lock")):
            return {"error":"Ungültige Aufnahme."}
        async with self.lock:
            if self.scope:
                if self.scope.app == app and enabled and self.scope.task and not self.scope.task.done():
                    return {"ok":True,"source":"Gamescope"}
                if not enabled and self.scope.app != app:
                    return {"error":"Andere App aktiv."}
                await self.scope.stop()
                self.scope=None
            if self.meter and (not enabled or self.meter[0] != app):
                if not enabled and self.meter[0] != app:
                    return {"error":"Andere App aktiv."}
                old, self.meter = self.meter, None
                confirmed = await asyncio.to_thread(close_meter, old[1])
                self.meter_end = time.monotonic()
                if not enabled and not confirmed:
                    return {"error":"Aufnahmestopp unbestätigt."}
            if enabled and not self.meter:
                if self.closing or not self.caps:
                    return {"error":"HOST-Profil wählen."}
                # MangoHud filenames have second precision.
                delay = self.meter_end + 1.05 - time.monotonic()
                if delay > 0:
                    await asyncio.sleep(delay)
                try:
                    self.meter = (app, await asyncio.to_thread(open_meter, app))
                except PeerMismatch:
                    return {"error":"Falscher MangoHud-Nutzer."}
                except (OSError, KeyError, ValueError):
                    self.scope=ScopeMeter(app)
                    self.scope.task=asyncio.create_task(self.scope.run())
                    return {"ok":True,"source":"Gamescope"}
            return {"ok":True}


    async def sample_fast(self, app):
        """Snapshot only. No CSV, GPU read, reconnect, or watchdog refresh."""
        if type(app) is not int or not 0 < app < 4294967295 or app == 769:
            return {"reason":"Keine gültige App-ID."}
        if getattr(self,"closing",False) or (not getattr(self,"caps",None) and getattr(self,"auto_return",None) is None):
            return {"reason":"HOST-Profil wählen."}
        scope = getattr(self, "scope", None)
        if scope is None:
            return {"reason":"Gamescope · Verbinde …"}
        if scope.app != app:
            return {"reason":"Andere App aktiv."}
        if scope.task and scope.task.done():
            return {"reason":scope.reason}
        return scope.read_fast()

    async def sample_frames(self, app):
        if type(app) is not int or not 0 < app < 4294967295 or app == 769:
            return {"reason":"Keine gültige App-ID."}
        if getattr(self,"closing",False) or (not getattr(self,"caps",None) and getattr(self,"auto_return",None) is None):
            return {"reason":"HOST-Profil wählen."}
        if self.scope:
            if self.scope.app!=app:
                return {"reason":"Andere App aktiv."}
            if getattr(self.scope,"task",None) and self.scope.task.done():
                return {"reason":self.scope.reason,"reconnect":True}
            result=self.scope.read()
            if "fps" in result:
                result["gpuLoad"]=await asyncio.to_thread(scope_load)
            return result
        try:
            return await asyncio.to_thread(read_frames, app)
        except FileNotFoundError:
            return {"reason":f"Messordner ~/AutoEco/{app} fehlt."}
        except (OSError, KeyError, OverflowError):
            return {"reason":"Messdatei für ps5 nicht verfügbar."}
        except ValueError as exc:
            return {"reason":str(exc)[:96] if not isinstance(exc, UnicodeError) and str(exc).startswith(("Mess","Warte","Log","Letztes Log","Hänger","Unter","Sammle","Mehrere","Ordner","CSV")) else "Ungültige CSV-Daten."}

    async def _main(self):
        if hasattr(self, "lock"):
            return
        self.lock = asyncio.Lock()
        self.meter = None
        self.auto_return = None
        self.meter_end = -2.0
        self.scope = None
        clear(self)
        self.owns_pause = self.paused = False
        self.caps = {}
        self.writing = {}
        self.seen = 0
        self.closing = False
        self.guard_wait = False
        self.healthy_since = None
        self.blocked = None
        self.host_retries = 0
        self.task = asyncio.create_task(watchdog(self))

    async def sync_budget(self, watts, inspect, manual=False, pause=False, eco=False, cpu_mhz=2560, gpu_mhz=1625, temporary=False, adopt=None):
        if type(temporary) is not bool or (temporary and (watts != 173 or manual or pause or eco)):
            return {"error": "Ungültiges Profil"}
        if (type(cpu_mhz) is not int or cpu_mhz not in CPU_STEPS
                or type(gpu_mhz) is not int or gpu_mhz not in GPU_STEPS
                or type(eco) is not bool or (eco and (pause or watts)) or type(pause) is not bool or type(watts) is not int or watts not in (0, *LEVELS)
                or type(inspect) is not bool or type(manual) is not bool):
            return {"error": "Ungültiges Profil"}
        if not hasattr(self, "lock"):
            return {"error": "Plugin startet noch."}
        async with self.lock:
            if self.closing:
                return {"error": "Plugin wird beendet."}
            if adopt is not None and (not eco or temporary or type(adopt) is not str
                    or self.caps or self.writing or self.auto_return is not None
                    or self.pending is not None or self.owns_pause
                    or getattr(self, "offer", None) != adopt):
                return {"error": "Grenze extern geändert.", "retryable": False}
            self.offer = None
            if self.blocked and not manual and self.blocked[0] == (watts, pause, eco, cpu_mhz, gpu_mhz):
                return {"error": self.blocked[1], "retryable": False}
            if eco or temporary or pause or self.guard_wait or self.caps or self.auto_return is not None:
                hold = check_host_gate(self, require_boost=eco or temporary)
                if hold:
                    if hold["retryable"]:
                        self.seen = time.monotonic()
                    elif eco or temporary:
                        self.blocked = ((watts, pause, eco, cpu_mhz, gpu_mhz), hold["error"])
                    return hold
            if manual or not (watts or pause or eco):
                self.blocked = None
            if manual or not eco:
                self.host_retries = 0
            startup = (eco and not manual and not self.caps and not self.writing
                       and self.auto_return is None and not self.owns_pause)
            self.seen = time.monotonic()
            try:
                if temporary:
                    if not (self.scope or self.meter) or self.paused or boost_state()[0] != "1":
                        raise RuntimeError("BOOST nicht verfügbar")
                    if self.auto_return is None:
                        if (self.caps.get(CPU / "policy0" / "scaling_max_freq", (0,0))[1] != 3200000
                                or self.caps.get(GPU / "max_freq", (0,0))[1] != 2000000000
                                or self.writing or any(read_limit(k) != v[1] for k,v in self.caps.items())):
                            raise RuntimeError("HOST-Limit extern geändert oder Rückstellung offen.")
                        self.auto_return = self.last or 0
                elif self.auto_return is not None:
                    # Restore the previous watt request before resuming HOST.
                    if eco:
                        await transition(self, self.auto_return)
                    self.auto_return = None
                if eco:
                    # No changes to the underlying watt request or boost flag.
                    self.target = None
                    if self.owns_pause:
                        raise RuntimeError("Zuerst BOOST-Sperre ausschalten.")
                    if not self.caps and (await read_state())["watts"] > 173:
                        raise RuntimeError("HOST nur bis 173 W Ausgangswert.")
                    result = await clock_io(apply_eco, self, cpu_mhz, gpu_mhz, adopt)
                    self.host_retries = 0
                    return result
                if self.caps and not (watts or pause):
                    await release(self)
                else:
                    await clock_io(restore_caps, self)
                if self.target == watts and self.paused == pause and not inspect and not manual:
                    return {}
                try:
                    state = await transition(self, watts)
                finally:
                    if not pause:
                        set_pause(self, False)
                        self.paused = False
                if pause:
                    set_pause(self, True)
                    self.paused = True
                try:
                    boost, owner = boost_state()
                    state.update(boost=boost == "1", owner=owner)
                except (OSError, RuntimeError):
                    state["boost"] = None
                return {**state, "base": self.base, "paused": self.paused}
            except Exception as e:
                self.target = None
                # transition() drops ownership after a conflicting external write.
                # Do not replay a stale request on a subsequent HOST return.
                if self.last is None and self.pending is None:
                    self.auto_return = None
                if isinstance(e, ExistingLimits):
                    self.offer = e.pair
                    return {"error": str(e), "existing": e.pair, "retryable": False}
                if isinstance(e, PolicyHold):
                    self.guard_wait = True
                    self.healthy_since = None
                if self.caps and not isinstance(e, (PreviousRestored, PolicyHold)):
                    try:
                        await clock_io(restore_caps, self)
                    except Exception as restore_error:
                        decky.logger.warning("HOST-Rückstellung offen: %s", restore_error)
                msg = str(e)[:180] or "Budget nicht bestätigt."
                if (isinstance(e, PolicyHold) and not e.hard and not manual
                        and (eco or temporary) and not self.writing
                        and self.pending is None):
                    return {"error": msg, "retryable": True, "guard": True}
                if (startup and not self.caps and not self.writing and self.host_retries < 4
                        and isinstance(e, (HostNotReady, ReadTimeout, FileNotFoundError, BlockingIOError))):
                    self.host_retries += 1
                    return {"error": msg, "retryable": True}
                if eco or ((watts or pause) and not isinstance(e, (Inactive, ReadTimeout))):
                    self.blocked = ((watts, pause, eco, cpu_mhz, gpu_mhz), msg)
                return {"error": msg, "retryable": False}

    async def _unload(self):
        if not hasattr(self, "task") or self.closing:
            return
        self.closing = True
        async with self.lock:
            if self.scope:
                await self.scope.stop()
                self.scope=None
            if self.meter:
                old, self.meter = self.meter, None
                await asyncio.to_thread(close_meter, old[1])
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            if self.caps or self.owns_pause or self.last is not None or self.pending is not None:
                try:
                    await release(self)
                except Exception as e:
                    decky.logger.warning("Rückstellung beim Beenden fehlgeschlagen: %s", e)
