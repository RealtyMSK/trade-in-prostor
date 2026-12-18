'use strict';

const app = document.querySelector('#app');
const nav = document.querySelector('.nav');
const navProjects = document.querySelector('#nav-projects');
const dialog = document.querySelector('#media-dialog');
const mediaStage = document.querySelector('#media-stage');
const mediaImage = document.querySelector('#media-image');
const mediaControls = document.querySelector('#media-controls');
const pageTitle = document.title;
const pageSize = 24;
const roomLabels = ['Студия', '1-комнатная', '2-комнатная', '3-комнатная'];
const sortOptions = {
  'price-asc': ['Сначала дешевле', (a, b) => a.price - b.price],
  'price-desc': ['Сначала дороже', (a, b) => b.price - a.price],
  'area-asc': ['Сначала меньшая площадь', (a, b) => a.area - b.area],
  'area-desc': ['Сначала большая площадь', (a, b) => b.area - a.area],
};
const integerFormat = new Intl.NumberFormat('ru-RU');
const decimalFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
let projects;
let byId;
let date;
let filter;
let filterProject;
let limit = pageSize;
let currentView;
let mapView;
let mediaItems;
let mediaIndex;
let isPlan;

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const rubles = value => `${integerFormat.format(value)} ₽`;
const area = value => `${decimalFormat.format(value)} м²`;
const compactPrice = value => `${decimalFormat.format(value / 1e6)} млн ₽`;
const roomName = count => roomLabels[count] ?? `${count}-комнатная`;
const lotKey = flat => `${flat.project}/${flat.id}`;
const pricePerMeter = flat => rubles(Math.round(flat.price / flat.area));
const fact = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
const priceFrom = project => project.flats.length ? compactPrice(project.minPrice) : '—';
const planSrc = flat => escapeHtml(flat.plan);

function catalogHref(project, { building = '', room = '', sort = 'price-asc' } = {}) {
  const query = new URLSearchParams();
  if (building) query.set('building', building);
  if (room) query.set('room', room);
  if (sort !== 'price-asc') query.set('sort', sort);
  const search = query.toString();
  return `#p-${project}${search ? `?${search}` : ''}`;
}

function readFilter(project, query) {
  const params = new URLSearchParams(query);
  const building = params.get('building') || '';
  const room = params.get('room') || '';
  const sort = params.get('sort') || '';
  return {
    building: project.buildings.has(building) ? building : '',
    room: project.rooms.some(value => String(value) === room) ? room : '',
    sort: Object.hasOwn(sortOptions, sort) ? sort : 'price-asc',
  };
}

function directions(project) {
  const [lat, lon] = project.coordinates;
  return `https://yandex.ru/maps/?pt=${lon},${lat},pm2rdm&amp;z=16&amp;l=map`;
}

function updateNav(href) {
  for (const link of nav.querySelectorAll('a')) {
    if (link.getAttribute('href') === href) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function projectCard(project) {
  return `<article class="project-card">
    <a href="${catalogHref(project.id)}" aria-label="Квартиры в ${escapeHtml(project.name)}">
      <img class="project-cover" src="${project.photos[0]}" loading="lazy" alt="${escapeHtml(project.name)}">
    </a>
    <div class="project-summary"><p class="eyebrow">${escapeHtml(project.place)}</p><h3>${escapeHtml(project.label)}</h3></div>
    <dl class="project-facts">${fact('Цена от', priceFrom(project))}${fact('В продаже', `${project.flats.length} кв.`)}</dl>
    <div class="actions">
      <a class="btn btn-main" href="${catalogHref(project.id)}">Квартиры&nbsp; ›</a>
      <a class="btn btn-soft" href="#map?project=${project.id}">На карте</a>
    </div>
  </article>`;
}

function showHome() {
  const all = [...projects.values()];
  const total = all.reduce((sum, project) => sum + project.flats.length, 0);
  const buildings = all.reduce((sum, project) => sum + project.buildings.size, 0);
  app.innerHTML = `
    <section class="overview" aria-labelledby="page-title">
      <div class="hero-panel">
        <p class="eyebrow">Московская область · Люберцы</p>
        <h1 id="page-title">Некрасовка Девелопмент</h1>
        <p class="muted">Цены и наличие по фидам на ${date}.</p>
        <div class="actions"><a class="btn btn-main" href="#map">Проекты на карте</a><a class="btn btn-soft" href="#projects">Открыть каталог&nbsp; ›</a></div>
      </div>
      <dl class="overview-facts">${fact('квартир в продаже', total)}${fact('жилых комплекса', all.length)}${fact('корпусов в каталоге', buildings)}</dl>
    </section>
    <section class="map-section" id="map" aria-labelledby="map-title">
      <div class="section-head"><h2 id="map-title">Проекты на карте</h2></div>
      <div class="map-card">
        <div class="map-shell">
          <div class="map-canvas" id="map-canvas" role="region" aria-label="Расположение жилых комплексов"></div>
          <div class="map-status" id="map-status" role="status">Загружаем карту…</div>
          <button type="button" class="btn map-expand" id="map-expand" aria-pressed="false" hidden>⤢ Развернуть карту</button>
        </div>
        <div class="map-controls">
          ${all.map(project => `<a class="chip" data-map-project="${project.id}" href="${catalogHref(project.id)}">${escapeHtml(project.label)} <span>${priceFrom(project)}</span></a>`).join('')}
        </div>
      </div>
    </section>
    <section class="projects-section" id="projects" aria-labelledby="projects-title">
      <div class="section-head"><h2 id="projects-title">Каталог проектов</h2></div>
      <div class="project-cards">${all.map(projectCard).join('')}</div>
    </section>`;
  mapView = initializeMap(all);
}

function popupContent(project) {
  const links = [...project.buildings.values()].map(building =>
    `<a class="text-link" href="${catalogHref(project.id, { building: building.id })}">${escapeHtml(building.name)}</a>`);
  return `<div class="map-popup">
    <h3>${escapeHtml(project.name)}</h3>
    <span class="note">${escapeHtml(project.address)}</span>
    <dl class="map-facts">
      ${fact('В продаже', `${project.flats.length} кв.`)}
      ${fact('Корпуса', project.buildings.size)}
      ${fact('Цена от', priceFrom(project))}
    </dl>
    <div class="popup-buildings">${links.join('')}</div>
    <div class="actions">
      <a class="btn btn-main" href="${catalogHref(project.id)}">Квартиры&nbsp; ›</a>
      <a class="text-link" href="${directions(project)}" target="_blank" rel="noopener">Яндекс Карты ↗</a>
    </div>
  </div>`;
}

function initializeMap(all) {
  const canvas = document.querySelector('#map-canvas');
  const status = document.querySelector('#map-status');
  const expand = document.querySelector('#map-expand');
  const mapShell = canvas.parentElement;
  const projectLinks = [...document.querySelectorAll('[data-map-project]')];
  const L = window.L;
  if (!L) {
    status.textContent = 'Карта недоступна. Адреса есть в карточках проектов.';
    return;
  }

  const map = L.map(canvas, { zoomControl: false, scrollWheelZoom: false, zoomSnap: 0.25, minZoom: 9, maxZoom: 18 });
  const bounds = L.latLngBounds(all.map(project => project.coordinates));
  map.fitBounds(bounds, { padding: [68, 62], maxZoom: 15 });
  map.attributionControl.setPrefix(false);
  L.control.zoom({ zoomInTitle: 'Приблизить', zoomOutTitle: 'Отдалить' }).addTo(map);
  const primary = L.tileLayer('https://tile{s}.maps.2gis.com/tiles?x={x}&y={y}&z={z}&v=1', {
    subdomains: '0123', maxZoom: 18, attribution: '<a href="https://2gis.ru/">© 2ГИС</a>',
  });
  const backup = L.tileLayer('../tekta/tiles/{z}/{x}/{y}.webp', {
    minZoom: 9, minNativeZoom: 9, maxZoom: 18, maxNativeZoom: 12,
    bounds: L.latLngBounds([55.43, 37.03], [55.97, 38.07]),
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  let usingBackup = false;
  let failures = 0;
  const markReady = () => { status.hidden = true; };
  function useBackup() {
    if (usingBackup) return;
    usingBackup = true;
    primary.remove();
    backup.on('tileload', markReady).addTo(map);
  }
  primary.on('tileload', markReady).on('tileerror', () => { if (++failures >= 3) useBackup(); }).addTo(map);
  const fallbackTimer = setTimeout(() => { if (!status.hidden) useBackup(); }, 3800);
  const statusTimer = setTimeout(() => {
    if (!status.hidden) status.textContent = 'Подложка недоступна. Адреса и ссылки на карты есть в карточках проектов.';
  }, 9000);

  const markers = new Map();
  for (const project of all) {
    const icon = L.divIcon({
      className: 'project-marker', iconSize: [158, 54], iconAnchor: [79, 54], popupAnchor: [0, -49],
      html: `<span class="marker-price">${priceFrom(project)}</span><span class="marker-name">${escapeHtml(project.label)}</span>`,
    });
    const marker = L.marker(project.coordinates, { icon, title: project.name, alt: project.name, riseOnHover: true });
    marker.addTo(map).bindPopup(popupContent(project), { maxWidth: 290, minWidth: 210, autoPanPadding: [14, 14] });
    marker.on('popupopen', () => {
      for (const link of projectLinks) {
        if (link.dataset.mapProject === project.id) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    });
    markers.set(project.id, marker);
  }

  function select(projectId) {
    const marker = markers.get(projectId);
    if (marker) {
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 14), { animate: false });
      marker.openPopup();
    }
  }
  for (const link of projectLinks) link.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    select(link.dataset.mapProject);
  };

  function setExpanded(enabled) {
    mapShell.classList.toggle('is-expanded', enabled);
    document.body.classList.toggle('map-expanded', enabled);
    expand.setAttribute('aria-pressed', String(enabled));
    expand.textContent = enabled ? '× Свернуть карту' : '⤢ Развернуть карту';
    if (enabled) map.scrollWheelZoom.enable();
    else map.scrollWheelZoom.disable();
    requestAnimationFrame(() => { if (canvas.isConnected) map.invalidateSize(); });
  }
  function closeOnEscape(event) {
    if (event.key === 'Escape' && mapShell.classList.contains('is-expanded')) {
      setExpanded(false);
      expand.focus();
    }
  }
  expand.hidden = false;
  expand.onclick = () => setExpanded(!mapShell.classList.contains('is-expanded'));
  document.addEventListener('keydown', closeOnEscape);
  return {
    select,
    reset() {
      map.closePopup();
      map.fitBounds(bounds, { padding: [68, 62], maxZoom: 15 });
      for (const link of projectLinks) link.removeAttribute('aria-current');
    },
    dispose() {
      clearTimeout(fallbackTimer);
      clearTimeout(statusTimer);
      document.removeEventListener('keydown', closeOnEscape);
      document.body.classList.remove('map-expanded');
      map.remove();
    },
  };
}

function filterButton(field, value, label, count) {
  return `<button type="button" class="chip" data-filter="${field}" data-value="${escapeHtml(value)}" aria-pressed="${filter[field] === value}">${label}${count === undefined ? '' : ` <span>${count}</span>`}</button>`;
}

function projectHero(project) {
  return `<section class="hero" aria-labelledby="project-title">
    <figure class="hero-photo">
      <img src="${project.photos[0]}" alt="${escapeHtml(project.name)}" fetchpriority="high">
      <figcaption class="photo-caption">Материалы застройщика</figcaption>
      <button type="button" class="btn photo-open" data-open-gallery="${project.id}">Все фото · ${project.photos.length}</button>
    </figure>
    <div class="hero-panel">
      <p class="eyebrow">ГК «Некрасовка Девелопмент»</p>
      <h1 id="project-title">${escapeHtml(project.name)}</h1>
      <p class="muted">${escapeHtml(project.address)}</p>
      <dl class="project-facts">
        ${fact('Цена от', priceFrom(project))}${fact('Свободные квартиры', project.flats.length)}${fact('Корпуса', project.buildings.size)}
      </dl>
      <div class="actions">
        <a class="btn btn-main" href="${directions(project)}" target="_blank" rel="noopener">Яндекс Карты&nbsp; ↗</a>
        <a class="btn btn-soft" href="${escapeHtml(project.website)}" target="_blank" rel="noopener">Сайт ЖК&nbsp; ↗</a>
      </div>
    </div>
  </section>`;
}

function showCatalog(project) {
  const options = Object.entries(sortOptions).map(([id, [label]]) => `<option value="${id}"${id === filter.sort ? ' selected' : ''}>${label}</option>`);
  app.innerHTML = `
    <div class="breadcrumbs"><a class="btn btn-soft" href="#map?project=${project.id}">‹ К карте проектов</a></div>
    ${projectHero(project)}
    <div class="catalog-title-row"><h2>Квартиры в продаже</h2><p class="note">Цены и наличие на ${date}</p></div>
    <div class="filters">
      <div class="filter-row" role="group" aria-label="Корпус">
        <span class="filter-label" aria-hidden="true">Корпус</span>
        ${filterButton('building', '', 'Все корпуса', project.flats.length)}
        ${[...project.buildings.values()].map(building => filterButton('building', building.id, escapeHtml(building.name), building.count)).join('')}
      </div>
      <div class="filter-row" role="group" aria-label="Количество комнат">
        <span class="filter-label" aria-hidden="true">Комнатность</span>
        ${filterButton('room', '', 'Все')}
        ${project.rooms.map(rooms => filterButton('room', String(rooms), rooms === 0 ? 'Студии' : `${rooms}-комн.`)).join('')}
      </div>
    </div>
    <section aria-label="Результаты подбора">
      <div class="section-head results-bar">
        <p class="muted" id="result-count" role="status" aria-live="polite"></p>
        <select id="sort" aria-label="Порядок сортировки">${options.join('')}</select>
      </div>
      <div id="results"></div>
    </section>`;
  document.querySelector('#sort').addEventListener('change', event => setFilter({ sort: event.target.value }));
  renderResults();
}

function flatCard(project, flat) {
  const name = roomName(flat.rooms);
  return `<a class="flat-card" href="#kv-${lotKey(flat)}" aria-label="${name}, квартира № ${escapeHtml(flat.number)}, ${area(flat.area)}, ${rubles(flat.price)}">
    <div class="plan-thumb">
      <img src="${planSrc(flat)}" loading="lazy" decoding="async" alt="" data-plan-image>
      <span class="plan-missing" hidden>Планировка не загрузилась</span>
      <span class="tag">${escapeHtml(project.buildings.get(flat.building).name)}</span>
    </div>
    <div class="flat-top"><h3>${name}</h3><span>№ ${escapeHtml(flat.number)}</span></div>
    <dl class="flat-facts">${fact('Площадь', area(flat.area))}${fact('Этаж', flat.floor)}${fact('Секция', flat.section)}</dl>
    <div class="flat-price"><b>${rubles(flat.price)}</b><small>${pricePerMeter(flat)}/м²</small></div>
  </a>`;
}

function renderResults() {
  const list = filterProject.flats.filter(flat => (!filter.building || flat.building === filter.building)
    && (!filter.room || String(flat.rooms) === filter.room));
  list.sort(sortOptions[filter.sort][1]);
  const end = Math.min(list.length, limit);
  const oldMore = document.querySelector('#show-more');
  document.querySelector('#result-count').textContent = `Найдено ${list.length}${end < list.length ? ` · показано ${end}` : ''}`;
  document.querySelector('#results').innerHTML = list.length ? `
    <div class="cards">${list.slice(0, end).map(flat => flatCard(filterProject, flat)).join('')}</div>
    ${end < list.length ? `<div class="actions more"><button type="button" class="btn btn-soft" id="show-more">Показать ещё ${Math.min(pageSize, list.length - end)}</button></div>` : ''}` :
    '<div class="empty">Квартир с такими параметрами нет.<br><button type="button" class="btn btn-soft" data-reset>Сбросить фильтры</button></div>';
  if (oldMore && oldMore.dataset.keyboard === 'true') {
    document.querySelectorAll('.flat-card')[Math.max(0, limit - pageSize)]?.focus({ preventScroll: true });
  }
}

function setFilter(changes) {
  filter = { ...filter, ...changes };
  limit = pageSize;
  history.replaceState(null, '', catalogHref(filterProject.id, filter));
  for (const button of app.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(filter[button.dataset.filter] === button.dataset.value));
  }
  document.querySelector('#sort').value = filter.sort;
  renderResults();
}

function showFlat(flat) {
  const project = projects.get(flat.project);
  const building = project.buildings.get(flat.building);
  const back = filterProject === project ? filter : { building: flat.building };
  app.innerHTML = `
    <div class="breadcrumbs">
      <a class="btn btn-soft" href="${catalogHref(project.id, back)}">‹ К квартирам</a>
      <a class="btn btn-soft" href="#map?project=${project.id}">Проект на карте</a>
    </div>
    <div class="detail-grid">
      <section class="detail-panel detail-gallery" aria-labelledby="plan-title">
        <h2 id="plan-title">Планировка</h2>
        <button type="button" class="plan-large" data-open-plan="${lotKey(flat)}" aria-label="Увеличить планировку">
          <img src="${planSrc(flat)}" alt="Планировка квартиры № ${escapeHtml(flat.number)}" data-plan-image>
          <span class="plan-missing" hidden>Планировка не загрузилась</span>
        </button>
        <div class="actions">
          <button type="button" class="btn btn-main" data-open-plan="${lotKey(flat)}">Увеличить</button>
          <a class="btn btn-soft" href="${planSrc(flat)}" target="_blank" rel="noopener">Открыть файл&nbsp; ↗</a>
        </div>
      </section>
      <section class="detail-panel detail-info" aria-labelledby="flat-title">
        <p class="eyebrow">${escapeHtml(project.name)} · ${escapeHtml(building.name)}</p>
        <h1 id="flat-title">${roomName(flat.rooms)} · № ${escapeHtml(flat.number)}</h1>
        <div class="detail-price">${rubles(flat.price)}<small>${pricePerMeter(flat)}/м² · цена по фиду на ${date}</small></div>
        <dl class="flat-facts">
          ${fact('Площадь', area(flat.area))}
          ${flat.livingArea != null ? fact('Жилая площадь', area(flat.livingArea)) : ''}
          ${flat.kitchenArea != null ? fact('Кухня', area(flat.kitchenArea)) : ''}
          ${fact('Этаж', flat.floor)}
          ${fact('Секция', flat.section)}
          ${fact('Отделка', escapeHtml(flat.finish))}
          ${fact('Статус', escapeHtml(flat.status))}
          ${fact('Код лота', escapeHtml(flat.id))}
        </dl>
      </section>
    </div>`;
  document.title = `Квартира № ${flat.number} · ${project.label}`;
}

function refreshMedia() {
  const item = mediaItems[mediaIndex];
  mediaStage.classList.remove('is-zoomed');
  mediaStage.scrollTo(0, 0);
  mediaImage.src = item.src;
  mediaImage.alt = item.alt;
  if (isPlan) {
    mediaControls.innerHTML = `<button type="button" class="btn btn-soft" id="media-zoom" aria-pressed="false">Увеличить</button>
      <a class="btn btn-main" href="${escapeHtml(item.src)}" target="_blank" rel="noopener">Открыть файл&nbsp; ↗</a>`;
    const zoom = document.querySelector('#media-zoom');
    zoom.onclick = () => {
      const enlarged = mediaStage.classList.toggle('is-zoomed');
      zoom.setAttribute('aria-pressed', String(enlarged));
      zoom.textContent = enlarged ? 'Уменьшить' : 'Увеличить';
    };
  } else {
    mediaControls.innerHTML = `<button type="button" class="icon-button" data-media-step="-1" aria-label="Предыдущее фото">‹</button>
      <span class="note" aria-live="polite">${mediaIndex + 1} из ${mediaItems.length}</span>
      <button type="button" class="icon-button" data-media-step="1" aria-label="Следующее фото">›</button>`;
  }
}

function showMedia(items, title, plan = false) {
  mediaItems = items;
  mediaIndex = 0;
  isPlan = plan;
  document.querySelector('#media-title').textContent = title;
  refreshMedia();
  dialog.showModal();
}

function stepMedia(delta, restoreFocus = false) {
  mediaIndex = (mediaIndex + delta + mediaItems.length) % mediaItems.length;
  refreshMedia();
  if (restoreFocus) mediaControls.querySelector(`[data-media-step="${delta}"]`).focus();
}

function render(navigated = false) {
  const [page, query] = location.hash.slice(1).split('?', 2);
  const project = page.startsWith('p-') ? projects.get(page.slice(2)) : null;
  const flat = page.startsWith('kv-') ? byId.get(page.slice(3)) : null;
  const isHome = !page.startsWith('p-') && !page.startsWith('kv-');
  if (!isHome && mapView) {
    mapView.dispose();
    mapView = null;
  }
  if (dialog.open) dialog.close();
  document.title = pageTitle;
  if (isHome) {
    if (currentView !== 'home') showHome();
    currentView = 'home';
    updateNav(page === 'map' ? '#map' : '#home');
    if (page === 'map') {
      const selected = new URLSearchParams(query).get('project');
      if (projects.has(selected)) mapView?.select(selected);
      else mapView?.reset();
    }
  } else if (project) {
    const next = readFilter(project, query);
    if (filterProject !== project || catalogHref(project.id, next) !== catalogHref(project.id, filter)) limit = pageSize;
    filterProject = project;
    filter = next;
    showCatalog(project);
    currentView = 'catalog';
    document.title = `${project.label} · квартиры для агентов ПРОСТОР`;
    updateNav(catalogHref(project.id));
  } else if (flat) {
    showFlat(flat);
    currentView = 'flat';
    updateNav(catalogHref(flat.project));
  } else {
    app.innerHTML = '<div class="empty"><p>Проект или квартира отсутствуют в текущей выгрузке.</p><a class="btn btn-soft" href="#projects">Открыть каталог</a></div>';
    currentView = 'missing';
    updateNav('#home');
  }
  if (page === 'map' || page === 'projects') document.getElementById(page).scrollIntoView();
  else if (navigated) window.scrollTo(0, 0);
  if (navigated && page !== 'map' && page !== 'projects') app.focus({ preventScroll: true });
}

app.addEventListener('error', event => {
  const image = event.target;
  if (!image.matches('img[data-plan-image]')) return;
  image.hidden = true;
  image.nextElementSibling.hidden = false;
}, true);
app.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.filter) {
    setFilter({ [button.dataset.filter]: button.dataset.value });
  } else if (button.hasAttribute('data-reset')) {
    setFilter({ building: '', room: '', sort: 'price-asc' });
    app.querySelector('[data-filter]').focus();
  } else if (button.id === 'show-more') {
    button.dataset.keyboard = String(event.detail === 0);
    limit += pageSize;
    renderResults();
  } else if (button.dataset.openGallery) {
    const project = projects.get(button.dataset.openGallery);
    showMedia(project.photos.map((src, index) => ({ src, alt: `${project.name} · фото ${index + 1}` })), project.name);
  } else if (button.dataset.openPlan) {
    const flat = byId.get(button.dataset.openPlan);
    showMedia([{ src: flat.plan, alt: `Планировка квартиры № ${flat.number}` }], `Планировка · № ${flat.number}`, true);
  }
});
dialog.addEventListener('click', event => {
  if (event.target === dialog || event.target.id === 'media-close') dialog.close();
  const step = event.target.closest('[data-media-step]');
  if (step) stepMedia(Number(step.dataset.mediaStep), true);
});
dialog.addEventListener('keydown', event => {
  if (mediaItems.length < 2) return;
  if (event.key === 'ArrowLeft') stepMedia(-1);
  if (event.key === 'ArrowRight') stepMedia(1);
});

async function start() {
  try {
    const response = await fetch('flats.json');
    if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
    const data = await response.json();
    date = data.date.split('-').reverse().join('.');
    const available = data.flats.filter(flat => flat.status === 'Свободно');
    byId = new Map(available.map(flat => [lotKey(flat), flat]));
    projects = new Map(data.projects.map(project => {
      const flats = available.filter(flat => flat.project === project.id);
      const buildings = new Map(project.buildings.map(building => [building.id, {
        ...building, count: flats.filter(flat => flat.building === building.id).length,
      }]));
      return [project.id, {
        ...project, flats, buildings,
        minPrice: Math.min(...flats.map(flat => flat.price)),
        rooms: [...new Set(flats.map(flat => flat.rooms))].sort((a, b) => a - b),
      }];
    }));
    navProjects.innerHTML = [...projects.values()].map(project =>
      `<a href="${catalogHref(project.id)}">${escapeHtml(project.label)} <span>${project.flats.length}</span></a>`).join('');
    navProjects.hidden = false;
    render();
    window.addEventListener('hashchange', () => render(true));
  } catch (error) {
    console.error(error);
    app.innerHTML = '<div class="empty"><p role="status">Каталог не загрузился.</p><button class="btn btn-soft" type="button" id="reload">Обновить страницу</button></div>';
    document.querySelector('#reload').onclick = () => location.reload();
  } finally {
    app.removeAttribute('aria-busy');
  }
}

start();
