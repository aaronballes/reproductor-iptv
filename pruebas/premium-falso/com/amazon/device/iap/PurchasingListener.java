package com.amazon.device.iap;

import com.amazon.device.iap.model.ProductDataResponse;
import com.amazon.device.iap.model.PurchaseResponse;
import com.amazon.device.iap.model.PurchaseUpdatesResponse;
import com.amazon.device.iap.model.UserDataResponse;

public interface PurchasingListener {
    void onUserDataResponse(UserDataResponse r);

    void onProductDataResponse(ProductDataResponse r);

    void onPurchaseResponse(PurchaseResponse r);

    void onPurchaseUpdatesResponse(PurchaseUpdatesResponse r);
}
