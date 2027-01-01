package com.android.billingclient.api;

import java.util.List;

public final class QueryProductDetailsResult {
    private final List<ProductDetails> lista;

    QueryProductDetailsResult(List<ProductDetails> lista) {
        this.lista = lista;
    }

    public List<ProductDetails> getProductDetailsList() {
        return lista;
    }
}
