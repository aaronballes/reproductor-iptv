package com.amazon.device.iap.model;

public final class Product {
    private final String precio;

    public Product(String precio) {
        this.precio = precio;
    }

    public String getPrice() {
        return precio;
    }
}
