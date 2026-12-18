import { trackEvent } from './firebase';
import { HoleInfo, loadCourse } from './data/courseLoader';
import { GolfScene, MapLayer } from './scene/GolfScene';

export async function bootCourse(courseId: string, roundId: string | null) {
const loaded = await loadCourse(courseId, roundId);
const { config, round, holes: HOLES } = loaded;
const rounds = config.rounds;

const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const labelsLayer = document.getElementById('labels-layer') as HTMLElement;
const loadingOverlay = document.getElementById('loading-overlay') as HTMLElement;
const loadingStatus = document.getElementById('loading-status') as HTMLElement;

const sidebar = document.getElementById('sidebar') as HTMLElement;
const btnToggleSidebar = document.getElementById('btn-toggle-sidebar') as HTMLButtonElement;
const btnOpenSidebar = document.getElementById('btn-open-sidebar') as HTMLButtonElement;

const holeGrid = document.getElementById('hole-grid') as HTMLElement;
const quickStrip = document.getElementById('quick-strip') as HTMLElement;

const detailCourseTag = document.getElementById('detail-course-tag') as HTMLElement;
const detailTitle = document.getElementById('detail-title') as HTMLElement;
const detailParBadge = document.getElementById('detail-par-badge') as HTMLElement;
const metricBlue = document.getElementById('metric-blue') as HTMLElement;
const metricWhite = document.getElementById('metric-white') as HTMLElement;
const metricElev = document.getElementById('metric-elev') as HTMLElement;
const detailDesc = document.getElementById('detail-desc') as HTMLElement;

const btnPrevHole = document.getElementById('btn-prev-hole') as HTMLButtonElement;
const btnNextHole = document.getElementById('btn-next-hole') as HTMLButtonElement;
const btnFlyover = document.getElementById('btn-flyover') as HTMLButtonElement;

const btnPlayTour = document.getElementById('btn-play-tour') as HTMLButtonElement;
const btnViewMode = document.getElementById('btn-view-mode') as HTMLButtonElement;
const btnMeasure = document.getElementById('btn-measure') as HTMLButtonElement;
const btnOverview = document.getElementById('btn-overview') as HTMLButtonElement;
const sidebarOverview = document.getElementById('sidebar-ov') as HTMLButtonElement;
const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
const settingsPanel = document.getElementById('settings-panel') as HTMLElement;

const measureHud = document.getElementById('measure-hud') as HTMLElement;
const measureHint = document.getElementById('measure-hint') as HTMLElement;
const measureResults = document.getElementById('measure-results') as HTMLElement;
const btnMeasureClear = document.getElementById('btn-measure-clear') as HTMLButtonElement;
const mDist = document.getElementById('m-dist') as HTMLElement;
const mElev = document.getElementById('m-elev') as HTMLElement;
const mPlays = document.getElementById('m-plays') as HTMLElement;


const sliderExag = document.getElementById('slider-exag') as HTMLInputElement;
const valExag = document.getElementById('val-exag') as HTMLElement;
const chkYardage = document.getElementById('chk-yardage') as HTMLInputElement;
const chkOsm = document.getElementById('chk-osm') as HTMLInputElement;
const chkLabels = document.getElementById('chk-labels') as HTMLInputElement;

let currentTab = 'overview';
const totalPar = HOLES.reduce((sum,h) => sum+h.par,0);
const title = config.name;
document.title = title + ' — 3D 코스 투어';
document.querySelector('.loader-title')!.textContent = title;
document.querySelector('.brand-title')!.textContent = title;
document.querySelector('.brand-badge')!.textContent = `${config.region} · ${HOLES.length} HOLES · PAR ${totalPar}`;
document.querySelector('.brand-sub')!.textContent = rounds.length > 1 ? round.courses.join(' / ') : config.subtitle;

if (rounds.length > 1) {
  for (const parent of ['.brand-header > div', '.settings-panel']) {
    const select = document.createElement('select');
    select.className = 'round-select';
    select.setAttribute('aria-label', `${title} 코스 조합`);
    for (const item of rounds) select.add(new Option(item.label, item.id));
    select.value = round.id;
    select.onchange = () => {
      const url = new URL(location.href);
      url.searchParams.set('round', select.value);
      location.assign(url);
    };
    document.querySelector(parent)!.append(select);
  }
}

if (config.features?.aerialLabel) {
  document.querySelector('[data-layer="aerial"]')!.textContent = config.features.aerialLabel;
}
if (!config.features?.hasOsm) {
  chkOsm.closest('label')!.style.display = 'none';
}
document.querySelector('#btn-play-tour')!.setAttribute('title', `${HOLES.length}홀 미리보기`);

// Build sub-course tabs dynamically from the loaded holes (e.g., OUT/IN or 기지마/나카다케/가이린)
const courseTabsEl = document.querySelector('.course-tabs')!;
courseTabsEl.querySelectorAll('.tab-btn:not([data-tab="overview"])').forEach((el) => el.remove());
const courseNames = [...new Set(HOLES.map((h) => h.course))];
for (const cName of courseNames) {
  const button = document.createElement('button');
  button.className = 'tab-btn';
  button.dataset.tab = cName;
  const firstIdx = HOLES.findIndex((h) => h.course === cName) + 1;
  const count = HOLES.filter((h) => h.course === cName).length;
  button.textContent = courseNames.length === 2 && (cName === 'OUT' || cName === 'IN')
    ? `${cName} (${firstIdx}–${firstIdx + count - 1})`
    : cName;
  courseTabsEl.append(button);
}

if (config.credits) {
  const linksHtml = (config.credits.links ?? [])
    .map((l) => `<a href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`)
    .join(' · ');
  const parts = [linksHtml, config.credits.note].filter(Boolean).join('<br>');
  if (parts) {
    document.querySelector('.settings-panel')!.insertAdjacentHTML('beforeend', `<small>${parts}</small>`);
  }
}
let elevationRange = '';
let selectedHoleNum: number | null = null;
let measureActive = false;
let daylightActive = false;

const totalBackYds = HOLES.reduce((acc, h) => acc + h.blueYds, 0);
const totalRegYds = HOLES.reduce((acc, h) => acc + h.whiteYds, 0);

const golfScene = new GolfScene(canvas, labelsLayer, loaded, {
  onMeasureUpdate: (ptsCount, res) => {
    if (ptsCount === 0) {
      measureHint.textContent = '지형 위 시작 지점(A)을 클릭하세요.';
      measureResults.classList.add('hidden');
    } else if (ptsCount === 1) {
      measureHint.textContent = '도착 지점(B)을 클릭하면 거리와 고도 차를 계산합니다.';
      measureResults.classList.add('hidden');
    } else if (res) {
      measureHint.textContent = '다른 지점을 클릭하면 새로 측정합니다.';
      measureResults.classList.remove('hidden');
      mDist.textContent = `${Math.round(res.distYards)} yd`;
      const sign = res.elevDiffMeters >= 0 ? '+' : '';
      const slopeTag = res.elevDiffMeters >= 1 ? '오르막' : res.elevDiffMeters <= -1 ? '내리막' : '평지';
      mElev.textContent = `${sign}${res.elevDiffMeters.toFixed(1)} m (${slopeTag})`;
      mPlays.textContent = `약 ${Math.round(res.playsLikeYards)} yd`;
    }
  },
  onSelectHoleFrom3D: (holeNum) => {
    selectHole(holeNum);
  },
  onFlyoverEnd: () => {
    btnFlyover.classList.remove('flying');
    btnFlyover.textContent = '✈ 홀 플라이오버';
    btnPlayTour.classList.remove('active');
    btnPlayTour.textContent = '▶ 전체 투어';
  },
  onAutoTourStep: (holeNum) => {
    selectedHoleNum = holeNum;
    renderHoleGrid();
    renderQuickStrip();
    const h = holeNum ? HOLES.find((x) => x.number === holeNum) ?? null : null;
    updateDetailCard(h);
    if (holeNum !== null) {
      btnFlyover.classList.add('flying');
      btnFlyover.textContent = '⏹ 투어 중지';
      btnPlayTour.classList.add('active');
      btnPlayTour.textContent = `⏹ 투어 중 (${holeNum}H)`;
    } else {
      btnPlayTour.classList.remove('active');
      btnPlayTour.textContent = '▶ 전체 투어';
    }
  },
});

let drag: { x:number, left:number, moved:boolean } | undefined;
quickStrip.onpointerdown = e => {
  if (e.button || e.pointerType === 'touch') return;
  drag = {x:e.clientX,left:quickStrip.scrollLeft,moved:false};
};
quickStrip.onpointermove = e => {
  if (!drag || !e.buttons) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved && Math.abs(dx) < 5) return;
  drag.moved = true;
  quickStrip.setPointerCapture(e.pointerId);
  quickStrip.scrollLeft = drag.left - dx;
};
quickStrip.onpointercancel = quickStrip.onpointerup = () => { drag = undefined; };
function revealHole() {
  if (selectedHoleNum === null || quickStrip.scrollWidth <= quickStrip.clientWidth) {
    quickStrip.scrollLeft = 0;
    return;
  }
  const active = quickStrip.querySelector('.active');
  if (!active) return;
  const box = active.getBoundingClientRect();
  const strip = quickStrip.getBoundingClientRect();
  const dx = box.left < strip.left ? box.left - strip.left
    : box.right > strip.right ? box.right - strip.right : 0;
  if (dx) quickStrip.scrollBy({left:dx,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}
new ResizeObserver(revealHole).observe(quickStrip);

function renderQuickStrip() {
  if (quickStrip.children.length) {
    Array.from(quickStrip.children).forEach((b,i)=>b.classList.toggle('active',i===(selectedHoleNum ?? 0)));
    revealHole();
    resetRange();
    return;
  }
  quickStrip.innerHTML = '';
  const ovBtn = document.createElement('button');
  ovBtn.className = `qs-btn ${selectedHoleNum === null ? 'active' : ''}`;
  ovBtn.innerHTML = `<span class="qs-num">OV</span>`;
  ovBtn.addEventListener('click', () => selectHole(null));
  quickStrip.appendChild(ovBtn);

  for (const h of HOLES) {
    const b = document.createElement('button');
    b.className = `qs-btn ${selectedHoleNum === h.number ? 'active' : ''}`;
    b.innerHTML = `<span class="qs-num">${h.number}</span><span class="qs-yd">${h.blueYds}</span>`;
    b.addEventListener('click', () => selectHole(h.number));
    quickStrip.appendChild(b);
  }
}

function renderHoleGrid() {
  sidebarOverview.setAttribute('aria-pressed', String(selectedHoleNum === null));
  holeGrid.innerHTML = '';
  const list = HOLES.filter((h) => currentTab === 'overview' || h.course === currentTab);

  for (const h of list) {
    const btn = document.createElement('button');
    btn.className = `hole-card-btn ${selectedHoleNum === h.number ? 'active' : ''}`;
    const parCls = h.par === 3 ? 'par3' : h.par === 5 ? 'par5' : '';
    btn.innerHTML = `
      <div class="hc-top">
        <span class="hc-num">${h.number}H</span>
        <span class="hc-par ${parCls}">P${h.par}</span>
      </div>
      <div class="hc-yd">${h.blueYds} yd</div>
    `;
    btn.addEventListener('click', () => selectHole(h.number));
    holeGrid.appendChild(btn);
  }
}

function updateDetailCard(hole: HoleInfo | null) {
  if (!hole) {
    detailCourseTag.textContent = `FULL COURSE · ${HOLES.length} HOLES`;
    detailTitle.textContent = `전체 ${HOLES.length}홀 코스 오버뷰`;
    detailParBadge.textContent = `PAR ${totalPar}`;
    metricBlue.textContent = `${totalBackYds.toLocaleString()} yd`;
    metricWhite.textContent = `${totalRegYds.toLocaleString()} yd`;
    metricElev.textContent = elevationRange;
    detailDesc.textContent = config.overviewDesc
      ? config.overviewDesc
      : round.courses.map((name,i) => `${name} ${i*9+1}–${i*9+9}번`).join(' · ') + '. 홀 경로는 항공사진 기준 추정치입니다.';
    btnPrevHole.disabled = true;
    btnNextHole.disabled = false;
    btnFlyover.textContent = '✈ 1번홀 플라이오버';
    return;
  }

  const delta = golfScene.getHoleElevDelta(hole);
  const sign = delta >= 0 ? '+' : '';
  const slopeArrow = delta >= 1.5 ? '▲' : delta <= -1.5 ? '▼' : '—';

  detailCourseTag.textContent = `${hole.course} COURSE · HOLE ${hole.number}`;
  detailTitle.textContent = config.holeTitleFormat === 'course_number' ? `${hole.course} ${hole.number}번` : `${hole.number}번 홀`;
  detailParBadge.textContent = `PAR ${hole.par}`;
  metricBlue.textContent = `${hole.blueYds} yd`;
  metricWhite.textContent = `${hole.whiteYds} yd`;
  metricElev.textContent = `${sign}${delta.toFixed(1)}m ${slopeArrow}`;
  detailDesc.textContent = hole.tip;

  btnPrevHole.disabled = hole.number <= 1;
  btnNextHole.disabled = hole.number >= HOLES.length;
  btnFlyover.textContent = '✈ 홀 플라이오버';
  btnFlyover.classList.remove('flying');
}

function syncViewModeBtn() {
  const is2D = golfScene.get2DMode();
  btnViewMode.classList.toggle('active', is2D);
  btnViewMode.textContent = is2D ? '⛰ 3D 드론 뷰' : '🗺 2D 평면 뷰';
}

function selectHole(holeNum: number | null, automatic = false) {
  selectedHoleNum = holeNum;
  btnPlayTour.classList.remove('active');
  btnPlayTour.textContent = '▶ 전체 투어';
  golfScene.selectHole(holeNum);
  renderHoleGrid();
  renderQuickStrip();
  const h = holeNum ? HOLES.find((x) => x.number === holeNum) ?? null : null;
  updateDetailCard(h);
  if (!automatic) trackEvent('select_hole', { resort: config.id, round: round.id, hole: holeNum ?? 0 });
}

// Tabs
document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentTab = btn.dataset.tab ?? 'overview';
    renderHoleGrid();
  });
});

// Layer Switcher
document.querySelectorAll<HTMLButtonElement>('.layer-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.layer-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    golfScene.setLayer(btn.dataset.layer as MapLayer);
  });
});

const compact = matchMedia('(max-width: 768px)');
const layerSwitcher = document.querySelector<HTMLElement>('.layer-switcher')!;
const toolbar = document.querySelector<HTMLElement>('.tool-bar')!;
function positionLayerSwitcher() {
  if (compact.matches) {
    settingsPanel.querySelector('.panel-heading')!.after(layerSwitcher);
  } else {
    toolbar.before(layerSwitcher);
  }
}
positionLayerSwitcher();
const panels = {
  guide: [btnOpenSidebar, sidebar],
  measure: [btnMeasure, measureHud],
  daylight: [document.getElementById('btn-daylight')!, document.getElementById('daylight')!],
  settings: [btnSettings, settingsPanel],
} as const;
type Panel = keyof typeof panels;
let openPanel: Panel | null = null;

function showPanel(next: Panel | null) {
  openPanel = next;
  for (const [key, [button, panel]] of Object.entries(panels)) {
    const visible = key === next;
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', String(visible));
    if (key === 'guide') {
      sidebar.classList.toggle('collapsed', !visible);
      sidebar.inert = !visible;
      button.classList.toggle('hidden', visible);
    } else {
      const active = key === 'measure' ? measureActive : key === 'daylight' ? daylightActive : visible;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
      panel.classList.toggle('hidden', !visible);
    }
  }
}
for (const name of Object.keys(panels) as Panel[]) {
  const [button, panel] = panels[name];
  button.addEventListener('click', () => {
    let active = openPanel !== name;
    if (name === 'measure') {
      active = measureActive = !measureActive;
      golfScene.setMeasureMode(active);
      resetRange();
    } else if (name === 'daylight') {
      active = daylightActive = !daylightActive;
      golfScene.setDaylight(active);
    }
    showPanel(active ? name : openPanel === name ? null : openPanel);
  });
  panel.querySelector('.panel-close')?.addEventListener('click', () => {
    showPanel(null);
    button.focus({preventScroll:true});
  });
}
btnToggleSidebar.addEventListener('click', () => showPanel(null));
showPanel(compact.matches ? null : 'guide');
compact.addEventListener('change', () => {
  positionLayerSwitcher();
  if (selectedHoleNum === null) updateDetailCard(null);
  if (compact.matches && openPanel === 'guide') showPanel(null);
});

// Hole Navigation & Flyover
btnPrevHole.addEventListener('click', () => {
  if (selectedHoleNum && selectedHoleNum > 1) selectHole(selectedHoleNum - 1);
});
btnNextHole.addEventListener('click', () => {
  if (selectedHoleNum === null) selectHole(1);
  else if (selectedHoleNum < HOLES.length) selectHole(selectedHoleNum + 1);
});
btnFlyover.addEventListener('click', () => {
  if (golfScene.isFlying()) {
    golfScene.stopFlyover();
    return;
  }
  const targetHole = selectedHoleNum ?? 1;
  if (selectedHoleNum === null) selectHole(1);
  btnFlyover.classList.add('flying');
  btnFlyover.textContent = '⏹ 플라이오버 중지';
  golfScene.startFlyover(targetHole);
  syncViewModeBtn();
});

// Play the selected round
btnPlayTour.addEventListener('click', () => {
  if (golfScene.isAutoTourRunning()) {
    golfScene.stopAutoTour();
    btnPlayTour.classList.remove('active');
    btnPlayTour.textContent = '▶ 전체 투어';
    return;
  }
  const startH = selectedHoleNum ?? 1;
  golfScene.startAutoTour(startH);
  syncViewModeBtn();
});

// 2D / 3D Toggle
btnViewMode.addEventListener('click', () => {
  if (openPanel === 'measure') showPanel(null);
  currentTab = 'overview';
  document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === currentTab);
  });
  golfScene.set2DMode(!golfScene.get2DMode());
  selectHole(null, true);
  holeGrid.scrollTop = 0;
  syncViewModeBtn();
});

// Overview / Measure / Settings
btnOverview.addEventListener('click', () => selectHole(null));
sidebarOverview.addEventListener('click', () => selectHole(null));

const cup = document.getElementById('cup')!;
const pair = document.getElementById('pair')!;
const pin = document.getElementById('pin')!;
const gps = document.getElementById('gps')!;
type Point = [number,number];
let cupMode = false, placing = false, requestId = 0;
let origin: Point | undefined;
let accuracy = '';
const pins = new Map<number,Point>();
function showRange() {
  const hole = HOLES.find(h=>h.number===selectedHoleNum);
  if (!hole || !cupMode) return;
  const end = pins.get(hole.number);
  if (origin) golfScene.measureTo(origin,end ?? hole.green);
  else if (end) golfScene.markPin(end);
  measureHint.textContent = hole.number + 'H · ' + (end ? '조절한 홀컵 위치' : '그린 중앙 (홀컵 추정)') +
    (origin ? accuracy : ' · 출발 지점을 선택하세요.');
}
function resetRange(useCup = selectedHoleNum !== null) {
  requestId++;
  placing = false;
  origin = undefined;
  accuracy = '';
  cupMode = useCup;
  cup.setAttribute('aria-pressed', String(useCup));
  pair.setAttribute('aria-pressed', String(!useCup));
  pin.hidden = gps.hidden = !useCup;
  if (!measureActive) return;
  golfScene.clearMeasure();
  showRange();
}
golfScene.pickPoint = p => {
  if (!cupMode || !selectedHoleNum) return false;
  requestId++;
  if (placing) {
    pins.set(selectedHoleNum,p);
    placing = false;
  } else {
    origin = p;
    accuracy = '';
  }
  showRange();
  return true;
};
cup.onclick = () => {
  if (!selectedHoleNum) { measureHint.textContent = '하단에서 홀을 먼저 선택하세요.'; return; }
  resetRange(true);
};
pair.onclick = () => resetRange(false);
pin.onclick = () => {
  requestId++;
  placing = !placing;
  if (placing) measureHint.textContent = '지도에서 홀컵 위치를 찍으세요. ‘홀컵 위치 조절’을 다시 누르면 취소됩니다.';
  else showRange();
};
gps.onclick = () => {
  resetRange(true);
  const id = requestId;
  const fail = (msg:string) => {
    if (id===requestId) measureHint.textContent = msg + ' · 지도에 출발 지점을 찍으세요.';
  };
  if (!navigator.geolocation) return fail('위치 사용 불가');
  measureHint.textContent = '현재 위치 확인 중…';
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if (id!==requestId) return;
    const point = golfScene.fromGPS(coords.latitude, coords.longitude);
    if (!point) return fail('코스 지도 범위 밖입니다');
    origin = point;
    accuracy = ' · GPS 정확도 약 ' + Math.ceil(coords.accuracy) + 'm';
    showRange();
  }, e=>fail(e.code===1?'위치 권한이 필요합니다':'위치 확인 실패'),{enableHighAccuracy:true,timeout:10000});
};

btnMeasureClear.addEventListener('click', () => {
  if (cupMode && selectedHoleNum) pins.delete(selectedHoleNum);
  resetRange(cupMode);
});

sliderExag.addEventListener('input', () => {
  const v = parseFloat(sliderExag.value);
  valExag.textContent = `${v.toFixed(2)}x`;
  golfScene.setExaggeration(v);
});

const rings = document.querySelector<HTMLInputElement>('#chk-rings')!;
rings.onchange = () => golfScene.setRings(rings.checked);
const follow = document.querySelector<HTMLInputElement>('#chk-follow')!;
const status = document.getElementById('follow-status')!;
let watchId: number | undefined;
let generation = 0;

function routeDistance([x,z]:Point, hole:HoleInfo) {
  let distance = Infinity;
  for (let i=1; i<hole.waypoints.length; i++) {
    const [ax,az] = hole.waypoints[i-1], [bx,bz] = hole.waypoints[i];
    const dx = bx-ax, dz = bz-az;
    const t = Math.max(0, Math.min(1, ((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz || 1)));
    distance = Math.min(distance, Math.hypot(x-ax-t*dx,z-az-t*dz));
  }
  return distance;
}

function stopFollowing(message:string) {
  generation++;
  if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
  watchId = undefined;
  follow.checked = false;
  golfScene.setGpsCenter();
  status.textContent = message;
}

follow.onchange = () => {
  if (!follow.checked) return stopFollowing('GPS 자동 전환 꺼짐 · 홀 선택 시 티 기준');
  if (!navigator.geolocation) return stopFollowing('위치 기능을 지원하는 보안 연결이 필요합니다.');
  const session = ++generation;
  let lastHole: number | undefined;
  status.textContent = '위치 확인 중…';
  watchId = navigator.geolocation.watchPosition(({coords}) => {
    if (session !== generation) return;
    const point = golfScene.fromGPS(coords.latitude,coords.longitude);
    if (!point || coords.accuracy > 35) {
      golfScene.setGpsCenter();
      status.textContent = !point ? '코스 밖 · 자동 전환 대기' : 'GPS 정확도 부족 · 자동 전환 대기';
      return;
    }
    const ranked = HOLES.map(h=>({number:h.number,d:routeDistance(point,h)})).sort((a,b)=>a.d-b.d);
    const [best,next] = ranked;
    // Avoid switching between neighboring fairways within the GPS error radius.
    if (best.d > 55 || next.d-best.d < Math.max(10,coords.accuracy)) {
      golfScene.setGpsCenter();
      status.textContent = '홀 구분이 어려워 자동 전환 대기 중';
      return;
    }
    if (golfScene.isFlying() || golfScene.isAutoTourRunning()) {
      status.textContent = '투어 중 자동 전환 대기';
      return;
    }
    if (best.number !== lastHole && selectedHoleNum !== best.number) selectHole(best.number,true);
    lastHole = best.number;
    golfScene.setGpsCenter(point,best.number);
    status.textContent = 'GPS ' + best.number + 'H · 정확도 약 ' + Math.ceil(coords.accuracy) + 'm';
  }, error => {
    if (session !== generation) return;
    if (error.code === 1) return stopFollowing('위치 권한이 필요합니다.');
    golfScene.setGpsCenter();
    status.textContent = '위치 수신 대기 중';
  }, {enableHighAccuracy:true, maximumAge:5000, timeout:15000});
};
window.addEventListener('pagehide', () => {
  if (follow.checked) stopFollowing('GPS 자동 전환 꺼짐');
});

chkYardage.addEventListener('change', () => golfScene.setYardageVisible(chkYardage.checked));
chkOsm.addEventListener('change', () => golfScene.setOsmVisible(chkOsm.checked));
chkLabels.addEventListener('change', () => golfScene.setLabelsVisible(chkLabels.checked));

// Init
renderHoleGrid();
renderQuickStrip();
golfScene
  .init((msg) => {
    loadingStatus.textContent = msg;
  })
  .then(meta => {
    elevationRange = (meta.maxElev - meta.minElev).toFixed(1) + " m";
    updateDetailCard(null);
    setTimeout(()=>document.getElementById('gestures')?.remove(), 7500);
    loadingOverlay.classList.add('fade-out');
    setTimeout(() => {
      loadingOverlay.remove();
    }, 450);
  })
  .catch((err) => {
    console.error(err);
    loadingStatus.textContent = `데이터 로드 오류: ${err.message}`;
  });
}
