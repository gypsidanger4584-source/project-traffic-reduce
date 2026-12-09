package com.ptr.grid;

/** Cell entry permit. Redis or in-memory. */
public interface CellSlotGate {

    boolean tryEnter(String runKey, int cell, int capacity);

    void leave(String runKey, int cell);

    void clear(String runKey);
}
