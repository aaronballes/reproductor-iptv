package com.amazon.device.iap.model;

import java.util.UUID;

public final class RequestId {
    private final String id = UUID.randomUUID().toString();

    @Override
    public boolean equals(Object o) {
        return o instanceof RequestId && ((RequestId) o).id.equals(id);
    }

    @Override
    public int hashCode() {
        return id.hashCode();
    }
}
