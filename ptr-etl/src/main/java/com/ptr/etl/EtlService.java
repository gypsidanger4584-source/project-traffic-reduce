package com.ptr.etl;

import com.ptr.domain.Direction;
import com.ptr.domain.RoadRole;
import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.CellType;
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
    private static final int[] RAW_HOURS = { 6,7,8,9,16,17,18,19};

    private static final String UPSERT_DETECTOR_SQL = """
            INSERT INTO detector (code, road_role, name, lat, lon)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (code)
            DO UPDATE SET road_role = EXCLUDED.road_role,
                          name = EXCLUDED.name,
                          lat = EXCLUDED.lat,
                          lon = EXCLUDED.lon
            """;

    private static final String UPSERT_TRAFFIC_RAW_HOURLY_SQL = """
            INSERT INTO traffic_raw_hourly
                (detector_direction_id, obs_date, hour, volume, day_of_week, source_file)
            VALUES (
                (SELECT dd.id
                    FROM detector_direction dd
                    JOIN detector d ON d.id = dd.detector_id
                    WHERE d.code = ? AND dd.dir = ?),
                    ?, ?, ?, ?, ?)
            ON CONFLICT (detector_direction_id, obs_date, hour)
            DO UPDATE SET volume = EXCLUDED.volume,
                        day_of_week = EXCLUDED.day_of_week,
                        source_file = EXCLUDED.source_file
            """;
    
    private static final String UPSERT_DETECTOR_DIRECTION_SQL = """
            INSERT INTO detector_direction (detector_id, dir, label)
            VALUES ((SELECT id FROM detector WHERE code = ?), ?, ?)
            ON CONFLICT (detector_id, dir)
            DO UPDATE SET label = EXCLUDED.label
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

    public void loadDirections() throws IOException {
        try(Workbook workbook = WorkbookFactory.create(new File(SOURCE_FILE), null, true)) {
            Sheet sheet = workbook.getSheet(DATA_SHEET);
            if(sheet == null){
                throw new IllegalStateException("시트 없음:" + DATA_SHEET);
            }
            List<DirectionRow> directions = readDirections(sheet);
            saveDirections(directions);
            log.info("detector_direction upsert: {} rows", directions.size());
        }
    }

    List<RawHourlyRow> readRawHourly(Sheet sheet, String sourceFile) {
        Map<String,Integer> header  = headerIndex(sheet.getRow(0));
        int dateCol = column(header, "일자");
        int codeCol = column(header, "지점번호");
        int dirCol = column(header, "방향");
        Integer dowCol = header.containsKey("요일") ? header.get("요일") : header.get("요일(2)");

        List<RawHourlyRow> rows = new ArrayList<>();
        for(Row row : sheet){
            Cell codeCell = row.getCell(codeCol);
            if (codeCell == null) continue;
            String code = codeCell.getStringCellValue().trim();
            if(!STATION_CODE.matcher(code).matches()) continue;

            LocalDate obsDate = parseObsDate(row.getCell(dateCol));
            Direction dir = toDirection(row.getCell(dirCol).getStringCellValue().trim());
            String dow = dowCol ==  null ||  row.getCell(dowCol) == null
                    ? null : row.getCell(dowCol).getStringCellValue().trim();
            
            for(int hour : RAW_HOURS) {
                Integer volume = readVolume(row.getCell(column(header, hour + "시")));
                rows.add(new RawHourlyRow(code, dir, obsDate, hour,volume, dow,sourceFile));
            }
        }
        return rows;
    }


    public void loadDetectorMaster() throws IOException {
        loadStations();
        loadDirections();
    }

    public void loadRawHourly() throws IOException {
        File file = new File(SOURCE_FILE);
        try(Workbook workbook = WorkbookFactory.create(file, null, true)) {
            Sheet sheet = workbook.getSheet(DATA_SHEET);
            if(sheet == null){
                throw new IllegalStateException("시트 없음 : " +DATA_SHEET);
            }
            List<RawHourlyRow> rows = readRawHourly(sheet,file.getName());
            saveRawHourly(rows);
            log.info("traffic_raw_hourly upsert: {} rows", rows.size());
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

    void saveDirections(List<DirectionRow> directions) {
        jdbcTemplate.batchUpdate(UPSERT_DETECTOR_DIRECTION_SQL, directions, directions.size(),(ps,d) ->{
            ps.setString(1, d.stationCode());
            ps.setString(2, d.direction().name());
            ps.setString(3, d.label());
        });
    }

    void saveRawHourly(List<RawHourlyRow> rows){
        jdbcTemplate.batchUpdate(UPSERT_TRAFFIC_RAW_HOURLY_SQL, rows, rows.size(), (ps,r)->{
            ps.setString(1, r.stationCode());
            ps.setString(2, r.direction().name());
            ps.setObject(3, r.obsDate());
            ps.setInt(4, r.hour());
            ps.setObject(5, r.volume());
            ps.setString(6, r.dayOfWeek());
            ps.setString(7, r.sourceFile());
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

    private LocalDate parseObsDate(Cell cell){
        if(cell.getCellType() == CellType.NUMERIC){ 
            if (DateUtil.isCellDateFormatted(cell)){
                return cell.getLocalDateTimeCellValue().toLocalDate();
            }
            return LocalDate.parse(String.valueOf((long) cell.getNumericCellValue()),
                DateTimeFormatter.BASIC_ISO_DATE);
        }
        return LocalDate.parse(cell.getStringCellValue().trim(),DateTimeFormatter.BASIC_ISO_DATE);
    }

    private Integer readVolume(Cell cell) {
        if(cell == null || cell.getCellType() == CellType.BLANK){
            return null;
        }
        if(cell.getCellType() == CellType.STRING){
            String raw = cell.getStringCellValue().trim();
            if(raw.isEmpty() || "-".equals(raw)){
                return null;
            }
            return Integer.parseInt(raw);
        }
        if(cell.getCellType() == CellType.NUMERIC){
            return (int) cell.getNumericCellValue();
        }
        return null;
    }
}
