#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 web/data.js：把开源平水韵韵字表打包成前端可用的本地字典。

联网环境下运行一次即可（之后网页完全离线，无需再联网）：

    python tools/build_data.py

输出：web/data.js

数据来源（均可再分发）：
  - 平水韵韵字表  DWS-ai-nb/yisheng   data/pingshui.tsv      (韵书数据 MIT，已补录校验)
  - 繁简对照     OpenCC (BYVoid/OpenCC) TSCharacters.txt     (Apache-2.0)

生成结果结构：
    window.RHYME_DATA = {
        order: [...106 个韵部名，按《平水韵》规范顺序...],
        chars: { 简体字: [韵部名, ...] },   // 多音/跨部字会有多个韵部名
        t2s:   { 繁体字: 简体字 },          // 繁→简对照，用于繁体输入兜底
    }
"""

from __future__ import annotations

import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CACHE_DIR = os.path.join(HERE, ".cache")
OUT_PATH = os.path.join(ROOT, "web", "data.js")

# 平水韵 106 韵部的规范顺序：上平 15、下平 15、上声 29、去声 30、入声 17。
PINGSHUI_ORDER = [
    "一东", "二冬", "三江", "四支", "五微", "六鱼", "七虞", "八齐", "九佳", "十灰",
    "十一真", "十二文", "十三元", "十四寒", "十五删",
    "一先", "二萧", "三肴", "四豪", "五歌", "六麻", "七阳", "八庚", "九青", "十蒸",
    "十一尤", "十二侵", "十三覃", "十四盐", "十五咸",
    "一董", "二肿", "三讲", "四纸", "五尾", "六语", "七麌", "八荠", "九蟹", "十贿",
    "十一轸", "十二吻", "十三阮", "十四旱", "十五潸", "十六铣", "十七筱", "十八巧", "十九皓",
    "二十哿", "二十一马", "二十二养", "二十三梗", "二十四迥", "二十五有", "二十六寝",
    "二十七感", "二十八俭", "二十九豏",
    "一送", "二宋", "三绛", "四寘", "五未", "六御", "七遇", "八霁", "九泰", "十卦",
    "十一队", "十二震", "十三问", "十四愿", "十五翰", "十六谏", "十七霰", "十八啸", "十九效",
    "二十号", "二十一个", "二十二祃", "二十三漾", "二十四敬", "二十五径", "二十六宥",
    "二十七沁", "二十八勘", "二十九艳", "三十陷",
    "一屋", "二沃", "三觉", "四质", "五物", "六月", "七曷", "八黠", "九屑", "十药",
    "十一陌", "十二锡", "十三职", "十四缉", "十五合", "十六叶", "十七洽",
]

PINGSHUI_TSV_URL = "https://raw.githubusercontent.com/DWS-ai-nb/yisheng/main/data/pingshui.tsv"
T2S_URL = "https://raw.githubusercontent.com/BYVoid/OpenCC/master/data/dictionary/TSCharacters.txt"

HEADERS = {"User-Agent": "Mozilla/5.0 (souyun-build-data)"}

# 韵部名变体 -> 规范写法（与 PINGSHUI_ORDER 对齐）。
RHYME_ALIAS = {"二十八琰": "二十八俭"}

# 用 record.txt 里用户实际核对过的结果做自检（简体输入 -> 期望韵部，已按顺序排列）。
SELF_CHECK = {
    "崇": ["一东"],
    "群": ["十二文"],
    "山": ["十五删"],
    "贤": ["一先"],
    "岭": ["二十三梗"],
    "峻": ["十二震"],
    "觞": ["七阳"],
    "清": ["八庚"],
    "流": ["十一尤"],
    "水": ["四纸"],
    "曲": ["二沃"],
    "激": ["十二锡"],
    "期": ["四支"],
    "方": ["七阳"],
    "兵": ["八庚"],
    "称": ["十蒸", "二十五径"],
    "宗": ["二冬"],
    "明": ["八庚"],
    "善": ["十六铣", "十七霰"],
    "积": ["四寘", "十一陌"],
    "德": ["四寘", "十三职"],
    "季": ["四寘"],
    "花": ["六麻", "四纸"],
    "棠": ["七阳"],
    "偷": ["十一尤"],
    "海": ["十贿"],
    "中": ["一东", "一送"],
    "暗": ["十三覃", "二十七感", "二十八勘"],
    "讲": ["三讲"],
    "项": ["三讲"],
}


def download(url: str, dest: str) -> bytes:
    request = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
    with open(dest, "wb") as handle:
        handle.write(data)
    return data


def parse_pingshui_tsv(text: str) -> dict[str, list[str]]:
    """解析 yisheng 的 pingshui.tsv（每行：`声部韵目<TAB>字串`）为 字 -> [韵部...]。

    韵目如「上平一东」「下平一先」「上声三讲」「去声一送」「入声一屋」，
    去掉前两个字的声部前缀即得规范韵目名（一东、一先、…）。
    """
    char_map: dict[str, set[str]] = {}
    order_index = {r: i for i, r in enumerate(PINGSHUI_ORDER)}

    for line in text.splitlines():
        line = line.strip()
        if not line or "\t" not in line:
            continue
        raw_name, chars = line.split("\t", 1)
        canon = raw_name[2:]  # 去掉「上平/下平/上声/去声/入声」前缀
        canon = RHYME_ALIAS.get(canon, canon)
        if canon not in order_index:
            print(f"警告：无法识别的韵部名 {raw_name!r} -> {canon!r}")
            continue
        for ch in chars:
            char_map.setdefault(ch, set()).add(canon)

    return {ch: sorted(rhymes, key=lambda r: order_index[r]) for ch, rhymes in char_map.items()}


def parse_t2s(text: str) -> dict[str, list[str]]:
    """解析 OpenCC TSCharacters.txt（每行：繁<TAB>简1 简2 ...）为 繁 -> [简...]。"""
    t2s: dict[str, list[str]] = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        if len(parts) < 2:
            continue
        trad = parts[0]
        simp = [v for v in parts[1:] if v != trad]
        if simp:
            t2s[trad] = simp
    return t2s


def simulate_lookup(ch: str, char_map: dict, t2s: dict) -> list[str]:
    """模拟前端 lookupChar 逻辑，用于自检。"""
    variants = list(t2s.get(ch, [])) + [ch]
    rhymes: list[str] = []
    seen: set[str] = set()
    for v in variants:
        for r in char_map.get(v, []):
            if r not in seen:
                seen.add(r)
                rhymes.append(r)
    order_index = {r: i for i, r in enumerate(PINGSHUI_ORDER)}
    return sorted(rhymes, key=lambda r: order_index.get(r, 10 ** 6))


def run_self_check(char_map: dict, t2s: dict) -> bool:
    print("\n自检（对照 record.txt 已核对结果）：")
    ok = True
    for ch, expected in SELF_CHECK.items():
        got = simulate_lookup(ch, char_map, t2s)
        passed = got == expected
        ok = ok and passed
        mark = "通过" if passed else "失败"
        print(f"  [{mark}] {ch}  期望 {expected}  实际 {got}")
    return ok


def main() -> int:
    os.makedirs(CACHE_DIR, exist_ok=True)

    # 1) 平水韵数据
    try:
        raw = download(PINGSHUI_TSV_URL, os.path.join(CACHE_DIR, "pingshui.tsv"))
        print(f"已下载平水韵数据：{PINGSHUI_TSV_URL}")
    except Exception as exc:  # noqa: BLE001
        print(f"无法下载平水韵数据，请检查网络后重试。\n{exc}", file=sys.stderr)
        return 1

    char_map = parse_pingshui_tsv(raw.decode("utf-8"))
    covered = {r for rhymes in char_map.values() for r in rhymes}
    absent = [r for r in PINGSHUI_ORDER if r not in covered]
    if absent:
        print(f"警告：以下韵部在数据中没有字：{absent}")
    else:
        print(f"韵部完整：{len(PINGSHUI_ORDER)} / 106")

    # 2) 繁简对照（失败不致命，只是繁体输入无法兜底命中）
    t2s: dict[str, list[str]] = {}
    try:
        t2s_raw = download(T2S_URL, os.path.join(CACHE_DIR, "TSCharacters.txt"))
        t2s = parse_t2s(t2s_raw.decode("utf-8"))
        print(f"已下载繁简对照表：{T2S_URL}")
    except Exception as exc:  # noqa: BLE001
        print(f"繁简对照表下载失败（繁体输入将无法命中）：{exc}")

    # 3) 输出
    payload = {"order": PINGSHUI_ORDER, "chars": char_map, "t2s": t2s}
    with open(OUT_PATH, "w", encoding="utf-8") as handle:
        handle.write("// 本文件由 tools/build_data.py 自动生成，请勿手工编辑。\n")
        handle.write("// 数据源：DWS-ai-nb/yisheng pingshui.tsv (MIT) + OpenCC TSCharacters.txt (Apache-2.0)\n")
        handle.write("window.RHYME_DATA = ")
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write(";\n")

    size_kb = os.path.getsize(OUT_PATH) / 1024
    print(f"\n生成完成：{OUT_PATH}")
    print(f"  韵部 {len(PINGSHUI_ORDER)} 个，收录汉字 {len(char_map)} 个，繁简映射 {len(t2s)} 条，约 {size_kb:.0f} KB")

    run_self_check(char_map, t2s)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
