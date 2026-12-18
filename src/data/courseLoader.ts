export interface HoleInfo {
  number: number;
  course: string;
  par: number;
  blueYds: number;
  whiteYds: number;
  frontYds?: number;
  goldYds?: number;
  redYds?: number;
  handicap?: number;
  /** Back tee coordinate (meters, X: East+, Z: South+) */
  tee: [number, number];
  /** Primary landing zone (IP) for camera framing & badge placement */
  ip?: [number, number];
  /** Multi-point curved centerline waypoints (Tee -> Fairway curve -> Green) */
  waypoints: [number, number][];
  /** Putting green center */
  green: [number, number];
  tip: string;
}

export interface RoundConfig {
  id: string;
  label: string;
  courses: string[];
}

export interface IsolatedCrowns {
  width: number;
  height: number;
  points: [number, number][];
}

export interface CourseFeatures {
  aerialLabel?: string;
  hasOsm?: boolean;
  rawAerialMaterial?: boolean;
}

export interface CourseOverviewConfig {
  mode: 'satsuma' | 'framed' | 'auto';
  target?: [number, number, number];
  posLandscape?: [number, number, number];
  posPortrait?: [number, number, number];
  flatTarget?: [number, number, number];
  flatHeight?: number;
  targetDesktop?: [number, number, number];
  targetMobile?: [number, number, number];
  spanDesktop?: number;
  spanMobile?: number;
  minDistance?: number;
  maxDistance?: number;
  pitchZ?: number;
}

export interface CourseCredits {
  note?: string;
  links?: { label: string; url: string }[];
}

export interface CourseCatalogItem {
  id: string;
  name: string;
  locationTag: string;
  summary: string;
  cover: string;
}

export interface CourseConfig {
  id: string;
  name: string;
  shortTitle?: string;
  region: string;
  locationTag: string;
  subtitle: string;
  summary: string;
  overviewDesc?: string | null;
  holeTitleFormat?: 'number' | 'course_number';
  clubhousePos?: [number, number];
  /** Optional external CDN / Firebase Storage base URL; defaults to `./courses/${id}` */
  assetBaseUrl?: string;
  features?: CourseFeatures;
  overview?: CourseOverviewConfig;
  credits?: CourseCredits;
  rounds: RoundConfig[];
  holes: HoleInfo[];
  isolatedCrowns?: IsolatedCrowns;
}

export interface LoadedCourse {
  config: CourseConfig;
  round: RoundConfig;
  holes: HoleInfo[];
  assetBase: string;
}

export async function loadCourseCatalog(): Promise<CourseCatalogItem[]> {
  const res = await fetch('./courses/index.json');
  if (!res.ok) throw new Error(`코스 목록을 불러올 수 없습니다 (${res.status})`);
  return res.json();
}

export async function loadCourse(courseId: string, roundId?: string | null): Promise<LoadedCourse> {
  const res = await fetch(`./courses/${encodeURIComponent(courseId)}/course.json`);
  if (!res.ok) throw new Error(`코스 설정을 불러올 수 없습니다: ${courseId} (${res.status})`);
  const config: CourseConfig = await res.json();

  const rounds = config.rounds?.length
    ? config.rounds
    : [{ id: 'all', label: `전체 ${config.holes.length}홀`, courses: [...new Set(config.holes.map((h) => h.course))] }];
  const round = rounds.find((r) => r.id === roundId) ?? rounds[0];

  const holes = round.courses
    .flatMap((courseName) => config.holes.filter((h) => h.course === courseName))
    .map((h, i) => ({ ...h, number: i + 1 }));

  const assetBase = (config.assetBaseUrl ?? `./courses/${config.id}`).replace(/\/$/, '');
  return { config, round, holes, assetBase };
}
