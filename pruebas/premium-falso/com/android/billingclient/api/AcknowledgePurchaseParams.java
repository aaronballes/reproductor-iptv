package com.android.billingclient.api;

public final class AcknowledgePurchaseParams {
    String token;

    public static Builder newBuilder() {
        return new Builder();
    }

    public static final class Builder {
        private String token;

        public Builder setPurchaseToken(String t) {
            token = t;
            return this;
        }

        public AcknowledgePurchaseParams build() {
            if (token == null) throw new IllegalArgumentException("Purchase token must be set");
            AcknowledgePurchaseParams p = new AcknowledgePurchaseParams();
            p.token = token;
            return p;
        }
    }
}
