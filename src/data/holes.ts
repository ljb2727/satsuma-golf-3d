import { akamizuHoles } from './akamizu';
export interface HoleInfo {
  number: number;
  course: 'OUT' | 'IN' | '기지마' | '나카다케' | '가이린';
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
  /** Multi-point curved centerline waypoints (Tee -> Fairway curve -> Green) estimated from aerial imagery */
  waypoints: [number, number][];
  /** Estimated putting green center */
  green: [number, number];
  tip: string;
}

export const CLUBHOUSE_POS: [number, number] = [431, 148];

// Official yardages and handicaps: https://www.satsumagolf.jp/course.asp
// Waypoints are estimated from the aerial and do not determine scorecard distances.
const satsumaHoles: HoleInfo[] = [
  {
    number: 1,
    course: 'OUT',
    par: 4,
    blueYds: 455,
    whiteYds: 413,
    goldYds: 393, redYds: 374, handicap: 5,
    tee: [304.9, 37.1],
    ip: [58.8, 67.4],
    waypoints: [[304.9, 37.1], [205.8, 60.5], [128.0, 69.2], [58.8, 67.4], [-13.8, 38.0], [-83.0, 5.2]],
    green: [-83.0, 5.2],
    tip: '넓은 페어웨이로 내려가는 우측 도그레그입니다. 두 번째 샷은 그린 양옆 벙커 사이를 노리세요.',
  },
  {
    number: 2,
    course: 'OUT',
    par: 5,
    blueYds: 535,
    whiteYds: 520,
    goldYds: 501, redYds: 481, handicap: 11,
    tee: [-42.8, -64.5],
    ip: [-323.3, -126.2],
    waypoints: [[-42.8, -64.5], [-157.3, -79.5], [-245.5, -91.6], [-323.3, -126.2], [-399.4, -171.2], [-461.7, -195.4], [-501.4, -207.5]],
    green: [-501.4, -207.5],
    tip: '그린 왼쪽 앞까지 연못이 들어옵니다. 두 번째 샷을 오른쪽에 두면 물을 피할 수 있습니다.',
  },
  {
    number: 3,
    course: 'OUT',
    par: 4,
    blueYds: 382,
    whiteYds: 366,
    goldYds: 350, redYds: 332, handicap: 7,
    tee: [-468.4, -253.2],
    ip: [-264.5, -166.0],
    waypoints: [[-468.4, -253.2], [-394.2, -224.8], [-328.5, -193.7], [-264.5, -166.0], [-200.6, -153.9], [-155.6, -145.2]],
    green: [-155.6, -145.2],
    tip: '완만한 오르막입니다. 그린 앞 벙커를 넘기고 오른쪽이 낮은 2단 그린의 핀 위치를 확인하세요.',
  },
  {
    number: 4,
    course: 'OUT',
    par: 4,
    blueYds: 328,
    whiteYds: 312,
    goldYds: 295, redYds: 277, handicap: 15,
    tee: [-82.7, -209.4],
    ip: [143.5, -228.2],
    waypoints: [[-82.7, -209.4], [5.2, -223.1], [88.2, -231.7], [143.5, -228.2], [179.8, -209.2], [205.8, -190.2]],
    green: [205.8, -190.2],
    tip: '짧은 파4입니다. 그린 정면의 큰 벙커를 넘길 거리를 남기세요.',
  },
  {
    number: 5,
    course: 'OUT',
    par: 3,
    blueYds: 205,
    whiteYds: 189,
    goldYds: 170, redYds: 132, handicap: 13,
    tee: [155.4, -159.7],
    ip: [22.5, -153.9],
    waypoints: [[155.4, -159.7], [83.0, -155.6], [22.5, -153.9], [-27.7, -150.4]],
    green: [-27.7, -150.4],
    tip: '긴 내리막 파3입니다. 왼쪽 벙커를 피해 그린 앞 진입로를 활용하세요.',
  },
  {
    number: 6,
    course: 'OUT',
    par: 4,
    blueYds: 451,
    whiteYds: 400,
    goldYds: 380, redYds: 358, handicap: 1,
    tee: [-44.0, -270.0],
    ip: [-302.6, -262.8],
    waypoints: [[-44.0, -270.0], [-152.2, -266.3], [-236.9, -247.3], [-302.6, -262.8], [-363.1, -280.1], [-420.2, -285.3]],
    green: [-420.2, -285.3],
    tip: '첫 착지 구역과 그린 오른쪽에 벙커가 있습니다. 페어웨이 중앙에서 진입하세요.',
  },
  {
    number: 7,
    course: 'OUT',
    par: 3,
    blueYds: 173,
    whiteYds: 156,
    goldYds: 138, redYds: 122, handicap: 17,
    tee: [-484.9, -303.2],
    ip: [-591.3, -236.9],
    waypoints: [[-484.9, -303.2], [-555.0, -257.6], [-591.3, -236.9], [-620.7, -221.3]],
    green: [-620.7, -221.3],
    tip: '그린 앞 연못을 넘겨야 합니다. 왼쪽 가드 벙커와 물 사이의 거리를 확인하세요.',
  },
  {
    number: 8,
    course: 'OUT',
    par: 5,
    blueYds: 575,
    whiteYds: 559,
    goldYds: 541, redYds: 522, handicap: 9,
    tee: [-546.2, -165.7],
    ip: [-285.3, -27.7],
    waypoints: [[-546.2, -165.7], [-463.4, -112.4], [-373.5, -65.7], [-285.3, -27.7], [-198.8, 3.5], [-147.0, 34.6], [-102.0, 86.5]],
    green: [-102.0, 86.5],
    tip: '티샷은 왼쪽 연못과 오른쪽 절벽 사이로 보내세요. 두 번째 샷도 오른쪽 절벽에 주의하세요.',
  },
  {
    number: 9,
    course: 'OUT',
    par: 4,
    blueYds: 436,
    whiteYds: 398,
    goldYds: 380, redYds: 363, handicap: 3,
    tee: [-83.4, 144.8],
    ip: [190.2, 140.1],
    waypoints: [[-83.4, 144.8], [38.0, 147.0], [115.8, 152.2], [190.2, 140.1], [247.3, 121.0], [287.0, 114.1]],
    green: [287.0, 114.1],
    tip: '호텔을 향해 완만하게 올라갑니다. 그린 양옆 벙커 사이로 진입할 각도를 확보하세요.',
  },
  {
    number: 10,
    course: 'IN',
    par: 5,
    blueYds: 556,
    whiteYds: 529,
    goldYds: 507, redYds: 467, handicap: 18,
    tee: [398.4, 291.5],
    ip: [86.5, 304.3],
    waypoints: [[398.4, 291.5], [264.5, 280.1], [172.9, 292.2], [86.5, 304.3], [3.5, 301.0], [-52.0, 293.0], [-89.9, 302.6]],
    green: [-89.9, 302.6],
    tip: '티 구역이 7곳인 내리막 파5입니다. 그린 앞 큰 벙커를 넘길 거리를 확인하세요.',
  },
  {
    number: 11,
    course: 'IN',
    par: 4,
    blueYds: 396,
    whiteYds: 381,
    goldYds: 363, redYds: 323, handicap: 4,
    tee: [-148.4, 313.0],
    ip: [-420.2, 344.1],
    waypoints: [[-148.4, 313.0], [-243.8, 323.3], [-342.4, 332.0], [-420.2, 344.1], [-466.8, 347.5], [-508.3, 351.0]],
    green: [-508.3, 351.0],
    tip: '직선에 가까운 파4입니다. 양쪽 페어웨이 벙커와 2단 그린의 앞뒤 핀 위치를 확인하세요.',
  },
  {
    number: 12,
    course: 'IN',
    par: 4,
    blueYds: 387,
    whiteYds: 351,
    goldYds: 327, redYds: 283, handicap: 8,
    tee: [-581.7, 363.7],
    ip: [-731.4, 162.5],
    waypoints: [[-581.7, 363.7], [-615.5, 273.2], [-669.2, 214.4], [-731.4, 162.5], [-772.9, 126.2], [-802.3, 107.2]],
    green: [-802.3, 107.2],
    tip: '내리막 후 두 번째 샷을 가리는 나무에 주의하세요. 그린은 앞뒤로 단이 나뉩니다.',
  },
  {
    number: 13,
    course: 'IN',
    par: 3,
    blueYds: 176,
    whiteYds: 158,
    goldYds: 137, redYds: 115, handicap: 12,
    tee: [-730.8, 74.4],
    ip: [-702.0, -31.1],
    waypoints: [[-730.8, 74.4], [-714.1, 5.2], [-702.0, -31.1], [-693.4, -67.4]],
    green: [-693.4, -67.4],
    tip: '내리막 파3입니다. 양쪽 벙커 사이로 진입하고 2단 그린에서 핀과 같은 단을 노리세요.',
  },
  {
    number: 14,
    course: 'IN',
    par: 4,
    blueYds: 383,
    whiteYds: 367,
    goldYds: 350, redYds: 333, handicap: 10,
    tee: [-685.9, -129.7],
    ip: [-447.8, -17.3],
    waypoints: [[-685.9, -129.7], [-598.3, -100.3], [-508.3, -57.1], [-447.8, -17.3], [-415.0, 20.7], [-402.9, 53.6]],
    green: [-402.9, 53.6],
    tip: '오른쪽 절벽은 OB 구역입니다. 왼쪽에서 그린을 공략하세요.',
  },
  {
    number: 15,
    course: 'IN',
    par: 4,
    blueYds: 415,
    whiteYds: 366,
    goldYds: 346, redYds: 324, handicap: 2,
    tee: [-293.4, 64.7],
    ip: [-463.4, 167.7],
    waypoints: [[-293.4, 64.7], [-354.5, 115.8], [-420.2, 155.6], [-463.4, 167.7], [-520.5, 160.8], [-577.5, 145.2]],
    green: [-577.5, 145.2],
    tip: '완만한 우측 도그레그입니다. 그린 앞 나무를 피해 다음 샷을 할 수 있도록 중앙을 노리세요.',
  },
  {
    number: 16,
    course: 'IN',
    par: 3,
    blueYds: 200,
    whiteYds: 168,
    goldYds: 147, redYds: 130, handicap: 6,
    tee: [-655.3, 131.4],
    ip: [-570.6, 238.6],
    waypoints: [[-655.3, 131.4], [-600.0, 200.6], [-570.6, 238.6], [-551.6, 269.7]],
    green: [-551.6, 269.7],
    tip: '그린 오른쪽 연못과 왼쪽 벙커 사이를 노리세요. 경사가 큰 2단 그린입니다.',
  },
  {
    number: 17,
    course: 'IN',
    par: 4,
    blueYds: 377,
    whiteYds: 362,
    goldYds: 347, redYds: 332, handicap: 16,
    tee: [-481.0, 247.0],
    ip: [-236.9, 240.3],
    waypoints: [[-481.0, 247.0], [-378.7, 247.3], [-290.5, 255.9], [-236.9, 240.3], [-207.5, 200.6], [-181.6, 159.1]],
    green: [-181.6, 159.1],
    tip: '후반에 왼쪽으로 꺾입니다. 코너 안쪽 수면과 그린 양쪽 벙커를 확인하세요.',
  },
  {
    number: 18,
    course: 'IN',
    par: 5,
    blueYds: 531,
    whiteYds: 515,
    goldYds: 498, redYds: 480, handicap: 14,
    tee: [-109.2, 223.1],
    ip: [164.3, 209.2],
    waypoints: [[-109.2, 223.1], [-10.4, 228.2], [83.0, 224.8], [164.3, 209.2], [252.4, 191.9], [338.9, 185.0]],
    green: [338.9, 185.0],
    tip: '호텔을 향해 완만하게 올라갑니다. 그린 정면의 큰 벙커와 미세한 굴곡에 주의하세요.',
  },
];

export const isAkamizu = new URLSearchParams(location.search).get('resort') === 'akamizu';
export const rounds = [
  {id:'all', label:'전체 27홀', courses:['기지마','나카다케','가이린']},
  {id:'kishimanakadake', label:'기지마 → 나카다케', courses:['기지마','나카다케']},
  {id:'kishimagairin', label:'기지마 → 가이린', courses:['기지마','가이린']},
  {id:'gairinnakadake', label:'가이린 → 나카다케', courses:['가이린','나카다케']},
];
const roundId = new URLSearchParams(location.search).get('round');
export const round = rounds.find(r => r.id === roundId) ?? rounds[0];
export const HOLES = isAkamizu
  ? round.courses.flatMap(course => akamizuHoles.filter(h => h.course === course))
      .map((h,i) => ({...h,number:i+1}))
  : satsumaHoles;
