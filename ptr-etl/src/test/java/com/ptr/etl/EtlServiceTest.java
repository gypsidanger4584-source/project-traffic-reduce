package com.ptr.etl;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.File;
import java.util.List;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.junit.jupiter.api.Test;

class EtlServiceTest {

    @Test
    void readDirections_returns278UniqueRows() throws Exception {
        EtlService service = new EtlService(null, null);
        File file = new File("C:\\Users\\ryudw\\OneDrive\\바탕 화면\\project etc\\25년도 교통량\\04월 서울시 교통량 조사자료(2025).xlsx");
        try (Workbook wb = WorkbookFactory.create(file, null, true)) {
            List<DirectionRow> rows = service.readDirections(wb.getSheet("2025년 04월"));
            assertThat(rows).hasSize(278);
        }
    }
}