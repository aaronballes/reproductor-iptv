package com.android.billingclient.api;

public final class PendingPurchasesParams {
    public static Builder newBuilder() {
        return new Builder();
    }

    public static final class Builder {
        private boolean unPago;

        public Builder enableOneTimeProducts() {
            unPago = true;
            return this;
        }

        public PendingPurchasesParams build() {
            if (!unPago) throw new IllegalArgumentException("Pending purchases for one-time products must be supported.");
            return new PendingPurchasesParams();
        }
    }
}
