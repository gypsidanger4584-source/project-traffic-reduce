package com.ptr.domain;
import jakarta.persistence.*;

@Entity
@Table(name = "detector")
public class Detector {
    @Id 
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String code;

    @Column(nullable = false, length = 16)
    @Enumerated(EnumType.STRING)
    private RoadRole roadRole;

    @Column(nullable = false, length = 100)
    private String name;
    
    private double lat;
    private double lon;

    protected Detector() {}

}
