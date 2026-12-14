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

도로 종류: motorway~residential, living_street. 보도 제외. 신호는 OSM에 잡힌 교차로만, 주기 `--tls.cycle.time 90` (내부 시뮬 기본과 같은 고정값). 서울시 현시 아님.

산출물 `gangnam-yangjae.osm`, `gangnam-yangjae.net.xml`은 gitignore.

## 2026-12-14 생성 결과

Overpass `overpass.openstreetmap.fr`. OSM 1,190,316 bytes. net.xml 18,461,919 bytes.

| 항목 | 값 |
|---|---|
| edge (내부 제외) | 5565 |
| internal edge | 21263 |
| junction | 6737 |
| tlLogic | 24 |
| 이름 히트 강남대로 / 언주로 / 반포대로 / 남부순환로 / 양재대로 | 561 / 49 / 425 / 430 / 82 |

`sumo -n gangnam-yangjae.net.xml --end 1` 로드 1407 ms, 1초에서 종료, 차량 0, exit 0. 수요·TraCI는 아직 없음. Python은 Windows Store 스텁이라 TraCI는 실 CPython 설치 후.
