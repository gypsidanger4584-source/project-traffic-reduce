package com.ptr.etl;

import com.ptr.domain.Direction;
import com.ptr.domain.RoadRole;
import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class EtlService {

    private static final Logger log = LoggerFactory.getLogger(EtlService.class);

    private static final String SOURCE_FILE =
            "C:\\Users\\ryudw\\OneDrive\\바탕 화면\\project etc\\25년도 교통량\\04월 서울시 교통량 조사자료(2025).xlsx";
    private static final String STATION_SHEET = "수집지점 주소 및 좌표";
    private static final String DATA_SHEET = "2025년 04월";
    private static final Pattern STATION_CODE = Pattern.compile("[A-Z]-\\d+");

    private static final String UPSERT_DETECTOR_SQL = """
            INSERT INTO detector (code, road_role, name, lat, lon)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (code)
            DO UPDATE SET road_role = EXCLUDED.road_role,
                          name = EXCLUDED.name,
                          lat = EXCLUDED.lat,
                          lon = EXCLUDED.lon
            """;

    private final RoadRoleProperties roadRoleProperties;
    private final JdbcTemplate jdbcTemplate;

    public EtlService(RoadRoleProperties roadRoleProperties, JdbcTemplate jdbcTemplate) {
        this.roadRoleProperties = roadRoleProperties;
        this.jdbcTemplate = jdbcTemplate;
    }

    public void loadStations() throws IOException {
        try (Workbook workbook = WorkbookFactory.create(new File(SOURCE_FILE), null, true)) {
            Sheet sheet = workbook.getSheet(STATION_SHEET);
            if (sheet == null) {
                throw new IllegalStateException("시트 없음: " + STATION_SHEET);
            }
            List<StationRow> stations = readStations(sheet);
            saveStations(stations);
            log.info("detector upsert: {} rows", stations.size());
        }
    }

    List<StationRow> readStations(Sheet sheet) {
        Map<String, Integer> header = headerIndex(sheet.getRow(0));
        int codeCol = column(header, "지점번호");
        int nameCol = column(header, "지점명칭");
        int latCol = column(header, "위도");
        int lonCol = column(header, "경도");

        Map<String, RoadRole> roles = roadRoleProperties.roadRoles();
        List<StationRow> stations = new ArrayList<>();
        for (Row row : sheet) {
            Cell codeCell = row.getCell(codeCol);
            if (codeCell == null) continue;
            String code = codeCell.getStringCellValue().trim();
            if (!STATION_CODE.matcher(code).matches()) continue;

            String name = row.getCell(nameCol).getStringCellValue();
            double lat = row.getCell(latCol).getNumericCellValue();
            double lon = row.getCell(lonCol).getNumericCellValue();
            RoadRole role = roles.getOrDefault(code, RoadRole.OTHER);
            stations.add(new StationRow(code, name, lat, lon, role));
        }
        return stations;
    }

    List<DirectionRow> readDirections(Sheet sheet) {
        Map<String,Integer> header = headerIndex(sheet.getRow(0));
        int codeCol = column(header, "지점번호");
        int dirCol = column(header, "방향");
        int labelCol = column(header, "구분");

        Map<String,DirectionRow> unique = new LinkedHashMap<>();
        for(Row row : sheet) {
            Cell codeCell = row.getCell(codeCol);
            if(codeCell == null) continue;
            String code = codeCell.getStringCellValue().trim();
            if(!STATION_CODE.matcher(code).matches()) continue;

            Direction dir = toDirection(row.getCell(dirCol).getStringCellValue().trim());
            String label = row.getCell(labelCol).getStringCellValue().trim();
            unique.putIfAbsent(code + "|" + dir, new DirectionRow(code, dir, label));
        }
        return new ArrayList<>(unique.values());
    }

    void saveStations(List<StationRow> stations) {
        jdbcTemplate.batchUpdate(UPSERT_DETECTOR_SQL, stations, stations.size(), (ps, s) -> {
            ps.setString(1, s.code());
            ps.setString(2, s.role().name());
            ps.setString(3, s.name());
            ps.setDouble(4, s.lat());
            ps.setDouble(5, s.lon());
        });
    }

    private Map<String, Integer> headerIndex(Row header) {
        Map<String, Integer> index = new HashMap<>();
        for (Cell cell : header) {
            index.put(cell.getStringCellValue().trim(), cell.getColumnIndex());
        }
        return index;
    }

    private static int column(Map<String, Integer> header, String name) {
        Integer index = header.get(name);
        if (index == null) {
            throw new IllegalStateException("헤더 없음: " + name);
        }
        return index;
    }

    private Direction toDirection(String raw) {
        return switch (raw) {
            case "유입" -> Direction.IN;
            case "유출" -> Direction.OUT;
            default -> throw new IllegalArgumentException("알 수 없는 방향: " + raw);
        };
    }
}
