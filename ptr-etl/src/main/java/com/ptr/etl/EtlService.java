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
import java.util.regex.Matcher;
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
import java.sql.PreparedStatement;
import java.util.Arrays;
import java.util.Comparator;

@Service
public class EtlService {

    private static final Logger log = LoggerFactory.getLogger(EtlService.class);

    private static final String STATION_SHEET = "수집지점 주소 및 좌표";
    private static final Pattern STATION_CODE = Pattern.compile("[A-Z]-\\d+");
    private static final Pattern MONTH_FILE_NAME =
            Pattern.compile("^(\\d{2})월.*\\((\\d{4})\\)\\.xlsx$");
    private static final int[] RAW_HOURS = {6, 7, 8, 9, 16, 17, 18, 19};
    private static final int[] AM_HOURS = {6, 7, 8, 9};
    private static final int[] PM_HOURS = {16, 17, 18, 19};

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

    private static final String INSERT_TRAFFIC_HOURLY_FROM_RAW_SQL = """
            INSERT INTO traffic_hourly (detector_direction_id, obs_date, hour, volume)
            SELECT r.detector_direction_id, r.obs_date, r.hour, r.volume
              FROM traffic_raw_hourly r
             WHERE EXTRACT(ISODOW FROM r.obs_date) BETWEEN 1 AND 5
               AND NOT EXISTS (
                     SELECT 1 FROM holiday h
                      WHERE h.holiday_date = r.obs_date
               )
            ON CONFLICT (detector_direction_id, obs_date, hour)
            DO UPDATE SET volume = EXCLUDED.volume
            """;
    
    private static final String UPSERT_DETECTOR_DIRECTION_SQL = """
            INSERT INTO detector_direction (detector_id, dir, label)
            VALUES ((SELECT id FROM detector WHERE code = ?), ?, ?)
            ON CONFLICT (detector_id, dir)
            DO UPDATE SET label = EXCLUDED.label
            """;

    private static final String UPSERT_DEMAND_PROFILE_SQL = """
            INSERT INTO demand_profile (name, year, peak, stat)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (year, peak, stat)
            DO UPDATE SET name = EXCLUDED.name
            RETURNING id
            """;

    private static final String UPSERT_DEMAND_PROFILE_SLOTS_SQL = """
            INSERT INTO demand_profile_slot
                (profile_id, detector_direction_id, hour, vehs_per_hour, sample_n)
            SELECT ?, h.detector_direction_id, h.hour,
                   ROUND(percentile_cont(?) WITHIN GROUP (ORDER BY h.volume))::int,
                   COUNT(*)::int
              FROM traffic_hourly h
             WHERE h.volume IS NOT NULL
               AND h.hour = ANY(?)
             GROUP BY h.detector_direction_id, h.hour
            ON CONFLICT (profile_id, detector_direction_id, hour)
            DO UPDATE SET vehs_per_hour = EXCLUDED.vehs_per_hour,
                          sample_n = EXCLUDED.sample_n
            """;

    
    private final RoadRoleProperties roadRoleProperties;
    private final JdbcTemplate jdbcTemplate;

    public EtlService(RoadRoleProperties roadRoleProperties, JdbcTemplate jdbcTemplate) {
        this.roadRoleProperties = roadRoleProperties;
        this.jdbcTemplate = jdbcTemplate;
    }

    public void loadStations() throws IOException {
        File file = listTopisMonthFiles().get(0);
        try (Workbook workbook = WorkbookFactory.create(file, null, true)) {
            Sheet sheet = workbook.getSheet(STATION_SHEET);
            if (sheet == null) {
                throw new IllegalStateException("시트 없음: " + STATION_SHEET);
            }
            List<StationRow> stations = readStations(sheet);
            saveStations(stations);
            log.info("detector upsert: {} rows (from {})", stations.size(), file.getName());
        }
    }

    public void loadDirections() throws IOException {
        File file = listTopisMonthFiles().get(0);
        String dataSheet = dataSheetName(file);
        try (Workbook workbook = WorkbookFactory.create(file, null, true)) {
            Sheet sheet = workbook.getSheet(dataSheet);
            if (sheet == null) {
                throw new IllegalStateException("시트 없음: " + dataSheet);
            }
            List<DirectionRow> directions = readDirections(sheet);
            saveDirections(directions);
            log.info("detector_direction upsert: {} rows (from {})", directions.size(), file.getName());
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
        int total = 0;
        for (File file : listTopisMonthFiles()) {
            String dataSheet = dataSheetName(file);
            try (Workbook workbook = WorkbookFactory.create(file, null, true)) {
                Sheet sheet = workbook.getSheet(dataSheet);
                if (sheet == null) {
                    throw new IllegalStateException("시트 없음: " + dataSheet + " in " + file.getName());
                }
                List<RawHourlyRow> rows = readRawHourly(sheet, file.getName());
                saveRawHourly(rows);
                total += rows.size();
                log.info("traffic_raw_hourly upsert: {} rows from {}", rows.size(), file.getName());
            }
        }
        log.info("traffic_raw_hourly upsert total: {} rows", total);
    }

    public void filterWeekdayToHourly() {
        int affected = jdbcTemplate.update(INSERT_TRAFFIC_HOURLY_FROM_RAW_SQL);
        log.info("traffic_hourly from raw (weekday filter): {}rows affected", affected);
    }
    long upsertDemandProfile(int year, String peak, String stat){
        String name = year + "-" + peak + "-" + stat;
        Long id = jdbcTemplate.queryForObject(
                UPSERT_DEMAND_PROFILE_SQL,
                Long.class,
                name, year,peak, stat);
            return id;
    }

    void fillProfileSlots (long profileId, double percentile, int[] hours){
        jdbcTemplate.update(con -> {
            PreparedStatement ps = con.prepareStatement(UPSERT_DEMAND_PROFILE_SLOTS_SQL);
            ps.setLong(1,profileId);
            ps.setDouble(2, percentile);
            Integer[] boxed = Arrays.stream(hours).boxed().toArray(Integer[]::new);
            ps.setArray(3, con.createArrayOf("integer", boxed));
            return ps;
        });
    }

    public void buildDemandProfiles(int year){
        long amMedianId = upsertDemandProfile(year, "AM" , "MEDIAN");
        fillProfileSlots(amMedianId, 0.5 , AM_HOURS);

        long amP90Id = upsertDemandProfile(year, "AM" , "P90");
        fillProfileSlots(amP90Id, 0.9, AM_HOURS);

        long pmMedianId = upsertDemandProfile(year, "PM" , "MEDIAN");
        fillProfileSlots(pmMedianId, 0.5 , PM_HOURS);

        long pmP90Id = upsertDemandProfile(year, "PM" , "P90");
        fillProfileSlots(pmP90Id, 0.9, PM_HOURS);

        log.info("demand profiles built for year={}", year);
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

    private List<File> listTopisMonthFiles() {
        File dir = new File(roadRoleProperties.topisDir());
        if (!dir.isDirectory()) {
            throw new IllegalStateException("TOPIS 폴더 없음: " + dir.getAbsolutePath());
        }
        File[] files = dir.listFiles((d, name) -> name.endsWith(".xlsx") && name.contains("월"));
        if (files == null || files.length == 0) {
            throw new IllegalStateException("월별 xlsx 없음: " + dir.getAbsolutePath());
        }
        Arrays.sort(files, Comparator.comparing(File::getName));
        return Arrays.asList(files);
    }

    private static String dataSheetName(File file) {
        Matcher matcher = MONTH_FILE_NAME.matcher(file.getName());
        if (!matcher.matches()) {
            throw new IllegalStateException("월 파일명 형식 아님: " + file.getName());
        }
        String month = matcher.group(1);
        String year = matcher.group(2);
        return year + "년 " + month + "월";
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
