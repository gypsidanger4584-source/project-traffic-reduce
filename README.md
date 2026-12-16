# PTR — Project Traffic Reduce

강남~양재 구간 V2V 협조 주행 시뮬레이션 백엔드.  
Java(Spring)가 그리드 통제·차량 인스턴스·메시징·ETL을 담당하고, SUMO는 Python TraCI 브리지로만 연동한다.

## 스택

- Java 17 / Spring Boot 3.3 / Spring Batch / JPA
- PostgreSQL 16, Redis 7 (Docker Compose)
- Python SUMO TraCI bridge (`sumo-bridge/`)
- Gradle multi-module (`com.ptr`)

## 모듈

| 모듈 | 역할 |
|------|------|
| `ptr-domain` | ERD / JPA |
| `ptr-etl` | TOPIS 엑셀 → 수요 프로파일 |
| `ptr-grid` | 셀 슬롯·진입 허가 |
| `ptr-vehicle` | 차량 인스턴스·의도 메시지 |
| `ptr-metrics` | 런 지표 |
| `ptr-orchestrator` | 시뮬 오케스트레이션 API (부트 앱) |
| `sumo-bridge/` | TraCI 어댑터 (Python) |

## 범위 (v1)

- 지점: D-35, D-38, D-34, D-37, B-17 / 싱크만 B-11·B-16
- 수요: 2025 월–금(공휴일 제외). 성적 창은 출근 7–9시, 퇴근 17–19시. 6시·16시는 워밍업
- 설계: `docs/superpowers/specs/2026-11-24-ptr-design.md`

## 로컬 실행

```bash
# 인프라
docker compose up -d

# 빌드
./gradlew build

# 시뮬 (Docker Postgres/Redis). PowerShell은 큰따옴표 사용
./gradlew :ptr-orchestrator:bootRun --args="--ptr.sim.run-on-startup=true --ptr.sim.ticks=20"

# H2 스모크만 (Flyway V1의 hour 컬럼이 H2에서 깨질 수 있음 — 시뮬 검증용 아님)
./gradlew :ptr-orchestrator:bootRun --args="--spring.profiles.active=local"
```

원본 TOPIS xlsx는 레포 밖 OneDrive 경로를 쓰고, 대용량 엑셀은 커밋하지 않는다.

## P2 측정 (단일 프로세스, BASELINE, ticks=20)

| run | wallMs | ticks/sec | 비고 |
|-----|--------|-----------|------|
| 13 | 47 | 425.5 | 게이트+메트릭 이전 측정 |
| 15 | 81 | 246.9 | Finalizer 도입 후 |
| 18 | 90 | 222.2 | complete()를 try 안으로 이동 후 |

수치는 로컬 PC·짧은 틱 수 기준. 재현용 참고만. 목표 TPS는 TBD.

## P3 워커 (Redis 게이트, BASELINE, ticks=20)

차량 목록을 인덱스로 나눠 워커가 동시에 `tryEnter`. 셀 상한은 Redis Lua가 지킴.

| run | workers | wallMs | ticks/sec |
|-----|---------|--------|-----------|
| 20 | 1 | 813 | 24.6 |
| 21 | 2 | 836 | 23.9 |

같은 20틱인데 P2 인메모리(run 18, 90ms)보다 느리다. 셀 이동마다 Redis 왕복. 이 차량 수에서는 워커 2가 이득 없음. 속도 향상으로 쓰지 말 것.

## COOP 의도 (Redis Stream)

키 `ptr:sim:{runId}:intent`. 셀 진입이 거절될 때만 `XADD` (vehicleId, toCell). BASELINE은 스트림에 안 쓴다. 목적지는 두 모드가 같다. 칸 길이는 300m다. 짝수 id는 500m, 홀수 id는 300m까지 간다. 아래 표의 런은 칸이 100m일 때다. 의도 메시지는 경로를 바꾸지 않는다. 종료 시 스트림 삭제.

| run | mode | denied | waits | intents | wallMs |
|-----|------|--------|-------|---------|--------|
| 22 | BASELINE | 20 | 2 | 0 | 801 |
| 23 | COOP | 20 | 1 | 1 | 802 |

아래 표는 목적지를 줄이던 옛 규칙이다. 그 규칙은 도착을 떨어뜨려서 코드에서 뺐다. 지금 의도 스트림은 경로를 바꾸지 않는다.

ticks=80, workers=2, Redis 게이트. 어느 셀이든 의도 20건이면 전부 300m로 줄이던 때.

| run | mode | denied | waits | intents | wallMs | ticks/sec |
|-----|------|--------|-------|---------|--------|-----------|
| 24 | BASELINE | 82 | 41 | 0 | 1951 | 41.0 |
| 25 | COOP | 82 | 157 | 157 | 2456 | 32.6 |

COOP가 waits가 더 많다. 입구 의도가 20을 넘으면 신규 차량이 전부 300m로 가서 앞 셀에 몰린다. 교통이 줄었다고 쓰면 안 된다. COOP wallMs가 더 긴 이유는 스폰마다 스트림 `XRANGE`다.

먼 셀만 보게 고친 뒤, 신호 90초·배율 1·80틱 (job 5).

| run | mode | denied | waits | intents | signal_waits |
|-----|------|--------|-------|---------|--------------|
| 34 | BASELINE | 146 | 597 | 0 | 1029 |
| 35 | COOP | 145 | 1097 | 1097 | 1172 |

denied는 같다. COOP waits와 signal_waits는 여전히 더 많다. 그때 COOP는 목적지를 500m로 고정했고 BASELINE은 300m와 500m를 섞었다. 도착 수를 넣은 뒤 그 차이를 분리했다.

| job | 규칙 | BASELINE arrived | COOP arrived | COOP waits |
|-----|------|------------------|--------------|------------|
| 6 | 먼 셀이면 300m로 단축 | 36 | 18 | 1097 |
| 7 | COOP는 전부 500m | 36 | 18 | 1096 |
| 8 | 두 모드 같은 목적지 | 35 | 36 | 597 |

job 8은 신호 90초, 배율 1, 80틱. BASELINE waits 615, signal_waits 1041. COOP waits 597, signal_waits 1046, intents 597. 도착은 35와 36이다. 의도 스트림은 교통을 줄이지 않았다. 단축 규칙은 도착을 18로 떨어뜨렸고, 지금은 꺼 두었다.

## 시나리오 잡 API

앱이 떠 있는 동안 `POST /api/scenario-jobs`가 BASELINE과 COOP를 한 스레드에서 순서대로 돌린다. 바로 `202`와 `QUEUED`를 돌려주고, `GET /api/scenario-jobs/{id}`로 `DONE`과 `run_metric`을 본다.

```bash
curl -X POST http://localhost:8080/api/scenario-jobs -H "Content-Type: application/json" -d "{\"profileId\":1,\"ticks\":20}"
```

`ticks`는 10–3600. 비우면 20. `demandScale`(기본 1)은 시간당 수요를 나눈 스폰 수에 곱한다. 7시 코어 지점 합 11567대/시 → 틱당 3대, 배율 2면 6대.

`signalCycleSec`(기본 90)는 200m·400m 정지선이다. 틱 1초. 주기의 앞 절반은 초록, 뒤 절반은 빨강. 빨강에서 선을 넘지 못하면 `signal_waits`만 오른다. 셀 용량 `waits`와는 따로다. 교차로 현시가 아니라 고정 주기 정지선이다.

신호 검증: job 3 주기 20초 → `signal_waits` 3. job 4 주기 90초, 20틱은 초록 구간이라 `signal_waits` 0.

검증: job 1 배율 1 → baseline run 26 denied 20. job 2 배율 2 → baseline run 28 denied 80. 틱당 스폰 3대가 6대가 되고, 넘치는 3대가 20틱 동안 거절된 것(60)이 더해졌다. 없는 id는 404, ticks=3은 400.

## Redis

- key prefix: `ptr:sim:{runId}:cell:{n}` (셀 점유 카운터, 락 아님. 용량까지 여러 대)
- `ptr.grid.gate=redis` (기본, `application.yml`). H2 `local` 프로필은 `memory`
- 진입은 Lua로 원자적 증가. 키 TTL 3600초(프로세스 죽으면 청소). 정상 종료는 `clear`
- run 19: Redis 게이트로 5틱 `COMPLETED`. 종료 후 `ptr:sim:19:*` 키 없음 (검증됨)

## Redis key prefix

`ptr:sim:{runId}:…`

## P4 SUMO (근사 네트워크)

시뮬 도로망은 OSM 박스다. 남 37.458, 북 37.537, 서 126.982, 동 127.072. 북쪽은 올림픽대로(88), 서쪽은 신반포로, 동쪽은 봉은사로·학동로까지다. 지도에 깔린 도로는 그와 다르다. 2026-12-16에 한강 이남 서울 11개 구 폴리곤으로 다시 뽑았고, 도로 42668개, 교차로 27452개다. 그 파일은 `seoul-south.net.xml`이다. 신호·수요가 붙은 `gangnam-yangjae.net.xml`은 그대로다. 신호 위치는 서울 T-GIS를 박스 안에 붙인 것이고, 맞은 교차로의 초록 길이는 2026-12-14 C-ITS 17시다. 안 맞은 교차로는 SUMO 90초다. 재현은 `sumo/build-net.ps1`, 수치는 `sumo/README.md`.

2026-12-15에 프로파일 1(`2025-AM-MEDIAN`) 7시 IN만 1시간 돌렸다. 그 넷은 신호 교차로 88개짜리였다. 로드 11568, 삽입 8892, 도착 8069, 잔류 823, 미삽입 2676. 도착 차 평균 통행시간 345.77초. 벽시계 1276.87초. 그 뒤 신호 위치를 T-GIS로 다시 깔고 17시 현시를 넣었다. 7시 수요는 그 넷으로 다시 돌리지 않았다.

같은 날 당시 넷(북 37.502, 서 126.998, 동 127.045)으로 중앙값 7·8·9·17·18·19시 IN을 각각 1시간 돌렸다. 그 다음 박스를 넓혔고, 이 시간들은 다시 돌리지 않았다. 6시·16시 워밍업은 빠졌다. 17시는 먼저 돌렸고, 나머지는 `run-median-hours.py`다. 협조 제어는 없다. 표는 `sumo/README.md`. 신호 88개 넷의 7시와 지금 넷의 7시는 다른 런이다. TraCI는 감속 한 번(`s0` 13.89→3.71 m/s)만 확인했다. Java 루프에는 아직 안 붙었다.
