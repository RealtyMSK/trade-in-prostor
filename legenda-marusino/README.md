# Легенда Марусино для агентов

Сайт для агентов «Простора» по ЖК «Легенда Марусино» (ГК «Некрасовка Девелопмент», г.о. Люберцы):
карта, карточка проекта с галереей, все квартиры из фида с планировками, фильтры, карточка квартиры, PDF.

- Открыть: https://realtymsk.github.io/trade-in-prostor/legenda-marusino/
- Квартиры и цены — из XML-фида `trendagent-lm-ГГГГММДД.xml` (storage.yandexcloud.net).
  Обновляются автоматически 3 раза в день (`.github/workflows/legenda-update.yml`), вручную — `python3 legenda-marusino/tools/update.py`.
- Фото и описание — с legendamarusino.ru.
- Условия реализации пока не внесены: массив `T` в `index.html` (формат — как в `tekta/index.html`).
- Контакт менеджера партнёрского отдела — массив `PARTNER` в `index.html`; пока указан общий номер отдела продаж с сайта ЖК.
