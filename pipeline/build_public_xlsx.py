#!/usr/bin/env python3
"""Build the public 5-tab Excel workbook from public/data/catalog.json.

Generates OPEN-WEIGHT-MODEL-ARK-YYYYMMDD.xlsx with live summary formulas,
modality totals, selection (O/X) validation, and zero-leak XML verification.
Requires openpyxl (kept separate from stdlib-only CI validators).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import zipfile
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
OUT_PUBLIC = ROOT / "public"
OUT_DATA = OUT_PUBLIC / "data"
CATALOG_PATH = OUT_DATA / "catalog.json"
CATALOG_INDEX_PATH = OUT_DATA / "catalog-index.json"
XLSX_NAME_RE = re.compile(r"^OPEN-WEIGHT-MODEL-ARK-([0-9]{8})\.xlsx$")

SHEET_TITLES: dict[str, tuple[str, str]] = {
    "1_모델_일반·대형MoE": (
        "1. 일반 · 공식 오픈웨이트 모델 + 초대형 MoE + 전 도메인 모델 ({n}종)",
        "공식 LLM · 초대형 MoE · 확산 LLM · RAG · 전용 OCR · GUI/CUA · VLA · 이미지/영상 · 3D/비전/월드 · 음성/음악 · 수학/과학 · 보조",
    ),
    "2_무검열·Cyber_LLM": (
        "2. 무검열 LLM & Cyber* 오펜시브·보안 특화 LLM ({n}종)",
        "로컬급 무검열 LLM · 초대형 MoE 무검열 · Cyber* 보안/코딩 LLM",
    ),
    "3_어댑터·LoRA": (
        "3. 공식 · 커뮤니티 어댑터 및 미디어 가속 LoRA ({n}종)",
        "무검열/교정 LLM LoRA + 공식/기능 미디어 LoRA ({n}종)",
    ),
    "4_데이터셋": (
        "4. 학습 · 평가 · 코퍼스 데이터셋 리스트 ({n}종)",
        "코퍼스(Wikipedia 4개국어 · FineWeb-2 KO) + 추론/코딩/에이전트/VLM/안전 벤치마크 ({n}종)",
    ),
}

MODALITY_DESCRIPTIONS: list[tuple[str, str]] = [
    ("멀티모달", "VLM · 옴니모달 LLM · 초대형 멀티모달 MoE · 전용 OCR · GUI/CUA · VLA · 비검열 VLM · VLM/OCR 데이터셋"),
    ("텍스트", "순수 텍스트/코딩/추론/확산/형식수학/보안 LLM · RAG 임베딩/리랭커 · 텍스트 코퍼스/벤치마크"),
    ("이미지/영상", "공식 이미지·영상 생성/편집/업스케일러/아바타 모델 · 미디어 LoRA"),
    ("음성", "TTS · ASR · 음악 생성 · SFX · 실시간 S2S 옴니 음성 모델"),
    ("3D/비전", "3D 에셋 생성(O-Voxel/SDF) · 비전 기하/깊이/분할(DA3/VGGT/SAM 3/DINOv3) · 인터랙티브 월드 모델"),
    ("과학/바이오", "유전체 파운데이션(Evo 2 · AlphaGenome) · 단백질-리간드 구조/결합친화도(Boltz-2)"),
]


def _set_safe_text(cell: Any, value: Any) -> None:
    """Write a non-formula value safely so leading '=' never becomes an Excel formula."""
    if isinstance(value, str) and value.startswith("="):
        cell.value = value
        cell.data_type = "s"
    else:
        cell.value = value


def _parse_date_label(xlsx_name: str) -> tuple[str, dt.datetime]:
    m = XLSX_NAME_RE.match(xlsx_name)
    if not m:
        raise ValueError(f"Invalid public workbook name (expected OPEN-WEIGHT-MODEL-ARK-YYYYMMDD.xlsx): {xlsx_name!r}")
    ymd = m.group(1)
    parsed = dt.datetime.strptime(ymd, "%Y%m%d")
    return parsed.strftime("%Y-%m-%d"), parsed


def build_public_xlsx(catalog: dict[str, Any], out_path: Path) -> dict[str, Any]:
    date_label, stamp = _parse_date_label(out_path.name)
    ym_label = date_label[:7]

    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    wb.properties.creator = "Open-Weight Model Ark"
    wb.properties.lastModifiedBy = "Open-Weight Model Ark"
    wb.properties.title = f"Open-Weight AI Model Ark ({date_label})"
    wb.properties.created = stamp
    wb.properties.modified = stamp

    font_family = "Malgun Gothic"
    thin_side = Side(style="thin", color="D5D8DC")
    med_navy = Side(style="medium", color="1B365D")
    border_cell = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)
    border_total = Border(left=thin_side, right=thin_side, top=med_navy, bottom=med_navy)

    fill_title = PatternFill("solid", fgColor="1B365D")
    fill_sub = PatternFill("solid", fgColor="F4F6F9")
    fill_sec = PatternFill("solid", fgColor="D6EAF8")
    fill_hdr = PatternFill("solid", fgColor="2C3E50")
    fill_tot = PatternFill("solid", fgColor="EAECEE")
    fill_zebra = PatternFill("solid", fgColor="FBFDFE")
    fill_sel_hdr = PatternFill("solid", fgColor="1E8449")
    fill_sel_tot = PatternFill("solid", fgColor="E9F7EF")
    fill_warn_prec = PatternFill("solid", fgColor="FEF9E7")
    fill_native_prec = PatternFill("solid", fgColor="EBF5FB")

    font_title = Font(name=font_family, size=14, bold=True, color="FFFFFF")
    font_sub = Font(name=font_family, size=9.5, color="34495E")
    font_sec = Font(name=font_family, size=11, bold=True, color="1B365D")
    font_hdr = Font(name=font_family, size=10, bold=True, color="FFFFFF")
    font_cell = Font(name=font_family, size=9.5, color="1C2833")
    font_bold = Font(name=font_family, size=9.5, bold=True, color="1C2833")
    font_link = Font(name=font_family, size=9.5, color="1155CC", underline="single")
    font_tot = Font(name=font_family, size=10, bold=True, color="1B365D")
    font_sel_tot = Font(name=font_family, size=10, bold=True, color="145A32")

    mod_styles = {
        "멀티모달": (PatternFill("solid", fgColor="D6EAF8"), Font(name=font_family, size=9.5, bold=True, color="1B4F72")),
        "텍스트": (PatternFill("solid", fgColor="F2F3F4"), Font(name=font_family, size=9.5, bold=True, color="2C3E50")),
        "음성": (PatternFill("solid", fgColor="D5F5E3"), Font(name=font_family, size=9.5, bold=True, color="145A32")),
        "이미지/영상": (PatternFill("solid", fgColor="E8DAEF"), Font(name=font_family, size=9.5, bold=True, color="4A235A")),
        "3D/비전": (PatternFill("solid", fgColor="FDEBD0"), Font(name=font_family, size=9.5, bold=True, color="7E5109")),
        "과학/바이오": (PatternFill("solid", fgColor="D1F2EB"), Font(name=font_family, size=9.5, bold=True, color="0E6251")),
    }

    ws0 = wb.create_sheet("0_요약")
    ws0.views.sheetView[0].showGridLines = True

    sheets = catalog.get("sheets") or []
    if len(sheets) != 4:
        raise ValueError(f"Expected 4 catalog sheets, got {len(sheets)}")

    tot_n = sum(len(sh.get("rows") or []) for sh in sheets)
    headers = [
        "No.",
        "대분류 / 카테고리",
        "모델명 (단일 통합)",
        "모달리티",
        "세부 유형",
        "다운로드 링크 (Hugging Face)",
        "원본 용량 (GB)",
        "원본 정밀도 / 기준",
        "라이선스 / 게이트",
        "비고",
        "선택(O/X)",
    ]
    col_widths = [6.5, 22, 36, 13.5, 21, 46, 16, 29, 28, 58, 11]

    sheet_meta: list[tuple[str, str, str]] = []
    sheet_last_rows: dict[str, int] = {}

    for sh in sheets:
        sname = str(sh["name"])
        rows = sh.get("rows") or []
        n = len(rows)
        title_tmpl, desc_tmpl = SHEET_TITLES.get(sname, (f"{sname} ({n}종)", str(sh.get("desc") or sname)))
        title_txt = title_tmpl.format(n=n)
        desc_txt = desc_tmpl.format(n=n)
        sheet_meta.append((sname, title_txt, desc_txt))

        ws = wb.create_sheet(sname)
        ws.views.sheetView[0].showGridLines = True
        last_r = 3 + n
        sheet_last_rows[sname] = last_r

        ws.merge_cells("A1:K1")
        ws["A1"] = title_txt
        ws["A1"].font = font_title
        ws["A1"].fill = fill_title
        ws["A1"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
        ws.row_dimensions[1].height = 28

        ws.merge_cells("A2:K2")
        ws["A2"] = (
            "원본 가중치 기준 (10진법 GB · BF16/FP16 공식 원본 최우선 · 멀티컴포넌트 단일 풀셋 · 중복 양자화 제외)"
            " · K열 선택(O/X) 입력 시 0_요약 자동 합산"
        )
        ws["A2"].font = font_sub
        ws["A2"].fill = fill_sub
        ws["A2"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
        ws.row_dimensions[2].height = 23

        ws.row_dimensions[3].height = 26
        for c, h in enumerate(headers, 1):
            cell = ws.cell(3, c, h)
            cell.font = font_hdr
            cell.fill = fill_sel_hdr if c == 11 else fill_hdr
            cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
            cell.border = border_cell

        is_ds = sname == "4_데이터셋"
        num_fmt = "#,##0.000" if is_ds else "#,##0.00"

        for idx, item in enumerate(rows, start=4):
            ws.row_dimensions[idx].height = 24
            zebra = idx % 2 == 1
            vals = [
                item.get("no"),
                item.get("cat", ""),
                item.get("model", ""),
                item.get("mod", ""),
                item.get("sub", ""),
                item.get("link_txt", ""),
                item.get("orig_gb", 0),
                item.get("prec", ""),
                item.get("lic", ""),
                item.get("note", ""),
                "",
            ]
            link_url = str(item.get("link_url") or "")
            for c, v in enumerate(vals, 1):
                cell = ws.cell(idx, c)
                _set_safe_text(cell, v)
                cell.border = border_cell
                if zebra:
                    cell.fill = fill_zebra
                if c == 1:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="center")
                elif c == 2:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="left")
                elif c == 3:
                    cell.font = font_bold
                    cell.alignment = Alignment(vertical="center", horizontal="left")
                elif c == 4:
                    mf, mfo = mod_styles.get(str(v), (fill_sub, font_bold))
                    cell.fill = mf
                    cell.font = mfo
                    cell.alignment = Alignment(vertical="center", horizontal="center")
                elif c == 5:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="left")
                elif c == 6:
                    if link_url.startswith("https://"):
                        cell.hyperlink = link_url
                        cell.font = font_link
                    else:
                        cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="left")
                elif c == 7:
                    cell.font = font_bold
                    cell.number_format = num_fmt
                    cell.alignment = Alignment(vertical="center", horizontal="right")
                elif c == 8:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="center")
                    sv = str(v)
                    if "미공개" in sv or "복합 레포" in sv:
                        cell.fill = fill_warn_prec
                    elif "공식 원본" in sv:
                        cell.fill = fill_native_prec
                elif c == 9:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="center")
                    sv = str(v)
                    if "비상업" in sv or "제한" in sv or "상한" in sv or "Non-Commercial" in sv:
                        cell.fill = fill_warn_prec
                elif c == 10:
                    cell.font = font_cell
                    cell.alignment = Alignment(vertical="center", horizontal="left")
                elif c == 11:
                    cell.font = font_bold
                    cell.alignment = Alignment(vertical="center", horizontal="center")

        sum_r = last_r + 1
        ws.row_dimensions[sum_r].height = 25
        ws.cell(sum_r, 1, "합계").alignment = Alignment(vertical="center", horizontal="center")
        ws.cell(sum_r, 2, "필터 표시 합계 (SUBTOTAL)")
        ws.cell(sum_r, 3, f'=SUBTOTAL(103,C4:C{last_r})&"종"')
        ws.cell(sum_r, 6, "표시 합계 (GB) →").alignment = Alignment(vertical="center", horizontal="right")
        c_sub = ws.cell(sum_r, 7, f"=SUBTOTAL(109,G4:G{last_r})")
        c_sub.number_format = num_fmt
        c_sub.alignment = Alignment(vertical="center", horizontal="right")
        ws.cell(sum_r, 8, f'=TEXT(G{sum_r}/1000,"#,##0.00")&" TB"').alignment = Alignment(vertical="center", horizontal="center")
        ws.cell(sum_r, 9, "선택(O) 합계 (GB) →").alignment = Alignment(vertical="center", horizontal="right")
        c_sel_gb = ws.cell(sum_r, 10, f'=SUMIF(K4:K{last_r},"O",G4:G{last_r})')
        c_sel_gb.number_format = '#,##0.00" GB"'
        c_sel_gb.alignment = Alignment(vertical="center", horizontal="right")
        c_sel_cnt = ws.cell(sum_r, 11, f'=COUNTIF(K4:K{last_r},"O")')
        c_sel_cnt.number_format = '#,##0"건"'
        c_sel_cnt.alignment = Alignment(vertical="center", horizontal="center")

        for c in range(1, 12):
            cell = ws.cell(sum_r, c)
            cell.border = border_total
            if c in (10, 11):
                cell.fill = fill_sel_tot
                cell.font = font_sel_tot
            else:
                cell.fill = fill_tot
                cell.font = font_tot

        ws.freeze_panes = "D4"
        ws.auto_filter.ref = f"A3:K{last_r}"
        dv = DataValidation(type="list", formula1='"O,X"', allow_blank=True)
        ws.add_data_validation(dv)
        dv.add(f"K4:K{last_r}")

        for c, w in enumerate(col_widths, 1):
            ws.column_dimensions[get_column_letter(c)].width = w

    # 0_요약 sheet (14 columns A:N for all 6 modalities)
    ws0.merge_cells("A1:N1")
    ws0["A1"] = f"{ym_label} 오픈웨이트 AI 모델 & 데이터셋 마스터 아카이브 — 원본 가중치 기준 ({tot_n}종 · {date_label})"
    ws0["A1"].font = font_title
    ws0["A1"].fill = fill_title
    ws0["A1"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws0.row_dimensions[1].height = 30

    ws0.merge_cells("A2:N2")
    ws0["A2"] = (
        "원칙: ① 양자화 비트 무관 단일 모델 통합 ② 원본 가중치 기준 10진법 GB"
        " (BF16/FP16 최우선 · 멀티컴포넌트 단일 풀셋 · 중복 포맷/양자화 제거) ③ K열 선택(O) 시 실시간 자동 합산"
    )
    ws0["A2"].font = font_sub
    ws0["A2"].fill = fill_sub
    ws0["A2"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws0.row_dimensions[2].height = 26

    ws0.merge_cells("A4:N4")
    ws0["A4"] = "1. 시트별 · 모달리티별 항목 수 및 원본 가중치 용량 집계 (실시간 수식 · 1 TB = 1,000 GB)"
    ws0["A4"].font = font_sec
    ws0["A4"].fill = fill_sec
    ws0["A4"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws0.row_dimensions[4].height = 24

    t1_headers = [
        "시트명",
        "설명",
        "전체 항목",
        "멀티모달",
        "이미지/영상",
        "음성",
        "텍스트",
        "3D/비전",
        "과학/바이오",
        "전체 용량 (GB)",
        "전체 용량 (TB)",
        "선택(O) 수",
        "선택(O) 용량 (GB)",
        "선택(O) 용량 (TB)",
    ]
    ws0.row_dimensions[5].height = 26
    for c, h in enumerate(t1_headers, 1):
        cell = ws0.cell(5, c, h)
        cell.font = font_hdr
        cell.fill = fill_sel_hdr if c >= 12 else fill_hdr
        cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
        cell.border = border_cell

    for i, (sname, _, desc_txt) in enumerate(sheet_meta):
        r = 6 + i
        lr = sheet_last_rows[sname]
        q = f"'{sname}'"
        ws0.row_dimensions[r].height = 24
        c1 = ws0.cell(r, 1, sname)
        c1.hyperlink = f"#{q}!A1"
        c1.font = font_link
        c1.alignment = Alignment(vertical="center", horizontal="left")
        ws0.cell(r, 2, desc_txt).font = font_cell
        ws0.cell(r, 3, f"=COUNTA({q}!C4:C{lr})").number_format = "#,##0"
        ws0.cell(r, 4, f'=COUNTIF({q}!D4:D{lr},"멀티모달")').number_format = "#,##0"
        ws0.cell(r, 5, f'=COUNTIF({q}!D4:D{lr},"이미지/영상")').number_format = "#,##0"
        ws0.cell(r, 6, f'=COUNTIF({q}!D4:D{lr},"음성")').number_format = "#,##0"
        ws0.cell(r, 7, f'=COUNTIF({q}!D4:D{lr},"텍스트")').number_format = "#,##0"
        ws0.cell(r, 8, f'=COUNTIF({q}!D4:D{lr},"3D/비전")').number_format = "#,##0"
        ws0.cell(r, 9, f'=COUNTIF({q}!D4:D{lr},"과학/바이오")').number_format = "#,##0"
        ws0.cell(r, 10, f"=SUM({q}!G4:G{lr})").number_format = "#,##0.00"
        ws0.cell(r, 11, f"=J{r}/1000").number_format = "#,##0.00"
        ws0.cell(r, 12, f'=COUNTIF({q}!K4:K{lr},"O")').number_format = "#,##0"
        ws0.cell(r, 13, f'=SUMIF({q}!K4:K{lr},"O",{q}!G4:G{lr})').number_format = "#,##0.00"
        ws0.cell(r, 14, f"=M{r}/1000").number_format = "#,##0.00"
        for c in range(1, 15):
            cell = ws0.cell(r, c)
            cell.border = border_cell
            if c >= 3:
                cell.font = font_bold if c in (3, 10, 11, 12, 13, 14) else font_cell
                cell.alignment = Alignment(vertical="center", horizontal="right" if c in (10, 11, 13, 14) else "center")
            if c >= 12:
                cell.fill = fill_sel_tot

    ws0.row_dimensions[10].height = 26
    ws0.cell(10, 1, "합계").alignment = Alignment(vertical="center", horizontal="center")
    ws0.cell(10, 2, "공개 마스터 리스트 통합 합계 (4개 시트)")
    for c in range(3, 15):
        col_l = get_column_letter(c)
        cell = ws0.cell(10, c, f"=SUM({col_l}6:{col_l}9)")
        cell.number_format = "#,##0.00" if c in (10, 11, 13, 14) else "#,##0"
        cell.alignment = Alignment(vertical="center", horizontal="right" if c in (10, 11, 13, 14) else "center")
    for c in range(1, 15):
        cell = ws0.cell(10, c)
        cell.border = border_total
        cell.fill = fill_sel_tot if c >= 12 else fill_tot
        cell.font = font_sel_tot if c >= 12 else font_tot

    # Table 2: Modality Capacity Breakdown (6 modalities)
    ws0.merge_cells("A12:N12")
    ws0["A12"] = "2. 모달리티별 원본 가중치 용량 집계 (실시간 수식 · 6개 모달리티)"
    ws0["A12"].font = font_sec
    ws0["A12"].fill = fill_sec
    ws0["A12"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws0.row_dimensions[12].height = 24

    ws0.row_dimensions[13].height = 24
    ws0.merge_cells("B13:H13")
    t2_cols = {
        1: "모달리티",
        2: "포함 범위",
        9: "항목 수",
        10: "원본 용량 (GB)",
        11: "원본 용량 (TB)",
        12: "선택(O) 수",
        13: "선택(O) 용량 (GB)",
        14: "선택(O) 용량 (TB)",
    }
    for c in range(1, 15):
        cell = ws0.cell(13, c, t2_cols.get(c))
        cell.font = font_hdr
        cell.fill = fill_sel_hdr if c >= 12 else fill_hdr
        cell.alignment = Alignment(vertical="center", horizontal="center", wrap_text=True)
        cell.border = border_cell

    all_refs = [(s, sheet_last_rows[s]) for s, _, _ in sheet_meta]
    for i, (m_name, m_desc) in enumerate(MODALITY_DESCRIPTIONS):
        r = 14 + i
        ws0.row_dimensions[r].height = 23
        ws0.merge_cells(f"B{r}:H{r}")
        c1 = ws0.cell(r, 1, m_name)
        mf, mfo = mod_styles[m_name]
        c1.fill = mf
        c1.font = mfo
        c1.alignment = Alignment(vertical="center", horizontal="center")
        ws0.cell(r, 2, m_desc).font = font_cell
        cnt_f = "+".join([f"COUNTIF('{s}'!D4:D{lr},\"{m_name}\")" for s, lr in all_refs])
        gb_f = "+".join([f"SUMIF('{s}'!D4:D{lr},\"{m_name}\",'{s}'!G4:G{lr})" for s, lr in all_refs])
        scnt_f = "+".join([f"COUNTIFS('{s}'!D4:D{lr},\"{m_name}\",'{s}'!K4:K{lr},\"O\")" for s, lr in all_refs])
        sgb_f = "+".join([f"SUMIFS('{s}'!G4:G{lr},'{s}'!D4:D{lr},\"{m_name}\",'{s}'!K4:K{lr},\"O\")" for s, lr in all_refs])
        ws0.cell(r, 9, f"={cnt_f}").number_format = "#,##0"
        ws0.cell(r, 10, f"={gb_f}").number_format = "#,##0.00"
        ws0.cell(r, 11, f"=J{r}/1000").number_format = "#,##0.00"
        ws0.cell(r, 12, f"={scnt_f}").number_format = "#,##0"
        ws0.cell(r, 13, f"={sgb_f}").number_format = "#,##0.00"
        ws0.cell(r, 14, f"=M{r}/1000").number_format = "#,##0.00"
        for c in range(1, 15):
            cell = ws0.cell(r, c)
            cell.border = border_cell
            if c >= 9:
                cell.font = font_bold if c in (10, 11, 13, 14) else font_cell
                cell.alignment = Alignment(vertical="center", horizontal="right" if c in (10, 11, 13, 14) else "center")
            if c >= 12:
                cell.fill = fill_sel_tot

    t2_tot_r = 14 + len(MODALITY_DESCRIPTIONS)
    ws0.row_dimensions[t2_tot_r].height = 25
    ws0.merge_cells(f"B{t2_tot_r}:H{t2_tot_r}")
    ws0.cell(t2_tot_r, 1, "합계").alignment = Alignment(vertical="center", horizontal="center")
    ws0.cell(t2_tot_r, 2, "모달리티 검증 합계 (표 1 총계와 100% 일치)")
    for c in range(9, 15):
        col_l = get_column_letter(c)
        cell = ws0.cell(t2_tot_r, c, f"=SUM({col_l}14:{col_l}{t2_tot_r - 1})")
        cell.number_format = "#,##0.00" if c in (10, 11, 13, 14) else "#,##0"
        cell.alignment = Alignment(vertical="center", horizontal="right" if c in (10, 11, 13, 14) else "center")
    for c in range(1, 15):
        cell = ws0.cell(t2_tot_r, c)
        cell.border = border_total
        cell.fill = fill_sel_tot if c >= 12 else fill_tot
        cell.font = font_sel_tot if c >= 12 else font_tot

    # Table 3: Rules Summary
    t3_r = t2_tot_r + 2
    ws0.merge_cells(f"A{t3_r}:N{t3_r}")
    ws0[f"A{t3_r}"] = f"3. 원본 가중치 용량 산정 및 약관 표기 기준 ({date_label} 공개 카탈로그 기준)"
    ws0[f"A{t3_r}"].font = font_sec
    ws0[f"A{t3_r}"].fill = fill_sec
    ws0[f"A{t3_r}"].alignment = Alignment(vertical="center", horizontal="left", indent=1)
    ws0.row_dimensions[t3_r].height = 24

    rules = [
        (
            "정밀도 기준",
            "공식 BF16/FP16 원본 최우선. 공식 BF16 미존재 네이티브 양자화 모델(DeepSeek-V4*, Kimi-K3.1/K2.5, Mistral 5 NemoChonk, Amazon Ergo MXFP4, gpt-oss-120b/20b, BitNet b1.58 등)은 공식 네이티브 원본 채택.",
        ),
        (
            "단일벌·복합 레포",
            "중복 포맷(original/metal, consolidated, ONNX, .pt, .nemo 등) 전량 제거. 멀티 판본 혼재 복합 레포(Vidu-S3 · RWKV-7 G1 · MMAudio 등) 및 원본 BF16 미공개 항목은 노란색으로 구분 표기.",
        ),
        (
            "약관·게이트 표기",
            "cc-by-nc-4.0/sa 비상업, 매출·MAU 제한(Mistral 5 $1B · Chandra $2M · LFM $10M 등), 수동/자동 게이트(gated:manual/auto)를 I열에 명시 (단위: 10진법 GB · 1 TB = 1,000 GB).",
        ),
    ]
    for i, (k, v) in enumerate(rules):
        r = t3_r + 1 + i
        ws0.row_dimensions[r].height = 28
        ws0.merge_cells(f"B{r}:N{r}")
        ws0.cell(r, 1, k).font = font_bold
        ws0.cell(r, 1).fill = fill_sub
        ws0.cell(r, 1).alignment = Alignment(vertical="center", horizontal="center")
        ws0.cell(r, 2, v).font = font_cell
        ws0.cell(r, 2).alignment = Alignment(vertical="center", horizontal="left", wrap_text=True)
        for c in range(1, 15):
            ws0.cell(r, c).border = border_cell

    ws0.freeze_panes = "A6"
    ws0_widths = [24, 48, 11.5, 10.5, 11.5, 10, 10.5, 10.5, 11.5, 16, 14.5, 11.5, 17, 14.5]
    for c, w in enumerate(ws0_widths, 1):
        ws0.column_dimensions[get_column_letter(c)].width = w

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    return {
        "path": str(out_path),
        "bytes": out_path.stat().st_size,
        "totalItems": tot_n,
        "sheetCounts": {sname: sheet_last_rows[sname] - 3 for sname, _, _ in sheet_meta},
        "dateLabel": date_label,
    }


def scan_xlsx_leaks(xlsx_path: Path) -> list[str]:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import export_v3_data as ev3

    errs: list[str] = []
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        xml_count = 0
        for name in zf.namelist():
            if name.lower().endswith((".xml", ".rels")):
                xml_count += 1
                ztxt = zf.read(name).decode("utf-8", errors="replace")
                errs.extend(ev3.validate_leaks(f"{xlsx_path.name}:{name}", ztxt))
        if xml_count == 0:
            errs.append(f"{xlsx_path.name}: no .xml/.rels members found")
    return errs


def update_catalog_xlsx_name(xlsx_name: str) -> None:
    for path in (CATALOG_PATH, CATALOG_INDEX_PATH):
        data = json.loads(path.read_text(encoding="utf-8"))
        data["xlsxName"] = xlsx_name
        raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        path.write_bytes(raw)


def main() -> int:
    ap = argparse.ArgumentParser(description="Build public 5-tab Excel workbook from public/data/catalog.json")
    ap.add_argument(
        "--out",
        default="",
        help="Output .xlsx path under public/ (defaults to public/<catalog.xlsxName>)",
    )
    ap.add_argument(
        "--date",
        default="",
        help="YYYYMMDD date stamp to build public/OPEN-WEIGHT-MODEL-ARK-YYYYMMDD.xlsx",
    )
    ap.add_argument(
        "--update-catalog",
        action="store_true",
        help="Update xlsxName in public/data/catalog.json and public/data/catalog-index.json",
    )
    args = ap.parse_args()

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    if args.out:
        out_path = Path(args.out).expanduser().resolve()
    elif args.date:
        if not re.fullmatch(r"[0-9]{8}", args.date):
            print(f"ERROR: --date must be YYYYMMDD, got {args.date!r}", file=sys.stderr)
            return 1
        out_path = (OUT_PUBLIC / f"OPEN-WEIGHT-MODEL-ARK-{args.date}.xlsx").resolve()
    else:
        out_path = (OUT_PUBLIC / str(catalog["xlsxName"])).resolve()

    if not out_path.is_relative_to(OUT_PUBLIC.resolve()):
        print(f"ERROR: output path must stay inside public/: {out_path}", file=sys.stderr)
        return 1

    meta = build_public_xlsx(catalog, out_path)
    leaks = scan_xlsx_leaks(out_path)
    if leaks:
        for e in leaks[:20]:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    if args.update_catalog:
        update_catalog_xlsx_name(out_path.name)

    print(
        f"XLSX BUILT OK: {out_path.name} ({meta['bytes']:,} B · {meta['totalItems']} items · "
        f"sheets={meta['sheetCounts']} · leaks=0)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
