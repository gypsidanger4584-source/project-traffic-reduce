package com.ptr.etl;

import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.List;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

public class HeaderProbe {

    public static void main(String[] args) throws Exception {
        File file = new File("C:\\Users\\ryudw\\OneDrive\\바탕 화면\\project etc\\25년도 교통량\\04월 서울시 교통량 조사자료(2025).xlsx");

        try (Workbook workbook = WorkbookFactory.create(file, null, true)) {
            Sheet sheet = workbook.getSheet("2025년 04월");
            Row header = sheet.getRow(0);


            Map<String, Integer> col = new HashMap<>();
            for(Cell c : sheet.getRow(0)) {
                col.put(c.getStringCellValue(), c.getColumnIndex());
            }

            for(int i = 1; i <= sheet.getLastRowNum(); i++){
                Row r = sheet.getRow(i);
                Cell v  = r.getCell(col.get("6시"));
                if(v == null || v.getCellType() == CellType.BLANK){
                    System.out.println("row " + i + "지점번호=" + r.getCell(col.get("지점번호")).getStringCellValue()+" type= " + (v == null ? "null" : v.getCellType()));
                    break;
                }
            }

            Row row = sheet.getRow(1);
            for(String name : List.of("일자","지점번호","6시")){
                Cell cell = row.getCell(col.get(name));
                System.out.println(name + " : " +(cell == null ? "null" : cell.getCellType()));
            }


            for (Cell cell : header) {
                System.out.println(cell.getColumnIndex() + " : " + cell.getStringCellValue());
            }
        }
    }
}
