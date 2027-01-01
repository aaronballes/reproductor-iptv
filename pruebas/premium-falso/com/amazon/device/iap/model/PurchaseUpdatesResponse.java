package com.amazon.device.iap.model;

import java.util.List;

public final class PurchaseUpdatesResponse {
    public enum RequestStatus {
        SUCCESSFUL, FAILED, NOT_SUPPORTED
    }

    private final RequestId id;
    private final RequestStatus estado;
    private final List<Receipt> recibos;
    private final boolean mas;

    public PurchaseUpdatesResponse(RequestId id, RequestStatus estado, List<Receipt> recibos, boolean mas) {
        this.id = id;
        this.estado = estado;
        this.recibos = recibos;
        this.mas = mas;
    }

    public RequestId getRequestId() {
        return id;
    }

    public RequestStatus getRequestStatus() {
        return estado;
    }

    /** Como la de verdad: null si no ha ido bien. */
    public List<Receipt> getReceipts() {
        return recibos;
    }

    public boolean hasMore() {
        return mas;
    }
}
