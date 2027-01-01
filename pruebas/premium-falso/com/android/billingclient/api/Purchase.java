package com.android.billingclient.api;

import java.util.Collections;
import java.util.List;

public class Purchase {
    public static final class PurchaseState {
        public static final int UNSPECIFIED_STATE = 0;
        public static final int PURCHASED = 1;
        public static final int PENDING = 2;
    }

    public static class Product {
        private final String id;

        Product(String id) {
            this.id = id;
        }

        public String getProductId() {
            return id;
        }
    }

    public String producto;
    public int estado;
    public boolean confirmada;

    public Purchase(String producto, int estado) {
        this.producto = producto;
        this.estado = estado;
    }

    public List<Product> getProductsList() {
        return Collections.singletonList(new Product(producto));
    }

    public int getPurchaseState() {
        return estado;
    }

    public boolean isAcknowledged() {
        return confirmada;
    }

    public String getPurchaseToken() {
        return "token";
    }
}
