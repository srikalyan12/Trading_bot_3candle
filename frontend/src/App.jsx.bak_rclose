import React, { useState, useEffect } from "react";
import { s } from "./styles";
import TopBar from "./components/TopBar";
import AutoBotTab from "./components/AutoBotTab";
import OptionChainTab from "./components/OptionChainTab";
import PositionsTab from "./components/PositionsTab";
import BrokerLogsTab from "./components/BrokerLogsTab";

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
      <TopBar
        state={state} wsConnected={wsConnected} activeTab={activeTab} setActiveTab={setActiveTab}
        openPositionsCount={openPositions.length} toast={toast} setToast={setToast} error={error} setError={setError}
      />

      {activeTab === "bot" && (
        <AutoBotTab
          state={state} setActiveTab={setActiveTab} t1Risk={t1Risk} setT1Risk={setT1Risk} t2Risk={t2Risk} setT2Risk={setT2Risk}
          mode={mode} handleSelectMode={handleSelectMode} handleArmBot={handleArmBot} handleManualMode={handleManualMode}
          handleKillSwitch={handleKillSwitch} handleRefreshMargin={handleRefreshMargin} handleSimExit={handleSimExit}
          botTotalPnl={botTotalPnl} botRunningMtm={botRunningMtm} botClosedTrades={botClosedTrades}
        />
      )}

      {activeTab === "chain" && (
        <OptionChainTab
          state={state} optionChain={optionChain} chainLoading={chainLoading} fetchOptionChain={fetchOptionChain}
          optQuery={optQuery} setOptQuery={setOptQuery} optResults={optResults} handleSearchOptions={handleSearchOptions}
          handleSelectOptionSymbol={handleSelectOptionSymbol} manOrder={manOrder} setManOrder={setManOrder}
          manLtp={manLtp} setManLtp={setManLtp} handlePlaceManualOrder={handlePlaceManualOrder}
        />
      )}

      {activeTab === "positions" && (
        <PositionsTab
          state={state} openPositions={openPositions} allPositions={allPositions} openOrders={openOrders}
          closedOrders={closedOrders} realKotakPnl={realKotakPnl} handleRefreshPositions={handleRefreshPositions}
          handlePlaceManualOrder={handlePlaceManualOrder} slTicket={slTicket} setSlTicket={setSlTicket}
          modOrder={modOrder} setModOrder={setModOrder} handleModifyOrder={handleModifyOrder} handleCancelOrder={handleCancelOrder}
        />
      )}

      {activeTab === "logs" && (
        <BrokerLogsTab
          state={state} setActiveTab={setActiveTab} upstoxToken={upstoxToken} setUpstoxToken={setUpstoxToken}
          upstoxLoading={upstoxLoading} handleConnectUpstox={handleConnectUpstox} handleDisconnectUpstox={handleDisconnectUpstox}
          handleTestQuote={handleTestQuote} handleResetDay={handleResetDay} handleLogout={handleLogout}
          handleLogin={handleLogin} loginForm={loginForm} setLoginForm={setLoginForm} loading={loading}
        />
      )}
    </div>
  );
}
