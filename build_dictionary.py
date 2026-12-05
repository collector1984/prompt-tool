"""從 Excel 詞庫（各分類工作表：A=子分類, B=中文名稱, C=英文提示詞，資料從第 5 列起）
重新產生 dictionary.js。用法：python build_dictionary.py 來源.xlsx
重複的英文詞以第一次出現的為準。"""
import json, re, sys, openpyxl

def norm(s):
    s = str(s).strip().lower().replace("\\", "")
    return re.sub(r"[\s_]+", " ", s)

def main(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    d = {}
    for ws in wb:
        # 只處理分類工作表（第 4 列標題為 子分類 / 中文名稱 / 英文提示詞）
        if [ws.cell(4, c).value for c in (1, 2, 3)] != ["子分類", "中文名稱", "英文提示詞"]:
            continue
        for r in range(5, ws.max_row + 1):
            zh, en = ws.cell(r, 2).value, ws.cell(r, 3).value
            if zh and en:
                d.setdefault(norm(en), str(zh).strip())
    with open("dictionary.js", "w", encoding="utf-8") as f:
        f.write("// 由 build_dictionary.py 自動產生：英文提示詞（小寫、底線視為空白）→ 中文名稱\n")
        f.write("const DICTIONARY = " + json.dumps(d, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(len(d), "筆")

if __name__ == "__main__":
    main(sys.argv[1])
