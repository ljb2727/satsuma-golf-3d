import { akamizuHoles } from './akamizu';
export interface HoleInfo {
  number: number;
  course: 'OUT' | 'IN' | '기지마' | '나카다케' | '가이린';
  par: number;
  blueYds: number;
  whiteYds: number;
  /** Back tee coordinate (meters, X: East+, Z: South+) */
  tee: [number, number];
  /** Primary landing zone (IP) for camera framing & badge placement */
  ip?: [number, number];
  /** Multi-point curved centerline waypoints (Tee -> Fairway curve -> Green) matching z=18 aerial 1:1 */
  waypoints: [number, number][];
  /** Exact putting green center */
  green: [number, number];
  tip: string;
}

export const CLUBHOUSE_POS: [number, number] = [431, 148];

/**
 * 1:1 Orthophoto-locked 18-hole routing & yardages for Satsuma Golf & Onsen Resort
 * (薩摩ゴルフ＆温泉リゾート) — every Tee, Fairway curve, and Putting Green matches the 0.5m/px z=18 aerial photo.
 */
const satsumaHoles: HoleInfo[] = [
  {
    number: 1,
    course: 'OUT',
    par: 4,
    blueYds: 457,
    whiteYds: 413,
    tee: [309.5, 43.2],
    ip: [58.8, 67.4],
    waypoints: [[309.5, 43.2], [205.8, 60.5], [128.0, 69.2], [58.8, 67.4], [-13.8, 38.0], [-83.0, 5.2]],
    green: [-83.0, 5.2],
    tip: '연습장 남쪽 티에서 출발해 완만하게 우측(북서쪽)으로 휘어지는 스타팅 홀. IP 지점 우측 벙커를 피해 중앙 좌측을 공략하세요.',
  },
  {
    number: 2,
    course: 'OUT',
    par: 5,
    blueYds: 536,
    whiteYds: 520,
    tee: [-48.4, -64.0],
    ip: [-323.3, -126.2],
    waypoints: [[-48.4, -64.0], [-157.3, -79.5], [-245.5, -91.6], [-323.3, -126.2], [-399.4, -171.2], [-461.7, -195.4], [-501.4, -207.5]],
    green: [-501.4, -207.5],
    tip: '그린 왼쪽 앞에 대형 연못이 자리한 전략적 파5 홀. 세컨드 샷을 연못 우측 넓은 페어웨이에 레이업하면 버디 찬스가 열립니다.',
  },
  {
    number: 3,
    course: 'OUT',
    par: 4,
    blueYds: 384,
    whiteYds: 366,
    tee: [-484.1, -250.7],
    ip: [-264.5, -166.0],
    waypoints: [[-484.1, -250.7], [-394.2, -224.8], [-328.5, -193.7], [-264.5, -166.0], [-200.6, -153.9], [-155.6, -145.2]],
    green: [-155.6, -145.2],
    tip: '동남쪽으로 돌아 나오는 완만한 오르막 미들 홀. 그린 좌우 가드 벙커와 2단 그린의 핀 위치를 확인한 뒤 공략하세요.',
  },
  {
    number: 4,
    course: 'OUT',
    par: 4,
    blueYds: 328,
    whiteYds: 312,
    tee: [-84.7, -202.3],
    ip: [143.5, -228.2],
    waypoints: [[-84.7, -202.3], [5.2, -223.1], [88.2, -231.7], [143.5, -228.2], [179.8, -209.2], [205.8, -190.2]],
    green: [205.8, -190.2],
    tip: '동쪽 끝 그린을 향해 우측으로 꺾이는 짧은 서비스 파4 홀. 코너 중앙에 티샷을 두면 웨지로 가볍게 그린을 노릴 수 있습니다.',
  },
  {
    number: 5,
    course: 'OUT',
    par: 3,
    blueYds: 210,
    whiteYds: 189,
    tee: [162.5, -155.6],
    ip: [22.5, -153.9],
    waypoints: [[162.5, -155.6], [83.0, -155.6], [22.5, -153.9], [-27.7, -150.4]],
    green: [-27.7, -150.4],
    tip: '양쪽 숲 사이로 서쪽 그린을 정면 공략하는 긴 파3 홀. 그린 남쪽 벙커를 피해 중앙 앞쪽 에이프런을 활용하세요.',
  },
  {
    number: 6,
    course: 'OUT',
    par: 4,
    blueYds: 449,
    whiteYds: 400,
    tee: [-45.0, -271.5],
    ip: [-302.6, -262.8],
    waypoints: [[-45.0, -271.5], [-152.2, -266.3], [-236.9, -247.3], [-302.6, -262.8], [-363.1, -280.1], [-420.2, -285.3]],
    green: [-420.2, -285.3],
    tip: '북쪽 능선을 따라 완만히 휘어지는 터프한 파4 홀. 페어웨이 중앙 우측을 지키면 세컨드 샷 시야가 열립니다.',
  },
  {
    number: 7,
    course: 'OUT',
    par: 3,
    blueYds: 174,
    whiteYds: 156,
    tee: [-482.4, -290.5],
    ip: [-591.3, -236.9],
    waypoints: [[-482.4, -290.5], [-555.0, -257.6], [-591.3, -236.9], [-620.7, -221.3]],
    green: [-620.7, -221.3],
    tip: '북서쪽 코너 연못 좌측으로 그린을 노리는 아름다운 파3 홀. 고지대 맞바람이 잦아 클럽 선택이 중요합니다.',
  },
  {
    number: 8,
    course: 'OUT',
    par: 5,
    blueYds: 578,
    whiteYds: 559,
    tee: [-572.3, -188.5],
    ip: [-285.3, -27.7],
    waypoints: [[-572.3, -188.5], [-463.4, -112.4], [-373.5, -65.7], [-285.3, -27.7], [-198.8, 3.5], [-147.0, 34.6], [-102.0, 86.5]],
    green: [-102.0, 86.5],
    tip: '코스 최장 578야드 파5 홀. 탁 트인 광활한 페어웨이를 따라 호쾌한 장타를 날릴 수 있는 시그니처 롱 홀입니다.',
  },
  {
    number: 9,
    course: 'OUT',
    par: 4,
    blueYds: 441,
    whiteYds: 398,
    tee: [-83.0, 145.2],
    ip: [190.2, 140.1],
    waypoints: [[-83.0, 145.2], [38.0, 147.0], [115.8, 152.2], [190.2, 140.1], [247.3, 121.0], [287.0, 114.1]],
    green: [287.0, 114.1],
    tip: '중앙 연못 바로 위 티박스에서 클럽하우스를 향해 치는 OUT 피니싱 홀. 그린 주변 벙커들을 피해 정확한 어프로치가 요구됩니다.',
  },
  {
    number: 10,
    course: 'IN',
    par: 5,
    blueYds: 560,
    whiteYds: 529,
    tee: [364.8, 293.9],
    ip: [86.5, 304.3],
    waypoints: [[364.8, 293.9], [264.5, 280.1], [172.9, 292.2], [86.5, 304.3], [3.5, 313.0], [-89.9, 302.6]],
    green: [-89.9, 302.6],
    tip: '클럽하우스 남단에서 서쪽으로 곧게 뻗은 560야드 파5 스타팅 홀. 좌우 송림을 피해 페어웨이 중앙을 지키는 것이 핵심입니다.',
  },
  {
    number: 11,
    course: 'IN',
    par: 4,
    blueYds: 398,
    whiteYds: 381,
    tee: [-138.3, 313.0],
    ip: [-420.2, 344.1],
    waypoints: [[-138.3, 313.0], [-243.8, 323.3], [-342.4, 332.0], [-420.2, 344.1], [-466.8, 347.5], [-508.3, 351.0]],
    green: [-508.3, 351.0],
    tip: '남쪽 능선을 따라 이어지는 파4 홀. 페어웨이 좌우 크로스 벙커를 넘기면 그린 공략이 한결 수월해집니다.',
  },
  {
    number: 12,
    course: 'IN',
    par: 4,
    blueYds: 385,
    whiteYds: 351,
    tee: [-579.2, 359.6],
    ip: [-731.4, 162.5],
    waypoints: [[-579.2, 359.6], [-615.5, 273.2], [-669.2, 214.4], [-731.4, 162.5], [-772.9, 126.2], [-802.3, 107.2]],
    green: [-802.3, 107.2],
    tip: '서쪽 외곽 능선을 따라 북서쪽으로 뻗은 경관 좋은 미들 홀. 좌측 경사면을 의식해 페어웨이 우측 중앙을 겨냥하세요.',
  },
  {
    number: 13,
    course: 'IN',
    par: 3,
    blueYds: 178,
    whiteYds: 158,
    tee: [-726.2, 74.4],
    ip: [-702.0, -31.1],
    waypoints: [[-726.2, 74.4], [-714.1, 5.2], [-702.0, -31.1], [-693.4, -67.4]],
    green: [-693.4, -67.4],
    tip: '북쪽으로 숲과 계곡을 넘기는 파3 홀. 그린 좌우 벙커 사이 입구가 좁아 정확한 캐리 거리가 요구됩니다.',
  },
  {
    number: 14,
    course: 'IN',
    par: 4,
    blueYds: 383,
    whiteYds: 367,
    tee: [-686.4, -129.7],
    ip: [-447.8, -17.3],
    waypoints: [[-686.4, -129.7], [-598.3, -100.3], [-508.3, -57.1], [-447.8, -17.3], [-415.0, 20.7], [-402.9, 53.6]],
    green: [-402.9, 53.6],
    tip: '남동쪽으로 완만히 꺾이는 도그렉 파4 홀. 우측 연못과 숲을 피해 IP 지점 중앙에 티샷을 안착시키는 것이 중요합니다.',
  },
  {
    number: 15,
    course: 'IN',
    par: 4,
    blueYds: 413,
    whiteYds: 366,
    tee: [-281.8, 62.2],
    ip: [-463.4, 167.7],
    waypoints: [[-281.8, 62.2], [-354.5, 115.8], [-420.2, 155.6], [-463.4, 167.7], [-520.5, 160.8], [-577.5, 145.2]],
    green: [-577.5, 145.2],
    tip: '연못 북쪽을 따라 남서쪽으로 내려간 뒤 서북쪽 그린으로 휘어지는 전략 홀. 코너 지점 거리 계산이 스코어를 좌우합니다.',
  },
  {
    number: 16,
    course: 'IN',
    par: 3,
    blueYds: 204,
    whiteYds: 168,
    tee: [-655.3, 134.9],
    ip: [-570.6, 238.6],
    waypoints: [[-655.3, 134.9], [-600.0, 200.6], [-570.6, 238.6], [-551.6, 269.7]],
    green: [-551.6, 269.7],
    tip: '남동쪽 그린 우측 앞에 작은 연못이 자리한 204야드 파3 홀. 물 쪽 미스를 피하고 그린 중앙~좌측으로 안전하게 공략하세요.',
  },
  {
    number: 17,
    course: 'IN',
    par: 4,
    blueYds: 377,
    whiteYds: 362,
    tee: [-491.1, 249.0],
    ip: [-236.9, 240.3],
    waypoints: [[-491.1, 249.0], [-378.7, 247.3], [-290.5, 255.9], [-236.9, 240.3], [-207.5, 200.6], [-181.6, 159.1]],
    green: [-181.6, 159.1],
    tip: '동쪽으로 뻗다가 좌측(북동쪽) 그린으로 강하게 꺾이는 도그렉 파4 홀. 코너 안쪽 연못을 피해 IP 지점까지 정확히 끊어가세요.',
  },
  {
    number: 18,
    course: 'IN',
    par: 5,
    blueYds: 533,
    whiteYds: 515,
    tee: [-110.7, 228.2],
    ip: [164.3, 209.2],
    waypoints: [[-110.7, 228.2], [-10.4, 228.2], [83.0, 224.8], [164.3, 209.2], [252.4, 191.9], [338.9, 185.0]],
    green: [338.9, 185.0],
    tip: '중앙 연못 남쪽을 지나 클럽하우스와 온천 리조트 정면으로 피니시하는 파5 홀. 투온 시도 시 그린 주변 가드 벙커를 주의하세요.',
  },
];

export const isAkamizu = new URLSearchParams(location.search).get('resort') === 'akamizu';
export const rounds = [
  {id:'all', label:'전체 27홀 · 가이린 휴장', courses:['기지마','나카다케','가이린']},
  {id:'kishimanakadake', label:'기지마 → 나카다케', courses:['기지마','나카다케']},
  {id:'kishimagairin', label:'기지마 → 가이린(휴장)', courses:['기지마','가이린']},
  {id:'gairinnakadake', label:'가이린(휴장) → 나카다케', courses:['가이린','나카다케']},
];
const roundId = new URLSearchParams(location.search).get('round');
export const round = rounds.find(r => r.id === roundId) ?? rounds[0];
export const HOLES = isAkamizu
  ? round.courses.flatMap(course => akamizuHoles.filter(h => h.course === course))
      .map((h,i) => ({...h,number:i+1}))
  : satsumaHoles;
