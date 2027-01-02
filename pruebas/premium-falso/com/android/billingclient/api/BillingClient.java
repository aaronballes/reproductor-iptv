package com.android.billingclient.api;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Google Play de mentira, con lo que hace de verdad la librería 9.2.1: contesta después y en el hilo
 * principal, se vuelve a conectar sola en cada petición, se rinde a los 30 segundos y, si no puede
 * abrir el pago, lo dice dos veces (lo que devuelve launchBillingFlow y el aviso de compras).
 */
public class BillingClient {
    public static final class BillingResponseCode {
        public static final int SERVICE_TIMEOUT = -3;
        public static final int FEATURE_NOT_SUPPORTED = -2;
        public static final int SERVICE_DISCONNECTED = -1;
        public static final int OK = 0;
        public static final int USER_CANCELED = 1;
        public static final int SERVICE_UNAVAILABLE = 2;
        public static final int BILLING_UNAVAILABLE = 3;
        public static final int ITEM_UNAVAILABLE = 4;
        public static final int DEVELOPER_ERROR = 5;
        public static final int ERROR = 6;
        public static final int ITEM_ALREADY_OWNED = 7;
        public static final int ITEM_NOT_OWNED = 8;
        public static final int NETWORK_ERROR = 12;
    }

    public static final class ProductType {
        public static final String INAPP = "inapp";
    }

    // ---- Lo que mueve la prueba ----
    /** OK, o lo que contesta a todo (sin conexión, sin Play Store…). */
    public static int red;
    /** No llega a conectar: la librería contesta a los 30 segundos. */
    public static boolean muda;
    public static String precio;
    /** Lo que Google cree que tiene la cuenta. */
    public static List<Purchase> cuenta;
    public static int alAbrir;
    /** Lo que contesta a cada confirmación; cuando se acaban, OK. */
    public static List<Integer> alConfirmar;
    public static int pagosAbiertos;
    public static int preguntasPrecio;
    public static int confirmaciones;
    public static BillingClient ultima;

    public static void reiniciar() {
        red = BillingResponseCode.OK;
        muda = false;
        precio = "4,99 €";
        cuenta = new ArrayList<>();
        alAbrir = BillingResponseCode.OK;
        alConfirmar = new ArrayList<>();
        pagosAbiertos = preguntasPrecio = confirmaciones = 0;
    }

    /** Google avisa de una compra (o de que se ha cancelado). */
    public static void avisar(int code, Purchase... compras) {
        ultima.oyente.onPurchasesUpdated(new BillingResult(code), compras.length == 0 ? null : java.util.Arrays.asList(compras));
    }

    /** Actualizan Play Store o Android cierra el servicio. */
    public static void desconectar() {
        ultima.conectada = false;
        ultima.estado.onBillingServiceDisconnected();
    }

    private final Handler hilo = new Handler(Looper.getMainLooper());
    private PurchasesUpdatedListener oyente;
    private BillingClientStateListener estado;
    private boolean sola;
    private boolean conectada;
    private boolean cerrada;

    private void contestar(java.util.function.IntConsumer fn) {
        if (!conectada && !sola) {
            hilo.post(() -> fn.accept(BillingResponseCode.SERVICE_DISCONNECTED));
            return;
        }
        if (cerrada) {
            hilo.post(() -> fn.accept(BillingResponseCode.SERVICE_DISCONNECTED));
            return;
        }
        int code = muda ? BillingResponseCode.SERVICE_UNAVAILABLE : red;
        if (code == BillingResponseCode.OK) conectada = true;
        hilo.postDelayed(() -> fn.accept(code), muda ? 30_000 : 10);
    }

    public boolean isReady() {
        return conectada && !cerrada;
    }

    public void startConnection(BillingClientStateListener l) {
        estado = l;
        // Si no llega a conectar, puede no avisar nunca.
        if (muda) return;
        hilo.postDelayed(() -> {
            conectada = red == BillingResponseCode.OK;
            l.onBillingSetupFinished(new BillingResult(red));
        }, 10);
    }

    public void endConnection() {
        cerrada = true;
    }

    public void queryProductDetailsAsync(QueryProductDetailsParams p, ProductDetailsResponseListener l) {
        preguntasPrecio++;
        contestar(code -> l.onProductDetailsResponse(new BillingResult(code), new QueryProductDetailsResult(
                code == BillingResponseCode.OK && precio != null && "premium".equals(p.producto)
                        ? Collections.singletonList(new ProductDetails(precio)) : Collections.emptyList())));
    }

    public void queryPurchasesAsync(QueryPurchasesParams p, PurchasesResponseListener l) {
        List<Purchase> ahora = new ArrayList<>(cuenta);
        contestar(code -> l.onQueryPurchasesResponse(new BillingResult(code),
                code == BillingResponseCode.OK ? ahora : Collections.emptyList()));
    }

    public BillingResult launchBillingFlow(Activity a, BillingFlowParams p) {
        if (a == null) throw new IllegalArgumentException("Please provide a valid activity.");
        int code = red != BillingResponseCode.OK ? red : alAbrir;
        if (code == BillingResponseCode.OK) pagosAbiertos++;
        else hilo.post(() -> oyente.onPurchasesUpdated(new BillingResult(code), null));
        return new BillingResult(code);
    }

    public void acknowledgePurchase(AcknowledgePurchaseParams p, AcknowledgePurchaseResponseListener l) {
        confirmaciones++;
        int dice = alConfirmar.isEmpty() ? BillingResponseCode.OK : alConfirmar.remove(0);
        contestar(code -> {
            int r = code == BillingResponseCode.OK ? dice : code;
            for (Purchase c : cuenta) {
                if (c.estado != Purchase.PurchaseState.PURCHASED) r = BillingResponseCode.DEVELOPER_ERROR;
                else if (r == BillingResponseCode.OK) c.confirmada = true;
            }
            l.onAcknowledgePurchaseResponse(new BillingResult(r));
        });
    }

    public static Builder newBuilder(Context c) {
        return new Builder();
    }

    public static final class Builder {
        private final BillingClient b = new BillingClient();
        private boolean pendientes;

        public Builder setListener(PurchasesUpdatedListener l) {
            b.oyente = l;
            return this;
        }

        public Builder enablePendingPurchases(PendingPurchasesParams p) {
            pendientes = true;
            return this;
        }

        public Builder enableAutoServiceReconnection() {
            b.sola = true;
            return this;
        }

        public BillingClient build() {
            if (b.oyente == null || !pendientes) throw new IllegalArgumentException("Falta el aviso de compras o admitir pagos pendientes");
            ultima = b;
            return b;
        }
    }
}
