# 강남~양재 SUMO 네트워크 (근사)

설계 박스(스펙 2.1)를 OSM으로 자른 것. 실측 신호 현시·버스전용차로 보정 없음. 비교는 BASELINE vs COOP 상대값만.

재생성 (PATH 불필요, 설치 기본 경로):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File sumo\build-net.ps1
```

`netconvert`는 `C:\Program Files\SUMO\bin`. 다른 경로면 스크립트의 `$sumoHome`을 고친다.

## 박스

| | 값 | 근거 |
|---|---|---|
| south | 37.458 | 양재IC 버스정류장 37.4637보다 남쪽 |
| north | 37.502 | 강남역 37.4979보다 북쪽 |
| west | 126.998 | 반포대로 서쪽 여유 |
| east | 127.045 | 언주로 동쪽 여유 |

위도차 0.044° ≈ 4.9 km, 경도차 0.047° ≈ 4.1 km (위도 37.48° 기준 환산). 도로 연장 실측 아님.

도로 종류: motorway~residential, living_street. 보도 제외. 신호 위치는 OSM `traffic_signals` 태그다. 가까운 노드는 교차로 하나(`tls.join`)로 묶는다. `tls.discard-simple`은 꺼 두어 태그된 신호를 남긴다. 주기는 `--tls.cycle.time 90` 고정. 서울시 현시 아님.

2026-12-15: OSM 태그만으로는 신호 교차로 88개였다. `add-signals.py`가 간선(trunk/primary/secondary)이 만나는 3갈래 이상, 또는 tertiary 이상 도로가 둘 이상 만나는 교차로에 신호를 더 만들었다. 지금 `type=traffic_light` 교차로 390개, `tlLogic` 371개. 주택가끼리만 만나는 골목은 신호가 없다. 주기는 90초 고정이다. 서울시 현시표는 데이터에 없다.

산출물 `gangnam-yangjae.osm`, `gangnam-yangjae.net.xml`은 gitignore.

## 2026-12-14 생성 결과

Overpass `overpass.openstreetmap.fr`. OSM 1,190,316 bytes. net.xml 18,461,919 bytes.

| 항목 | 값 |
|---|---|
| edge (내부 제외) | 5565 |
| internal edge | 21263 |
| junction | 6737 |
| tlLogic | 371 |
| 이름 히트 강남대로 / 언주로 / 반포대로 / 남부순환로 / 양재대로 | 561 / 49 / 425 / 430 / 82 |

`sumo -n gangnam-yangjae.net.xml --end 1` 로드 1407 ms, 1초에서 종료, 차량 0, exit 0.

## 2026-12-15 주행 스모크

`smoke-run.ps1`. 강남대로 `highway.primary` 중 서로 도달 가능한 끝점. 출발 `521770116#0`, 도착 `472042759#0`. 승용 10대, 5초 간격 출발, 최대속도 13.89 m/s, 텔레포트 끔, 시뮬 900초.

| 항목 | 값 |
|---|---|
| 삽입 / 도착 / 잔류 | 10 / 10 / 0 |
| 평균 경로 길이 | 4587.14 m |
| 평균 속도 | 9.01 m/s |
| 평균 통행시간 | 510.50 s |
| 평균 대기 | 129.90 s |
| 평균 timeLoss | 176.66 s |
| 벽시계 | 0.96 s (real time factor 933.61) |

`vaporized` 비어 있음. 수요 프로파일 배차도 아니고 TraCI도 아니다. 도로가 이어지는지만 본 것.

신호를 69개로 늘린 넷에서 같은 10대를 다시 돌렸다. 경로 4587.15 m, 평균 속도 6.95 m/s, 통행시간 660.90 s, 대기 249.20 s, 10대 모두 도착, 벽시계 0.67 s. 신호 24개 넷의 510.50 s보다 길다. 수요 런이 아니다.

## 2026-12-15 7시 수요 1시간

프로파일 1 `2025-AM-MEDIAN`, hour 7, 방향 IN. `demand-hour7.py`. 출발 0–3600초, 시뮬은 4500초에서 종료. 텔레포트 끔. 협조 제어 없음.

| 지점 | 대/시 | 스냅 | 방향 |
|---|---|---|---|
| D-35 강남대로 | 1508 | 9 m | 북 (뱅뱅→강남역) |
| D-38 언주로 | 1880 | 266 m | 북 (매봉→세브란스). 검지기가 박스 동쪽 밖 |
| D-37 반포대로 | 2349 | 0 m | 북 (서초역→성모병원) |
| B-17 반포대로 | 2677 | 0 m | 북 (예술의전당→서초3동). 도착 엣지는 D-37과 같음 |
| D-34 남부순환로 | 3153 | 6 m | 동 (사당→예술의전당) |

입력 합 11567대/시. SUMO가 로드한 수는 11568.

| 항목 | 값 |
|---|---|
| 삽입 / 도착 / 잔류 / 미삽입 | 8892 / 8069 / 823 / 2676 |
| 도착 차 평균 경로 | 2506.59 m |
| 도착 차 평균 속도 | 13.13 m/s |
| 도착 차 평균 통행시간 | 345.77 s |
| 도착 차 평균 대기 | 151.21 s |
| 도착 차 평균 출발지연 | 473.86 s |
| 긴급제동 | 1 |
| 벽시계 | 1276.87 s (real time factor 3.52) |

미삽입 2676은 도로에 못 들어가고 끝난 차다. 통행시간 개선 주장이 아니다.

창으로 보려면 (출발점 근처로 줌, 스텝당 150 ms):

```powershell
& "C:\Program Files\SUMO\bin\sumo-gui.exe" -n sumo\gangnam-yangjae.net.xml -r sumo\smoke.rou.xml -g sumo\gangnam-view.xml --start --delay 150 --window-size 1280,800
```
