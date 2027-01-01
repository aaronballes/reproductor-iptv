package com.amazon.device.iap;

import android.content.Context;

import com.amazon.device.iap.model.FulfillmentResult;
import com.amazon.device.iap.model.RequestId;

import java.util.Set;

/** Amazon de mentira: solo apunta lo que le piden. Las respuestas las manda la prueba por «oyente». */
public final class PurchasingService {
    public static PurchasingListener oyente;
    public static boolean pendientes;
    public static int pagosAbiertos;
    public static int preguntasPrecio;
    public static int entregas;
    public static RequestId ultimo;
    public static boolean desdeElPrincipio;

    public static void reiniciar() {
        oyente = null;
        pendientes = false;
        pagosAbiertos = preguntasPrecio = entregas = 0;
        ultimo = null;
    }

    public static void registerListener(Context c, PurchasingListener l) {
        oyente = l;
    }

    public static void enablePendingPurchases() {
        pendientes = true;
    }

    private static void listo() {
        if (oyente == null) throw new IllegalStateException("registerListener va antes");
    }

    public static RequestId purchase(String sku) {
        listo();
        pagosAbiertos++;
        return new RequestId();
    }

    public static RequestId getProductData(Set<String> skus) {
        listo();
        preguntasPrecio++;
        return new RequestId();
    }

    public static RequestId getPurchaseUpdates(boolean reset) {
        listo();
        desdeElPrincipio = reset;
        return ultimo = new RequestId();
    }

    public static void notifyFulfillment(String recibo, FulfillmentResult r) {
        listo();
        entregas++;
    }
}
