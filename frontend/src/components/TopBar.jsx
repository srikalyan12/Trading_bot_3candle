import React from "react";
import { s } from "../styles";

export default function TopBar({ state, wsConnected, activeTab, setActiveTab, openPositionsCount, toast, setToast, error, setError }) {
  return (
    <>
      {toast && (
        <div
          style={{
            position: "fixed",
            top: "18px",
            right: "20px",
            zIndex: 9999,
            maxWidth: "420px",
            backgroundColor: toast.level === "SUCCESS" ? "#064e3b" : "#7f1d1d",
            border: `1px solid ${toast.level === "SUCCESS" ? "#10b981" : "#ef4444"}`,
            color: "#fff",
            padding: "12px 16px",
            borderRadius: "10px",
            boxShadow: "0 10px 25px rgba(0,0,0,0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            fontSize: "13px",
            fontWeight: "600",
          }}
        >
          <span>{toast.level === "SUCCESS" ? "✓ " : "✕ "}{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", fontWeight: "800", fontSize: "14px" }}
          >
            ✕
          </button>
        </div>
      )}

      <header style={s.topBar}>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div>
            <div style={s.brand}>NIFTY ALGO TERMINAL</div>
            <div style={s.subBrand}>EXPIRY: {state.expiry_date || state.expiry || "WEEKLY"} | 5-MIN CASCADING ENGINE</div>
          </div>
        </div>

        <nav style={s.navGroup}>
          <button type="button" onClick={() => setActiveTab("bot")} style={activeTab === "bot" ? s.navActive : s.navBtn}>
            Auto Bot <span style={s.navTag}>S{state.stage}/3</span>
          </button>
          <button type="button" onClick={() => setActiveTab("chain")} style={activeTab === "chain" ? s.navActive : s.navBtn}>
            Option Chain
          </button>
          <button type="button" onClick={() => setActiveTab("positions")} style={activeTab === "positions" ? s.navActive : s.navBtn}>
            Positions <span style={openPositionsCount > 0 ? s.navTagGreen : s.navTag}>{openPositionsCount}</span>
          </button>
          <button type="button" onClick={() => setActiveTab("logs")} style={activeTab === "logs" ? s.navActive : s.navBtn}>
            Broker &amp; Logs
          </button>
        </nav>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <span style={wsConnected ? s.pillGreen : s.pillRed}>{wsConnected ? "LIVE 1S" : "OFFLINE"}</span>
          <span style={state.broker_connected ? s.pillGreen : s.pillRed}>{state.broker_connected ? state.ucc : "NO BROKER"}</span>
          <span style={state.mode === "LIVE" ? s.pillRed : s.pillAmber}>{state.mode}</span>
          <span style={state.armed && !state.day_done ? s.pillGreen : s.pillMuted}>{state.day_done ? "CLOSED" : state.armed ? "ARMED" : "STANDBY"}</span>
        </div>
      </header>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", backgroundColor: "#0d131f", border: "1px solid #1f2937", borderRadius: "8px", padding: "8px 16px", marginBottom: "14px", fontVariantNumeric: "tabular-nums" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ color: "#94a3b8", fontSize: "11.5px", fontWeight: "700", letterSpacing: "0.5px" }}>NIFTY 50 SPOT</span>
          <strong style={{ color: "#38bdf8", fontSize: "17px", minWidth: "92px", display: "inline-block" }}>
            {state.spot_ltp ? Number(state.spot_ltp).toFixed(2) : "--"}
          </strong>
        </div>
        <div style={{ fontSize: "12px", color: "#94a3b8" }}>
          Day High: <strong style={{ color: "#fff" }}>{state.day_high ?? "--"}</strong> &nbsp;|&nbsp;
          Day Low: <strong style={{ color: "#fff" }}>{state.day_low ?? "--"}</strong> &nbsp;|&nbsp;
          Feed: <strong style={{ color: "#10b981" }}>{state.last_tick_source}</strong> ({state.last_tick_time})
        </div>
      </div>

      {error && (
        <div style={s.errorBanner}>
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} style={{ background: "none", border: "none", color: "#fca5a5", cursor: "pointer", fontWeight: "bold" }}>X</button>
        </div>
      )}
    </>
  );
}
