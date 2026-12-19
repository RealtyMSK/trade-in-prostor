#!/usr/bin/env python3
"""Собирает nekrasovka/flats.json и планировки из XML-фидов ГК «Некрасовка Девелопмент».

Запуск:  python3 nekrasovka/tools/update.py
Фиды берутся по постоянным ссылкам storage.yandexcloud.net/plans1/trendagent/trendagent-<код>-20261218.xml.
Нужен Pillow (pip install pillow) — планировки сохраняются в webp.
"""
import io, re, json, datetime, urllib.request, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, ImageOps

# постоянные адреса фидов: застройщик обновляет файлы по этим же ссылкам
FEED = "https://storage.yandexcloud.net/plans1/trendagent/trendagent-{}-20261218.xml"
OUT = Path(__file__).resolve().parent.parent
# код фида -> (slug на сайте, срок сдачи, сайт ЖК)
PROJECTS = {
    "lm": ("lm", "2027 год", "https://legendamarusino.ru/"),   # «Ключи в 2027 году» — legendamarusino.ru
    "lk": ("lk", "Сдан", "https://legendakorenevo.ru/"),       # готовый ЖК — legendakorenevo.ru
    "kf": ("kf", "уточняется", "https://k-fort.ru/"),          # идёт строительство — k-fort.ru
}


def get(src):
    if src.startswith("http"):
        with urllib.request.urlopen(src, timeout=60) as r:
            return r.read()
    return Path(src).read_bytes()


def latest_feed(code):
    url = FEED.format(code)
    try:
        return url, get(url)
    except Exception as e:
        print("фид не скачался:", url, e)
        return None, None


def site_pages(site):
    """Страницы квартир на сайте ЖК из его sitemap.xml: {(корпус|None, номер): (комнат, площадь, url)}."""
    pages = {}
    try:
        req = urllib.request.Request(site + "sitemap.xml", headers={"User-Agent": "Mozilla/5.0"})
        xml = urllib.request.urlopen(req, timeout=60).read().decode("utf-8")
    except Exception as e:
        print("sitemap fail", site, e); return pages
    for u in re.findall(r"<loc>\s*(https?://[^<\s]+/flats/([^<\s]+))\s*</loc>", xml):
        m = re.match(r"(?:korpus-(\d+)-)?(?:(\d)-komnatnaya-kvartira|kvartira-studia)-([\d.]+)m-k(\d+)$", u[1])
        if m:
            k, r, a, n = m.groups()
            pages[(k, n)] = (int(r or 0), float(a), u[0])
    return pages


def page_for(pages, f):
    """Та же квартира на сайте застройщика: номер (+ корпус), комнатность, площадь ±0,5 м²."""
    k = (re.findall(r"\d+", f["b"] or "") or [None])[0]
    x = pages.get((k, f["n"])) or pages.get((None, f["n"]))
    if x and x[0] == f["r"] and abs(x[1] - (f["a"] or 0)) <= 0.5:
        return x[2]
    return None


FIN = {"no": "Без отделки", "fine": "Чистовая", "pre_fine": "Предчистовая", "white_box": "Предчистовая",
       "full": "Под ключ", "designer": "Дизайнерская", "rough": "Черновая"}


def site_price(url):
    """Цена и отделка квартиры на её странице сайта застройщика.
    Цена — meta product:price:amount в начале страницы, отделка — "finishing_type" дальше по странице."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        buf, price, fin = "", None, None
        with urllib.request.urlopen(req, timeout=60) as r:
            while len(buf) < 3_000_000:
                chunk = r.read(65536)
                if not chunk:
                    break
                buf += chunk.decode("utf-8", "ignore")
                if price is None:
                    m = re.search(r'product:price:amount"\s+content="(\d+)"', buf)
                    price = int(m.group(1)) if m else None
                m = re.search(r'"finishing_type":"([a-z_]+)"', buf)
                if m:
                    fin = FIN.get(m.group(1), m.group(1)); break
        return price, fin
    except Exception as e:
        print("site price fail", url, e)
        return None, None


def plan(url, name):
    dst = OUT / "plans" / name
    if dst.exists():
        return name
    try:
        im = Image.open(io.BytesIO(get(url))).convert("RGBA")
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


def main():
    (OUT / "plans").mkdir(parents=True, exist_ok=True)
    old = {}
    try:
        for f in json.loads((OUT / "flats.json").read_text(encoding="utf-8"))["flats"]:
            old.setdefault(f["slug"], []).append(f)
    except Exception:
        pass
    flats, projects = [], {}
    for code, (slug, delivery, site) in PROJECTS.items():
        url, raw = latest_feed(code)
        if raw is None:  # фида нет — оставляем прошлые квартиры этого ЖК
            print("фид не найден:", code); flats += old.get(slug, []); continue
        print("фид:", url)
        root = ET.fromstring(raw)
        projects[slug] = {"site": site, "feed": url.rsplit("/", 1)[-1]}
        pages = site_pages(site)
        for cx in root.iter("complex"):
            for b in cx.iter("building"):
                bname = b.findtext("name")
                for f in b.iter("flat"):
                    pu = f.findtext("plan") or ""
                    img = plan(pu, slug + "-" + pu.rsplit("/", 1)[-1].rsplit(".", 1)[0] + ".webp") if pu else None
                    num = lambda k: float(f.findtext(k)) if (f.findtext(k) or "").strip() else None
                    price = int(float(f.findtext("price")))
                    flats.append({
                        "id": slug + "-" + f.findtext("flat_id"), "slug": slug, "t": "f", "b": bname,
                        "s": f.findtext("section"), "fl": int(f.findtext("floor")), "ff": None,
                        "n": f.findtext("apartment"), "r": int(f.findtext("room")), "rl": None, "ot": None,
                        "a": num("area"), "la": num("living_area"), "ka": num("kitchen_area"),
                        "base": price, "site": price, "dp": 0, "d": delivery,
                        "fin": f.findtext("renovation") or "", "ceil": None, "view": None, "tags": [],
                        "img": img, "bk": 0 if (f.findtext("status") or "").strip() == "Свободно" else 1,
                    })
                    flats[-1]["url"] = page_for(pages, flats[-1])
    # вторая цена — с сайта застройщика (страница этой же квартиры)
    with ThreadPoolExecutor(8) as ex:
        for f, (sp, sfin) in zip(flats, ex.map(lambda f: site_price(f["url"]) if f.get("url") else (None, None), flats)):
            f["sp"], f["sfin"] = sp, sfin
    now = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=3)
    data = {"date": now.strftime("%d.%m.%Y"), "updated": now.strftime("%d.%m.%Y %H:%M"),
            "projects": projects, "flats": flats}
    (OUT / "flats.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(flats), "квартир,", sum(1 for f in flats if f["img"]), "планировок,",
          sum(1 for f in flats if f.get("url")), "ссылок на сайт застройщика,",
          sum(1 for f in flats if f.get("sp")), "цен с сайта")


if __name__ == "__main__":
    main()
