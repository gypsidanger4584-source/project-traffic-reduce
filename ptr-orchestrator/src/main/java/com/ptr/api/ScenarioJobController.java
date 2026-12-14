package com.ptr.api;

import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/scenario-jobs")
public class ScenarioJobController {

    private final ScenarioJobService jobs;

    public ScenarioJobController(ScenarioJobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping
    public ResponseEntity<ScenarioJobResponse> create(@RequestBody(required = false) ScenarioJobRequest request) {
        ScenarioJobRequest body = request == null ? new ScenarioJobRequest(null, null, null, null) : request;
        long id = jobs.enqueue(body.profileId(), body.ticks(), body.demandScale(), body.signalCycleSec());
        return ResponseEntity.accepted().body(jobs.get(id));
    }

    @GetMapping("/{id}")
    public ScenarioJobResponse get(@PathVariable long id) {
        return jobs.get(id);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(JobNotFoundException.class)
    public ResponseEntity<Map<String, String>> missing(JobNotFoundException e) {
        return ResponseEntity.status(404).body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<Map<String, String>> conflict(DataIntegrityViolationException e) {
        return ResponseEntity.badRequest().body(Map.of("error", "profile or constraint rejected"));
    }

    public record ScenarioJobRequest(
            Long profileId,
            Integer ticks,
            Double demandScale,
            Integer signalCycleSec) {
    }
}
