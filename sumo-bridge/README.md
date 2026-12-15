# sumo-bridge

PTR orchestrator와 SUMO 사이의 TraCI 어댑터.

v1에서 Java가 판단한다. 이 패키지는 위치·속도 조회와 감속·차선 명령만 적용한다.

엔트리 `bridge.py`.

- 인자 없음: 스모크. 첫 차를 읽고 3초 동안 2.0 m/s로 `slowDown`.
- `--serve`: stdin JSON 한 줄에 stdout JSON 한 줄. Java `SumoBridgeClient`가 이 모드를 쓴다.

| op | 요청 | 응답 |
|---|---|---|
| step | `{"op":"step"}` | `time`, `vehicles[]` (`id`,`speed`,`x`,`y`,`edge`) |
| slow | `{"op":"slow","id","speed","duration"}` | `ok` |
| close | `{"op":"close"}` | `ok` 후 종료 |

교통 개선 측정이 아니다.

TraCI 클라이언트는 `SUMO_HOME/tools`에 들어 있는 것을 쓴다. pip 패키지 없음.

```powershell
& "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" sumo-bridge\bridge.py
```

`SUMO_HOME` 기본값 `C:\Program Files\SUMO`. 라우트는 `sumo\smoke-run.ps1`이 만든 `smoke.rou.xml`.

CPython 3.12.10은 사용자 설치 (`%LOCALAPPDATA%\Programs\Python\Python312`). `python` 명령은 여전히 Windows Store 스텁일 수 있다. 위 전체 경로를 쓴다.

## 2026-12-15 측정

차 `s0`. `slowDown(2.0 m/s, 3초)` 직후 5스텝.

| 항목 | 값 |
|---|---|
| speed_before | 13.89 m/s |
| speed_after | 3.71 m/s |

같은 순서를 Java `SumoBridgeClientTest`로 다시 돌림. 차 `s0`, before 13.89 m/s, after 3.712450953992083 m/s. 테스트 통과. 명령이 속도에 닿은 것만 확인. 통행시간 비교 아님. Java 시뮬 루프에는 아직 안 붙였다.
