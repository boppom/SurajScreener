"""
Streamlit Frontend for the NSE Futures 1-Hour Bullish & Bearish Scanner + Option Journal
Run locally with:
    pip install -r python/requirements.txt
    streamlit run python/streamlit_app.py
"""

from datetime import datetime, timedelta, timezone
import pandas as pd
import streamlit as st
from scanner import (
    DEFAULT_ENABLED_RULES,
    evaluate_hourly_vwap_pivot,
    get_rules_meta,
    run_backtest,
    run_scan,
)

IST_TZ = timezone(timedelta(hours=5, minutes=30))
NSE_SLOTS = ["09:15", "10:15", "11:15", "12:15", "13:15", "14:15", "15:15"]


def current_ist_slot():
    now_ist = datetime.now(IST_TZ)
    mins = now_ist.hour * 60 + now_ist.minute
    is_live = now_ist.weekday() < 5 and (9 * 60 + 15) <= mins <= (15 * 60 + 30)
    if is_live:
        idx = min(6, max(0, (mins - (9 * 60 + 15)) // 60))
        return NSE_SLOTS[idx], list(reversed(NSE_SLOTS[: idx + 1])), True
    return "15:15", list(reversed(NSE_SLOTS)), False


st.set_page_config(
    page_title="NSE Futures 1-Hour Scanner & Option Journal",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.title("NSE Futures 1-Hour Scanner")
st.caption(
    "Scans every 1-hour candle across NSE Futures, checks Top 3 Gainer & Top 3 Loser sectors for confirmation, and provides Option-chart Entry/Exit for ATM + 1 strikes."
)

if "scan_output" not in st.session_state:
    st.session_state["scan_output"] = None
if "journal" not in st.session_state:
    st.session_state["journal"] = []

cur_slot, avail_slots, is_live_ist = current_ist_slot()

with st.sidebar:
    st.header("Scanner Controls")
    scan_mode = st.radio(
        "Scan Direction",
        options=["bullish", "bearish"],
        format_func=lambda x: "Bullish Breakout (RSI > 60)" if x == "bullish" else "Bearish Breakdown (RSI < 40)",
    )
    selected_slot_ui = st.selectbox(
        "1-Hour Candle Time",
        options=avail_slots,
        index=0,
        format_func=lambda x: f"{x} 1H ({'Current Time' if is_live_ist else 'Latest Session'})" if x == cur_slot else f"{x} 1H Candle",
    )
    candle_slot = "latest" if selected_slot_ui == cur_slot else selected_slot_ui
    universe = st.selectbox(
        "Futures Basket",
        options=["all_nse_fno", "nifty50_fno", "bank_fin_fno", "custom"],
        format_func=lambda x: {
            "all_nse_fno": "Full NSE Futures + Indices",
            "nifty50_fno": "Nifty 50 & Index Futures",
            "bank_fin_fno": "Banking & Financials F&O",
            "custom": "Custom Watchlist",
        }[x],
    )

    custom_raw = ""
    if universe == "custom":
        custom_raw = st.text_area(
            "NSE Symbols (comma separated)",
            value="AMBUJACEM, APOLLOHOSP, AXISBANK, BANKNIFTY, HDFCBANK, ICICIBANK, MARUTI, NIFTY",
        )

    scan_clicked = st.button("Run 1-Hour Scanner", type="primary", use_container_width=True)

if scan_clicked or st.session_state["scan_output"] is None:
    custom_list = [s.strip() for s in custom_raw.split(",") if s.strip()] if universe == "custom" else []
    config = {
        "mode": scan_mode,
        "candleSlot": candle_slot,
        "universe": universe,
        "customSymbols": custom_list,
        "enabledRules": DEFAULT_ENABLED_RULES,
    }
    with st.spinner("Scanning NSE Futures Daily & 1-Hour candles and Sector Indices..."):
        st.session_state["scan_output"] = run_scan(config)

tab_scan, tab_entry, tab_backtest, tab_journal = st.tabs([
    "Matched Stocks & Sectors",
    "Entry & Exit (1H VWAP + Fib Pivots)",
    "Backtest (60D 1H)",
    "Option Trading Journal",
])

output = st.session_state["scan_output"]

with tab_scan:
    if output is None:
        st.info("Loading live 1-Hour Scanner...")
        rules_df = pd.DataFrame(get_rules_meta(scan_mode))
        st.dataframe(rules_df[["timeframe", "expression"]], use_container_width=True, hide_index=True)
    else:
        if output.get("marketStatus") == "CLOSED":
            st.info(f"NSE Market Closed Today — Showing Last Trading Day: {output.get('lastTradingDate')} ({output.get('lastTradingBarTime')})")
        col1, col2, col3 = st.columns(3)
        col1.metric("Mode", output["mode"].upper())
        col2.metric("Matched Stocks", output["matchedCount"])
        col3.metric("1H Candle", output["lastCandleTime"])

        left_col, right_col = st.columns([2.2, 1])

        with left_col:
            rows = output["results"]
            if not rows:
                st.warning("No stocks matched all 14 screener rules on this 1-hour candle.")
            else:
                df = pd.DataFrame(
                    [
                        {
                            "Symbol": r["displaySymbol"],
                            "Sector Conf": "CONFIRMED" if r["sectorConfirmation"]["confirmed"] else "-",
                            "Close": r["lastPrice"],
                            "Entry Support": r["entryPlan"].get("supportRoleLabel", "VWAP Support"),
                            "Entry Spot (VWAP)": r["entryPlan"]["entrySpotValue"],
                            "Next CE": f"{r['entryPlan']['nextAtmCeStrike']} CE",
                            "Next PE": f"{r['entryPlan']['nextAtmPeStrike']} PE",
                            "1st Target": f"{r['entryPlan']['firstTarget']['label']} ₹{r['entryPlan']['firstTarget']['price']}",
                            "1H RSI": r["hourly"]["rsi"],
                        }
                        for r in rows
                    ]
                )
                st.dataframe(df, use_container_width=True, hide_index=True)
                st.download_button(
                    "Export CSV",
                    data=df.to_csv(index=False).encode("utf-8"),
                    file_name=f"nse_{output['mode']}_matched.csv",
                    mime="text/csv",
                )

        with right_col:
            sec = output["sectorSummary"]
            st.subheader("Top 3 Gainer Sectors")
            st.dataframe(
                pd.DataFrame([{"Rank": f"#{g['rank']}", "Sector": g["name"], "Chg %": g["changePct"]} for g in sec["topGainers"]]),
                use_container_width=True,
                hide_index=True,
            )
            st.subheader("Top 3 Loser Sectors")
            st.dataframe(
                pd.DataFrame([{"Rank": f"#{l['rank']}", "Sector": l["name"], "Chg %": l["changePct"]} for l in sec["topLosers"]]),
                use_container_width=True,
                hide_index=True,
            )

with tab_entry:
    st.subheader("Option Chart Entry & Exit (ATM + 1 Strike Definition)")
    default_sym = output["results"][0]["displaySymbol"] if output and output["results"] else "COALINDIA"
    sym_to_check = st.text_input("Stock Symbol", value=default_sym)
    strike_choice = st.radio(
        "Select Strike Chart",
        options=["ce_next", "pe_next", "ce_atm", "pe_atm"],
        index=0 if scan_mode == "bullish" else 1,
        format_func=lambda k: {
            "ce_next": "ATM + 1 Strike (CE)",
            "pe_next": "ATM - 1 Strike (PE)",
            "ce_atm": "ATM Strike (CE)",
            "pe_atm": "ATM Strike (PE)",
        }[k],
        horizontal=True,
    )
    if st.button("Check Option Chart Entry & Exit"):
        data = evaluate_hourly_vwap_pivot(sym_to_check, mode=scan_mode)
        if data.get("marketStatus") == "CLOSED":
            st.info(f"NSE Market Closed Today — Last Trading Day: {data['sessionDate']}")
        ep = data["entryPlan"]
        oc = data["optionCharts"][strike_choice]
        opt_entry = oc.get("vwapEntry", oc["entryPremium"])
        sup_piv = oc.get("supportPivot")
        tsl_info = oc.get("activeTsl", {})
        c1, c2, c3, c4 = st.columns(4)
        c1.metric(
            "Option VWAP Entry",
            f"₹{opt_entry:.2f}",
            f"Fib Below: {sup_piv['label']} ₹{sup_piv['price']:.2f}" if sup_piv else oc["contract"],
        )
        c2.metric("Capital Value (1 Lot)", f"₹{oc['capitalPerLot']:,.2f}", f"{oc['contract']} · Lot {oc['lotSize']}")
        c3.metric("Initial 09:15 Low SL", f"-₹{oc['stopLossValuePerLot']:,.2f}", f"09:15 Low ₹{oc['firstCandleLow']:.2f}")
        c4.metric(
            "Active TSL",
            f"₹{tsl_info.get('price', oc['firstCandleLow']):.2f}",
            tsl_info.get("label", "Initial SL"),
        )
        if oc.get("targets"):
            st.subheader("3-Target Fibonacci Ladder & Trailing Stop Loss (TSL)")
            t_df = pd.DataFrame(
                [
                    {
                        "Target": f"T{t['step']} ({t['label']})",
                        "Option Price (₹)": t["price"],
                        "Profit / Lot (₹)": t["profitPerLot"],
                        "Trail SL (TSL) Below": f"₹{t['tslPrice']:.2f} ({t['tslLabel']})",
                        "Status": "HIT" if t["hit"] else "Pending",
                    }
                    for t in oc["targets"]
                ]
            )
            st.dataframe(t_df, use_container_width=True, hide_index=True)
        st.dataframe(pd.DataFrame(oc["bars"])[["hhmm", "open", "high", "low", "close", "vwap", "vwapAngleDeg"]], use_container_width=True, hide_index=True)
        st.write(f"Entry Basis: {ep.get('supportRoleLabel', 'VWAP Support')} at ₹{ep['entrySpotValue']:.2f} · Spot Stop Loss Rule: {data['spotStopLoss']['ruleText']} (₹{data['spotStopLoss']['level']:.2f})")

with tab_backtest:
    st.subheader("60-Day 1-Hour Historical Backtest")
    bt_col1, bt_col2 = st.columns(2)
    req_angle = bt_col1.checkbox("Require 45° VWAP Angle", value=True)
    req_touch = bt_col2.checkbox("Require 1H Candle VWAP Touch", value=True)
    if st.button("Run 60-Day Backtest"):
        bt_cfg = {
            "mode": scan_mode,
            "universe": universe,
            "customSymbols": [s.strip() for s in custom_raw.split(",") if s.strip()] if universe == "custom" else [],
            "requireVwapAngle": req_angle,
            "requireVwapTouch": req_touch,
        }
        with st.spinner("Running 60-day 1-hour backtest..."):
            bt = run_backtest(bt_cfg)
        m1, m2, m3, m4 = st.columns(4)
        m1.metric("Total Trades", bt["totalTrades"])
        m2.metric("Win Rate", f"{bt['winRatePct']}%")
        m3.metric("Total Spot Return", f"{bt['totalReturnPct']:+.2f}%")
        m4.metric("Profit Factor / Max DD", f"{bt['profitFactor']} / -{bt['maxDrawdownPct']}%")
        if bt["trades"]:
            bt_df = pd.DataFrame(bt["trades"])
            st.dataframe(bt_df, use_container_width=True, hide_index=True)
            st.download_button(
                "Export Backtest CSV",
                data=bt_df.to_csv(index=False).encode("utf-8"),
                file_name=f"nse_1h_backtest_{scan_mode}.csv",
                mime="text/csv",
            )
        else:
            st.warning("No historical trades matched all conditions in the last 60 days.")

with tab_journal:
    st.subheader("Option Trading Journal")
    with st.form("option_journal_form"):
        c1, c2, c3, c4 = st.columns(4)
        j_sym = c1.text_input("Stock", value="AMBUJACEM")
        j_opt = c2.text_input("Option Strike", value="400 CE")
        j_entry = c3.number_input("Option Entry (₹)", min_value=0.0, value=14.0)
        j_sl = c4.number_input("Option 1st Candle Low SL (₹)", min_value=0.0, value=9.5)
        c5, c6, c7 = st.columns(3)
        j_exit = c5.number_input("Option Exit (₹)", min_value=0.0, value=22.0)
        j_qty = c6.number_input("Qty", min_value=1, value=900)
        j_note = c7.text_input("Notes", value="10:15 1H VWAP + Fib PP entry")
        if st.form_submit_button("Add Trade"):
            pnl = (j_exit - j_entry) * j_qty
            st.session_state["journal"].append(
                {
                    "Stock": j_sym,
                    "Option": j_opt,
                    "Entry": j_entry,
                    "1st Candle Low SL": j_sl,
                    "Exit": j_exit,
                    "Qty": j_qty,
                    "P&L (INR)": round(pnl, 2),
                    "Notes": j_note,
                }
            )
    if st.session_state["journal"]:
        st.dataframe(pd.DataFrame(st.session_state["journal"]), use_container_width=True, hide_index=True)
