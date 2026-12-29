import React from "react";
import { s } from "../styles";

export default function OptionChainTab({
  state, optionChain, chainLoading, fetchOptionChain,
  optQuery, setOptQuery, optResults, handleSearchOptions, handleSelectOptionSymbol,
  manOrder, setManOrder, manLtp, setManLtp, handlePlaceManualOrder
}) {
  return (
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

  );
}
