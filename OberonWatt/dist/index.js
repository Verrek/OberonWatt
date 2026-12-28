const manifest = {"name":"OberonWatt"};
const API_VERSION = 3;
const internalAPIConnection = window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
if (!internalAPIConnection) {
    throw new Error('[@decky/api]: Failed to connect to the loader as as the loader API was not initialized. This is likely a bug in Decky Loader.');
}
let api;
try {
    api = internalAPIConnection.connect(API_VERSION, manifest.name);
}
catch {
    api = internalAPIConnection.connect(1, manifest.name);
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version 1. Some features may not work.`);
}
if (api._version != API_VERSION) {
    console.warn(`[@decky/api] Requested API version ${API_VERSION} but the running loader only supports version ${api._version}. Some features may not work.`);
}
const callable = api.callable;
const definePlugin = (fn) => {
    return (...args) => {
        return fn(...args);
    };
};

const sync = callable("sync_budget");
const cpus = [1600, 1829, 1969, 2327, 2560, 3200];
const gpus = [1250, 1375, 1500, 1625, 1750, 1875, 2000, 2125];
const profiles = [
    { name: "ECO+", cpu: 2327, gpu: 1250 },
    { name: "ECO", cpu: 2560, gpu: 1625 },
    { name: "Balanced", cpu: 2560, gpu: 1875 },
    { name: "Performance", cpu: 3200, gpu: 2125 }
];
const encode = (v) => v.cpu + "/" + v.gpu;
function decode(value) {
    if (value === "1")
        return profiles[1];
    if (!value)
        return null;
    const [cpu, gpu] = value.split("/").map(Number);
    return cpus.includes(cpu) && gpus.includes(gpu) && encode({ cpu, gpu }) === value ? { cpu, gpu } : null;
}
const nameOf = (v) => profiles.find(p => encode(p) === encode(v))?.name ?? "Individuell";
let paused = false, eco = null, draft = profiles[1];
const ecoKey = (id) => "oberonwatt.eco." + id;
const pauseKey = (id) => "oberonwatt.pause." + id;
const levels = [90, 110, 130, 150, 173];
const key = (id) => "oberonwatt.v1." + id;
let id = 0, title = "", target = 0, previous = -1, running = false, stopped = false, queued = false;
let visible = null;
let state = {};
function game() {
    const store = window.SteamUIStore ?? DFL.Router;
    const app = store?.MainRunningApp;
    const n = Number(app?.appid ?? store?.MainRunningAppID ?? 0);
    return { id: Number.isSafeInteger(n) && n > 0 && n !== 769 && n !== 4294967295 ? n : 0, name: app?.display_name };
}
let request = null;
let confirmed = 0;
let releaseNeeded = false, draftApp = 0;
async function tick() {
    if (stopped)
        return;
    if (running) {
        queued = true;
        return;
    }
    running = true;
    try {
        const current = game();
        const changed = id !== current.id;
        if (changed) {
            request = null;
            confirmed = 0;
            state = {};
            id = current.id;
            draftApp = 0;
            target = 0;
            paused = false;
            eco = null;
            draft = profiles[1];
            visible?.();
        }
        title = id ? (current.name || "App " + id) : "Kein Spiel aktiv";
        if (changed && previous !== 0)
            releaseNeeded = true;
        if (releaseNeeded) {
            const release = await sync(0, false, false, false, false, 2560, 1625);
            if (release.error) {
                state = release;
                return;
            }
            previous = 0;
            releaseNeeded = false;
            if (stopped || game().id !== id) {
                queued = true;
                return;
            }
        }
        const saved = id ? Number(localStorage.getItem(key(id))) : 0;
        target = levels.includes(saved) ? saved : 0;
        paused = !!id && localStorage.getItem(pauseKey(id)) === "1";
        eco = id ? decode(localStorage.getItem(ecoKey(id))) : null;
        if (draftApp !== id) {
            draft = eco ?? profiles[1];
            draftApp = id;
        }
        const pending = request;
        request = null;
        const manual = !!pending && pending.app === id;
        const desired = manual ? (pending.watts ?? target) : target;
        const pause = manual ? pending.pause : paused;
        const useEco = manual ? pending.eco : eco;
        const token = useEco ? -3 : pause ? -2 : desired;
        if (visible || token || previous !== token || manual) {
            const before = draft;
            const result = await sync(useEco ? 0 : desired, !!visible || manual, manual, !useEco && pause, !!useEco, useEco?.cpu ?? 2560, useEco?.gpu ?? 1625);
            if (stopped)
                return;
            previous = result.error ? -1 : token;
            if (game().id !== id) {
                queued = true;
                return;
            }
            if (result.eco || result.error || result.watts)
                state = result;
            if (result.error) {
                confirmed = 0;
                return;
            }
            if (useEco) {
                confirmed = 0;
                if (!result.eco || result.owner !== "host" || result.cpuCap !== useEco.cpu || result.gpuCap !== useEco.gpu) {
                    state = { error: "HOST-Grenzen nicht bestätigt." };
                    return;
                }
                if (manual) {
                    localStorage.setItem(ecoKey(id), encode(useEco));
                    if (draft === before)
                        draft = useEco;
                }
                eco = useEco;
                return;
            }
            if (manual) {
                if (desired && result.watts !== desired) {
                    state = { error: "Wattwert nicht bestätigt." };
                    confirmed = 0;
                    return;
                }
                if (pause && !result.paused) {
                    state = { error: "BOOST-Aus nicht bestätigt." };
                    return;
                }
                localStorage.removeItem(ecoKey(id));
                eco = null;
                if (pause)
                    localStorage.setItem(pauseKey(id), "1");
                else
                    localStorage.removeItem(pauseKey(id));
                paused = pause;
                if (desired)
                    localStorage.setItem(key(id), String(desired));
                else
                    localStorage.removeItem(key(id));
                target = desired;
            }
            if (result.watts)
                confirmed = target === result.watts ? target : 0;
        }
    }
    catch (e) {
        previous = -1;
        confirmed = 0;
        state = { error: String(e) };
    }
    finally {
        running = false;
        visible?.();
        if (queued) {
            queued = false;
            void tick();
        }
    }
}
function select(rendered, value, pause = false, useEco = null) {
    if (!rendered || releaseNeeded || draftApp !== rendered || rendered !== id || game().id !== rendered) {
        void tick();
        return;
    }
    request = { app: rendered, watts: value, pause, eco: useEco };
    void tick();
}
function Panel() {
    const [, refresh] = SP_REACT.useState(0);
    SP_REACT.useEffect(() => { visible = () => refresh(n => n + 1); void tick(); return () => { visible = null; }; }, []);
    const selected = target;
    const rendered = releaseNeeded || draftApp !== id ? 0 : id;
    return SP_JSX.jsxs(DFL.PanelSection, { title: "Spielprofil", children: [SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs("div", { style: { background: "#132633", borderRadius: 8, padding: 12, marginBottom: 8 }, children: [SP_JSX.jsx("div", { style: { fontWeight: 600, overflowWrap: "anywhere" }, children: title || "Spiel wird erkannt …" }), SP_JSX.jsxs("div", { style: { fontSize: 26, fontWeight: 700, color: "#74e7d2", margin: "5px 0" }, children: [state.eco && eco ? nameOf(eco) : state.boost === false ? "Boost aus" : state.watts ? state.watts + " W Soll" : "–", " ", SP_JSX.jsx("span", { style: { fontSize: 12 }, children: state.owner?.toUpperCase() })] }), state.eco && SP_JSX.jsxs("div", { style: { fontSize: 13 }, children: ["Max. CPU ", state.cpuCap, " MHz \u00B7 GPU ", state.gpuCap, " MHz"] }), state.watts && SP_JSX.jsxs("div", { style: { fontSize: 13 }, children: [state.clock, " MHz \u00B7 ", state.busy, " % GPU"] }), SP_JSX.jsxs("div", { style: { fontSize: 12, marginTop: 6, opacity: .85 }, children: ["Gespeichert ", selected ? selected + " W" : "kein Wattwert", state.eco || state.owner === "host" ? " · pausiert" : state.base ? " · vorher " + state.base + " W" : ""] }), eco && !state.eco && SP_JSX.jsxs("div", { children: ["Gespeichert \u00B7 ", nameOf(eco), " noch unbest\u00E4tigt"] }), state.error && SP_JSX.jsx("div", { style: { color: "#ffcf89", fontSize: 13, marginTop: 6 }, children: state.error }), state.ready === false && SP_JSX.jsx("div", { children: "Oberon-Regelung inaktiv" })] }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: { fontSize: 13, marginBottom: 6 }, children: id ? "Auswahl gilt sofort und bei jedem Start dieses Spiels." : "Starte ein Spiel, um ein Profil zu wählen." }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: { fontSize: 13, color: "#74e7d2", marginTop: 8 }, children: "HOST \u00B7 CPU / GPU in MHz" }) }), profiles.map(p => SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.ButtonItem, { layout: "below", disabled: !rendered || paused, onClick: () => select(rendered, null, false, p), children: [state.eco && eco && encode(p) === encode(eco) ? "✓ " : "", p.name, " \u00B7 ", p.cpu, " / ", p.gpu] }) }, p.name)), eco && SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", onClick: () => select(rendered, null), children: selected ? "Zurück zu " + selected + " W" : "HOST-Limits aufheben" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: { fontSize: 13, opacity: .85, marginTop: 6 }, children: paused ? "Für HOST zuerst BOOST-Sperre ausschalten." : "Eigene Obergrenzen · erst beim Übernehmen aktiv" }) }), ["cpu", "gpu"].map(kind => {
                const steps = kind === "cpu" ? cpus : gpus;
                return SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.SliderField, { label: kind.toUpperCase() + " · " + draft[kind] + " MHz", value: steps.indexOf(draft[kind]), min: 0, max: steps.length - 1, step: 1, notchCount: steps.length, notchTicksVisible: true, showValue: false, disabled: !rendered || paused, onChange: v => {
                            if (rendered && rendered === id && Number.isInteger(v) && steps[v] !== undefined) {
                                draft = { ...draft, [kind]: steps[v] };
                                refresh(n => n + 1);
                            }
                        } }) }, kind);
            }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: !rendered || paused, onClick: () => select(rendered, null, false, draft), children: "Taktgrenzen \u00FCbernehmen" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: { fontSize: 13, color: "#74e7d2", marginTop: 12 }, children: "BOOST \u00B7 GPU-Budget" }) }), levels.map((w, i) => SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsxs(DFL.ButtonItem, { layout: "below", disabled: !rendered || state.ready === false || paused, onClick: () => select(rendered, w), children: [confirmed === w && state.owner === "boost" ? "✓  " : "", w, " W \u00B7 ", ["Sparsam", "Leise", "Ausgewogen", "Leistung", "Standard"][i]] }) }, w)), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ButtonItem, { layout: "below", disabled: !rendered || (!selected && !paused && !eco && !state.error), onClick: () => select(rendered, 0), children: "Profil entfernen" }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx(DFL.ToggleField, { label: "BOOST sperren", checked: !eco && paused, disabled: !rendered || !!eco || (!paused && state.boost == null), onChange: v => select(rendered, null, v), description: "Nur f\u00FCr dieses Spiel. HOST \u00FCbernimmt auch die GPU. Das Wattlimit kann entfallen und der Verbrauch steigen." }) }), SP_JSX.jsx(DFL.PanelSectionRow, { children: SP_JSX.jsx("div", { style: { fontSize: 12, opacity: .75 }, children: "Das Budget ist der Sollwert f\u00FCr die GPU. Der Gesamtverbrauch der PS5 kann h\u00F6her sein." }) })] });
}
var index = definePlugin(() => {
    stopped = false;
    previous = -1;
    void tick();
    const timer = setInterval(tick, 3000);
    return { name: "OberonWatt", titleView: SP_JSX.jsx(SP_JSX.Fragment, { children: "OberonWatt" }), content: SP_JSX.jsx(Panel, {}),
        icon: SP_JSX.jsx("svg", { viewBox: "0 0 24 24", width: "1em", height: "1em", fill: "currentColor", children: SP_JSX.jsx("path", { d: "M14 1 4 14h7l-1 9 10-13h-7z" }) }),
        onDismount() { stopped = true; clearInterval(timer); void sync(0, false, false, false, false, 2560, 1625).catch(() => { }); } };
});

export { index as default };
//# sourceMappingURL=index.js.map
