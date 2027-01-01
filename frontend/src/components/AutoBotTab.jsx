import React from "react";
import { s } from "../styles";

export default function AutoBotTab({
  state, setActiveTab, t1Risk, setT1Risk, t2Risk, setT2Risk, mode,
  handleSelectMode, handleArmBot, handleManualMode, handleKillSwitch,
  handleRefreshMargin, handleSimExit, botTotalPnl, botRunningMtm, botClosedTrades
}) {
  return (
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
                <div style={state.stage >= 2 ? s.rangeActive : s.rangeBox}>
                  <div style={s.rangeTag}>R2 (BREAK 1)</div>
                  <div style={s.rangeVal}>H: {state.r2.high ?? "--"}</div>
                  <div style={s.rangeVal}>L: {state.r2.low ?? "--"}</div>
                  <div style={{ ...s.rangeVal, color: "#38bdf8" }}>C: {state.r2.close ?? "--"}</div>
                </div>
                <div style={state.stage >= 3 ? s.rangeActive : s.rangeBox}>
                  <div style={s.rangeTag}>R3 {state.stage >= 3 ? (state.r3.is_red ? "(RED)" : "(GREEN)") : "(REF)"}</div>
                  <div style={s.rangeVal}>H: {state.r3.high ?? "--"}</div>
                  <div style={s.rangeVal}>L: {state.r3.low ?? "--"}</div>
                  <div style={{ ...s.rangeVal, color: "#38bdf8" }}>C: {state.r3.close ?? "--"}</div>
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

  );
}
