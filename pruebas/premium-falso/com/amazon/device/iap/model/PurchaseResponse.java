package com.amazon.device.iap.model;

public final class PurchaseResponse {
    public enum RequestStatus {
        SUCCESSFUL, FAILED, INVALID_SKU, ALREADY_PURCHASED, NOT_SUPPORTED, PENDING
    }

    private final RequestStatus estado;
    private final Receipt recibo;

    public PurchaseResponse(RequestStatus estado, Receipt recibo) {
        this.estado = estado;
        this.recibo = recibo;
    }

    public RequestStatus getRequestStatus() {
        return estado;
    }

    public Receipt getReceipt() {
        return recibo;
    }
}
