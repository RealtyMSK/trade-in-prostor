#!/usr/bin/env python3
"""Собирает legenda-marusino/flats.json и планировки из XML-фида застройщика.

Запуск:  python3 legenda-marusino/tools/update.py [URL или путь к XML]
Без аргумента ищет самый свежий фид trendagent-lm-ГГГГММДД.xml (сегодня и до 30 дней назад).
Нужен Pillow (pip install pillow) — планировки сохраняются в webp.
"""
import io, json, sys, urllib.request, datetime, xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image, ImageOps

FEED = ("https://storage.yandexcloud.net/plans1/%D0%9F%D1%80%D0%BE%D1%81%D1%82%D0%BE%D1%80_"
        "%D1%82%D1%80%D0%B5%D0%BD%D0%B4/trendagent-lm-{}.xml")
OUT = Path(__file__).resolve().parent.parent
DELIVERY = "2027 год"  # с сайта legendamarusino.ru: «Ключи в 2027 году»


def get(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=60) as r:
            return r.read()
    return Path(src).read_bytes()


def plan(url, name):
    dst = OUT / "plans" / name
    if dst.exists():
        return name
    try:
        im = Image.open(io.BytesIO(get(url)))
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, "white"); bg.paste(im, mask=im.split()[3])
        box = ImageOps.invert(bg.convert("L")).point(lambda v: 255 if v > 20 else 0).getbbox()
        if box:  # обрезаем белые поля вокруг планировки
            pad = 40
            bg = bg.crop((max(0, box[0]-pad), max(0, box[1]-pad), min(bg.width, box[2]+pad), min(bg.height, box[3]+pad)))
        bg.thumbnail((1400, 1400), Image.LANCZOS)
        bg.save(dst, "WEBP", quality=88)
        return name
    except Exception as e:  # планировки нет — карточка покажет заглушку
        print("plan fail", url, e)
        return None


def latest_feed():
    today = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=3)
    for back in range(31):
        url = FEED.format((today - datetime.timedelta(days=back)).strftime("%Y%m%d"))
        try:
            return url, get(url)
        except Exception:
            continue
    raise SystemExit("Фид не найден за последние 30 дней")


def main():
    if len(sys.argv) > 1:
        src, raw = sys.argv[1], get(sys.argv[1])
    else:
        src, raw = latest_feed()
    print("фид:", src)
    root = ET.fromstring(raw)
    (OUT / "plans").mkdir(parents=True, exist_ok=True)
    flats, promos = [], {}
    for cx in root.iter("complex"):
        for p in cx.iter("promotion"):
            promos[p.get("id")] = {k: p.findtext(k) for k in ("name", "type", "description", "start_date", "end_date", "url")}
        for b in cx.iter("building"):
            bname = b.findtext("name")
            for f in b.iter("flat"):
                fid = f.findtext("flat_id")
                pu = f.findtext("plan") or ""
                img = plan(pu, pu.rsplit("/", 1)[-1].rsplit(".", 1)[0] + ".webp") if pu else None
                price = int(float(f.findtext("price")))
                num = lambda k: float(f.findtext(k)) if (f.findtext(k) or "").strip() else None
                flats.append({
                    "id": fid, "slug": "lm", "t": "f", "b": bname, "s": f.findtext("section"),
                    "fl": int(f.findtext("floor")), "ff": None, "n": f.findtext("apartment"),
                    "r": int(f.findtext("room")), "rl": None, "ot": None,
                    "a": num("area"), "la": num("living_area"), "ka": num("kitchen_area"),
                    "base": price, "site": price, "dp": 0, "d": DELIVERY,
                    "fin": f.findtext("renovation") or "", "ceil": None, "view": None, "tags": [],
                    "img": img, "promo": [x.text for x in f.findall("promotion_refs/promotion_id")],
                    "bk": 0 if (f.findtext("status") or "").strip() == "Свободно" else 1,
                })
    now = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=3)
    data = {"date": now.strftime("%d.%m.%Y"), "updated": now.strftime("%d.%m.%Y %H:%M"),
            "projects": {"lm": {"site": "https://legendamarusino.ru/"}}, "promotions": promos, "flats": flats}
    (OUT / "flats.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(flats), "квартир,", sum(1 for f in flats if f["img"]), "планировок")


if __name__ == "__main__":
    main()
