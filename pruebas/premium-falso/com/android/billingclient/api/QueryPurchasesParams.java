package com.android.billingclient.api;

public final class QueryPurchasesParams {
    public static Builder newBuilder() {
        return new Builder();
    }

    public static final class Builder {
        private String tipo;

        public Builder setProductType(String t) {
            tipo = t;
            return this;
        }

        public QueryPurchasesParams build() {
            if (tipo == null) throw new IllegalArgumentException("Product type must be set");
            return new QueryPurchasesParams();
        }
    }
}
