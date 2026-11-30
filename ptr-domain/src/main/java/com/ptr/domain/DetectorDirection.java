package com.ptr.domain;
import jakarta.persistence.*;

@Entity
@Table(name = "detector_direction")
public class DetectorDirection {
    @Id 
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)//다대일 관계 선언,기본값 eager 끔, sql의 not null과 맞춰줌.
    @JoinColumn(name = "detector_id", nullable = false)//이 객체 연결이 DB의 detector_id컬럼
    private Detector detector;//객체 연결

    @Column(nullable = false, length = 8)
    @Enumerated(EnumType.STRING)
    private Direction dir;

    @Column(nullable = false, length = 255)
    private String label;

    protected DetectorDirection() {}

}
