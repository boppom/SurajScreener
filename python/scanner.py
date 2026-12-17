#!/usr/bin/env python3
"""
NSE Futures 1-Hour Multi-Timeframe Scanner, Sector Momentum Confirmation,
1-Hour VWAP (45-Degree Angle) + Fibonacci Pivot Entry/Exit & 60-Day Backtest Engine.
"""

from __future__ import annotations

import argparse
import calendar
import concurrent.futures
import hashlib
import json
import math
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple


IST_TZ = timezone(timedelta(hours=5, minutes=30))
CACHE_DIR = os.path.join("/tmp", "nse_scanner_cache")
CACHE_TTL_SECONDS = 300
VWAP_ANGLE_NORM_PCT = 0.25  # 0.25% VWAP change per 1H candle = 45 degrees

DISPLAY_ALIAS: Dict[str, str] = {
    "^NSEI": "NIFTY",
    "^NSEBANK": "BANKNIFTY",
}

SECTOR_INDICES: List[Tuple[str, str]] = [
    ("^NSEBANK", "Nifty Bank"),
    ("^CNXPSUBANK", "Nifty PSU Bank"),
    ("^CNXIT", "Nifty IT"),
    ("^CNXAUTO", "Nifty Auto"),
    ("^CNXPHARMA", "Nifty Pharma"),
    ("^CNXMETAL", "Nifty Metal"),
    ("^CNXFMCG", "Nifty FMCG"),
    ("^CNXENERGY", "Nifty Energy"),
    ("^CNXREALTY", "Nifty Realty"),
    ("^CNXINFRA", "Nifty Infra"),
]

PSU_BANKS = {"SBIN.NS", "BANKBARODA.NS", "PNB.NS", "CANBK.NS", "UNIONBANK.NS"}

SECTOR_TO_INDEX: Dict[str, str] = {
    "Banking": "Nifty Bank",
    "NBFC": "Nifty Bank",
    "Financials": "Nifty Bank",
    "Insurance": "Nifty Bank",
    "Housing Finance": "Nifty Bank",
    "Power Finance": "Nifty Bank",
    "Cards": "Nifty Bank",
    "Exchange": "Nifty Bank",
    "Depository": "Nifty Bank",
    "Broking": "Nifty Bank",
    "Financial Tech": "Nifty Bank",
    "IT Services": "Nifty IT",
    "ER&D": "Nifty IT",
    "Auto Tech": "Nifty IT",
    "Internet": "Nifty IT",
    "Fintech": "Nifty IT",
    "Consumer Tech": "Nifty IT",
    "Auto": "Nifty Auto",
    "Auto Ancillary": "Nifty Auto",
    "Tyres": "Nifty Auto",
    "Batteries": "Nifty Auto",
    "Pharma": "Nifty Pharma",
    "Healthcare": "Nifty Pharma",
    "Diagnostics": "Nifty Pharma",
    "Metals": "Nifty Metal",
    "Metals & Mining": "Nifty Metal",
    "FMCG": "Nifty FMCG",
    "Beverages": "Nifty FMCG",
    "QSR": "Nifty FMCG",
    "Consumer": "Nifty FMCG",
    "Retail": "Nifty FMCG",
    "Apparel": "Nifty FMCG",
    "Consumer Durables": "Nifty FMCG",
    "Electricals": "Nifty FMCG",
    "Hospitality": "Nifty FMCG",
    "Energy": "Nifty Energy",
    "Power": "Nifty Energy",
    "Gas": "Nifty Energy",
    "Power Exchange": "Nifty Energy",
    "Real Estate": "Nifty Realty",
    "Infrastructure": "Nifty Infra",
    "Cement": "Nifty Infra",
    "Capital Goods": "Nifty Infra",
    "Defence": "Nifty Infra",
    "Travel & Rail": "Nifty Infra",
    "Logistics": "Nifty Infra",
    "Aviation": "Nifty Infra",
    "Telecom": "Nifty Infra",
    "Telecom Infra": "Nifty Infra",
    "Chemicals": "Nifty Infra",
    "Paints": "Nifty Infra",
    "Agrochem": "Nifty Infra",
    "Fertilizers": "Nifty Infra",
    "Cables": "Nifty Infra",
    "Pipes": "Nifty Infra",
    "EMS": "Nifty Infra",
    "Conglomerate": "Nifty Infra",
}


NSE_FUTURES_UNIVERSE: List[Tuple[str, str]] = [
    ("^NSEI", "Index Futures"),
    ("^NSEBANK", "Index Futures"),
    ("RELIANCE.NS", "Energy"),
    ("TCS.NS", "IT Services"),
    ("HDFCBANK.NS", "Banking"),
    ("ICICIBANK.NS", "Banking"),
    ("INFY.NS", "IT Services"),
    ("SBIN.NS", "Banking"),
    ("BHARTIARTL.NS", "Telecom"),
    ("ITC.NS", "FMCG"),
    ("LT.NS", "Infrastructure"),
    ("AXISBANK.NS", "Banking"),
    ("KOTAKBANK.NS", "Banking"),
    ("HINDUNILVR.NS", "FMCG"),
    ("BAJFINANCE.NS", "Financials"),
    ("MARUTI.NS", "Auto"),
    ("M&M.NS", "Auto"),
    ("SUNPHARMA.NS", "Pharma"),
    ("TITAN.NS", "Consumer"),
    ("ASIANPAINT.NS", "Chemicals"),
    ("WIPRO.NS", "IT Services"),
    ("HCLTECH.NS", "IT Services"),
    ("ULTRACEMCO.NS", "Cement"),
    ("NTPC.NS", "Power"),
    ("POWERGRID.NS", "Power"),
    ("ONGC.NS", "Energy"),
    ("COALINDIA.NS", "Metals & Mining"),
    ("ADANIENT.NS", "Conglomerate"),
    ("ADANIPORTS.NS", "Infrastructure"),
    ("JSWSTEEL.NS", "Metals"),
    ("TATASTEEL.NS", "Metals"),
    ("HINDALCO.NS", "Metals"),
    ("BAJAJFINSV.NS", "Financials"),
    ("TECHM.NS", "IT Services"),
    ("DRREDDY.NS", "Pharma"),
    ("CIPLA.NS", "Pharma"),
    ("APOLLOHOSP.NS", "Healthcare"),
    ("EICHERMOT.NS", "Auto"),
    ("BAJAJ-AUTO.NS", "Auto"),
    ("HEROMOTOCO.NS", "Auto"),
    ("GRASIM.NS", "Cement"),
    ("INDUSINDBK.NS", "Banking"),
    ("BRITANNIA.NS", "FMCG"),
    ("NESTLEIND.NS", "FMCG"),
    ("TATACONSUM.NS", "FMCG"),
    ("SBILIFE.NS", "Insurance"),
    ("HDFCLIFE.NS", "Insurance"),
    ("SHRIRAMFIN.NS", "Financials"),
    ("TRENT.NS", "Retail"),
    ("BEL.NS", "Defence"),
    ("JIOFIN.NS", "Financials"),
    ("ETERNAL.NS", "Consumer Tech"),
    ("AMBUJACEM.NS", "Cement"),
    ("ACC.NS", "Cement"),
    ("SHREECEM.NS", "Cement"),
    ("DALBHARAT.NS", "Cement"),
    ("JKCEMENT.NS", "Cement"),
    ("BLUESTARCO.NS", "Consumer Durables"),
    ("PGEL.NS", "EMS"),
    ("LICI.NS", "Insurance"),
    ("ICICIGI.NS", "Insurance"),
    ("ICICIPRULI.NS", "Insurance"),
    ("COFORGE.NS", "IT Services"),
    ("PERSISTENT.NS", "IT Services"),
    ("MPHASIS.NS", "IT Services"),
    ("LTIM.NS", "IT Services"),
    ("LTTS.NS", "ER&D"),
    ("TATAELXSI.NS", "ER&D"),
    ("KPITTECH.NS", "Auto Tech"),
    ("TATACOMM.NS", "Telecom"),
    ("COROMANDEL.NS", "Fertilizers"),
    ("CHAMBLFERT.NS", "Fertilizers"),
    ("DLF.NS", "Real Estate"),
    ("GODREJPROP.NS", "Real Estate"),
    ("OBEROIRLTY.NS", "Real Estate"),
    ("PRESTIGE.NS", "Real Estate"),
    ("LODHA.NS", "Real Estate"),
    ("FORTIS.NS", "Healthcare"),
    ("MAXHEALTH.NS", "Healthcare"),
    ("SYNGENE.NS", "Healthcare"),
    ("LALPATHLAB.NS", "Diagnostics"),
    ("HAVELLS.NS", "Electricals"),
    ("VOLTAS.NS", "Consumer Durables"),
    ("CROMPTON.NS", "Electricals"),
    ("DIXON.NS", "EMS"),
    ("POLYCAB.NS", "Cables"),
    ("KEI.NS", "Cables"),
    ("INDHOTEL.NS", "Hospitality"),
    ("PIDILITIND.NS", "Chemicals"),
    ("BERGEPAINT.NS", "Paints"),
    ("SRF.NS", "Chemicals"),
    ("PIIND.NS", "Agrochem"),
    ("UPL.NS", "Agrochem"),
    ("DEEPAKNTR.NS", "Chemicals"),
    ("NAVINFLUOR.NS", "Chemicals"),
    ("TATACHEM.NS", "Chemicals"),
    ("AARTIIND.NS", "Chemicals"),
    ("BANKBARODA.NS", "Banking"),
    ("PNB.NS", "Banking"),
    ("CANBK.NS", "Banking"),
    ("UNIONBANK.NS", "Banking"),
    ("IDFCFIRSTB.NS", "Banking"),
    ("FEDERALBNK.NS", "Banking"),
    ("AUBANK.NS", "Banking"),
    ("BANDHANBNK.NS", "Banking"),
    ("RBLBANK.NS", "Banking"),
    ("CHOLAFIN.NS", "NBFC"),
    ("MUTHOOTFIN.NS", "NBFC"),
    ("MANAPPURAM.NS", "NBFC"),
    ("M&MFIN.NS", "NBFC"),
    ("LICHSGFIN.NS", "Housing Finance"),
    ("PFC.NS", "Power Finance"),
    ("RECLTD.NS", "Power Finance"),
    ("SBICARD.NS", "Cards"),
    ("ABCAPITAL.NS", "Financials"),
    ("BSE.NS", "Exchange"),
    ("MCX.NS", "Exchange"),
    ("CDSL.NS", "Depository"),
    ("ANGELONE.NS", "Broking"),
    ("CAMS.NS", "Financial Tech"),
    ("KFINTECH.NS", "Financial Tech"),
    ("HAL.NS", "Defence"),
    ("BHEL.NS", "Capital Goods"),
    ("SIEMENS.NS", "Capital Goods"),
    ("ABB.NS", "Capital Goods"),
    ("CGPOWER.NS", "Capital Goods"),
    ("CUMMINSIND.NS", "Capital Goods"),
    ("IRCTC.NS", "Travel & Rail"),
    ("BPCL.NS", "Energy"),
    ("IOC.NS", "Energy"),
    ("GAIL.NS", "Gas"),
    ("HINDPETRO.NS", "Energy"),
    ("IGL.NS", "Gas"),
    ("MGL.NS", "Gas"),
    ("PETRONET.NS", "Gas"),
    ("JINDALSTEL.NS", "Metals"),
    ("SAIL.NS", "Metals"),
    ("NMDC.NS", "Metals & Mining"),
    ("VEDL.NS", "Metals & Mining"),
    ("NATIONALUM.NS", "Metals"),
    ("HINDCOPPER.NS", "Metals"),
    ("APLAPOLLO.NS", "Metals"),
    ("TATAPOWER.NS", "Power"),
    ("TORNTPOWER.NS", "Power"),
    ("NHPC.NS", "Power"),
    ("IEX.NS", "Power Exchange"),
    ("BHARATFORG.NS", "Auto Ancillary"),
    ("MOTHERSON.NS", "Auto Ancillary"),
    ("SONACOMS.NS", "Auto Ancillary"),
    ("ASHOKLEY.NS", "Auto"),
    ("ESCORTS.NS", "Auto"),
    ("TVSMOTOR.NS", "Auto"),
    ("BALKRISIND.NS", "Tyres"),
    ("MRF.NS", "Tyres"),
    ("APOLLOTYRE.NS", "Tyres"),
    ("EXIDEIND.NS", "Batteries"),
    ("DABUR.NS", "FMCG"),
    ("MARICO.NS", "FMCG"),
    ("GODREJCP.NS", "FMCG"),
    ("COLPAL.NS", "FMCG"),
    ("UBL.NS", "Beverages"),
    ("UNITDSPR.NS", "Beverages"),
    ("VBL.NS", "Beverages"),
    ("JUBLFOOD.NS", "QSR"),
    ("PAGEIND.NS", "Apparel"),
    ("KALYANKJIL.NS", "Retail"),
    ("NYKAA.NS", "Retail"),
    ("ASTRAL.NS", "Pipes"),
    ("SUPREMEIND.NS", "Pipes"),
    ("LUPIN.NS", "Pharma"),
    ("AUROPHARMA.NS", "Pharma"),
    ("BIOCON.NS", "Pharma"),
    ("TORNTPHARM.NS", "Pharma"),
    ("ALKEM.NS", "Pharma"),
    ("GLENMARK.NS", "Pharma"),
    ("LAURUSLABS.NS", "Pharma"),
    ("GRANULES.NS", "Pharma"),
    ("DIVISLAB.NS", "Pharma"),
    ("NAUKRI.NS", "Internet"),
    ("PAYTM.NS", "Fintech"),
    ("POLICYBZR.NS", "Fintech"),
    ("DELHIVERY.NS", "Logistics"),
    ("CONCOR.NS", "Logistics"),
    ("INDIGO.NS", "Aviation"),
    ("GMRAIRPORT.NS", "Infrastructure"),
    ("INDUSTOWER.NS", "Telecom Infra"),
    ("IDEA.NS", "Telecom"),
    ("COCHINSHIP.NS", "Defence"),
    ("MAZDOCK.NS", "Defence"),
    ("BDL.NS", "Defence"),
    ("SOLARINDS.NS", "Defence"),
    ("HUDCO.NS", "Financials"),
    ("IRFC.NS", "Financials"),
    ("360ONE.NS", "Financials"),
    ("HDFCAMC.NS", "Financials"),
    ("IIFL.NS", "Financials"),
    ("NUVAMA.NS", "Broking"),
    ("PNBHOUSING.NS", "Housing Finance"),
    ("POONAWALLA.NS", "NBFC"),
    ("MFSL.NS", "Insurance"),
    ("YESBANK.NS", "Banking"),
    ("IREDA.NS", "Power Finance"),
    ("NBCC.NS", "Infrastructure"),
    ("RVNL.NS", "Infrastructure"),
    ("TITAGARH.NS", "Capital Goods"),
    ("POWERINDIA.NS", "Capital Goods"),
    ("SJVN.NS", "Power"),
    ("JSWENERGY.NS", "Power"),
    ("SUZLON.NS", "Power"),
    ("INOXWIND.NS", "Power"),
    ("PREMIERENE.NS", "Power"),
    ("WAAREEENER.NS", "Power"),
    ("ADANIENSOL.NS", "Power"),
    ("ADANIGREEN.NS", "Power"),
    ("TIINDIA.NS", "Auto Ancillary"),
    ("UNOMINDA.NS", "Auto Ancillary"),
    ("DMART.NS", "Retail"),
    ("PPLPHARMA.NS", "Pharma"),
    ("MANKIND.NS", "Pharma"),
    ("ZYDUSLIFE.NS", "Pharma"),
    ("PATANJALI.NS", "FMCG"),
    ("HFCL.NS", "Telecom"),
    ("OIL.NS", "Energy"),
    ("ATGL.NS", "Gas"),
    ("KAYNES.NS", "EMS"),
    ("AMBER.NS", "EMS"),
]

SYMBOL_TO_RAW_SECTOR: Dict[str, str] = {sym: sec for sym, sec in NSE_FUTURES_UNIVERSE}


def normalize_symbol(raw: str) -> str:
    s = raw.strip().upper()
    if s in ("NIFTY", "NIFTY50", "NIFTY 50", "^NSEI"):
        return "^NSEI"
    if s in ("BANKNIFTY", "BANK NIFTY", "^NSEBANK"):
        return "^NSEBANK"
    if "." not in s and not s.startswith("^"):
        return f"{s}.NS"
    return s


def display_name(symbol: str) -> str:
    return DISPLAY_ALIAS.get(symbol, symbol.replace(".NS", ""))


def map_sector_index_name(symbol: str, raw_sector: str) -> str:
    if symbol == "^NSEBANK":
        return "Nifty Bank"
    if symbol in PSU_BANKS:
        return "Nifty PSU Bank"
    return SECTOR_TO_INDEX.get(raw_sector, "Nifty Infra")


def build_universe(universe_id: str, custom_symbols: Optional[List[str]] = None) -> Tuple[str, List[Tuple[str, str]]]:
    if universe_id == "custom" and custom_symbols:
        cleaned: List[Tuple[str, str]] = []
        seen = set()
        for raw in custom_symbols:
            if not raw.strip():
                continue
            sym = normalize_symbol(raw)
            if sym not in seen:
                seen.add(sym)
                cleaned.append((sym, SYMBOL_TO_RAW_SECTOR.get(sym, "Custom")))
        return ("Custom Watchlist", cleaned)

    live_lots = fetch_live_nse_fno_lot_map(use_cache=True)
    active_fno = set(live_lots.keys()) if len(live_lots) > 50 else None

    if universe_id == "bank_fin_fno":
        subset = [
            item
            for item in NSE_FUTURES_UNIVERSE
            if (
                item[1] in ("Banking", "NBFC", "Financials", "Insurance", "Housing Finance", "Power Finance", "Cards", "Exchange", "Depository", "Broking", "Financial Tech")
                or item[0] == "^NSEBANK"
            )
            and (active_fno is None or item[0] in active_fno or item[0] == "^NSEBANK")
        ]
        return ("Banking & Financials F&O", subset)

    if universe_id == "nifty50_fno":
        subset = [
            item
            for item in NSE_FUTURES_UNIVERSE[:52]
            if active_fno is None or item[0] in active_fno or item[0].startswith("^")
        ]
        return ("Nifty 50 & Index Futures", subset)

    if active_fno:
        base_items: List[Tuple[str, str]] = []
        seen_syms = set()
        for sym, sec in NSE_FUTURES_UNIVERSE:
            if sym.startswith("^") or sym in active_fno:
                base_items.append((sym, sec))
                seen_syms.add(sym)
        for sym in sorted(active_fno):
            if sym not in seen_syms and not sym.startswith("^"):
                base_items.append((sym, SYMBOL_TO_RAW_SECTOR.get(sym, "Futures")))
                seen_syms.add(sym)
        return ("NSE Futures Segment", base_items)

    return ("NSE Futures Segment", NSE_FUTURES_UNIVERSE)


DEFAULT_ENABLED_RULES: Dict[str, bool] = {
    "daily_sma": True,
    "daily_bar_1": True,
    "daily_bar_2": True,
    "daily_bar_3": True,
    "daily_bar_4": True,
    "daily_bar_5": True,
    "hourly_sma": True,
    "hourly_bar_1": True,
    "hourly_bar_2": True,
    "hourly_bar_3": True,
    "hourly_bar_4": True,
    "hourly_bar_5": True,
    "daily_rsi": True,
    "hourly_rsi": True,
}


def get_rules_meta(mode: str = "bullish") -> List[Dict[str, str]]:
    if mode == "bearish":
        return [
            {"id": "daily_sma", "timeframe": "Daily", "expression": "Daily Close Less than Daily Sma( Daily Close , 20 )", "shortLabel": "D Close < SMA(20)"},
            {"id": "daily_bar_1", "timeframe": "Daily", "expression": "Daily Close Less than 1 day ago Low", "shortLabel": "D Close < Low[-1]"},
            {"id": "daily_bar_2", "timeframe": "Daily", "expression": "Daily Close Less than 2 days ago Low", "shortLabel": "D Close < Low[-2]"},
            {"id": "daily_bar_3", "timeframe": "Daily", "expression": "Daily Close Less than 3 days ago Low", "shortLabel": "D Close < Low[-3]"},
            {"id": "daily_bar_4", "timeframe": "Daily", "expression": "Daily Close Less than 4 days ago Low", "shortLabel": "D Close < Low[-4]"},
            {"id": "daily_bar_5", "timeframe": "Daily", "expression": "Daily Close Less than 5 days ago Low", "shortLabel": "D Close < Low[-5]"},
            {"id": "hourly_sma", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [0] 1 hour Sma( [0] 1 hour Close , 20 )", "shortLabel": "1H Close < SMA(20)"},
            {"id": "hourly_bar_1", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [-1] 1 hour Low", "shortLabel": "1H Close < Low[-1]"},
            {"id": "hourly_bar_2", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [-2] 1 hour Low", "shortLabel": "1H Close < Low[-2]"},
            {"id": "hourly_bar_3", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [-3] 1 hour Low", "shortLabel": "1H Close < Low[-3]"},
            {"id": "hourly_bar_4", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [-4] 1 hour Low", "shortLabel": "1H Close < Low[-4]"},
            {"id": "hourly_bar_5", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Less than [-5] 1 hour Low", "shortLabel": "1H Close < Low[-5]"},
            {"id": "daily_rsi", "timeframe": "Daily", "expression": "Daily Rsi(14) Less than Number 40", "shortLabel": "Daily RSI(14) < 40"},
            {"id": "hourly_rsi", "timeframe": "1 Hour", "expression": "[0] 1 hour Rsi(14) Less than Number 40", "shortLabel": "1H RSI(14) < 40"},
        ]

    return [
        {"id": "daily_sma", "timeframe": "Daily", "expression": "Daily Close Greater than Daily Sma( Daily Close , 20 )", "shortLabel": "D Close > SMA(20)"},
        {"id": "daily_bar_1", "timeframe": "Daily", "expression": "Daily Close Greater than 1 day ago High", "shortLabel": "D Close > High[-1]"},
        {"id": "daily_bar_2", "timeframe": "Daily", "expression": "Daily Close Greater than 2 days ago High", "shortLabel": "D Close > High[-2]"},
        {"id": "daily_bar_3", "timeframe": "Daily", "expression": "Daily Close Greater than 3 days ago High", "shortLabel": "D Close > High[-3]"},
        {"id": "daily_bar_4", "timeframe": "Daily", "expression": "Daily Close Greater than 4 days ago High", "shortLabel": "D Close > High[-4]"},
        {"id": "daily_bar_5", "timeframe": "Daily", "expression": "Daily Close Greater than 5 days ago High", "shortLabel": "D Close > High[-5]"},
        {"id": "hourly_sma", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [0] 1 hour Sma( [0] 1 hour Close , 20 )", "shortLabel": "1H Close > SMA(20)"},
        {"id": "hourly_bar_1", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [-1] 1 hour High", "shortLabel": "1H Close > High[-1]"},
        {"id": "hourly_bar_2", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [-2] 1 hour High", "shortLabel": "1H Close > High[-2]"},
        {"id": "hourly_bar_3", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [-3] 1 hour High", "shortLabel": "1H Close > High[-3]"},
        {"id": "hourly_bar_4", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [-4] 1 hour High", "shortLabel": "1H Close > High[-4]"},
        {"id": "hourly_bar_5", "timeframe": "1 Hour", "expression": "[0] 1 hour Close Greater than [-5] 1 hour High", "shortLabel": "1H Close > High[-5]"},
        {"id": "daily_rsi", "timeframe": "Daily", "expression": "Daily Rsi(14) Greater than Number 60", "shortLabel": "Daily RSI(14) > 60"},
        {"id": "hourly_rsi", "timeframe": "1 Hour", "expression": "[0] 1 hour Rsi(14) Greater than Number 60", "shortLabel": "1H RSI(14) > 60"},
    ]


def _read_cache(
    cache_key: str,
    ttl_seconds: Optional[int] = None,
    allow_stale: bool = False,
) -> Optional[Any]:
    try:
        path = os.path.join(CACHE_DIR, f"{cache_key}.json")
        if not os.path.exists(path):
            return None
        effective_ttl = CACHE_TTL_SECONDS if ttl_seconds is None else max(1, int(ttl_seconds))
        if not allow_stale and (time.time() - os.path.getmtime(path) > effective_ttl):
            return None
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def _write_cache(cache_key: str, bars: List[Dict[str, Any]]) -> None:
    try:
        os.makedirs(CACHE_DIR, exist_ok=True)
        path = os.path.join(CACHE_DIR, f"{cache_key}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(bars, f)
    except Exception:
        pass


def normalize_nse_hourly_bars(bars: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Merge Yahoo Finance mid-hour live quote ticks (e.g., 12:58) into their active NSE 1-hour candle
    bucket (09:15, 10:15, 11:15, 12:15, 13:15, 14:15, 15:15).
    """
    out: List[Dict[str, Any]] = []
    for b in bars:
        hh, mm = map(int, b["hhmm"].split(":"))
        total_m = hh * 60 + mm
        if total_m < 9 * 60 + 15:
            bucket_idx = 0
        else:
            bucket_idx = (total_m - (9 * 60 + 15)) // 60
            if bucket_idx > 6:
                bucket_idx = 6
        b_m = 9 * 60 + 15 + bucket_idx * 60
        b_hhmm = f"{b_m // 60:02d}:{b_m % 60:02d}"

        if out and out[-1]["date"] == b["date"] and out[-1]["hhmm"] == b_hhmm:
            prev = out[-1]
            prev["high"] = round(max(prev["high"], b["high"]), 2)
            prev["low"] = round(min(prev["low"], b["low"]), 2)
            prev["close"] = round(b["close"], 2)
            prev["volume"] = int(prev["volume"] + b["volume"])
        else:
            nb = dict(b)
            nb["hhmm"] = b_hhmm
            nb["time"] = f"{b['date']} {b_hhmm}"
            out.append(nb)
    return out


def fetch_yahoo_bars(
    symbol: str,
    interval: str,
    range_str: str,
    timeout: int = 8,
    use_cache: bool = True,
    ttl_seconds: Optional[int] = None,
) -> Optional[List[Dict[str, Any]]]:
    cache_key = hashlib.md5(f"{symbol}|{interval}|{range_str}|ist3".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    encoded_sym = urllib.parse.quote(symbol)
    hosts = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"]
    random.shuffle(hosts)

    payload = None
    rate_limited = False
    for attempt in range(3):
        host = hosts[attempt % len(hosts)]
        url = f"https://{host}/v8/finance/chart/{encoded_sym}?interval={interval}&range={range_str}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                break
        except urllib.error.HTTPError as err:
            if err.code == 429:
                rate_limited = True
                time.sleep(0.5 * (attempt + 1) + random.uniform(0.1, 0.35))
                continue
            stale = _read_cache(cache_key, allow_stale=True)
            return stale
        except Exception:
            time.sleep(0.2 * (attempt + 1))
            continue

    if payload is None:
        if rate_limited or use_cache:
            return _read_cache(cache_key, allow_stale=True)
        return _read_cache(cache_key, allow_stale=True)

    try:
        result = payload["chart"]["result"][0]
        timestamps = result.get("timestamp") or []
        quote = result["indicators"]["quote"][0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []
    except (KeyError, IndexError, TypeError):
        return None

    bars: List[Dict[str, Any]] = []
    for i, ts in enumerate(timestamps):
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        v = volumes[i] if i < len(volumes) else 0
        if o is None or h is None or l is None or c is None:
            continue
        if not (math.isfinite(o) and math.isfinite(h) and math.isfinite(l) and math.isfinite(c)):
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": dt_ist.strftime("%H:%M"),
                "time": dt_ist.strftime("%Y-%m-%d" if interval in ("1d", "1wk", "1mo") else "%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(c), 2),
                "volume": int(v or 0),
            }
        )

    if interval == "1h" and bars:
        bars = normalize_nse_hourly_bars(bars)

    if bars:
        _write_cache(cache_key, bars)
    return bars


def _groww_base_symbol(symbol: str) -> str:
    if symbol == "^NSEI":
        return "NIFTY"
    if symbol == "^NSEBANK":
        return "BANKNIFTY"
    return display_name(symbol)


def _fetch_groww_json(url: str, timeout: int = 7) -> Optional[Any]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def fetch_groww_spot_quote(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 18,
) -> Optional[Dict[str, Any]]:
    """
    Live NSE equity spot quote from Groww (not indices where accord_points can lag).
    """
    if symbol.startswith("^"):
        return None
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_spot|{base}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    url = f"https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_prices_ohlc/{urllib.parse.quote(base)}"
    data = _fetch_groww_json(url, timeout=6)
    if not isinstance(data, dict) or not data.get("ltp"):
        return None
    try:
        ltp = round(float(data["ltp"]), 2)
        if ltp <= 0:
            return None
        out = {
            "ltp": ltp,
            "open": round(float(data.get("open") or ltp), 2),
            "high": round(float(data.get("high") or ltp), 2),
            "low": round(float(data.get("low") or ltp), 2),
            "prevClose": round(float(data.get("close") or ltp), 2),
            "volume": int(data.get("volume") or 0),
        }
        _write_cache(cache_key, out)
        return out
    except (TypeError, ValueError):
        return None


def _convert_groww_cumulative_volumes(bars: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Groww charting endpoints (CASH and FNO, 60m and 5m) report cumulative
    intraday session volume in candle[5] rather than per-candle volume.
    Convert cumulative-per-day values into per-candle volume deltas so VWAP
    and bar-merge sums do not heavily overweight later candles.
    """
    if not bars:
        return bars
    ordered = sorted(bars, key=lambda b: int(b.get("ts") or 0))
    prev_date: Optional[str] = None
    prev_cum = 0
    out: List[Dict[str, Any]] = []
    for b in ordered:
        nb = dict(b)
        cur_date = str(nb.get("date") or "")
        if cur_date != prev_date:
            prev_cum = 0
            prev_date = cur_date
        cum_vol = max(0, int(nb.get("volume") or 0))
        if cum_vol >= prev_cum:
            delta_vol = cum_vol - prev_cum
        else:
            delta_vol = cum_vol
        prev_cum = cum_vol
        nb["volume"] = delta_vol
        out.append(nb)
    return out


def fetch_groww_cash_hourly(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 22,
) -> Optional[List[Dict[str, Any]]]:
    """
    Real NSE 1-hour cash/index candles from Groww charting service.
    """
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_cash_1h|{base}|v2".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 12 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/{urllib.parse.quote(base)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=60&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=7)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": dt_ist.strftime("%H:%M"),
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    if not bars:
        return None
    bars = normalize_nse_hourly_bars(_convert_groww_cumulative_volumes(bars))
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_cash_hourly_1y(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 3600,
) -> Optional[List[Dict[str, Any]]]:
    """
    Up to ~1 year (385 calendar days including indicator warm-up) of real NSE 1-hour
    candles from Groww CASH charting service for historical 1-year backtesting.
    """
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_cash_1h_1y|{base}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 385 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/{urllib.parse.quote(base)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=60&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=10)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": dt_ist.strftime("%H:%M"),
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    if not bars:
        return None
    bars = normalize_nse_hourly_bars(_convert_groww_cumulative_volumes(bars))
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_cash_5m(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 18,
) -> Optional[List[Dict[str, Any]]]:
    """
    Real NSE 5-minute cash/index candles from Groww charting service for exact HH:MM trigger timestamps.
    """
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_cash_5m|{base}|v2".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 6 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/{urllib.parse.quote(base)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=5&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=6)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        hhmm = dt_ist.strftime("%H:%M")
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": hhmm,
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    bars = [b for b in _convert_groww_cumulative_volumes(bars) if "09:15" <= b["hhmm"] <= "15:30"]
    if not bars:
        return None
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_cash_15m(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 20,
) -> Optional[List[Dict[str, Any]]]:
    """
    Real NSE 15-minute cash/index candles from Groww charting service (recent ~6 days).
    """
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_cash_15m|{base}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 7 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/{urllib.parse.quote(base)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=15&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=7)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        hhmm = dt_ist.strftime("%H:%M")
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": hhmm,
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    bars = [b for b in _convert_groww_cumulative_volumes(bars) if "09:15" <= b["hhmm"] <= "15:15"]
    if not bars:
        return None
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_cash_15m_1y(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 3600,
) -> Optional[List[Dict[str, Any]]]:
    """
    Up to ~1 year (385+ calendar days) of real NSE 15-minute cash/index candles
    fetched in 85-day chunks from Groww CASH charting service for historical 1Y backtesting.
    """
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_cash_15m_1y|{base}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    raw_by_ts: Dict[int, Dict[str, Any]] = {}
    for chunk_idx in range(5):
        c_end = end_ms - chunk_idx * 85 * 86400 * 1000
        c_start = c_end - 86 * 86400 * 1000
        url = (
            f"https://groww.in/v1/api/charting_service/v2/chart/exchange/NSE/segment/CASH/{urllib.parse.quote(base)}"
            f"?endTimeInMillis={c_end}&intervalInMinutes=15&startTimeInMillis={c_start}"
        )
        data = _fetch_groww_json(url, timeout=9)
        candles = data.get("candles") if isinstance(data, dict) else None
        if not candles:
            continue
        for c in candles:
            if not isinstance(c, list) or len(c) < 5:
                continue
            ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
            vol = c[5] if len(c) > 5 else 0
            if o is None or h is None or l is None or cl is None:
                continue
            ts_int = int(ts)
            if ts_int in raw_by_ts:
                continue
            dt_ist = datetime.fromtimestamp(ts_int, tz=IST_TZ)
            hhmm = dt_ist.strftime("%H:%M")
            if not ("09:15" <= hhmm <= "15:15"):
                continue
            raw_by_ts[ts_int] = {
                "ts": ts_int,
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": hhmm,
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }

    if not raw_by_ts:
        return None
    bars = [raw_by_ts[k] for k in sorted(raw_by_ts.keys())]
    bars = _convert_groww_cumulative_volumes(bars)
    _write_cache(cache_key, bars)
    return bars


def resolve_groww_search_id(symbol: str) -> Optional[str]:
    if symbol == "^NSEI":
        return "nifty"
    if symbol == "^NSEBANK":
        return "nifty-bank"
    base = _groww_base_symbol(symbol)
    cache_key = hashlib.md5(f"groww_sid|{base}|v1".encode()).hexdigest()
    cached = _read_cache(cache_key, ttl_seconds=604800)
    if isinstance(cached, dict) and cached.get("sid"):
        return str(cached["sid"])

    url = f"https://groww.in/v1/api/search/v1/entity?app=false&page=0&q={urllib.parse.quote(base)}&size=8"
    data = _fetch_groww_json(url, timeout=6)
    content = data.get("content") if isinstance(data, dict) else None
    if not content:
        return None

    match = next(
        (
            x
            for x in content
            if (x.get("nse_scrip_code") or "").upper() == base.upper() and x.get("search_id")
        ),
        None,
    )
    if not match:
        match = next(
            (
                x
                for x in content
                if x.get("entity_type") == "OPTION_CHAIN"
                and (x.get("title") or "").upper().startswith(base.upper() + " ")
                and x.get("search_id")
            ),
            None,
        )
    if match and match.get("search_id"):
        sid = str(match["search_id"])
        _write_cache(cache_key, {"sid": sid})
        return sid
    return None


def fetch_groww_option_chain(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 20,
) -> Optional[Dict[str, Any]]:
    sid = resolve_groww_search_id(symbol)
    if not sid:
        return None

    cache_key = hashlib.md5(f"groww_oc|{sid}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    url = f"https://groww.in/v1/api/option_chain_service/v1/option_chain/{urllib.parse.quote(sid)}"
    data = _fetch_groww_json(url, timeout=7)
    oc = data.get("optionChain") if isinstance(data, dict) else None
    if not isinstance(oc, dict) or not oc.get("optionChains"):
        return None

    exp_dto = oc.get("expiryDetailsDto") or {}
    expiry_date = exp_dto.get("currentExpiry")
    lot_size = int(exp_dto.get("expiryLotSize") or 0)
    contracts: Dict[str, Dict[str, Any]] = {}
    strikes_set = set()

    for row in oc.get("optionChains") or []:
        for key_name, opt_type in (("callOption", "CE"), ("putOption", "PE")):
            opt = row.get(key_name)
            if not isinstance(opt, dict) or not opt.get("strikePrice") or not opt.get("growwContractId"):
                continue
            strike_val = _fmt_strike(float(opt["strikePrice"]) / 100.0)
            strikes_set.add(float(strike_val))
            c_lot = int(opt.get("marketLot") or lot_size or 0)
            if lot_size <= 0 and c_lot > 0:
                lot_size = c_lot
            contracts[f"{strike_val}|{opt_type}"] = {
                "contractId": str(opt["growwContractId"]),
                "displayName": str(opt.get("longDisplayName") or ""),
                "strike": strike_val,
                "optType": opt_type,
                "ltp": round(float(opt.get("ltp") or 0.0), 2),
                "open": round(float(opt.get("open") or 0.0), 2),
                "high": round(float(opt.get("high") or 0.0), 2),
                "low": round(float(opt.get("low") or 0.0), 2),
                "prevClose": round(float(opt.get("close") or 0.0), 2),
                "volume": int(opt.get("volume") or 0),
                "oi": int(opt.get("openInterest") or 0),
                "lotSize": c_lot,
            }

    if not contracts:
        return None

    out = {
        "expiryDate": expiry_date,
        "expiryDates": exp_dto.get("expiryDates") or [],
        "lotSize": lot_size,
        "strikes": sorted(strikes_set),
        "contracts": contracts,
    }
    _write_cache(cache_key, out)
    return out


def fetch_groww_option_hourly(
    contract_id: str,
    use_cache: bool = True,
    ttl_seconds: int = 22,
) -> Optional[List[Dict[str, Any]]]:
    cache_key = hashlib.md5(f"groww_opt_1h|{contract_id}|v2".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 6 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/stocks_fo_data/v1/charting_service/chart/exchange/NSE/segment/FNO/{urllib.parse.quote(contract_id)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=60&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=7)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": dt_ist.strftime("%H:%M"),
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    if not bars:
        return None
    bars = normalize_nse_hourly_bars(_convert_groww_cumulative_volumes(bars))
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_option_5m(
    contract_id: str,
    use_cache: bool = True,
    ttl_seconds: int = 18,
) -> Optional[List[Dict[str, Any]]]:
    """
    Real NSE 5-minute option candles from Groww charting service for exact HH:MM trigger timestamps.
    """
    cache_key = hashlib.md5(f"groww_opt_5m|{contract_id}|v2".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 6 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/stocks_fo_data/v1/charting_service/chart/exchange/NSE/segment/FNO/{urllib.parse.quote(contract_id)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=5&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=6)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        hhmm = dt_ist.strftime("%H:%M")
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": hhmm,
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    bars = [b for b in _convert_groww_cumulative_volumes(bars) if "09:15" <= b["hhmm"] <= "15:30"]
    if not bars:
        return None
    _write_cache(cache_key, bars)
    return bars


def fetch_groww_option_15m(
    contract_id: str,
    use_cache: bool = True,
    ttl_seconds: int = 18,
) -> Optional[List[Dict[str, Any]]]:
    """
    Real NSE 15-minute option candles from Groww charting service.
    """
    cache_key = hashlib.md5(f"groww_opt_15m|{contract_id}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if cached is not None:
            return cached

    end_ms = int(time.time() * 1000)
    start_ms = end_ms - 6 * 86400 * 1000
    url = (
        f"https://groww.in/v1/api/stocks_fo_data/v1/charting_service/chart/exchange/NSE/segment/FNO/{urllib.parse.quote(contract_id)}"
        f"?endTimeInMillis={end_ms}&intervalInMinutes=15&startTimeInMillis={start_ms}"
    )
    data = _fetch_groww_json(url, timeout=6)
    candles = data.get("candles") if isinstance(data, dict) else None
    if not candles:
        return None

    bars: List[Dict[str, Any]] = []
    for c in candles:
        if not isinstance(c, list) or len(c) < 5:
            continue
        ts, o, h, l, cl = c[0], c[1], c[2], c[3], c[4]
        vol = c[5] if len(c) > 5 else 0
        if o is None or h is None or l is None or cl is None:
            continue
        dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
        hhmm = dt_ist.strftime("%H:%M")
        bars.append(
            {
                "ts": int(ts),
                "date": dt_ist.strftime("%Y-%m-%d"),
                "hhmm": hhmm,
                "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(cl), 2),
                "volume": int(vol or 0),
            }
        )
    bars = [b for b in _convert_groww_cumulative_volumes(bars) if "09:15" <= b["hhmm"] <= "15:15"]
    if not bars:
        return None
    _write_cache(cache_key, bars)
    return bars


def fetch_single_sector_perf(sym: str, name: str, candle_slot: str, use_cache: bool) -> Optional[Dict[str, Any]]:
    daily = fetch_yahoo_bars(sym, "1d", "1mo", use_cache=use_cache)
    if not daily or len(daily) < 2:
        return None

    current_close = daily[-1]["close"]
    prev_close = daily[-2]["close"]

    if candle_slot != "latest":
        hourly = fetch_yahoo_bars(sym, "1h", "10d", use_cache=use_cache)
        if hourly:
            latest_date = hourly[-1]["date"]
            slot_bar = next((b for b in hourly if b["date"] == latest_date and b["hhmm"] == candle_slot), None)
            prev_day = next((b for b in reversed(daily) if b["date"] < latest_date), daily[-2])
            if slot_bar and prev_day:
                current_close = slot_bar["close"]
                prev_close = prev_day["close"]

    chg_pct = round(((current_close - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0
    return {
        "symbol": sym,
        "name": name,
        "close": round(current_close, 2),
        "changePct": chg_pct,
    }


def fetch_sector_rankings(candle_slot: str = "latest", use_cache: bool = True) -> Dict[str, Any]:
    entries: List[Dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futs = [
            pool.submit(fetch_single_sector_perf, sym, name, candle_slot, use_cache)
            for sym, name in SECTOR_INDICES
        ]
        for fut in concurrent.futures.as_completed(futs):
            try:
                res = fut.result()
                if res is not None:
                    entries.append(res)
            except Exception:
                pass

    by_desc = sorted(entries, key=lambda x: -x["changePct"])
    by_asc = sorted(entries, key=lambda x: x["changePct"])

    top_gainers = [{**item, "rank": idx + 1} for idx, item in enumerate(by_desc[:3])]
    top_losers = [{**item, "rank": idx + 1} for idx, item in enumerate(by_asc[:3])]

    return {
        "topGainers": top_gainers,
        "topLosers": top_losers,
        "allSectors": by_desc,
    }


def compute_sector_confirmation(
    symbol: str,
    raw_sector: str,
    mode: str,
    sector_summary: Dict[str, Any],
) -> Dict[str, Any]:
    index_name = map_sector_index_name(symbol, raw_sector)
    all_map = {s["name"]: s["changePct"] for s in sector_summary.get("allSectors", [])}
    gainers_map = {s["name"]: s for s in sector_summary.get("topGainers", [])}
    losers_map = {s["name"]: s for s in sector_summary.get("topLosers", [])}

    sector_chg = all_map.get(index_name)

    if mode == "bullish":
        if index_name in gainers_map:
            g = gainers_map[index_name]
            return {
                "indexName": index_name,
                "changePct": g["changePct"],
                "confirmed": True,
                "status": "TOP_GAINER",
                "rank": g["rank"],
                "label": f"Top #{g['rank']} Gainer ({index_name})",
            }
        if index_name in losers_map:
            l = losers_map[index_name]
            return {
                "indexName": index_name,
                "changePct": l["changePct"],
                "confirmed": False,
                "status": "TOP_LOSER",
                "rank": l["rank"],
                "label": f"In Top #{l['rank']} Loser ({index_name})",
            }
    else:
        if index_name in losers_map:
            l = losers_map[index_name]
            return {
                "indexName": index_name,
                "changePct": l["changePct"],
                "confirmed": True,
                "status": "TOP_LOSER",
                "rank": l["rank"],
                "label": f"Top #{l['rank']} Loser ({index_name})",
            }
        if index_name in gainers_map:
            g = gainers_map[index_name]
            return {
                "indexName": index_name,
                "changePct": g["changePct"],
                "confirmed": False,
                "status": "TOP_GAINER",
                "rank": g["rank"],
                "label": f"In Top #{g['rank']} Gainer ({index_name})",
            }

    return {
        "indexName": index_name,
        "changePct": sector_chg,
        "confirmed": False,
        "status": "NEUTRAL",
        "rank": None,
        "label": f"{index_name}",
    }


def compute_sma_series(values: List[float], period: int) -> List[Optional[float]]:
    out: List[Optional[float]] = [None] * len(values)
    if period <= 0 or len(values) < period:
        return out
    running = sum(values[:period])
    out[period - 1] = running / period
    for i in range(period, len(values)):
        running += values[i] - values[i - period]
        out[i] = running / period
    return out


def compute_wilder_rsi_series(closes: List[float], period: int = 14) -> List[Optional[float]]:
    n = len(closes)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n <= period:
        return out

    gains: List[float] = []
    losses: List[float] = []
    for i in range(1, n):
        diff = closes[i] - closes[i - 1]
        gains.append(diff if diff > 0 else 0.0)
        losses.append(-diff if diff < 0 else 0.0)

    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period

    if avg_loss == 0:
        out[period] = 100.0 if avg_gain > 0 else 50.0
    else:
        rs = avg_gain / avg_loss
        out[period] = 100.0 - (100.0 / (1.0 + rs))

    for i in range(period, len(gains)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period
        idx = i + 1
        if avg_loss == 0:
            out[idx] = 100.0 if avg_gain > 0 else 50.0
        else:
            rs = avg_gain / avg_loss
            out[idx] = 100.0 - (100.0 / (1.0 + rs))

    return out


def compute_fibonacci_pivots(prev_high: float, prev_low: float, prev_close: float) -> Dict[str, float]:
    pp = (prev_high + prev_low + prev_close) / 3.0
    rng = prev_high - prev_low
    return {
        "pp": round(pp, 2),
        "r1": round(pp + 0.382 * rng, 2),
        "r2": round(pp + 0.618 * rng, 2),
        "r3": round(pp + 1.000 * rng, 2),
        "s1": round(pp - 0.382 * rng, 2),
        "s2": round(pp - 0.618 * rng, 2),
        "s3": round(pp - 1.000 * rng, 2),
    }


def compute_vwap_with_angle(
    session_hourly: List[Dict[str, Any]],
    norm_pct: float = VWAP_ANGLE_NORM_PCT,
) -> List[Dict[str, Any]]:
    has_real_volume = any(b.get("volume", 0) > 0 for b in session_hourly)

    cum_pv = 0.0
    cum_vol = 0.0
    out: List[Dict[str, Any]] = []
    prev_vwap: Optional[float] = None

    for bar in session_hourly:
        tp = (bar["high"] + bar["low"] + bar["close"]) / 3.0
        vol = max(0, int(bar.get("volume") or 0)) if has_real_volume else 1
        cum_pv += tp * vol
        cum_vol += vol
        vwap_val = round(cum_pv / cum_vol, 2) if cum_vol > 0 else round(tp, 2)

        if prev_vwap is not None and prev_vwap > 0:
            pct_slope = ((vwap_val - prev_vwap) / prev_vwap) * 100.0
            angle_deg = round(math.degrees(math.atan(pct_slope / max(0.05, norm_pct))), 1)
        else:
            angle_deg = 0.0

        prev_vwap = vwap_val
        out.append({**bar, "vwap": vwap_val, "vwapAngleDeg": angle_deg})

    return out


STRIKE_STEP_OVERRIDES: Dict[str, float] = {
    "^NSEI": 50.0,
    "^NSEBANK": 100.0,
    "TATASTEEL.NS": 5.0,
    "COALINDIA.NS": 5.0,
    "TATAPOWER.NS": 5.0,
    "COCHINSHIP.NS": 20.0,
    "HDFCBANK.NS": 10.0,
    "ICICIBANK.NS": 10.0,
    "AXISBANK.NS": 20.0,
    "SBIN.NS": 10.0,
    "RELIANCE.NS": 20.0,
}


def get_nse_strike_step(symbol: str, price: float) -> float:
    if symbol in STRIKE_STEP_OVERRIDES:
        return STRIKE_STEP_OVERRIDES[symbol]
    if price < 50:
        return 1.0
    if price < 150:
        return 2.5
    if price < 450:
        return 5.0
    if price < 1000:
        return 10.0
    if price < 2500:
        return 20.0
    if price < 5000:
        return 50.0
    if price < 10000:
        return 100.0
    return 200.0


NSE_LOT_SIZES: Dict[str, int] = {
    "^NSEI": 75,
    "^NSEBANK": 30,
    "ADANIENT.NS": 300,
    "ADANIPORTS.NS": 475,
    "AMBUJACEM.NS": 1050,
    "APOLLOHOSP.NS": 125,
    "ASIANPAINT.NS": 250,
    "AXISBANK.NS": 625,
    "BAJAJ-AUTO.NS": 75,
    "BAJAJFINSV.NS": 500,
    "BAJFINANCE.NS": 125,
    "BANKBARODA.NS": 2925,
    "BEL.NS": 2850,
    "BHARTIARTL.NS": 475,
    "BLUESTARCO.NS": 325,
    "BPCL.NS": 1800,
    "CIPLA.NS": 325,
    "COALINDIA.NS": 1350,
    "COCHINSHIP.NS": 325,
    "COFORGE.NS": 375,
    "COROMANDEL.NS": 350,
    "DLF.NS": 825,
    "DRREDDY.NS": 625,
    "EICHERMOT.NS": 175,
    "FORTIS.NS": 775,
    "GRASIM.NS": 250,
    "HAL.NS": 150,
    "HAVELLS.NS": 500,
    "HCLTECH.NS": 350,
    "HDFCBANK.NS": 550,
    "HDFCLIFE.NS": 1100,
    "HEROMOTOCO.NS": 150,
    "HINDALCO.NS": 1400,
    "HINDUNILVR.NS": 300,
    "ICICIBANK.NS": 700,
    "ICICIGI.NS": 325,
    "INDHOTEL.NS": 1000,
    "INDUSINDBK.NS": 500,
    "INFY.NS": 400,
    "ITC.NS": 1600,
    "JSWSTEEL.NS": 675,
    "KOTAKBANK.NS": 400,
    "LICI.NS": 700,
    "LT.NS": 150,
    "M&M.NS": 200,
    "MARUTI.NS": 50,
    "MAXHEALTH.NS": 525,
    "MAZDOCK.NS": 325,
    "NTPC.NS": 1500,
    "ONGC.NS": 2250,
    "PERSISTENT.NS": 100,
    "PGEL.NS": 700,
    "PIDILITIND.NS": 250,
    "PNB.NS": 8000,
    "POWERGRID.NS": 1900,
    "RELIANCE.NS": 500,
    "SBIN.NS": 750,
    "SHREECEM.NS": 25,
    "SUNPHARMA.NS": 350,
    "TATACONSUM.NS": 550,
    "TATAMOTORS.NS": 550,
    "TATAPOWER.NS": 1450,
    "TATASTEEL.NS": 5500,
    "TCS.NS": 175,
    "TECHM.NS": 600,
    "TITAN.NS": 175,
    "TRENT.NS": 100,
    "ULTRACEMCO.NS": 100,
    "WIPRO.NS": 3000,
}


_LIVE_NSE_LOT_MEM: Dict[str, Any] = {"ts": 0.0, "data": None}


def fetch_live_nse_fno_lot_map(use_cache: bool = True) -> Dict[str, int]:
    """
    Fetch active NSE F&O symbols and official contract lot sizes from NSE fo_mktlots.csv.
    Automatically excludes equities removed from F&O (e.g. CYIENT) and includes newly added ones.
    """
    now_ts = time.time()
    mem_data = _LIVE_NSE_LOT_MEM.get("data")
    if use_cache and isinstance(mem_data, dict):
        mem_ttl = 21600.0 if len(mem_data) > 50 else 600.0
        if (now_ts - float(_LIVE_NSE_LOT_MEM.get("ts") or 0.0)) < mem_ttl:
            return mem_data

    cache_key = "live_nse_fno_lots_v1"
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=21600)
        if cached and isinstance(cached, dict) and len(cached) > 50:
            parsed = {str(k): int(v) for k, v in cached.items() if int(v) > 0}
            _LIVE_NSE_LOT_MEM["ts"] = now_ts
            _LIVE_NSE_LOT_MEM["data"] = parsed
            return parsed
        neg_cached = _read_cache("live_nse_fno_lots_neg_v1", ttl_seconds=600)
        if isinstance(neg_cached, dict) and neg_cached.get("_empty"):
            _LIVE_NSE_LOT_MEM["ts"] = now_ts
            _LIVE_NSE_LOT_MEM["data"] = {}
            return {}

    lot_map: Dict[str, int] = {}
    try:
        req = urllib.request.Request(
            "https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv",
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "text/csv,*/*",
            },
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            txt = resp.read().decode("utf-8", "ignore")
        for line in txt.splitlines()[1:]:
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 3 and parts[1]:
                raw_sym = parts[1].upper()
                if raw_sym in ("SYMBOL", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50"):
                    continue
                lot_val = 0
                for col in parts[2:]:
                    if col.isdigit() and int(col) > 0:
                        lot_val = int(col)
                        break
                if raw_sym == "NIFTY":
                    norm_sym = "^NSEI"
                elif raw_sym == "BANKNIFTY":
                    norm_sym = "^NSEBANK"
                else:
                    norm_sym = f"{raw_sym}.NS"
                if lot_val > 0:
                    lot_map[norm_sym] = lot_val
        if len(lot_map) > 50:
            _write_cache(cache_key, lot_map)
            _LIVE_NSE_LOT_MEM["ts"] = now_ts
            _LIVE_NSE_LOT_MEM["data"] = lot_map
            return lot_map
    except Exception:
        pass
    _write_cache("live_nse_fno_lots_neg_v1", {"_empty": True})
    _LIVE_NSE_LOT_MEM["ts"] = now_ts
    _LIVE_NSE_LOT_MEM["data"] = {}
    return lot_map


def get_nse_lot_size(symbol: str, spot_price: float) -> int:
    live_lots = fetch_live_nse_fno_lot_map(use_cache=True)
    if symbol in live_lots and live_lots[symbol] > 0:
        return live_lots[symbol]
    if symbol in NSE_LOT_SIZES:
        return NSE_LOT_SIZES[symbol]
    # Standard SEBI F&O contract notional (~INR 6.5L) fallback rounded to multiple of 25
    approx = round((650000.0 / max(20.0, spot_price)) / 25.0) * 25
    return int(max(25, approx))


def _fmt_strike(val: float) -> float:
    r = round(val, 2)
    return int(r) if abs(r - round(r)) < 1e-6 else r


def compute_option_entry_plan(
    symbol: str,
    current_vwap: float,
    spot_close: float,
    pivots: Dict[str, float],
    mode: str,
    prev_range: Optional[float] = None,
    groww_chain: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    is_bullish = mode != "bearish"
    pivot_items = [
        ("S3", pivots["s3"]),
        ("S2", pivots["s2"]),
        ("S1", pivots["s1"]),
        ("PP", pivots["pp"]),
        ("R1", pivots["r1"]),
        ("R2", pivots["r2"]),
        ("R3", pivots["r3"]),
    ]

    nearest_p_name, nearest_p_val = min(pivot_items, key=lambda kv: abs(current_vwap - kv[1]))
    pivot_dist_pct = round(abs(current_vwap - nearest_p_val) / current_vwap * 100.0, 2) if current_vwap else 0.0
    vwap_pivot_near = pivot_dist_pct <= 0.75

    # Entry is at VWAP; when VWAP & Pivot are both near (<= 0.75%), they act together as Support (Bullish) or Resistance (Bearish)
    entry_spot = round(current_vwap if current_vwap > 0 else spot_close, 2)
    entry_zone_low = round(min(entry_spot, nearest_p_val), 2) if vwap_pivot_near else entry_spot
    entry_zone_high = round(max(entry_spot, nearest_p_val), 2) if vwap_pivot_near else entry_spot

    if is_bullish:
        support_role_label = (
            f"Dual Support: VWAP + {nearest_p_name}" if vwap_pivot_near else "VWAP Support"
        )
    else:
        support_role_label = (
            f"Dual Resistance: VWAP + {nearest_p_name}" if vwap_pivot_near else "VWAP Resistance"
        )

    step = get_nse_strike_step(symbol, spot_close if spot_close > 0 else entry_spot)
    atm_ref = spot_close if spot_close > 0 else entry_spot
    vwap_raw = round(entry_spot / step) * step
    chain_strikes = (groww_chain or {}).get("strikes") or []
    contracts_map = (groww_chain or {}).get("contracts") or {}

    if chain_strikes:
        if contracts_map:
            ce_cands = [
                s for s in chain_strikes
                if s > vwap_raw and f"{_fmt_strike(s)}|CE" in contracts_map
            ]
            pe_cands = [
                s for s in chain_strikes
                if s < vwap_raw and f"{_fmt_strike(s)}|PE" in contracts_map
            ]
            ce_all = [s for s in chain_strikes if f"{_fmt_strike(s)}|CE" in contracts_map]
            pe_all = [s for s in chain_strikes if f"{_fmt_strike(s)}|PE" in contracts_map]
            both_all = [s for s in chain_strikes if f"{_fmt_strike(s)}|CE" in contracts_map or f"{_fmt_strike(s)}|PE" in contracts_map]
            atm_pool = both_all or chain_strikes
            atm_strike = _fmt_strike(min(atm_pool, key=lambda s: abs(s - atm_ref)))
            next_ce_strike = _fmt_strike(ce_cands[0]) if ce_cands else (_fmt_strike(min(ce_all, key=lambda s: abs(s - (vwap_raw + step)))) if ce_all else _fmt_strike(vwap_raw + step))
            next_pe_strike = _fmt_strike(pe_cands[-1]) if pe_cands else (_fmt_strike(min(pe_all, key=lambda s: abs(s - (vwap_raw - step)))) if pe_all else _fmt_strike(vwap_raw - step))
        else:
            atm_strike = _fmt_strike(min(chain_strikes, key=lambda s: abs(s - atm_ref)))
            ce_cands = [s for s in chain_strikes if s > vwap_raw]
            pe_cands = [s for s in chain_strikes if s < vwap_raw]
            next_ce_strike = _fmt_strike(ce_cands[0]) if ce_cands else _fmt_strike(vwap_raw + step)
            next_pe_strike = _fmt_strike(pe_cands[-1]) if pe_cands else _fmt_strike(vwap_raw - step)
    else:
        atm_raw = round(atm_ref / step) * step
        atm_strike = _fmt_strike(atm_raw)
        next_ce_strike = _fmt_strike(vwap_raw + step)   # 1 strike OTM above VWAP for CE
        next_pe_strike = _fmt_strike(vwap_raw - step)   # 1 strike OTM below VWAP for PE

    # 1st Target = Next Fibonacci Pivot Point strictly beyond Entry (and beyond the Support/Resistance Pivot if both are near)
    rng_est = prev_range if (prev_range and prev_range > 0) else max(1.0, pivots["r3"] - pivots["pp"])
    bullish_floor = max(entry_spot, nearest_p_val) if vwap_pivot_near else entry_spot
    bearish_ceiling = min(entry_spot, nearest_p_val) if vwap_pivot_near else entry_spot

    if is_bullish:
        ordered_up = [
            ("S3", pivots["s3"]),
            ("S2", pivots["s2"]),
            ("S1", pivots["s1"]),
            ("PP", pivots["pp"]),
            ("R1", pivots["r1"]),
            ("R2", pivots["r2"]),
            ("R3", pivots["r3"]),
            ("R4", round(pivots["pp"] + 1.618 * rng_est, 2)),
        ]
        cand_targets = [
            {
                "label": name,
                "price": round(val, 2),
                "distancePct": round(((val - entry_spot) / entry_spot) * 100.0, 2),
            }
            for name, val in ordered_up
            if (not vwap_pivot_near or name != nearest_p_name) and val > bullish_floor * 1.002
        ]
    else:
        ordered_down = [
            ("R3", pivots["r3"]),
            ("R2", pivots["r2"]),
            ("R1", pivots["r1"]),
            ("PP", pivots["pp"]),
            ("S1", pivots["s1"]),
            ("S2", pivots["s2"]),
            ("S3", pivots["s3"]),
            ("S4", round(pivots["pp"] - 1.618 * rng_est, 2)),
        ]
        cand_targets = [
            {
                "label": name,
                "price": round(val, 2),
                "distancePct": round(((entry_spot - val) / entry_spot) * 100.0, 2),
            }
            for name, val in ordered_down
            if (not vwap_pivot_near or name != nearest_p_name) and val < bearish_ceiling * 0.998
        ]

    if not cand_targets:
        fallback_px = round(entry_spot * (1.012 if is_bullish else 0.988), 2)
        cand_targets = [{"label": "Fib Ext", "price": fallback_px, "distancePct": 1.2}]

    first_target = cand_targets[0]
    chain_lot = int((groww_chain or {}).get("lotSize") or 0)
    lot_size = chain_lot if chain_lot > 0 else get_nse_lot_size(symbol, atm_ref)

    return {
        "entrySpotValue": entry_spot,
        "vwapEntry": round(current_vwap, 2),
        "pivotEntryName": nearest_p_name,
        "pivotEntryPrice": round(nearest_p_val, 2),
        "pivotDistancePct": pivot_dist_pct,
        "vwapPivotNear": vwap_pivot_near,
        "supportRoleLabel": support_role_label,
        "entryZoneLow": entry_zone_low,
        "entryZoneHigh": entry_zone_high,
        "strikeStep": _fmt_strike(step),
        "lotSize": lot_size,
        "atmStrike": atm_strike,
        "nextAtmCeStrike": next_ce_strike,
        "nextAtmPeStrike": next_pe_strike,
        "itmCeStrike": next_pe_strike,
        "itmPeStrike": next_ce_strike,
        "recommendedContract": f"{next_ce_strike} CE" if is_bullish else f"{next_pe_strike} PE",
        "firstTarget": first_target,
        "targets": cand_targets[:3],
    }


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def compute_realized_hv(daily_bars: List[Dict[str, Any]]) -> float:
    closes = [b["close"] for b in daily_bars[-22:] if b.get("close", 0) > 0]
    if len(closes) < 5:
        return 0.28
    rets = [math.log(closes[i] / closes[i - 1]) for i in range(1, len(closes)) if closes[i - 1] > 0]
    if len(rets) < 3:
        return 0.28
    mean = sum(rets) / len(rets)
    var = sum((r - mean) ** 2 for r in rets) / max(1, len(rets) - 1)
    hv = math.sqrt(var) * math.sqrt(252.0)
    return round(min(0.85, max(0.18, hv)), 4)


def _last_tuesday_of_month(year: int, month: int) -> date:
    last_day = calendar.monthrange(year, month)[1]
    d = date(year, month, last_day)
    while d.weekday() != 1:  # 1 = Tuesday (NSE F&O expiry day since Sept 2025)
        d -= timedelta(days=1)
    return d


def resolve_active_nse_expiry(symbol: str, session_date_str: str) -> Dict[str, Any]:
    """
    Resolve active NSE option contract expiry from the trading session date.
    If the current contract expiry has already passed (or market closed on expiry day >= 15:30 IST),
    automatically roll over to the NEXT active expiry so option premiums and DTE match brokers.
    - NIFTY (^NSEI): Weekly Tuesday expiry.
    - Equity F&O & BANKNIFTY (^NSEBANK): Monthly last-Tuesday expiry.
    """
    try:
        sess_date = datetime.strptime(session_date_str[:10], "%Y-%m-%d").date()
    except Exception:
        sess_date = datetime.now(IST_TZ).date()

    now_ist = datetime.now(IST_TZ)
    is_today_post_close = (sess_date == now_ist.date()) and (
        now_ist.hour > 15 or (now_ist.hour == 15 and now_ist.minute >= 30)
    )

    is_weekly_index = symbol == "^NSEI"
    if is_weekly_index:
        days_until_tue = (1 - sess_date.weekday()) % 7
        cur_exp = sess_date + timedelta(days=days_until_tue)
        rolled = False
        if sess_date > cur_exp or (sess_date == cur_exp and is_today_post_close):
            active_exp = cur_exp + timedelta(days=7)
            rolled = True
        else:
            active_exp = cur_exp
    else:
        cur_month_exp = _last_tuesday_of_month(sess_date.year, sess_date.month)
        if sess_date > cur_month_exp or (sess_date == cur_month_exp and is_today_post_close):
            next_year = sess_date.year + (1 if sess_date.month == 12 else 0)
            next_month = 1 if sess_date.month == 12 else sess_date.month + 1
            active_exp = _last_tuesday_of_month(next_year, next_month)
            rolled = True
        else:
            active_exp = cur_month_exp
            rolled = False

    dte_days = max(0, (active_exp - sess_date).days)
    return {
        "expiryDate": active_exp.strftime("%Y-%m-%d"),
        "expiryLabel": active_exp.strftime("%d %b").upper(),
        "expiryMonth": active_exp.strftime("%b").upper(),
        "dteDays": dte_days,
        "rolledToNextExpiry": rolled,
        "cycle": "Weekly" if is_weekly_index else "Monthly",
    }


def bsm_option_price(spot: float, strike: float, opt_type: str, sigma: float, t_years: float = 7.0 / 365.0, r: float = 0.065) -> Tuple[float, float]:
    if spot <= 0 or strike <= 0 or sigma <= 0 or t_years <= 0:
        intrinsic = max(0.05, spot - strike) if opt_type == "CE" else max(0.05, strike - spot)
        return (round(intrinsic, 2), 0.5 if opt_type == "CE" else -0.5)
    sqrt_t = math.sqrt(t_years)
    d1 = (math.log(spot / strike) + (r + 0.5 * sigma * sigma) * t_years) / (sigma * sqrt_t)
    d2 = d1 - sigma * sqrt_t
    disc = math.exp(-r * t_years)
    if opt_type == "CE":
        px = spot * _norm_cdf(d1) - strike * disc * _norm_cdf(d2)
        delta = _norm_cdf(d1)
    else:
        px = strike * disc * _norm_cdf(-d2) - spot * _norm_cdf(-d1)
        delta = _norm_cdf(d1) - 1.0
    return (round(max(0.15, px), 2), round(delta, 2))


def solve_implied_vol(
    target_ltp: float,
    spot: float,
    strike: float,
    opt_type: str,
    t_years: float,
    fallback_sigma: float = 0.28,
) -> float:
    if target_ltp <= 0 or spot <= 0 or strike <= 0 or t_years <= 0:
        return fallback_sigma
    intrinsic = max(0.0, spot - strike) if opt_type == "CE" else max(0.0, strike - spot)
    if target_ltp <= intrinsic + 0.05:
        return fallback_sigma
    lo, hi = 0.08, 1.50
    for _ in range(24):
        mid = 0.5 * (lo + hi)
        px, _ = bsm_option_price(spot, strike, opt_type, mid, t_years)
        if px < target_ltp:
            lo = mid
        else:
            hi = mid
    return round(0.5 * (lo + hi), 4)


NSE_1H_SLOTS = ("09:15", "10:15", "11:15", "12:15", "13:15", "14:15", "15:15")


def _resolve_signal_and_wait_slots(signal_slot: Optional[str]) -> Tuple[str, str, Optional[str]]:
    """
    Given completed F&O Scanner candle slot (e.g. '09:15', '10:15'), return:
    (normalized_signal_slot, min_entry_hhmm, next_wait_slot_label_or_None).
    - '09:15' -> wait for >= '10:15' ('10:15')
    - '10:15' -> wait for >= '11:15' ('11:15')
    - '15:15' -> no future intraday bar in same session ('15:31', None)
    """
    s = str(signal_slot or "09:15").strip()
    if s not in NSE_1H_SLOTS:
        s = "09:15"
    idx = NSE_1H_SLOTS.index(s)
    if idx + 1 < len(NSE_1H_SLOTS):
        nxt = NSE_1H_SLOTS[idx + 1]
        return (s, nxt, nxt)
    return (s, "15:31", None)


def build_option_contract_chart(
    contract_key: str,
    strike: float,
    opt_type: str,
    strike_label: str,
    spot_bars: List[Dict[str, Any]],
    entry_spot: float,
    target1_spot: float,
    spot_sl_level: float,
    hv: float,
    lot_size: int = 1,
    prev_daily: Optional[Dict[str, Any]] = None,
    symbol: str = "",
    expiry_info: Optional[Dict[str, Any]] = None,
    groww_chain: Optional[Dict[str, Any]] = None,
    use_cache: bool = True,
    live_poll: bool = False,
    current_spot: Optional[float] = None,
    signal_slot: str = "09:15",
    fetch_5m: bool = True,
) -> Dict[str, Any]:
    sess_str = spot_bars[-1]["date"] if spot_bars else datetime.now(IST_TZ).strftime("%Y-%m-%d")
    if expiry_info is None:
        expiry_info = resolve_active_nse_expiry(symbol, sess_str)
    base_dte = max(0.35, float(expiry_info.get("dteDays", 7)))

    live_contract = (groww_chain or {}).get("contracts", {}).get(
        f"{_fmt_strike(strike)}|{opt_type}"
    )
    spot_ref = float(current_spot) if current_spot and current_spot > 0 else float(spot_bars[-1]["close"])
    sigma_used = hv
    if live_contract and float(live_contract.get("ltp") or 0) > 0:
        sigma_used = solve_implied_vol(
            float(live_contract["ltp"]),
            spot_ref,
            float(strike),
            opt_type,
            base_dte / 365.0,
            fallback_sigma=hv,
        )

    raw_opt_bars: List[Dict[str, Any]] = []
    real_prev_opt_daily: Optional[Dict[str, float]] = None
    prev_session_opt_vwap: Optional[float] = None
    price_source = "BSM Model"

    if live_contract and live_contract.get("contractId"):
        g_opt_bars = fetch_groww_option_hourly(
            live_contract["contractId"],
            use_cache=use_cache,
            ttl_seconds=16 if live_poll else 22,
        )
        if g_opt_bars:
            sess_opt_bars = [dict(b) for b in g_opt_bars if b["date"] == sess_str]
            prev_opt_bars = [b for b in g_opt_bars if b["date"] < sess_str]
            if prev_opt_bars:
                prev_opt_date = prev_opt_bars[-1]["date"]
                prev_day_bars = [b for b in prev_opt_bars if b["date"] == prev_opt_date]
                if prev_day_bars:
                    real_prev_opt_daily = {
                        "high": max(float(b["high"]) for b in prev_day_bars),
                        "low": min(float(b["low"]) for b in prev_day_bars),
                        "close": float(prev_day_bars[-1]["close"]),
                    }
                    prev_day_vwap_bars = compute_vwap_with_angle(prev_day_bars, norm_pct=2.0)
                    if prev_day_vwap_bars:
                        prev_session_opt_vwap = float(prev_day_vwap_bars[-1]["vwap"])
            if sess_opt_bars:
                live_ltp = float(live_contract.get("ltp") or 0.0)
                if live_ltp > 0:
                    sess_opt_bars[-1]["close"] = round(live_ltp, 2)
                    sess_opt_bars[-1]["high"] = round(max(float(sess_opt_bars[-1]["high"]), live_ltp), 2)
                    sess_opt_bars[-1]["low"] = round(min(float(sess_opt_bars[-1]["low"]), live_ltp), 2)
                raw_opt_bars = sess_opt_bars
                price_source = "NSE Live"

    if not raw_opt_bars:
        for idx, sb in enumerate(spot_bars):
            # Intraday time-decay progression from 09:15 to 15:15 relative to active NSE expiry DTE
            t_bar = max(0.08 / 365.0, (base_dte - idx * 0.08) / 365.0)
            o_px, _ = bsm_option_price(sb["open"], strike, opt_type, sigma_used, t_bar)
            c_px, _ = bsm_option_price(sb["close"], strike, opt_type, sigma_used, t_bar)
            if opt_type == "CE":
                h_px, _ = bsm_option_price(sb["high"], strike, opt_type, sigma_used, t_bar)
                l_px, _ = bsm_option_price(sb["low"], strike, opt_type, sigma_used, t_bar)
            else:
                h_px, _ = bsm_option_price(sb["low"], strike, opt_type, sigma_used, t_bar)
                l_px, _ = bsm_option_price(sb["high"], strike, opt_type, sigma_used, t_bar)

            hi = round(max(o_px, c_px, h_px, l_px), 2)
            lo = round(min(o_px, c_px, h_px, l_px), 2)
            raw_opt_bars.append(
                {
                    "ts": sb["ts"],
                    "date": sb["date"],
                    "hhmm": sb["hhmm"],
                    "time": sb["time"],
                    "open": o_px,
                    "high": hi,
                    "low": lo,
                    "close": c_px,
                    "volume": sb.get("volume", 0),
                }
            )
        if live_contract and float(live_contract.get("ltp") or 0) > 0 and raw_opt_bars:
            live_ltp = round(float(live_contract["ltp"]), 2)
            raw_opt_bars[-1]["close"] = live_ltp
            raw_opt_bars[-1]["high"] = round(max(raw_opt_bars[-1]["high"], live_ltp), 2)
            raw_opt_bars[-1]["low"] = round(min(raw_opt_bars[-1]["low"], live_ltp), 2)
            price_source = "NSE Live LTP"

    sig_slot_norm, min_entry_hhmm, next_wait_slot = _resolve_signal_and_wait_slots(signal_slot)
    opt_vwap_bars = compute_vwap_with_angle(raw_opt_bars, norm_pct=2.0)
    angle_0915_vs_prev: Optional[float] = None
    if (
        prev_session_opt_vwap
        and prev_session_opt_vwap > 0
        and opt_vwap_bars
        and opt_vwap_bars[0].get("hhmm") == "09:15"
    ):
        pct_jump_0915 = ((float(opt_vwap_bars[0]["vwap"]) - prev_session_opt_vwap) / prev_session_opt_vwap) * 100.0
        angle_0915_vs_prev = round(math.degrees(math.atan(pct_jump_0915 / 2.0)), 1)
        opt_vwap_bars[0]["vwapAngleDeg"] = angle_0915_vs_prev
    first_bar = opt_vwap_bars[0]
    candle_1015 = next((b for b in opt_vwap_bars if b["hhmm"] == "10:15"), None)
    next_wait_bar = next((b for b in opt_vwap_bars if b["hhmm"] >= min_entry_hhmm), None)
    ref_bar = next_wait_bar or candle_1015 or opt_vwap_bars[-1]
    last_bar = opt_vwap_bars[-1]

    _, delta_now = bsm_option_price(spot_ref, strike, opt_type, sigma_used, base_dte / 365.0)
    spot_sl_prem, _ = bsm_option_price(spot_sl_level, strike, opt_type, sigma_used, max(0.15, base_dte - 0.15) / 365.0)

    # Option Chart VWAP Entry (evaluated from post-signal candle onwards; Bearish Futures overrides with 1H breakout)
    vwap_entry_prem = round(ref_bar["vwap"], 2)

    # Compute Option Chart Fibonacci Pivots:
    # Prefer Previous Day's real exchange option range when strike traded in-range yesterday;
    # fall back to 09:15 1H Opening Range when a gap/trend move brought a fresh strike into ATM range.
    piv_0915 = compute_fibonacci_pivots(first_bar["high"], first_bar["low"], first_bar["close"])
    rng_0915 = max(0.5, first_bar["high"] - first_bar["low"])
    opt_pivots = piv_0915
    piv_rng = rng_0915
    pivots_basis = "09:15 1H Range"

    if real_prev_opt_daily is not None:
        p_h = real_prev_opt_daily["high"]
        p_l = real_prev_opt_daily["low"]
        p_c = real_prev_opt_daily["close"]
        piv_prev = compute_fibonacci_pivots(p_h, p_l, p_c)
        if piv_prev["s2"] > 0.25 and piv_prev["r3"] > vwap_entry_prem * 1.15 and piv_prev["s2"] <= vwap_entry_prem <= piv_prev["r2"]:
            opt_pivots = piv_prev
            piv_rng = max(0.5, p_h - p_l)
            pivots_basis = "Previous Day"
    elif prev_daily is not None:
        prev_t = (base_dte + 1.0) / 365.0
        if opt_type == "CE":
            p_h, _ = bsm_option_price(prev_daily["high"], strike, "CE", sigma_used, prev_t)
            p_l, _ = bsm_option_price(prev_daily["low"], strike, "CE", sigma_used, prev_t)
            p_c, _ = bsm_option_price(prev_daily["close"], strike, "CE", sigma_used, prev_t)
        else:
            p_h, _ = bsm_option_price(prev_daily["low"], strike, "PE", sigma_used, prev_t)
            p_l, _ = bsm_option_price(prev_daily["high"], strike, "PE", sigma_used, prev_t)
            p_c, _ = bsm_option_price(prev_daily["close"], strike, "PE", sigma_used, prev_t)
        piv_prev = compute_fibonacci_pivots(p_h, p_l, p_c)
        if piv_prev["s2"] > 0.25 and piv_prev["r3"] > vwap_entry_prem * 1.15 and piv_prev["s2"] <= vwap_entry_prem <= piv_prev["r2"]:
            opt_pivots = piv_prev
            piv_rng = max(0.5, p_h - p_l)
            pivots_basis = "Previous Day"

    # Build ordered Fibonacci ladder including R4/R5 extensions so 3 targets are always available
    fib_ladder: List[Tuple[str, float]] = [
        ("S3", opt_pivots["s3"]),
        ("S2", opt_pivots["s2"]),
        ("S1", opt_pivots["s1"]),
        ("PP", opt_pivots["pp"]),
        ("R1", opt_pivots["r1"]),
        ("R2", opt_pivots["r2"]),
        ("R3", opt_pivots["r3"]),
        ("R4", round(opt_pivots["pp"] + 1.618 * piv_rng, 2)),
        ("R5", round(opt_pivots["pp"] + 2.618 * piv_rng, 2)),
    ]
    fib_ladder = [(lbl, round(px, 2)) for lbl, px in fib_ladder if px >= 0.2]

    # Fib Pivot line AT or BELOW Option VWAP acts as alternative entry / support
    below_levels = [(lbl, px) for lbl, px in fib_ladder if px <= vwap_entry_prem * 1.005]
    if below_levels:
        sup_lbl, sup_px = max(below_levels, key=lambda kv: kv[1])
    else:
        sup_lbl, sup_px = ("09:15 Low", round(first_bar["low"], 2))

    support_pivot = {
        "label": sup_lbl,
        "price": round(sup_px, 2),
        "distancePct": round(((vwap_entry_prem - sup_px) / max(0.1, vwap_entry_prem)) * 100.0, 2),
    }
    entry_zone_low = round(min(vwap_entry_prem, sup_px), 2)
    entry_zone_high = round(max(vwap_entry_prem, sup_px), 2)

    # Next 3 Option Fibonacci Pivot levels strictly ABOVE Option VWAP Entry
    above_levels = [(lbl, px) for lbl, px in fib_ladder if px > vwap_entry_prem * 1.02]
    while len(above_levels) < 3:
        last_px = above_levels[-1][1] if above_levels else vwap_entry_prem
        ext_idx = len(above_levels) + 1
        above_levels.append((f"Ext+{ext_idx}", round(last_px + max(1.0, 0.382 * piv_rng), 2)))

    # Check post-entry option chart high (from 10:15 candle onwards) to mark triggered targets & active TSL
    ref_idx = next((i for i, b in enumerate(opt_vwap_bars) if b["ts"] == ref_bar["ts"]), 0)
    post_entry_bars = opt_vwap_bars[ref_idx:]
    max_post_high = max((b["high"] for b in post_entry_bars), default=last_bar["high"])

    three_raw = above_levels[:3]
    opt_targets: List[Dict[str, Any]] = []
    # Trailing Stop Loss (TSL) ladder:
    # - T1 hit -> trail SL up to Option VWAP / Support Fib below T1
    # - T2 hit -> trail SL up to T1 (the Fib line directly below T2)
    # - T3 hit -> trail SL up to T2 (the Fib line directly below T3)
    tsl_refs: List[Tuple[str, float]] = [
        (f"VWAP / {sup_lbl}", vwap_entry_prem),
        (three_raw[0][0], three_raw[0][1]),
        (three_raw[1][0], three_raw[1][1]),
    ]

    for idx, (t_lbl, t_px) in enumerate(three_raw):
        tsl_lbl, tsl_px = tsl_refs[idx]
        hit = max_post_high >= t_px
        opt_targets.append(
            {
                "step": idx + 1,
                "label": t_lbl,
                "price": round(t_px, 2),
                "distancePct": round(((t_px - vwap_entry_prem) / max(0.1, vwap_entry_prem)) * 100.0, 2),
                "profitPerLot": round(max(0.0, t_px - vwap_entry_prem) * lot_size, 2),
                "tslLabel": tsl_lbl,
                "tslPrice": round(tsl_px, 2),
                "hit": hit,
            }
        )

    if opt_targets[2]["hit"]:
        active_tsl = {
            "price": opt_targets[2]["tslPrice"],
            "label": f"{opt_targets[2]['tslLabel']} (Locked T2)",
            "stage": 3,
            "reason": f"T3 ({opt_targets[2]['label']} ₹{opt_targets[2]['price']}) hit — Trail SL to {opt_targets[2]['tslLabel']} (₹{opt_targets[2]['tslPrice']})",
        }
    elif opt_targets[1]["hit"]:
        active_tsl = {
            "price": opt_targets[1]["tslPrice"],
            "label": f"{opt_targets[1]['tslLabel']} (Locked T1)",
            "stage": 2,
            "reason": f"T2 ({opt_targets[1]['label']} ₹{opt_targets[1]['price']}) hit — Trail SL to {opt_targets[1]['tslLabel']} (₹{opt_targets[1]['tslPrice']})",
        }
    elif opt_targets[0]["hit"]:
        active_tsl = {
            "price": opt_targets[0]["tslPrice"],
            "label": "Option VWAP (Breakeven)",
            "stage": 1,
            "reason": f"T1 ({opt_targets[0]['label']} ₹{opt_targets[0]['price']}) hit — Trail SL to Entry VWAP (₹{opt_targets[0]['tslPrice']})",
        }
    else:
        active_tsl = {
            "price": round(first_bar["low"], 2),
            "label": "09:15 Low (Initial SL)",
            "stage": 0,
            "reason": f"Initial Stop Loss at 09:15 1st Candle Low (₹{first_bar['low']:.2f}); trails to VWAP once T1 hits",
        }

    entry_prem = vwap_entry_prem
    target1_prem = opt_targets[0]["price"]

    # Check Option VWAP OR Option Fib Support Pivot strictly in candles AFTER signal_slot (>= min_entry_hhmm)
    opt_5m_hit_records: List[Tuple[str, str]] = []
    opt_5m_max_angle: float = 0.0
    opt_5m_45_count: int = 0
    if fetch_5m and live_contract and live_contract.get("contractId") and next_wait_slot is not None:
        g_opt_5m = fetch_groww_option_5m(
            live_contract["contractId"],
            use_cache=use_cache,
            ttl_seconds=14 if live_poll else 22,
        )
        if g_opt_5m:
            sess_opt_5m = [
                dict(b)
                for b in g_opt_5m
                if b["date"] == sess_str and "09:15" <= b["hhmm"] <= "15:30"
            ]
            if sess_opt_5m:
                opt_5m_vwap = compute_vwap_with_angle(sess_opt_5m, norm_pct=2.0)
                opt_5m_angles = [float(b5.get("vwapAngleDeg") or 0.0) for b5 in opt_5m_vwap]
                opt_5m_max_angle = round(max(opt_5m_angles, default=0.0), 1)
                opt_5m_45_count = sum(1 for ang5 in opt_5m_angles if ang5 >= 45.0)
                sup_px_val = float(support_pivot["price"])
                for b5 in opt_5m_vwap:
                    if b5["hhmm"] < min_entry_hhmm:
                        continue
                    h_vwap = _touches_level(b5, b5["vwap"], 0.8)
                    h_piv = sup_px_val > 0 and _touches_level(b5, sup_px_val, 0.8)
                    if h_vwap and h_piv:
                        opt_5m_hit_records.append((b5["hhmm"], f"Option VWAP & Fib {sup_lbl}"))
                    elif h_vwap:
                        opt_5m_hit_records.append((b5["hhmm"], "Option VWAP"))
                    elif h_piv:
                        opt_5m_hit_records.append((b5["hhmm"], f"Option Fib {sup_lbl}"))

    if not opt_5m_hit_records and next_wait_slot is not None:
        sup_px_val = float(support_pivot["price"])
        for b1h in opt_vwap_bars:
            if b1h["hhmm"] < min_entry_hhmm:
                continue
            h_vwap = _touches_level(b1h, b1h["vwap"], 1.5)
            h_piv = sup_px_val > 0 and _touches_level(b1h, sup_px_val, 1.5)
            if h_vwap and h_piv:
                opt_5m_hit_records.append((b1h["hhmm"], f"Option VWAP & Fib {sup_lbl}"))
            elif h_vwap:
                opt_5m_hit_records.append((b1h["hhmm"], "Option VWAP"))
            elif h_piv:
                opt_5m_hit_records.append((b1h["hhmm"], f"Option Fib {sup_lbl}"))

    vwap_hit_times = [rec[0] for rec in opt_5m_hit_records]
    vwap_hit_at = opt_5m_hit_records[0][0] if opt_5m_hit_records else None
    vwap_last_hit_at = opt_5m_hit_records[-1][0] if opt_5m_hit_records else None
    opt_trigger_source = opt_5m_hit_records[0][1] if opt_5m_hit_records else None

    next_slot_bar = next((b for b in opt_vwap_bars if b["hhmm"] == (next_wait_slot or "")), None)
    sup_px_val = float(support_pivot["price"])
    touched_1015 = (
        bool(
            _touches_level(candle_1015, candle_1015["vwap"], 1.5)
            or (sup_px_val > 0 and _touches_level(candle_1015, sup_px_val, 1.5))
        )
        if (candle_1015 and min_entry_hhmm <= "10:15")
        else False
    )
    touched_current = (
        bool(vwap_hit_at)
        or (
            bool(next_slot_bar)
            and (
                _touches_level(last_bar, last_bar["vwap"], 1.5)
                or (sup_px_val > 0 and _touches_level(last_bar, sup_px_val, 1.5))
            )
            and last_bar["hhmm"] >= min_entry_hhmm
        )
    )
    post_opt_bars = [b for b in opt_vwap_bars if b["hhmm"] >= min_entry_hhmm]
    cur_1h_angle = float(last_bar.get("vwapAngleDeg") or 0.0)
    ref_1h_angle = float(ref_bar.get("vwapAngleDeg") or 0.0)
    best_post_1h_angle = round(
        max((float(b.get("vwapAngleDeg") or 0.0) for b in (post_opt_bars or [last_bar])), default=cur_1h_angle),
        1,
    )
    vwap_holding_uptrend = bool(
        float(last_bar["vwap"]) >= float(first_bar["vwap"]) * 0.998
        and ref_1h_angle >= 0.0
        and cur_1h_angle >= -5.0
    )
    early_impulse_45 = bool(
        angle_0915_vs_prev is not None
        and angle_0915_vs_prev >= 45.0
        and (opt_5m_45_count >= 2 or cur_1h_angle >= 0.0)
    )
    impulse_and_hold_passed = bool(
        vwap_holding_uptrend
        and (
            early_impulse_45
            or (
                opt_5m_45_count >= 3
                and opt_5m_max_angle >= 45.0
                and (angle_0915_vs_prev is None or angle_0915_vs_prev >= 0.0)
            )
        )
    )
    opt_angle_45_passed = bool(
        cur_1h_angle >= 45.0
        or ref_1h_angle >= 45.0
        or best_post_1h_angle >= 45.0
        or impulse_and_hold_passed
    )
    best_post_angle = round(
        max(
            best_post_1h_angle,
            angle_0915_vs_prev if (impulse_and_hold_passed and angle_0915_vs_prev is not None) else -999.0,
            opt_5m_max_angle if impulse_and_hold_passed else -999.0,
        ),
        1,
    )
    dist_from_vwap_pct = round(
        ((float(last_bar["close"]) - float(last_bar["vwap"])) / max(0.1, float(last_bar["vwap"]))) * 100.0,
        2,
    )
    on_vwap_now = bool(
        next_wait_slot is not None
        and last_bar["hhmm"] >= min_entry_hhmm
        and (
            _touches_level(last_bar, float(last_bar["vwap"]), 1.5)
            or abs(dist_from_vwap_pct) <= 1.5
            or (sup_px_val > 0 and _touches_level(last_bar, sup_px_val, 1.5))
        )
    )
    sl_intact = bool(float(last_bar["close"]) > float(first_bar["low"]))
    option_buy_ready = bool(opt_angle_45_passed and (touched_current or on_vwap_now) and sl_intact)

    contract_name = f"{strike} {opt_type}"

    capital_per_lot = round(entry_prem * lot_size, 2)
    sl_risk_per_unit = max(0.0, entry_prem - first_bar["low"])
    sl_value_per_lot = round(sl_risk_per_unit * lot_size, 2)
    target_profit_per_lot = round(max(0.0, target1_prem - entry_prem) * lot_size, 2)

    return {
        "key": contract_key,
        "contract": contract_name,
        "contractId": live_contract.get("contractId") if live_contract else None,
        "optionsAvailable": bool(live_contract is not None),
        "strike": strike,
        "optionType": opt_type,
        "strikeLabel": strike_label,
        "lotSize": lot_size,
        "expiryDate": expiry_info["expiryDate"],
        "expiryLabel": expiry_info["expiryLabel"],
        "expiryMonth": expiry_info["expiryMonth"],
        "dteDays": expiry_info["dteDays"],
        "rolledToNextExpiry": expiry_info["rolledToNextExpiry"],
        "impliedVolPct": round(sigma_used * 100.0, 1),
        "priceSource": price_source,
        "deltaApprox": delta_now,
        "firstCandleLow": first_bar["low"],
        "firstCandleHigh": first_bar["high"],
        "entryPremium": entry_prem,
        "vwapEntry": vwap_entry_prem,
        "currentPremium": last_bar["close"],
        "currentVwap": last_bar["vwap"],
        "target1Premium": target1_prem,
        "spotSlPremium": spot_sl_prem,
        "capitalPerLot": capital_per_lot,
        "stopLossValuePerLot": sl_value_per_lot,
        "targetProfitPerLot": target_profit_per_lot,
        "pivots": opt_pivots,
        "pivotsBasis": pivots_basis,
        "supportPivot": support_pivot,
        "entryZoneLow": entry_zone_low,
        "entryZoneHigh": entry_zone_high,
        "targets": opt_targets,
        "activeTsl": active_tsl,
        "signalSlot": sig_slot_norm,
        "nextWaitSlot": next_wait_slot,
        "touched1015Vwap": touched_1015,
        "touchedCurrentVwap": touched_current,
        "vwapHitAt": vwap_hit_at,
        "vwapLastHitAt": vwap_last_hit_at,
        "vwapHitTimes": vwap_hit_times[:8],
        "triggerSource": opt_trigger_source,
        "angle1015Deg": ref_bar["vwapAngleDeg"],
        "angleCurrentDeg": last_bar["vwapAngleDeg"],
        "bestPostAngleDeg": best_post_angle,
        "vwapAngle45Passed": opt_angle_45_passed,
        "distanceFromVwapPct": dist_from_vwap_pct,
        "onVwapNow": on_vwap_now,
        "priceAboveVwap": bool(float(last_bar["close"]) >= float(last_bar["vwap"])),
        "slIntact": sl_intact,
        "optionBuyReady": option_buy_ready,
        "bars": opt_vwap_bars,
    }


def _aggregate_5m_to_15m_bars(bars_5m: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    buckets: Dict[str, List[Dict[str, Any]]] = {}
    for b in sorted(bars_5m, key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0))):
        hhmm = str(b.get("hhmm", ""))
        if not ("09:15" <= hhmm <= "15:29"):
            continue
        try:
            hh, mm = int(hhmm[:2]), int(hhmm[3:5])
        except Exception:
            continue
        total_min = hh * 60 + mm
        slot_min = 9 * 60 + 15 + ((total_min - (9 * 60 + 15)) // 15) * 15
        slot_hhmm = f"{slot_min // 60:02d}:{slot_min % 60:02d}"
        if slot_hhmm > "15:15":
            slot_hhmm = "15:15"
        buckets.setdefault(slot_hhmm, []).append(b)
    out: List[Dict[str, Any]] = []
    for slot_hhmm in sorted(buckets.keys()):
        grp = buckets[slot_hhmm]
        d_str = str(grp[0].get("date", ""))
        out.append(
            {
                "ts": int(grp[0].get("ts") or 0),
                "date": d_str,
                "hhmm": slot_hhmm,
                "time": f"{d_str} {slot_hhmm}".strip(),
                "open": round(float(grp[0]["open"]), 2),
                "high": round(max(float(x["high"]) for x in grp), 2),
                "low": round(min(float(x["low"]) for x in grp), 2),
                "close": round(float(grp[-1]["close"]), 2),
                "volume": sum(int(x.get("volume") or 0) for x in grp),
            }
        )
    return out


def _detect_bearish_15m_cross(
    sym: str,
    sess_date: str,
    bars_1h: List[Dict[str, Any]],
    fallback_low: Optional[float] = None,
    fallback_high: Optional[float] = None,
    use_cache: bool = True,
    live_poll: bool = False,
    pe_atm: Optional[Dict[str, Any]] = None,
    hv: float = 0.28,
) -> Dict[str, Any]:
    """
    Bearish Futures entry rule:
    1) Wait for the 1st 15-minute candle (09:15-09:30 IST) to complete on Spot AND ATM PE Option.
    2) Check post-09:30 5-minute / 15-minute bars (hhmm >= '09:30') for:
       - Spot crossing below Spot 1st 15m Low (< first_15m_low)
       - ATM PE Option crossing above Option 1st 15m High (> opt_first_15m_high)
    3) Both conditions must be met before qualifying for Entry & Exit.
    SL is the Spot 1st 15m candle High.
    """
    ttl = 14 if live_poll else 20
    spot_15m_raw = fetch_groww_cash_15m(sym, use_cache=use_cache, ttl_seconds=ttl)
    if not spot_15m_raw:
        spot_15m_raw = fetch_yahoo_bars(sym, "15m", "5d", use_cache=use_cache, ttl_seconds=ttl)

    spot_5m_raw = fetch_groww_cash_5m(sym, use_cache=use_cache, ttl_seconds=ttl)
    if not spot_5m_raw:
        spot_5m_raw = fetch_yahoo_bars(sym, "5m", "5d", use_cache=use_cache, ttl_seconds=ttl)

    sess_15m = sorted(
        [
            dict(b)
            for b in (spot_15m_raw or [])
            if b.get("date") == sess_date and "09:15" <= str(b.get("hhmm", "")) <= "15:15"
        ],
        key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
    )
    sess_5m = sorted(
        [
            dict(b)
            for b in (spot_5m_raw or [])
            if b.get("date") == sess_date and "09:15" <= str(b.get("hhmm", "")) <= "15:30"
        ],
        key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
    )
    if not sess_15m and sess_5m:
        sess_15m = _aggregate_5m_to_15m_bars(sess_5m)

    first_15m_bar = next((b for b in sess_15m if b.get("hhmm") == "09:15"), None)
    if first_15m_bar is None:
        m5_open_bars = [b for b in sess_5m if "09:15" <= str(b.get("hhmm", "")) <= "09:25"]
        if m5_open_bars:
            first_15m_bar = {
                "ts": int(m5_open_bars[0].get("ts") or 0),
                "date": sess_date,
                "hhmm": "09:15",
                "time": f"{sess_date} 09:15",
                "open": round(float(m5_open_bars[0]["open"]), 2),
                "high": round(max(float(b["high"]) for b in m5_open_bars), 2),
                "low": round(min(float(b["low"]) for b in m5_open_bars), 2),
                "close": round(float(m5_open_bars[-1]["close"]), 2),
                "volume": sum(int(b.get("volume") or 0) for b in m5_open_bars),
            }

    first_15m_low: Optional[float] = (
        round(float(first_15m_bar["low"]), 2)
        if first_15m_bar is not None
        else (
            round(float(bars_1h[0]["low"]), 2)
            if bars_1h
            else (round(float(fallback_low), 2) if fallback_low is not None else None)
        )
    )
    first_15m_high: Optional[float] = (
        round(float(first_15m_bar["high"]), 2)
        if first_15m_bar is not None
        else (
            round(float(bars_1h[0]["high"]), 2)
            if bars_1h
            else (round(float(fallback_high), 2) if fallback_high is not None else None)
        )
    )

    first_15m_low_broken = False
    first_15m_low_broken_at: Optional[str] = None
    post_cross_spot_bars: List[Dict[str, Any]] = []

    post_5m = [b for b in sess_5m if str(b.get("hhmm", "")) >= "09:30"]
    post_15m = [b for b in sess_15m if str(b.get("hhmm", "")) >= "09:30"]
    if first_15m_low is not None and first_15m_bar is not None:
        if post_5m:
            hit_idx = next(
                (idx for idx, b in enumerate(post_5m) if float(b["low"]) < first_15m_low),
                None,
            )
            if hit_idx is not None:
                first_15m_low_broken = True
                first_15m_low_broken_at = str(post_5m[hit_idx]["hhmm"])
                post_cross_spot_bars = post_5m[hit_idx + 1 :]
        elif post_15m:
            hit_idx = next(
                (idx for idx, b in enumerate(post_15m) if float(b["low"]) < first_15m_low),
                None,
            )
            if hit_idx is not None:
                first_15m_low_broken = True
                first_15m_low_broken_at = str(post_15m[hit_idx]["hhmm"])
                post_cross_spot_bars = post_15m[hit_idx + 1 :]

    # Option (ATM PE) 1st 15-min High Break Verification
    opt_cid = pe_atm.get("contractId") if isinstance(pe_atm, dict) else None
    opt_live_ltp = float(pe_atm.get("currentPremium") or 0.0) if isinstance(pe_atm, dict) else 0.0
    sess_opt_15m: List[Dict[str, Any]] = []
    sess_opt_5m: List[Dict[str, Any]] = []
    if opt_cid:
        raw_opt_15m = fetch_groww_option_15m(opt_cid, use_cache=use_cache, ttl_seconds=ttl)
        raw_opt_5m = fetch_groww_option_5m(opt_cid, use_cache=use_cache, ttl_seconds=ttl)
        sess_opt_15m = sorted(
            [
                dict(b)
                for b in (raw_opt_15m or [])
                if b.get("date") == sess_date and "09:15" <= str(b.get("hhmm", "")) <= "15:15"
            ],
            key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
        )
        sess_opt_5m = sorted(
            [
                dict(b)
                for b in (raw_opt_5m or [])
                if b.get("date") == sess_date and "09:15" <= str(b.get("hhmm", "")) <= "15:30"
            ],
            key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
        )
        if not sess_opt_15m and sess_opt_5m:
            sess_opt_15m = _aggregate_5m_to_15m_bars(sess_opt_5m)

    opt_first_15m_bar = next((b for b in sess_opt_15m if b.get("hhmm") == "09:15"), None)
    if opt_first_15m_bar is None and sess_opt_5m:
        m5_opt_open = [b for b in sess_opt_5m if "09:15" <= str(b.get("hhmm", "")) <= "09:25"]
        if m5_opt_open:
            opt_first_15m_bar = {
                "ts": int(m5_opt_open[0].get("ts") or 0),
                "date": sess_date,
                "hhmm": "09:15",
                "time": f"{sess_date} 09:15",
                "open": round(float(m5_opt_open[0]["open"]), 2),
                "high": round(max(float(b["high"]) for b in m5_opt_open), 2),
                "low": round(min(float(b["low"]) for b in m5_opt_open), 2),
                "close": round(float(m5_opt_open[-1]["close"]), 2),
                "volume": sum(int(b.get("volume") or 0) for b in m5_opt_open),
            }

    # BSM fallback ONLY if Groww 15m/5m option bars are unavailable for this contract
    if opt_first_15m_bar is None and isinstance(pe_atm, dict) and sess_15m:
        strike_val = float(pe_atm.get("strike") or 0.0)
        if strike_val > 0:
            dte_days = max(0.35, float(pe_atm.get("dteDays") or 7.0))
            iv_pct = pe_atm.get("impliedVolPct")
            sigma_val = max(0.08, float(iv_pct) / 100.0) if iv_pct else hv
            total_bars_15 = max(1, len(sess_15m))
            bsm_15m: List[Dict[str, Any]] = []
            for idx15, sb15 in enumerate(sess_15m):
                t_b = max(0.08 / 365.0, (dte_days - (idx15 / total_bars_15) * 0.5) / 365.0)
                o_p, _ = bsm_option_price(float(sb15["open"]), strike_val, "PE", sigma_val, t_b)
                c_p, _ = bsm_option_price(float(sb15["close"]), strike_val, "PE", sigma_val, t_b)
                h_p, _ = bsm_option_price(float(sb15["low"]), strike_val, "PE", sigma_val, t_b)
                l_p, _ = bsm_option_price(float(sb15["high"]), strike_val, "PE", sigma_val, t_b)
                bsm_15m.append(
                    {
                        "ts": int(sb15.get("ts") or 0),
                        "date": sess_date,
                        "hhmm": str(sb15.get("hhmm", "")),
                        "time": str(sb15.get("time", "")),
                        "open": round(o_p, 2),
                        "high": round(max(o_p, c_p, h_p, l_p), 2),
                        "low": round(min(o_p, c_p, h_p, l_p), 2),
                        "close": round(c_p, 2),
                        "volume": int(sb15.get("volume") or 0),
                    }
                )
            sess_opt_15m = bsm_15m
            opt_first_15m_bar = next((b for b in sess_opt_15m if b.get("hhmm") == "09:15"), sess_opt_15m[0] if sess_opt_15m else None)

    opt_first_15m_high: Optional[float] = (
        round(float(opt_first_15m_bar["high"]), 2) if opt_first_15m_bar is not None else None
    )
    opt_first_15m_low: Optional[float] = (
        round(float(opt_first_15m_bar["low"]), 2) if opt_first_15m_bar is not None else None
    )
    opt_first_15m_high_broken = False
    opt_first_15m_high_broken_at: Optional[str] = None

    if opt_first_15m_high is not None and opt_first_15m_bar is not None:
        post_opt_5m = [b for b in sess_opt_5m if str(b.get("hhmm", "")) >= "09:30"]
        post_opt_15m = [b for b in sess_opt_15m if str(b.get("hhmm", "")) >= "09:30"]
        if post_opt_5m:
            opt_hit = next(
                (b for b in post_opt_5m if float(b["high"]) > opt_first_15m_high),
                None,
            )
            if opt_hit is not None:
                opt_first_15m_high_broken = True
                opt_first_15m_high_broken_at = str(opt_hit["hhmm"])
        elif post_opt_15m:
            opt_hit = next(
                (b for b in post_opt_15m if float(b["high"]) > opt_first_15m_high),
                None,
            )
            if opt_hit is not None:
                opt_first_15m_high_broken = True
                opt_first_15m_high_broken_at = str(opt_hit["hhmm"])

        if not opt_first_15m_high_broken and opt_live_ltp > opt_first_15m_high and (post_opt_5m or post_opt_15m or post_5m or post_15m):
            opt_first_15m_high_broken = True
            opt_first_15m_high_broken_at = (
                str(post_opt_5m[-1]["hhmm"])
                if post_opt_5m
                else (
                    str(post_opt_15m[-1]["hhmm"])
                    if post_opt_15m
                    else (str(post_5m[-1]["hhmm"]) if post_5m else str(post_15m[-1]["hhmm"]))
                )
            )

    if opt_live_ltp > 0 and sess_opt_15m:
        sess_opt_15m[-1] = dict(sess_opt_15m[-1])
        sess_opt_15m[-1]["close"] = round(opt_live_ltp, 2)
        sess_opt_15m[-1]["high"] = round(max(float(sess_opt_15m[-1]["high"]), opt_live_ltp), 2)
        sess_opt_15m[-1]["low"] = round(min(float(sess_opt_15m[-1]["low"]), opt_live_ltp), 2)

    spot_15m_vwap = compute_vwap_with_angle(sess_15m) if sess_15m else []
    opt_15m_vwap = compute_vwap_with_angle(sess_opt_15m, norm_pct=2.0) if sess_opt_15m else []

    both_broken = bool(first_15m_low_broken and opt_first_15m_high_broken)
    if both_broken:
        bf_entry_trigger: Optional[str] = "BOTH_15M"
        t_spot = first_15m_low_broken_at or "09:30"
        t_opt = opt_first_15m_high_broken_at or "09:30"
        bf_triggered_at: Optional[str] = max(t_spot, t_opt)
    elif first_15m_low_broken:
        bf_entry_trigger = "SPOT_15M_LOW"
        bf_triggered_at = first_15m_low_broken_at
    elif opt_first_15m_high_broken:
        bf_entry_trigger = "OPT_15M_HIGH"
        bf_triggered_at = opt_first_15m_high_broken_at
    else:
        bf_entry_trigger = None
        bf_triggered_at = None

    return {
        "first15mLow": first_15m_low,
        "first15mHigh": first_15m_high,
        "first15mLowBroken": first_15m_low_broken,
        "first15mLowBrokenAt": first_15m_low_broken_at,
        "first15mBar": first_15m_bar,
        "spot15mBars": spot_15m_vwap,
        "optFirst15mHigh": opt_first_15m_high,
        "optFirst15mLow": opt_first_15m_low,
        "optFirst15mHighBroken": opt_first_15m_high_broken,
        "optFirst15mHighBrokenAt": opt_first_15m_high_broken_at,
        "optFirst15mBar": opt_first_15m_bar,
        "opt15mBars": opt_15m_vwap,
        "postCrossSpotBars": post_cross_spot_bars,
        "entryReady": both_broken,
        "entryTriggeredAt": bf_triggered_at,
        "entryTrigger": bf_entry_trigger,
    }


def build_bearish_breakout_option_plan(
    pe_atm: Dict[str, Any],
    first_15m_low: Optional[float],
    first_15m_high: Optional[float],
    first_15m_low_broken: bool,
    first_15m_low_broken_at: Optional[str],
    post_cross_spot_bars: Optional[List[Dict[str, Any]]],
    spot_close: float,
    hv: float,
    opt_first_15m_high: Optional[float] = None,
) -> Dict[str, Any]:
    """
    Bearish Futures 1st 15-Min Breakout Plan (Spot & ATM PE):
      - Entry Trigger: Strictly Spot 1st 15-min (09:15-09:30) Low break (post-09:30).
      - Stop Loss: 1st 15-min candle High (first_15m_high).
      - Targets (1:3 R:R): T1 (1:1), T2 (1:2), T3 (1:3).
      - Trailing SL (TSL):
          * T1 hit  -> Move SL to Entry (0R)
          * T2 met  -> Move SL to Target 1 (1R)
          * T3 reached -> Move SL to 2.5R
    """
    opt_bars = pe_atm.get("bars") or []
    strike = float(pe_atm["strike"])
    lot_size = int(pe_atm["lotSize"])
    dte_days = max(0.35, float(pe_atm.get("dteDays") or 7.0))
    iv_pct = pe_atm.get("impliedVolPct")
    sigma = max(0.08, float(iv_pct) / 100.0) if iv_pct else hv

    spot_entry = round(float(first_15m_low), 2) if first_15m_low is not None else round(float(spot_close), 2)
    spot_sl = round(float(first_15m_high), 2) if first_15m_high is not None else round(spot_entry * 1.005, 2)
    spot_risk = max(0.05, round(spot_sl - spot_entry, 2))

    spot_t1 = round(spot_entry - 1.0 * spot_risk, 2)
    spot_t2 = round(spot_entry - 2.0 * spot_risk, 2)
    spot_t3 = round(spot_entry - 3.0 * spot_risk, 2)
    spot_tsl_25 = round(spot_entry - 2.5 * spot_risk, 2)

    spot_stage = 0
    spot_active_sl = spot_sl
    spot_stopped_out = False
    spot_t1_hit = False
    spot_t2_hit = False
    spot_t3_hit = False

    if first_15m_low_broken:
        for sb in post_cross_spot_bars or []:
            if float(sb["high"]) >= spot_active_sl:
                spot_stopped_out = True
                break
            b_lo = float(sb["low"])
            if not spot_t1_hit and b_lo <= spot_t1:
                spot_t1_hit = True
                spot_stage = 1
                spot_active_sl = spot_entry
            if not spot_t2_hit and b_lo <= spot_t2:
                spot_t2_hit = True
                spot_stage = 2
                spot_active_sl = spot_t1
            if not spot_t3_hit and b_lo <= spot_t3:
                spot_t3_hit = True
                spot_stage = 3
                spot_active_sl = spot_tsl_25

    spot_targets = [
        {
            "step": 1,
            "label": "T1 (1:1)",
            "price": spot_t1,
            "tslLabel": "Entry (0R)",
            "tslPrice": spot_entry,
            "hit": spot_t1_hit,
        },
        {
            "step": 2,
            "label": "T2 (1:2)",
            "price": spot_t2,
            "tslLabel": "T1 (1:1)",
            "tslPrice": spot_t1,
            "hit": spot_t2_hit,
        },
        {
            "step": 3,
            "label": "T3 (1:3)",
            "price": spot_t3,
            "tslLabel": "2.5R TSL",
            "tslPrice": spot_tsl_25,
            "hit": spot_t3_hit,
        },
    ]

    if spot_stage == 3:
        spot_active_tsl = {
            "price": spot_tsl_25,
            "label": "2.5R TSL (After T3)",
            "stage": 3,
            "reason": f"T3 (1:3 ₹{spot_t3:.2f}) reached — Spot SL moved to 2.5R (₹{spot_tsl_25:.2f})",
        }
    elif spot_stage == 2:
        spot_active_tsl = {
            "price": spot_t1,
            "label": "Target 1 (After T2)",
            "stage": 2,
            "reason": f"T2 (1:2 ₹{spot_t2:.2f}) met — Spot SL moved to Target 1 (₹{spot_t1:.2f})",
        }
    elif spot_stage == 1:
        spot_active_tsl = {
            "price": spot_entry,
            "label": "Entry (Breakeven)",
            "stage": 1,
            "reason": f"T1 (1:1 ₹{spot_t1:.2f}) hit — Spot SL moved to Entry (₹{spot_entry:.2f})",
        }
    else:
        spot_active_tsl = {
            "price": spot_sl,
            "label": "1st 15m High (Initial SL)",
            "stage": 0,
            "reason": f"Initial SL at 1st 15m High (₹{spot_sl:.2f}); moves to Entry on T1 (₹{spot_t1:.2f})",
        }

    # Map Spot 1st 15m Low (Entry) & 1st 15m High (SL) into ATM PE Option premium via BSM + 1H anchor
    bsm_entry_prem = float(bsm_option_price(spot_entry, strike, "PE", sigma, dte_days / 365.0)[0])
    if first_15m_low_broken_at and opt_bars:
        hhmm_hour = f"{first_15m_low_broken_at[:2]}:15"
        break_opt_bar = next(
            (b for b in opt_bars if b.get("hhmm") == hhmm_hour),
            opt_bars[-1] if opt_bars else None,
        )
        if break_opt_bar:
            bar_lo = float(break_opt_bar["low"])
            bar_hi = float(break_opt_bar["high"])
            if bar_hi >= bar_lo > 0:
                bsm_entry_prem = min(bar_hi, max(bar_lo, bsm_entry_prem))
    if opt_first_15m_high is not None and opt_first_15m_high > 0:
        bsm_entry_prem = max(bsm_entry_prem, float(opt_first_15m_high))
    entry_prem = max(0.5, round(bsm_entry_prem, 2))
    entry_rule = (
        f"Spot 15m Low (< ₹{spot_entry:.2f}) & Opt 15m High (> ₹{opt_first_15m_high:.2f})"
        if opt_first_15m_high is not None and opt_first_15m_high > 0
        else f"Spot 1st 15m Low (< ₹{spot_entry:.2f})"
    )

    bsm_sl_prem = float(bsm_option_price(spot_sl, strike, "PE", sigma, dte_days / 365.0)[0])
    opt_sl = round(max(0.05, min(entry_prem * 0.95, bsm_sl_prem)), 2)
    opt_risk = max(0.5, round(entry_prem - opt_sl, 2))

    opt_t1 = round(entry_prem + 1.0 * opt_risk, 2)
    opt_t2 = round(entry_prem + 2.0 * opt_risk, 2)
    opt_t3 = round(entry_prem + 3.0 * opt_risk, 2)
    opt_tsl_25 = round(entry_prem + 2.5 * opt_risk, 2)

    opt_specs = [
        ("T1 (1:1)", opt_t1, "Entry (0R)", entry_prem, spot_t1_hit),
        ("T2 (1:2)", opt_t2, "T1 (1:1)", opt_t1, spot_t2_hit),
        ("T3 (1:3)", opt_t3, "2.5R TSL", opt_tsl_25, spot_t3_hit),
    ]
    bf_targets: List[Dict[str, Any]] = []
    for idx, (t_lbl, t_px, tsl_lbl, tsl_px, is_hit) in enumerate(opt_specs):
        bf_targets.append(
            {
                "step": idx + 1,
                "label": t_lbl,
                "price": round(t_px, 2),
                "distancePct": round(((t_px - entry_prem) / max(0.1, entry_prem)) * 100.0, 2),
                "profitPerLot": round(max(0.0, t_px - entry_prem) * lot_size, 2),
                "tslLabel": tsl_lbl,
                "tslPrice": round(tsl_px, 2),
                "hit": bool(is_hit),
            }
        )

    if spot_stage == 3:
        active_tsl = {
            "price": opt_tsl_25,
            "label": "2.5R TSL (After T3)",
            "stage": 3,
            "reason": f"T3 (1:3 ₹{opt_t3:.2f}) reached — Trail SL to 2.5R (₹{opt_tsl_25:.2f})",
        }
    elif spot_stage == 2:
        active_tsl = {
            "price": opt_t1,
            "label": "T1 1:1 TSL (After T2)",
            "stage": 2,
            "reason": f"T2 (1:2 ₹{opt_t2:.2f}) met — Trail SL to T1 (₹{opt_t1:.2f})",
        }
    elif spot_stage == 1:
        active_tsl = {
            "price": entry_prem,
            "label": "Entry (Breakeven)",
            "stage": 1,
            "reason": f"T1 (1:1 ₹{opt_t1:.2f}) hit — Trail SL to Entry (₹{entry_prem:.2f})",
        }
    else:
        active_tsl = {
            "price": opt_sl,
            "label": "1st 15m High SL",
            "stage": 0,
            "reason": f"Initial SL mapped to 1st 15m High (Spot ₹{spot_sl:.2f} / Opt ₹{opt_sl:.2f}); moves to Entry on T1",
        }

    capital_per_lot = round(entry_prem * lot_size, 2)
    sl_risk_per_unit = round(max(0.0, entry_prem - opt_sl), 2)
    sl_value_per_lot = round(sl_risk_per_unit * lot_size, 2)

    return {
        "entryPremium": entry_prem,
        "entryRule": entry_rule,
        "firstCandleLowSl": opt_sl,
        "riskPerUnit": sl_risk_per_unit,
        "capitalPerLot": capital_per_lot,
        "stopLossValuePerLot": sl_value_per_lot,
        "targets": bf_targets,
        "target1Label": bf_targets[0]["label"],
        "target1Price": bf_targets[0]["price"],
        "target1ProfitPerLot": bf_targets[0]["profitPerLot"],
        "target3Label": bf_targets[2]["label"],
        "target3Price": bf_targets[2]["price"],
        "target3ProfitPerLot": bf_targets[2]["profitPerLot"],
        "activeTsl": active_tsl,
        "spotPlan": {
            "entrySpot": spot_entry,
            "slSpot": spot_sl,
            "riskPerUnit": spot_risk,
            "t1Spot": spot_t1,
            "t2Spot": spot_t2,
            "t3Spot": spot_t3,
            "tsl25Spot": spot_tsl_25,
            "stoppedOut": spot_stopped_out,
            "targets": spot_targets,
            "activeTsl": spot_active_tsl,
        },
    }



def enrich_bars(bars: List[Dict[str, Any]], sma_period: int = 20, rsi_period: int = 14) -> List[Dict[str, Any]]:
    closes = [b["close"] for b in bars]
    smas = compute_sma_series(closes, sma_period)
    rsis = compute_wilder_rsi_series(closes, rsi_period)
    enriched: List[Dict[str, Any]] = []
    for i, bar in enumerate(bars):
        enriched.append(
            {
                **bar,
                "sma": round(smas[i], 2) if smas[i] is not None else None,
                "rsi": round(rsis[i], 2) if rsis[i] is not None else None,
            }
        )
    return enriched


def evaluate_rule_snapshot(
    daily_enriched: List[Dict[str, Any]],
    hourly_enriched: List[Dict[str, Any]],
    mode: str,
    enabled_rules: Dict[str, bool],
) -> Optional[Dict[str, Any]]:
    if len(daily_enriched) < 22 or len(hourly_enriched) < 22:
        return None
    d_last = daily_enriched[-1]
    h_last = hourly_enriched[-1]
    if d_last["sma"] is None or d_last["rsi"] is None:
        return None
    if h_last["sma"] is None or h_last["rsi"] is None:
        return None

    d_close = d_last["close"]
    h_close = h_last["close"]
    is_bullish = mode != "bearish"

    if is_bullish:
        d_prev_refs = [daily_enriched[-1 - k]["high"] for k in range(1, 6)]
        h_prev_refs = [hourly_enriched[-1 - k]["high"] for k in range(1, 6)]
        rsi_target = 60.0
        rule_checks: Dict[str, Dict[str, Any]] = {
            "daily_sma": {"passed": d_close > d_last["sma"], "actual": d_close, "target": d_last["sma"], "op": ">"},
            "daily_bar_1": {"passed": d_close > d_prev_refs[0], "actual": d_close, "target": d_prev_refs[0], "op": ">"},
            "daily_bar_2": {"passed": d_close > d_prev_refs[1], "actual": d_close, "target": d_prev_refs[1], "op": ">"},
            "daily_bar_3": {"passed": d_close > d_prev_refs[2], "actual": d_close, "target": d_prev_refs[2], "op": ">"},
            "daily_bar_4": {"passed": d_close > d_prev_refs[3], "actual": d_close, "target": d_prev_refs[3], "op": ">"},
            "daily_bar_5": {"passed": d_close > d_prev_refs[4], "actual": d_close, "target": d_prev_refs[4], "op": ">"},
            "hourly_sma": {"passed": h_close > h_last["sma"], "actual": h_close, "target": h_last["sma"], "op": ">"},
            "hourly_bar_1": {"passed": h_close > h_prev_refs[0], "actual": h_close, "target": h_prev_refs[0], "op": ">"},
            "hourly_bar_2": {"passed": h_close > h_prev_refs[1], "actual": h_close, "target": h_prev_refs[1], "op": ">"},
            "hourly_bar_3": {"passed": h_close > h_prev_refs[2], "actual": h_close, "target": h_prev_refs[2], "op": ">"},
            "hourly_bar_4": {"passed": h_close > h_prev_refs[3], "actual": h_close, "target": h_prev_refs[3], "op": ">"},
            "hourly_bar_5": {"passed": h_close > h_prev_refs[4], "actual": h_close, "target": h_prev_refs[4], "op": ">"},
            "daily_rsi": {"passed": d_last["rsi"] > rsi_target, "actual": d_last["rsi"], "target": rsi_target, "op": ">"},
            "hourly_rsi": {"passed": h_last["rsi"] > rsi_target, "actual": h_last["rsi"], "target": rsi_target, "op": ">"},
        }
        d_ref_extreme = round(max(d_prev_refs), 2)
        h_ref_extreme = round(max(h_prev_refs), 2)
    else:
        d_prev_refs = [daily_enriched[-1 - k]["low"] for k in range(1, 6)]
        h_prev_refs = [hourly_enriched[-1 - k]["low"] for k in range(1, 6)]
        rsi_target = 40.0
        rule_checks = {
            "daily_sma": {"passed": d_close < d_last["sma"], "actual": d_close, "target": d_last["sma"], "op": "<"},
            "daily_bar_1": {"passed": d_close < d_prev_refs[0], "actual": d_close, "target": d_prev_refs[0], "op": "<"},
            "daily_bar_2": {"passed": d_close < d_prev_refs[1], "actual": d_close, "target": d_prev_refs[1], "op": "<"},
            "daily_bar_3": {"passed": d_close < d_prev_refs[2], "actual": d_close, "target": d_prev_refs[2], "op": "<"},
            "daily_bar_4": {"passed": d_close < d_prev_refs[3], "actual": d_close, "target": d_prev_refs[3], "op": "<"},
            "daily_bar_5": {"passed": d_close < d_prev_refs[4], "actual": d_close, "target": d_prev_refs[4], "op": "<"},
            "hourly_sma": {"passed": h_close < h_last["sma"], "actual": h_close, "target": h_last["sma"], "op": "<"},
            "hourly_bar_1": {"passed": h_close < h_prev_refs[0], "actual": h_close, "target": h_prev_refs[0], "op": "<"},
            "hourly_bar_2": {"passed": h_close < h_prev_refs[1], "actual": h_close, "target": h_prev_refs[1], "op": "<"},
            "hourly_bar_3": {"passed": h_close < h_prev_refs[2], "actual": h_close, "target": h_prev_refs[2], "op": "<"},
            "hourly_bar_4": {"passed": h_close < h_prev_refs[3], "actual": h_close, "target": h_prev_refs[3], "op": "<"},
            "hourly_bar_5": {"passed": h_close < h_prev_refs[4], "actual": h_close, "target": h_prev_refs[4], "op": "<"},
            "daily_rsi": {"passed": d_last["rsi"] < rsi_target, "actual": d_last["rsi"], "target": rsi_target, "op": "<"},
            "hourly_rsi": {"passed": h_last["rsi"] < rsi_target, "actual": h_last["rsi"], "target": rsi_target, "op": "<"},
        }
        d_ref_extreme = round(min(d_prev_refs), 2)
        h_ref_extreme = round(min(h_prev_refs), 2)

    active_ids = [rid for rid, on in enabled_rules.items() if on and rid in rule_checks]
    passed_count = sum(1 for rid in active_ids if rule_checks[rid]["passed"])
    total_enabled = len(active_ids)
    all_passed = total_enabled > 0 and passed_count == total_enabled

    return {
        "ruleChecks": rule_checks,
        "passedCount": passed_count,
        "totalEnabled": total_enabled,
        "allPassed": all_passed,
        "dRefExtreme": d_ref_extreme,
        "hRefExtreme": h_ref_extreme,
    }


def _get_recent_nse_trading_dates(use_cache: bool = True, count: int = 8) -> List[str]:
    dates_set: set = set()
    idx_1d = fetch_yahoo_bars("^NSEI", "1d", "1mo", use_cache=use_cache) or []
    for b in idx_1d[-max(10, count + 2) :]:
        if b.get("date"):
            dates_set.add(str(b["date"]))
    idx_1h = fetch_groww_cash_hourly("^NSEI", use_cache=use_cache, ttl_seconds=60) or []
    for b in idx_1h:
        if b.get("date"):
            dates_set.add(str(b["date"]))
    ordered = sorted(dates_set)
    return ordered[-count:] if len(ordered) > count else ordered


def _aggregate_hourly_into_daily_map(
    hourly_bars: Optional[List[Dict[str, Any]]]
) -> Dict[str, Dict[str, Any]]:
    by_date: Dict[str, List[Dict[str, Any]]] = {}
    for b in hourly_bars or []:
        dt = str(b.get("date") or "")
        if not dt or float(b.get("close") or 0) <= 0:
            continue
        by_date.setdefault(dt, []).append(b)
    out: Dict[str, Dict[str, Any]] = {}
    for dt, rows in by_date.items():
        rows_sorted = sorted(rows, key=lambda x: (str(x.get("hhmm") or ""), int(x.get("ts") or 0)))
        out[dt] = {
            "ts": int(rows_sorted[-1].get("ts") or 0),
            "date": dt,
            "hhmm": "09:15",
            "time": dt,
            "open": round(float(rows_sorted[0]["open"]), 2),
            "high": round(max(float(r["high"]) for r in rows_sorted), 2),
            "low": round(min(float(r["low"]) for r in rows_sorted), 2),
            "close": round(float(rows_sorted[-1]["close"]), 2),
            "volume": sum(int(r.get("volume") or 0) for r in rows_sorted),
        }
    return out


def _patch_missing_daily_bars(
    daily_bars: List[Dict[str, Any]],
    hourly_bars: Optional[List[Dict[str, Any]]],
    max_date: Optional[str] = None,
    overwrite_dates: Optional[set] = None,
) -> List[Dict[str, Any]]:
    by_date: Dict[str, Dict[str, Any]] = {}
    for b in daily_bars:
        dt = str(b.get("date") or "")
        if dt and (max_date is None or dt <= max_date):
            by_date[dt] = dict(b)
    agg = _aggregate_hourly_into_daily_map(hourly_bars)
    for dt, dbar in agg.items():
        if max_date is not None and dt > max_date:
            continue
        if dt not in by_date or (overwrite_dates and dt in overwrite_dates):
            by_date[dt] = dbar
    return [by_date[k] for k in sorted(by_date.keys())]


def _evaluate_symbol_impl(
    symbol: str,
    sector: str,
    mode: str,
    enabled_rules: Dict[str, bool],
    candle_slot: str = "latest",
    use_cache: bool = True,
    collect_all_slots: bool = False,
    expected_dates: Optional[List[str]] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]]]:
    daily_bars = fetch_yahoo_bars(symbol, "1d", "6mo", use_cache=use_cache)
    hourly_bars = fetch_yahoo_bars(symbol, "1h", "60d", use_cache=use_cache)

    if not daily_bars or len(daily_bars) < 22:
        return (None, None)
    if not hourly_bars or len(hourly_bars) < 22:
        return (None, None)

    latest_date = hourly_bars[-1]["date"]
    hourly_enriched_full = enrich_bars(hourly_bars, 20, 14)

    daily_dates_set = {str(b.get("date") or "") for b in daily_bars}
    missing_expected = [
        d for d in (expected_dates or []) if d <= latest_date and d not in daily_dates_set
    ]
    if missing_expected:
        groww_1h = fetch_groww_cash_hourly(symbol, use_cache=use_cache, ttl_seconds=30)
        daily_bars = _patch_missing_daily_bars(
            daily_bars,
            groww_1h or hourly_bars,
            max_date=latest_date,
            overwrite_dates=set(missing_expected),
        )

    def _build_daily_enriched(t_date: str) -> Optional[List[Dict[str, Any]]]:
        s_daily = [dict(b) for b in daily_bars if b["date"] <= t_date]
        if len(s_daily) < 22:
            return None
        s_daily = _patch_missing_daily_bars(s_daily, hourly_bars, max_date=t_date)
        if s_daily[-1]["date"] < t_date:
            slot_bar = next((b for b in reversed(hourly_bars) if b["date"] == t_date), hourly_bars[-1])
            s_daily.append({**slot_bar, "date": t_date})
        return enrich_bars(s_daily, 20, 14)

    daily_enriched_latest = _build_daily_enriched(latest_date)
    active_session_date = expected_dates[-1] if expected_dates else latest_date

    all_slots_cand: Optional[Dict[str, Any]] = None
    if collect_all_slots and daily_enriched_latest is not None:
        matched_slots: List[str] = []
        for s_slot in ("09:15", "10:15", "11:15", "12:15", "13:15", "14:15"):
            s_idx = next(
                (i for i, b in enumerate(hourly_bars) if b["date"] == latest_date and b["hhmm"] == s_slot),
                None,
            )
            if s_idx is None or s_idx < 21:
                continue
            s_snap = evaluate_rule_snapshot(
                daily_enriched_latest,
                hourly_enriched_full[: s_idx + 1],
                mode,
                enabled_rules,
            )
            if s_snap and s_snap["allPassed"]:
                matched_slots.append(s_slot)
        if matched_slots:
            latest_chg_pct = 0.0
            if len(daily_enriched_latest) >= 2 and daily_enriched_latest[-2]["close"]:
                prev_c_val = float(daily_enriched_latest[-2]["close"])
                cur_c_val = float(daily_enriched_latest[-1]["close"])
                if latest_date == active_session_date:
                    gs_cand = fetch_groww_spot_quote(symbol, use_cache=use_cache, ttl_seconds=18)
                    if gs_cand and gs_cand.get("ltp") and gs_cand.get("prevClose"):
                        cur_c_val = float(gs_cand["ltp"])
                        prev_c_val = float(gs_cand["prevClose"])
                latest_chg_pct = round(((cur_c_val - prev_c_val) / prev_c_val) * 100.0, 2) if prev_c_val else 0.0
            all_slots_cand = {
                "symbol": symbol,
                "displaySymbol": display_name(symbol),
                "sector": sector,
                "mode": mode,
                "changePct": latest_chg_pct,
                "signalSlot": matched_slots[0],
                "matchedSlots": matched_slots,
            }

    h_idx = len(hourly_bars) - 1
    if candle_slot != "latest":
        slot_idx = next(
            (i for i, b in enumerate(hourly_bars) if b["date"] == latest_date and b["hhmm"] == candle_slot),
            None,
        )
        if slot_idx is None or slot_idx < 21:
            return (None, all_slots_cand)
        h_idx = slot_idx

    sliced_hourly = hourly_bars[: h_idx + 1]
    target_date = sliced_hourly[-1]["date"]
    daily_enriched = (
        daily_enriched_latest
        if target_date == latest_date
        else _build_daily_enriched(target_date)
    )
    if not daily_enriched:
        return (None, all_slots_cand)

    hourly_enriched = hourly_enriched_full[: h_idx + 1]

    snap = evaluate_rule_snapshot(daily_enriched, hourly_enriched, mode, enabled_rules)
    if not snap or not snap["allPassed"]:
        return (None, all_slots_cand)

    d_last = daily_enriched[-1]
    d_prev = daily_enriched[-2]
    h_last = hourly_enriched[-1]

    d_close = d_last["close"]
    h_close = h_last["close"]
    prev_close = d_prev["close"]
    if candle_slot == "latest" and target_date == active_session_date:
        gs_match = fetch_groww_spot_quote(symbol, use_cache=use_cache, ttl_seconds=18)
        if gs_match and gs_match.get("ltp") and gs_match.get("prevClose"):
            d_close = float(gs_match["ltp"])
            prev_close = float(gs_match["prevClose"])
    change_pct = round(((d_close - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0
    pivots = compute_fibonacci_pivots(d_prev["high"], d_prev["low"], d_prev["close"])

    session_hourly = [b for b in sliced_hourly if b["date"] == target_date]
    vwap_session = compute_vwap_with_angle(session_hourly) if session_hourly else []
    cur_vwap = vwap_session[-1]["vwap"] if vwap_session else h_close
    entry_plan = compute_option_entry_plan(
        symbol=symbol,
        current_vwap=cur_vwap,
        spot_close=h_close,
        pivots=pivots,
        mode=mode,
        prev_range=d_prev["high"] - d_prev["low"],
    )

    match_obj = {
        "symbol": symbol,
        "displaySymbol": display_name(symbol),
        "sector": sector,
        "mode": mode,
        "lastPrice": d_close,
        "prevClose": prev_close,
        "changePct": change_pct,
        "volume": d_last["volume"],
        "lastBarTime": h_last["time"],
        "pivots": pivots,
        "entryPlan": entry_plan,
        "daily": {
            "close": d_close,
            "sma": d_last["sma"],
            "rsi": d_last["rsi"],
            "refExtreme": snap["dRefExtreme"],
            "bars": daily_enriched[-40:],
        },
        "hourly": {
            "close": h_close,
            "sma": h_last["sma"],
            "rsi": h_last["rsi"],
            "refExtreme": snap["hRefExtreme"],
            "bars": hourly_enriched[-40:],
        },
        "ruleResults": snap["ruleChecks"],
        "passedRulesCount": snap["passedCount"],
        "totalEnabledRules": snap["totalEnabled"],
        "allPassed": True,
    }
    return (match_obj, all_slots_cand)


def evaluate_symbol(
    symbol: str,
    sector: str,
    mode: str,
    enabled_rules: Dict[str, bool],
    candle_slot: str = "latest",
    use_cache: bool = True,
) -> Optional[Dict[str, Any]]:
    res, _ = _evaluate_symbol_impl(
        symbol=symbol,
        sector=sector,
        mode=mode,
        enabled_rules=enabled_rules,
        candle_slot=candle_slot,
        use_cache=use_cache,
        collect_all_slots=False,
    )
    return res


def _touches_level(bar: Dict[str, Any], level: float, tol_pct: float = 0.45) -> bool:
    if bar["low"] <= level <= bar["high"]:
        return True
    dist_pct = min(abs(bar["low"] - level), abs(bar["high"] - level), abs(bar["close"] - level)) / level * 100.0
    return dist_pct <= tol_pct


ENTRY_MOVE_PCT_THRESHOLD = 1.50


def _passes_entry_move_150(change_pct: float, mode: str) -> bool:
    return (change_pct <= -ENTRY_MOVE_PCT_THRESHOLD) if mode == "bearish" else (change_pct >= ENTRY_MOVE_PCT_THRESHOLD)


def evaluate_hourly_vwap_pivot(
    symbol: str,
    mode: str = "bullish",
    use_cache: bool = True,
    live_poll: bool = False,
    signal_slot: str = "09:15",
    target_strike_key: Optional[str] = None,
) -> Dict[str, Any]:
    sym = normalize_symbol(symbol)
    sig_slot_norm, min_entry_hhmm, next_wait_slot = _resolve_signal_and_wait_slots(signal_slot)

    intraday_ttl = 14 if (use_cache and live_poll) else 22
    daily_bars = fetch_yahoo_bars(sym, "1d", "1mo", use_cache=True if live_poll else use_cache)
    groww_spot = fetch_groww_spot_quote(
        sym,
        use_cache=use_cache,
        ttl_seconds=12 if live_poll else 18,
    )
    hourly_bars = fetch_groww_cash_hourly(sym, use_cache=use_cache, ttl_seconds=intraday_ttl)
    if not hourly_bars or len(hourly_bars) < 3:
        hourly_bars = fetch_yahoo_bars(
            sym, "1h", "10d", use_cache=use_cache, ttl_seconds=14 if (use_cache and live_poll) else None
        )

    if not daily_bars or len(daily_bars) < 2:
        raise ValueError(f"Could not fetch daily bars for {sym}")
    if not hourly_bars or len(hourly_bars) < 3:
        raise ValueError(f"Could not fetch 1-hour bars for {sym}")

    if groww_spot and hourly_bars:
        live_ltp = float(groww_spot["ltp"])
        hourly_bars[-1] = dict(hourly_bars[-1])
        hourly_bars[-1]["close"] = round(live_ltp, 2)
        hourly_bars[-1]["high"] = round(max(float(hourly_bars[-1]["high"]), live_ltp), 2)
        hourly_bars[-1]["low"] = round(min(float(hourly_bars[-1]["low"]), live_ltp), 2)

    latest_date = hourly_bars[-1]["date"]
    daily_bars = _patch_missing_daily_bars(daily_bars, hourly_bars, max_date=latest_date)
    prev_daily = next((b for b in reversed(daily_bars) if b["date"] < latest_date), daily_bars[-2])
    pivots = compute_fibonacci_pivots(prev_daily["high"], prev_daily["low"], prev_daily["close"])

    session_hourly = [dict(b) for b in hourly_bars if b["date"] == latest_date]
    if not session_hourly:
        session_hourly = [dict(b) for b in hourly_bars[-7:]]

    needs_15m_vol = any(hb["volume"] <= 0 for hb in session_hourly)
    bars_15m = (
        fetch_yahoo_bars(sym, "15m", "5d", use_cache=use_cache, ttl_seconds=intraday_ttl) or []
        if needs_15m_vol
        else []
    )
    session_15m = [b for b in bars_15m if b["date"] == latest_date]
    for idx, hb in enumerate(session_hourly):
        if hb["volume"] <= 0 and session_15m:
            next_hhmm = session_hourly[idx + 1]["hhmm"] if idx + 1 < len(session_hourly) else "15:35"
            bucket_vol = sum(
                b["volume"]
                for b in session_15m
                if hb["hhmm"] <= b["hhmm"] < next_hhmm
            )
            if bucket_vol > 0:
                hb["volume"] = bucket_vol

    vwap_bars = compute_vwap_with_angle(session_hourly)

    first_candle = vwap_bars[0]
    candle_1015 = next((b for b in vwap_bars if b["hhmm"] == "10:15"), None)
    post_signal_bars = [b for b in vwap_bars if b["hhmm"] >= min_entry_hhmm]
    next_wait_bar = next((b for b in vwap_bars if b["hhmm"] == (next_wait_slot or "")), None)

    ref_candle = next_wait_bar or (post_signal_bars[0] if post_signal_bars else (candle_1015 or vwap_bars[-1]))
    last_bar = vwap_bars[-1]

    pivot_items = [
        ("S3", pivots["s3"]),
        ("S2", pivots["s2"]),
        ("S1", pivots["s1"]),
        ("PP", pivots["pp"]),
        ("R1", pivots["r1"]),
        ("R2", pivots["r2"]),
        ("R3", pivots["r3"]),
    ]

    # Evaluate Spot VWAP OR Spot Fib Pivot touches strictly AFTER signal_slot (>= min_entry_hhmm) using 5m bars
    spot_hit_records: List[Tuple[str, str]] = []
    if next_wait_slot is not None:
        spot_5m_raw = fetch_groww_cash_5m(sym, use_cache=use_cache, ttl_seconds=intraday_ttl)
        if not spot_5m_raw:
            spot_5m_raw = fetch_yahoo_bars(sym, "5m", "5d", use_cache=use_cache, ttl_seconds=intraday_ttl)
        sess_spot_5m = [
            dict(b)
            for b in (spot_5m_raw or [])
            if b["date"] == latest_date and "09:15" <= b["hhmm"] <= "15:30"
        ]
        if sess_spot_5m:
            spot_5m_vwap = compute_vwap_with_angle(sess_spot_5m)
            for b5 in spot_5m_vwap:
                if b5["hhmm"] < min_entry_hhmm:
                    continue
                h_vwap = _touches_level(b5, b5["vwap"], 0.25)
                touched_pivs = [pname for pname, pval in pivot_items if _touches_level(b5, pval, 0.20)]
                if h_vwap and touched_pivs:
                    spot_hit_records.append((b5["hhmm"], f"Spot VWAP & Fib {touched_pivs[0]}"))
                elif h_vwap:
                    spot_hit_records.append((b5["hhmm"], "Spot VWAP"))
                elif touched_pivs:
                    spot_hit_records.append((b5["hhmm"], f"Spot Fib {touched_pivs[0]}"))
        else:
            for b1h in post_signal_bars:
                h_vwap = _touches_level(b1h, b1h["vwap"], 0.45)
                touched_pivs = [pname for pname, pval in pivot_items if _touches_level(b1h, pval, 0.35)]
                if h_vwap and touched_pivs:
                    spot_hit_records.append((b1h["hhmm"], f"Spot VWAP & Fib {touched_pivs[0]}"))
                elif h_vwap:
                    spot_hit_records.append((b1h["hhmm"], "Spot VWAP"))
                elif touched_pivs:
                    spot_hit_records.append((b1h["hhmm"], f"Spot Fib {touched_pivs[0]}"))

    spot_vwap_hit_times = [rec[0] for rec in spot_hit_records[:8]]
    spot_vwap_hit_at = spot_hit_records[0][0] if spot_hit_records else None
    spot_trigger_source = spot_hit_records[0][1] if spot_hit_records else None

    candle_1015_touched_vwap = (
        bool(
            _touches_level(candle_1015, candle_1015["vwap"], 0.45)
            or any(_touches_level(candle_1015, pval, 0.35) for _, pval in pivot_items)
        )
        if (candle_1015 and min_entry_hhmm <= "10:15")
        else False
    )
    any_post_1015_touched_vwap = bool(spot_hit_records)

    nearest_pivot_name, nearest_pivot_val = min(
        pivot_items, key=lambda kv: abs(ref_candle["close"] - kv[1])
    )
    pivot_dist_pct = round(abs(ref_candle["close"] - nearest_pivot_val) / nearest_pivot_val * 100.0, 2)
    near_pivot = pivot_dist_pct <= 0.75

    is_bullish = mode != "bearish"
    current_vwap = last_bar["vwap"]
    spot_close = round(float(groww_spot["ltp"]), 2) if groww_spot else last_bar["close"]

    groww_chain = fetch_groww_option_chain(
        sym,
        use_cache=use_cache,
        ttl_seconds=14 if live_poll else 20,
    )

    entry_plan = compute_option_entry_plan(
        symbol=sym,
        current_vwap=current_vwap,
        spot_close=spot_close,
        pivots=pivots,
        mode=mode,
        prev_range=prev_daily["high"] - prev_daily["low"],
        groww_chain=groww_chain,
    )

    angle_1015 = ref_candle["vwapAngleDeg"]
    angle_current = last_bar["vwapAngleDeg"]
    max_post_1015_angle = (
        max(b["vwapAngleDeg"] for b in post_signal_bars)
        if is_bullish and post_signal_bars
        else (min(b["vwapAngleDeg"] for b in post_signal_bars) if post_signal_bars else angle_1015)
    )
    angle_passed = (angle_1015 >= 45.0) if is_bullish else (angle_1015 <= -45.0)

    if is_bullish:
        spot_sl_level = round(min(current_vwap, nearest_pivot_val), 2)
        sl_broken = spot_close < spot_sl_level
    else:
        spot_sl_level = round(max(current_vwap, nearest_pivot_val), 2)
        sl_broken = spot_close > spot_sl_level

    targets = entry_plan["targets"]

    hv = compute_realized_hv(daily_bars)
    lot_sz = entry_plan["lotSize"]
    expiry_info = resolve_active_nse_expiry(sym, latest_date)
    if groww_chain and groww_chain.get("expiryDate"):
        try:
            exp_dt = datetime.strptime(str(groww_chain["expiryDate"])[:10], "%Y-%m-%d").date()
            sess_dt = datetime.strptime(latest_date[:10], "%Y-%m-%d").date()
            cur_month_exp = _last_tuesday_of_month(sess_dt.year, sess_dt.month)
            expiry_info = {
                "expiryDate": exp_dt.strftime("%Y-%m-%d"),
                "expiryLabel": exp_dt.strftime("%d %b").upper(),
                "expiryMonth": exp_dt.strftime("%b").upper(),
                "dteDays": max(0, (exp_dt - sess_dt).days),
                "rolledToNextExpiry": (exp_dt > cur_month_exp) if sym != "^NSEI" else expiry_info["rolledToNextExpiry"],
                "cycle": "Weekly" if sym == "^NSEI" else "Monthly",
            }
        except Exception:
            pass

    option_charts = {
        "ce_next": build_option_contract_chart(
            contract_key="ce_next",
            strike=entry_plan["nextAtmCeStrike"],
            opt_type="CE",
            strike_label="ATM + 1 Strike (CE)",
            spot_bars=vwap_bars,
            entry_spot=entry_plan["entrySpotValue"],
            target1_spot=entry_plan["firstTarget"]["price"],
            spot_sl_level=spot_sl_level,
            hv=hv,
            lot_size=lot_sz,
            prev_daily=prev_daily,
            symbol=sym,
            expiry_info=expiry_info,
            groww_chain=groww_chain,
            use_cache=use_cache,
            live_poll=live_poll,
            current_spot=spot_close,
            signal_slot=sig_slot_norm,
            fetch_5m=(target_strike_key is None or target_strike_key == "ce_next"),
        ),
        "pe_next": build_option_contract_chart(
            contract_key="pe_next",
            strike=entry_plan["nextAtmPeStrike"],
            opt_type="PE",
            strike_label="ATM - 1 Strike (PE)",
            spot_bars=vwap_bars,
            entry_spot=entry_plan["entrySpotValue"],
            target1_spot=entry_plan["firstTarget"]["price"],
            spot_sl_level=spot_sl_level,
            hv=hv,
            lot_size=lot_sz,
            prev_daily=prev_daily,
            symbol=sym,
            expiry_info=expiry_info,
            groww_chain=groww_chain,
            use_cache=use_cache,
            live_poll=live_poll,
            current_spot=spot_close,
            signal_slot=sig_slot_norm,
            fetch_5m=(target_strike_key is None or target_strike_key == "pe_next"),
        ),
        "ce_atm": build_option_contract_chart(
            contract_key="ce_atm",
            strike=entry_plan["atmStrike"],
            opt_type="CE",
            strike_label="ATM Strike (CE)",
            spot_bars=vwap_bars,
            entry_spot=entry_plan["entrySpotValue"],
            target1_spot=entry_plan["firstTarget"]["price"],
            spot_sl_level=spot_sl_level,
            hv=hv,
            lot_size=lot_sz,
            prev_daily=prev_daily,
            symbol=sym,
            expiry_info=expiry_info,
            groww_chain=groww_chain,
            use_cache=use_cache,
            live_poll=live_poll,
            current_spot=spot_close,
            signal_slot=sig_slot_norm,
            fetch_5m=(target_strike_key is None or target_strike_key == "ce_atm"),
        ),
        "pe_atm": build_option_contract_chart(
            contract_key="pe_atm",
            strike=entry_plan["atmStrike"],
            opt_type="PE",
            strike_label="ATM Strike (PE)",
            spot_bars=vwap_bars,
            entry_spot=entry_plan["entrySpotValue"],
            target1_spot=entry_plan["firstTarget"]["price"],
            spot_sl_level=spot_sl_level,
            hv=hv,
            lot_size=lot_sz,
            prev_daily=prev_daily,
            symbol=sym,
            expiry_info=expiry_info,
            groww_chain=groww_chain,
            use_cache=use_cache,
            live_poll=live_poll,
            current_spot=spot_close,
            signal_slot=sig_slot_norm,
            fetch_5m=(target_strike_key is None or target_strike_key == "pe_atm"),
        ),
    }

    sector_summary = fetch_sector_rankings("latest", use_cache=use_cache)
    raw_sector = SYMBOL_TO_RAW_SECTOR.get(sym, "Custom")
    sector_conf = compute_sector_confirmation(sym, raw_sector, mode, sector_summary)
    mkt_status = get_market_status(use_cache=use_cache, fallback_date=latest_date, fallback_bar_time=last_bar["time"])
    prev_close_val = round(float(prev_daily["close"]), 2) if prev_daily and prev_daily.get("close") else 0.0
    if groww_spot and groww_spot.get("prevClose") and latest_date == mkt_status.get("lastTradingDate"):
        prev_close_val = round(float(groww_spot["prevClose"]), 2)
    spot_change_pct = round(((spot_close - prev_close_val) / prev_close_val) * 100.0, 2) if prev_close_val else 0.0
    spot_move_150_ok = _passes_entry_move_150(spot_change_pct, mode)

    spot_15m_vwap: List[Dict[str, Any]] = []
    first_15m_bar_info: Optional[Dict[str, Any]] = None
    if mode == "bearish":
        raw_15m_insp = fetch_groww_cash_15m(sym, use_cache=use_cache, ttl_seconds=intraday_ttl)
        if not raw_15m_insp:
            raw_15m_insp = fetch_yahoo_bars(sym, "15m", "5d", use_cache=use_cache, ttl_seconds=intraday_ttl)
        sess_15m_insp = sorted(
            [
                dict(b)
                for b in (raw_15m_insp or [])
                if b.get("date") == latest_date and "09:15" <= str(b.get("hhmm", "")) <= "15:15"
            ],
            key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
        )
        if sess_15m_insp:
            if groww_spot:
                live_ltp = float(groww_spot["ltp"])
                sess_15m_insp[-1] = dict(sess_15m_insp[-1])
                sess_15m_insp[-1]["close"] = round(live_ltp, 2)
                sess_15m_insp[-1]["high"] = round(max(float(sess_15m_insp[-1]["high"]), live_ltp), 2)
                sess_15m_insp[-1]["low"] = round(min(float(sess_15m_insp[-1]["low"]), live_ltp), 2)
            spot_15m_vwap = compute_vwap_with_angle(sess_15m_insp)
            first_15m_bar_info = next((b for b in spot_15m_vwap if b.get("hhmm") == "09:15"), spot_15m_vwap[0])

        pe_chart = option_charts.get("pe_atm")
        if pe_chart:
            opt_15m_vwap_insp: List[Dict[str, Any]] = []
            opt_cid_insp = pe_chart.get("contractId")
            if opt_cid_insp:
                raw_opt_15m_insp = fetch_groww_option_15m(opt_cid_insp, use_cache=use_cache, ttl_seconds=intraday_ttl)
                sess_opt_15m_insp = sorted(
                    [
                        dict(b)
                        for b in (raw_opt_15m_insp or [])
                        if b.get("date") == latest_date and "09:15" <= str(b.get("hhmm", "")) <= "15:15"
                    ],
                    key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)),
                )
                if not sess_opt_15m_insp:
                    raw_opt_5m_insp = fetch_groww_option_5m(opt_cid_insp, use_cache=use_cache, ttl_seconds=intraday_ttl)
                    sess_opt_5m_insp = [
                        dict(b)
                        for b in (raw_opt_5m_insp or [])
                        if b.get("date") == latest_date and "09:15" <= str(b.get("hhmm", "")) <= "15:30"
                    ]
                    if sess_opt_5m_insp:
                        sess_opt_15m_insp = _aggregate_5m_to_15m_bars(sess_opt_5m_insp)
                if sess_opt_15m_insp:
                    live_opt_ltp_insp = float(pe_chart.get("currentPremium") or 0.0)
                    if live_opt_ltp_insp > 0:
                        sess_opt_15m_insp[-1] = dict(sess_opt_15m_insp[-1])
                        sess_opt_15m_insp[-1]["close"] = round(live_opt_ltp_insp, 2)
                        sess_opt_15m_insp[-1]["high"] = round(max(float(sess_opt_15m_insp[-1]["high"]), live_opt_ltp_insp), 2)
                        sess_opt_15m_insp[-1]["low"] = round(min(float(sess_opt_15m_insp[-1]["low"]), live_opt_ltp_insp), 2)
                    opt_15m_vwap_insp = compute_vwap_with_angle(sess_opt_15m_insp, norm_pct=2.0)

            if not opt_15m_vwap_insp and spot_15m_vwap:
                strike_insp = float(pe_chart.get("strike") or 0.0)
                dte_insp = max(0.35, float(pe_chart.get("dteDays") or 7.0))
                iv_insp = pe_chart.get("impliedVolPct")
                sig_insp = max(0.08, float(iv_insp) / 100.0) if iv_insp else hv
                if strike_insp > 0:
                    total_b15 = max(1, len(spot_15m_vwap))
                    bsm_opt_15m: List[Dict[str, Any]] = []
                    for idx15, sb15 in enumerate(spot_15m_vwap):
                        t_b = max(0.08 / 365.0, (dte_insp - (idx15 / total_b15) * 0.5) / 365.0)
                        o_p, _ = bsm_option_price(float(sb15["open"]), strike_insp, "PE", sig_insp, t_b)
                        c_p, _ = bsm_option_price(float(sb15["close"]), strike_insp, "PE", sig_insp, t_b)
                        h_p, _ = bsm_option_price(float(sb15["low"]), strike_insp, "PE", sig_insp, t_b)
                        l_p, _ = bsm_option_price(float(sb15["high"]), strike_insp, "PE", sig_insp, t_b)
                        bsm_opt_15m.append(
                            {
                                "ts": int(sb15.get("ts") or 0),
                                "date": latest_date,
                                "hhmm": str(sb15.get("hhmm", "")),
                                "time": str(sb15.get("time", "")),
                                "open": round(o_p, 2),
                                "high": round(max(o_p, c_p, h_p, l_p), 2),
                                "low": round(min(o_p, c_p, h_p, l_p), 2),
                                "close": round(c_p, 2),
                                "volume": int(sb15.get("volume") or 0),
                            }
                        )
                    opt_15m_vwap_insp = compute_vwap_with_angle(bsm_opt_15m, norm_pct=2.0)

            if opt_15m_vwap_insp:
                opt_first15 = next((b for b in opt_15m_vwap_insp if b.get("hhmm") == "09:15"), opt_15m_vwap_insp[0])
                pe_chart["bars15m"] = opt_15m_vwap_insp
                pe_chart["first15mCandle"] = {
                    "time": opt_first15["hhmm"],
                    "open": opt_first15["open"],
                    "high": opt_first15["high"],
                    "low": opt_first15["low"],
                    "close": opt_first15["close"],
                }

    return {
        "symbol": sym,
        "displaySymbol": display_name(sym),
        "sector": raw_sector,
        "optionsAvailable": bool(groww_chain and groww_chain.get("contracts")),
        "mode": mode,
        "signalSlot": sig_slot_norm,
        "nextWaitSlot": next_wait_slot,
        "timeframe": "1H",
        "sessionDate": latest_date,
        "expiry": expiry_info,
        "marketStatus": mkt_status["marketStatus"],
        "lastTradingDate": mkt_status["lastTradingDate"],
        "lastTradingBarTime": mkt_status["lastTradingBarTime"],
        "spotClose": spot_close,
        "prevClose": prev_close_val,
        "spotChangePct": spot_change_pct,
        "changePct": spot_change_pct,
        "spotMove150Passed": spot_move_150_ok,
        "currentVwap": current_vwap,
        "hvPct": round(hv * 100.0, 1),
        "entryPlan": entry_plan,
        "optionCharts": option_charts,
        "firstCandle": {
            "time": first_candle["hhmm"],
            "open": first_candle["open"],
            "high": first_candle["high"],
            "low": first_candle["low"],
            "close": first_candle["close"],
        },
        "first15mCandle": (
            {
                "time": first_15m_bar_info["hhmm"],
                "open": first_15m_bar_info["open"],
                "high": first_15m_bar_info["high"],
                "low": first_15m_bar_info["low"],
                "close": first_15m_bar_info["close"],
            }
            if first_15m_bar_info
            else None
        ),
        "bars15m": spot_15m_vwap,
        "candle1015": {
            "found": candle_1015 is not None,
            "time": ref_candle["hhmm"],
            "open": ref_candle["open"],
            "high": ref_candle["high"],
            "low": ref_candle["low"],
            "close": ref_candle["close"],
            "vwap": ref_candle["vwap"],
            "touchedVwap": candle_1015_touched_vwap,
            "anyPost1015TouchedVwap": any_post_1015_touched_vwap,
            "vwapHitAt": spot_vwap_hit_at,
            "vwapHitTimes": spot_vwap_hit_times,
            "triggerSource": spot_trigger_source,
        },
        "vwapAngle": {
            "at1015Deg": angle_1015,
            "currentDeg": angle_current,
            "bestPost1015Deg": max_post_1015_angle,
            "requiredDeg": 45.0 if is_bullish else -45.0,
            "passedAt1015": angle_passed,
        },
        "pivots": pivots,
        "nearestPivot": {
            "name": nearest_pivot_name,
            "price": nearest_pivot_val,
            "distancePct": pivot_dist_pct,
            "isNear": near_pivot,
        },
        "spotStopLoss": {
            "level": spot_sl_level,
            "brokenOnLastClose": sl_broken,
            "ruleText": (
                "Exit if 1-Hour spot candle closes BELOW VWAP or Pivot"
                if is_bullish
                else "Exit if 1-Hour spot candle closes ABOVE VWAP or Pivot"
            ),
        },
        "targets": targets,
        "bars": vwap_bars,
        "sectorSummary": sector_summary,
        "sectorConfirmation": sector_conf,
    }


def _backtest_single_symbol(
    symbol: str,
    mode: str,
    require_vwap_angle: bool,
    require_vwap_touch: bool,
    use_cache: bool,
    require_move_150: bool = False,
) -> List[Dict[str, Any]]:
    daily_bars = fetch_yahoo_bars(symbol, "1d", "2y", use_cache=use_cache)
    hourly_bars = fetch_groww_cash_hourly_1y(symbol, use_cache=use_cache, ttl_seconds=3600)
    if not hourly_bars or len(hourly_bars) < 40:
        hourly_bars = fetch_yahoo_bars(symbol, "1h", "60d", use_cache=use_cache)
    if not daily_bars or len(daily_bars) < 30 or not hourly_bars or len(hourly_bars) < 40:
        return []

    is_bullish = mode != "bearish"
    trades: List[Dict[str, Any]] = []

    cutoff_date = (datetime.now(IST_TZ) - timedelta(days=365)).strftime("%Y-%m-%d")

    # Precompute 1H SMA(20) and Wilder RSI(14) once in O(N) instead of inside the bar loop
    hourly_enriched_full = enrich_bars(hourly_bars, 20, 14)
    ts_to_h_idx = {hb["ts"]: idx for idx, hb in enumerate(hourly_bars)}

    # Group 1H bars by trading date
    dates_ordered: List[str] = []
    by_date: Dict[str, List[Dict[str, Any]]] = {}
    for b in hourly_bars:
        d = b["date"]
        if d not in by_date:
            dates_ordered.append(d)
            by_date[d] = []
        by_date[d].append(b)

    d_ptr = 0
    d_len = len(daily_bars)

    for day in dates_ordered:
        if day < cutoff_date:
            continue
        day_bars = by_date[day]
        if len(day_bars) < 3:
            continue

        while d_ptr < d_len and daily_bars[d_ptr]["date"] < day:
            d_ptr += 1
        if d_ptr < 22:
            continue
        prev_daily_window = daily_bars[max(0, d_ptr - 90) : d_ptr]
        prev_daily = prev_daily_window[-1]
        prev_close = float(prev_daily["close"])
        rng_est = max(1.0, abs(float(prev_daily["high"]) - float(prev_daily["low"])))
        pivots = compute_fibonacci_pivots(prev_daily["high"], prev_daily["low"], prev_close)

        vwap_day_bars = compute_vwap_with_angle(day_bars)

        # Stage 1: Find the first completed 1H candle (09:15..14:15) passing all 14 Daily + 1H rules
        signal_idx: Optional[int] = None
        signal_time: Optional[str] = None
        for i, bar in enumerate(vwap_day_bars):
            if bar["hhmm"] < "09:15" or bar["hhmm"] >= "15:15":
                continue

            global_h_idx = ts_to_h_idx.get(bar["ts"], -1)
            if global_h_idx < 21:
                continue

            # O(1) fast pre-filter on 1H SMA(20), 1H RSI(14), and 5-bar highs/lows
            h_cur = hourly_enriched_full[global_h_idx]
            if h_cur["sma"] is None or h_cur["rsi"] is None:
                continue
            h_close = float(h_cur["close"])
            if is_bullish:
                if h_close <= float(h_cur["sma"]) or float(h_cur["rsi"]) <= 60.0:
                    continue
                if any(h_close <= float(hourly_enriched_full[global_h_idx - k]["high"]) for k in range(1, 6)):
                    continue
            else:
                if h_close >= float(h_cur["sma"]) or float(h_cur["rsi"]) >= 40.0:
                    continue
                if any(h_close >= float(hourly_enriched_full[global_h_idx - k]["low"]) for k in range(1, 6)):
                    continue

            h_enr_slice = hourly_enriched_full[max(0, global_h_idx - 25) : global_h_idx + 1]
            d_slice = [dict(b) for b in prev_daily_window]
            d_slice.append({**bar, "date": day})
            d_enr = enrich_bars(d_slice, 20, 14)

            snap = evaluate_rule_snapshot(d_enr, h_enr_slice, mode, DEFAULT_ENABLED_RULES)
            if snap and snap["allPassed"]:
                signal_idx = i
                signal_time = bar["hhmm"]
                break

        if signal_idx is None:
            continue

        # Stage 2: On subsequent 1H bars (j > signal_idx, before 15:15), wait for VWAP pullback & angle
        for j in range(signal_idx + 1, len(vwap_day_bars)):
            ebar = vwap_day_bars[j]
            prev_bar = vwap_day_bars[j - 1]
            if ebar["hhmm"] >= "15:15":
                break

            # Use prior completed 1H bar's VWAP slope angle (causal, zero lookahead)
            prev_angle = float(prev_bar["vwapAngleDeg"])
            if require_vwap_angle:
                if is_bullish and prev_angle < 45.0:
                    continue
                if not is_bullish and prev_angle > -45.0:
                    continue

            bar_low = float(ebar["low"])
            bar_high = float(ebar["high"])
            bar_vwap = float(ebar["vwap"])

            if require_vwap_touch:
                # Strict intra-bar VWAP touch (no tolerance bottom-tick clamping bias)
                if not (bar_low <= bar_vwap <= bar_high):
                    continue
                entry_price = round(bar_vwap, 2)
            else:
                entry_price = round(float(ebar["open"]), 2)

            if entry_price <= 0:
                continue

            if require_move_150 and prev_close > 0:
                spot_chg_pct = ((entry_price - prev_close) / prev_close) * 100.0
                if is_bullish and spot_chg_pct < 1.5:
                    continue
                if not is_bullish and spot_chg_pct > -1.5:
                    continue

            entry_time = ebar["hhmm"]
            entry_angle = prev_angle

            # Side-safe Fib Pivot & VWAP Stop-Loss + Full Fib Target Ladder (>= 0.6% room)
            if is_bullish:
                sup_candidates = [
                    (name, val)
                    for name, val in [
                        ("S3", pivots["s3"]),
                        ("S2", pivots["s2"]),
                        ("S1", pivots["s1"]),
                        ("PP", pivots["pp"]),
                        ("R1", pivots["r1"]),
                        ("R2", pivots["r2"]),
                        ("R3", pivots["r3"]),
                    ]
                    if val <= entry_price * 1.001
                ]
                sup_name, sup_val = (
                    max(sup_candidates, key=lambda kv: kv[1]) if sup_candidates else (None, None)
                )
                use_sup_sl = sup_val is not None and ((entry_price - sup_val) / entry_price) <= 0.008
                sup_tag = (
                    f"Dual {sup_name} ₹{sup_val:.1f}"
                    if use_sup_sl and sup_val is not None
                    else (f"Sup {sup_name} ₹{sup_val:.1f}" if sup_val is not None else "VWAP Support")
                )

                next_targets = [
                    val
                    for _, val in [
                        ("S3", pivots["s3"]),
                        ("S2", pivots["s2"]),
                        ("S1", pivots["s1"]),
                        ("PP", pivots["pp"]),
                        ("R1", pivots["r1"]),
                        ("R2", pivots["r2"]),
                        ("R3", pivots["r3"]),
                        ("R4", round(pivots["pp"] + 1.618 * rng_est, 2)),
                    ]
                    if val >= entry_price * 1.006
                ]
                target_price = next_targets[0] if next_targets else round(entry_price * 1.015, 2)
                sl_entry_bar = min(bar_vwap, sup_val) if (use_sup_sl and sup_val is not None) else bar_vwap
            else:
                res_candidates = [
                    (name, val)
                    for name, val in [
                        ("R3", pivots["r3"]),
                        ("R2", pivots["r2"]),
                        ("R1", pivots["r1"]),
                        ("PP", pivots["pp"]),
                        ("S1", pivots["s1"]),
                        ("S2", pivots["s2"]),
                        ("S3", pivots["s3"]),
                    ]
                    if val >= entry_price * 0.999
                ]
                res_name, res_val = (
                    min(res_candidates, key=lambda kv: kv[1]) if res_candidates else (None, None)
                )
                use_res_sl = res_val is not None and ((res_val - entry_price) / entry_price) <= 0.008
                sup_tag = (
                    f"Dual {res_name} ₹{res_val:.1f}"
                    if use_res_sl and res_val is not None
                    else (f"Res {res_name} ₹{res_val:.1f}" if res_val is not None else "VWAP Resist")
                )

                next_targets = [
                    val
                    for _, val in [
                        ("R3", pivots["r3"]),
                        ("R2", pivots["r2"]),
                        ("R1", pivots["r1"]),
                        ("PP", pivots["pp"]),
                        ("S1", pivots["s1"]),
                        ("S2", pivots["s2"]),
                        ("S3", pivots["s3"]),
                        ("S4", round(pivots["pp"] - 1.618 * rng_est, 2)),
                    ]
                    if val <= entry_price * 0.994
                ]
                target_price = next_targets[0] if next_targets else round(entry_price * 0.985, 2)
                sl_entry_bar = max(bar_vwap, res_val) if (use_res_sl and res_val is not None) else bar_vwap

            pivot_ref = f"{sup_tag} · Sig {signal_time}"

            # Check entry bar close against SL honestly, then subsequent 1H bars of the session
            exit_price = float(vwap_day_bars[-1]["close"])
            exit_time = vwap_day_bars[-1]["hhmm"]
            exit_reason = "EOD Close (15:15)"

            ebar_close = float(ebar["close"])
            if is_bullish and ebar_close < sl_entry_bar:
                exit_price = ebar_close
                exit_time = ebar["hhmm"]
                exit_reason = "1H Close < VWAP/Pivot SL"
            elif (not is_bullish) and ebar_close > sl_entry_bar:
                exit_price = ebar_close
                exit_time = ebar["hhmm"]
                exit_reason = "1H Close > VWAP/Pivot SL"
            else:
                for fut_bar in vwap_day_bars[j + 1 :]:
                    fut_vwap = float(fut_bar["vwap"])
                    fut_close = float(fut_bar["close"])
                    if is_bullish:
                        if float(fut_bar["high"]) >= target_price:
                            exit_price = round(target_price, 2)
                            exit_time = fut_bar["hhmm"]
                            exit_reason = "Fib Pivot Target"
                            break
                        sl_floor = min(fut_vwap, sup_val) if (use_sup_sl and sup_val is not None) else fut_vwap
                        if fut_close < sl_floor:
                            exit_price = fut_close
                            exit_time = fut_bar["hhmm"]
                            exit_reason = "1H Close < VWAP/Pivot SL"
                            break
                    else:
                        if float(fut_bar["low"]) <= target_price:
                            exit_price = round(target_price, 2)
                            exit_time = fut_bar["hhmm"]
                            exit_reason = "Fib Pivot Target"
                            break
                        sl_ceil = max(fut_vwap, res_val) if (use_res_sl and res_val is not None) else fut_vwap
                        if fut_close > sl_ceil:
                            exit_price = fut_close
                            exit_time = fut_bar["hhmm"]
                            exit_reason = "1H Close > VWAP/Pivot SL"
                            break

            raw_ret = ((exit_price - entry_price) / entry_price) * 100.0
            pnl_pct = round(raw_ret if is_bullish else -raw_ret, 2)
            pnl_pts = round((exit_price - entry_price) if is_bullish else (entry_price - exit_price), 2)
            lot_sz = get_nse_lot_size(symbol, entry_price)
            pnl_val = round(pnl_pts * lot_sz, 2)

            trades.append(
                {
                    "date": day,
                    "symbol": display_name(symbol),
                    "mode": mode,
                    "entryTime": entry_time,
                    "entryPrice": round(entry_price, 2),
                    "vwapAtEntry": round(bar_vwap, 2),
                    "vwapAngleDeg": entry_angle,
                    "pivotRef": pivot_ref,
                    "targetPrice": round(target_price, 2),
                    "exitTime": exit_time,
                    "exitPrice": round(exit_price, 2),
                    "lotSize": lot_sz,
                    "pnlPoints": pnl_pts,
                    "pnlPct": pnl_pct,
                    "pnlValue": pnl_val,
                    "exitReason": exit_reason,
                }
            )
            break

    return trades


def _backtest_bearish_futures_symbol(
    symbol: str,
    min_close: float,
    min_volume: int,
    require_vwap_sl: bool,
    use_cache: bool,
    require_move_150: bool = False,
) -> List[Dict[str, Any]]:
    daily_bars = fetch_yahoo_bars(symbol, "1d", "2y", use_cache=use_cache)
    weekly_raw = fetch_yahoo_bars(symbol, "1wk", "2y", use_cache=use_cache)
    bars_15m = fetch_groww_cash_15m_1y(symbol, use_cache=use_cache, ttl_seconds=3600)
    if not bars_15m or len(bars_15m) < 60:
        bars_15m = fetch_yahoo_bars(symbol, "15m", "60d", use_cache=use_cache)
    if not daily_bars or len(daily_bars) < 20 or not weekly_raw or len(weekly_raw) < 10 or not bars_15m or len(bars_15m) < 60:
        return []

    weekly_by_date: Dict[str, Dict[str, Any]] = {}
    for wb in weekly_raw:
        if wb["close"] > 0 and wb["high"] > 0:
            weekly_by_date[wb["date"]] = wb
    weekly_bars = [weekly_by_date[k] for k in sorted(weekly_by_date.keys())]
    if len(weekly_bars) < 10:
        return []

    cutoff_date = (datetime.now(IST_TZ) - timedelta(days=365)).strftime("%Y-%m-%d")

    daily_by_date = {b["date"]: b for b in daily_bars}
    dates_ordered: List[str] = []
    by_date: Dict[str, List[Dict[str, Any]]] = {}
    for b15 in bars_15m:
        if not ("09:15" <= str(b15.get("hhmm", "")) <= "15:15"):
            continue
        d = b15["date"]
        if d not in by_date:
            dates_ordered.append(d)
            by_date[d] = []
        by_date[d].append(b15)

    trades: List[Dict[str, Any]] = []
    d_ptr = 0
    d_len = len(daily_bars)
    w_ptr = 0
    w_len = len(weekly_bars)

    for day in dates_ordered:
        if day < cutoff_date:
            continue
        day_bars = sorted(by_date[day], key=lambda x: (str(x.get("hhmm", "")), int(x.get("ts") or 0)))
        if len(day_bars) < 4 or day_bars[0].get("hhmm") != "09:15":
            continue

        while d_ptr < d_len and daily_bars[d_ptr]["date"] < day:
            d_ptr += 1
        if d_ptr < 12:
            continue
        prev_daily_window = daily_bars[max(0, d_ptr - 40) : d_ptr]
        d_prev = prev_daily_window[-1]
        prev_close = float(d_prev["close"])

        day_daily = daily_by_date.get(day)
        day_vol = int(day_daily["volume"]) if day_daily else sum(int(b.get("volume", 0)) for b in day_bars)
        if day_vol < min_volume:
            continue

        while w_ptr < w_len and weekly_bars[w_ptr]["date"] <= day:
            w_ptr += 1
        if w_ptr < 8:
            continue
        w_window = weekly_bars[max(0, w_ptr - 40) : w_ptr]

        try:
            day_dt = datetime.strptime(day, "%Y-%m-%d").date()
            last_w_dt = datetime.strptime(w_window[-1]["date"], "%Y-%m-%d").date()
            same_week = (day_dt - last_w_dt).days < 7
        except Exception:
            same_week = False

        vwap_day_bars = compute_vwap_with_angle(day_bars)
        first_15m_bar = vwap_day_bars[0]
        first_15m_low = round(float(first_15m_bar["low"]), 2)
        first_15m_high = round(float(first_15m_bar["high"]), 2)
        if first_15m_high <= first_15m_low:
            continue

        d_prev_closes = [float(b["close"]) for b in prev_daily_window]
        w_base_closes = [float(wb["close"]) for wb in w_window]

        running_low = float(first_15m_low)
        for i in range(1, len(vwap_day_bars)):
            bar = vwap_day_bars[i]
            running_low = min(running_low, float(bar["low"]))
            if bar["hhmm"] < "09:30" or bar["hhmm"] >= "15:15":
                continue

            # Trigger: 1st 15-min candle (09:15-09:30) Low break
            if float(bar["low"]) >= first_15m_low:
                continue

            entry_price = round(min(float(bar["open"]), first_15m_low), 2)
            bar_close = float(bar["close"])
            if entry_price < min_close or bar_close < min_close:
                continue

            if require_move_150 and prev_close > 0:
                spot_chg_pct = ((bar_close - prev_close) / prev_close) * 100.0
                if spot_chg_pct > -1.5:
                    continue

            # Bearish Futures Rule 1 & 2: Daily Low < Prev Day Low and Close < Prev Day Close
            if not (running_low < float(d_prev["low"]) and bar_close < prev_close):
                continue

            # Bearish Futures Rule 3: Daily EMA(4) < Daily EMA(7)
            d_closes = d_prev_closes + [bar_close]
            d_ema4 = compute_ema_series(d_closes, 4)[-1]
            d_ema7 = compute_ema_series(d_closes, 7)[-1]
            if d_ema4 is None or d_ema7 is None or d_ema4 >= d_ema7:
                continue

            # Bearish Futures Rule 4: Weekly EMA(4) < Weekly EMA(7)
            w_closes = list(w_base_closes)
            if same_week and w_closes:
                w_closes[-1] = bar_close
            else:
                w_closes.append(bar_close)
            w_ema4 = compute_ema_series(w_closes, 4)[-1]
            w_ema7 = compute_ema_series(w_closes, 7)[-1]
            if w_ema4 is None or w_ema7 is None or w_ema4 >= w_ema7:
                continue

            sl_price = round(first_15m_high, 2)
            risk = round(sl_price - entry_price, 2)
            if risk < 0.05:
                continue

            # Targets 1:3 & Trailing SL rules:
            # T1 (1:1) hit -> SL moves to Entry (0R)
            # T2 (1:2) met -> SL moves to Target 1 (1R)
            # T3 (1:3) reached -> SL moves to 2.5R
            t1 = round(entry_price - 1.0 * risk, 2)
            t2 = round(entry_price - 2.0 * risk, 2)
            t3 = round(entry_price - 3.0 * risk, 2)
            tsl_25 = round(entry_price - 2.5 * risk, 2)

            active_sl = sl_price
            tsl_stage = 0
            exit_price = float(vwap_day_bars[-1]["close"])
            exit_time = vwap_day_bars[-1]["hhmm"]
            exit_reason: Optional[str] = None

            for fut_bar in vwap_day_bars[i + 1 :]:
                f_high = float(fut_bar["high"])
                f_low = float(fut_bar["low"])
                f_open = float(fut_bar["open"])

                # Conservative check: SL / active TSL hit first on subsequent 15m bars
                if f_high >= active_sl:
                    exit_price = round(max(f_open, active_sl), 2)
                    exit_time = fut_bar["hhmm"]
                    if tsl_stage == 0:
                        exit_reason = "1st 15m High SL"
                    elif tsl_stage == 1:
                        exit_reason = "Entry BE TSL (T1 Hit)"
                    elif tsl_stage == 2:
                        exit_reason = "T1 (1:1) TSL (T2 Hit)"
                    else:
                        exit_reason = "2.5R TSL (T3 Hit)"
                    break

                if tsl_stage < 1 and f_low <= t1:
                    tsl_stage = 1
                    active_sl = entry_price
                if tsl_stage < 2 and f_low <= t2:
                    tsl_stage = 2
                    active_sl = t1
                if tsl_stage < 3 and f_low <= t3:
                    tsl_stage = 3
                    active_sl = tsl_25

            if exit_reason is None:
                if tsl_stage == 3:
                    exit_reason = "EOD Close (T3 → 2.5R TSL)"
                elif tsl_stage == 2:
                    exit_reason = "EOD Close (T2 → T1 TSL)"
                elif tsl_stage == 1:
                    exit_reason = "EOD Close (T1 → BE TSL)"
                else:
                    exit_reason = "EOD Close (15:15)"

            pnl_pts = round(entry_price - exit_price, 2)
            pnl_pct = round((pnl_pts / entry_price) * 100.0, 2)
            lot_sz = get_nse_lot_size(symbol, entry_price)
            pnl_val = round(pnl_pts * lot_sz, 2)
            trades.append(
                {
                    "date": day,
                    "symbol": display_name(symbol),
                    "mode": "bearish",
                    "entryTime": bar["hhmm"],
                    "entryPrice": round(entry_price, 2),
                    "stopLossPrice": sl_price,
                    "vwapAtEntry": round(float(bar["vwap"]), 2),
                    "vwapAngleDeg": round(float(bar["vwapAngleDeg"]), 1),
                    "pivotRef": f"15m L ₹{first_15m_low:.1f} / H ₹{sl_price:.1f}",
                    "targetPrice": round(t3, 2),
                    "target1Price": t1,
                    "target2Price": t2,
                    "target3Price": t3,
                    "tsl25Price": tsl_25,
                    "exitTime": exit_time,
                    "exitPrice": round(exit_price, 2),
                    "lotSize": lot_sz,
                    "pnlPoints": pnl_pts,
                    "pnlPct": pnl_pct,
                    "pnlValue": pnl_val,
                    "exitReason": exit_reason,
                }
            )
            break

    return trades



def run_backtest(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    strategy = "bearish_futures" if str(cfg.get("strategy", "fno_scanner")).lower() == "bearish_futures" else "fno_scanner"
    mode = "bearish" if (strategy == "bearish_futures" or str(cfg.get("mode", "bullish")).lower() == "bearish") else "bullish"
    universe_id = str(cfg.get("universe", "nifty50_fno"))
    custom_symbols = cfg.get("customSymbols") or []
    require_vwap_angle = bool(cfg.get("requireVwapAngle", True))
    require_vwap_touch = bool(cfg.get("requireVwapTouch", True))
    require_vwap_sl = bool(cfg.get("requireVwapSl", True))
    require_move_150 = bool(cfg.get("requireMove150", False))
    try:
        min_close = max(1.0, float(cfg.get("minClose", 100.0)))
    except (TypeError, ValueError):
        min_close = 100.0
    try:
        min_volume = max(0, int(cfg.get("minVolume", 500000)))
    except (TypeError, ValueError):
        min_volume = 500000
    use_cache = not bool(cfg.get("forceRefresh", False))

    if strategy == "bearish_futures":
        bf_uid = "all_futures" if universe_id == "all_nse_fno" else universe_id
        universe_label, targets = build_bearish_futures_universe(bf_uid, custom_symbols, use_cache=use_cache)
    else:
        universe_label, targets = build_universe(universe_id, custom_symbols)

    # Warm NSE F&O lot size map once before spawning worker threads
    fetch_live_nse_fno_lot_map(use_cache=use_cache)

    all_trades: List[Dict[str, Any]] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        if strategy == "bearish_futures":
            futs = [
                pool.submit(
                    _backtest_bearish_futures_symbol,
                    sym,
                    min_close,
                    min_volume,
                    require_vwap_sl,
                    use_cache,
                    require_move_150,
                )
                for sym, _ in targets
            ]
        else:
            futs = [
                pool.submit(
                    _backtest_single_symbol,
                    sym,
                    mode,
                    require_vwap_angle,
                    require_vwap_touch,
                    use_cache,
                    require_move_150,
                )
                for sym, _ in targets
            ]
        for fut in concurrent.futures.as_completed(futs):
            try:
                all_trades.extend(fut.result())
            except Exception:
                pass

    all_trades.sort(key=lambda t: (t["date"], t["entryTime"], t["symbol"]), reverse=True)

    total_trades = len(all_trades)
    wins = [t["pnlPct"] for t in all_trades if t["pnlPct"] > 0]
    losses = [t["pnlPct"] for t in all_trades if t["pnlPct"] <= 0]

    win_rate = round((len(wins) / total_trades) * 100.0, 1) if total_trades > 0 else 0.0
    total_return_pct = round(sum(t["pnlPct"] for t in all_trades), 2)
    avg_win = round(sum(wins) / len(wins), 2) if wins else 0.0
    avg_loss = round(sum(losses) / len(losses), 2) if losses else 0.0
    gross_profit = sum(wins)
    gross_loss = abs(sum(losses))
    profit_factor = round(gross_profit / gross_loss, 2) if gross_loss > 0 else (round(gross_profit, 2) if gross_profit > 0 else 0.0)

    win_vals = [float(t.get("pnlValue") or 0.0) for t in all_trades if float(t.get("pnlValue") or 0.0) > 0]
    loss_vals = [float(t.get("pnlValue") or 0.0) for t in all_trades if float(t.get("pnlValue") or 0.0) < 0]
    total_profit_val = round(sum(win_vals), 2)
    total_loss_val = round(abs(sum(loss_vals)), 2)
    net_pnl_val = round(sum(float(t.get("pnlValue") or 0.0) for t in all_trades), 2)
    avg_win_val = round(sum(win_vals) / len(win_vals), 2) if win_vals else 0.0
    avg_loss_val = round(sum(loss_vals) / len(loss_vals), 2) if loss_vals else 0.0

    # Chronological equity drawdown + Monthly & Yearly breakdown
    chrono = list(reversed(all_trades))
    equity = 0.0
    peak = 0.0
    max_dd = 0.0
    eq_val = 0.0
    peak_val = 0.0
    max_dd_val = 0.0

    monthly_buckets: Dict[str, List[Dict[str, Any]]] = {}
    yearly_buckets: Dict[str, List[Dict[str, Any]]] = {}

    for t in chrono:
        equity += t["pnlPct"]
        if equity > peak:
            peak = equity
        dd = peak - equity
        if dd > max_dd:
            max_dd = dd

        eq_val += float(t.get("pnlValue") or 0.0)
        if eq_val > peak_val:
            peak_val = eq_val
        dd_v = peak_val - eq_val
        if dd_v > max_dd_val:
            max_dd_val = dd_v

        d_str = str(t.get("date") or "")
        ym = d_str[:7]
        yr = d_str[:4]
        if len(ym) == 7:
            monthly_buckets.setdefault(ym, []).append(t)
        if len(yr) == 4:
            yearly_buckets.setdefault(yr, []).append(t)

    monthly_breakdown: List[Dict[str, Any]] = []
    for ym in sorted(monthly_buckets.keys()):
        m_trades = monthly_buckets[ym]
        m_wins = sum(1 for t in m_trades if float(t.get("pnlPct") or 0.0) > 0)
        m_losses = len(m_trades) - m_wins
        m_vals = [float(t.get("pnlValue") or 0.0) for t in m_trades]
        m_profit = sum(v for v in m_vals if v > 0)
        m_loss = abs(sum(v for v in m_vals if v < 0))
        m_net = sum(m_vals)
        try:
            m_label = datetime.strptime(ym + "-01", "%Y-%m-%d").strftime("%b %Y")
        except Exception:
            m_label = ym
        monthly_breakdown.append(
            {
                "month": ym,
                "label": m_label,
                "trades": len(m_trades),
                "wins": m_wins,
                "losses": m_losses,
                "winRatePct": round((m_wins / len(m_trades)) * 100.0, 1) if m_trades else 0.0,
                "returnPct": round(sum(float(t.get("pnlPct") or 0.0) for t in m_trades), 2),
                "profitValue": round(m_profit, 2),
                "lossValue": round(m_loss, 2),
                "netPnlValue": round(m_net, 2),
            }
        )

    yearly_breakdown: List[Dict[str, Any]] = []
    for yr in sorted(yearly_buckets.keys()):
        y_trades = yearly_buckets[yr]
        y_wins = sum(1 for t in y_trades if float(t.get("pnlPct") or 0.0) > 0)
        y_losses = len(y_trades) - y_wins
        y_vals = [float(t.get("pnlValue") or 0.0) for t in y_trades]
        y_profit = sum(v for v in y_vals if v > 0)
        y_loss = abs(sum(v for v in y_vals if v < 0))
        y_net = sum(y_vals)
        yearly_breakdown.append(
            {
                "year": yr,
                "label": yr,
                "trades": len(y_trades),
                "wins": y_wins,
                "losses": y_losses,
                "winRatePct": round((y_wins / len(y_trades)) * 100.0, 1) if y_trades else 0.0,
                "returnPct": round(sum(float(t.get("pnlPct") or 0.0) for t in y_trades), 2),
                "profitValue": round(y_profit, 2),
                "lossValue": round(y_loss, 2),
                "netPnlValue": round(y_net, 2),
            }
        )

    end_date_str = datetime.now(IST_TZ).strftime("%Y-%m-%d")
    start_date_str = (datetime.now(IST_TZ) - timedelta(days=365)).strftime("%Y-%m-%d")
    move_tag = " · ±1.50% Move Filter" if require_move_150 else ""

    return {
        "strategy": strategy,
        "mode": mode,
        "universeLabel": universe_label,
        "windowNote": (
            f"Last 1 Year ({start_date_str} to {end_date_str}) · Bearish Futures 15m (1st 15m Low Break · 15m High SL · 1:3 & 2.5R TSL){move_tag}"
            if strategy == "bearish_futures"
            else f"Last 1 Year ({start_date_str} to {end_date_str}) · 1H Signal (09:15–14:15) -> VWAP Pullback Entry{move_tag}"
        ),
        "requireVwapAngle": require_vwap_angle,
        "requireVwapTouch": require_vwap_touch,
        "requireVwapSl": require_vwap_sl,
        "requireMove150": require_move_150,
        "totalTrades": total_trades,
        "wins": len(wins),
        "losses": len(losses),
        "winRatePct": win_rate,
        "totalReturnPct": total_return_pct,
        "avgWinPct": avg_win,
        "avgLossPct": avg_loss,
        "profitFactor": profit_factor,
        "maxDrawdownPct": round(max_dd, 2),
        "totalProfitValue": total_profit_val,
        "totalLossValue": total_loss_val,
        "netPnlValue": net_pnl_val,
        "avgWinValue": avg_win_val,
        "avgLossValue": avg_loss_val,
        "maxDrawdownValue": round(max_dd_val, 2),
        "monthlyBreakdown": monthly_breakdown,
        "yearlyBreakdown": yearly_breakdown,
        "durationMs": int((time.time() - start) * 1000),
        "trades": all_trades,
    }


def get_market_status(
    use_cache: bool = True,
    fallback_date: Optional[str] = None,
    fallback_bar_time: Optional[str] = None,
) -> Dict[str, str]:
    now_ist = datetime.now(IST_TZ)
    today_ist = now_ist.strftime("%Y-%m-%d")
    mins = now_ist.hour * 60 + now_ist.minute

    last_date = fallback_date or today_ist
    last_bar_time = fallback_bar_time or f"{last_date} 15:15"
    if fallback_date is None:
        nsei_hourly = fetch_yahoo_bars("^NSEI", "1h", "10d", use_cache=use_cache)
        if nsei_hourly:
            last_date = nsei_hourly[-1]["date"]
            last_bar_time = nsei_hourly[-1]["time"]

    is_live = (
        last_date == today_ist
        and now_ist.weekday() < 5
        and (9 * 60 + 15) <= mins <= (15 * 60 + 30)
    )
    return {
        "marketStatus": "LIVE" if is_live else "CLOSED",
        "lastTradingDate": last_date,
        "lastTradingBarTime": last_bar_time,
        "todayIstDate": today_ist,
    }


def run_scan(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    mode = "bearish" if str(cfg.get("mode", "bullish")).lower() == "bearish" else "bullish"
    universe_id = str(cfg.get("universe", "all_nse_fno"))
    custom_symbols = cfg.get("customSymbols") or []
    candle_slot = str(cfg.get("candleSlot", "latest"))
    use_cache = not bool(cfg.get("forceRefresh", False))

    enabled_rules = {**DEFAULT_ENABLED_RULES, **(cfg.get("enabledRules") or {})}

    universe_label, targets = build_universe(universe_id, custom_symbols)
    matched_results: List[Dict[str, Any]] = []
    all_hour_candidates: List[Dict[str, Any]] = []

    market_info = get_market_status(use_cache=use_cache)
    expected_dates = _get_recent_nse_trading_dates(use_cache=use_cache)
    sector_summary = fetch_sector_rankings(candle_slot, use_cache=use_cache)

    max_workers = min(6, max(2, len(targets)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        future_map = {
            pool.submit(_evaluate_symbol_impl, sym, sec, mode, enabled_rules, candle_slot, use_cache, True, expected_dates): sym
            for sym, sec in targets
        }
        for fut in concurrent.futures.as_completed(future_map):
            try:
                res, all_cand = fut.result()
                if res is not None:
                    res["sectorConfirmation"] = compute_sector_confirmation(
                        res["symbol"], res["sector"], mode, sector_summary
                    )
                    matched_results.append(res)
                if all_cand is not None:
                    all_cand["sectorConfirmation"] = compute_sector_confirmation(
                        all_cand["symbol"], all_cand["sector"], mode, sector_summary
                    )
                    all_hour_candidates.append(all_cand)
            except Exception:
                pass

    if mode == "bullish":
        matched_results.sort(
            key=lambda r: (
                -int(r["sectorConfirmation"]["confirmed"]),
                -r["hourly"]["rsi"],
                -r["daily"]["rsi"],
                r["displaySymbol"],
            )
        )
    else:
        matched_results.sort(
            key=lambda r: (
                -int(r["sectorConfirmation"]["confirmed"]),
                r["hourly"]["rsi"],
                r["daily"]["rsi"],
                r["displaySymbol"],
            )
        )

    all_hour_candidates.sort(
        key=lambda c: (
            str(c.get("signalSlot") or "99:99"),
            -int((c.get("sectorConfirmation") or {}).get("confirmed", False)),
            c["displaySymbol"],
        )
    )

    elapsed_ms = int((time.time() - start) * 1000)
    last_trading_date = market_info["lastTradingDate"]
    fallback_candle_time = (
        market_info["lastTradingBarTime"]
        if candle_slot == "latest"
        else f"{last_trading_date} {candle_slot}"
    )
    last_candle_time = matched_results[0]["lastBarTime"] if matched_results else fallback_candle_time

    return {
        "scannedAt": datetime.now(timezone.utc).isoformat(),
        "mode": mode,
        "candleSlot": candle_slot,
        "lastCandleTime": last_candle_time,
        "marketStatus": market_info["marketStatus"],
        "lastTradingDate": last_trading_date,
        "lastTradingBarTime": market_info["lastTradingBarTime"],
        "universeId": universe_id,
        "universeLabel": universe_label,
        "matchedCount": len(matched_results),
        "durationMs": elapsed_ms,
        "enabledRules": enabled_rules,
        "rulesMeta": get_rules_meta(mode),
        "sectorSummary": sector_summary,
        "results": matched_results,
        "allHourCandidates": all_hour_candidates,
    }


def run_entry_alerts(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    default_src = str(cfg.get("source") or "fno_scanner")
    if default_src not in ("fno_scanner", "bearish_futures", "both"):
        default_src = "fno_scanner"
    default_mode = "bearish" if (str(cfg.get("mode", "")).lower() == "bearish" or (not cfg.get("mode") and default_src == "bearish_futures")) else "bullish"
    raw_items = cfg.get("items") or []
    raw_symbols = cfg.get("symbols") or []
    use_cache = not bool(cfg.get("forceRefresh", False))
    live_poll = bool(cfg.get("livePoll", False))

    tasks: List[Dict[str, Any]] = []
    seen_keys = set()

    default_signal_slot = str(cfg.get("signalSlot") or "09:15")
    if isinstance(raw_items, list) and len(raw_items) > 0:
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            ns = normalize_symbol(str(item.get("symbol", "")))
            if not ns:
                continue
            item_mode = "bearish" if str(item.get("mode", default_mode)).lower() == "bearish" else "bullish"
            src = str(item.get("source", "fno_scanner"))
            if src not in ("fno_scanner", "bearish_futures", "both"):
                src = "fno_scanner"
            default_sk = "pe_atm" if src == "bearish_futures" else ("ce_next" if item_mode == "bullish" else "pe_next")
            sk = str(item.get("strikeKey") or default_sk)
            if sk not in ("ce_next", "pe_next", "ce_atm", "pe_atm"):
                sk = default_sk
            dedup_key = f"{ns}|{src}|{sk}"
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)
            tasks.append({
                "symbol": ns,
                "mode": item_mode,
                "source": src,
                "strikeKey": sk,
                "signalSlot": str(item.get("signalSlot") or default_signal_slot),
                "matchedSlots": item.get("matchedSlots") if isinstance(item.get("matchedSlots"), list) else None,
                "prevDailyLow": item.get("prevDailyLow"),
                "spotLowBrokenAt": item.get("spotLowBrokenAt"),
                "spotLowBroken": bool(item.get("spotLowBroken", False)),
            })
    else:
        default_sk = "pe_atm" if default_src == "bearish_futures" else ("ce_next" if default_mode == "bullish" else "pe_next")
        for s in raw_symbols:
            ns = normalize_symbol(str(s))
            if ns and ns not in seen_keys:
                seen_keys.add(ns)
                tasks.append({
                    "symbol": ns,
                    "mode": default_mode,
                    "source": default_src,
                    "strikeKey": default_sk,
                    "signalSlot": default_signal_slot,
                    "matchedSlots": None,
                    "prevDailyLow": None,
                    "spotLowBrokenAt": None,
                    "spotLowBroken": False,
                })

    alerts: List[Dict[str, Any]] = []
    if tasks:
        def _eval_one(task: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            sym = task["symbol"]
            mode = task["mode"]
            strike_key = task["strikeKey"]
            src = task["source"]
            task_signal_slot = str(task.get("signalSlot") or default_signal_slot)
            source_label = (
                "F&O + Bearish Futures"
                if src == "both"
                else ("Bearish Futures" if src == "bearish_futures" else "F&O Scanner")
            )
            try:
                setup = evaluate_hourly_vwap_pivot(
                    sym,
                    mode=mode,
                    use_cache=use_cache,
                    live_poll=live_poll,
                    signal_slot=task_signal_slot,
                    target_strike_key=strike_key if src in ("fno_scanner", "bearish_futures") else None,
                )
                if src != "bearish_futures" and not setup.get("optionsAvailable", True):
                    return None
                oc = (setup.get("optionCharts") or {}).get(strike_key)
                if not oc:
                    return None
                opt_entry = float(oc.get("vwapEntry", oc["entryPremium"]))
                first_low = float(oc["firstCandleLow"])
                lot_size = int(oc["lotSize"])
                risk_per_unit = round(max(0.0, opt_entry - first_low), 2)
                targets = oc.get("targets") or []
                t1 = targets[0] if len(targets) >= 1 else None
                t3 = targets[-1] if targets else None
                t1_price = float(t1["price"]) if t1 else float(oc["target1Premium"])
                t1_profit = round(max(0.0, t1_price - opt_entry) * lot_size, 2)
                t3_price = float(t3["price"]) if t3 else t1_price
                t3_profit = round(max(0.0, t3_price - opt_entry) * lot_size, 2)

                opt_hit_at = oc.get("vwapHitAt")
                opt_trig_src = oc.get("triggerSource")
                spot_candle_info = setup.get("candle1015") or {}
                spot_vwap_hit_at = spot_candle_info.get("vwapHitAt")
                spot_trig_src = spot_candle_info.get("triggerSource")

                # F&O Scanner entry requires ALL Option Chart + Stock Move conditions:
                # 1) Post-signal Option VWAP or Fib Support Pivot touch,
                # 2) Option VWAP >= 45 degree slope,
                # 3) Option 09:15 Low SL and Spot SL intact,
                # 4) Stock move >= +1.50% (Bullish) or <= -1.50% (Bearish).
                spot_chg_pct = float(setup.get("spotChangePct") or 0.0)
                move_150_ok = _passes_entry_move_150(spot_chg_pct, mode)
                touched_vwap = bool(opt_hit_at)
                vwap_hit_at = str(opt_hit_at) if opt_hit_at else None
                trigger_source = str(opt_trig_src or "Option VWAP") if opt_hit_at else None
                opt_ang_passed = bool(oc.get("vwapAngle45Passed"))
                opt_sl_intact = bool(oc.get("slIntact", True))
                spot_sl_broken = bool((setup.get("spotStopLoss") or {}).get("brokenOnLastClose", False))
                opt_buy_ready_strict = bool(oc.get("optionBuyReady")) and not spot_sl_broken and move_150_ok

                bars_1h = setup.get("bars") or []
                first_15m_low: Optional[float] = None
                first_15m_high: Optional[float] = None
                first_15m_low_broken = False
                first_15m_low_broken_at: Optional[str] = None
                opt_first_15m_high: Optional[float] = None
                opt_first_15m_low: Optional[float] = None
                opt_first_15m_high_broken = False
                opt_first_15m_high_broken_at: Optional[str] = None
                post_cross_spot_bars: List[Dict[str, Any]] = []
                hv_val = float(setup.get("hvPct", 28.0)) / 100.0
                if src == "bearish_futures":
                    bf_cross = _detect_bearish_15m_cross(
                        sym=sym,
                        sess_date=setup["sessionDate"],
                        bars_1h=bars_1h,
                        use_cache=use_cache,
                        live_poll=live_poll,
                        pe_atm=oc,
                        hv=hv_val,
                    )
                    first_15m_low = bf_cross["first15mLow"]
                    first_15m_high = bf_cross["first15mHigh"]
                    first_15m_low_broken = bf_cross["first15mLowBroken"]
                    first_15m_low_broken_at = bf_cross["first15mLowBrokenAt"]
                    opt_first_15m_high = bf_cross["optFirst15mHigh"]
                    opt_first_15m_low = bf_cross["optFirst15mLow"]
                    opt_first_15m_high_broken = bf_cross["optFirst15mHighBroken"]
                    opt_first_15m_high_broken_at = bf_cross["optFirst15mHighBrokenAt"]
                    post_cross_spot_bars = bf_cross.get("postCrossSpotBars") or []
                    bf_entry_trigger = bf_cross["entryTrigger"]
                    bf_entry_at = bf_cross["entryTriggeredAt"]
                    triggered = bool(bf_cross["entryReady"] and move_150_ok)
                    if bf_cross["entryReady"]:
                        vwap_hit_at = bf_entry_at
                        trigger_source = (
                            f"Spot 15m Low < ₹{(first_15m_low or 0):.2f} & Opt 15m High > ₹{(opt_first_15m_high or 0):.2f}"
                        )
                    first_1h_low = first_15m_low
                    first_1h_low_broken = first_15m_low_broken
                    first_1h_low_broken_at = first_15m_low_broken_at
                    opt_first_1h_high = opt_first_15m_high
                    opt_first_1h_high_broken = opt_first_15m_high_broken
                    opt_first_1h_high_broken_at = opt_first_15m_high_broken_at
                else:
                    first_1h_low = round(float(bars_1h[0]["low"]), 2) if bars_1h else None
                    first_1h_low_broken = False
                    first_1h_low_broken_at = None
                    opt_bars = oc.get("bars") or []
                    opt_first_1h_high = round(float(opt_bars[0]["high"]), 2) if opt_bars else None
                    opt_first_1h_high_broken = False
                    opt_first_1h_high_broken_at = None
                    bf_entry_trigger = None
                    triggered = bool(touched_vwap and opt_ang_passed and opt_sl_intact and not spot_sl_broken and move_150_ok)

                spot_low_broken = bool(task.get("spotLowBroken"))
                spot_plan_val = None

                if src == "bearish_futures":
                    bf_plan = build_bearish_breakout_option_plan(
                        pe_atm=oc,
                        first_15m_low=first_15m_low,
                        first_15m_high=first_15m_high,
                        first_15m_low_broken=first_15m_low_broken,
                        first_15m_low_broken_at=first_15m_low_broken_at,
                        post_cross_spot_bars=post_cross_spot_bars,
                        spot_close=float(setup["spotClose"]),
                        hv=hv_val,
                        opt_first_15m_high=opt_first_15m_high,
                    )
                    opt_entry = bf_plan["entryPremium"]
                    first_low = bf_plan["firstCandleLowSl"]
                    risk_per_unit = bf_plan["riskPerUnit"]
                    targets = bf_plan["targets"]
                    t1_price = bf_plan["target1Price"]
                    t1_profit = bf_plan["target1ProfitPerLot"]
                    t3_price = bf_plan["target3Price"]
                    t3_profit = bf_plan["target3ProfitPerLot"]
                    t1_label = bf_plan["target1Label"]
                    t3_label = bf_plan["target3Label"]
                    active_tsl_val = bf_plan["activeTsl"]
                    capital_lot_val = bf_plan["capitalPerLot"]
                    sl_val_lot = bf_plan["stopLossValuePerLot"]
                    entry_rule_val = bf_plan["entryRule"]
                    spot_plan_val = bf_plan["spotPlan"]
                    support_pivot_val = None
                else:
                    t1_label = t1["label"] if t1 else "R1"
                    t3_label = t3["label"] if t3 else "R3"
                    active_tsl_val = oc.get("activeTsl")
                    capital_lot_val = round(opt_entry * lot_size, 2)
                    sl_val_lot = round(risk_per_unit * lot_size, 2)
                    entry_rule_val = None
                    support_pivot_val = oc.get("supportPivot")

                ang_cur = float(setup["vwapAngle"]["currentDeg"])
                ang_passed = bool(
                    setup["vwapAngle"]["passedAt1015"]
                    or (ang_cur >= 45.0 if mode == "bullish" else ang_cur <= -45.0)
                )
                opt_ang_cur = float(oc.get("angleCurrentDeg") or 0.0)
                opt_ang_1015 = float(oc.get("angle1015Deg") or 0.0)
                opt_best_ang = float(oc.get("bestPostAngleDeg") or opt_ang_cur)
                return {
                    "symbol": setup["symbol"],
                    "displaySymbol": setup["displaySymbol"],
                    "sector": setup.get("sector"),
                    "sectorConfirmation": setup.get("sectorConfirmation"),
                    "optionsAvailable": bool(setup.get("optionsAvailable", True)),
                    "mode": mode,
                    "sourceScanner": src,
                    "sourceLabel": source_label,
                    "spotLowBroken": spot_low_broken,
                    "prevDailyLow": task.get("prevDailyLow"),
                    "spotLowBrokenAt": task.get("spotLowBrokenAt"),
                    "first15mLow": first_15m_low,
                    "first15mHigh": first_15m_high,
                    "first15mLowBroken": first_15m_low_broken,
                    "first15mLowBrokenAt": first_15m_low_broken_at,
                    "optFirst15mHigh": opt_first_15m_high,
                    "optFirst15mLow": opt_first_15m_low,
                    "optFirst15mHighBroken": opt_first_15m_high_broken,
                    "optFirst15mHighBrokenAt": opt_first_15m_high_broken_at,
                    "first1hLow": first_1h_low,
                    "first1hLowBroken": first_1h_low_broken,
                    "first1hLowBrokenAt": first_1h_low_broken_at,
                    "optFirst1hHigh": opt_first_1h_high,
                    "optFirst1hHighBroken": opt_first_1h_high_broken,
                    "optFirst1hHighBrokenAt": opt_first_1h_high_broken_at,
                    "entryReady": triggered,
                    "entryTrigger": bf_entry_trigger if src == "bearish_futures" else None,
                    "entryRule": entry_rule_val,
                    "spotPlan": spot_plan_val,
                    "signalSlot": setup.get("signalSlot") or task_signal_slot,
                    "matchedSlots": task.get("matchedSlots") or [setup.get("signalSlot") or task_signal_slot],
                    "nextWaitSlot": setup.get("nextWaitSlot"),
                    "triggerSource": trigger_source,
                    "spotTriggerSource": spot_trig_src,
                    "vwapHitAt": vwap_hit_at,
                    "vwapLastHitAt": oc.get("vwapLastHitAt"),
                    "vwapHitTimes": oc.get("vwapHitTimes") or [],
                    "spotVwapHitAt": spot_vwap_hit_at,
                    "spotVwapHitTimes": (setup.get("candle1015") or {}).get("vwapHitTimes") or [],
                    "sessionDate": setup["sessionDate"],
                    "spotClose": setup["spotClose"],
                    "prevClose": setup.get("prevClose"),
                    "spotChangePct": spot_chg_pct,
                    "changePct": spot_chg_pct,
                    "spotMove150Passed": move_150_ok,
                    "spotVwap": setup["currentVwap"],
                    "contract": oc["contract"],
                    "strikeKey": strike_key,
                    "lotSize": lot_size,
                    "expiryDate": oc.get("expiryDate"),
                    "expiryLabel": oc.get("expiryLabel"),
                    "dteDays": oc.get("dteDays"),
                    "rolledToNextExpiry": oc.get("rolledToNextExpiry"),
                    "touchedVwap": triggered,
                    "touchedOptionVwapOnly": touched_vwap,
                    "touched1015Vwap": bool(oc.get("touched1015Vwap")),
                    "touchedCurrentVwap": bool(oc.get("touchedCurrentVwap")),
                    "anglePassed": ang_passed,
                    "vwapAngleDeg": ang_cur,
                    "optionAnglePassed": opt_ang_passed,
                    "optionAngleDeg": opt_ang_cur,
                    "optionAngle1015Deg": opt_ang_1015,
                    "optionBestAngleDeg": opt_best_ang,
                    "distanceFromVwapPct": float(oc.get("distanceFromVwapPct") or 0.0),
                    "onVwapNow": bool(oc.get("onVwapNow")),
                    "optionBuyReady": opt_buy_ready_strict,
                    "entryPremium": round(opt_entry, 2),
                    "currentPremium": round(float(oc["currentPremium"]), 2),
                    "priceSource": oc.get("priceSource"),
                    "impliedVolPct": oc.get("impliedVolPct"),
                    "supportPivot": support_pivot_val,
                    "firstCandleLow": round(first_low, 2),
                    "riskPerUnit": risk_per_unit,
                    "capitalPerLot": capital_lot_val,
                    "stopLossValuePerLot": sl_val_lot,
                    "target1Label": t1_label,
                    "target1Price": round(t1_price, 2),
                    "target1ProfitPerLot": t1_profit,
                    "target3Label": t3_label,
                    "target3Price": round(t3_price, 2),
                    "target3ProfitPerLot": t3_profit,
                    "activeTsl": active_tsl_val,
                    "targets": targets,
                }
            except Exception:
                return None

        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, max(1, len(tasks)))) as pool:
            futs = [pool.submit(_eval_one, task) for task in tasks]
            for fut in concurrent.futures.as_completed(futs):
                res = fut.result()
                if res is not None:
                    alerts.append(res)

    alerts.sort(
        key=lambda a: (
            not a["touchedVwap"],
            str(a.get("vwapHitAt") or "99:99"),
            not a["anglePassed"],
            a["sourceScanner"],
            a["displaySymbol"],
        )
    )
    triggered_count = sum(1 for a in alerts if a["touchedVwap"])
    return {
        "mode": default_mode,
        "evaluatedCount": len(alerts),
        "triggeredCount": triggered_count,
        "durationMs": int((time.time() - start) * 1000),
        "alerts": alerts,
    }


EXTRA_FNO_SYMBOLS = {
    "TATAMOTORS.NS", "TMPV.NS", "ABREL.NS", "ATUL.NS", "BATAINDIA.NS",
    "COROMANDEL.NS", "CHAMBLFERT.NS", "DEEPAKNTR.NS", "GNFC.NS", "GUJGASLTD.NS",
    "HINDALCO.NS", "INDIACEM.NS", "IPCALAB.NS", "JKCEMENT.NS", "LALPATHLAB.NS",
    "LTTS.NS", "METROPOLIS.NS", "NAVINFLUOR.NS", "NMDC.NS", "OBEROIRLTY.NS",
    "PEL.NS", "PVRINOX.NS", "RAMCOCEM.NS", "RBLBANK.NS", "SUNTV.NS",
    "TATACHEM.NS", "TATACOMM.NS", "TVSMOTOR.NS", "UBL.NS", "ZEEL.NS",
    "BANKINDIA.NS", "INDIANB.NS", "MAHABANK.NS", "OFSS.NS", "PHOENIXLTD.NS",
    "ATGL.NS", "SOLARINDS.NS", "BDL.NS", "MAZDOCK.NS", "COCHINSHIP.NS",
    "HUDCO.NS", "IRFC.NS", "IREDA.NS", "NBCC.NS", "RVNL.NS", "SJVN.NS",
    "SUZLON.NS", "INOXWIND.NS", "TITAGARH.NS", "POWERINDIA.NS", "PREMIERENE.NS",
    "WAAREEENER.NS", "KAYNES.NS", "AMBER.NS", "HFCL.NS", "OIL.NS", "PPLPHARMA.NS",
    "MANKIND.NS", "ZYDUSLIFE.NS", "PATANJALI.NS", "TIINDIA.NS", "UNOMINDA.NS",
    "DMART.NS", "360ONE.NS", "NUVAMA.NS", "CAMS.NS", "KFINTECH.NS", "ANGELONE.NS",
    "MCX.NS", "CDSL.NS", "BSE.NS", "IIFL.NS", "PNBHOUSING.NS", "POONAWALLA.NS",
    "FORTIS.NS", "MAXHEALTH.NS", "BLUESTARCO.NS", "PGEL.NS", "ETERNAL.NS",
    "JIOFIN.NS", "LICI.NS", "ICICIGI.NS", "ICICIPRULI.NS", "PRESTIGE.NS", "LODHA.NS",
    "KPITTECH.NS", "COFORGE.NS", "PERSISTENT.NS", "MPHASIS.NS",
    "LTIM.NS", "TATAELXSI.NS", "SRF.NS", "PIIND.NS", "UPL.NS", "AARTIIND.NS",
    "ABCAPITAL.NS", "HDFCAMC.NS", "MFSL.NS", "SBICARD.NS", "LICHSGFIN.NS",
    "TORNTPOWER.NS", "JSWENERGY.NS", "ADANIENSOL.NS", "ADANIGREEN.NS", "ADANIPOWER.NS",
    "APLAPOLLO.NS", "HINDCOPPER.NS", "NATIONALUM.NS", "JINDALSTEL.NS", "SAIL.NS",
    "KALYANKJIL.NS", "NYKAA.NS", "PAYTM.NS", "POLICYBZR.NS", "DELHIVERY.NS",
    "CONCOR.NS", "GMRAIRPORT.NS", "INDUSTOWER.NS", "SONACOMS.NS", "EXIDEIND.NS",
    "BALKRISIND.NS", "MRF.NS", "APOLLOTYRE.NS", "DIXON.NS", "POLYCAB.NS", "KEI.NS",
    "CROMPTON.NS", "VOLTAS.NS", "HAVELLS.NS", "GRANULES.NS", "LAURUSLABS.NS",
    "GLENMARK.NS", "ALKEM.NS", "TORNTPHARM.NS", "BIOCON.NS", "AUROPHARMA.NS",
    "SYNGENE.NS", "PAGEIND.NS", "JUBLFOOD.NS", "UNITDSPR.NS", "VBL.NS",
}

FNO_EXCLUSION_SET = {sym for sym, _ in NSE_FUTURES_UNIVERSE} | EXTRA_FNO_SYMBOLS

NON_FNO_CASH_UNIVERSE: List[Tuple[str, str]] = [
    # Defence, Railways & Capital Goods (Cash Only)
    ("GRSE.NS", "Defence"),
    ("DATAPATTNS.NS", "Defence"),
    ("PARAS.NS", "Defence"),
    ("MTARTECH.NS", "Defence"),
    ("ASTRAMICRO.NS", "Defence"),
    ("DCXINDIA.NS", "Defence"),
    ("ZENTEC.NS", "Defence"),
    ("BEML.NS", "Capital Goods"),
    ("RAILTEL.NS", "Railways"),
    ("IRCON.NS", "Railways"),
    ("RITES.NS", "Railways"),
    ("TEXRAIL.NS", "Railways"),
    ("JWL.NS", "Railways"),
    ("ELECON.NS", "Capital Goods"),
    ("TRITURBINE.NS", "Capital Goods"),
    ("APARINDS.NS", "Capital Goods"),
    ("THERMAX.NS", "Capital Goods"),
    ("ELGIEQUIP.NS", "Capital Goods"),
    ("CARBORUNIV.NS", "Industrial"),
    ("GRINDWELL.NS", "Industrial"),
    ("TIMKEN.NS", "Industrial"),
    ("SKFINDIA.NS", "Industrial"),
    ("SCHAEFFLER.NS", "Industrial"),
    ("AIAENG.NS", "Industrial"),
    ("HONAUT.NS", "Industrial"),
    ("KIRLOSENG.NS", "Capital Goods"),
    ("KIRLOSBROS.NS", "Capital Goods"),
    ("KSB.NS", "Industrial"),
    ("PRAJIND.NS", "Industrial"),
    ("GRAPHITE.NS", "Industrial"),
    ("HEG.NS", "Industrial"),
    ("TDPOWERSYS.NS", "Capital Goods"),
    ("SCHNEIDER.NS", "Capital Goods"),
    ("VOLTAMP.NS", "Capital Goods"),
    ("TARIL.NS", "Capital Goods"),
    ("TRIVENI.NS", "Industrial"),
    ("ISGEC.NS", "Capital Goods"),
    ("INGERRAND.NS", "Industrial"),
    # EMS, Tech & Digital (Cash Only)
    ("SYRMA.NS", "EMS"),
    ("AVALON.NS", "EMS"),
    ("CENTUM.NS", "EMS"),
    ("AFFLE.NS", "Digital Tech"),
    ("TANLA.NS", "Digital Tech"),
    ("ROUTE.NS", "Digital Tech"),
    ("INTELLECT.NS", "IT Services"),
    ("NEWGEN.NS", "IT Services"),
    ("ZENSARTECH.NS", "IT Services"),
    ("BSOFT.NS", "IT Services"),
    ("SONATSOFTW.NS", "IT Services"),
    ("MASTEK.NS", "IT Services"),
    ("LATENTVIEW.NS", "Analytics"),
    ("RATEGAIN.NS", "Digital Tech"),
    ("HAPPSTMNDS.NS", "IT Services"),
    ("NETWEB.NS", "Tech Hardware"),
    ("AURIONPRO.NS", "IT Services"),
    ("DATAMATICS.NS", "IT Services"),
    ("MAPMYINDIA.NS", "Digital Tech"),
    ("INDIAMART.NS", "Internet"),
    ("JUSTDIAL.NS", "Internet"),
    ("CARTRADE.NS", "Internet"),
    ("TBOTEK.NS", "Internet"),
    ("IXIGO.NS", "Internet"),
    # Specialty Chemicals & Fertilizers (Cash Only)
    ("AETHER.NS", "Chemicals"),
    ("CLEAN.NS", "Chemicals"),
    ("FINEORG.NS", "Chemicals"),
    ("GALAXYSURF.NS", "Chemicals"),
    ("ROSSARI.NS", "Chemicals"),
    ("VINATIORGA.NS", "Chemicals"),
    ("ALKYLAMINE.NS", "Chemicals"),
    ("BALAMINES.NS", "Chemicals"),
    ("FLUOROCHEM.NS", "Chemicals"),
    ("LXCHEM.NS", "Chemicals"),
    ("NOCIL.NS", "Chemicals"),
    ("SUDARSCHEM.NS", "Chemicals"),
    ("SUMICHEM.NS", "Agrochem"),
    ("RALLIS.NS", "Agrochem"),
    ("BAYERCROP.NS", "Agrochem"),
    ("BASF.NS", "Chemicals"),
    ("CASTROLIND.NS", "Lubricants"),
    ("GULFOILLUB.NS", "Lubricants"),
    ("PCBL.NS", "Chemicals"),
    ("ANURAS.NS", "Chemicals"),
    ("NEOGEN.NS", "Chemicals"),
    ("EPIGRAL.NS", "Chemicals"),
    ("DEEPAKFERT.NS", "Fertilizers"),
    ("GSFC.NS", "Fertilizers"),
    ("RCF.NS", "Fertilizers"),
    ("NFL.NS", "Fertilizers"),
    ("PARADEEP.NS", "Fertilizers"),
    # Healthcare, Hospitals & Pharma (Cash Only)
    ("MEDANTA.NS", "Healthcare"),
    ("KIMS.NS", "Healthcare"),
    ("NH.NS", "Healthcare"),
    ("ASTERDM.NS", "Healthcare"),
    ("YATHARTH.NS", "Healthcare"),
    ("JLHL.NS", "Healthcare"),
    ("RAINBOW.NS", "Healthcare"),
    ("THYROCARE.NS", "Diagnostics"),
    ("VIJAYA.NS", "Diagnostics"),
    ("AJANTPHARM.NS", "Pharma"),
    ("JBCHEPHARM.NS", "Pharma"),
    ("ERIS.NS", "Pharma"),
    ("NATCOPHARM.NS", "Pharma"),
    ("ABBOTINDIA.NS", "Pharma"),
    ("PFIZER.NS", "Pharma"),
    ("SANOFI.NS", "Pharma"),
    ("GLAXO.NS", "Pharma"),
    ("ASTRAZEN.NS", "Pharma"),
    ("CONCORDBIO.NS", "Pharma"),
    ("CAPLIPOINT.NS", "Pharma"),
    ("NEULANDLAB.NS", "Pharma"),
    ("MARKSANS.NS", "Pharma"),
    ("AKUMS.NS", "Pharma"),
    ("BLUEJET.NS", "Pharma"),
    # Banking, Financials, Insurance & AMC (Cash Only)
    ("IOB.NS", "Banking"),
    ("UCOBANK.NS", "Banking"),
    ("CENTRALBK.NS", "Banking"),
    ("PSB.NS", "Banking"),
    ("KARURVYSYA.NS", "Banking"),
    ("CUB.NS", "Banking"),
    ("KTKBANK.NS", "Banking"),
    ("SOUTHBANK.NS", "Banking"),
    ("J&KBANK.NS", "Banking"),
    ("UJJIVANSFB.NS", "Banking"),
    ("EQUITASBNK.NS", "Banking"),
    ("CREDITACC.NS", "Financials"),
    ("FIVESTAR.NS", "Financials"),
    ("APTUS.NS", "Housing Finance"),
    ("HOMEFIRST.NS", "Housing Finance"),
    ("AAVAS.NS", "Housing Finance"),
    ("CANFINHOME.NS", "Housing Finance"),
    ("MOTILALOFS.NS", "Financials"),
    ("ANANDRATHI.NS", "Financials"),
    ("NAM-INDIA.NS", "AMC"),
    ("UTIAMC.NS", "AMC"),
    ("ABSLAMC.NS", "AMC"),
    ("GICRE.NS", "Insurance"),
    ("NIACL.NS", "Insurance"),
    ("STARHEALTH.NS", "Insurance"),
    ("GODIGIT.NS", "Insurance"),
    ("SUNDARMFIN.NS", "NBFC"),
    ("CHOLAHLDNG.NS", "Financials"),
    # Infra, Power, Metals & Building Materials (Cash Only)
    ("KNRCON.NS", "Infrastructure"),
    ("PNCINFRA.NS", "Infrastructure"),
    ("HGINFRA.NS", "Infrastructure"),
    ("GRINFRA.NS", "Infrastructure"),
    ("ITDCEM.NS", "Infrastructure"),
    ("AHLUCONT.NS", "Infrastructure"),
    ("NCC.NS", "Infrastructure"),
    ("KPIL.NS", "Infrastructure"),
    ("KEC.NS", "Infrastructure"),
    ("ENGINERSIN.NS", "Infrastructure"),
    ("WELCORP.NS", "Metals"),
    ("RATNAMANI.NS", "Metals"),
    ("MAHSEAMLES.NS", "Metals"),
    ("JINDALSAW.NS", "Metals"),
    ("USHAMART.NS", "Metals"),
    ("JSL.NS", "Metals"),
    ("GPIL.NS", "Metals"),
    ("SARDAEN.NS", "Metals"),
    ("MOIL.NS", "Metals & Mining"),
    ("GMDCLTD.NS", "Metals & Mining"),
    ("GRAVITA.NS", "Metals"),
    ("NLCINDIA.NS", "Power"),
    ("CESC.NS", "Power"),
    ("JSWINFRA.NS", "Infrastructure"),
    ("GPPL.NS", "Infrastructure"),
    ("CERA.NS", "Building Materials"),
    ("KAJARIACER.NS", "Building Materials"),
    ("CENTURYPLY.NS", "Building Materials"),
    ("FINCABLES.NS", "Cables"),
    ("FINPIPE.NS", "Pipes"),
    ("PRINCEPIPE.NS", "Pipes"),
    ("JKLAKSHMI.NS", "Cement"),
    ("BIRLACORPN.NS", "Cement"),
    ("STARCEMENT.NS", "Cement"),
    # Consumer, Retail, Hotels & Auto Ancillary (Cash Only)
    ("MANYAVAR.NS", "Retail"),
    ("TRIDENT.NS", "Textiles"),
    ("KPRMILL.NS", "Textiles"),
    ("VTL.NS", "Textiles"),
    ("GOKEX.NS", "Textiles"),
    ("RAYMOND.NS", "Textiles"),
    ("ETHOSLTD.NS", "Retail"),
    ("SENCO.NS", "Retail"),
    ("CAMPUS.NS", "Consumer"),
    ("METROBRAND.NS", "Retail"),
    ("RELAXO.NS", "Consumer"),
    ("CHALET.NS", "Hospitality"),
    ("EIHOTEL.NS", "Hospitality"),
    ("LEMONTREE.NS", "Hospitality"),
    ("DEVYANI.NS", "QSR"),
    ("SAPPHIRE.NS", "QSR"),
    ("WESTLIFE.NS", "QSR"),
    ("DOMS.NS", "Consumer"),
    ("CELLO.NS", "Consumer"),
    ("TTKPRESTIG.NS", "Consumer"),
    ("WHIRLPOOL.NS", "Consumer Durables"),
    ("BAJAJELEC.NS", "Electricals"),
    ("VGUARD.NS", "Electricals"),
    ("JYOTHYLAB.NS", "FMCG"),
    ("EMAMILTD.NS", "FMCG"),
    ("HONASA.NS", "Consumer"),
    ("ENDURANCE.NS", "Auto Ancillary"),
    ("CRAFTSMAN.NS", "Auto Ancillary"),
    ("GABRIEL.NS", "Auto Ancillary"),
    ("JAMNAAUTO.NS", "Auto Ancillary"),
    ("SUPRAJIT.NS", "Auto Ancillary"),
    ("SANSERA.NS", "Auto Ancillary"),
    ("VARROC.NS", "Auto Ancillary"),
    ("CEATLTD.NS", "Tyres"),
    ("JKTYRE.NS", "Tyres"),
]


def fetch_live_fno_exclusion_set(use_cache: bool = True) -> set:
    live_lots = fetch_live_nse_fno_lot_map(use_cache=use_cache)
    if len(live_lots) > 50:
        return {sym for sym in live_lots.keys() if not sym.startswith("^")}
    cache_key = "live_nse_fno_set"
    if use_cache:
        cached = _read_cache(cache_key)
        if cached and isinstance(cached, list):
            return set(cached) | FNO_EXCLUSION_SET

    live_set = set(FNO_EXCLUSION_SET)
    try:
        req = urllib.request.Request(
            "https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv",
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Accept": "text/csv,*/*",
            },
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            txt = resp.read().decode("utf-8", "ignore")
        for line in txt.splitlines()[1:]:
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 2 and parts[1]:
                sym = parts[1].upper()
                if sym not in ("SYMBOL", "NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50"):
                    live_set.add(f"{sym}.NS")
        _write_cache(cache_key, sorted(list(live_set)))
    except Exception:
        pass
    return live_set


def _is_etf_or_non_stock(symbol: str) -> bool:
    s = symbol.upper().replace(".NS", "")
    etf_tokens = ("BEES", "ETF", "IETF", "GOLD", "SILVER", "NIFTY", "SENSEX", "LIQUID", "GILT", "GROWWNIFTY", "GROWWPSU", "GROWWRLTY", "EBANK", "BFSI", "EQUAL50", "HEALTHCARE")
    return any(tok in s for tok in etf_tokens)


def fetch_moneycontrol_nse_52w_high_cash(use_cache: bool = True) -> Tuple[List[Tuple[str, str]], Dict[str, Dict[str, Any]], int]:
    """
    Fetches live stocks strictly from:
    https://www.moneycontrol.com/stocks/market-stats/52-week-high-nse/?indexName=All%2520NSE&id=-2
    and excludes all NSE F&O stocks so only Non-F&O Cash equities remain.
    """
    cache_key = "mc_all_nse_52w_high_cash_only"
    fno_set = fetch_live_fno_exclusion_set(use_cache=use_cache)
    if use_cache:
        cached = _read_cache(cache_key)
        if isinstance(cached, dict) and isinstance(cached.get("items"), list):
            targets: List[Tuple[str, str]] = []
            meta: Dict[str, Dict[str, Any]] = {}
            excluded = int(cached.get("excludedFno", 0))
            for item in cached["items"]:
                sym = str(item.get("symbol", ""))
                if not sym:
                    continue
                if sym in fno_set or sym.startswith("^"):
                    excluded += 1
                    continue
                targets.append((sym, item.get("sector", "Cash Equity")))
                meta[sym] = item
            return (targets, meta, excluded)

    import re as _re
    discovered: Dict[str, Dict[str, Any]] = {}
    excluded_fno = 0

    try:
        mc_url = "https://www.moneycontrol.com/stocks/market-stats/52-week-high-nse/?indexName=All%2520NSE&id=-2"
        req = urllib.request.Request(
            mc_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml",
            },
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            html = resp.read().decode("utf-8", "ignore")
        m = _re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, _re.S)
        if m:
            nd = json.loads(m.group(1))
            rows = (
                nd.get("props", {})
                .get("pageProps", {})
                .get("marketStatsData", {})
                .get("marketStatsOverviewData", {})
                .get("list", [])
            )
            for row in rows:
                raw_sym = str(row.get("symbol", "")).strip().upper()
                if not raw_sym or row.get("type") != "Stock" or _is_etf_or_non_stock(raw_sym):
                    continue
                ns_sym = normalize_symbol(raw_sym)
                if ns_sym in fno_set:
                    excluded_fno += 1
                    continue
                discovered[ns_sym] = {
                    "symbol": ns_sym,
                    "sector": SYMBOL_TO_RAW_SECTOR.get(ns_sym, "Cash Equity"),
                    "source": "Moneycontrol All-NSE 52W High",
                    "mcVolMult": row.get("volMultiplier"),
                    "mcMcapCr": row.get("mcap"),
                    "mcWk52High": row.get("wk52High"),
                }
    except Exception:
        pass

    if discovered:
        cached_payload = {
            "items": list(discovered.values()),
            "excludedFno": excluded_fno,
        }
        try:
            os.makedirs(CACHE_DIR, exist_ok=True)
            with open(os.path.join(CACHE_DIR, f"{cache_key}.json"), "w", encoding="utf-8") as f:
                json.dump(cached_payload, f)
        except Exception:
            pass
        targets = [(item["symbol"], item["sector"]) for item in cached_payload["items"]]
        return (targets, discovered, excluded_fno)

    # Fallback only if Moneycontrol cannot be reached
    fallback = [(sym, sec) for sym, sec in NON_FNO_CASH_UNIVERSE if sym not in fno_set]
    return (fallback, {}, excluded_fno)


def build_swing_universe(
    universe_id: str,
    custom_symbols: Optional[List[str]] = None,
    use_cache: bool = True,
) -> Tuple[str, List[Tuple[str, str]], int, Dict[str, Dict[str, Any]]]:
    fno_set = fetch_live_fno_exclusion_set(use_cache=use_cache)
    excluded_count = 0

    if universe_id == "custom" and custom_symbols:
        cleaned: List[Tuple[str, str]] = []
        seen = set()
        for raw in custom_symbols:
            if not raw.strip():
                continue
            sym = normalize_symbol(raw)
            if sym in fno_set or sym.startswith("^"):
                excluded_count += 1
                continue
            if sym not in seen:
                seen.add(sym)
                cleaned.append((sym, SYMBOL_TO_RAW_SECTOR.get(sym, "Cash Equity")))
        return ("Custom Non-F&O Cash Watchlist", cleaned, excluded_count, {})

    if universe_id == "mc_nse_52w":
        targets, meta, mc_excluded = fetch_moneycontrol_nse_52w_high_cash(use_cache=use_cache)
        return (
            f"Moneycontrol All-NSE 52W/ATH Cash ({len(targets)})",
            targets,
            mc_excluded,
            meta,
        )

    seen = set()
    cash_only: List[Tuple[str, str]] = []
    for sym, sec in NON_FNO_CASH_UNIVERSE:
        if sym in fno_set or sym.startswith("^"):
            excluded_count += 1
            continue
        if sym not in seen:
            seen.add(sym)
            cash_only.append((sym, sec))

    if universe_id == "focus_cash":
        return ("Top Non-F&O Cash Movers (100)", cash_only[:100], excluded_count, {})

    return (f"All Curated Non-F&O Cash Stocks ({len(cash_only)})", cash_only, excluded_count, {})


def compute_ema_series(values: List[float], period: int) -> List[Optional[float]]:
    n = len(values)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return out
    seed = sum(values[:period]) / period
    out[period - 1] = seed
    k = 2.0 / (period + 1)
    prev = seed
    for i in range(period, n):
        prev = values[i] * k + prev * (1.0 - k)
        out[i] = prev
    return out


def compute_atr_series(bars: List[Dict[str, Any]], period: int) -> List[Optional[float]]:
    n = len(bars)
    out: List[Optional[float]] = [None] * n
    if period <= 0 or n < period:
        return out
    trs: List[float] = []
    for i in range(n):
        h = float(bars[i]["high"])
        l = float(bars[i]["low"])
        if i == 0:
            tr = h - l
        else:
            pc = float(bars[i - 1]["close"])
            tr = max(h - l, abs(h - pc), abs(l - pc))
        trs.append(tr)
    atr = sum(trs[:period]) / period
    out[period - 1] = atr
    for i in range(period, n):
        atr = ((atr * (period - 1)) + trs[i]) / period
        out[i] = atr
    return out


def compute_keltner_channel(
    bars: List[Dict[str, Any]],
    length: int = 50,
    mult: float = 5.0,
) -> List[Dict[str, Any]]:
    closes = [float(b["close"]) for b in bars]
    ema_vals = compute_ema_series(closes, length)
    atr_vals = compute_atr_series(bars, length)
    out: List[Dict[str, Any]] = []
    for i, b in enumerate(bars):
        mid = ema_vals[i]
        atr = atr_vals[i]
        if mid is not None and atr is not None:
            kc_mid = round(mid, 2)
            kc_up = round(mid + mult * atr, 2)
            kc_lo = round(mid - mult * atr, 2)
        else:
            kc_mid = None
            kc_up = None
            kc_lo = None
        out.append({
            **b,
            "kcUpper": kc_up,
            "kcMiddle": kc_mid,
            "kcLower": kc_lo,
        })
    return out


def evaluate_swing_stock(
    symbol: str,
    sector: str,
    high_scope: str,
    vol_lookback: int,
    include_near: bool,
    use_cache: bool,
    source_meta: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    weekly_raw = fetch_yahoo_bars(symbol, "1wk", "10y", use_cache=use_cache)
    if not weekly_raw or len(weekly_raw) < 8:
        return None

    weekly_by_date: Dict[str, Dict[str, Any]] = {}
    for b in weekly_raw:
        if b["close"] > 0 and b["high"] > 0:
            weekly_by_date[b["date"]] = b
    weekly = [weekly_by_date[k] for k in sorted(weekly_by_date.keys())]
    if len(weekly) < 8:
        return None

    w_cur = weekly[-1]
    w_prev = weekly[-2]
    prior_weekly = weekly[:-1]
    ath_high = max(b["high"] for b in prior_weekly)
    w52_slice = prior_weekly[-52:] if len(prior_weekly) >= 52 else prior_weekly
    w52_high = max(b["high"] for b in w52_slice)

    near_ath = w_cur["high"] >= ath_high * 0.98 or w_cur["close"] >= ath_high * 0.98
    near_52w = w_cur["high"] >= w52_high * 0.98 or w_cur["close"] >= w52_high * 0.98
    at_weekly_ath = w_cur["high"] >= ath_high * 0.995 or w_prev["high"] >= ath_high * 0.995
    at_weekly_52w = w_cur["high"] >= w52_high * 0.995 or w_prev["high"] >= w52_high * 0.995

    weekly_price_ok = at_weekly_ath if high_scope == "ath_only" else (at_weekly_ath or at_weekly_52w)
    if not include_near and not (near_ath or near_52w):
        return None

    # Highest weekly volume check vs prior N weeks
    w_recent_bars = weekly[-2:]
    w_recent_peak_vol = max(int(b["volume"]) for b in w_recent_bars)
    w_prior_window = [int(b["volume"]) for b in weekly[-(vol_lookback + 2):-2] if b["volume"] > 0]
    if not w_prior_window:
        w_prior_window = [int(b["volume"]) for b in weekly[:-2] if b["volume"] > 0][-vol_lookback:]
    w_prior_max_vol = max(w_prior_window) if w_prior_window else 0
    weekly_vol_ok = w_prior_max_vol > 0 and w_recent_peak_vol > w_prior_max_vol
    weekly_beat_count = sum(1 for v in reversed(w_prior_window) if w_recent_peak_vol > v)
    weekly_vol_ratio = round((w_recent_peak_vol / w_prior_max_vol), 2) if w_prior_max_vol > 0 else 0.0
    weekly_ok = weekly_price_ok and weekly_vol_ok

    if not include_near and not weekly_ok:
        return None

    daily = fetch_yahoo_bars(symbol, "1d", "5y", use_cache=use_cache)
    if not daily or len(daily) < 20:
        return None

    d_cur = daily[-1]
    d_prior = daily[:-1]
    d_ath_high = max(b["high"] for b in d_prior)
    d_52w_high = max(b["high"] for b in d_prior[-252:]) if len(d_prior) >= 252 else d_ath_high
    d_breakout_target = d_ath_high if high_scope == "ath_only" else d_52w_high

    # Matches Moneycontrol 52-Week High logic (Day High >= 52W/ATH High or Close breaking out)
    d_price_breakout = (
        d_cur["high"] >= d_breakout_target * 0.998
        or d_cur["close"] >= d_breakout_target * 0.995
    ) and (d_cur["high"] > d_prior[-1]["high"] or d_cur["close"] > d_prior[-1]["high"])

    # Highest daily volume check vs prior N days
    d_prior_window = [int(b["volume"]) for b in d_prior[-vol_lookback:] if b["volume"] > 0]
    d_prior_max_vol = max(d_prior_window) if d_prior_window else 0
    daily_vol_ok = d_prior_max_vol > 0 and int(d_cur["volume"]) > d_prior_max_vol
    daily_beat_count = sum(1 for v in reversed(d_prior_window) if int(d_cur["volume"]) > v)
    daily_vol_ratio = round((d_cur["volume"] / d_prior_max_vol), 2) if d_prior_max_vol > 0 else 0.0
    daily_ok = d_price_breakout and daily_vol_ok

    if not include_near and not daily_ok:
        return None

    hourly_raw = fetch_yahoo_bars(symbol, "1h", "60d", use_cache=use_cache)
    if not hourly_raw or len(hourly_raw) < 60:
        return None

    hourly_kc = compute_keltner_channel(hourly_raw, length=50, mult=5.0)
    h_cur = hourly_kc[-1]
    kc_up = h_cur.get("kcUpper")
    kc_mid = h_cur.get("kcMiddle")
    kc_lo = h_cur.get("kcLower")
    if kc_up is None or kc_mid is None or kc_lo is None:
        return None

    # Latest 1H candle must close completely above Keltner Channel (50, 5) with zero touch
    no_touch_above_kc = (
        h_cur["low"] > kc_up
        and h_cur["open"] > kc_up
        and h_cur["close"] > kc_up
    )

    # Prior sessions' full 1H bars for fair peak-volume baseline
    session_date = h_cur["date"]
    h_prior_day_bars = [
        int(b["volume"])
        for b in hourly_kc
        if b["date"] < session_date and b["volume"] > 0 and b.get("hhmm") != "15:15"
    ]
    h_prior_window = h_prior_day_bars[-vol_lookback:] if h_prior_day_bars else [
        int(b["volume"]) for b in hourly_kc[:-1] if b["volume"] > 0 and b.get("hhmm") != "15:15"
    ][-vol_lookback:]
    h_prior_max_vol = max(h_prior_window) if h_prior_window else 0

    # Check peak 1H volume across today's no-touch above-KC candles (or scaled 15:15 candle)
    today_no_touch_vols = [
        int(b["volume"] * 4) if b.get("hhmm") == "15:15" else int(b["volume"])
        for b in hourly_kc
        if b["date"] == session_date
        and b.get("kcUpper") is not None
        and b["low"] > b["kcUpper"]
        and b["open"] > b["kcUpper"]
        and b["close"] > b["kcUpper"]
    ]
    cur_eff_vol = int(h_cur["volume"] * 4) if h_cur.get("hhmm") == "15:15" else int(h_cur["volume"])
    effective_h_vol = max(today_no_touch_vols) if today_no_touch_vols else cur_eff_vol

    hourly_vol_ok = h_prior_max_vol > 0 and effective_h_vol > h_prior_max_vol
    hourly_beat_count = sum(1 for v in reversed(h_prior_window) if effective_h_vol > v)
    hourly_vol_ratio = round((effective_h_vol / h_prior_max_vol), 2) if h_prior_max_vol > 0 else 0.0
    hourly_ok = no_touch_above_kc and hourly_vol_ok

    if not include_near and not hourly_ok:
        return None

    prev_close = d_prior[-1]["close"] if d_prior else d_cur["open"]
    change_pct = round(((d_cur["close"] - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0
    above_kc_pct = round(((h_cur["low"] - kc_up) / kc_up) * 100.0, 2) if kc_up else 0.0
    checks_passed = int(weekly_ok) + int(daily_ok) + int(hourly_ok)
    if include_near and checks_passed == 0 and not (weekly_price_ok or no_touch_above_kc):
        return None
    high_tag = "All-Time High" if d_cur["high"] >= d_ath_high * 0.995 else "52-Week High"

    # Swing Entry & Stop Loss Plan:
    # Signal = 1H candle completely outside KC(50,5) with high volume
    # Entry = Open of the NEXT 1H candle
    # Stop Loss = Whenever price touches KC Middle line (EMA 50)
    def _is_above_kc_no_touch(bar: Dict[str, Any]) -> bool:
        ku = bar.get("kcUpper")
        return ku is not None and bar["low"] > ku and bar["open"] > ku and bar["close"] > ku

    sig_idx: Optional[int] = None
    # Scan recent 30 bars for the start of the active/latest high-volume KC(50,5) no-touch breakout
    scan_start = max(50, len(hourly_kc) - 30)
    for idx in range(scan_start, len(hourly_kc)):
        b = hourly_kc[idx]
        if not _is_above_kc_no_touch(b):
            continue
        prior_vols = [
            int(x["volume"])
            for x in hourly_kc[:idx]
            if x["date"] < b["date"] and x["volume"] > 0 and x.get("hhmm") != "15:15"
        ][-vol_lookback:]
        if not prior_vols:
            prior_vols = [
                int(x["volume"])
                for x in hourly_kc[max(0, idx - vol_lookback):idx]
                if x["volume"] > 0 and x.get("hhmm") != "15:15"
            ]
        p_max = max(prior_vols) if prior_vols else 0
        b_vol = int(b["volume"] * 4) if b.get("hhmm") == "15:15" else int(b["volume"])
        if p_max > 0 and b_vol > p_max:
            # Prefer the first signal bar of an unbroken no-touch streak (or current session)
            if sig_idx is None or not _is_above_kc_no_touch(hourly_kc[idx - 1]):
                sig_idx = idx

    sl_price = round(float(kc_mid), 2)
    sl_buffer_pct = round(((d_cur["close"] - sl_price) / sl_price) * 100.0, 2) if sl_price else 0.0

    if sig_idx is not None:
        sig_bar = hourly_kc[sig_idx]
        sig_time = sig_bar["time"]
        sig_close = round(float(sig_bar["close"]), 2)
        sig_vol = int(sig_bar["volume"] * 4) if sig_bar.get("hhmm") == "15:15" else int(sig_bar["volume"])
        if sig_idx + 1 < len(hourly_kc):
            entry_bar = hourly_kc[sig_idx + 1]
            entry_status = "ACTIVE"
            entry_time = entry_bar["time"]
            entry_price = round(float(entry_bar["open"]), 2)
            sl_touched = any(
                x.get("kcMiddle") is not None and x["low"] <= float(x["kcMiddle"])
                for x in hourly_kc[sig_idx + 1:]
            )
            pnl_pct = round(((d_cur["close"] - entry_price) / entry_price) * 100.0, 2) if entry_price else 0.0
        else:
            entry_status = "PENDING_NEXT_CANDLE"
            entry_time = "Next 1H Open"
            entry_price = sig_close
            sl_touched = False
            pnl_pct = 0.0
        risk_per_share = round(max(0.0, entry_price - sl_price), 2)
        risk_pct = round(((entry_price - sl_price) / entry_price) * 100.0, 2) if entry_price else 0.0
    else:
        sig_time = None
        sig_close = None
        sig_vol = None
        entry_status = "WATCHING"
        entry_time = None
        entry_price = None
        sl_touched = bool(h_cur["low"] <= sl_price)
        pnl_pct = None
        risk_per_share = None
        risk_pct = None

    return {
        "symbol": symbol,
        "displaySymbol": display_name(symbol),
        "sector": sector,
        "sourceTag": (source_meta or {}).get("source", "NSE Cash Equity"),
        "lastPrice": round(d_cur["close"], 2),
        "changePct": change_pct,
        "lastBarTime": h_cur["time"],
        "highTag": high_tag,
        "checksPassed": checks_passed,
        "allPassed": checks_passed == 3,
        "swingPlan": {
            "status": entry_status,
            "signalTime": sig_time,
            "signalClose": sig_close,
            "signalVolume": sig_vol,
            "entryTime": entry_time,
            "entryPrice": entry_price,
            "stopLossPrice": sl_price,
            "slTouched": sl_touched,
            "slBufferPct": sl_buffer_pct,
            "riskPerShare": risk_per_share,
            "riskPct": risk_pct,
            "pnlFromEntryPct": pnl_pct,
        },
        "weekly": {
            "passed": weekly_ok,
            "pricePassed": weekly_price_ok,
            "volumePassed": weekly_vol_ok,
            "close": round(w_cur["close"], 2),
            "high": round(w_cur["high"], 2),
            "athHigh": round(ath_high, 2),
            "w52High": round(w52_high, 2),
            "volume": w_recent_peak_vol,
            "priorHighestVolume": w_prior_max_vol,
            "beatBarsCount": weekly_beat_count,
            "lookbackBars": len(w_prior_window),
            "volumeRatio": weekly_vol_ratio,
        },
        "daily": {
            "passed": daily_ok,
            "pricePassed": d_price_breakout,
            "volumePassed": daily_vol_ok,
            "close": round(d_cur["close"], 2),
            "high": round(d_cur["high"], 2),
            "breakoutLevel": round(d_breakout_target, 2),
            "volume": int(d_cur["volume"]),
            "priorHighestVolume": d_prior_max_vol,
            "beatBarsCount": daily_beat_count,
            "lookbackBars": len(d_prior_window),
            "volumeRatio": daily_vol_ratio,
        },
        "hourly": {
            "passed": hourly_ok,
            "noTouchAboveKc": no_touch_above_kc,
            "volumePassed": hourly_vol_ok,
            "time": h_cur["time"],
            "open": round(h_cur["open"], 2),
            "high": round(h_cur["high"], 2),
            "low": round(h_cur["low"], 2),
            "close": round(h_cur["close"], 2),
            "volume": effective_h_vol,
            "priorHighestVolume": h_prior_max_vol,
            "beatBarsCount": hourly_beat_count,
            "lookbackBars": len(h_prior_window),
            "volumeRatio": hourly_vol_ratio,
            "kcUpper": kc_up,
            "kcMiddle": kc_mid,
            "kcLower": kc_lo,
            "aboveKcGapPct": above_kc_pct,
            "bars": hourly_kc[-45:],
        },
    }


def run_swing_scan(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    universe_id = str(cfg.get("universe", "mc_nse_52w"))
    custom_symbols = cfg.get("customSymbols") or []
    high_scope = "ath_only" if str(cfg.get("highScope", "ath_or_52w")) == "ath_only" else "ath_or_52w"
    try:
        vol_lookback = max(5, min(60, int(cfg.get("volLookback", 20))))
    except (TypeError, ValueError):
        vol_lookback = 20
    include_near = bool(cfg.get("includeNear", False))
    use_cache = not bool(cfg.get("forceRefresh", False))

    universe_label, targets, excluded_fno_count, source_meta_map = build_swing_universe(
        universe_id, custom_symbols, use_cache=use_cache
    )
    market_info = get_market_status(use_cache=use_cache)
    results: List[Dict[str, Any]] = []

    max_workers = min(8, max(2, len(targets)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [
            pool.submit(
                evaluate_swing_stock,
                sym,
                sec,
                high_scope,
                vol_lookback,
                include_near,
                use_cache,
                source_meta_map.get(sym),
            )
            for sym, sec in targets
        ]
        for fut in concurrent.futures.as_completed(futs):
            try:
                res = fut.result()
                if res is not None:
                    results.append(res)
            except Exception:
                pass

    results.sort(
        key=lambda r: (
            -int(r["allPassed"]),
            -int(r["checksPassed"]),
            -float(r["hourly"]["volumeRatio"]),
            -float(r["daily"]["volumeRatio"]),
            r["displaySymbol"],
        )
    )

    return {
        "scannedAt": datetime.now(timezone.utc).isoformat(),
        "universeId": universe_id,
        "universeLabel": universe_label,
        "universeCount": len(targets),
        "excludedFnoCount": excluded_fno_count,
        "highScope": high_scope,
        "volLookback": vol_lookback,
        "includeNear": include_near,
        "keltner": {"length": 50, "multiplier": 5.0},
        "marketStatus": market_info["marketStatus"],
        "lastTradingDate": market_info["lastTradingDate"],
        "lastTradingBarTime": market_info["lastTradingBarTime"],
        "matchedCount": len(results),
        "strictCount": sum(1 for r in results if r["allPassed"]),
        "durationMs": int((time.time() - start) * 1000),
        "results": results,
    }


def build_bearish_futures_universe(
    universe_id: str,
    custom_symbols: Optional[List[str]] = None,
    use_cache: bool = True,
) -> Tuple[str, List[Tuple[str, str]]]:
    if universe_id == "custom" and custom_symbols:
        cleaned: List[Tuple[str, str]] = []
        seen = set()
        for raw in custom_symbols:
            if not raw.strip():
                continue
            sym = normalize_symbol(raw)
            if sym.startswith("^"):
                continue
            if sym not in seen:
                seen.add(sym)
                cleaned.append((sym, SYMBOL_TO_RAW_SECTOR.get(sym, "Futures")))
        return ("Custom Futures Watchlist", cleaned)

    if universe_id in ("nifty50_fno", "bank_fin_fno"):
        lbl, subset = build_universe(universe_id, custom_symbols)
        return (lbl, [(s, sec) for s, sec in subset if not s.startswith("^")])

    # Active NSE Futures equity universe strictly from official NSE F&O CSV (no indices or removed F&O stocks)
    live_lots = fetch_live_nse_fno_lot_map(use_cache=use_cache)
    if len(live_lots) > 50:
        merged_syms = sorted(s for s in live_lots.keys() if not s.startswith("^"))
    else:
        fno_set = fetch_live_fno_exclusion_set(use_cache=use_cache)
        merged_syms = sorted({s for s in fno_set if not s.startswith("^")} | {s for s, _ in NSE_FUTURES_UNIVERSE if not s.startswith("^")})
    targets = [(sym, SYMBOL_TO_RAW_SECTOR.get(sym, "Futures")) for sym in merged_syms]
    return (f"All NSE Futures Stocks ({len(targets)})", targets)


def evaluate_bearish_futures_stock(
    symbol: str,
    sector: str,
    min_close: float = 100.0,
    min_volume: int = 500000,
    use_cache: bool = True,
    latest_session_date: Optional[str] = None,
    expected_dates: Optional[List[str]] = None,
) -> Optional[Dict[str, Any]]:
    daily_raw = fetch_yahoo_bars(symbol, "1d", "6mo", use_cache=use_cache)
    if not daily_raw or len(daily_raw) < 15:
        return None
    daily = [dict(b) for b in daily_raw]

    # Sync today's live/latest session bar AND any missing intermediate dates (e.g. yesterday if Yahoo 1D skipped it)
    last_daily_date = str(daily[-1].get("date") or "")
    target_date = latest_session_date or get_market_status(use_cache=use_cache).get("lastTradingDate") or last_daily_date
    exp_dates = expected_dates if expected_dates is not None else _get_recent_nse_trading_dates(use_cache=use_cache)
    daily_dates_set = {str(b.get("date") or "") for b in daily}
    missing_prev_dates = [d for d in exp_dates if d < target_date and d not in daily_dates_set]

    if missing_prev_dates:
        gh_fill = fetch_groww_cash_hourly(symbol, use_cache=use_cache, ttl_seconds=22)
        if not gh_fill:
            gh_fill = fetch_yahoo_bars(symbol, "1h", "10d", use_cache=use_cache)
        if gh_fill:
            daily = _patch_missing_daily_bars(
                daily,
                gh_fill,
                max_date=target_date,
                overwrite_dates=set(missing_prev_dates),
            )
            last_daily_date = str(daily[-1].get("date") or "")

    if target_date > last_daily_date:
        gs = fetch_groww_spot_quote(symbol, use_cache=use_cache, ttl_seconds=18)
        gh = None if gs else fetch_groww_cash_hourly(symbol, use_cache=use_cache, ttl_seconds=22)
        if gs and gs.get("ltp"):
            ltp_val = float(gs["ltp"])
            op_val = float(gs.get("open") or ltp_val)
            hi_val = max(float(gs.get("high") or ltp_val), ltp_val, op_val)
            lo_val = min(float(gs.get("low") or ltp_val), ltp_val, op_val)
            vol_val = int(gs.get("volume") or 0)
            if not vol_val:
                gh = fetch_groww_cash_hourly(symbol, use_cache=use_cache, ttl_seconds=22)
                if gh:
                    vol_val = sum(int(b.get("volume") or 0) for b in gh if b.get("date") == target_date)
            daily.append(
                {
                    "ts": int(daily[-1].get("ts") or 0) + 86400,
                    "date": target_date,
                    "hhmm": "09:15",
                    "time": target_date,
                    "open": round(op_val, 2),
                    "high": round(hi_val, 2),
                    "low": round(lo_val, 2),
                    "close": round(ltp_val, 2),
                    "volume": vol_val,
                }
            )
        elif gh:
            sess_bars = [b for b in gh if b.get("date") == target_date]
            if not sess_bars and str(gh[-1].get("date") or "") > last_daily_date:
                target_date = str(gh[-1]["date"])
                sess_bars = [b for b in gh if b.get("date") == target_date]
            if sess_bars:
                daily.append(
                    {
                        "ts": int(sess_bars[-1].get("ts") or 0),
                        "date": target_date,
                        "hhmm": "09:15",
                        "time": target_date,
                        "open": round(float(sess_bars[0]["open"]), 2),
                        "high": round(max(float(b["high"]) for b in sess_bars), 2),
                        "low": round(min(float(b["low"]) for b in sess_bars), 2),
                        "close": round(float(sess_bars[-1]["close"]), 2),
                        "volume": sum(int(b.get("volume") or 0) for b in sess_bars),
                    }
                )

    d_cur = daily[-1]
    d_prev = daily[-2]

    # Filter 5 & 6 first (fast short-circuit)
    if d_cur["close"] < min_close or int(d_cur["volume"]) < min_volume:
        return None

    # Filter 1 & 2: Daily Low < 1 day ago Low AND Daily Close < 1 day ago Close
    low_lt_prev = d_cur["low"] < d_prev["low"]
    close_lt_prev = d_cur["close"] < d_prev["close"]
    if not (low_lt_prev and close_lt_prev):
        return None

    # Filter 3: Daily EMA(close, 4) < Daily EMA(close, 7)
    d_closes = [float(b["close"]) for b in daily]
    d_ema4_series = compute_ema_series(d_closes, 4)
    d_ema7_series = compute_ema_series(d_closes, 7)
    d_ema4 = d_ema4_series[-1]
    d_ema7 = d_ema7_series[-1]
    if d_ema4 is None or d_ema7 is None or d_ema4 >= d_ema7:
        return None

    # Filter 4: Weekly EMA(close, 4) < Weekly EMA(close, 7)
    weekly_raw = fetch_yahoo_bars(symbol, "1wk", "2y", use_cache=use_cache)
    if not weekly_raw or len(weekly_raw) < 10:
        return None
    weekly_by_date: Dict[str, Dict[str, Any]] = {}
    for b in weekly_raw:
        if b["close"] > 0 and b["high"] > 0:
            weekly_by_date[b["date"]] = b
    weekly = [weekly_by_date[k] for k in sorted(weekly_by_date.keys())]
    if len(weekly) < 10:
        return None
    w_closes = [float(b["close"]) for b in weekly]
    try:
        cur_dt = datetime.strptime(str(d_cur["date"])[:10], "%Y-%m-%d").date()
        last_w_dt = datetime.strptime(str(weekly[-1]["date"])[:10], "%Y-%m-%d").date()
        if (cur_dt - last_w_dt).days < 7:
            w_closes[-1] = float(d_cur["close"])
        elif cur_dt > last_w_dt:
            w_closes.append(float(d_cur["close"]))
    except Exception:
        pass
    w_ema4 = compute_ema_series(w_closes, 4)[-1]
    w_ema7 = compute_ema_series(w_closes, 7)[-1]
    if w_ema4 is None or w_ema7 is None or w_ema4 >= w_ema7:
        return None

    # All 6 filters passed -> compute ATM PE setup using exact F&O Scanner Target & Stop Loss logic
    try:
        setup = evaluate_hourly_vwap_pivot(
            symbol,
            mode="bearish",
            use_cache=use_cache,
            target_strike_key="pe_atm",
        )
    except Exception:
        return None

    pe_atm = setup["optionCharts"]["pe_atm"]
    bars_1h = setup.get("bars", [])
    prev_spot_low = round(float(d_prev["low"]), 2)
    break_bar = next((b for b in bars_1h if b["low"] < prev_spot_low), None)
    spot_low_broken_at = break_bar["hhmm"] if break_bar else (bars_1h[-1]["hhmm"] if bars_1h else "Intraday")

    hv_val = float(setup.get("hvPct", 28.0)) / 100.0
    bf_cross = _detect_bearish_15m_cross(
        sym=symbol,
        sess_date=str(setup.get("sessionDate") or d_cur["date"]),
        bars_1h=bars_1h,
        fallback_low=d_cur["low"],
        fallback_high=d_cur["high"],
        use_cache=use_cache,
        live_poll=False,
        pe_atm=pe_atm,
        hv=hv_val,
    )
    first_15m_low = bf_cross["first15mLow"]
    first_15m_high = bf_cross["first15mHigh"]
    first_15m_low_broken = bf_cross["first15mLowBroken"]
    first_15m_low_broken_at = bf_cross["first15mLowBrokenAt"]
    opt_first_15m_high = bf_cross["optFirst15mHigh"]
    opt_first_15m_low = bf_cross["optFirst15mLow"]
    opt_first_15m_high_broken = bf_cross["optFirst15mHighBroken"]
    opt_first_15m_high_broken_at = bf_cross["optFirst15mHighBrokenAt"]
    bf_entry_ready = bf_cross["entryReady"]
    bf_entry_at = bf_cross["entryTriggeredAt"]
    bf_entry_trigger = bf_cross["entryTrigger"]
    live_spot = float(setup.get("spotClose") or d_cur["close"])
    daily_low = (
        min([float(d_cur["low"])] + [float(b["low"]) for b in bars_1h])
        if bars_1h
        else float(d_cur["low"])
    )
    prev_close_val = float(setup.get("prevClose") or d_prev["close"])
    change_pct = round(((live_spot - prev_close_val) / prev_close_val) * 100.0, 2) if prev_close_val else 0.0
    bf_move_150_ok = _passes_entry_move_150(change_pct, "bearish")

    bf_plan = build_bearish_breakout_option_plan(
        pe_atm=pe_atm,
        first_15m_low=first_15m_low,
        first_15m_high=first_15m_high,
        first_15m_low_broken=first_15m_low_broken,
        first_15m_low_broken_at=first_15m_low_broken_at,
        post_cross_spot_bars=bf_cross.get("postCrossSpotBars"),
        spot_close=live_spot,
        hv=hv_val,
        opt_first_15m_high=opt_first_15m_high,
    )

    spot_sl_level = round(float(first_15m_high), 2) if first_15m_high is not None else float(setup["spotStopLoss"]["level"])
    spot_sl_broken = round(live_spot, 2) > spot_sl_level

    return {
        "symbol": symbol,
        "displaySymbol": display_name(symbol),
        "sector": sector,
        "sessionDate": setup.get("sessionDate"),
        "lastPrice": round(live_spot, 2),
        "prevClose": round(prev_close_val, 2),
        "changePct": change_pct,
        "spotMove150Passed": bf_move_150_ok,
        "dailyLow": round(daily_low, 2),
        "prevDailyLow": prev_spot_low,
        "spotLowBroken": True,
        "spotLowBrokenAt": spot_low_broken_at,
        "first15mLow": first_15m_low,
        "first15mHigh": first_15m_high,
        "first15mLowBroken": first_15m_low_broken,
        "first15mLowBrokenAt": first_15m_low_broken_at,
        "optFirst15mHigh": opt_first_15m_high,
        "optFirst15mLow": opt_first_15m_low,
        "optFirst15mHighBroken": opt_first_15m_high_broken,
        "optFirst15mHighBrokenAt": opt_first_15m_high_broken_at,
        "first1hLow": first_15m_low,
        "first1hLowBroken": first_15m_low_broken,
        "first1hLowBrokenAt": first_15m_low_broken_at,
        "optFirst1hHigh": opt_first_15m_high,
        "optFirst1hHighBroken": opt_first_15m_high_broken,
        "optFirst1hHighBrokenAt": opt_first_15m_high_broken_at,
        "entryReady": bool(bf_entry_ready and bf_move_150_ok),
        "entryTrigger": bf_entry_trigger,
        "entryTriggeredAt": bf_entry_at,
        "spotCloseBelowPrevLow": round(live_spot, 2) < prev_spot_low,
        "spotVwap": setup.get("currentVwap"),
        "vwapAngleDeg": float(setup["vwapAngle"]["currentDeg"]),
        "volume": int(d_cur["volume"]),
        "dailyEma4": round(float(d_ema4), 2),
        "dailyEma7": round(float(d_ema7), 2),
        "weeklyEma4": round(float(w_ema4), 2),
        "weeklyEma7": round(float(w_ema7), 2),
        "lastBarTime": setup.get("lastTradingBarTime") or (bars_1h[-1]["time"] if bars_1h else d_cur["date"]),
        "spotPlan": bf_plan["spotPlan"],
        "spotStopLoss": {
            "level": spot_sl_level,
            "brokenOnLastClose": spot_sl_broken,
            "ruleText": f"Exit immediately if Spot breaks above 1st 15m (09:15–09:30) High ₹{spot_sl_level:.2f}",
        },
        "atmPe": {
            "contract": pe_atm["contract"],
            "strike": pe_atm["strike"],
            "lotSize": pe_atm["lotSize"],
            "expiryDate": pe_atm.get("expiryDate"),
            "expiryLabel": pe_atm.get("expiryLabel"),
            "dteDays": pe_atm.get("dteDays"),
            "rolledToNextExpiry": pe_atm.get("rolledToNextExpiry"),
            "priceSource": pe_atm.get("priceSource"),
            "impliedVolPct": pe_atm.get("impliedVolPct"),
            "entryPremium": bf_plan["entryPremium"],
            "entryRule": bf_plan["entryRule"],
            "currentPremium": pe_atm["currentPremium"],
            "firstCandleLowSl": bf_plan["firstCandleLowSl"],
            "capitalPerLot": bf_plan["capitalPerLot"],
            "stopLossValuePerLot": bf_plan["stopLossValuePerLot"],
            "supportPivot": None,
            "touchedOptionVwap": bool(pe_atm.get("touchedCurrentVwap") or pe_atm.get("touched1015Vwap")),
            "target1Label": bf_plan["target1Label"],
            "target1Price": bf_plan["target1Price"],
            "target1ProfitPerLot": bf_plan["target1ProfitPerLot"],
            "target3Label": bf_plan["target3Label"],
            "target3Price": bf_plan["target3Price"],
            "target3ProfitPerLot": bf_plan["target3ProfitPerLot"],
            "activeTsl": bf_plan["activeTsl"],
            "targets": bf_plan["targets"],
            "pivotsBasis": "1st 15m Low / High (1:3 TSL)",
        },
    }


def run_bearish_futures_scan(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    universe_id = str(cfg.get("universe", "all_futures"))
    custom_symbols = cfg.get("customSymbols") or []
    try:
        min_close = max(1.0, float(cfg.get("minClose", 100.0)))
    except (TypeError, ValueError):
        min_close = 100.0
    try:
        min_volume = max(0, int(cfg.get("minVolume", 500000)))
    except (TypeError, ValueError):
        min_volume = 500000
    use_cache = not bool(cfg.get("forceRefresh", False))

    universe_label, targets = build_bearish_futures_universe(
        universe_id, custom_symbols, use_cache=use_cache
    )
    market_info = get_market_status(use_cache=use_cache)
    sector_summary = fetch_sector_rankings("latest", use_cache=use_cache)
    results: List[Dict[str, Any]] = []

    latest_sess_date = market_info.get("lastTradingDate")
    expected_dates = _get_recent_nse_trading_dates(use_cache=use_cache)
    max_workers = min(8, max(2, len(targets)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        futs = [
            pool.submit(
                evaluate_bearish_futures_stock,
                sym,
                sec,
                min_close,
                min_volume,
                use_cache,
                latest_sess_date,
                expected_dates,
            )
            for sym, sec in targets
        ]
        for fut in concurrent.futures.as_completed(futs):
            try:
                res = fut.result()
                if res is not None:
                    res["sectorConfirmation"] = compute_sector_confirmation(
                        res["symbol"], res["sector"], "bearish", sector_summary
                    )
                    results.append(res)
            except Exception:
                pass

    results.sort(
        key=lambda r: (
            -int(r["entryReady"]),
            str(r.get("entryTriggeredAt") or "99:99"),
            -int(r["sectorConfirmation"]["confirmed"]),
            r["changePct"],
            -r["volume"],
            r["displaySymbol"],
        )
    )

    return {
        "scannedAt": datetime.now(timezone.utc).isoformat(),
        "universeId": universe_id,
        "universeLabel": universe_label,
        "universeCount": len(targets),
        "minClose": min_close,
        "minVolume": min_volume,
        "marketStatus": market_info["marketStatus"],
        "lastTradingDate": market_info["lastTradingDate"],
        "lastTradingBarTime": market_info["lastTradingBarTime"],
        "matchedCount": len(results),
        "alertCount": sum(1 for r in results if r["entryReady"]),
        "durationMs": int((time.time() - start) * 1000),
        "sectorSummary": sector_summary,
        "results": results,
    }


def run_journal_live_prices(config: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    start = time.time()
    cfg = config or {}
    raw_items = cfg.get("items") or []
    use_cache = not bool(cfg.get("forceRefresh", False))
    prices: Dict[str, Dict[str, Any]] = {}

    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        item_id = str(item.get("id") or "").strip()
        sym = normalize_symbol(str(item.get("symbol") or ""))
        if not item_id or not sym:
            continue
        grouped.setdefault(sym, []).append(item)

    def _resolve_symbol_items(sym: str, sym_items: List[Dict[str, Any]]) -> List[Tuple[str, Dict[str, Any]]]:
        resolved: List[Tuple[str, Dict[str, Any]]] = []
        chain = fetch_groww_option_chain(sym, use_cache=use_cache, ttl_seconds=20)
        spot_quote = fetch_groww_spot_quote(sym, use_cache=use_cache, ttl_seconds=18)
        daily_bars: Optional[List[Dict[str, Any]]] = None
        spot_val = float(spot_quote["ltp"]) if spot_quote and spot_quote.get("ltp") else None
        if spot_val is None:
            daily_bars = fetch_yahoo_bars(sym, "1d", "1mo", use_cache=True)
            if daily_bars:
                spot_val = float(daily_bars[-1]["close"])

        contracts = (chain or {}).get("contracts") or {}
        expiry_date = (chain or {}).get("expiryDate")
        hv = compute_realized_hv(daily_bars) if daily_bars else 0.28
        today_str = datetime.now(IST_TZ).strftime("%Y-%m-%d")
        exp_info = resolve_active_nse_expiry(sym, today_str)
        dte_days = max(0.35, float(exp_info.get("dteDays") or 7.0))

        for item in sym_items:
            item_id = str(item["id"])
            raw_contract = str(item.get("optionContract") or "").replace(",", "").upper()
            opt_type = str(item.get("optionType") or "").upper()
            if opt_type not in ("CE", "PE"):
                opt_type = "PE" if "PE" in raw_contract else "CE"

            nums = re.findall(r"\d+(?:\.\d+)?", raw_contract)
            strike_num: Optional[float] = float(nums[-1]) if nums else None
            ltp: Optional[float] = None
            price_source = "Live Option"

            if strike_num is not None and contracts:
                c_key = f"{_fmt_strike(strike_num)}|{opt_type}"
                hit = contracts.get(c_key)
                if not hit:
                    # Try closest numeric strike match in case of decimal formatting differences
                    for ck, cdata in contracts.items():
                        if cdata.get("optType") == opt_type and abs(float(cdata.get("strike") or 0) - strike_num) < 0.05:
                            hit = cdata
                            break
                if hit and float(hit.get("ltp") or 0) > 0:
                    ltp = round(float(hit["ltp"]), 2)
                    price_source = "NSE Live Option"

            if ltp is None and strike_num is not None and spot_val is not None and spot_val > 0:
                if daily_bars is None:
                    daily_bars = fetch_yahoo_bars(sym, "1d", "1mo", use_cache=True)
                    if daily_bars:
                        hv = compute_realized_hv(daily_bars)
                bsm_px, _ = bsm_option_price(spot_val, strike_num, opt_type, hv, dte_days / 365.0)
                if bsm_px > 0:
                    ltp = round(float(bsm_px), 2)
                    price_source = "Spot BSM Estimate"

            if ltp is not None:
                resolved.append(
                    (
                        item_id,
                        {
                            "ltp": ltp,
                            "spotLtp": round(float(spot_val), 2) if spot_val else None,
                            "priceSource": price_source,
                            "expiryDate": expiry_date or exp_info.get("expiryDate"),
                        },
                    )
                )
        return resolved

    if grouped:
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(grouped))) as pool:
            futs = [pool.submit(_resolve_symbol_items, sym, items) for sym, items in grouped.items()]
            for fut in concurrent.futures.as_completed(futs):
                try:
                    for item_id, pdata in fut.result():
                        prices[item_id] = pdata
                except Exception:
                    pass

    return {
        "refreshedAt": datetime.now(IST_TZ).strftime("%H:%M:%S IST"),
        "refreshedIso": datetime.now(timezone.utc).isoformat(),
        "durationMs": int((time.time() - start) * 1000),
        "prices": prices,
    }


def _fetch_yahoo_1m_session_with_meta(
    symbol: str,
    use_cache: bool = True,
    ttl_seconds: int = 10,
) -> Tuple[List[Dict[str, Any]], Optional[float], Optional[float]]:
    """
    Fetch 1-minute tick bars plus official previousClose & regularMarketPrice for an index.
    Tries 1d first for crisp today-session speed, falling back to 5d when market is closed or before open.
    """
    cache_key = hashlib.md5(f"idx_1m_meta|{symbol}|v1".encode()).hexdigest()
    if use_cache:
        cached = _read_cache(cache_key, ttl_seconds=ttl_seconds)
        if isinstance(cached, dict) and cached.get("bars"):
            return (
                cached["bars"],
                cached.get("prevClose"),
                cached.get("regularMarketPrice"),
            )

    encoded_sym = urllib.parse.quote(symbol)
    hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]
    random.shuffle(hosts)

    chosen_bars: List[Dict[str, Any]] = []
    chosen_prev_close: Optional[float] = None
    chosen_reg_price: Optional[float] = None

    for rng in ("1d", "5d"):
        payload = None
        for attempt in range(2):
            host = hosts[attempt % len(hosts)]
            url = f"https://{host}/v8/finance/chart/{encoded_sym}?interval=1m&range={rng}"
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
            )
            try:
                with urllib.request.urlopen(req, timeout=7) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    break
            except Exception:
                time.sleep(0.15)
                continue

        if not payload:
            continue

        try:
            res = payload["chart"]["result"][0]
            meta = res.get("meta") or {}
            timestamps = res.get("timestamp") or []
            quote = res["indicators"]["quote"][0]
            opens = quote.get("open") or []
            highs = quote.get("high") or []
            lows = quote.get("low") or []
            closes = quote.get("close") or []
        except (KeyError, IndexError, TypeError):
            continue

        parsed_bars: List[Dict[str, Any]] = []
        for i, ts in enumerate(timestamps):
            c = closes[i] if i < len(closes) else None
            if c is None or not math.isfinite(c):
                continue
            o = opens[i] if i < len(opens) and opens[i] is not None and math.isfinite(opens[i]) else c
            h = highs[i] if i < len(highs) and highs[i] is not None and math.isfinite(highs[i]) else c
            l = lows[i] if i < len(lows) and lows[i] is not None and math.isfinite(lows[i]) else c
            dt_ist = datetime.fromtimestamp(int(ts), tz=IST_TZ)
            hhmm = dt_ist.strftime("%H:%M")
            if hhmm < "09:15" or hhmm > "15:30":
                continue
            parsed_bars.append(
                {
                    "ts": int(ts),
                    "date": dt_ist.strftime("%Y-%m-%d"),
                    "hhmm": hhmm,
                    "time": dt_ist.strftime("%Y-%m-%d %H:%M"),
                    "open": round(float(o), 2),
                    "high": round(float(h), 2),
                    "low": round(float(l), 2),
                    "close": round(float(c), 2),
                }
            )

        if parsed_bars:
            chosen_bars = parsed_bars
            raw_prev = meta.get("previousClose") if rng == "1d" else None
            if raw_prev is None and rng == "1d":
                raw_prev = meta.get("chartPreviousClose")
            chosen_prev_close = round(float(raw_prev), 2) if raw_prev else None
            raw_reg = meta.get("regularMarketPrice")
            chosen_reg_price = round(float(raw_reg), 2) if raw_reg else None
            break

    if chosen_bars:
        _write_cache(
            cache_key,
            {
                "bars": chosen_bars,
                "prevClose": chosen_prev_close,
                "regularMarketPrice": chosen_reg_price,
            },
        )
        return chosen_bars, chosen_prev_close, chosen_reg_price

    stale = _read_cache(cache_key, allow_stale=True)
    if isinstance(stale, dict) and stale.get("bars"):
        return stale["bars"], stale.get("prevClose"), stale.get("regularMarketPrice")
    return [], None, None


def _resolve_index_session_and_prev_close(
    symbol: str,
    bars_1m: List[Dict[str, Any]],
    meta_prev_close: Optional[float],
    target_date: str,
    use_cache: bool = True,
) -> Tuple[List[Dict[str, Any]], float]:
    session_bars = [b for b in bars_1m if b["date"] == target_date]
    prev_close: Optional[float] = None

    prior_bars = [b for b in bars_1m if b["date"] < target_date]
    daily_bars = fetch_yahoo_bars(symbol, "1d", "10d", use_cache=use_cache, ttl_seconds=120) or []
    prior_daily = [b for b in daily_bars if b["date"] < target_date]
    if prior_daily:
        prev_close = round(float(prior_daily[-1]["close"]), 2)
    elif meta_prev_close and meta_prev_close > 0:
        prev_close = round(float(meta_prev_close), 2)
    elif prior_bars:
        prev_close = round(float(prior_bars[-1]["close"]), 2)
    elif session_bars:
        prev_close = round(float(session_bars[0]["open"]), 2)
    else:
        prev_close = 0.0

    # If Yahoo daily bar matches official prevClose closely or meta_prev_close is available for today, prefer official prior_daily close
    if meta_prev_close and meta_prev_close > 0 and not prior_daily:
        prev_close = round(float(meta_prev_close), 2)

    return session_bars, float(prev_close or 0.0)


def _classify_divergence(nifty_pct: float, bn_pct: float) -> Tuple[bool, str, str]:
    if nifty_pct > 0 and bn_pct < 0:
        return True, "NIFTY_GREEN_BN_RED", "Nifty 50 Green · Bank Nifty Red"
    if nifty_pct < 0 and bn_pct > 0:
        return True, "NIFTY_RED_BN_GREEN", "Nifty 50 Red · Bank Nifty Green"
    if nifty_pct > 0 and bn_pct > 0:
        return False, "BOTH_GREEN", "Aligned Green (Both Positive)"
    if nifty_pct < 0 and bn_pct < 0:
        return False, "BOTH_RED", "Aligned Red (Both Negative)"
    return False, "FLAT", "Flat / Neutral"


def fetch_index_divergence(use_cache: bool = True, live_poll: bool = False) -> Dict[str, Any]:
    start = time.time()
    ttl = 8 if live_poll else 10

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f_nifty = pool.submit(_fetch_yahoo_1m_session_with_meta, "^NSEI", use_cache, ttl)
        f_bn = pool.submit(_fetch_yahoo_1m_session_with_meta, "^NSEBANK", use_cache, ttl)
        n_bars, n_meta_prev, _ = f_nifty.result()
        bn_bars, bn_meta_prev, _ = f_bn.result()

    n_dates = {b["date"] for b in n_bars}
    bn_dates = {b["date"] for b in bn_bars}
    common_dates = sorted(n_dates & bn_dates)
    all_dates = sorted(n_dates | bn_dates)
    session_date = (
        common_dates[-1]
        if common_dates
        else (all_dates[-1] if all_dates else datetime.now(IST_TZ).strftime("%Y-%m-%d"))
    )

    n_session, n_prev_close = _resolve_index_session_and_prev_close(
        "^NSEI", n_bars, n_meta_prev, session_date, use_cache=use_cache
    )
    bn_session, bn_prev_close = _resolve_index_session_and_prev_close(
        "^NSEBANK", bn_bars, bn_meta_prev, session_date, use_cache=use_cache
    )

    n_by_hhmm = {b["hhmm"]: b for b in n_session}
    bn_by_hhmm = {b["hhmm"]: b for b in bn_session}
    all_hhmm = sorted(set(n_by_hhmm.keys()) | set(bn_by_hhmm.keys()))

    ticks: List[Dict[str, Any]] = []
    last_n_bar: Optional[Dict[str, Any]] = None
    last_bn_bar: Optional[Dict[str, Any]] = None

    for hhmm in all_hhmm:
        if hhmm in n_by_hhmm:
            last_n_bar = n_by_hhmm[hhmm]
        if hhmm in bn_by_hhmm:
            last_bn_bar = bn_by_hhmm[hhmm]
        if last_n_bar is None or last_bn_bar is None:
            continue

        n_spot = round(float(last_n_bar["close"]), 2)
        bn_spot = round(float(last_bn_bar["close"]), 2)
        n_pts = round(n_spot - n_prev_close, 2) if n_prev_close > 0 else 0.0
        bn_pts = round(bn_spot - bn_prev_close, 2) if bn_prev_close > 0 else 0.0
        n_pct = round((n_pts / n_prev_close) * 100.0, 3) if n_prev_close > 0 else 0.0
        bn_pct = round((bn_pts / bn_prev_close) * 100.0, 3) if bn_prev_close > 0 else 0.0

        is_div, div_dir, div_label = _classify_divergence(n_pct, bn_pct)
        spread_pct = round(abs(n_pct - bn_pct), 3)

        ticks.append(
            {
                "time": f"{session_date} {hhmm}",
                "hhmm": hhmm,
                "niftyPrice": n_spot,
                "niftyOpen": round(float(last_n_bar["open"]), 2),
                "niftyHigh": round(float(last_n_bar["high"]), 2),
                "niftyLow": round(float(last_n_bar["low"]), 2),
                "niftyChangePts": n_pts,
                "niftyChangePct": n_pct,
                "niftyColor": "GREEN" if n_pct > 0 else ("RED" if n_pct < 0 else "FLAT"),
                "bankNiftyPrice": bn_spot,
                "bankNiftyOpen": round(float(last_bn_bar["open"]), 2),
                "bankNiftyHigh": round(float(last_bn_bar["high"]), 2),
                "bankNiftyLow": round(float(last_bn_bar["low"]), 2),
                "bankNiftyChangePts": bn_pts,
                "bankNiftyChangePct": bn_pct,
                "bankNiftyColor": "GREEN" if bn_pct > 0 else ("RED" if bn_pct < 0 else "FLAT"),
                "isDivergence": is_div,
                "divergenceDirection": div_dir,
                "divergenceLabel": div_label,
                "spreadPct": spread_pct,
            }
        )

    # Group contiguous divergence periods
    divergence_windows: List[Dict[str, Any]] = []
    cur_win: Optional[Dict[str, Any]] = None
    for t in ticks:
        if t["isDivergence"]:
            if cur_win is None or cur_win["direction"] != t["divergenceDirection"]:
                if cur_win is not None:
                    divergence_windows.append(cur_win)
                cur_win = {
                    "startTime": t["hhmm"],
                    "endTime": t["hhmm"],
                    "direction": t["divergenceDirection"],
                    "label": t["divergenceLabel"],
                    "tickCount": 1,
                    "peakSpreadPct": t["spreadPct"],
                    "peakSpreadTime": t["hhmm"],
                    "startNifty": t["niftyPrice"],
                    "endNifty": t["niftyPrice"],
                    "startNiftyPct": t["niftyChangePct"],
                    "endNiftyPct": t["niftyChangePct"],
                    "startBankNifty": t["bankNiftyPrice"],
                    "endBankNifty": t["bankNiftyPrice"],
                    "startBankNiftyPct": t["bankNiftyChangePct"],
                    "endBankNiftyPct": t["bankNiftyChangePct"],
                }
            else:
                cur_win["endTime"] = t["hhmm"]
                cur_win["tickCount"] += 1
                cur_win["endNifty"] = t["niftyPrice"]
                cur_win["endNiftyPct"] = t["niftyChangePct"]
                cur_win["endBankNifty"] = t["bankNiftyPrice"]
                cur_win["endBankNiftyPct"] = t["bankNiftyChangePct"]
                if t["spreadPct"] > cur_win["peakSpreadPct"]:
                    cur_win["peakSpreadPct"] = t["spreadPct"]
                    cur_win["peakSpreadTime"] = t["hhmm"]
        else:
            if cur_win is not None:
                divergence_windows.append(cur_win)
                cur_win = None
    if cur_win is not None:
        divergence_windows.append(cur_win)

    latest_tick = ticks[-1] if ticks else None
    latest_hhmm = latest_tick["hhmm"] if latest_tick else "15:30"
    market_info = get_market_status(
        use_cache=True,
        fallback_date=session_date,
        fallback_bar_time=f"{session_date} {latest_hhmm}",
    )

    n_day_open = round(float(n_session[0]["open"]), 2) if n_session else (latest_tick["niftyPrice"] if latest_tick else 0.0)
    n_day_high = round(max(float(b["high"]) for b in n_session), 2) if n_session else (latest_tick["niftyPrice"] if latest_tick else 0.0)
    n_day_low = round(min(float(b["low"]) for b in n_session), 2) if n_session else (latest_tick["niftyPrice"] if latest_tick else 0.0)

    bn_day_open = round(float(bn_session[0]["open"]), 2) if bn_session else (latest_tick["bankNiftyPrice"] if latest_tick else 0.0)
    bn_day_high = round(max(float(b["high"]) for b in bn_session), 2) if bn_session else (latest_tick["bankNiftyPrice"] if latest_tick else 0.0)
    bn_day_low = round(min(float(b["low"]) for b in bn_session), 2) if bn_session else (latest_tick["bankNiftyPrice"] if latest_tick else 0.0)

    div_ticks = [t for t in ticks if t["isDivergence"]]
    n_green_bn_red_ticks = sum(1 for t in div_ticks if t["divergenceDirection"] == "NIFTY_GREEN_BN_RED")
    n_red_bn_green_ticks = sum(1 for t in div_ticks if t["divergenceDirection"] == "NIFTY_RED_BN_GREEN")
    peak_tick = max(div_ticks, key=lambda t: t["spreadPct"]) if div_ticks else (max(ticks, key=lambda t: t["spreadPct"]) if ticks else None)

    current_div_state = (
        {
            "isDivergence": latest_tick["isDivergence"],
            "direction": latest_tick["divergenceDirection"],
            "label": latest_tick["divergenceLabel"],
            "spreadPct": latest_tick["spreadPct"],
            "asOfTime": latest_tick["hhmm"],
            "activeWindowStart": (
                divergence_windows[-1]["startTime"]
                if latest_tick["isDivergence"] and divergence_windows
                else None
            ),
        }
        if latest_tick
        else {
            "isDivergence": False,
            "direction": "FLAT",
            "label": "No Intraday Ticks Yet",
            "spreadPct": 0.0,
            "asOfTime": "--:--",
            "activeWindowStart": None,
        }
    )

    return {
        "sessionDate": session_date,
        "fetchedAt": datetime.now(IST_TZ).strftime("%H:%M:%S IST"),
        "fetchedIso": datetime.now(timezone.utc).isoformat(),
        "monitoringUntil": "15:30 IST",
        "durationMs": int((time.time() - start) * 1000),
        **market_info,
        "nifty": {
            "symbol": "^NSEI",
            "name": "Nifty 50",
            "spotPrice": latest_tick["niftyPrice"] if latest_tick else 0.0,
            "prevClose": n_prev_close,
            "open": n_day_open,
            "high": n_day_high,
            "low": n_day_low,
            "changePts": latest_tick["niftyChangePts"] if latest_tick else 0.0,
            "changePct": latest_tick["niftyChangePct"] if latest_tick else 0.0,
            "color": latest_tick["niftyColor"] if latest_tick else "FLAT",
            "lastTickTime": latest_hhmm,
        },
        "bankNifty": {
            "symbol": "^NSEBANK",
            "name": "Bank Nifty",
            "spotPrice": latest_tick["bankNiftyPrice"] if latest_tick else 0.0,
            "prevClose": bn_prev_close,
            "open": bn_day_open,
            "high": bn_day_high,
            "low": bn_day_low,
            "changePts": latest_tick["bankNiftyChangePts"] if latest_tick else 0.0,
            "changePct": latest_tick["bankNiftyChangePct"] if latest_tick else 0.0,
            "color": latest_tick["bankNiftyColor"] if latest_tick else "FLAT",
            "lastTickTime": latest_hhmm,
        },
        "currentDivergence": current_div_state,
        "summary": {
            "totalTicks": len(ticks),
            "divergenceTicks": len(div_ticks),
            "divergencePctOfSession": round((len(div_ticks) / len(ticks)) * 100.0, 1) if ticks else 0.0,
            "niftyGreenBnRedTicks": n_green_bn_red_ticks,
            "niftyRedBnGreenTicks": n_red_bn_green_ticks,
            "hasDivergenceToday": len(div_ticks) > 0,
            "peakSpreadPct": peak_tick["spreadPct"] if peak_tick else 0.0,
            "peakSpreadTime": peak_tick["hhmm"] if peak_tick else "--:--",
            "firstTickTime": ticks[0]["hhmm"] if ticks else "--:--",
            "lastTickTime": latest_hhmm,
        },
        "divergenceWindows": divergence_windows,
        "ticks": ticks,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run NSE Futures 1-hour multi-timeframe scanner.")
    parser.add_argument("--config", type=str, help="JSON config string", default=None)
    parser.add_argument("--stdin", action="store_true", help="Read JSON config from stdin")
    parser.add_argument("--intraday", type=str, help="Fetch 1H VWAP & Pivot setup for symbol", default=None)
    parser.add_argument("--backtest", action="store_true", help="Run 60-day 1H historical backtest")
    parser.add_argument("--entry-alerts", action="store_true", help="Evaluate entry alerts for matched symbols")
    parser.add_argument("--journal-prices", action="store_true", help="Fetch live option LTPs for open journal entries")
    parser.add_argument("--sectors", action="store_true", help="Fetch Top 3 Gainer & Loser NSE sectoral indices")
    parser.add_argument("--index-divergence", action="store_true", help="Fetch today's Nifty 50 vs Bank Nifty 1m tick-by-tick divergence monitor")
    parser.add_argument("--swing", action="store_true", help="Run All-NSE Non-F&O ATH/52W High + Keltner(50,5) swing scanner")
    parser.add_argument("--bearish-futures", action="store_true", help="Run Bearish Futures EMA(4)<EMA(7) + Spot Low Breakdown ATM PE scanner")
    parser.add_argument("--mode", type=str, help="bullish or bearish", default="bullish")
    parser.add_argument("--signal-slot", type=str, help="F&O Scanner candle slot (e.g. 09:15, 10:15)", default="09:15")
    parser.add_argument("--force", action="store_true", help="Bypass cache")
    parser.add_argument("--live-poll", action="store_true", help="Use short intraday TTL while keeping daily cache")
    args = parser.parse_args()

    if args.sectors:
        market_info = get_market_status(use_cache=not args.force)
        output = {
            "sectorSummary": fetch_sector_rankings("latest", use_cache=not args.force),
            **market_info,
        }
        sys.stdout.write(json.dumps(output))
        sys.stdout.flush()
        return

    if args.index_divergence:
        output = fetch_index_divergence(use_cache=not args.force, live_poll=bool(args.live_poll))
        sys.stdout.write(json.dumps(output))
        sys.stdout.flush()
        return

    if args.intraday:
        output = evaluate_hourly_vwap_pivot(
            args.intraday,
            mode=args.mode,
            use_cache=not args.force,
            live_poll=bool(args.live_poll),
            signal_slot=args.signal_slot,
        )
        sys.stdout.write(json.dumps(output))
        sys.stdout.flush()
        return

    cfg: Dict[str, Any] = {}
    if args.stdin:
        raw = sys.stdin.read().strip()
        if raw:
            cfg = json.loads(raw)
    elif args.config:
        cfg = json.loads(args.config)

    if args.swing:
        output = run_swing_scan(cfg)
    elif args.bearish_futures:
        output = run_bearish_futures_scan(cfg)
    elif args.entry_alerts:
        output = run_entry_alerts(cfg)
    elif args.journal_prices:
        output = run_journal_live_prices(cfg)
    elif args.backtest:
        output = run_backtest(cfg)
    else:
        output = run_scan(cfg)
    sys.stdout.write(json.dumps(output))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
