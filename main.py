import os
import json
import time
import math
import asyncio
import datetime
import threading
import logging
from typing import Optional, Dict, Any, List, Tuple
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

try:
    from neo_api_client import NeoAPI
except ImportError:
    NeoAPI = None

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("NiftyCascadingBot")

app = FastAPI(title="Nifty 5-Min Cascading Range & Adjacent-Strike Kotak Neo Bot (1-Sec Guaranteed Heartbeat)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================================
# PYDANTIC REQUEST MODELS
# =====================================================================
class LoginRequest(BaseModel):
    consumer_key: str
    mobile_number: str
    ucc: str
    totp: str
    mpin: str
    proxy_url: Optional[str] = ""

class ConfigRequest(BaseModel):
    t1_risk: float = 8500.0
    t2_risk: float = 12750.0
    mode: str = "PAPER"
    armed: bool = True

class ManualOrderRequest(BaseModel):
    symbol: str
    side: str = "BUY"
    lots: int = 1
    order_type: str = "MKT"     # "MKT", "L", "SL", or "SL-M"
    price: float = 0.0
    trigger_price: float = 0.0

class ModifyOrderRequest(BaseModel):
    order_id: str
    order_type: str = "SL"
    quantity: int
    price: float = 0.0
    trigger_price: float = 0.0

class UpstoxTokenRequest(BaseModel):
    access_token: str

class SimTickRequest(BaseModel):
    timestamp: str
    spot_ltp: float
    is_candle_close: bool = False
    open_p: Optional[float] = None
    high_p: Optional[float] = None
    low_p: Optional[float] = None
    close_p: Optional[float] = None

# =====================================================================
# 5-MINUTE CANDLE AGGREGATOR (EXACT 09:15, 09:20, 09:25... BOUNDARIES)
# =====================================================================
class FiveMinCandleBuilder:
    def __init__(self, on_candle_close_cb):
        self.on_candle_close_cb = on_candle_close_cb
        self.current_bucket: Optional[datetime.datetime] = None
        self.o = self.h = self.l = self.c = None

    def _floor_to_5min(self, dt: datetime.datetime) -> datetime.datetime:
        floored_min = (dt.minute // 5) * 5
        return dt.replace(minute=floored_min, second=0, microsecond=0)

    def update_tick(self, dt: datetime.datetime, ltp: float):
        if dt.time() < datetime.time(9, 15):
            return

        bucket = self._floor_to_5min(dt)
        if self.current_bucket is None:
            self.current_bucket = bucket
            self.o = self.h = self.l = self.c = ltp
            return

        if bucket > self.current_bucket:
            # Close completed 5-min bar immediately at the exact second boundary (e.g., 09:20:00)
            self.on_candle_close_cb(self.current_bucket, self.o, self.h, self.l, self.c)
            self.current_bucket = bucket
            self.o = self.h = self.l = self.c = ltp
        else:
            self.h = max(self.h, ltp)
            self.l = min(self.l, ltp)
            self.c = ltp

# =====================================================================
# UPSTOX OFFICIAL REAL-TIME NSE_INDEX|Nifty 50 SPOT & 5-MIN OHLC FEED
# =====================================================================
class UpstoxSpotFeed:
    def __init__(self, on_spot_tick_cb, on_candle_close_cb=None):
        self.on_spot_tick_cb = on_spot_tick_cb
        self.on_candle_close_cb = on_candle_close_cb
        self.access_token = ""
        self.connected = False
        self.running = False
        self.last_upstox_tick_mono = 0.0
        self.processed_bars = set()

    def connect(self, token: str) -> float:
        import urllib.request, urllib.parse
        tok = token.strip()
        if not tok:
            raise HTTPException(status_code=400, detail="Upstox Access Token is required.")
        ltp_url = "https://api." + "upstox" + ".com" + "/v2/market-quote/ltp?instrument_key=" + urllib.parse.quote("NSE_INDEX|Nifty 50")
        req = urllib.request.Request(ltp_url, headers={"Accept": "application/json", "Authorization": f"Bearer {tok}", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"})
        try:
            with urllib.request.urlopen(req, timeout=6) as resp:
                body = json.loads(resp.read().decode("utf-8"))
                data = body.get("data", {})
                first_val = next(iter(data.values()), {})
                ltp = float(first_val.get("last_price") or 0.0)
                if ltp <= 0:
                    raise ValueError(f"Invalid LTP response: {body}")
                self.access_token = tok
                self.connected = True
                self.last_upstox_tick_mono = time.monotonic()
                if not self.running:
                    self.running = True
                    threading.Thread(target=self._run_loop, daemon=True).start()
                return ltp
        except Exception as e:
            self.connected = False
            raise HTTPException(status_code=401, detail=f"Upstox Token Failed: {str(e)}")

    def disconnect(self):
        self.connected = False
        self.access_token = ""
        self.processed_bars.clear()

    def _run_loop(self):
        import urllib.request, urllib.parse
        from zoneinfo import ZoneInfo
        ist = ZoneInfo("Asia/Kolkata")
        ltp_url = "https://api." + "upstox" + ".com" + "/v2/market-quote/ltp?instrument_key=" + urllib.parse.quote("NSE_INDEX|Nifty 50")
        candle_url = "https://api." + "upstox" + ".com" + "/v3/historical-candle/intraday/" + urllib.parse.quote("NSE_INDEX|Nifty 50") + "/minutes/5"

        while self.running:
            if not self.connected or not self.access_token:
                time.sleep(0.5)
                continue
            t0 = time.monotonic()
            headers = {"Accept": "application/json", "Authorization": f"Bearer {self.access_token}", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"}
            try:
                req = urllib.request.Request(ltp_url, headers=headers)
                with urllib.request.urlopen(req, timeout=4) as resp:
                    body = json.loads(resp.read().decode("utf-8"))
                    first_val = next(iter(body.get("data", {}).values()), {})
                    ltp = float(first_val.get("last_price") or 0.0)
                    now_ist = datetime.datetime.now(tz=ist).replace(tzinfo=None)
                    if ltp > 0:
                        self.last_upstox_tick_mono = time.monotonic()
                        if self.on_spot_tick_cb:
                            self.on_spot_tick_cb(now_ist, ltp, "UPSTOX_LIVE")

                # Fetch exact completed 5-min OHLC bars from Upstox Intraday Candle API
                req_c = urllib.request.Request(candle_url, headers=headers)
                with urllib.request.urlopen(req_c, timeout=4) as resp_c:
                    c_body = json.loads(resp_c.read().decode("utf-8"))
                    candles = c_body.get("data", {}).get("candles", [])
                    today_str = now_ist.date().isoformat()
                    for bar in reversed(candles[1:]):
                        if len(bar) < 5:
                            continue
                        ts_str = str(bar[0])
                        dt_bar = datetime.datetime.fromisoformat(ts_str).astimezone(ist).replace(tzinfo=None)
                        if dt_bar.date().isoformat() != today_str:
                            continue
                        if ts_str not in self.processed_bars:
                            self.processed_bars.add(ts_str)
                            if self.on_candle_close_cb:
                                self.on_candle_close_cb(
                                    dt_bar,
                                    round(float(bar[1]), 2),
                                    round(float(bar[2]), 2),
                                    round(float(bar[3]), 2),
                                    round(float(bar[4]), 2),
                                )
            except Exception as e:
                logger.warning(f"Upstox feed warning: {e}")
            elapsed = time.monotonic() - t0
            time.sleep(max(0.15, 1.0 - elapsed))

# =====================================================================
# KOTAK NEO ADAPTER (SUB-SECOND WS + GUARANTEED 1-SEC REST HEARTBEAT)
# =====================================================================
class KotakNeoAdapter:
    def __init__(self):
        self.client = None
        self.connected = False
        self.ws_running = False
        self.poller_running = False
        self.ucc = ""
        self.weekly_expiry_prefix = ""
        self.weekly_expiry_date = ""
        self.available_margin: Optional[float] = None
        self.option_tokens: Dict[str, str] = {}
        self.on_spot_tick_cb = None
        self.on_order_fill_cb = None

    def login(self, req: LoginRequest) -> Dict[str, Any]:
        if req.proxy_url and req.proxy_url.strip():
            os.environ["HTTP_PROXY"] = req.proxy_url.strip()
            os.environ["HTTPS_PROXY"] = req.proxy_url.strip()
            logger.info("Configured outbound Static IP Proxy for Kotak Neo session.")

        # Stop any existing live market data threads before starting a new session
        self.connected = False
        self.ws_running = False
        time.sleep(0.2)

        # Keep in pure Local Simulation Mode if SDK is missing or dummy key ("test"/"demo") is entered
        if NeoAPI is None or req.consumer_key.strip().lower() in ("test", "demo", ""):
            self.client = None
            self.connected = True
            self.ucc = req.ucc
            self.weekly_expiry_prefix = "NIFTY_SIM"
            self.weekly_expiry_date = "SIM WEEKLY"
            self.available_margin = 500000.0
            return {
                "status": "connected_paper_only",
                "ucc": req.ucc,
                "expiry": self.weekly_expiry_prefix,
                "message": "Local Simulation Mode active (no live Kotak polling).",
            }

        try:
            self.client = NeoAPI(consumer_key=req.consumer_key, environment="prod")
            self.client.totp_login(mobile_number=req.mobile_number.replace(" ", ""), ucc=req.ucc, totp=req.totp)
            self.client.totp_validate(mpin=req.mpin)
            self.connected = True
            self.ucc = req.ucc
            self.fetch_margin()
            self._load_nifty_option_chain()
            self._start_market_data_engine()
            return {
                "status": "connected",
                "ucc": req.ucc,
                "expiry": self.weekly_expiry_prefix,
            }
        except Exception as e:
            self.client = None
            self.connected = False
            raise HTTPException(status_code=401, detail=f"Kotak Neo Login Failed: {str(e)}")


    def logout(self):
        self.connected = False
        self.ws_running = False
        try:
            if self.client and hasattr(self.client, "logout"):
                self.client.logout()
        except Exception as e:
            logger.debug(f"Kotak SDK logout note: {e}")
        self.client = None
        self.ucc = ""
        self.weekly_expiry_prefix = ""
        self.available_margin = None
        self.option_tokens = {}

    def _load_nifty_option_chain(self):
        if not self.client:
            return
        try:
            import pandas as pd
            url = self.client.scrip_master(exchange_segment="nse_fo")
            df = pd.read_csv(url)
            df.columns = df.columns.str.strip()
            exp_col = "lExpiryDate" if "lExpiryDate" in df.columns else ("pExpiryDate" if "pExpiryDate" in df.columns else [c for c in df.columns if "Expiry" in c][0])
            nifty_opts = df[(df["pSymbolName"].str.strip() == "NIFTY") & (df["pInstType"].str.strip() == "OPTIDX")].copy()
            nifty_opts[exp_col] = pd.to_numeric(nifty_opts[exp_col], errors="coerce")
            nifty_opts = nifty_opts.dropna(subset=[exp_col]).sort_values(exp_col)
            nearest_exp = nifty_opts[exp_col].iloc[0]
            active_chain = nifty_opts[nifty_opts[exp_col] == nearest_exp]
            for _, row in active_chain.iterrows():
                tsym = str(row["pTrdSymbol"]).strip()
                psym = str(row["pSymbol"]).strip()
                self.option_tokens[tsym] = psym
            self.weekly_expiry_prefix = str(active_chain["pTrdSymbol"].iloc[0])[:11]
            try:
                exp_val = float(nearest_exp)
                exp_ts = exp_val if exp_val > 1e9 else exp_val + 315532800
                self.weekly_expiry_date = datetime.datetime.fromtimestamp(exp_ts).strftime("%d %b %Y").upper()
            except Exception:
                self.weekly_expiry_date = self.weekly_expiry_prefix
            logger.info(f"Loaded {len(self.option_tokens)} Nifty option contracts for nearest expiry.")
        except Exception as e:
            logger.warning(f"Scrip master load warning: {e}")

    def _start_market_data_engine(self):
        if not self.client:
            return

        # 1. Sub-second WebSocket Listener (Live Ticks + Order Postbacks)
        if not self.ws_running:
            def on_message(message):
                try:
                    data = json.loads(message) if isinstance(message, str) else message
                    items = data if isinstance(data, list) else [data]
                    for item in items:
                        if not isinstance(item, dict):
                            continue
                        tk = str(item.get("tk", ""))
                        if tk in ("Nifty 50", "26000") and "ltp" in item:
                            ltp = float(item["ltp"])
                            if self.on_spot_tick_cb:
                                self.on_spot_tick_cb(datetime.datetime.now(), ltp, "WS")

                        if item.get("type") == "order" or "nOrdNo" in item:
                            ord_id = str(item.get("nOrdNo", ""))
                            ord_st = str(item.get("ordSt", "")).lower()
                            if ord_st == "complete" and self.on_order_fill_cb:
                                self.on_order_fill_cb(ord_id)
                except Exception as err:
                    logger.error(f"WS parse error: {err}")

            self.client.on_message = on_message
            self.client.on_error = lambda err: logger.error(f"Kotak WS Error: {err}")
            self.client.on_close = lambda msg: setattr(self, "ws_running", False)

            def ws_worker():
                self.ws_running = True
                try:
                    self.client.subscribe(
                        instrument_tokens=[{"instrument_token": "Nifty 50", "exchange_segment": "nse_cm"}],
                        isIndex=True,
                        isDepth=False,
                    )
                except Exception as e:
                    logger.error(f"WS subscribe error: {e}")
                    self.ws_running = False

            threading.Thread(target=ws_worker, daemon=True).start()

        # 2. Guaranteed 1.0-Second Active REST Quote Fetcher (Runs EVERY 1 second unconditionally)
        if not self.poller_running:
            def active_1sec_fetcher():
                self.poller_running = True
                while self.connected:
                    start_t = time.monotonic()
                    try:
                        q = self.client.quotes(
                            instrument_tokens=[{"instrument_token": "Nifty 50", "exchange_segment": "nse_cm"}],
                            quote_type="ltp",
                        )
                        items = q if isinstance(q, list) else q.get("message", [])
                        if items and "ltp" in items[0]:
                            ltp = float(items[0]["ltp"])
                            if self.on_spot_tick_cb:
                                self.on_spot_tick_cb(datetime.datetime.now(), ltp, "1S_REST")
                    except Exception as e:
                        logger.debug(f"1s REST quote fetch skip: {e}")
                    elapsed = time.monotonic() - start_t
                    time.sleep(max(0.05, 1.0 - elapsed))
                self.poller_running = False

            threading.Thread(target=active_1sec_fetcher, daemon=True).start()
            logger.info("Started Dual-Feed Engine: Live WebSocket + Guaranteed 1-Second Active Fetcher.")

    def select_strike_by_premium(self, spot_ltp: float, opt_type: str, min_prem: float = 240.0, max_prem: float = 320.0) -> Tuple[int, float, float]:
        atm = int(round(spot_ltp / 50.0) * 50)
        strikes = list(range(atm - 400, atm + 450, 50))
        ltp_map: Dict[int, float] = {}

        if self.client and self.connected and self.option_tokens:
            tokens = []
            strike_by_tok: Dict[str, int] = {}
            for k in strikes:
                sym = self.get_option_symbol(k, opt_type)
                tok = self.option_tokens.get(sym)
                if tok:
                    tokens.append({"instrument_token": tok, "exchange_segment": "nse_fo"})
                    strike_by_tok[str(tok)] = k
            if tokens:
                try:
                    q = self.client.quotes(instrument_tokens=tokens, quote_type="ltp")
                    items = q if isinstance(q, list) else q.get("message", [])
                    for it in items:
                        if isinstance(it, dict) and "ltp" in it:
                            tk = str(it.get("exchange_token") or it.get("instrument_token") or it.get("tk") or "")
                            if tk in strike_by_tok and float(it["ltp"]) > 0:
                                ltp_map[strike_by_tok[tk]] = float(it["ltp"])
                except Exception as e:
                    logger.warning(f"Premium strike scan fallback: {e}")

        if not ltp_map:
            entry_sym = self.get_option_symbol(atm, opt_type)
            next_k = atm + 50 if opt_type == "CE" else atm - 50
            next_sym = self.get_option_symbol(next_k, opt_type)
            return atm, self.get_ltp(entry_sym, False), self.get_ltp(next_sym, True)

        chosen_k = min(ltp_map.keys(), key=lambda k: abs(ltp_map[k] - 260.0))
        p_entry = ltp_map[chosen_k]

        next_k = chosen_k + 50 if opt_type == "CE" else chosen_k - 50
        p_next = ltp_map.get(next_k)
        if p_next is None or p_next <= 0:
            p_next = self.get_ltp(self.get_option_symbol(next_k, opt_type), is_next_strike=True)

        return chosen_k, p_entry, p_next

    def fetch_margin(self) -> Optional[float]:
        if not self.client or not self.connected:
            return self.available_margin
        try:
            res = self.client.limits()
            data = res[0] if isinstance(res, list) and res else (res.get("data", res) if isinstance(res, dict) else {})
            if isinstance(data, list) and data:
                data = data[0]
            for key in ("Net", "net", "AvailableMargin", "availableMargin", "cash", "CollateralValue"):
                if isinstance(data, dict) and key in data and data[key] not in (None, ""):
                    self.available_margin = round(float(str(data[key]).replace(",", "")), 2)
                    return self.available_margin
        except Exception as e:
            logger.warning(f"Margin fetch warning: {e}")
        return self.available_margin

    def fetch_orders(self) -> List[Dict[str, Any]]:
        if not self.client or not self.connected:
            return []
        try:
            rep = self.client.order_report()
            rows = rep if isinstance(rep, list) else (rep.get("data", []) if isinstance(rep, dict) else [])
            out = []
            for r in rows:
                if not isinstance(r, dict):
                    continue
                oid = str(r.get("nOrdNo") or r.get("orderId") or "").strip()
                if not oid:
                    continue
                tsym = str(r.get("trdSym") or r.get("tsym") or r.get("pTrdSymbol") or "").strip()
                tx = str(r.get("trnsTp") or r.get("transaction_type") or "").strip().upper()
                otype = str(r.get("prcTp") or r.get("ordTp") or r.get("order_type") or "").strip().upper()
                qty = int(float(r.get("qty") or r.get("fldQty") or 0))
                prc = float(r.get("prc") or r.get("avgPrc") or 0.0)
                trg = float(r.get("trgPrc") or 0.0)
                st = str(r.get("ordSt") or r.get("status") or "").strip().upper()
                rej = str(r.get("rejRsn") or r.get("text") or "").strip()
                tm = str(r.get("ordDtTm") or r.get("flDtTm") or "").strip().split(" ")[-1]
                out.append({
                    "order_id": oid, "time": tm, "symbol": tsym,
                    "side": "BUY" if tx.startswith("B") else ("SELL" if tx.startswith("S") else tx),
                    "order_type": otype, "qty": qty, "price": prc, "trigger_price": trg,
                    "status": st, "reason": rej,
                })
            return out
        except Exception as e:
            logger.warning(f"Order report fetch warning: {e}")
            return []

    def fetch_positions(self) -> List[Dict[str, Any]]:
        if not self.client or not self.connected:
            return []
        try:
            res = self.client.positions()
            rows = res if isinstance(res, list) else (res.get("data", []) if isinstance(res, dict) else [])
            out = []
            for r in rows:
                if not isinstance(r, dict):
                    continue
                tsym = str(r.get("trdSym") or r.get("tsym") or r.get("pTrdSymbol") or "").strip()
                if not tsym:
                    continue
                buy_qty = int(float(r.get("flBuyQty") or r.get("cfBuyQty") or 0))
                sell_qty = int(float(r.get("flSellQty") or r.get("cfSellQty") or 0))
                net_qty = buy_qty - sell_qty
                buy_amt = float(r.get("buyAmt") or 0.0)
                sell_amt = float(r.get("sellAmt") or 0.0)
                ltp = float(r.get("ltp") or r.get("lp") or 0.0)
                if ltp <= 0 and tsym in self.option_tokens:
                    ltp = self.get_ltp(tsym)
                avg_px = round(buy_amt / buy_qty, 2) if buy_qty > 0 else 0.0
                mtm = round((sell_amt - buy_amt) + (net_qty * ltp), 2)
                out.append({
                    "symbol": tsym,
                    "side": "LONG" if net_qty > 0 else ("SHORT" if net_qty < 0 else "CLOSED"),
                    "net_qty": net_qty,
                    "avg_price": avg_px,
                    "ltp": ltp,
                    "pnl": mtm,
                    "status": "OPEN" if net_qty != 0 else "CLOSED"
                })
            return out
        except Exception as e:
            logger.warning(f"Positions fetch warning: {e}")
            return []

    def fetch_spot_now(self) -> float:
        if self.client and self.connected:
            q = self.client.quotes(
                instrument_tokens=[{"instrument_token": "Nifty 50", "exchange_segment": "nse_cm"}],
                quote_type="ltp",
            )
            return float((q[0]["ltp"] if isinstance(q, list) else q["message"][0]["ltp"]))
        return 24000.0

    def get_option_symbol(self, strike: int, opt_type: str) -> str:
        suffix = f"{strike}{opt_type}"
        for tsym in self.option_tokens:
            if tsym.endswith(suffix):
                return tsym
        return f"NIFTY{suffix}"

    def get_ltp(self, symbol: str, is_next_strike: bool = False) -> float:
        if self.client and self.connected and symbol in self.option_tokens:
            try:
                q = self.client.quotes(
                    instrument_tokens=[{"instrument_token": self.option_tokens[symbol], "exchange_segment": "nse_fo"}],
                    quote_type="ltp",
                )
                return float((q[0]["ltp"] if isinstance(q, list) else q["message"][0]["ltp"]))
            except Exception as e:
                logger.error(f"Quote fetch error for {symbol}: {e}")
        return 212.0 if is_next_strike else 250.0

    def _place_with_retry(self, label: str, **kwargs) -> str:
        last_err = "Unknown broker error"
        for attempt in range(1, 4):
            try:
                res = self.client.place_order(**kwargs)
                if isinstance(res, dict) and str(res.get("stat", "")).lower() == "ok" and res.get("nOrdNo"):
                    return str(res["nOrdNo"])
                last_err = (res.get("errMsg") or res.get("message") or str(res)) if isinstance(res, dict) else str(res)
            except Exception as e:
                last_err = str(e)
            logger.warning(f"[RETRY {attempt}/3] {label} failed: {last_err}")
            if attempt < 3:
                time.sleep(0.4)
        raise RuntimeError(f"{label} rejected/failed after 3 attempts: {last_err}")

    def get_order_fill_price(self, order_id: str, fallback: float) -> float:
        if not order_id or not self.client or not self.connected:
            return fallback
        for _ in range(4):
            try:
                rep = self.client.order_report()
                rows = rep if isinstance(rep, list) else (rep.get("data", []) if isinstance(rep, dict) else [])
                for r in rows:
                    if isinstance(r, dict) and str(r.get("nOrdNo", "")) == str(order_id):
                        avg_p = float(r.get("avgPrc") or r.get("prc") or 0.0)
                        if avg_p > 0:
                            return round(avg_p, 2)
            except Exception as e:
                logger.debug(f"Fill price poll skip: {e}")
            time.sleep(0.25)
        return fallback

    def get_live_net_qty(self, symbol: str) -> int:
        if not self.client or not self.connected:
            return 0
        try:
            for p in self.fetch_positions():
                if p.get("symbol") == symbol:
                    return int(p.get("net_qty", 0))
        except Exception as e:
            logger.warning(f"Live net_qty check warning ({symbol}): {e}")
        return 0

    def place_market_buy(self, symbol: str, qty: int, mode: str) -> str:
        if mode == "PAPER" or not self.client:
            oid = f"PAPER_BUY_{int(time.time()*1000)}"
            logger.info(f"[PAPER] MARKET BUY {symbol} Qty={qty} -> {oid}")
            return oid
        return self._place_with_retry(
            f"LIVE MKT BUY {symbol}",
            exchange_segment="nse_fo", product="MIS", price="0", order_type="MKT",
            quantity=str(qty), validity="DAY", trading_symbol=symbol, transaction_type="B"
        )

    def place_sl_sell(self, symbol: str, qty: int, trigger_price: float, mode: str) -> str:
        limit_price = max(round(trigger_price * 0.92, 1), 0.5)
        if mode == "PAPER" or not self.client:
            oid = f"PAPER_SL_{int(time.time()*1000)}"
            logger.info(f"[PAPER] SL SELL {symbol} Qty={qty} Trig={trigger_price} Lim={limit_price} -> {oid}")
            return oid
        return self._place_with_retry(
            f"LIVE SL SELL {symbol}",
            exchange_segment="nse_fo", product="MIS", price=str(limit_price),
            trigger_price=str(trigger_price), order_type="SL",
            quantity=str(qty), validity="DAY", trading_symbol=symbol, transaction_type="S"
        )

    def place_limit_sell(self, symbol: str, qty: int, limit_price: float, mode: str) -> str:
        if mode == "PAPER" or not self.client:
            oid = f"PAPER_TGT_{int(time.time()*1000)}"
            logger.info(f"[PAPER] TARGET LIMIT SELL {symbol} Qty={qty} Price={limit_price} -> {oid}")
            return oid
        res = self.client.place_order(
            exchange_segment="nse_fo", product="MIS", price=str(limit_price), order_type="L",
            quantity=str(qty), validity="DAY", trading_symbol=symbol, transaction_type="S"
        )
        return str(res.get("nOrdNo", ""))

    def check_order_completed(self, order_id: Optional[str]) -> bool:
        if not order_id or not self.client or not self.connected:
            return False
        try:
            rep = self.client.order_report()
            rows = rep if isinstance(rep, list) else (rep.get("data", []) if isinstance(rep, dict) else [])
            for r in rows:
                if isinstance(r, dict) and str(r.get("nOrdNo", "")) == str(order_id):
                    st = str(r.get("ordSt", "")).strip().lower()
                    if st in ("complete", "traded", "filled"):
                        return True
        except Exception as e:
            logger.debug(f"Order report poll skip: {e}")
        return False

    def cancel_order(self, order_id: Optional[str], mode: str):
        if not order_id or mode == "PAPER" or not self.client:
            logger.info(f"[PAPER] CANCEL ORDER {order_id}")
            return
        try:
            self.client.cancel_order(order_id=order_id)
        except Exception as e:
            logger.warning(f"Cancel order warning ({order_id}): {e}")

    def place_market_sell(self, symbol: str, qty: int, mode: str):
        if mode == "PAPER" or not self.client:
            logger.info(f"[PAPER] MARKET EXIT SELL {symbol} Qty={qty}")
            return
        live_qty = self.get_live_net_qty(symbol)
        if live_qty <= 0:
            logger.warning(f"[NAKED-SHORT GUARD] Skipped MKT SELL {symbol}: live net_qty={live_qty} <= 0.")
            return
        sell_qty = min(int(qty), live_qty)
        self._place_with_retry(
            f"LIVE MKT EXIT {symbol}",
            exchange_segment="nse_fo", product="MIS", price="0", order_type="MKT",
            quantity=str(sell_qty), validity="DAY", trading_symbol=symbol, transaction_type="S"
        )

# =====================================================================
# DETERMINISTIC STRATEGY STATE MACHINE (NIFTY 5-MIN CASCADING + SAR)
# =====================================================================
class NiftyCascadingBotEngine:
    def __init__(self, broker: KotakNeoAdapter):
        self.broker = broker
        self.lock = threading.Lock()
        self.candle_builder = FiveMinCandleBuilder(self.on_5min_candle_close)
        self.lot_size = 65
        self.t1_risk: float = 8500.0
        self.t2_risk: float = 12750.0
        self.base_lots = 4
        self.rev_lots = 6
        self.mode = "PAPER"
        self.armed = False
        self.today_str = datetime.date.today().isoformat()
        self.state_file = f"bot_state_{self.today_str}.json"
        self.reset_day()
        self.load_state()

        self.upstox_feed = UpstoxSpotFeed(self.handle_live_tick, self.on_5min_candle_close)
        self.broker.on_spot_tick_cb = self._handle_kotak_spot_backup
        self.broker.on_order_fill_cb = self.handle_live_order_fill

    def reset_day(self):
        self.stage = 0
        self.spot_ltp = 0.0
        self.last_tick_time = "Waiting..."
        self.last_tick_source = "NONE"
        self.tick_count = 0
        self.day_high = -float("inf")
        self.day_low = float("inf")

        self.r1_high: Optional[float] = None
        self.r1_low: Optional[float] = None
        self.r2_high: Optional[float] = None
        self.r2_low: Optional[float] = None
        self.r2_close: Optional[float] = None
        self.r3_high: Optional[float] = None
        self.r3_low: Optional[float] = None
        self.r3_close: Optional[float] = None
        self.r3_mid: Optional[float] = None
        self.r3_is_red: bool = False
        self.r3_is_tall: bool = False
        self.mid_touched: bool = False
        self.plus50_touched: bool = False
        self.minus50_touched: bool = False
        self.r3_high_touched: bool = False
        self.r3_low_touched: bool = False

        self.trades_today: int = 0
        self.in_position: bool = False
        self.day_done: bool = False
        self.trade1_dir: Optional[str] = None
        self.spot_reversal_level: Optional[float] = None

        self.active_symbol: Optional[str] = None
        self.active_dir: Optional[str] = None
        self.active_lots: int = 0
        self.entry_price: float = 0.0
        self.active_ltp: float = 0.0
        self.sl_price: float = 0.0
        self.target_price: float = 0.0
        self.sl_order_id: Optional[str] = None
        self.tgt_order_id: Optional[str] = None
        self.realized_pnl: float = 0.0
        self.unrealized_pnl: float = 0.0
        self.fixed_sl_pts: Optional[float] = None
        self.positions_book: List[Dict[str, Any]] = []
        self.orders_book: List[Dict[str, Any]] = []
        self.last_order_toast: Optional[Dict[str, Any]] = None
        self.paper_positions_book: List[Dict[str, Any]] = []
        self.logs: List[Dict[str, str]] = []

    def add_log(self, msg: str, level: str = "INFO"):
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        self.logs.insert(0, {"time": ts, "level": level, "msg": msg})
        self.logs = self.logs[:100]
        logger.info(msg)

    def save_state(self):
        skip = {"broker", "lock", "state_file", "candle_builder", "upstox_feed"}
        payload = {k: v for k, v in self.__dict__.items() if k not in skip}
        with open(self.state_file, "w") as f:
            json.dump(payload, f, indent=2)

    def load_state(self):
        if os.path.exists(self.state_file):
            try:
                with open(self.state_file, "r") as f:
                    data = json.load(f)
                self.__dict__.update(data)
                self.add_log(f"Recovered state from {self.state_file} (Stage {self.stage}, Trades {self.trades_today})", "WARN")
                saved_tok = data.get("upstox_access_token", "")
                if saved_tok and data.get("upstox_token_date") == self.today_str:
                    try:
                        self.upstox_feed.connect(saved_tok)
                        self.add_log("Recovered Upstox Live Spot session from state.", "SUCCESS")
                    except Exception:
                        pass
            except Exception as e:
                logger.error(f"State load failed: {e}")

    def configure(self, t1_risk: float, t2_risk: float, mode: str, armed: bool):
        with self.lock:
            self.t1_risk = max(500.0, float(t1_risk))
            self.t2_risk = max(500.0, float(t2_risk))
            self.mode = mode.upper()
            self.armed = armed
            self.add_log(
                f"Configured: Mode={self.mode} | Armed={self.armed} | "
                f"T1 Risk=₹{self.t1_risk:,.0f} | T2 Risk=₹{self.t2_risk:,.0f} (Round UP | Starts 09:30 IST)"
            )
            self.save_state()

    def _check_day_rollover(self, dt: datetime.datetime):
        cur_day = dt.date().isoformat()
        if cur_day != self.today_str:
            with self.lock:
                self.today_str = cur_day
                self.state_file = f"bot_state_{self.today_str}.json"
                self.candle_builder = FiveMinCandleBuilder(self.on_5min_candle_close)
                self.reset_day()
                self.add_log(f"New trading day ({self.today_str}) -> Auto-reset to Stage 0.", "INFO")
                self.save_state()

    def _check_paper_option_sl_target(self):
        if not self.in_position or not self.active_symbol:
            return
        if not self.broker.client or not self.broker.connected:
            return

        # In LIVE mode, first check if our broker-side SL order already filled on NSE
        if self.mode == "LIVE" and self.sl_order_id:
            if self.broker.check_order_completed(self.sl_order_id):
                self.add_log(f"[LIVE BROKER SL FILLED] Order {self.sl_order_id} completed on NSE!", "WARN")
                self.on_option_exit_event("SL_HIT")
                return

        opt_ltp = self.broker.get_ltp(self.active_symbol, is_next_strike=False)
        self.active_ltp = opt_ltp
        qty = self.active_lots * self.lot_size
        self.unrealized_pnl = round((opt_ltp - self.entry_price) * qty, 2)
        for r in self.paper_positions_book:
            if r["symbol"] == self.active_symbol and r["net_qty"] != 0:
                r["ltp"] = opt_ltp
                r["pnl"] = self.unrealized_pnl

        # 1:2 Target hit via 1-sec option LTP -> cancel SL order & market-sell immediately (zero extra SPAN margin!)
        if opt_ltp >= self.target_price:
            if self.mode == "LIVE":
                self.broker.cancel_order(self.sl_order_id, self.mode)
                if self.broker.check_order_completed(self.sl_order_id):
                    self.add_log(f"[RACE GUARD] SL Order {self.sl_order_id} already filled during target exit -> Skipped duplicate MKT sell!", "WARN")
                    self.on_option_exit_event("SL_HIT")
                    return
                self.broker.place_market_sell(self.active_symbol, qty, self.mode)
                self.add_log(f"[LIVE 1:2 TARGET] {self.active_symbol} LTP ₹{opt_ltp} >= ₹{self.target_price} -> Cancelled SL & Exited MKT!", "SUCCESS")
            else:
                self.add_log(f"[PAPER AUTO-TARGET] {self.active_symbol} LTP ₹{opt_ltp} >= Target ₹{self.target_price}", "SUCCESS")
            self.on_option_exit_event("TARGET_HIT")
        elif self.mode == "PAPER" and opt_ltp <= self.sl_price:
            self.add_log(f"[PAPER AUTO-SL] {self.active_symbol} LTP ₹{opt_ltp} <= SL ₹{self.sl_price}", "WARN")
            self.on_option_exit_event("SL_HIT")

    def _handle_kotak_spot_backup(self, dt: datetime.datetime, ltp: float, source: str = "WS"):
        # Use Kotak Spot automatically whenever Upstox is disconnected or silent > 3.5s
        if not self.upstox_feed.connected or (time.monotonic() - self.upstox_feed.last_upstox_tick_mono) > 3.5:
            self.handle_live_tick(dt, ltp, f"KOTAK_{source}")

    def handle_live_tick(self, dt: datetime.datetime, ltp: float, source: str = "WS"):
        if source != "SIM" and self.spot_ltp > 0 and abs(ltp - self.spot_ltp) > 300.0:
            logger.warning(f"Ignored glitch spot tick {ltp} (prev={self.spot_ltp})")
            return
        if source != "SIM":
            self._check_day_rollover(dt)
        self.last_tick_time = dt.strftime("%H:%M:%S")
        self.last_tick_source = source
        self.tick_count += 1
        if source not in ("SIM", "UPSTOX_LIVE"):
            self.candle_builder.update_tick(dt, ltp)
        self.on_spot_tick(dt, ltp)
        if source != "SIM":
            self._check_paper_option_sl_target()

    def handle_live_order_fill(self, order_id: str):
        if order_id == self.tgt_order_id:
            self.on_option_exit_event("TARGET_HIT")
        elif order_id == self.sl_order_id:
            self.on_option_exit_event("SL_HIT")

    def on_5min_candle_close(self, dt: datetime.datetime, o: float, h: float, l: float, c: float):
        with self.lock:
            if not self.armed or self.day_done or dt.time() >= datetime.time(15, 15):
                return

            self.day_high = max(self.day_high, h)
            self.day_low = min(self.day_low, l)

            if self.stage == 0 and dt.time() == datetime.time(9, 15):
                self.r1_high, self.r1_low = h, l
                self.stage = 1
                self.add_log(f"Stage 1 (R1 09:15) Locked: High={h}, Low={l}")

            elif self.stage == 1:
                if c > self.r1_high or c < self.r1_low:
                    self.r2_high, self.r2_low, self.r2_close = h, l, c
                    self.stage = 2
                    self.add_log(f"Stage 2 (R2) Locked on Close ({c}): High={h}, Low={l}")

            elif self.stage == 2:
                if c > self.r2_high or c < self.r2_low:
                    self.r3_high, self.r3_low, self.r3_close = h, l, c
                    self.r3_mid = round((h + l) / 2.0, 2)
                    self.r3_is_red = (c < o)
                    self.r3_is_tall = ((h - l) > 100.0)
                    self.stage = 3
                    mode_tag = "TALL (>100 pts, Direct 50-pt)" if self.r3_is_tall else "NORMAL (<=100 pts, Midline 1st)"
                    self.add_log(
                        f"Stage 3 (R3) Locked: {'RED' if self.r3_is_red else 'GREEN'} | {mode_tag} | "
                        f"H={h}, Mid={self.r3_mid}, L={l}", "SUCCESS"
                    )
            self.save_state()

    def on_spot_tick(self, now: datetime.datetime, ltp: float):
        with self.lock:
            self.spot_ltp = ltp
            if not self.armed or self.day_done:
                return

            self.day_high = max(self.day_high, ltp)
            self.day_low = min(self.day_low, ltp)

            if now.time() >= datetime.time(15, 15):
                if self.in_position:
                    self._emergency_exit("15:15 EOD SQUARE-OFF")
                self.day_done = True
                self.add_log("Session ended at 15:15 IST.", "WARN")
                self.save_state()
                return

            if now.time() >= datetime.time(9, 25) and self.fixed_sl_pts is None:
                _, ce_e, ce_n = self.broker.select_strike_by_premium(ltp, "CE", 240.0, 320.0)
                self.fixed_sl_pts = max(round(ce_e - ce_n, 1), 5.0)
                t1_l = max(1, int(math.ceil(self.t1_risk / (self.fixed_sl_pts * self.lot_size))))
                t2_l = max(1, int(math.ceil(self.t2_risk / (self.fixed_sl_pts * self.lot_size))))
                t1_loss = round(t1_l * self.lot_size * self.fixed_sl_pts, 0)
                t1_prof = round(t1_loss * 2.0, 0)
                t2_loss = round(t2_l * self.lot_size * self.fixed_sl_pts, 0)
                t2_prof = round(t2_loss * 2.0, 0)
                self.add_log(
                    f"09:25 Daily SL Locked (1-Side CE): {self.fixed_sl_pts} pts | "
                    f"T1: {t1_l}L (-₹{t1_loss:,.0f} SL / +₹{t1_prof:,.0f} Tgt) | "
                    f"T2: {t2_l}L (-₹{t2_loss:,.0f} SL / +₹{t2_prof:,.0f} Tgt)",
                    "SUCCESS"
                )
                self.save_state()

            if self.stage < 3:
                return

            if self.r3_high is not None and self.r3_low is not None:
                if ltp >= self.r3_high:
                    self.r3_high_touched = True
                if ltp <= self.r3_low:
                    self.r3_low_touched = True
                if self.r3_is_red and ltp >= (self.r3_low + 50.0):
                    self.plus50_touched = True
                if (not self.r3_is_red) and ltp <= (self.r3_high - 50.0):
                    self.minus50_touched = True

            if self.trades_today == 0 and not self.in_position:
                if now.time() < datetime.time(9, 30):
                    if not self.r3_is_tall and not self.mid_touched:
                        if (self.r3_is_red and ltp >= self.r3_mid) or (not self.r3_is_red and ltp <= self.r3_mid):
                            self.mid_touched = True
                            self.add_log(f"50% Midline ({self.r3_mid}) touched at Spot={ltp} (waiting for 09:30 IST window)")
                            self.save_state()
                    return
                if self.r3_is_tall:
                    if self.r3_is_red:
                        long_trig = self.r3_low + 50.0
                        if ltp >= long_trig:
                            self._enter_option("LONG", ltp, reversal_spot=min(self.day_low, self.r3_low))
                    else:
                        short_trig = self.r3_high - 50.0
                        if ltp <= short_trig:
                            self._enter_option("SHORT", ltp, reversal_spot=max(self.day_high, self.r3_high))
                else:
                    if not self.mid_touched:
                        if (self.r3_is_red and ltp >= self.r3_mid) or (not self.r3_is_red and ltp <= self.r3_mid):
                            self.mid_touched = True
                            self.add_log(f"50% Midline ({self.r3_mid}) touched at Spot={ltp}")
                            self.save_state()
                        return

                    if self.r3_is_red:
                        long_trig = self.r3_low + 50.0
                        short_trig = self.r3_low
                        if ltp >= long_trig:
                            self._enter_option("LONG", ltp, reversal_spot=short_trig)
                        elif ltp <= short_trig:
                            self._enter_option("SHORT", ltp, reversal_spot=long_trig)
                    else:
                        long_trig = self.r3_high
                        short_trig = self.r3_high - 50.0
                        if ltp >= long_trig:
                            self._enter_option("LONG", ltp, reversal_spot=short_trig)
                        elif ltp <= short_trig:
                            self._enter_option("SHORT", ltp, reversal_spot=long_trig)

    def _enter_option(self, direction: str, spot_ltp: float, reversal_spot: Optional[float]):
        trade_num = self.trades_today + 1
        lots = self.base_lots if trade_num == 1 else self.rev_lots
        qty = lots * self.lot_size

        opt_type = "CE" if direction == "LONG" else "PE"
        chosen_strike, p_entry, p_next = self.broker.select_strike_by_premium(spot_ltp, opt_type, 240.0, 320.0)
        entry_sym = self.broker.get_option_symbol(chosen_strike, opt_type)

        if self.fixed_sl_pts is None:
            self.fixed_sl_pts = max(round(p_entry - p_next, 1), 5.0)
        risk_pts = self.fixed_sl_pts
        risk_budget = self.t1_risk if trade_num == 1 else self.t2_risk
        risk_per_lot = risk_pts * self.lot_size
        lots = max(1, int(math.ceil(risk_budget / risk_per_lot)))
        qty = lots * self.lot_size
        try:
            buy_oid = self.broker.place_market_buy(entry_sym, qty, self.mode)
        except Exception as e:
            self.day_done = True
            self.armed = False
            self.add_log(f"LIVE ENTRY ABORTED ({entry_sym}): {e}", "ERROR")
            self.save_state()
            return

        if self.mode == "LIVE":
            p_entry = self.broker.get_order_fill_price(buy_oid, p_entry)
        sl_price = round(p_entry - risk_pts, 1)
        tgt_price = round(p_entry + (2.0 * risk_pts), 1)

        try:
            self.sl_order_id = self.broker.place_sl_sell(entry_sym, qty, sl_price, self.mode)
        except Exception as e:
            self.sl_order_id = None
            self.add_log(f"CRITICAL SL PLACEMENT WARNING ({entry_sym}): {e}", "ERROR")
        self.tgt_order_id = None

        self.in_position = True
        self.trades_today = trade_num
        self.active_symbol = entry_sym
        self.active_dir = direction
        self.active_lots = lots
        self.entry_price = p_entry
        self.active_ltp = p_entry
        self.sl_price = sl_price
        self.target_price = tgt_price

        if trade_num == 1:
            self.trade1_dir = direction
            self.spot_reversal_level = reversal_spot

        self.paper_positions_book.append({
            "symbol": entry_sym,
            "side": direction,
            "net_qty": qty,
            "avg_price": p_entry,
            "ltp": p_entry,
            "pnl": 0.0,
            "status": "OPEN"
        })

        self.add_log(
            f"TRADE {trade_num} ({lots}L / {qty} qty): {direction} {entry_sym} @ ₹{p_entry} | "
            f"Adj-Strike SL=₹{sl_price} (-{risk_pts}) | 1:2 Target=₹{tgt_price} (+{2*risk_pts})", "SUCCESS"
        )
        self.save_state()

    def on_option_exit_event(self, event_type: str):
        with self.lock:
            if not self.in_position:
                return
            qty = self.active_lots * self.lot_size
            if event_type == "TARGET_HIT":
                self.broker.cancel_order(self.sl_order_id, self.mode)
                pnl = (self.target_price - self.entry_price) * qty
                self.realized_pnl += pnl
                self.in_position = False
                self.unrealized_pnl = 0.0
                for r in self.paper_positions_book:
                    if r["symbol"] == self.active_symbol and r["status"] == "OPEN":
                        r["net_qty"] = 0
                        r["ltp"] = self.target_price
                        r["pnl"] = round(pnl, 2)
                        r["status"] = "TARGET_HIT"
                self.day_done = True
                self.add_log(f"TARGET HIT on Trade {self.trades_today}! +₹{pnl:,.0f} | Day Closed.", "SUCCESS")
            elif event_type == "SL_HIT":
                self.broker.cancel_order(self.tgt_order_id, self.mode)
                pnl = (self.sl_price - self.entry_price) * qty
                self.realized_pnl += pnl
                self.in_position = False
                self.unrealized_pnl = 0.0
                for r in self.paper_positions_book:
                    if r["symbol"] == self.active_symbol and r["status"] == "OPEN":
                        r["net_qty"] = 0
                        r["ltp"] = self.sl_price
                        r["pnl"] = round(pnl, 2)
                        r["status"] = "SL_HIT"
                self.add_log(f"SL HIT on Trade {self.trades_today}. P&L: ₹{pnl:,.0f}", "WARN")
                if self.trades_today == 1 and not self.day_done:
                    rev_dir = "SHORT" if self.trade1_dir == "LONG" else "LONG"
                    cur_spot = self.spot_ltp if self.spot_ltp > 0 else self.broker.fetch_spot_now()
                    t2_calc = max(1, int(math.ceil(self.t2_risk / ((self.fixed_sl_pts or 35.0) * self.lot_size))))
                    self.add_log(f"Immediate Reversal -> Firing Trade 2 ({t2_calc}L) {rev_dir} @ Spot={cur_spot}", "WARN")
                    self._enter_option(rev_dir, cur_spot, reversal_spot=None)
                else:
                    self.day_done = True
                    self.add_log("Max 2 trades exhausted. Day Closed.", "WARN")
    def _emergency_exit(self, reason: str):
        if self.in_position and self.active_symbol:
            self.broker.cancel_order(self.sl_order_id, self.mode)
            self.broker.cancel_order(self.tgt_order_id, self.mode)
            self.broker.place_market_sell(self.active_symbol, self.active_lots * self.lot_size, self.mode)
            self.in_position = False
            self.add_log(f"EMERGENCY EXIT ({reason}): Closed {self.active_symbol}", "ERROR")

    def kill_switch(self):
        with self.lock:
            self._emergency_exit("MANUAL KILL SWITCH")
            self.armed = False
            self.day_done = True
            self.save_state()

    def switch_to_manual(self):
        with self.lock:
            self.armed = False
            self.in_position = False
            self.day_done = True
            self.add_log(
                f"SWITCHED TO MANUAL MODE: Bot disarmed & locked for today. "
                f"Manage open position ({self.active_symbol or 'None'}) and broker SL/Target orders directly in Kotak Neo terminal.",
                "WARN"
            )
            self.save_state()

    def snapshot(self) -> Dict[str, Any]:
        return {
            "broker_connected": self.broker.connected,
            "upstox_connected": self.upstox_feed.connected,
            "upstox_token_date": self.today_str if self.upstox_feed.connected else "",
            "upstox_access_token": self.upstox_feed.access_token if self.upstox_feed.connected else "",
            "ws_running": self.broker.ws_running,
            "poller_running": self.broker.poller_running,
            "ucc": self.broker.ucc,
            "available_margin": self.broker.available_margin,
            "expiry": self.broker.weekly_expiry_prefix,
            "expiry_date": self.broker.weekly_expiry_date or self.broker.weekly_expiry_prefix,
            "mode": self.mode,
            "armed": self.armed,
            "base_lots": self.base_lots,
            "rev_lots": self.rev_lots,
            "t1_risk": self.t1_risk,
            "t2_risk": self.t2_risk,
            "fixed_sl_pts": self.fixed_sl_pts,
            "plan_t1_lots": max(1, int(math.ceil(self.t1_risk / (self.fixed_sl_pts * self.lot_size)))) if self.fixed_sl_pts else None,
            "plan_t2_lots": max(1, int(math.ceil(self.t2_risk / (self.fixed_sl_pts * self.lot_size)))) if self.fixed_sl_pts else None,
            "plan_t1_loss": round(max(1, int(math.ceil(self.t1_risk / (self.fixed_sl_pts * self.lot_size)))) * self.lot_size * self.fixed_sl_pts, 0) if self.fixed_sl_pts else None,
            "plan_t1_profit": round(max(1, int(math.ceil(self.t1_risk / (self.fixed_sl_pts * self.lot_size)))) * self.lot_size * self.fixed_sl_pts * 2.0, 0) if self.fixed_sl_pts else None,
            "plan_t2_loss": round(max(1, int(math.ceil(self.t2_risk / (self.fixed_sl_pts * self.lot_size)))) * self.lot_size * self.fixed_sl_pts, 0) if self.fixed_sl_pts else None,
            "plan_t2_profit": round(max(1, int(math.ceil(self.t2_risk / (self.fixed_sl_pts * self.lot_size)))) * self.lot_size * self.fixed_sl_pts * 2.0, 0) if self.fixed_sl_pts else None,
            "lot_size": self.lot_size,
            "stage": self.stage,
            "spot_ltp": self.spot_ltp,
            "last_tick_time": self.last_tick_time,
            "last_tick_source": self.last_tick_source,
            "tick_count": self.tick_count,
            "day_high": None if self.day_high == -float("inf") else self.day_high,
            "day_low": None if self.day_low == float("inf") else self.day_low,
            "r1": {"high": self.r1_high, "low": self.r1_low},
            "r2": {"high": self.r2_high, "low": self.r2_low, "close": self.r2_close},
            "r3": {
                "high": self.r3_high, "low": self.r3_low, "close": self.r3_close, "mid": self.r3_mid,
                "is_red": self.r3_is_red, "is_tall": self.r3_is_tall, "mid_touched": self.mid_touched,
                "plus50_lvl": round(self.r3_low + 50.0, 2) if self.r3_low is not None else None,
                "minus50_lvl": round(self.r3_high - 50.0, 2) if self.r3_high is not None else None,
                "plus50_touched": self.plus50_touched,
                "minus50_touched": self.minus50_touched,
                "r3_high_touched": self.r3_high_touched,
                "r3_low_touched": self.r3_low_touched
            },
            "trades_today": self.trades_today,
            "in_position": self.in_position,
            "day_done": self.day_done,
            "spot_reversal_level": self.spot_reversal_level,
            "active_trade": {
                "symbol": self.active_symbol, "direction": self.active_dir, "lots": self.active_lots,
                "entry": self.entry_price, "ltp": self.active_ltp or self.entry_price, "sl": self.sl_price, "target": self.target_price
            } if self.in_position else None,
            "realized_pnl": self.realized_pnl,
            "unrealized_pnl": self.unrealized_pnl if self.in_position else 0.0,
            "positions_book": self.positions_book,
            "orders_book": self.orders_book,
            "last_order_toast": self.last_order_toast,
            "paper_positions_book": self.paper_positions_book,
            "logs": self.logs
        }

broker_adapter = KotakNeoAdapter()
bot_engine = NiftyCascadingBotEngine(broker_adapter)

# =====================================================================
# REST & 1-SECOND WEBSOCKET ENDPOINTS
# =====================================================================
@app.get("/api/status")
def get_status():
    return bot_engine.snapshot()

@app.post("/api/login")
def api_login(req: LoginRequest):
    res = broker_adapter.login(req)
    bot_engine.add_log(f"Kotak Neo Connected (UCC: {req.ucc}) | 1-Sec Active Fetcher + WS Started", "SUCCESS")
    return res

@app.post("/api/upstox/connect")
def api_upstox_connect(req: UpstoxTokenRequest):
    ltp = bot_engine.upstox_feed.connect(req.access_token)
    bot_engine.handle_live_tick(datetime.datetime.now(), ltp, "UPSTOX_LIVE")
    bot_engine.add_log(f"Upstox Live Spot Connected (NSE_INDEX|Nifty 50 LTP={ltp})", "SUCCESS")
    bot_engine.save_state()
    return bot_engine.snapshot()

@app.post("/api/upstox/disconnect")
def api_upstox_disconnect():
    bot_engine.upstox_feed.disconnect()
    bot_engine.add_log("Upstox Live Spot Disconnected.", "WARN")
    return bot_engine.snapshot()

@app.post("/api/logout")
def api_logout():
    old_ucc = broker_adapter.ucc or "Session"
    broker_adapter.logout()
    bot_engine.add_log(f"Kotak Neo Disconnected ({old_ucc}) | 1-Sec Poller Stopped.", "WARN")
    return bot_engine.snapshot()

@app.post("/api/refresh-margin")
def api_refresh_margin():
    m = broker_adapter.fetch_margin()
    bot_engine.add_log(f"Refreshed Available Margin: ₹{m:,.2f}" if m is not None else "Margin unavailable", "INFO")
    return bot_engine.snapshot()

@app.post("/api/test-quote")
def api_test_quote():
    ltp = broker_adapter.fetch_spot_now()
    bot_engine.handle_live_tick(datetime.datetime.now(), ltp, "MANUAL_TEST")
    bot_engine.add_log(f"Manual Quote Check: Nifty 50 Spot = {ltp}", "INFO")
    return bot_engine.snapshot()

@app.post("/api/configure")
def api_configure(req: ConfigRequest):
    bot_engine.configure(req.t1_risk, req.t2_risk, req.mode, req.armed)
    return bot_engine.snapshot()

@app.post("/api/kill-switch")
def api_kill_switch():
    bot_engine.kill_switch()
    return bot_engine.snapshot()

@app.post("/api/manual-mode")
def api_manual_mode():
    bot_engine.switch_to_manual()
    return bot_engine.snapshot()

@app.get("/api/option-chain")
def api_option_chain():
    spot = bot_engine.spot_ltp or 25300.0
    atm = int(round(spot / 50.0) * 50)
    strikes = list(range(atm - 350, atm + 400, 50))
    rows = []

    ltp_map = {}
    if broker_adapter.client and broker_adapter.connected and broker_adapter.option_tokens:
        tokens = []
        sym_by_token = {}
        for k in strikes:
            for opt_t in ("CE", "PE"):
                sym = broker_adapter.get_option_symbol(k, opt_t)
                tok = broker_adapter.option_tokens.get(sym)
                if tok:
                    tokens.append({"instrument_token": tok, "exchange_segment": "nse_fo"})
                    sym_by_token[str(tok)] = sym
        if tokens:
            try:
                q = broker_adapter.client.quotes(instrument_tokens=tokens, quote_type="ltp")
                items = q if isinstance(q, list) else q.get("message", [])
                for it in items:
                    if isinstance(it, dict) and "ltp" in it:
                        tk = str(it.get("exchange_token") or it.get("instrument_token") or it.get("tk") or "")
                        if tk in sym_by_token:
                            ltp_map[sym_by_token[tk]] = float(it["ltp"])
            except Exception as e:
                logger.debug(f"Batch option chain quote skip: {e}")

    for k in strikes:
        ce_sym = broker_adapter.get_option_symbol(k, "CE")
        pe_sym = broker_adapter.get_option_symbol(k, "PE")
        ce_ltp = ltp_map.get(ce_sym)
        pe_ltp = ltp_map.get(pe_sym)
        if ce_ltp is None and (not broker_adapter.client or not broker_adapter.connected):
            ce_ltp = round(max(15.0, (spot - k) + 120.0), 2)
        if pe_ltp is None and (not broker_adapter.client or not broker_adapter.connected):
            pe_ltp = round(max(15.0, (k - spot) + 120.0), 2)
        rows.append({
            "strike": k,
            "is_atm": (k == atm),
            "ce": {"symbol": ce_sym, "ltp": ce_ltp},
            "pe": {"symbol": pe_sym, "ltp": pe_ltp},
        })

    return {
        "spot": spot,
        "atm": atm,
        "expiry": broker_adapter.weekly_expiry_prefix or "WEEKLY",
        "expiry_date": broker_adapter.weekly_expiry_date or broker_adapter.weekly_expiry_prefix or "WEEKLY",
        "chain": rows
    }

@app.get("/api/options/search")
def api_search_options(q: str = ""):
    query = q.strip().upper()
    if not broker_adapter.option_tokens:
        atm = int(round((bot_engine.spot_ltp or 25300) / 50.0) * 50)
        syms = [f"NIFTY{k}{t}" for k in range(atm - 250, atm + 300, 50) for t in ("CE", "PE")]
    else:
        syms = sorted(broker_adapter.option_tokens.keys())
    if query:
        matched = [s for s in syms if query in s][:20]
    else:
        atm = int(round((bot_engine.spot_ltp or 25300) / 50.0) * 50)
        near = [str(k) for k in range(atm - 150, atm + 200, 50)]
        matched = [s for s in syms if any(k in s for k in near)][:16] or syms[:16]
    return {"symbols": matched}

@app.get("/api/options/ltp")
def api_option_ltp(symbol: str):
    sym = symbol.strip().upper()
    return {"symbol": sym, "ltp": broker_adapter.get_ltp(sym, is_next_strike=False)}

@app.post("/api/manual-order")
def api_manual_order(req: ManualOrderRequest):
    sym = req.symbol.strip().upper()
    side = req.side.strip().upper()
    otype = req.order_type.strip().upper()
    qty = max(1, int(req.lots)) * bot_engine.lot_size
    mode = bot_engine.mode
    if not sym:
        raise HTTPException(status_code=400, detail="Option symbol is required.")
    if otype in ("L", "SL") and req.price <= 0:
        raise HTTPException(status_code=400, detail="Limit price must be > 0 for LIMIT / SL-Limit orders.")
    if otype in ("SL", "SL-M") and req.trigger_price <= 0:
        raise HTTPException(status_code=400, detail="Trigger price must be > 0 for SL-Limit / SL-Market orders.")

    ltp = broker_adapter.get_ltp(sym)
    fill_px = round(req.price, 1) if otype in ("L", "SL") else ltp
    trig_px = round(req.trigger_price, 1) if otype in ("SL", "SL-M") else 0.0

    if not broker_adapter.client or not broker_adapter.connected:
        oid = f"PAPER_MAN_{otype}_{side}_{int(time.time()*1000)}"
        if otype in ("SL", "SL-M"):
            bot_engine.add_log(
                f"[PAPER {otype} {side}] {sym} | {req.lots}L ({qty} qty) | Trig=₹{trig_px}"
                + (f" Lim=₹{fill_px}" if otype == "SL" else " (SL-Market)") + f" -> {oid}",
                "WARN"
            )
        else:
            delta_qty = qty if side == "BUY" else -qty
            existing = next((r for r in bot_engine.positions_book if r["symbol"] == sym and r.get("status") == "OPEN"), None)
            if existing:
                new_qty = existing["net_qty"] + delta_qty
                if new_qty == 0:
                    pnl_closed = round((fill_px - existing["avg_price"]) * existing["net_qty"], 2)
                    bot_engine.realized_pnl += pnl_closed
                    existing["net_qty"] = 0
                    existing["ltp"] = fill_px
                    existing["pnl"] = pnl_closed
                    existing["status"] = "CLOSED"
                else:
                    existing["net_qty"] = new_qty
                    existing["avg_price"] = fill_px
                    existing["ltp"] = ltp
            else:
                bot_engine.positions_book.append({
                    "symbol": sym, "side": "LONG" if delta_qty > 0 else "SHORT",
                    "net_qty": delta_qty, "avg_price": fill_px, "ltp": ltp, "pnl": 0.0, "status": "OPEN"
                })
            bot_engine.add_log(f"[PAPER MANUAL {side}] {sym} | {req.lots}L ({qty} qty) @ ₹{fill_px} -> {oid}", "SUCCESS")
            bot_engine.last_order_toast = {"id": int(time.time()*1000), "level": "SUCCESS", "msg": f"SIM ORDER PLACED: {side} {req.lots}L {sym} @ ₹{fill_px}"}
    else:
        tx = "B" if side == "BUY" else "S"
        px = str(round(req.price, 1)) if otype in ("L", "SL") else "0"
        trig = str(round(req.trigger_price, 1)) if otype in ("SL", "SL-M") else "0"
        res = broker_adapter.client.place_order(
            exchange_segment="nse_fo", product="MIS", price=px, order_type=otype,
            quantity=str(qty), validity="DAY", trading_symbol=sym, transaction_type=tx,
            trigger_price=trig
        )
        is_ok = isinstance(res, dict) and str(res.get("stat", "")).lower() == "ok"
        oid = res.get("nOrdNo", "") if isinstance(res, dict) else ""
        err_msg = (res.get("errMsg") or res.get("message") or str(res)) if isinstance(res, dict) else str(res)
        if is_ok:
            msg_txt = f"ORDER PLACED: {side} {req.lots}L {sym} [{otype}] | Kotak ID #{oid}"
            bot_engine.last_order_toast = {"id": int(time.time()*1000), "level": "SUCCESS", "msg": msg_txt}
            bot_engine.add_log(f"[LIVE {otype} {side}] {sym} | {req.lots}L ({qty} qty) -> Ord #{oid}", "SUCCESS")
        else:
            msg_txt = f"ORDER FAILED: {side} {sym} [{otype}] -> {err_msg}"
            bot_engine.last_order_toast = {"id": int(time.time()*1000), "level": "ERROR", "msg": msg_txt}
            bot_engine.add_log(msg_txt, "ERROR")
            bot_engine.save_state()
            raise HTTPException(status_code=400, detail=msg_txt)
        bot_engine.positions_book = broker_adapter.fetch_positions()
        bot_engine.orders_book = broker_adapter.fetch_orders()

    bot_engine.save_state()
    return bot_engine.snapshot()

@app.post("/api/positions/only")
def api_refresh_positions_only():
    if broker_adapter.client and broker_adapter.connected:
        live_rows = broker_adapter.fetch_positions()
        bot_engine.positions_book = live_rows
        bot_engine.unrealized_pnl = round(sum(r["pnl"] for r in live_rows if r["net_qty"] != 0), 2)
    else:
        for r in bot_engine.positions_book:
            if r["net_qty"] != 0:
                ltp = broker_adapter.get_ltp(r["symbol"])
                r["ltp"] = ltp
                r["pnl"] = round((ltp - r["avg_price"]) * r["net_qty"], 2)
        bot_engine.unrealized_pnl = round(sum(r["pnl"] for r in bot_engine.positions_book if r["net_qty"] != 0), 2)
    return bot_engine.snapshot()

@app.post("/api/positions/refresh")
def api_refresh_positions():
    if broker_adapter.client and broker_adapter.connected:
        live_rows = broker_adapter.fetch_positions()
        bot_engine.positions_book = live_rows
        bot_engine.orders_book = broker_adapter.fetch_orders()
        bot_engine.unrealized_pnl = round(sum(r["pnl"] for r in live_rows if r["net_qty"] != 0), 2)
    else:
        for r in bot_engine.positions_book:
            if r["net_qty"] != 0:
                ltp = broker_adapter.get_ltp(r["symbol"])
                r["ltp"] = ltp
                r["pnl"] = round((ltp - r["avg_price"]) * r["net_qty"], 2)
        bot_engine.unrealized_pnl = round(sum(r["pnl"] for r in bot_engine.positions_book if r["net_qty"] != 0), 2)
    bot_engine.save_state()
    return bot_engine.snapshot()

@app.post("/api/orders/modify")
def api_modify_order(req: ModifyOrderRequest):
    if not broker_adapter.client or not broker_adapter.connected:
        raise HTTPException(status_code=400, detail="Connect Kotak Neo first.")
    otype = req.order_type.strip().upper()
    px = str(round(req.price, 1)) if otype in ("L", "SL") else "0"
    trig = str(round(req.trigger_price, 1)) if otype in ("SL", "SL-M") else "0"
    try:
        res = broker_adapter.client.modify_order(
            order_id=str(req.order_id), price=px, order_type=otype,
            quantity=str(int(req.quantity)), validity="DAY", trigger_price=trig,
        )
        bot_engine.add_log(f"[LIVE MODIFY] Ord #{req.order_id} ({otype}) Qty={req.quantity} Trig={trig} Px={px} -> {res}", "SUCCESS")
        bot_engine.last_order_toast = {"id": int(time.time()*1000), "level": "SUCCESS", "msg": f"ORDER MODIFIED: #{req.order_id} -> {otype} (Trig ₹{trig} / Px ₹{px})"}
        bot_engine.orders_book = broker_adapter.fetch_orders()
        bot_engine.positions_book = broker_adapter.fetch_positions()
        bot_engine.save_state()
        return bot_engine.snapshot()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Modify failed: {str(e)}")

@app.post("/api/orders/cancel/{order_id}")
def api_cancel_order(order_id: str):
    if not broker_adapter.client or not broker_adapter.connected:
        raise HTTPException(status_code=400, detail="Connect Kotak Neo first.")
    try:
        res = broker_adapter.client.cancel_order(order_id=str(order_id))
        bot_engine.add_log(f"[LIVE CANCEL] Ord #{order_id} -> {res}", "WARN")
        bot_engine.last_order_toast = {"id": int(time.time()*1000), "level": "SUCCESS", "msg": f"ORDER CANCELLED: #{order_id}"}
        bot_engine.orders_book = broker_adapter.fetch_orders()
        bot_engine.positions_book = broker_adapter.fetch_positions()
        bot_engine.save_state()
        return bot_engine.snapshot()
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cancel failed: {str(e)}")

@app.post("/api/reset-day")
def api_reset_day():
    with bot_engine.lock:
        if os.path.exists(bot_engine.state_file):
            os.remove(bot_engine.state_file)
        bot_engine.reset_day()
        bot_engine.add_log("Daily state manually reset.", "WARN")
    return bot_engine.snapshot()

@app.post("/api/sim/tick")
def api_sim_tick(req: SimTickRequest):
    dt = datetime.datetime.strptime(req.timestamp, "%Y-%m-%d %H:%M:%S")
    if req.is_candle_close and None not in (req.open_p, req.high_p, req.low_p, req.close_p):
        bot_engine.on_5min_candle_close(dt, req.open_p, req.high_p, req.low_p, req.close_p)
    bot_engine.handle_live_tick(dt, req.spot_ltp, "SIM")
    return bot_engine.snapshot()

@app.post("/api/sim/exit/{event_type}")
def api_sim_exit(event_type: str):
    bot_engine.on_option_exit_event(event_type.upper())
    return bot_engine.snapshot()

@app.websocket("/ws/live")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    try:
        while True:
            await ws.send_json(bot_engine.snapshot())
            await asyncio.sleep(1.0)
    except WebSocketDisconnect:
        pass
