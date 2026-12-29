import React, { useState, useEffect } from "react";

const API_BASE = "";
const WS_PROTO = window.location.protocol === "https:" ? "wss:" : "ws:";
const WS_URL = `${WS_PROTO}//${window.location.host}/ws/live`;

export default function App() {
  const [state, setState] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState("bot");

  const [loginForm, setLoginForm] = useState({
    consumer_key: "a9bbb76a-85ad-4f4f-a143-001a78d8d143",
    mobile_number: "+919789808186",
    ucc: "Y2I1Y",
    totp: "",
    mpin: "",
    proxy_url: "",
  });
  const [t1Risk, setT1Risk] = useState(8500);
  const [t2Risk, setT2Risk] = useState(12750);
  const [mode, setMode] = useState("PAPER");
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  const [lastToastId, setLastToastId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [upstoxToken, setUpstoxToken] = useState("");
  const [upstoxLoading, setUpstoxLoading] = useState(false);

  const [optionChain, setOptionChain] = useState([]);
  const [chainLoading, setChainLoading] = useState(false);
  const [optQuery, setOptQuery] = useState("");
  const [optResults, setOptResults] = useState([]);
  const [manOrder, setManOrder] = useState({
    symbol: "",
    side: "BUY",
    lots: 1,
    order_type: "MKT",
    price: "",
    trigger_price: "",
  });
  const [slTicket, setSlTicket] = useState(null);
  const [modOrder, setModOrder] = useState(null);
  const [manLtp, setManLtp] = useState(null);

  useEffect(() => {
    let ws;
    let reconnectTimer;
    const connectWS = () => {
      ws = new WebSocket(WS_URL);
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          setState(parsed);
          if (parsed.mode) setMode(parsed.mode);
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

  useEffect(() => {
    if (!state || !state.last_order_toast) return;
    if (lastToastId === null) {
      setLastToastId(state.last_order_toast.id);
      return;
    }
    if (state.last_order_toast.id !== lastToastId) {
      setLastToastId(state.last_order_toast.id);
      setToast(state.last_order_toast);
    }
  }, [state, lastToastId]);

  useEffect(() => {
    if (error) {
      setToast({ id: Date.now(), level: "ERROR", msg: error });
    }
  }, [error]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchOptionChain = async (showSpinner = false) => {
    if (showSpinner) setChainLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/option-chain`);
      const data = await res.json();
      setOptionChain(data.chain || []);
    } catch (err) {
      console.error("Option chain fetch error:", err);
    } finally {
      if (showSpinner) setChainLoading(false);
    }
  };

  const handleRefreshPositions = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/positions/refresh`, { method: "POST" });
      setState(await res.json());
    } catch (err) {
      setError("Failed to refresh positions");
    }
  };

  useEffect(() => {
    if (activeTab === "chain") {
      fetchOptionChain(true);
      const t = setInterval(() => fetchOptionChain(false), 2000);
      return () => clearInterval(t);
    }
    if (activeTab === "positions") {
      handleRefreshPositions();
      const t = setInterval(async () => {
        try {
          const res = await fetch(`${API_BASE}/api/positions/only`, { method: "POST" });
          if (res.ok) setState(await res.json());
        } catch (err) {}
      }, 1000);
      return () => clearInterval(t);
    }
  }, [activeTab]);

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
      setActiveTab("bot");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleConnectUpstox = async (e) => {
    e.preventDefault();
    setError("");
    setUpstoxLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/upstox/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ access_token: upstoxToken }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upstox connection failed");
      setState(data);
      setUpstoxToken("");
      setToast({ id: Date.now(), level: "SUCCESS", msg: "UPSTOX LIVE SPOT CONNECTED (NSE_INDEX|Nifty 50)" });
    } catch (err) {
      setError(err.message);
      setToast({ id: Date.now(), level: "ERROR", msg: err.message });
    } finally {
      setUpstoxLoading(false);
    }
  };

  const handleDisconnectUpstox = async () => {
    const res = await fetch(`${API_BASE}/api/upstox/disconnect`, { method: "POST" });
    setState(await res.json());
  };

  const handleLogout = async () => {
    if (!window.confirm("Disconnect Kotak Neo session and stop 1-second quote polling?")) return;
    try {
      const res = await fetch(`${API_BASE}/api/logout`, { method: "POST" });
      setState(await res.json());
    } catch (err) {
      setError("Failed to disconnect Kotak Neo");
    }
  };

  const handleSelectMode = async (targetMode) => {
    if (targetMode === "LIVE" && mode !== "LIVE") {
      if (!window.confirm("WARNING: Enable REAL MONEY live orders on Kotak Neo for Auto Bot?")) return;
    }
    setMode(targetMode);
    try {
      const res = await fetch(`${API_BASE}/api/configure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t1_risk: Number(t1Risk), t2_risk: Number(t2Risk), mode: targetMode, armed: state ? state.armed : false }),
      });
      setState(await res.json());
    } catch (err) {
      setError("Failed to switch mode");
    }
  };

  const handleArmBot = async (armState) => {
    try {
      const res = await fetch(`${API_BASE}/api/configure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ t1_risk: Number(t1Risk), t2_risk: Number(t2Risk), mode, armed: armState }),
      });
      setState(await res.json());
    } catch (err) {
      setError("Failed to configure bot");
    }
  };

  const handleManualMode = async () => {
    if (!window.confirm("SWITCH TO MANUAL: Disarm automated Trade 2 reversals? Open position & broker SL remain untouched.")) return;
    const res = await fetch(`${API_BASE}/api/manual-mode`, { method: "POST" });
    setState(await res.json());
  };

  const handleKillSwitch = async () => {
    if (!window.confirm("EMERGENCY KILL SWITCH: Close all open automated positions and halt bot for today?")) return;
    const res = await fetch(`${API_BASE}/api/kill-switch`, { method: "POST" });
    setState(await res.json());
  };

  const handleResetDay = async () => {
    if (!window.confirm("Reset today's R1/R2/R3 ranges and trade counters?")) return;
    const res = await fetch(`${API_BASE}/api/reset-day`, { method: "POST" });
    setState(await res.json());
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

  const handleSimExit = async (type) => {
    const res = await fetch(`${API_BASE}/api/sim/exit/${type}`, { method: "POST" });
    setState(await res.json());
  };

  const handleSearchOptions = async (qStr = optQuery) => {
    try {
      const res = await fetch(`${API_BASE}/api/options/search?q=${encodeURIComponent(qStr)}`);
      const data = await res.json();
      setOptResults(data.symbols || []);
    } catch (err) {
      setError("Option search failed");
    }
  };

  const handleSelectOptionSymbol = async (sym) => {
    setManOrder((prev) => ({ ...prev, symbol: sym }));
    try {
      const res = await fetch(`${API_BASE}/api/options/ltp?symbol=${encodeURIComponent(sym)}`);
      const data = await res.json();
      setManLtp(data.ltp);
      setManOrder((prev) => ({ ...prev, symbol: sym, price: data.ltp || prev.price }));
    } catch (err) {
      setManLtp(null);
    }
  };

  const handlePlaceManualOrder = async (e, overrideOrder = null) => {
    if (e) e.preventDefault();
    const ord = overrideOrder || manOrder;
    if (!ord.symbol) { setError("Select or type an option symbol first."); return; }
    if (state.broker_connected && state.ucc !== "TEST01" && !window.confirm(`REAL KOTAK ORDER: ${ord.side} ${ord.lots}L (${ord.lots * 65} Qty) of ${ord.symbol} [${ord.order_type}]?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/manual-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: ord.symbol, side: ord.side, lots: Number(ord.lots),
          order_type: ord.order_type, price: Number(ord.price || 0), trigger_price: Number(ord.trigger_price || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Manual order failed");
      setState(data);
      const tMsg = (data.last_order_toast && data.last_order_toast.msg) || `ORDER PLACED: ${ord.side} ${ord.lots}L ${ord.symbol} [${ord.order_type}]`;
      setToast({ id: Date.now(), level: "SUCCESS", msg: tMsg });
    } catch (err) {
      setError(err.message);
      setToast({ id: Date.now(), level: "ERROR", msg: `ORDER FAILED: ${err.message}` });
    }
  };

  const handleModifyOrder = async (e) => {
    e.preventDefault();
    if (!modOrder) return;
    try {
      const res = await fetch(`${API_BASE}/api/orders/modify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id: modOrder.order_id, order_type: modOrder.order_type,
          quantity: Number(modOrder.quantity), price: Number(modOrder.price || 0),
          trigger_price: Number(modOrder.trigger_price || 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Modify failed");
      setState(data);
      setModOrder(null);
      setToast({ id: Date.now(), level: "SUCCESS", msg: `ORDER MODIFIED: #${modOrder.order_id} (${modOrder.order_type})` });
    } catch (err) {
      setError(err.message);
      setToast({ id: Date.now(), level: "ERROR", msg: `MODIFY FAILED: ${err.message}` });
    }
  };

  const handleCancelOrder = async (orderId) => {
    if (!window.confirm(`Cancel open Kotak order #${orderId}?`)) return;
    try {
      const res = await fetch(`${API_BASE}/api/orders/cancel/${encodeURIComponent(orderId)}`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Cancel failed");
      setState(data);
      setToast({ id: Date.now(), level: "SUCCESS", msg: `ORDER CANCELLED: #${orderId}` });
    } catch (err) {
      setError(err.message);
      setToast({ id: Date.now(), level: "ERROR", msg: `CANCEL FAILED: ${err.message}` });
    }
  };

  if (!state) {
    return (
      <div style={s.page}>
        <div style={{ ...s.card, maxWidth: "420px", margin: "120px auto", textAlign: "center" }}>
          <div style={{ fontSize: "15px", fontWeight: "600", color: "#38bdf8" }}>Connecting to Trading Terminal...</div>
          <div style={{ fontSize: "12px", color: "#64748b", marginTop: "6px" }}>{WS_URL}</div>
        </div>
      </div>
    );
  }

  const openPositions = (state.positions_book || []).filter((p) => p.net_qty !== 0);
  const closedPositions = (state.positions_book || []).filter((p) => p.net_qty === 0);
  const allPositions = [...openPositions, ...closedPositions];
  const allOrders = state.orders_book || [];
  const isOrderPending = (o) => {
    const st = (o.status || "").toUpperCase();
    return st.includes("PENDING") || st === "OPEN" || st.includes("MODIFIED") || st.includes("AFTER MARKET");
  };
  const openOrders = allOrders.filter(isOrderPending);
  const closedOrders = allOrders.filter((o) => !isOrderPending(o));
  const netDayPnl = state.realized_pnl + (state.unrealized_pnl || 0);
  const realKotakPnl = (state.positions_book || []).reduce((acc, p) => acc + Number(p.pnl || 0), 0);
  const botClosedTrades = (state.paper_positions_book || []).filter((p) => p.net_qty === 0);
  const botRunningMtm = state.active_trade
    ? Math.round(((state.active_trade.ltp || state.active_trade.entry) - state.active_trade.entry) * state.active_trade.lots * 65)
    : 0;
  const botTotalPnl = Number(state.realized_pnl || 0) + botRunningMtm;

  return (
    <div style={s.page}>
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
            Positions <span style={openPositions.length > 0 ? s.navTagGreen : s.navTag}>{openPositions.length}</span>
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

      {activeTab === "bot" && (
        <div style={s.botGrid}>
          <div style={s.card}>
            <div style={s.cardHeader}>
              <h2 style={s.cardTitle}>Strategy Controls &amp; Risk Sizing</h2>
              <span style={{ fontSize: "11px", color: "#64748b" }}>09:30-15:15 IST</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
              <div>
                <label style={s.label}>Trade 1 Risk Budget (Rs)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  style={s.input}
                  value={t1Risk}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^0-9]/g, "");
                    setT1Risk(clean);
                    const val = Number(clean) || 0;
                    setT2Risk(val > 0 ? Math.round(val + val / 2) : 0);
                  }}
                  onBlur={() => {
                    const safeT1 = Math.max(500, Number(t1Risk) || 8500);
                    setT1Risk(safeT1);
                    setT2Risk(Math.round(safeT1 + safeT1 / 2));
                  }}
                />
              </div>
              <div>
                <label style={s.label}>Trade 2 Risk (Auto: T1 + T1/2)</label>
                <div style={{ ...s.input, backgroundColor: "#0d131f", color: "#38bdf8", fontWeight: "700", fontVariantNumeric: "tabular-nums", cursor: "default", userSelect: "none" }}>
                  Rs.{Number(t2Risk || 0).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            <div style={s.planPanel}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <span style={{ fontSize: "11px", fontWeight: "700", color: "#38bdf8" }}>09:25 LOCKED SL &amp; LOT PLAN</span>
                <span style={{ fontSize: "12px", fontWeight: "700", color: state.fixed_sl_pts ? "#10b981" : "#64748b" }}>
                  {state.fixed_sl_pts ? `SL: ${state.fixed_sl_pts} pts` : "Pending 09:25 IST"}
                </span>
              </div>
              {state.fixed_sl_pts ? (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div style={s.planCell}>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>T1: <strong style={{ color: "#fff" }}>{state.plan_t1_lots}L</strong> ({state.plan_t1_lots * 65} qty)</div>
                    <div style={{ fontSize: "12px", fontWeight: "700", marginTop: "3px" }}>
                      <span style={{ color: "#ef4444" }}>-Rs.{Number(state.plan_t1_loss).toLocaleString("en-IN")}</span>{" / "}
                      <span style={{ color: "#10b981" }}>+Rs.{Number(state.plan_t1_profit).toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                  <div style={s.planCell}>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>T2: <strong style={{ color: "#fff" }}>{state.plan_t2_lots}L</strong> ({state.plan_t2_lots * 65} qty)</div>
                    <div style={{ fontSize: "12px", fontWeight: "700", marginTop: "3px" }}>
                      <span style={{ color: "#ef4444" }}>-Rs.{Number(state.plan_t2_loss).toLocaleString("en-IN")}</span>{" / "}
                      <span style={{ color: "#10b981" }}>+Rs.{Number(state.plan_t2_profit).toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: "11.5px", color: "#64748b" }}>Measures 1-side CE spread (Rs.240-320) at 09:25 IST to lock daily SL points, T1/T2 lots, and exact risk/reward.</div>
              )}
            </div>

            <div style={{ marginBottom: "14px" }}>
              <label style={s.label}>Auto Bot Mode</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <button type="button" onClick={() => handleSelectMode("PAPER")} style={mode === "PAPER" ? s.btnAmber : s.btnOutline}>Paper Mode (Safe)</button>
                <button type="button" onClick={() => handleSelectMode("LIVE")} style={mode === "LIVE" ? s.btnDanger : s.btnOutline}>Live Mode (Real)</button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <button type="button" onClick={() => handleArmBot(!state.armed)} style={state.armed ? s.btnAmber : s.btnSuccess}>
                {state.armed ? "BOT RUNNING - CLICK TO PAUSE" : "START AUTO-TRADING"}
              </button>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                <button type="button" onClick={handleManualMode} style={s.btnBlue}>Switch to Manual</button>
                <button type="button" onClick={handleKillSwitch} style={s.btnDanger}>Exit All &amp; Stop</button>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={s.kpiGrid}>
              <div style={s.kpiCard}>
                <div style={s.kpiLabel}>AVAILABLE MARGIN</div>
                <div style={{ ...s.kpiVal, color: "#38bdf8" }}>{state.available_margin != null ? `Rs.${Number(state.available_margin).toLocaleString("en-IN")}` : "--"}</div>
                <button type="button" onClick={handleRefreshMargin} style={s.miniLink}>Refresh</button>
              </div>
              <div style={s.kpiCard}>
                <div style={s.kpiLabel}>AUTO BOT TOTAL P&amp;L ({state.mode})</div>
                <div style={{ ...s.kpiVal, color: botTotalPnl >= 0 ? "#10b981" : "#ef4444" }}>Rs.{botTotalPnl.toLocaleString("en-IN")}</div>
                <div style={{ fontSize: "11px", color: "#64748b" }}>Booked: Rs.{Number(state.realized_pnl || 0).toLocaleString("en-IN")} | MTM: Rs.{botRunningMtm.toLocaleString("en-IN")}</div>
              </div>
              <div style={s.kpiCard}>
                <div style={s.kpiLabel}>TRADES / HIGH-LOW</div>
                <div style={s.kpiVal}>{state.trades_today} / 2</div>
                <div style={{ fontSize: "11px", color: "#64748b" }}>{state.day_high ?? "--"} / {state.day_low ?? "--"}</div>
              </div>
            </div>

            <div style={s.card}>
              <div style={s.cardHeader}>
                <h2 style={s.cardTitle}>Cascading 5-Min Range (Stage {state.stage} / 3)</h2>
                {!state.broker_connected && <button type="button" onClick={() => setActiveTab("logs")} style={s.miniLink}>Connect Kotak Neo &gt;</button>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px" }}>
                <div style={state.stage >= 1 ? s.rangeActive : s.rangeBox}><div style={s.rangeTag}>R1 (09:15)</div><div style={s.rangeVal}>H: {state.r1.high ?? "--"}</div><div style={s.rangeVal}>L: {state.r1.low ?? "--"}</div></div>
                <div style={state.stage >= 2 ? s.rangeActive : s.rangeBox}><div style={s.rangeTag}>R2 (BREAK 1)</div><div style={s.rangeVal}>H: {state.r2.high ?? "--"}</div><div style={s.rangeVal}>L: {state.r2.low ?? "--"}</div></div>
                <div style={state.stage >= 3 ? s.rangeActive : s.rangeBox}>
                  <div style={s.rangeTag}>R3 {state.stage >= 3 ? (state.r3.is_red ? "(RED)" : "(GREEN)") : "(REF)"}</div>
                  <div style={s.rangeVal}>H: {state.r3.high ?? "--"}</div>
                  <div style={s.rangeVal}>L: {state.r3.low ?? "--"}</div>
                  {state.stage >= 3 && (
                    <div style={{ fontSize: "10.5px", marginTop: "6px", display: "flex", flexDirection: "column", gap: "3px" }}>
                      {!state.r3.is_tall && (
                        <div style={{ color: state.r3.mid_touched ? "#10b981" : "#94a3b8" }}>
                          Mid ({state.r3.mid}): <strong>{state.r3.mid_touched ? "Touched" : "Wait"}</strong>
                        </div>
                      )}
                      {state.r3.is_red ? (
                        <>
                          <div style={{ color: state.r3.plus50_touched ? "#10b981" : "#94a3b8" }}>
                            +50 Long ({state.r3.plus50_lvl}): <strong>{state.r3.plus50_touched ? "Touched" : "Wait"}</strong>
                          </div>
                          <div style={{ color: state.r3.r3_low_touched ? "#10b981" : "#94a3b8" }}>
                            R3 Low Short ({state.r3.low}): <strong>{state.r3.r3_low_touched ? "Touched" : "Wait"}</strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={{ color: state.r3.r3_high_touched ? "#10b981" : "#94a3b8" }}>
                            R3 High Long ({state.r3.high}): <strong>{state.r3.r3_high_touched ? "Touched" : "Wait"}</strong>
                          </div>
                          <div style={{ color: state.r3.minus50_touched ? "#10b981" : "#94a3b8" }}>
                            -50 Short ({state.r3.minus50_lvl}): <strong>{state.r3.minus50_touched ? "Touched" : "Wait"}</strong>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div style={s.card}>
              <div style={s.cardHeader}>
                <h2 style={s.cardTitle}>Bot Positions ({state.mode})</h2>
                <span style={{ fontSize: "12px", fontWeight: "700", color: botTotalPnl >= 0 ? "#10b981" : "#ef4444" }}>
                  Total Bot P&amp;L: Rs.{botTotalPnl.toLocaleString("en-IN")}
                </span>
              </div>

              <div style={{ fontSize: "11px", fontWeight: "700", color: "#94a3b8", marginBottom: "6px" }}>CURRENT OPEN POSITION</div>
              {state.active_trade ? (
                <div style={s.activeTradeBox}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <strong style={{ fontSize: "15px", color: "#fff" }}>{state.active_trade.symbol} ({state.active_trade.direction})</strong>
                    <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                      <span style={botRunningMtm >= 0 ? s.pillGreen : s.pillRed}>MTM: Rs.{botRunningMtm.toLocaleString("en-IN")}</span>
                      <span style={s.pillGreen}>{state.active_trade.lots}L ({state.active_trade.lots * 65} Qty)</span>
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "8px", fontSize: "13px" }}>
                    <div>Entry: <strong>Rs.{state.active_trade.entry}</strong></div>
                    <div style={{ color: "#38bdf8" }}>Live LTP: <strong>Rs.{state.active_trade.ltp ?? state.active_trade.entry}</strong></div>
                    <div style={{ color: "#ef4444" }}>SL: <strong>Rs.{state.active_trade.sl}</strong></div>
                    <div style={{ color: "#10b981" }}>Target: <strong>Rs.{state.active_trade.target}</strong></div>
                  </div>
                  {state.mode === "PAPER" && (
                    <div style={{ marginTop: "12px", display: "flex", gap: "8px" }}>
                      <button type="button" onClick={() => handleSimExit("SL_HIT")} style={s.btnDanger}>Simulate SL Hit</button>
                      <button type="button" onClick={() => handleSimExit("TARGET_HIT")} style={s.btnSuccess}>Simulate 1:2 Target</button>
                    </div>
                  )}
                </div>
              ) : (
                <div style={s.emptyBox}>{state.day_done ? "Session Complete - No Open Bot Position." : "No Open Bot Position - Watching Upstox Live Spot Stream."}</div>
              )}

              <div style={{ fontSize: "11px", fontWeight: "700", color: "#94a3b8", marginTop: "14px", marginBottom: "6px" }}>
                CLOSED BOT TRADES ({botClosedTrades.length})
              </div>
              {botClosedTrades.length > 0 ? (
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Contract</th>
                      <th style={s.th}>Side</th>
                      <th style={s.th}>Entry</th>
                      <th style={s.th}>Exit</th>
                      <th style={s.th}>Result</th>
                      <th style={s.th}>P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {botClosedTrades.map((t, i) => (
                      <tr key={i}>
                        <td style={s.td}><strong>{t.symbol}</strong></td>
                        <td style={s.td}>{t.side}</td>
                        <td style={s.td}>Rs.{t.avg_price}</td>
                        <td style={s.td}>Rs.{t.ltp}</td>
                        <td style={s.td}><span style={t.pnl >= 0 ? s.pillGreen : s.pillRed}>{t.status}</span></td>
                        <td style={{ ...s.td, fontWeight: "700", color: t.pnl >= 0 ? "#10b981" : "#ef4444" }}>Rs.{Number(t.pnl).toLocaleString("en-IN")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ fontSize: "12px", color: "#64748b", padding: "6px 0" }}>No closed bot trades yet today.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === "chain" && (
        <div style={s.chainGrid}>
          <div style={s.card}>
            <div style={s.cardHeader}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <h2 style={s.cardTitle}>Nifty Option Chain</h2>
                <span style={s.pillGreen}>EXPIRY: {state.expiry_date || state.expiry || "CONNECT KOTAK"}</span>
              </div>
              <button type="button" onClick={() => fetchOptionChain(true)} style={s.btnOutline}>{chainLoading ? "Refreshing..." : "Refresh Chain"}</button>
            </div>
            <div style={{ maxHeight: "540px", overflowY: "auto" }}>
              <table style={s.table}>
                <thead>
                  <tr>
                    <th style={{ ...s.th, color: "#10b981" }}>CALL (CE)</th>
                    <th style={{ ...s.th, textAlign: "right" }}>LTP</th>
                    <th style={{ ...s.th, textAlign: "center" }}>Order</th>
                    <th style={{ ...s.th, textAlign: "center", color: "#fff" }}>STRIKE</th>
                    <th style={{ ...s.th, textAlign: "center" }}>Order</th>
                    <th style={{ ...s.th, textAlign: "left" }}>LTP</th>
                    <th style={{ ...s.th, color: "#ef4444", textAlign: "right" }}>PUT (PE)</th>
                  </tr>
                </thead>
                <tbody>
                  {optionChain.map((row) => (
                    <tr key={row.strike} style={{ backgroundColor: row.is_atm ? "rgba(56,189,248,0.14)" : "transparent" }}>
                      <td style={{ ...s.td, fontSize: "11.5px", color: "#94a3b8" }}>{row.ce.symbol}</td>
                      <td style={{ ...s.td, textAlign: "right", fontWeight: "700", color: "#e2e8f0" }}>{row.ce.ltp != null ? `Rs.${row.ce.ltp}` : "--"}</td>
                      <td style={{ ...s.td, textAlign: "center", whiteSpace: "nowrap" }}>
                        <button type="button" onClick={() => { setManOrder({ ...manOrder, symbol: row.ce.symbol, side: "BUY", price: row.ce.ltp || "" }); setManLtp(row.ce.ltp); }} style={s.bBtn}>B</button>
                        <button type="button" onClick={() => { setManOrder({ ...manOrder, symbol: row.ce.symbol, side: "SELL", price: row.ce.ltp || "" }); setManLtp(row.ce.ltp); }} style={s.sBtn}>S</button>
                      </td>
                      <td style={{ ...s.td, textAlign: "center", fontWeight: "700", color: row.is_atm ? "#38bdf8" : "#fff" }}>{row.strike}</td>
                      <td style={{ ...s.td, textAlign: "center", whiteSpace: "nowrap" }}>
                        <button type="button" onClick={() => { setManOrder({ ...manOrder, symbol: row.pe.symbol, side: "BUY", price: row.pe.ltp || "" }); setManLtp(row.pe.ltp); }} style={s.bBtn}>B</button>
                        <button type="button" onClick={() => { setManOrder({ ...manOrder, symbol: row.pe.symbol, side: "SELL", price: row.pe.ltp || "" }); setManLtp(row.pe.ltp); }} style={s.sBtn}>S</button>
                      </td>
                      <td style={{ ...s.td, textAlign: "left", fontWeight: "700", color: "#e2e8f0" }}>{row.pe.ltp != null ? `Rs.${row.pe.ltp}` : "--"}</td>
                      <td style={{ ...s.td, fontSize: "11.5px", color: "#94a3b8", textAlign: "right" }}>{row.pe.symbol}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={s.card}>
            <div style={s.cardHeader}><h2 style={s.cardTitle}>Quick Order Ticket ({state.broker_connected ? "REAL KOTAK" : "SIMULATION"})</h2></div>
            <div style={{ marginBottom: "12px" }}>
              <label style={s.label}>Search Strike (e.g. 25250CE)</label>
              <div style={{ display: "flex", gap: "6px" }}>
                <input style={s.input} placeholder="Type strike..." value={optQuery} onChange={(e) => { setOptQuery(e.target.value); handleSearchOptions(e.target.value); }} />
                <button type="button" onClick={() => handleSearchOptions(optQuery)} style={s.btnPrimary}>Find</button>
              </div>
              {optResults.length > 0 && (
                <div style={s.searchDrop}>
                  {optResults.map((sym) => (
                    <div key={sym} onClick={() => handleSelectOptionSymbol(sym)} style={{ padding: "6px 10px", fontSize: "12px", cursor: "pointer", backgroundColor: manOrder.symbol === sym ? "#1e293b" : "transparent", color: manOrder.symbol === sym ? "#38bdf8" : "#e2e8f0", borderBottom: "1px solid #131a26" }}>{sym}</div>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handlePlaceManualOrder} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={s.label}>Selected Contract {manLtp != null ? `(LTP: Rs.${manLtp})` : ""}</label>
                <input style={s.input} placeholder="Click [B] or [S] in chain" value={manOrder.symbol} onChange={(e) => setManOrder({ ...manOrder, symbol: e.target.value.toUpperCase() })} required />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={s.label}>Side</label>
                  <select style={s.input} value={manOrder.side} onChange={(e) => setManOrder({ ...manOrder, side: e.target.value })}><option value="BUY">BUY (Long)</option><option value="SELL">SELL (Short / Exit)</option></select>
                </div>
                <div>
                  <label style={s.label}>Lots ({manOrder.lots * 65} Qty)</label>
                  <input type="number" min={1} max={200} style={s.input} value={manOrder.lots} onChange={(e) => setManOrder({ ...manOrder, lots: Math.max(1, Number(e.target.value)) })} />
                </div>
              </div>
              <div>
                <label style={s.label}>Order Type</label>
                <select style={s.input} value={manOrder.order_type} onChange={(e) => { const nextType = e.target.value; const refPx = Number(manLtp || manOrder.price || 100); const defTrig = Math.max(1, Number((refPx * (manOrder.side === "SELL" ? 0.9 : 1.1)).toFixed(1))); const defLim = Math.max(0.5, Number((defTrig + (manOrder.side === "SELL" ? -2 : 2)).toFixed(1))); setManOrder({ ...manOrder, order_type: nextType, trigger_price: nextType === "SL" || nextType === "SL-M" ? manOrder.trigger_price || defTrig : "", price: nextType === "SL" ? defLim : nextType === "L" ? manOrder.price || refPx : manOrder.price }); }}>
                  <option value="MKT">MARKET (MKT)</option><option value="L">LIMIT (L)</option><option value="SL">SL-LIMIT (SL)</option><option value="SL-M">SL-MARKET (SL-M)</option>
                </select>
              </div>
              {(manOrder.order_type === "SL" || manOrder.order_type === "SL-M") && (
                <div><label style={s.label}>Trigger Price (Rs)</label><input type="number" step="0.05" style={s.input} value={manOrder.trigger_price} onChange={(e) => setManOrder({ ...manOrder, trigger_price: e.target.value })} required /></div>
              )}
              {(manOrder.order_type === "L" || manOrder.order_type === "SL") && (
                <div><label style={s.label}>Limit Price (Rs)</label><input type="number" step="0.05" style={s.input} value={manOrder.price} onChange={(e) => setManOrder({ ...manOrder, price: e.target.value })} required /></div>
              )}
              <button type="submit" style={manOrder.side === "BUY" ? s.btnSuccess : s.btnDanger}>{manOrder.side} {manOrder.lots}L [{manOrder.order_type}] ({state.broker_connected ? "KOTAK REAL" : "SIM"})</button>
            </form>
          </div>
        </div>
      )}

      {activeTab === "positions" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={s.card}>
            <div style={s.cardHeader}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <h2 style={s.cardTitle}>Kotak Neo Positions ({openPositions.length})</h2>
                <span style={state.broker_connected ? s.pillRed : s.pillMuted}>{state.broker_connected ? "REAL KOTAK LIVE ACCOUNT" : "BROKER OFFLINE"}</span>
              </div>
              <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                <span style={{ fontSize: "13px", fontWeight: "700", color: realKotakPnl >= 0 ? "#10b981" : "#ef4444" }}>Real Kotak P&amp;L: Rs.{realKotakPnl.toLocaleString("en-IN")}</span>
                <button type="button" onClick={handleRefreshPositions} style={s.btnOutline}>Refresh</button>
              </div>
            </div>

            {allPositions.length > 0 ? (
              <table style={s.table}>
                <colgroup>
                  <col style={{ width: "21%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "12%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "13%" }} />
                  <col style={{ width: "21%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={s.th}>Contract</th><th style={s.th}>Status / Side</th><th style={s.th}>Qty (Lots)</th>
                    <th style={s.th}>Avg Entry</th><th style={s.th}>LTP</th><th style={s.th}>P&amp;L</th><th style={s.th}>Quick Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allPositions.map((pos, idx) => {
                    const isOpen = pos.net_qty !== 0;
                    return (
                      <tr key={idx} style={{ opacity: isOpen ? 1 : 0.52, backgroundColor: isOpen ? "transparent" : "rgba(15,23,42,0.45)" }}>
                        <td style={s.td}><strong>{pos.symbol}</strong></td>
                        <td style={s.td}>
                          {isOpen ? (
                            <span style={pos.net_qty > 0 ? s.pillGreen : s.pillRed}>{pos.side || (pos.net_qty > 0 ? "LONG" : "SHORT")}</span>
                          ) : (
                            <span style={s.pillMuted}>CLOSED</span>
                          )}
                        </td>
                        <td style={{ ...s.td, color: isOpen ? (pos.net_qty > 0 ? "#10b981" : "#ef4444") : "#64748b" }}>
                          {pos.net_qty} ({Math.abs(pos.net_qty) / 65}L)
                        </td>
                        <td style={s.td}>Rs.{pos.avg_price}</td>
                        <td style={s.td}>Rs.{pos.ltp}</td>
                        <td style={{ ...s.td, fontWeight: "700", color: pos.pnl >= 0 ? "#10b981" : "#ef4444" }}>Rs.{Number(pos.pnl).toLocaleString("en-IN")}</td>
                        <td style={{ ...s.td, whiteSpace: "nowrap" }}>
                          {isOpen ? (
                            <>
                              <button type="button" onClick={() => handlePlaceManualOrder(null, { symbol: pos.symbol, side: pos.net_qty > 0 ? "BUY" : "SELL", lots: 1, order_type: "MKT", price: 0 })} style={{ ...s.btnSuccess, padding: "4px 8px", fontSize: "11px", marginRight: "5px" }}>+1L</button>
                              <button type="button" onClick={() => { const trig = Math.max(1, Number((pos.ltp * (pos.net_qty > 0 ? 0.9 : 1.1)).toFixed(1))); const lim = Math.max(0.5, Number((trig + (pos.net_qty > 0 ? -2 : 2)).toFixed(1))); setSlTicket({ symbol: pos.symbol, side: pos.net_qty > 0 ? "SELL" : "BUY", lots: Math.max(1, Math.abs(pos.net_qty) / 65), order_type: "SL", trigger_price: trig, price: lim }); }} style={{ ...s.btnAmber, padding: "4px 8px", fontSize: "11px", marginRight: "5px" }}>SL-L</button>
                              <button type="button" onClick={() => { const trig = Math.max(1, Number((pos.ltp * (pos.net_qty > 0 ? 0.9 : 1.1)).toFixed(1))); setSlTicket({ symbol: pos.symbol, side: pos.net_qty > 0 ? "SELL" : "BUY", lots: Math.max(1, Math.abs(pos.net_qty) / 65), order_type: "SL-M", trigger_price: trig, price: 0 }); }} style={{ backgroundColor: "#8b5cf6", color: "#fff", border: "none", borderRadius: "6px", padding: "4px 8px", fontSize: "11px", fontWeight: "700", cursor: "pointer", marginRight: "5px" }}>SL-M</button>
                              <button type="button" onClick={() => handlePlaceManualOrder(null, { symbol: pos.symbol, side: pos.net_qty > 0 ? "SELL" : "BUY", lots: Math.max(1, Math.abs(pos.net_qty) / 65), order_type: "MKT", price: 0 })} style={{ ...s.btnDanger, padding: "4px 8px", fontSize: "11px" }}>Square Off</button>
                            </>
                          ) : (
                            <span style={{ fontSize: "11px", color: "#64748b" }}>Settled</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div style={s.emptyBox}>No positions in Kotak Neo today.</div>
            )}

            {slTicket && (
              <form onSubmit={(e) => { handlePlaceManualOrder(e, slTicket); setSlTicket(null); }} style={{ marginTop: "14px", backgroundColor: "rgba(245,158,11,0.1)", border: "1px solid #f59e0b", borderRadius: "8px", padding: "12px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "10px", alignItems: "end" }}>
                <div><label style={s.label}>SL Order ({slTicket.order_type})</label><div style={{ fontSize: "12.5px", fontWeight: "700", color: "#fff" }}>{slTicket.side} {slTicket.symbol} ({slTicket.lots}L)</div></div>
                <div><label style={s.label}>Trigger Price (Rs)</label><input type="number" step="0.05" style={s.input} value={slTicket.trigger_price} onChange={(e) => setSlTicket({ ...slTicket, trigger_price: e.target.value })} required /></div>
                {slTicket.order_type === "SL" && (<div><label style={s.label}>Limit Price (Rs)</label><input type="number" step="0.05" style={s.input} value={slTicket.price} onChange={(e) => setSlTicket({ ...slTicket, price: e.target.value })} required /></div>)}
                <div style={{ display: "flex", gap: "8px" }}><button type="submit" style={s.btnAmber}>Place {slTicket.order_type}</button><button type="button" onClick={() => setSlTicket(null)} style={s.btnOutline}>Cancel</button></div>
              </form>
            )}
          </div>

          <div style={s.card}>
            <div style={s.cardHeader}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <h2 style={s.cardTitle}>Open / Pending Orders ({openOrders.length})</h2>
                <span style={s.pillAmber}>MODIFY TO MKT / LIMIT / SL / SL-M</span>
              </div>
              <button type="button" onClick={handleRefreshPositions} style={s.btnOutline}>Sync Orders</button>
            </div>
            {openOrders.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Time / ID</th><th style={s.th}>Contract</th><th style={s.th}>Side / Type</th>
                      <th style={s.th}>Qty</th><th style={s.th}>Trigger / Price</th><th style={s.th}>Status</th><th style={s.th}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openOrders.map((o) => (
                      <tr key={o.order_id}>
                        <td style={s.td}><div style={{ fontWeight: "600", color: "#e2e8f0" }}>{o.time || "--"}</div><div style={{ fontSize: "10.5px", color: "#64748b" }}>#{o.order_id}</div></td>
                        <td style={s.td}><strong>{o.symbol}</strong></td>
                        <td style={s.td}><span style={o.side === "BUY" ? s.pillGreen : s.pillRed}>{o.side}</span> <span style={s.pillMuted}>{o.order_type}</span></td>
                        <td style={s.td}>{o.qty} ({o.qty / 65}L)</td>
                        <td style={s.td}>{o.trigger_price > 0 ? `Trig: Rs.${o.trigger_price}` : ""}{o.trigger_price > 0 && o.price > 0 ? " | " : ""}{o.price > 0 ? `Px: Rs.${o.price}` : o.trigger_price === 0 ? "MKT" : ""}</td>
                        <td style={s.td}><span style={s.pillAmber}>{(o.status || "").toUpperCase()}</span></td>
                        <td style={s.td}>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button type="button" onClick={() => setModOrder({ order_id: o.order_id, symbol: o.symbol, order_type: o.order_type || "SL", quantity: o.qty, trigger_price: o.trigger_price || o.price || 0, price: o.price || o.trigger_price || 0 })} style={{ ...s.btnBlue, padding: "4px 8px", fontSize: "11px" }}>Modify</button>
                            <button type="button" onClick={() => handleCancelOrder(o.order_id)} style={{ ...s.btnDanger, padding: "4px 8px", fontSize: "11px" }}>Cancel</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={s.emptyBox}>No open or pending orders in Kotak Neo right now.</div>
            )}

            {modOrder && (
              <form onSubmit={handleModifyOrder} style={{ marginTop: "14px", backgroundColor: "rgba(37,99,235,0.12)", border: "1px solid #3b82f6", borderRadius: "8px", padding: "12px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: "10px", alignItems: "end" }}>
                <div>
                  <label style={s.label}>Modify #{modOrder.order_id}</label>
                  <div style={{ fontSize: "12.5px", fontWeight: "700", color: "#fff" }}>{modOrder.symbol}</div>
                </div>
                <div>
                  <label style={s.label}>Convert Order Type</label>
                  <select style={s.input} value={modOrder.order_type} onChange={(e) => setModOrder({ ...modOrder, order_type: e.target.value })}>
                    <option value="SL">SL-LIMIT (SL)</option>
                    <option value="SL-M">SL-MARKET (SL-M)</option>
                    <option value="L">LIMIT (L)</option>
                    <option value="MKT">MARKET (MKT)</option>
                  </select>
                </div>
                <div>
                  <label style={s.label}>Qty (65/Lot)</label>
                  <input type="number" step={65} min={65} style={s.input} value={modOrder.quantity} onChange={(e) => setModOrder({ ...modOrder, quantity: e.target.value })} required />
                </div>
                {(modOrder.order_type === "SL" || modOrder.order_type === "SL-M") && (
                  <div>
                    <label style={s.label}>Trigger Price (Rs)</label>
                    <input type="number" step="0.05" style={s.input} value={modOrder.trigger_price} onChange={(e) => setModOrder({ ...modOrder, trigger_price: e.target.value })} required />
                  </div>
                )}
                {(modOrder.order_type === "L" || modOrder.order_type === "SL") && (
                  <div>
                    <label style={s.label}>Limit Price (Rs)</label>
                    <input type="number" step="0.05" style={s.input} value={modOrder.price} onChange={(e) => setModOrder({ ...modOrder, price: e.target.value })} required />
                  </div>
                )}
                <div style={{ display: "flex", gap: "8px" }}>
                  <button type="submit" style={modOrder.order_type === "MKT" ? s.btnDanger : s.btnBlue}>
                    {modOrder.order_type === "MKT" ? "Execute MKT" : `Update ${modOrder.order_type}`}
                  </button>
                  <button type="button" onClick={() => setModOrder(null)} style={s.btnOutline}>Close</button>
                </div>
              </form>
            )}
          </div>

          <div style={s.card}>
            <div style={s.cardHeader}>
              <h2 style={s.cardTitle}>Closed / Executed Orders ({closedOrders.length})</h2>
              <span style={s.pillMuted}>COMPLETE / REJECTED / CANCELLED</span>
            </div>
            {closedOrders.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <table style={s.table}>
                  <thead>
                    <tr>
                      <th style={s.th}>Time / ID</th><th style={s.th}>Contract</th><th style={s.th}>Side / Type</th>
                      <th style={s.th}>Qty</th><th style={s.th}>Price</th><th style={s.th}>Status</th><th style={s.th}>Note / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {closedOrders.map((o) => {
                      const st = (o.status || "").toUpperCase();
                      const isDone = st.includes("COMPLETE") || st.includes("TRADED") || st.includes("FILLED");
                      return (
                        <tr key={o.order_id}>
                          <td style={s.td}><div style={{ fontWeight: "600", color: "#e2e8f0" }}>{o.time || "--"}</div><div style={{ fontSize: "10.5px", color: "#64748b" }}>#{o.order_id}</div></td>
                          <td style={s.td}><strong>{o.symbol}</strong></td>
                          <td style={s.td}><span style={o.side === "BUY" ? s.pillGreen : s.pillRed}>{o.side}</span> <span style={s.pillMuted}>{o.order_type}</span></td>
                          <td style={s.td}>{o.qty} ({o.qty / 65}L)</td>
                          <td style={s.td}>{o.price > 0 ? `Rs.${o.price}` : "MKT"}</td>
                          <td style={s.td}><span style={isDone ? s.pillGreen : s.pillRed}>{st}</span></td>
                          <td style={s.td}><span style={{ fontSize: "11.5px", color: o.reason ? "#fca5a5" : "#64748b" }}>{o.reason || (isDone ? "Executed on NSE" : "--")}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={s.emptyBox}>No completed, rejected, or cancelled orders yet today.</div>
            )}
          </div>
        </div>
      )}

      {activeTab === "logs" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={s.card}>
            <div style={s.cardHeader}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <h2 style={s.cardTitle}>Upstox Live Spot Data Feed (NSE:NIFTY 0-Delay)</h2>
                <span style={state.upstox_connected ? s.pillGreen : s.pillMuted}>{state.upstox_connected ? "UPSTOX LIVE" : "DISCONNECTED"}</span>
              </div>
              {state.upstox_connected && (
                <button type="button" onClick={handleDisconnectUpstox} style={s.btnDanger}>Disconnect Upstox</button>
              )}
            </div>
            {state.upstox_connected ? (
              <div style={{ backgroundColor: "rgba(16,185,129,0.1)", border: "1px solid #10b981", borderRadius: "8px", padding: "12px 16px" }}>
                <strong style={{ color: "#10b981" }}>Connected to Upstox Official Market Feed (NSE_INDEX|Nifty 50)</strong>
                <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>Streaming 0-delay Nifty 50 Spot &amp; exact 5-min OHLC candles for R1 / R2 / R3.</div>
              </div>
            ) : (
              <form onSubmit={handleConnectUpstox} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "10px", alignItems: "end" }}>
                <div>
                  <label style={s.label}>Upstox Daily Access Token (Paste from Upstox Developer Portal &rarr; Generate Token)</label>
                  <input type="password" style={s.input} placeholder="Paste Upstox Access Token..." value={upstoxToken} onChange={(e) => setUpstoxToken(e.target.value)} required />
                </div>
                <button type="submit" style={s.btnPrimary} disabled={upstoxLoading}>{upstoxLoading ? "Connecting..." : "Connect Upstox"}</button>
              </form>
            )}
          </div>


          <div style={s.card}>
            <div style={s.cardHeader}>
              <h2 style={s.cardTitle}>Kotak Neo API Connection (Static IP: 45.196.196.73)</h2>
              <div style={{ display: "flex", gap: "8px" }}>
                <button type="button" onClick={handleTestQuote} style={s.btnOutline}>Fetch Spot Now</button>
                <button type="button" onClick={handleResetDay} style={s.btnOutline}>Reset Day State</button>
                {state.broker_connected && <button type="button" onClick={handleLogout} style={s.btnDanger}>Disconnect Kotak ({state.ucc})</button>}
              </div>
            </div>
            {state.broker_connected ? (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "rgba(16,185,129,0.1)", border: "1px solid #10b981", borderRadius: "8px", padding: "12px 16px" }}>
                <div>
                  <strong style={{ color: "#10b981" }}>Connected to Kotak Neo (UCC: {state.ucc})</strong>
                  <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>Active Expiry: {state.expiry_date || state.expiry || "WEEKLY"} | 1-Second Heartbeat Active</div>
                </div>
                <button type="button" onClick={() => setActiveTab("bot")} style={s.btnPrimary}>Go to Auto Bot &gt;</button>
              </div>
            ) : (
              <form onSubmit={handleLogin} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", alignItems: "end" }}>
                <div><label style={s.label}>Consumer Key</label><input style={s.input} value={loginForm.consumer_key} onChange={(e) => setLoginForm({ ...loginForm, consumer_key: e.target.value })} required /></div>
                <div><label style={s.label}>Mobile Number</label><input style={s.input} value={loginForm.mobile_number} onChange={(e) => setLoginForm({ ...loginForm, mobile_number: e.target.value })} required /></div>
                <div><label style={s.label}>Client Code (UCC)</label><input style={s.input} value={loginForm.ucc} onChange={(e) => setLoginForm({ ...loginForm, ucc: e.target.value })} required /></div>
                <div><label style={s.label}>6-Digit TOTP</label><input style={s.input} placeholder="Authenticator TOTP" maxLength={6} value={loginForm.totp} onChange={(e) => setLoginForm({ ...loginForm, totp: e.target.value })} required /></div>
                <div><label style={s.label}>6-Digit MPIN</label><input style={s.input} type="password" placeholder="MPIN" maxLength={6} value={loginForm.mpin} onChange={(e) => setLoginForm({ ...loginForm, mpin: e.target.value })} required /></div>
                <button type="submit" style={s.btnPrimary} disabled={loading}>{loading ? "Authenticating..." : "Connect Kotak Neo"}</button>
              </form>
            )}
          </div>

          <div style={s.card}>
            <div style={s.cardHeader}><h2 style={s.cardTitle}>Execution &amp; State Machine Audit Log ({state.logs.length})</h2></div>
            <div style={s.logContainer}>
              {state.logs.map((log, i) => (
                <div key={i} style={s.logLine}>
                  <span style={{ color: "#64748b" }}>[{log.time}]</span>{" "}
                  <span style={{ color: log.level === "SUCCESS" ? "#10b981" : log.level === "ERROR" ? "#ef4444" : log.level === "WARN" ? "#f59e0b" : "#cbd5e1" }}>{log.msg}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const s = {
  page: { backgroundColor: "#090d14", color: "#e2e8f0", minHeight: "100vh", padding: "14px 20px 56px", fontFamily: "Inter, system-ui, sans-serif" },
  topBar: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", backgroundColor: "#111827", padding: "10px 16px", borderRadius: "10px", border: "1px solid #1f2937", marginBottom: "16px" },
  brand: { fontSize: "15px", fontWeight: "800", letterSpacing: "0.5px", color: "#fff" },
  subBrand: { fontSize: "11px", color: "#64748b", marginTop: "2px", fontVariantNumeric: "tabular-nums", minWidth: "235px" },
  bottomBar: { position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 50, display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#111827", borderTop: "1px solid #1f2937", padding: "8px 20px" },
  navGroup: { display: "flex", gap: "6px", backgroundColor: "#090d14", padding: "4px", borderRadius: "8px", border: "1px solid #1f2937" },
  navBtn: { backgroundColor: "transparent", color: "#94a3b8", border: "none", padding: "7px 14px", borderRadius: "6px", fontSize: "12.5px", fontWeight: "600", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" },
  navActive: { backgroundColor: "#1e293b", color: "#38bdf8", border: "none", padding: "7px 14px", borderRadius: "6px", fontSize: "12.5px", fontWeight: "700", cursor: "pointer", display: "flex", alignItems: "center", gap: "6px" },
  navTag: { backgroundColor: "#0f172a", color: "#64748b", padding: "1px 6px", borderRadius: "4px", fontSize: "10.5px" },
  navTagGreen: { backgroundColor: "rgba(16,185,129,0.2)", color: "#10b981", padding: "1px 6px", borderRadius: "4px", fontSize: "10.5px" },
  pillGreen: { backgroundColor: "rgba(16,185,129,0.12)", color: "#10b981", border: "1px solid rgba(16,185,129,0.4)", padding: "4px 9px", borderRadius: "6px", fontSize: "11px", fontWeight: "700" },
  pillRed: { backgroundColor: "rgba(239,68,68,0.12)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.4)", padding: "4px 9px", borderRadius: "6px", fontSize: "11px", fontWeight: "700" },
  pillAmber: { backgroundColor: "rgba(245,158,11,0.12)", color: "#f59e0b", border: "1px solid rgba(245,158,11,0.4)", padding: "4px 9px", borderRadius: "6px", fontSize: "11px", fontWeight: "700" },
  pillMuted: { backgroundColor: "#1e293b", color: "#94a3b8", padding: "4px 9px", borderRadius: "6px", fontSize: "11px", fontWeight: "700" },
  errorBanner: { display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "rgba(239,68,68,0.15)", border: "1px solid #ef4444", color: "#fca5a5", padding: "8px 14px", borderRadius: "8px", marginBottom: "14px", fontSize: "12.5px" },
  botGrid: { display: "grid", gridTemplateColumns: "minmax(320px, 420px) 1fr", gap: "16px", alignItems: "start" },
  chainGrid: { display: "grid", gridTemplateColumns: "1fr 340px", gap: "16px", alignItems: "start" },
  card: { backgroundColor: "#111827", border: "1px solid #1f2937", borderRadius: "10px", padding: "16px" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid #1f2937", paddingBottom: "10px", marginBottom: "14px" },
  cardTitle: { margin: 0, fontSize: "14px", fontWeight: "700", color: "#f8fafc" },
  label: { display: "block", fontSize: "11.5px", color: "#94a3b8", marginBottom: "5px", fontWeight: "500" },
  input: { backgroundColor: "#090d14", border: "1px solid #2a374e", color: "#fff", padding: "8px 10px", borderRadius: "6px", fontSize: "13px", width: "100%", boxSizing: "border-box" },
  planPanel: { backgroundColor: "#090d14", border: "1px solid #1f2937", borderRadius: "8px", padding: "10px 12px", marginBottom: "14px" },
  planCell: { backgroundColor: "#111827", border: "1px solid #1f2937", borderRadius: "6px", padding: "8px" },
  kpiGrid: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "12px" },
  kpiCard: { backgroundColor: "#111827", border: "1px solid #1f2937", borderRadius: "10px", padding: "12px 14px" },
  kpiLabel: { fontSize: "10.5px", color: "#64748b", fontWeight: "700", letterSpacing: "0.4px" },
  kpiVal: { fontSize: "19px", fontWeight: "800", color: "#fff", marginTop: "4px" },
  miniLink: { background: "none", border: "none", color: "#38bdf8", fontSize: "11px", padding: 0, marginTop: "4px", cursor: "pointer", fontWeight: "600" },
  rangeBox: { backgroundColor: "#090d14", border: "1px solid #1f2937", borderRadius: "8px", padding: "10px" },
  rangeActive: { backgroundColor: "#090d14", border: "1px solid #38bdf8", borderRadius: "8px", padding: "10px" },
  rangeTag: { fontSize: "10.5px", fontWeight: "700", color: "#94a3b8", marginBottom: "4px" },
  rangeVal: { fontSize: "13px", fontWeight: "700", color: "#fff", fontFamily: "monospace" },
  activeTradeBox: { backgroundColor: "rgba(16,185,129,0.08)", border: "1px solid #10b981", borderRadius: "8px", padding: "14px" },
  emptyBox: { backgroundColor: "#090d14", border: "1px dashed #1f2937", borderRadius: "8px", padding: "18px", fontSize: "12.5px", color: "#64748b", textAlign: "center" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "12.5px", tableLayout: "fixed", fontVariantNumeric: "tabular-nums" },
  th: { textAlign: "left", padding: "8px", borderBottom: "1px solid #1f2937", color: "#64748b", fontSize: "11px", textTransform: "uppercase" },
  td: { padding: "8px", borderBottom: "1px solid #161f30" },
  bBtn: { backgroundColor: "#2563eb", color: "#fff", border: "none", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", fontWeight: "700", cursor: "pointer", marginRight: "4px" },
  sBtn: { backgroundColor: "#dc2626", color: "#fff", border: "none", borderRadius: "4px", padding: "3px 8px", fontSize: "11px", fontWeight: "700", cursor: "pointer" },
  searchDrop: { marginTop: "6px", maxHeight: "120px", overflowY: "auto", backgroundColor: "#090d14", border: "1px solid #2a374e", borderRadius: "6px" },
  btnPrimary: { backgroundColor: "#38bdf8", color: "#090d14", border: "none", padding: "9px 14px", borderRadius: "6px", fontWeight: "700", fontSize: "12.5px", cursor: "pointer" },
  btnSuccess: { backgroundColor: "#10b981", color: "#090d14", border: "none", padding: "10px 14px", borderRadius: "6px", fontWeight: "700", fontSize: "12.5px", cursor: "pointer" },
  btnBlue: { backgroundColor: "#2563eb", color: "#fff", border: "none", padding: "9px 12px", borderRadius: "6px", fontWeight: "700", fontSize: "12px", cursor: "pointer" },
  btnAmber: { backgroundColor: "#f59e0b", color: "#090d14", border: "none", padding: "9px 12px", borderRadius: "6px", fontWeight: "700", fontSize: "12.5px", cursor: "pointer" },
  btnDanger: { backgroundColor: "#ef4444", color: "#fff", border: "none", padding: "9px 12px", borderRadius: "6px", fontWeight: "700", fontSize: "12px", cursor: "pointer" },
  btnOutline: { backgroundColor: "transparent", color: "#94a3b8", border: "1px solid #2a374e", padding: "8px 12px", borderRadius: "6px", fontWeight: "600", fontSize: "12px", cursor: "pointer" },
  logContainer: { backgroundColor: "#090d14", border: "1px solid #1f2937", borderRadius: "8px", padding: "12px", maxHeight: "420px", overflowY: "auto", fontFamily: "monospace", fontSize: "12px" },
  logLine: { padding: "4px 0", borderBottom: "1px solid #111827" },
};
