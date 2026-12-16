# Satsuma Golf & Onsen Resort — 3D Course Guide

일본 가고시마현 **사츠마 골프 & 온천 리조트 (薩摩ゴルフ＆温泉リゾート)**의 18홀 전체를 **5m 항공 LiDAR 고도(`GSI DEM5A`) + `z=18`(0.5m/px) 초고해상도 항공사진 + Three.js 3D 시뮬레이터 셰이더**로 구현한 인터랙티브 3D 코스 가이드 웹 애플리케이션입니다.

## 주요 기능
- **5m 항공 LiDAR 지형 메시 + 물리적 벙커·연못 조각(Carving)**: 72개 벙커(-1.35m)와 7개 워터 해저드(-2.2m) 실제 지형 반영
- **4가지 지도 레이어 전환**: `⛳ 시뮬레이터 HD` (실사 0.5m 디테일 + 페어웨이 잔디 결/그린 에이프런/모래 셰이더) · `실사 4K` · `지형도` · `등고선`
- **18홀 실측 라우팅 & 야디지 가이드**: 티 기준 구간 컬러 라인(`150 · 300 · 450 yds`) 및 그린 잔여 거리(`200 · 150 · 100 · 50 yds`)
- **3D 드론 플라이오버 & 전체 18홀 자동 투어 (`▶ 전체 투어`)**
- **2D 평면 뷰 ↔ 3D 드론 뷰 전환** 및 **3D 거리·고도 차(체감 보정 거리) 측정기**
- **코리더 전용 경량 3D 나무 숲 (`InstancedMesh`, 993그루)** & 정적 그림자 캐싱 최적화

## 실행 방법
```bash
npm install
npm run dev
```
- 로컬 접속: `http://localhost:5173/`
- 같은 Wi-Fi 네트워크 기기 접속: 터미널에 출력되는 `Network` IP 주소 사용

## 데이터 파이프라인 재생성 (선택)
```bash
python scripts/fetch_osm.py
python scripts/fetch_hires_raw.py
python scripts/build_simulator_assets.py
```
