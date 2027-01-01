package com.amazon.device.iap.model;

public final class Receipt {
    private final String sku;
    private final boolean devuelto;

    public Receipt(String sku, boolean devuelto) {
        this.sku = sku;
        this.devuelto = devuelto;
    }

    public String getReceiptId() {
        return "recibo";
    }

    public String getSku() {
        return sku;
    }

    public boolean isCanceled() {
        return devuelto;
    }
}
