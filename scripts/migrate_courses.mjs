import fs from 'node:fs';
import path from 'node:path';
import { buildSync } from 'esbuild';

const ROOT = 'f:/3d_course';
const COURSES_DIR = path.join(ROOT, 'public', 'courses');
fs.mkdirSync(COURSES_DIR, { recursive: true });

// Bundle TS data modules in-memory with esbuild (stubbing browser `location`)
function evalTsModule(entryFile, resortParam = 'satsuma') {
  const res = buildSync({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
  });
  const code = res.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'location', code);
  fn(mod, mod.exports, { search: `?resort=${resortParam}` });
  return mod.exports;
}

const satsumaMod = evalTsModule(path.join(ROOT, 'src/data/holes.ts'), 'satsuma');
const akamizuMod = evalTsModule(path.join(ROOT, 'src/data/akamizu.ts'), 'akamizu');
const crownsMod = evalTsModule(path.join(ROOT, 'src/data/isolatedTrees.ts'), 'satsuma');

const satsumaCourse = {
  id: 'satsuma',
  name: '사츠마 골프 & 온천 리조트',
  shortTitle: '사츠마 골프 & 온천 리조트',
  region: 'KAGOSHIMA',
  locationTag: 'KAGOSHIMA · SATSUMA',
  subtitle: '薩摩ゴルフ＆温泉リゾート · 6,961 yds',
  summary: '18홀 · OUT / IN',
  overviewDesc: '파72 · 골드 6,170 yd · 레드 5,748 yd. 경로와 지형 세부 형상은 추정치입니다.',
  holeTitleFormat: 'number', // "1번 홀"
  clubhousePos: [431, 148],
  features: {
    aerialLabel: '실사 4K',
    hasOsm: true,
    rawAerialMaterial: false,
  },
  overview: {
    mode: 'satsuma',
    target: [-235, 135, 25],
    posLandscape: [-40, 605, 975],
    posPortrait: [-235, 1100, 460],
    flatTarget: [-185, 140, 35],
    flatHeight: 1580,
  },
  credits: {
    note: '일본 국토지리원 항공사진·지형도·표고 자료 가공',
    links: [
      { label: '공식 코스 안내', url: 'https://www.satsumagolf.jp/course.asp' },
    ],
  },
  rounds: [
    { id: 'all', label: '전체 18홀', courses: ['OUT', 'IN'] },
  ],
  holes: satsumaMod.HOLES,
  isolatedCrowns: crownsMod.satsumaCrowns,
};

const akamizuCourse = {
  id: 'akamizu',
  name: '아카미즈 골프 리조트',
  shortTitle: '아카미즈 골프 리조트',
  region: 'KUMAMOTO',
  locationTag: 'KUMAMOTO · ASO',
  subtitle: '구마모토 아소 · 27홀',
  summary: '27홀 · 기지마 / 나카다케 / 가이린',
  overviewDesc: null, // Auto-generated from active round courses
  holeTitleFormat: 'course_number', // "기지마 1번"
  clubhousePos: [0, 75],
  features: {
    aerialLabel: '실사 3K',
    hasOsm: false,
    rawAerialMaterial: true,
  },
  overview: {
    mode: 'framed',
    targetDesktop: [-220, 0, 85],
    targetMobile: [0, 0, 85],
    spanDesktop: 2690,
    spanMobile: 2080,
    minDistance: 2250,
    maxDistance: 5100,
    pitchZ: 0.48,
  },
  credits: {
    note: '홀 경로는 추정치입니다. 현장 거리와 다를 수 있습니다. 일본 국토지리원 항공사진·지형도·표고 자료 가공',
    links: [
      { label: '공식 코스 안내', url: 'https://www.akamizu.jp/course.asp' },
      { label: '스코어카드', url: 'https://booking.gora.golf.rakuten.co.jp/guide/course_info/disp/c_id/430003/' },
    ],
  },
  rounds: [
    { id: 'all', label: '전체 27홀', courses: ['기지마', '나카다케', '가이린'] },
    { id: 'kishimanakadake', label: '기지마 → 나카다케', courses: ['기지마', '나카다케'] },
    { id: 'kishimagairin', label: '기지마 → 가이린', courses: ['기지마', '가이린'] },
    { id: 'gairinnakadake', label: '가이린 → 나카다케', courses: ['가이린', '나카다케'] },
  ],
  holes: akamizuMod.akamizuHoles,
  isolatedCrowns: crownsMod.akamizuCrowns,
};

const catalog = [
  {
    id: 'akamizu',
    name: akamizuCourse.name,
    locationTag: akamizuCourse.locationTag,
    summary: akamizuCourse.summary,
    cover: './courses/akamizu/textures/cover.webp',
  },
  {
    id: 'satsuma',
    name: satsumaCourse.name,
    locationTag: satsumaCourse.locationTag,
    summary: satsumaCourse.summary,
    cover: './courses/satsuma/textures/cover.webp',
  },
];

function moveDir(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true, force: true });
  fs.rmSync(src, { recursive: true, force: true });
  console.log(`Moved ${src} -> ${dst}`);
}

// Move static asset folders into standardized public/courses/<id>/
moveDir(path.join(ROOT, 'public', 'data'), path.join(COURSES_DIR, 'satsuma', 'data'));
moveDir(path.join(ROOT, 'public', 'textures'), path.join(COURSES_DIR, 'satsuma', 'textures'));
moveDir(path.join(ROOT, 'public', 'akamizu', 'data'), path.join(COURSES_DIR, 'akamizu', 'data'));
moveDir(path.join(ROOT, 'public', 'akamizu', 'textures'), path.join(COURSES_DIR, 'akamizu', 'textures'));
if (fs.existsSync(path.join(ROOT, 'public', 'akamizu'))) {
  fs.rmSync(path.join(ROOT, 'public', 'akamizu'), { recursive: true, force: true });
}

// Move aerial_backup.jpg out of public/ into data/ so it never gets deployed to dist/
const movedBackup = path.join(COURSES_DIR, 'satsuma', 'textures', 'aerial_backup.jpg');
if (fs.existsSync(movedBackup)) {
  fs.renameSync(movedBackup, path.join(ROOT, 'data', 'satsuma_aerial_backup.jpg'));
  console.log('Moved aerial_backup.jpg -> data/satsuma_aerial_backup.jpg');
}

fs.writeFileSync(path.join(COURSES_DIR, 'index.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf-8');
fs.writeFileSync(path.join(COURSES_DIR, 'satsuma', 'course.json'), JSON.stringify(satsumaCourse, null, 2) + '\n', 'utf-8');
fs.writeFileSync(path.join(COURSES_DIR, 'akamizu', 'course.json'), JSON.stringify(akamizuCourse, null, 2) + '\n', 'utf-8');

console.log('Created public/courses/index.json, satsuma/course.json, akamizu/course.json');
console.log(`Satsuma: ${satsumaCourse.holes.length} holes, ${satsumaCourse.isolatedCrowns.points.length} crowns`);
console.log(`Akamizu: ${akamizuCourse.holes.length} holes, ${akamizuCourse.isolatedCrowns.points.length} crowns`);
