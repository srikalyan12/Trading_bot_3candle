import React, { useState, useEffect } from "react";

const API_BASE = "";
const WS_PROTO = window.location.protocol === "https:" ? "wss:" : "ws:";
const WS_URL = `${WS_PROTO}//${window.location.host}/ws/live`;

export default function App() {
  const [state, setState] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [loginForm, setLoginForm] = useState({
    consumer_key: "a9bbb76a-85ad-4f4f-a143-001a78d8d143",
    mobile_number: "+919789808186",
    ucc: "Y2I1Y",
    totp: "",
    mpin: "",
    proxy_url: "",
  });
  const [baseLots, setBaseLots] = useState(4);
  const [revLots, setRevLots] = useState(6);
  const [mode, setMode] = useState("PAPER");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Guaranteed 1-Second Live WebSocket Connection to Backend
  useEffect(() => {
    let ws;
    let reconnectTimer;

    const connectWS = () => {
      ws = new WebSocket(WS_URL);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (event) => {
        try {
          setState(JSON.parse(event.data));
        } catch (err) {
          console.error("WS parse error:", err);
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        reconnectTimer = setTimeout(connectWS, 1500);
      };
      ws.onerror = () => ws.close();
    };

    connectWS();
    return () => {
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loginForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Login failed");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleTestQuote = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/test-quote`, { method: "POST" });
      setState(await res.json());
    } catch (err) {
      setError("Failed to fetch live quote");
    }
  };

  const handleRefreshMargin = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/refresh-margin`, { method: "POST" });
      setState(await res.json());
    } catch (err) {
      setError("Failed to refresh margin");
    }
  };

  const handleSelectMode = (targetMode) => {
    if (targetMode === "LIVE" && mode !== "LIVE") {
      if (!window.confirm("WARNING: Enable REAL MONEY live orders on Kotak Neo?")) return;
    }
    setMode(targetMode);
  };

  const handleArmBot = async (armState) => {
    try {
      const res = await fetch(`${API_BASE}/api/configure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base_lots: Number(baseLots), mode, armed: armState }),
      });
      setState(await res.json());
    } catch (err) {
      setError("Failed to configure bot");
    }
  };

  const handleSimExit = async (type) => {
    const res = await fetch(`${API_BASE}/api/sim/exit/${type}`, { method: "POST" });
    setState(await res.json());
  };

  const handleResetDay = async () => {
    if (!window.confirm("Reset today's R1/R2/R3 and trade counters?")) return;
    const res = await fetch(`${API_BASE}/api/reset-day`, { method: "POST" });
    setState(await res.json());
  };

  const handleKillSwitch = async () => {
    if (!window.confirm("EMERGENCY KILL SWITCH: Close all open positions and halt bot for today?")) return;
    const res = await fetch(`${API_BASE}/api/kill-switch`, { method: "POST" });
    setState(await res.json());
  };

  const handleManualMode = async () => {
    if (!window.confirm("SWITCH TO MANUAL: Disarm bot and stop automated Trade 2 reversals? Your open position and broker SL/Target orders will remain untouched for you to manage in Kotak Neo.")) return;
    const res = await fetch(`${API_BASE}/api/manual-mode`, { method: "POST" });
    setState(await res.json());
  };

  if (!state) {
    return (
      <div style={styles.page}>
        <div style={styles.card}>Connecting to 1-Second Live Stream ({WS_URL})...</div>
      </div>
    );
  }

  return (
    <div style={styles.page}>
      {/* HEADER BAR */}
      <header style={styles.header}>
        <div>
          <h1 style={styles.title}>Nifty 5-Min Cascading Range &amp; Adjacent-Strike Bot</h1>
          <div style={styles.subtitle}>
            1-Sec Feed: <strong>{state.last_tick_source}</strong> ({state.last_tick_time} &bull; Ticks: {state.tick_count}) &bull; Lot Size: <strong>65</strong> &bull; R:R: <strong>1:2</strong>
          </div>
        </div>
        <div style={styles.badgeGroup}>
          <span style={wsConnected ? styles.badgeGreen : styles.badgeRed}>
            {wsConnected ? "UI 1S STREAM: LIVE" : "UI STREAM: RECONNECTING"}
          </span>
          <span style={state.broker_connected ? styles.badgeGreen : styles.badgeRed}>
            {state.broker_connected ? `KOTAK: ${state.ucc}` : "KOTAK: OFFLINE"}
          </span>
          <span style={state.mode === "LIVE" ? styles.badgeRed : styles.badgeAmber}>
            {state.mode} MODE
          </span>
          <span style={state.armed && !state.day_done ? styles.badgeGreen : styles.badgeMuted}>
            {state.day_done ? "DAY CLOSED" : state.armed ? "BOT ARMED" : "STANDBY"}
          </span>
        </div>
      </header>

      {error && <div style={styles.errorBanner}>{error}</div>}

      {/* TOP GRID: MORNING LOGIN + DAILY LOT CONFIGURATION */}
      <div style={styles.grid2}>
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>1. Morning Kotak Neo TOTP Login (VPS Static IP)</h2>
          <form onSubmit={handleLogin} style={styles.formGrid}>
            <input
              style={styles.input}
              placeholder="Consumer Key"
              value={loginForm.consumer_key}
              onChange={(e) => setLoginForm({ ...loginForm, consumer_key: e.target.value })}
              required
            />
            <input
              style={styles.input}
              placeholder="Mobile (+91XXXXXXXXXX)"
              value={loginForm.mobile_number}
              onChange={(e) => setLoginForm({ ...loginForm, mobile_number: e.target.value })}
              required
            />
            <input
              style={styles.input}
              placeholder="Client Code (UCC)"
              value={loginForm.ucc}
              onChange={(e) => setLoginForm({ ...loginForm, ucc: e.target.value })}
              required
            />
            <input
              style={styles.input}
              placeholder="6-Digit Authenticator TOTP"
              maxLength={6}
              value={loginForm.totp}
              onChange={(e) => setLoginForm({ ...loginForm, totp: e.target.value })}
              required
            />
            <input
              style={styles.input}
              type="password"
              placeholder="6-Digit MPIN"
              maxLength={6}
              value={loginForm.mpin}
              onChange={(e) => setLoginForm({ ...loginForm, mpin: e.target.value })}
              required
            />
            <button type="submit" style={styles.btnPrimary} disabled={loading}>
              {loading ? "Authenticating..." : "Connect Kotak Neo"}
            </button>
          </form>
          <div style={{ marginTop: "10px", display: "flex", gap: "10px" }}>
            <button type="button" onClick={handleTestQuote} style={styles.btnOutline}>
              Fetch Nifty Spot Now
            </button>
            <button type="button" onClick={handleResetDay} style={styles.btnOutline}>
              Reset Day State
            </button>
          </div>
        </div>

        <div style={styles.card}>
          <h2 style={styles.cardTitle}>2. Daily Lot Sizing &amp; Session Controls</h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "12px" }}>
            <div>
              <label style={styles.label}>Trade 1 Lots:</label>
              <input
                type="number"
                min={1}
                max={200}
                style={styles.input}
                value={baseLots}
                onChange={(e) => setBaseLots(Math.max(1, Number(e.target.value)))}
              />
              <div style={{ fontSize: "11.5px", color: "#38bdf8", marginTop: "4px" }}>
                Trade 1 Qty: <strong>{baseLots * 65}</strong> (65/lot)
              </div>
            </div>
            <div>
              <label style={styles.label}>Trade 2 Lots (On T1 SL Reversal):</label>
              <input
                type="number"
                min={1}
                max={200}
                style={styles.input}
                value={revLots}
                onChange={(e) => setRevLots(Math.max(1, Number(e.target.value)))}
              />
              <div style={{ fontSize: "11.5px", color: "#f59e0b", marginTop: "4px" }}>
                Trade 2 Qty: <strong>{revLots * 65}</strong> (65/lot)
              </div>
            </div>
          </div>

          <div style={styles.controlRow}>
            <label style={styles.label}>Execution Environment:</label>
            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                onClick={() => handleSelectMode("PAPER")}
                style={mode === "PAPER" ? styles.btnAmber : styles.btnOutline}
              >
                Paper Mode (Practice)
              </button>
              <button
                type="button"
                onClick={() => handleSelectMode("LIVE")}
                style={mode === "LIVE" ? styles.btnDanger : styles.btnOutline}
              >
                Live Mode (Real Money)
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", marginTop: "16px" }}>
            <button type="button" onClick={() => handleArmBot(!state.armed)} style={state.armed ? styles.btnAmber : styles.btnSuccess}>
              {state.armed ? "BOT RUNNING (Click to Pause)" : "START AUTO-TRADING"}
            </button>
            <button type="button" onClick={handleManualMode} style={styles.btnManual}>
              SWITCH TO MANUAL
            </button>
            <button type="button" onClick={handleKillSwitch} style={styles.btnKill}>
              EXIT ALL &amp; STOP
            </button>
          </div>
        </div>
      </div>

      {/* MIDDLE GRID: CASCADING RANGE & ACTIVE POSITION */}
      <div style={styles.grid2}>
        <div style={styles.card}>
          <h2 style={styles.cardTitle}>3. Nifty Spot Cascading Range Tracker (Stage {state.stage} / 3)</h2>
          <div style={styles.metricsRow}>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>NIFTY SPOT LTP (1S)</div>
              <div style={styles.metricVal}>{state.spot_ltp || "—"}</div>
            </div>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>DAY HIGH / LOW</div>
              <div style={styles.metricValSmall}>
                {state.day_high ?? "—"} / {state.day_low ?? "—"}
              </div>
            </div>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>TRADES TODAY</div>
              <div style={styles.metricVal}>{state.trades_today} / 2</div>
            </div>
          </div>

          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Range</th>
                <th style={styles.th}>High</th>
                <th style={styles.th}>Low</th>
                <th style={styles.th}>Details / Geometry</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={styles.td}><strong>R1 (09:15)</strong></td>
                <td style={styles.td}>{state.r1.high ?? "Waiting..."}</td>
                <td style={styles.td}>{state.r1.low ?? "Waiting..."}</td>
                <td style={styles.td}>Initial 5-min Opening Candle</td>
              </tr>
              <tr>
                <td style={styles.td}><strong>R2 (Break 1)</strong></td>
                <td style={styles.td}>{state.r2.high ?? "Waiting..."}</td>
                <td style={styles.td}>{state.r2.low ?? "Waiting..."}</td>
                <td style={styles.td}>Breaks R1 High or Low</td>
              </tr>
              <tr>
                <td style={styles.td}><strong>R3 (Ref Candle)</strong></td>
                <td style={styles.td}>{state.r3.high ?? "Waiting..."}</td>
                <td style={styles.td}>{state.r3.low ?? "Waiting..."}</td>
                <td style={styles.td}>
                  {state.stage >= 3 ? (
                    <>
                      <strong>{state.r3.is_red ? "RED" : "GREEN"}</strong> |{" "}
                      {state.r3.is_tall ? "TALL (>100 pts: Direct 50)" : `NORMAL (Mid: ${state.r3.mid} | Touched: ${state.r3.mid_touched ? "YES" : "NO"})`}
                    </>
                  ) : "Waiting for R2 break..."}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style={styles.card}>
          <h2 style={styles.cardTitle}>4. Live Option Execution &amp; Daily P&amp;L</h2>
          <div style={styles.metricsRow}>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>AVAILABLE MARGIN</div>
              <div style={{ ...styles.metricVal, color: "#38bdf8" }}>
                {state.available_margin != null ? `₹${Number(state.available_margin).toLocaleString("en-IN")}` : "—"}
              </div>
              <button type="button" onClick={handleRefreshMargin} style={{ ...styles.btnOutline, padding: "2px 8px", fontSize: "10.5px", marginTop: "4px" }}>
                Refresh Margin
              </button>
            </div>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>REALIZED P&amp;L</div>
              <div style={{ ...styles.metricVal, color: state.realized_pnl >= 0 ? "#10b981" : "#ef4444" }}>
                &#8377;{state.realized_pnl.toLocaleString("en-IN")}
              </div>
            </div>
            <div style={styles.metricBox}>
              <div style={styles.metricLabel}>ACTIVE MODE</div>
              <div style={{ ...styles.metricValSmall, color: state.mode === "LIVE" ? "#ef4444" : "#f59e0b" }}>
                {state.mode === "LIVE" ? "LIVE (REAL)" : "PAPER (SAFE)"}
              </div>
            </div>
          </div>

          {state.active_trade ? (
            <div style={styles.activeTradeBox}>
              <div><strong>Active Contract:</strong> {state.active_trade.symbol} ({state.active_trade.direction})</div>
              <div><strong>Size:</strong> {state.active_trade.lots} Lots ({state.active_trade.lots * 65} Qty)</div>
              <div>
                <strong>Entry:</strong> &#8377;{state.active_trade.entry} &nbsp;|&nbsp;
                <span style={{ color: "#ef4444" }}><strong>Adj-Strike SL:</strong> &#8377;{state.active_trade.sl}</span> &nbsp;|&nbsp;
                <span style={{ color: "#10b981" }}><strong>1:2 Target:</strong> &#8377;{state.active_trade.target}</span>
              </div>
              {state.mode === "PAPER" && (
                <div style={{ marginTop: "10px", display: "flex", gap: "8px" }}>
                  <button type="button" onClick={() => handleSimExit("SL_HIT")} style={styles.btnDanger}>
                    Paper: Simulate SL Hit
                  </button>
                  <button type="button" onClick={() => handleSimExit("TARGET_HIT")} style={styles.btnSuccess}>
                    Paper: Simulate 1:2 Target Hit
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div style={styles.emptyBox}>
              {state.day_done ? "Session Complete — No Active Option Position." : "No Active Option Position — Monitoring 1-Second Nifty Spot Stream."}
            </div>
          )}
        </div>
      </div>

      {/* 5. EXECUTION & AUDIT LOG */}
      <div style={styles.card}>
        <h2 style={styles.cardTitle}>5. Real-Time Execution &amp; State Machine Audit Log</h2>
        <div style={styles.logContainer}>
          {state.logs.map((log, i) => (
            <div key={i} style={styles.logLine}>
              <span style={styles.logTime}>[{log.time}]</span>{" "}
              <span style={{ color: log.level === "SUCCESS" ? "#10b981" : log.level === "ERROR" ? "#ef4444" : log.level === "WARN" ? "#f59e0b" : "#cbd5e1" }}>
                {log.msg}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const styles = {
  page: { backgroundColor: "#0b0f17", color: "#e2e8f0", minHeight: "100vh", padding: "18px", fontFamily: "system-ui, sans-serif" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", backgroundColor: "#131a26", padding: "16px 20px", borderRadius: "10px", border: "1px solid #2a374e", marginBottom: "18px" },
  title: { margin: 0, fontSize: "19px", color: "#fff" },
  subtitle: { fontSize: "12.5px", color: "#94a3b8", marginTop: "4px" },
  badgeGroup: { display: "flex", gap: "8px", flexWrap: "wrap" },
  badgeGreen: { backgroundColor: "rgba(16,185,129,0.15)", color: "#10b981", border: "1px solid #10b981", padding: "4px 10px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "bold" },
  badgeRed: { backgroundColor: "rgba(239,68,68,0.15)", color: "#ef4444", border: "1px solid #ef4444", padding: "4px 10px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "bold" },
  badgeAmber: { backgroundColor: "rgba(245,158,11,0.15)", color: "#f59e0b", border: "1px solid #f59e0b", padding: "4px 10px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "bold" },
  badgeMuted: { backgroundColor: "#1a2333", color: "#94a3b8", border: "1px solid #2a374e", padding: "4px 10px", borderRadius: "6px", fontSize: "11.5px", fontWeight: "bold" },
  errorBanner: { backgroundColor: "rgba(239,68,68,0.2)", border: "1px solid #ef4444", color: "#fca5a5", padding: "10px 14px", borderRadius: "8px", marginBottom: "16px", fontSize: "13px" },
  grid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "18px", marginBottom: "18px" },
  card: { backgroundColor: "#131a26", border: "1px solid #2a374e", borderRadius: "10px", padding: "16px 18px" },
  cardTitle: { margin: "0 0 12px 0", fontSize: "14.5px", color: "#38bdf8", borderBottom: "1px solid #2a374e", paddingBottom: "8px" },
  formGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" },
  input: { backgroundColor: "#090d14", border: "1px solid #2a374e", color: "#fff", padding: "8px 10px", borderRadius: "6px", fontSize: "13px", width: "100%", boxSizing: "border-box" },
  controlRow: { marginBottom: "12px" },
  label: { display: "block", fontSize: "12px", color: "#94a3b8", marginBottom: "6px" },
  btnPrimary: { backgroundColor: "#38bdf8", color: "#0b0f17", border: "none", padding: "9px 14px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" },
  btnSuccess: { backgroundColor: "#10b981", color: "#0b0f17", border: "none", padding: "9px 14px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", flex: 1 },
  btnManual: { backgroundColor: "#3b82f6", color: "#fff", border: "none", padding: "9px 14px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", flex: 1 },
  btnKill: { backgroundColor: "#ef4444", color: "#fff", border: "none", padding: "9px 14px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer", flex: 1 },
  btnAmber: { backgroundColor: "#f59e0b", color: "#0b0f17", border: "none", padding: "7px 12px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" },
  btnDanger: { backgroundColor: "#ef4444", color: "#fff", border: "none", padding: "7px 12px", borderRadius: "6px", fontWeight: "bold", cursor: "pointer" },
  btnOutline: { backgroundColor: "transparent", color: "#94a3b8", border: "1px solid #2a374e", padding: "7px 12px", borderRadius: "6px", cursor: "pointer", fontSize: "12px" },
  metricsRow: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", marginBottom: "14px" },
  metricBox: { backgroundColor: "#090d14", border: "1px solid #2a374e", borderRadius: "8px", padding: "10px" },
  metricLabel: { fontSize: "11px", color: "#94a3b8" },
  metricVal: { fontSize: "18px", fontWeight: "bold", color: "#fff", marginTop: "2px" },
  metricValSmall: { fontSize: "14px", fontWeight: "bold", color: "#fff", marginTop: "4px" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "12.5px" },
  th: { textAlign: "left", padding: "8px", borderBottom: "1px solid #2a374e", color: "#94a3b8" },
  td: { padding: "8px", borderBottom: "1px solid #1e293b" },
  activeTradeBox: { backgroundColor: "rgba(16,185,129,0.1)", border: "1px solid #10b981", borderRadius: "8px", padding: "12px", fontSize: "13px", lineHeight: "1.7" },
  emptyBox: { backgroundColor: "#090d14", border: "1px dashed #2a374e", borderRadius: "8px", padding: "16px", fontSize: "13px", color: "#94a3b8", textAlign: "center" },
  logContainer: { backgroundColor: "#090d14", border: "1px solid #2a374e", borderRadius: "8px", padding: "12px", maxHeight: "220px", overflowY: "auto", fontFamily: "monospace", fontSize: "12px" },
  logLine: { padding: "3px 0", borderBottom: "1px solid #131a26" },
  logTime: { color: "#64748b" }
};
