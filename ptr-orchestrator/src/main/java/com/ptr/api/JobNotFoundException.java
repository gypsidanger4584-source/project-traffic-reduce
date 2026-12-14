package com.ptr.api;

public class JobNotFoundException extends RuntimeException {

    public JobNotFoundException(long id) {
        super("scenario job " + id + " not found");
    }
}
