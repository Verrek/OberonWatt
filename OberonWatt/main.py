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


def boost_state():
    fields = dict(re.findall(r"^(\w+)\s+(\S+)$", POLICY.read_text(), re.M))
    boost = (CPU / "boost").read_text().strip()
    if (boost not in ("0", "1") or fields.get("owner") not in ("host", "boost")
            or fields.get("oberon_governor") != "1"
            or (CPU / "policy0/scaling_governor").read_text().strip() != "oberon"
            or any(fields.get(k) != "0" for k in ("faulted", "suspended"))
            or any(fields.get(k, "0") != "0" for k in ("thermal_guard_active", "thermal_recovery_active"))):
        raise RuntimeError("BOOST unverändert. Oberon und Schutzstatus prüfen.")
    return boost, fields["owner"]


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
CPU_STEPS = (1600, 1829, 1969, 2327, 2560, 3200)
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
            if original != limit and (current == limit or
                                      current == p.writing.get(path)):
                path.write_text(str(original) + "\n")
                wait_limit(path, original)
            p.writing.pop(path, None)
            del p.caps[path]
        except Exception as e:
            errors.append(str(e))
    if errors:
        raise RuntimeError("HOST-Rückstellung offen: " + ", ".join(errors))


def restore_caps(p):
    if p.caps:
        with LOCK.open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            restore_locked(p)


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
            path.write_text(str(old) + "\n")
            wait_limit(path, old, require_host=True)
        p.caps[path] = (baseline, old)
        p.writing.pop(path, None)
    return all(read_limit(k) == v[1] for k,v in previous.items())


def apply_eco(p, cpu_mhz, gpu_mhz):
    with LOCK.open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        previous = dict(p.caps) if not p.writing else {}
        try:
            boost, owner = boost_state()
            if boost != "1":
                raise RuntimeError("Zuerst BOOST-Sperre ausschalten und Universal prüfen.")
            specs = cap_specs(cpu_mhz, gpu_mhz)
            plan = {}
            for folder, prefix, goal, ceiling in specs:
                path = folder / (prefix + "max_freq")
                current = read_limit(path)
                minimum = read_limit(folder / (prefix + "min_freq"))
                allowed = (folder / (prefix + "available_frequencies")).read_text().split()
                if str(goal) not in allowed or not 0 <= minimum <= goal <= ceiling:
                    raise RuntimeError(f"{folder.name}: Taktstufe nicht verfügbar oder Minimum zu hoch.")
                if p.caps:
                    if path not in p.caps or current != p.caps[path][1] or p.writing:
                        raise RuntimeError("HOST-Limit extern geändert oder Rückstellung offen.")
                elif current != ceiling:
                    raise RuntimeError("HOST braucht 3500/2230 MHz als Ausgangsgrenzen.")
                plan[path] = (current, goal, ceiling)
            # Switch between HOST profiles without opening a temporary BOOST window.
            for path, (current, goal, ceiling) in plan.items():
                if read_limit(path) != current:
                    raise RuntimeError("Grenze extern geändert.")
                if current != goal:
                    p.writing[path] = current
                    p.caps[path] = (ceiling, goal)
                    path.write_text(str(goal) + "\n")
                    wait_limit(path, goal, require_host=True)
                    p.writing.pop(path, None)
            boost, owner = boost_state()
            if owner != "host" or any(read_limit(k) != v[1] for k,v in p.caps.items()):
                raise RuntimeError("ECO im HOST-Modus nicht bestätigt.")
            return {"eco": True, "owner": owner, "boost": boost == "1",
                    "cpuCap": cpu_mhz, "gpuCap": gpu_mhz}
        except Exception as error:
            if previous and tuple(v[1] for v in previous.values()) != (cpu_mhz*1000, gpu_mhz*1000000):
                try:
                    restored = rollback_switch(p, previous)
                except Exception:
                    restored = False
                if restored:
                    raise PreviousRestored(f"Vorheriges HOST-Profil aktiv. {error}") from error
            restore_locked(p)
            raise


async def release(p):
    try:
        restore_caps(p)
    finally:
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
            if time.monotonic() - p.seen > 25 and (p.caps or p.owns_pause or p.last is not None or p.pending is not None):
                try:
                    await release(p)
                except Exception as e:
                    decky.logger.warning("Rückkehr zum Ausgangswert: %s", e)


class Plugin:
    async def _main(self):
        if hasattr(self, "lock"):
            return
        self.lock = asyncio.Lock()
        clear(self)
        self.owns_pause = self.paused = False
        self.caps = {}
        self.writing = {}
        self.seen = 0
        self.closing = False
        self.blocked = None
        self.task = asyncio.create_task(watchdog(self))

    async def sync_budget(self, watts, inspect, manual=False, pause=False, eco=False, cpu_mhz=2560, gpu_mhz=1625):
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
            if self.blocked and not manual and self.blocked[0] == (watts, pause, eco, cpu_mhz, gpu_mhz):
                return {"error": self.blocked[1]}
            if manual or not (watts or pause or eco):
                self.blocked = None
            self.seen = time.monotonic()
            try:
                if eco:
                    # No changes to the underlying watt request or boost flag.
                    self.target = None
                    if self.owns_pause:
                        raise RuntimeError("Zuerst BOOST-Sperre ausschalten.")
                    if not self.caps and (await read_state())["watts"] > 173:
                        raise RuntimeError("HOST nur bis 173 W Ausgangswert.")
                    return apply_eco(self, cpu_mhz, gpu_mhz)
                if self.caps and not (watts or pause):
                    await release(self)
                else:
                    restore_caps(self)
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
                if self.caps and not isinstance(e, PreviousRestored):
                    try:
                        restore_caps(self)
                    except Exception as restore_error:
                        decky.logger.warning("HOST-Rückstellung offen: %s", restore_error)
                msg = str(e)[:180] or "Budget nicht bestätigt."
                if (watts or pause or eco) and not isinstance(e, (Inactive, ReadTimeout)):
                    self.blocked = ((watts, pause, eco, cpu_mhz, gpu_mhz), msg)
                return {"error": msg}

    async def _unload(self):
        if not hasattr(self, "task") or self.closing:
            return
        self.closing = True
        async with self.lock:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            if self.caps or self.owns_pause or self.last is not None or self.pending is not None:
                try:
                    await release(self)
                except Exception as e:
                    decky.logger.warning("Rückstellung beim Beenden fehlgeschlagen: %s", e)
