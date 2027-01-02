package com.android.billingclient.api;

import java.util.Collections;
import java.util.List;

public final class ProductDetails {
    private final String precio;

    ProductDetails(String precio) {
        this.precio = precio;
    }

    /** null si el producto no es de un pago. */
    public List<OneTimePurchaseOfferDetails> getOneTimePurchaseOfferDetailsList() {
        return Collections.singletonList(new OneTimePurchaseOfferDetails(precio));
    }

    public static final class OneTimePurchaseOfferDetails {
        private final String precio;

        OneTimePurchaseOfferDetails(String precio) {
            this.precio = precio;
        }

        public String getFormattedPrice() {
            return precio;
        }

        public String getOfferToken() {
            return "oferta";
        }
    }
}
