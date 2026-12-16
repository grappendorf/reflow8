import { useEffect } from "react";
import type { CSSProperties } from "react";
import { api, meters, send, sendThrottled, useMixer } from "./store";
import { t } from "./i18n";
import { isPending, val } from "./types";
import { Fader, Toggle } from "./components/controls";

/** The small window behind the tray icon: main level, mute, and a way back to the big window. */
export default function Mini() {
  const state = useMixer();
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && api.hideMini();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  if (!state) return <div className="mini"><span className="spinner spinner-lg" /></div>;
  const main = state.buses[0];
  const off = !state.ready;
  const muted = val(main.muted, false);
  const busy = !state.ready && !state.demo && state.session !== "Disconnected" && state.session !== "Error" || !!state.retrying;
  return (
    <div className={`mini ${muted ? "is-muted" : ""}`} style={{ "--accent": "var(--c-main)" } as CSSProperties}>
      <header className="mini-head">
        <span className="strip-num">MAIN</span>
        {busy ? <span className="spinner" /> : <span className={`link-dot ${state.ready ? "is-on" : ""}`} />}
      </header>
      <Fader value={val(main.master_level, 0)} disabled={off} meter={state.meterDestination === "Main" ? () => meters.buses[0] : undefined}
        onChange={(v) => sendThrottled("master-Main", { type: "setDestinationMaster", destination: "Main", normalized: v })} />
      <Toggle pending={isPending(main.muted)} on={muted} className="mute" color="var(--c-danger)" disabled={off}
        onChange={(enabled) => send({ type: "setBusMute", bus: "Main", enabled })}>{muted ? t("MUTED") : "MUTE"}</Toggle>
      <button type="button" className="btn mini-open" onClick={() => { api.showMain(); api.hideMini(); }}>{t("Open mixer")}</button>
      {off && <p className="mini-status">{state.needsPairing ? t("Pairing needed: on the mixer MENU → PAIRING → PAIR APP") : state.message}</p>}
    </div>
  );
}
