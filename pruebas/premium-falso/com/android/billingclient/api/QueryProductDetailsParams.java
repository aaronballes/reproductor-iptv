package com.android.billingclient.api;

import java.util.List;

public final class QueryProductDetailsParams {
    String producto;

    public static Builder newBuilder() {
        return new Builder();
    }

    public static final class Builder {
        private String producto;

        public Builder setProductList(List<Product> l) {
            producto = l.get(0).id;
            return this;
        }

        public QueryProductDetailsParams build() {
            QueryProductDetailsParams p = new QueryProductDetailsParams();
            p.producto = producto;
            return p;
        }
    }

    public static final class Product {
        private String id;

        public static Builder newBuilder() {
            return new Builder();
        }

        public static final class Builder {
            private final Product p = new Product();
            private String tipo;

            public Builder setProductId(String id) {
                p.id = id;
                return this;
            }

            public Builder setProductType(String t) {
                tipo = t;
                return this;
            }

            public Product build() {
                if (p.id == null || tipo == null) throw new IllegalArgumentException("Product id and type must be provided.");
                return p;
            }
        }
    }
}
