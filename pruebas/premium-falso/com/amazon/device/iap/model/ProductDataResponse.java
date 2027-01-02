package com.amazon.device.iap.model;

import java.util.Map;

public class ProductDataResponse {
    public enum RequestStatus {
        SUCCESSFUL, FAILED, NOT_SUPPORTED
    }

    private final RequestStatus estado;
    private final Map<String, Product> productos;

    public ProductDataResponse(RequestStatus estado, Map<String, Product> productos) {
        this.estado = estado;
        this.productos = productos;
    }

    public RequestStatus getRequestStatus() {
        return estado;
    }

    public Map<String, Product> getProductData() {
        return productos;
    }
}
