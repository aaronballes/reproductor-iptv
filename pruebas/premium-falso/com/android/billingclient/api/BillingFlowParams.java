package com.android.billingclient.api;

import java.util.List;

public final class BillingFlowParams {
    public static Builder newBuilder() {
        return new Builder();
    }

    public static final class Builder {
        private List<ProductDetailsParams> l;

        public Builder setProductDetailsParamsList(List<ProductDetailsParams> l) {
            this.l = l;
            return this;
        }

        public BillingFlowParams build() {
            if (l == null || l.isEmpty()) throw new IllegalArgumentException("Details of the products must be provided.");
            return new BillingFlowParams();
        }
    }

    public static final class ProductDetailsParams {
        public static Builder newBuilder() {
            return new Builder();
        }

        public static final class Builder {
            private ProductDetails p;

            public Builder setProductDetails(ProductDetails p) {
                this.p = p;
                return this;
            }

            public Builder setOfferToken(String t) {
                return this;
            }

            public ProductDetailsParams build() {
                if (p == null) throw new NullPointerException("ProductDetails is required for constructing ProductDetailsParams.");
                return new ProductDetailsParams();
            }
        }
    }
}
