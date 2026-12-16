import './style.css';
import { HOLES, HoleInfo } from './data/holes';
import { GolfScene, MapLayer } from './scene/GolfScene';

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
const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
const settingsPanel = document.getElementById('settings-panel') as HTMLElement;

const measureHud = document.getElementById('measure-hud') as HTMLElement;
const measureHint = document.getElementById('measure-hint') as HTMLElement;
const measureResults = document.getElementById('measure-results') as HTMLElement;
const btnMeasureClear = document.getElementById('btn-measure-clear') as HTMLButtonElement;
const mDist = document.getElementById('m-dist') as HTMLElement;
const mElev = document.getElementById('m-elev') as HTMLElement;
const mPlays = document.getElementById('m-plays') as HTMLElement;

const hudElev = document.getElementById('hud-elev') as HTMLElement;
const hudCoords = document.getElementById('hud-coords') as HTMLElement;

const sliderExag = document.getElementById('slider-exag') as HTMLInputElement;
const valExag = document.getElementById('val-exag') as HTMLElement;
const sliderSun = document.getElementById('slider-sun') as HTMLInputElement;
const valSun = document.getElementById('val-sun') as HTMLElement;
const chkTrees = document.getElementById('chk-trees') as HTMLInputElement;
const chkYardage = document.getElementById('chk-yardage') as HTMLInputElement;
const chkOsm = document.getElementById('chk-osm') as HTMLInputElement;
const chkLabels = document.getElementById('chk-labels') as HTMLInputElement;

let currentTab: 'overview' | 'out' | 'in' = 'overview';
let selectedHoleNum: number | null = null;
let measureActive = false;

const totalBackYds = HOLES.reduce((acc, h) => acc + h.blueYds, 0);
const totalRegYds = HOLES.reduce((acc, h) => acc + h.whiteYds, 0);

const golfScene = new GolfScene(canvas, labelsLayer, {
  onTelemetry: ({ elevMeters, lat, lon }) => {
    hudElev.textContent = `${elevMeters.toFixed(1)} m`;
    hudCoords.textContent = `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`;
  },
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
      mDist.textContent = `${Math.round(res.distYards)} yd (${Math.round(res.distMeters)} m)`;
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
      btnPlayTour.classList.add('active');
      btnPlayTour.textContent = `⏹ 투어 중 (${holeNum}H)`;
    } else {
      btnPlayTour.classList.remove('active');
      btnPlayTour.textContent = '▶ 전체 투어';
    }
  },
});

function renderQuickStrip() {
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
  holeGrid.innerHTML = '';
  const list = HOLES.filter((h) => {
    if (currentTab === 'out') return h.course === 'OUT';
    if (currentTab === 'in') return h.course === 'IN';
    return true;
  });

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
    detailCourseTag.textContent = 'FULL COURSE · 18 HOLES';
    detailTitle.textContent = '전체 18홀 코스 오버뷰';
    detailParBadge.textContent = 'PAR 72';
    metricBlue.textContent = `${totalBackYds.toLocaleString()} yd`;
    metricWhite.textContent = `${totalRegYds.toLocaleString()} yd`;
    metricElev.textContent = '161.3 m';
    detailDesc.textContent =
      'Golfapedia 기준 18홀 실측 라우팅과 0.5m 초고해상도 코스 디테일이 적용되었습니다. 홀을 클릭하면 티 기준 150·300·450yd 캐리 구간과 그린 잔여 거리(200·150·100·50yd)가 표시됩니다.';
    btnPrevHole.disabled = true;
    btnNextHole.disabled = false;
    btnFlyover.textContent = '✈ 1번홀 플라이오버';
    return;
  }

  const delta = golfScene.getHoleElevDelta(hole);
  const sign = delta >= 0 ? '+' : '';
  const slopeArrow = delta >= 1.5 ? '▲' : delta <= -1.5 ? '▼' : '—';

  detailCourseTag.textContent = `${hole.course} COURSE · HOLE ${hole.number}`;
  detailTitle.textContent = `${hole.number}번 홀`;
  detailParBadge.textContent = `PAR ${hole.par}`;
  metricBlue.textContent = `${hole.blueYds} yd`;
  metricWhite.textContent = `${hole.whiteYds} yd`;
  metricElev.textContent = `${sign}${delta.toFixed(1)}m ${slopeArrow}`;
  detailDesc.textContent = hole.tip;

  btnPrevHole.disabled = hole.number <= 1;
  btnNextHole.disabled = hole.number >= 18;
  btnFlyover.textContent = '✈ 홀 플라이오버';
  btnFlyover.classList.remove('flying');
}

function syncViewModeBtn() {
  const is2D = golfScene.get2DMode();
  btnViewMode.classList.toggle('active', is2D);
  btnViewMode.textContent = is2D ? '⛰ 3D 드론 뷰' : '🗺 2D 평면 뷰';
}

function selectHole(holeNum: number | null) {
  selectedHoleNum = holeNum;
  btnPlayTour.classList.remove('active');
  btnPlayTour.textContent = '▶ 전체 투어';
  golfScene.selectHole(holeNum);
  renderHoleGrid();
  renderQuickStrip();
  const h = holeNum ? HOLES.find((x) => x.number === holeNum) ?? null : null;
  updateDetailCard(h);
}

// Tabs
document.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentTab = btn.dataset.tab as 'overview' | 'out' | 'in';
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

// Sidebar collapse/expand
btnToggleSidebar.addEventListener('click', () => {
  sidebar.classList.add('collapsed');
  btnOpenSidebar.classList.remove('hidden');
});
btnOpenSidebar.addEventListener('click', () => {
  sidebar.classList.remove('collapsed');
  btnOpenSidebar.classList.add('hidden');
});

// Hole Navigation & Flyover
btnPrevHole.addEventListener('click', () => {
  if (selectedHoleNum && selectedHoleNum > 1) selectHole(selectedHoleNum - 1);
});
btnNextHole.addEventListener('click', () => {
  if (selectedHoleNum === null) selectHole(1);
  else if (selectedHoleNum < 18) selectHole(selectedHoleNum + 1);
});
btnFlyover.addEventListener('click', () => {
  if (golfScene.isFlying()) {
    golfScene.stopFlyover();
    return;
  }
  const targetHole = selectedHoleNum ?? 1;
  if (selectedHoleNum === null) selectHole(1);
  syncViewModeBtn();
  btnFlyover.classList.add('flying');
  btnFlyover.textContent = '⏹ 플라이오버 중지';
  golfScene.startFlyover(targetHole);
});

// Play Full 18-Hole Auto Tour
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
  golfScene.set2DMode(!golfScene.get2DMode());
  syncViewModeBtn();
});

// Overview / Measure / Settings
btnOverview.addEventListener('click', () => selectHole(null));

btnMeasure.addEventListener('click', () => {
  measureActive = !measureActive;
  btnMeasure.classList.toggle('active', measureActive);
  measureHud.classList.toggle('hidden', !measureActive);
  golfScene.setMeasureMode(measureActive);
});

btnMeasureClear.addEventListener('click', () => golfScene.clearMeasure());

btnSettings.addEventListener('click', () => {
  const open = settingsPanel.classList.toggle('hidden');
  btnSettings.classList.toggle('active', !open);
});

sliderExag.addEventListener('input', () => {
  const v = parseFloat(sliderExag.value);
  valExag.textContent = `${v.toFixed(2)}x`;
  golfScene.setExaggeration(v);
});

sliderSun.addEventListener('input', () => {
  const h = parseFloat(sliderSun.value);
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  valSun.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  golfScene.setSunHour(h);
});

chkTrees.addEventListener('change', () => golfScene.setTreesVisible(chkTrees.checked));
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
  .then(() => {
    updateDetailCard(null);
    loadingOverlay.classList.add('fade-out');
    setTimeout(() => loadingOverlay.remove(), 450);
  })
  .catch((err) => {
    console.error(err);
    loadingStatus.textContent = `데이터 로드 오류: ${err.message}`;
  });
