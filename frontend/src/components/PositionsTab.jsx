import React from "react";
import { s } from "../styles";

export default function PositionsTab({
  state, openPositions, allPositions, openOrders, closedOrders, realKotakPnl,
  handleRefreshPositions, handlePlaceManualOrder,
  slTicket, setSlTicket, modOrder, setModOrder, handleModifyOrder, handleCancelOrder
}) {
  return (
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

  );
}
