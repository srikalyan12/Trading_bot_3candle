import React from "react";
import { s } from "../styles";

export default function BrokerLogsTab({
  state, setActiveTab, upstoxToken, setUpstoxToken, upstoxLoading,
  handleConnectUpstox, handleDisconnectUpstox, handleTestQuote,
  handleResetDay, handleLogout, handleLogin, loginForm, setLoginForm, loading
}) {
  return (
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
  );
}
