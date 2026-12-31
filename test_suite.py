import os
import sys
import types
import datetime
import unittest

try:
    import fastapi
except ImportError:
    fa = types.ModuleType("fastapi")
    class HTTPException(Exception):
        def __init__(self, status_code=400, detail=""):
            self.status_code = status_code
            self.detail = detail
            super().__init__(detail)
    class FastAPI:
        def __init__(self, *a, **kw): pass
        def add_middleware(self, *a, **kw): pass
        def get(self, *a, **kw): return lambda fn: fn
        def post(self, *a, **kw): return lambda fn: fn
        def websocket(self, *a, **kw): return lambda fn: fn
    fa.FastAPI = FastAPI
    fa.HTTPException = HTTPException
    fa.WebSocket = object
    fa.WebSocketDisconnect = Exception
    sys.modules["fastapi"] = fa
    cors = types.ModuleType("fastapi.middleware.cors")
    cors.CORSMiddleware = object
    sys.modules["fastapi.middleware"] = types.ModuleType("fastapi.middleware")
    sys.modules["fastapi.middleware.cors"] = cors

try:
    import pydantic
except ImportError:
    pd_mod = types.ModuleType("pydantic")
    class BaseModel:
        def __init__(self, **kw):
            for k, v in kw.items():
                setattr(self, k, v)
    pd_mod.BaseModel = BaseModel
    sys.modules["pydantic"] = pd_mod

import main

def make_bot(mode="PAPER", sl_pts=33.3):
    broker = main.KotakNeoAdapter()
    bot = main.NiftyCascadingBotEngine(broker)
    bot.state_file = "/tmp/unittest_niftybot_state.json"
    if os.path.exists(bot.state_file):
        os.remove(bot.state_file)
    bot.reset_day()
    bot.configure(8500.0, 12750.0, mode, True)
    bot.fixed_sl_pts = sl_pts
    return bot, broker

def lock_normal_green_r3(bot):
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 15), 25320.0, 25400.0, 25300.0, 25390.0)
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 20), 25390.0, 25440.0, 25400.0, 25435.0)
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 25), 25435.0, 25480.0, 25430.0, 25475.0)

def lock_normal_red_r3(bot):
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 15), 25390.0, 25400.0, 25300.0, 25310.0)
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 20), 25310.0, 25305.0, 25260.0, 25265.0)
    bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 25), 25260.0, 25270.0, 25210.0, 25220.0)

class TestFeature1CascadingRanges(unittest.TestCase):
    def test_01_r1_r2_r3_strict_close_breakouts_only(self):
        bot, _ = make_bot()
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 15), 25320.0, 25400.0, 25300.0, 25390.0)
        self.assertEqual(bot.stage, 1)
        # Wick above 25400 but closes inside R1 -> must NOT lock R2
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 20), 25390.0, 25415.0, 25350.0, 25398.0)
        self.assertEqual(bot.stage, 1)
        # Closes > 25400 -> locks R2
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 25), 25398.0, 25440.0, 25395.0, 25435.0)
        self.assertEqual(bot.stage, 2)
        # Closes inside R2 -> must NOT lock R3
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 30), 25435.0, 25468.0, 25430.0, 25436.0)
        self.assertEqual(bot.stage, 2)
        # Closes > 25440 -> locks R3
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 35), 25436.0, 25480.0, 25430.0, 25475.0)
        self.assertEqual(bot.stage, 3)

    def test_02_upstox_live_ticks_do_not_build_synthetic_candles(self):
        bot, _ = make_bot()
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 15, 5), 25350.0, "UPSTOX_LIVE")
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 20, 5), 25410.0, "UPSTOX_LIVE")
        # Stage must remain 0 until official Upstox 5-min bar close arrives
        self.assertEqual(bot.stage, 0)

    def test_03_r3_color_and_tall_vs_normal_classification(self):
        bot, _ = make_bot()
        lock_normal_red_r3(bot)
        self.assertEqual(bot.stage, 3)
        self.assertTrue(bot.r3_is_red)
        self.assertFalse(bot.r3_is_tall)
        self.assertEqual(bot.r3_mid, 25240.0)

class TestFeature2EntryFiltersAndTimeGates(unittest.TestCase):
    def test_04_no_entry_allowed_before_0930_ist(self):
        bot, _ = make_bot()
        lock_normal_green_r3(bot)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 29, 30), 25454.0, "UPSTOX_LIVE")
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 29, 55), 25485.0, "UPSTOX_LIVE")
        self.assertFalse(bot.in_position)
        self.assertTrue(bot.mid_touched)

    def test_05_normal_green_r3_requires_midline_before_long_or_short(self):
        bot, _ = make_bot()
        lock_normal_green_r3(bot)
        # Breaking R3 High without touching Midline (25455) must NOT trigger entry
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 0), 25482.0, "UPSTOX_LIVE")
        self.assertFalse(bot.in_position)
        # Touch Midline first, then cross R3 High -> enters LONG
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), 25481.0, "UPSTOX_LIVE")
        self.assertTrue(bot.in_position)
        self.assertEqual(bot.active_dir, "LONG")

    def test_06_normal_red_r3_plus50_long_and_r3low_short(self):
        bot, _ = make_bot()
        lock_normal_red_r3(bot)  # H=25270, L=25210, Mid=25240 -> +50 Long=25260, R3 Low Short=25210
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 0), 25241.0, "UPSTOX_LIVE")
        self.assertTrue(bot.mid_touched)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 15), 25261.0, "UPSTOX_LIVE")
        self.assertTrue(bot.in_position)
        self.assertEqual(bot.active_dir, "LONG")

    def test_07_tall_r3_over_100pts_direct_50pt_without_midline(self):
        bot, _ = make_bot()
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 15), 25300.0, 25400.0, 25300.0, 25390.0)
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 20), 25390.0, 25440.0, 25400.0, 25435.0)
        # Tall RED R3 (>100 pts): H=25520, L=25390 (range=130) -> Direct +50 Long at 25440
        bot.on_5min_candle_close(datetime.datetime(2026, 12, 30, 9, 25), 25510.0, 25520.0, 25390.0, 25395.0)
        self.assertTrue(bot.r3_is_tall and bot.r3_is_red)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 30, 5), 25441.0, "UPSTOX_LIVE")
        self.assertTrue(bot.in_position)
        self.assertEqual(bot.active_dir, "LONG")

class TestFeature3RiskAndStrikeSelection(unittest.TestCase):
    def test_08_0925_sl_lock_and_round_up_lot_sizing(self):
        bot, _ = make_bot(sl_pts=None)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 25, 0), 25435.0, "UPSTOX_LIVE")
        # Default sim spread: 250.0 - 212.0 = 38.0 pts -> 38*65 = 2470/lot -> T1=4L, T2=6L
        self.assertEqual(bot.fixed_sl_pts, 38.0)
        snap = bot.snapshot()
        self.assertEqual(snap["plan_t1_lots"], 4)
        self.assertEqual(snap["plan_t2_lots"], 6)

    def test_09_strike_selection_picks_closest_to_260(self):
        class MockQuoteClient:
            def quotes(self, instrument_tokens, quote_type="ltp"):
                # 25350CE=285, 25400CE=258 (closest to 260!), 25450CE=225
                return [
                    {"instrument_token": "101", "ltp": 285.0},
                    {"instrument_token": "102", "ltp": 258.0},
                    {"instrument_token": "103", "ltp": 225.0},
                ]
        broker = main.KotakNeoAdapter()
        broker.client = MockQuoteClient()
        broker.connected = True
        broker.option_tokens = {"NIFTY25350CE": "101", "NIFTY25400CE": "102", "NIFTY25450CE": "103"}
        strike, p_entry, p_next = broker.select_strike_by_premium(25400.0, "CE")
        self.assertEqual(strike, 25400)
        self.assertEqual(p_entry, 258.0)
        self.assertEqual(p_next, 225.0)

    def test_10_risk_per_lot_and_1to2_rr_targets(self):
        bot, _ = make_bot(sl_pts=33.3)
        lock_normal_green_r3(bot)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), 25481.0, "UPSTOX_LIVE")
        self.assertEqual(bot.active_lots, 4)
        self.assertEqual(bot.sl_price, 216.7)
        self.assertEqual(bot.target_price, 316.6)

class TestFeature4AllSixExecutionAndSARFlows(unittest.TestCase):
    def _trigger(self, direction):
        bot, _ = make_bot(sl_pts=33.3)
        lock_normal_green_r3(bot)
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        px = 25481.0 if direction == "LONG" else 25429.0
        bot.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), px, "UPSTOX_LIVE")
        return bot

    def test_11_flow1_t1_long_to_target(self):
        bot = self._trigger("LONG")
        bot.on_option_exit_event("TARGET_HIT")
        self.assertTrue(bot.day_done)
        self.assertEqual(bot.trades_today, 1)
        self.assertEqual(round(bot.realized_pnl, 2), 17316.0)

    def test_12_flow2_t1_short_to_target(self):
        bot = self._trigger("SHORT")
        bot.on_option_exit_event("TARGET_HIT")
        self.assertTrue(bot.day_done)
        self.assertEqual(bot.trades_today, 1)
        self.assertEqual(round(bot.realized_pnl, 2), 17316.0)

    def test_13_flow3_t1_long_sl_to_t2_short_target(self):
        bot = self._trigger("LONG")
        bot.on_option_exit_event("SL_HIT")
        self.assertEqual(bot.trades_today, 2)
        self.assertEqual(bot.active_dir, "SHORT")
        self.assertEqual(bot.active_lots, 6)
        bot.on_option_exit_event("TARGET_HIT")
        self.assertTrue(bot.day_done)
        self.assertEqual(round(bot.realized_pnl, 2), 17316.0)

    def test_14_flow4_t1_long_sl_to_t2_short_sl(self):
        bot = self._trigger("LONG")
        bot.on_option_exit_event("SL_HIT")
        bot.on_option_exit_event("SL_HIT")
        self.assertTrue(bot.day_done)
        self.assertFalse(bot.in_position)
        self.assertEqual(round(bot.realized_pnl, 2), -21645.0)

    def test_15_flow5_t1_short_sl_to_t2_long_target(self):
        bot = self._trigger("SHORT")
        bot.on_option_exit_event("SL_HIT")
        self.assertEqual(bot.trades_today, 2)
        self.assertEqual(bot.active_dir, "LONG")
        self.assertEqual(bot.active_lots, 6)
        bot.on_option_exit_event("TARGET_HIT")
        self.assertTrue(bot.day_done)
        self.assertEqual(round(bot.realized_pnl, 2), 17316.0)

    def test_16_flow6_t1_short_sl_to_t2_long_sl(self):
        bot = self._trigger("SHORT")
        bot.on_option_exit_event("SL_HIT")
        bot.on_option_exit_event("SL_HIT")
        self.assertTrue(bot.day_done)
        self.assertFalse(bot.in_position)
        self.assertEqual(round(bot.realized_pnl, 2), -21645.0)

class TestFeature5LiveBrokerHardening(unittest.TestCase):
    def test_17_retry_avgprc_anchor_8pct_sl_buffer_and_naked_short_guard(self):
        class MockLiveBroker:
            def __init__(self):
                self.calls = []
                self.attempts = 0
                self.net_qty = 0
            def place_order(self, **kw):
                self.attempts += 1
                if self.attempts == 1:
                    raise ConnectionError("Simulated ConnectionTerminated")
                self.calls.append(kw)
                if kw["transaction_type"] == "B":
                    self.net_qty += int(kw["quantity"])
                    return {"stat": "Ok", "nOrdNo": "LIVE_BUY_1"}
                if kw["order_type"] == "MKT" and kw["transaction_type"] == "S":
                    self.net_qty -= int(kw["quantity"])
                    return {"stat": "Ok", "nOrdNo": "LIVE_EXIT_3"}
                return {"stat": "Ok", "nOrdNo": "LIVE_SL_2"}
            def order_report(self):
                return [{"nOrdNo": "LIVE_BUY_1", "avgPrc": "262.40", "ordSt": "complete"}]
            def positions(self):
                return [{"trdSym": "NIFTY25400PE", "flBuyQty": str(self.net_qty), "flSellQty": "0", "ltp": "329.0"}]

        bot, broker = make_bot(mode="LIVE", sl_pts=33.3)
        broker.client = MockLiveBroker()
        broker.connected = True
        bot._enter_option("SHORT", 25425.0, None)
        self.assertEqual(bot.entry_price, 262.4)
        sl_ord = [c for c in broker.client.calls if c["order_type"] == "SL"][0]
        self.assertEqual(float(sl_ord["trigger_price"]), 229.1)
        self.assertEqual(float(sl_ord["price"]), 210.8)  # 8% SL-Limit protection buffer
        broker.place_market_sell("NIFTY25400PE", 260, "LIVE")
        broker.place_market_sell("NIFTY25400PE", 260, "LIVE")
        exits = [c for c in broker.client.calls if c["order_type"] == "MKT" and c["transaction_type"] == "S"]
        self.assertEqual(len(exits), 1)

class TestFeature6SessionSafetyControls(unittest.TestCase):
    def test_18_manual_override_kill_switch_and_1515_eod(self):
        # 1. Switch to Manual disarms & locks bot without closing active trade
        b1, _ = make_bot(sl_pts=33.3)
        lock_normal_green_r3(b1)
        b1.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        b1.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), 25481.0, "UPSTOX_LIVE")
        b1.switch_to_manual()
        self.assertFalse(b1.armed)
        self.assertTrue(b1.day_done)

        # 2. Kill Switch exits position and halts bot
        b2, _ = make_bot(sl_pts=33.3)
        lock_normal_green_r3(b2)
        b2.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        b2.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), 25481.0, "UPSTOX_LIVE")
        b2.kill_switch()
        self.assertFalse(b2.in_position)
        self.assertFalse(b2.armed)
        self.assertTrue(b2.day_done)

        # 3. 15:15 IST EOD auto square-off
        b3, _ = make_bot(sl_pts=33.3)
        lock_normal_green_r3(b3)
        b3.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 10), 25454.0, "UPSTOX_LIVE")
        b3.handle_live_tick(datetime.datetime(2026, 12, 30, 9, 31, 20), 25481.0, "UPSTOX_LIVE")
        b3.handle_live_tick(datetime.datetime(2026, 12, 30, 15, 15, 0), 25470.0, "UPSTOX_LIVE")
        self.assertFalse(b3.in_position)
        self.assertTrue(b3.day_done)

if __name__ == "__main__":
    unittest.main(verbosity=2)
